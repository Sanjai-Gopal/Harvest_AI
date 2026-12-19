"""Admin overview, audited management actions and database-backed analytics."""
from datetime import date, datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.deps import client_ip, require_roles
from app.core.roles import RoleName
from app.core.services import audit, get_or_404, notify, paginate, serialize_order, serialize_user
from app.db.base import utcnow
from app.db.session import get_db
from app.models import (
    AuditLog,
    Order,
    PriceRecord,
    ProduceListing,
    PurchaseRequest,
    Role,
    StorageBooking,
    StorageFacility,
    SurplusAlert,
    SystemSetting,
    TransportBooking,
    TransportProvider,
    User,
    Vehicle,
)
from app.schemas import AdminProviderUpdate, AdminStorageFacilityUpdate, AdminUserUpdate, SettingUpdate
from app.services.logistics import (
    normalize_storage_status,
    normalize_transport_status,
    serialize_storage_booking,
    serialize_storage_facility,
    serialize_transport_booking,
    serialize_transport_provider,
)

router = APIRouter(prefix="/admin", tags=["admin"])


def _count(db: Session, model, *filters) -> int:
    return int(db.query(func.count(model.id)).filter(*filters).scalar() or 0)


@router.get("/overview")
def admin_overview(
    _: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Aggregate persisted marketplace activity for the admin dashboard.

    Every number is a live ``COUNT``/``SUM`` over database rows; demo rows are
    counted separately so real activity is never mixed with seeded examples.
    """
    completed_value = (
        db.query(func.coalesce(func.sum(Order.total_amount), 0.0))
        .filter(Order.status == "completed")
        .scalar()
        or 0.0
    )
    counts = {
        "users": _count(db, User),
        "active_users": _count(db, User, User.is_active.is_(True)),
        "farmers": _count(db, User, User.role.has(Role.name == "farmer")),
        "buyers": _count(db, User, User.role.has(Role.name.in_(["buyer", "wholesaler", "retailer", "processor"]))),
        "listings": _count(db, ProduceListing),
        "active_listings": _count(db, ProduceListing, ProduceListing.availability_status == "available"),
        "demo_listings": _count(db, ProduceListing, ProduceListing.is_demo.is_(True)),
        "purchase_requests": _count(db, PurchaseRequest),
        "pending_requests": _count(db, PurchaseRequest, PurchaseRequest.status == "pending"),
        "orders": _count(db, Order),
        "completed_orders": _count(db, Order, Order.status == "completed"),
        "demo_orders": _count(db, Order, Order.is_demo.is_(True)),
        "completed_order_value": round(float(completed_value), 2),
        "price_records": _count(db, PriceRecord),
        "synthetic_price_records": _count(db, PriceRecord, PriceRecord.is_demo.is_(True)),
        "surplus_alerts": _count(db, SurplusAlert),
        "storage_facilities": _count(db, StorageFacility),
        "transport_providers": _count(db, TransportProvider),
    }

    recent_listings = [
        {
            "id": row.id,
            "title": row.title,
            "crop": row.crop.name if row.crop else "",
            "farmer": row.farmer.full_name if row.farmer else "",
            "availability_status": row.availability_status,
            "quantity_remaining": row.quantity_remaining,
            "unit": row.unit,
            "expected_price": row.expected_price,
            "is_demo": row.is_demo,
            "created_at": row.created_at.isoformat() if row.created_at else None,
        }
        for row in db.query(ProduceListing).order_by(ProduceListing.id.desc()).limit(8).all()
    ]

    recent_orders = [
        {
            "id": row.id,
            "order_number": row.order_number,
            "status": row.status,
            "payment_status": row.payment_status,
            "total_amount": row.total_amount,
            "currency": row.currency,
            "buyer": row.buyer.full_name if row.buyer else "",
            "farmer": row.farmer.full_name if row.farmer else "",
            "is_demo": row.is_demo,
            "created_at": row.created_at.isoformat() if row.created_at else None,
        }
        for row in db.query(Order).order_by(Order.id.desc()).limit(8).all()
    ]

    recent_audit = [
        {
            "id": row.id,
            "action": row.action,
            "entity_type": row.entity_type,
            "entity_id": row.entity_id,
            "detail": row.detail,
            "actor": row.user.full_name if row.user else "system",
            "actor_role": row.user.role_name if row.user else "",
            "created_at": row.created_at.isoformat() if row.created_at else None,
        }
        for row in db.query(AuditLog).order_by(AuditLog.id.desc()).limit(15).all()
    ]

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "demo_data_enabled": settings.DEMO_DATA,
        "counts": counts,
        "recent_listings": recent_listings,
        "recent_orders": recent_orders,
        "recent_audit": recent_audit,
    }


# ---------------------------------------------------------------------------
# User, audit-log and system-setting administration
# ---------------------------------------------------------------------------
@router.get("/users")
def list_users(
    q: Optional[str] = None,
    role: Optional[str] = None,
    is_active: Optional[bool] = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    query = db.query(User)
    if q:
        like = f"%{q.strip()}%"
        query = query.filter(or_(User.email.ilike(like), User.full_name.ilike(like)))
    if role:
        query = query.filter(User.role.has(Role.name == role))
    if is_active is not None:
        query = query.filter(User.is_active.is_(is_active))
    query = query.order_by(User.created_at.desc())
    result = paginate(query, page, page_size)
    result["items"] = [serialize_user(user) for user in result["items"]]
    return result


@router.patch("/users/{user_id}")
def update_user(
    user_id: int,
    payload: AdminUserUpdate,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    target = get_or_404(db, User, user_id, "User")
    data = payload.model_dump(exclude_unset=True)
    if not data:
        raise HTTPException(status_code=400, detail="Provide at least one field to update")
    if target.id == admin.id and (data.get("is_active") is False or (data.get("role") and data["role"] != "admin")):
        raise HTTPException(status_code=400, detail="You cannot deactivate or demote your own administrator account")
    removes_admin = target.role_name == RoleName.ADMIN.value and (
        data.get("is_active") is False or (data.get("role") and data["role"] != "admin")
    )
    if removes_admin:
        other_admins = (
            db.query(User)
            .join(Role, User.role_id == Role.id)
            .filter(User.id != target.id, User.is_active.is_(True), Role.name == "admin")
            .count()
        )
        if other_admins == 0:
            raise HTTPException(status_code=400, detail="At least one active administrator account is required")
    if data.get("role"):
        role_name = data["role"].strip().lower()
        role = db.query(Role).filter(Role.name == role_name).first()
        if not role:
            raise HTTPException(status_code=400, detail="Invalid role")
        target.role_id = role.id
    if data.get("is_active") is not None:
        target.is_active = data["is_active"]
    if data.get("is_verified") is not None:
        target.is_verified = data["is_verified"]
    db.commit()
    detail = ", ".join(f"{key}={value}" for key, value in data.items())
    audit(db, admin, "admin_user_updated", "user", target.id, detail, client_ip(request))
    if target.id != admin.id:
        notify(db, target.id, "Account updated by administrator", f"Your HarvestAI account was updated: {detail}.", "system", "/notifications")
    db.commit()
    db.refresh(target)
    return serialize_user(target)


@router.get("/audit-logs")
def list_audit_logs(
    action: Optional[str] = None,
    entity_type: Optional[str] = None,
    user_id: Optional[int] = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=30, ge=1, le=100),
    _: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    query = db.query(AuditLog)
    if action:
        query = query.filter(AuditLog.action.ilike(f"%{action.strip()}%"))
    if entity_type:
        query = query.filter(AuditLog.entity_type == entity_type)
    if user_id:
        query = query.filter(AuditLog.user_id == user_id)
    query = query.order_by(AuditLog.created_at.desc())
    result = paginate(query, page, page_size)
    result["items"] = [
        {
            "id": row.id,
            "action": row.action,
            "entity_type": row.entity_type,
            "entity_id": row.entity_id,
            "detail": row.detail,
            "ip_address": row.ip_address,
            "actor": row.user.full_name if row.user else "system",
            "actor_role": row.user.role_name if row.user else "",
            "created_at": row.created_at.isoformat() if row.created_at else None,
        }
        for row in result["items"]
    ]
    return result


def _serialize_setting(setting: SystemSetting) -> dict:
    return {
        "id": setting.id,
        "key": setting.key,
        "value": setting.value,
        "description": setting.description,
        "updated_by": setting.updated_by,
        "created_at": setting.created_at.isoformat() if setting.created_at else None,
        "updated_at": setting.updated_at.isoformat() if setting.updated_at else None,
    }


@router.get("/settings")
def list_settings(
    _: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    return {"items": [_serialize_setting(s) for s in db.query(SystemSetting).order_by(SystemSetting.key).all()]}


@router.patch("/settings/{key}")
def update_setting(
    key: str,
    payload: SettingUpdate,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    key = key.strip().lower()
    if not key or len(key) > 80:
        raise HTTPException(status_code=400, detail="Invalid setting key")
    value = payload.value.strip()
    if key == "platform_fee_percent":
        try:
            fee = float(value)
        except ValueError:
            raise HTTPException(status_code=400, detail="Platform fee must be a number")
        if not 0 <= fee <= 100:
            raise HTTPException(status_code=400, detail="Platform fee must be between 0 and 100")
    elif key == "max_upload_mb":
        try:
            size = int(value)
        except ValueError:
            raise HTTPException(status_code=400, detail="Upload size must be a whole number")
        if not 1 <= size <= 50:
            raise HTTPException(status_code=400, detail="Upload size must be between 1 and 50 MB")
    elif key == "default_language" and value not in {"en", "ta", "hi", "bn"}:
        raise HTTPException(status_code=400, detail="Language must be en, ta, hi or bn")
    elif key == "maintenance_mode" and value.lower() not in {"true", "false"}:
        raise HTTPException(status_code=400, detail="Maintenance mode must be true or false")
    setting = db.query(SystemSetting).filter(SystemSetting.key == key).first()
    if not setting:
        setting = SystemSetting(key=key, value=value, description=payload.description or "", updated_by=admin.id)
        db.add(setting)
    else:
        setting.value = value
        if payload.description is not None:
            setting.description = payload.description
        setting.updated_by = admin.id
    db.commit()
    audit(db, admin, "admin_setting_updated", "system_setting", key, f"value={value}", client_ip(request))
    db.commit()
    db.refresh(setting)
    return _serialize_setting(setting)


# ---------------------------------------------------------------------------
# Storage, transport and order administration
# ---------------------------------------------------------------------------
@router.get("/storage/facilities")
def admin_storage_facilities(
    q: Optional[str] = None,
    is_active: Optional[bool] = None,
    is_verified: Optional[bool] = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    query = db.query(StorageFacility)
    if q:
        like = f"%{q.strip()}%"
        query = query.filter(or_(StorageFacility.name.ilike(like), StorageFacility.district.ilike(like)))
    if is_active is not None:
        query = query.filter(StorageFacility.is_active.is_(is_active))
    if is_verified is not None:
        query = query.filter(StorageFacility.is_verified.is_(is_verified))
    query = query.order_by(StorageFacility.created_at.desc())
    result = paginate(query, page, page_size)
    result["items"] = [serialize_storage_facility(f) for f in result["items"]]
    return result


@router.patch("/storage/facilities/{facility_id}")
def admin_update_storage_facility(
    facility_id: int,
    payload: AdminStorageFacilityUpdate,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    # Reuse the owner/admin capacity rules; admins may additionally verify.
    from app.api.routes.storage import update_facility

    return update_facility(facility_id, payload, request, admin, db)


@router.get("/storage/bookings")
def admin_storage_bookings(
    status: Optional[str] = None,
    facility_id: Optional[int] = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    query = db.query(StorageBooking)
    if status:
        normalized = normalize_storage_status(status)
        aliases = [normalized] + (["active"] if normalized == "checked_in" else [])
        query = query.filter(StorageBooking.status.in_(aliases))
    if facility_id:
        query = query.filter(StorageBooking.facility_id == facility_id)
    query = query.order_by(StorageBooking.created_at.desc())
    result = paginate(query, page, page_size)
    result["items"] = [serialize_storage_booking(b) for b in result["items"]]
    return result


@router.get("/transport/providers")
def admin_transport_providers(
    q: Optional[str] = None,
    is_active: Optional[bool] = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    query = db.query(TransportProvider)
    if q:
        query = query.filter(TransportProvider.company_name.ilike(f"%{q.strip()}%"))
    if is_active is not None:
        query = query.filter(TransportProvider.is_active.is_(is_active))
    query = query.order_by(TransportProvider.created_at.desc())
    result = paginate(query, page, page_size)
    result["items"] = [serialize_transport_provider(p, include_vehicles=False) for p in result["items"]]
    return result


@router.patch("/transport/providers/{provider_id}")
def admin_update_transport_provider(
    provider_id: int,
    payload: AdminProviderUpdate,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    provider = get_or_404(db, TransportProvider, provider_id, "Transport provider")
    data = payload.model_dump(exclude_unset=True)
    if not data:
        raise HTTPException(status_code=400, detail="Provide at least one field to update")
    for key, value in data.items():
        if value is not None:
            setattr(provider, key, value)
    db.commit()
    detail = ", ".join(f"{key}={value}" for key, value in data.items())
    audit(db, admin, "admin_transport_provider_updated", "transport_provider", provider.id, detail, client_ip(request))
    notify(db, provider.user_id, "Transport provider profile reviewed", f"An administrator updated your provider profile: {detail}.", "system", "/transport/provider")
    db.commit()
    db.refresh(provider)
    return serialize_transport_provider(provider)


@router.get("/transport/bookings")
def admin_transport_bookings(
    status: Optional[str] = None,
    provider_id: Optional[int] = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    query = db.query(TransportBooking)
    if status:
        normalized = normalize_transport_status(status)
        aliases = [normalized] + (["assigned"] if normalized == "pickup_assigned" else [])
        query = query.filter(TransportBooking.status.in_(aliases))
    if provider_id:
        query = query.filter(TransportBooking.provider_id == provider_id)
    query = query.order_by(TransportBooking.created_at.desc())
    result = paginate(query, page, page_size)
    result["items"] = [serialize_transport_booking(b, include_events=False) for b in result["items"]]
    return result


@router.get("/orders")
def admin_orders(
    status: Optional[str] = None,
    q: Optional[str] = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    query = db.query(Order)
    if status:
        query = query.filter(Order.status == status)
    if q:
        like = f"%{q.strip()}%"
        query = query.filter(or_(Order.order_number.ilike(like), Order.delivery_address.ilike(like)))
    query = query.order_by(Order.created_at.desc())
    result = paginate(query, page, page_size)
    result["items"] = [serialize_order(order) for order in result["items"]]
    return result


@router.get("/orders/{order_id}")
def admin_order_detail(
    order_id: int,
    _: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    return serialize_order(get_or_404(db, Order, order_id, "Order"))


# ---------------------------------------------------------------------------
# Demand, surplus and logistics analytics
# ---------------------------------------------------------------------------
def _status_counts(items, normalizer=lambda value: value) -> dict[str, int]:
    counts: dict[str, int] = {}
    for item in items:
        key = normalizer(item.status)
        counts[key] = counts.get(key, 0) + 1
    return counts


@router.get("/analytics")
def admin_analytics(
    _: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    requests = db.query(PurchaseRequest).all()
    orders = db.query(Order).all()
    demand_by_crop: dict[str, dict] = {}
    for pr in requests:
        crop = pr.listing.crop.name if pr.listing and pr.listing.crop else "Unknown"
        row = demand_by_crop.setdefault(crop, {"crop": crop, "requests": 0, "requested_quantity": 0.0, "unit": pr.unit})
        row["requests"] += 1
        row["requested_quantity"] += float(pr.requested_quantity or 0)
    for row in demand_by_crop.values():
        row["requested_quantity"] = round(row["requested_quantity"], 2)
    order_demand: dict[str, dict] = {}
    for order in orders:
        if order.status == "cancelled":
            continue
        for item in order.items:
            row = order_demand.setdefault(item.crop_name, {"crop": item.crop_name, "ordered_quantity": 0.0, "unit": item.unit, "orders": 0})
            row["ordered_quantity"] += float(item.quantity or 0)
    # Count distinct orders per crop rather than counting multiple items twice.
    for crop_name, row in order_demand.items():
        row["orders"] = sum(
            1 for order in orders if order.status != "cancelled" and any(i.crop_name == crop_name for i in order.items)
        )
        row["ordered_quantity"] = round(row["ordered_quantity"], 2)

    alerts = db.query(SurplusAlert).all()
    active_alerts = [a for a in alerts if a.status == "active" and a.urgency_date >= date.today()]
    surplus = {
        "total_alerts": len(alerts),
        "active_alerts": len(active_alerts),
        "claimed_alerts": sum(1 for a in alerts if a.status == "claimed"),
        "demo_alerts": sum(1 for a in alerts if a.is_demo),
        "live_alerts": sum(1 for a in alerts if not a.is_demo),
        "quantity_at_risk": round(sum(float(a.quantity or 0) for a in active_alerts), 2),
        "discounted_value_at_risk": round(sum(float(a.quantity or 0) * float(a.discounted_price or 0) for a in active_alerts), 2),
    }

    facilities = db.query(StorageFacility).all()
    storage_bookings = db.query(StorageBooking).all()
    total_capacity = sum(float(f.total_capacity_tonnes or 0) for f in facilities)
    available_capacity = sum(float(f.available_capacity_tonnes or 0) for f in facilities)
    occupied_capacity = max(0.0, total_capacity - available_capacity)
    storage = {
        "facilities": len(facilities),
        "active_facilities": sum(1 for f in facilities if f.is_active),
        "total_capacity_tonnes": round(total_capacity, 2),
        "available_capacity_tonnes": round(available_capacity, 2),
        "occupied_capacity_tonnes": round(occupied_capacity, 2),
        "utilization_pct": round(occupied_capacity / total_capacity * 100, 1) if total_capacity else 0.0,
        "bookings": len(storage_bookings),
        "demo_bookings": sum(1 for b in storage_bookings if b.is_demo),
        "live_bookings": sum(1 for b in storage_bookings if not b.is_demo),
        "status_counts": _status_counts(storage_bookings, normalize_storage_status),
        "booked_value": round(sum(float(b.total_cost or 0) for b in storage_bookings if normalize_storage_status(b.status) in {"confirmed", "checked_in", "completed"}), 2),
    }

    providers = db.query(TransportProvider).all()
    vehicles = db.query(Vehicle).all()
    transport_bookings = db.query(TransportBooking).all()
    transport = {
        "providers": len(providers),
        "active_providers": sum(1 for p in providers if p.is_active),
        "vehicles": len(vehicles),
        "available_vehicles": sum(1 for v in vehicles if v.is_available),
        "refrigerated_vehicles": sum(1 for v in vehicles if v.refrigerated),
        "bookings": len(transport_bookings),
        "demo_bookings": sum(1 for b in transport_bookings if b.is_demo),
        "live_bookings": sum(1 for b in transport_bookings if not b.is_demo),
        "status_counts": _status_counts(transport_bookings, normalize_transport_status),
        "delivered_value": round(sum(float(b.estimated_cost or 0) for b in transport_bookings if normalize_transport_status(b.status) == "delivered"), 2),
    }
    return {
        "generated_at": utcnow().isoformat(),
        "demand": {
            "purchase_requests": len(requests),
            "demo_requests": sum(1 for pr in requests if pr.is_demo),
            "live_requests": sum(1 for pr in requests if not pr.is_demo),
            "status_counts": _status_counts(requests),
            "orders": len(orders),
            "demo_orders": sum(1 for o in orders if o.is_demo),
            "live_orders": sum(1 for o in orders if not o.is_demo),
            "order_status_counts": _status_counts(orders),
            "top_requested_crops": sorted(demand_by_crop.values(), key=lambda row: -row["requested_quantity"])[:10],
            "top_ordered_crops": sorted(order_demand.values(), key=lambda row: -row["ordered_quantity"])[:10],
        },
        "surplus": surplus,
        "storage": storage,
        "transport": transport,
        "booking_statistics": {
            "storage_bookings": len(storage_bookings),
            "transport_bookings": len(transport_bookings),
            "total_bookings": len(storage_bookings) + len(transport_bookings),
            "pending_storage_requests": sum(1 for b in storage_bookings if b.status == "requested"),
            "pending_transport_requests": sum(1 for b in transport_bookings if b.status == "requested"),
        },
        "provenance_note": (
            "All figures are counts/sums of current database rows. 'Demo' rows are seeded examples; 'live' rows were "
            "created through the running application. Estimated booking/delivery values are not verified payments or impact metrics."
        ),
    }
