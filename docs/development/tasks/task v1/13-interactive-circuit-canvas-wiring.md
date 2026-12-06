# Task: Interactive Circuit Canvas & Wiring

## 1. Metadata
- **Task ID**: `13-interactive-circuit-canvas-wiring`
- **Roadmap Phase**: Task 13 — Interactive Circuit Canvas & Wiring
- **Specification Source**: `docs/details/b Frontend Description.md`, `docs/details/c SYSTEM ARCHITECTURE.md` (Section 2, 4.2–4.3)
- **Status**: completed

## 2. Objective
Transform the frontend workspace into an interactive circuit editor with `CircuitDocument` as the sole authoritative state, React Flow nodes/edges as pure projections, all 8 V1 components (including 1-terminal `ground`), drag-and-drop/click-to-place, movement, rotation, interactive wiring, explicit junctions with wire splitting, instance-based SI property editing, and snapshot undo/redo (`max 50`).

## 3. Architecture & Key Decisions
- **Single Source of Truth**: `frontend/src/types/circuit.ts` mirrors `backend/app/schemas/components.py` & `circuit.py` (`schema_version: "1.0"`). `useCircuitEditor` manages `CircuitDocument` mutations; `projectCircuitToReactFlow()` projects `nodes` and `edges` via `useMemo`.
- **1-Terminal Ground**: `ComponentNode.tsx` renders 1 `<Handle>` for `ground` and 2 `<Handle>`s for all other 7 V1 types.
- **Undo/Redo**: Snapshot-based (`MAX_HISTORY = 50`) tracking `CircuitDocument` mutations only (excluding pan, zoom, and selection).

## 4. Files Created / Modified
- **Modified**: `frontend/package.json` (`vitest` devDependency), `frontend/src/App.tsx`, `frontend/src/components/canvas/CircuitCanvas.tsx`, `frontend/src/components/library/ComponentLibrary.tsx`, `docs/development/PROGRESS.md`
- **Created**: `frontend/src/types/circuit.ts`, `frontend/src/utils/circuitAdapter.ts`, `frontend/src/hooks/useCircuitEditor.ts`, `frontend/src/components/canvas/ComponentNode.tsx`, `frontend/src/components/canvas/JunctionNode.tsx`, `frontend/src/components/canvas/WireEdge.tsx`, `frontend/src/hooks/__tests__/useCircuitEditor.test.ts`, `docs/development/tasks/task v1/13-interactive-circuit-canvas-wiring.md`

## 5. Verification Results
- `docker compose exec -T frontend npm test`: **3 passed** (1 test file: `useCircuitEditor.test.ts`).
- `docker compose exec -T frontend npm run typecheck`: **0 errors**.
- `docker compose exec -T frontend npm run build`: **built in 1.43s**.
- `docker compose exec -T backend pytest -v`: **87 passed, 1 warning**.
- **Limitation**: Live browser drag-and-drop/wiring interaction was not exercised in a headless browser (`chrome_devtools` MCP not used); verified via TypeScript compilation, Vite production build, and Vitest unit tests.

## 6. Outstanding Follow-Ups (Preserved from Task 12)
- **F12-01 (Medium)**: Automatic Alembic startup migrations — *Target: Task 19*.
- **F12-02 (Low)**: Safe concurrent revision updates returning 409 — *Target: before Task 16*.
- **F12-03 (Low)**: AC API & ngspice verification-failure tests — *Target: Task 14*.

## 7. Refinement: Box-Free Schematic Symbols, Rotation Shortcuts & Drag Preview
- **Box-free symbols (`ComponentNode.tsx`)**: Removed permanent rectangular card background/border; `SchematicSymbol` renders directly on the canvas with a dashed selection halo only when selected.
- **Rotation-aware `<Handle>`s**: Terminal handles rotate with `visual.rotation` (`0°/90°/180°/270°`) for both 2-terminal components and 1-terminal `ground`, calling `useUpdateNodeInternals(id)` on rotation change.
- **Keyboard shortcuts (`CircuitCanvas.tsx`)**: `R` rotates `+90°` CW, `Shift+R` rotates `-90°` CCW, ignored inside `input`, `textarea`, `select`, and `contentEditable` elements.
- **Live drag preview & 20px grid snapping**: `ViewportPortal` renders a ghost `SchematicSymbol` in React Flow coordinates during `onDragOver`, cleared on `onDragLeave`/`Escape`; both drop and `onNodeDragStop` snap to `snapToGrid(pos, 20)` in `CircuitDocument`.
- **Refinement Verification**: `npm test` (**5 passed**), `npm run typecheck` (**0 errors**), `npm run build` (**1.44s**), `pytest -v` (**87 passed, 1 warning**). Live browser drag/rotation/wiring interactions remain unverified in a headless browser.

## 8. Stage 1 — Center-Anchored Component Geometry (80×40 / 40×40)
- **Coordinate System**: Enabled `nodeOrigin={[0.5, 0.5]}` on `<ReactFlow>` in `CircuitCanvas.tsx` so `CircuitDocument` `visual.position` and `Junction.position` represent the exact node center. Centered `ViewportPortal` drag preview (`pos.x - w/2`, `pos.y - h/2`) to match.
- **Component Geometry (`circuitAdapter.ts`, `ComponentNode.tsx`)**: Standardized 2-terminal components to `80×40` (terminals at `±40, 0` at `0°`) and `ground` to `40×40` (terminal at `0, -20` at `0°`), ensuring all terminals land on exact `10px` and `20px` grid intersections at `0°`, `90°`, `180°`, and `270°`.
- **Stage 1 Verification**: `npm test` (**6 passed**), `npm run typecheck` (**0 errors**), `npm run build` (**1.69s**). Stage 2 (grid settings) and Stage 3 (wire splitting UX) were not started. Live browser verification remains unverified.

