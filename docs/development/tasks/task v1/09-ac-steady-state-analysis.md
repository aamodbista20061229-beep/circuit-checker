# Task: AC Steady-State Analysis

## 1. Metadata
- **Task ID**: `09-ac-steady-state-analysis`
- **Roadmap Phase**: Step 8 — AC steady-state analysis
- **Specification Source**: `docs/details/c SYSTEM ARCHITECTURE.md` (Section 8.3), `docs/details/d CORE ENGINE DESIGN.md` (Sections 7.2, 17.1–17.2)
- **Status**: completed

## 2. Objective
Implement frequency-domain AC steady-state phasor analysis (`backend/app/engine/ac_solver.py`) using complex MNA, pure-Python complex Gaussian elimination with scaled partial pivoting, peak phasor conventions, `S = 0.5 * V * conj(I)` complex power, and strict frequency consistency validation.

## 3. Scope Boundaries
- **In scope**: `backend/app/engine/ac_solver.py`, `backend/app/engine/__init__.py`, `backend/tests/test_ac_solver.py`, `docs/development/tasks/09-ac-steady-state-analysis.md`, `docs/development/PROGRESS.md`.
- **Out of scope**: Transient analysis, ngspice, Gemini API, API integration, NumPy/SciPy additions, Task 04–08 edits, frontend changes, Docker config changes, and `docs/details/*` edits.

## 4. Acceptance Criteria
- [x] `ComplexMNASystem`, `assemble_ac_mna`, `solve_complex_linear_system`, `ACAnalysisResult`, and `solve_ac` implemented in `backend/app/engine/ac_solver.py`.
- [x] Frequency inference and validation enforce `math.isclose(..., rel_tol=1e-9, abs_tol=1e-12)` and reject `frequency_hz <= 0`, non-finite frequencies, or mismatched source frequencies.
- [x] Peak phasors, passive sign convention, `S = 0.5 * v_comp * i_comp.conjugate()`, and zero-AC-impedance DC sources are handled accurately.
- [x] `docker compose exec -T backend pytest -v` passes all existing and new AC solver tests.
- [x] Task 04–08 files, `docs/details/*`, frontend, and Docker config remain untouched.
