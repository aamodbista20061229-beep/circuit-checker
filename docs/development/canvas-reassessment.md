# Circuit Builder Canvas Reassessment — Dotted Schematic Workspace

**Status:** Proposed design only — no implementation, no code changes, no data migration.  
**Date:** 2026-12-06  
**User requirement:** A professional, CircuitLab-style schematic workspace where the canvas uses evenly spaced dots instead of the current square-line grid, and those dots represent real logical snap positions. The request also asks for a broader CircuitLab-like editor experience, including selection and productivity features.

**Related sources**
- `docs/details/b Frontend Description.md` (§5 Central Canvas, §8 Wiring, §9 Navigation, §11 Editing)
- `docs/details/c SYSTEM ARCHITECTURE.md` (visual state vs electrical connectivity)
- `docs/details/d CORE ENGINE DESIGN.md` (terminals, wires, junctions, connectivity)
- `docs/development/tasks/task v1/13-interactive-circuit-canvas-wiring.md`
- Current implementation: `frontend/src/components/canvas/CircuitCanvas.tsx`, `ComponentNode.tsx`, `WireEdge.tsx`, `frontend/src/utils/circuitAdapter.ts`, `frontend/src/utils/canvasGeometry.ts`, `frontend/src/hooks/useCircuitEditor.ts`

> **Specification conflict to resolve before implementation**
>
> The current approved frontend specification says the canvas should show “fine square grid lines” and “stronger major grid lines” (`docs/details/b Frontend Description.md` §5). This request replaces those with dots. The spec also already requires adaptive grid appearance, grid alignment, zoom/pan, multi-select, and box selection.
>
> I have **not** edited `docs/details/`. Before implementing dots, the user must explicitly authorize a spec amendment (or confirm that the dotted grid is an approved visual refinement that supersedes the line-grid wording). The rest of the requirements here are compatible with the existing spec.

---

## 1. Short version

The recommendation is:

1. Keep **20px logical snap spacing**. Do not change component coordinates, terminal offsets, or electrical data.
2. Replace the two line-grid `<Background>` layers with **dot layers**.
3. Draw dots only at positions that are real logical snap points. At normal/high zoom show every 20px point; at low zoom show only every fifth point (100px) so the canvas does not become crowded. A visible subset of logical points is still valid; an invented 10px decorative grid is not.
4. Align dot centres to the same origin as `snapToGrid`, `nodeOrigin`, terminal handles, junctions, and wire bends.
5. Make panning move the dot pattern and zooming scale its spacing, while logical coordinates stay unchanged.
6. Preserve existing project positions exactly. If a legacy component is off-grid, leave it there; snap it only when the user moves it (or add an explicit “Align to grid” command later).
7. Treat CircuitLab-like selection and editing tools (multi-select, box select, copy/paste, wire bending) as a separate follow-up task, not as part of the dot-grid change.

---

## 2. Current implementation audit

### 2.1 Canvas and snapping

| Concern | Current behaviour | File |
|---|---|---|
| Canvas engine | React Flow (`@xyflow/react`) with custom node/edge types | `CircuitCanvas.tsx` |
| Node origin | `nodeOrigin={[0.5, 0.5]}` — `visual.position` is the node centre | `CircuitCanvas.tsx` |
| React Flow snap | `snapToGrid={true}`, `snapGrid={[20, 20]}` | `CircuitCanvas.tsx` |
| Application snap | `snapToGrid(pos, 20)` using `Math.round(value / 20) * 20` | `circuitAdapter.ts` |
| Drop placement | Pointer → flow coordinates → snap → place | `CircuitCanvas.tsx` |
| Component move | Live position snapped, commit on drag stop | `CircuitCanvas.tsx`, `useCircuitEditor.ts` |
| Junction move | Snapped to 20px before commit | `CircuitCanvas.tsx`, `useCircuitEditor.ts` |
| Junction insertion | Pointer → flow → project onto edge path → snap to 20px | `CircuitCanvas.tsx`, `circuitAdapter.ts` |
| Zoom range | `0.2` to `3.0`, default viewport `{ x: 0, y: 0, zoom: 1 }` | `CircuitCanvas.tsx` |
| Background | Two `<Background variant={Lines}>` layers: 20px minor, 100px major | `CircuitCanvas.tsx`, `index.css` |

