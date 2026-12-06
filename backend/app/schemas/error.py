"""Structured API error response schemas."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class ErrorDetail(BaseModel):
    """Sanitized field-level or contextual error entry."""

    model_config = ConfigDict(extra="forbid")

    field: str | None = None
    message: str
    type: str | None = None


class ErrorBody(BaseModel):
    """Consistent error payload envelope body."""

    model_config = ConfigDict(extra="forbid")

    code: str
    message: str
    severity: Literal["warning", "error", "critical"] = "error"
    request_id: str | None = None
    suggestion: str | None = None
    details: list[ErrorDetail] = Field(default_factory=list)


class ErrorResponse(BaseModel):
    """Top-level structured error response returned by exception handlers."""

    model_config = ConfigDict(extra="forbid")

    error: ErrorBody
