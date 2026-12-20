"""Purchase requests, orders, payments, disputes and reviews."""
import secrets
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.deps import client_ip, get_current_user, require_aadhaar_verified, require_roles
from app.core.roles import BUYER_ROLES, RoleName, as_values
from app.core.services import (
    audit,
    get_or_404,
    notify,
    paginate,
    serialize_order,
    utcnow,
)
from app.db.session import get_db
from app.models import (
    Dispute,
    Order,
    OrderItem,
    Payment,
    ProduceListing,
    PurchaseRequest,
    Review,
    SystemSetting,
    Transaction,
    TransportBooking,
    User,
)
from app.schemas import (
    CancelRequest,
    DisputeCreate,
    OrderCreate,
    OrderStatusUpdate,
    PaymentCreate,
    PurchaseRequestAction,
    PurchaseRequestCreate,
    ReviewCreate,
)

router = APIRouter(tags=["marketplace"])

BUYER_ROLE_VALUES = as_values(BUYER_ROLES)
SELLER_ROLE_VALUES = {RoleName.FARMER.value, RoleName.FPO_ADMIN.value, RoleName.ADMIN.value}

STATUS_TRANSITIONS = {
    "pending": {"accepted"},
    "accepted": {"confirmed"},
    "confirmed": {"dispatched"},
    "dispatched": {"delivered"},
    "delivered": {"completed"},
    "completed": set(),
    "cancelled": set(),
    "disputed": set(),
}

STATUS_ACTORS = {
    "accepted": {"farmer", "admin"},
    "confirmed": {"buyer", "admin"},
    "dispatched": {"farmer", "admin"},
    "delivered": {"farmer", "buyer", "admin"},
    "completed": {"farmer", "buyer", "admin"},
}

TIMESTAMP_FIELD = {
    "accepted": "accepted_at",
    "confirmed": "confirmed_at",
    "dispatched": "dispatched_at",
    "delivered": "delivered_at",
    "completed": "completed_at",
    "cancelled": "cancelled_at",
}


def _party_role(order: Order, user: User) -> str:
    if user.role_name == RoleName.ADMIN.value:
        return "admin"
    if order.farmer_id == user.id:
        return "farmer"
    if order.buyer_id == user.id:
        return "buyer"
    raise HTTPException(status_code=403, detail="You are not a party to this order")


def _get_order_for(db: Session, order_id: int, user: User) -> tuple[Order, str]:
    order = get_or_404(db, Order, order_id, "Order")
    role = _party_role(order, user)
    return order, role


def _serialize_pr(pr: PurchaseRequest) -> dict:
    listing = pr.listing
    return {
        "id": pr.id,
        "listing_id": pr.listing_id,
        "listing_title": listing.title if listing else "",
        "crop": listing.crop.name if listing and listing.crop else "",
        "unit": pr.unit,
        "buyer_id": pr.buyer_id,
        "buyer_name": pr.buyer.full_name if pr.buyer else "",
        "farmer_id": pr.farmer_id,
        "farmer_name": pr.farmer.full_name if pr.farmer else "",
        "requested_quantity": pr.requested_quantity,
        "offered_price": pr.offered_price,
        "message": pr.message,
        "needed_by": pr.needed_by.isoformat() if pr.needed_by else None,
        "delivery_location": pr.delivery_location,
        "status": pr.status,
        "response_note": pr.response_note,
        "order_id": pr.order.id if pr.order else None,
        "created_at": pr.created_at.isoformat() if pr.created_at else None,
        "is_demo": pr.is_demo,
    }


def _generate_order_number(db: Session) -> str:
    for _ in range(10):
        number = f"HA-{date.today():%Y%m%d}-{secrets.token_hex(2).upper()}"
        if not db.query(Order).filter(Order.order_number == number).first():
            return number
    return f"HA-{date.today():%Y%m%d}-{secrets.token_hex(4).upper()}"


