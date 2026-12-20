"""Database seeding: real reference data (roles, crops) plus clearly labelled demo data."""
from __future__ import annotations

import math
import random
import zlib
from datetime import date, datetime, timedelta
from typing import Optional

from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.roles import ROLE_LABELS, RoleName
from app.core.security import hash_password
from app.core.services import utcnow
from app.db.base import Base
from app.models import (
    AuditLog,
    BuyerProfile,
    Crop,
    CropCategory,
    Dispute,
    FarmerProfile,
    FPOMember,
    ForecastResult,
    Notification,
    Order,
    OrderItem,
    Organization,
    Payment,
    PriceRecord,
    ProduceListing,
    PurchaseRequest,
    Review,
    Role,
    StorageBooking,
    StorageFacility,
    StorageInventory,
    StorageProviderProfile,
    SupportTicket,
    SurplusAlert,
    SystemSetting,
    Transaction,
    TransportBooking,
    TransportProvider,
    User,
    Vehicle,
)

DEMO_PASSWORD = "Demo@1234"

CROP_CATALOG = [
    # name, category, unit, perishable, shelf life days, storage type, base price INR/kg, ta, hi, bn
    ("Paddy", "Cereals", "kg", False, 180, "dry", 22.5, "நெல்", "धान", "ধান"),
    ("Wheat", "Cereals", "kg", False, 180, "dry", 26.0, "கோதுமை", "गेहूँ", "গম"),
    ("Maize", "Cereals", "kg", False, 120, "dry", 21.0, "சோளம்", "मक्का", "ভুট্টা"),
    ("Tomato", "Vegetables", "kg", True, 5, "cold", 28.0, "தக்காளி", "टमाटर", "টমেটো"),
    ("Onion", "Vegetables", "kg", True, 60, "dry", 24.0, "வெங்காயம்", "प्याज", "পেঁয়াজ"),
    ("Potato", "Vegetables", "kg", True, 45, "cold", 22.0, "உருளைக்கிழங்கு", "आलू", "আলু"),
    ("Banana", "Fruits", "kg", True, 7, "cold", 30.0, "வாழை", "केला", "কলা"),
    ("Mango", "Fruits", "kg", True, 6, "cold", 65.0, "மாம்பழம்", "आम", "আম"),
    ("Chilli", "Spices", "kg", False, 90, "dry", 95.0, "மிளகாய்", "मिर्च", "মরিচ"),
    ("Turmeric", "Spices", "kg", False, 180, "dry", 110.0, "மஞ்சள்", "हल्दी", "হলুদ"),
    ("Groundnut", "Oilseeds", "kg", False, 150, "dry", 72.0, "நிலக்கடலை", "मूंगफली", "চিনাবাদাম"),
    ("Black Gram", "Pulses", "kg", False, 180, "dry", 85.0, "உளுந்து", "उड़द", "মাষকলাই"),
]

MARKETS = [
    ("Koyambedu Wholesale Market", "Tamil Nadu", "Chennai", 13.0694, 80.1944),
    ("Madurai Central Market", "Tamil Nadu", "Madurai", 9.9252, 78.1198),
    ("Coimbatore Market Yard", "Tamil Nadu", "Coimbatore", 11.0168, 76.9558),
    ("Erode Turmeric Market", "Tamil Nadu", "Erode", 11.3410, 77.7172),
]


