"""AI intelligence: price data, forecasts, recommendations, matching and assistant."""
import base64
from typing import Optional

import httpx
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.deps import get_current_user, get_optional_user, require_roles
from app.core.services import audit, get_or_404
from app.db.session import get_db
from app.models import (
    BuyerRecommendation,
    Crop,
    ForecastResult,
    PriceRecord,
    ProduceListing,
    User,
)
from app.schemas import (
    AssistantRequest,
    CropRecommendationRequest,
    NPKAdvisorRequest,
    ProfitCalculatorRequest,
    SpoilageRiskRequest,
)
from app.services import agmarknet as agmarknet_service
from app.services import assistant as assistant_service
from app.services import price_ml
from app.services.matching import rank_buyers

router = APIRouter(prefix="/ai", tags=["ai"])


@router.get("/markets")
def markets(db: Session = Depends(get_db)):
    return price_ml.market_list(db)


@router.get("/price-sources")
def price_sources(db: Session = Depends(get_db)):
    rows = (
        db.query(PriceRecord.source, PriceRecord.data_kind, func.count(PriceRecord.id), func.min(PriceRecord.price_date), func.max(PriceRecord.price_date))
        .group_by(PriceRecord.source, PriceRecord.data_kind)
        .all()
    )
    return {
        "sources": [
            {
                "source": r[0],
                "data_kind": r[1],
                "records": r[2],
                "from_date": r[3].isoformat() if r[3] else None,
                "to_date": r[4].isoformat() if r[4] else None,
                "is_demo": r[0] == "synthetic_demo",
            }
            for r in rows
        ],
        "notice": "Seeded records are synthetic historical demonstration data. No live Agmarknet/eNAM ingestion is implemented in this MVP. Predictions are statistical estimates, not guaranteed prices.",
    }


@router.get("/price-history")
def price_history(
    crop_id: int,
    market: str = "",
    days: int = Query(default=365, ge=7, le=1825),
    db: Session = Depends(get_db),
):
    crop = get_or_404(db, Crop, crop_id, "Crop")
    data = price_ml.price_history(db, crop_id, market, days)
    return {"crop_id": crop.id, "crop": crop.name, "unit": crop.unit, "market": market or "all", **data}


@router.get("/price-forecast")
def price_forecast(
    crop_id: int,
    market: str = "",
    horizon_days: int = Query(default=14, ge=1, le=90),
    persist: bool = False,
    db: Session = Depends(get_db),
    user: Optional[User] = Depends(get_optional_user),
):
    result = price_ml.price_forecast(
        db, crop_id, market, horizon_days, persist=persist, user_id=user.id if user else None
    )
    if persist and user and result.get("available"):
        audit(db, user, "price_forecast_generated", "crop", crop_id, result.get("model", ""))
        db.commit()
    return result


@router.get("/price-comparison")
def price_comparison(
    crop_id: int,
    days: int = Query(default=30, ge=1, le=365),
    db: Session = Depends(get_db),
):
    return price_ml.price_comparison(db, crop_id, days)


@router.get("/demand-forecast")
def demand_forecast(
    crop_id: int,
    market: str = "",
    horizon_days: int = Query(default=30, ge=7, le=90),
    persist: bool = False,
    db: Session = Depends(get_db),
    user: Optional[User] = Depends(get_optional_user),
):
    result = price_ml.demand_forecast(
        db, crop_id, market, horizon_days, persist=persist, user_id=user.id if user else None
    )
    if persist and user and result.get("available"):
        audit(db, user, "demand_forecast_generated", "crop", crop_id, result.get("model", ""))
        db.commit()
    return result


@router.get("/selling-recommendations")
def selling_recommendations(
    crop_id: int,
    quantity: float = Query(default=0, ge=0),
    district: str = "",
    db: Session = Depends(get_db),
):
    return price_ml.selling_recommendation(db, crop_id, quantity, district)