def _release_reservations(db: Session, order: Order) -> None:
    for item in order.items:
        listing = db.get(ProduceListing, item.listing_id)
        if not listing:
            continue
        listing.quantity_reserved = max(0.0, float(listing.quantity_reserved or 0) - float(item.quantity))
        if listing.availability_status == "reserved" and listing.quantity_remaining > 0:
            listing.availability_status = "available"


# ---------------------------------------------------------------------------
# Purchase requests
# ---------------------------------------------------------------------------
@router.post("/purchase-requests", status_code=201)
def create_purchase_request(
    payload: PurchaseRequestCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user.role_name not in BUYER_ROLE_VALUES:
        raise HTTPException(status_code=403, detail="Only buyer accounts can submit purchase requests")
    require_aadhaar_verified(user)
    listing = get_or_404(db, ProduceListing, payload.listing_id, "Listing")
    if listing.farmer_id == user.id:
        raise HTTPException(status_code=400, detail="You cannot request your own listing")
    if listing.availability_status != "available":
        raise HTTPException(status_code=400, detail="This listing is not currently available")
    if payload.requested_quantity < listing.min_order_quantity:
        raise HTTPException(
            status_code=400,
            detail=f"Minimum order quantity is {listing.min_order_quantity:g} {listing.unit}",
        )
    if payload.requested_quantity > listing.quantity_remaining:
        raise HTTPException(
            status_code=400,
            detail=f"Only {listing.quantity_remaining:g} {listing.unit} is currently available",
        )
    pr = PurchaseRequest(
        buyer_id=user.id,
        farmer_id=listing.farmer_id,
        listing_id=listing.id,
        requested_quantity=payload.requested_quantity,
        unit=listing.unit,
        offered_price=payload.offered_price,
        message=payload.message.strip(),
        needed_by=payload.needed_by,
        delivery_location=payload.delivery_location.strip(),
        status="pending",
    )
    db.add(pr)
    db.commit()
    db.refresh(pr)
    notify(db, listing.farmer_id, "New purchase request", f"{user.full_name} requested {pr.requested_quantity:g} {pr.unit} of {listing.title} at ₹{pr.offered_price:g}.", "request", "/farmer")
    audit(db, user, "purchase_request_created", "purchase_request", pr.id, f"Listing {listing.id}", client_ip(request))
    db.commit()
    return _serialize_pr(pr)


@router.get("/purchase-requests")
def list_purchase_requests(
    status: Optional[str] = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(PurchaseRequest)
    if user.role_name == RoleName.ADMIN.value:
        pass
    elif user.role_name in BUYER_ROLE_VALUES:
        query = query.filter(PurchaseRequest.buyer_id == user.id)
    elif user.role_name in {RoleName.FARMER.value, RoleName.FPO_ADMIN.value}:
        query = query.filter(PurchaseRequest.farmer_id == user.id)
    else:
        raise HTTPException(status_code=403, detail="Purchase requests are not available for this role")
    if status:
        query = query.filter(PurchaseRequest.status == status)
    query = query.order_by(PurchaseRequest.created_at.desc())
    result = paginate(query, page, page_size)
    result["items"] = [_serialize_pr(p) for p in result["items"]]
    return result


@router.patch("/purchase-requests/{request_id}")
def respond_to_purchase_request(
    request_id: int,
    payload: PurchaseRequestAction,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    pr = get_or_404(db, PurchaseRequest, request_id, "Purchase request")
    if payload.action == "withdraw":
        if pr.buyer_id != user.id and user.role_name != RoleName.ADMIN.value:
            raise HTTPException(status_code=403, detail="Only the buyer can withdraw this request")
        if pr.status != "pending":
            raise HTTPException(status_code=400, detail="Only pending requests can be withdrawn")
        pr.status = "withdrawn"
        pr.response_note = payload.note
    else:
        if pr.farmer_id != user.id and user.role_name != RoleName.ADMIN.value:
            raise HTTPException(status_code=403, detail="Only the farmer can accept or reject this request")
        if pr.status != "pending":
            raise HTTPException(status_code=400, detail="This request has already been handled")
        pr.status = "accepted" if payload.action == "accept" else "rejected"
        pr.response_note = payload.note
    db.commit()
    notify(db, pr.buyer_id, f"Purchase request {pr.status}", f"Your request for {pr.listing.title if pr.listing else 'a listing'} was {pr.status}.", "request", "/buyer")
    audit(db, user, f"purchase_request_{pr.status}", "purchase_request", pr.id, payload.note[:200], client_ip(request))
    db.commit()
    db.refresh(pr)
    return _serialize_pr(pr)


# ---------------------------------------------------------------------------
# Orders
# ---------------------------------------------------------------------------
@router.post("/orders", status_code=201)
def create_order(
    payload: OrderCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user.role_name not in BUYER_ROLE_VALUES:
        raise HTTPException(status_code=403, detail="Only buyer accounts can place orders")
    require_aadhaar_verified(user)
    listing_ids = [i.listing_id for i in payload.items]
    if len(set(listing_ids)) != len(listing_ids):
        raise HTTPException(status_code=400, detail="Duplicate listings in order items are not allowed")
    listings: list[ProduceListing] = []
    for item in payload.items:
        listing = get_or_404(db, ProduceListing, item.listing_id, "Listing")
        if listing.farmer_id == user.id:
            raise HTTPException(status_code=400, detail="You cannot order your own listing")
        if listing.availability_status != "available":
            raise HTTPException(status_code=400, detail=f"Listing '{listing.title}' is not available")
        if item.quantity < listing.min_order_quantity:
            raise HTTPException(status_code=400, detail=f"Minimum order for '{listing.title}' is {listing.min_order_quantity:g} {listing.unit}")
        if item.quantity > listing.quantity_remaining:
            raise HTTPException(status_code=400, detail=f"Only {listing.quantity_remaining:g} {listing.unit} available for '{listing.title}'")
        listings.append(listing)
    farmer_ids = {l.farmer_id for l in listings}
    if len(farmer_ids) > 1:
        raise HTTPException(status_code=400, detail="A single order can only contain produce from one farmer. Place separate orders instead.")
    farmer_id = next(iter(farmer_ids))

    pr = None
    if payload.purchase_request_id:
        pr = get_or_404(db, PurchaseRequest, payload.purchase_request_id, "Purchase request")
        if pr.buyer_id != user.id:
            raise HTTPException(status_code=403, detail="This purchase request belongs to another buyer")
        if pr.status not in {"pending", "accepted"}:
            raise HTTPException(status_code=400, detail="This purchase request can no longer be converted to an order")
        if pr.listing_id not in set(listing_ids):
            raise HTTPException(status_code=400, detail="Order items must include the requested listing")
        if pr.farmer_id != farmer_id:
            raise HTTPException(status_code=400, detail="Purchase request farmer does not match order items")

    order = Order(
        order_number=_generate_order_number(db),
        buyer_id=user.id,
        farmer_id=farmer_id,
        purchase_request_id=pr.id if pr else None,
        status="pending",
        delivery_address=payload.delivery_address.strip(),
        delivery_latitude=payload.delivery_latitude,
        delivery_longitude=payload.delivery_longitude,
        expected_delivery_date=payload.expected_delivery_date,
        notes=payload.notes.strip(),
        transport_cost=payload.transport_cost,
        payment_status="unpaid",
        placed_at=utcnow(),
    )
    subtotal = 0.0
    db.add(order)
    db.flush()
    for item, listing in zip(payload.items, listings):
        unit_price = item.unit_price if item.unit_price is not None else listing.expected_price
        line_total = round(item.quantity * unit_price, 2)
        subtotal += line_total
        db.add(
            OrderItem(
                order_id=order.id,
                listing_id=listing.id,
                crop_name=listing.crop.name,
                quantity=item.quantity,
                unit=listing.unit,
                unit_price=unit_price,
                line_total=line_total,
            )
        )
        listing.quantity_reserved = float(listing.quantity_reserved or 0) + item.quantity
        if listing.quantity_remaining <= 0:
            listing.availability_status = "reserved"
    order.subtotal = round(subtotal, 2)
    order.total_amount = round(subtotal + payload.transport_cost, 2)
    if pr:
        pr.status = "accepted"
    db.commit()
    db.refresh(order)
    notify(db, farmer_id, "New order received", f"{user.full_name} placed order {order.order_number} for ₹{order.total_amount:g}.", "order", "/farmer")
    audit(db, user, "order_created", "order", order.id, f"{order.order_number} | ₹{order.total_amount}", client_ip(request))
    db.commit()
    db.refresh(order)
    return serialize_order(order)


@router.get("/orders")
def list_orders(
    status: Optional[str] = None,
    q: Optional[str] = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(Order)
    if user.role_name == RoleName.ADMIN.value:
        pass
    elif user.role_name in BUYER_ROLE_VALUES:
        query = query.filter(Order.buyer_id == user.id)
    elif user.role_name in {RoleName.FARMER.value, RoleName.FPO_ADMIN.value}:
        query = query.filter(Order.farmer_id == user.id)
    else:
        raise HTTPException(status_code=403, detail="Orders are not available for this role")
    if status:
        query = query.filter(Order.status == status)
    if q:
        like = f"%{q.strip()}%"
        query = query.filter(or_(Order.order_number.ilike(like), Order.delivery_address.ilike(like)))
    query = query.order_by(Order.created_at.desc())
    result = paginate(query, page, page_size)
    result["items"] = [serialize_order(o, detail=True) for o in result["items"]]
    return result


@router.get("/orders/{order_id}")
def get_order(order_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    order, _ = _get_order_for(db, order_id, user)
    return serialize_order(order)


@router.get("/orders/{order_id}/tracking")
def track_order(order_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    order, _ = _get_order_for(db, order_id, user)
    timeline = []
    for field, label in [
        ("placed_at", "Order placed"),
        ("accepted_at", "Accepted by farmer"),
        ("confirmed_at", "Confirmed by buyer"),
        ("dispatched_at", "Dispatched"),
        ("delivered_at", "Delivered"),
        ("completed_at", "Completed"),
        ("cancelled_at", "Cancelled"),
    ]:
        value = getattr(order, field)
        if value:
            timeline.append({"event": label, "timestamp": value.isoformat(), "status": field.replace("_at", "")})
    timeline.sort(key=lambda t: t["timestamp"])
    bookings = (
        db.query(TransportBooking)
        .filter(TransportBooking.order_id == order.id)
        .order_by(TransportBooking.created_at.desc())
        .all()
    )
    return {
        "order_id": order.id,
        "order_number": order.order_number,
        "status": order.status,
        "payment_status": order.payment_status,
        "delivery_address": order.delivery_address,
        "expected_delivery_date": order.expected_delivery_date.isoformat() if order.expected_delivery_date else None,
        "timeline": timeline,
        "transport": [
            {
                "id": b.id,
                "status": b.status,
                "pickup_location": b.pickup_location,
                "drop_location": b.drop_location,
                "distance_km": b.distance_km,
                "tracking_note": b.tracking_note,
                "vehicle_registration": b.vehicle.registration_number if b.vehicle else None,
                "driver_name": b.vehicle.driver_name if b.vehicle else None,
                "driver_phone": b.vehicle.driver_phone if b.vehicle else None,
                "estimated_cost": b.estimated_cost,
                "updated_at": b.updated_at.isoformat() if b.updated_at else None,
            }
            for b in bookings
        ],
    }


@router.post("/orders/{order_id}/status")
def update_order_status(
    order_id: int,
    payload: OrderStatusUpdate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    order, party = _get_order_for(db, order_id, user)
    target = payload.status
    if target == "cancelled":
        raise HTTPException(status_code=400, detail="Use the cancel endpoint with a reason to cancel an order")
    if target not in STATUS_TRANSITIONS.get(order.status, set()):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot move order from '{order.status}' to '{target}'",
        )
    if party not in STATUS_ACTORS[target]:
        raise HTTPException(status_code=403, detail=f"Only the {' or '.join(sorted(STATUS_ACTORS[target]))} can mark this order as {target}")
    if target == "completed":
        if order.payment_status != "paid":
            raise HTTPException(status_code=400, detail="Payment must be completed before the order can be completed")
        fee_percent = 2.0
        setting = db.query(SystemSetting).filter(SystemSetting.key == "platform_fee_percent").first()
        if setting:
            try:
                fee_percent = float(setting.value)
            except ValueError:
                fee_percent = 2.0
        for item in order.items:
            listing = db.get(ProduceListing, item.listing_id)
            if not listing:
                continue
            listing.quantity_available = max(0.0, float(listing.quantity_available or 0) - float(item.quantity))
            listing.quantity_reserved = max(0.0, float(listing.quantity_reserved or 0) - float(item.quantity))
            if listing.quantity_remaining <= 0 and listing.quantity_available <= 0:
                listing.availability_status = "sold_out"
        fee = round(order.subtotal * fee_percent / 100.0, 2)
        db.add(Transaction(order_id=order.id, user_id=order.farmer_id, txn_type="sale", amount=order.subtotal, status="completed", reference=f"TXN-{order.id}", description=f"Sale proceeds — {order.order_number}"))
        db.add(Transaction(order_id=order.id, user_id=order.farmer_id, txn_type="fee", amount=fee, status="completed", reference=f"FEE-{order.id}", description=f"Platform fee {fee_percent:g}% — {order.order_number}"))

    setattr(order, TIMESTAMP_FIELD[target], utcnow())
    order.status = target
    if payload.note:
        order.notes = (order.notes + "\n" + payload.note).strip()
    counterparty = order.farmer_id if party in {"buyer", "admin"} else order.buyer_id
    notify(db, counterparty, f"Order {target}", f"Order {order.order_number} is now {target}.", "order", "/buyer" if party == "farmer" else "/farmer")
    audit(db, user, f"order_{target}", "order", order.id, payload.note[:200], client_ip(request))
    db.commit()
    db.refresh(order)
    return serialize_order(order)


@router.post("/orders/{order_id}/cancel")
def cancel_order(
    order_id: int,
    payload: CancelRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    order, party = _get_order_for(db, order_id, user)
    allowed_from = {"pending", "accepted", "confirmed"}
    if order.status not in allowed_from:
        raise HTTPException(status_code=400, detail=f"Orders in '{order.status}' status cannot be cancelled here")
    if party == "farmer" and order.status != "pending":
        raise HTTPException(status_code=403, detail="Farmer can only cancel a pending order; raise a dispute after acceptance")
    _release_reservations(db, order)
    order.status = "cancelled"
    order.cancelled_at = utcnow()
    order.cancellation_reason = payload.reason.strip()
    counterparty = order.farmer_id if party in {"buyer", "admin"} else order.buyer_id
    notify(db, counterparty, "Order cancelled", f"Order {order.order_number} was cancelled: {payload.reason}", "order", "/buyer")
    audit(db, user, "order_cancelled", "order", order.id, payload.reason[:300], client_ip(request))
    db.commit()
    db.refresh(order)
    return serialize_order(order)


@router.post("/orders/{order_id}/pay")
def pay_order(
    order_id: int,
    payload: PaymentCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    order, party = _get_order_for(db, order_id, user)
    if party not in {"buyer", "admin"}:
        raise HTTPException(status_code=403, detail="Only the buyer can pay for this order")
    if settings.is_production:
        raise HTTPException(status_code=503, detail="Online payments are unavailable until a payment provider is configured")
    if order.status in {"cancelled", "completed", "disputed"}:
        raise HTTPException(status_code=400, detail=f"Cannot pay an order in '{order.status}' status")
    if order.payment_status == "paid":
        raise HTTPException(status_code=400, detail="This order is already paid")
    amount = payload.amount if payload.amount is not None else order.total_amount
    if abs(amount - order.total_amount) > 0.01:
        raise HTTPException(status_code=400, detail=f"Payment must match the order total of ₹{order.total_amount:g}")
    ref = f"MOCK-{secrets.token_hex(4).upper()}"
    payment = Payment(
        order_id=order.id,
        amount=amount,
        method="mock" if payload.method == "mock" else payload.method,
        status="paid",
        provider_ref=ref,
        paid_at=utcnow(),
        is_mock=True,
    )
    db.add(payment)
    order.payment_status = "paid"
    notify(db, order.farmer_id, "Payment received", f"Payment of ₹{amount:g} received for order {order.order_number} (mock gateway).", "payment", "/farmer")
    audit(db, user, "order_paid", "order", order.id, f"₹{amount} via {payload.method} ({ref})", client_ip(request))
    db.commit()
    db.refresh(order)
    result = serialize_order(order)
    result["payment"] = {"provider_ref": ref, "amount": amount, "method": payload.method, "is_mock": True, "note": "Development mock payment gateway. No real money moved."}
    return result


@router.post("/orders/{order_id}/dispute", status_code=201)
def raise_dispute(
    order_id: int,
    payload: DisputeCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    order, party = _get_order_for(db, order_id, user)
    if party == "admin":
        raise HTTPException(status_code=400, detail="Admins resolve disputes; they cannot raise them")
    if order.status in {"cancelled", "completed"}:
        raise HTTPException(status_code=400, detail="Disputes cannot be raised on cancelled or completed orders")
    existing = db.query(Dispute).filter(Dispute.order_id == order.id, Dispute.status.in_(["open", "investigating"])).first()
    if existing:
        raise HTTPException(status_code=400, detail="An open dispute already exists for this order")
    dispute = Dispute(order_id=order.id, raised_by=user.id, reason=payload.reason.strip(), description=payload.description.strip(), status="open")
    db.add(dispute)
    order.status = "disputed"
    counterparty = order.farmer_id if party == "buyer" else order.buyer_id
    notify(db, counterparty, "Dispute raised", f"A dispute was raised on order {order.order_number}: {payload.reason}", "dispute", "/buyer")
    for admin in db.query(User).all():
        if admin.role_name == RoleName.ADMIN.value:
            notify(db, admin.id, "New order dispute", f"Order {order.order_number}: {payload.reason}", "dispute", "/admin")
    audit(db, user, "dispute_raised", "order", order.id, payload.reason[:200], client_ip(request))
    db.commit()
    db.refresh(dispute)
    return {"id": dispute.id, "order_id": order.id, "reason": dispute.reason, "status": dispute.status, "message": "Dispute raised. An administrator will review it."}


@router.post("/orders/{order_id}/review", status_code=201)
def review_order(
    order_id: int,
    payload: ReviewCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    order, party = _get_order_for(db, order_id, user)
    if party == "admin":
        raise HTTPException(status_code=400, detail="Admins cannot review orders")
    if order.status not in {"delivered", "completed"}:
        raise HTTPException(status_code=400, detail="You can review an order after it is delivered or completed")
    if db.query(Review).filter(Review.order_id == order.id, Review.reviewer_id == user.id).first():
        raise HTTPException(status_code=409, detail="You have already reviewed this order")
    reviewee_id = order.farmer_id if party == "buyer" else order.buyer_id
    review = Review(order_id=order.id, reviewer_id=user.id, reviewee_id=reviewee_id, rating=payload.rating, comment=payload.comment.strip())
    db.add(review)
    db.commit()
    db.refresh(review)
    return {"id": review.id, "order_id": order.id, "rating": review.rating, "comment": review.comment, "message": "Review submitted"}