def _base_users(db: Session) -> dict[str, User]:
    pw = hash_password(DEMO_PASSWORD)
    role_map = {r.name: r for r in db.query(Role).all()}

    def make(email: str, name: str, role: str, phone: str = "", verified: bool = True, lang: str = "en") -> User:
        from app.core.aadhaar import aadhaar_hmac
        last4 = (phone[-4:] if len(phone) >= 4 else "9999")
        u = User(
            email=email,
            full_name=name,
            phone=phone,
            password_hash=pw,
            role_id=role_map[role].id,
            is_active=True,
            is_verified=verified,
            aadhaar_hash=aadhaar_hmac(f"seed:{email}") if verified else None,
            aadhaar_last4=last4 if verified else "",
            aadhaar_verified_at=utcnow() if verified else None,
            preferred_language=lang,
        )
        db.add(u)
        db.flush()
        return u

    users: dict[str, User] = {}
    users["admin"] = make("admin@harvestai.demo", "HarvestAI Admin", "admin", "9000000001")
    users["farmer1"] = make("farmer1@harvestai.demo", "Murugan Selvam", "farmer", "9000000011", lang="ta")
    users["farmer2"] = make("farmer2@harvestai.demo", "Lakshmi Devi", "farmer", "9000000012")
    users["farmer3"] = make("farmer3@harvestai.demo", "Karthik Raj", "farmer", "9000000013")
    users["fpo_admin"] = make("fpo@harvestai.demo", "Cauvery FPO Admin", "fpo_admin", "9000000014")
    users["wholesaler"] = make("wholesaler@harvestai.demo", "Ravi Wholesale Traders", "wholesaler", "9000000021")
    users["retailer"] = make("retailer@harvestai.demo", "Green Basket Retail", "retailer", "9000000022")
    users["processor"] = make("processor@harvestai.demo", "Sri Agro Foods Processing", "processor", "9000000023")
    users["buyer"] = make("buyer@harvestai.demo", "Anitha Buyers", "buyer", "9000000024")
    users["storage"] = make("storage@harvestai.demo", "Thanjavur Cold Chain", "storage_provider", "9000000031")
    users["transport"] = make("transport@harvestai.demo", "Cauvery Logistics", "transport_provider", "9000000032")

    fpo = Organization(
        name="Cauvery Delta Farmer Producer Company",
        org_type="fpo",
        registration_number="FPO-TN-2024-0117",
        state="Tamil Nadu",
        district="Thanjavur",
        contact_email="fpo@harvestai.demo",
        contact_phone="9000000014",
        description="Farmer producer organization supplying grains, pulses and vegetables across the Cauvery delta.",
        plan="growth",
        is_verified=True,
        owner_id=users["fpo_admin"].id,
    )
    db.add(fpo)
    db.flush()

    farmers = [
        (users["farmer1"], "Murugan Farms", "Thiruvaiyaru", "Thanjavur", 10.884, 79.103, 8.5, "Paddy, Black Gram, Banana", "natural", 1),
        (users["farmer2"], "Lakshmi Agro Farm", "Perambalur", "Perambalur", 11.234, 78.881, 5.0, "Tomato, Onion, Chilli", "conventional", 2),
        (users["farmer3"], "Karthik Green Fields", "Mettupalayam", "Coimbatore", 11.300, 76.940, 12.0, "Banana, Mango, Groundnut", "natural", 3),
    ]
    for u, farm, village, district, lat, lng, acres, crops, farming, idx in farmers:
        profile = FarmerProfile(
            user_id=u.id,
            farm_name=farm,
            village=village,
            district=district,
            state="Tamil Nadu",
            latitude=lat,
            longitude=lng,
            land_size_acres=acres,
            primary_crops=crops,
            farming_type=farming,
            bio=f"{farm} is a verified demo farm in {district}, Tamil Nadu.",
            verification_status="verified",
            fpo_id=fpo.id if idx != 2 else None,
        )
        db.add(profile)
        if idx != 2:
            db.add(FPOMember(organization_id=fpo.id, farmer_id=u.id, role_in_fpo="member", status="active"))

    buyers = [
        (users["wholesaler"], "Ravi Wholesale Traders", "wholesaler", "Chennai", "Chennai", 13.08, 80.27, "Tomato, Onion, Banana, Paddy", 45000, 32, "delivery", "33AAACR1234F1Z5"),
        (users["retailer"], "Green Basket Retail", "retailer", "Madurai", "Madurai", 9.92, 78.13, "Tomato, Banana, Onion, Potato", 8000, 40, "pickup", "33AABCG9876K1Z2"),
        (users["processor"], "Sri Agro Foods Processing", "processor", "Coimbatore", "Coimbatore", 11.02, 76.99, "Tomato, Chilli, Turmeric, Groundnut", 60000, 120, "delivery", "33AASF4567M1Z9"),
        (users["buyer"], "Anitha Buyers", "buyer", "Thanjavur", "Thanjavur", 10.79, 79.14, "Paddy, Black Gram, Banana", 15000, 30, "pickup", ""),
    ]
    for u, biz, btype, city, district, lat, lng, crops, volume, maxp, pref, gst in buyers:
        db.add(
            BuyerProfile(
                user_id=u.id,
                business_name=biz,
                buyer_type=btype,
                gst_number=gst,
                address=f"{biz}, {city}, Tamil Nadu",
                city=city,
                district=district,
                state="Tamil Nadu",
                latitude=lat,
                longitude=lng,
                preferred_crops=crops,
                monthly_volume_kg=volume,
                max_price_per_kg=maxp,
                delivery_preference=pref,
                organization_id=None,
            )
        )
    db.flush()
    return users