### 2.2 Component geometry and terminals

| Component family | Node size | Terminal offsets at 0° |
|---|---|---|
| Resistor, capacitor, inductor, DC/AC voltage source, DC/AC current source | `80 × 40` | `(-40, 0)` and `(40, 0)` |
| Ground | `40 × 40` | `(0, -20)` |

- Rotations are limited to `0°`, `90°`, `180°`, `270°`.
- For a two-terminal part, the measured node box swaps to `40 × 80` at `90°/270°`, so the `<Handle>` centres remain on the rotated lead tips.
- `ComponentNode.tsx` derives handle sides from the rotated terminal offsets.
- `SchematicSymbols.tsx` authors leads in the exact node pixel space (`80×40` or `40×40`), so the visible lead tip and the handle centre coincide.

### 2.3 Coordinate systems

There are three distinct spaces:

1. **Logical / flow coordinates** — the persistent canvas coordinate system stored in `CircuitDocument.visual.position` and `Junction.position`. This is where snapping and electrical geometry live.
2. **Visual background coordinates** — where dots are painted. These are derived from logical coordinates plus the viewport transform.
3. **Screen / client coordinates** — browser pixels from pointer events. These must be converted before snapping.

React Flow applies a viewport transform equivalent to:

```text
screen = paneOrigin + viewportOffset + flow * zoom
flow   = (screen - paneOrigin - viewportOffset) / zoom
```

The project already implements this in `frontend/src/utils/canvasGeometry.ts` (`screenToFlow`, `flowToScreen`) and uses it for junction insertion. The dot renderer must use the **same** transform, or dots will drift away from the real snap positions.

### 2.4 Persistence and legacy data

`VisualMetadata.position` is a pair of finite floats, not a constrained grid type. Existing projects can therefore contain off-grid positions. The dot change must not rewrite them. The backend and `CircuitDocument` schema do not need to change.

### 2.5 Current tests

The current frontend has **39 passing tests** covering geometry, rotation-aware terminals, wire path endpoints, context-menu behaviour, coordinate conversion, junction splitting, connectivity, and undo/redo.

---

## 3. The core idea, in plain language

Imagine a sheet of graph paper with an invisible dot at every 20px intersection.

- The **logical grid** is the paper. It never moves or scales.
- The **dot background** is a stencil placed over the paper. Panning slides the stencil; zooming scales the stencil.
- The **screen** is what the user sees through the window.

The important rule is:

> Every visible dot must correspond to a real logical snap point. The visual spacing may be 20px or 100px depending on zoom, but it must never be an arbitrary decorative spacing such as 10px unless 10px is also a real snap spacing.

That distinction lets the UI stay clean at low zoom without lying about where components will snap.

---

## 4. Proposed dot-grid design

### 4.1 Logical constants

Keep one source of truth:

```ts
export const SCHEMATIC_GRID_SIZE = 20; // logical snap spacing
export const SCHEMATIC_MAJOR_GRID = 100; // 5 × minor
```

These constants should be shared by:

- `snapToGrid`
- React Flow `snapGrid`
- drop placement
- component move
- junction move
- wire-junction insertion
- future manual wire-bend editing
- dot rendering

The logical grid does **not** change when zoom changes.

### 4.2 Visual dot policy

Recommended starting policy:

| Zoom | Minor dots (20px logical) | Major dots (100px logical) | Result |
|---|---|---|---|
| `>= 0.75` | Visible | Visible, larger/stronger | Normal schematic workspace |
| `0.40 – 0.75` | Faded or hidden | Visible | Reduced density, still shows logical positions |
| `< 0.40` | Hidden | Visible | Only every fifth logical point; no overcrowding |

Why 0.75 and 0.40 are proposals, not laws:

- At zoom `0.75`, 20px spacing becomes `15px` on screen — still readable.
- At zoom `0.40`, 20px spacing becomes `8px` — too dense for dots.
- At zoom `0.20` (minimum), 100px spacing becomes `20px` on screen — still useful.

The thresholds should be tuned with browser screenshots, not guessed permanently.

Dot size should be controlled in **screen pixels**, not flow pixels, so dots do not become huge at 3× zoom or invisible at 0.2× zoom. A sensible starting point:

- minor dot radius: ~1.0–1.4 screen px
- major dot radius: ~1.6–2.2 screen px
- opacity: minor lower than major; use theme tokens

Add theme tokens such as:

```css
--canvas-dot-minor: rgba(...);
--canvas-dot-major: rgba(...);
```

Reuse the existing `--canvas-bg`, `--grid-minor`, and `--grid-major` colour direction; do not hardcode light/dark values in components.

### 4.3 Alignment rule

For logical dot position `(20m, 20n)`, the screen position must be:

```text
x = paneOrigin.x + viewport.x + 20m * zoom
y = paneOrigin.y + viewport.y + 20n * zoom
```

A custom background renderer can implement this directly. If React Flow’s built-in `<Background variant={Dots}>` is used, its pattern must be offset so the first dot sits on the logical origin.

Source inspection of `@xyflow/react` shows:

- the pattern gap is scaled by zoom;
- the dot radius is `size * zoom / 2`;
- the pattern position is based on the viewport transform modulo the scaled gap;
- the default dot centre includes a half-cell offset.

For the built-in component, the offset needed to put dot centres on the logical origin is approximately:

```text
offset = size / 2 - gap / 2
```

This should be verified in a test and in the browser rather than trusted blindly.

### 4.4 Two implementation options

#### Option A — Two React Flow `<Background variant={Dots}>` layers

```tsx
<Background
  id="dots-minor"
  variant={BackgroundVariant.Dots}
  gap={20}
  size={desiredMinorScreenPx / zoom}
  offset={...}
  color="var(--canvas-dot-minor)"
/>
<Background
  id="dots-major"
  variant={BackgroundVariant.Dots}
  gap={100}
  size={desiredMajorScreenPx / zoom}
  offset={...}
  color="var(--canvas-dot-major)"
/>
```

**Pros**
- Smallest change from the existing implementation.
- React Flow already scales and pans the pattern.
- Two layers are easy to reason about and theme.

**Cons**
- The built-in dot centring needs careful offset verification.
- Adaptive size/visibility requires a component that subscribes to `useViewport()`.
- Less control over clamping, pixel snapping, and future custom dot shapes.

#### Option B — Dedicated `DotGridBackground` renderer (recommended)

Create a small component that:

1. Reads `{ x, y, zoom }` from `useViewport()`.
2. Renders a pointer-events-none SVG behind nodes and edges.
3. Uses an SVG `<pattern>` with `patternUnits="userSpaceOnUse"`.
4. Sets the pattern tile origin from the viewport modulo the scaled spacing.
5. Draws only the dot layers allowed at the current zoom.
6. Uses clamped screen-space radii and theme tokens.

**Pros**
- Exact control over dot origin, radius, opacity, and zoom thresholds.
- Easier to test as pure geometry plus a thin rendering component.
- Can later support major-dot emphasis, custom shapes, or a “show grid” preference.
- Keeps the logical grid and the visual grid explicitly separated in code.

**Cons**
- One new component and focused tests.
- Must get the viewport math exactly right.
- Must ensure it stays beneath nodes and edges and does not intercept pointer events.

**Recommendation:** implement Option B for the real solution. Option A is a reasonable temporary spike if time is limited, but the custom renderer better satisfies the “dots are logical positions” requirement.

### 4.5 How panning works

The dot pattern’s screen origin changes with `viewport.x` and `viewport.y`. A typical pattern calculation is:

```ts
const minorSpacing = 20 * zoom;
const majorSpacing = 100 * zoom;
const minorOriginX = modulo(viewport.x, minorSpacing);
const minorOriginY = modulo(viewport.y, minorSpacing);
```

