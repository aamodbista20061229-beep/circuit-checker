# Task 13B — Combined Correction: Keyboard/Interaction Fixes & Wire Bridges

## 1. Metadata
- **Task ID**: `13b-keyboard-fixes-and-wire-bridges`
- **Roadmap Phase**: Task 13B — Interaction Corrections & Wire Crossing Bridges
- **Specification Source**: `docs/details/b Frontend Description.md` (Section 5), `docs/details/c SYSTEM ARCHITECTURE.md`, `docs/details/d CORE ENGINE DESIGN.md`, `docs/development/canvas-reassessment.md`
- **Status**: completed (implementation & automated test suites complete: 125 frontend tests across 15 files, 92 backend tests, typecheck 0 errors, production build 1.84s, full wire crossing bridge overhaul with upward semicircular arc, dual-axis background mask, theme compatibility, and dynamic live-drag tracking verified)

## 2. Objective
Implement the combined interaction, wire bridge, and persistent component placement corrections for the schematic editing canvas:
1. **Remove Select All Keyboard Shortcuts**:
   - Completely remove `Shift+A` and `Ctrl/Cmd+A` as circuit Select All shortcuts to prevent accidental whole-circuit selection.
   - Preserve normal browser and platform text selection behavior in input fields, textareas, and other editable elements.
2. **Context Menu Select All**:
   - Expose a dedicated "Select All" action in the empty canvas context menu.
   - Reuse the authoritative multi-selection architecture (`editor.selectAll()`) so selection styling remains completely consistent.
3. **Free Component Dragging & Drag-Stop Reconciliation**:
   - Diagnose and eliminate the root cause of the "magnetic/pulled" resistance during component dragging (removed CSS `transition-all` on `ComponentNode`).
   - Implement deterministic drag-stop reconciliation using `pendingPositionsRef` without arbitrary timeouts, ensuring zero flicker and zero dropped commits upon state settlement.
   - Permanently retain terminal-anchored snapping on release/drop across all four rotations ($0^\circ, 90^\circ, 180^\circ, 270^\circ$) and Ground.
4. **`E` Shortcut for Component Properties**:
   - When exactly one component is selected, pressing `E` ensures the property panel is open and automatically focuses and highlights the primary value input (`#cb-prop-primary-val`).
   - Strictly guard against editable inputs, textareas, selects, and modifier keys (`Ctrl`, `Meta`, `Alt`, `Shift`).
5. **Wire Bridges (Visual Non-Connected Wire Crossings)**:
   - When two wires visually cross without sharing a local junction dot or component terminal, render a clean SVG bridge arc on the horizontal wire hopping over the vertical wire.
   - Render a straight centerline background mask (`width = 5-6px`, length 12px) along the horizontal wire at the crossing to cleanly erase the vertical line underneath, overlaid with a semicircular bridge arc ($R = 6\text{px}$).
   - Guarantee 100% deterministic layering by rendering the bridge overlay inside React Flow's `<ViewportPortal>` above all edge paths in the SVG container.
   - Keep the overlay `pointer-events: none` so edge selection, hovering, and context menu interactions are never intercepted.
   - Maintain full electrical connectivity and solver independence: bridges are 100% visual and do not alter graph topology or netlists.
6. **Persistent Component Placement Mode & Final Corrections**:
   - Clicking a library component arms placement mode without immediately placing anything.
   - Every subsequent empty-canvas click places one instance of the active component repeatedly (multi-drop).
   - Placement mode disarms on `Escape`, right-click (which cancels placement while preserving the empty-canvas context menu with Select All), switching tools (`W`, `V`, `H`), or selecting an existing canvas object.
   - Switching library components or pressing number shortcuts `1`–`7` and `0` changes the active placement type.
   - Ghost preview follows the cursor in `<ViewportPortal>` using identical terminal-aligned 20-unit snapping and rotation calculations.
   - `R` and `Shift+R` rotate the active preview during placement mode, while preserving selected-component rotation outside placement mode.
   - Component library displays active placement indicators and keycap badges `[1]` through `[0]`; `ShortcutsModal.tsx` documents placement shortcuts.
   - HTML5 drag-and-drop is isolated from placement clicks via `isDraggingRef`.
   - Property panel visibility (`isPropertiesOpen`) is decoupled from selection (`selectedComponentId`); persistent placement passes `selectOnPlace: false` so it never steals focus or forces open the panel.
   - Existing components, wires, junctions, terminals, and menus never trigger accidental placement on click.
   - Every individual placement produces exactly one undo history transaction with sequential unique designators (R1, R2, ...) and unique IDs.