def _crops(db: Session) -> dict[str, Crop]:
    categories = {}
    for name, slug, icon in [
        ("Cereals", "cereals", "wheat"),
        ("Pulses", "pulses", "bean"),
        ("Vegetables", "vegetables", "carrot"),
        ("Fruits", "fruits", "apple"),
        ("Spices", "spices", "flame"),
        ("Oilseeds", "oilseeds", "droplet"),
    ]:
        c = CropCategory(name=name, slug=slug, icon=icon, description=f"{name} and related crops")
        db.add(c)
        categories[name] = c
    db.flush()
    out = {}
    for name, cat, unit, perish, life, storage, base, ta, hi, bn in CROP_CATALOG:
        crop = Crop(
            name=name,
            local_names={"ta": ta, "hi": hi, "bn": bn},
            category_id=categories[cat].id,
            unit=unit,
            is_perishable=perish,
            shelf_life_days=life,
            default_storage_type=storage,
            description=f"{name} traded per {unit}.",
        )
        db.add(crop)
        out[name] = crop
    db.flush()
    return out


def _price_history(db: Session, crops: dict[str, Crop]) -> None:
    if db.query(PriceRecord).count() > 0:
        return
    today = date.today()
    start = today - timedelta(days=730)
    base_map = {name: base for name, _, _, _, _, _, base, _, _, _ in CROP_CATALOG}
    # Per-crop seasonality phase/amplitude for plausible cycles.
    amp = {"Tomato": 0.24, "Onion": 0.18, "Potato": 0.12, "Mango": 0.28, "Banana": 0.10}
    phase = {"Tomato": 0.0, "Onion": 2.2, "Mango": 3.6, "Paddy": 1.2, "Groundnut": 0.8, "Chilli": 4.0}
    records = []
    day = start
    while day <= today:
        t = (day - start).days / 730.0
        doy = day.timetuple().tm_yday
        for crop_name, base in base_map.items():
            for market_name, state, district, _, _ in MARKETS:
                seed = zlib.crc32(f"{crop_name}|{market_name}".encode()) & 0xFFFFFFFF
                rng = random.Random(seed + day.toordinal())
                market_factor = 1.0 + (zlib.crc32(market_name.encode()) % 9 - 4) / 100.0
                seasonal = 1 + amp.get(crop_name, 0.10) * math.sin(2 * math.pi * (doy + 365 * phase.get(crop_name, 1.0)) / 365.0)
                trend = 1 + 0.06 * t
                noise = 1 + rng.uniform(-0.05, 0.05)
                modal = round(base * market_factor * seasonal * trend * noise, 2)
                spread = rng.uniform(0.05, 0.12)
                arrivals_base = {"Paddy": 420, "Wheat": 180, "Maize": 260, "Tomato": 310, "Onion": 290, "Potato": 210, "Banana": 240, "Mango": 140, "Chilli": 85, "Turmeric": 70, "Groundnut": 95, "Black Gram": 60}.get(crop_name, 100)
                arrivals = round(arrivals_base * (1 + 0.25 * math.sin(2 * math.pi * (doy + 15) / 365.0)) * rng.uniform(0.85, 1.15), 1)
                records.append(
                    {
                        "crop_id": crops[crop_name].id,
                        "market_name": market_name,
                        "state": state,
                        "district": district,
                        "price_date": day,
                        "min_price": round(modal * (1 - spread), 2),
                        "max_price": round(modal * (1 + spread), 2),
                        "modal_price": modal,
                        "unit": "kg",
                        "arrivals_tonnes": max(arrivals, 0.0),
                        "source": "synthetic_demo",
                        "data_kind": "historical",
                        "is_demo": True,
                    }
                )
        day += timedelta(days=7)
    db.bulk_insert_mappings(PriceRecord, records)
    db.commit()


