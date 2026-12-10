# Task 14 — Frontend/Backend Simulation Integration & Results Presentation

## 1. Metadata
- **Task ID**: `14-frontend-backend-simulation-integration`
- **Roadmap Phase**: Task 14 Completed (Phases 1, 2, 3, 4 & 5: Backend API, Frontend Client, Toolbar UI, useSimulation Lifecycle State Management, and Results Dock Presentation)
- **Specification Source**:
  - `docs/details/b Frontend Description.md` §11 (Simulation & Run Controls), §12 (Results Presentation)
  - `docs/details/c SYSTEM ARCHITECTURE.md` §11.1 (API Endpoints), §13 (Analysis Result Structure)
  - `docs/details/d CORE ENGINE DESIGN.md` §22 (Simulation Architecture & Contracts)
- **Status**: Completed (2026-12-09)
- **Dependencies**: Tasks 01–13B (completed), Task 14A (completed)
- **Follow-up owner**: Task 14B (Contextual on-canvas measurement annotations and probes)

---

## 2. Objective
Connect the interactive Circuit Builder frontend to the deterministic backend simulation engine.

Phase 1 specifically implements the missing stateless ad-hoc simulation endpoint:
`POST /api/v1/circuits/simulate`

This allows the canvas to execute DC, AC, and Transient simulations directly on the active circuit document without requiring SQLite database persistence, project IDs, or workspace capability tokens.

---

## 3. Architecture & Data Flow

```
┌─────────────────────────────────────────────────────────────┐
│                      FRONTEND CANVAS                        │
│ Active Circuit Document (Components, Wires, AnalysisConfig) │
└──────────────────────────────┬──────────────────────────────┘
                               │ HTTP POST /api/v1/circuits/simulate
                               │ Body: { circuit, analysis, engine: "mna" }
                               ▼
┌─────────────────────────────────────────────────────────────┐
│              BACKEND FASTAPI SIMULATION ROUTER              │
│                                                             │
│  app/api/simulation.py::simulate_ad_hoc_circuit             │
│   ├─ Engine validation ("mna" | "ngspice")                  │
│   ├─ simulation_service.run_simulation()                    │
│   │   ├─ build_electrical_graph()                           │
│   │   ├─ validate_circuit() -> blocks only if is_valid=False│
│   │   ├─ generate_canonical_netlist()                       │
│   │   └─ solve_dc() / solve_ac() / solve_transient()        │
│   └─ Returns SimulationResponse (HTTP 200)                  │
│       └─ run_id: UUID                                       │
│       └─ project_id: null (stateless)                       │
│       └─ revision: null (stateless)                         │
│       └─ result: node_voltages, branch_currents, powers,    │
│                  connectivity map (Task 14A contract)       │
└─────────────────────────────────────────────────────────────┘
```

---

## 4. API Contract & Schemas

### Request Schema: `SimulateCircuitRequest`
Defined in `backend/app/schemas/api.py`:
```python
class SimulateCircuitRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    circuit: CircuitDocument
    analysis: AnalysisConfig
    engine: str = Field(default="mna")
```

### Response Schema: `SimulationResponse`
Defined in `backend/app/schemas/api.py`:
```python
class SimulationResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    run_id: str
    project_id: str | None = None
    revision: int | None = None
    mode: AnalysisMode
    status: Literal["completed", "failed"]
    result: dict[str, Any] | None = None
    error: dict[str, Any] | None = None
    verification: dict[str, Any] | None = None
    created_at: datetime
```

