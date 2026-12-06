# Task: Canonical Netlist Generation

## 1. Metadata
- **Task ID**: `07-canonical-netlist-generation`
- **Roadmap Phase**: Step 6 — Canonical netlist generation
- **Specification Source**: `docs/details/c SYSTEM ARCHITECTURE.md` (Section 7), `docs/details/d CORE ENGINE DESIGN.md` (Sections 14.1–14.4)
- **Status**: completed

## 2. Objective
Implement a deterministic, deeply immutable canonical internal netlist generator (`generate_canonical_netlist(circuit, graph, validation) -> CanonicalNetlist`) that maps the primary ground node to `0`, numbers remaining nodes `1, 2, ...`, preserves all 8 V1 component types and SI parameters, and gates on `validation.is_valid`.

## 3. Scope Boundaries
- **In scope**: `backend/app/engine/netlist.py`, `backend/app/engine/__init__.py`, `backend/tests/test_netlist.py`, `docs/development/tasks/07-canonical-netlist-generation.md`, `docs/development/PROGRESS.md`.
- **Out of scope**: MNA/DC/AC/Transient solvers, ngspice export, Gemini API, Task 04/05/06 edits, frontend changes, Docker config changes, and `docs/details/*` edits.

## 4. Acceptance Criteria
- [x] `CanonicalNetlist`, `NetlistElement`, and `generate_canonical_netlist()` implemented in `backend/app/engine/netlist.py`.
- [x] `node_map` and `NetlistElement.parameters` are deeply immutable (`MappingProxyType`).
- [x] Primary ground maps to `0`; additional disconnected ground nodes are numbered `1, 2, ...` and never merged with `0`; ungrounded circuits number all nodes `1, 2, ...`.
- [x] All 8 V1 component types, exact SI parameter fields, polarity ordering, and deterministic sorting are preserved; visual metadata is excluded.
- [x] Invalid `ValidationResult` (`not validation.is_valid`) raises `ValueError`.
- [x] `docker compose exec -T backend pytest -v` passes all existing and new netlist tests.
- [x] Task 04/05/06 files, `docs/details/*`, frontend, and Docker config remain untouched.
