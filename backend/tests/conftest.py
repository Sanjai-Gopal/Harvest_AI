"""Pytest configuration: isolated SQLite database + seeded app fixture."""
import os
import sys
import tempfile
from pathlib import Path

TEST_DB = Path(tempfile.gettempdir()) / f"harvestai_pytest_{os.getpid()}.db"
for suffix in ("", "-wal", "-shm"):
    candidate = Path(str(TEST_DB) + suffix)
    if candidate.exists():
        candidate.unlink()

os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB.as_posix()}"
os.environ["ENVIRONMENT"] = "test"
os.environ["DEBUG"] = "true"
os.environ["DEMO_DATA"] = "true"
os.environ["SEED_ON_STARTUP"] = "true"
os.environ["SECRET_KEY"] = "test-secret-key-not-for-production"
os.environ["JWT_SECRET_KEY"] = ""
os.environ["STORAGE_BACKEND"] = "local"
os.environ["LLM_API_KEY"] = ""
os.environ["GEMINI_API_KEY"] = ""
os.environ["GOOGLE_API_KEY"] = ""
os.environ["GEMINI_API"] = ""
os.environ["AGMARKNET_API_KEY"] = ""
os.environ["FIREBASE_WEB_API_KEY"] = ""
os.environ["TWILIO_ACCOUNT_SID"] = ""
os.environ["TWILIO_AUTH_TOKEN"] = ""
os.environ["FAST2SMS_API_KEY"] = ""
os.environ["MSG91_AUTH_KEY"] = ""
os.environ["AWS_SNS_SMS_ENABLED"] = "false"
# The suite makes many API calls from the same TestClient peer. Rate limiting is
# exercised explicitly in test_security.py with lower temporary limits.
os.environ["RATE_LIMIT_PER_MINUTE"] = "10000"
os.environ["AUTH_RATE_LIMIT_PER_MINUTE"] = "1000"

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

DEMO_PASSWORD = "Demo@1234"


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as test_client:
        yield test_client


def auth_headers(client: TestClient, email: str, password: str = DEMO_PASSWORD) -> dict:
    response = client.post("/api/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


@pytest.fixture(scope="session")
def farmer_headers(client):
    return auth_headers(client, "farmer1@harvestai.demo")


@pytest.fixture(scope="session")
def farmer2_headers(client):
    return auth_headers(client, "farmer2@harvestai.demo")


@pytest.fixture(scope="session")
def wholesaler_headers(client):
    return auth_headers(client, "wholesaler@harvestai.demo")


@pytest.fixture(scope="session")
def retailer_headers(client):
    return auth_headers(client, "retailer@harvestai.demo")


@pytest.fixture(scope="session")
def admin_headers(client):
    return auth_headers(client, "admin@harvestai.demo")


def unique_email(prefix: str) -> str:
    import uuid

    return f"{prefix}-{uuid.uuid4().hex[:10]}@test.harvestai.local"