Then the SVG pattern translates by those origins. Because the same viewport is used for nodes and wires, dots and components move together under panning.

The modulo helper must handle negative viewport values correctly; a normal `%` can return a negative result.

### 4.6 How zooming works

Only the **screen spacing** changes:

```text
screen spacing = logical spacing × zoom
```

Logical coordinates do not change. A resistor at `(100, 100)` stays at `(100, 100)` and its terminals stay at `(60, 100)` and `(140, 100)` regardless of zoom. What changes is their pixel distance from one another.

Dot radii should be clamped independently so the canvas remains readable:

```text
drawRadius = clamp(baseRadius, minRadius, maxRadius)
```

Without clamping, a dot that looks good at 100% becomes a large blob at 300% and disappears at 20%.

---

## 5. Alignment proof for all eight component types

All eight V1 types fall into two geometry families:

1. **Two-terminal family:** resistor, capacitor, inductor, DC voltage source, AC voltage source, DC current source, AC current source.
2. **One-terminal family:** ground.

### 5.1 Two-terminal family

Base terminal offsets: `T0 = (-40, 0)`, `T1 = (40, 0)`.

For a centre `C` that is on the 20px logical grid:

| Rotation | Offset 0 | Offset 1 | Example for `C = (100,100)` |
|---|---|---|---|
| `0°` | `(-40, 0)` | `(40, 0)` | `(60,100)`, `(140,100)` |
| `90°` | `(0, -40)` | `(0, 40)` | `(100,60)`, `(100,140)` |
| `180°` | `(40, 0)` | `(-40, 0)` | `(140,100)`, `(60,100)` |
| `270°` | `(0, 40)` | `(0, -40)` | `(100,140)`, `(100,60)` |

Every offset component is `0`, `±20`, or `±40` — always a multiple of 20. Adding an on-grid centre produces an on-grid terminal.

### 5.2 Ground

Base terminal offset: `(0, -20)`.

| Rotation | Offset | Example for `C = (100,100)` |
|---|---|---|
| `0°` | `(0, -20)` | `(100,80)` |
| `90°` | `(20, 0)` | `(120,100)` |
| `180°` | `(0, 20)` | `(100,120)` |
| `270°` | `(-20, 0)` | `(80,100)` |

Again, every terminal lands on a logical dot.

### 5.3 Junctions, wire endpoints, and bends

- A junction position is snapped to the 20px grid, so it sits on a dot.
- A wire endpoint is a terminal reference or a junction reference. Its visible endpoint is derived from the same terminal/junction geometry, so it also sits on a dot.
- A manually edited wire bend should be snapped to the same 20px grid when that feature exists.
- The interior of an automatically routed smooth-step wire does **not** need to lie on every dot. The corners, endpoints, and intentional bends are the logical geometry. A curve passing between dots is acceptable and does not imply electrical connection.

### 5.4 The important caveat: component centres must be on the grid

The proof above assumes `C` is a multiple of 20. Current placement, drop, move, and junction operations already snap centres to 20.

Existing projects may contain off-grid positions because the model accepts finite floats. Those must be preserved; they simply will not visually coincide with a dot until the user moves them or explicitly aligns them. This is the correct interpretation of “preserve existing project positions and electrical connections.”

---

## 6. Preserving positions and connectivity

The dot-grid change is visual only. It must not:

- mutate `CircuitDocument` positions during render;
- re-wire or re-order terminals;
- change junction identity;
- change undo history;
- change backend validation or connectivity reconstruction;
- change `WireConnection` endpoints;
- change node/edge IDs.

Rules:

1. Existing on-grid coordinates render unchanged.
2. Existing off-grid coordinates render unchanged.
3. Newly placed or moved components snap to the 20px logical grid.
4. Junction moves and junction insertion snap to the same grid.
5. If manual wire bending is added later, only the moved bend snaps; the rest of the wire remains under explicit user control.
6. An optional future “Align circuit to grid” command can be offered as a separate, undoable action. It must not run automatically.

The backend continues to reconstruct connectivity from explicit terminal/junction references, not from dot positions or approximate pixel geometry.