## 9. Symbol Lead Alignment, Wire Connection & Right-Click Context Menu
- **Symbol Lead Alignment (`SchematicSymbols.tsx`, `ComponentNode.tsx`)**: Re-authored every V1 symbol in the exact pixel space of its React Flow node: two-terminal symbols use an `80×40` viewBox with lead tips at `(0,20)` and `(80,20)`; `ground` uses a `40×40` viewBox with its lead tip at `(20,0)`. The previous `64×36` viewBox was letterboxed into an `80×40` node by the default `preserveAspectRatio`, leaving a visible gap at every handle. Leads are drawn to the viewBox edge with `overflow="visible"` so strokes are not clipped, and terminal offsets are now derived by rotating the authored lead offsets. Rotated two-terminal nodes swap their measured node box (`80×40` ↔ `40×80`) so React Flow places each `<Handle>` exactly on the rotated lead tip at `0°/90°/180°/270°`.
- **Wire Connection (`WireEdge.tsx`)**: `getSmoothStepPath` uses `offset: 0`, and focused tests confirm the generated path starts and ends exactly on the source/target handle points with no default 20px routing inset.
- **Right-Click Context Menu (`ContextMenu.tsx`, `CircuitCanvas.tsx`)**: Extracted menu construction into `buildComponentMenuItems`, `buildJunctionMenuItems`, `buildWireMenuItems`, and `buildCanvasMenuItems` so business actions are not duplicated in the canvas. The menu is theme-aware (design tokens), rendered in a body portal with viewport clamping, and supports first-item focus, Arrow Up/Down/Home/End navigation that skips disabled items, Enter/Space activation, `Escape`/`Tab`/outside-pointer dismissal, disabled Undo/Redo, danger styling for destructive actions, and ARIA `menu`/`menuitem` roles.
- **Junction Insertion (`CircuitCanvas.tsx`, `circuitAdapter.ts`, `useCircuitEditor.ts`)**: On wire right-click the pointer is converted from client coordinates to flow coordinates using the pane rect and current viewport transform, projected onto the rendered SVG edge path, then snapped to the active 20px grid. `splitWireAtJunction` partitions waypoints by the route segment nearest the insertion point, keeps the original wire id for the first segment (second segment uses a deterministic, collision-safe `__b` suffix), and creates the junction in a single `CircuitDocument` commit so the split is one undoable action with connectivity preserved.

## 10. Alignment / Menu / Junction Follow-Up Verification
- **Changed files**: `frontend/src/components/symbols/SchematicSymbols.tsx`, `frontend/src/components/canvas/ComponentNode.tsx`, `frontend/src/components/canvas/JunctionNode.tsx`, `frontend/src/components/canvas/WireEdge.tsx`, `frontend/src/components/canvas/ContextMenu.tsx`, `frontend/src/components/canvas/CircuitCanvas.tsx`, `frontend/src/utils/circuitAdapter.ts`, `frontend/src/utils/canvasGeometry.ts` (new), `frontend/src/hooks/useCircuitEditor.ts`, `frontend/package.json`, `frontend/package-lock.json`, `frontend/vitest.config.ts` (new), `frontend/src/test/setup.ts` (new).
- **Focused tests added**: `frontend/src/utils/__tests__/canvasGeometry.test.ts` (screen↔flow conversion under pan/zoom, rotation, menu clamping, wire projection), `frontend/src/utils/__tests__/symbolGeometry.test.tsx` (all 8 symbols, lead tips, rotated terminal offsets, viewBox/overflow, theme stroke), `frontend/src/utils/__tests__/wirePath.test.ts` (`offset: 0` endpoints), `frontend/src/components/canvas/__tests__/ContextMenu.test.tsx` (builders, action selection, disabled actions, arrow/Home/End focus, Escape/Tab/outside dismissal, viewport clamp), and expanded `frontend/src/hooks/__tests__/useCircuitEditor.test.ts` (rotation box/terminal alignment, waypoint partition, wire identity, connectivity, undo/redo, missing wire).
- **Verification**: `docker compose exec -T frontend npm test` → **39 passed** across **5 test files**; `npm run typecheck` → **0 errors**; `npm run build` → **built in 1.71s**.
- **Limitation**: Live browser verification of context-menu placement, wire clicks under zoom/pan, and symbol-to-wire appearance was **not performed** because no browser automation tool was available in this session. Geometry, coordinate conversion, menu behavior, and junction/undo semantics were verified by automated tests only.


## 10. Task 13A — Dotted Schematic Workspace & Terminal-Based Snapping
- **Dotted Background (`CircuitCanvas.tsx`)**: Replaced the square-line `<Background variant={BackgroundVariant.Lines} />` layers with `<Background id="dot-grid" variant={BackgroundVariant.Dots} gap={20} size={1.5} />` (with adaptive visibility at `zoom >= 0.35`, without altering logical spacing or snapping).
- **Free Dragging, Snap on Release**: Removed `snapToGrid` from `<ReactFlow>` so dragged components follow the cursor smoothly; on `onNodeDragStop` and `onDrop`, `snapComponentCenterForTerminals(type, center, rotation, 20)` snaps terminal `t0` to the nearest `20px` dot and shifts `center` accordingly—simultaneously aligning both terminals of `80×40` components and the single terminal of `40×40` `ground` across `0°/90°/180°/270°`.
- **Independent Controls**: Added `Dots` (`showGrid`) and `Snap` (`snapEnabled`) toggles to `CanvasControlsHUD`.
- **Verification**: `npm test` (**47 passed**, 6 files), `npm run typecheck` (**0 errors**), `npm run build` (**1.68s**), `pytest -v` (**92 passed, 1 warning**). Live browser interaction remains unverified in a headless browser.
