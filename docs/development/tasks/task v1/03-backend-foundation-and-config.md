# Task: Backend Foundation and Configuration

## 1. Metadata
- **Task ID**: `03-backend-foundation-and-config`
- **Roadmap Phase**: Step 2 — Backend foundational package and configuration
- **Specification Source**: `docs/details/c SYSTEM ARCHITECTURE.md` (Sections 3.1, 10.4, 11.1, 17, 18), `docs/details/d CORE ENGINE DESIGN.md` (Sections 21.1, 25, 27)
- **Status**: completed

## 2. Objective
Establish the foundational Python + FastAPI backend architecture for Circuit Builder (`Circuit Builder API`) with:
1. Clean modular package separation (`app/core/`, `app/schemas/`, `app/api/`, `app/main.py`).
2. Centralized Pydantic Settings configuration supporting both comma-separated and JSON-list `CORS_ORIGINS` before default JSON decoding, case-insensitive `LOG_LEVEL`, environment modes, and production safety checks.
3. Versioned `/api/v1` router foundation alongside backward-compatible `/health` and `/api/health` endpoints preserving `service: "circuit-checker-backend"`.
4. Centralized structured error handling (`ErrorResponse`) that never leaks stack traces, secrets, API keys, passwords, or sensitive raw request inputs.
5. Centralized non-duplicated logging with lightweight request-ID middleware validating incoming `X-Request-ID` headers.
6. Pytest configuration, shared fixtures, and unit/API tests.

## 3. Scope Boundaries
- **In scope**: `backend/requirements.txt` (`pydantic-settings`), `backend/pyproject.toml`, `backend/app/core/*`, `backend/app/schemas/*`, `backend/app/api/*`, `backend/app/main.py`, `backend/tests/*`, `.env.example`, `docs/development/tasks/03-backend-foundation-and-config.md`, `docs/development/PROGRESS.md`.
- **Out of scope**: Circuit connectivity/Union-Find, netlist generation, MNA/DC/AC/Transient solvers, ngspice, WebSockets, databases, Gemini API integration, frontend changes, Docker config changes, and `docs/details/*` edits.

## 4. Acceptance Criteria
- [x] `backend/app/` cleanly separates `core/` (`config`, `logging`, `exceptions`), `schemas/`, `api/`, and `main.py` app factory without premature domain modules.
- [x] `Settings` uses `Circuit Builder API` as default `app_name`, parses both CSV and JSON-list `CORS_ORIGINS` before JSON decoding, normalizes `LOG_LEVEL`, and validates production safety rules.
- [x] `GET /health`, `GET /api/health`, `GET /api/v1/health`, and `GET /api/v1/info` return `200` with `service: "circuit-checker-backend"` on health responses and valid `X-Request-ID` headers.
- [x] `404`, `422`, `AppError`, and `500` responses return structured `ErrorResponse` JSON without exposing stack traces, secrets, API keys, passwords, or sensitive raw request inputs.
- [x] Centralized logging avoids duplicated request/application log lines and rejects malformed incoming `X-Request-ID` headers.
- [x] Complete `pytest -v` test suite passes inside the Docker `backend` container, and Vite proxy `/api/health` + direct `/health` remain working.
- [x] `docs/details/*`, `frontend/*`, `compose.yaml`, and `backend/Dockerfile` remain untouched.
