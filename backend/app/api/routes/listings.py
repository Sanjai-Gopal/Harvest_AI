"""Produce listing CRUD, search, stock management, images and buyer matching."""
import secrets
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.deps import client_ip, get_current_user, get_optional_user, require_aadhaar_verified, require_roles
from app.core.roles import RoleName
from app.core.services import audit, get_or_404, paginate, serialize_listing
from app.core.storage import resolve_image_url, save_image_bytes
from app.db.session import get_db
from app.models import Crop, ProductImage, ProduceListing, Review, SurplusAlert, User
from app.schemas import ImageCreate, ListingCreate, ListingUpdate, StockUpdate
from app.services.matching import rank_buyers

router = APIRouter(prefix="/listings", tags=["listings"])

ALLOWED_IMAGE_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}
SELLER_ROLES = {RoleName.FARMER.value, RoleName.FPO_ADMIN.value}


def detect_image_content_type(data: bytes) -> Optional[str]:
    """Validate the actual file signature, not only the client MIME header."""
    if len(data) >= 3 and data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if len(data) >= 8 and data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def _rating_map(db: Session, farmer_ids: set[int]) -> dict[int, float]:
    if not farmer_ids:
        return {}
    rows = (
        db.query(Review.reviewee_id, func.avg(Review.rating))
        .filter(Review.reviewee_id.in_(farmer_ids))
        .group_by(Review.reviewee_id)
        .all()
    )
    return {uid: round(float(avg), 1) for uid, avg in rows}


def _is_owner(listing: ProduceListing, user: User) -> bool:
    return user.role_name == RoleName.ADMIN.value or listing.farmer_id == user.id


def _validate_listing_fields(payload, db: Session):
    crop = db.get(Crop, payload.crop_id)
    if not crop:
        raise HTTPException(status_code=404, detail="Selected crop does not exist")
    if payload.min_order_quantity > payload.quantity_available:
        raise HTTPException(status_code=400, detail="Minimum order quantity cannot exceed available quantity")
    if payload.harvest_date and payload.harvest_date > __import__("datetime").date.today():
        raise HTTPException(status_code=400, detail="Harvest date cannot be in the future")
    return crop


@router.get("")
def search_listings(
    q: Optional[str] = None,
    crop_id: Optional[int] = None,
    category_id: Optional[int] = None,
    state: Optional[str] = None,
    district: Optional[str] = None,
    min_price: Optional[float] = Query(default=None, ge=0),
    max_price: Optional[float] = Query(default=None, ge=0),
    grade: Optional[str] = None,
    organic: Optional[str] = None,
    surplus: Optional[bool] = None,
    farmer_id: Optional[int] = None,
    status: Optional[str] = "available",
    sort: str = "newest",
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=12, ge=1, le=100),
    db: Session = Depends(get_db),
    viewer: Optional[User] = Depends(get_optional_user),
):
    query = db.query(ProduceListing).join(Crop, ProduceListing.crop_id == Crop.id)
    is_admin = bool(viewer and viewer.role_name == RoleName.ADMIN.value)
    if status and status != "all":
        query = query.filter(ProduceListing.availability_status == status)
    elif status == "all" and not is_admin:
        query = query.filter(ProduceListing.availability_status == "available")
    if farmer_id:
        query = query.filter(ProduceListing.farmer_id == farmer_id)
    if crop_id:
        query = query.filter(ProduceListing.crop_id == crop_id)
    if category_id:
        query = query.filter(Crop.category_id == category_id)
    if state:
        query = query.filter(ProduceListing.state.ilike(f"%{state}%"))
    if district:
        query = query.filter(ProduceListing.district.ilike(f"%{district}%"))
    if min_price is not None:
        query = query.filter(ProduceListing.expected_price >= min_price)
    if max_price is not None:
        query = query.filter(ProduceListing.expected_price <= max_price)
    if grade:
        query = query.filter(ProduceListing.quality_grade == grade.upper())
    if organic in {"yes", "no"}:
        query = query.filter(ProduceListing.is_organic == organic)
    if surplus is not None:
        query = query.filter(ProduceListing.is_surplus.is_(surplus))
    if q and q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(
            or_(
                ProduceListing.title.ilike(like),
                ProduceListing.description.ilike(like),
                Crop.name.ilike(like),
                ProduceListing.village.ilike(like),
                ProduceListing.district.ilike(like),
            )
        )

    if sort == "price_asc":
        query = query.order_by(ProduceListing.expected_price.asc())
    elif sort == "price_desc":
        query = query.order_by(ProduceListing.expected_price.desc())
    elif sort == "quantity":
        query = query.order_by(ProduceListing.quantity_available.desc())
    else:
        query = query.order_by(ProduceListing.created_at.desc(), ProduceListing.id.desc())

    result = paginate(query, page, page_size)
    ratings = _rating_map(db, {l.farmer_id for l in result["items"]})
    result["items"] = [
        serialize_listing(l, viewer_id=viewer.id if viewer else None, rating=ratings.get(l.farmer_id))
        for l in result["items"]
    ]
    return result


