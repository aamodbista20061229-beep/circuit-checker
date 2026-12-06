# Circuit Checker — V1 Development Roadmap

## V1 Objective
Build **Circuit Builder V1**: a complete online electrical circuit editor and deterministic simulator (linear passive R, L, C circuits and V1 sources across DC, AC, and Transient analyses) that works **without AI or Gemini API access**.

## Specification authority
The approved product specifications live in `docs/details/`:

- `a WHAT IT WILL BE DOING.md`
- `b Frontend Description.md`
- `c SYSTEM ARCHITECTURE.md`
- `d CORE ENGINE DESIGN.md`

These are the source of truth. Do not duplicate them under `docs/development/` and do not edit them without explicit user authorization.

## Task documentation separation
- V1 task documentation belongs in `docs/development/tasks/task v1/`.
- V2 task documentation (including future AI/Gemini features) belongs in `docs/development/tasks/task v2/`.
- Existing completed/in-progress task documents (`01`–`11` under `docs/development/tasks/`) retain their current IDs and filenames.
- This roadmap documents **V1 only**.

## Implementation sequence (Tasks 01–19, plus canvas follow-ups 13A/13B)
This is a sequence of bounded tasks, not permission to implement everything at once.

| Task | Title | Scope | Dependencies | Status |
|---|---|---|---|---|
| **Task 01** | Repository & Docker Dev Environment | `compose.yaml`, backend/frontend Docker shells, healthchecks | — | Completed |
| **Task 02** | Frontend Workspace Foundation & Design System | Toolbar, theme/tokens, component palette, properties panel, canvas shell, bottom results panel | Task 01 | In progress |
| **Task 03** | Backend Foundation & Configuration | FastAPI app factory, `Settings`, structured `ErrorResponse`, logging, `/api/v1` | Task 01 | Completed |
| **Task 04** | Component & Circuit Data Schemas | Versioned `CircuitDocument`, 8 V1 component models, `AnalysisConfig` | Task 03 | Completed |
| **Task 05** | Electrical Graph & Connectivity Reconstruction | Union-Find, deterministic `ElectricalGraph`, ground-reference tracking | Task 04 | Completed |
| **Task 06** | Circuit Validation & Diagnostics | `validate_circuit()`, `AnalysisReadiness`, polarity-aware source checks | Task 04, 05 | Completed |
| **Task 07** | Canonical Netlist Generation | Deeply immutable `CanonicalNetlist`, ground `0` mapping | Task 04–06 | Completed |
| **Task 08** | MNA Foundation & DC Analysis | `assemble_dc_mna`, scaled partial pivoting, `solve_dc()` | Task 07 | Completed |
| **Task 09** | AC Steady-State Analysis | Complex MNA, `solve_ac()`, peak phasors, complex power | Task 07, 08 | Completed |
| **Task 10** | Transient Analysis | Backward Euler `solve_transient()`, `t=0` IC solve, time-domain sources | Task 07, 08 | Completed |
| **Task 11** | ngspice Export, Execution & Verification | `ngspice` in Docker, `wrdata` export/parser, `verify_dc/ac/transient` | Task 07–10 | Completed |
| **Task 12** | API Contracts, Server Persistence & Simulation Endpoints | Versioned `/api/v1` REST endpoints for project CRUD, validation, and DC/AC/Transient simulation + ngspice verification; server-side persistence with extensible ownership/revision model for Task 15 | Task 03–11 | Pending |
| **Task 13** | Interactive Circuit Canvas & Wiring | Component placement, move/rotate/delete, wire creation/editing/deletion, junctions, property editing | Task 02, 04 | Completed |
| **Task 13A** | Dotted Schematic Workspace & Logical Grid Alignment | Replace square-line grid with adaptive dots tied to the 20px logical snap grid; verify terminal/junction/bend alignment at all rotations and zooms; no data or connectivity changes | Task 13 | Proposed (design in `docs/development/canvas-reassessment.md`) |
| **Task 13B** | Selection & Editing Parity | Ctrl+Click multi-select, box selection, copy/paste/duplicate, click-to-place, manual wire-bend editing on the shared snap grid, keyboard-shortcut polish | Task 13, 13A | Proposed (not approved) |
| **Task 14** | Frontend/Backend Simulation & Results Integration | Submit circuit to `/api/v1`, loading/error states, render diagnostics, DC/AC/Transient measurements & waveforms; owns the sole simulation run/persistence pipeline | Task 12, 13 | Pending |
| **Task 14A** | Connectivity Mapping & Measurement Data Contract | Backend result `connectivity` block (node IDs, anchors, terminal/junction maps, node-ID-keyed voltages) and frontend typed snapshot/parser/fingerprint/staleness layer; no UI or new simulation pipeline | Task 12, 13 | Completed (2026-12-06) |
| **Task 14B** | Contextual Measurement Display & Annotation Controls | Right-click Show/Hide measurement items, on-canvas annotations, global visibility, node rename, replaceable preference store, current-direction and analysis-specific formatting, stale-result protection; consumes Task 14 snapshots | Task 13, 14A, Task 14 integration | Not started (14A complete; live end-to-end gated on Task 14 snapshots) |
| **Task 15** | Guest-First Identity, Sessions & Invitation Links | Zero-signup guest workspaces, revocable session credentials, cryptographically random hashed invitation tokens, owner/editor/viewer RBAC | Task 12 | Pending |
| **Task 16** | Real-Time Online Collaboration | WebSocket sync, live cursors (name/color), presence, simultaneous editing/selection, concurrent conflict handling, revision tracking, stale-update protection, reconnection/recovery, server-authoritative state, shared simulation results tied to exact circuit revisions | Task 13, 14, 15 | Pending |
| **Task 17** | Public Website, Accounts & Guest Project Claiming | Public landing page, signup/sign-in pages, secure account auth/sessions, claiming/transferring guest projects without data loss | Task 15, 16 | Pending |
| **Task 18** | V1 Security Verification & Audit | Final security audit of auth/guest sessions, token hashing/revocation, endpoint & WebSocket RBAC, project isolation, HTTPS/WSS config, automated security tests | Task 12, 15–17 | Pending |
| **Task 19** | End-to-End Testing, Production Deployment & V1 Release | Multi-user/multi-browser E2E tests, simulation regression, production deployment setup, final V1 release verification | Task 12–18 | Pending |

