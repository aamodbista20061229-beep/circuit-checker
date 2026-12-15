"""FastAPI application factory and ASGI entry point for Circuit Builder API."""

from contextlib import asynccontextmanager
import logging
import time
from typing import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.api.health import compat_health_router
from app.api.router import build_api_v1_router
from app.core.config import Settings, get_settings
from app.core.exceptions import register_exception_handlers
from app.core.logging import configure_logging, normalize_request_id, request_id_var
from app.core.process_lock import acquire_process_lock, get_lock_path_for_database_url, release_process_lock

logger = logging.getLogger("circuit_checker.http")
HEALTH_QUIET_PATHS = {"/health", "/api/health", "/api/v1/health"}


class RequestContextMiddleware:
    """Lightweight ASGI middleware for validated request IDs and single-line access logs."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        raw_req_id: str | None = None
        for header_name, header_value in scope.get("headers", ()):
            if header_name.lower() == b"x-request-id":
                raw_req_id = header_value.decode("latin-1", errors="ignore")
                break

        request_id = normalize_request_id(raw_req_id)
        scope.setdefault("state", {})["request_id"] = request_id
        token = request_id_var.set(request_id)

        start_time = time.perf_counter()
        status_code = 500
        method = scope.get("method", "GET")
        path = scope.get("path", "/")

        async def send_with_request_id(message: Message) -> None:
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = message["status"]
                headers = list(message.get("headers", ()))
                headers = [
                    (k, v) for k, v in headers if k.lower() != b"x-request-id"
                ]
                headers.append((b"x-request-id", request_id.encode("ascii")))
                message = {**message, "headers": headers}
            await send(message)

        try:
            await self.app(scope, receive, send_with_request_id)
        finally:
            duration_ms = (time.perf_counter() - start_time) * 1000.0
            log_fn = (
                logger.debug
                if path in HEALTH_QUIET_PATHS and status_code < 400
                else logger.info
            )
            log_fn("%s %s -> %d (%.2f ms)", method, path, status_code, duration_ms)
            request_id_var.reset(token)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Emit concise startup and shutdown lifecycle log messages."""
    settings: Settings = app.state.settings
    app_logger = logging.getLogger("circuit_checker.app")
    app_logger.info(
        "Starting %s v%s (env=%s, api_prefix=%s)",
        settings.app_name,
        settings.app_version,
        settings.app_env,
        settings.api_v1_prefix,
    )
    lock_path = get_lock_path_for_database_url(settings.database_url)
    lock_fd = None
    if lock_path is not None:
        try:
            lock_fd = acquire_process_lock(lock_path)
            app.state.process_lock_fd = lock_fd
        except Exception as exc:
            app_logger.critical("Failed to acquire single-process database lock: %s", exc)
            raise

    # Mark any interrupted agent tasks as failed on server restart
    try:
        from app.db.models import AgentTask
        from app.db.session import get_session_factory
        factory = get_session_factory()
        with factory() as db:
            db.query(AgentTask).filter(AgentTask.status.in_(["planning", "executing"])).update(
                {"status": "failed", "error_code": "SERVER_RESTARTED", "error_message": "Server restarted while task was in progress"},
                synchronize_session=False,
            )
            db.commit()
    except Exception as exc:
        app_logger.warning("Could not reset interrupted agent tasks: %s", exc)

    try:
        yield
    finally:
        if lock_fd is not None:
            release_process_lock(lock_fd)
            app.state.process_lock_fd = None
        app_logger.info("Shutting down %s", settings.app_name)


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build and configure the FastAPI application instance."""
    resolved_settings = settings or get_settings()
    configure_logging(resolved_settings.log_level)

    docs_url = "/docs" if resolved_settings.enable_docs else None
    redoc_url = "/redoc" if resolved_settings.enable_docs else None
    openapi_url = "/openapi.json" if resolved_settings.enable_docs else None

    application = FastAPI(
        title=resolved_settings.app_name,
        version=resolved_settings.app_version,
        debug=bool(resolved_settings.debug),
        docs_url=docs_url,
        redoc_url=redoc_url,
        openapi_url=openapi_url,
        lifespan=lifespan,
    )
    application.state.settings = resolved_settings
    application.dependency_overrides[get_settings] = lambda: resolved_settings

    application.add_middleware(
        CORSMiddleware,
        allow_origins=resolved_settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    application.add_middleware(RequestContextMiddleware)

    register_exception_handlers(application)

    application.include_router(compat_health_router)
    application.include_router(
        build_api_v1_router(),
        prefix=resolved_settings.api_v1_prefix,
    )

    return application


app = create_app()
