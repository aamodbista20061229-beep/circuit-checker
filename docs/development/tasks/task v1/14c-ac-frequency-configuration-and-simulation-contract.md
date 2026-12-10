# Task: AC Frequency Configuration and Simulation Contract (14C)

## 1. Metadata
- **Task ID**: `14c-ac-frequency-configuration-and-simulation-contract`
- **Roadmap Phase**: Task 14 Follow-up (Simulation Contract & Serialization)
- **Specification Source**:
  - `docs/details/a WHAT IT WILL BE DOING.md` §3 (AC steady-state analysis)
  - `docs/details/b Frontend Description.md` §4 (Toolbar and Mode Controls), §11 (Simulation Lifecycle)
  - `docs/details/c SYSTEM ARCHITECTURE.md` §11 (Stateless Simulation API), §12 (Request Payloads)
  - `docs/details/d CORE ENGINE DESIGN.md` §6 (AC Analysis Engine & Frequency Requirements)
- **Status**: Completed (Phases 1–4 Verified)
- **Dependencies**: Tasks 01–14 (completed)
- **Subsequent Tasks**: Task 14D (Intelligent Analysis Mode Detection & Simulation UX) depends on Task 14C.

---

## 2. Objective and Scope

Establish a rigorous, transparent data contract and UI lifecycle for AC analysis frequency between the frontend canvas and backend simulation engine.

Eliminate the AC simulation failure (`[VALIDATION_ERROR] Value error, AC analysis mode requires a positive 'ac_frequency_hz'`) without resorting to silent fallback constants in serialization. Ensure single-source-of-truth frequency synchronization, positive finite frequency validation, SI prefix parsing and formatting (Hz, kHz, MHz), explicit mode transition rules, user inspection/editing capabilities, and preflight validation gating for incompatible multi-frequency circuits.

---

## 3. Existing Architecture and Verified Root Cause

### 3.1 Verified Root Cause
1. **Frontend Disconnect**:
   - `circuitAdapter.ts` (`createEmptyCircuitDocument`) initializes `analysis: { mode: "dc", ac_frequency_hz: null, transient: null }`.
   - `useCircuitEditor.ts` (`setAnalysisMode`) updates `mode: "ac"`, but leaves `ac_frequency_hz` as `null`.
   - `serialization.ts` (`serializeAnalysisConfig`) forwards `analysis.ac_frequency_hz ?? null` directly.
2. **Backend Validation Gating**:
   - `backend/app/schemas/circuit.py` (`AnalysisConfig._validate_mode_requirements`):
     ```python
     if self.mode == AnalysisMode.AC and self.ac_frequency_hz is None:
         raise ValueError("AC analysis mode requires a positive 'ac_frequency_hz'.")
     ```
   - Pydantic schema validation rejects the payload at the HTTP boundary with HTTP 422 before the engine can process it.
3. **Parameter Discrepancy**:
   - Component catalog (`componentCatalog.ts`) specifies default AC source frequency of `1000 Hz`.
   - Canvas adapter (`circuitAdapter.ts`) defaults AC source parameters to `frequency: 60 Hz`.
   - Neither value is synchronized with `circuit.analysis.ac_frequency_hz`.

---

## 4. Technical Design and Architecture

### 4.1 Field Authority and Semantic Distinction
- **`component.parameters.frequency`**:
  Physical generator excitation frequency in Hz ($v(t) = A \sin(2\pi f t + \phi)$). Belongs to the physical component model.
- **`circuit.analysis.ac_frequency_hz`**:
  Operating frequency $\omega = 2\pi f$ at which linear passive complex impedances ($Z_R = R$, $Z_L = j\omega L$, $Z_C = \frac{1}{j\omega C}$) and MNA nodal equations are evaluated. Belongs to the analysis configuration.

### 4.2 Frequency Bounds and Validation Rules
- **Positive Finite Validation**:
  In accordance with backend `PositiveFiniteFloat` (`gt=0.0, allow_inf_nan=False`), frequency must be strictly positive and finite ($f > 0$).
- **Upper Bound Policy**:
  The backend enforces no arbitrary upper cap beyond IEEE 754 finite floats. No artificial hard cap (such as 1 GHz) shall be imposed as a backend error constraint. The frontend UI may provide a soft validation warning if $f > 10^{12}\text{ Hz}$ (THz) to prevent numerical rounding extremes, but valid positive finite numbers are supported.

