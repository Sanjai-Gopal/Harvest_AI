"""Authentication and registration endpoints."""
from datetime import datetime, timedelta, timezone
import re
import secrets
from typing import Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.core.aadhaar import aadhaar_hmac, validate_aadhaar_format
from app.core.config import settings
from app.core.deps import client_ip, get_current_user
from app.core.roles import ROLE_LABELS, RoleName, as_values
from app.core.security import (
    create_access_token,
    hash_password,
    hash_reset_token,
    new_reset_token,
    verify_password,
)
from app.core.services import audit, notify, serialize_user
from app.db.base import utcnow
from app.db.session import get_db
from app.models import (
    BuyerProfile,
    FarmerProfile,
    Organization,
    PasswordResetToken,
    Role,
    StorageProviderProfile,
    TransportProvider,
    User,
)
from app.schemas import (
    ChangePasswordRequest,
    CognitoExchangeRequest,
    FirebaseEmailAuthRequest,
    FirebasePhoneAuthRequest,
    ForgotPasswordRequest,
    GoogleAuthRequest,
    LoginRequest,
    PhoneOtpSendRequest,
    PhoneOtpVerifyRequest,
    RegisterRequest,
    ResetPasswordRequest,
    UserUpdateRequest,
    VerificationRequest,
)

router = APIRouter(prefix="/auth", tags=["auth"])

SELF_REGISTER_ROLES = {
    "farmer", "buyer", "wholesaler", "retailer", "processor",
    "fpo_admin", "storage_provider", "transport_provider",
}


def _token_response(user: User) -> dict:
    token = create_access_token(user.id, user.role_name)
    return {"access_token": token, "token_type": "bearer", "user": serialize_user(user)}


@router.post("/register", status_code=201)
def register(payload: RegisterRequest, request: Request, db: Session = Depends(get_db)):
    role_name = payload.role.strip().lower()
    if role_name not in SELF_REGISTER_ROLES:
        raise HTTPException(status_code=400, detail="This role cannot be self-registered")
    if db.query(User).filter(User.email == payload.email.strip().lower()).first():
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    role = db.query(Role).filter(Role.name == role_name).first()
    if not role:
        raise HTTPException(status_code=400, detail="Invalid role")

    user = User(
        email=payload.email.strip().lower(),
        phone=payload.phone.strip(),
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        role_id=role.id,
        is_active=True,
        is_verified=False,
        preferred_language=payload.preferred_language,
    )
    db.add(user)
    db.flush()

    if role_name in {RoleName.FARMER.value, RoleName.FPO_ADMIN.value}:
        fp_in = payload.farmer_profile
        org = None
        if payload.organization and role_name == RoleName.FPO_ADMIN.value:
            org = Organization(
                name=payload.organization.name,
                org_type=payload.organization.org_type,
                registration_number=payload.organization.registration_number,
                state=payload.organization.state,
                district=payload.organization.district,
                contact_email=payload.organization.contact_email or user.email,
                contact_phone=payload.organization.contact_phone or user.phone,
                description=payload.organization.description,
                owner_id=user.id,
            )
            db.add(org)
            db.flush()
        profile = FarmerProfile(
            user_id=user.id,
            farm_name=(fp_in.farm_name if fp_in and fp_in.farm_name else (org.name if org else "")),
            village=fp_in.village if fp_in else "",
            district=(fp_in.district if fp_in else "") or (org.district if org else ""),
            state=(fp_in.state if fp_in else "") or (org.state if org else ""),
            latitude=fp_in.latitude if fp_in else None,
            longitude=fp_in.longitude if fp_in else None,
            land_size_acres=fp_in.land_size_acres if fp_in else None,
            primary_crops=fp_in.primary_crops if fp_in else "",
            farming_type=fp_in.farming_type if fp_in else "conventional",
            bio=fp_in.bio if fp_in else "",
            fpo_id=org.id if org else (fp_in.fpo_id if fp_in else None),
            verification_status="unverified",
        )
        db.add(profile)
    elif role_name in {RoleName.BUYER.value, RoleName.WHOLESALER.value, RoleName.RETAILER.value, RoleName.PROCESSOR.value}:
        bp_in = payload.buyer_profile
        db.add(
            BuyerProfile(
                user_id=user.id,
                business_name=(bp_in.business_name if bp_in and bp_in.business_name else user.full_name),
                buyer_type=bp_in.buyer_type if bp_in else role_name,
                gst_number=bp_in.gst_number if bp_in else "",
                address=bp_in.address if bp_in else "",
                city=bp_in.city if bp_in else "",
                district=bp_in.district if bp_in else "",
                state=bp_in.state if bp_in else "",
                latitude=bp_in.latitude if bp_in else None,
                longitude=bp_in.longitude if bp_in else None,
                preferred_crops=bp_in.preferred_crops if bp_in else "",
                monthly_volume_kg=bp_in.monthly_volume_kg if bp_in else 0,
                max_price_per_kg=bp_in.max_price_per_kg if bp_in else None,
                delivery_preference=bp_in.delivery_preference if bp_in else "pickup",
                organization_id=(payload.organization and None) or None,
            )
        )
    elif role_name == RoleName.STORAGE_PROVIDER.value:
        profile = payload.storage_profile
        db.add(
            StorageProviderProfile(
                user_id=user.id,
                company_name=(profile.company_name if profile else user.full_name),
                contact_person=(profile.contact_person if profile else user.full_name),
                contact_phone=(profile.contact_phone if profile else user.phone),
                address=profile.address if profile else "",
                district=profile.district if profile else "",
                state=profile.state if profile else "",
                service_areas=profile.service_areas if profile else [],
                is_active=True,
                is_verified=False,
            )
        )
    elif role_name == RoleName.TRANSPORT_PROVIDER.value:
        profile = payload.transport_profile
        db.add(
            TransportProvider(
                user_id=user.id,
                company_name=(
                    profile.company_name
                    if profile
                    else (payload.organization.name if payload.organization else user.full_name)
                ),
                service_areas=profile.service_areas if profile else [],
                base_rate_per_km=profile.base_rate_per_km if profile else 18.0,
                min_charge=profile.min_charge if profile else 500.0,
                is_active=True,
                is_verified=False,
            )
        )

    db.commit()
    db.refresh(user)
    audit(db, user, "user_registered", "user", user.id, f"Role: {role_name}", client_ip(request))
    # Notify admins of a new registration requiring verification review.
    admins = [u for u in db.query(User).all() if u.role_name == RoleName.ADMIN.value]
    for admin in admins:
        notify(db, admin.id, "New user registration", f"{user.full_name} registered as {ROLE_LABELS[RoleName(role_name)]}.", "system", "/admin")
    db.commit()
    return _token_response(user)


