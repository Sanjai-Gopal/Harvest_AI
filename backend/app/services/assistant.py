"""Multilingual, database-grounded agricultural assistant (EN / TA / HI / BN).

The assistant is deterministic: it detects an intent and crop, reads live data
from the platform database, and replies with cited values. Optional Hugging
Face polishing is attempted only when explicitly configured, and falls back to
the deterministic answer on any failure.
"""
from __future__ import annotations

import json
import os
import urllib.request
from datetime import date
from typing import Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import (
    Crop,
    Order,
    PriceRecord,
    ProduceListing,
    StorageFacility,
    SurplusAlert,
    User,
)
from app.services import price_ml

DISCLAIMER = {
    "en": "HarvestAI provides market information and platform guidance, not certified agronomic or financial advice.",
    "ta": "HarvestAI சந்தை தகவல் மற்றும் தள வழிகாட்டலை மட்டுமே வழங்குகிறது; இது சான்றளிக்கப்பட்ட வேளாண் ஆலோசனை அல்ல.",
    "hi": "HarvestAI केवल बाजार जानकारी और प्लेटफ़ॉर्म मार्गदर्शन देता है; यह प्रमाणित कृषि सलाह नहीं है।",
    "bn": "HarvestAI বাজারের তথ্য ও প্ল্যাটফর্ম নির্দেশনা দেয়; এটি প্রত্যয়িত কৃষি বা আর্থিক পরামর্শ নয়।",
}

GREETING = {
    "en": "Hello! I am the HarvestAI assistant. Ask me about mandi prices, selling your produce, storage options, or your orders.",
    "ta": "வணக்கம்! நான் HarvestAI உதவியாளர். சந்தை விலை, உங்கள் விளைபொருளை விற்பது, சேமிப்பு அல்லது ஆர்டர்கள் பற்றி கேளுங்கள்.",
    "hi": "नमस्ते! मैं HarvestAI सहायक हूँ। मंडी भाव, अपनी फसल बेचना, भंडारण विकल्प या अपने ऑर्डर के बारे में पूछें।",
    "bn": "নমস্কার! আমি HarvestAI সহায়ক। বাজারদর, ফসল বিক্রি, সংরক্ষণের বিকল্প বা অর্ডার সম্পর্কে জিজ্ঞাসা করুন।",
}

INTENT_KEYWORDS = {
    "price": [
        "price", "rate", "mandi", "market price", "cost", "forecast", "trend",
        "விலை", "சந்தை", "கட்டணம்", "भाव", "दाम", "कीमत", "मंडी",
        "দাম", "দর", "বাজার", "মূল্য",
    ],
    "sell": [
        "sell", "selling", "list my", "listing", "recommend", "price should",
        "விற்க", "விற்பனை", "பட்டியல்", "बेच", "बिक्री", "सूची",
        "বিক্রি", "বিক্রয়", "তালিকা",
    ],
    "storage": [
        "storage", "cold", "warehouse", "store", "godown", "shelf",
        "சேமிப்பு", "குளிர்", "கிடங்கு", "भंडारण", "कोल्ड", "गोदाम",
        "সংরক্ষণ", "হিমঘর", "গুদাম",
    ],
    "buyer": [
        "buyer", "buyers", "who will buy", "demand", "customer",
        "வாங்குபவர்", "தேவை", "கொள்முதல்", "खरीदार", "मांग", "ग्राहक",
        "ক্রেতা", "চাহিদা",
    ],
    "order": [
        "order", "orders", "delivery", "track", "payment", "shipment",
        "ஆர்டர்", "டெலிவரி", "ऑर्डर", "डिलीवरी", "भुगतान",
        "অর্ডার", "ডেলিভারি", "পেমেন্ট",
    ],
    "surplus": [
        "surplus", "urgent", "spoilage", "spoil", "emergency", "discount",
        "உபரி", "அவசர", "कटाई", "अधिशेष", "जरूरी",
        "উদ্বৃত্ত", "জরুরি",
    ],
    "listing_help": [
        "how to list", "create listing", "add produce", "post produce",
        "எப்படி", "பட்டியலிட", "कैसे जोड़", "लिस्टिंग",
        "কীভাবে", "তালিকাভুক্ত",
    ],
    "help": ["help", "what can you do", "உதவி", "மதுவா", "सहायता", "क्या कर सकते", "সাহায্য", "কী করতে পারেন"],
}

