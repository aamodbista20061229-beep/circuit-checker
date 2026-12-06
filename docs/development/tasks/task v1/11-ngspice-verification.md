# Task: ngspice Export, Execution and Verification

## 1. Metadata
- **Task ID**: `11-ngspice-verification`
- **Roadmap Phase**: Step 10 — ngspice export, execution, and verification
- **Specification Source**: `docs/details/c SYSTEM ARCHITECTURE.md` (Section 9), `docs/details/d CORE ENGINE DESIGN.md` (Sections 19.1–19.4)
- **Status**: completed

## 2. Objective
Implement an isolated ngspice verification layer (`backend/app/verification/`) that exports `CanonicalNetlist` to ngspice netlists, executes `ngspice -b` safely in bounded temporary directories, parses deterministic `wrdata` outputs, and compares DC, AC, and transient results against our MNA solvers without replacing or coupling to them.

## 3. Scope Boundaries
- **In scope**: `backend/Dockerfile` (`ngspice` package), `backend/app/verification/*`, `backend/tests/test_ngspice_verification.py`, `docs/development/tasks/11-ngspice-verification.md`, `docs/development/PROGRESS.md`.
- **Out of scope**: Tasks 04–10 edits, Gemini API, API integration, frontend changes, and `docs/details/*` edits.

## 4. Acceptance Criteria
- [x] `ngspice` installed in `backend/Dockerfile` and verified in the backend container.
- [x] `ngspice_exporter.py` exports all 8 V1 component types across DC, AC, and transient (`uic` + explicit `IC=`).
- [x] `ngspice_runner.py` uses `shell=False`, `TemporaryDirectory()`, file-backed bounded `stdout`/`stderr` capture (`16_384` bytes), and timeouts.
- [x] `ngspice_parser.py` parses deterministic `wrdata` outputs and raises `NgspiceParseError` on malformed/missing/incomplete data.
- [x] `verifier.py` compares node voltages and supported component currents with scale-aware tolerances and `VerificationStatus`.
- [x] `docker compose exec -T backend pytest -v` passes all existing and new verification tests.
