"""Tests for integrations ported from the local HarvestAI build."""


def test_phone_otp_and_strict_single_role_per_account(client):
    providers = client.get("/api/auth/providers")
    assert providers.status_code == 200
    assert providers.json()["phone_otp_enabled"] is True

    otp_resp = client.post("/api/auth/phone/send-otp", json={"phone": "+919876543299"})
    assert otp_resp.status_code == 200
    otp = otp_resp.json()["dev_otp"]

    reg = client.post(
        "/api/auth/phone/verify-otp",
        json={"phone": "+919876543299", "otp": otp, "full_name": "Ravi OTP", "role": "farmer"},
    )
    assert reg.status_code == 200
    assert reg.json()["user"]["role"] == "farmer"

    otp_resp2 = client.post("/api/auth/phone/send-otp", json={"phone": "+919876543299"})
    otp2 = otp_resp2.json()["dev_otp"]
    mismatch = client.post(
        "/api/auth/phone/verify-otp",
        json={"phone": "+919876543299", "otp": otp2, "role": "buyer"},
    )
    assert mismatch.status_code == 409


def test_agronomy_and_decision_support_endpoints(client, admin_headers):
    rec = client.post(
        "/api/ai/crop-recommendation",
        json={"soil_type": "Red Loam", "season": "Kharif", "temperature_c": 28, "rainfall_mm": 750, "location": "Coimbatore"},
    )
    assert rec.status_code == 200
    assert len(rec.json()["recommendations"]) >= 1

    risk = client.post(
        "/api/ai/spoilage-risk",
        json={"crop_name": "Tomato", "storage_temp_c": 30, "humidity_pct": 85, "days_since_harvest": 4, "packaging_type": "Jute Sack"},
    )
    assert risk.status_code == 200
    assert risk.json()["risk_level"] in {"moderate", "critical", "low"}

    profit = client.post("/api/ai/profit-calculator", json={"crop_name": "Tomato", "quantity_kg": 1000})
    assert profit.status_code == 200
    assert "scenarios" in profit.json()

    npk = client.post("/api/ai/npk-advisor", json={"nitrogen": 40, "phosphorus": 20, "potassium": 40, "ph": 6.5, "rainfall_mm": 800})
    assert npk.status_code == 200
    assert len(npk.json()["nutrients"]) == 3

    schemes = client.get("/api/ai/govt-schemes")
    assert schemes.status_code == 200
    assert any(s["code"] == "PM-KISAN" for s in schemes.json()["schemes"])

    sync = client.post("/api/ai/agmarknet/sync", headers=admin_headers)
    assert sync.status_code == 200

    fb = client.post("/api/auth/firebase-phone", json={"id_token": "dummy-firebase-token-12345", "role": "farmer"})
    assert fb.status_code in {401, 503}

    fb_email = client.post("/api/auth/firebase-email", json={"id_token": "dummy-firebase-token-12345", "role": "farmer"})
    assert fb_email.status_code in {401, 503}
