"""Surplus alerts and price-intelligence API tests (labels, permissions, analytics)."""
from datetime import date, timedelta

from tests.conftest import auth_headers, unique_email


def _crop_id(client, name="Tomato"):
    return next(c["id"] for c in client.get("/api/catalog/crops").json() if c["name"] == name)


def _listing(client, headers, **overrides):
    payload = {
        "crop_id": _crop_id(client),
        "title": "Surplus Test Tomato Lot",
        "quantity_available": 400,
        "expected_price": 30,
        "min_order_quantity": 5,
        "harvest_date": (date.today() - timedelta(days=2)).isoformat(),
        "district": "Thanjavur",
        "state": "Tamil Nadu",
    }
    payload.update(overrides)
    response = client.post("/api/listings", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def test_surplus_analytics_returns_labelled_metrics(client):
    response = client.get("/api/surplus/analytics")
    assert response.status_code == 200, response.text
    body = response.json()
    assert "summary" in body and "active_alerts" in body["summary"]
    assert body["note"]
    assert isinstance(body["risky_listings"], list)
    assert body["summary"]["kg_at_risk"] >= 0


def test_surplus_alert_create_claim_cancel(client, farmer_headers, wholesaler_headers, farmer2_headers):
    listing = _listing(client, farmer_headers)
    urgency = (date.today() + timedelta(days=2)).isoformat()
    created = client.post(
        "/api/surplus",
        json={
            "listing_id": listing["id"],
            "crop_id": _crop_id(client),
            "title": "Ripe tomatoes — quick sale",
            "quantity": 100,
            "unit": "kg",
            "original_price": 30,
            "discounted_price": 22,
            "urgency_date": urgency,
            "condition_note": "Firm and fresh",
        },
        headers=farmer_headers,
    )
    assert created.status_code == 201, created.text
    alert = created.json()
    assert alert["status"] == "active"
    assert alert["discount_pct"] == 26.7
    assert alert["is_demo"] is False

    # Validation: discounted price above original is rejected.
    bad = client.post(
        "/api/surplus",
        json={
            "listing_id": listing["id"],
            "crop_id": _crop_id(client),
            "title": "Invalid pricing",
            "quantity": 10,
            "original_price": 20,
            "discounted_price": 25,
            "urgency_date": urgency,
        },
        headers=farmer_headers,
    )
    assert bad.status_code == 422

    # Past urgency dates and buyers creating alerts are rejected.
    past = client.post(
        "/api/surplus",
        json={
            "listing_id": listing["id"],
            "crop_id": _crop_id(client),
            "title": "Past urgent lot",
            "quantity": 10,
            "original_price": 20,
            "discounted_price": 15,
            "urgency_date": (date.today() - timedelta(days=1)).isoformat(),
        },
        headers=farmer_headers,
    )
    assert past.status_code == 400
    assert client.post(
        "/api/surplus",
        json={"listing_crop_id": 1, "crop_id": _crop_id(client), "title": "Buyer alert", "quantity": 10, "original_price": 20, "discounted_price": 15, "urgency_date": urgency},
        headers=wholesaler_headers,
    ).status_code == 403

    # Alerts listed in the public surplus feed.
    feed = client.get("/api/surplus", params={"status": "active", "page_size": 100}).json()
    assert alert["id"] in [a["id"] for a in feed["items"]]

    # Farmers cannot claim; buyers can claim once.
    assert client.post(f"/api/surplus/{alert['id']}/claim", headers=farmer2_headers).status_code == 403
    claimed = client.post(f"/api/surplus/{alert['id']}/claim", headers=wholesaler_headers)
    assert claimed.status_code == 200, claimed.text
    assert claimed.json()["alert"]["status"] == "claimed"
    assert client.post(f"/api/surplus/{alert['id']}/claim", headers=wholesaler_headers).status_code == 400
    assert client.post(f"/api/surplus/{alert['id']}/cancel", headers=wholesaler_headers).status_code == 403

    # Owner can create and cancel another alert.
    second = client.post(
        "/api/surplus",
        json={
            "crop_id": _crop_id(client),
            "title": "Overripe tomato lot",
            "quantity": 50,
            "original_price": 30,
            "discounted_price": 20,
            "urgency_date": urgency,
        },
        headers=farmer_headers,
    ).json()
    assert client.post(f"/api/surplus/{second['id']}/cancel", headers=farmer2_headers).status_code == 403
    cancelled = client.post(f"/api/surplus/{second['id']}/cancel", headers=farmer_headers)
    assert cancelled.status_code == 200


def test_price_data_carries_source_and_demo_labels(client):
    sources = client.get("/api/ai/price-sources").json()
    assert sources["sources"], "seeded demo price records should exist"
    assert all("data_kind" in s and "source" in s for s in sources["sources"])
    assert "notice" in sources and "synthetic" in sources["notice"].lower()

    cid = _crop_id(client)
    history = client.get("/api/ai/price-history", params={"crop_id": cid, "days": 30}).json()
    assert history["available"] is True
    for point in history["points"]:
        assert point["source"]
        assert {"date", "modal_price", "market", "source"} <= set(point)

    forecast = client.get("/api/ai/price-forecast", params={"crop_id": cid, "horizon_days": 7}).json()
    assert forecast["available"] is True
    assert forecast["data_source"] == "synthetic_demo"
    assert forecast["is_demo"] is True
    assert "not a" in forecast["source_note"].lower() or "synthetic" in forecast["source_note"].lower()
    assert forecast["metrics"] and "mae" in forecast["metrics"]
    assert all(point["kind"] == "predicted" for point in forecast["forecast"])
    assert all(point["kind"] == "historical" for point in forecast["history"])


def test_price_comparison_and_selling_recommendation(client):
    cid = _crop_id(client)
    comparison = client.get("/api/ai/price-comparison", params={"crop_id": cid, "days": 30}).json()
    assert comparison["available"] is True
    assert comparison["markets"]
    rec = client.get("/api/ai/selling-recommendations", params={"crop_id": cid, "quantity": 100}).json()
    assert rec["available"] is True
    assert rec["suggested_low"] <= rec["suggested_high"]


def test_assistant_is_grounded_and_multilingual(client):
    reply = client.post("/api/ai/assistant", json={"message": "What is the tomato price?", "language": "en"})
    assert reply.status_code == 200, reply.text
    body = reply.json()
    assert body["intent"] == "price"
    assert "Tomato" in body["reply"]
    assert "synthetic_demo" in body["reply"] or "recorded" in body["reply"].lower()
    assert "not a guaranteed price" in body["reply"].lower()

    tamil = client.post("/api/ai/assistant", json={"message": "தக்காளி விலை என்ன?", "language": "ta"}).json()
    assert tamil["language"] == "ta"
    assert "₹" in tamil["reply"]

    bengali = client.post(
        "/api/ai/assistant", json={"message": "টমেটো দাম কত?", "language": "bn"}
    )
    assert bengali.status_code == 200, bengali.text
    bengali_body = bengali.json()
    assert bengali_body["language"] == "bn"
    assert bengali_body["intent"] == "price"
    assert "সর্বশেষ" in bengali_body["reply"]
    assert "₹" in bengali_body["reply"]

    greeting = client.post("/api/ai/assistant", json={"message": "hello", "language": "en"}).json()
    assert greeting["intent"] in {"greeting", "general"} and greeting["reply"]
