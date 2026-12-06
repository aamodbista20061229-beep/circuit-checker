# Circuit Checker (Circuit Builder) — Project Explanation

## 1. Project Overview
Circuit Checker (UI branded **Circuit Builder**) is a Dockerized web application for building and simulating linear passive electrical circuits (R, L, C, DC/AC voltage and current sources, and ground).
The frontend provides an interactive React Flow schematic canvas with a dotted 20px logical grid, box-free schematic symbols, wire routing, and property editing.
The backend is a Python/FastAPI service that reconstructs electrical connectivity via Union-Find, validates circuit topology, generates a canonical netlist, and solves DC, AC, and Transient analyses using Modified Nodal Analysis (MNA), with optional independent verification via `ngspice`.
Data persists in SQLite via SQLAlchemy 2.x and Alembic migrations on a named Docker volume.

- **Tech stack**:
  - **Frontend**: React 18, TypeScript 5.6, Vite 6, Tailwind CSS 4, `@xyflow/react` (React Flow), Vitest 2.
  - **Backend**: Python 3.12, FastAPI, Pydantic v2 (`pydantic-settings`), SQLAlchemy 2.x, Alembic, SQLite, `ngspice-44.2`, Pytest.
  - **Infrastructure**: Docker Compose (`backend` + `frontend` services), Dev Container (`.devcontainer/devcontainer.json`).

```mermaid
flowchart LR
  Browser["Browser (localhost:5173)"] --> Frontend["Frontend: Vite + React (5173)"]
  Frontend -->|"/api/* proxy"| Backend["Backend: FastAPI + MNA + ngspice (8000)"]
  Backend --> DB["SQLite (/app/data/circuit_builder.db)"]
```

---

## 2. Folder Tree
```text
.
├── .devcontainer/                    # VS Code Dev Container config attaching to frontend service
│   └── devcontainer.json             # Points VS Code to compose.yaml (frontend, /app)
├── .agents/skills/                   # Agent workflow & engineering skill instructions
├── .env.example                      # Example environment variables
├── .gitattributes                    # Git line-ending normalization
├── .gitignore                        # Ignores node_modules, dist, .env, __pycache__, etc.
├── AGENTS.md                         # Project rules and workflow instructions
├── GUIDE.md                          # Quick-start Docker & localhost guide
├── README.md                         # Repository overview and setup
├── README-SETUP.txt                  # Setup notes
├── compose.yaml                      # Docker Compose defining backend, frontend, backend_data volume
├── backend/                          # Python + FastAPI backend service
│   ├── Dockerfile                    # python:3.12-slim + ngspice + pip requirements
│   ├── .dockerignore                 # Excludes __pycache__, .pytest_cache, etc.
│   ├── alembic.ini                   # Alembic migration configuration
│   ├── pyproject.toml                # Pytest configuration
│   ├── requirements.txt              # FastAPI, Uvicorn, Pydantic Settings, SQLAlchemy, Alembic, Pytest, httpx
│   ├── alembic/                      # Database migration environment and versions
│   │   ├── env.py                    # Online/offline Alembic runner
│   │   └── versions/0001_initial_schema.py # Initial tables: workspaces, projects, project_revisions, simulation_runs
│   ├── app/                          # Backend application package
│   │   ├── main.py                   # FastAPI app factory, CORS, RequestIDMiddleware, ErrorResponse handlers
│   │   ├── api/                      # Versioned REST route handlers (/api/v1)
│   │   ├── core/                     # Settings, structured logging, AppError exceptions
│   │   ├── db/                       # SQLAlchemy ORM models and SQLite session factory
│   │   ├── engine/                   # Union-Find, graph, validation, netlist, MNA, DC/AC/Transient solvers
│   │   ├── schemas/                  # Pydantic v2 schemas for circuits, components, errors, API contracts
│   │   ├── services/                 # Simulation orchestration service
│   │   └── verification/             # ngspice exporter, bounded runner, wrdata parser, verifier
│   └── tests/                        # Pytest suite (92 tests)
├── docs/                             # Specifications and development tracking
│   ├── details/                      # Canonical product specifications (read-only)
│   └── development/                  # Roadmap, PROGRESS.md, and task docs (task v1/)
└── frontend/                         # React + TypeScript + Vite frontend service
    ├── Dockerfile                    # node:20-bookworm-slim dev shell
    ├── .dockerignore                 # Excludes node_modules, dist, .git
    ├── index.html                    # Root HTML + zero-flash theme script
    ├── package.json                  # Dependencies and npm scripts (dev, build, typecheck, test)
    ├── package-lock.json             # Locked npm dependency tree
    ├── tsconfig.json                 # TypeScript strict config (jsx: react-jsx)
    ├── vite.config.ts                # Vite config with /api proxy and polling watch
    ├── vitest.config.ts              # Vitest unit test configuration
    └── src/                          # Frontend source code
        ├── App.tsx                   # Top-level workspace layout and state wiring
        ├── main.tsx                  # React DOM entry point
        ├── index.css                 # Tailwind v4 + dark/light CSS design tokens
        ├── components/               # UI components (canvas, layout, library, properties, symbols, ui)
        ├── context/                  # ThemeContext (dark/light + View Transitions)
        ├── data/                     # Static V1 component catalog metadata
        ├── hooks/                    # useCircuitEditor state & undo/redo hook
        ├── test/                     # Vitest setup
        ├── types/                    # TypeScript interfaces (circuit, workspace, measurements)
        └── utils/                    # Circuit adapter, label placement, geometry, measurement helpers
```

