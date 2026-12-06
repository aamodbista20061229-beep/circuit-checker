"""Tests for structured exception handling, validation redaction, and logging."""

import logging

from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import BaseModel
import pytest

from app.core.config import Settings
from app.core.exceptions import BadRequestError, NotFoundError
from app.main import create_app


class _ProbePayload(BaseModel):
    count: int
    api_key: str
    password: str


def _create_probe_app() -> FastAPI:
    probe_app = create_app(
        Settings(
            _env_file=None,
            app_env="test",
            log_level="INFO",
            cors_origins=["http://localhost:5173"],
        )
    )

    @probe_app.post("/_probe/validate")
    def validate_probe(payload: _ProbePayload) -> dict[str, int]:
        return {"count": payload.count}

    @probe_app.get("/_probe/bad-request")
    def bad_request_probe() -> None:
        raise BadRequestError(
            "Unsupported circuit parameter.",
            code="INVALID_PARAMETER",
            suggestion="Use a positive numerical value.",
        )

    @probe_app.get("/_probe/not-found")
    def not_found_probe() -> None:
        raise NotFoundError("Component R99 was not found.")

    @probe_app.get("/_probe/crash")
    def crash_probe() -> None:
        raise RuntimeError("INTERNAL_DB_SECRET=top-secret-password-xyz")

    return probe_app


def test_not_found_returns_structured_error_envelope(client: TestClient) -> None:
    response = client.get("/api/v1/does-not-exist", headers={"X-Request-ID": "trace-404"})
    assert response.status_code == 404
    assert response.headers["X-Request-ID"] == "trace-404"
    body = response.json()
    assert body["error"]["code"] == "NOT_FOUND"
    assert body["error"]["request_id"] == "trace-404"
    assert body["error"]["severity"] == "warning"


def test_validation_error_sanitizes_raw_inputs_and_secrets() -> None:
    probe_app = _create_probe_app()
    secret_key = "AIzaSySecretTestKey123456"
    secret_pw = "SuperSecretPass!999"

    with TestClient(probe_app) as probe_client:
        response = probe_client.post(
            "/_probe/validate",
            json={
                "count": "not-an-int",
                "api_key": secret_key,
                "password": 12345,
            },
        )

    assert response.status_code == 422
    raw_text = response.text
    assert secret_key not in raw_text
    assert secret_pw not in raw_text
    assert "12345" not in raw_text
    assert "not-an-int" not in raw_text

    body = response.json()
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert body["error"]["request_id"] == response.headers["X-Request-ID"]
    fields = {item["field"]: item for item in body["error"]["details"]}
    assert "body.count" in fields
    assert "body.password" in fields
    assert fields["body.password"]["message"] == "Invalid value for sensitive field."


def test_custom_app_errors_serialize_consistently() -> None:
    probe_app = _create_probe_app()
    with TestClient(probe_app) as probe_client:
        bad_resp = probe_client.get("/_probe/bad-request")
        assert bad_resp.status_code == 400
        assert bad_resp.json()["error"]["code"] == "INVALID_PARAMETER"
        assert bad_resp.json()["error"]["suggestion"] == "Use a positive numerical value."

        missing_resp = probe_client.get("/_probe/not-found")
        assert missing_resp.status_code == 404
        assert missing_resp.json()["error"]["code"] == "NOT_FOUND"


def test_unhandled_exception_hides_traceback_and_secrets(
    capsys: pytest.CaptureFixture[str],
) -> None:
    probe_app = _create_probe_app()
    with TestClient(probe_app, raise_server_exceptions=False) as probe_client:
        response = probe_client.get(
            "/_probe/crash",
            headers={"X-Request-ID": "trace-500"},
        )

    assert response.status_code == 500
    assert response.headers["X-Request-ID"] == "trace-500"
    assert "top-secret-password-xyz" not in response.text
    assert "Traceback" not in response.text
    assert "RuntimeError" not in response.text

    body = response.json()
    assert body == {
        "error": {
            "code": "INTERNAL_SERVER_ERROR",
            "message": "An unexpected internal error occurred.",
            "severity": "critical",
            "request_id": "trace-500",
            "suggestion": None,
            "details": [],
        }
    }
    captured = capsys.readouterr()
    assert "Unhandled internal exception" in captured.out


def test_uvicorn_access_logger_silenced_to_prevent_duplicate_logs() -> None:
    _create_probe_app()
    uvicorn_access = logging.getLogger("uvicorn.access")
    assert uvicorn_access.level == logging.WARNING
    assert uvicorn_access.propagate is False
