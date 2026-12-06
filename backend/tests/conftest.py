"""Shared pytest fixtures for Circuit Builder API tests."""

from collections.abc import Iterator

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from app.core.config import Settings, get_settings
from app.main import create_app


@pytest.fixture(autouse=True)
def reset_settings_cache() -> Iterator[None]:
    """Ensure cached Settings do not leak across test cases."""
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


@pytest.fixture
def test_settings() -> Settings:
    """Provide deterministic test-mode application settings."""
    return Settings(
        app_env="test",
        log_level="INFO",
        cors_origins=["http://localhost:5173"],
    )


@pytest.fixture
def test_app(test_settings: Settings) -> FastAPI:
    """Provide a fresh FastAPI application instance configured for tests."""
    return create_app(test_settings)


@pytest.fixture
def client(test_app: FastAPI) -> Iterator[TestClient]:
    """Provide an HTTP TestClient against the configured test app."""
    with TestClient(test_app) as test_client:
        yield test_client