CROP_HINTS = {
    "paddy": "paddy",
    "rice": "paddy",
    "nellu": "paddy",
    "நெல்": "paddy",
    "ধান": "paddy",
    "গম": "wheat",
    "ভুট্টা": "maize",
    "টমেটো": "tomato",
    "পেঁয়াজ": "onion",
    "আলু": "potato",
    "কলা": "banana",
    "আম": "mango",
    "মরিচ": "chilli",
    "হলুদ": "turmeric",
    "চিনাবাদাম": "groundnut",
    "মাষকলাই": "black gram",
}


def detect_intent(message: str) -> str:
    text = message.lower()
    for intent, keywords in INTENT_KEYWORDS.items():
        if any(k in text for k in keywords):
            return intent
    return "fallback"


def detect_crop(db: Session, message: str) -> Optional[Crop]:
    text = message.lower()
    crops = db.query(Crop).all()
    for c in crops:
        names = [c.name.lower()] + [str(v).lower() for v in (c.local_names or {}).values() if v]
        if any(n and n in text for n in names):
            return c
    for hint, crop_name in CROP_HINTS.items():
        if hint in text:
            c = db.query(Crop).filter(func.lower(Crop.name) == crop_name).first()
            if c:
                return c
    return None


def _latest_price(db: Session, crop: Crop) -> Optional[PriceRecord]:
    return (
        db.query(PriceRecord)
        .filter(PriceRecord.crop_id == crop.id)
        .order_by(PriceRecord.price_date.desc())
        .first()
    )


def _price_answer(db: Session, crop: Optional[Crop], language: str) -> tuple[str, dict]:
    if crop is None:
        crops = db.query(Crop).order_by(Crop.name).limit(8).all()
        names = ", ".join(c.name for c in crops)
        text = {
            "en": f"Which crop do you mean? I have price data for: {names}.",
            "ta": f"எந்த பயிர்? என்னிடம் விலை தகவல் உள்ள பயிர்கள்: {names}.",
            "hi": f"कौन सी फसल? मेरे पास इन फसलों का भाव है: {names}.",
            "bn": f"কোন ফসলের কথা বলছেন? এই ফসলগুলোর দাম আমার কাছে আছে: {names}।",
        }[language]
        return text, {"crops": [c.name for c in crops]}

    latest = _latest_price(db, crop)
    comparison = price_ml.price_comparison(db, crop.id, days=30)
    forecast = price_ml.price_forecast(db, crop.id, horizon_days=14)
    if not latest:
        return {
            "en": f"No price records are available for {crop.name} yet.",
            "ta": f"{crop.name} விலை தகவல் இன்னும் இல்லை.",
            "hi": f"{crop.name} का भाव डेटा अभी उपलब्ध नहीं है।",
            "bn": f"{crop.name}-এর দামের তথ্য এখনও পাওয়া যায়নি।",
        }[language], {"crop": crop.name}

    parts = []
    if language == "en":
        parts.append(
            f"Latest recorded {crop.name} price: ₹{latest.modal_price:g}/{latest.unit} at {latest.market_name} "
            f"on {latest.price_date.isoformat()} (source: {latest.source}, treat as historical/reference data)."
        )
        if comparison.get("best_market"):
            bm = comparison["best_market"]
            parts.append(
                f"Highest recent market: {bm['market']} at ₹{bm['latest_price']:g}/{latest.unit} "
                f"({len(comparison['markets'])} markets compared)."
            )
        if forecast.get("available"):
            parts.append(
                f"Model estimate for the next 2 weeks: around ₹{forecast['forecast'][0]['value']:g}/"
                f"{latest.unit} ({forecast['direction']}). Not a guaranteed price."
            )
    elif language == "ta":
        parts.append(
            f"தற்போதைய பதிவு செய்யப்பட்ட {crop.name} விலை: ₹{latest.modal_price:g}/{latest.unit}, "
            f"{latest.market_name} சந்தையில் {latest.price_date.isoformat()} அன்று (ஆதாரம்: {latest.source})."
        )
        if comparison.get("best_market"):
            bm = comparison["best_market"]
            parts.append(f"அதிக விலை சந்தை: {bm['market']} — ₹{bm['latest_price']:g}/{latest.unit}.")
        if forecast.get("available"):
            parts.append(
                f"அடுத்த 2 வார மாதிரி மதிப்பீடு: சுமார் ₹{forecast['forecast'][0]['value']:g}/{latest.unit} "
                f"({forecast['direction']}). இது உத்தரவாத விலை அல்ல."
            )
    elif language == "hi":
        parts.append(
            f"{crop.name} का नवीनतम दर्ज भाव: ₹{latest.modal_price:g}/{latest.unit}, {latest.market_name} में "
            f"{latest.price_date.isoformat()} को (स्रोत: {latest.source})।"
        )
        if comparison.get("best_market"):
            bm = comparison["best_market"]
            parts.append(f"सबसे ऊँचा हालिया बाजार: {bm['market']} — ₹{bm['latest_price']:g}/{latest.unit}।")
        if forecast.get("available"):
            parts.append(
                f"अगले 2 सप्ताह का मॉडल अनुमान: लगभग ₹{forecast['forecast'][0]['value']:g}/{latest.unit} "
                f"({forecast['direction']})। यह गारंटीशुदा भाव नहीं है।"
            )
    else:
        parts.append(
            f"{crop.name}-এর সর্বশেষ নথিভুক্ত দাম ₹{latest.modal_price:g}/{latest.unit}, "
            f"{latest.market_name}-এ {latest.price_date.isoformat()} তারিখে (উৎস: {latest.source})।"
        )
        if comparison.get("best_market"):
            bm = comparison["best_market"]
            parts.append(f"সাম্প্রতিক সর্বোচ্চ বাজারদর: {bm['market']} — ₹{bm['latest_price']:g}/{latest.unit}।")
        if forecast.get("available"):
            parts.append(
                f"পরবর্তী ২ সপ্তাহের মডেল অনুমান প্রায় ₹{forecast['forecast'][0]['value']:g}/{latest.unit} "
                f"({forecast['direction']})। এটি নিশ্চিত দাম নয়।"
            )
    data = {
        "crop": crop.name,
        "latest": {
            "price": latest.modal_price,
            "unit": latest.unit,
            "market": latest.market_name,
            "date": latest.price_date.isoformat(),
            "source": latest.source,
        },
        "comparison": comparison.get("markets", []),
        "forecast": forecast.get("forecast", []),
    }
    return " ".join(parts), data