@router.post("/login")
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    ident = payload.email.strip()
    if "@" in ident:
        user = db.query(User).filter(User.email == ident.lower()).first()
    else:
        user = db.query(User).filter(User.phone == ident).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="This account has been deactivated. Contact support.")
    user.last_login_at = utcnow()
    db.commit()
    audit(db, user, "user_login", "user", user.id, "Login successful", client_ip(request))
    db.commit()
    db.refresh(user)
    return _token_response(user)


@router.get("/me")
def me(user: User = Depends(get_current_user)):
    return serialize_user(user)


@router.patch("/me")
def update_me(payload: UserUpdateRequest, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        if v is not None:
            setattr(user, k, v.strip() if isinstance(v, str) else v)
    db.commit()
    db.refresh(user)
    audit(db, user, "profile_updated", "user", user.id, ", ".join(data.keys()), client_ip(request))
    db.commit()
    return serialize_user(user)


@router.post("/change-password")
def change_password(payload: ChangePasswordRequest, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    user.password_hash = hash_password(payload.new_password)
    db.commit()
    audit(db, user, "password_changed", "user", user.id, "", client_ip(request))
    db.commit()
    return {"message": "Password updated successfully"}


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, request: Request, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    response = {"message": "If an account exists for that email, password reset instructions have been generated."}
    if user and user.is_active:
        raw, token_hash, expiry = new_reset_token()
        db.add(PasswordResetToken(user_id=user.id, token_hash=token_hash, expires_at=expiry, used=False, created_at=utcnow()))
        db.commit()
        audit(db, user, "password_reset_requested", "user", user.id, "", client_ip(request))
        db.commit()
        # Email delivery is not configured in this environment. In development the
        # token is returned so the reset flow can be completed and tested.
        if settings.DEBUG and not settings.is_production:
            response["dev_reset_token"] = raw
            response["dev_note"] = "Development only: no email provider is configured. In production this token is sent by email."
    return response


@router.post("/reset-password")
def reset_password(payload: ResetPasswordRequest, request: Request, db: Session = Depends(get_db)):
    token_hash = hash_reset_token(payload.token.strip())
    record = db.query(PasswordResetToken).filter(PasswordResetToken.token_hash == token_hash).first()
    if not record or record.used or record.expires_at < utcnow():
        raise HTTPException(status_code=400, detail="This reset link is invalid or has expired")
    user = db.get(User, record.user_id)
    if not user or not user.is_active:
        raise HTTPException(status_code=400, detail="Account is not available")
    user.password_hash = hash_password(payload.new_password)
    record.used = True
    # Invalidate any other outstanding tokens for this user.
    db.query(PasswordResetToken).filter(
        PasswordResetToken.user_id == user.id, PasswordResetToken.used.is_(False)
    ).update({"used": True})
    db.commit()
    audit(db, user, "password_reset_completed", "user", user.id, "", client_ip(request))
    db.commit()
    return {"message": "Password has been reset. You can now sign in."}


@router.post("/verify-profile")
def verify_profile(payload: VerificationRequest, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.role_name in {RoleName.FARMER.value, RoleName.FPO_ADMIN.value}:
        fp = user.farmer_profile
        if fp:
            fp.verification_status = "pending"
            fp.verification_note = payload.note.strip()[:1000]
    elif user.buyer_profile:
        user.buyer_profile.verification_status = "pending"
        user.buyer_profile.verification_note = payload.note.strip()[:1000]
    audit(db, user, "verification_submitted", "user", user.id, f"Note: {payload.note[:200]} | Doc: {payload.document_url[:200]}", client_ip(request))
    admins = [u for u in db.query(User).all() if u.role_name == RoleName.ADMIN.value]
    for admin in admins:
        notify(db, admin.id, "Verification requested", f"{user.full_name} submitted profile verification details.", "system", "/admin")
    db.commit()
    db.refresh(user)
    return {
        "message": "Verification details submitted. An administrator will review your profile.",
        "user": serialize_user(user),
    }


@router.get("/demo-accounts")
def demo_accounts():
    """Demo credentials for the preview environment. Never available in production."""
    if not settings.DEMO_DATA or settings.ENVIRONMENT == "production":
        return {"accounts": [], "note": "Demo accounts are disabled."}
    from app.db.seed import DEMO_PASSWORD

    accounts = []
    for role, email in [
        ("farmer", "farmer1@harvestai.demo"),
        ("fpo_admin", "fpo@harvestai.demo"),
        ("buyer", "wholesaler@harvestai.demo"),
        ("retailer", "retailer@harvestai.demo"),
        ("storage_provider", "storage@harvestai.demo"),
        ("transport_provider", "transport@harvestai.demo"),
        ("admin", "admin@harvestai.demo"),
    ]:
        accounts.append({"role": role, "role_label": ROLE_LABELS[RoleName(role)], "email": email, "password": DEMO_PASSWORD})
    return {"accounts": accounts, "note": "Demo data for evaluation only. Do not use these credentials in production."}


_PHONE_OTP_STORE: dict[str, dict] = {}


def _normalize_phone(phone: str) -> str:
    cleaned = re.sub(r"[^\d+]", "", phone.strip())
    if not cleaned:
        raise HTTPException(status_code=400, detail="Valid phone number is required.")
    return cleaned


def _provision_minimal_profile(db: Session, user: User, role_name: str) -> None:
    if role_name in {RoleName.FARMER.value, RoleName.FPO_ADMIN.value}:
        db.add(FarmerProfile(user_id=user.id, farm_name=f"{user.full_name} Farm", verification_status="unverified"))
    elif role_name in {RoleName.BUYER.value, RoleName.WHOLESALER.value, RoleName.RETAILER.value, RoleName.PROCESSOR.value}:
        db.add(BuyerProfile(user_id=user.id, business_name=user.full_name, buyer_type=role_name, verification_status="unverified"))
    elif role_name == RoleName.STORAGE_PROVIDER.value:
        db.add(StorageProviderProfile(user_id=user.id, company_name=user.full_name, is_active=True, is_verified=False))
    elif role_name == RoleName.TRANSPORT_PROVIDER.value:
        db.add(TransportProvider(user_id=user.id, company_name=user.full_name, base_rate_per_km=18.0, min_charge=500.0, is_active=True, is_verified=False))


def _twilio_auth() -> tuple[str, str]:
    return (settings.TWILIO_API_KEY_SID or settings.TWILIO_ACCOUNT_SID, settings.TWILIO_AUTH_TOKEN)


def _send_sms_via_provider(phone: str, otp: str) -> Optional[str]:
    """Send SMS OTP via configured provider (Twilio Verify/SMS, Fast2SMS, or MSG91). Returns provider name or None."""
    if settings.TWILIO_ACCOUNT_SID and settings.TWILIO_AUTH_TOKEN:
        if settings.TWILIO_VERIFY_SERVICE_SID:
            resp = httpx.post(
                f"https://verify.twilio.com/v2/Services/{settings.TWILIO_VERIFY_SERVICE_SID}/Verifications",
                auth=_twilio_auth(),
                data={"To": phone, "Channel": "sms"},
                timeout=10.0,
            )
            resp.raise_for_status()
            return "twilio_verify"
        if settings.TWILIO_FROM_NUMBER:
            resp = httpx.post(
                f"https://api.twilio.com/2010-04-01/Accounts/{settings.TWILIO_ACCOUNT_SID}/Messages.json",
                auth=_twilio_auth(),
                data={
                    "To": phone,
                    "From": settings.TWILIO_FROM_NUMBER,
                    "Body": f"Your HarvestAI verification code is {otp}. Valid for 10 minutes.",
                },
                timeout=10.0,
            )
            resp.raise_for_status()
            return "twilio_sms"

    if settings.FAST2SMS_API_KEY:
        digits = re.sub(r"\D", "", phone)[-10:]
        resp = httpx.post(
            "https://www.fast2sms.com/dev/bulkV2",
            headers={"authorization": settings.FAST2SMS_API_KEY},
            json={"variables_values": otp, "route": "otp", "numbers": digits},
            timeout=10.0,
        )
        resp.raise_for_status()
        return "fast2sms"

    if settings.MSG91_AUTH_KEY and settings.MSG91_TEMPLATE_ID:
        digits = re.sub(r"\D", "", phone)
        resp = httpx.post(
            "https://control.msg91.com/api/v5/otp",
            headers={"authkey": settings.MSG91_AUTH_KEY, "Content-Type": "application/json"},
            json={"template_id": settings.MSG91_TEMPLATE_ID, "mobile": digits, "otp": otp},
            timeout=10.0,
        )
        resp.raise_for_status()
        return "msg91"

    if settings.AWS_SNS_SMS_ENABLED and (settings.S3_ACCESS_KEY_ID or settings.S3_ACCESS_KEY):
        import boto3

        ak = settings.S3_ACCESS_KEY_ID or settings.S3_ACCESS_KEY
        sk = settings.S3_SECRET_ACCESS_KEY or settings.S3_SECRET_KEY
        sns = boto3.client("sns", region_name=settings.COGNITO_REGION, aws_access_key_id=ak, aws_secret_access_key=sk)
        sns.publish(
            PhoneNumber=phone,
            Message=f"Your HarvestAI verification code is {otp}. Valid for 10 minutes.",
            MessageAttributes={"AWS.SNS.SMS.SMSType": {"DataType": "String", "StringValue": "Transactional"}},
        )
        return "aws_sns"

    return None


@router.get("/providers")
def auth_providers():
    sms_provider = (
        "twilio"
        if (settings.TWILIO_ACCOUNT_SID and settings.TWILIO_AUTH_TOKEN)
        else "fast2sms"
        if settings.FAST2SMS_API_KEY
        else "msg91"
        if (settings.MSG91_AUTH_KEY and settings.MSG91_TEMPLATE_ID)
        else "aws_sns"
        if settings.AWS_SNS_SMS_ENABLED
        else "dev_local"
    )
    firebase_enabled = bool(settings.FIREBASE_WEB_API_KEY and settings.FIREBASE_AUTH_DOMAIN and settings.FIREBASE_PROJECT_ID and settings.FIREBASE_APP_ID)
    return {
        "google_enabled": bool(settings.GOOGLE_CLIENT_ID),
        "google_client_id": settings.GOOGLE_CLIENT_ID or None,
        "cognito_enabled": bool(settings.COGNITO_DOMAIN and settings.COGNITO_CLIENT_ID),
        "cognito_domain": settings.COGNITO_DOMAIN or None,
        "cognito_client_id": settings.COGNITO_CLIENT_ID or None,
        "firebase_enabled": firebase_enabled,
        "firebase_config": {
            "apiKey": settings.FIREBASE_WEB_API_KEY,
            "authDomain": settings.FIREBASE_AUTH_DOMAIN,
            "projectId": settings.FIREBASE_PROJECT_ID,
            "appId": settings.FIREBASE_APP_ID,
        }
        if firebase_enabled
        else None,
        "phone_otp_enabled": True,
        "sms_provider": sms_provider if sms_provider != "dev_local" else ("firebase" if firebase_enabled else "dev_local"),
    }


@router.post("/phone/send-otp")
def send_phone_otp(payload: PhoneOtpSendRequest):
    phone = _normalize_phone(payload.phone)
    otp = f"{secrets.randbelow(900000) + 100000}"

    try:
        provider = _send_sms_via_provider(phone, otp)
    except httpx.HTTPStatusError as exc:
        msg = f"SMS delivery failed ({exc.response.status_code})"
        try:
            msg = exc.response.json().get("message") or msg
        except Exception:
            pass
        raise HTTPException(status_code=502, detail=msg)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"SMS delivery failed ({type(exc).__name__}). Please try again.")

    if not provider and (settings.is_production or not settings.DEBUG):
        raise HTTPException(
            status_code=503,
            detail="Real SMS OTP provider is not configured. Set TWILIO_*, FAST2SMS_API_KEY, or MSG91_* in .env.",
        )

    _PHONE_OTP_STORE[phone] = {
        "otp": otp,
        "provider": provider or "dev_local",
        "expires_at": datetime.now(timezone.utc) + timedelta(minutes=10),
    }
    resp: dict = {
        "phone": phone,
        "provider": provider or "dev_local",
        "message": f"OTP sent via {provider} to {phone}." if provider else f"OTP generated for {phone} (dev mode). Valid for 10 minutes.",
        "expires_in_seconds": 600,
    }
    if not provider and settings.DEBUG and not settings.is_production:
        resp["dev_otp"] = otp
    return resp


@router.post("/phone/verify-otp")
def verify_phone_otp(payload: PhoneOtpVerifyRequest, request: Request, db: Session = Depends(get_db)):
    phone = _normalize_phone(payload.phone)
    entry = _PHONE_OTP_STORE.get(phone)
    if not entry or datetime.now(timezone.utc) > entry["expires_at"]:
        raise HTTPException(status_code=400, detail="OTP expired or not requested. Please request a new OTP.")

    if entry.get("provider") == "twilio_verify":
        resp = httpx.post(
            f"https://verify.twilio.com/v2/Services/{settings.TWILIO_VERIFY_SERVICE_SID}/VerificationCheck",
            auth=_twilio_auth(),
            data={"To": phone, "Code": payload.otp.strip()},
            timeout=10.0,
        )
        if resp.status_code != 200 or resp.json().get("status") != "approved":
            raise HTTPException(status_code=400, detail="Invalid OTP code.")
    elif payload.otp.strip() != entry["otp"]:
        raise HTTPException(status_code=400, detail="Invalid OTP code.")

    _PHONE_OTP_STORE.pop(phone, None)

    explicit_role = (payload.role or "").strip().lower()
    requested_role = explicit_role if explicit_role in SELF_REGISTER_ROLES else "farmer"

    user = db.query(User).filter(User.phone == phone).first()
    if not user:
        role = db.query(Role).filter(Role.name == requested_role).first()
        if not role:
            raise HTTPException(status_code=400, detail="Invalid role")
        digits = re.sub(r"\D", "", phone)
        user = User(
            email=f"phone_{digits}@harvestai.local",
            phone=phone,
            full_name=(payload.full_name or "").strip() or f"User {digits[-4:]}",
            password_hash=hash_password(secrets.token_urlsafe(24)),
            role_id=role.id,
            is_active=True,
            is_verified=False,
            preferred_language=payload.preferred_language,
        )
        db.add(user)
        db.flush()
        _provision_minimal_profile(db, user, requested_role)
        db.commit()
        db.refresh(user)
        audit(db, user, "user_registered_phone_otp", "user", user.id, f"Role: {requested_role}", client_ip(request))
        db.commit()
    else:
        if user.role_name != requested_role:
            raise HTTPException(
                status_code=409,
                detail=f"This phone number is already registered as '{user.role_name}'. One account cannot hold multiple roles.",
            )
        if not user.is_active:
            raise HTTPException(status_code=403, detail="This account has been deactivated.")
        user.last_login_at = utcnow()
        db.commit()
        db.refresh(user)

    return _token_response(user)



@router.post("/cognito/exchange")
def cognito_exchange(payload: CognitoExchangeRequest, request: Request, db: Session = Depends(get_db)):
    if not settings.COGNITO_DOMAIN or not settings.COGNITO_CLIENT_ID:
        raise HTTPException(status_code=503, detail="AWS Cognito is not configured on this server.")
    domain = settings.COGNITO_DOMAIN.rstrip("/")
    token_data = {
        "grant_type": "authorization_code",
        "client_id": settings.COGNITO_CLIENT_ID,
        "code": payload.code.strip(),
        "redirect_uri": payload.redirect_uri.strip(),
    }
    if settings.COGNITO_CLIENT_SECRET:
        token_data["client_secret"] = settings.COGNITO_CLIENT_SECRET

    try:
        tok_resp = httpx.post(
            f"{domain}/oauth2/token",
            data=token_data,
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            timeout=10.0,
        )
        if tok_resp.status_code != 200:
            raise HTTPException(status_code=401, detail="Cognito authorization code exchange failed.")
        tokens = tok_resp.json()
        access_token = tokens.get("access_token")
        if not access_token:
            raise HTTPException(status_code=401, detail="Cognito access token missing.")
        ui_resp = httpx.get(
            f"{domain}/oauth2/userInfo",
            headers={"Authorization": f"Bearer {access_token}"},
            timeout=10.0,
        )
        if ui_resp.status_code != 200:
            raise HTTPException(status_code=401, detail="Could not retrieve Cognito user info.")
        info = ui_resp.json()
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=502, detail="Could not reach AWS Cognito.")

    email = (info.get("email") or "").strip().lower()
    phone = _normalize_phone(info["phone_number"]) if info.get("phone_number") else ""
    if not email and not phone:
        raise HTTPException(status_code=400, detail="Cognito profile has neither email nor phone_number.")

    explicit_role = (payload.role or "").strip().lower()
    requested_role = explicit_role if explicit_role in SELF_REGISTER_ROLES else "farmer"

    user = None
    if email:
        user = db.query(User).filter(User.email == email).first()
    if not user and phone:
        user = db.query(User).filter(User.phone == phone).first()

    if not user:
        role = db.query(Role).filter(Role.name == requested_role).first()
        if not role:
            raise HTTPException(status_code=400, detail="Invalid role")
        digits = re.sub(r"\D", "", phone) or secrets.token_hex(4)
        user = User(
            email=email or f"cognito_{digits}@harvestai.local",
            phone=phone,
            full_name=(info.get("name") or info.get("username") or email.split("@")[0] or f"User {digits[-4:]}").strip(),
            password_hash=hash_password(secrets.token_urlsafe(24)),
            role_id=role.id,
            is_active=True,
            is_verified=bool(info.get("email_verified") in {"true", True} or info.get("phone_number_verified") in {"true", True}),
            preferred_language=payload.preferred_language,
        )
        db.add(user)
        db.flush()
        _provision_minimal_profile(db, user, requested_role)
        db.commit()
        db.refresh(user)
        audit(db, user, "user_registered_cognito", "user", user.id, f"Role: {requested_role}", client_ip(request))
        db.commit()
    else:
        if user.role_name != requested_role:
            raise HTTPException(
                status_code=409,
                detail=f"This Cognito account is already registered as '{user.role_name}'. One account cannot hold multiple roles.",
            )
        if not user.is_active:
            raise HTTPException(status_code=403, detail="This account has been deactivated.")
        user.last_login_at = utcnow()
        db.commit()
        db.refresh(user)

    return _token_response(user)


@router.post("/firebase-phone")
def firebase_phone_sign_in(payload: FirebasePhoneAuthRequest, request: Request, db: Session = Depends(get_db)):
    if not settings.FIREBASE_WEB_API_KEY:
        raise HTTPException(status_code=503, detail="Firebase Phone Authentication is not configured on this server.")
    try:
        resp = httpx.post(
            f"https://identitytoolkit.googleapis.com/v1/accounts:lookup?key={settings.FIREBASE_WEB_API_KEY}",
            json={"idToken": payload.id_token},
            timeout=10.0,
        )
        if resp.status_code != 200:
            raise HTTPException(status_code=401, detail="Invalid or expired Firebase ID token.")
        users = resp.json().get("users") or []
        if not users:
            raise HTTPException(status_code=401, detail="Firebase user not found.")
        fb_user = users[0]
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=502, detail="Could not verify Firebase token.")

    raw_phone = fb_user.get("phoneNumber")
    if not raw_phone:
        raise HTTPException(status_code=400, detail="Firebase account does not contain a verified phone number.")
    phone = _normalize_phone(raw_phone)

    explicit_role = (payload.role or "").strip().lower()
    requested_role = explicit_role if explicit_role in SELF_REGISTER_ROLES else "farmer"

    user = db.query(User).filter(User.phone == phone).first()
    if not user:
        role = db.query(Role).filter(Role.name == requested_role).first()
        if not role:
            raise HTTPException(status_code=400, detail="Invalid role")
        digits = re.sub(r"\D", "", phone)
        user = User(
            email=f"phone_{digits}@harvestai.local",
            phone=phone,
            full_name=(payload.full_name or "").strip() or f"User {digits[-4:]}",
            password_hash=hash_password(secrets.token_urlsafe(24)),
            role_id=role.id,
            is_active=True,
            is_verified=True,
            preferred_language=payload.preferred_language,
        )
        db.add(user)
        db.flush()
        _provision_minimal_profile(db, user, requested_role)
        db.commit()
        db.refresh(user)
        audit(db, user, "user_registered_firebase_phone", "user", user.id, f"Role: {requested_role}", client_ip(request))
        db.commit()
    else:
        if user.role_name != requested_role:
            raise HTTPException(
                status_code=409,
                detail=f"This phone number is already registered as '{user.role_name}'. One account cannot hold multiple roles.",
            )
        if not user.is_active:
            raise HTTPException(status_code=403, detail="This account has been deactivated.")
        user.is_verified = True
        user.last_login_at = utcnow()
        db.commit()
        db.refresh(user)

    return _token_response(user)


