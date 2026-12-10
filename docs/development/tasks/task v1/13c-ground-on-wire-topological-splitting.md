# Task: Professional Ground Placement on Wires and Topological Splitting (13C)

## 1. Metadata
- **Task ID**: `13c-ground-on-wire-topological-splitting`
- **Roadmap Phase**: Task 13 Follow-up (Schematic Canvas & Graph Topology)
- **Specification Source**:
  - `docs/details/b Frontend Description.md` §5 (Canvas Grid & Placement), §6 (Wiring System)
  - `docs/details/c SYSTEM ARCHITECTURE.md` §4 (Circuit Graph Model & Invariants)
  - `docs/details/d CORE ENGINE DESIGN.md` §4 (Graph Representation & Union-Find)
- **Status**: Not started
- **Dependencies**: Task 13, Task 13A, Task 13B (completed)
- **Decoupling**: Independent of simulation pipeline tasks (Task 14, 14C, 14D).

---

## 2. Objective and Scope

Implement professional, EDA-grade Ground component placement and topological snapping onto existing schematic wires.

Allow users to drag Ground from the component library or click-place it directly onto an existing wire segment or existing junction. Ensure that the wire splits cleanly at logical grid coordinates into two wires joined by an explicit junction, that the Ground terminal connects reliably to that junction without unroutable zero-length visual artifacts, that wire-crossing bridges recalculate accurately, that degree-2 junctions collapse cleanly upon Ground deletion while preserving 3-way/4-way junctions, and that single-step undo/redo and netlist generation remain completely sound.

---

## 3. Existing Architecture and Verified Root Cause

### 3.1 Verified Root Cause
1. **Drag-and-Drop Bypass**:
   - In `CircuitCanvas.tsx` (`handleDrop`), dragging Ground from the floating component library directly invokes `onPlaceComponent(rawType, pos)`. It completely bypasses `findSnapTarget`, dropping a disconnected Ground symbol floating over the wire.
2. **Degenerate Wire Routing & Zero-Length Visual Connections**:
   - In `useCircuitEditor.ts` (`placeGroundAttached`), placing Ground on a segment calls `splitWireAndAttachEndpoint`.
   - `splitWireAndAttachEndpoint` splits the wire into two with junction $J(X, Y)$, then creates a third wire from $J(X, Y)$ to Ground's terminal $T_0$.
   - Because Ground has only 1 terminal and its visual pin was placed at $(X, Y)$, the connection has identical source and target coordinates ($D = 0$).
   - The orthogonal routing engine in `WireEdge.tsx` cannot compute normal vectors for zero-length paths, resulting in unroutable error markers or fallback bezier glitches.
3. **Electrical Connectivity Invariant**:
   - Visual overlap does not create electrical connectivity. In `backend/app/engine/graph.py`, Disjoint Set Union (Union-Find) builds electrical nodes **strictly from explicit `WireConnection` records**. The terminal must have an explicit connection record pointing to the junction.

---

## 4. Technical Design and Architecture

### 4.1 Rotation-Aware Pin Offset and Grid Alignment
- Circuit Builder operates on a **20px logical snap grid** (`SCHEMATIC_GRID_SIZE = 20`).
- Ground symbol dimensions: $40 \times 40\text{ px}$ (`nodeOrigin = [0.5, 0.5]`).
- The terminal pin offset depends on Ground rotation ($0^\circ, 90^\circ, 180^\circ, 270^\circ$).
- Calculate pin position dynamically using `getTerminalOffsets("ground", rotation)[0]`:
  - Rotation $0^\circ \implies$ offset $(0, -20)$. Center is placed at $(X_g, Y_g + 20)$.
  - Rotation $90^\circ \implies$ offset $(20, 0)$. Center is placed at $(X_g - 20, Y_g)$.
  - Rotation $180^\circ \implies$ offset $(0, 20)$. Center is placed at $(X_g, Y_g - 20)$.
  - Rotation $270^\circ \implies$ offset $(-20, 0)$. Center is placed at $(X_g + 20, Y_g)$.
- In all rotations, Ground's terminal pin lands **exactly at the grid-snapped point $(X_g, Y_g)$** on the wire.

