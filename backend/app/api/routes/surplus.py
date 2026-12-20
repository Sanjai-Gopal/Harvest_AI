"""Surplus produce alerts and food-loss analytics."""
import math
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.deps import client_ip, get_current_user, get_optional_user, require_aadhaar_verified
from app.core.geo import haversine_km
from app.core.roles import BUYER_ROLES, RoleName, as_values
from app.core.services import audit, get_or_404, notify, utcnow
from app.db.session import get_db
from app.models import BuyerProfile, Crop, ProduceListing, SurplusAlert, User
from app.schemas import SurplusCreate, SurplusUpdate

router = APIRouter(prefix="/surplus", tags=["surplus"])


def _expire_overdue(db: Session) -> None:
    today = date.today()
    db.query(SurplusAlert).filter(
        SurplusAlert.status == "active", SurplusAlert.urgency_date < today
    ).update({"status": "expired"}, synchronize_session=False)
    db.commit()


def serialize_alert(a: SurplusAlert, near_lat: Optional[float] = None, near_lng: Optional[float] = None) -> dict:
    days_left = (a.urgency_date - date.today()).days
    discount_pct = (
        round((a.original_price - a.discounted_price) / a.original_price * 100, 1)
        if a.original_price
        else 0
    )
    farmer = a.farmer
    fp = farmer.farmer_profile if farmer else None
    data = {
        "id": a.id,
        "farmer_id": a.farmer_id,
        "listing_id": a.listing_id,
        "crop_id": a.crop_id,
        "crop": a.crop.name if a.crop else "",
        "title": a.title,
        "quantity": a.quantity,
        "unit": a.unit,
        "original_price": a.original_price,
        "discounted_price": a.discounted_price,
        "discount_pct": discount_pct,
        "urgency_date": a.urgency_date.isoformat(),
        "days_left": days_left,
        "urgency_score": a.urgency_score,
        "pickup_location": a.pickup_location,
        "district": a.district,
        "state": a.state,
        "latitude": a.latitude,
        "longitude": a.longitude,
        "condition_note": a.condition_note,
        "status": a.status,
        "notified_count": a.notified_count,
        "created_at": a.created_at.isoformat() if a.created_at else None,
        "is_demo": a.is_demo,
        "farmer": {
            "id": farmer.id,
            "full_name": farmer.full_name,
            "phone": farmer.phone,
            "is_verified": farmer.is_verified,
            "farm_name": fp.farm_name if fp else "",
            "village": fp.village if fp else "",
        }
        if farmer
        else None,
    }
    if near_lat is not None and near_lng is not None:
        data["distance_km"] = haversine_km(near_lat, near_lng, a.latitude, a.longitude)
    return data


@router.get("")
def list_alerts(
    crop_id: Optional[int] = None,
    district: Optional[str] = None,
    state: Optional[str] = None,
    status: str = "active",
    near_lat: Optional[float] = None,
    near_lng: Optional[float] = None,
    radius_km: Optional[float] = Query(default=None, gt=0),
    sort: str = "urgency",
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=12, ge=1, le=100),
    db: Session = Depends(get_db),
):
    _expire_overdue(db)
    q = db.query(SurplusAlert)
    if status and status != "all":
        q = q.filter(SurplusAlert.status == status)
    if crop_id:
        q = q.filter(SurplusAlert.crop_id == crop_id)
    if district:
        q = q.filter(SurplusAlert.district.ilike(f"%{district}%"))
    if state:
        q = q.filter(SurplusAlert.state.ilike(f"%{state}%"))
    rows = q.all()
    items = [serialize_alert(a, near_lat, near_lng) for a in rows]
    if near_lat is not None and near_lng is not None and radius_km:
        items = [i for i in items if i.get("distance_km") is not None and i["distance_km"] <= radius_km]
    if sort == "distance" and near_lat is not None and near_lng is not None:
        items.sort(key=lambda i: i.get("distance_km") if i.get("distance_km") is not None else 1e9)
    elif sort == "discount":
        items.sort(key=lambda i: -i["discount_pct"])
    elif sort == "newest":
        items.sort(key=lambda i: i["created_at"] or "", reverse=True)
    else:
        items.sort(key=lambda i: (i["urgency_date"], -i["urgency_score"]))
    total = len(items)
    start = (page - 1) * page_size
    return {
        "items": items[start : start + page_size],
        "total": total,
        "page": page,
        "page_size": page_size,
        "pages": max(1, math.ceil(total / page_size)),
    }


