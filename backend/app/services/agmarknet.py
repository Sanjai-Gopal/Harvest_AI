"""Live Agmarknet (data.gov.in) mandi price sync service."""
from datetime import datetime
from typing import Any, Dict, List, Optional
import time

import httpx
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import Crop, CropCategory, PriceRecord

AGMARKNET_RESOURCE_URL = "https://api.data.gov.in/resource/{resource_id}"


def _resolve_or_create_crop(db: Session, commodity_name: str) -> Crop:
    crop = db.query(Crop).filter(func.lower(Crop.name) == commodity_name.strip().lower()).first()
    if crop:
        return crop
    cat = db.query(CropCategory).first()
    if not cat:
        cat = CropCategory(name="Vegetables & Produce", slug="vegetables-produce", description="General produce")
        db.add(cat)
        db.flush()
    crop = Crop(
        category_id=cat.id,
        name=commodity_name.strip(),
        unit="kg",
        shelf_life_days=14,
        storage_temp_min=4.0,
        storage_temp_max=15.0,
    )
    db.add(crop)
    db.flush()
    return crop


def sync_live_agmarknet_prices(
    db: Session,
    commodity: Optional[str] = None,
    limit: int = 50,
) -> Dict[str, Any]:
    """Fetch live daily mandi prices from data.gov.in Agmarknet API and store in PriceRecord."""
    if not settings.AGMARKNET_API_KEY:
        return {
            "synced": 0,
            "fetched": 0,
            "source": "Agmarknet Sample Dataset (Demo)",
            "message": "AGMARKNET_API_KEY is not configured.",
        }

    url = AGMARKNET_RESOURCE_URL.format(resource_id=settings.AGMARKNET_RESOURCE_ID)
    params: Dict[str, Any] = {
        "api-key": settings.AGMARKNET_API_KEY,
        "format": "json",
        "limit": max(limit, 100) if commodity else limit,
    }

    data: Optional[Dict[str, Any]] = None
    last_exc: Optional[Exception] = None
    for attempt in range(2):
        try:
            with httpx.Client(
                timeout=35.0,
                headers={"User-Agent": "HarvestAI/1.0", "Accept": "application/json"},
            ) as client:
                resp = client.get(url, params=params)
                resp.raise_for_status()
                data = resp.json()
                break
        except httpx.HTTPError as exc:
            last_exc = exc
            if attempt == 0:
                time.sleep(0.5)
    if data is None:
        return {
            "synced": 0,
            "fetched": 0,
            "source": "data.gov.in (Agmarknet Live API)",
            "message": f"Upstream data.gov.in timeout or error: {type(last_exc).__name__}",
        }

    records = data.get("records", [])
    if commodity:
        target = commodity.strip().lower()
        filtered = [r for r in records if target in str(r.get("commodity") or "").lower()]
        if filtered:
            records = filtered

    inserted = 0
    for rec in records:
        try:
            crop_name = str(rec.get("commodity") or "").strip()
            market = str(rec.get("market") or "").strip()
            state = str(rec.get("state") or "").strip()
            district = str(rec.get("district") or "").strip()
            modal_q = float(rec.get("modal_price") or 0)
            min_q = float(rec.get("min_price") or modal_q)
            max_q = float(rec.get("max_price") or modal_q)
            date_str = str(rec.get("arrival_date") or "").strip()
            if not crop_name or not market or modal_q <= 0 or not date_str:
                continue

            rec_date = datetime.strptime(date_str, "%d/%m/%Y").date()
            modal_kg = round(modal_q / 100.0, 2)
            min_kg = round(min_q / 100.0, 2)
            max_kg = round(max_q / 100.0, 2)
            crop = _resolve_or_create_crop(db, crop_name)

            existing = (
                db.query(PriceRecord)
                .filter(
                    PriceRecord.crop_id == crop.id,
                    PriceRecord.market_name == market,
                    PriceRecord.price_date == rec_date,
                    PriceRecord.is_demo.is_(False),
                )
                .first()
            )
            if existing:
                existing.modal_price = modal_kg
                existing.min_price = min_kg
                existing.max_price = max_kg
            else:
                db.add(
                    PriceRecord(
                        crop_id=crop.id,
                        market_name=market,
                        state=state,
                        district=district,
                        price_date=rec_date,
                        min_price=min_kg,
                        max_price=max_kg,
                        modal_price=modal_kg,
                        unit="kg",
                        arrivals_tonnes=50.0,
                        source="data.gov.in (Agmarknet Live API)",
                        data_kind="current",
                        is_demo=False,
                    )
                )
                inserted += 1
        except Exception:
            continue

    db.commit()
    return {
        "synced": inserted,
        "fetched": len(records),
        "total_available_in_api": data.get("total"),
        "source": "data.gov.in (Agmarknet Live API)",
    }


def sync_batch_agmarknet_prices(
    db: Session,
    commodities: Optional[List[str]] = None,
    limit_per_crop: int = 15,
) -> Dict[str, Any]:
    targets = commodities or ["Tomato", "Onion", "Potato", "Rice", "Mango"]
    total_synced = 0
    per_crop: Dict[str, Any] = {}
    for crop in targets:
        res = sync_live_agmarknet_prices(db, commodity=crop, limit=limit_per_crop)
        total_synced += res.get("synced", 0)
        per_crop[crop] = res
    return {
        "total_synced": total_synced,
        "crops": per_crop,
        "source": "data.gov.in (Agmarknet Live API)" if settings.AGMARKNET_API_KEY else "Demo",
    }