## Canvas refinement (Task 13 follow-up)

The user asked for a CircuitLab-style schematic workspace: evenly spaced dots instead of square grid lines, with those dots representing real logical snap positions. The full design, current-state audit, alignment proof, implementation options, test plan, and risk register live in `docs/development/canvas-reassessment.md`.

- **Task 13A** is the bounded grid-only task. It depends on completed Task 13 and on explicit authorization to treat dots as the approved canvas visual, because the current frontend specification still says “fine square grid lines” and “stronger major grid lines” (`docs/details/b Frontend Description.md` §5). It must not change `CircuitDocument`, component/junction positions, terminal offsets, or electrical connectivity.
- **Task 13B** covers CircuitLab-like editing parity (multi-select, box select, copy/paste/duplicate, click-to-place, wire bends). It depends on Task 13A for shared grid/snap helpers and should be planned separately because it changes selection state and undo semantics.
- **Tests for 13A** must cover dot-origin math under pan/zoom, negative viewport values, zoom-threshold layer visibility, terminal/dot alignment for all 8 component types at `0°/90°/180°/270°`, snap behaviour for placement/move/junction insertion, plus unchanged connectivity, undo/redo, and existing frontend/backend suites.
- **Key risks** are dot/logical-grid drift, React Flow’s built-in dot half-cell offset, overcrowding at low zoom, oversized dots at high zoom, off-grid legacy positions, and the line-vs-dot specification conflict. Mitigations are documented in the reassessment.

## Measurement annotations (Task 14 follow-up)

Task 14 remains the single owner of the simulation request/result/persistence pipeline. Tasks 14A and 14B add the data contract and the contextual annotation layer without creating a competing pipeline.

- **14A** adds a deterministic backend `connectivity` block to successful simulation results, re-keys node voltages by canonical electrical node IDs, and adds a pure frontend measurement snapshot/parser/fingerprint/staleness layer. It adds no UI, no fetch client, and no new endpoint.
- **14B** consumes a `MeasurementSnapshot` supplied by Task 14 and adds right-click Show/Hide controls, on-canvas annotations, a global visibility option, node renaming, and a replaceable preference store.
- **Node names** are keyed by a display anchor plus the net’s sorted terminal membership. Split/merge/rewire never silently transfers a name; orphaned names are retained but not displayed until the same anchor and membership return.
- **Current directions** are fixed: component current is terminal `0 → 1` (passive sign convention); uniquely measurable wire current is wire `source → target`. Negative values mean the opposite direction. Non-unique ideal-wire currents are never displayed.
- **Analysis display**: DC scalars, AC magnitude/phase plus real/reactive power, and Transient final time-point value with its timestamp until waveform cursors exist.
- **Persistence** uses a replaceable preference-store interface. The initial implementation is localStorage keyed by `circuit_id`; annotation preferences never enter `CircuitDocument` electrical state or undo/redo.

## Task discipline
- Work on exactly one approved task at a time.
- Plan first; wait for user approval before editing.
- A task is complete only when its acceptance criteria and required tests are verified.
- Update `PROGRESS.md` after each approved task.
