"""Health check and backend metadata endpoints."""

from fastapi import APIRouter, Depends

from app.core.config import Settings, get_settings
from app.schemas.common import ApiInfoResponse, HealthResponse

compat_health_router = APIRouter(tags=["health"])
v1_health_router = APIRouter(tags=["health"])


def _build_health_response(
    settings: Settings, *, api_version: str | None = None
) -> HealthResponse:
    return HealthResponse(
        status="ok",
        service=settings.service_name,
        environment=settings.app_env,
        version=settings.app_version,
        api_version=api_version,
    )


@compat_health_router.get("/health", response_model=HealthResponse)
def health(settings: Settings = Depends(get_settings)) -> HealthResponse:
    """Direct health check endpoint for container and local verification."""
    return _build_health_response(settings)


@compat_health_router.get("/api/health", response_model=HealthResponse)
def api_health(settings: Settings = Depends(get_settings)) -> HealthResponse:
    """API-prefixed health check endpoint for frontend Vite /api proxy."""
    return _build_health_response(settings)


@v1_health_router.get("/health", response_model=HealthResponse)
def v1_health(settings: Settings = Depends(get_settings)) -> HealthResponse:
    """Versioned v1 health check endpoint."""
    return _build_health_response(settings, api_version="v1")


@v1_health_router.get("/info", response_model=ApiInfoResponse)
def v1_info(settings: Settings = Depends(get_settings)) -> ApiInfoResponse:
    """Return non-sensitive API metadata and runtime configuration summary."""
    return ApiInfoResponse(
        name=settings.app_name,
        service=settings.service_name,
        version=settings.app_version,
        environment=settings.app_env,
        api_prefix=settings.api_v1_prefix,
        docs_enabled=bool(settings.enable_docs),
    )
