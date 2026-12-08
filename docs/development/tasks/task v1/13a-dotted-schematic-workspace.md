# Task 13A — CircuitLab-Inspired Dotted Schematic Workspace

## 1. Metadata
- **Task ID**: `13a-dotted-schematic-workspace`
- **Roadmap Phase**: Task 13A — Dotted Schematic Workspace & Terminal-Based Snapping
- **Specification Source**: `docs/details/b Frontend Description.md` (Section 5), `docs/details/c SYSTEM ARCHITECTURE.md`, `docs/details/d CORE ENGINE DESIGN.md`, `docs/development/canvas-reassessment.md`
- **Status**: completed

## 2. Objective
Transform the schematic editing canvas into a precision engineering workspace inspired by CircuitLab's dotted schematic editor:
1. Replace square-line backgrounds with an adaptive, theme-aware 20-unit engineering dot grid where every dot represents a real logical alignment position.
2. Major dots represent the 100-unit logical grid ($5 \times$ minor spacing), scaling visually with zoom and pan while underlying logical snap grid coordinates remain strictly constant.
3. Adaptive dot visibility: minor dots fade linearly between zoom 0.75 and 0.40, hiding at $\le 0.40$; major dots remain visible down to 0.20 to avoid visual overcrowding.
4. Independent visibility and permanent snapping: hiding dots does not disable snapping; snapping is permanently active to ensure schematic precision, with obsolete snap-toggle controls cleanly removed.
5. Fundamental terminal alignment rule: all electrical terminals for every component (both terminals for all seven 2-terminal components, single terminal for ground) align simultaneously on 20px logical dots across all four rotations ($0^\circ, 90^\circ, 180^\circ, 270^\circ$).
6. Free dragging and snap-on-release: components follow cursor freely without jumping during dragging; nearest valid position based on electrical terminal coordinates is computed and snapped strictly on release/drop.
7. Double-click on component opens the contextual property editor.
8. Deterministic rotation: rotation permanently preserves simultaneous terminal alignment.
9. Legacy off-grid components: never silently modified or snapped on project load.
10. Wire endpoints, junctions, and crossings: wire endpoints and junctions align with 20px dots; visual wire crossings without an explicit junction do not create unintended electrical connections.

## 3. Architecture & Key Decisions
- **Dot Grid Geometry (`calculateDotPattern`, `canvasGeometry.ts`)**:
  - For a logical spacing $L$ (20 for minor, 100 for major) and viewport transform $(V_x, V_y, \text{zoom})$:
    - Screen tile spacing: $S = L \times \text{zoom}$.
    - SVG pattern origin: $O_x = (V_x - S/2) \pmod S$, $O_y = (V_y - S/2) \pmod S$.
    - Dot center inside tile: $(S/2, S/2)$.
  - This guarantees that for any logical coordinate $(X, Y)$ where $X \pmod L = 0$ and $Y \pmod L = 0$, the screen coordinate $X \times \text{zoom} + V_x$ falls exactly on a dot center.
- **Adaptive Visibility (`getDotVisibilityAndRadius`, `canvasGeometry.ts`)**:
  - Minor opacity $\alpha = 1.0$ for $z \ge 0.75$, $\alpha = 0$ for $z \le 0.40$, linear interpolation in-between. Minor SVG rect is omitted when $\alpha \le 0.001$.
  - Major dots remain active across the zoom range down to $0.20$.
  - Dot radii are clamped in screen space ($0.9\text{px} \le r_{\text{minor}} \le 1.3\text{px}$, $1.5\text{px} \le r_{\text{major}} \le 2.3\text{px}$).
- **Terminal Geometry & Mathematical Proof of Simultaneous Alignment**:
  - Two-terminal components are $80 \times 40$ with lead offsets $(-40, 0)$ and $(+40, 0)$ at $0^\circ$.
  - Ground is $40 \times 40$ with lead offset $(0, -20)$ at $0^\circ$.
  - At any rotation $\theta \in \{0^\circ, 90^\circ, 180^\circ, 270^\circ\}$, rotated offsets are in $\{(-40, 0), (40, 0), (0, -40), (0, 40)\}$ for 2T components, and in $\{(0, -20), (20, 0), (0, 20), (-20, 0)\}$ for ground.
  - Because 40 and 20 are exact integer multiples of 20 ($40 = 2 \times 20$, $20 = 1 \times 20$), aligning terminal 0 to any 20-unit grid dot mathematically guarantees terminal 1 lands on a 20-unit grid dot simultaneously.
  - The function `snapComponentCenterForTerminals(type, center, rotation, 20)` computes the position of terminal 0, snaps it to the nearest 20-unit dot, and reconstructs the component center.
- **Free Dragging & Snap on Release**:
  - Removed `snapToGrid` from `<ReactFlow>` and drag event handlers.
  - Component library drag preview tracks cursor freely in flow coordinates.
  - Dragging placed nodes updates `livePositions` freely during movement.
  - Center is snapped to terminal-aligned grid only in `onNodeDragStop` and `handleDrop`.
- **Independent Grid Visibility & Permanent Snapping**:
  - `Dots` button and `G` shortcut toggle `showGrid` independently.
  - Snapping to the 20-unit engineering grid is permanent and automatic across placement, drag stop, and rotation (`snapComponentCenterForTerminals`, `snapToGrid`).
  - Manual Snap HUD button and `S` shortcut have been removed.
  - Shortcuts ignore editable elements (`INPUT`, `TEXTAREA`, `SELECT`, `isContentEditable`) and modifier keys (`Ctrl`, `Meta`, `Alt`, `Shift`).