### 4.2 Two Distinct Snapping Paths: Existing Junction vs. Wire Segment
1. **Existing Junction Snap Target (`snapTarget.kind === "junction"`)**:
   - Do **not** split any wire.
   - Position Ground such that its terminal pin lands at `junction.position`.
   - Add a single `WireConnection` from `junction.id` to Ground's terminal.
2. **Wire Segment Snap Target (`snapTarget.kind === "segment"`)**:
   - Insert new junction $J$ at grid-snapped point $(X_g, Y_g)$.
   - Partition polyline waypoints along orthogonal segment boundaries:
     - $W_{\text{orig}}$ retains waypoints before $(X_g, Y_g)$ and targets $J$.
     - $W_{\text{new}}$ originates from $J$, retains waypoints after $(X_g, Y_g)$, and targets original destination.
   - Add explicit `WireConnection` $W_{\text{gnd}}$ connecting junction $J$ to Ground terminal $T_0$.

### 4.3 Zero-Length Edge Suppression vs. Hit-Testing
- In `WireEdge.tsx`, when `Math.hypot(targetPos.x - sourcePos.x, targetPos.y - sourcePos.y) < 1e-4`:
  - Suppress visual wire rendering (return `<path d="" stroke="none" className="pointer-events-none" />` or `null`).
  - Set `pointer-events: none` on the edge container so it does not intercept clicks, hovers, or selection marquees around the junction.
  - The junction dot is rendered cleanly by `JunctionNode.tsx`, and Ground pin handle is anchored at that exact point.
  - Electrical connectivity is 100% preserved in the document and reconstructed by DSU.

### 4.4 Wire Crossing Bridges Recalculation
- **Verified Fact**: In `CircuitCanvas.tsx` (lines 509–512), crossing bridges are computed via:
  ```typescript
  const crossingBridges = useMemo(
    () => findWireCrossings(effectiveCircuit, effectiveEdgeSelection, routingState.allStraightSegments),
    [effectiveCircuit, effectiveEdgeSelection, routingState.allStraightSegments],
  );
  ```
  Bridges are memoized directly on `effectiveCircuit` and `routingState.allStraightSegments`. There is no separate mutable cache.
- Committing the split wire update generates a new `effectiveCircuit` document reference. This automatically triggers `useMemo` to recompute `findWireCrossings`.
- `findWireCrossings` natively excludes crossings within 8px of terminals and junctions, ensuring no bridge hop arc erroneously renders over the newly placed junction dot.

### 4.5 Degree-2 Junction Collapse & Deletion Safety
When a Ground component connected to junction $J$ is deleted:
1. Count remaining connections referencing $J$.
2. If remaining count is **exactly 2** (only $W_{\text{orig}}$ and $W_{\text{new}}$ remain connected):
   - Collapse $J$: merge $W_{\text{orig}}$ and $W_{\text{new}}$ back into a single continuous wire with concatenated waypoints $[W_{\text{orig, waypoints}}, J.\text{position}, W_{\text{new, waypoints}}]$.
   - Remove junction $J$.
3. If remaining count is $\ge 3$ (a 3-way or 4-way T-junction with another branch wire):
   - **Do not collapse $J$**. Junction $J$ remains intact to maintain the other circuit branches.

### 4.6 Undo/Redo & Netlist Invariants
- Ground placement on a wire commits as a single atomic immutable update to `useCircuitEditor.ts`.
- Single `Ctrl+Z` restores the exact unbroken wire with original ID and eliminates the junction.
- Canonical netlist generation (`app/engine/netlist.py`) maps the grounded wire net to electrical node `0` (Reference Ground).

---

## 5. Implementation Phases

### Phase 1: Unified Canvas Drop Snapping (Segments and Junctions)
- In `CircuitCanvas.tsx`, update `handleDrop` to pass drop coordinates through `findSnapTarget`.
- Connect library drag-and-drop of Ground to `onPlaceGroundAttached`.
- Differentiate snap target kinds: if dropped on an existing junction, connect directly without splitting; if dropped on a segment, proceed with wire splitting.
- Use `getTerminalOffsets("ground", rotation)[0]` to anchor pin accurately at all rotations.

### Phase 2: Refined Splitting, Waypoints, and Visual Edge Suppression
- Refine `splitWireAtJunction` in `circuitAdapter.ts` to strictly partition waypoints along orthogonal segment boundaries.
- In `WireEdge.tsx`, add zero-distance suppression guard (`dist < 1e-4`) with `pointer-events-none` to eliminate degenerate visual rendering without disrupting React Flow interactions.