def _sell_answer(db: Session, crop: Optional[Crop], language: str) -> tuple[str, dict]:
    if crop is None:
        text = {
            "en": "Tell me the crop name (for example, tomato or paddy) and I will suggest a selling price range from the data.",
            "ta": "பயிரின் பெயரைச் சொல்லுங்கள் (எ.கா. தக்காளி அல்லது நெல்); தரவின் அடிப்படையில் விற்பனை விலை வரம்பை பரிந்துரைக்கிறேன்.",
            "hi": "फसल का नाम बताएं (जैसे टमाटर या धान), मैं डेटा के आधार पर बिक्री मूल्य सीमा सुझाऊँगा।",
            "bn": "ফসলের নাম বলুন (যেমন টমেটো বা ধান), আমি তথ্যের ভিত্তিতে বিক্রির দামের পরিসর প্রস্তাব করব।",
        }[language]
        return text, {}
    rec = price_ml.selling_recommendation(db, crop.id, 100, "")
    if not rec.get("available"):
        return {
            "en": rec.get("reason", "No data available."),
            "ta": "இந்த பயிருக்கு போதுமான தரவு இல்லை.",
            "hi": "इस फसल के लिए पर्याप्त डेटा नहीं है।",
            "bn": "এই ফসলের জন্য পর্যাপ্ত তথ্য নেই।",
        }[language], rec
    if language == "en":
        text = (
            f"For {crop.name}, the data suggests listing between ₹{rec['suggested_low']:g} and "
            f"₹{rec['suggested_high']:g}/{rec['unit']}. Anchor: ₹{rec['anchor_price']:g}. "
            "Add your listing from 'Add Produce Listing' so verified buyers can send requests."
        )
    elif language == "ta":
        text = (
            f"{crop.name}-க்கு ₹{rec['suggested_low']:g} முதல் ₹{rec['suggested_high']:g}/{rec['unit']} வரை "
            f"பட்டியலிட பரிந்துரைக்கப்படுகிறது. அடிப்படை விலை ₹{rec['anchor_price']:g}. "
            "'Add Produce Listing' பக்கத்தில் பட்டியலிடுங்கள்."
        )
    elif language == "hi":
        text = (
            f"{crop.name} के लिए ₹{rec['suggested_low']:g} से ₹{rec['suggested_high']:g}/{rec['unit']} के बीच "
            f"लिस्टिंग का सुझाव है। आधार भाव ₹{rec['anchor_price']:g}। 'Add Produce Listing' से लिस्ट करें।"
        )
    else:
        text = (
            f"{crop.name}-এর জন্য ₹{rec['suggested_low']:g} থেকে ₹{rec['suggested_high']:g}/{rec['unit']} দামে "
            f"তালিকাভুক্ত করার পরামর্শ। ভিত্তি দাম ₹{rec['anchor_price']:g}। "
            "'Add Produce Listing' থেকে পণ্য তালিকাভুক্ত করুন।"
        )
    return text, rec


