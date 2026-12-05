"""Minimal FastAPI placeholder for Docker development environment verification."""

import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware


def _parse_cors_origins(raw_origins: str) -> list[str]:
    return [origin.strip() for origin in raw_origins.split(",") if origin.strip()]


app_env = os.getenv("APP_ENV", "development")
cors_origins = _parse_cors_origins(os.getenv("CORS_ORIGINS", "http://localhost:5173"))

app = FastAPI(
    title="Circuit Checker API",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _health_payload() -> dict[str, str]:
    return {
        "status": "ok",
        "service": "circuit-checker-backend",
        "environment": app_env,
    }


@app.get("/health")
def health() -> dict[str, str]:
    """Direct health check endpoint for container and local verification."""
    return _health_payload()


@app.get("/api/health")
def api_health() -> dict[str, str]:
    """API-prefixed health endpoint for frontend /api proxy verification."""
    return _health_payload()