### Phase 3: Degree-2 Junction Collapse on Deletion
- In `useCircuitEditor.ts`, extend component deletion logic:
  - If deleted component is Ground and was connected to a junction, check the junction degree.
  - If incident degree is 2, collapse the two wires into one continuous wire and delete the junction.
  - If incident degree is $\ge 3$, preserve the junction and other connected wires.

---

## 6. Expected Files and Responsibilities

- **Modify**: `frontend/src/components/canvas/CircuitCanvas.tsx`
  - Unify `handleDrop` with `findSnapTarget`, handle junction vs. segment targets, and anchor rotation-aware ghost preview.
- **Modify**: `frontend/src/components/canvas/WireEdge.tsx`
  - Zero-distance visual suppression with hit-test neutralization.
- **Modify**: `frontend/src/utils/circuitAdapter.ts`
  - Waypoint partitioning for bent/rotated wires in `splitWireAtJunction`.
- **Modify**: `frontend/src/hooks/useCircuitEditor.ts`
  - Atomic `placeGroundAttached` transaction and degree-2 junction collapse.
- **Create**: `frontend/src/components/canvas/__tests__/CircuitCanvasGroundDrop.test.tsx`
  - Integration tests for dragging and dropping Ground onto wires and junctions across all 4 rotations.
- **Create**: `frontend/src/utils/__tests__/wireSplittingWaypoints.test.ts`
  - Unit tests verifying waypoint partitioning on bent wires.
- **Do not touch**: `docs/details/`, backend solvers, or simulation APIs.

---

## 7. Automated Test Strategy

1. **Drop Snapping Unit & Component Tests**:
   - Dragging Ground over wire segment snaps to grid coordinate $(X_g, Y_g)$ across rotations 0°, 90°, 180°, 270°.
   - Dropping Ground on existing junction connects Ground without splitting the wire or creating redundant junctions.
   - Dropping Ground on empty canvas places standard unattached Ground.
2. **Waypoint Partitioning Tests**:
   - Wire with 2 orthogonal bends split on segment 1 retains first bend in $W_1$ and second bend in $W_2$.
   - Wire IDs and junction IDs are cleanly namespaced.
3. **Visual Suppression Tests**:
   - Render `WireEdge` with identical source/target coordinates; verify zero SVG path errors, no red warning markers, and pointer events are ignored.
4. **Junction Collapse Tests**:
   - Place Ground on straight wire $\to$ splits into 2 wires + 1 junction. Delete Ground $\to$ collapses back to 1 wire + 0 junctions.
   - Place Ground on 3-way T-junction $\to$ delete Ground $\to$ junction and remaining 3 wires remain intact.
5. **Undo/Redo Tests**:
   - Drop Ground on wire $\implies$ verify 2 wires, 1 junction, 1 ground.
   - `undo()` $\implies$ verify 1 original wire, 0 junctions, 0 grounds.
   - `redo()` $\implies$ verify split topology cleanly restored.

---

## 8. Regression Risks and Limitations

- **Risk**: Deleting ground inadvertently collapses a junction that has another wire attached.
  - *Mitigation*: Strictly check `incidentConnections.length === 2` before collapsing.
- **Risk**: Snapping tolerance too loose, causing unintended wire splitting.
  - *Mitigation*: Restrict snap threshold to `SNAP_DISTANCE_SEGMENT = 12px` along orthogonal projection.

---

## 9. Phase-by-Phase Acceptance Criteria

- [ ] **Phase 1**: Dragging Ground from library or using Ground tool snaps cleanly to existing wire segments and junctions at 20px grid points across all 4 rotations (0°, 90°, 180°, 270°).
- [ ] **Phase 2**: Wires split cleanly into two explicit segments connected by a junction; existing junctions are attached without redundant splitting; Ground terminal connects with zero-distance visual suppression and no unroutable red markers.
- [ ] **Phase 3**: Deleting Ground safely collapses degree-2 junctions into a single unbroken wire while preserving 3-way/4-way junctions.
- [ ] **Phase 4**: Single undo restores the exact original unbroken wire; netlist generator resolves grounded wire net to Node `0`.
- [ ] **Phase 5**: Full Vitest test suite and TypeScript build pass cleanly with zero regressions.