def _storage_answer(db: Session, crop: Optional[Crop], language: str) -> tuple[str, dict]:
    q = db.query(StorageFacility).filter(StorageFacility.is_active.is_(True))
    facilities = q.order_by(StorageFacility.available_capacity_tonnes.desc()).limit(30).all()
    if crop:
        matches = [f for f in facilities if any(crop.name.lower() in str(s).lower() for s in (f.suitable_crops or []))]
        if matches:
            facilities = matches
    if not facilities:
        return {
            "en": "No active storage facilities are listed right now.",
            "ta": "தற்போது செயலில் உள்ள சேமிப்பு கிடங்குகள் எதுவும் பட்டியலிடப்படவில்லை.",
            "hi": "अभी कोई सक्रिय भंडारण सुविधा सूचीबद्ध नहीं है।",
            "bn": "এই মুহূর্তে কোনো সক্রিয় সংরক্ষণ কেন্দ্র তালিকাভুক্ত নেই।",
        }[language], {}
    f = facilities[0]
    if language == "en":
        text = (
            f"I found {len(facilities)} active storage option(s). Top match: {f.name} in {f.district}, "
            f"{f.state} — {f.facility_type} storage, {f.available_capacity_tonnes:g} t free at "
            f"₹{f.price_per_tonne_month:g}/tonne/month. Check the Find Nearby Cold Storage page to book."
        )
    elif language == "ta":
        text = (
            f"{len(facilities)} சேமிப்பு வசதிகள் உள்ளன. சிறந்த பொருத்தம்: {f.name}, {f.district} — "
            f"{f.facility_type} சேமிப்பு, {f.available_capacity_tonnes:g} டன் காலி, ₹{f.price_per_tonne_month:g}/டன்/மாதம். "
            "'Find Nearby Cold Storage' பக்கத்தில் முன்பதிவு செய்யலாம்."
        )
    elif language == "hi":
        text = (
            f"{len(facilities)} सक्रिय भंडारण विकल्प मिले। शीर्ष विकल्प: {f.name}, {f.district} — "
            f"{f.facility_type} भंडारण, {f.available_capacity_tonnes:g} टन खाली, ₹{f.price_per_tonne_month:g}/टन/माह। "
            "'Find Nearby Cold Storage' पृष्ठ से बुक करें।"
        )
    else:
        text = (
            f"{len(facilities)}টি সক্রিয় সংরক্ষণ বিকল্প পাওয়া গেছে। সেরা মিল: {f.name}, {f.district} — "
            f"{f.facility_type} সংরক্ষণ, {f.available_capacity_tonnes:g} টন খালি, "
            f"₹{f.price_per_tonne_month:g}/টন/মাস। বুক করতে Find Nearby Cold Storage পৃষ্ঠা দেখুন।"
        )
    return text, {
        "facilities": [
            {
                "id": x.id,
                "name": x.name,
                "district": x.district,
                "facility_type": x.facility_type,
                "available_capacity_tonnes": x.available_capacity_tonnes,
                "price_per_tonne_month": x.price_per_tonne_month,
                "suitable_crops": x.suitable_crops,
            }
            for x in facilities[:5]
        ]
    }


