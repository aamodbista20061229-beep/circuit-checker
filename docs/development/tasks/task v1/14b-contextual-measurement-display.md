# Task: Contextual Measurement Display & Annotation Controls (14B)

## 1. Metadata
- **Task ID**: `14b-contextual-measurement-display`
- **Roadmap Phase**: Task 14B — frontend annotation layer, coordinated with Task 14
- **Specification Source**:
  - `docs/details/b Frontend Description.md` §§5, 12.3–12.4
  - `docs/details/c SYSTEM ARCHITECTURE.md` §13 and visual/electrical separation rules
  - `docs/details/d CORE ENGINE DESIGN.md` §§22.3–22.4
- **Status**: not started — 14A complete; gated on Task 14 supplying live snapshots for end-to-end verification
- **Dependencies**: 14A connectivity/measurement contract (completed 2026-12-06); existing Task 13 context menus and canvas; Task 14 simulation result snapshot supply
- **Coordination**: Task 14 remains the sole owner of the simulation run/persistence pipeline. 14B consumes a `MeasurementSnapshot` supplied by Task 14 and must not create a competing simulation client.

## 2. Objective
Add right-click controls and on-canvas annotations for automatic electrical measurements at components, wires, and nodes/junctions, with correct availability, visibility state, reference directions, persistence, and stale-result protection.

## 3. Required Menu Items
### Component
- Show / Hide Voltage Across Component
- Show / Hide Component Current
- Show / Hide Power
- Show All Measurements / Hide All Measurements

### Wire
- Show / Hide Current
- Show / Hide Node Voltage
- Show / Hide Node Name
- Show All Measurements / Hide All Measurements

### Node / junction
- Show / Hide Node Voltage
- Show / Hide Node Name
- Rename Node
- Show All Measurements / Hide All Measurements

### Global
- A toolbar option to show or hide all measurement annotations without erasing per-object preferences.

## 4. Architecture Decisions
### 4.1 Measurement snapshot
- `MeasurementSnapshot` comes from 14A and is supplied by Task 14 after a successful simulation.
- Values are never recomputed in the frontend.
- A snapshot is considered current only when its circuit ID and electrical fingerprint match the current circuit.
- Stale or missing snapshots render no values and disable “Show” actions.

### 4.2 Visibility state
- Visibility is UI state, never electrical state.
- Hiding an annotation changes only its flag; it does not delete the snapshot value.
- Visibility changes do not enter undo/redo and do not mutate `CircuitDocument`.
- Global hide preserves per-object flags.
- “Show All” for an object enables every measurement type for that object and turns global visibility on. “Hide All” disables every type for that object.

### 4.3 Persistence abstraction
- Define a replaceable `AnnotationPreferenceStore` interface:
  - `load(circuitId): AnnotationPreferences | null`
  - `save(circuitId, preferences): void`
  - `clear(circuitId): void`
- Initial implementation: `LocalStorageAnnotationPreferenceStore`, versioned and guarded against corrupt JSON.
- Keyed by `circuit_id`.
- Future project-level and collaborative persistence can replace the implementation without changing menu/rendering logic.
- Preferences are never stored inside `CircuitDocument`.

### 4.4 Node naming: deterministic identity
- Never key a custom name by backend node ID (`n0`, `n1`, …); those IDs are analysis-local.
- Use the 14A display anchor:
  1. Grounded net: smallest ground-component terminal.
  2. Otherwise: smallest component terminal.
  3. Terminal-free net: `junction:<smallest junction id>`.
- Store a name record with:
  - `anchor`;
  - `memberTerminals`: the sorted set of component terminals in the net when the name was assigned;
  - `name`.
- A name is displayed only when the current net contains the anchor **and** its sorted terminal membership exactly matches the stored membership.
- Split:
  - The old net identity is broken. The name remains stored but becomes unresolved/orphaned and is not displayed on either resulting net.
  - If a resulting net later returns to exactly the stored terminal membership, the name may be restored.
- Merge:
  - The merged net’s membership differs from every prior name record, so no prior name silently transfers.
  - The user can rename the merged node to create a new valid record.
- Anchor deleted:
  - The record remains in storage as an orphan; it is not displayed and does not move to another net.
  - If the same anchor and membership are restored (for example by undo or reopening a project), the name resolves again.
- Junction insertion without changing terminal membership:
  - The net identity is unchanged, so the name remains valid.
- No automatic name reassignment is permitted. Deterministic tie-breaking only applies when selecting the display anchor, never when transferring a custom name.

