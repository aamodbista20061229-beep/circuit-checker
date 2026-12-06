# Task: Circuit Validation and Diagnostics

## 1. Metadata
- **Task ID**: `06-circuit-validation-diagnostics`
- **Roadmap Phase**: Step 5 — Circuit validation and diagnostics
- **Specification Source**: `docs/details/c SYSTEM ARCHITECTURE.md` (Sections 6.1–6.4), `docs/details/d CORE ENGINE DESIGN.md` (Sections 5.3, 13.1–13.3)
- **Status**: completed

## 2. Objective
Implement a deterministic circuit validation and diagnostics engine (`validate_circuit(circuit, graph) -> ValidationResult`) that inspects a `CircuitDocument` and its reconstructed `ElectricalGraph`, reports structured `Diagnostic` objects (`error`, `warning`, `info`), and computes independent `AnalysisReadiness` (`dc`, `ac`, `transient`) without mutating either input.

## 3. Scope Boundaries
- **In scope**: `backend/app/engine/validation.py`, `backend/app/engine/__init__.py`, `backend/tests/test_validation.py`, `docs/development/tasks/06-circuit-validation-diagnostics.md`, `docs/development/PROGRESS.md`.
- **Out of scope**: Netlist generation, MNA/DC/AC/Transient solvers, ngspice, Gemini API, Task 04 schema edits, Task 05 graph edits, frontend changes, Docker config changes, and `docs/details/*` edits.

## 4. Acceptance Criteria
- [x] `validate_circuit(circuit, graph) -> ValidationResult` implemented in `backend/app/engine/validation.py`.
- [x] Independent `AnalysisReadiness` (`dc`, `ac`, `transient`) evaluated per mode, with `is_valid` reflecting `circuit.analysis.mode` and `NO_INDEPENDENT_SOURCE` reported as `info` without blocking readiness.
- [x] Bipartite component-node traversal detects `DISCONNECTED_SUBCIRCUIT` and `FLOATING_SUBCIRCUIT`; open terminals (`UNCONNECTED_TERMINAL`) and isolated junctions (`ISOLATED_JUNCTION`) are detected accurately.
- [x] Polarity-aware, mode-independent voltage-source conflict detection (`VOLTAGE_SOURCE_SHORT_CIRCUIT`, `CONFLICTING_VOLTAGE_SOURCES`) handles DC, AC, and transient (including zero-amplitude AC sources) accurately.
- [x] Diagnostics are canonically sorted and deterministic; neither `circuit` nor `graph` is mutated.
- [x] `docker compose exec -T backend pytest -v` passes all existing and new validation tests.
- [x] Task 04 schemas, Task 05 graph, `docs/details/*`, frontend, and Docker config remain untouched.
