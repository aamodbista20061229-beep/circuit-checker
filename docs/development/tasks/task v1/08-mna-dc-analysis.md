# Task: MNA Foundation and DC Analysis

## 1. Metadata
- **Task ID**: `08-mna-dc-analysis`
- **Roadmap Phase**: Step 7 — MNA foundation and DC analysis
- **Specification Source**: `docs/details/c SYSTEM ARCHITECTURE.md` (Sections 8.1–8.2), `docs/details/d CORE ENGINE DESIGN.md` (Sections 15.1–15.4)
- **Status**: completed

## 2. Objective
Establish the Modified Nodal Analysis (MNA) matrix assembly and pure-Python scaled-partial-pivoting linear solver (`backend/app/engine/mna.py`), and implement DC operating-point analysis (`backend/app/engine/dc_solver.py`) consuming `CanonicalNetlist` with unified passive sign convention.

## 3. Scope Boundaries
- **In scope**: `backend/app/engine/mna.py`, `backend/app/engine/dc_solver.py`, `backend/app/engine/__init__.py`, `backend/tests/test_dc_solver.py`, `docs/development/tasks/08-mna-dc-analysis.md`, `docs/development/PROGRESS.md`.
- **Out of scope**: AC analysis, transient analysis, ngspice, Gemini API, NumPy/SciPy additions, Task 04–07 edits, frontend changes, Docker config changes, and `docs/details/*` edits.

## 4. Acceptance Criteria
- [x] MNA matrix assembly (`assemble_dc_mna`) is separated from the linear-system solver (`solve_linear_system`) using pure-Python Gaussian elimination with scaled partial pivoting (swapping row scale factors on row swap, scale-aware tolerance `1e-12 * scale[k]`).
- [x] `solve_dc(netlist: CanonicalNetlist) -> DCAnalysisResult` computes deeply immutable `node_voltages`, `branch_currents`, `component_voltages`, and `component_powers` using the unified passive sign convention.
- [x] Ungrounded, floating, singular, and contradictory circuits raise `SingularCircuitError`.
- [x] `docker compose exec -T backend pytest -v` passes all existing and new DC solver tests.
- [x] Task 04–07 files, `docs/details/*`, frontend, and Docker config remain untouched.
