# Project Status — HarvestAI

Last updated: 2026-12-19

## 1. Current phase

**Integrated hackathon platform slice verified locally.** The original rescue workflow is preserved. Storage and transport booking, notifications, admin management, security hardening and Alembic migrations are implemented and tested. Docker/PostgreSQL runtime remains unverified.

## 2. Phase status

| Phase | Status | Evidence / notes |
| --- | --- | --- |
| 0 — Baseline/OpenCode | Done | Existing project inspected; baseline tests 35 passed; Git initialized; baseline commit `623e113`; branch `feat/storage-transport-security` |
| 1 — External research | Unverified | No external repository/code reused. Context7 MCP used for official FastAPI middleware and Alembic adoption docs only |
| 2 — Foundation/API contract | Done (current scope) | FastAPI/React/SQLAlchemy; typed logistics clients; seed profiles; Alembic baseline `769fd4c1c4dd` + revision `54f359444814` |
| 3 — Auth/roles | Done (current scope) | Provider registration/profiles; role/ownership tests; rate limits; production secret validation; reset/JWT/upload security tests |
| 4 — Marketplace | Preserved | Existing tests pass; rescue E2E and 500→400 kg stock transition pass |
| 5 — Rescue Engine | Preserved | Deterministic matching/surplus tests and E2E pass |
| 6 — Price intelligence | Partial | Synthetic data, Ridge baselines, grounded assistant; no live feed or demand-forecast UI |
| 7 — Storage/transport/notifications | Done (current slice) | Provider/facility/vehicle dashboards, bookings, capacity safety, delivery events, notifications API/UI |
| 8 — Analytics/admin | Done (current slice) | User/provider/facility administration, booking/order admin, analytics, settings, audit view |
| 9 — Release readiness | Partial | Strong local tests/docs/Git; Docker daemon unavailable for runtime; no production deployment/CI |

## 3. Implemented in this sprint

- **Storage:** `StorageProviderProfile`; provider profile/overview; facility CRUD/search/filter; crop compatibility; quote and tonne-month cost; booking lifecycle `requested → confirmed → checked_in → completed` plus reject/cancel; conditional status updates + atomic capacity decrement/release in one transaction; legacy `active` normalized to `checked_in`.
- **Transport:** provider profile/rates; vehicle CRUD/availability/capacity/produce types; provider search and estimate; booking lifecycle through delivery; `TransportBookingEvent` manual history; order ownership and active-duplicate checks; legacy `assigned` normalized to `pickup_assigned`.
- **Notifications:** paginated list, unread count, single/all read, strict ownership; bell/dropdown/page with 30-second polling and real links; storage/transport/order/request events.
- **Admin:** user activation/verification/role; facility/provider activation/verification; booking/order lists and order cancellation; demand/surplus/storage/transport analytics; settings; full audit view. Writes are audited and admin-only.
- **Security:** per-route and auth-specific sliding-window rate limits (`429`, `Retry-After`); production `SECRET_KEY` fail-fast; debug-only reset token exposure; magic-byte/MIME/size/ownership upload checks; safe filenames; security headers and conditional HSTS.
- **Migrations/deployment:** Alembic config, two revisions, startup fresh/legacy adoption, migration tests, Dockerfiles/nginx/Compose with PostgreSQL, healthchecks, volumes and migration command.
- **UI:** four logistics pages, notification components, registration provider fields, expanded admin tabs, role landing/nav updates, persistent EN/TA/HI/BN selector, and localized home/login/registration flows.

## 4. Verification evidence (latest)