@router.post("/firebase-email")
def firebase_email_sign_in(payload: FirebaseEmailAuthRequest, request: Request, db: Session = Depends(get_db)):
    if not settings.FIREBASE_WEB_API_KEY:
        raise HTTPException(status_code=503, detail="Firebase Email Authentication is not configured on this server.")
    try:
        resp = httpx.post(
            f"https://identitytoolkit.googleapis.com/v1/accounts:lookup?key={settings.FIREBASE_WEB_API_KEY}",
            json={"idToken": payload.id_token},
            timeout=10.0,
        )
        if resp.status_code != 200:
            raise HTTPException(status_code=401, detail="Invalid or expired Firebase ID token.")
        users = resp.json().get("users") or []
        if not users:
            raise HTTPException(status_code=401, detail="Firebase user not found.")
        fb_user = users[0]
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=502, detail="Could not verify Firebase token.")

    email = (fb_user.get("email") or "").strip().lower()
    if not email:
        raise HTTPException(status_code=400, detail="Firebase account does not contain an email address.")

    explicit_role = (payload.role or "").strip().lower()
    requested_role = explicit_role if explicit_role in SELF_REGISTER_ROLES else "farmer"

    user = db.query(User).filter(User.email == email).first()
    if not user:
        if not payload.allow_signup:
            raise HTTPException(
                status_code=404,
                detail="No HarvestAI account found for this email. Please create an account and choose your role first.",
            )
        if explicit_role and explicit_role not in SELF_REGISTER_ROLES:
            raise HTTPException(status_code=400, detail="Invalid role")
        role = db.query(Role).filter(Role.name == requested_role).first()
        if not role:
            raise HTTPException(status_code=400, detail="Invalid role")
        user = User(
            email=email,
            phone="",
            full_name=(payload.full_name or fb_user.get("displayName") or email.split("@")[0]).strip(),
            password_hash=hash_password(secrets.token_urlsafe(24)),
            role_id=role.id,
            is_active=True,
            is_verified=bool(fb_user.get("emailVerified")),
            preferred_language=payload.preferred_language,
        )
        db.add(user)
        db.flush()
        _provision_minimal_profile(db, user, requested_role)
        db.commit()
        db.refresh(user)
        audit(db, user, "user_registered_firebase_email", "user", user.id, f"Role: {requested_role}", client_ip(request))
        db.commit()
    else:
        if explicit_role and user.role_name != requested_role:
            raise HTTPException(
                status_code=409,
                detail=f"This email is already registered as '{user.role_name}'. One account cannot hold multiple roles.",
            )
        if not user.is_active:
            raise HTTPException(status_code=403, detail="This account has been deactivated.")
        if fb_user.get("emailVerified"):
            user.is_verified = True
        user.last_login_at = utcnow()
        db.commit()
        db.refresh(user)

    return _token_response(user)


