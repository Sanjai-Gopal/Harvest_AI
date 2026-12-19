# Engineering Decisions — HarvestAI

Each decision records context, choice, alternatives considered, and consequences.

## D1. Prove one vertical rescue workflow before expanding routes
- **Context:** Master prompt describes a 55-route platform, while the hackathon priority is a reliable end-to-end flow.
- **Decision:** Ship and verify the farmer → listing → buyer discovery → purchase request → accept/reject → order lifecycle → stock update → matching/surplus → admin visibility slice. Track the 55 routes honestly in `docs/PROJECT_STATUS.md` as Built/Partial/Not built.
- **Alternatives:** Stubbing 55 pages (rejected: shallow and misleading); building storage/transport booking first (rejected: depends on marketplace foundations).
- **Consequences:** The follow-up sprint preserved that flow and expanded to 36 Built routes; remaining gaps stay explicit in the route matrix.

## D2. Preserve existing backend/frontend implementation; extend with admin slice
- **Context:** An existing partial implementation with working auth, listings, marketplace, matching, surplus, AI pages and tests was present. No Git repo existed to diff against.
- **Decision:** Preserve working code and patterns; add the missing admin overview (`/api/admin/overview`, `/admin`) plus tests, fix security/race bugs found, and align docs with reality.
- **Alternatives:** Rewrite from scratch (rejected: destructive, violates preserve-existing-work rule).
- **Consequences:** No Git history is available; `docs/INITIAL_AUDIT.md` records the discovered baseline.

## D3. SQLite default locally, PostgreSQL-compatible SQLAlchemy models
- **Context:** FastAPI + SQLAlchemy project; zero-config hackathon demo needed; PostgreSQL preferred long-term.
- **Decision:** Default `DATABASE_URL=sqlite:///./harvestai.db`; include `psycopg2-binary` and document a PostgreSQL URL in `.env.example`. Use SQLAlchemy ORM so the switch is configuration-only.
- **Alternatives:** Require PostgreSQL for the demo (adds setup friction); use JSON files (less expressive/transactional).
- **Consequences:** PostgreSQL remains unverified; tests use isolated SQLite. Alembic now owns schema changes, with fresh and legacy-adoption paths tested.

## D4. JWT bearer auth with bcrypt, roles enforced server-side
- **Context:** Need demonstrable multi-role access without adding external identity providers.
- **Decision:** HS256 JWT (`PyJWT`) with configurable `SECRET_KEY`/expiry; bcrypt password hashing (`bcrypt==5.1.0`); FastAPI dependencies `get_current_user`, `get_optional_user`, `require_roles`; ownership checks in handlers. Seed-only `admin`; self-registration blocked for `admin`.
- **Alternatives:** Session cookies + CSRF (more setup), OAuth provider (unavailable credentials).
- **Consequences:** Token stored in `localStorage` (XSS exposure), no refresh/revocation; default dev secret is insecure unless `.env` overrides it. Documented in `SECURITY_NOTES.md`.

## D5. Explainable deterministic weighted matching (no LLM)
- **Context:** Master prompt requires deterministic, explainable, tested matching; no LLM should invent buyer rankings.
- **Decision:** Hard eligibility filters (active buyer role, crop preference or prior purchase, monthly volume ≥ lot minimum order); weighted score on a 100-point scale (crop 20, quantity 15, proximity 15, price 15, quality 10, delivery 5, urgency 10, trust 10) with per-factor explanations, neutral handling for missing data, deterministic tie-break (score desc, distance asc, buyer id asc), separate excluded list, optional snapshot persistence.
- **Alternatives:** Learned ranking model (no labeled outcome dataset); opaque rule score without exclusions (harder to debug/explain).
- **Consequences:** Cold-start buyers with missing preferences are excluded or scored neutrally and that is visible in the UI. Rules must be revisited when real transaction volume exists.

## D6. Synthetic labelled price dataset and simple Ridge baseline instead of pretending live ML
- **Context:** No verified live Agmarknet/eNAM API/importer or license was available; the master prompt forbids fabricated prices or unvalidated model claims.
- **Decision:** Seed 5,040 clearly labelled synthetic records (`source="synthetic_demo"`, `data_kind="historical"`, `is_demo=1`; 12 crops × 4 markets × 105 weekly points). Use `StandardScaler → Ridge(alpha=1.0)` with calendar/Fourier features, a time-ordered train/test split, and report MAE/RMSE/MAPE + residual interval; label responses with source, model name (`ridge_seasonal_v1`), and disclaimers. Remove misleading Agmarknet/eNAM importer claims from docstrings/notice.
- **Alternatives:** Train XGBoost or a complex model on tiny synthetic data (rejected: false sophistication); ship no intelligence page (rejected: misses demo value and required explainability); scrape live mandi sites (unverified, legally/time-sensitive).
- **Consequences:** Dashboards/forecasts are demonstrations only; real ingestion is a future slice requiring verified licensed data sources.