@router.get("/mine")
def my_alerts(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user.role_name not in {RoleName.FARMER.value, RoleName.FPO_ADMIN.value, RoleName.ADMIN.value}:
        raise HTTPException(status_code=403, detail="Only farmer accounts have surplus alerts")
    _expire_overdue(db)
    q = db.query(SurplusAlert)
    if user.role_name != RoleName.ADMIN.value:
        q = q.filter(SurplusAlert.farmer_id == user.id)
    rows = q.order_by(SurplusAlert.created_at.desc()).all()
    return {"items": [serialize_alert(a) for a in rows], "total": len(rows)}


@router.get("/analytics")
def surplus_analytics(db: Session = Depends(get_db)):
    _expire_overdue(db)
    today = date.today()
    all_alerts = db.query(SurplusAlert).all()
    active = [a for a in all_alerts if a.status == "active"]
    claimed = [a for a in all_alerts if a.status == "claimed"]

    kg_at_risk = sum(a.quantity for a in active)
    value_at_risk = sum(a.quantity * a.discounted_price for a in active)
    full_value = sum(a.quantity * a.original_price for a in active)
    diverted_kg = sum(a.quantity for a in claimed)
    diverted_value = sum(a.quantity * a.discounted_price for a in claimed)

    by_crop_map: dict[str, dict] = defaultdict(lambda: {"quantity": 0.0, "value": 0.0, "alerts": 0})
    by_district_map: dict[str, dict] = defaultdict(lambda: {"quantity": 0.0, "value": 0.0, "alerts": 0})
    for a in active:
        crop_name = a.crop.name if a.crop else "Unknown"
        by_crop_map[crop_name]["quantity"] += a.quantity
        by_crop_map[crop_name]["value"] += a.quantity * a.discounted_price
        by_crop_map[crop_name]["alerts"] += 1
        district = a.district or "Unspecified"
        by_district_map[district]["quantity"] += a.quantity
        by_district_map[district]["value"] += a.quantity * a.discounted_price
        by_district_map[district]["alerts"] += 1

    buckets = {"critical_0_2_days": 0, "urgent_3_7_days": 0, "planned_8_plus_days": 0}
    for a in active:
        days = (a.urgency_date - today).days
        if days <= 2:
            buckets["critical_0_2_days"] += 1
        elif days <= 7:
            buckets["urgent_3_7_days"] += 1
        else:
            buckets["planned_8_plus_days"] += 1

    # Monthly trend (last 6 months)
    months: dict[str, dict] = {}
    for i in range(5, -1, -1):
        d = (today.replace(day=1) - timedelta(days=0))
        y, m = today.year, today.month - i
        while m <= 0:
            m += 12
            y -= 1
        months[f"{y}-{m:02d}"] = {"month": f"{y}-{m:02d}", "alerts": 0, "quantity": 0.0, "value": 0.0}
    for a in all_alerts:
        key = a.created_at.strftime("%Y-%m") if a.created_at else None
        if key in months:
            months[key]["alerts"] += 1
            months[key]["quantity"] += a.quantity
            months[key]["value"] += a.quantity * a.discounted_price

    # Spoilage risk among ordinary active listings based on crop shelf life.
    risky = []
    listings = (
        db.query(ProduceListing)
        .filter(
            ProduceListing.availability_status == "available",
            ProduceListing.quantity_available > func.coalesce(ProduceListing.quantity_reserved, 0),
        )
        .all()
    )
    for l in listings:
        crop = l.crop
        if not crop or not l.harvest_date:
            continue
        age_days = (today - l.harvest_date).days
        if age_days < 0:
            continue
        shelf = max(1, crop.shelf_life_days or 7)
        ratio = age_days / shelf
        if ratio >= 0.6:
            risky.append(
                {
                    "listing_id": l.id,
                    "title": l.title,
                    "crop": crop.name,
                    "quantity": l.quantity_remaining,
                    "unit": l.unit,
                    "age_days": age_days,
                    "shelf_life_days": shelf,
                    "risk_pct": round(min(100.0, ratio * 100), 1),
                    "value": round(l.quantity_remaining * l.expected_price, 2),
                    "district": l.district,
                    "is_surplus": l.is_surplus,
                }
            )
    risky.sort(key=lambda r: -r["risk_pct"])

    return {
        "summary": {
            "active_alerts": len(active),
            "total_alerts": len(all_alerts),
            "claimed_alerts": len(claimed),
            "kg_at_risk": round(kg_at_risk, 1),
            "value_at_risk": round(value_at_risk, 2),
            "full_value": round(full_value, 2),
            "potential_discount_loss": round(full_value - value_at_risk, 2),
            "diverted_kg": round(diverted_kg, 1),
            "diverted_value": round(diverted_value, 2),
            "high_risk_listings": len(risky),
        },
        "urgency_buckets": buckets,
        "by_crop": [
            {"crop": k, **{kk: round(vv, 2) if isinstance(vv, float) else vv for kk, vv in v.items()}}
            for k, v in sorted(by_crop_map.items(), key=lambda kv: -kv[1]["quantity"])
        ],
        "by_district": [
            {"district": k, **{kk: round(vv, 2) if isinstance(vv, float) else vv for kk, vv in v.items()}}
            for k, v in sorted(by_district_map.items(), key=lambda kv: -kv[1]["quantity"])
        ],
        "monthly": list(months.values()),
        "risky_listings": risky[:20],
        "active_alerts": [serialize_alert(a) for a in sorted(active, key=lambda x: x.urgency_date)],
        "note": "Based on platform surplus alerts and harvest dates relative to crop shelf life. Larger values indicate greater urgency, not confirmed spoilage.",
    }


@router.post("", status_code=201)
def create_alert(
    payload: SurplusCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user.role_name not in {RoleName.FARMER.value, RoleName.FPO_ADMIN.value}:
        raise HTTPException(status_code=403, detail="Only farmer accounts can create surplus alerts")
    require_aadhaar_verified(user)
    crop = get_or_404(db, Crop, payload.crop_id, "Crop")
    if payload.urgency_date < date.today():
        raise HTTPException(status_code=400, detail="Urgency date cannot be in the past")
    listing = None
    if payload.listing_id:
        listing = get_or_404(db, ProduceListing, payload.listing_id, "Listing")
        if listing.farmer_id != user.id:
            raise HTTPException(status_code=403, detail="You can only link your own listing to a surplus alert")
        if payload.quantity > listing.quantity_remaining:
            raise HTTPException(status_code=400, detail=f"Alert quantity exceeds the listing's available stock ({listing.quantity_remaining:g} {listing.unit})")
        listing.is_surplus = True
    fp = user.farmer_profile
    alert = SurplusAlert(
        farmer_id=user.id,
        listing_id=listing.id if listing else None,
        crop_id=crop.id,
        title=payload.title.strip(),
        quantity=payload.quantity,
        unit=payload.unit or crop.unit,
        original_price=payload.original_price,
        discounted_price=payload.discounted_price,
        urgency_date=payload.urgency_date,
        pickup_location=payload.pickup_location or (listing.village + ", " + listing.district if listing else ""),
        district=payload.district or (listing.district if listing else (fp.district if fp else "")),
        state=payload.state or (listing.state if listing else (fp.state if fp else "")),
        latitude=payload.latitude if payload.latitude is not None else (listing.latitude if listing else (fp.latitude if fp else None)),
        longitude=payload.longitude if payload.longitude is not None else (listing.longitude if listing else (fp.longitude if fp else None)),
        condition_note=payload.condition_note,
        status="active",
    )
    db.add(alert)
    db.flush()

    # Notify buyers whose preferences match this crop (or who have no preferences).
    buyer_roles = as_values(BUYER_ROLES)
    notified = 0
    for bp in db.query(BuyerProfile).all():
        buyer = db.get(User, bp.user_id)
        if not buyer or not buyer.is_active or buyer.role_name not in buyer_roles:
            continue
        prefs = [p.strip().lower() for p in (bp.preferred_crops or "").split(",") if p.strip()]
        if not prefs or crop.name.lower() in prefs:
            notify(
                db,
                buyer.id,
                "Urgent surplus alert",
                f"{alert.title} — {alert.quantity:g} {alert.unit} at ₹{alert.discounted_price:g} (pickup {alert.pickup_location}).",
                "surplus",
                "/surplus",
            )
            notified += 1
    alert.notified_count = notified
    db.commit()
    audit(db, user, "surplus_alert_created", "surplus_alert", alert.id, f"{alert.title} | notified {notified} buyers", client_ip(request))
    db.commit()
    db.refresh(alert)
    return serialize_alert(alert)


@router.get("/{alert_id}")
def get_alert(alert_id: int, db: Session = Depends(get_db)):
    alert = get_or_404(db, SurplusAlert, alert_id, "Surplus alert")
    return serialize_alert(alert)


@router.patch("/{alert_id}")
def update_alert(
    alert_id: int,
    payload: SurplusUpdate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    alert = get_or_404(db, SurplusAlert, alert_id, "Surplus alert")
    if alert.farmer_id != user.id and user.role_name != RoleName.ADMIN.value:
        raise HTTPException(status_code=403, detail="Only the owner can update this surplus alert")
    data = payload.model_dump(exclude_unset=True)
    if "discounted_price" in data and data["discounted_price"] > alert.original_price:
        raise HTTPException(status_code=400, detail="Discounted price cannot exceed the original price")
    for k, v in data.items():
        setattr(alert, k, v)
    if data.get("status") in {"cancelled", "claimed"} and alert.listing:
        alert.listing.is_surplus = False
    db.commit()
    audit(db, user, "surplus_alert_updated", "surplus_alert", alert.id, ", ".join(data.keys()), client_ip(request))
    db.commit()
    db.refresh(alert)
    return serialize_alert(alert)


@router.post("/{alert_id}/claim")
def claim_alert(
    alert_id: int,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user.role_name not in as_values(BUYER_ROLES):
        raise HTTPException(status_code=403, detail="Only buyer accounts can claim surplus produce")
    require_aadhaar_verified(user)
    alert = get_or_404(db, SurplusAlert, alert_id, "Surplus alert")
    _expire_overdue(db)
    db.refresh(alert)
    if alert.status != "active":
        raise HTTPException(status_code=400, detail=f"This alert is no longer active (status: {alert.status})")
    if alert.farmer_id == user.id:
        raise HTTPException(status_code=400, detail="You cannot claim your own surplus alert")
    alert.status = "claimed"
    if alert.listing:
        alert.listing.is_surplus = False
    notify(db, alert.farmer_id, "Surplus produce claimed", f"{user.full_name} is interested in '{alert.title}'. Contact them at {user.phone or user.email}.", "surplus", "/surplus")
    audit(db, user, "surplus_alert_claimed", "surplus_alert", alert.id, alert.title, client_ip(request))
    db.commit()
    db.refresh(alert)
    return {"message": "Claim recorded. The farmer has been notified with your contact details.", "alert": serialize_alert(alert)}


@router.post("/{alert_id}/cancel")
def cancel_alert(
    alert_id: int,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    alert = get_or_404(db, SurplusAlert, alert_id, "Surplus alert")
    if alert.farmer_id != user.id and user.role_name != RoleName.ADMIN.value:
        raise HTTPException(status_code=403, detail="Only the owner can cancel this surplus alert")
    alert.status = "cancelled"
    if alert.listing:
        alert.listing.is_surplus = False
    db.commit()
    audit(db, user, "surplus_alert_cancelled", "surplus_alert", alert.id, "", client_ip(request))
    db.commit()
    return {"message": "Surplus alert cancelled", "id": alert.id}