@router.get("/mine")
def my_listings(
    status: Optional[str] = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=100),
    user: User = Depends(require_roles("farmer", "fpo_admin")),
    db: Session = Depends(get_db),
):
    query = db.query(ProduceListing).filter(ProduceListing.farmer_id == user.id)
    if status:
        query = query.filter(ProduceListing.availability_status == status)
    query = query.order_by(ProduceListing.created_at.desc())
    result = paginate(query, page, page_size)
    result["items"] = [serialize_listing(l, viewer_id=user.id) for l in result["items"]]
    return result


@router.get("/{listing_id}")
def get_listing(listing_id: int, db: Session = Depends(get_db), viewer: Optional[User] = Depends(get_optional_user)):
    listing = get_or_404(db, ProduceListing, listing_id, "Listing")
    if not viewer or (viewer.id != listing.farmer_id and viewer.role_name != RoleName.ADMIN.value):
        listing.views_count = (listing.views_count or 0) + 1
        db.commit()
        db.refresh(listing)
    ratings = _rating_map(db, {listing.farmer_id})
    return serialize_listing(listing, viewer_id=viewer.id if viewer else None, rating=ratings.get(listing.farmer_id))


@router.post("", status_code=201)
def create_listing(
    payload: ListingCreate,
    request: Request,
    user: User = Depends(require_roles("farmer", "fpo_admin")),
    db: Session = Depends(get_db),
):
    require_aadhaar_verified(user)
    crop = _validate_listing_fields(payload, db)
    fp = user.farmer_profile
    listing = ProduceListing(
        farmer_id=user.id,
        crop_id=crop.id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        quantity_available=payload.quantity_available,
        quantity_reserved=0,
        unit=payload.unit or crop.unit,
        quality_grade=payload.quality_grade,
        harvest_date=payload.harvest_date,
        expected_price=payload.expected_price,
        min_order_quantity=payload.min_order_quantity,
        village=payload.village or (fp.village if fp else ""),
        district=payload.district or (fp.district if fp else ""),
        state=payload.state or (fp.state if fp else ""),
        latitude=payload.latitude if payload.latitude is not None else (fp.latitude if fp else None),
        longitude=payload.longitude if payload.longitude is not None else (fp.longitude if fp else None),
        is_organic=payload.is_organic,
        availability_status="available",
        is_surplus=payload.is_surplus,
        primary_image_url=payload.primary_image_url,
    )
    db.add(listing)
    db.commit()
    db.refresh(listing)
    audit(db, user, "listing_created", "listing", listing.id, f"{listing.title} | {listing.quantity_available} {listing.unit}", client_ip(request))
    db.commit()
    return serialize_listing(listing, viewer_id=user.id)