def _buyer_answer(db: Session, crop: Optional[Crop], language: str) -> tuple[str, dict]:
    buyers = db.query(User).filter(User.is_active.is_(True)).all()
    buyer_roles = {"buyer", "wholesaler", "retailer", "processor"}
    buyers = [b for b in buyers if b.role_name in buyer_roles]
    count = len(buyers)
    verified = sum(1 for b in buyers if b.is_verified)
    if language == "en":
        text = (
            f"There are {count} active buyer accounts ({verified} verified). "
            "Open a listing and use 'AI Buyer Matching' to see ranked, explained matches for your lot."
        )
    elif language == "ta":
        text = (
            f"{count} செயலில் உள்ள வாங்குபவர்கள் உள்ளனர் ({verified} சரிபார்க்கப்பட்டவர்கள்). "
            "உங்கள் பட்டியலுக்கு 'AI Buyer Matching' பக்கத்தில் தரவரிசை பரிந்துரைகளைப் பாருங்கள்."
        )
    elif language == "hi":
        text = (
            f"{count} सक्रिय खरीदार खाते हैं ({verified} सत्यापित)। अपनी लिस्टिंग के लिए "
            "'AI Buyer Matching' पृष्ठ पर व्याख्या सहित सुझाव देखें।"
        )
    else:
        text = (
            f"{count}টি সক্রিয় ক্রেতা অ্যাকাউন্ট আছে ({verified}টি যাচাইকৃত)। আপনার পণ্যের "
            "জন্য কারণসহ ক্রেতাদের তালিকা দেখতে 'AI Buyer Matching' খুলুন।"
        )
    data = {"active_buyers": count, "verified_buyers": verified}
    if crop:
        listings = (
            db.query(func.count(ProduceListing.id))
            .filter(ProduceListing.crop_id == crop.id, ProduceListing.availability_status == "available")
            .scalar()
            or 0
        )
        data["active_listings_for_crop"] = listings
        if language == "en":
            text += f" There are {listings} active {crop.name} listings on the marketplace."
        elif language == "ta":
            text += f" சந்தையில் {listings} செயலில் உள்ள {crop.name} பட்டியல்கள் உள்ளன."
        elif language == "hi":
            text += f" बाज़ार में {crop.name} की {listings} सक्रिय लिस्टिंग हैं।"
        else:
            text += f" বাজারে {crop.name}-এর {listings}টি সক্রিয় পণ্য তালিকা আছে।"
    return text, data


def _order_answer(db: Session, user: Optional[User], language: str) -> tuple[str, dict]:
    if not user:
        return {
            "en": "Log in to see your orders and delivery status.",
            "ta": "உங்கள் ஆர்டர்கள் மற்றும் டெலிவரி நிலையைப் பார்க்க உள்நுழையவும்.",
            "hi": "अपने ऑर्डर और डिलीवरी स्थिति देखने के लिए लॉगिन करें।",
            "bn": "আপনার অর্ডার ও ডেলিভারির অবস্থা দেখতে লগ ইন করুন।",
        }[language], {}
    q = db.query(Order)
    if user.role_name in {"farmer", "fpo_admin"}:
        q = q.filter(Order.farmer_id == user.id)
    else:
        q = q.filter(Order.buyer_id == user.id)
    orders = q.order_by(Order.created_at.desc()).limit(5).all()
    if not orders:
        return {
            "en": "You have no orders yet.",
            "ta": "உங்களுக்கு இன்னும் ஆர்டர்கள் இல்லை.",
            "hi": "आपके पास अभी कोई ऑर्डर नहीं है।",
            "bn": "আপনার এখনও কোনো অর্ডার নেই।",
        }[language], {"orders": []}
    lines = [f"{o.order_number}: {o.status} (₹{o.total_amount:g})" for o in orders]
    if language == "en":
        text = "Your recent orders — " + "; ".join(lines) + ". Open 'My Orders' or 'Order Tracking' for the full timeline."
    elif language == "ta":
        text = "உங்கள் சமீபத்திய ஆர்டர்கள் — " + "; ".join(lines) + ". முழு விவரங்களுக்கு 'My Orders' அல்லது 'Order Tracking' பாருங்கள்."
    elif language == "hi":
        text = "आपके हाल के ऑर्डर — " + "; ".join(lines) + "। पूरी जानकारी 'My Orders' या 'Order Tracking' में देखें।"
    else:
        text = "আপনার সাম্প্রতিক অর্ডার — " + "; ".join(lines) + "। সম্পূর্ণ বিবরণের জন্য 'My Orders' বা 'Order Tracking' দেখুন।"
    return text, {"orders": [{"order_number": o.order_number, "status": o.status, "total_amount": o.total_amount} for o in orders]}


