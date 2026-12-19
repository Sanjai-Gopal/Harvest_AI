# HarvestAI

**From farm surplus to profitable sales.** HarvestAI is a post-harvest loss-reduction platform connecting farmers, buyers, storage providers and transport providers through database-backed workflows. The original surplus-rescue slice is preserved; this sprint adds capacity-safe storage booking, delivery lifecycle tracking, production security controls, notifications, administration and Alembic migrations.

> **Demo data disclosure:** seeded accounts, listings, orders, facilities, vehicles and **synthetic** price history are labelled demo. No live mandi/Agmarknet/eNAM feed, payment gateway, email/SMS provider, real-time GPS integration or LLM provider is configured. Payments use a mock gateway; delivery tracking is manual provider status history.

## Working workflows

1. **Surplus rescue marketplace** — farmer publishes a lot → deterministic, explainable buyer matching → buyer requests produce → farmer accepts/rejects → buyer creates an order → stock reservation → validated order lifecycle → mock payment → completion decrements stock → review. The verified 500 kg → 400 kg regression remains in Playwright.
2. **Storage provider workspace** (`/storage/provider`) — provider registration/profile, facility creation/editing, location/contact, cold/dry/controlled-atmosphere type, suitable crops and conditions, total/occupied/available capacity, tonne-month pricing, active status, booking queue and database-backed utilization.
3. **Farmer storage booking** (`/storage`) — public facility discovery with crop/type/district/capacity/price filters, optional distance/radius API filters, compatibility and capacity quote, duration/cost estimate, booking history and cancellation.
   - Lifecycle: `requested → confirmed → checked_in → completed`, with `rejected` and `cancelled`.
   - Cost: `quantity_tonnes × price_per_tonne_month × (duration_days ÷ 30)`.
   - Capacity is held only on provider confirmation using a conditional status transition plus an atomic capacity decrement in one transaction. Concurrent confirmations cannot drive availability negative or reserve twice; cancellation/completion releases held capacity. Legacy seed status `active` is treated as `checked_in`.
4. **Transport provider workspace** (`/transport/provider`) — provider profile/rates/service areas, vehicle registration and availability, vehicle type/capacity/refrigeration/driver/supported produce, booking acceptance/rejection, vehicle assignment and delivery history.
5. **Transport booking & tracking** (`/transport`) — provider search/filter, pickup/drop/distance/weight/date/cargo, capacity-checked vehicle selection, explainable estimate `max(min_charge, base_rate_per_km × distance_km)`, booking history and manual tracking events.
   - Lifecycle: `requested → accepted → pickup_assigned → picked_up → in_transit → delivered`, with `rejected` and `cancelled`. Accepting with a vehicle can move directly to `pickup_assigned`. Legacy `assigned` is treated as `pickup_assigned`.
6. **Notifications** — bell with 30-second unread polling, badge, dropdown, `/notifications` page, single/all mark-read and links to real pages. Notifications are generated for buyer requests, request acceptance, order/payment events, storage requests/decisions/check-in/completion, transport updates and delivery completion. Ownership is enforced on every endpoint.
7. **Administration** (`/admin`) — existing activity overview plus tabbed user activation/deactivation/verification/role management, storage facility and transport provider administration, booking/order lists and cancellation, demand/surplus/storage/transport analytics, system settings and full audit log. Every admin write is audited and admin-only on the backend. Demo and non-demo rows are separated.
8. **Price intelligence & surplus** — synthetic historical charts, seasonal Ridge baseline with time-split metrics, market comparison, selling band, grounded EN/TA/HI/BN assistant, surplus alerts/claims and food-loss analytics. The interface offers a persistent English, Tamil, Hindi and Bengali language selector. No real-world impact or guaranteed-price claims.
9. **Security controls** — per-route and auth-specific sliding-window rate limits with `429`/`Retry-After`; production `SECRET_KEY` validation; reset tokens only exposed when explicit `DEBUG=true` and not production; expired/reused token rejection; JWT expiry/signature/inactive-account checks; JPEG/PNG/WebP magic-byte + MIME + size + ownership upload checks; safe random filenames; security headers and conditional HSTS.
10. **Language support** — persistent English, Tamil, Hindi and Bengali selection in the shared navigation; localized home, login and registration flows; grounded assistant responses and account preferences support all four languages.

## Optional ElevenLabs Studio

Add `ELEVENLABS_API_KEY` to the backend environment to enable voice generation, transcription, sound effects, music, audio isolation, voice changing, and dubbing. Add `ELEVENLABS_AGENT_ID` to enable browser voice sessions after creating and configuring an agent in ElevenLabs. Restart the backend after changing environment values, sign in, then open **ElevenLabs Studio** from the navigation. Credentials stay server-side and must never be placed in a `VITE_` variable. These features consume ElevenLabs plan usage. Phone calls and SMS OTP require a separate telephony provider and phone number.

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, Vite 8, TypeScript, Tailwind CSS v4, React Router 7 |
| Backend | Python 3.15, FastAPI, Pydantic v2, SQLAlchemy 2, PyJWT, bcrypt |
| Database | SQLite default; PostgreSQL via `DATABASE_URL` (runtime not verified in this sprint) |
| Migrations | Alembic baseline + incremental revision; startup adoption for legacy pre-Alembic SQLite |
| ML / data | pandas, NumPy, scikit-learn Ridge, joblib; synthetic labelled data only |
| Tests | pytest + FastAPI TestClient; Playwright Chromium |
| Deployment | Backend/frontend Dockerfiles, nginx SPA/API proxy, Compose with PostgreSQL/healthchecks/volumes (configuration validated; daemon unavailable for runtime test) |

