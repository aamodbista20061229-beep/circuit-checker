# Circuit Builder — Quick Start Guide

Follow these steps after cloning or pulling the repository from GitHub to start the application with Docker and view it on `localhost`.

---

## 1. Prerequisites
- **Docker Desktop** (with Docker Compose v2) installed and running.
- No host `node` or `python` installation is required—everything runs inside Docker containers.

---

## 2. Environment Setup (Optional)
If `.env` does not exist yet, copy the example file:
```powershell
Copy-Item .env.example .env
```

---

## 3. Build and Start the Containers
From the repository root, run:
```powershell
docker compose up --build -d
```
This builds and starts:
- **`backend`** (FastAPI + Python 3.12 + `ngspice` + SQLite volume `backend_data:/app/data`)
- **`frontend`** (Vite + React + TypeScript)

---

## 4. Initialize the Database (First Run)
Run the Alembic database migration inside the `backend` container:
```powershell
docker compose exec -T backend alembic upgrade head
```

---

## 5. Open in Your Browser
- **Circuit Builder App (Frontend)**: [http://localhost:5173](http://localhost:5173)
- **Backend API Docs (Swagger UI)**: [http://localhost:8000/docs](http://localhost:8000/docs)
- **Backend Health Check**: [http://localhost:8000/health](http://localhost:8000/health)

---

## 6. Run Tests
- **Backend tests (`pytest`)**:
  ```powershell
  docker compose exec -T backend pytest -v
  ```
- **Frontend tests (`vitest`), typecheck, and production build**:
  ```powershell
  docker compose exec -T frontend npm test
  docker compose exec -T frontend npm run typecheck
  docker compose exec -T frontend npm run build
  ```

---

## 7. Useful Docker Commands
- **View running containers**: `docker compose ps`
- **View logs**: `docker compose logs -f`
- **Stop containers**: `docker compose down`
- **Stop and remove database volume (fresh reset)**: `docker compose down -v`
