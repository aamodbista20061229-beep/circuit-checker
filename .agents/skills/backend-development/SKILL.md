---
name: backend-development
description: Backend development using Python and FastAPI for Circuit Checker.
---
# Skill: Backend Development

Before backend work, read the relevant specifications in `docs/details/`, especially:
- `c SYSTEM ARCHITECTURE.md`
- `d CORE ENGINE DESIGN.md`

## Rules
- Follow the existing backend structure and conventions; inspect before changing.
- Use Python and FastAPI as specified by the project documentation.
- Keep modules separated by responsibility.
- Validate incoming data with the project's schema approach.
- Treat backend connectivity, validation, and numerical analysis as authoritative.
- Keep circuit visual geometry separate from the electrical graph.
- Preserve explicit terminals, endpoints, junctions, and ground-reference rules.
- Use the canonical internal circuit/netlist representation described in the specifications.
- MNA is the general-purpose solver; do not create topology-specific hardcoded solvers.
- Keep Gemini out of authoritative numerical calculations.
- Use ngspice for independent verification where the task requires it.
- Add or update focused tests for changed behavior.
- Do not add dependencies or alter infrastructure without including the reason in the plan.
- Do not edit `docs/details/` unless explicitly authorized.
