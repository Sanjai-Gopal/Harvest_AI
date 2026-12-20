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
    JWT_SECRET_KEY: str = ""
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
    S3_BUCKET_NAME: str = ""
    S3_ACCESS_KEY: str = ""
    S3_ACCESS_KEY_ID: str = ""
    S3_SECRET_KEY: str = ""
    S3_SECRET_ACCESS_KEY: str = ""
    S3_REGION: str = "ap-south-1"

    REDIS_URL: str = ""
    RATE_LIMIT_ENABLED: bool = True
    RATE_LIMIT_PER_MINUTE: int = 120
    AUTH_RATE_LIMIT_PER_MINUTE: int = 20

    SEED_ON_STARTUP: bool = True
    DEMO_DATA: bool = True

    # Google Sign-In & Gemini LLM & Agmarknet integrations
    GOOGLE_CLIENT_ID: str = ""
    LLM_API_KEY: str = ""
    GEMINI_API_KEY: str = ""
    GOOGLE_API_KEY: str = ""
    GEMINI_API: str = ""
    LLM_MODEL: str = "gemini-2.5-flash"
    AGMARKNET_API_KEY: str = ""
    AGMARKNET_RESOURCE_ID: str = "9ef84268-d588-465a-a308-a864a43d0070"

    # Optional SMS / OTP providers (Twilio, Fast2SMS, MSG91) & AWS Cognito
    TWILIO_ACCOUNT_SID: str = ""
    TWILIO_API_KEY_SID: str = ""
    TWILIO_AUTH_TOKEN: str = ""
    TWILIO_VERIFY_SERVICE_SID: str = ""
    TWILIO_FROM_NUMBER: str = ""
    FAST2SMS_API_KEY: str = ""
    MSG91_AUTH_KEY: str = ""
    MSG91_TEMPLATE_ID: str = ""
    COGNITO_USER_POOL_ID: str = ""
    COGNITO_CLIENT_ID: str = ""
    COGNITO_CLIENT_SECRET: str = ""
    COGNITO_DOMAIN: str = ""
    COGNITO_REGION: str = "ap-south-1"
    AWS_SNS_SMS_ENABLED: bool = False
    FIREBASE_WEB_API_KEY: str = ""
    FIREBASE_AUTH_DOMAIN: str = ""
    FIREBASE_PROJECT_ID: str = ""
    FIREBASE_APP_ID: str = ""

    # Optional Hugging Face assistant adapter. When empty, the deterministic
    # database-grounded assistant is used.
    HF_API_TOKEN: str = ""
    HF_MODEL_ID: str = ""

    # ElevenLabs credentials stay on the backend and are never exposed to Vite.
    ELEVENLABS_API_KEY: str = ""
    ELEVENLABS_AGENT_ID: str = ""
    ELEVENLABS_AGENT_SECRET: str = ""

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
        """Normalize aliases and fail fast instead of signing production JWTs with a public default."""
        if (not self.SECRET_KEY or self.SECRET_KEY == DEV_SECRET_KEY) and self.JWT_SECRET_KEY:
            self.SECRET_KEY = self.JWT_SECRET_KEY
        if not self.LLM_API_KEY:
            self.LLM_API_KEY = self.GEMINI_API_KEY or self.GOOGLE_API_KEY or self.GEMINI_API or ""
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
