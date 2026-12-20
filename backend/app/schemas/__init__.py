"""Pydantic request schemas and shared validation helpers."""
import re
from datetime import date
from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[a-zA-Z]{2,}$")


def valid_email(value: str) -> str:
    value = (value or "").strip().lower()
    if not EMAIL_RE.match(value):
        raise ValueError("Enter a valid email address")
    return value


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------------------------------------------------------------------------
# Auth & profiles
# ---------------------------------------------------------------------------
class FarmerProfileIn(BaseModel):
    farm_name: str = ""
    village: str = ""
    district: str = ""
    state: str = ""
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    land_size_acres: Optional[float] = Field(default=None, ge=0)
    primary_crops: str = ""
    farming_type: str = "conventional"
    bio: str = ""
    fpo_id: Optional[int] = None


class BuyerProfileIn(BaseModel):
    business_name: str = ""
    buyer_type: str = "wholesaler"
    gst_number: str = ""
    address: str = ""
    city: str = ""
    district: str = ""
    state: str = ""
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    preferred_crops: str = ""
    monthly_volume_kg: float = Field(default=0, ge=0)
    max_price_per_kg: Optional[float] = Field(default=None, ge=0)
    delivery_preference: str = "pickup"


class OrganizationIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    org_type: Literal["fpo", "cooperative", "company"] = "fpo"
    registration_number: str = ""
    state: str = ""
    district: str = ""
    contact_email: str = ""
    contact_phone: str = ""
    description: str = ""


class StorageProviderProfileIn(BaseModel):
    company_name: str = Field(min_length=2, max_length=200)
    contact_person: str = ""
    contact_phone: str = ""
    address: str = ""
    district: str = ""
    state: str = ""
    service_areas: List[str] = []


class TransportProviderProfileIn(BaseModel):
    company_name: str = Field(min_length=2, max_length=200)
    service_areas: List[str] = []
    base_rate_per_km: float = Field(default=18, gt=0)
    min_charge: float = Field(default=500, ge=0)


class RegisterRequest(BaseModel):
    role: str
    email: str
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(min_length=2, max_length=160)
    phone: str = ""
    preferred_language: Literal["en", "ta", "hi", "bn"] = "en"
    farmer_profile: Optional[FarmerProfileIn] = None
    buyer_profile: Optional[BuyerProfileIn] = None
    organization: Optional[OrganizationIn] = None
    storage_profile: Optional[StorageProviderProfileIn] = None
    transport_profile: Optional[TransportProviderProfileIn] = None

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        return valid_email(v)


class LoginRequest(BaseModel):
    email: str
    password: str


class PhoneOtpSendRequest(BaseModel):
    phone: str = Field(min_length=7, max_length=32)


class PhoneOtpVerifyRequest(BaseModel):
    phone: str = Field(min_length=7, max_length=32)
    otp: str = Field(min_length=4, max_length=12)
    full_name: str = ""
    role: str = "farmer"
    preferred_language: Literal["en", "ta", "hi"] = "en"


class GoogleAuthRequest(BaseModel):
    id_token: str = Field(min_length=10)
    role: Optional[str] = None
    preferred_language: Literal["en", "ta", "hi", "bn"] = "en"
    allow_signup: bool = True


class CognitoExchangeRequest(BaseModel):
    code: str = Field(min_length=4)
    redirect_uri: str = Field(min_length=4)
    role: str = "farmer"
    preferred_language: Literal["en", "ta", "hi"] = "en"


class FirebasePhoneAuthRequest(BaseModel):
    id_token: str = Field(min_length=10)
    full_name: str = ""
    role: str = "farmer"
    preferred_language: Literal["en", "ta", "hi"] = "en"


class FirebaseEmailAuthRequest(BaseModel):
    id_token: str = Field(min_length=10)
    full_name: str = ""
    role: Optional[str] = None
    preferred_language: Literal["en", "ta", "hi"] = "en"
    allow_signup: bool = True