## D7. Deterministic database-grounded assistant with optional external adapter
- **Context:** No LLM credentials configured; master prompt forbids fake AI answers.
- **Decision:** Rule-based intent/crop detection in English/Tamil/Hindi/Bengali with replies composed from live DB rows and label disclaimers; optional Hugging Face adapter only when `HF_API_TOKEN`/`HF_MODEL_ID` are set, with failure fallback.
- **Alternatives:** Hardcode canned chat responses (rejected: dishonest); require LLM key (blocks demo).
- **Consequences:** Assistant handles defined intents well and refuses/handles unsupported ones honestly; no disease diagnosis or speculative mandi quotes.

## D8. Surplus rescue as its own alert board linked optionally to listings
- **Context:** Farmers need urgent discounted lots visible to buyers with urgency/disclosure; listings already have an `is_surplus` flag.
- **Decision:** Model `SurplusAlert` separately, optionally linked to an own listing (quantity ≤ listing remaining), with discounted price ≤ original, non-past urgency date, auto-expiry, buyer claim (notifies farmer), owner cancel, and DB-computed analytics with disclosure note.
- **Alternatives:** Only flag listings as surplus (weaker urgency workflow, no claim/analytics).
- **Consequences:** Claiming an alert records interest and notifies the farmer; it does not itself decrement listing stock or create an order — buyers still transact through the normal purchase-request/order flow.

## D9. Transactional stock reservation inside marketplace routes
- **Context:** Overselling/stock drift would break trust in the core flow.
- **Decision:** Keep order creation, status transitions, cancellation, payment and reviews in `marketplace.py` with validation against `quantity_available - quantity_reserved`, reservation on order creation, release on cancel, and decrement on completion; tests cover oversell prevention, cancellation release and completion stock decrement. Mock payment required before completion.
- **Alternatives:** Separate reservation table (more complex for MVP); decrement stock at order creation (loses release-on-cancel semantics).
- **Consequences:** Multi-item orders are restricted to one farmer; bulk multi-farmer checkout is not supported. Payments are mock-only.

## D10. Privacy fix for farmer phone on public listings
- **Context:** Anonymous visitors could receive farmer phone numbers from listing serialization.
- **Decision:** `serialize_listing` includes `phone` only when an authenticated viewer is present; all listing endpoints pass optional viewer. Verified live via API and documented.
- **Alternatives:** Remove phone entirely (hurts buyer-farmer contact after sign-in).
- **Consequences:** Any signed-in user can see phone; it is not restricted to buyers with accepted requests. Reasonable for MVP, noted in security docs.

## D11. Initial admin dashboard: read-only overview backed by DB aggregates (superseded by D19)
- **Context:** Master prompt requires an admin view of platform activity and demo separation; existing code had none.
- **Decision:** Add `GET /api/admin/overview` (`require_roles("admin")`) returning DB counts, completed order value, recent listings/orders/audit, demo counts separately; render at `/admin` with role guard and E2E assertions; include tests for 401/403, counts/demo separation, no password hashes, and live listing/audit increment.
- **Alternatives:** Admin write controls now (larger surface needing extra security/tests); no admin at all (gap).
- **Consequences:** Admin cannot yet activate users, resolve disputes, edit settings or change roles; these remain documented post-MVP tasks.

## D12. Initial validation, privacy and rate-limit posture (superseded by D16)
- **Context:** Hackathon timeline vs production security.
- **Decision:** Enforce Pydantic schema validation and ownership/role checks; gate uploads by MIME/extension + size; configure CORS explicitly; write audit logs; do **not** claim rate limiting exists — settings values (`RATE_LIMIT_PER_MINUTE`, `AUTH_RATE_LIMIT_PER_MINUTE`) remain unenforced and are documented as such. In development, forgot-password returns `dev_reset_token` because no email provider is configured, with an explicit `dev_note`.
- **Alternatives:** Silently ignoring config (rejected); building a custom in-memory limiter now (deferred; production should use Redis/edge limiter).
- **Consequences:** Auth endpoints are brute-forceable; production hardening is a listed next task.

## D13. Testing strategy
- **Context:** Need confidence in critical business rules and one browser journey.
- **Decision:** Backend pytest suite using an isolated SQLite DB and FastAPI `TestClient`; Playwright E2E against live dev servers with Chromium. The current suite has 70 backend tests and 7 browser tests, including logistics/security, the original rescue regression and the language-switch test. No frontend unit-test runner is configured.
- **Alternatives:** Add Vitest now (valuable later; deferred to keep dependencies minimal).
- **Consequences:** Component-level regressions rely on typecheck/build/E2E; E2E requires running servers and seeded demo DB, and mutates local `backend/harvestai.db` (adds E2E listings/orders), so DB reset instructions are documented.