---

## 3. Every Folder and File in Detail

### Root
- `compose.yaml`: Defines `backend` (port `8000`, `backend_data:/app/data`), `frontend` (port `5173`, `/app/node_modules` volume), and healthchecks.
- `.devcontainer/devcontainer.json`: Attaches VS Code to `frontend` service at `/app` with ESLint, Prettier, and Tailwind extensions.
- `.env.example`, `.gitignore`, `.gitattributes`, `AGENTS.md`, `GUIDE.md`, `README.md`, `README-SETUP.txt`: Environment template, Git rules, agent rules, and setup docs.

### `frontend/`
- `Dockerfile`: Uses `node:20-bookworm-slim`, installs `npm ci`, exposes `5173`, runs `npm run dev -- --host 0.0.0.0`.
- `package.json`: Defines `dev`, `build` (`tsc --noEmit && vite build`), `typecheck` (`tsc --noEmit`), `test` (`vitest run`). *Note*: `lint` script is not found.
- `vite.config.ts`: Configures React + Tailwind plugins, `server.watch.usePolling`, and `/api` proxy to `backend:8000`.
- `tsconfig.json` & `vitest.config.ts`: Strict TypeScript (`jsx: react-jsx`) and Vitest config.

### `frontend/src/`
- `App.tsx`: Connects `TopToolbar`, `ComponentLibrary`, `CircuitCanvas`, and `useCircuitEditor`.
- `index.css`: Defines dark/light CSS variables (`--bg-canvas`, `--accent`, `--grid-major`, etc.).
- `components/canvas/`:
  - `CircuitCanvas.tsx`: React Flow canvas (`nodeOrigin={[0.5, 0.5]}`), dotted `Background`, free drag + terminal snap-on-release, keyboard shortcuts (`Ctrl/Cmd+A`, `R`/`Shift+R`, `F`, `G`, `S`, `W`/`V`/`H`, `Delete`, `Ctrl+Z/Y`, `?`), and `ContextMenu`.
  - `ComponentNode.tsx`: Box-free schematic symbol node with rotation-aware `<Handle>`s and auto-placed label halo.
  - `JunctionNode.tsx`: 14×14 electrical junction node with centered `<Handle id="junc">`.
  - `WireEdge.tsx`: Orthogonal `getSmoothStepPath` (`offset: 0`) + `insertHopArcsOnHorizontalSegment`.
  - `ContextMenu.tsx`: Theme-aware right-click menu for components, wires, and canvas.
  - `ShortcutsModal.tsx`: Keyboard shortcuts help modal (`?` to open, `Esc` to close).
- `components/layout/`: `TopToolbar.tsx` (mode switch, health pill, theme toggle) and `LivingLogo.tsx` (animated SVG logo).
- `components/library/ComponentLibrary.tsx`: Searchable, filterable V1 component palette with drag-and-drop and click-to-place.
- `components/properties/ComponentPropertiesPanel.tsx`: Floating property editor with engineering-unit conversion and presets.
- `components/symbols/SchematicSymbols.tsx`: Edge-to-edge SVG symbols for all 8 V1 components.
- `components/ui/Tooltip.tsx`: Portal-based viewport-clamped tooltip.
- `context/ThemeContext.tsx`: Dark/light theme state.
- `data/componentCatalog.ts`: Metadata and defaults for the 8 V1 components.
- `hooks/useCircuitEditor.ts`: Authoritative `CircuitDocument` state + 50-state snapshot undo/redo.
- `types/circuit.ts`, `types/workspace.ts`, `types/measurements.ts`: TypeScript schemas matching backend models.
- `utils/circuitAdapter.ts`, `labelPlacement.ts`, `canvasGeometry.ts`, `measurementContract.ts`: SI conversion, `snapComponentCenterForTerminals`, `projectCircuitToReactFlow`, and label collision avoidance.