class ForgotPasswordRequest(BaseModel):
    email: str


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str = Field(min_length=8, max_length=128)


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=128)


class UserUpdateRequest(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=160)
    phone: Optional[str] = None
    preferred_language: Optional[Literal["en", "ta", "hi", "bn"]] = None
    avatar_url: Optional[str] = None


class VerificationRequest(BaseModel):
    note: str = ""
    document_url: str = ""


class AdminUserUpdate(BaseModel):
    is_active: Optional[bool] = None
    is_verified: Optional[bool] = None
    role: Optional[str] = None


# ---------------------------------------------------------------------------
# Catalogue & listings
# ---------------------------------------------------------------------------
class CropCreate(BaseModel):
    name: str
    category_id: int
    unit: str = "kg"
    local_names: dict = {}
    is_perishable: bool = True
    shelf_life_days: int = Field(default=7, ge=1, le=365)
    default_storage_type: str = "cold"
    description: str = ""


class ListingCreate(BaseModel):
    crop_id: int
    title: str = Field(min_length=3, max_length=200)
    description: str = ""
    quantity_available: float = Field(gt=0)
    unit: str = "kg"
    quality_grade: Literal["A", "B", "C"] = "A"
    harvest_date: Optional[date] = None
    expected_price: float = Field(gt=0)
    min_order_quantity: float = Field(default=1, gt=0)
    village: str = ""
    district: str = ""
    state: str = ""
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    is_organic: Literal["yes", "no"] = "no"
    primary_image_url: str = ""
    is_surplus: bool = False


class ListingUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    quantity_available: Optional[float] = Field(default=None, gt=0)
    quality_grade: Optional[Literal["A", "B", "C"]] = None
    harvest_date: Optional[date] = None
    expected_price: Optional[float] = Field(default=None, gt=0)
    min_order_quantity: Optional[float] = Field(default=None, gt=0)
    availability_status: Optional[Literal["available", "reserved", "sold_out", "archived"]] = None
    is_surplus: Optional[bool] = None
    primary_image_url: Optional[str] = None
    village: Optional[str] = None
    district: Optional[str] = None
    state: Optional[str] = None

    @model_validator(mode="after")
    def _at_least_one(self):
        if not self.model_fields_set:
            raise ValueError("Provide at least one field to update")
        return self


class ImageCreate(BaseModel):
    url: str
    alt_text: str = ""
    is_primary: bool = False


class StockUpdate(BaseModel):
    quantity_available: float = Field(ge=0)
    availability_status: Optional[Literal["available", "reserved", "sold_out", "archived"]] = None


# ---------------------------------------------------------------------------
# Marketplace transactions
# ---------------------------------------------------------------------------
class PurchaseRequestCreate(BaseModel):
    listing_id: int
    requested_quantity: float = Field(gt=0)
    offered_price: float = Field(gt=0)
    message: str = ""
    needed_by: Optional[date] = None
    delivery_location: str = ""


class PurchaseRequestAction(BaseModel):
    action: Literal["accept", "reject", "withdraw"]
    note: str = ""


class OrderItemIn(BaseModel):
    listing_id: int
    quantity: float = Field(gt=0)
    unit_price: Optional[float] = Field(default=None, gt=0)


class OrderCreate(BaseModel):
    items: List[OrderItemIn] = Field(min_length=1)
    purchase_request_id: Optional[int] = None
    delivery_address: str = ""
    delivery_latitude: Optional[float] = None
    delivery_longitude: Optional[float] = None
    expected_delivery_date: Optional[date] = None
    notes: str = ""
    transport_cost: float = Field(default=0, ge=0)


class OrderStatusUpdate(BaseModel):
    status: Literal[
        "accepted", "confirmed", "dispatched", "delivered", "completed", "cancelled"
    ]
    note: str = ""


class CancelRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