@router.post("/google")
def google_sign_in(payload: GoogleAuthRequest, request: Request, db: Session = Depends(get_db)):
    if not settings.GOOGLE_CLIENT_ID:
        raise HTTPException(status_code=503, detail="Google Sign-In is not configured on this server.")
    try:
        resp = httpx.get(
            "https://oauth2.googleapis.com/tokeninfo",
            params={"id_token": payload.id_token},
            timeout=10.0,
        )
        if resp.status_code != 200:
            raise HTTPException(status_code=401, detail="Invalid Google ID token.")
        info = resp.json()
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=502, detail="Could not verify Google token.")

    if info.get("aud") != settings.GOOGLE_CLIENT_ID:
        raise HTTPException(status_code=401, detail="Google token audience mismatch.")
    email = (info.get("email") or "").strip().lower()
    if not email or info.get("email_verified") not in {"true", True}:
        raise HTTPException(status_code=401, detail="Google account email is not verified.")

    explicit_role = (payload.role or "").strip().lower()
    requested_role = explicit_role if explicit_role in SELF_REGISTER_ROLES else ""

    user = db.query(User).filter(User.email == email).first()
    if not user:
        if not payload.allow_signup:
            raise HTTPException(
                status_code=404,
                detail="No HarvestAI account found for this Google email. Please create an account and choose your role first.",
            )
        if not requested_role:
            raise HTTPException(status_code=400, detail="Please select an account role before signing up.")
        role = db.query(Role).filter(Role.name == requested_role).first()
        if not role:
            raise HTTPException(status_code=400, detail="Invalid role")
        user = User(
            email=email,
            phone="",
            full_name=(info.get("name") or email.split("@")[0]).strip(),
            password_hash=hash_password(secrets.token_urlsafe(24)),
            role_id=role.id,
            is_active=True,
            is_verified=False,
            preferred_language=payload.preferred_language,
        )
        db.add(user)
        db.flush()
        _provision_minimal_profile(db, user, requested_role)
        db.commit()
        db.refresh(user)
        audit(db, user, "user_registered_google", "user", user.id, f"Role: {requested_role}", client_ip(request))
        db.commit()
    else:
        if explicit_role and user.role_name != requested_role:
            raise HTTPException(
                status_code=409,
                detail=f"This Google account is already registered as '{user.role_name}'. One account cannot hold multiple roles.",
            )
        if not user.is_active:
            raise HTTPException(status_code=403, detail="This account has been deactivated.")
        user.last_login_at = utcnow()
        db.commit()
        db.refresh(user)

    return _token_response(user)



