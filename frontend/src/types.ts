/* Shared API types mirroring backend/app/schemas and route serializers. */

export type RoleName =
  | "farmer"
  | "buyer"
  | "wholesaler"
  | "retailer"
  | "processor"
  | "fpo_admin"
  | "storage_provider"
  | "transport_provider"
  | "admin";

export const BUYER_ROLES: RoleName[] = ["buyer", "wholesaler", "retailer", "processor"];
export const SELLER_ROLES: RoleName[] = ["farmer", "fpo_admin"];

export interface FarmerProfile {
  id: number;
  farm_name: string;
  village: string;
  district: string;
  state: string;
  latitude: number | null;
  longitude: number | null;
  land_size_acres: number | null;
  primary_crops: string;
  farming_type: string;
  bio: string;
  verification_status: string;
  verification_note: string;
  fpo_id: number | null;
}

export interface BuyerProfile {
  id: number;
  business_name: string;
  buyer_type: string;
  gst_number: string;
  address: string;
  city: string;
  district: string;
  state: string;
  latitude: number | null;
  longitude: number | null;
  preferred_crops: string;
  monthly_volume_kg: number;
  max_price_per_kg: number | null;
  delivery_preference: string;
  organization_id: number | null;
  verification_status: string;
  verification_note: string;
}

export interface User {
  id: number;
  email: string;
  phone: string;
  full_name: string;
  role: RoleName;
  role_label: string;
  is_active: boolean;
  is_verified: boolean;
  aadhaar_verified?: boolean;
  aadhaar_masked?: string;
  aadhaar_verified_at?: string | null;
  preferred_language: string;
  avatar_url: string;
  created_at: string | null;
  last_login_at: string | null;
  farmer_profile: FarmerProfile | null;
  buyer_profile: BuyerProfile | null;
}