### 4.3 Mode Switching & Analysis Config Invariants
1. **Switching to AC Mode**:
   - If switching mode to `"ac"`, clear any incompatible transient settings: `transient: null`.
   - Ensure `ac_frequency_hz` is set to a valid positive finite number (derived from existing AC source or default `1000.0 Hz`).
2. **Switching to Transient Mode**:
   - If switching mode to `"transient"`, clear `ac_frequency_hz: null`.
   - Ensure `t_stop_s` and `t_step_s` are populated with valid positive finite floats (`t_step_s <= t_stop_s`).
3. **Switching to DC Mode**:
   - Sets `ac_frequency_hz: null` and `transient: null`.

### 4.4 Identical Configuration in Request and Document
In `buildSimulateRequestPayload` (`serialization.ts`):
The root `analysis` property and the nested `circuit.analysis` property must carry the **identical serialized `AnalysisConfig` object**:
```typescript
const analysisConfig = serializeAnalysisConfig(effectiveAnalysis);
return {
  circuit: {
    ...serializedCircuit,
    analysis: analysisConfig,
  },
  analysis: analysisConfig,
  engine: options.engine ?? "mna",
};
```

### 4.5 SI Prefix Parsing and Display Formatting
- **Display**: In `TopToolbar.tsx`, format the analysis frequency using standard engineering units:
  - $< 10^3\text{ Hz} \implies \text{`${f} Hz`}$
  - $\ge 10^3\text{ Hz}\text{ and } < 10^6\text{ Hz} \implies \text{`${f / 1e3} kHz`}$
  - $\ge 10^6\text{ Hz} \implies \text{`${f / 1e6} MHz`}$
- **Input Parsing**: When edited by the user, parse strings with optional SI prefixes (e.g. `1000`, `1k`, `1 kHz`, `2.5 MHz`, `50 Hz`) into pure positive finite float values in Hz.

### 4.6 Preflight Validation & Incompatibility Gating
In `useSimulation.ts`, before dispatching `/api/v1/circuits/simulate`:
- If mode is `"ac"`, verify that `circuit.analysis.ac_frequency_hz` is a finite positive number.
- Inspect all AC sources in `circuit.components`. If multiple AC sources exist with conflicting frequencies ($|f_1 - f_2| > 1e-6\text{ Hz}$):
  Halt dispatch and emit a clear user diagnostic:
  `[AC_FREQUENCY_MISMATCH] AC phasor analysis requires all AC sources to operate at the same frequency. Found sources at ${f1} Hz and ${f2} Hz. Use Transient analysis to simulate multi-frequency circuits.`

---

## 5. Implementation Phases

### Phase 1: Frequency Schema Reconcile & Editor Lifecycle
- Reconcile AC source default parameter frequency to `1000.0 Hz` across catalog and adapter.
- Initialize `ac_frequency_hz: 1000.0` in `createEmptyCircuitDocument()`.
- In `useCircuitEditor.ts`, add synchronization hooks:
  - Switching mode to `"ac"` sets `transient: null` and initializes `ac_frequency_hz` to the sole AC source frequency if present (or retains current valid positive frequency).
  - Editing an AC source's `frequency` parameter updates `analysis.ac_frequency_hz` if no conflicting sources exist.

### Phase 2: Strict 1:1 Serialization & Preflight Validation
- Update `serialization.ts` (`serializeAnalysisConfig` and `buildSimulateRequestPayload`):
  - Ensure identical configuration at both root `analysis` and nested `circuit.analysis`.
  - If `mode === "ac"`, send positive finite `ac_frequency_hz`.
  - If `mode !== "ac"`, send `null`.
  - Never synthesize default numbers inside serialization functions.
- In `useSimulation.ts`, implement preflight validation check for single-frequency AC requirement and positive finite frequency guard.

### Phase 3: Toolbar Frequency Inspection & SI Editing
- Extend `TopToolbar.tsx` and `AnalysisModeDropdown.tsx`:
  - When AC mode is active, display an accessible inline frequency input/badge (e.g. `1 kHz`).
  - Implement SI prefix parsing (`Hz`, `kHz`, `MHz`) on commit.
  - Reject non-positive or non-finite inputs with a localized tooltip warning.
  - Committing valid edits immediately updates `circuit.analysis.ac_frequency_hz`.

---

## 6. Expected Files and Responsibilities

- **Modify**: `frontend/src/utils/circuitAdapter.ts`
  - Reconcile default AC source parameters and default `AnalysisConfig.ac_frequency_hz`.