## D14. Documentation honesty & initial no-Git posture (superseded by D20)
- **Context:** Root docs were stale or contained unverified claims; workspace is not a Git repository.
- **Decision:** Rewrite `README.md`, `SETUP.md`, `PROJECT_STATUS.md`, `REPOSITORY_AUDIT.md`, and create all `docs/*` files; mark all external repository identities/licenses unverified (no research tools used); leave `docker-compose.yml` empty/placeholder rather than ship untested compose; do not `git init`/commit/push.
- **Alternatives:** Preserve inflated audit claims (rejected); initialize Git privately (requires approval per rules).
- **Consequences:** Some docs explicitly say "not verified" / "not run"; Git was subsequently initialized with user-requested baseline/branch workflow (D20).

## D15. Reuse logistics models; add only profile/history/capability gaps
- **Context:** Storage/transport tables and schemas already existed but had no working booking APIs. Storage lacked a provider business profile; vehicles lacked produce capabilities; delivery history had no event log.
- **Decision:** Reuse existing facilities/bookings/providers/vehicles. Add `StorageProviderProfile`, `Vehicle.supported_produce_types`, and append-only `TransportBookingEvent`. Normalize legacy `active`/`assigned` statuses in serializers and transition rules rather than deleting existing data.
- **Alternatives:** New parallel logistics schema (rejected: duplication/migration risk); pretending seeded status values never existed (rejected: breaks existing DB/tracking).
- **Consequences:** Existing SQLite data migrates with two additive changes; fresh DBs use the same revision chain.

## D16. Conditional SQL transitions for capacity safety
- **Context:** Storage overbooking and duplicate confirmations are integrity failures, and UI availability checks alone are racy.
- **Decision:** Do not hold capacity at request time. At confirmation, conditionally update booking status and facility availability (`available >= qty`) in one transaction; roll back both on failure. Release on completion/cancellation only when held. Use the same conditional-transition pattern for transport delivery state.
- **Alternatives:** Read-check-write in Python (rejected: race); adding DB CHECK constraints via SQLite table recreation (deferred to avoid risky rebuild of referenced tables).
- **Consequences:** Concurrent 6 t requests against 10 t capacity deterministically yield one success/one conflict and non-negative availability. Capacity is aggregate, not a date-slot inventory ledger; database-level CHECK constraints remain a future hardening option.

## D17. Manual delivery event history, explicitly not GPS
- **Context:** The requirement asks for tracking but no GPS provider exists.
- **Decision:** Record each provider/admin status transition with actor/note/timestamp in `TransportBookingEvent`; synthesize only the current state for legacy rows with a clear note. Show a no-live-GPS disclaimer in API/UI.
- **Alternatives:** Fake live coordinates/ETA (rejected); derive fake intermediate timestamps (rejected).
- **Consequences:** Delivery history is auditable and honest, but not real-time fleet tracking.

## D18. Dependency-free per-process security controls
- **Context:** Auth limits were configured but unenforced; production could start with a public secret; uploads trusted MIME headers.
- **Decision:** Add a thread-safe in-memory sliding-window limiter (per-IP/method/route and stricter auth endpoint groups), production secret validation, explicit DEBUG + non-production reset-token gating, magic-byte/MIME matching, random upload names, and security headers/conditional HSTS.
- **Alternatives:** Introduce Redis now (unnecessary for single-process hackathon); leave controls undocumented (rejected).
- **Consequences:** Controls are tested locally. Multi-worker production still needs shared rate limiting, secure session revocation, email reset delivery, upload re-encoding/AV and TLS termination.

## D19. Admin writes audited; analytics from DB rows only
- **Context:** Admin was read-only; notifications were written without private read APIs/UI.
- **Decision:** Add admin-only user/provider/facility/order/booking/settings/audit endpoints and tabs, with audit calls on every write. Add private notification list/unread/read APIs with 404 isolation and a polling bell/page. Compute analytics from ORM rows with demo/live separation.
- **Alternatives:** Frontend-only admin controls (rejected); fabricated utilization/impact KPIs (rejected).
- **Consequences:** Administrative workflows are usable and tested. Booking values are estimates, not settled payments; no real-world loss-reduction impact is inferred.

## D20. Alembic adoption and honest Git/Docker status
- **Context:** No migrations/Git history existed; Compose was empty. Existing SQLite data had to survive.
- **Decision:** Autogenerate a baseline before model changes, add an incremental revision, stamp only known legacy pre-Alembic DBs at baseline then upgrade. Initialize Git with baseline commit `623e113` and work on `feat/storage-transport-security`; no remote/push. Provide Dockerfiles/nginx/Compose but label runtime unverified when Docker daemon is unavailable.
- **Alternatives:** Delete/recreate DB (rejected); claim Docker/PostgreSQL works from configuration alone (rejected).
- **Consequences:** Fresh/legacy SQLite migrations and row preservation are tested. Container/PostgreSQL verification remains an explicit next task. A frontend subagent produced three useful files before a network failure; lead reviewed/integrated them and implemented the remainder directly.