---

## 7. CircuitLab-like editor behaviour

The user reference is the CircuitLab editor. The dotted grid is one visual/interaction piece. The existing project already has:

- single-click component/wire selection;
- component move, rotate (`R` / `Shift+R`), and delete (`Del`);
- wire creation by dragging between handles;
- explicit junctions;
- context menus with edit/rotate/delete/insert-junction;
- zoom, pan, fit view, reset zoom;
- undo/redo;
- property editing.

The approved frontend spec also asks for features that are not yet complete:

- multi-component selection;
- Ctrl+Click multi-select;
- box selection by dragging;
- copy/paste and duplicate;
- wire editing/bending;
- click-to-place;
- customizable keyboard shortcuts.

These are **not** part of the dot-grid change. They should be a separate roadmap task because they change selection state, undo semantics, and possibly the `CircuitDocument` editing commands. Bundling them into the grid change would make the task too large and harder to verify.

A proposed split:

- **Task 13A:** Dotted schematic workspace and logical grid alignment (this document).
- **Task 13B:** Selection and editor parity (multi-select, box select, copy/paste, duplicate, wire bends, click-to-place).

---

## 8. Roadmap update

### Task 13A — Dotted Schematic Workspace & Logical Grid Alignment

**Goal:** Replace the line grid with adaptive, theme-aware dots that are mathematically tied to the 20px logical snap grid, without changing circuit data or connectivity.

**Dependencies**
- Task 13 interactive canvas and wiring (completed).
- Explicit authorization to treat dots as the approved canvas visual (spec conflict noted above).
- Existing coordinate helpers and component geometry tests.
- Design-token additions for dot colours/sizes.
- Browser verification capability for visual alignment and zoom/pan checks.

**Proposed steps**
1. Extract shared grid constants and pure dot-geometry helpers.
2. Add theme tokens for minor/major dots.
3. Build `DotGridBackground` with viewport-aware pattern origin and adaptive layers.
4. Replace the two line `<Background>` layers in `CircuitCanvas.tsx`.
5. Verify logical alignment for all 8 types at `0°/90°/180°/270°`, multiple centres, and zooms `0.2/0.5/1/2/3`.
6. Verify junction insertion, junction move, component move, and pan/zoom behaviour.
7. Add automated tests and browser screenshots for both themes.
8. Update task/progress docs.

**Acceptance criteria**
- No square-line grid remains on the canvas.
- Visible dots are always at logical 20px or 100px positions; no arbitrary decorative spacing.
- Handle centres and dot centres coincide at supported rotations for all 8 component types.
- Component centres, junctions, wire endpoints, and (future) wire bends snap to the same logical grid.
- Panning moves dots with the canvas.
- Zooming scales dot spacing without changing logical coordinates or connectivity.
- Low zoom remains readable; minor dots do not overcrowd the canvas.
- Existing project positions and electrical connections are unchanged.
- Both dark and light themes are supported.
- Existing automated tests continue to pass.

### Task 13B — Selection & Editing Parity (proposed, not approved)

- multi-select via Ctrl+Click;
- box selection;
- copy/paste/duplicate;
- manual wire-bend editing with the same snap grid;
- click-to-place;
- keyboard shortcut polish.

This task depends on Task 13A and its selection semantics, but is not required to deliver the dot grid.

---

## 9. Tests to carry into implementation

### Pure geometry tests
- `snapToGrid` returns exact 20px multiples for positive and negative values.
- Dot origin calculation handles negative viewport values.
- `screenToFlow` / `flowToScreen` round-trip under pan and zoom.
- Dot spacing = logical gap × zoom.
- Dot screen radius is clamped.
- Zoom thresholds select the correct visible layers.

### Alignment tests
- For every one of the 8 component types and all 4 rotations, terminal positions are multiples of 20 for multiple on-grid centres.
- Two-terminal node-box swapping keeps handles on rotated terminal positions.
- Ground’s single terminal lands on the correct edge at each rotation.
- A resistor at `(100,100)` produces terminals `(60,100)` and `(140,100)`.