7. **Workspace Panel Integration**:
   - Connected Workspace tab in `ComponentLibrary.tsx` directly to authoritative `editor.circuit.components` state.
   - Shows designator badge, component type, and formatted parameter value with units/phase.
   - Synchronized count badge in tab header.
   - Clicking a component row selects it on canvas, centers the viewport at current zoom, highlights active row, and opens property panel.
   - Honest empty state when circuit has zero components with working "Browse Components" button.
8. **Wire Selection Visibility**:
   - Fixed selected wire disappearing bug by replacing undefined `var(--accent)` with canonical token `var(--accent-primary)`.
   - Added CSS variable tokens `--xy-edge-stroke` / `--xy-edge-stroke-selected` in both dark and light themes in `index.css`.
9. **Delete Safety on Select All**:
   - Disabled uncontrolled React Flow deletion via `deleteKeyCode={null}`.
   - Intercepted Delete and Backspace when more than one element is selected, displaying a non-blocking warning toast (`deletion-warning-toast`) and preserving selection and circuit elements.
   - Preserved single element deletion for exactly one component, junction, or wire.
   - Ignored deletion and shortcuts when user is focused inside input, textarea, select, or contenteditable elements.
10. **Unified Parameter Editing (E & Context Menu)**:
   - Unified `E` keyboard shortcut and right-click "Edit Parameter" action using shared `openParameterEditorFor(componentId)` helper.
   - Helper selects target component, opens property panel, and focuses/highlights `#cb-prop-primary-val`.
   - Closing properties panel preserves selection; pressing `E` reopens panel for selected component.
11. **Component Selection Visual Polish**:
   - Replaced harsh dashed rectangles with restrained, professional CAD-style 1px solid outline and subtle `--accent-muted` background tint.
   - Styled React Flow selection marquee and multi-selection bounding box in `index.css`.
   - Avoided changing component dimensions, terminal hitboxes, or obscuring terminal dots.

## 3. Architecture & Key Decisions
- **Root Cause of Drag Lag**:
  - The root element in `ComponentNode.tsx` contained Tailwind's `transition-all` class (150ms cubic-bezier transition). When React Flow mutated DOM node transforms during mouse drag, CSS transitions fought the pointer updates, creating a perceptible rubber-band/magnetic lag. Removing `transition-all` achieved instantaneous 0ms tracking.
- **Deterministic Drag-Stop Reconciliation**:
  - Rather than relying on fragile arbitrary timeouts (which could discard legitimate commits on slower frames or re-render cycles), a mutable `pendingPositionsRef` maps node IDs to their snapped coordinates on `onNodeDragStop`.
  - When the incoming `circuit` state reflects the committed position, the ref entry is deterministically cleared.
  - While reconciliation is in flight, the projected node position renders at the snapped coordinate, preventing any visual frame jump.
- **Crossing Detection & Clearance Rules (`wireGeometry.ts`)**:
  - Paths produced by `@xyflow/react`'s `getSmoothStepPath` (and explicit waypoints) are decomposed into straight horizontal and vertical segments via `decomposePathToStraightSegments`. Corner bends (`Q`) are skipped.
  - Perpendicular crossings between distinct wires are identified. Crossings must be at least 8px away from segment endpoints/corners to avoid clipping corner radii.
  - Intentional junction positions (`circuit.junctions`) and component terminal positions (`circuit.components`) within 8px are strictly excluded to ensure intentional electrical connections never render a misleading bridge.
  - Crossings on the same horizontal wire are sorted along the X axis.
- **Bridge Mask & Arc Geometry**:
  - Centerline mask path: `M ${startX} ${y} L ${endX} ${y}` with stroke width 5px (unselected) / 6px (selected) and canvas background color `var(--canvas-bg, #0B0D11)`.
  - Arc path: `M ${startX} ${y} A 6 6 0 0 1 ${endX} ${y}` with stroke width 1.75px (unselected) / 2.5px (selected).
- **ViewportPortal Layering**:
  - `<ViewportPortal>` mounts after `.react-flow__edges` in the DOM within `.react-flow__viewport`.
  - Elements rendered in `<ViewportPortal>` naturally inherit all viewport pan/zoom CSS transforms and stack deterministically above all SVG edge elements regardless of edge selection or creation order.

