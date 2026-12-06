# Task: Connectivity Mapping & Measurement Data Contract (14A)

## 1. Metadata
- **Task ID**: `14a-connectivity-measurement-contract`
- **Roadmap Phase**: Task 14A — prerequisite for Task 14B and coordination point for Task 14
- **Specification Source**:
  - `docs/details/b Frontend Description.md` §§12.3–12.4
  - `docs/details/c SYSTEM ARCHITECTURE.md` §13 (Analysis Result Structure)
  - `docs/details/d CORE ENGINE DESIGN.md` §§22.3–22.4
- **Status**: completed (2026-12-06)
- **Dependencies**: Tasks 05–12 (completed), Task 13 (completed)
- **Follow-up owner**: Task 14 remains the sole owner of the frontend simulation run/persistence pipeline. Task 14A must not create a competing pipeline.

## 2. Objective
Extend the existing simulation result contract so the frontend can map component terminals and explicit junctions to the backend-authoritative electrical nodes, and add a typed frontend measurement-data layer that consumes that contract without duplicating connectivity logic.

## 3. Current State
- Backend `run_simulation()` returns `node_voltages`, `branch_currents`, `component_voltages`, and `component_powers` / `complex_powers`.
- Node voltages were keyed by internal solver indices (`0`, `1`, …), not by stable electrical node identifiers.
- The result contained no mapping from terminals or junctions to electrical nodes.
- The frontend had no simulation results types, parser, fingerprint, or staleness model.
- Task 14 (frontend/backend simulation integration) has not started, so no frontend simulation pipeline exists.

## 4. In Scope
### Backend
- Add a deterministic `connectivity` block to every successful simulation result (DC, AC, Transient) containing:
  - `nodes`: canonical electrical nodes keyed by node ID, each with `id`, `is_ground`, a stable display `anchor`, terminal membership, and junction membership;
  - `terminal_nodes`: nested `component_id` → `terminal_id` → node ID map (unambiguous for arbitrary IDs);
  - `junction_nodes`: junction ID → node ID map.
- Re-key serialized `node_voltages` by the canonical electrical node IDs used in `connectivity.nodes` instead of internal solver indices.
- Keep component results keyed by component ID.
- Anchor format and rules:
  1. On a grounded net, prefer the lexicographically smallest terminal belonging to a `ground` component; emit `terminal:<component_id>:<terminal_id>`.
  2. Otherwise use the lexicographically smallest component terminal in the same format.
  3. If the net has no component terminals, emit `junction:<smallest junction id>`.
- Document that the canonical node ID (`n0`, `n1`, …) is analysis-local and must not be used as persistent identity.

### Frontend data contract
- Add typed representations for raw simulation responses, connectivity, measurement values, and a normalized `MeasurementSnapshot`.
- Add a pure parser that rejects failed/incomplete responses, circuit mismatches, malformed values, and incomplete/inconsistent connectivity. It never infers values.
- Add a deterministic electrical fingerprint covering components, terminal IDs/order, parameters, connections, junctions, and analysis configuration; exclude visual position, rotation, labels, designators, terminal names, wire waypoints, junction positions, metadata, and annotation preferences.
- Add staleness helpers comparing a snapshot with the current circuit.
- Add endpoint-to-node lookup and typed accessors for component/node measurements.
- Normalize values by mode: DC scalar, AC phasor (`{real, imag}`), Transient waveform with shared `time_points`.
- Document current reference directions (the contract, not UI rendering):
  - Component current: terminal order `0 → 1` through the component (passive sign convention). Negative means the opposite direction.
  - Wire current (when uniquely determined): wire `source → target`. Negative means the opposite direction.

## 5. Out of Scope
- Context menus, annotation rendering, visibility state, persistence, rename UI.
- Any new simulation endpoint, fetch client, workspace bootstrap, project creation, or Run Simulation flow.
- Changes to MNA, validation, netlist generation, graph construction, or simulation mathematics.
- Changes to `CircuitDocument` electrical schemas.
- Annotation preferences in `CircuitDocument` or undo/redo.
- Any edit to `docs/details/`.

## 6. Expected Files
- **Modify**: `backend/app/services/simulation_service.py`
- **Create**: `backend/tests/test_simulation_connectivity.py`
- **Modify**: `backend/tests/test_api_projects_and_simulation.py` (API contract assertion)
- **Create**: `frontend/src/types/measurements.ts`
- **Create**: `frontend/src/utils/measurementContract.ts`
- **Create**: `frontend/src/utils/__tests__/measurementContract.test.ts`
- **Create/Modify**: task and progress documentation
- **Do not touch**: `docs/details/` and unrelated files

## 7. Implementation Plan
1. Add `_serialize_connectivity()` and node-ID remapping helpers in `simulation_service.py`.
2. Include the connectivity block and remapped node voltages in DC, AC, and Transient serialization.
3. Add backend tests for complete terminal/junction coverage, ground anchoring, node-voltage key alignment, and determinism.
4. Add frontend measurement types.
5. Add the parser, fingerprint, staleness check, endpoint lookup, and measurement accessors.
6. Add frontend unit tests for the contract, fingerprint stability, and stale detection.
7. Run focused tests, then the full backend/frontend suites, typecheck, and build.
8. Record verified results in this task file and `PROGRESS.md`.
9. Only after 14A passes, start 14B.

## 8. Tests
- Backend focused (`backend/tests/test_simulation_connectivity.py`):
  - Every component terminal and junction appears exactly once in the mapping.
  - Node membership and terminal/junction maps agree in both directions.
  - Grounded nodes use the smallest ground-component terminal anchor when a smaller non-ground terminal also exists.
  - Terminal-free nodes use `junction:<smallest junction id>`.
  - `node_voltages` keys exactly match `connectivity.nodes` keys.
  - Repeated simulations produce identical connectivity blocks.
  - AC and Transient results include the same contract with mode-appropriate values.
