"""Authentication, registration and profile tests."""
from datetime import date

from tests.conftest import DEMO_PASSWORD, auth_headers, unique_email


def test_health_and_demo_accounts(client):
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"
    assert health.json()["database"] == "ok"

    accounts = client.get("/api/auth/demo-accounts")
    assert accounts.status_code == 200
    roles = {a["role"] for a in accounts.json()["accounts"]}
    assert {"farmer", "buyer", "admin", "fpo_admin"} <= roles


def test_login_and_me(client):
    response = client.post(
        "/api/auth/login",
        json={"email": "farmer1@harvestai.demo", "password": DEMO_PASSWORD},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["user"]["role"] == "farmer"
    assert body["user"]["farmer_profile"]["farm_name"]

    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.status_code == 200
    assert me.json()["email"] == "farmer1@harvestai.demo"


def test_invalid_login_and_missing_token(client):
    bad = client.post("/api/auth/login", json={"email": "farmer1@harvestai.demo", "password": "wrong-password"})
    assert bad.status_code == 401

    unknown = client.post("/api/auth/login", json={"email": "nobody@harvestai.demo", "password": "whatever123"})
    assert unknown.status_code == 401

    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer not-a-real-token"}).status_code == 401


def test_register_new_farmer_and_buyer(client):
    farmer_email = unique_email("newfarmer")
    response = client.post(
        "/api/auth/register",
        json={
            "role": "farmer",
            "email": farmer_email,
            "password": "StrongPass@1",
            "full_name": "New Test Farmer",
            "phone": "9000012345",
            "farmer_profile": {"farm_name": "Test Farm", "village": "Testville", "district": "Thanjavur", "state": "Tamil Nadu"},
        },
    )
    assert response.status_code == 201, response.text
    assert response.json()["user"]["role"] == "farmer"
    assert response.json()["user"]["farmer_profile"]["farm_name"] == "Test Farm"

    duplicate = client.post(
        "/api/auth/register",
        json={"role": "buyer", "email": farmer_email, "password": "StrongPass@1", "full_name": "Duplicate User"},
    )
    assert duplicate.status_code == 409

    buyer_email = unique_email("newbuyer")
    buyer = client.post(
        "/api/auth/register",
        json={
            "role": "buyer",
            "email": buyer_email,
            "password": "StrongPass@2",
            "full_name": "New Test Buyer",
            "buyer_profile": {"business_name": "Test Traders", "city": "Madurai", "preferred_crops": "Tomato"},
        },
    )
    assert buyer.status_code == 201, buyer.text
    assert buyer.json()["user"]["role"] == "buyer"
    assert buyer.json()["user"]["buyer_profile"]["business_name"] == "Test Traders"


def test_self_register_admin_is_rejected(client):
    response = client.post(
        "/api/auth/register",
        json={"role": "admin", "email": unique_email("wannabe-admin"), "password": "StrongPass@3", "full_name": "Not Admin"},
    )
    assert response.status_code == 400


def test_register_validation(client):
    short_pw = client.post(
        "/api/auth/register",
        json={"role": "farmer", "email": unique_email("short"), "password": "short", "full_name": "Short Password"},
    )
    assert short_pw.status_code == 422

    bad_email = client.post(
        "/api/auth/register",
        json={"role": "farmer", "email": "not-an-email", "password": "StrongPass@4", "full_name": "Bad Email"},
    )
    assert bad_email.status_code == 422


def test_change_password_and_reauth(client):
    email = unique_email("chg")
    created = client.post(
        "/api/auth/register",
        json={"role": "farmer", "email": email, "password": "InitialPass@1", "full_name": "Password Changer"},
    )
    assert created.status_code == 201
    headers = {"Authorization": f"Bearer {created.json()['access_token']}"}

    wrong = client.post("/api/auth/change-password", json={"current_password": "bad", "new_password": "NewPass@123"}, headers=headers)
    assert wrong.status_code == 400

    changed = client.post("/api/auth/change-password", json={"current_password": "InitialPass@1", "new_password": "NewPass@123"}, headers=headers)
    assert changed.status_code == 200
    assert client.post("/api/auth/login", json={"email": email, "password": "InitialPass@1"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": email, "password": "NewPass@123"}).status_code == 200


def test_password_reset_flow(client):
    email = unique_email("reset")
    created = client.post(
        "/api/auth/register",
        json={"role": "buyer", "email": email, "password": "InitialPass@1", "full_name": "Reset Tester"},
    )
    assert created.status_code == 201

    forgot = client.post("/api/auth/forgot-password", json={"email": email})
    assert forgot.status_code == 200
    token = forgot.json().get("dev_reset_token")
    assert token, "development environment must return the reset token for testing"

    reset = client.post("/api/auth/reset-password", json={"token": token, "new_password": "AfterReset@1"})
    assert reset.status_code == 200

    assert client.post("/api/auth/login", json={"email": email, "password": "InitialPass@1"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": email, "password": "AfterReset@1"}).status_code == 200

    # Reset token must be single-use.
    reuse = client.post("/api/auth/reset-password", json={"token": token, "new_password": "Another@123"})
    assert reuse.status_code == 400


def test_update_profile(client):
    email = unique_email("profile")
    created = client.post(
        "/api/auth/register",
        json={
            "role": "buyer",
            "email": email,
            "password": "InitialPass@1",
            "full_name": "Profile Tester",
            "preferred_language": "bn",
        },
    )
    assert created.status_code == 201
    assert created.json()["user"]["preferred_language"] == "bn"
    headers = {"Authorization": f"Bearer {created.json()['access_token']}"}
    updated = client.patch("/api/auth/me", json={"full_name": "Renamed Tester", "preferred_language": "ta"}, headers=headers)
    assert updated.status_code == 200
    assert updated.json()["full_name"] == "Renamed Tester"
    assert updated.json()["preferred_language"] == "ta"
    bengali = client.patch("/api/auth/me", json={"preferred_language": "bn"}, headers=headers)
    assert bengali.status_code == 200
    assert bengali.json()["preferred_language"] == "bn"