### 4.5 Current reference directions
- **Component current**: terminal order `0 → 1` through the component, matching the backend passive sign convention. Negative means current flows `1 → 0`.
- **Wire current**: wire `source → target`. Negative means current flows `target → source`.
- Wire current is displayed only when uniquely determined:
  - removing the wire splits its net, and
  - each side contains exactly one component terminal.
- In that case the value is the corresponding component branch current, sign-adjusted to the wire’s `source → target` direction.
- Otherwise the Show Current action is disabled with an explanation that ideal-wire current is not uniquely defined.
- No least-norm, guessed, or interpolated wire current is ever displayed.

### 4.6 Analysis-specific display
- **DC**: scalar voltage, current, and power.
- **AC**: magnitude and phase for voltage/current; real and reactive power for power annotations.
- **Transient**: time-dependent values; initially show the final time-point value with its timestamp, because interactive waveform inspection is not yet available.
- All values use SI-scaled units and explicit labels.
- A value is never rendered without a current, completed snapshot.

## 5. In Scope
- Context-menu builders with checked/disabled state, sections/separators, and measurement actions.
- Annotation rendering for components, junctions, and wires.
- Global visibility toggle.
- Rename Node dialog.
- Replaceable preference store with a localStorage implementation.
- Staleness handling and snapshot consumption from Task 14.
- Focused tests and documentation.

## 6. Out of Scope
- Creating a simulation client, workspace bootstrap, project CRUD, or Run Simulation flow.
- Changing simulation mathematics, connectivity, validation, netlist, routing, or component geometry.
- Storing preferences in `CircuitDocument` electrical state or undo history.
- Interactive waveform cursors (deferred to Task 14).
- Cross-device/collaborative persistence (store abstraction only).
- Any edit to `docs/details/`.

## 7. Expected Files
- **Modify**: `frontend/src/types/measurements.ts` (created by 14A; extend only if rendering needs new types)
- **Modify/Use**: `frontend/src/utils/measurementContract.ts` (created by 14A: parser, fingerprint, staleness, lookups, accessors)
- **Create**: `frontend/src/utils/measurementFormat.ts`
- **Create**: `frontend/src/utils/wireCurrent.ts`
- **Create**: `frontend/src/annotations/AnnotationPreferenceStore.ts`
- **Create**: `frontend/src/hooks/useMeasurementAnnotations.ts`
- **Create**: `frontend/src/components/canvas/MeasurementAnnotation.tsx`
- **Create**: `frontend/src/components/canvas/RenameNodeDialog.tsx`
- **Modify**: `frontend/src/components/canvas/ContextMenu.tsx`
- **Modify**: `frontend/src/components/canvas/CircuitCanvas.tsx`
- **Modify**: `frontend/src/components/canvas/ComponentNode.tsx`
- **Modify**: `frontend/src/components/canvas/JunctionNode.tsx`
- **Modify**: `frontend/src/components/canvas/WireEdge.tsx`
- **Modify**: `frontend/src/components/layout/TopToolbar.tsx`
- **Modify**: `frontend/src/App.tsx`
- **Modify**: `frontend/src/utils/circuitAdapter.ts` (runtime annotation projection only)
- **Create**: focused tests under `frontend/src/utils/__tests__/` and `frontend/src/components/canvas/__tests__/`
- **Create/Modify**: task and progress documentation

## 8. Tests
- Visibility state:
  - Show/Hide actions update only the flag.
  - Global hide/show preserves per-object flags.
  - “Show All”/“Hide All” object semantics.
  - Baseline: all annotations hidden.
- Menu state:
  - Checked/disabled items reflect visibility and snapshot availability.
  - Measurement items do not remove existing Edit/Rotate/Delete/Insert Junction/Undo/Redo/Fit View items.
- Persistence:
  - Round-trip through the store abstraction.
  - Corrupt/version-mismatched data falls back safely.
  - Circuit-ID isolation.
  - Preferences survive `CircuitDocument` changes and reopen.
- Staleness:
  - No values for missing/failed/stale snapshots.
  - Values update when a new snapshot is supplied.
  - Visual-only changes do not invalidate; electrical/analysis changes do.
- Naming:
  - Name resolves for matching anchor + terminal membership.
  - Split/merge does not transfer a name.
  - Orphaned record restores when membership returns.
  - Junction insertion does not invalidate a name.
  - Rename dialog validation and accessibility.
- Current direction:
  - Component negative values display as negative.
  - Unique series wire current sign matches `source → target`.
  - Non-unique wire current is unavailable and the menu action is disabled.
- Analysis formatting:
  - DC scalars, AC magnitude/phase and real/reactive power, transient final time-point with timestamp.
- Rendering:
  - Annotations attach to the correct component/junction/wire under zoom/pan.
  - Global hide renders nothing; global show restores selections.
  - Theme-aware styling.