export interface RegisterPayload {
  role: string;
  email: string;
  password: string;
  full_name: string;
  phone?: string;
  preferred_language?: string;
  farmer_profile?: Record<string, unknown>;
  buyer_profile?: Record<string, unknown>;
  organization?: Record<string, unknown>;
  storage_profile?: Record<string, unknown>;
  transport_profile?: Record<string, unknown>;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface DemoAccount {
  role: RoleName;
  role_label: string;
  email: string;
  password: string;
}

export interface Crop {
  id: number;
  name: string;
  local_names: Record<string, string>;
  category_id: number;
  category: string;
  unit: string;
  is_perishable: boolean;
  shelf_life_days: number;
  default_storage_type: string;
  description: string;
}

export interface Category {
  id: number;
  name: string;
  slug: string;
  description: string;
  icon: string;
  crop_count: number;
}

export interface ListingCrop {
  id: number;
  name: string;
  local_names: Record<string, string>;
  category: string;
  category_id: number;
  is_perishable: boolean;
  shelf_life_days: number;
}

export interface ListingFarmer {
  id: number;
  full_name: string;
  phone: string;
  is_verified: boolean;
  farm_name: string;
  village: string;
  district: string;
  state: string;
  rating: number | null;
}

export interface ProductImage {
  id: number;
  url: string;
  alt_text: string;
  is_primary: boolean;
}

export interface Listing {
  id: number;
  title: string;
  description: string;
  crop_id: number;
  crop: ListingCrop | null;
  farmer_id: number;
  quantity_available: number;
  quantity_reserved: number;
  quantity_remaining: number;
  unit: string;
  quality_grade: "A" | "B" | "C" | string;
  harvest_date: string | null;
  expected_price: number;
  min_order_quantity: number;
  village: string;
  district: string;
  state: string;
  latitude: number | null;
  longitude: number | null;
  is_organic: string;
  availability_status: "available" | "reserved" | "sold_out" | "archived" | string;
  is_surplus: boolean;
  primary_image_url: string;
  views_count: number;
  created_at: string | null;
  is_demo: boolean;
  images: ProductImage[];
  farmer?: ListingFarmer;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
}

export interface PurchaseRequest {
  id: number;
  listing_id: number;
  listing_title: string;
  crop: string;
  unit: string;
  buyer_id: number;
  buyer_name: string;
  farmer_id: number;
  farmer_name: string;
  requested_quantity: number;
  offered_price: number;
  message: string;
  needed_by: string | null;
  delivery_location: string;
  status: "pending" | "accepted" | "rejected" | "withdrawn" | string;
  response_note: string;
  order_id: number | null;
  created_at: string | null;
  is_demo: boolean;
}

export interface OrderItem {
  id: number;
  listing_id: number;
  crop_name: string;
  quantity: number;
  unit: string;
  unit_price: number;
  line_total: number;
}

export interface Payment {
  id: number;
  amount: number;
  method: string;
  status: string;
  provider_ref: string;
  paid_at: string | null;
  is_mock: boolean;
}

export interface Dispute {
  id: number;
  reason: string;
  description: string;
  status: string;
  resolution: string;
  created_at: string | null;
}

export interface OrderParty {
  id: number;
  full_name: string;
  phone: string;
}

export interface Order {
  id: number;
  order_number: string;
  buyer_id: number;
  farmer_id: number;
  buyer: OrderParty | null;
  farmer: OrderParty | null;
  status: "pending" | "accepted" | "confirmed" | "dispatched" | "delivered" | "completed" | "cancelled" | "disputed" | string;
  subtotal: number;
  transport_cost: number;
  total_amount: number;
  currency: string;
  delivery_address: string;
  expected_delivery_date: string | null;
  notes: string;
  payment_status: string;
  placed_at: string | null;
  accepted_at: string | null;
  confirmed_at: string | null;
  dispatched_at: string | null;
  delivered_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string;
  created_at: string | null;
  is_demo: boolean;
  items: OrderItem[];
  payments?: Payment[];
  disputes?: Dispute[];
}

export interface MatchRecommendation {
  buyer_id: number;
  business_name: string;
  contact_name: string;
  buyer_type: string;
  city: string;
  district: string;
  state: string;
  is_verified: boolean;
  score: number;
  distance_km: number | null;
  factors: Record<string, number>;
  reasons: string[];
  rank: number;
}

export interface MatchResponse {
  listing_id: number;
  crop: string;
  quantity_available: number;
  unit: string;
  weights: Record<string, number>;
  scale: string;
  method: string;
  candidates_considered: number;
  eligible_count: number;
  ineligible_count: number;
  excluded: { buyer_id: number; business_name: string; reason: string }[];
  recommendations: MatchRecommendation[];
  generated_at: string;
}

export interface SurplusAlert {
  id: number;
  farmer_id: number;
  listing_id: number | null;
  crop_id: number;
  crop: string;
  title: string;
  quantity: number;
  unit: string;
  original_price: number;
  discounted_price: number;
  discount_pct: number;
  urgency_date: string;
  days_left: number;
  urgency_score: number;
  pickup_location: string;
  district: string;
  state: string;
  latitude: number | null;
  longitude: number | null;
  condition_note: string;
  status: "active" | "claimed" | "expired" | "cancelled" | string;
  notified_count: number;
  created_at: string | null;
  is_demo: boolean;
  farmer: {
    id: number;
    full_name: string;
    phone: string;
    is_verified: boolean;
    farm_name: string;
    village: string;
  } | null;
}

export interface SurplusAnalytics {
  summary: {
    active_alerts: number;
    total_alerts: number;
    claimed_alerts: number;
    kg_at_risk: number;
    value_at_risk: number;
    full_value: number;
    potential_discount_loss: number;
    diverted_kg: number;
    diverted_value: number;
    high_risk_listings: number;
  };
  urgency_buckets: { critical_0_2_days: number; urgent_3_7_days: number; planned_8_plus_days: number };
  note: string;
}

export interface PricePoint {
  date: string;
  modal_price: number;
  min_price: number;
  max_price: number;
  arrivals_tonnes: number;
  market: string;
  source: string;
}

export interface MarketSummary {
  market: string;
  state: string;
  district: string;
  latest_price: number;
  min_price: number;
  max_price: number;
  average_price: number;
  latest_date: string;
  records: number;
  source: string;
  unit: string;
}

export interface ForecastResponse {
  available: boolean;
  crop_id: number;
  crop: string;
  unit: string;
  market: string;
  horizon_days: number;
  model: string;
  metrics: { mae: number; rmse: number; mape: number; sample_size: number };
  summary: string;
  direction: string;
  change_pct: number;
  suggested_range: { low: number; high: number };
  data_source: string;
  source_note: string;
  confidence_note: string;
  is_demo: boolean;
}

export interface MarketInfo {
  market: string;
  state: string;
  district: string;
  records: number;
  latest_date: string | null;
}

export interface ForecastPoint {
  date: string;
  value: number;
  lower: number;
  upper: number;
  kind: "historical" | "predicted" | string;
}

export interface ForecastMetrics {
  mae: number | null;
  rmse: number | null;
  mape: number | null;
  sample_size: number;
}

export interface PriceForecastResponse {
  available: boolean;
  reason?: string;
  crop_id: number;
  crop?: string;
  unit?: string;
  market?: string;
  horizon_days?: number;
  step_days?: number;
  model?: string;
  metrics?: ForecastMetrics;
  history?: ForecastPoint[];
  forecast?: ForecastPoint[];
  summary?: string;
  direction?: string;
  change_pct?: number;
  suggested_range?: { low: number; high: number };
  data_source?: string;
  source_note?: string;
  confidence_note?: string;
  generated_at?: string;
  is_demo?: boolean;
}

export interface ComparisonMarket {
  market: string;
  state: string;
  district: string;
  latest_price: number;
  min_price: number;
  max_price: number;
  average_price: number;
  latest_date: string;
  records: number;
  source: string;
  unit: string;
}

export interface PriceComparisonResponse {
  available: boolean;
  reason?: string;
  crop_id?: number;
  crop?: string;
  unit?: string;
  markets?: ComparisonMarket[];
  best_market?: ComparisonMarket | null;
  lowest_market?: ComparisonMarket | null;
  spread?: number;
  spread_pct?: number;
  data_source?: string;
  note?: string;
}

export interface SellingRecommendationResponse {
  available: boolean;
  reason?: string;
  crop_id?: number;
  crop?: string;
  unit?: string;
  anchor_price?: number;
  suggested_low?: number;
  suggested_high?: number;
  peer_average?: number | null;
  peer_listings?: number;
  best_market?: ComparisonMarket | null;
  forecast_direction?: string | null;
  metrics?: ForecastMetrics;
  reasons?: string[];
  data_source?: string;
  disclaimer?: string;
}

export interface AdminOverview {
  generated_at: string;
  demo_data_enabled: boolean;
  counts: {
    users: number;
    active_users: number;
    farmers: number;
    buyers: number;
    listings: number;
    active_listings: number;
    demo_listings: number;
    purchase_requests: number;
    pending_requests: number;
    orders: number;
    completed_orders: number;
    demo_orders: number;
    completed_order_value: number;
    price_records: number;
    synthetic_price_records: number;
    surplus_alerts: number;
    storage_facilities: number;
    transport_providers: number;
  };
  recent_listings: {
    id: number;
    title: string;
    crop: string;
    farmer: string;
    availability_status: string;
    quantity_remaining: number;
    unit: string;
    expected_price: number;
    is_demo: boolean;
    created_at: string | null;
  }[];
  recent_orders: {
    id: number;
    order_number: string;
    status: string;
    payment_status: string;
    total_amount: number;
    currency: string;
    buyer: string;
    farmer: string;
    is_demo: boolean;
    created_at: string | null;
  }[];
  recent_audit: {
    id: number;
    action: string;
    entity_type: string;
    entity_id: string;
    detail: string;
    actor: string;
    actor_role: string;
    created_at: string | null;
  }[];
}

export interface AssistantResponse {
  reply: string;
  intent: string;
  language: string;
  crop?: string | null;
  disclaimer?: string;
  engine?: string;
  suggested_actions?: { label: string; to: string }[];
  data?: Record<string, unknown>;
}
