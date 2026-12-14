"""Database engine, SQLite PRAGMA configuration, and session dependency."""

from collections.abc import Generator
from pathlib import Path

from sqlalchemy import Engine, create_engine, event
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import NullPool

from app.core.config import get_settings


def _configure_sqlite(dbapi_connection, _connection_record) -> None:
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.execute("PRAGMA journal_mode=WAL")
    cursor.execute("PRAGMA busy_timeout=5000")
    cursor.close()


def create_db_engine(database_url: str | None = None) -> Engine:
    """Create a SQLAlchemy engine with SQLite foreign-key and WAL support."""
    url = database_url or get_settings().database_url
    connect_args: dict[str, object] = {}
    if url.startswith("sqlite"):
        connect_args["check_same_thread"] = False
        if url.startswith("sqlite:///") and not url.startswith("sqlite:///:memory:"):
            db_path = Path(url.removeprefix("sqlite:///"))
            db_path.parent.mkdir(parents=True, exist_ok=True)

    engine = create_engine(url, connect_args=connect_args, future=True)
    if url.startswith("sqlite"):
        event.listen(engine, "connect", _configure_sqlite)
    return engine


_engine: Engine | None = None
_SessionLocal: sessionmaker[Session] | None = None


def get_engine() -> Engine:
    global _engine
    if _engine is None:
        _engine = create_db_engine()
    return _engine


def get_session_factory() -> sessionmaker[Session]:
    global _SessionLocal
    if _SessionLocal is None:
        _SessionLocal = sessionmaker(
            bind=get_engine(),
            autoflush=False,
            autocommit=False,
            expire_on_commit=False,
        )
    return _SessionLocal


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a database session."""
    db = get_session_factory()()
    try:
        yield db
    finally:
        db.close()


def _configure_mutation_sqlite(dbapi_connection, _connection_record) -> None:
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.execute("PRAGMA busy_timeout=300")
    cursor.close()


def create_mutation_engine(database_url: str | None = None) -> Engine:
    """Create a dedicated SQLAlchemy engine for mutations with NullPool, 300ms busy timeout, and autocommit isolation."""
    url = database_url or get_settings().database_url
    connect_args: dict[str, object] = {}
    if url.startswith("sqlite"):
        connect_args["check_same_thread"] = False
        connect_args["timeout"] = 0.3
        if url.startswith("sqlite:///") and not url.startswith("sqlite:///:memory:"):
            db_path = Path(url.removeprefix("sqlite:///"))
            db_path.parent.mkdir(parents=True, exist_ok=True)

    engine = create_engine(
        url,
        poolclass=NullPool,
        isolation_level=None,
        connect_args=connect_args,
        future=True,
    )
    if url.startswith("sqlite"):
        event.listen(engine, "connect", _configure_mutation_sqlite)
    return engine


_mutation_engine: Engine | None = None


def get_mutation_engine() -> Engine:
    global _mutation_engine
    if _mutation_engine is None:
        _mutation_engine = create_mutation_engine()
    return _mutation_engine


def reset_db_engines() -> None:
    """Reset cached database engines and session factories (primarily for test isolation)."""
    global _engine, _SessionLocal, _mutation_engine
    if _engine is not None:
        _engine.dispose()
        _engine = None
    _SessionLocal = None
    if _mutation_engine is not None:
        _mutation_engine.dispose()
        _mutation_engine = None

