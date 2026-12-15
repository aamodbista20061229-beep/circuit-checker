"""Tests for centralized Pydantic Settings configuration."""

import pytest
from pydantic import ValidationError

from app.core.config import Settings, get_settings


def test_default_settings_identity_and_legacy_service(monkeypatch: pytest.MonkeyPatch) -> None:
    for var in (
        "APP_NAME",
        "APP_VERSION",
        "APP_ENV",
        "DEBUG",
        "LOG_LEVEL",
        "API_V1_PREFIX",
        "CORS_ORIGINS",
        "ENABLE_DOCS",
    ):
        monkeypatch.delenv(var, raising=False)

    settings = Settings(_env_file=None)
    assert settings.app_name == "Circuit Builder API"
    assert settings.service_name == "circuit-checker-backend"
    assert settings.app_env == "development"
    assert settings.debug is True
    assert settings.enable_docs is True
    assert settings.log_level == "INFO"
    assert settings.api_v1_prefix == "/api/v1"
    assert settings.cors_origins == ["http://localhost:5173"]


def test_cors_origins_parses_csv_from_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CORS_ORIGINS", "http://localhost:5173, https://example.com ")
    settings = Settings(_env_file=None)
    assert settings.cors_origins == ["http://localhost:5173", "https://example.com"]


def test_cors_origins_parses_single_string_without_json_decode_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("CORS_ORIGINS", "http://localhost:5173")
    settings = Settings(_env_file=None)
    assert settings.cors_origins == ["http://localhost:5173"]


def test_cors_origins_parses_json_array_from_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(
        "CORS_ORIGINS", '["http://localhost:5173", "http://127.0.0.1:5173"]'
    )
    settings = Settings(_env_file=None)
    assert settings.cors_origins == ["http://localhost:5173", "http://127.0.0.1:5173"]


def test_invalid_json_cors_origins_raises_validation_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("CORS_ORIGINS", '["http://localhost:5173"')
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_log_level_normalizes_case_insensitively(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("LOG_LEVEL", "debug")
    settings = Settings(_env_file=None)
    assert settings.log_level == "DEBUG"


def test_invalid_log_level_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("LOG_LEVEL", "verbose")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_api_prefix_normalized_and_validated() -> None:
    settings = Settings(_env_file=None, api_v1_prefix="/api/v1/")
    assert settings.api_v1_prefix == "/api/v1"

    with pytest.raises(ValidationError):
        Settings(_env_file=None, api_v1_prefix="api/v1")


def test_production_defaults_and_safety_guards() -> None:
    prod_settings = Settings(
        _env_file=None,
        app_env="production",
        cors_origins=["https://app.example.com"],
    )
    assert prod_settings.debug is False
    assert prod_settings.enable_docs is False

    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            app_env="production",
            cors_origins=["*"],
        )

    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            app_env="production",
            debug=True,
            cors_origins=["https://app.example.com"],
        )


def test_get_settings_caches_and_clears(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "test")
    first = get_settings()
    second = get_settings()
    assert first is second
    get_settings.cache_clear()
    monkeypatch.setenv("APP_ENV", "development")
    third = get_settings()
    assert third.app_env == "development"


def test_gemini_model_configuration_defaults_and_env_overrides(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings = Settings(_env_file=None)
    assert settings.gemini_model == "gemini-3.8-flash"
    assert settings.gemini_fallback_model == "gemini-3.5-flash-lite"

    monkeypatch.setenv("GEMINI_MODEL", "custom-model-id")
    monkeypatch.setenv("GEMINI_FALLBACK_MODEL", "custom-fallback-id")
    custom_settings = Settings(_env_file=None)
    assert custom_settings.gemini_model == "custom-model-id"
    assert custom_settings.gemini_fallback_model == "custom-fallback-id"