### Example Request (`POST /api/v1/circuits/simulate`)
```json
{
  "circuit": {
    "schema_version": "1.0",
    "circuit_id": "voltage_divider",
    "metadata": { "name": "DC Divider" },
    "analysis": { "mode": "dc" },
    "components": [
      {
        "id": "V1",
        "designator": "V1",
        "type": "dc_voltage_source",
        "parameters": { "voltage": 10.0 },
        "terminals": [
          { "id": "V1_1", "name": "1", "order": 0 },
          { "id": "V1_2", "name": "2", "order": 1 }
        ]
      },
      {
        "id": "R1",
        "designator": "R1",
        "type": "resistor",
        "parameters": { "resistance": 1000.0 },
        "terminals": [
          { "id": "R1_1", "name": "1", "order": 0 },
          { "id": "R1_2", "name": "2", "order": 1 }
        ]
      },
      {
        "id": "GND1",
        "designator": "GND1",
        "type": "ground",
        "parameters": {},
        "terminals": [{ "id": "g", "name": "gnd", "order": 0 }]
      }
    ],
    "junctions": [{ "id": "j0" }],
    "connections": [
      {
        "id": "w1",
        "source": { "kind": "terminal", "component_id": "V1", "terminal_id": "V1_1" },
        "target": { "kind": "terminal", "component_id": "R1", "terminal_id": "R1_1" }
      },
      {
        "id": "w2",
        "source": { "kind": "terminal", "component_id": "R1", "terminal_id": "R1_2" },
        "target": { "kind": "junction", "junction_id": "j0" }
      },
      {
        "id": "w3",
        "source": { "kind": "terminal", "component_id": "V1", "terminal_id": "V1_2" },
        "target": { "kind": "junction", "junction_id": "j0" }
      },
      {
        "id": "w4",
        "source": { "kind": "terminal", "component_id": "GND1", "terminal_id": "g" },
        "target": { "kind": "junction", "junction_id": "j0" }
      }
    ]
  },
  "analysis": { "mode": "dc" },
  "engine": "mna"
}
```

### Example Response (`200 OK`)
```json
{
  "run_id": "f1aa5781-8876-4e84-a038-3aa1e2c632ed",
  "project_id": null,
  "revision": null,
  "mode": "dc",
  "status": "completed",
  "result": {
    "circuit_id": "voltage_divider",
    "node_voltages": {
      "n0": 0.0,
      "n1": 10.0
    },
    "branch_currents": {
      "V1": -0.01,
      "R1": 0.01
    },
    "component_voltages": {
      "V1": 10.0,
      "R1": 10.0
    },
    "component_powers": {
      "V1": -0.1,
      "R1": 0.1
    },
    "connectivity": {
      "nodes": {
        "n0": {
          "id": "n0",
          "is_ground": true,
          "anchor": "terminal:GND1:g",
          "terminals": [
            { "component_id": "GND1", "terminal_id": "g" },
            { "component_id": "R1", "terminal_id": "R1_2" },
            { "component_id": "V1", "terminal_id": "V1_2" }
          ],
          "junction_ids": ["j0"]
        },
        "n1": {
          "id": "n1",
          "is_ground": false,
          "anchor": "terminal:R1:R1_1",
          "terminals": [
            { "component_id": "R1", "terminal_id": "R1_1" },
            { "component_id": "V1", "terminal_id": "V1_1" }
          ],
          "junction_ids": []
        }
      },
      "terminal_nodes": {
        "GND1": { "g": "n0" },
        "R1": { "R1_1": "n1", "R1_2": "n0" },
        "V1": { "V1_1": "n1", "V1_2": "n0" }
      },
      "junction_nodes": {
        "j0": "n0"
      }
    }
  },
  "error": null,
  "verification": null,
  "created_at": "2026-12-08T15:23:34.160072Z"
}
```

---

## 5. Validation, Error Handling & Persistence Invariants