@router.get("/buyer-matches")
def buyer_matches(
    listing_id: int,
    persist: bool = False,
    limit: int = Query(default=10, ge=1, le=25),
    user: User = Depends(require_roles("farmer", "fpo_admin", "admin")),
    db: Session = Depends(get_db),
):
    listing = get_or_404(db, ProduceListing, listing_id, "Listing")
    if user.role_name != "admin" and listing.farmer_id != user.id:
        raise HTTPException(status_code=403, detail="Only the listing owner can view buyer matches")
    result = rank_buyers(db, listing, limit=limit, persist=persist)
    if persist:
        audit(db, user, "buyer_matches_generated", "listing", listing.id, f"{len(result['recommendations'])} matches")
        db.commit()
    return result


@router.get("/buyer-recommendations")
def stored_recommendations(
    user: User = Depends(require_roles("farmer", "fpo_admin", "admin")),
    db: Session = Depends(get_db),
):
    latest = (
        db.query(BuyerRecommendation.listing_id, func.max(BuyerRecommendation.generated_at).label("ts"))
        .filter(BuyerRecommendation.farmer_id == user.id)
        .group_by(BuyerRecommendation.listing_id)
        .subquery()
    )
    rows = (
        db.query(BuyerRecommendation)
        .join(latest, (BuyerRecommendation.listing_id == latest.c.listing_id) & (BuyerRecommendation.generated_at == latest.c.ts))
        .filter(BuyerRecommendation.farmer_id == user.id)
        .order_by(BuyerRecommendation.rank.asc())
        .all()
    )
    grouped: dict[int, dict] = {}
    for r in rows:
        g = grouped.setdefault(
            r.listing_id,
            {
                "listing_id": r.listing_id,
                "listing_title": r.listing.title if r.listing else "",
                "crop": r.listing.crop.name if r.listing and r.listing.crop else "",
                "generated_at": r.generated_at.isoformat() if r.generated_at else None,
                "recommendations": [],
            },
        )
        g["recommendations"].append(
            {
                "buyer_id": r.buyer_id,
                "business_name": r.buyer.buyer_profile.business_name if r.buyer and r.buyer.buyer_profile else (r.buyer.full_name if r.buyer else ""),
                "city": r.buyer.buyer_profile.city if r.buyer and r.buyer.buyer_profile else "",
                "score": r.score,
                "rank": r.rank,
                "factors": r.factors,
                "reasons": r.reasons,
            }
        )
    return {"listings": list(grouped.values()), "total_listings": len(grouped)}


@router.get("/forecast-history")
def forecast_history(
    crop_id: Optional[int] = None,
    forecast_type: Optional[str] = None,
    limit: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
):
    q = db.query(ForecastResult)
    if crop_id:
        q = q.filter(ForecastResult.crop_id == crop_id)
    if forecast_type:
        q = q.filter(ForecastResult.forecast_type == forecast_type)
    rows = q.order_by(ForecastResult.created_at.desc()).limit(limit).all()
    return [
        {
            "id": r.id,
            "crop_id": r.crop_id,
            "crop": r.crop.name if r.crop else "",
            "market": r.market_name,
            "forecast_type": r.forecast_type,
            "horizon_days": r.horizon_days,
            "model": r.model_name,
            "metrics": r.metrics,
            "summary": r.summary,
            "data_source": r.data_source,
            "generated_at": r.created_at.isoformat() if r.created_at else None,
            "is_demo": r.is_demo,
        }
        for r in rows
    ]


@router.post("/assistant")
def assistant(
    payload: AssistantRequest,
    db: Session = Depends(get_db),
    user: Optional[User] = Depends(get_optional_user),
):
    return assistant_service.assistant_reply(db, payload.message, payload.language, user)


@router.post("/agmarknet/sync")
def sync_agmarknet(
    commodity: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    user: User = Depends(require_roles("admin", "fpo_admin")),
    db: Session = Depends(get_db),
):
    if commodity:
        res = agmarknet_service.sync_live_agmarknet_prices(db, commodity=commodity, limit=limit)
    else:
        res = agmarknet_service.sync_batch_agmarknet_prices(db, limit_per_crop=min(limit, 25))
    audit(db, user, "agmarknet_sync", "price_record", 0, f"commodity={commodity or 'batch'}")
    db.commit()
    return res


