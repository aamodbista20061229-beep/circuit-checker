---
name: testing-and-verification
description: Testing and verification requirements for Circuit Checker.
---
# Skill: Testing and Verification

Read the relevant specifications in `docs/details/` and the task acceptance criteria before testing work.

## Requirements
- Test the changed behavior directly.
- Add regression tests for bugs and boundary conditions.
- For circuit-engine changes, include meaningful electrical cases and verify units, signs, reference directions, and edge cases.
- Where applicable, compare independent solver/simulator results using documented absolute and relative tolerances.
- Handle near-zero values carefully; do not rely on relative error alone when the reference value is near zero.
- Test invalid input and diagnostics, not only happy paths.
- Report exact test commands and actual results.
- Clearly identify tests that were not run and why.
- Never claim verification that was not performed.
- Do not edit `docs/details/` unless explicitly authorized.
