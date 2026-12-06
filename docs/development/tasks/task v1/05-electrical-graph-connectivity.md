# Task: Electrical Graph and Connectivity Reconstruction

## 1. Metadata
- **Task ID**: `05-electrical-graph-connectivity`
- **Roadmap Phase**: Step 4 — Electrical graph and connectivity reconstruction
- **Specification Source**: `docs/details/c SYSTEM ARCHITECTURE.md` (Sections 5.1–5.3), `docs/details/d CORE ENGINE DESIGN.md` (Sections 5.1–5.3)
- **Status**: completed

## 2. Objective
Implement a deterministic electrical connectivity reconstruction engine using Union-Find (Disjoint Set Union) that transforms a valid `CircuitDocument` into an `ElectricalGraph` with canonical node IDs (`n0`, `n1`, ...), terminal-to-node mappings, junction-to-node mappings, and explicit ground-reference flags.

## 3. Scope Boundaries
- **In scope**: `backend/app/engine/union_find.py`, `backend/app/engine/graph.py`, `backend/app/engine/__init__.py`, `backend/tests/test_connectivity.py`, `docs/development/tasks/05-electrical-graph-connectivity.md`, `docs/development/PROGRESS.md`.
- **Out of scope**: Circuit validation/diagnostics, floating-node/source-conflict detection, netlist generation, MNA/DC/AC/Transient solvers, ngspice, Gemini API, Task 04 schema edits, frontend changes, Docker config changes, and `docs/details/*` edits.

## 4. Acceptance Criteria
- [x] `DisjointSetUnion` and `build_electrical_graph(circuit: CircuitDocument) -> ElectricalGraph` implemented cleanly in `backend/app/engine/`.
- [x] `TerminalKey` is immutable and hashable.
- [x] Node IDs and returned mappings are 100% deterministic regardless of input array ordering or visual metadata.
- [x] Connected and disconnected ground symbols are handled accurately without auto-merging disconnected grounds.
- [x] Isolated terminals and junction-only nodes are preserved without performing validation or diagnostics.
- [x] `docker compose exec -T backend pytest -v` passes all existing and new connectivity tests.
- [x] Task 04 schemas, `docs/details/*`, `frontend/*`, `compose.yaml`, and `backend/Dockerfile` remain untouched.
