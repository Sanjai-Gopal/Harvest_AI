# API Contract — HarvestAI

Base URL (local): `http://127.0.0.1:8000`. All routes below are prefixed with `/api` (configurable via `API_PREFIX`). The frontend calls relative `/api/...` through the Vite dev proxy (`frontend/vite.config.ts`).

Pydantic request schemas live in `backend/app/schemas/__init__.py`; route handlers/serializers in `backend/app/api/routes/*.py` and `backend/app/core/services.py`; TypeScript response types in `frontend/src/types.ts`.

---

## 1. Conventions

### Authentication
- Protected endpoints expect `Authorization: Bearer <access_token>` (JWT HS256, `sub` = user id, expiry `ACCESS_TOKEN_EXPIRE_MINUTES`, default 1440 minutes).
- `401` for missing/invalid/expired tokens; `403` for authenticated-but-forbidden role/ownership or deactivated accounts.
- Tokens are returned by `POST /api/auth/register` and `POST /api/auth/login`; the frontend stores them in `localStorage` (`harvestai_token`).

### Content types and formats
- JSON request/response bodies (`Content-Type: application/json`), except image upload (`multipart/form-data`, field `file`).
- Dates: `YYYY-MM-DD`; timestamps: ISO-8601 UTC strings. Amounts are numeric INR values (₹) as floats; `currency` is `"INR"`.
- IDs are integers; `is_demo` flags demo rows where serialized.

### Error shape
```json
{ "detail": "Human-readable message" }
```
Validation errors return `422` with FastAPI's `detail` array of `{loc, msg, type}` objects. The frontend `api.ts` flattens these into one message.

| Status | Meaning |
| --- | --- |
| 200 / 201 | Success / resource created |
| 400 | Business-rule or validation failure (invalid transition, bad stock, invalid reset token, etc.) |
| 401 | Missing/invalid token or bad login credentials |
| 403 | Wrong role, not owner/party to resource, deactivated account |
| 404 | Resource not found |
| 409 | Conflict (duplicate email, duplicate crop name, duplicate review) |
| 413 | Upload exceeds `MAX_UPLOAD_MB` |
| 429 | Rate limit exceeded; includes `Retry-After` seconds |
| 422 | Request schema validation failure |

### Pagination
List endpoints returning collections wrapped with:
```json
{ "items": [], "total": 0, "page": 1, "page_size": 20, "pages": 0 }
```
`page >= 1`; `page_size` bounds vary by endpoint (typically 1–100; listings search default 12, requests/orders default 20, `/listings/mine` default 50).

### Role groups
- `SELLER_ROLES`: `farmer`, `fpo_admin`
- `BUYER_ROLES`: `buyer`, `wholesaler`, `retailer`, `processor`
- `admin` is seeded only; self-registration as `admin` is rejected (`400`).
- Self-registerable roles: `farmer`, `buyer`, `wholesaler`, `retailer`, `processor`, `fpo_admin`, `storage_provider`, `transport_provider`.

---