def _surplus_answer(db: Session, language: str) -> tuple[str, dict]:
    alerts = (
        db.query(SurplusAlert)
        .filter(SurplusAlert.status == "active", SurplusAlert.urgency_date >= date.today())
        .order_by(SurplusAlert.urgency_date.asc())
        .limit(5)
        .all()
    )
    if not alerts:
        return {
            "en": "There are no active surplus alerts right now. If your produce is at risk, create a surplus alert from the Surplus Dashboard.",
            "ta": "தற்போது உபரி எச்சரிக்கைகள் இல்லை. விளைபொருள் ஆபத்தில் இருந்தால் Surplus Dashboard-இல் எச்சரிக்கை உருவாக்கவும்.",
            "hi": "अभी कोई सक्रिय अधिशेष अलर्ट नहीं है। फसल जोखिम में हो तो Surplus Dashboard से अलर्ट बनाएँ।",
            "bn": "এখন কোনো সক্রিয় উদ্বৃত্ত সতর্কতা নেই। ফসল ঝুঁকিতে থাকলে Surplus Dashboard থেকে সতর্কতা তৈরি করুন।",
        }[language], {}
    if language == "en":
        text = (
            f"There are {len(alerts)} active surplus alert(s). Most urgent: {alerts[0].title} — "
            f"{alerts[0].quantity:g} {alerts[0].unit} at ₹{alerts[0].discounted_price:g}, pickup at {alerts[0].pickup_location} "
            f"(urgency date {alerts[0].urgency_date.isoformat()})."
        )
    elif language == "ta":
        text = (
            f"{len(alerts)} செயலில் உள்ள உபரி எச்சரிக்கைகள். மிக அவசரமானது: {alerts[0].title} — "
            f"{alerts[0].quantity:g} {alerts[0].unit}, ₹{alerts[0].discounted_price:g}, {alerts[0].pickup_location}."
        )
    elif language == "hi":
        text = (
            f"{len(alerts)} सक्रिय अधिशेष अलर्ट हैं। सबसे जरूरी: {alerts[0].title} — "
            f"{alerts[0].quantity:g} {alerts[0].unit}, ₹{alerts[0].discounted_price:g}, {alerts[0].pickup_location}।"
        )
    else:
        text = (
            f"{len(alerts)}টি সক্রিয় উদ্বৃত্ত সতর্কতা আছে। সবচেয়ে জরুরি: {alerts[0].title} — "
            f"{alerts[0].quantity:g} {alerts[0].unit}, ₹{alerts[0].discounted_price:g}, {alerts[0].pickup_location}।"
        )
    return text, {
        "alerts": [
            {
                "id": a.id,
                "title": a.title,
                "quantity": a.quantity,
                "unit": a.unit,
                "discounted_price": a.discounted_price,
                "urgency_date": a.urgency_date.isoformat(),
                "pickup_location": a.pickup_location,
            }
            for a in alerts
        ]
    }


def _listing_help(language: str) -> tuple[str, dict]:
    steps = {
        "en": (
            "To list produce: open 'Add Produce Listing', choose the crop, enter quantity and unit, quality grade, "
            "harvest date, expected price per unit and minimum order, then set your farm location and save. "
            "Your listing becomes searchable by verified buyers immediately."
        ),
        "ta": (
            "'Add Produce Listing' பக்கத்திற்குச் சென்று, பயிரைத் தேர்ந்தெடுத்து, அளவு, தரம், அறுவடை தேதி, "
            "எதிர்பார்க்கும் விலை மற்றும் குறைந்தபட்ச ஆர்டரை உள்ளிடவும். பின் இடத்தை அமைத்து சேமிக்கவும்."
        ),
        "hi": (
            "'Add Produce Listing' खोलें, फसल चुनें, मात्रा व इकाई, गुणवत्ता श्रेणी, कटाई तिथि, प्रत्याशित मूल्य "
            "और न्यूनतम ऑर्डर भरें, फिर स्थान सेट कर सेव करें।"
        ),
        "bn": (
            "'Add Produce Listing' খুলুন, ফসল নির্বাচন করুন, পরিমাণ, একক, মান, কাটার তারিখ, প্রত্যাশিত দাম "
            "ও সর্বনিম্ন অর্ডার লিখুন, তারপর অবস্থান দিয়ে সংরক্ষণ করুন।"
        ),
    }[language]
    return steps, {"steps": ["Open Add Produce Listing", "Enter crop and quantity", "Set grade, harvest date and price", "Save listing", "Check AI Buyer Matching"]}