### Rendering tests
- The background renders dot patterns, not lines.
- Pattern origin changes when the viewport changes.
- Minor dots disappear below the low-zoom threshold.
- Major dots remain visible at minimum zoom.
- Dot colours use theme tokens.
- The background does not intercept pointer events.

### Integration and regression tests
- Drop placement snaps to a dot.
- Component drag commits a snapped position.
- Junction insertion snaps to a dot and remains undoable.
- Junction move snaps to a dot.
- Undo/redo still restores the same electrical document.
- `npm test`, `npm run typecheck`, `npm run build` pass.
- Backend `pytest` remains unchanged and passing.

### Browser/visual verification
- Screenshot at zooms `0.2`, `0.5`, `1`, `2`, `3`.
- Pan several times and confirm dots stay under the same logical terminals.
- Move a component and confirm it lands on a dot.
- Insert a junction on a wire and confirm it sits on a dot.
- Check both themes and high-DPI scaling.

---

## 10. Risks and mitigations

| Risk | Why it matters | Mitigation |
|---|---|---|
| Dots drift from logical grid | Dots would look correct but snap incorrectly | Derive pattern origin from the same viewport transform used for snapping; test dot centres against terminal positions |
| React Flow dot half-cell offset | Built-in dots may sit between logical positions | Correct the `offset` prop or use the custom renderer; verify with a unit test |
| Dot overcrowding at low zoom | 20px dots at 20% zoom become 4px apart | Hide/fade minor layer; keep 100px major dots |
| Dots become huge at high zoom | Radius scales with zoom by default | Clamp screen-space radius or pass `size / zoom` |
| Off-grid legacy data | Existing project positions must not move | No migration; snap only on user edits; optional explicit align command |
| Spec conflict: lines vs dots | Approved spec currently says square lines | Obtain explicit authorization before implementation; document the change in the task |
| Pan/zoom performance | Pattern updates on every frame | Keep renderer cheap; avoid unnecessary React state; use SVG/CSS patterns; measure |
| Subpixel blur | Dots at fractional screen coordinates can look fuzzy | Snap pattern origins/radii to sensible pixel values; verify DPR 1 and 2 |
| Visual dots imply electrical nodes | Users may think every dot is electrically connected | Keep dots purely visual; junctions remain explicit; docs/tooltips reinforce intent |
| Wire interior not on dots | Smooth-step routes pass between dots | Define that endpoints, junctions, and intentional bends snap; interior routing need not |
| Selection affordances compete with dots | Dots may reduce contrast of selected nodes/wires | Tune opacity and use accent/selection tokens; browser check both themes |
| Free rotation in the future | Non-90° rotations would not land on a 20px grid | V1 is limited to 90°; future free rotation needs a separate alignment decision |

---

## 11. Open questions / decisions needed before implementation

1. **Spec authorization:** Is the dotted grid an approved replacement for the line-grid wording in `docs/details/b Frontend Description.md`?
2. **Low-zoom policy:** Hide minor dots below a threshold, or fade them gradually? Recommendation: fade first, then hide.
3. **Dot size policy:** Clamp screen-space radius, or use fixed flow-space `size` values? Recommendation: clamped screen-space radius.
4. **Major-dot ratio:** Keep 100px (5 × 20) as the major spacing? Recommendation: yes.
5. **Fine 10px dots:** Should high zoom reveal 10px dots? Recommendation: no, unless the logical snap spacing also becomes 10px.
6. **Selection scope:** Should Task 13A include only the grid, with multi-select/box-select/copy-paste deferred to Task 13B? Recommendation: yes.

---

## 12. Explicit non-goals for this reassessment

- No React, CSS, or TypeScript implementation.
- No change to `docs/details/`.
- No change to component sizes, terminal offsets, rotation rules, or wire routing.
- No change to `CircuitDocument`, backend schemas, connectivity, netlists, or simulation.
- No automatic migration of existing component or junction positions.
- No implementation of multi-select, box selection, copy/paste, or wire-bend editing.
- No start of Task 13A until the user approves the plan.
