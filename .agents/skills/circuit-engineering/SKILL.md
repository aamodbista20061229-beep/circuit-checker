---
name: circuit-engineering
description: Circuit engineering rules, electrical models, connectivity, and analysis requirements.
---
# Skill: Circuit Engineering

Read `docs/details/d CORE ENGINE DESIGN.md` and the relevant sections of `docs/details/c SYSTEM ARCHITECTURE.md` before circuit-domain work.

## Domain rules
- V1 scope is linear passive R, L, and C components and their combinations, with the source types and analysis modes defined in the specifications.
- Use SI units internally. Convert engineering prefixes at input/output boundaries.
- Preserve fixed terminal identity and reference directions; rotation is visual only.
- Model explicit electrical connections. Wire crossings do not connect unless intentionally joined.
- Ground symbols reference node zero only when electrically connected to the same node.
- Distinguish errors, warnings, and informational diagnostics.
- Do not reject every ungrounded subcircuit automatically; diagnose floating references and singular systems contextually.
- Support open/short conditions where mathematically valid and diagnose contradictory ideal constraints.
- Classify topology for explanation/UX, but use the general-purpose MNA engine for solving.
- Never use an LLM as the authority for numeric circuit results.
- Do not introduce out-of-scope devices or theory-question functionality.
