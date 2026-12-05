# Circuit Checker — Agent Instructions

## 1. Project purpose
Build Circuit Checker according to the approved specifications in `docs/details/`. The application is a numerical circuit analysis and simulation tool for linear passive R, L, and C circuits and their combinations.

## 2. Source of truth — read before every task
The canonical product specifications are the four files below:

1. `docs/details/a WHAT IT WILL BE DOING.md`
2. `docs/details/b Frontend Description.md`
3. `docs/details/c SYSTEM ARCHITECTURE.md`
4. `docs/details/d CORE ENGINE DESIGN.md`

Read the relevant files before planning a task. Read all four when a task crosses frontend/backend boundaries or when scope is unclear.

**Do not create duplicate copies** of these specifications elsewhere in the repository.
**Do not edit, rename, move, or reorganize anything in `docs/details/`** unless the user explicitly authorizes that exact change.
If two specifications appear inconsistent, stop and report the conflict. Do not silently choose one.

## 3. Development workflow
Follow `.agents/skills/implementation-cycle/SKILL.md`.

For every task:
1. Read this file, the relevant skills, the relevant `docs/details/` specifications, and the task file.
2. Inspect the current repository state before proposing changes.
3. Produce a bounded implementation plan listing files to create/change, behavior, tests, risks, and acceptance criteria.
4. **Stop and wait for explicit user approval before editing files.**
5. After approval, implement only the approved task.
6. Run the focused tests and relevant regression tests.
7. Inspect the final diff for unrelated changes, secrets, and accidental specification edits.
8. Update `docs/development/PROGRESS.md` with actual outcomes.
9. Report files changed, tests actually run and their results, known limitations, and the next task.
10. Stop. Do not automatically start another task.

## 4. Scope control
- Never implement multiple roadmap tasks in one run.
- Never implement the whole roadmap at once.
- Never expand scope without asking.
- Do not refactor unrelated files or perform opportunistic cleanup.
- Do not overwrite existing user work.
- If a required dependency, decision, or specification is missing, ask before assuming.
- Prefer the smallest complete change that satisfies the approved task.

## 5. Engineering rules
- Follow the graph-based circuit model and backend-authoritative connectivity/validation described in `docs/details/`.
- Use Modified Nodal Analysis (MNA) as the general-purpose mathematical solver.
- Use ngspice for independent simulation/verification where specified.
- Gemini may interpret requests, assist with circuit construction, and explain results. It is not the numerical authority.
- Keep visual layout separate from electrical connectivity.
- Preserve explicit terminal identity, wire endpoints, intentional junctions, and ground-reference semantics.
- Respect the V1 scope in the specifications. Do not add unsupported component families or theory modules.

## 6. Security and configuration
- Never hardcode API keys, passwords, tokens, or other secrets.
- Keep secrets in environment configuration such as `.env`; ensure secret files are ignored by version control.
- Do not print secrets in logs, reports, screenshots, or test output.
- Do not change security-sensitive configuration without explaining why and obtaining approval when scope requires it.

## 7. Quality and reporting
- Do not claim a test passed unless it was actually executed and passed.
- Distinguish tests not run, blocked tests, failed tests, and passed tests.
- Do not hide warnings or known limitations.
- Keep code consistent with the existing project conventions.
- Update progress documentation only with verified facts.

## 8. Documentation locations
- Product specifications: `docs/details/` (read-only unless explicitly authorized).
- Roadmap, progress, task definitions: `docs/development/`.
- Reusable agent skills: `.agents/skills/`.
- Permanent agent rules: `AGENTS.md`.
