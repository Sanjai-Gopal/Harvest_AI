"""Administrative writes, audit visibility and private notification tests."""
from datetime import date, timedelta

from tests.conftest import auth_headers, unique_email


def register_user(client, role="buyer", prefix="admin-test"):
    email = unique_email(prefix)
    response = client.post(
        "/api/auth/register",
        json={"role": role, "email": email, "password": "StrongPass@1", "full_name": "Admin Test User"},
    )
    assert response.status_code == 201, response.text
    body = response.json()
    return email, body["user"], {"Authorization": f"Bearer {body['access_token']}"}


def test_admin_management_endpoints_require_admin(client, farmer_headers):
    for path in [
        "/api/admin/users",
        "/api/admin/settings",
        "/api/admin/audit-logs",
        "/api/admin/storage/facilities",
        "/api/admin/storage/bookings",
        "/api/admin/transport/providers",
        "/api/admin/transport/bookings",
        "/api/admin/orders",
        "/api/admin/analytics",
    ]:
        assert client.get(path).status_code == 401, path
        assert client.get(path, headers=farmer_headers).status_code == 403, path


def test_admin_user_activation_verification_role_and_audit(client, admin_headers):
    email, user, headers = register_user(client)
    admin_id = client.get("/api/auth/me", headers=admin_headers).json()["id"]
    verified = client.patch(f"/api/admin/users/{user['id']}", headers=admin_headers, json={"is_verified": True})
    assert verified.status_code == 200, verified.text
    assert verified.json()["is_verified"] is True

    deactivated = client.patch(f"/api/admin/users/{user['id']}", headers=admin_headers, json={"is_active": False})
    assert deactivated.status_code == 200, deactivated.text
    assert deactivated.json()["is_active"] is False
    assert client.get("/api/auth/me", headers=headers).status_code == 401
    login = client.post("/api/auth/login", json={"email": email, "password": "StrongPass@1"})
    assert login.status_code == 403

    changed = client.patch(
        f"/api/admin/users/{user['id']}", headers=admin_headers, json={"is_active": True, "role": "retailer"}
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["is_active"] is True
    assert changed.json()["role"] == "retailer"

    self_lockout = client.patch(f"/api/admin/users/{admin_id}", headers=admin_headers, json={"is_active": False})
    assert self_lockout.status_code == 400

    audit = client.get("/api/admin/audit-logs", headers=admin_headers, params={"action": "admin_user_updated", "page_size": 100})
    assert audit.status_code == 200
    assert any(item["entity_id"] == str(user["id"]) for item in audit.json()["items"])
    users = client.get("/api/admin/users", headers=admin_headers, params={"q": email})
    assert users.status_code == 200
    assert users.json()["total"] == 1
    assert "password_hash" not in users.text


def test_admin_settings_validation_and_audit(client, admin_headers):
    settings = client.get("/api/admin/settings", headers=admin_headers)
    assert settings.status_code == 200
    assert any(item["key"] == "platform_fee_percent" for item in settings.json()["items"])
    updated = client.patch(
        "/api/admin/settings/platform_fee_percent", headers=admin_headers, json={"value": "3", "description": "Test fee"}
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["value"] == "3"
    invalid = client.patch("/api/admin/settings/platform_fee_percent", headers=admin_headers, json={"value": "-1"})
    assert invalid.status_code == 400
    language = client.patch("/api/admin/settings/default_language", headers=admin_headers, json={"value": "bn"})
    assert language.status_code == 200, language.text
    assert language.json()["value"] == "bn"
    invalid_language = client.patch("/api/admin/settings/default_language", headers=admin_headers, json={"value": "xx"})
    assert invalid_language.status_code == 400
    restored = client.patch("/api/admin/settings/platform_fee_percent", headers=admin_headers, json={"value": "2"})
    assert restored.status_code == 200
    created = client.patch(
        "/api/admin/settings/test_notice", headers=admin_headers, json={"value": "hello", "description": "Test setting"}
    )
    assert created.status_code == 200, created.text
    audit = client.get("/api/admin/audit-logs", headers=admin_headers, params={"action": "admin_setting_updated"})
    assert any(item["entity_id"] == "platform_fee_percent" for item in audit.json()["items"])


def test_admin_facility_provider_booking_order_and_analytics(client, admin_headers, farmer_headers):
    storage_headers = auth_headers(client, "storage@harvestai.demo")
    facility = client.post(
        "/api/storage/facilities",
        headers=storage_headers,
        json={
            "name": "Admin Managed Facility",
            "facility_type": "dry",
            "district": "Thanjavur",
            "total_capacity_tonnes": 4,
            "price_per_tonne_month": 250,
            "suitable_crops": ["Paddy"],
        },
    )
    assert facility.status_code == 201, facility.text
    facility_id = facility.json()["id"]
    managed = client.patch(
        f"/api/admin/storage/facilities/{facility_id}", headers=admin_headers, json={"is_verified": True, "is_active": False}
    )
    assert managed.status_code == 200, managed.text
    assert managed.json()["is_verified"] is True
    assert managed.json()["is_active"] is False
    facilities = client.get("/api/admin/storage/facilities", headers=admin_headers, params={"is_active": False, "page_size": 100})
    assert any(item["id"] == facility_id for item in facilities.json()["items"])

    transport_headers = auth_headers(client, "transport@harvestai.demo")
    provider = client.get("/api/transport/provider/profile", headers=transport_headers).json()
    provider_update = client.patch(
        f"/api/admin/transport/providers/{provider['id']}", headers=admin_headers, json={"is_verified": True}
    )
    assert provider_update.status_code == 200, provider_update.text
    assert provider_update.json()["is_verified"] is True

    assert client.get("/api/admin/storage/bookings", headers=admin_headers).status_code == 200
    assert client.get("/api/admin/transport/bookings", headers=admin_headers).status_code == 200
    orders = client.get("/api/admin/orders", headers=admin_headers, params={"q": "HA-DEMO-1001"})
    assert orders.status_code == 200
    assert orders.json()["total"] == 1
    detail = client.get(f"/api/admin/orders/{orders.json()['items'][0]['id']}", headers=admin_headers)
    assert detail.status_code == 200

    analytics = client.get("/api/admin/analytics", headers=admin_headers)
    assert analytics.status_code == 200, analytics.text
    body = analytics.json()
    assert body["demand"]["purchase_requests"] >= 3
    assert body["demand"]["demo_requests"] >= 1
    assert body["demand"]["live_requests"] >= 0
    assert body["surplus"]["total_alerts"] >= 3
    assert body["storage"]["facilities"] >= 4
    assert body["storage"]["demo_bookings"] >= 2
    assert body["transport"]["providers"] >= 1
    assert body["transport"]["demo_bookings"] >= 3
    assert body["booking_statistics"]["total_bookings"] >= 5
    assert "not verified payments" in body["provenance_note"]


def test_notification_pagination_ownership_and_read_status(client, farmer2_headers):
    email, _, headers = register_user(client, role="farmer", prefix="notify-farmer")
    storage_headers = auth_headers(client, "storage@harvestai.demo")
    crops = client.get("/api/catalog/crops", params={"q": "Tomato"}).json()
    tomato = next(c for c in crops if c["name"] == "Tomato")
    start = date.today() + timedelta(days=1)
    booking = client.post(
        "/api/storage/bookings",
        headers=headers,
        json={
            "facility_id": 1,
            "crop_id": tomato["id"],
            "quantity_tonnes": 1,
            "start_date": start.isoformat(),
            "end_date": (start + timedelta(days=10)).isoformat(),
        },
    )
    assert booking.status_code == 201, booking.text
    booking_id = booking.json()["id"]

    # The provider owns the new-request notification; it is not leaked to the farmer.
    provider_notifications = client.get("/api/notifications", headers=storage_headers, params={"page_size": 100})
    assert provider_notifications.status_code == 200, provider_notifications.text
    assert any(
        item["title"] == "New storage booking request" for item in provider_notifications.json()["items"]
    ), provider_notifications.text
    farmer_before = client.get("/api/notifications", headers=headers)
    assert farmer_before.status_code == 200
    assert farmer_before.json()["total"] == 0
    assert client.get("/api/notifications/unread-count", headers=headers).json()["unread"] == 0

    confirmed = client.post(
        f"/api/storage/bookings/{booking_id}/status", headers=storage_headers, json={"action": "confirm"}
    )
    assert confirmed.status_code == 200, confirmed.text
    client.post(f"/api/storage/bookings/{booking_id}/status", headers=storage_headers, json={"action": "check_in"})
    client.post(f"/api/storage/bookings/{booking_id}/status", headers=storage_headers, json={"action": "complete"})

    unread = client.get("/api/notifications/unread-count", headers=headers)
    assert unread.json()["unread"] == 3
    page = client.get("/api/notifications", headers=headers, params={"page_size": 2, "page": 1})
    assert page.status_code == 200
    assert page.json()["total"] == 3
    assert len(page.json()["items"]) == 2
    assert page.json()["pages"] == 2
    notification = page.json()["items"][0]
    assert notification["link"] == "/storage"

    other_user = client.post(f"/api/notifications/{notification['id']}/read", headers=farmer2_headers)
    assert other_user.status_code == 404
    read = client.post(f"/api/notifications/{notification['id']}/read", headers=headers)
    assert read.status_code == 200
    assert read.json()["is_read"] is True
    assert client.get("/api/notifications/unread-count", headers=headers).json()["unread"] == 2

    all_read = client.post("/api/notifications/read-all", headers=headers)
    assert all_read.status_code == 200
    assert all_read.json()["updated"] == 2
    assert client.get("/api/notifications/unread-count", headers=headers).json()["unread"] == 0
    assert client.get("/api/notifications", headers=headers, params={"unread_only": True}).json()["total"] == 0