def _latest_crop_price(db: Session, crop_name: str) -> Optional[float]:
    row = (
        db.query(PriceRecord.modal_price)
        .join(Crop, PriceRecord.crop_id == Crop.id)
        .filter(func.lower(Crop.name) == crop_name.strip().lower())
        .order_by(PriceRecord.price_date.desc())
        .first()
    )
    return float(row[0]) if row else None


def _live_weather_for_location(location: str) -> Optional[dict]:
    loc = (location or "").strip()
    if not loc:
        return None
    try:
        geo = httpx.get(
            "https://geocoding-api.open-meteo.com/v1/search",
            params={"name": loc, "count": 1, "language": "en", "format": "json"},
            timeout=4.0,
        )
        results = geo.json().get("results") if geo.status_code == 200 else None
        if not results:
            return None
        lat, lon = results[0]["latitude"], results[0]["longitude"]
        wx = httpx.get(
            "https://api.open-meteo.com/v1/forecast",
            params={"latitude": lat, "longitude": lon, "current": "temperature_2m,relative_humidity_2m"},
            timeout=4.0,
        )
        if wx.status_code != 200:
            return None
        cur = wx.json().get("current") or {}
        if "temperature_2m" in cur:
            return {
                "temperature_c": float(cur["temperature_2m"]),
                "humidity_pct": float(cur.get("relative_humidity_2m", 65)),
                "source": "Open-Meteo Live Weather",
            }
    except Exception:
        return None
    return None


def _gemini_short_insight(prompt: str) -> Optional[str]:
    api_key = settings.LLM_API_KEY or settings.GEMINI_API_KEY or settings.GOOGLE_API_KEY
    if not api_key:
        return None
    for model in ("gemini-2.5-flash", "gemini-3-flash-preview"):
        try:
            resp = httpx.post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}",
                json={"contents": [{"parts": [{"text": prompt}]}]},
                timeout=8.0,
            )
            if resp.status_code == 200:
                cands = resp.json().get("candidates") or []
                if cands:
                    return cands[0]["content"]["parts"][0]["text"].strip()
        except Exception:
            continue
    return None


@router.post("/crop-recommendation")
def recommend_crops(payload: CropRecommendationRequest, db: Session = Depends(get_db)):
    live_wx = _live_weather_for_location(payload.location)
    effective_temp = live_wx["temperature_c"] if live_wx else payload.temperature_c
    catalog = [
        {"crop": "Tomato", "soils": {"Red Loam", "Alluvial", "Sandy Loam"}, "seasons": {"Rabi", "Kharif", "Zaid"}, "temp": (18, 34), "storage": "Cold Storage (8-12°C)"},
        {"crop": "Onion", "soils": {"Red Loam", "Alluvial", "Black Cotton"}, "seasons": {"Rabi", "Kharif"}, "temp": (15, 35), "storage": "Ventilated Dry Warehouse"},
        {"crop": "Paddy", "soils": {"Alluvial", "Black Cotton"}, "seasons": {"Kharif", "Rabi"}, "temp": (20, 38), "storage": "Dry Warehouse / Silo"},
        {"crop": "Potato", "soils": {"Sandy Loam", "Alluvial", "Red Loam"}, "seasons": {"Rabi"}, "temp": (12, 26), "storage": "Cold Storage (2-4°C)"},
        {"crop": "Mango", "soils": {"Red Loam", "Alluvial", "Sandy Loam"}, "seasons": {"Zaid", "Kharif"}, "temp": (22, 40), "storage": "Controlled Atmosphere"},
        {"crop": "Turmeric", "soils": {"Red Loam", "Alluvial"}, "seasons": {"Kharif"}, "temp": (20, 35), "storage": "Dry Warehouse"},
    ]
    recs = []
    for item in catalog:
        score = 40
        reasons = []
        if payload.soil_type in item["soils"]:
            score += 25
            reasons.append(f"Well-suited to {payload.soil_type} soil (+25)")
        if payload.season in item["seasons"]:
            score += 20
            reasons.append(f"Matches {payload.season} season (+20)")
        t_min, t_max = item["temp"]
        if t_min <= effective_temp <= t_max:
            score += 15
            reasons.append(f"Optimal temperature {effective_temp}°C (+15)")
        recs.append(
            {
                "crop_name": item["crop"],
                "suitability_score": min(100, score),
                "recommended_storage": item["storage"],
                "latest_market_price_inr": _latest_crop_price(db, item["crop"]),
                "reasons": reasons,
            }
        )
    recs.sort(key=lambda x: x["suitability_score"], reverse=True)
    ai_insight = _gemini_short_insight(
        f"Give a 2-sentence practical crop planning tip for {payload.location} ({payload.soil_type} soil, {payload.season} season, {effective_temp}°C). Top match: {recs[0]['crop_name']}."
    )
    return {
        "location": payload.location,
        "weather": live_wx or {"temperature_c": payload.temperature_c, "source": "User Input"},
        "recommendations": recs,
        "ai_insight": ai_insight,
        "disclaimer": "Agronomic suitability estimate for planning only; consult local agricultural extension officers for field decisions.",
    }


