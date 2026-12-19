"""Marketplace workflow tests: listings, purchase requests, order lifecycle, stock."""
from datetime import date, timedelta

import pytest

from app.core.config import settings
from tests.conftest import auth_headers, unique_email


def crop_id_by_name(client, name: str) -> int:
    crops = client.get("/api/catalog/crops").json()
    for crop in crops:
        if crop["name"] == name:
            return crop["id"]
    raise AssertionError(f"crop {name} not found in seeded catalog")


def make_listing(client, headers, **overrides) -> dict:
    payload = {
        "crop_id": crop_id_by_name(client, "Tomato"),
        "title": f"Fresh Tomatoes {date.today().isoformat()}",
        "description": "Test lot",
        "quantity_available": 500,
        "unit": "kg",
        "quality_grade": "A",
        "harvest_date": (date.today() - timedelta(days=1)).isoformat(),
        "expected_price": 30,
        "min_order_quantity": 10,
        "village": "Thiruvaiyaru",
        "district": "Thanjavur",
        "state": "Tamil Nadu",
        "is_organic": "no",
    }
    payload.update(overrides)
    response = client.post("/api/listings", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def test_farmer_can_create_listing_and_others_cannot(client, farmer_headers, wholesaler_headers):
    listing = make_listing(client, farmer_headers)
    assert listing["quantity_remaining"] == 500
    assert listing["availability_status"] == "available"
    assert listing["crop"]["name"] == "Tomato"

    forbidden = client.post(
        "/api/listings",
        json={"crop_id": listing["crop_id"], "title": "Buyer listing", "quantity_available": 10, "expected_price": 10},
        headers=wholesaler_headers,
    )
    assert forbidden.status_code == 403

    assert client.post("/api/listings", json={"crop_id": listing["crop_id"], "title": "Anon", "quantity_available": 10, "expected_price": 10}).status_code == 401


def test_listing_validation(client, farmer_headers):
    base = {"crop_id": crop_id_by_name(client, "Tomato"), "title": "Invalid lot", "quantity_available": 100, "expected_price": 20}
    assert client.post("/api/listings", json={**base, "quantity_available": 0}, headers=farmer_headers).status_code == 422
    assert client.post("/api/listings", json={**base, "expected_price": -1}, headers=farmer_headers).status_code == 422
    assert client.post("/api/listings", json={**base, "min_order_quantity": 200}, headers=farmer_headers).status_code == 400
    future = (date.today() + timedelta(days=5)).isoformat()
    assert client.post("/api/listings", json={**base, "harvest_date": future}, headers=farmer_headers).status_code == 400
    assert client.post("/api/listings", json={**base, "crop_id": 999999}, headers=farmer_headers).status_code == 404


def test_public_search_and_filters(client, farmer_headers):
    unique_title = "FilterProbe Tomatoes"
    make_listing(client, farmer_headers, title=unique_title, expected_price=31, district="Thanjavur")
    make_listing(client, farmer_headers, title=f"{unique_title} Premium", expected_price=99, district="Madurai")

    search = client.get("/api/listings", params={"q": unique_title}).json()
    assert search["total"] == 2
    titles = {item["title"] for item in search["items"]}
    assert titles == {unique_title, f"{unique_title} Premium"}

    cheap = client.get("/api/listings", params={"q": unique_title, "max_price": 50}).json()
    assert cheap["total"] == 1
    assert cheap["items"][0]["expected_price"] == 31

    by_district = client.get("/api/listings", params={"q": unique_title, "district": "Madurai"}).json()
    assert by_district["total"] == 1

    # Public listing responses must not leak farmer contact details.
    assert by_district["items"][0]["farmer"]["full_name"]
    assert by_district["items"][0]["farmer"]["phone"] == ""
    detail = client.get(f"/api/listings/{by_district['items'][0]['id']}").json()
    assert detail["farmer"]["phone"] == ""

    # Authenticated buyers can still see the farmer's contact number.
    authed = client.get(
        "/api/listings",
        params={"q": unique_title, "district": "Madurai"},
        headers=auth_headers(client, "wholesaler@harvestai.demo"),
    ).json()
    assert authed["total"] == 1
    assert authed["items"][0]["farmer"]["phone"] != ""


def test_listing_ownership_and_stock_update(client, farmer_headers, farmer2_headers):
    listing = make_listing(client, farmer_headers, quantity_available=100)
    lid = listing["id"]

    assert client.patch(f"/api/listings/{lid}", json={"expected_price": 1}, headers=farmer2_headers).status_code == 403
    assert client.patch(f"/api/listings/{lid}/stock", json={"quantity_available": 5}, headers=farmer2_headers).status_code == 403
    assert client.delete(f"/api/listings/{lid}", headers=farmer2_headers).status_code == 403

    updated = client.patch(f"/api/listings/{lid}", json={"expected_price": 35, "title": "Updated tomato lot"}, headers=farmer_headers)
    assert updated.status_code == 200
    assert updated.json()["expected_price"] == 35

    stock = client.patch(f"/api/listings/{lid}/stock", json={"quantity_available": 42}, headers=farmer_headers)
    assert stock.status_code == 200
    assert stock.json()["quantity_remaining"] == 42

    archived = client.delete(f"/api/listings/{lid}", headers=farmer_headers)
    assert archived.status_code == 200
    assert client.get(f"/api/listings/{lid}").json()["availability_status"] == "archived"


def test_purchase_request_validation_and_acceptance(client, farmer_headers, farmer2_headers, wholesaler_headers, retailer_headers):
    listing = make_listing(client, farmer_headers, quantity_available=200, min_order_quantity=25)
    lid = listing["id"]

    # Farmer cannot submit a purchase request.
    assert client.post(
        "/api/purchase-requests",
        json={"listing_id": lid, "requested_quantity": 50, "offered_price": 28},
        headers=farmer_headers,
    ).status_code == 403

    # Below minimum order quantity.
    too_small = client.post(
        "/api/purchase-requests",
        json={"listing_id": lid, "requested_quantity": 5, "offered_price": 28},
        headers=wholesaler_headers,
    )
    assert too_small.status_code == 400

    # Above available quantity.
    too_big = client.post(
        "/api/purchase-requests",
        json={"listing_id": lid, "requested_quantity": 500, "offered_price": 28},
        headers=wholesaler_headers,
    )
    assert too_big.status_code == 400

    created = client.post(
        "/api/purchase-requests",
        json={"listing_id": lid, "requested_quantity": 100, "offered_price": 29, "message": "Can pick up tomorrow"},
        headers=wholesaler_headers,
    )
    assert created.status_code == 201, created.text
    pr = created.json()
    assert pr["status"] == "pending"

    # Another buyer cannot see or accept this request.
    assert client.patch(f"/api/purchase-requests/{pr['id']}", json={"action": "accept"}, headers=retailer_headers).status_code == 403
    # Another farmer cannot accept it.
    assert client.patch(f"/api/purchase-requests/{pr['id']}", json={"action": "accept"}, headers=farmer2_headers).status_code == 403

    # Buyer sees own request; farmer sees incoming request.
    buyer_list = client.get("/api/purchase-requests", headers=wholesaler_headers).json()
    assert pr["id"] in [item["id"] for item in buyer_list["items"]]
    farmer_list = client.get("/api/purchase-requests", headers=farmer_headers).json()
    assert pr["id"] in [item["id"] for item in farmer_list["items"]]

    accepted = client.patch(f"/api/purchase-requests/{pr['id']}", json={"action": "accept", "note": "Available"}, headers=farmer_headers)
    assert accepted.status_code == 200
    assert accepted.json()["status"] == "accepted"

    # Second action on an already-handled request is rejected.
    again = client.patch(f"/api/purchase-requests/{pr['id']}", json={"action": "reject"}, headers=farmer_headers)
    assert again.status_code == 400


def test_purchase_request_reject_and_withdraw(client, farmer_headers, wholesaler_headers):
    listing = make_listing(client, farmer_headers)
    pr1 = client.post(
        "/api/purchase-requests",
        json={"listing_id": listing["id"], "requested_quantity": 20, "offered_price": 25},
        headers=wholesaler_headers,
    ).json()
    rejected = client.patch(f"/api/purchase-requests/{pr1['id']}", json={"action": "reject", "note": "Price too low"}, headers=farmer_headers)
    assert rejected.status_code == 200
    assert rejected.json()["status"] == "rejected"

    pr2 = client.post(
        "/api/purchase-requests",
        json={"listing_id": listing["id"], "requested_quantity": 20, "offered_price": 30},
        headers=wholesaler_headers,
    ).json()
    assert client.patch(f"/api/purchase-requests/{pr2['id']}", json={"action": "withdraw"}, headers=farmer_headers).status_code == 403
    withdrawn = client.patch(f"/api/purchase-requests/{pr2['id']}", json={"action": "withdraw"}, headers=wholesaler_headers)
    assert withdrawn.status_code == 200
    assert withdrawn.json()["status"] == "withdrawn"


def test_full_order_lifecycle_and_stock(client, farmer_headers, wholesaler_headers):
    listing = make_listing(client, farmer_headers, quantity_available=300, expected_price=40)
    lid = listing["id"]

    pr = client.post(
        "/api/purchase-requests",
        json={"listing_id": lid, "requested_quantity": 120, "offered_price": 38},
        headers=wholesaler_headers,
    ).json()
    client.patch(f"/api/purchase-requests/{pr['id']}", json={"action": "accept"}, headers=farmer_headers)

    order_resp = client.post(
        "/api/orders",
        json={
            "purchase_request_id": pr["id"],
            "items": [{"listing_id": lid, "quantity": 120, "unit_price": 38}],
            "delivery_address": "Chennai market",
            "transport_cost": 100,
        },
        headers=wholesaler_headers,
    )
    assert order_resp.status_code == 201, order_resp.text
    order = order_resp.json()
    oid = order["id"]
    assert order["status"] == "pending"
    assert order["subtotal"] == pytest.approx(4560)
    assert order["total_amount"] == pytest.approx(4660)

    # Stock is reserved but not yet sold.
    after_order = client.get(f"/api/listings/{lid}").json()
    assert after_order["quantity_reserved"] == 120
    assert after_order["quantity_remaining"] == 180
    assert after_order["quantity_available"] == 300

    # Illegal transitions from pending.
    assert client.post(f"/api/orders/{oid}/status", json={"status": "confirmed"}, headers=wholesaler_headers).status_code == 400
    assert client.post(f"/api/orders/{oid}/status", json={"status": "delivered"}, headers=farmer_headers).status_code == 400
    assert client.post(f"/api/orders/{oid}/status", json={"status": "cancelled"}, headers=farmer_headers).status_code == 400

    # Buyer cannot accept own order; farmer can.
    assert client.post(f"/api/orders/{oid}/status", json={"status": "accepted"}, headers=wholesaler_headers).status_code == 403
    accepted = client.post(f"/api/orders/{oid}/status", json={"status": "accepted"}, headers=farmer_headers)
    assert accepted.status_code == 200 and accepted.json()["status"] == "accepted"

    # Farmer cannot confirm (buyer step).
    assert client.post(f"/api/orders/{oid}/status", json={"status": "confirmed"}, headers=farmer_headers).status_code == 403
    confirmed = client.post(f"/api/orders/{oid}/status", json={"status": "confirmed"}, headers=wholesaler_headers)
    assert confirmed.status_code == 200 and confirmed.json()["status"] == "confirmed"

    # Dispatch by farmer, deliver by farmer.
    assert client.post(f"/api/orders/{oid}/status", json={"status": "dispatched"}, headers=wholesaler_headers).status_code == 403
    dispatched = client.post(f"/api/orders/{oid}/status", json={"status": "dispatched"}, headers=farmer_headers)
    assert dispatched.status_code == 200 and dispatched.json()["status"] == "dispatched"
    delivered = client.post(f"/api/orders/{oid}/status", json={"status": "delivered"}, headers=farmer_headers)
    assert delivered.status_code == 200 and delivered.json()["status"] == "delivered"

    # Completion requires payment.
    no_pay = client.post(f"/api/orders/{oid}/status", json={"status": "completed"}, headers=wholesaler_headers)
    assert no_pay.status_code == 400

    # Farmer cannot pay; buyer pays the exact total.
    assert client.post(f"/api/orders/{oid}/pay", json={"method": "mock"}, headers=farmer_headers).status_code == 403
    previous_environment = settings.ENVIRONMENT
    try:
        settings.ENVIRONMENT = "production"
        unavailable = client.post(f"/api/orders/{oid}/pay", json={"method": "mock"}, headers=wholesaler_headers)
        assert unavailable.status_code == 503
    finally:
        settings.ENVIRONMENT = previous_environment

    wrong_amount = client.post(f"/api/orders/{oid}/pay", json={"method": "mock", "amount": 1}, headers=wholesaler_headers)
    assert wrong_amount.status_code == 400
    paid = client.post(f"/api/orders/{oid}/pay", json={"method": "mock"}, headers=wholesaler_headers)
    assert paid.status_code == 200
    assert paid.json()["payment_status"] == "paid"
    assert paid.json()["payment"]["is_mock"] is True

    # Cannot pay twice.
    assert client.post(f"/api/orders/{oid}/pay", json={"method": "mock"}, headers=wholesaler_headers).status_code == 400

    completed = client.post(f"/api/orders/{oid}/status", json={"status": "completed"}, headers=wholesaler_headers)
    assert completed.status_code == 200
    assert completed.json()["status"] == "completed"
    assert completed.json()["completed_at"] is not None

    # Stock is decremented only after completion.
    final_listing = client.get(f"/api/listings/{lid}").json()
    assert final_listing["quantity_available"] == 180
    assert final_listing["quantity_reserved"] == 0
    assert final_listing["quantity_remaining"] == 180

    # Tracking timeline reflects the transitions.
    tracking = client.get(f"/api/orders/{oid}/tracking", headers=wholesaler_headers)
    assert tracking.status_code == 200
    assert tracking.json()["status"] == "completed"
    events = [event["status"] for event in tracking.json()["timeline"]]
    assert {"placed", "accepted", "confirmed", "dispatched", "delivered", "completed"} <= set(events)

    # Review after completion, once per reviewer.
    review = client.post(f"/api/orders/{oid}/review", json={"rating": 5, "comment": "Great produce"}, headers=wholesaler_headers)
    assert review.status_code == 201
    assert client.post(f"/api/orders/{oid}/review", json={"rating": 4}, headers=wholesaler_headers).status_code == 409

    # Order visible to buyer and farmer but not to an unrelated party.
    assert client.get(f"/api/orders/{oid}", headers=wholesaler_headers).status_code == 200
    assert client.get(f"/api/orders/{oid}", headers=farmer_headers).status_code == 200
    other_buyer = auth_headers(client, "retailer@harvestai.demo")
    assert client.get(f"/api/orders/{oid}", headers=other_buyer).status_code == 403


def test_cannot_oversell_reserved_stock(client, farmer_headers, wholesaler_headers, retailer_headers):
    listing = make_listing(client, farmer_headers, quantity_available=100, min_order_quantity=1)
    lid = listing["id"]

    first = client.post(
        "/api/orders",
        json={"items": [{"listing_id": lid, "quantity": 70}]},
        headers=wholesaler_headers,
    )
    assert first.status_code == 201, first.text

    over = client.post(
        "/api/orders",
        json={"items": [{"listing_id": lid, "quantity": 50}]},
        headers=retailer_headers,
    )
    assert over.status_code == 400

    # Remaining 30 can still be ordered.
    second = client.post(
        "/api/orders",
        json={"items": [{"listing_id": lid, "quantity": 30}]},
        headers=retailer_headers,
    )
    assert second.status_code == 201, second.text

    # Listing now has nothing remaining and is marked reserved (not available for new orders).
    after = client.get(f"/api/listings/{lid}").json()
    assert after["quantity_remaining"] == 0
    assert after["availability_status"] == "reserved"

    # A new request against a fully reserved listing is rejected.
    late = client.post(
        "/api/purchase-requests",
        json={"listing_id": lid, "requested_quantity": 1, "offered_price": 20},
        headers=wholesaler_headers,
    )
    assert late.status_code == 400


def test_cancel_order_releases_stock(client, farmer_headers, wholesaler_headers):
    listing = make_listing(client, farmer_headers, quantity_available=80, min_order_quantity=5)
    lid = listing["id"]
    order = client.post(
        "/api/orders",
        json={"items": [{"listing_id": lid, "quantity": 40}]},
        headers=wholesaler_headers,
    ).json()
    oid = order["id"]

    # Cancellation requires a reason.
    assert client.post(f"/api/orders/{oid}/cancel", json={"reason": "x"}, headers=wholesaler_headers).status_code == 422

    # Farmer can only cancel while the order is pending.
    client.post(f"/api/orders/{oid}/status", json={"status": "accepted"}, headers=farmer_headers)
    assert client.post(f"/api/orders/{oid}/cancel", json={"reason": "Changed mind"}, headers=farmer_headers).status_code == 403

    # Buyer can cancel while accepted.
    cancelled = client.post(f"/api/orders/{oid}/cancel", json={"reason": "Found another supplier"}, headers=wholesaler_headers)
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"

    after = client.get(f"/api/listings/{lid}").json()
    assert after["quantity_reserved"] == 0
    assert after["quantity_remaining"] == 80

    # Cancelled orders cannot be revived.
    assert client.post(f"/api/orders/{oid}/status", json={"status": "accepted"}, headers=farmer_headers).status_code == 400


def test_dispute_flow(client, farmer_headers, wholesaler_headers, admin_headers):
    listing = make_listing(client, farmer_headers, quantity_available=120)
    order = client.post(
        "/api/orders",
        json={"items": [{"listing_id": listing["id"], "quantity": 20}]},
        headers=wholesaler_headers,
    ).json()
    oid = order["id"]
    client.post(f"/api/orders/{oid}/status", json={"status": "accepted"}, headers=farmer_headers)

    dispute = client.post(
        f"/api/orders/{oid}/dispute",
        json={"reason": "Quality mismatch", "description": "Some crates were damaged"},
        headers=wholesaler_headers,
    )
    assert dispute.status_code == 201, dispute.text
    assert dispute.json()["status"] == "open"

    detail = client.get(f"/api/orders/{oid}", headers=admin_headers).json()
    assert detail["status"] == "disputed"

    # Duplicate open dispute blocked.
    second = client.post(
        f"/api/orders/{oid}/dispute",
        json={"reason": "Again"},
        headers=farmer_headers,
    )
    assert second.status_code == 400

    # Disputed orders cannot be paid or transitioned through the normal flow.
    assert client.post(f"/api/orders/{oid}/pay", json={"method": "mock"}, headers=wholesaler_headers).status_code == 400
    assert client.post(f"/api/orders/{oid}/status", json={"status": "confirmed"}, headers=wholesaler_headers).status_code == 400


def test_order_from_multiple_farmers_rejected(client, farmer_headers, farmer2_headers, wholesaler_headers):
    a = make_listing(client, farmer_headers, quantity_available=50)
    b = make_listing(client, farmer2_headers, quantity_available=50)
    response = client.post(
        "/api/orders",
        json={"items": [{"listing_id": a["id"], "quantity": 5}, {"listing_id": b["id"], "quantity": 5}]},
        headers=wholesaler_headers,
    )
    assert response.status_code == 400
