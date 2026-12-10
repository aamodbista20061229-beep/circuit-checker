# Task: Intelligent Analysis Mode Detection and Simulation UX (14D)

## 1. Metadata
- **Task ID**: `14d-intelligent-analysis-mode-detection-and-simulation-ux`
- **Roadmap Phase**: Task 14 Follow-up (Simulation UX & Mode Classifier)
- **Specification Source**:
  - `docs/details/a WHAT IT WILL BE DOING.md` §3 (DC, AC, Transient simulation modes)
  - `docs/details/b Frontend Description.md` §4 (Analysis Mode Switcher & Execution Status)
  - `docs/details/c SYSTEM ARCHITECTURE.md` §11 (Stateless Simulation API)
  - `docs/details/d CORE ENGINE DESIGN.md` §5–§7 (DC, AC, and Transient analysis solvers)
- **Status**: Not started
- **Dependencies**: Tasks 01–14, Task 14C (completed)

---

## 2. Objective and Scope

Implement an intelligent, rule-based analysis mode classifier and interactive workflow in Circuit Builder.

Automatically detect whether a circuit requires DC or AC steady-state analysis, provide actionable user guidance when mixed DC/AC sources, multi-frequency sources, or passive circuits with initial conditions are detected, synthesize initial editable transient time-grid settings (`t_stop_s`, `t_step_s`), preserve explicit manual overrides across edits, ensure invalid circuit topologies prevent execution, and ensure the Results Dock truthfully displays the exact mode executed by the backend.

---

## 3. Existing Architecture and Verified Root Cause

### 3.1 Verified Root Cause
1. **Static UI Default**:
   - `App.tsx` initializes `analysisMode: "DC"`. The mode remains fixed to DC unless manually toggled by the user.
   - Users placing AC sources (e.g., sinusoidal voltage source) often execute DC analysis by mistake, where AC sources act merely as their DC offset (0 V short), leading to confusion or unexpected zero results.
2. **Silent Failure / Ambiguous Physics**:
   - Mixed DC and AC source circuits cannot be solved meaningfully in AC phasor analysis (phasor analysis suppresses DC bias) or in DC analysis (DC suppresses sinusoidal oscillations).
   - In single-frequency phasor analysis, multiple AC sources with different frequencies cause backend matrix assembly exceptions.
   - Passive-only circuits emit non-blocking `NO_INDEPENDENT_SOURCE` diagnostics, but the UI provides no educational explanation of available analysis options.
3. **Transient Time-Grid Gating**:
   - Switching to Transient mode requires positive finite `t_stop_s` and `t_step_s` (`t_step_s <= t_stop_s`). Recommending Transient without providing valid initial time-grid settings causes backend schema validation failures (HTTP 422).
4. **Optimistic UI Decoupling**:
   - Header badges and tab displays in some views have previously relied on client-side state rather than verifying the top-level `mode` returned in `SimulationResponse`.

---

## 4. Technical Design and Architecture

### 4.1 Recommendation Rules & Heuristics
A pure classifier module `detectRecommendedAnalysisMode(circuit: CircuitDocument)` inspects the components and topology:

```mermaid
flowchart TD
    Start[Inspect Circuit Document] --> Errors{Blocking Validation Errors?}
    Errors -->|Yes| Blocked[State: Blocked Topology<br/>Action: Display error banner<br/>Prevent mode dispatch]
    Errors -->|No| Sources{Independent Sources?}
    Sources -->|None (Passive Only)| ReactiveCheck{Reactive with V0 or I0?}
    ReactiveCheck -->|Yes| PassiveIC[State: Reactive Discharge<br/>Recommend: Transient<br/>Synthesize RC/RL Time Grid]
    ReactiveCheck -->|No| PassiveZero[State: Passive Zero-State<br/>Recommend: DC Steady-State]
    Sources -->|DC Only| DC[State: DC Sources Only<br/>Recommend: DC Steady-State]
    Sources -->|AC Only| UniformFreq{Uniform Frequency?}
    UniformFreq -->|Yes| AC[State: Single-Frequency AC<br/>Recommend: AC Phasor Analysis]
    UniformFreq -->|No| MultiFreqPrompt[State: Multiple AC Frequencies<br/>Action: Alert user that phasor is invalid<br/>Recommend: Transient Simulation]
    Sources -->|Mixed DC + AC| MixedPrompt[State: Mixed DC and AC Sources<br/>Action: Alert user of superposition limits<br/>Recommend: Transient Simulation]
```

1. **Topology & Validation Error Guard**:
   - If the circuit contains blocking validation errors (`is_valid === false`, e.g. shorted voltage source, empty circuit), the classifier reports `status: "invalid"` and halts simulation recommendation. Non-blocking warnings (such as `MISSING_GROUND` or `OPEN_TERMINAL`) do not block simulation or mode classification.
2. **DC sources only** (`dc_voltage_source`, `dc_current_source`):
   - Inferred Mode: `"dc"`
   - Reason: "Circuit contains DC sources only. DC steady-state analysis computes operating voltages and branch currents."