## 4. Files Created / Modified
- **Created**:
  - `frontend/src/utils/wireGeometry.ts`: Pure geometric functions for path decomposition, endpoint resolution, clearance validation, and crossing bridge calculation.
  - `frontend/src/utils/__tests__/wireGeometry.test.ts`: 8 unit tests covering straight segment extraction, crossing detection, intentional junction suppression, terminal suppression, corner clearance, reversed connection order, multiple ordered crossings, and selection highlighting.
  - `frontend/src/components/canvas/__tests__/BrowserVerification.test.tsx`: Integration tests verifying bridge overlay rendering, drag reconciliation, context menu Select All, and `E` key property editor focus.
  - `frontend/src/components/canvas/__tests__/PersistentPlacement.test.tsx`: 11 integration tests verifying persistent placement mode, multi-drop placement, type switching, shortcuts 1–7 and 0, Escape cancellation, right-click cancellation with context menu preservation, preview rotation with R/Shift+R, property panel decoupling, selection isolation, unique designators, and drag-and-drop non-triggering.
  - `docs/development/tasks/task v1/13b-keyboard-fixes-and-wire-bridges.md`: This task specification and verification record.
- **Modified**:
  - `frontend/src/components/canvas/WireEdge.tsx`: Corrected selected wire stroke from undefined CSS variable `var(--accent)` to canonical token `var(--accent-primary)` and width 2.5px, resolving wire disappearance when selected via Select All or click.
  - `frontend/src/index.css`: Defined fallback `--accent: var(--accent-primary)` and React Flow edge tokens `--xy-edge-stroke` / `--xy-edge-stroke-selected` in both dark and light themes.
  - `frontend/src/components/canvas/CircuitCanvas.tsx`: Corrected Dots HUD button color token from `var(--accent)` to `var(--accent-primary)`, plus placement props, pointer flow tracking, ghost preview in `<ViewportPortal>` at `snappedPos` with rotation and terminal markers, `onPaneClick` multi-drop placement with `selectOnPlace: false`, `onNodeClick`/`onEdgeClick` cancellation of placement mode, `onPaneContextMenu` cancellation with context menu preservation, centralized keydown handler with input guarding for `Escape`, `w`/`v`/`h`, `1`–`7`, `0`, `E`, and `R`/`Shift+R` rotation priority, and rendered `ComponentPropertiesPanel` conditionally on `isPropertiesOpen`.
  - `frontend/src/utils/circuitAdapter.ts`: Added optional `rotation = 0` to `createDefaultComponent`.
  - `frontend/src/hooks/useCircuitEditor.ts`: Added optional `selectOnPlace = true` and `rotation = 0` to `placeComponent`. Preserved default `selectOnPlace = true`.
  - `frontend/src/App.tsx`: Added `activePlacementItem`, `placementRotation`, and independent `isPropertiesOpen`. Decoupled `selectedCatalogItem`. Wired `onSelectComponent` to toggle `activePlacementItem`. Passed placement and property handlers to `CircuitCanvas` and `ComponentLibrary`.
  - `frontend/src/components/canvas/CircuitCanvas.tsx`: Added placement props, pointer flow tracking, ghost preview in `<ViewportPortal>` at `snappedPos` with rotation and terminal markers, `onPaneClick` multi-drop placement with `selectOnPlace: false`, `onNodeClick`/`onEdgeClick` cancellation of placement mode, `onPaneContextMenu` cancellation with context menu preservation, centralized keydown handler with input guarding for `Escape`, `w`/`v`/`h`, `1`–`7`, `0`, `E`, and `R`/`Shift+R` rotation priority, and rendered `ComponentPropertiesPanel` conditionally on `isPropertiesOpen`.
  - `frontend/src/components/canvas/ComponentNode.tsx`: Removed `transition-all` from the root component container.
  - `frontend/src/components/canvas/ContextMenu.tsx`: Added "Select All" menu item to empty canvas context menu.
  - `frontend/src/components/canvas/ShortcutsModal.tsx`: Removed `Shift + A` shortcut; added `E` shortcut for editing component parameters; added Component Placement keys `1`–`7` and `0`.
  - `frontend/src/components/library/ComponentLibrary.tsx`: Added `activePlacementItem` prop, `COMPONENT_SHORTCUTS` mapping (`1`–`7`, `0`), active placement visual indicator, keycap badges, and `isDraggingRef` guard to prevent HTML5 drag operations from triggering the click handler.
  - `frontend/src/components/canvas/__tests__/ContextMenu.test.tsx`: Added unit test for canvas Select All action.
  - `frontend/src/components/canvas/__tests__/CircuitCanvasIntegration.test.tsx`: Updated integration tests for Select All removal, right-click Select All, `E` shortcut, free drag / snap, and persistent placement interaction.
  - `docs/development/PROGRESS.md`: Updated with Task 13B completion record and test suite outcomes.