## 2. System

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/` | Public | `{message, docs, health}` |
| GET | `/api/health` | Public | `{status:"ok"|"degraded", database:"ok"|"error:…", environment, demo_data}` |

Static uploads are served at `/uploads/<filename>`.

---

## 3. Authentication & profiles (`/api/auth`)

| Method | Path | Auth | Request | Response / notes |
| --- | --- | --- | --- | --- |
| POST | `/auth/register` | Public | `RegisterRequest` | `201` `{access_token, token_type:"bearer", user}`. Creates role-specific profile rows; `fpo_admin` with `organization` creates an `Organization`. Rejects duplicate email (`409`), non-self-registerable role (`400`). |
| POST | `/auth/login` | Public | `{email, password}` | `{access_token, token_type, user}`; `401` invalid credentials; `403` deactivated; updates `last_login_at`, writes audit log |
| GET | `/auth/me` | Bearer | — | `User` object (with `role`, `role_label`, `farmer_profile` or `buyer_profile`) |
| PATCH | `/auth/me` | Bearer | `UserUpdateRequest` (`full_name?`, `phone?`, `preferred_language?` en/ta/hi/bn, `avatar_url?`) | Updated `User` |
| POST | `/auth/change-password` | Bearer | `{current_password, new_password}` (min 8) | `{message}`; `400` if current password wrong |
| POST | `/auth/forgot-password` | Public | `{email}` | Always returns a generic message. If account exists and is active, creates a 30-minute single-use reset token; only when `DEBUG=true` **and** `ENVIRONMENT != "production"`, the response also includes `dev_reset_token` and `dev_note` because no email provider is configured; production never exposes it |
| POST | `/auth/reset-password` | Public | `{token, new_password}` (min 8) | `{message}`; `400` invalid/expired/used token |
| POST | `/auth/verify-profile` | Bearer | `{note?, document_url?}` | Sets farmer/buyer verification status to `pending` with submitted note/document; returns `{message}` |
| GET | `/auth/demo-accounts` | Public | — | List of `{role, role_label, email, password}` for seeded demo accounts (empty/none if seeding disabled) |

`RegisterRequest`: `{role, email, password (8–128), full_name (2–160), phone?, preferred_language? ("en"|"ta"|"hi"|"bn"), farmer_profile?, buyer_profile?, organization?, storage_profile?, transport_profile?}`. `storage_profile` accepts company/contact/address/district/state/service_areas; `transport_profile` accepts company_name/service_areas/base_rate_per_km/min_charge.
`FarmerProfileIn`: `farm_name, village, district, state, latitude?, longitude?, land_size_acres?, primary_crops, farming_type, bio, fpo_id?`.
`BuyerProfileIn`: `business_name, buyer_type, gst_number, address, city, district, state, latitude?, longitude?, preferred_crops, monthly_volume_kg, max_price_per_kg?, delivery_preference`.
`OrganizationIn`: `name (2–200), org_type ("fpo"|"cooperative"|"company"), registration_number, state, district, contact_email, contact_phone, description`.

`User`: `{id, email, phone, full_name, role, role_label, is_active, is_verified, preferred_language, avatar_url, created_at, last_login_at, farmer_profile|null, buyer_profile|null}`. `password_hash` is never serialized.

---

## 4. Catalog (`/api/catalog`)

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/catalog/categories` | Public | Crop categories with crop counts |
| GET | `/catalog/crops?category_id=&q=` | Public | Crop list (includes optional `category`, `local_names` EN/TA/HI, `unit`, `shelf_life_days`, `is_perishable`) |
| POST | `/catalog/crops` | Bearer admin | `201`; `CropCreate {name, category_id, unit="kg", local_names, is_perishable, shelf_life_days (1–365), default_storage_type, description}`; `409` duplicate name, `404` unknown category |

---