- **Modify**: `frontend/src/hooks/useCircuitEditor.ts`
  - Synchronize component frequency updates to analysis configuration and handle mode transition cleanup.
- **Modify**: `frontend/src/api/serialization.ts`
  - Enforce strict 1:1 analysis configuration serialization with root/circuit consistency.
- **Modify**: `frontend/src/hooks/useSimulation.ts`
  - Preflight gating for missing frequency and conflicting multi-frequency AC sources.
- **Modify**: `frontend/src/components/layout/TopToolbar.tsx`
  - Render analysis frequency control with SI prefix parsing when in AC mode.
- **Create**: `frontend/src/api/__tests__/serializationAcFrequency.test.ts`
  - Unit tests verifying serialization contracts and root/circuit equivalence across DC, AC, and Transient modes.
- **Modify**: `frontend/src/hooks/__tests__/useSimulation.test.ts`
  - Tests asserting preflight validation failure on multi-frequency AC sources.
- **Do not touch**: `docs/details/`, backend schemas, or unrelated canvas files.

---

## 7. Data Contracts and Electrical Behavior

### Request Payload Example (`POST /api/v1/circuits/simulate`)
```json
{
  "circuit": {
    "circuit_id": "cir_demo_ac",
    "components": [
      {
        "id": "v1",
        "type": "ac_voltage_source",
        "name": "V1",
        "parameters": {
          "amplitude": 10.0,
          "frequency": 1000.0,
          "phase_deg": 0.0,
          "dc_offset": 0.0
        },
        "terminals": [
          { "id": "p", "name": "+", "position": { "x": 100, "y": 80 } },
          { "id": "n", "name": "-", "position": { "x": 100, "y": 120 } }
        ]
      }
    ],
    "junctions": [],
    "connections": [],
    "analysis": {
      "mode": "ac",
      "ac_frequency_hz": 1000.0,
      "transient": null
    }
  },
  "analysis": {
    "mode": "ac",
    "ac_frequency_hz": 1000.0,
    "transient": null
  },
  "engine": "mna"
}
```

---

## 8. Automated Test Strategy

1. **Serialization Unit Tests**:
   - `ac_frequency_hz` is serialized exactly as present in `circuit.analysis`.
   - Root `payload.analysis` matches `payload.circuit.analysis`.
   - When mode is `"dc"` or `"transient"`, `ac_frequency_hz` serializes as `null`.
   - Never injects default values when `ac_frequency_hz` is invalid.
2. **Editor Lifecycle Tests**:
   - Adding an AC source initializes/synchronizes `circuit.analysis.ac_frequency_hz`.
   - Editing AC source frequency via `updateComponentParameters` updates `circuit.analysis.ac_frequency_hz`.
   - Switching to AC mode clears `transient`.
3. **SI Parsing Tests**:
   - Parse `"1 kHz"` $\to 1000$.
   - Parse `"2.5MHz"` $\to 2500000$.
   - Parse `"60Hz"` $\to 60$.
   - Rejects non-positive `"0"`, `"-10"` or non-numeric `"abc"`.
4. **Preflight Gating Tests**:
   - Circuit with two AC sources at 1000 Hz dispatches cleanly.
   - Circuit with AC source at 1000 Hz and AC source at 50 Hz halts preflight with `AC_FREQUENCY_MISMATCH`.
5. **End-to-End Simulation Test**:
   - Placing AC source + resistor + ground and clicking "Run Simulation" in AC mode returns HTTP 200 OK and renders AC Phasor tab.

---

## 9. Regression Risks and Limitations

- **Risk**: Modifying `circuitAdapter.ts` defaults could affect existing saved circuit fixtures.
  - *Mitigation*: Ensure explicit fixture frequencies are respected; default changes only affect new component instantiation.
- **Risk**: TopToolbar frequency input re-rendering canvas unnecessarily.
  - *Mitigation*: Localize state updates or debounce input commits to `useCircuitEditor`.

---

## 10. Phase-by-Phase Acceptance Criteria

- [x] **Phase 1**: AC sources and empty circuit document share consistent 1000 Hz default; source frequency edits synchronize with `circuit.analysis.ac_frequency_hz`; mode switching cleanly resets mutually exclusive analysis fields.
- [x] **Phase 2**: `serialization.ts` performs strictly truthful 1:1 serialization without synthetic defaults, ensuring root and nested analysis configs match; preflight blocks multi-frequency AC circuits before network dispatch.
- [x] **Phase 3**: User can inspect and edit AC analysis frequency directly in `TopToolbar.tsx` with full SI prefix support (Hz, kHz, MHz, GHz) and positive finite validation.
- [x] **Phase 4**: Automated Vitest suite passes cleanly with 0 type errors and clean production build.