1. **Validation Blocking vs Warnings**:
   - `is_valid == False` (e.g. `VOLTAGE_SOURCE_SHORT_CIRCUIT`, `NO_COMPONENTS`):
     - Blocks execution immediately and raises `AppError(status_code=422, code="SIMULATION_VALIDATION_ERROR")`.
   - `is_valid == True` with warnings (e.g. `UNCONNECTED_TERMINAL`, `MISSING_GROUND`):
     - Does **not** block simulation.
     - Note: While `MISSING_GROUND` is classified as a warning topologically, the MNA solver will encounter a singular matrix and safely return `AppError(status_code=422, code="SINGULAR_CIRCUIT")` with an actionable suggestion: *"Ensure the circuit has a ground reference component (GND) and no floating subcircuits or nodes."*
   - Informational diagnostics (`NO_INDEPENDENT_SOURCE`):
     - Does not block simulation (solves zero-state solution).
2. **Engine Validation**:
   - If `engine not in ("mna", "ngspice")`, raises `AppError(status_code=422, code="UNSUPPORTED_ENGINE")`.
3. **Authentication & Persistence**:
   - Requires **no** `X-Workspace-Token` or `Authorization` header.
   - Performs zero SQLite database reads or writes (verified by test `test_ad_hoc_simulation_no_database_persistence`).
   - Project-scoped simulation (`POST /api/v1/projects/{project_id}/simulate`) remains completely untouched and continues to persist historical simulation runs.

---

## 6. Files Created or Modified

- **Modified**: `backend/app/schemas/api.py` (Added `SimulateCircuitRequest`, updated `SimulationResponse` with nullable `project_id`/`revision`)
- **Modified**: `backend/app/api/simulation.py` (Added `POST /circuits/simulate` endpoint with error mapping)
- **Created**: `backend/tests/test_simulation_api.py` (12 comprehensive test cases)
- **Created**: `docs/development/tasks/task v1/14-frontend-backend-simulation-integration.md` (This document)
- **Modified**: `docs/development/PROGRESS.md` (Updated progress tracking)

---

## 7. Verification & Test Execution

### Test Execution: `docker compose exec -T backend pytest tests/test_simulation_api.py`
```
============================= test session starts ==============================
collected 12 items

tests/test_simulation_api.py ............                                [100%]

======================== 12 passed, 1 warning in 0.77s =========================
```

### Full Backend Regression Suite: `docker compose exec -T backend pytest`
```
============================= test session starts ==============================
collected 104 items

tests/test_ac_solver.py .........                                        [  8%]
tests/test_api_projects_and_simulation.py ....                           [ 12%]
tests/test_circuit_schemas.py ...........                                [ 23%]
tests/test_config.py ..........                                          [ 32%]
tests/test_connectivity.py .......                                       [ 39%]
tests/test_dc_solver.py .......                                          [ 46%]
tests/test_errors.py .....                                               [ 50%]
tests/test_health.py .......                                             [ 57%]
tests/test_netlist.py ......                                             [ 63%]
tests/test_ngspice_verification.py ....                                  [ 67%]
tests/test_simulation_api.py ............                                [ 78%]
tests/test_simulation_connectivity.py ....                               [ 82%]
tests/test_transient_solver.py .........                                 [ 91%]
tests/test_validation.py .........                                       [100%]

======================== 104 passed, 1 warning in 2.04s ========================
```

### Live HTTP Verification:
Live HTTP `POST http://localhost:8000/api/v1/circuits/simulate` was tested using a real DC voltage divider payload and returned HTTP 200 with accurate node voltages and branch currents.

---

## 8. Phase 2 Implementation (Frontend Simulation API Client)

Phase 2 implemented the frontend API layer for communicating with the stateless backend simulation endpoint (`POST /api/v1/circuits/simulate`) and topology validation endpoint (`POST /api/v1/circuits/validate`).

### Architecture & Components Created
1. **`frontend/src/api/types.ts`**:
   - Strictly typed requests: `SimulateCircuitRequest`, `ValidateCircuitRequest`, `SimulateCircuitOptions`.
   - Strongly typed responses: `SimulationResponse`, `ValidationResponse`, `ValidationReadiness`, `ValidationDiagnosticItem`.
   - Error envelope types matching FastAPI backend: `ApiErrorResponse`, `ApiErrorBody`, `ApiErrorDetail`.