## 5. Listings (`/api/listings`)

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/listings` | Public (optional Bearer) | Paginated search over available (non-archived) listings. Query: `q, crop_id, category_id, state, district, min_price, max_price, grade (A/B/C), organic, surplus, farmer_id, status ("available"|"reserved"|"sold_out"|"archived" default available), sort, page, page_size (≤100, default 12)`. Returns paginated `Listing` objects. `farmer.phone` is returned only when a valid Bearer token is supplied (`""` for anonymous callers) |
| GET | `/listings/mine?status=&page=&page_size=` | `SELLER_ROLES` | Paginated listings owned by caller (all statuses unless filtered) |
| GET | `/listings/{listing_id}` | Public (optional Bearer) | `Listing` detail with `images`; `farmer.phone` gated on authenticated viewer |
| POST | `/listings` | `SELLER_ROLES` | `201` `ListingCreate {crop_id, title (3–200), description, quantity_available>0, unit, quality_grade (A/B/C), harvest_date?, expected_price>0, min_order_quantity>0, village, district, state, latitude?, longitude?, is_organic ("yes"|"no"), primary_image_url, is_surplus}`. Validates crop exists (`404`), min order ≤ available, harvest date not in future. Writes listing + audit |
| PATCH | `/listings/{listing_id}` | Owner or admin | `ListingUpdate` (at least one field): `title, description, quantity_available, quality_grade, harvest_date, expected_price, min_order_quantity, availability_status, is_surplus, primary_image_url, village, district, state`. Owner-only (`403`); respects reserved stock |
| DELETE | `/listings/{listing_id}` | Owner or admin | Archives listing (`availability_status="archived"`) and cancels active linked surplus alerts; returns `{message}` |
| PATCH | `/listings/{listing_id}/stock` | Owner or admin | `StockUpdate {quantity_available ≥ 0, availability_status?}`; rejects stock below reserved quantity (`400`); auto-sets `sold_out`/`available` when status omitted and appropriate |
| POST | `/listings/{listing_id}/images` | Owner or admin | `201` multipart `file`; owner/admin only; JPEG/PNG/WebP declared MIME **and magic-byte signature must match**; size ≤ `MAX_UPLOAD_MB` (`413`); empty rejected. Random server-generated safe filename under `UPLOAD_DIR`, returned as `ProductImage` |
| POST | `/listings/{listing_id}/images/link` | Owner or admin | `201` `ImageCreate {url, alt_text, is_primary}`; URL must start with `http(s)://` or `/uploads/` |
| GET | `/listings/{listing_id}/buyer-matches?persist=&limit=` | `SELLER_ROLES`/admin, owner or admin | Explainable ranking — see §9. `limit` 1–25 (default 10); `persist=true` saves snapshot rows + audit log |

`Listing` fields: `{id, title, description, crop_id, crop, farmer_id, quantity_available, quantity_reserved, quantity_remaining, unit, quality_grade, harvest_date, expected_price, min_order_quantity, village, district, state, latitude, longitude, is_organic, availability_status, is_surplus, primary_image_url, views_count, created_at, is_demo, images[], farmer?}`.

---

## 6. Purchase requests & orders (`/api`)

### Purchase requests

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| POST | `/purchase-requests` | `BUYER_ROLES` | `201` `PurchaseRequestCreate {listing_id, requested_quantity>0, offered_price>0, message, needed_by?, delivery_location}`. Rejects own listing, non-available listing, quantity < `min_order_quantity` or > `quantity_remaining` (`400`). Notifies farmer, audits |
| GET | `/purchase-requests?status=&page=&page_size=` | Bearer | Scoped by role: admin all; buyer roles own sent requests (`buyer_id`); seller roles received requests (`farmer_id`); other roles `403`. Paginated `PurchaseRequest` |
| PATCH | `/purchase-requests/{request_id}` | Buyer / farmer / admin | `PurchaseRequestAction {action: "accept"|"reject"|"withdraw", note}`. `withdraw` buyer-only (admin allowed) on `pending`; `accept`/`reject` farmer-only (admin allowed) on `pending`. Notifies counterparty, audits |

`PurchaseRequest` fields: `{id, listing_id, listing_title, crop, unit, buyer_id, buyer_name, farmer_id, farmer_name, requested_quantity, offered_price, message, needed_by, delivery_location, status ("pending"|"accepted"|"rejected"|"withdrawn"), response_note, order_id, created_at, is_demo}`.

### Orders

