"""Shared pytest fixtures for Circuit Builder API tests."""

from collections.abc import Iterator
import os
from pathlib import Path

# Route all test database operations to an isolated temporary SQLite database
# to avoid colliding with uvicorn's process lock on /app/data/circuit_builder.db
TEST_DB_PATH = Path("/tmp/test_circuit_builder.db")
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB_PATH}"

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from app.core.config import Settings, get_settings
from app.db.models import Base
from app.db.session import create_db_engine, reset_db_engines
from app.main import create_app


@pytest.fixture(scope="session", autouse=True)
def setup_test_database() -> Iterator[None]:
    """Ensure test database exists with full schema before any tests run."""
    if TEST_DB_PATH.exists():
        try:
            TEST_DB_PATH.unlink()
        except OSError:
            pass
    for ext in [".process.lock", "-wal", "-shm"]:
        p = Path(f"{TEST_DB_PATH}{ext}")
        if p.exists():
            try:
                p.unlink()
            except OSError:
                pass

    engine = create_db_engine(f"sqlite:///{TEST_DB_PATH}")
    Base.metadata.create_all(bind=engine)
    engine.dispose()
    reset_db_engines()
    yield
    reset_db_engines()


@pytest.fixture(autouse=True)
def reset_settings_cache() -> Iterator[None]:
    """Ensure cached Settings and DB engines do not leak across test cases."""
    get_settings.cache_clear()
    reset_db_engines()
    yield
    get_settings.cache_clear()
    reset_db_engines()


@pytest.fixture
def test_settings() -> Settings:
    """Provide deterministic test-mode application settings."""
    return Settings(
        app_env="test",
        log_level="INFO",
        cors_origins=["http://localhost:5173"],
        database_url=f"sqlite:///{TEST_DB_PATH}",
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