3. **AC sources only with uniform frequency** (`ac_voltage_source`, `ac_current_source`):
   - Inferred Mode: `"ac"`
   - Frequency: Common source frequency $f$.
   - Reason: "Circuit contains AC sources operating at uniform frequency (${f} Hz). AC steady-state analysis computes complex phasors and power."
4. **Mixed DC and AC sources**:
   - State: Ambiguous / Mixed.
   - Action: Do **not** silently change the mode. Surface a clear, dismissible decision banner:
     > *"Circuit contains both DC and AC sources. AC phasor analysis suppresses DC offsets, while DC analysis ignores sinusoidal frequency response. Run Transient Analysis to observe full time-domain behavior?"*
   - Actions: `[Switch to Transient]` or `[Keep Current Selection]`.
5. **Multiple AC sources with conflicting frequencies**:
   - State: Incompatible with Phasor MNA.
   - Action: Surface an actionable alert:
     > *"AC sources operate at different frequencies (${f1} Hz, ${f2} Hz). Single-frequency phasor analysis cannot solve multiple frequencies simultaneously. Run Transient Analysis to simulate all frequencies?"*
   - Actions: `[Switch to Transient]` or `[Dismiss]`.
6. **Passive-only circuits** (no independent sources):
   - If at least one capacitor has `initial_voltage !== 0` or an inductor has `initial_current !== 0`:
     - Recommend: `"transient"`
     - Reason: "Passive circuit with initial energy storage. Transient analysis computes natural exponential discharge/charge."
   - If all initial conditions are zero:
     - Recommend: `"dc"`
     - Reason: "Passive circuit with zero initial energy. Operating point yields zero-state response across all nodes."

### 4.2 Transient Time-Grid Synthesis Heuristics
When the user switches to Transient mode (or accepts an Auto recommendation to Transient), valid initial time-grid settings must be populated in `circuit.analysis.transient` while remaining fully visible and editable:

1. **Single AC Frequency ($f$)**:
   - Initial heuristic: $t_{\text{stop}} = \frac{5}{f}$ (5 complete cycles), $t_{\text{step}} = \frac{1}{100 \times f}$ (100 sample points per cycle, yielding 500 steps total).
2. **Multiple AC Frequencies ($\{f_1, \dots, f_k\}$)**:
   - Let $f_{\text{min}} = \min(f_i)$ and $f_{\text{max}} = \max(f_i)$.
   - Use $f_{\text{min}}$ to determine observation window: $t_{\text{stop}} = \frac{5}{f_{\text{min}}}$ (ensures at least 5 cycles of the slowest wave).
   - Use $f_{\text{max}}$ to determine time resolution: $t_{\text{step}} = \frac{1}{100 \times f_{\text{max}}}$ (prevents aliasing of the fastest wave).
   - Cap maximum synthesized steps to $\le 10,000$ to stay well within backend `DEFAULT_MAX_STEPS = 100,000`.
3. **DC-Only or Passive Reactive Circuits**:
   - Inspect components for equivalent time constants $\tau = RC$ or $\tau = L/R$:
     - If reasonable $R$ and $C$ exist, estimate $\tau = R_{\text{approx}} \times C$. Set $t_{\text{stop}} = 5\tau$, $t_{\text{step}} = \tau / 50$.
     - If time constants cannot be cleanly resolved, use conservative base heuristic $t_{\text{stop}} = 0.01\,\text{s}$, $t_{\text{step}} = 10^{-4}\,\text{s}$ (100 steps).
4. **User Transparency**:
   - The synthesized time-grid is explicitly populated into `circuit.analysis.transient = { t_stop_s, t_step_s }` and displayed in the toolbar/properties, where the user can inspect and modify it at any time.

### 4.3 Manual Override & State Persistence
- Dropdown options: `["Auto", "DC", "AC", "Transient"]`.
- When set to `"Auto"`, the selector displays the inferred mode badge, e.g.:
  - `Auto: DC`
  - `Auto: AC (1 kHz)`
  - `Auto: Mixed (Action Required)`
- If the user explicitly selects `"DC"`, `"AC"`, or `"Transient"`, the system enters **Manual Override** mode.
- Manual override persists across component additions, parameter edits, and deletions. A visual pill indicates `Manual: [Mode]` with a `[Reset to Auto]` action.

### 4.4 Results Dock Truthful Mode Synchronization
- `backend/app/schemas/api.py` and `app/api/simulation.py` return `mode: AnalysisMode` in every `SimulationResponse`.
- The Results Dock (`ResultsDock.tsx`) binds its active tabs and status indicators strictly to `latestResult.mode` (or `snapshot.mode`), ensuring that the UI reflects the actual mathematical solver executed, regardless of client state.

---

## 5. Implementation Phases