Order statuses: `pending → accepted → confirmed → dispatched → delivered → completed`, plus `cancelled`, `disputed`. Allowed actors for `POST /orders/{id}/status`:
- `accepted`: farmer; `confirmed`: buyer; `dispatched`: farmer; `delivered`: farmer or buyer; `completed`: farmer or buyer and requires `payment_status == "paid"`.
- Completion decrements listing `quantity_available`, releases reservation, marks listing `sold_out` when empty, creates `Transaction` rows; cancellation from `pending`/`accepted`/`confirmed` releases reserved stock (farmer can cancel only pending; buyer/admin can cancel pending/accepted/confirmed; invalid statuses return `400`).

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| POST | `/orders` | `BUYER_ROLES` | `201` `OrderCreate {items: [{listing_id, quantity>0, unit_price?}] (min 1), purchase_request_id?, delivery_address, delivery_latitude?, delivery_longitude?, expected_delivery_date?, notes, transport_cost ≥ 0}`. Validates duplicate listings, availability, min order, remaining stock, single farmer per order; if `purchase_request_id` given it must belong to buyer, be accepted, match the listing/farmer. Reserves stock inside a transaction. Generates `order_number` (`HA-YYYYMMDD-XXXX`). Notifies farmer, audits |
| GET | `/orders?status=&q=&page=&page_size=` | Bearer | Admin all; buyer roles own orders; seller roles their orders; other roles `403`. Paginated `Order` summary with `items` |
| GET | `/orders/{order_id}` | Party (buyer/farmer) or admin | Full `Order` incl. items, payments, disputes |
| GET | `/orders/{order_id}/tracking` | Party or admin | Order status timestamps + linked transport booking rows if any exist in DB (no booking API yet) |
| POST | `/orders/{order_id}/status` | Party (role-checked per transition) | `OrderStatusUpdate {status: "accepted"|"confirmed"|"dispatched"|"delivered"|"completed"|"cancelled" (cancelled rejected here — use /cancel), note}`; `400` on invalid transition/payment prerequisite; notifies other party, audits |
| POST | `/orders/{order_id}/cancel` | Party / admin | `CancelRequest {reason (3–500)}`; releases reservations on allowed statuses; notifies party, audits |
| POST | `/orders/{order_id}/pay` | Buyer or admin | `PaymentCreate {method: "mock"|"upi"|"bank"|"card", amount?}`; order must not be cancelled/completed/disputed; amount must equal `total_amount` (tolerance 0.01). **Always a mock payment** (`provider_ref` `MOCK-…`, `is_mock=true`, no real gateway); response includes `payment` object with note |
| POST | `/orders/{order_id}/dispute` | Order party | `201` `DisputeCreate {reason (3–200), description}`; not allowed for admins, cancelled/completed orders, or when an open dispute exists; notifies admins |
| POST | `/orders/{order_id}/review` | Order party | `201` `ReviewCreate {rating 1–5, comment}`; allowed after `delivered`/`completed`; not for admins; one review per reviewer per order (`409`) |

`Order` fields: `{id, order_number, buyer_id, farmer_id, buyer:{id, full_name, phone}|null, farmer:{...}|null, status, subtotal, transport_cost, total_amount, currency, delivery_address, expected_delivery_date, notes, payment_status ("unpaid"|"paid"), placed_at, accepted_at, confirmed_at, dispatched_at, delivered_at, completed_at, cancelled_at, cancellation_reason, created_at, is_demo, items[], payments?, disputes?}`.
`OrderItem`: `{id, listing_id, crop_name, quantity, unit, unit_price, line_total}`.

---