- Regression:
  - `docker compose exec -T frontend npm test`
  - `docker compose exec -T frontend npm run typecheck`
  - `docker compose exec -T frontend npm run build`
  - `docker compose exec -T backend pytest -q`

## 9. Acceptance Criteria
- Every required menu item exists and reflects current state.
- Hiding an annotation never deletes its value or preference.
- Global visibility does not erase per-object selections.
- No fabricated or stale values are ever shown.
- Annotations update on successful simulation completion and disappear on failure/staleness.
- Node names never silently transfer to a different electrical net.
- Negative currents consistently mean the opposite of the declared reference direction.
- Non-unique wire currents are never displayed.
- Annotation preferences persist through the replaceable store and are not in `CircuitDocument` or undo/redo.
- Existing canvas, context-menu, simulation-contract, and backend tests pass.

## 10. Risks / Dependencies
- **Task 14 dependency**: live values require Task 14 to supply a snapshot. 14B can proceed with a typed/null snapshot, but end-to-end live display is blocked until Task 14.
- **Annotation clutter**: use compact labels, global toggle, and per-object control.
- **Node identity**: anchor + membership matching is intentionally conservative and may orphan names after rewiring; this is preferred over silent transfer.
- **Wire current**: most wires will not have a unique current; disabling is correct.
- **AC/transient interpretation**: phase/real-reactive and final-time semantics must be labelled explicitly.
- **localStorage limits/private mode**: guarded fallback to in-memory state.

## 11. Verification Results
Completed full implementation and automated verification on 2026-12-13.

### Automated Test Suites
1. **Frontend Unit & Integration Tests**:
   - Command: `docker exec circuit-checker-frontend-1 npm test -- --run`
   - Outcome: **53 test files passed, 504 tests passed, 0 failures**.
   - Key new & updated test suites:
     - `src/annotations/__tests__/AnnotationPreferenceStore.test.ts` (5 passed): Isolation by circuit ID, schema validation, persistence round-trip, safe fallback to in-memory store.
     - `src/utils/__tests__/wireCurrent.test.ts` (8 passed): Bridge cut detection, single terminal, multiple terminals, parallel loops (ambiguous/unavailable), dead-end wire (0 A), ground path isolation, and reference direction sign preservation.
     - `src/utils/__tests__/measurementFormat.test.ts` (6 passed): DC formatting, AC polar ($|V| \angle \theta^\circ$) and complex power ($P\text{ W} + jQ\text{ var}$), transient final time point and timestamp.
     - `src/hooks/__tests__/useMeasurementAnnotations.test.ts` (5 passed): Preference toggling, staleness tracking on circuit edit vs simulation, anchor + membership deterministic node naming, split/merge orphaning.
     - `src/components/canvas/__tests__/RenameNodeDialog.test.tsx` (4 passed): Focus, Escape/Enter keys, validation, accessible modal dialog.
     - `src/components/canvas/__tests__/MeasurementAnnotation.test.tsx` (4 passed): Engineering typography, stale state badge, dismiss handler, tooltip details.
     - `src/components/canvas/__tests__/ContextMenu.test.tsx` (14 passed): `role="menuitemcheckbox"`, `aria-checked`, checkmark indicators, component/wire/junction menu builders.

2. **Frontend Static Typing**:
   - Command: `docker exec circuit-checker-frontend-1 npm run typecheck` (`tsc --noEmit`)
   - Outcome: **Passed (0 errors)**.

3. **Frontend Production Build**:
   - Command: `docker exec circuit-checker-frontend-1 npm run build` (`vite build`)
   - Outcome: **Passed (0 errors, 105 modules transformed)**.

4. **Backend Regression Tests**:
   - Command: `docker exec circuit-checker-backend-1 pytest -q`
   - Outcome: **108 passed, 1 warning (Starlette deprecation) in 1.42s**.

### Electrical & Operational Invariants Verified
- **Deterministic Bridge Cut Analysis**: Wire current evaluated via strict graph-theoretic bridge analysis; ambiguous parallel loops correctly flag as unavailable/ambiguous without guessing.
- **Node Naming Integrity**: Node names keyed by anchor + sorted terminal membership identity (`memberTerminals`) in localStorage; net rewires orphan names rather than silently transferring them.
- **Circuit Document Decoupling**: Annotation preferences remain outside `CircuitDocument`, preserving simulation cache fingerprints and undo/redo history.
- **Stale State Indication**: Stale simulation snapshots display an amber `[Stale Result]` badge and muted styling, preventing misleading obsolete values.
- **Global Visibility**: Global toggle (`Shift+M` and TopToolbar gauge button) hides/restores annotations without erasing per-object selections.
