"""Security hardening tests: rate limits, secrets, reset tokens, JWTs, headers, uploads."""
from datetime import timedelta

import jwt
import pytest
from pydantic import ValidationError

from app.core.config import DEV_SECRET_KEY, Settings, settings
from app.core.rate_limit import reset_rate_limits
from app.core.security import create_access_token, hash_reset_token
from app.db.base import utcnow
from app.db.session import SessionLocal
from app.models import PasswordResetToken, User
from tests.conftest import auth_headers, unique_email


def create_listing(client, headers):
    crops = client.get("/api/catalog/crops", params={"q": "Tomato"}).json()
    crop = next(c for c in crops if c["name"] == "Tomato")
    response = client.post(
        "/api/listings",
        headers=headers,
        json={
            "crop_id": crop["id"],
            "title": "Security upload test lot",
            "quantity_available": 50,
            "expected_price": 25,
            "min_order_quantity": 1,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_auth_rate_limit_returns_429_and_retry_after(client):
    previous = settings.AUTH_RATE_LIMIT_PER_MINUTE
    try:
        settings.AUTH_RATE_LIMIT_PER_MINUTE = 2
        reset_rate_limits()
        payload = {"email": "farmer1@harvestai.demo", "password": "wrong-password"}
        assert client.post("/api/auth/login", json=payload).status_code == 401
        assert client.post("/api/auth/login", json=payload).status_code == 401
        limited = client.post("/api/auth/login", json=payload)
        assert limited.status_code == 429
        assert "Too many requests" in limited.json()["detail"]
        assert int(limited.headers["Retry-After"]) >= 1
        assert limited.headers["X-Content-Type-Options"] == "nosniff"
    finally:
        settings.AUTH_RATE_LIMIT_PER_MINUTE = previous
        reset_rate_limits()


def test_general_rate_limit_is_per_route(client):
    previous = settings.RATE_LIMIT_PER_MINUTE
    try:
        settings.RATE_LIMIT_PER_MINUTE = 2
        reset_rate_limits()
        assert client.get("/api/catalog/crops").status_code == 200
        assert client.get("/api/catalog/crops").status_code == 200
        limited = client.get("/api/catalog/crops")
        assert limited.status_code == 429
        # A different route remains usable under the per-route limiter.
        assert client.get("/api/auth/demo-accounts").status_code == 200
    finally:
        settings.RATE_LIMIT_PER_MINUTE = previous
        reset_rate_limits()


def test_production_configuration_validation(monkeypatch):
    monkeypatch.delenv("DEMO_DATA", raising=False)
    with pytest.raises(ValidationError):
        Settings(ENVIRONMENT="production", SECRET_KEY=DEV_SECRET_KEY)
    with pytest.raises(ValidationError):
        Settings(ENVIRONMENT="production", SECRET_KEY="short")
    valid = Settings(ENVIRONMENT="production", SECRET_KEY="a-secure-random-production-key-1234567890")
    assert valid.is_production is True
    assert valid.DEMO_DATA is False
    with pytest.raises(ValidationError, match="DEMO_DATA must be false"):
        Settings(ENVIRONMENT="production", SECRET_KEY="a-secure-random-production-key-1234567890", DEMO_DATA=True)
    development = Settings(ENVIRONMENT="development", SECRET_KEY=DEV_SECRET_KEY)
    assert development.is_production is False
    assert development.DEMO_DATA is True


def test_reset_token_hidden_when_debug_disabled_or_in_production(client):
    email = unique_email("hidden-reset")
    created = client.post(
        "/api/auth/register",
        json={"role": "buyer", "email": email, "password": "InitialPass@1", "full_name": "Hidden Reset"},
    )
    assert created.status_code == 201
    previous_debug, previous_environment = settings.DEBUG, settings.ENVIRONMENT
    try:
        settings.DEBUG = False
        response = client.post("/api/auth/forgot-password", json={"email": email})
        assert response.status_code == 200
        assert "dev_reset_token" not in response.json()
        assert "dev_reset_token" not in response.text

        settings.DEBUG = True
        settings.ENVIRONMENT = "production"
        response = client.post("/api/auth/forgot-password", json={"email": email})
        assert response.status_code == 200
        assert "dev_reset_token" not in response.json()
    finally:
        settings.DEBUG = previous_debug
        settings.ENVIRONMENT = previous_environment


def test_expired_reset_token_is_rejected(client):
    email = unique_email("expired-reset")
    client.post(
        "/api/auth/register",
        json={"role": "buyer", "email": email, "password": "InitialPass@1", "full_name": "Expired Reset"},
    )
    forgot = client.post("/api/auth/forgot-password", json={"email": email})
    token = forgot.json()["dev_reset_token"]
    db = SessionLocal()
    try:
        record = db.query(PasswordResetToken).filter(PasswordResetToken.token_hash == hash_reset_token(token)).first()
        assert record is not None
        record.expires_at = utcnow() - timedelta(minutes=1)
        db.commit()
    finally:
        db.close()
    reset = client.post("/api/auth/reset-password", json={"token": token, "new_password": "AfterReset@1"})
    assert reset.status_code == 400


def test_jwt_signature_expiration_and_inactive_account(client):
    response = client.post(
        "/api/auth/register",
        json={"role": "farmer", "email": unique_email("jwt"), "password": "InitialPass@1", "full_name": "JWT Tester"},
    )
    body = response.json()
    token = body["access_token"]
    user_id = body["user"]["id"]
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token[:-2]}xx"}).status_code == 401

    expired = jwt.encode(
        {"sub": str(user_id), "role": "farmer", "type": "access", "exp": utcnow() - timedelta(minutes=1)},
        settings.SECRET_KEY,
        algorithm=settings.ALGORITHM,
    )
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {expired}"}).status_code == 401

    db = SessionLocal()
    try:
        user = db.get(User, user_id)
        user.is_active = False
        db.commit()
    finally:
        db.close()
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_security_headers(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert response.headers["X-Frame-Options"] == "DENY"
    assert response.headers["Referrer-Policy"] == "strict-origin-when-cross-origin"
    assert "default-src 'none'" in response.headers["Content-Security-Policy"]
    assert "Strict-Transport-Security" not in response.headers
    https = client.get("/api/health", headers={"X-Forwarded-Proto": "https"})
    assert https.headers["Strict-Transport-Security"].startswith("max-age=")


def test_upload_magic_bytes_mime_size_and_ownership(client, farmer_headers, farmer2_headers):
    listing = create_listing(client, farmer_headers)
    url = f"/api/listings/{listing['id']}/images"
    fake = ("fake.png", b"this is not an image", "image/png")
    rejected = client.post(url, headers=farmer_headers, files={"file": fake})
    assert rejected.status_code == 400
    assert "valid JPEG, PNG or WebP" in rejected.json()["detail"]

    mismatch = client.post(
        url,
        headers=farmer_headers,
        files={"file": ("fake.png", b"\x89PNG\r\n\x1a\n" + b"payload", "image/jpeg")},
    )
    assert mismatch.status_code == 400
    assert "does not match" in mismatch.json()["detail"]

    unauthorized = client.post(url, files={"file": ("x.png", b"\x89PNG\r\n\x1a\n" + b"payload", "image/png")})
    assert unauthorized.status_code == 401
    wrong_owner = client.post(
        url,
        headers=farmer2_headers,
        files={"file": ("x.png", b"\x89PNG\r\n\x1a\n" + b"payload", "image/png")},
    )
    assert wrong_owner.status_code == 403

    valid = client.post(
        url,
        headers=farmer_headers,
        files={"file": ("../../unsafe-name.png", b"\x89PNG\r\n\x1a\n" + b"payload", "image/png")},
    )
    assert valid.status_code == 201, valid.text
    image_url = valid.json()["url"]
    assert image_url.startswith("/uploads/listing_")
    assert image_url.endswith(".png")
    assert "unsafe-name" not in image_url
    assert ".." not in image_url

    previous_limit = settings.MAX_UPLOAD_MB
    try:
        settings.MAX_UPLOAD_MB = 0
        too_large = client.post(
            url,
            headers=farmer_headers,
            files={"file": ("large.png", b"\x89PNG\r\n\x1a\n" + b"payload", "image/png")},
        )
        assert too_large.status_code == 413
    finally:
        settings.MAX_UPLOAD_MB = previous_limit