- Frontend focused (`frontend/src/utils/__tests__/measurementContract.test.ts`):
  - Parser accepts complete DC/AC/Transient responses and rejects failed, missing-result, missing-run-ID, missing-connectivity, incomplete-connectivity, extra-node-value, circuit-mismatch, and malformed-mode responses.
  - Terminal, junction, and endpoint lookup return the correct node ID or `null`.
  - Typed accessors return normalized scalar/phasor/waveform values.
  - Fingerprint is deterministic under object-key reordering and stable under visual-only changes.
  - Fingerprint changes for parameter, connection, junction, or analysis changes.
  - Staleness detection returns true/false correctly and does not reject visual-only edits.
- Regression:
  - `docker compose exec -T backend pytest -q`
  - `docker compose exec -T frontend npm test`
  - `docker compose exec -T frontend npm run typecheck`
  - `docker compose exec -T frontend npm run build`

## 9. Acceptance Criteria
- Successful DC, AC, and Transient results include a complete deterministic connectivity block.
- Serialized node voltages are keyed by the same canonical node IDs as the connectivity block.
- No frontend connectivity reconstruction is required to map a terminal or junction to a node.
- The parser rejects every incomplete or mismatched payload instead of inferring or fabricating values.
- The frontend parser and staleness helpers are pure and unit-tested.
- The electrical fingerprint ignores visual/editor metadata but changes for electrical or analysis changes.
- Component current and uniquely determined wire current reference directions are documented for 14B.
- No new simulation pipeline, endpoint, or UI is introduced.
- No electrical schema, simulation mathematics, or `docs/details/` file is modified.
- Existing tests continue to pass.

## 10. Risks / Dependencies
- **Contract shape**: node-voltage keys changed from internal indices to canonical node IDs. No frontend consumer existed at implementation time, so this was safe; Task 14 must use the new contract.
- **Node identity**: canonical IDs are analysis-local. 14B must use anchors plus terminal-membership fingerprints, not `nX`, for names.
- **Task 14 coordination**: this task supplies the contract only. Task 14 must build the actual request/submit/result pipeline and feed snapshots to 14B. 14B is not started because end-to-end live values cannot be verified until Task 14 exists.
- **No live UI verification**: 14A is data-only; browser verification belongs to 14B.

## 11. Verification Results
Implemented on 2026-12-06.

### Backend changes
- `backend/app/services/simulation_service.py`
  - Added `_node_anchor()`, `_serialize_connectivity()`, `_remap_node_keys()`.
  - Added `connectivity` to DC, AC, and Transient results.
  - Re-keyed serialized `node_voltages` from solver indices to canonical electrical node IDs.
  - Kept `branch_currents`, `component_voltages`, and power maps keyed by component ID.
- `backend/tests/test_simulation_connectivity.py` (new, 4 tests)
  - Complete terminal/junction coverage and bidirectional membership consistency.
  - Ground-component anchor preference and junction-only fallback.
  - DC/AC/Transient contract alignment and remapped node-voltage keys.
  - Determinism across repeated runs.
- `backend/tests/test_api_projects_and_simulation.py`
  - Added an API-level assertion that a completed `/simulate` response contains the connectivity block, maps every terminal, and keys `node_voltages` by those node IDs.

### Frontend changes
- `frontend/src/types/measurements.ts` (new)
  - Raw response/result types, connectivity types, normalized `MeasurementValue` union, and `MeasurementSnapshot`.
- `frontend/src/utils/measurementContract.ts` (new)
  - Strict parser with connectivity-coverage validation.
  - Mode-aware scalar/phasor/waveform normalization.
  - Canonical electrical fingerprint and `isMeasurementSnapshotCurrent()`.
  - Terminal/junction/endpoint lookup and measurement accessors.
- `frontend/src/utils/__tests__/measurementContract.test.ts` (new, 8 tests)
  - DC/AC/Transient parsing, lookups, accessors, rejection cases, fingerprint stability/change cases, and staleness.

### Commands and actual results
- `docker compose exec -T backend pytest -q tests/test_simulation_connectivity.py` → **4 passed, 1 warning**.
- `docker compose exec -T backend pytest -q tests/test_api_projects_and_simulation.py tests/test_simulation_connectivity.py` → **8 passed, 1 warning**.
- `docker compose exec -T frontend npm test -- --run src/utils/__tests__/measurementContract.test.ts` → **8 passed**.
- `docker compose exec -T frontend npm run typecheck` → **0 errors**.
- `docker compose exec -T backend pytest -q` → **92 passed, 1 warning**.
- `docker compose exec -T frontend npm test` → **47 passed (6 files)**.
- `docker compose exec -T frontend npm run build` → **success (1.91s)**.

### Limitations / notes
- Serialized `node_voltages` keys changed from solver indices (`"0"`, `"1"`, …) to canonical graph node IDs (`"n0"`, `"n1"`, …). No frontend consumer existed at the time of this change; Task 14 must use the new contract.
- The backend connectivity contract is data-only; no UI or simulation client was added.
- Live browser verification is not applicable to 14A.

## 12. Outstanding Follow-Ups
- **Task 14**: consume the connectivity contract in the simulation integration flow and supply `MeasurementSnapshot` values.
- **Task 14B**: implement contextual annotations using this contract. It remains gated on the Task 14 snapshot supply for end-to-end live values; the typed null-snapshot path can be built only after that coordination is resolved.
- **Future**: project-level and collaborative persistence for annotation preferences (14B uses a replaceable store abstraction).
