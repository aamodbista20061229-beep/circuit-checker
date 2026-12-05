---
name: implementation-cycle
description: Required inspect, plan, approval, implementation, testing, and reporting workflow.
---
# Skill: Implementation Cycle

Use this skill for every Circuit Checker implementation task.

## Required reading
- `AGENTS.md`
- The relevant task file under `docs/development/tasks/`
- Relevant specification files under `docs/details/`
- Any relevant domain skill under `.agents/skills/`

## Cycle
### A. Inspect
Inspect repository structure, relevant source files, existing tests, and current progress. Do not assume the repository is empty or that earlier work is absent.

### B. Plan — no edits yet
Return:
- Task objective and boundaries
- Relevant specification sections/files
- Current implementation state
- Exact files proposed for creation/modification
- Step-by-step implementation approach
- Tests to run
- Risks, assumptions, and dependencies
- Acceptance criteria

Then stop and wait for explicit approval.

### C. Implement
After approval, implement only the approved task. Do not start a dependent or neighboring task. Do not modify unrelated files.

### D. Verify
Run focused tests first, then relevant regression tests. Report exact commands and outcomes. If a test cannot run, explain why. Never fabricate results.

### E. Review and record
Inspect the diff. Check for scope creep, secrets, accidental changes to `docs/details/`, and consistency with the specifications. Update `docs/development/PROGRESS.md` with verified status and test results.

### F. Stop
Summarize the result and stop. Wait for the user to choose or approve the next task.