2. **`frontend/src/api/errors.ts`**:
   - `SimulationApiError` extending `Error`.
   - Preserves backend status code, error code (`SINGULAR_CIRCUIT`, `SIMULATION_VALIDATION_ERROR`, etc.), actionable suggestions, field details, and request ID.
   - Handles network dropouts (`NETWORK_ERROR`) and request cancellations (`ABORT_ERROR`).
   - Convenience getters: `isSingularCircuit`, `isValidationError`, `isAborted`, `isNetworkError`.
3. **`frontend/src/api/serialization.ts`**:
   - Normalizes and validates frontend circuit documents and analysis configs before transmission.
   - Cleans component parameters (empty `{}` for ground, numeric parameters for R/L/C/sources).
   - Normalizes analysis options: mode-specific fields for DC, AC (`ac_frequency_hz`), and Transient (`t_stop_s`, `t_step_s`).
4. **`frontend/src/api/simulationApi.ts`**:
   - `simulateCircuit(options: SimulateCircuitOptions): Promise<SimulationResponse>`
   - `validateCircuit(options: ValidateCircuitOptions): Promise<ValidationResponse>`
   - Base URL configuration (`setApiBaseUrl`, `getApiBaseUrl`) defaulting to relative path via Vite proxy.
   - Native `AbortSignal` cancellation support.
5. **`frontend/src/api/__tests__/simulationApi.test.ts`**:
   - 11 unit tests covering URL/method verification, payload serialization, DC response parsing, AC/transient analysis configuration, 422 singular matrix error handling with suggestions, 422 validation error details, network failures, and AbortSignal cancellation.

---

## 9. Phase 3 Implementation (Toolbar Simulation Action & UI Integration)

Phase 3 connected the primary "Run Simulation" toolbar control and analysis mode dropdown to a strictly typed simulation action interface in `TopToolbar.tsx`, added a safe `Ctrl+Enter` / `Cmd+Enter` keyboard shortcut listener, and established a preliminary simulation eligibility check and temporary boundary in `App.tsx`.

### Architecture & Components
1. **`frontend/src/components/layout/TopToolbar.tsx`**:
   - `TopToolbarProps` extended with `onRunSimulation`, `isSimulating`, `canSimulate`, and `simulationDisabledReason`.
   - Button bound to `disabled={!canSimulate || isSimulating}` and `onClick={onRunSimulation}`.
   - Dynamic visual states:
     - Disabled: `cursor-not-allowed opacity-55`, dynamic disabled reason in tooltip and `aria-label`.
     - Enabled: `cursor-pointer opacity-100 hover:opacity-90 active:scale-[0.98]`.
     - Simulating: Accessible SVG spinner (`animate-spin`), label `"Simulating..."`, `aria-busy="true"`.
   - Keyboard shortcut safety:
     - Global listener for `(e.ctrlKey || e.metaKey) && e.key === "Enter"` (no Shift/Alt).
     - Guarded by `canSimulate && !isSimulating && onRunSimulation`.
     - Suppresses key repeats (`e.repeat`).
     - Ignores keydown events originating from `INPUT`, `TEXTAREA`, `SELECT`, or `contenteditable` elements.
     - Never uses `F5` or `Ctrl+R`.
   - Tooltip subtitle dynamically displays `simulationDisabledReason` when disabled, solver status when running/idle, and `"Ctrl+Enter"` shortcut when eligible.
2. **`frontend/src/App.tsx`**:
   - Added `getPreliminarySimulationEligibility(circuit)` with explicitly documented limitations: strictly checks for canvas component presence for UI controls, leaving full electrical/topological validation to Phase 4.
   - Defined verified placeholder `handleRunSimulation` boundary that does not claim execution or invoke the API client prematurely.
