# HarvestAI Project Status

## Overall: integrated hackathon platform slice verified; 55-route long-term target remains partial

Full evidence and route matrix: **`docs/PROJECT_STATUS.md`**. Current count: **36 Built / 10 Partial / 9 Not built** (55 total).

| Phase | Description | Status |
| --- | --- | --- |
| 0 | Baseline audit and OpenCode setup | Completed; Git initialized and baseline committed before sprint changes |
| 1 | External repository & license research | Unverified — no external code reused; Context7 used for official FastAPI/Alembic docs only |
| 2 | Foundation, API contract, seed data | Completed for current scope; Alembic baseline + incremental migration added |
| 3 | Authentication & role guards | Completed for current scope; rate limiting, production secret validation, reset/JWT/upload hardening added |
| 4 | Farmer/buyer marketplace workflow | Preserved and re-verified, including 500 kg → 400 kg stock regression |
| 5 | Rescue Engine (matching + surplus) | Preserved and re-verified |
| 6 | Price intelligence & data integration | Partial — synthetic data + Ridge baseline + grounded assistant; no live ingestion |
| 7 | Storage, transport, notifications | Completed for current slice — provider/facility/vehicle management, booking lifecycles, capacity safety, tracking events, notification API + bell/page |
| 8 | Analytics & administration | Completed for current slice — user/provider/facility administration, booking/order lists, analytics, settings, audit view |
| 9 | Testing, security, release readiness | Strong local verification; PostgreSQL/Docker runtime and production deployment unverified |

## Working now

- Original farmer → buyer → order → payment → stock decrement → review → admin flow.
- Storage provider profiles/facilities; farmer discovery, crop/capacity quote and booking; transactional capacity hold/release and concurrent overbooking prevention.
- Transport provider profiles/vehicles; cost estimate, capacity-checked booking, assignment and manual delivery event history.
- Notification bell with unread polling, page, single/all read and strict ownership.
- Admin user/facility/provider management, booking/order views and cancellation, demand/surplus/logistics analytics, settings and audit log.
- Persistent English/Tamil/Hindi/Bengali selector; home, login and registration flows are localized, with Bengali support across assistant responses and user language preferences.
- Alembic fresh initialization and legacy SQLite adoption without data loss.

## Latest executed checks

- `cd backend; ..\.venv\Scripts\python.exe -m pytest tests -q` — **70 passed**.
- `cd frontend; npx tsc --noEmit` — passed.
- Vite production build — passed; main chunk has a >500 kB warning.
- `cd frontend; npx playwright test e2e/language-switch.spec.ts` — **1 passed** (Chromium; full existing browser suite not rerun).
- `pip_audit -r backend/requirements.txt` (isolated env) and `npm audit` — no known vulnerabilities reported.
- `docker compose config --quiet` — passed. Container startup was attempted but blocked by unavailable Docker daemon; **PostgreSQL/Docker runtime not verified**.

## Key limitations / risks

- Demo/synthetic prices and accounts, mock payments, no live market feed/GPS/email/SMS.
- JWT in `localStorage` without refresh/revocation; rate limiter is per-process; production needs shared limiting and stronger session handling.
- SQLite is the verified DB. PostgreSQL configuration exists but was not exercised.
- Aggregate storage capacity hold (not date-slot inventory); provider-controlled vehicle availability; no map/heatmap.
- Long-tail routes remain partial/unbuilt: public content/support, FPO management, earnings/profile pages, reports/exports, CI/production TLS deployment.

## Git

Changes are isolated in a separate clone at `C:\Users\sanja\Harvest_AI_i18n`, branch `feat/multilingual-ui-20261219` based on `origin/main`. No PR has been created.