def _demo_marketplace(db: Session, users: dict[str, User], crops: dict[str, Crop]) -> None:
    if db.query(ProduceListing).count() > 0:
        return
    today = date.today()
    f1, f2, f3 = users["farmer1"], users["farmer2"], users["farmer3"]

    def listing(farmer, crop_name, title, qty, price, grade, village, district, lat, lng, days_ago, desc, surplus=False, organic="no", image=""):
        item = ProduceListing(
            farmer_id=farmer.id,
            crop_id=crops[crop_name].id,
            title=title,
            description=desc,
            quantity_available=qty,
            quantity_reserved=0,
            unit=crops[crop_name].unit,
            quality_grade=grade,
            harvest_date=today - timedelta(days=days_ago),
            expected_price=price,
            min_order_quantity=max(1, qty * 0.05),
            village=village,
            district=district,
            state="Tamil Nadu",
            latitude=lat,
            longitude=lng,
            is_organic=organic,
            availability_status="available",
            is_surplus=surplus,
            primary_image_url=image,
            is_demo=True,
        )
        db.add(item)
        db.flush()
        return item

    l1 = listing(f1, "Paddy", "Fresh Ponni Paddy — Grade A", 5200, 24.5, "A", "Thiruvaiyaru", "Thanjavur", 10.884, 79.103, 6, "Sun-dried Ponni paddy from the Cauvery delta, moisture under 13%.", image="https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=800&q=60")
    l2 = listing(f1, "Black Gram", "Organic Black Gram (Urad Dal)", 850, 92.0, "A", "Thiruvaiyaru", "Thanjavur", 10.884, 79.103, 10, "Hand-harvested organic black gram, cleaned and graded.", organic="yes", image="https://images.unsplash.com/photo-1515543904379-3d757afe72e4?auto=format&fit=crop&w=800&q=60")
    l3 = listing(f1, "Banana", "Poovan Banana — Fresh Bunches", 1200, 31.0, "A", "Thiruvaiyaru", "Thanjavur", 10.884, 79.103, 2, "Ripe Poovan bananas ready for immediate dispatch.", surplus=True, image="https://images.unsplash.com/photo-1571771894821-ce9b6c11b08e?auto=format&fit=crop&w=800&q=60")
    l4 = listing(f2, "Tomato", "Farm Fresh Tomatoes — Grade A", 2600, 27.5, "A", "Perambalur", "Perambalur", 11.234, 78.881, 1, "Firm, uniformly sized tomatoes harvested this week.", surplus=True, image="https://images.unsplash.com/photo-1546094096-0df4bcaaa337?auto=format&fit=crop&w=800&q=60")
    l5 = listing(f2, "Onion", "Small Onion (Shallots) — Grade B", 3100, 26.0, "B", "Perambalur", "Perambalur", 11.234, 78.881, 8, "Well-cured shallots stored in dry ventilated storage.", image="https://images.unsplash.com/photo-1508747703725-719777637510?auto=format&fit=crop&w=800&q=60")
    l6 = listing(f2, "Chilli", "Guntur-style Dry Red Chilli", 700, 98.0, "A", "Perambalur", "Perambalur", 11.234, 78.881, 14, "Sun-dried red chilli with high colour value.", image="https://images.unsplash.com/photo-1583258292688-d0213dc5a3a8?auto=format&fit=crop&w=800&q=60")
    l7 = listing(f3, "Banana", "Nendran Banana — Export Grade", 1800, 36.0, "A", "Mettupalayam", "Coimbatore", 11.30, 76.94, 3, "Nendran bananas from Coimbatore belt, export quality.", image="https://images.unsplash.com/photo-1603833665858-e61d17a86224?auto=format&fit=crop&w=800&q=60")
    l8 = listing(f3, "Mango", "Alphonso Mango — Ripening Lot", 600, 78.0, "A", "Mettupalayam", "Coimbatore", 11.30, 76.94, 1, "Aromatic Alphonso mangoes, naturally ripened.", surplus=True, image="https://images.unsplash.com/photo-1553279768-865429fa0078?auto=format&fit=crop&w=800&q=60")
    l9 = listing(f3, "Groundnut", "Bold Groundnut Kernels", 1600, 74.0, "A", "Mettupalayam", "Coimbatore", 11.30, 76.94, 12, "Bold kernels, 45% oil content, cleaned.", image="https://images.unsplash.com/photo-1567892737950-30c4db37cd89?auto=format&fit=crop&w=800&q=60")
    l10 = listing(f2, "Potato", "Fresh Potato — Table Grade", 2200, 23.0, "B", "Perambalur", "Perambalur", 11.234, 78.881, 5, "Table-grade potatoes in 50 kg bags.")
    l11 = listing(f1, "Maize", "Yellow Maize — Feed Grade", 3800, 21.5, "B", "Thiruvaiyaru", "Thanjavur", 10.884, 79.103, 9, "Dry yellow maize suitable for feed mills.")
    l12 = listing(f3, "Turmeric", "Erode Fingers Turmeric", 900, 112.0, "A", "Mettupalayam", "Coimbatore", 11.30, 76.94, 20, "High-curcumin finger turmeric, polished.", image="https://images.unsplash.com/photo-1615485500704-8e990f9900f7?auto=format&fit=crop&w=800&q=60")

    # Surplus alerts
    db.add_all(
        [
            SurplusAlert(
                farmer_id=f1.id, listing_id=l3.id, crop_id=crops["Banana"].id,
                title="Ripe Poovan Bananas — sell within 3 days",
                quantity=900, unit="kg", original_price=31.0, discounted_price=24.0,
                urgency_date=today + timedelta(days=3),
                pickup_location="Thiruvaiyaru, Thanjavur", district="Thanjavur", state="Tamil Nadu",
                latitude=10.884, longitude=79.103,
                condition_note="Ripe; needs cold storage or same-day pickup.", status="active", is_demo=True,
            ),
            SurplusAlert(
                farmer_id=f2.id, listing_id=l4.id, crop_id=crops["Tomato"].id,
                title="Tomato lot nearing shelf limit",
                quantity=1400, unit="kg", original_price=27.5, discounted_price=21.0,
                urgency_date=today + timedelta(days=2),
                pickup_location="Perambalur market road", district="Perambalur", state="Tamil Nadu",
                latitude=11.234, longitude=78.881,
                condition_note="Firm but must move in 48 hours.", status="active", is_demo=True,
            ),
            SurplusAlert(
                farmer_id=f3.id, listing_id=l8.id, crop_id=crops["Mango"].id,
                title="Ripening Alphonso — urgent dispatch",
                quantity=350, unit="kg", original_price=78.0, discounted_price=64.0,
                urgency_date=today + timedelta(days=4),
                pickup_location="Mettupalayam, Coimbatore", district="Coimbatore", state="Tamil Nadu",
                latitude=11.30, longitude=76.94,
                condition_note="Naturally ripened, premium quality.", status="active", is_demo=True,
            ),
        ]
    )

    # Storage provider profile and facilities
    storage_user = users["storage"]
    db.add(
        StorageProviderProfile(
            user_id=storage_user.id,
            company_name="Cauvery Agro Storage Services",
            contact_person=storage_user.full_name,
            contact_phone="9000000031",
            address="Thanjavur, Tamil Nadu",
            district="Thanjavur",
            state="Tamil Nadu",
            service_areas=["Thanjavur", "Perambalur", "Coimbatore"],
            is_active=True,
            is_verified=True,
            is_demo=True,
        )
    )
    facilities = [
        ("Thanjavur Cold Chain Unit 1", "cold", "Thanjavur", "Thanjavur", 10.787, 79.138, 500, 320, 620, ["Banana", "Tomato", "Mango", "Potato"], "2°C to 8°C", "85-90%"),
        ("Thanjavur Dry Warehouse", "dry", "Thiruvaiyaru", "Thanjavur", 10.884, 79.103, 800, 540, 280, ["Paddy", "Black Gram", "Maize", "Groundnut"], "Below 30°C", "60-65%"),
        ("Perambalur Onion & Chilli Store", "dry", "Perambalur", "Perambalur", 11.234, 78.881, 300, 210, 310, ["Onion", "Chilli", "Turmeric"], "Below 28°C", "55-60%"),
        ("Coimbatore Controlled Atmosphere Store", "controlled_atmosphere", "Coimbatore", "Coimbatore", 11.02, 76.99, 600, 410, 780, ["Mango", "Banana", "Tomato"], "0°C to 4°C", "90-95%"),
    ]
    fac_objs = []
    for name, ftype, district, state, lat, lng, total, avail, price, suitable, temp, hum in facilities:
        f = StorageFacility(
            provider_id=storage_user.id, name=name, facility_type=ftype,
            address=f"{name}, {district}, {state}", district=district, state=state,
            latitude=lat, longitude=lng, total_capacity_tonnes=total,
            available_capacity_tonnes=avail, price_per_tonne_month=price,
            suitable_crops=suitable, temperature_range=temp, humidity_range=hum,
            contact_phone="9000000031", is_active=True, is_verified=True, is_demo=True,
        )
        db.add(f)
        fac_objs.append(f)
    db.flush()

    db.add(StorageInventory(
        facility_id=fac_objs[0].id, crop_id=crops["Banana"].id, farmer_id=f1.id,
        quantity_tonnes=12, stored_from=today - timedelta(days=4),
        stored_until=today + timedelta(days=10), condition="good",
    ))
    db.add(StorageBooking(
        facility_id=fac_objs[1].id, farmer_id=f1.id, crop_id=crops["Paddy"].id,
        quantity_tonnes=40, start_date=today - timedelta(days=10), end_date=today + timedelta(days=50),
        total_cost=round(40 * 280, 2), status="confirmed", notes="Demo booking", is_demo=True,
    ))
    db.add(StorageBooking(
        facility_id=fac_objs[0].id, farmer_id=f2.id, crop_id=crops["Tomato"].id,
        quantity_tonnes=8, start_date=today - timedelta(days=2), end_date=today + timedelta(days=12),
        total_cost=round(8 * 620 * 14 / 30, 2), status="active", notes="Demo booking", is_demo=True,
    ))

    # Transport
    tp = TransportProvider(
        user_id=users["transport"].id, company_name="Cauvery Logistics",
        service_areas=["Thanjavur", "Perambalur", "Coimbatore", "Chennai", "Madurai"],
        base_rate_per_km=18.0, min_charge=500.0, is_active=True, is_verified=True, is_demo=True,
    )
    db.add(tp)
    db.flush()
    vehicles = [
        Vehicle(provider_id=tp.id, registration_number="TN 49 AB 1234", vehicle_type="truck", capacity_kg=7500, refrigerated=False, is_available=True, driver_name="Senthil Kumar", driver_phone="9000000041"),
        Vehicle(provider_id=tp.id, registration_number="TN 49 CD 5678", vehicle_type="refrigerated_van", capacity_kg=2500, refrigerated=True, is_available=True, driver_name="Vignesh P", driver_phone="9000000042"),
        Vehicle(provider_id=tp.id, registration_number="TN 49 EF 9012", vehicle_type="mini_truck", capacity_kg=1200, refrigerated=False, is_available=True, driver_name="Arun M", driver_phone="9000000043"),
    ]
    db.add_all(vehicles)
    db.flush()

    # Purchase requests
    pr1 = PurchaseRequest(
        buyer_id=users["wholesaler"].id, farmer_id=f1.id, listing_id=l1.id,
        requested_quantity=1000, unit="kg", offered_price=23.5,
        message="Need 1 tonne Ponni paddy weekly for Chennai wholesale.",
        needed_by=today + timedelta(days=7), delivery_location="Koyambedu, Chennai",
        status="pending", is_demo=True,
    )
    pr2 = PurchaseRequest(
        buyer_id=users["processor"].id, farmer_id=f2.id, listing_id=l6.id,
        requested_quantity=400, unit="kg", offered_price=96.0,
        message="Chilli for spice processing line.", needed_by=today + timedelta(days=10),
        delivery_location="Coimbatore", status="accepted", response_note="Accepted at ₹97/unit.", is_demo=True,
    )
    pr3 = PurchaseRequest(
        buyer_id=users["retailer"].id, farmer_id=f2.id, listing_id=l4.id,
        requested_quantity=300, unit="kg", offered_price=27.0,
        message="Weekly retail stock.", needed_by=today + timedelta(days=3),
        delivery_location="Madurai", status="pending", is_demo=True,
    )
    db.add_all([pr1, pr2, pr3])
    db.flush()

    def make_order(number: str, buyer: User, farmer: User, listing: ProduceListing, qty: float, price: float, status: str, days_ago: int, **kw) -> Order:
        item_total = round(qty * price, 2)
        transport = kw.pop("transport_cost", 0.0)
        order = Order(
            order_number=number,
            buyer_id=buyer.id,
            farmer_id=farmer.id,
            status=status,
            subtotal=item_total,
            transport_cost=transport,
            total_amount=round(item_total + transport, 2),
            delivery_address=kw.pop("delivery_address", "Buyer warehouse"),
            expected_delivery_date=today + timedelta(days=kw.pop("eta_days", 5)),
            notes=kw.pop("notes", "Demo order"),
            is_demo=True,
            placed_at=utcnow() - timedelta(days=days_ago),
            **kw,
        )
        db.add(order)
        db.flush()
        db.add(OrderItem(order_id=order.id, listing_id=listing.id, crop_name=listing.crop.name, quantity=qty, unit=listing.unit, unit_price=price, line_total=item_total))
        return order

    now = utcnow()
    o1 = make_order("HA-DEMO-1001", users["wholesaler"], f1, l1, 1000, 24.5, "completed", 20,
                    accepted_at=now - timedelta(days=19), confirmed_at=now - timedelta(days=19),
                    dispatched_at=now - timedelta(days=18), delivered_at=now - timedelta(days=17),
                    completed_at=now - timedelta(days=17), payment_status="paid", transport_cost=900,
                    delivery_address="Koyambedu, Chennai")
    o2 = make_order("HA-DEMO-1002", users["processor"], f2, l6, 400, 97.0, "dispatched", 4,
                    purchase_request_id=pr2.id, accepted_at=now - timedelta(days=4),
                    confirmed_at=now - timedelta(days=3), dispatched_at=now - timedelta(days=1),
                    payment_status="paid", transport_cost=700, delivery_address="Coimbatore factory")
    o3 = make_order("HA-DEMO-1003", users["retailer"], f2, l5, 250, 26.0, "pending", 1,
                    payment_status="unpaid", delivery_address="Madurai retail store", eta_days=4)
    o4 = make_order("HA-DEMO-1004", users["retailer"], f3, l7, 400, 36.0, "confirmed", 3,
                    accepted_at=now - timedelta(days=3), confirmed_at=now - timedelta(days=2),
                    payment_status="paid", transport_cost=1100, delivery_address="Madurai retail store")
    o5 = make_order("HA-DEMO-1005", users["wholesaler"], f3, l9, 600, 74.0, "delivered", 8,
                    accepted_at=now - timedelta(days=8), confirmed_at=now - timedelta(days=7),
                    dispatched_at=now - timedelta(days=6), delivered_at=now - timedelta(days=5),
                    payment_status="paid", transport_cost=1200, delivery_address="Chennai wholesale yard")
    o6 = make_order("HA-DEMO-1006", users["buyer"], f2, l10, 300, 23.0, "cancelled", 12,
                    cancelled_at=now - timedelta(days=11), cancellation_reason="Buyer arranged local pickup instead.",
                    payment_status="unpaid", delivery_address="Thanjavur")
    o7 = make_order("HA-DEMO-1007", users["wholesaler"], f1, l2, 200, 92.0, "accepted", 2,
                    accepted_at=now - timedelta(days=1), payment_status="unpaid", delivery_address="Chennai wholesale yard")
    db.flush()

    # Payments, transactions, reviews and a dispute for lifecycle realism.
    db.add_all(
        [
            Payment(order_id=o1.id, amount=o1.total_amount, method="mock", status="paid", provider_ref="MOCK-PAY-1001", paid_at=now - timedelta(days=19)),
            Payment(order_id=o2.id, amount=o2.total_amount, method="mock", status="paid", provider_ref="MOCK-PAY-1002", paid_at=now - timedelta(days=3)),
            Payment(order_id=o4.id, amount=o4.total_amount, method="mock", status="paid", provider_ref="MOCK-PAY-1004", paid_at=now - timedelta(days=2)),
            Payment(order_id=o5.id, amount=o5.total_amount, method="mock", status="paid", provider_ref="MOCK-PAY-1005", paid_at=now - timedelta(days=7)),
            Payment(order_id=o3.id, amount=o3.total_amount, method="mock", status="pending", provider_ref="MOCK-PAY-1003"),
        ]
    )
    db.add_all(
        [
            Transaction(order_id=o1.id, user_id=f1.id, txn_type="sale", amount=o1.subtotal, status="completed", reference="TXN-1001", description="Sale proceeds — HA-DEMO-1001"),
            Transaction(order_id=o1.id, user_id=f1.id, txn_type="fee", amount=round(o1.subtotal * 0.02, 2), status="completed", reference="FEE-1001", description="Platform fee 2% (demo)"),
            Transaction(order_id=o5.id, user_id=f3.id, txn_type="sale", amount=o5.subtotal, status="completed", reference="TXN-1005", description="Sale proceeds — HA-DEMO-1005"),
            Transaction(order_id=o2.id, user_id=f2.id, txn_type="sale", amount=o2.subtotal, status="pending", reference="TXN-1002", description="Sale proceeds — HA-DEMO-1002"),
        ]
    )
    db.add(Review(order_id=o1.id, reviewer_id=users["wholesaler"].id, reviewee_id=f1.id, rating=5, comment="Good moisture content and on-time dispatch."))
    db.add(Review(order_id=o1.id, reviewer_id=f1.id, reviewee_id=users["wholesaler"].id, rating=5, comment="Prompt payment and clear communication."))
    db.add(Review(order_id=o5.id, reviewer_id=f3.id, reviewee_id=users["wholesaler"].id, rating=4, comment="Pickup was slightly delayed but payment was prompt."))
    db.add(Dispute(order_id=o5.id, raised_by=users["wholesaler"].id, reason="Weight discrepancy", description="Demo dispute: 12 kg shortage reported at delivery.", status="open"))
    o5.status = "disputed"

    # Transport bookings
    db.add_all(
        [
            TransportBooking(
                provider_id=tp.id, vehicle_id=vehicles[0].id, order_id=o1.id,
                requester_id=users["wholesaler"].id, pickup_location="Thiruvaiyaru, Thanjavur",
                pickup_latitude=10.884, pickup_longitude=79.103, drop_location="Koyambedu, Chennai",
                drop_latitude=13.0694, drop_longitude=80.1944, distance_km=340,
                scheduled_date=today - timedelta(days=18), cargo_description="Paddy bags (50 kg x 20)",
                weight_kg=1000, estimated_cost=900, status="delivered", tracking_note="Delivered and unloaded.",
                is_demo=True,
            ),
            TransportBooking(
                provider_id=tp.id, vehicle_id=vehicles[1].id, order_id=o2.id,
                requester_id=users["processor"].id, pickup_location="Perambalur",
                pickup_latitude=11.234, pickup_longitude=78.881, drop_location="Coimbatore",
                drop_latitude=11.0168, drop_longitude=76.9558, distance_km=210,
                scheduled_date=today - timedelta(days=1), cargo_description="Dry red chilli bags",
                weight_kg=400, estimated_cost=700, status="in_transit", tracking_note="Vehicle departed pickup point; ETA tomorrow.",
                is_demo=True,
            ),
            TransportBooking(
                provider_id=tp.id, vehicle_id=vehicles[2].id, order_id=o4.id,
                requester_id=users["retailer"].id, pickup_location="Mettupalayam, Coimbatore",
                pickup_latitude=11.30, pickup_longitude=76.94, drop_location="Madurai",
                drop_latitude=9.9252, drop_longitude=78.1198, distance_km=215,
                scheduled_date=today + timedelta(days=1), cargo_description="Nendran banana crates",
                weight_kg=400, estimated_cost=1100, status="assigned", tracking_note="Driver assigned, pickup scheduled.",
                is_demo=True,
            ),
        ]
    )

    # Support tickets, notifications, settings, audit logs
    db.add_all(
        [
            SupportTicket(name="Murugan Selvam", email="farmer1@harvestai.demo", subject="Need help with listing images", message="How do I add more than one photo to my banana listing?", category="listings", priority="normal", status="open", user_id=f1.id),
            SupportTicket(name="Green Basket Retail", email="retailer@harvestai.demo", subject="Invoice copy for completed order", message="Please share a GST invoice for HA-DEMO-1001 for our records.", category="orders", priority="normal", status="in_progress", user_id=users["retailer"].id),
            SupportTicket(name="Visitor", email="visitor@example.com", subject="Partnership enquiry", message="We run a chain of restaurants in Chennai and would like to source vegetables directly.", category="partnership", priority="low", status="open"),
        ]
    )
    for u, title, msg, link in [
        (f1, "New purchase request", "Ravi Wholesale Traders requested 1000 kg of Fresh Ponni Paddy.", "/farmer"),
        (f1, "Order completed", "HA-DEMO-1001 was completed. Earnings updated.", "/farmer"),
        (f2, "Storage booking active", "Your tomato storage booking is active at Thanjavur Cold Chain Unit 1.", "/storage"),
        (users["wholesaler"], "Order dispatched", "HA-DEMO-1002 has been dispatched.", "/buyer"),
        (users["storage"], "New booking confirmed", "A storage booking was confirmed at Thanjavur Dry Warehouse.", "/storage/provider"),
        (users["transport"], "Delivery in transit", "Trip for HA-DEMO-1002 is in transit.", "/transport/provider"),
    ]:
        db.add(Notification(user_id=u.id, title=title, message=msg, link=link, notif_type="info"))
    db.add_all(
        [
            SystemSetting(key="platform_name", value="HarvestAI", description="Display name of the platform"),
            SystemSetting(key="platform_fee_percent", value="2", description="Demo order fee percentage"),
            SystemSetting(key="default_language", value="en", description="Default UI language (en/ta/hi/bn)"),
            SystemSetting(key="max_upload_mb", value=str(settings.MAX_UPLOAD_MB), description="Maximum upload size in MB"),
            SystemSetting(key="maintenance_mode", value="false", description="Disable non-admin mutations when true"),
            SystemSetting(key="price_source_notice", value="Demo price data is synthetic historical data, not live mandi quotes.", description="Shown with all price charts"),
        ]
    )
    db.add_all(
        [
            AuditLog(user_id=users["admin"].id, action="seed_demo_data", entity_type="system", detail="Seeded demo dataset", ip_address="127.0.0.1"),
            AuditLog(user_id=users["admin"].id, action="user_verified", entity_type="user", entity_id=str(f1.id), detail="Demo farmer verified", ip_address="127.0.0.1"),
        ]
    )
    db.commit()


def seed_roles(db: Session) -> None:
    existing = {r.name for r in db.query(Role).all()}
    for role in RoleName:
        if role.value not in existing:
            db.add(Role(name=role.value, label=ROLE_LABELS[role], description=f"{ROLE_LABELS[role]} role"))
    db.commit()


def seed_database(db: Session) -> None:
    seed_roles(db)
    if db.query(Crop).count() == 0:
        crops = _crops(db)
        db.commit()
    else:
        crops = {c.name: c for c in db.query(Crop).all()}

    if settings.DEMO_DATA and db.query(User).count() == 0:
        users = _base_users(db)
        db.commit()
        _price_history(db, crops)
        _demo_marketplace(db, users, crops)
    elif settings.DEMO_DATA and db.query(PriceRecord).count() == 0:
        _price_history(db, crops)


def reset_database(engine) -> None:
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
