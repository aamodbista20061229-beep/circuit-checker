"""Centralized environment-based configuration for Circuit Builder API."""

from functools import lru_cache
import json
from typing import Annotated, Any, Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

VALID_LOG_LEVELS = {"DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"}


class Settings(BaseSettings):
    """Typed application configuration loaded from environment variables."""

    app_name: str = "Circuit Builder API"
    app_version: str = "0.1.0"
    service_name: str = "circuit-checker-backend"
    app_env: Literal["development", "test", "production"] = "development"
    debug: bool | None = None
    log_level: str = "INFO"
    api_v1_prefix: str = "/api/v1"
    cors_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["http://localhost:5173"]
    )
    enable_docs: bool | None = None
    database_url: str = "sqlite:////app/data/circuit_builder.db"

    # Gemini & Autonomous Agent configuration
    gemini_api_key: str | None = None
    gemini_model: str = "gemini-3.8-flash"
    gemini_fallback_model: str | None = "gemini-3.5-flash-lite"
    agent_max_turns: int = 10
    agent_step_timeout_seconds: int = 60
    agent_task_ttl_seconds: int = 7200

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    @field_validator("log_level", mode="before")
    @classmethod
    def normalize_log_level(cls, value: Any) -> str:
        if not isinstance(value, str) or not value.strip():
            raise ValueError("LOG_LEVEL must be a non-empty string.")
        normalized = value.strip().upper()
        if normalized not in VALID_LOG_LEVELS:
            allowed = ", ".join(sorted(VALID_LOG_LEVELS))
            raise ValueError(f"Invalid LOG_LEVEL '{value}'. Must be one of: {allowed}.")
        return normalized

    @field_validator("api_v1_prefix", mode="before")
    @classmethod
    def validate_api_prefix(cls, value: Any) -> str:
        if not isinstance(value, str) or not value.strip():
            raise ValueError("API_V1_PREFIX must be a non-empty path starting with '/'.")
        cleaned = value.strip()
        if not cleaned.startswith("/"):
            raise ValueError("API_V1_PREFIX must start with '/'.")
        if len(cleaned) > 1 and cleaned.endswith("/"):
            cleaned = cleaned.rstrip("/")
        return cleaned

    @field_validator("cors_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: Any) -> list[str]:
        """Support both comma-separated strings and JSON arrays for CORS_ORIGINS."""
        if value is None:
            return []
        if isinstance(value, str):
            raw = value.strip()
            if not raw:
                return []
            if raw.startswith("["):
                try:
                    parsed = json.loads(raw)
                except json.JSONDecodeError as exc:
                    raise ValueError(
                        "CORS_ORIGINS looks like JSON but could not be decoded."
                    ) from exc
                if not isinstance(parsed, list) or not all(
                    isinstance(item, str) for item in parsed
                ):
                    raise ValueError(
                        "JSON CORS_ORIGINS must be a list of origin strings."
                    )
                return [item.strip() for item in parsed if item.strip()]
            return [origin.strip() for origin in raw.split(",") if origin.strip()]
        if isinstance(value, (list, tuple)):
            if not all(isinstance(item, str) for item in value):
                raise ValueError("CORS_ORIGINS items must be strings.")
            return [item.strip() for item in value if item.strip()]
        raise ValueError("CORS_ORIGINS must be a comma-separated string or list of strings.")

    @model_validator(mode="after")
    def validate_environment_defaults(self) -> "Settings":
        if self.debug is None:
            self.debug = self.app_env == "development"

        if self.enable_docs is None:
            self.enable_docs = self.app_env != "production"

        if self.app_env == "production":
            if self.debug:
                raise ValueError("DEBUG must be False when APP_ENV is 'production'.")
            if "*" in self.cors_origins:
                raise ValueError(
                    "Wildcard '*' in CORS_ORIGINS is not allowed in production."
                )

        return self


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