| Check | Command | Result |
| --- | --- | --- |
| Backend tests | `cd backend; ..\.venv\Scripts\python.exe -m pytest tests -q` | **70 passed** (includes Bengali assistant, account preference and admin setting cases) |
| TypeScript | `cd frontend; npx tsc --noEmit` | PASS |
| Production build | `cd frontend; npm run build` | PASS; main JS chunk >500 kB warning |
| Browser suite | `cd frontend; npx playwright test e2e/language-switch.spec.ts` | **1 focused language-switch test passed** in Chromium; full existing browser suite not rerun |
| Storage concurrency | Included in backend storage tests | Two concurrent 6 t confirmations against 10 t capacity → one 200, one 409; availability 4 t, never negative |
| Migration tests | Included in backend suite | Fresh schema + simulated legacy SQLite upgrade preserving rows |
| Existing local DB migration | Alembic stamp baseline + upgrade head | users 11→11, listings 21→21, orders 12→12, storage bookings 2→2, transport bookings 3→3; new tables/column added |
| Backend audit | `pip_audit -r backend/requirements.txt` in isolated env | No known vulnerabilities found |
| Frontend audit | `cd frontend; npm audit` | 0 vulnerabilities |
| Compose validation | `docker compose config --quiet` | PASS |
| Docker/PostgreSQL runtime | `docker compose up --build -d` | **BLOCKED/NOT VERIFIED** — Docker Desktop Linux-engine pipe unavailable |
| Lint/format | — | NOT CONFIGURED |

## 5. Tooling usage in this sprint

- **Skills loaded:** `fastapi-backend`, `react-frontend`, `qa-security`, `demo-readiness`.
- **Subagent:** `frontend-engineer` was delegated logistics UI. It produced `frontend/src/lib/logistics.ts`, `StoragePage.tsx`, and `StorageProviderDashboard.tsx`, then failed with `getaddrinfo ENOTFOUND integrate.api.nvidia.com`. Those files were reviewed/integrated; lead implemented transport pages and all shared/admin/notification integration.
- **MCP:** Context7 `query-docs` used for FastAPI middleware/JSONResponse and Alembic existing-DB stamp/upgrade guidance. Playwright verification used the project CLI, not an MCP browser tool.
- No GitHub MCP or external repository/code reuse.

## 6. 55-route roadmap matrix

Legend: **Built** = real UI + backend + persistence for current scope; **Partial** = API/subset/embedded only; **Not built** = absent or models/docs only.

### A. Public website (1–7)
| # | Route | Status | Notes |
| --- | --- | --- | --- |
| 1 | Home | Built | `/` live DB stats and demo disclosure |
| 2 | About HarvestAI | Not built | Product framing on home only |
| 3 | How It Works | Not built | No separate route |
| 4 | Features Overview | Not built | — |
| 5 | Marketplace Preview | Built | `/marketplace` public search/filter |
| 6 | Pricing and Subscription Plans | Not built | No subscriptions |
| 7 | Contact and Support | Not built | SupportTicket model/seed only |

### B. Authentication (8–13)
| # | Route | Status | Notes |
| --- | --- | --- | --- |
| 8 | Login | Built | `/login`; auth rate limiting |
| 9 | Farmer Registration | Built | `/register` + farmer profile |
| 10 | Buyer Registration | Built | `/register` + buyer profile |
| 11 | Organization Registration | Partial | FPO inline only; provider profiles supported, no standalone org page |
| 12 | Forgot Password | Partial | API only; token only in explicit DEBUG non-production; no UI/email |
| 13 | Profile Verification | Partial | API + admin verification controls; no user submission page |

### C. Farmer module (14–21)
| # | Route | Status | Notes |
| --- | --- | --- | --- |
| 14 | Farmer Dashboard | Built | `/farmer` listings/requests/orders |
| 15 | Farmer Profile | Not built | `PATCH /auth/me` only |
| 16 | Add Produce Listing | Built | `/farmer/listings/new` |
| 17 | My Produce Listings | Built | Farmer tab |
| 18 | Manage Available Stock | Built | Inline stock editor |
| 19 | My Buyer Requests | Built | Accept/reject |
| 20 | My Orders | Built | Validated lifecycle |
| 21 | Farmer Earnings and Transactions | Partial | Records exist; no dedicated earnings page |

### D. Buyer module (22–28)
| # | Route | Status | Notes |
| --- | --- | --- | --- |
| 22 | Buyer Dashboard | Built | `/buyer` requests/orders |
| 23 | Browse Agricultural Products | Built | `/marketplace` |
| 24 | Product Details | Built | `/marketplace/:id` |
| 25 | Search and Filter Products | Built | Keyword/crop/price/district/sort |
| 26 | Buyer Requests | Built | Withdraw/convert accepted request |
| 27 | Bulk Purchase Management | Partial | Multi-item single-farmer API; UI single accepted request |
| 28 | Order Tracking | Partial | Lifecycle + tracking API/transport events; no separate map page |