## GitHub Pages deployment

The frontend is deployed to [GitHub Pages](https://sanjai-gopal.github.io/Harvest_AI/) by `.github/workflows/pages.yml` whenever changes are pushed to `main`. Pages hosts static files only; the FastAPI backend and database must be deployed separately for login, listings, and other API-backed features to work.

To connect a separately hosted backend, add the repository Actions variable `VITE_API_BASE_URL` with its public origin (for example, `https://api.example.com`, without a trailing slash). Configure that backend to allow requests from `https://sanjai-gopal.github.io`. Until it is set, the frontend shows an explicit backend-not-configured error when an API-backed action is used.

## Repository layout

```text
backend/
  alembic/versions/          baseline + logistics schema revisions
  app/api/routes/            auth, catalog, listings, marketplace, surplus, ai,
                             elevenlabs,
                             storage, transport, notifications, admin
  app/core/                  config, auth deps, security, rate limiter, services
  app/db/                    session, seed, migrations helper
  app/models/                users, marketplace, intelligence, logistics, system
  app/schemas/__init__.py    request validation
  app/services/              matching, price_ml, assistant, logistics
  tests/                     63 pytest tests
  Dockerfile
frontend/
  src/pages/                 marketplace/rescue, storage, transport, notifications,
                             provider dashboards, admin management
  src/components/            Layout, Protected, NotificationBell, shared UI
  src/lib/                   typed API, logistics and notification clients
  e2e/                       rescue regression + logistics/security journeys
  Dockerfile, nginx.conf
docker-compose.yml           PostgreSQL + backend + frontend (runtime unverified)
docs/                        architecture, API, decisions, security, status, demo
```

## Quick start (native Windows / local development)

Prerequisites: Python 3.15 virtual environment at `.venv`, Node.js/npm, and Playwright Chromium for E2E.

```powershell
# Optional for local demo; REQUIRED to edit for shared/production environments
Copy-Item .env.example .env

# Backend terminal
cd backend
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# Frontend terminal
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

Open `http://127.0.0.1:5173/`; API docs are at `http://127.0.0.1:8000/docs`, health at `/api/health`. Vite proxies `/api` and `/uploads` to port 8000. Startup runs Alembic migrations, adopts a pre-Alembic SQLite schema by stamping its baseline before upgrading, and seeds an empty demo database. Existing data is not deleted.

See `SETUP.md` for migration commands, Docker instructions and production notes.

## Demo accounts

All 11 seeded accounts use **`Demo@1234`** (disable/remove them for real deployments):

| Role | Email |
| --- | --- |
| Farmer | `farmer1@harvestai.demo` (also farmer2/farmer3) |
| FPO admin | `fpo@harvestai.demo` |
| Buyers | `wholesaler@`, `retailer@`, `processor@`, `buyer@harvestai.demo` |
| Storage provider | `storage@harvestai.demo` |
| Transport provider | `transport@harvestai.demo` |
| Admin | `admin@harvestai.demo` |

Seed baseline: 11 users, 9 roles, 12 crops, 4 markets, 12 listings, 3 surplus alerts, 4 facilities, 1 transport provider with 3 vehicles, sample bookings/orders, and 5,040 synthetic price records. E2E runs add clearly named `E2E …` records to the local development DB.

## Verification commands and latest results

```powershell
# Backend — 70 passed
cd backend
..\.venv\Scripts\python.exe -m pytest tests -q

# Frontend type check — passed
cd frontend
npx tsc --noEmit

# Production build — passed (Vite reports a >500 kB main-chunk warning)
npm run build

# Focused language-switch browser regression — 1 passed in Chromium
npx playwright test e2e/language-switch.spec.ts

# Dependency audits — both reported zero known vulnerabilities
# pip-audit was run in a temporary isolated environment:
# pip_audit -r backend/requirements.txt
npm audit
```

The E2E suite requires native backend `:8000` and frontend `:5173`. Docker Compose configuration passed `docker compose config --quiet`; `docker compose up --build -d` could not run because the Docker daemon was unavailable. **Docker and PostgreSQL are not runtime-verified.** No lint/format scripts are configured; frontend tests are Playwright rather than a unit-test runner.

## Documentation

- `SETUP.md` — environment, migrations, Docker, test and production setup.
- `docs/PROJECT_STATUS.md` — phase status, evidence and accurate **36 Built / 10 Partial / 9 Not built** matrix for the 55-route target.
- `docs/ARCHITECTURE.md`, `docs/API_CONTRACT.md`, `docs/DECISIONS.md` — system design and contracts.
- `docs/SECURITY_NOTES.md` — controls, verification and remaining risks.
- `docs/DEMO_SCRIPT.md` — rescue + logistics + admin walkthrough.
- `docs/DATA_SOURCES.md`, `docs/REPOSITORY_AUDIT.md` — provenance and external-repository/license status.
- `PROJECT_STATUS.md`, `REPOSITORY_AUDIT.md` — root summaries.

## Remaining limitations

- Docker/PostgreSQL runtime is unverified; SQLite is the verified development/test database. PostgreSQL should be exercised before production.