### `backend/`
- `Dockerfile`: `python:3.12-slim` + `ngspice` (`apt-get`) + `pip install -r requirements.txt`.
- `app/main.py`: FastAPI app factory, CORS, `RequestIDMiddleware`, structured `ErrorResponse` handlers.
- `app/core/`: `config.py` (`Settings`), `logging.py`, `exceptions.py` (`AppError`).
- `app/db/`: `models.py` (`Workspace`, `Project`, `ProjectRevision`, `SimulationRun`), `session.py` (SQLite `PRAGMA foreign_keys=ON`, `WAL`, `busy_timeout=5000`).
- `app/api/`: `health.py`, `workspaces.py` (`X-Workspace-Token` SHA-256 auth), `projects.py` (CRUD + `expected_revision` `409`), `simulation.py`, `router.py`.
- `app/schemas/`: `common.py`, `error.py`, `components.py`, `circuit.py`, `api.py`.
- `app/engine/`: `union_find.py`, `graph.py`, `validation.py`, `netlist.py`, `mna.py`, `dc_solver.py`, `ac_solver.py`, `transient_solver.py`.
- `app/services/simulation_service.py`: Runs graph -> validation -> netlist -> DC/AC/Transient solver -> optional `ngspice` verification.
- `app/verification/`: `ngspice_exporter.py`, `ngspice_runner.py`, `ngspice_parser.py`, `verifier.py`.
- `tests/`: 13 Pytest files (92 tests).

---

## 4. Key Features & Where They Live
| Feature | Files |
|---|---|
| Component palette | `frontend/src/components/library/ComponentLibrary.tsx`, `frontend/src/data/componentCatalog.ts` |
| Wire drawing & routing | `frontend/src/components/canvas/CircuitCanvas.tsx`, `WireEdge.tsx`, `hooks/useCircuitEditor.ts` |
| Label placement | `frontend/src/utils/labelPlacement.ts`, `utils/circuitAdapter.ts`, `ComponentNode.tsx` |
| Wire crossing hop arcs | `frontend/src/components/canvas/WireEdge.tsx` |
| Keyboard shortcuts & modal | `frontend/src/components/canvas/CircuitCanvas.tsx`, `ShortcutsModal.tsx` |
| Select all (`Ctrl/Cmd+A`) | `frontend/src/components/canvas/CircuitCanvas.tsx` |
| Undo / Redo (50 states) | `frontend/src/hooks/useCircuitEditor.ts` |
| Dotted grid & terminal snap | `frontend/src/components/canvas/CircuitCanvas.tsx`, `utils/circuitAdapter.ts` |
| Simulation (DC/AC/Transient) | `backend/app/engine/{mna,dc_solver,ac_solver,transient_solver}.py`, `services/simulation_service.py` |
| Save / Project persistence | `backend/app/api/projects.py`, `backend/app/db/models.py` |
| AI assistant | Not found (deferred to V2; disabled placeholder button in `CircuitCanvas.tsx`) |

---

## 5. Data Flow
1. **Place & Wire**: User drags a component from `ComponentLibrary` onto `CircuitCanvas` -> `handleDrop` snaps via `snapComponentCenterForTerminals` -> `useCircuitEditor.placeComponent` updates `CircuitDocument` -> `projectCircuitToReactFlow` projects `nodes`/`edges` to React Flow.
2. **Simulate**: Backend `POST /api/v1/projects/{id}/simulate` loads `ProjectRevision` -> `simulation_service.run_simulation()` calls `build_electrical_graph` -> `validate_circuit` -> `generate_canonical_netlist` -> `solve_dc`/`solve_ac`/`solve_transient` -> optional `verify_dc`/`verify_ac`/`verify_transient` -> persists `SimulationRun`.
3. **API Endpoints (`/api/v1`)**: `POST /workspaces`, `POST/GET /projects`, `GET/PUT/DELETE /projects/{id}`, `POST /circuits/validate`, `POST /projects/{id}/validate`, `POST /projects/{id}/simulate`, `GET /projects/{id}/simulations/{run_id}`, `GET /health`, `GET /api/health`, `GET /api/v1/health`, `GET /api/v1/info`. WebSocket: not found (planned for Task 16).

---

