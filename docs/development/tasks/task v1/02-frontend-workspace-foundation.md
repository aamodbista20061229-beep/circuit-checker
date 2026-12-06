# Task: Frontend Workspace Foundation

## 1. Metadata
- **Task ID**: `02-frontend-workspace-foundation`
- **Roadmap Phase**: Phase 2 — Frontend Foundation
- **Specification Source**: `docs/details/b Frontend Description.md` (Sections 1–6, 9, 13–15), `docs/details/c SYSTEM ARCHITECTURE.md` (Section 2)
- **Status**: in-progress

## 2. Objective
Build the production-grade frontend engineering workspace foundation for Circuit Checker:
1. Fixed-height 52px top engineering toolbar with branding, project title, live health status pill, analysis mode selector (`DC`, `AC`, `Transient`), dark/light theme switch, and disabled future buttons with explanatory tooltips.
2. Collapsible 280px left component library with instant search, category filtering, and cards for all 8 V1 components with designator prefixes, `JetBrains Mono` default values, and custom SVG schematic symbols.
3. Dominant central engineering canvas powered by `@xyflow/react` with dual minor (20px) / major (100px) grid, zoom/pan/fit/reset HUD, and `Grid: 20px` readout.
4. Dark / Light theme system with default dark mode palette and zero-flash inline script initialization.

## 3. Files to Create / Modify
- `docs/development/tasks/02-frontend-workspace-foundation.md` (new)
- `frontend/package.json` (modify)
- `frontend/package-lock.json` (modify)
- `frontend/vite.config.ts` (modify)
- `frontend/index.html` (modify)
- `frontend/src/index.css` (new)
- `frontend/src/types/workspace.ts` (new)
- `frontend/src/context/ThemeContext.tsx` (new)
- `frontend/src/components/symbols/SchematicSymbols.tsx` (new)
- `frontend/src/data/componentCatalog.ts` (new)
- `frontend/src/components/ui/Tooltip.tsx` (new)
- `frontend/src/components/layout/TopToolbar.tsx` (new)
- `frontend/src/components/library/ComponentLibrary.tsx` (new)
- `frontend/src/components/canvas/CircuitCanvas.tsx` (new)
- `frontend/src/App.tsx` (modify)
- `frontend/src/main.tsx` (modify)
- `docs/development/PROGRESS.md` (modify)

## 4. Acceptance Criteria
- [ ] Dark mode loads by default with zero flash and exact specification colors (`#17191D`, `#202329`, `#292E36`, `#353B45`, `#4C8DFF`).
- [ ] Light mode toggles smoothly and persists in `localStorage`.
- [ ] Top toolbar renders logo, project name, analysis mode switch, theme switch, backend status dot, and disabled buttons with tooltips.
- [ ] Component library renders all 8 V1 components with SVG symbols, prefixes, and default values; search and category filters work; sidebar collapses/expands.
- [ ] Canvas renders dual grid, pan/zoom navigation HUD, fit view, 100% reset, and `Grid: 20px` indicator.
- [x] No circuit editing, canvas node placement, wiring, backend, or specification modifications.
- [x] `tsc --noEmit` passes with 0 errors and production build succeeds.

## 5. Reconciliation Note (2026-12-06)
- **Status kept `in-progress`**: Criteria 6 and 7 are verified (`tsc --noEmit` passes with `0` errors, `vite build` succeeds in `1.53s`, `backend/` and `docs/details/` are untouched, and `CircuitCanvas.tsx` has no circuit editing, node placement, or wiring).
- **Superseded / unverified criteria left unchecked**:
  - Criterion 1's original dark palette colors (`#17191D`, `#202329`, `#292E36`, `#353B45`, `#4C8DFF`) were intentionally superseded by subsequent approved visual refinements in `frontend/src/index.css` (`#0B0D11`, `#12151B`, `#191D26`, `#232834`, `#00C2B2` / `#0891B2`), and zero-flash rendering was not live-browser verified.
  - Criterion 2 and interactive runtime behaviors in Criteria 3–5 (theme toggle/`localStorage` persistence, search/category filtering, collapse/expand, and pan/zoom/fit/reset interactions) are implemented in code but remain unverified in a live browser because Chrome DevTools MCP was unavailable during reconciliation.
