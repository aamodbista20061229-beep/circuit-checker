# Circuit Checker

Development environment for **Circuit Checker V1** (React + TypeScript + Vite frontend, Python + FastAPI backend) packaged with Docker Compose for Windows 11 and macOS.

## Prerequisites

All dependencies are installed inside Docker containers. You do **not** need Node.js or Python installed on your host computer.

- **Git**
- **Docker Desktop** (Compose v2 included)
  - **Windows 11:** Enable the **WSL 2 based engine** in Docker Desktop settings.
  - **macOS (Apple Silicon & Intel):** Install Docker Desktop for Mac (multi-arch images are used automatically).

> **Windows Tip (OneDrive):** Clone this repository into a local non-OneDrive folder (for example `C:\dev\circuit-checker`) rather than inside `OneDrive\Documents`. OneDrive file syncing can lock files and slow down Docker bind mounts.

## First-Time Setup (Windows 11 & macOS)

1. **Clone the repository** into a local folder:
   - Windows PowerShell:
     ```powershell
     mkdir C:\dev
     cd C:\dev
     git clone <REPO_URL> circuit-checker
     cd circuit-checker
     ```
   - macOS Terminal:
     ```bash
     mkdir -p ~/dev && cd ~/dev
     git clone <REPO_URL> circuit-checker
     cd circuit-checker
     ```

2. **Create your local `.env` file** from the template:
   - Windows PowerShell:
     ```powershell
     Copy-Item .env.example .env
     ```
   - macOS Terminal:
     ```bash
     cp .env.example .env
     ```
   *(Never commit `.env` to Git.)*

3. **Build and start the development environment:**
   ```bash
   docker compose up --build
   ```

4. **Open the running services in your browser:**
   - **Frontend (Vite):** http://localhost:5173
   - **Frontend -> Backend Proxy Check:** http://localhost:5173/api/health
   - **Backend Health Check:** http://localhost:8000/health
   - **Backend OpenAPI Docs:** http://localhost:8000/docs

## Daily Development Workflow

- **Start containers in background:**
  ```bash
  docker compose up -d
  ```
- **Follow logs:**
  ```bash
  docker compose logs -f
  ```
- **Hot reloading:**
  - Edits under `frontend/src/` reload automatically in Vite HMR.
  - Edits under `backend/app/` reload automatically in Uvicorn.
  - Polling watchers (`CHOKIDAR_USEPOLLING=true` and `WATCHFILES_FORCE_POLLING=true`) are enabled by default in `compose.yaml` for reliable file watching across Windows 11 WSL2 and macOS VirtioFS bind mounts.
- **Run backend tests inside the container:**
  ```bash
  docker compose exec backend pytest
  ```
- **Stop containers:**
  ```bash
  docker compose down
  ```

## Rebuilding After Dependency Changes

When pulling changes that modify `backend/requirements.txt`, `frontend/package.json`, or `frontend/package-lock.json`:

- **Backend dependency changes:**
  ```bash
  docker compose up --build
  ```
- **Frontend dependency changes** (refreshes the container's `/app/node_modules` anonymous volume):
  ```bash
  docker compose rm -fsv frontend
  docker compose up --build
  ```

## Troubleshooting

- **Port `5173` or `8000` already in use:** Update `FRONTEND_PORT` or `BACKEND_PORT` in your `.env` file and restart with `docker compose up`.
- **Frontend dependencies look out of date inside container:** Run `docker compose down -v` and then `docker compose up --build` to recreate the `/app/node_modules` volume cleanly.
- **Slow file watching or missed hot reloads on Windows:** Ensure the repository is not inside a cloud-synced folder (e.g., OneDrive) and that Docker Desktop is using the WSL 2 backend.