@router.post("/spoilage-risk")
def assess_spoilage_risk(payload: SpoilageRiskRequest):
    perish_base = {"Tomato": 7, "Mango": 8, "Potato": 25, "Onion": 35, "Paddy": 180, "Rice": 180, "Turmeric": 150}
    base_days = perish_base.get(payload.crop_name, 12)
    temp_penalty = max(0.0, (payload.storage_temp_c - 12.0) * 2.4)
    humidity_penalty = max(0.0, (payload.humidity_pct - 70.0) * 0.6)
    age_factor = (payload.days_since_harvest / max(base_days, 1)) * 45.0
    pack_bonus = -10.0 if payload.packaging_type in {"Plastic Crate", "Cold Box", "Vacuum Bag"} else 5.0

    risk_score = round(min(99.0, max(5.0, 15.0 + temp_penalty + humidity_penalty + age_factor + pack_bonus)), 1)
    est_remaining_days = max(1, round(base_days * (1.0 - risk_score / 115.0)))
    if risk_score >= 70:
        level = "critical"
        action = "Create an Urgent Surplus Alert immediately or move to Cold Storage within 12 hours."
    elif risk_score >= 40:
        level = "moderate"
        action = "Book temperature-controlled storage or prioritize matched local buyers within 48 hours."
    else:
        level = "low"
        action = "Condition is stable. Hold for optimal market window or standard dispatch."
    return {
        "crop_name": payload.crop_name,
        "risk_score": risk_score,
        "risk_level": level,
        "estimated_remaining_shelf_life_days": est_remaining_days,
        "recommended_action": action,
    }


@router.post("/profit-calculator")
def calculate_net_profit(payload: ProfitCalculatorRequest, db: Session = Depends(get_db)):
    crop = db.query(Crop).filter(func.lower(Crop.name) == payload.crop_name.strip().lower()).first()
    markets = price_ml.price_comparison(db, crop.id, days=30).get("markets", []) if crop else []
    tonnes = payload.quantity_kg / 1000.0
    transport_cost = round(payload.distance_km * payload.transport_rate_per_km * max(1.0, tonnes / 5.0), 2)
    storage_cost = round(tonnes * payload.storage_days * payload.storage_rate_per_tonne_day, 2)
    scenarios = []
    for m in markets:
        price_val = m.get("modal_price") or m.get("avg_price") or m.get("price_per_kg") or 0
        gross = round(payload.quantity_kg * price_val, 2)
        platform_fee = round(gross * 0.02, 2)
        net_profit = round(gross - transport_cost - storage_cost - platform_fee, 2)
        scenarios.append(
            {
                "market_name": m.get("market") or m.get("market_name", ""),
                "state": m.get("state", ""),
                "price_per_kg": price_val,
                "gross_revenue_inr": gross,
                "transport_cost_inr": transport_cost,
                "storage_cost_inr": storage_cost,
                "platform_fee_inr": platform_fee,
                "net_profit_inr": net_profit,
                "net_per_kg_inr": round(net_profit / payload.quantity_kg, 2),
            }
        )
    scenarios.sort(key=lambda x: x["net_profit_inr"], reverse=True)
    return {"crop_name": payload.crop_name, "quantity_kg": payload.quantity_kg, "scenarios": scenarios}