---

## 11. Phase 1 Implementation & Verification Record

- **Completed**: Phase 1 (Reconcile AC Source Defaults & Editor Synchronization Lifecycle)
- **Files Modified**:
  - `frontend/src/utils/circuitAdapter.ts`:
    - Updated `createEmptyCircuitDocument()` to initialize valid DC mode (`mode: "dc"`, `ac_frequency_hz: null`, `t_stop_s: null`, `t_step_s: null`).
    - Standardized `createDefaultComponent` AC source defaults from legacy 60 Hz to 1000 Hz.
    - Added `analysisContext?: AnalysisConfig | null` parameter to `createDefaultComponent` to inherit `ac_frequency_hz` when placed during active AC mode.
    - Implemented reusable `areFrequenciesEqual(f1, f2)` comparison helper enforcing tolerance policy `abs(f1 - f2) <= max(1e-6, 1e-6 * max(abs(f1), abs(f2)))`.
  - `frontend/src/hooks/useCircuitEditor.ts`:
    - Passed `doc.analysis` into `createDefaultComponent` within `placeComponent`.
    - Updated `setAnalysisMode` to implement deterministic AC transition rules: preserve existing valid positive frequency, adopt first valid physical source frequency, or fallback to 1000 Hz, while clearing transient config and preserving physical parameters of conflicting sources.
    - Implemented `setCommonAcFrequency(frequency)`: atomically updates `analysis.ac_frequency_hz` and all AC sources in one history commit, with single undo/redo reversibility.
    - Refined `updateComponentParams`: synchronizes `ac_frequency_hz` when editing a sole AC source or when multiple sources converge to matching frequencies; preserves physical parameters and isolates individual edits without mutating other sources.
  - `frontend/src/utils/__tests__/circuitAdapter.test.ts`:
    - Added 10 dedicated unit tests covering empty circuit DC baseline, relative/absolute frequency tolerance matching, AC source frequency defaults, active AC mode frequency inheritance, and parameter display round-tripping.
  - `frontend/src/hooks/__tests__/useCircuitEditor.test.ts`:
    - Added 14 comprehensive unit test scenarios covering empty circuit DC baseline, AC source defaults, dynamic frequency inheritance on placement, mode transitions, physical conflict preservation, sole source synchronization, independent multi-source editing, and atomic common frequency undo/redo.
- **Verification Outcomes**:
  - `frontend/src/utils/__tests__/circuitAdapter.test.ts`: 10/10 tests passed (100%).
  - `frontend/src/hooks/__tests__/useCircuitEditor.test.ts`: 33/33 tests passed (100%).
  - Full frontend Vitest suite: 30 test files, 326/326 tests passed (100%).
  - Frontend typecheck: `npx tsc --noEmit` passed with 0 errors.
  - Production build: `npm run build` (`tsc --noEmit && vite build`) completed cleanly with 0 errors in 2.65s.
  - Backend regression: `pytest` passed 105/105 tests (1 warning, 0 regressions).

---

## 12. Phase 2 Implementation & Verification Record

- **Completed**: Phase 2 (Strict 1:1 Serialization Parity & Preflight Validation Gating)
- **Files Modified**:
  - `frontend/src/api/serialization.ts`:
    - Updated `buildSimulateRequestPayload` to determine effective analysis via `options.analysis ?? options.circuit.analysis`.
    - Enforced strict 1:1 parity between root `payload.analysis` and nested `payload.circuit.analysis`.
    - Eliminated synthetic fallback defaults during serialization; invalid/null frequencies are serialized faithfully without modification.
  - `frontend/src/hooks/useSimulation.ts`:
    - Updated local preflight errors (`ACTIVE_MANIPULATION`, `UNROUTABLE_CONNECTIONS`) to `statusCode: 0` to prevent misrepresentation as HTTP 422.
    - Added AC preflight validation checks before `/simulate`:
      - Validates `effectiveAnalysis.ac_frequency_hz` is positive and finite (`INVALID_AC_ANALYSIS_FREQUENCY`, `statusCode: 0`).
      - Validates every AC source has a positive finite frequency (`INVALID_AC_SOURCE_PARAMETER`, `statusCode: 0`).
      - Validates multi-frequency AC sources agree within tolerance via `areFrequenciesEqual` (`AC_FREQUENCY_MISMATCH`, `statusCode: 0`).
    - Preserved backend validation diagnostics and ensured non-blocking warnings proceed to simulation while blocking errors stop execution.
  - `frontend/src/api/__tests__/serializationAcFrequency.test.ts`:
    - Added 5 unit tests verifying root/nested parity, explicit override propagation, no synthetic frequency fallback, DC/transient clearing, and component parameter fidelity.
  - `frontend/src/hooks/__tests__/useSimulation.test.ts`:
    - Added 8 unit tests (tests 30–37) verifying AC preflight gating, zero/negative/NaN/Infinity rejection, invalid source frequency rejection, multi-frequency mismatch blocking, tolerance-boundary matching, backend warning preservation, backend error blocking, and DC/Transient regression preservation.