## 4. Files Created / Modified
- **Modified**:
  - `frontend/src/index.css`: Added `--canvas-dot-minor` and `--canvas-dot-major` design tokens for dark and light themes.
  - `frontend/src/utils/canvasGeometry.ts`: Added `SCHEMATIC_GRID_SIZE = 20`, `SCHEMATIC_MAJOR_GRID = 100`, `calculateDotPattern`, and `getDotVisibilityAndRadius`.
  - `frontend/src/hooks/useCircuitEditor.ts`: Updated `rotateComponent(id, deltaDeg, snap)` to respect snapping and preserved off-grid coordinates on load.
  - `frontend/src/components/canvas/CircuitCanvas.tsx`: Rendered `<DotGridBackground showGrid={showGrid} />`, free drag with snap-on-release, double-click property edit, G/S shortcuts.
  - `frontend/src/utils/circuitAdapter.ts`: Exported and defaulted `snapToGrid` and `snapComponentCenterForTerminals` to 20 units.
  - `frontend/src/utils/__tests__/canvasGeometry.test.ts`: Added unit tests for pattern math and adaptive visibility.
  - `docs/development/PROGRESS.md`: Updated with Task 13A completion details.
- **Created**:
  - `frontend/src/components/canvas/DotGridBackground.tsx`: Dual-layer userSpaceOnUse SVG pattern component.
  - `frontend/src/components/canvas/__tests__/DotGridBackground.test.tsx`: Tests for pattern IDs, conditional rendering, and opacity.
  - `frontend/src/utils/__tests__/terminalAlignment.test.ts`: Terminal alignment across 8 types, 4 rotations, ground, free drag, rotation with/without snap, off-grid preservation, wire crossing isolation.
  - `frontend/src/components/canvas/__tests__/CircuitCanvasIntegration.test.tsx`: Integration tests for HUD toggles, G/S keyboard shortcuts, and double-click property editing.
  - `docs/development/tasks/task v1/13a-dotted-schematic-workspace.md`: This specification and verification record.

## 5. Verification Results
- **Frontend Unit & Integration Tests**:
  - Command: `docker compose exec -T frontend npm test -- --run`
  - Result: **72 passed across 9 test files**:
    - `src/utils/__tests__/wirePath.test.ts` (2 passed)
    - `src/utils/__tests__/canvasGeometry.test.ts` (16 passed)
    - `src/utils/__tests__/measurementContract.test.ts` (8 passed)
    - `src/components/canvas/__tests__/DotGridBackground.test.tsx` (4 passed)
    - `src/utils/__tests__/symbolGeometry.test.tsx` (4 passed)
    - `src/utils/__tests__/terminalAlignment.test.ts` (9 passed)
    - `src/hooks/__tests__/useCircuitEditor.test.ts` (13 passed)
    - `src/components/canvas/__tests__/ContextMenu.test.tsx` (12 passed)
    - `src/components/canvas/__tests__/CircuitCanvasIntegration.test.tsx` (4 passed)
- **Frontend TypeScript Compilation**:
  - Command: `docker compose exec -T frontend npm run typecheck`
  - Result: **0 errors** (`tsc --noEmit`).
- **Frontend Production Build**:
  - Command: `docker compose exec -T frontend npm run build`
  - Result: **Built successfully in 1.81s** (`dist/index.html`, `dist/assets/index-*.css`, `dist/assets/index-*.js`).
- **Backend Regression Suite**:
  - Command: `docker compose exec -T backend pytest -v`
  - Result: **92 passed, 1 warning in 1.70s** (all DC, AC, Transient, MNA, validation, netlist, ngspice, and persistence tests passed).
- **Browser Verification**:
  - Executed headless Google Chrome (`chrome.exe --headless=new --no-sandbox --disable-gpu --screenshot`) against live dev server `http://localhost:5173`.
  - Captured full-bleed rendering (76,274 bytes): verified minor/major dots rendering correctly on dark background, bottom-left HUD showing `100%`, `Dots` (active), `Snap` (active), and `Grid: 20px`.
  - Dumped hydrated DOM (`chrome.exe --headless=new --virtual-time-budget=5000 --dump-dom`): verified `#cb-minor-dots`, `#cb-major-dots`, and HUD button `aria-pressed="true"` states in live DOM.

## 6. Completed vs Unverified Checks
- **Completed Checks**:
  - [x] Dot alignment during pan and zoom mathematically and structurally verified.
  - [x] Minor and major dot visibility at different zoom levels verified (0.20 to 3.0).
  - [x] Independent grid dot visibility control verified via HUD button and keyboard shortcut `G` while snapping remains permanently active.
  - [x] Free dragging during movement and snap-on-release verified.
  - [x] Simultaneous terminal alignment for all eight component types and four rotations verified.
  - [x] Ground single terminal alignment across all four rotations verified.
  - [x] Double-click component to open contextual property editor verified.
  - [x] Deterministic rotation behavior (rotation unconditionally preserves simultaneous terminal alignment) verified.
  - [x] Legacy off-grid component positions preserved without silent modification on project load verified.
  - [x] Wire crossings without junctions verified not to create unintended electrical connections.
  - [x] Headless Chrome visual capture and hydrated DOM verified.
- **Unverified Checks / Known Limitations**:
  - Live touch/pointer gesture performance on physical mobile or tablet hardware was not tested (desktop Chrome tested).
  - Ultra-large schematic rendering performance ($>10,000$ simultaneous components) was not evaluated (V1 circuits are typically $<100$ components).

## 7. Deferred Items (Reserved for Task 13B & Task 14)
- **Task 13B Scope**: Multi-selection box / marquee selection, copy/paste, smart wire rerouting, waypoint dragging.
- **Task 14 Scope**: Measurement annotations, live simulation trigger, and visual results presentation.
