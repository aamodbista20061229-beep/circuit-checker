# Circuit Checker — Development Roadmap

## Specification authority
The approved product specifications live in `docs/details/`:

- `a WHAT IT WILL BE DOING.md`
- `b Frontend Description.md`
- `c SYSTEM ARCHITECTURE.md`
- `d CORE ENGINE DESIGN.md`

These are the source of truth. Do not duplicate them under `docs/development/` and do not edit them without explicit user authorization.

## Implementation sequence
This is a sequence of bounded tasks, not permission to implement everything at once. Create or select one task file at a time under `docs/development/tasks/`.

1. Repository and development-environment audit
2. Backend foundational package and configuration
3. Component and circuit data schemas
4. Electrical graph and connectivity reconstruction
5. Circuit validation and diagnostics
6. Canonical netlist generation
7. MNA foundation and DC analysis
8. AC steady-state analysis
9. Transient analysis
10. ngspice export, execution, and verification
11. API contracts and backend integration
12. Frontend application shell and design tokens
13. Circuit canvas and component interactions
14. Frontend/backend circuit submission and result rendering
15. Gemini-assisted circuit interpretation and explanation
16. End-to-end tests, packaging, and release checks

## Task discipline
- Work on exactly one approved task at a time.
- Plan first; wait for user approval before editing.
- A task is complete only when its acceptance criteria and required tests are verified.
- Update `PROGRESS.md` after each approved task.