## 6. Docker & Dev Environment
- **`backend`**: Port `8000`, mounts `./backend:/app` and `backend_data:/app/data`, runs `uvicorn app.main:app --reload`.
- **`frontend`**: Port `5173`, mounts `./frontend:/app` and `/app/node_modules`, uses `node:20-bookworm-slim` (Debian) for native `@tailwindcss/oxide` / rollup binary compatibility on Linux.
- **`.devcontainer/devcontainer.json`**: Attaches VS Code to `frontend` at `/app` so TypeScript/React resolve from container `node_modules`.
- **Commands**: `docker compose up --build -d`, `docker compose down`, `docker compose logs -f`.

---

## 7. Config & Environment Variables
| Variable | Purpose | Default |
|---|---|---|
| `APP_ENV` | Environment mode (`development`/`test`/`production`) | `development` |
| `LOG_LEVEL` | Backend log level | `INFO` |
| `CORS_ORIGINS` | Allowed CORS origins (CSV or JSON) | `http://localhost:5173` |
| `DATABASE_URL` | SQLAlchemy database URL | `sqlite:////app/data/circuit_builder.db` |
| `VITE_API_BASE_URL` | Frontend API base URL | `http://localhost:8000` |
| `VITE_WS_URL` | Frontend WebSocket URL | `ws://localhost:8000` |
| `API_PROXY_TARGET` | Vite `/api` proxy target | `http://backend:8000` |
| `CHOKIDAR_USEPOLLING` / `WATCHPACK_POLLING` | File-watch polling on Windows | `true` |

---

## 8. Testing & Quality
- **Frontend tests**: `docker compose exec -T frontend npm test` (Vitest: 48 passed)
- **Frontend typecheck**: `docker compose exec -T frontend npm run typecheck` (`tsc --noEmit`: 0 errors)
- **Frontend lint**: not found
- **Backend tests**: `docker compose exec -T backend pytest -v` (92 passed, 1 warning)

---

## 9. Known Issues & Next Steps
- **F12-01**: `alembic upgrade head` is not run automatically on container startup (must be run manually on a fresh volume).
- **F12-02**: Concurrent `PUT /projects/{id}` with the same `expected_revision` needs atomic DB conflict handling (`409` instead of `500`).
- **Task 14**: Frontend/backend simulation submission and results panel integration is the next roadmap step.

---

## Quick Start
```powershell
git clone <repo-url>
docker compose up --build -d
```
Then open [http://localhost:5173](http://localhost:5173) in your browser.

---

## 10. File Dependencies & Co-Change Map
When you modify one of the core files below, check its linked files so contracts stay in sync:

| If you modify... | You must also check / update... | Why |
|---|---|---|
| `backend/app/schemas/components.py` or `circuit.py` | `frontend/src/types/circuit.ts`, `frontend/src/utils/circuitAdapter.ts`, `backend/app/engine/{graph,validation,netlist}.py` | Frontend `CircuitDocument` and backend engine must match field-for-field. |
| `frontend/src/types/workspace.ts` or `data/componentCatalog.ts` | `frontend/src/utils/circuitAdapter.ts`, `frontend/src/components/symbols/SchematicSymbols.tsx`, `ComponentPropertiesPanel.tsx` | Catalog types, SI conversion, and SVG symbols must cover all 8 V1 types. |
| `frontend/src/components/canvas/ComponentNode.tsx` | `frontend/src/utils/circuitAdapter.ts` (`getComponentDimensions`, `getTerminalPositions`), `SchematicSymbols.tsx` | Node bounding boxes (`80×40` / `40×40`) and SVG lead tips must align with `<Handle>`s. |
| `frontend/src/hooks/useCircuitEditor.ts` | `frontend/src/components/canvas/CircuitCanvas.tsx`, `frontend/src/App.tsx` | Editor actions, undo/redo, and selection callbacks are wired through `App.tsx` to `CircuitCanvas.tsx`. |
| `backend/app/db/models.py` | `backend/alembic/versions/`, `backend/app/schemas/api.py`, `backend/app/api/{workspaces,projects,simulation}.py` | ORM column changes require an Alembic migration and matching API schemas. |
| `backend/app/engine/{mna,dc_solver,ac_solver,transient_solver}.py` | `backend/app/services/simulation_service.py`, `backend/app/verification/verifier.py`, `backend/tests/test_*_solver.py` | Solver result fields are serialized by `simulation_service.py` and compared by `verifier.py`. |
| `backend/requirements.txt` or `frontend/package.json` | Rebuild Docker image (`docker compose up --build -d`) | Packages live inside the Docker images, not on the Windows host. |
