"""Small shared service helpers: serialization, pagination, audit, notifications."""
import math
from typing import Any, Optional

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.aadhaar import mask_aadhaar_last4
from app.core.storage import resolve_image_url
from app.db.base import utcnow
from app.models import AuditLog, Notification, User


def paginate(query, page: int, page_size: int):
    page = max(1, page)
    page_size = max(1, min(page_size, 100))
    total = query.order_by(None).count()
    items = query.offset((page - 1) * page_size).limit(page_size).all()
    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "pages": max(1, math.ceil(total / page_size)),
    }


def audit(
    db: Session,
    user: Optional[User],
    action: str,
    entity_type: str = "",
    entity_id: Any = "",
    detail: str = "",
    ip: str = "",
) -> None:
    db.add(
        AuditLog(
            user_id=user.id if user else None,
            action=action,
            entity_type=entity_type,
            entity_id=str(entity_id),
            detail=detail[:2000],
            ip_address=ip,
        )
    )


def notify(db: Session, user_id: int, title: str, message: str, notif_type: str = "info", link: str = ""):
    db.add(
        Notification(
            user_id=user_id,
            title=title,
            message=message,
            notif_type=notif_type,
            link=link,
        )
    )


def serialize_user(user: User) -> dict:
    data = {
        "id": user.id,
        "email": user.email,
        "phone": user.phone,
        "full_name": user.full_name,
        "role": user.role_name,
        "role_label": user.role.label if user.role else "",
        "is_active": user.is_active,
        "is_verified": user.is_verified,
        "aadhaar_verified": bool(user.aadhaar_verified_at),
        "aadhaar_masked": mask_aadhaar_last4(user.aadhaar_last4 or ""),
        "aadhaar_verified_at": user.aadhaar_verified_at.isoformat() if user.aadhaar_verified_at else None,
        "preferred_language": user.preferred_language,
        "avatar_url": user.avatar_url,
        "created_at": user.created_at.isoformat() if user.created_at else None,
        "last_login_at": user.last_login_at.isoformat() if user.last_login_at else None,
        "farmer_profile": None,
        "buyer_profile": None,
    }
    if user.farmer_profile:
        fp = user.farmer_profile
        data["farmer_profile"] = {
            "id": fp.id,
            "farm_name": fp.farm_name,
            "village": fp.village,
            "district": fp.district,
            "state": fp.state,
            "latitude": fp.latitude,
            "longitude": fp.longitude,
            "land_size_acres": fp.land_size_acres,
            "primary_crops": fp.primary_crops,
            "farming_type": fp.farming_type,
            "bio": fp.bio,
            "verification_status": fp.verification_status,
            "verification_note": fp.verification_note,
            "fpo_id": fp.fpo_id,
        }
    if user.buyer_profile:
        bp = user.buyer_profile
        data["buyer_profile"] = {
            "id": bp.id,
            "business_name": bp.business_name,
            "buyer_type": bp.buyer_type,
            "gst_number": bp.gst_number,
            "address": bp.address,
            "city": bp.city,
            "district": bp.district,
            "state": bp.state,
            "latitude": bp.latitude,
            "longitude": bp.longitude,
            "preferred_crops": bp.preferred_crops,
            "monthly_volume_kg": bp.monthly_volume_kg,
            "max_price_per_kg": bp.max_price_per_kg,
            "delivery_preference": bp.delivery_preference,
            "organization_id": bp.organization_id,
            "verification_status": bp.verification_status,
            "verification_note": bp.verification_note,
        }
    return data