### Phase 1: Pure Analysis Classifier Module
- Create `frontend/src/utils/analysisClassifier.ts`:
  - Pure function `detectRecommendedAnalysisMode(circuit: CircuitDocument)`.
  - Heuristic time-grid generator `synthesizeTransientTimeGrid(circuit: CircuitDocument)`.
  - Comprehensive unit test suite covering DC-only, single-frequency AC, mixed DC+AC, multi-frequency AC, passive zero-state, passive with $V_0/I_0$, and blocking validation error suppression.

### Phase 2: Mode Selector & Decision Dialogue UI
- Extend `AnalysisModeDropdown.tsx` and `TopToolbar.tsx`:
  - Add `"Auto"` mode option (set as initial default).
  - Render dynamic detection badges (`Auto: DC`, `Auto: AC 1kHz`).
  - Render non-modal decision callouts for mixed-source and multi-frequency conditions.
  - Implement manual override state and `[Reset to Auto]` action in `useCircuitEditor.ts`.

### Phase 3: Simulation Dispatch & Results Synchronization
- Update `useSimulation.ts`:
  - When active mode is `"auto"`, resolve the effective analysis configuration via `detectRecommendedAnalysisMode` before building the request payload.
  - If effective mode is Transient, ensure valid time-grid settings exist.
  - Assert in `ResultsDock.tsx` that tab selection and dock header display the executed mode from `result.mode`.

---

## 6. Expected Files and Responsibilities

- **Create**: `frontend/src/utils/analysisClassifier.ts`
  - Rule-based circuit classifier and initial time-grid synthesis.
- **Create**: `frontend/src/utils/__tests__/analysisClassifier.test.ts`
  - Focused unit tests for all circuit topology classifications.
- **Modify**: `frontend/src/components/layout/AnalysisModeDropdown.tsx`
  - Support `"Auto"` mode, dynamic badges, and override indicators.
- **Modify**: `frontend/src/components/layout/TopToolbar.tsx`
  - Host mixed-source decision alerts and frequency inspection.
- **Modify**: `frontend/src/hooks/useCircuitEditor.ts`
  - Manage `selectedAnalysisMode: "auto" | "dc" | "ac" | "transient"` and override state.
- **Modify**: `frontend/src/hooks/useSimulation.ts`
  - Resolve effective analysis configuration during preflight.
- **Modify**: `frontend/src/components/results/ResultsDock.tsx`
  - Bind active tab selection to `result.mode`.
- **Do not touch**: `docs/details/`, backend solvers, or unrelated canvas files.

---

## 7. Automated Test Strategy

1. **Classifier Unit Tests**:
   - Single resistor + DC voltage source $\to$ `dc`.
   - Single resistor + AC voltage source ($1000\text{ Hz}$) $\to$ `ac`, frequency $1000$.
   - DC source + AC source $\to$ `mixed`, recommendation `transient`.
   - Two AC sources ($60\text{ Hz}$ and $1000\text{ Hz}$) $\to$ `multi_frequency_ac`, recommendation `transient` with $t_{\text{stop}} = 5/60$ and $t_{\text{step}} = 1/(100 \times 1000)$.
   - Pure resistor divider (no sources) $\to$ `passive`, recommendation `dc`.
   - Capacitor with `initial_voltage: 5` and no sources $\to$ `passive_with_ic`, recommendation `transient`.
   - Circuit with invalid topology (e.g. shorted voltage source) $\to$ `invalid`, blocks recommendation.
2. **Dropdown & Override Tests**:
   - Selecting "Auto" displays computed badge.
   - Selecting explicit "DC" preserves "DC" when an AC source is placed.
   - Clicking "Reset to Auto" returns to auto-classification.
3. **Results Dock Integration Test**:
   - Verify that when auto-mode dispatches an AC simulation, Results Dock expands to AC Phasors tab based on `response.mode === "ac"`.

---

## 8. Regression Risks and Limitations

- **Risk**: Time-grid synthesis creating too many integration steps.
  - *Mitigation*: Hard-cap synthesized steps at 10,000 in frontend generator, and validate `t_step_s <= t_stop_s`.
- **Risk**: User confusion if mode changes unexpectedly while wiring.
  - *Mitigation*: Auto mode displays clear badges and never silently switches out of user-selected manual overrides. Mixed-source decisions require explicit user click.

---

## 9. Phase-by-Phase Acceptance Criteria

- [ ] **Phase 1**: `analysisClassifier.ts` classifies DC, AC, mixed, multi-frequency, and passive circuits with 100% test coverage; generates valid time-grid heuristics for Transient mode.
- [ ] **Phase 2**: Toolbar dropdown supports "Auto" mode with dynamic badge; manual override persists across edits with reset capability; mixed/multi-freq circuits show actionable decision prompt.
- [ ] **Phase 3**: Simulation dispatches with classified effective mode; Results Dock reliably presents executed mode from backend `SimulationResponse.mode`.
- [ ] **Phase 4**: Full Vitest and TypeScript build checks pass cleanly with zero regressions.
