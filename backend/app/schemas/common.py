"""Shared health and system metadata response schemas."""

from typing import Literal

from pydantic import BaseModel, ConfigDict


class HealthResponse(BaseModel):
    """Health check response preserving legacy service identifier."""

    model_config = ConfigDict(extra="forbid")

    status: Literal["ok"] = "ok"
    service: str
    environment: str
    version: str
    api_version: str | None = None


class ApiInfoResponse(BaseModel):
    """Public non-sensitive backend metadata for /api/v1/info."""

    model_config = ConfigDict(extra="forbid")

    name: str
    service: str
    version: str
    environment: str
    api_prefix: str
    docs_enabled: bool