3. **`frontend/src/components/layout/__tests__/TopToolbar.test.tsx`**:
   - 12 comprehensive unit tests covering button enabled/disabled behavior, click handling, loading spinner, dynamic tooltip text, keyboard shortcut safety (active element filtering, repeat suppression, modifier filtering), and analysis mode dropdown interaction.

---

## 10. Phase 4 Implementation (`useSimulation` Hook & Simulation State Management)

Phase 4 implemented the dedicated simulation orchestration hook, lifecycle state management, pre-flight validation gating, concurrency control, measurement snapshot integration, and top-level toolbar integration.

### Architecture & Components
1. **`frontend/src/hooks/useSimulation.ts`**:
   - Explicit lifecycle states: `"idle" | "validating" | "simulating" | "success" | "error"`.
   - Concurrency & duplicate-run prevention:
     - Synchronous `isRunningRef` guard blocks duplicate concurrent runs synchronously without starting duplicate network requests.
     - Invalidation-first invariant: `cancelSimulation()`, `resetSimulation()`, and unmount cleanup increment `currentRunIdRef.current` *before* aborting the active `AbortController`.
     - In-flight requests checked at every asynchronous continuation to ensure superseded or aborted runs cannot mutate state.
   - Pre-flight circuit validation:
     - Invokes `validateCircuit({ circuit: effectiveCircuit, signal })`.
     - Blocking errors (`!is_valid` or diagnostic `severity === "error"`) halt solver execution, transition to `"error"`, normalize diagnostics into `SimulationApiError` (HTTP 422), and invoke `onError`.
     - Non-blocking warnings (`severity === "warning"`) and info messages proceed to solver execution without blocking.
   - Solver execution & result management:
     - Invokes `simulateCircuit({ circuit: effectiveCircuit, analysis: effectiveAnalysis, engine, signal })`.
     - Maps `analysisOverride` to `analysis` consistently.
     - Parses backend result into `MeasurementSnapshot` via `parseMeasurementSnapshot(effectiveCircuit, simResponse)`.
     - Preserves previous successful `latestResult` and `snapshot` across failed runs, user cancellations, and `clearError()`.
     - Reactive staleness detection via `!isMeasurementSnapshotCurrent(snapshot, circuit)`.
     - Execution timing tracking via `executionDurationMs` and `lastRunTimestamp`.
2. **`frontend/src/components/layout/TopToolbar.tsx`**:
   - Added optional `isValidating?: boolean` prop.
   - Refined button label (`"Validating..."` vs `"Simulating..."` vs `"Run Simulation"`).
   - Dynamic tooltip subtitle distinguishing pre-flight validation ("Checking circuit topology and electrical rules...") from MNA solver execution ("Solving circuit equations with MNA solver...").
3. **`frontend/src/App.tsx`**:
   - Instantiated `simulation = useSimulation({ circuit: editor.circuit })`.
   - Replaced Phase 3 temporary handler with `simulation.runSimulation`.
   - Wired `canSimulate`, `isSimulating`, `isValidating`, and `disabledReason` to `<TopToolbar>`.
   - Added floating dismissible error banner styled with system design tokens and bound to `simulation.clearError`.
4. **`frontend/src/hooks/__tests__/useSimulation.test.ts`**:
   - 23 comprehensive unit tests using controlled deferred promises covering:
     1. Initial idle state defaults.
     2. Preliminary eligibility calculation.
     3. Synchronous duplicate-run prevention guard.
     4. Successful simulation lifecycle (validating -> simulating -> success).
     5. Validation error blocking solver execution.
     6. Validation warnings allowing solver execution.
     7. Solver failure in response envelope handling.
     8. HTTP / network exception handling.
     9. `analysisOverride` mapping to simulation request and circuit document.
     10. Custom engine mapping in hook and run options.
     11. User cancellation via `cancelSimulation()`.
     12. `clearError()` without wiping results.
     13. `resetSimulation()` full baseline reset and cancellation.
     14. Unmount cleanup and late resolve suppression.
     15. Reactive staleness on circuit mutation.
     16. Execution duration and timestamp tracking.
     17. Cancellation during validation followed by late rejection.
     18. Cancellation during simulation followed by late resolution.
     19. Cancellation during simulation followed by late rejection.
     20. Reset during in-flight request: invalidates, aborts, resets state, and releases guard.
     21. Late resolution after reset cannot restore old results.
     22. Late rejection after reset cannot restore error state or invoke stale callbacks.
     23. Successful Run 1 followed by cancelled Run 2 preserves Run 1's result and snapshot.