## 7. Surplus (`/api/surplus`)

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/surplus?crop_id=&district=&state=&status=&near_lat=&near_lng=&radius_km=&sort=&page=&page_size=` | Public | Expires overdue active alerts, then paginated alerts (default active board; `status=all` etc. as supported); optional proximity filter when coordinates+radius supplied |
| GET | `/surplus/mine?status=&page=&page_size=` | Bearer seller roles | Caller's own alerts (non-seller roles `403`) |
| GET | `/surplus/analytics` | Public | DB-derived `{summary:{active_alerts,total_alerts,claimed_alerts,kg_at_risk,value_at_risk,full_value,potential_discount_loss,diverted_kg,diverted_value,high_risk_listings}, urgency_buckets:{critical_0_2_days,urgent_3_7_days,planned_8_plus_days}, by_crop, by_district, monthly_trend, high_risk_listings, note}` |
| POST | `/surplus` | `SELLER_ROLES` | `201` `SurplusCreate {listing_id?, crop_id, title (3–200), quantity>0, unit, original_price>0, discounted_price>0 (≤ original), urgency_date (not past), pickup_location, district, state, latitude?, longitude?, condition_note}`. If linked to a listing it must be the caller's own and `quantity` ≤ listing remaining stock. Notifies matching buyers, audits |
| GET | `/surplus/{alert_id}` | Public | Single serialized alert (expires if overdue) |
| PATCH | `/surplus/{alert_id}` | Owner | `SurplusUpdate {quantity?, discounted_price?, urgency_date?, condition_note?, status?}`; discounted price ≤ original |
| POST | `/surplus/{alert_id}/claim` | `BUYER_ROLES` | Marks active alert `claimed`; cannot claim own alert; notifies farmer with buyer contact; audits |
| POST | `/surplus/{alert_id}/cancel` | Owner | Cancels active alert; audits |

`SurplusAlert` fields: `{id, farmer_id, listing_id, crop_id, crop, title, quantity, unit, original_price, discounted_price, discount_pct, urgency_date, days_left, urgency_score, pickup_location, district, state, latitude, longitude, condition_note, status, notified_count, created_at, is_demo, farmer}`.

---

## 8. Price intelligence & assistant (`/api/ai`)

All GET endpoints in this group are public unless noted. All price responses carry `data_source`, `source_note`/`note`, `is_demo` and disclaimers; seeded data is synthetic (`synthetic_demo`).

| Method | Path | Auth | Query / body | Notes |
| --- | --- | --- | --- | --- |
| GET | `/ai/markets` | Public | — | Seeded markets with record counts and latest date |
| GET | `/ai/price-sources` | Public | — | Grouped sources/dates/counts plus notice: synthetic demo data, no live Agmarknet/eNAM ingestion |
| GET | `/ai/price-history` | Public | `crop_id*`, `market`, `days (7–1825, default 365)` | Historical + labels + summary stats for chart |
| GET | `/ai/price-forecast` | Public (optional Bearer) | `crop_id*`, `market`, `horizon_days (1–90, default 14)`, `persist` | `{available, …, model:"ridge_seasonal_v1", metrics{mae,rmse,mape,sample_size}, history[], forecast[] (kind historical/predicted, lower/upper), summary, direction, change_pct, suggested_range, data_source, source_note, confidence_note, is_demo}`; `persist=true` with Bearer writes `ForecastResult` + audit |
| GET | `/ai/demand-forecast` | Public (optional Bearer) | `crop_id*`, `market`, `horizon_days (7–90, default 30)`, `persist` | Arrivals-based demand-proxy forecast with metrics, interval, `confidence_note`; API only (no dedicated UI) |
| GET | `/ai/price-comparison` | Public | `crop_id*`, `days (1–365, default 30)` | Latest price/average per market, `best_market`, `lowest_market`, spread |
| GET | `/ai/selling-recommendations` | Public | `crop_id*`, `quantity ≥ 0`, `district` | `{available, anchor_price, suggested_low, suggested_high, peer_average, best_market, forecast_direction, reasons[], disclaimer, data_source}` |
| GET | `/ai/buyer-matches` | `SELLER_ROLES`/admin, owner/admin | `listing_id*`, `persist`, `limit (1–25, default 10)` | Same ranking payload as `/listings/{id}/buyer-matches` |
| GET | `/ai/buyer-recommendations` | `SELLER_ROLES`/admin | — | Latest persisted recommendation snapshots for caller's listings |
| GET | `/ai/forecast-history` | Public | `crop_id`, `forecast_type`, `limit (1–100, default 20)` | Persisted forecast runs |
| POST | `/ai/assistant` | Public (optional Bearer) | `AssistantRequest {message (1–1000), language ("en"|"ta"|"hi"|"bn", default "en"), context {}}` | `{reply, intent, language, crop?, disclaimer, engine, suggested_actions?, data?}`. Deterministic, DB-grounded; optional HF polishing only when env credentials configured (engine reflects actual path) |

---

## 9. Explainable buyer matching response shape

`GET /api/listings/{id}/buyer-matches` (and `/api/ai/buyer-matches`):

```json
{
  "listing_id": 3,
  "crop": "Banana",
  "quantity_available": 1200,
  "unit": "kg",
  "weights": {
    "crop_match": 20, "quantity_fit": 15, "proximity": 15, "price_fit": 15,
    "quality_fit": 10, "delivery_fit": 5, "urgency_fit": 10, "buyer_trust": 10
  },
  "scale": "0–100 weighted score …",
  "method": "…",
  "candidates_considered": 4,
  "eligible_count": 2,
  "ineligible_count": 2,
  "excluded": [{ "buyer_id": 6, "business_name": "…", "reason": "…" }],
  "recommendations": [{
    "buyer_id": 8, "business_name": "…", "contact_name": "…", "buyer_type": "wholesaler",
    "city": "…", "district": "…", "state": "…", "is_verified": true,
    "score": 78.5, "distance_km": 45.2,
    "factors": { "crop_match": 20, "quantity_fit": 12, "…": 0 },
    "reasons": ["…"], "rank": 1
  }],
  "generated_at": "2026-12-18T…"
}
```
Ranking is deterministic: score desc → distance asc → buyer id asc. Persisted snapshots store explanations in `buyer_recommendations`.

---

## 10. Admin (`/api/admin`)

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/admin/overview` | `admin` only (`401`/`403` otherwise) | Read-only, database-backed: `{generated_at, demo_data_enabled, counts:{users, active_users, farmers, buyers, listings, active_listings, demo_listings, purchase_requests, pending_requests, orders, completed_orders, demo_orders, completed_order_value, price_records, synthetic_price_records, surplus_alerts, storage_facilities, transport_providers}, recent_listings[8], recent_orders[8], recent_audit[15]}`. Demo listings/orders counted separately; no password hashes or credentials |