def serialize_listing(
    listing, include_farmer: bool = True, viewer_id: Optional[int] = None, rating: Optional[float] = None
) -> dict:
    farmer = listing.farmer
    data = {
        "id": listing.id,
        "title": listing.title,
        "description": listing.description,
        "crop_id": listing.crop_id,
        "crop": {
            "id": listing.crop.id,
            "name": listing.crop.name,
            "local_names": listing.crop.local_names or {},
            "category": listing.crop.category.name if listing.crop.category else "",
            "category_id": listing.crop.category_id,
            "is_perishable": listing.crop.is_perishable,
            "shelf_life_days": listing.crop.shelf_life_days,
        }
        if listing.crop
        else None,
        "farmer_id": listing.farmer_id,
        "quantity_available": listing.quantity_available,
        "quantity_reserved": listing.quantity_reserved,
        "quantity_remaining": listing.quantity_remaining,
        "unit": listing.unit,
        "quality_grade": listing.quality_grade,
        "harvest_date": listing.harvest_date.isoformat() if listing.harvest_date else None,
        "expected_price": listing.expected_price,
        "min_order_quantity": listing.min_order_quantity,
        "village": listing.village,
        "district": listing.district,
        "state": listing.state,
        "latitude": listing.latitude,
        "longitude": listing.longitude,
        "is_organic": listing.is_organic,
        "availability_status": listing.availability_status,
        "is_surplus": listing.is_surplus,
        "primary_image_url": resolve_image_url(listing.primary_image_url or ""),
        "views_count": listing.views_count,
        "created_at": listing.created_at.isoformat() if listing.created_at else None,
        "is_demo": listing.is_demo,
        "images": [
            {"id": i.id, "url": resolve_image_url(i.url), "alt_text": i.alt_text, "is_primary": i.is_primary}
            for i in listing.images
        ],
    }
    if include_farmer and farmer:
        fp = farmer.farmer_profile
        data["farmer"] = {
            "id": farmer.id,
            "full_name": farmer.full_name,
            # Contact details are only shared with authenticated viewers; the
            # public marketplace API never exposes farmer phone numbers.
            "phone": farmer.phone if viewer_id is not None else "",
            "is_verified": farmer.is_verified,
            "farm_name": fp.farm_name if fp else "",
            "village": fp.village if fp else listing.village,
            "district": fp.district if fp else listing.district,
            "state": fp.state if fp else listing.state,
            "rating": rating,
        }
    return data


def _rating_for(user_id: int) -> Optional[float]:
    # Rating aggregates are attached by routes that have a session; this is a
    # placeholder that returns None rather than inventing a value.
    return None


def serialize_order(order, detail: bool = True) -> dict:
    data = {
        "id": order.id,
        "order_number": order.order_number,
        "buyer_id": order.buyer_id,
        "farmer_id": order.farmer_id,
        "buyer": {"id": order.buyer.id, "full_name": order.buyer.full_name, "phone": order.buyer.phone}
        if order.buyer
        else None,
        "farmer": {
            "id": order.farmer.id,
            "full_name": order.farmer.full_name,
            "phone": order.farmer.phone,
        }
        if order.farmer
        else None,
        "status": order.status,
        "subtotal": order.subtotal,
        "transport_cost": order.transport_cost,
        "total_amount": order.total_amount,
        "currency": order.currency,
        "delivery_address": order.delivery_address,
        "expected_delivery_date": order.expected_delivery_date.isoformat()
        if order.expected_delivery_date
        else None,
        "notes": order.notes,
        "payment_status": order.payment_status,
        "placed_at": order.placed_at.isoformat() if order.placed_at else None,
        "accepted_at": order.accepted_at.isoformat() if order.accepted_at else None,
        "confirmed_at": order.confirmed_at.isoformat() if order.confirmed_at else None,
        "dispatched_at": order.dispatched_at.isoformat() if order.dispatched_at else None,
        "delivered_at": order.delivered_at.isoformat() if order.delivered_at else None,
        "completed_at": order.completed_at.isoformat() if order.completed_at else None,
        "cancelled_at": order.cancelled_at.isoformat() if order.cancelled_at else None,
        "cancellation_reason": order.cancellation_reason,
        "created_at": order.created_at.isoformat() if order.created_at else None,
        "is_demo": order.is_demo,
        "items": [
            {
                "id": i.id,
                "listing_id": i.listing_id,
                "crop_name": i.crop_name,
                "quantity": i.quantity,
                "unit": i.unit,
                "unit_price": i.unit_price,
                "line_total": i.line_total,
            }
            for i in order.items
        ],
    }
    if detail:
        data["payments"] = [
            {
                "id": p.id,
                "amount": p.amount,
                "method": p.method,
                "status": p.status,
                "provider_ref": p.provider_ref,
                "paid_at": p.paid_at.isoformat() if p.paid_at else None,
                "is_mock": p.is_mock,
            }
            for p in order.payments
        ]
        data["disputes"] = [
            {
                "id": d.id,
                "reason": d.reason,
                "description": d.description,
                "status": d.status,
                "resolution": d.resolution,
                "created_at": d.created_at.isoformat() if d.created_at else None,
            }
            for d in order.disputes
        ]
        data["transport_bookings"] = [
            {
                "id": b.id,
                "status": b.status,
                "pickup_location": b.pickup_location,
                "drop_location": b.drop_location,
                "estimated_cost": b.estimated_cost,
                "tracking_note": b.tracking_note,
            }
            for b in order.transport_bookings
        ]
    return data


def get_or_404(db: Session, model, obj_id: int, name: str = "Record"):
    obj = db.get(model, obj_id)
    if not obj:
        raise HTTPException(status_code=404, detail=f"{name} not found")
    return obj


def now():
    return utcnow()