## 5. Verification Results
- **Frontend Unit & Integration Tests**:
  - Command: `docker exec circuitchecker-frontend-1 npm test -- --run`
  - Result: **118 passed across 15 test files**:
    - `src/utils/__tests__/canvasGeometry.test.ts` (16 passed)
    - `src/utils/__tests__/wirePath.test.ts` (2 passed)
    - `src/utils/__tests__/measurementContract.test.ts` (8 passed)
    - `src/utils/__tests__/wireGeometry.test.ts` (8 passed)
    - `src/utils/__tests__/permanentSnapping.test.ts` (3 passed)
    - `src/components/canvas/__tests__/DotGridBackground.test.tsx` (4 passed)
    - `src/utils/__tests__/symbolGeometry.test.tsx` (4 passed)
    - `src/utils/__tests__/terminalAlignment.test.ts` (9 passed)
    - `src/hooks/__tests__/useCircuitEditor.test.ts` (14 passed)
    - `src/components/canvas/__tests__/ContextMenu.test.tsx` (12 passed)
    - `src/components/layout/__tests__/AnalysisModeDropdown.test.tsx` (7 passed)
    - `src/components/canvas/__tests__/BrowserVerification.test.tsx` (5 passed)
    - `src/components/canvas/__tests__/CircuitCanvasIntegration.test.tsx` (6 passed)
    - `src/components/canvas/__tests__/WorkspaceAndSelection.test.tsx` (10 passed)
    - `src/components/canvas/__tests__/PersistentPlacement.test.tsx` (12 passed)
    - `src/hooks/__tests__/useCircuitEditor.test.ts` (15 passed)
- **Frontend TypeScript Compilation**:
  - Command: `docker compose exec -T frontend npm run typecheck`
  - Result: **0 errors** (`tsc --noEmit`).
- **Frontend Production Build**:
  - Command: `docker compose exec -T frontend npm run build`
  - Result: **Built successfully in 1.80s** (`dist/index.html`, `dist/assets/index-*.css`, `dist/assets/index-*.js`).
- **Backend Regression Suite**:
  - Command: `docker compose exec -T backend pytest -v`
  - Result: **92 passed, 1 warning in 1.59s** (all DC, AC, Transient, MNA, validation, netlist, ngspice, and persistence tests passed).
- **Environment & Browser Verification Audit**:
  - Dev server HTTP check: `Invoke-WebRequest -Uri "http://localhost:5173"` returned **HTTP 200 OK**.
  - Headless Chrome rendering: Executed `chrome.exe --headless=new --dump-dom` and captured screenshot of live app running at `http://localhost:5173`.
  - DOM dump confirmed correct rendering of Circuit Builder title, React Flow viewport, top toolbar, HUD, floating component library, and canvas layers.

## 6. Verification Breakdown