All `/admin` endpoints below require `admin`; writes are audited. Existing overview response is unchanged.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/admin/users?q=&role=&is_active=&page=&page_size=` | Paginated users without password hashes |
| PATCH | `/admin/users/{id}` | `{is_active?, is_verified?, role?}`; prevents self-demotion/deactivation and removing the last active admin |
| GET | `/admin/audit-logs?action=&entity_type=&user_id=&page=&page_size=` | Paginated audit entries with actor |
| GET | `/admin/settings` | System settings |
| PATCH | `/admin/settings/{key}` | `{value, description?}`; upserts and validates known numeric/language/boolean settings |
| GET | `/admin/storage/facilities?q=&is_active=&is_verified=&page=&page_size=` | All facilities, including inactive |
| PATCH | `/admin/storage/facilities/{id}` | `AdminStorageFacilityUpdate`; capacity-safe edit plus `is_verified` |
| GET | `/admin/storage/bookings?status=&facility_id=&page=&page_size=` | All storage bookings |
| GET | `/admin/transport/providers?q=&is_active=&page=&page_size=` | All transport providers |
| PATCH | `/admin/transport/providers/{id}` | `{is_active?, is_verified?}` + audit/notification |
| GET | `/admin/transport/bookings?status=&provider_id=&page=&page_size=` | All transport bookings |
| GET | `/admin/orders?status=&q=&page=&page_size=` and `/admin/orders/{id}` | Admin order list/detail |
| GET | `/admin/analytics` | Demand, surplus, storage utilization, transport utilization, booking statistics; demo/live separated and estimates labelled |

Admin order status/cancel actions also work through the existing party-aware `/orders/{id}/status` and `/orders/{id}/cancel` endpoints. Support-ticket endpoints remain unimplemented.

---

## 11. Storage (`/api/storage`)

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET/PATCH | `/storage/provider/profile` | storage_provider | Get/create or update provider business profile |
| GET | `/storage/provider/overview` | storage_provider | Profile, all facilities, recent bookings and DB-derived utilization/value summary |
| GET | `/storage/facilities` | Public/optional Bearer | Active facilities; filters `q, facility_type, district, state, crop_id, min_available_tonnes, max_price, near_lat, near_lng, radius_km, sort, page, page_size` |
| GET | `/storage/facilities/{id}` | Public/optional Bearer | Active facility detail; owner/admin can view inactive |
| POST | `/storage/facilities` | storage_provider | `201`; create active facility with total/available capacity, type, suitable crops, conditions, price/contact |
| PATCH | `/storage/facilities/{id}` | Owner provider/admin | Edit fields/capacity/active; occupied = total − available; cannot reduce total below occupied |
| DELETE | `/storage/facilities/{id}` | Owner provider/admin | Soft-deactivate only when no requested/held booking exists |
| POST | `/storage/quote` | Public | `{facility_id, crop_id, quantity_tonnes>0, start_date, end_date}` → compatibility, capacity, dates and deterministic cost |
| POST | `/storage/bookings` | farmer/fpo_admin | `201`; validates crop compatibility, positive quantity, current capacity and non-past dates; creates `requested` without holding capacity |
| GET | `/storage/bookings?status=&facility_id=&page=&page_size=` | Bearer | Farmer sees own; provider sees own facilities; admin sees all |
| GET | `/storage/bookings/{id}` | Participant/provider/admin | Booking detail; other users receive 403 |
| POST | `/storage/bookings/{id}/status` | Participant/provider/admin | `{action: confirm|reject|check_in|complete|cancel, note}` with lifecycle/role validation |

Lifecycle: `requested → confirmed → checked_in → completed`, with `requested → rejected` and cancellation from requested/confirmed/checked_in. Legacy `active` is treated as `checked_in`. Confirmation atomically changes status and decrements capacity in one transaction (`409` if already processed or capacity insufficient). Completion/cancellation releases capacity only if the previous status held it. Cost: `quantity_tonnes × price_per_tonne_month × duration_days/30`.

---

## 12. Transport (`/api/transport`)

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET/PATCH | `/transport/provider/profile` | transport_provider | Company, service areas, base rate and minimum charge |
| GET | `/transport/provider/overview` | transport_provider | Fleet, recent bookings and delivery/value summary |
| GET/POST | `/transport/provider/vehicles` | transport_provider | List/register vehicles; registration unique per provider |
| PATCH/DELETE | `/transport/provider/vehicles/{id}` | Owner provider | Edit availability/capacity/type/driver/produce types; delete only unreferenced vehicles |
| GET | `/transport/providers` | Public/optional Bearer | Active providers; filters `q, service_area, vehicle_type, refrigerated, min_capacity_kg, sort, page, page_size` |
| GET | `/transport/providers/{id}` | Public/optional Bearer | Provider and available vehicles; contact phone requires authentication |
| POST | `/transport/estimate` | Public | `{provider_id?, distance_km, weight_kg?, pickup/drop coordinates?}` → `max(min_charge, rate × distance)` and eligible vehicles |
| POST | `/transport/bookings` | farmer/fpo_admin/buyer roles | `201`; validates provider, positive distance/weight, schedule, vehicle ownership/availability/capacity and order party/duplicate rules |
| GET | `/transport/bookings?status=&provider_id=&order_id=&page=&page_size=` | Bearer | Requester sees own; provider sees own; admin sees all |
| GET | `/transport/bookings/{id}` | Participant/provider/admin | Booking with events; others receive 403 |
| GET | `/transport/bookings/{id}/tracking` | Participant/provider/admin | Vehicle, events, note and no-GPS disclaimer |
| POST | `/transport/bookings/{id}/status` | Participant/provider/admin | `{action: accept|reject|assign_vehicle|pick_up|start_transit|deliver|cancel, vehicle_id?, note}` |

Lifecycle: `requested → accepted → pickup_assigned → picked_up → in_transit → delivered`, plus rejected/cancelled. Accept with a vehicle moves directly to `pickup_assigned`; legacy `assigned` is treated as `pickup_assigned`. Provider/admin perform delivery transitions; requester can cancel only before pickup. Each transition appends a `TransportBookingEvent` and emits the appropriate notification.

---

## 13. Notifications (`/api/notifications`)

All require Bearer and are scoped to `Notification.user_id == current_user.id`.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/notifications?unread_only=&notif_type=&page=&page_size=` | Paginated `{id,type,notif_type,title,message,link,is_read,created_at,updated_at}` |
| GET | `/notifications/unread-count` | `{unread}` |
| POST | `/notifications/{id}/read` | Marks one owned notification read; returns 404 for missing/other-user records |
| POST | `/notifications/read-all` | Marks all caller notifications read; returns `{updated,message}` |
