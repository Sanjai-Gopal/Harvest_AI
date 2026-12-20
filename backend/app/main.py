"""HarvestAI FastAPI application entrypoint.

Run from the ``backend`` directory:

    uvicorn app.main:app --reload --port 8000
"""
from contextlib import asynccontextmanager
from pathlib import Path
import threading

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

import app.models  # noqa: F401  (registers every SQLAlchemy model on Base.metadata)
from app.api.routes import admin, ai, auth, catalog, elevenlabs, listings, marketplace, notifications, storage, surplus, transport
from app.core.config import settings
from app.core.rate_limit import rate_limit_middleware
from app.db.migrations import migrate_database
from app.db.seed import seed_database
from app.db.session import SessionLocal, engine


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Apply Alembic migrations, optionally seed demo data, then serve."""
    migrate_database()
    if settings.SEED_ON_STARTUP:
        db = SessionLocal()
        try:
            seed_database(db)
        finally:
            db.close()
    if settings.AGMARKNET_API_KEY:
        def _bg_sync():
            from app.services.agmarknet import sync_batch_agmarknet_prices
            bg_db = SessionLocal()
            try:
                sync_batch_agmarknet_prices(bg_db, limit_per_crop=20)
            except Exception:
                pass
            finally:
                bg_db.close()
        threading.Thread(target=_bg_sync, daemon=True).start()
    Path(settings.UPLOAD_DIR).mkdir(parents=True, exist_ok=True)
    yield


_expose_docs = not (settings.is_production and not settings.DEBUG)
app = FastAPI(
    title="HarvestAI API",
    description="Post-harvest surplus rescue platform: farmers, buyers, matching and orders.",
    version="1.0.0",
    docs_url="/docs" if _expose_docs else None,
    redoc_url="/redoc" if _expose_docs else None,
    openapi_url="/openapi.json" if _expose_docs else None,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def enforce_rate_limits(request, call_next):
    return await rate_limit_middleware(request, call_next)


@app.middleware("http")
async def add_security_headers(request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    response.headers.setdefault("Cross-Origin-Opener-Policy", "same-origin")
    if request.url.path.startswith(f"{settings.API_PREFIX}/"):
        response.headers.setdefault("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
    if settings.is_production or request.headers.get("x-forwarded-proto", "").lower() == "https":
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    return response


API = settings.API_PREFIX
app.include_router(admin.router, prefix=API)
app.include_router(auth.router, prefix=API)
app.include_router(catalog.router, prefix=API)
app.include_router(listings.router, prefix=API)
app.include_router(marketplace.router, prefix=API)
app.include_router(surplus.router, prefix=API)
app.include_router(storage.router, prefix=API)
app.include_router(transport.router, prefix=API)
app.include_router(notifications.router, prefix=API)
app.include_router(ai.router, prefix=API)
app.include_router(elevenlabs.router, prefix=API)

_upload_dir = Path(settings.UPLOAD_DIR)
_upload_dir.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=str(_upload_dir)), name="uploads")


@app.get("/")
def read_root():
    return {"message": "Welcome to HarvestAI API", "docs": "/docs", "health": f"{API}/health"}


@app.get(f"{API}/health")
def health():
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        database = "ok"
    except Exception as exc:  # pragma: no cover - surfaced as degraded status
        database = f"error: {exc.__class__.__name__}"
    return {
        "status": "ok" if database == "ok" else "degraded",
        "database": database,
        "environment": settings.ENVIRONMENT,
        "demo_data": settings.DEMO_DATA,
    }