- **Verification Outcomes**:
  - `frontend/src/api/__tests__/serializationAcFrequency.test.ts`: 5/5 tests passed (100%).
  - `frontend/src/hooks/__tests__/useSimulation.test.ts`: 37/37 tests passed (100%).
  - Full frontend Vitest suite: 35 test files, 360/360 tests passed (100%).
  - Frontend typecheck: `npx tsc --noEmit` passed with 0 errors.
  - Production build: `npm run build` (`tsc --noEmit && vite build`) completed cleanly with 0 errors in 2.77s.
  - Backend regression: `pytest` passed 105/105 tests (1 warning, 0 regressions in 2.63s).

---

## 13. Phase 3 Implementation & Verification Record

- **Completed**: Phase 3 (AC Frequency Toolbar Input & User Configuration)
- **Files Created/Modified**:
  - `frontend/src/utils/frequencyFormatting.ts` (created):
    - Implemented `parseFrequencyString` and `parseFrequencyToHz` supporting numbers with optional SI prefixes (Hz, kHz, MHz, GHz) and standard formats (e.g. `1000`, `1 kHz`, `500Hz`, `2.5 MHz`, `1GHz`).
    - Validates strictly positive finite frequencies; rejects empty, negative, zero, non-numeric, and malformed strings.
    - Implemented non-blocking soft warning for extreme THz frequencies ($> 10^{12}\text{ Hz}$) without imposing arbitrary backend caps.
    - Implemented `formatFrequency` producing engineering notation across Hz, kHz, MHz, and GHz scales.
  - `frontend/src/components/layout/AcFrequencyInput.tsx` (created):
    - Inline frequency editor component with `f` prefix badge, formatted value display, and dynamic Tooltip.
    - Commits on Enter and blur; cancels on Escape reverting to current valid value.
    - Rejects invalid input with inline status-danger border and tooltip error message without calling `onChange`.
    - Disables during active simulation (`disabled={isSimulating}`).
  - `frontend/src/components/layout/TopToolbar.tsx`:
    - Renders `AcFrequencyInput` when `analysisMode === "AC"`; completely hidden in DC and Transient modes.
    - Wired `acFrequencyHz` and `onAcFrequencyChange` props.
  - `frontend/src/App.tsx`:
    - Wired `editor.circuit.analysis.ac_frequency_hz` to `acFrequencyHz` and `editor.setCommonAcFrequency` to `onAcFrequencyChange`.
  - `frontend/src/utils/__tests__/frequencyFormatting.test.ts` (created):
    - Added 16 unit tests covering parsing across all SI units, THz soft warning, non-positive rejection, malformed string rejection, and formatting across all ranges.
  - `frontend/src/components/layout/__tests__/TopToolbar.test.tsx`:
    - Added dedicated test suite (7 tests, total 23 tests) verifying AC-only visibility, formatted display, Enter/blur commit with SI prefixes, invalid input rejection without mutation, Escape cancellation, and disabled state during simulation.
- **Verification Outcomes**:
  - `frontend/src/utils/__tests__/frequencyFormatting.test.ts`: 16/16 tests passed (100%).
  - `frontend/src/components/layout/__tests__/TopToolbar.test.tsx`: 23/23 tests passed (100%).
  - Full frontend Vitest suite: 36 test files, 385/385 tests passed (100%).
  - Frontend typecheck: `npx tsc --noEmit` passed with 0 errors.
  - Production build: `npm run build` (`tsc --noEmit && vite build`) completed cleanly in 2.69s.
  - Backend regression: `pytest` passed 105/105 tests (1 warning, 0 regressions in 2.69s).