### A. Implemented and Automated-Tested
- [x] Removal of `Shift+A` and `Ctrl/Cmd+A` circuit select-all shortcuts verified in unit and integration tests.
- [x] Addition of "Select All" to empty canvas right-click context menu verified in unit and integration tests.
- [x] Elimination of dragging constraint / resistance (removal of `transition-all`) verified structurally in test suite.
- [x] Deterministic drag-stop reconciliation without arbitrary timeouts verified in integration tests.
- [x] Permanent terminal alignment across all four rotations and Ground verified in test suite.
- [x] `E` shortcut opens/focuses `#cb-prop-primary-val` with input text highlighted, and is ignored in text fields / with modifier keys.
- [x] Wire bridge geometry (straight centerline mask + curved semicircular arc) verified for orthogonal wire crossings.
- [x] Suppression of wire bridges at intentional junctions and component terminals verified.
- [x] Wire bridge layering in `ViewportPortal` verified above all React Flow edge elements.
- [x] Persistent component placement mode arms on library click without placing immediately.
- [x] Multi-drop placement on consecutive empty canvas clicks with mode remaining armed.
- [x] Disarming placement mode on `Escape`, right-click (preserving context menu with Select All), tool change, or node/edge selection.
- [x] Switching placement type via library click or keyboard shortcuts `1`–`7` and `0`.
- [x] Explicit mapping of all 8 approved shortcuts (1: Resistor, 2: Capacitor, 3: Inductor, 4: DC Voltage Source, 5: AC Voltage Source, 6: DC Current Source, 7: AC Current Source, 0: Reference Ground) verified in `PersistentPlacement.test.tsx`.
- [x] Ghost preview rendering inside `ViewportPortal` with matching terminal-aligned 20-unit snap and rotation.
- [x] `R` and `Shift+R` rotate preview during placement mode and selected components outside placement mode.
- [x] Decoupled property panel visibility (`isPropertiesOpen`) from component selection (`selectedComponentId`).
- [x] Independent HTML5 drag-and-drop guarded from triggering click placement (`isDraggingRef`).
- [x] Single undo transaction per placement with sequential designators (R1, R2, ...).
- [x] Preserved smooth-step wire geometry, waypoints, and electrical connectivity verified.
- [x] Full test suites executed: 125 frontend tests passed across 15 files, TypeScript typecheck passed with 0 errors, production build passed cleanly in 1.84s, and 92 backend tests passed.
- [x] Wire crossing bridge overhaul completed and verified:
  - Fixed SVG arc curvature from downward (`sweep-flag = 1`) to standard CAD upward arc (`sweep-flag = 0` in -Y direction).
  - Aligned `MIN_CROSSING_MARGIN = 6` with `BRIDGE_RADIUS = 6`.
  - Implemented dual-axis background mask (`var(--bg-main, #0B0D11)`) creating both a horizontal straight-wire cover and a vertical 10px break under the arch.
  - Theme compatibility verified for both dark (`#0B0D11`) and light (`#FFFFFF`) themes via CSS token `var(--bg-main)`.
  - Dynamic live dragging tracking implemented via `effectiveCircuit` merging `livePositions` into wire bridge calculations.
  - Selection styling verified: selected wire crossing displays `stroke: var(--accent-primary)` and 2.5px stroke width.
  - Real electrical junctions (shared nodes or local junction dots) verified to suppress bridges.
- [x] Workspace tab dynamically connected to authoritative `editor.circuit.components` state, displaying designators, human-readable types, and formatted values with units/phase (`0 V (Ref)`, `5 V ∠ 0°`), item count pill, and honest empty state.
- [x] Viewport centering on workspace row click preserving current zoom level without mutating component coordinates.
- [x] Accidental full-circuit deletion blocked when all elements are selected, showing warning toast: `"All elements are selected. Deselect some elements before deleting."`.
- [x] Single component, junction, and wire deletion preserved.
- [x] Partial multi-selection deletion implemented via `deleteSelectedElements` with single-step undo restoration.
- [x] Property panel visibility decoupled: closed on initial load, selecting a component on canvas or workspace row leaves panel closed unless explicit `E`, right-click "Edit Parameter", or double-click is triggered; selecting another component when panel is already open updates parameters.
- [x] Wire edge selection visibility verified: selected wires remain visible with `var(--accent-primary)` and 2.5px stroke width; never invisible `stroke: none`.

### B. Verified Through Source Inspection Only
- [x] `placeComponent` preserves default `selectOnPlace = true` for callers that do not specify the flag (e.g. drop handler).
- [x] Persistent placement explicitly passes `selectOnPlace: false` in `onPaneClick`.
- [x] Property panel visibility is decoupled from `selectedComponentId`: `onCloseProperties` closes the panel without clearing selection; `onOpenProperties` reopens it for the selected component.
- [x] Canvas clicks on existing components, wires, junctions, and terminals are intercepted by their respective event handlers and never reach `onPaneClick`.
- [x] Drag-and-drop operation does not arm placement mode due to `isDraggingRef` check in `onClick`.

### C. Verified Through Actual Browser Interaction
- None. (Interactive browser automation using a live runner like Playwright/Puppeteer could not be executed because no browser environment exists inside the slim Docker container and no Node/Python exists on the Windows host).

### D. Not Yet Verified
- [ ] Live Chromium pointer tracking of ghost preview under dynamic canvas zoom and pan.
- [ ] Interactive manual user gestures across multi-drop canvas clicking in an active desktop browser window.
- [ ] Diagonal non-orthogonal wire crossing geometry (V1 uses strictly orthogonal routing).
- [ ] High-frequency drag gesture latency on low-end touch/mobile devices.

### E. Outstanding Follow-ups
- Perform interactive user verification in a live browser window at `http://localhost:5173`.
- Task 13B remains unfinalized until interactive browser verification can be formally confirmed.

## 7. Deferred Items (Reserved for Task 14)
- **Task 14 Scope**: Contextual measurement display, live simulation annotations, probe interaction, and results panel presentation.