### E. AI and intelligence (29–35)
| # | Route | Status | Notes |
| --- | --- | --- | --- |
| 29 | Agricultural Assistant | Built | Grounded deterministic EN/TA/HI/BN |
| 30 | Market Price Intelligence | Built | Synthetic-labelled history/chart |
| 31 | Price Comparison | Built | Four-market comparison |
| 32 | Crop Price Forecasting | Built | Ridge seasonal baseline with time-split metrics |
| 33 | Buyer Matching | Built | Deterministic weighted/exclusion reasons |
| 34 | Demand Forecasting | Partial | API only |
| 35 | Smart Selling Recommendations | Built | Selling band on `/intelligence` |

### F. Surplus management (36–40)
| # | Route | Status | Notes |
| --- | --- | --- | --- |
| 36 | Surplus Dashboard | Built | `/surplus` active board + summary |
| 37 | Create Surplus Alert | Built | Seller form |
| 38 | Nearby Surplus Listings | Built | District and lat/lng/radius support; no map |
| 39 | Urgent Produce Marketplace | Built | Discounted surplus board |
| 40 | Food Loss and Waste Analytics | Partial | Embedded analytics + admin surplus metrics; no standalone page |

### G. Storage and logistics (41–45)
| # | Route | Status | Notes |
| --- | --- | --- | --- |
| 41 | Storage Provider Dashboard | Built | `/storage/provider`; profile/facilities/bookings/utilization |
| 42 | Find Nearby Cold Storage | Built | `/storage` discovery/filters; near/radius API; no map |
| 43 | Storage Booking | Built | Quote, booking, accept/reject/check-in/complete/cancel, capacity safety |
| 44 | Transport Provider Dashboard | Built | `/transport/provider`; pricing/vehicles/bookings |
| 45 | Transport Booking and Tracking | Built | `/transport`; estimate/booking/manual event history, no GPS |

### H. Analytics and administration (46–55)
| # | Route | Status | Notes |
| --- | --- | --- | --- |
| 46 | Agricultural Analytics Dashboard | Built | Admin Analytics tab: demand/surplus/storage/transport/bookings |
| 47 | Market Demand Analytics | Built | Request/order status and top requested/ordered crops from DB |
| 48 | Regional Crop Price Analytics | Partial | Market comparison; no regional analytics page |
| 49 | Supply and Demand Heatmap | Not built | — |
| 50 | FPO Management | Not built | Organization models/registration only |
| 51 | User Management | Built | Admin activation/deactivation/verification/role + audit |
| 52 | Order and Transaction Administration | Partial | Admin order list/detail/cancel; no separate transaction ledger UI |
| 53 | Storage and Transport Administration | Built | Facility/provider verify/activate + booking lists |
| 54 | Reports and Exports | Not built | — |
| 55 | System Settings and Audit Logs | Built | Admin settings editor + paginated full audit view |

**Count: 36 Built · 10 Partial · 9 Not built = 55.** The long-term platform is not complete.

## 7. Remaining risks / blocked items

- Docker/PostgreSQL runtime unverified; production database concurrency/backup/restore must be tested before deployment.
- Rate limiter is in-process; use Redis/edge limiting for multiple workers. JWT in `localStorage`; no refresh/revocation; logout is client-side.
- Mock payments, synthetic prices, shared demo credentials; no live market ingestion, GPS, email/SMS, map, S3 or CI.
- Capacity is aggregate, not a date-slot inventory ledger. Vehicles are manually marked available; no automated fleet scheduling.
- External repository identities/licenses remain unverified; no external code reused.

## 8. Next priorities

1. Start Docker Desktop and verify Compose/PostgreSQL migrations, health, storage concurrent confirmations and transport lifecycle; then document production deployment/backup.
2. Add real password-reset UI + email adapter and stronger sessions (short-lived/refresh or secure cookies, revocation), plus shared rate limiting.
3. Build the next high-value vertical slice: order-linked transport creation/tracking page and storage inventory/date-slot model, or FPO management based on judging priorities; keep reports/exports and public pages later.