def _help(language: str) -> tuple[str, dict]:
    text = {
        "en": "I can explain recorded market prices, suggest a selling range, find storage, show active buyers, summarise your orders and highlight urgent surplus alerts. I support English, Tamil, Hindi and Bengali.",
        "ta": "பதிவு செய்யப்பட்ட சந்தை விலைகளை விளக்கவும், விற்பனை வரம்பை பரிந்துரைக்கவும், சேமிப்பு கிடங்குகளை கண்டறியவும், வாங்குபவர்களைக் காட்டவும், ஆர்டர்களைச் சுருக்கவும், அவசர உபரி எச்சரிக்கைகளைக் காட்டவும் முடியும். ஆங்கிலம், தமிழ், இந்தி மற்றும் வங்காளம் ஆதரிக்கப்படுகின்றன.",
        "hi": "मैं दर्ज बाजार भाव समझा सकता हूँ, बिक्री मूल्य सीमा सुझा सकता हूँ, भंडारण खोज सकता हूँ, सक्रिय खरीदार दिखा सकता हूँ, आपके ऑर्डर सारांश और जरूरी अधिशेष अलर्ट बता सकता हूँ। अंग्रेज़ी, तमिल, हिंदी और बंगाली उपलब्ध हैं।",
        "bn": "আমি নথিভুক্ত বাজারদর ব্যাখ্যা করতে, বিক্রির দামের পরিসর প্রস্তাব করতে, সংরক্ষণ খুঁজতে, সক্রিয় ক্রেতা দেখাতে, অর্ডারের সারাংশ দিতে এবং জরুরি উদ্বৃত্ত সতর্কতা জানাতে পারি। ইংরেজি, তামিল, হিন্দি ও বাংলা সমর্থিত।",
    }[language]
    return text, {}


def _hf_polish(question: str, grounded_answer: str, language: str) -> Optional[str]:
    """Optional Hugging Face adapter. Disabled unless configured; never required."""
    token = settings.HF_API_TOKEN or os.environ.get("HF_API_TOKEN", "")
    model_id = settings.HF_MODEL_ID or os.environ.get("HF_MODEL_ID", "")
    if not token or not model_id:
        return None
    try:
        prompt = (
            "You are HarvestAI's assistant. Rewrite the grounded answer below in the requested language "
            f"({language}) without adding any facts, prices, or guarantees. Grounded answer:\n{grounded_answer}\n"
            f"Question: {question}\nAnswer:"
        )
        payload = json.dumps({"inputs": prompt, "parameters": {"max_new_tokens": 220, "temperature": 0.2}}).encode()
        req = urllib.request.Request(
            f"https://api-inference.huggingface.co/models/{model_id}",
            data=payload,
            headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = json.loads(resp.read().decode())
        if isinstance(data, list) and data and isinstance(data[0], dict):
            generated = data[0].get("generated_text", "")
            if "Answer:" in generated:
                generated = generated.split("Answer:", 1)[1].strip()
            if generated and len(generated) > 20:
                return generated[:1200]
    except Exception:
        return None
    return None


def _gemini_answer(message: str, db_context: str, language: str) -> Optional[str]:
    api_key = settings.LLM_API_KEY or settings.GEMINI_API_KEY or settings.GOOGLE_API_KEY
    if not api_key:
        return None
    lang_label = {"en": "English", "ta": "Tamil", "hi": "Hindi", "bn": "Bengali"}.get(language, "English")
    prompt = (
        f"You are HarvestAI Assistant, a strict domain-scoped agricultural marketplace assistant. Reply in {lang_label}.\n"
        "SCOPE RULE (STRICT): You MUST ONLY answer questions related to HarvestAI and agriculture — "
        "crop prices, mandi rates, price forecasts, produce listings, surplus rescue, buyer matching, cold storage, "
        "transport logistics, orders, soil/NPK, weather suitability, spoilage, or government agricultural schemes (MSP/eNAM).\n"
        "If the user asks about anything outside HarvestAI or agriculture (such as cartoons, movies, celebrities, sports, "
        "general trivia, coding, or unrelated topics), politely refuse in 1-2 short sentences and invite them to ask about "
        "HarvestAI crops, prices, storage, transport, or orders.\n"
        "When the user asks about HarvestAI prices, listings, storage, or orders, ground your answer in this live database summary:\n"
        f"{db_context}\n\n"
        "Keep answers concise (under 120 words). Never claim to be a certified agronomist or guarantee future market prices.\n"
        f"User question: {message}"
    )
    models = [settings.LLM_MODEL] if settings.LLM_MODEL else []
    for m in ("gemini-2.5-flash", "gemini-2.0-flash", "gemini-flash-latest"):
        if m not in models:
            models.append(m)
    for model in models:
        try:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
            payload_obj: dict = {
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {
                    "temperature": 0.2,
                    "maxOutputTokens": 260,
                },
            }
            if "2.5" in model:
                payload_obj["generationConfig"]["thinkingConfig"] = {"thinkingBudget": 0}
            body = json.dumps(payload_obj).encode("utf-8")
            req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=6) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
            candidates = payload.get("candidates") or []
            if candidates:
                text = candidates[0]["content"]["parts"][0]["text"].strip()
                if text:
                    return text
        except Exception:
            continue
    return None


