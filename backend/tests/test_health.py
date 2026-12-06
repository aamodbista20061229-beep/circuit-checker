"""Tests for compatibility health, versioned /api/v1 endpoints, and request IDs."""

from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import app, create_app

# Preserve direct module-level TestClient coverage on default app
default_client = TestClient(app)


def test_health_endpoint() -> None:
    response = default_client.get("/health")
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["service"] == "circuit-checker-backend"
    assert "version" in payload
    assert "X-Request-ID" in response.headers


def test_api_health_endpoint() -> None:
    response = default_client.get("/api/health")
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["service"] == "circuit-checker-backend"
    assert "X-Request-ID" in response.headers


def test_v1_health_endpoint(client: TestClient) -> None:
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    payload = response.json()
    assert payload == {
        "status": "ok",
        "service": "circuit-checker-backend",
        "environment": "test",
        "version": "0.1.0",
        "api_version": "v1",
    }


def test_v1_info_endpoint(client: TestClient) -> None:
    response = client.get("/api/v1/info")
    assert response.status_code == 200
    payload = response.json()
    assert payload == {
        "name": "Circuit Builder API",
        "service": "circuit-checker-backend",
        "version": "0.1.0",
        "environment": "test",
        "api_prefix": "/api/v1",
        "docs_enabled": True,
    }


def test_openapi_title_matches_circuit_builder_api(client: TestClient) -> None:
    response = client.get("/openapi.json")
    assert response.status_code == 200
    spec = response.json()
    assert spec["info"]["title"] == "Circuit Builder API"
    assert "/api/v1/health" in spec["paths"]
    assert "/api/v1/info" in spec["paths"]


def test_production_disables_docs_when_default() -> None:
    prod_app = create_app(
        Settings(
            _env_file=None,
            app_env="production",
            cors_origins=["https://app.example.com"],
        )
    )
    with TestClient(prod_app) as prod_client:
        assert prod_client.get("/openapi.json").status_code == 404
        assert prod_client.get("/api/v1/health").status_code == 200


def test_request_id_echoes_valid_header_and_rejects_malformed(client: TestClient) -> None:
    valid_id = "req-trace_01.abc"
    ok_resp = client.get("/api/v1/health", headers={"X-Request-ID": valid_id})
    assert ok_resp.status_code == 200
    assert ok_resp.headers["X-Request-ID"] == valid_id

    malformed_resp = client.get(
        "/api/v1/health",
        headers={"X-Request-ID": "bad header with spaces;drop"},
    )
    assert malformed_resp.status_code == 200
    generated = malformed_resp.headers["X-Request-ID"]
    assert generated != "bad header with spaces;drop"
    assert len(generated) == 32
    assert generated.isalnum()