@router.patch("/{listing_id}")
def update_listing(
    listing_id: int,
    payload: ListingUpdate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    listing = get_or_404(db, ProduceListing, listing_id, "Listing")
    if not _is_owner(listing, user):
        raise HTTPException(status_code=403, detail="You can only edit your own listings")
    data = payload.model_dump(exclude_unset=True)
    if "quantity_available" in data and data["quantity_available"] < listing.quantity_reserved:
        raise HTTPException(
            status_code=400,
            detail=f"Quantity cannot be lower than reserved stock ({listing.quantity_reserved:g} {listing.unit})",
        )
    if "min_order_quantity" in data and data["min_order_quantity"] > listing.quantity_available:
        raise HTTPException(status_code=400, detail="Minimum order cannot exceed available quantity")
    for k, v in data.items():
        setattr(listing, k, v)
    if data.get("quantity_available", 1) <= 0:
        listing.availability_status = "sold_out"
    db.commit()
    db.refresh(listing)
    audit(db, user, "listing_updated", "listing", listing.id, ", ".join(data.keys()), client_ip(request))
    db.commit()
    return serialize_listing(listing, viewer_id=user.id)


@router.delete("/{listing_id}")
def archive_listing(
    listing_id: int,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    listing = get_or_404(db, ProduceListing, listing_id, "Listing")
    if not _is_owner(listing, user):
        raise HTTPException(status_code=403, detail="You can only remove your own listings")
    listing.availability_status = "archived"
    db.query(SurplusAlert).filter(SurplusAlert.listing_id == listing.id, SurplusAlert.status == "active").update({"status": "cancelled"})
    db.commit()
    audit(db, user, "listing_archived", "listing", listing.id, listing.title, client_ip(request))
    db.commit()
    return {"message": "Listing archived", "id": listing.id}


@router.patch("/{listing_id}/stock")
def update_stock(
    listing_id: int,
    payload: StockUpdate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    listing = get_or_404(db, ProduceListing, listing_id, "Listing")
    if not _is_owner(listing, user):
        raise HTTPException(status_code=403, detail="You can only manage stock for your own listings")
    if payload.quantity_available < listing.quantity_reserved:
        raise HTTPException(status_code=400, detail=f"Quantity cannot be below reserved stock ({listing.quantity_reserved:g})")
    listing.quantity_available = payload.quantity_available
    if payload.availability_status:
        listing.availability_status = payload.availability_status
    elif listing.quantity_available <= 0:
        listing.availability_status = "sold_out"
    elif listing.availability_status in {"sold_out", "reserved"} and listing.quantity_remaining > 0:
        listing.availability_status = "available"
    db.commit()
    audit(db, user, "stock_updated", "listing", listing.id, f"Available: {listing.quantity_available}", client_ip(request))
    db.commit()
    return serialize_listing(listing, viewer_id=user.id)


@router.post("/{listing_id}/images", status_code=201)
async def upload_image(
    listing_id: int,
    request: Request,
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    listing = get_or_404(db, ProduceListing, listing_id, "Listing")
    if not _is_owner(listing, user):
        raise HTTPException(status_code=403, detail="You can only add images to your own listings")
    content_type = (file.content_type or "").lower()
    if content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(status_code=400, detail="Only JPEG, PNG or WebP images are allowed")
    max_bytes = settings.MAX_UPLOAD_MB * 1024 * 1024
    data = await file.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise HTTPException(status_code=413, detail=f"Image exceeds the {settings.MAX_UPLOAD_MB} MB limit")
    if not data:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")
    detected_type = detect_image_content_type(data)
    if not detected_type:
        raise HTTPException(status_code=400, detail="File content is not a valid JPEG, PNG or WebP image")
    if detected_type != content_type:
        raise HTTPException(status_code=400, detail="Declared image type does not match the file content")
    # Random server-generated filenames prevent path traversal and collisions.
    filename = f"listing_{listing.id}_{secrets.token_hex(8)}{ALLOWED_IMAGE_TYPES[detected_type]}"
    url = save_image_bytes(filename, data, detected_type)
    image = ProductImage(listing_id=listing.id, url=url, alt_text=listing.title, is_primary=not listing.primary_image_url)
    db.add(image)
    if not listing.primary_image_url:
        listing.primary_image_url = url
    db.commit()
    db.refresh(image)
    audit(db, user, "listing_image_uploaded", "listing", listing.id, filename, client_ip(request))
    db.commit()
    return {"id": image.id, "url": resolve_image_url(image.url), "alt_text": image.alt_text, "is_primary": image.is_primary}


@router.post("/{listing_id}/images/link", status_code=201)
def link_image(
    listing_id: int,
    payload: ImageCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    listing = get_or_404(db, ProduceListing, listing_id, "Listing")
    if not _is_owner(listing, user):
        raise HTTPException(status_code=403, detail="You can only add images to your own listings")
    url = payload.url.strip()
    if not (url.startswith("http://") or url.startswith("https://") or url.startswith("/uploads/")):
        raise HTTPException(status_code=400, detail="Image URL must start with http(s):// or /uploads/")
    image = ProductImage(listing_id=listing.id, url=url, alt_text=payload.alt_text or listing.title, is_primary=payload.is_primary)
    db.add(image)
    if payload.is_primary or not listing.primary_image_url:
        listing.primary_image_url = url
    db.commit()
    db.refresh(image)
    return {"id": image.id, "url": image.url, "alt_text": image.alt_text, "is_primary": image.is_primary}


@router.get("/{listing_id}/buyer-matches")
def buyer_matches(
    listing_id: int,
    persist: bool = False,
    limit: int = Query(default=10, ge=1, le=25),
    user: User = Depends(require_roles("farmer", "fpo_admin", "admin")),
    db: Session = Depends(get_db),
):
    listing = get_or_404(db, ProduceListing, listing_id, "Listing")
    if not _is_owner(listing, user):
        raise HTTPException(status_code=403, detail="Only the listing owner can view buyer matches")
    result = rank_buyers(db, listing, limit=limit, persist=persist)
    if persist:
        audit(db, user, "buyer_matches_generated", "listing", listing.id, f"{len(result['recommendations'])} matches")
        db.commit()
    return result