5. **Ground-Placement Return Contract Correction (`frontend/src/hooks/useCircuitEditor.ts` & `frontend/src/hooks/__tests__/useCircuitEditor.test.ts`)**:
   - Corrected `placeGroundAttached()` to generate `groundId` synchronously before calling `commit()`, using `nextUniqueDesignator` and `createDefaultComponent`'s `idOverride` parameter.
   - Guaranteed the synchronous return value is non-empty and matches the created component ID without relying on deferred React state updater execution.
   - Updated `useCircuitEditor.test.ts` to assert non-empty returned ID and strict component ID match (`c.id === gnd1Id`, `c.id === gnd2Id`). Verified all 19 tests pass cleanly.

---

## 11. Phase 5 Implementation Summary (Results Dock & Simulation Results Presentation)
1. **Results Dock Container (`frontend/src/components/results/ResultsDock.tsx`)**:
   - Collapsible bottom panel with 38px collapsed height ("Ready to simulate", mode pill, stale indicator, execution time, quick Re-run, in-flight Cancel button) and 300px fixed expanded height.
   - Automatic expansion on new successful simulation run (`status === "success"` with new snapshot) and automatic switch to mode-appropriate tab (DC Table, Waveforms, or Phasors).
   - Dock remains collapsed at 38px on simulation failure; error badge and diagnostics count are visible in the collapsed header.
   - Result preservation: when subsequent runs fail or are cancelled, previous snapshot is retained with light loading overlay, allowing previous tables and waveforms to remain accessible.
2. **Engineering Utilities & Physics/Solver Conventions (`frontend/src/components/results/unitFormatting.ts`)**:
   - `formatEngineering()` with standard SI engineering prefixes ($p, n, \mu, m, \text{none}, k, M, G$).
   - `formatPhasorPolar()` ($|V| \angle \theta^\circ$) and `formatPhasorRect()` ($V_r + jV_i$).
   - DC Power Direction dual-threshold: $\varepsilon_P = \max(10^{-15}\text{ W}, 10^{-6} \times P_{\text{scale}})$ classifying into "Absorbing", "Supplying", or "Neutral" (within presentation tolerance).
   - AC Power & Reactive State: $\text{PF}_{\text{mag}} = \min(1.0, |P| / |S|)$, direction ("Absorbing", "Supplying", "Purely Reactive"), and reactive classification ($Q > 10^{-6}|S|$ Lagging/inductive, $Q < -10^{-6}|S|$ Leading/capacitive, else Unity).
3. **Presentation Tabs (`frontend/src/components/results/`)**:
   - `ResultsOverviewTab.tsx`: execution time ($t_{\text{exec}}$ ms), solver engine ("MNA Numerical Solver"), component count, node count, max $|V|$, total absorbed power, and amber stale warning banner with Re-run button.
   - `ResultsTableTab.tsx`: Node Voltages table ($V_n$, ground badge, connected terminals) and Component Operating Points table ($V$, $I$, $P$, power direction badge).
   - `PhasorTableTab.tsx`: $f$ and $\omega$ frequency readout, peak amplitude $|V_{\text{peak}}|$, RMS amplitude $V_{\text{RMS}} = |V|/\sqrt{2}$, polar/rectangular notation, and component complex power table ($P, Q, |S|, \text{PF}_{\text{mag}}$, direction, leading/lagging reactive state).
   - `DiagnosticsTab.tsx`: Pre-flight topological validation diagnostics list, solver error message/code/suggestions/context details, and ngspice cross-verification discrepancy table.