class DisputeCreate(BaseModel):
    reason: str = Field(min_length=3, max_length=200)
    description: str = ""


class PaymentCreate(BaseModel):
    method: Literal["mock", "upi", "bank", "card"] = "mock"
    amount: Optional[float] = Field(default=None, gt=0)


class ReviewCreate(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: str = ""


# ---------------------------------------------------------------------------
# AI
# ---------------------------------------------------------------------------
class AssistantRequest(BaseModel):
    message: str = Field(min_length=1, max_length=1000)
    language: Literal["en", "ta", "hi", "bn"] = "en"
    context: dict = {}


class CropRecommendationRequest(BaseModel):
    soil_type: str = "Red Loam"
    season: str = "Kharif"
    temperature_c: float = 28.0
    rainfall_mm: float = 750.0
    location: str = "Tamil Nadu"


class SpoilageRiskRequest(BaseModel):
    crop_name: str = "Tomato"
    storage_temp_c: float = 24.0
    humidity_pct: float = 72.0
    days_since_harvest: int = 2
    packaging_type: str = "Plastic Crate"


class ProfitCalculatorRequest(BaseModel):
    crop_name: str = "Tomato"
    quantity_kg: float = Field(default=1000.0, gt=0)
    distance_km: float = Field(default=80.0, ge=0)
    transport_rate_per_km: float = Field(default=18.0, ge=0)
    storage_days: int = Field(default=3, ge=0)
    storage_rate_per_tonne_day: float = Field(default=150.0, ge=0)


class NPKAdvisorRequest(BaseModel):
    nitrogen: float = Field(default=75.0, ge=0)
    phosphorus: float = Field(default=35.0, ge=0)
    potassium: float = Field(default=45.0, ge=0)
    ph: float = Field(default=6.5, ge=0, le=14)
    rainfall_mm: float = Field(default=700.0, ge=0)


class ForecastRequest(BaseModel):
    crop_id: int
    market_name: str = ""
    horizon_days: int = Field(default=14, ge=1, le=90)


# ---------------------------------------------------------------------------
# Surplus
# ---------------------------------------------------------------------------
class SurplusCreate(BaseModel):
    listing_id: Optional[int] = None
    crop_id: int
    title: str = Field(min_length=3, max_length=200)
    quantity: float = Field(gt=0)
    unit: str = "kg"
    original_price: float = Field(gt=0)
    discounted_price: float = Field(gt=0)
    urgency_date: date
    pickup_location: str = ""
    district: str = ""
    state: str = ""
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    condition_note: str = ""

    @model_validator(mode="after")
    def _discount(self):
        if self.discounted_price > self.original_price:
            raise ValueError("Discounted price cannot exceed the original price")
        return self


class SurplusUpdate(BaseModel):
    quantity: Optional[float] = Field(default=None, gt=0)
    discounted_price: Optional[float] = Field(default=None, gt=0)
    urgency_date: Optional[date] = None
    condition_note: Optional[str] = None
    status: Optional[Literal["active", "claimed", "expired", "cancelled"]] = None


# ---------------------------------------------------------------------------
# Storage
# ---------------------------------------------------------------------------
class StorageFacilityCreate(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    facility_type: Literal["cold", "dry", "controlled_atmosphere"] = "cold"
    address: str = ""
    district: str = ""
    state: str = ""
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    total_capacity_tonnes: float = Field(gt=0)
    available_capacity_tonnes: Optional[float] = Field(default=None, ge=0)
    price_per_tonne_month: float = Field(gt=0)
    suitable_crops: List[str] = []
    temperature_range: str = ""
    humidity_range: str = ""
    contact_phone: str = ""

    @field_validator("suitable_crops")
    @classmethod
    def _clean_crops(cls, value: List[str]) -> List[str]:
        cleaned = []
        seen = set()
        for item in value:
            name = (item or "").strip()
            if name and name.lower() not in seen:
                seen.add(name.lower())
                cleaned.append(name)
        return cleaned

    @model_validator(mode="after")
    def _capacity(self):
        if self.available_capacity_tonnes is None:
            self.available_capacity_tonnes = self.total_capacity_tonnes
        if self.available_capacity_tonnes > self.total_capacity_tonnes:
            raise ValueError("Available capacity cannot exceed total capacity")
        return self


class StorageFacilityUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=200)
    facility_type: Optional[Literal["cold", "dry", "controlled_atmosphere"]] = None
    address: Optional[str] = None
    district: Optional[str] = None
    state: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    total_capacity_tonnes: Optional[float] = Field(default=None, gt=0)
    available_capacity_tonnes: Optional[float] = Field(default=None, ge=0)
    price_per_tonne_month: Optional[float] = Field(default=None, gt=0)
    suitable_crops: Optional[List[str]] = None
    temperature_range: Optional[str] = None
    humidity_range: Optional[str] = None
    contact_phone: Optional[str] = None

    @field_validator("suitable_crops")
    @classmethod
    def _clean_crops(cls, value: Optional[List[str]]) -> Optional[List[str]]:
        if value is None:
            return None
        cleaned = []
        seen = set()
        for item in value:
            name = (item or "").strip()
            if name and name.lower() not in seen:
                seen.add(name.lower())
                cleaned.append(name)
        return cleaned

    @model_validator(mode="after")
    def _capacity(self):
        if (
            self.total_capacity_tonnes is not None
            and self.available_capacity_tonnes is not None
            and self.available_capacity_tonnes > self.total_capacity_tonnes
        ):
            raise ValueError("Available capacity cannot exceed total capacity")
        return self


class AdminStorageFacilityUpdate(StorageFacilityUpdate):
    # Activation and verification are administrator decisions; providers
    # cannot change them through their own facility PATCH endpoint.
    is_active: Optional[bool] = None
    is_verified: Optional[bool] = None


class StorageProviderProfileUpdate(BaseModel):
    company_name: Optional[str] = Field(default=None, min_length=2, max_length=200)
    contact_person: Optional[str] = None
    contact_phone: Optional[str] = None
    address: Optional[str] = None
    district: Optional[str] = None
    state: Optional[str] = None
    service_areas: Optional[List[str]] = None


class StorageQuoteRequest(BaseModel):
    facility_id: int
    crop_id: int
    quantity_tonnes: float = Field(gt=0)
    start_date: date
    end_date: date

    @model_validator(mode="after")
    def _dates(self):
        if self.end_date <= self.start_date:
            raise ValueError("End date must be after start date")
        return self


class StorageBookingAction(BaseModel):
    action: Literal["confirm", "reject", "check_in", "complete", "cancel"]
    note: str = Field(default="", max_length=1000)


class StorageBookingCreate(BaseModel):
    facility_id: int
    crop_id: int
    quantity_tonnes: float = Field(gt=0)
    start_date: date
    end_date: date
    notes: str = ""

    @model_validator(mode="after")
    def _dates(self):
        if self.end_date <= self.start_date:
            raise ValueError("End date must be after start date")
        return self


class BookingStatusUpdate(BaseModel):
    status: Literal["confirmed", "active", "completed", "cancelled"]
    note: str = ""


class InventoryCreate(BaseModel):
    facility_id: int
    crop_id: int
    quantity_tonnes: float = Field(gt=0)
    stored_from: Optional[date] = None
    stored_until: Optional[date] = None
    condition: str = "good"


# ---------------------------------------------------------------------------
# Transport
# ---------------------------------------------------------------------------
class TransportProviderCreate(BaseModel):
    company_name: str = Field(min_length=2, max_length=200)
    service_areas: List[str] = []
    base_rate_per_km: float = Field(default=18, gt=0)
    min_charge: float = Field(default=500, ge=0)


class VehicleCreate(BaseModel):
    registration_number: str = Field(min_length=4, max_length=40)
    vehicle_type: Literal["truck", "mini_truck", "tempo", "refrigerated_van", "pickup"] = "truck"
    capacity_kg: float = Field(gt=0)
    refrigerated: bool = False
    driver_name: str = ""
    driver_phone: str = ""
    supported_produce_types: List[str] = []

    @field_validator("supported_produce_types")
    @classmethod
    def _clean_types(cls, value: List[str]) -> List[str]:
        cleaned, seen = [], set()
        for item in value:
            name = (item or "").strip()
            if name and name.lower() not in seen:
                seen.add(name.lower())
                cleaned.append(name)
        return cleaned


class VehicleUpdate(BaseModel):
    is_available: Optional[bool] = None
    driver_name: Optional[str] = None
    driver_phone: Optional[str] = None
    capacity_kg: Optional[float] = Field(default=None, gt=0)
    vehicle_type: Optional[Literal["truck", "mini_truck", "tempo", "refrigerated_van", "pickup"]] = None
    refrigerated: Optional[bool] = None
    supported_produce_types: Optional[List[str]] = None


class TransportProviderProfileUpdate(BaseModel):
    company_name: Optional[str] = Field(default=None, min_length=2, max_length=200)
    service_areas: Optional[List[str]] = None
    base_rate_per_km: Optional[float] = Field(default=None, gt=0)
    min_charge: Optional[float] = Field(default=None, ge=0)


class TransportBookingCreate(BaseModel):
    provider_id: int
    vehicle_id: Optional[int] = None
    order_id: Optional[int] = None
    pickup_location: str = Field(min_length=2, max_length=300)
    pickup_latitude: Optional[float] = None
    pickup_longitude: Optional[float] = None
    drop_location: str = Field(min_length=2, max_length=300)
    drop_latitude: Optional[float] = None
    drop_longitude: Optional[float] = None
    distance_km: float = Field(default=0, ge=0)
    scheduled_date: Optional[date] = None
    cargo_description: str = ""
    weight_kg: float = Field(gt=0)


class TransportBookingAction(BaseModel):
    action: Literal[
        "accept", "reject", "assign_vehicle", "pick_up", "start_transit", "deliver", "cancel"
    ]
    vehicle_id: Optional[int] = None
    note: str = Field(default="", max_length=1000)


class AdminProviderUpdate(BaseModel):
    is_active: Optional[bool] = None
    is_verified: Optional[bool] = None


class TransportStatusUpdate(BaseModel):
    status: Literal["assigned", "in_transit", "delivered", "cancelled"]
    tracking_note: str = ""


class EstimateRequest(BaseModel):
    distance_km: float = Field(default=0, ge=0)
    weight_kg: float = Field(default=0, ge=0)
    provider_id: Optional[int] = None
    pickup_latitude: Optional[float] = None
    pickup_longitude: Optional[float] = None
    drop_latitude: Optional[float] = None
    drop_longitude: Optional[float] = None


# ---------------------------------------------------------------------------
# Administration
# ---------------------------------------------------------------------------
class SupportTicketCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    email: str
    subject: str = Field(min_length=3, max_length=200)
    message: str = Field(min_length=10, max_length=5000)
    category: str = "general"

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        return valid_email(v)


class TicketUpdate(BaseModel):
    status: Literal["open", "in_progress", "resolved", "closed"]
    response: str = ""


class OrgCreate(OrganizationIn):
    owner_id: Optional[int] = None


class OrgUpdate(BaseModel):
    name: Optional[str] = None
    state: Optional[str] = None
    district: Optional[str] = None
    is_verified: Optional[bool] = None
    plan: Optional[str] = None


class MemberAdd(BaseModel):
    farmer_id: int
    role_in_fpo: str = "member"


class SettingUpdate(BaseModel):
    value: str
    description: Optional[str] = None
