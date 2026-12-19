"""Application configuration loaded from environment variables."""
from functools import lru_cache
from typing import List

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DEV_SECRET_KEY = "dev-only-insecure-secret-change-in-production"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env", "../../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    PROJECT_NAME: str = "HarvestAI"
    API_PREFIX: str = "/api"
    ENVIRONMENT: str = "development"
    DEBUG: bool = True

    SECRET_KEY: str = DEV_SECRET_KEY
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24
    PASSWORD_RESET_EXPIRE_MINUTES: int = 30

    DATABASE_URL: str = "sqlite:///./harvestai.db"
    SQL_ECHO: bool = False

    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173"

    UPLOAD_DIR: str = "uploads"
    MAX_UPLOAD_MB: int = 5
    STORAGE_BACKEND: str = "local"  # local | s3
    S3_ENDPOINT_URL: str = ""
    S3_BUCKET: str = ""
    S3_ACCESS_KEY: str = ""
    S3_SECRET_KEY: str = ""
    S3_REGION: str = "ap-south-1"

    RATE_LIMIT_ENABLED: bool = True
    RATE_LIMIT_PER_MINUTE: int = 120
    AUTH_RATE_LIMIT_PER_MINUTE: int = 20

    SEED_ON_STARTUP: bool = True
    DEMO_DATA: bool = True

    # Optional Hugging Face assistant adapter. When empty, the deterministic
    # database-grounded assistant is used.
    HF_API_TOKEN: str = ""
    HF_MODEL_ID: str = ""

    # ElevenLabs credentials stay on the backend and are never exposed to Vite.
    ELEVENLABS_API_KEY: str = ""
    ELEVENLABS_AGENT_ID: str = ""

    @property
    def cors_origins(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def is_sqlite(self) -> bool:
        return self.DATABASE_URL.startswith("sqlite")

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT.strip().lower() == "production"

    @model_validator(mode="after")
    def validate_production_configuration(self):
        """Fail fast instead of signing production JWTs with a public default."""
        if self.is_production:
            if (
                not self.SECRET_KEY
                or self.SECRET_KEY == DEV_SECRET_KEY
                or self.SECRET_KEY.startswith("replace-with-")
                or len(self.SECRET_KEY) < 32
            ):
                raise ValueError(
                    "Production requires SECRET_KEY to be a unique random value of at least 32 characters"
                )
            if "DEMO_DATA" not in self.model_fields_set:
                self.DEMO_DATA = False
            elif self.DEMO_DATA:
                raise ValueError("DEMO_DATA must be false in production; demo accounts and sample records are not production data")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