@router.post("/verify-aadhaar")
def verify_aadhaar(
    request: Request,
    payload: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Verify user's 12-digit Aadhaar using Verhoeff checksum + keyed HMAC duplicate guard."""
    consent = bool(payload.get("consent"))
    if not consent:
        raise HTTPException(
            status_code=400,
            detail="Explicit consent is required for privacy-preserving Aadhaar verification.",
        )
    ok, result = validate_aadhaar_format(str(payload.get("aadhaar_number") or ""))
    if not ok:
        raise HTTPException(status_code=400, detail=result)

    digits = result
    digest = aadhaar_hmac(digits)
    if current_user.aadhaar_hash == digest and current_user.aadhaar_verified_at:
        return {
            "message": "Aadhaar is already verified for this account.",
            "user": serialize_user(current_user),
        }

    existing = (
        db.query(User)
        .filter(User.aadhaar_hash == digest, User.id != current_user.id)
        .first()
    )
    if existing:
        audit(
            db,
            current_user,
            "aadhaar_duplicate_blocked",
            "user",
            current_user.id,
            "Blocked duplicate Aadhaar verification attempt",
            client_ip(request),
        )
        db.commit()
        raise HTTPException(
            status_code=409,
            detail="This Aadhaar number is already linked to another HarvestAI account. Duplicate accounts are not permitted.",
        )

    current_user.aadhaar_hash = digest
    current_user.aadhaar_last4 = digits[-4:]
    current_user.aadhaar_verified_at = utcnow()
    current_user.is_verified = True
    db.flush()
    audit(
        db,
        current_user,
        "aadhaar_verified",
        "user",
        current_user.id,
        f"Verified Aadhaar ending in {digits[-4:]}",
        client_ip(request),
    )
    db.commit()
    db.refresh(current_user)
    return {
        "message": f"Aadhaar XXXX XXXX {digits[-4:]} verified successfully.",
        "user": serialize_user(current_user),
    }
