# Task: Component and Circuit Data Schemas

## 1. Metadata
- **Task ID**: `04-component-and-circuit-schemas`
- **Roadmap Phase**: Step 3 — Component and circuit data schemas
- **Specification Source**: `docs/details/c SYSTEM ARCHITECTURE.md` (Sections 4.2, 4.3, 12.1–12.3), `docs/details/d CORE ENGINE DESIGN.md` (Sections 2.1, 3.1, 4.1–4.3, 6.1, 7.1–7.2)
- **Status**: completed

## 2. Objective
Establish a stable, versioned Pydantic v2 data model (`schema_version: "1.0"`) for representing V1 electrical circuits, their 8 supported component types, explicit terminals, wire/junction connections, visual metadata, and analysis configuration (`dc`, `ac`, `transient`).

## 3. Scope Boundaries
- **In scope**: `backend/app/schemas/components.py`, `backend/app/schemas/circuit.py`, `backend/app/schemas/__init__.py`, `backend/tests/test_circuit_schemas.py`, `docs/development/tasks/04-component-and-circuit-schemas.md`, `docs/development/PROGRESS.md`.
- **Out of scope**: Connectivity reconstruction (Union-Find), netlist generation, electrical/topology validation, MNA/DC/AC/Transient solvers, ngspice, Gemini API, frontend changes, Docker config changes, and `docs/details/*` edits.

## 4. Acceptance Criteria
- [x] `backend/app/schemas/components.py` implements all 8 V1 component types as explicit typed Pydantic models bound via a discriminated union on `type`, rejecting mismatched parameter structures.
- [x] All floating-point electrical and visual values enforce finite-number validation and SI units.
- [x] `AnalysisConfig` validates `dc`, `ac` (requires positive `ac_frequency_hz`), and `transient` (requires positive `t_stop_s` and `t_step_s`, with `t_step_s <= t_stop_s`).
- [x] Terminal IDs are unique within their owning component, and `WireConnection` endpoint references resolve using both `component_id` and `terminal_id` (or `junction_id`).
- [x] Visual metadata (`position`, `rotation`, `waypoints`) is strictly separated from electrical connectivity.
- [x] `docker compose exec -T backend pytest -v` passes all existing and new tests.
- [x] `docs/details/*`, `frontend/*`, `compose.yaml`, and `backend/Dockerfile` remain untouched.