@router.post("/leaf-scan")
async def scan_crop_leaf_or_produce(file: UploadFile = File(...)):
    allowed = {"image/jpeg", "image/png", "image/webp"}
    if file.content_type not in allowed:
        raise HTTPException(status_code=400, detail="Unsupported image type. Use JPEG, PNG, or WEBP.")
    content = await file.read(5 * 1024 * 1024 + 1)
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Image exceeds 5 MB limit.")
    disclaimer = "Visual AI screening only — not a certified agronomist diagnosis. Confirm severe crop diseases with local Krishi Vigyan Kendra (KVK)."
    api_key = settings.LLM_API_KEY or settings.GEMINI_API_KEY or settings.GOOGLE_API_KEY
    if api_key:
        b64 = base64.b64encode(content).decode("ascii")
        prompt = (
            "Inspect this crop leaf or harvested produce photo. Briefly state: "
            "(1) visible condition/spots/rot/freshness, (2) likely post-harvest or crop-health risk level (Low/Medium/High), "
            "(3) practical storage or sorting recommendation. Keep under 120 words."
        )
        for model in ("gemini-3-flash-preview", "gemini-3.1-flash-lite-preview", "gemini-2.5-flash"):
            try:
                resp = httpx.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}",
                    json={"contents": [{"parts": [{"text": prompt}, {"inline_data": {"mime_type": file.content_type, "data": b64}}]}]},
                    timeout=20.0,
                )
                if resp.status_code == 200:
                    text = resp.json()["candidates"][0]["content"]["parts"][0]["text"].strip()
                    return {"engine": f"Gemini Vision ({model})", "analysis": text, "disclaimer": disclaimer}
            except Exception:
                continue
    return {
        "engine": "Local Heuristic Fallback",
        "analysis": f"Image received ({len(content)} bytes, {file.content_type}). Configure a valid Gemini Vision key for automated visual lesion/grade detection, or use the Spoilage Risk form alongside.",
        "disclaimer": disclaimer,
    }


@router.post("/npk-advisor")
def npk_soil_advisor(payload: NPKAdvisorRequest):
    statuses, actions = [], []
    if payload.nitrogen < 50:
        statuses.append({"nutrient": "Nitrogen (N)", "value": payload.nitrogen, "status": "Low"})
        actions.append("Apply nitrogen-rich organic compost, neem-coated urea, or green manure (Sesbania).")
    elif payload.nitrogen > 140:
        statuses.append({"nutrient": "Nitrogen (N)", "value": payload.nitrogen, "status": "High"})
        actions.append("Reduce nitrogen top-dressing to prevent excessive vegetative growth and lodging.")
    else:
        statuses.append({"nutrient": "Nitrogen (N)", "value": payload.nitrogen, "status": "Optimal"})
    if payload.phosphorus < 25:
        statuses.append({"nutrient": "Phosphorus (P)", "value": payload.phosphorus, "status": "Low"})
        actions.append("Supplement with rock phosphate / DAP or PSB bio-fertilizer at root zone.")
    else:
        statuses.append({"nutrient": "Phosphorus (P)", "value": payload.phosphorus, "status": "Optimal"})
    if payload.potassium < 30:
        statuses.append({"nutrient": "Potassium (K)", "value": payload.potassium, "status": "Low"})
        actions.append("Add potash / wood ash / banana-peel compost to improve fruit firmness and shelf life.")
    else:
        statuses.append({"nutrient": "Potassium (K)", "value": payload.potassium, "status": "Optimal"})
    if payload.ph < 5.5:
        ph_note = "Acidic soil — apply agricultural lime to raise pH toward 6.2–7.0."
    elif payload.ph > 7.8:
        ph_note = "Alkaline soil — incorporate gypsum and organic matter to improve micronutrient uptake."
    else:
        ph_note = "Neutral-to-slightly-acidic pH — ideal for most vegetables, grains, and pulses."
    if payload.rainfall_mm >= 900 and payload.nitrogen >= 60:
        crops = ["Paddy", "Turmeric", "Banana"]
    elif 5.8 <= payload.ph <= 7.5 and payload.potassium >= 35:
        crops = ["Tomato", "Potato", "Onion", "Mango"]
    else:
        crops = ["Onion", "Millet", "Pulses"]
    ai_insight = _gemini_short_insight(
        f"Give a 2-sentence soil & fertilizer tip for N={payload.nitrogen}, P={payload.phosphorus}, K={payload.potassium}, pH={payload.ph}, rainfall={payload.rainfall_mm}mm. Recommended crops: {', '.join(crops)}."
    )
    return {
        "nutrients": statuses,
        "ph_assessment": ph_note,
        "recommended_crops": crops,
        "action_plan": actions or ["Soil NPK levels are balanced. Maintain with seasonal vermicompost."],
        "ai_insight": ai_insight,
        "disclaimer": "Based on general agronomic thresholds; verify with an official Soil Health Card lab test.",
    }


