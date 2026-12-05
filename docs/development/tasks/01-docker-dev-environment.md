# Task: Docker Development Environment

## Objective
Prepare a cross-platform (Windows 11 and macOS) Docker Compose development environment for Circuit Checker V1 with minimal frontend and backend placeholder services, hot reloading, source bind mounts, reproducible container dependency installation, and setup documentation.

## Specification references
- `docs/details/b Frontend Description.md`
- `docs/details/c SYSTEM ARCHITECTURE.md` (Sections 2, 3, 10.4, 11, 18)
- `docs/development/ROADMAP.md` (Step 1)

## Current state
Before this task, the repository contained only specifications (`docs/details/`), development tracking (`docs/development/`), and agent instructions/skills (`AGENTS.md`, `.agents/skills/`), with no `frontend/`, `backend/`, Dockerfiles, or `compose.yaml`.

## In scope
- `compose.yaml` with `frontend` (React + TypeScript + Vite) and `backend` (Python + FastAPI) dev services
- `frontend/Dockerfile`, `frontend/.dockerignore`, `frontend/package.json`, `frontend/package-lock.json` (`npm ci`), and minimal React + TypeScript + Vite placeholder with `/api` proxy
- `backend/Dockerfile`, `backend/.dockerignore`, `backend/requirements.txt` (minimal), and minimal FastAPI app with `/health` and `/api/health` + `pytest` smoke test
- `.env.example`, `.gitignore`, `.gitattributes`, and `README.md` setup instructions

## Out of scope
- Production deployment configuration
- Circuit Checker application features, canvas UI, schemas, connectivity, solvers, ngspice, or Gemini integration
- Git initialization or GitHub remote configuration
- Modifications to `README-SETUP.txt` or anything under `docs/details/`

## Expected files
- Create: `compose.yaml`, `.env.example`, `.gitignore`, `.gitattributes`, `README.md`, `docs/development/tasks/01-docker-dev-environment.md`, `backend/Dockerfile`, `backend/.dockerignore`, `backend/requirements.txt`, `backend/app/__init__.py`, `backend/app/main.py`, `backend/tests/__init__.py`, `backend/tests/test_health.py`, `frontend/Dockerfile`, `frontend/.dockerignore`, `frontend/package.json`, `frontend/package-lock.json`, `frontend/tsconfig.json`, `frontend/vite.config.ts`, `frontend/index.html`, `frontend/src/main.tsx`, `frontend/src/App.tsx`
- Modify: `docs/development/PROGRESS.md` (post-verification)
- Do not touch: `docs/details/`, `README-SETUP.txt`, and unrelated files

## Implementation plan
1. Create root Docker Compose, environment template, ignore/line-ending files, task record, and `README.md`.
2. Create minimal backend Dockerfile, dependencies (`fastapi`, `uvicorn[standard]`, `pytest`, `httpx`), `/health` and `/api/health` endpoints, and smoke tests.
3. Create minimal frontend React + TypeScript + Vite placeholder, generate `frontend/package-lock.json` via `node:22-alpine`, and configure `npm ci` + `/api` proxy in `frontend/vite.config.ts`.
4. Build and boot containers with `docker compose`, test `/health`, `/api/health` via Vite proxy, `pytest`, and hot reload in both containers.
5. Update `docs/development/PROGRESS.md` with verified outcomes.

## Tests
- `docker compose config`
- `docker compose up --build -d`
- Direct `http://127.0.0.1:8000/health`, frontend `http://127.0.0.1:5173`, and proxied `http://127.0.0.1:5173/api/health`
- `docker compose exec backend pytest`
- Hot-reload verification for `backend/app/main.py` and `frontend/src/App.tsx`

## Acceptance criteria
- `compose.yaml` validates and builds cleanly on machines without host Python or Node.js.
- `frontend/package-lock.json` is committed and installed via `npm ci`.
- `backend/requirements.txt` contains only minimal placeholder dependencies (no `pydantic-settings`, Gemini, ngspice, or solver packages).
- `http://127.0.0.1:5173/api/health` reaches the backend health endpoint through the Vite proxy.
- Hot reloading works in both containers via bind mounts.
- `README-SETUP.txt` and `docs/details/` are untouched; Git is not initialized.

## Risks / dependencies
- Docker Desktop (Compose v2) must be running on the host machine.

## Status
Completed (verified 2026-12-05)