4. **Native SVG Transient Waveforms (`frontend/src/components/results/WaveformPlot.tsx`)**:
   - High-performance native SVG multi-trace chart ($t$ vs $V/I$) with auto-scaled axes, engineering unit tick labels, and zero external charting dependencies.
   - Signal toggle pills (hiding/showing traces on demand).
   - Interactive mouse crosshair with exact $(t_k, y_k)$ coordinate readout.
   - Absolute non-mutation of raw data arrays: arrays are treated as `readonly number[]` and downsampling is applied strictly to SVG path generation when $N > 1000$ points.
5. **Workspace Integration (`frontend/src/App.tsx`)**:
   - Integrated `<ResultsDock />` directly below workspace canvas layout, passing `simulation` and `editor.circuit`.
   - Removed duplicate floating error toast as error handling and diagnostics are managed within the Results Dock.
6. **Phase 5 Post-Implementation Remediation & Resolution**:
   - **Audit Finding 1 (Dock Expansion Lifecycle)**: Removed auto-expansion on `status === "error"`. Dock remains collapsed at 38px on failure with visible error badge and diagnostics count in the header. User manual collapse persists until next successful simulation. Previous successful simulation snapshots are preserved across subsequent failed or cancelled runs.
   - **Audit Finding 2 (Truthful Solver Identification)**: Truthfully identified MNA as the sole authoritative primary numerical solver (`Primary Solver: MNA (numerical)`); displayed ngspice verification status badge and comparison without claiming ngspice was the primary solver.
   - **Audit Finding 3 (Complete AC Phasor Measurements)**: Added component branch phasors ($V$ and $I$ polar, rectangular, and RMS) and complex impedance $Z = V/I$ with zero-current guard ($|I| < 10^{-12}\text{ A} \implies \text{"Open Circuit (N/A)"}$) and phase normalization strictly to $(-180^\circ, 180^\circ]$ mapping $-180^\circ \to +180^\circ$.
   - **Audit Finding 4 (DC Power Direction Policy & Tolerance Callout)**: Added explanatory callout card adjacent to the DC component operating-points table detailing the dual-threshold policy $\varepsilon_P = \max(10^{-15}\text{ W}, 10^{-6} \times P_{\text{scale}})$, dynamic threshold values, mixed-power caveat (e.g. 100 kW vs 50 mW), and authoritative backend measurement notice: *"The numerical backend power value displayed in the table remains authoritative and unmodified, subject to the solver's numerical precision."*
   - **Audit Finding 5 (Waveform Summary Metrics)**: Added summary metrics strip below transient SVG chart displaying $\min, \max, \text{pk-to-pk}$ computed on raw unmodified `trace.values` without mutating arrays or introducing downsampling distortions.
   - **Audit Finding 6 (Genuine Integration Test)**: Created `frontend/src/components/results/__tests__/ResultsDockIntegration.test.tsx` verifying the complete 7-step lifecycle with real `useCircuitEditor`, `useSimulation`, and `ResultsDock` (an in-memory React hook and component DOM integration test running in jsdom; it is not a browser end-to-end test).
7. **Verification Suite**:
   - 36 dedicated Vitest tests across `unitFormatting.test.ts` (19), `WaveformPlot.test.tsx` (4), `ResultsDock.test.tsx` (12), and `ResultsDockIntegration.test.tsx` (1).
   - Full frontend Vitest suite passing (23 files, 261 tests, 0 failed).
   - TypeScript and Vite production build clean (`tsc --noEmit && vite build`, 0 errors, 2.41s).
   - Full backend pytest suite passing (105 tests, 1 warning, 0 regressions).

---

## 12. Next Steps
- **Task 14B**: Contextual on-canvas measurement annotations and probes.