@router.get("/govt-schemes")
def list_govt_schemes(search: Optional[str] = None, db: Session = Depends(get_db)):
    schemes = [
        {"code": "PM-KISAN", "name": "Pradhan Mantri Kisan Samman Nidhi", "category": "Income Support", "benefit": "₹6,000/year direct income support in 3 installments to eligible landholding farmer families.", "portal": "https://pmkisan.gov.in"},
        {"code": "PMFBY", "name": "Pradhan Mantri Fasal Bima Yojana", "category": "Crop Insurance", "benefit": "Subsidized crop insurance against natural calamities, pests, and post-harvest losses.", "portal": "https://pmfby.gov.in"},
        {"code": "eNAM", "name": "National Agriculture Market (eNAM)", "category": "Market Access", "benefit": "Pan-India electronic trading portal linking APMC mandis for transparent price discovery.", "portal": "https://enam.gov.in"},
        {"code": "KCC", "name": "Kisan Credit Card", "category": "Credit & Finance", "benefit": "Short-term working capital credit for cultivation, post-harvest expenses, and storage.", "portal": "https://www.myscheme.gov.in"},
        {"code": "SHC", "name": "Soil Health Card Scheme", "category": "Soil Testing", "benefit": "Periodic NPK and micronutrient soil testing with crop-wise fertilizer recommendations.", "portal": "https://soilhealth.dac.gov.in"},
        {"code": "AIF", "name": "Agriculture Infrastructure Fund (AIF)", "category": "Cold Storage & FPO", "benefit": "3% interest subvention & credit guarantee for cold storages, silos, and FPO post-harvest infrastructure.", "portal": "https://agriinfra.dac.gov.in"},
    ]
    if search:
        q = search.strip().lower()
        schemes = [s for s in schemes if q in s["name"].lower() or q in s["category"].lower() or q in s["benefit"].lower() or q in s["code"].lower()]
    msp_ref = [
        {"crop": "Paddy (Common)", "match_crop": "Paddy", "msp_inr_per_kg": 23.0, "season": "Kharif 2024-25"},
        {"crop": "Turmeric (Mandi Ref)", "match_crop": "Turmeric", "msp_inr_per_kg": 75.0, "season": "Reference Benchmark"},
        {"crop": "Onion (TOP Intervention Ref)", "match_crop": "Onion", "msp_inr_per_kg": 20.0, "season": "TOP Price Stabilization"},
        {"crop": "Potato (TOP Intervention Ref)", "match_crop": "Potato", "msp_inr_per_kg": 15.0, "season": "TOP Price Stabilization"},
        {"crop": "Tomato (TOP Intervention Ref)", "match_crop": "Tomato", "msp_inr_per_kg": 18.0, "season": "TOP Price Stabilization"},
    ]
    msp_comparison = []
    for row in msp_ref:
        market_p = _latest_crop_price(db, row["match_crop"])
        msp_comparison.append(
            {
                "crop": row["crop"],
                "season": row["season"],
                "benchmark_inr_per_kg": row["msp_inr_per_kg"],
                "latest_mandi_inr_per_kg": market_p,
                "spread_inr": round(market_p - row["msp_inr_per_kg"], 2) if market_p is not None else None,
            }
        )
    return {"schemes": schemes, "msp_comparison": msp_comparison}