def assistant_reply(db: Session, message: str, language: str = "en", user: Optional[User] = None) -> dict:
    language = language if language in ("en", "ta", "hi", "bn") else "en"
    text = message.strip()
    lower = text.lower()
    intent = detect_intent(text)
    crop = detect_crop(db, text)
    data: dict = {}

    if any(g in lower for g in ["hello", "hi ", "hey", "vanakkam", "வணக்கம்", "नमस्ते", "নমস্কার", "হ্যালো"]) and intent == "fallback":
        reply = GREETING[language]
        intent = "greeting"
    elif intent == "price":
        reply, data = _price_answer(db, crop, language)
    elif intent == "sell":
        reply, data = _sell_answer(db, crop, language)
    elif intent == "storage":
        reply, data = _storage_answer(db, crop, language)
    elif intent == "buyer":
        reply, data = _buyer_answer(db, crop, language)
    elif intent == "order":
        reply, data = _order_answer(db, user, language)
    elif intent == "surplus":
        reply, data = _surplus_answer(db, language)
    elif intent == "listing_help":
        reply, data = _listing_help(language)
    elif intent == "help":
        reply, data = _help(language)
    else:
        reply, data = _help(language)
        intent = "help"

    gemini_text = _gemini_answer(text, reply, language) if intent != "greeting" else None
    polished = None if gemini_text else _hf_polish(text, reply, language)
    if gemini_text:
        reply = gemini_text
    elif polished:
        reply = polished

    actions = []
    if intent == "price":
        actions = [{"label": "Price Intelligence", "to": "/ai/price-intelligence"}, {"label": "Price Comparison", "to": "/ai/price-comparison"}]
    elif intent == "sell":
        actions = [{"label": "Add Produce Listing", "to": "/farmer/listings/new"}, {"label": "Selling Recommendations", "to": "/ai/selling-recommendations"}]
    elif intent == "storage":
        actions = [{"label": "Find Cold Storage", "to": "/storage/find"}]
    elif intent == "buyer":
        actions = [{"label": "Buyer Matching", "to": "/ai/buyer-matching"}]
    elif intent == "order":
        actions = [{"label": "My Orders", "to": "/farmer/orders" if user and user.role_name in {"farmer", "fpo_admin"} else "/buyer/orders"}]
    elif intent == "surplus":
        actions = [{"label": "Surplus Marketplace", "to": "/surplus/urgent"}]
    elif intent == "listing_help":
        actions = [{"label": "Add Produce Listing", "to": "/farmer/listings/new"}]

    return {
        "reply": reply,
        "intent": intent,
        "language": language,
        "crop": crop.name if crop else None,
        "data": data,
        "suggested_actions": actions,
        "disclaimer": DISCLAIMER[language],
        "engine": "gemini" if gemini_text else ("huggingface" if polished else "grounded_rules_v1"),
    }
