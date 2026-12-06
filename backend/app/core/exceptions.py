"""Centralized application exceptions and FastAPI error handlers."""

import logging
from typing import Any, Literal

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.logging import request_id_var
from app.schemas.error import ErrorBody, ErrorDetail, ErrorResponse

logger = logging.getLogger("circuit_checker.exceptions")

SENSITIVE_FIELD_MARKERS = (
    "password",
    "passwd",
    "secret",
    "token",
    "api_key",
    "apikey",
    "authorization",
    "cookie",
    "credential",
)

HTTP_STATUS_CODES: dict[int, str] = {
    400: "BAD_REQUEST",
    401: "UNAUTHORIZED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    405: "METHOD_NOT_ALLOWED",
    409: "CONFLICT",
    422: "VALIDATION_ERROR",
    429: "RATE_LIMITED",
}


class AppError(Exception):
    """Base structured application error mapped cleanly to HTTP ErrorResponse."""

    def __init__(
        self,
        message: str,
        *,
        code: str = "APPLICATION_ERROR",
        status_code: int = 400,
        severity: Literal["warning", "error", "critical"] = "error",
        suggestion: str | None = None,
        details: list[ErrorDetail] | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code
        self.severity = severity
        self.suggestion = suggestion
        self.details = details or []


class BadRequestError(AppError):
    """Error raised when a request violates application input rules."""

    def __init__(
        self,
        message: str,
        *,
        code: str = "BAD_REQUEST",
        suggestion: str | None = None,
        details: list[ErrorDetail] | None = None,
    ) -> None:
        super().__init__(
            message,
            code=code,
            status_code=400,
            severity="error",
            suggestion=suggestion,
            details=details,
        )


class NotFoundError(AppError):
    """Error raised when a requested resource does not exist."""

    def __init__(
        self,
        message: str = "Requested resource was not found.",
        *,
        code: str = "NOT_FOUND",
        suggestion: str | None = None,
    ) -> None:
        super().__init__(
            message,
            code=code,
            status_code=404,
            severity="warning",
            suggestion=suggestion,
        )


class ConfigurationError(AppError):
    """Error raised when server configuration is invalid."""

    def __init__(self, message: str = "Server configuration error.") -> None:
        super().__init__(
            message,
            code="CONFIGURATION_ERROR",
            status_code=500,
            severity="critical",
        )


def _current_request_id(request: Request) -> str | None:
    req_id = getattr(request.state, "request_id", None)
    if isinstance(req_id, str) and req_id:
        return req_id
    ctx_id = request_id_var.get()
    return ctx_id if ctx_id and ctx_id != "-" else None


def _is_sensitive_field(field_path: str) -> bool:
    lowered = field_path.lower()
    return any(marker in lowered for marker in SENSITIVE_FIELD_MARKERS)


def _sanitize_validation_errors(errors: list[dict[str, Any]]) -> list[ErrorDetail]:
    """Convert Pydantic validation errors without exposing raw inputs or secrets."""
    sanitized: list[ErrorDetail] = []
    for err in errors:
        loc = err.get("loc", ())
        field_path = ".".join(str(part) for part in loc) if loc else None
        raw_msg = str(err.get("msg", "Invalid input value."))
        if field_path and _is_sensitive_field(field_path):
            safe_msg = "Invalid value for sensitive field."
        else:
            safe_msg = raw_msg
        sanitized.append(
            ErrorDetail(
                field=field_path,
                message=safe_msg,
                type=str(err.get("type")) if err.get("type") else None,
            )
        )
    return sanitized


def _error_json_response(
    *,
    status_code: int,
    code: str,
    message: str,
    request: Request,
    severity: Literal["warning", "error", "critical"] = "error",
    suggestion: str | None = None,
    details: list[ErrorDetail] | None = None,
) -> JSONResponse:
    req_id = _current_request_id(request)
    payload = ErrorResponse(
        error=ErrorBody(
            code=code,
            message=message,
            severity=severity,
            request_id=req_id,
            suggestion=suggestion,
            details=details or [],
        )
    )
    headers = {"X-Request-ID": req_id} if req_id else None
    return JSONResponse(status_code=status_code, content=payload.model_dump(), headers=headers)


def register_exception_handlers(app: FastAPI) -> None:
    """Register centralized exception handlers on the FastAPI application."""

    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, exc: AppError) -> JSONResponse:
        log_fn = logger.error if exc.status_code >= 500 else logger.warning
        log_fn("AppError [%s] on %s %s: %s", exc.code, request.method, request.url.path, exc.message)
        safe_details = [
            ErrorDetail(
                field=d.field,
                message=(
                    "Invalid value for sensitive field."
                    if d.field and _is_sensitive_field(d.field)
                    else d.message
                ),
                type=d.type,
            )
            for d in exc.details
        ]
        return _error_json_response(
            status_code=exc.status_code,
            code=exc.code,
            message=exc.message,
            request=request,
            severity=exc.severity,
            suggestion=exc.suggestion,
            details=safe_details,
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        details = _sanitize_validation_errors(list(exc.errors()))
        logger.warning(
            "Validation error on %s %s (%d field issue(s))",
            request.method,
            request.url.path,
            len(details),
        )
        return _error_json_response(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Request validation failed.",
            request=request,
            severity="error",
            suggestion="Verify request parameters and payload fields against the API schema.",
            details=details,
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_exception(
        request: Request, exc: StarletteHTTPException
    ) -> JSONResponse:
        code = HTTP_STATUS_CODES.get(exc.status_code, f"HTTP_{exc.status_code}")
        message = (
            exc.detail
            if isinstance(exc.detail, str) and exc.status_code < 500
            else "Request could not be completed."
        )
        logger.warning(
            "HTTP %d [%s] on %s %s",
            exc.status_code,
            code,
            request.method,
            request.url.path,
        )
        return _error_json_response(
            status_code=exc.status_code,
            code=code,
            message=message,
            request=request,
            severity="warning" if exc.status_code < 500 else "error",
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_exception(
        request: Request, exc: Exception
    ) -> JSONResponse:
        req_id = _current_request_id(request)
        token = request_id_var.set(req_id) if req_id else None
        try:
            logger.exception(
                "Unhandled internal exception on %s %s",
                request.method,
                request.url.path,
            )
        finally:
            if token is not None:
                request_id_var.reset(token)
        return _error_json_response(
            status_code=500,
            code="INTERNAL_SERVER_ERROR",
            message="An unexpected internal error occurred.",
            request=request,
            severity="critical",
        )
