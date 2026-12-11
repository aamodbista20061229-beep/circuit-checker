/**
 * Pure Analysis Classifier & Transient Grid Synthesizer for Circuit Checker (Task 14D).
 *
 * Provides deterministic mode classification, RC/RL small-signal qualification under
 * independent source deactivation, integer-ratio transient grid synthesis, and
 * orthogonal 2D sampling resolution diagnostics.
 */

import {
  CircuitDocument,
  CircuitComponent,
  ResistorComponent,
  CapacitorComponent,
  InductorComponent,
  EndpointRef,
} from "../types/circuit";
import { areFrequenciesEqual } from "./circuitAdapter";

export type DetectedAnalysisMode =
  | "dc"
  | "ac"
  | "mixed"
  | "multi_freq_ac"
  | "passive_ic"
  | "passive_zero";

export type RecommendedSolverMode = "dc" | "ac" | "transient";

export type FastWaveStatus = "adequate" | "reduced" | "severe";
export type SlowWaveStatus = "adequate" | "shortened" | "truncated";
export type DiagnosticStatusLevel = "normal" | "warning" | "caution";

export interface SamplingResolutionDiagnostics {
  kFast: number | null;
  mSlow: number | null;
  fastWaveStatus: FastWaveStatus | null;
  slowWaveStatus: SlowWaveStatus | null;
  statusLevel: DiagnosticStatusLevel;
  badgeTitle: string;
  message: string;
}

export interface TransientGridRecommendation {
  t_stop_s: number;
  t_step_s: number;
  stepCount: number;
  isQualifiedRcRl: boolean;
  timeConstant: number | null;
  tauType: "RC" | "RL" | null;
  qualificationReason: string;
  samplingDiagnostics: SamplingResolutionDiagnostics;
  isBaselineFallback: boolean;
}

export interface ClassificationResult {
  detectedMode: DetectedAnalysisMode;
  recommendedMode: RecommendedSolverMode;
  reason: string;
  limitations: string[];
  sourceFrequenciesHz: number[];
  commonFrequencyHz: number | null;
  transientGrid: TransientGridRecommendation;
}

// Canonical grid limits
export const T_STOP_MIN_S = 1.0e-9; // 1 ns floor
export const T_STOP_MAX_S = 100.0; // 100 s ceiling
export const T_STEP_MIN_S = 1.0e-12; // 1 ps floor
export const MIN_STEP_COUNT = 50;
export const MAX_STEP_COUNT = 10_000;

// Baseline fallback grid (10 ms duration, 100 µs step, 100 steps)
export const BASELINE_T_STOP_S = 0.01;
export const BASELINE_T_STEP_S = 0.0001;
export const BASELINE_STEP_COUNT = 100;

/**
 * Validates integer-ratio constraint matching backend transient solver:
 * math.isclose(t_stop / t_step, round(t_stop / t_step), rel_tol=1e-12, abs_tol=1e-12)
 */
export function isIntegerStepRatio(t_stop_s: number, t_step_s: number): boolean {
  if (
    !Number.isFinite(t_stop_s) ||
    !Number.isFinite(t_step_s) ||
    t_stop_s <= 0 ||
    t_step_s <= 0 ||
    t_step_s > t_stop_s
  ) {
    return false;
  }
  const ratio = t_stop_s / t_step_s;
  const numSteps = Math.round(ratio);
  if (numSteps < 1) return false;
  const diff = Math.abs(ratio - numSteps);
  const tol = Math.max(1e-12 * Math.max(Math.abs(ratio), Math.abs(numSteps)), 1e-12);
  return diff <= tol;
}

/**
 * Computes orthogonal 2D sampling resolution diagnostics for fast-wave sampling (K)
 * and slow-wave observation (M_slow) across the 9-state classification matrix.
 */
export function computeSamplingResolutionDiagnostics(
  t_stop_s: number,
  t_step_s: number,
  f_min: number,
  f_max: number
): SamplingResolutionDiagnostics {
  if (
    !Number.isFinite(t_stop_s) ||
    !Number.isFinite(t_step_s) ||
    !Number.isFinite(f_min) ||
    !Number.isFinite(f_max) ||
    t_stop_s <= 0 ||
    t_step_s <= 0 ||
    f_min <= 0 ||
    f_max <= 0
  ) {
    return {
      kFast: null,
      mSlow: null,
      fastWaveStatus: null,
      slowWaveStatus: null,
      statusLevel: "normal",
      badgeTitle: "Standard Grid",
      message: "Time grid configured without active AC frequency metrics.",
    };
  }

  // General sampling resolution: K = 1 / (f_max * t_step)
  const kFast = 1.0 / (f_max * t_step_s);
  // General slow-wave observation cycles: M_slow = t_stop * f_min
  const mSlow = t_stop_s * f_min;

  let fastWaveStatus: FastWaveStatus;
  if (kFast >= 25) {
    fastWaveStatus = "adequate";
  } else if (kFast >= 10) {
    fastWaveStatus = "reduced";
  } else {
    fastWaveStatus = "severe";
  }

  let slowWaveStatus: SlowWaveStatus;
  if (mSlow >= 5) {
    slowWaveStatus = "adequate";
  } else if (mSlow >= 1) {
    slowWaveStatus = "shortened";
  } else {
    slowWaveStatus = "truncated";
  }

  // 9-state mapping
  if (fastWaveStatus === "adequate" && slowWaveStatus === "adequate") {
    return {
      kFast,
      mSlow,
      fastWaveStatus,
      slowWaveStatus,
      statusLevel: "normal",
      badgeTitle: "Balanced Sampling",
      message: `Grid provides balanced fidelity: ${kFast.toFixed(1)} samples/cycle for ${f_max} Hz and ${mSlow.toFixed(1)} full cycles for ${f_min} Hz.`,
    };
  }

  if (fastWaveStatus === "adequate" && slowWaveStatus === "shortened") {
    return {
      kFast,
      mSlow,
      fastWaveStatus,
      slowWaveStatus,
      statusLevel: "warning",
      badgeTitle: "Shortened Observation",
      message: `Fast wave (${f_max} Hz) is well-sampled (${kFast.toFixed(1)} pts/cycle), but total duration captures only ${mSlow.toFixed(1)} cycles of the slow wave (${f_min} Hz). Increase stop time if full steady-state envelope is required.`,
    };
  }

  if (fastWaveStatus === "adequate" && slowWaveStatus === "truncated") {
    return {
      kFast,
      mSlow,
      fastWaveStatus,
      slowWaveStatus,
      statusLevel: "warning",
      badgeTitle: "Truncated Slow Wave",
      message: `Fast wave (${f_max} Hz) is well-sampled (${kFast.toFixed(1)} pts/cycle), but stop time captures only ${mSlow.toFixed(2)} cycles of the slow wave (${f_min} Hz). Increase stop time to observe complete low-frequency cycles.`,
    };
  }

  if (fastWaveStatus === "reduced" && slowWaveStatus === "adequate") {
    return {
      kFast,
      mSlow,
      fastWaveStatus,
      slowWaveStatus,
      statusLevel: "warning",
      badgeTitle: "Reduced Sampling Resolution",
      message: `Slow wave (${f_min} Hz) is fully observed (${mSlow.toFixed(1)} cycles), but fast wave (${f_max} Hz) has reduced resolution (${kFast.toFixed(1)} pts/cycle). Waveforms may appear segmented.`,
    };
  }

  if (fastWaveStatus === "reduced" && slowWaveStatus === "shortened") {
    return {
      kFast,
      mSlow,
      fastWaveStatus,
      slowWaveStatus,
      statusLevel: "warning",
      badgeTitle: "Reduced Resolution & Shortened Window",
      message: `Simultaneous constraint trade-off: fast wave (${f_max} Hz) has reduced resolution (${kFast.toFixed(1)} pts/cycle) and slow wave (${f_min} Hz) captures only ${mSlow.toFixed(1)} cycles.`,
    };
  }

  if (fastWaveStatus === "reduced" && slowWaveStatus === "truncated") {
    return {
      kFast,
      mSlow,
      fastWaveStatus,
      slowWaveStatus,
      statusLevel: "warning",
      badgeTitle: "Reduced Resolution & Truncated Window",
      message: `Fast wave has reduced resolution (${kFast.toFixed(1)} pts/cycle) and slow wave is truncated (${mSlow.toFixed(2)} cycles). Consider narrowing the source frequency spread or adjusting transient step limits.`,
    };
  }

  if (fastWaveStatus === "severe" && slowWaveStatus === "adequate") {
    return {
      kFast,
      mSlow,
      fastWaveStatus,
      slowWaveStatus,
      statusLevel: "caution",
      badgeTitle: "Fast-Wave Aliasing Risk",
      message: `Severe aliasing risk: fast wave (${f_max} Hz) has only ${kFast.toFixed(1)} samples/cycle. Numerical attenuation and distortion will occur. Decrease timestep to restore fidelity.`,
    };
  }

  if (fastWaveStatus === "severe" && slowWaveStatus === "shortened") {
    return {
      kFast,
      mSlow,
      fastWaveStatus,
      slowWaveStatus,
      statusLevel: "caution",
      badgeTitle: "Severe Aliasing & Shortened Window",
      message: `Severe aliasing risk for ${f_max} Hz (${kFast.toFixed(1)} samples/cycle) and shortened window for ${f_min} Hz (${mSlow.toFixed(1)} cycles). Grid cannot accurately resolve this wide frequency spread within step bounds.`,
    };
  }

  // severe && truncated
  return {
    kFast,
    mSlow,
    fastWaveStatus,
    slowWaveStatus,
    statusLevel: "caution",
    badgeTitle: "Critical Resolution Mismatch",
    message: `Critical sampling failure: fast wave (${f_max} Hz) suffers severe aliasing (${kFast.toFixed(1)} pts/cycle) while slow wave (${f_min} Hz) is truncated (${mSlow.toFixed(2)} cycles). Adjust frequency span or manually configure grid.`,
  };
}

/** Disjoint-Set Union for small-signal topology traversal */
class DisjointSet {
  private parent = new Map<string, string>();

  find(id: string): string {
    let root = id;
    while (this.parent.has(root)) {
      root = this.parent.get(root)!;
    }
    let curr = id;
    while (curr !== root && this.parent.has(curr)) {
      const next = this.parent.get(curr)!;
      this.parent.set(curr, root);
      curr = next;
    }
    return root;
  }

  union(a: string, b: string): void {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA !== rootB) {
      this.parent.set(rootA, rootB);
    }
  }
}

function endpointKey(endpoint: EndpointRef): string {
  if (endpoint.kind === "terminal") {
    return `T:${endpoint.component_id}:${endpoint.terminal_id}`;
  }
  return `J:${endpoint.junction_id}`;
}

function termKey(component_id: string, terminal_id: string): string {
  return `T:${component_id}:${terminal_id}`;
}

export interface RcRlQualification {
  isQualified: boolean;
  timeConstant: number | null;
  tauType: "RC" | "RL" | null;
  reason: string;
}

/**
 * Strict RC/RL electrical qualification under independent source deactivation.
 *
 * Rules:
 * 1. Exactly one reactive element (C or L) with valid positive value.
 * 2. Exactly one resistor R with valid positive resistance.
 * 3. No AC sources.
 * 4. Independent DC voltage sources replaced by ideal short circuits.
 * 5. Independent DC current sources replaced by open circuits (branches omitted).
 * 6. Global ground nodes merged.
 * 7. In deactivated graph G_0, the reactive element terminals (t_X1, t_X2) must connect
 *    to the resistor terminals (t_R1, t_R2) forming a single closed conductive loop.
 * 8. Port (t_X1, t_X2) must not be shorted together.
 * 9. Port (t_R1, t_R2) must not be shorted together.
 * 10. If not unambiguously qualified, returns isQualified = false.
 */
export function qualifyRcRlCircuit(circuit: CircuitDocument): RcRlQualification {
  const resistors: ResistorComponent[] = [];
  const capacitors: CapacitorComponent[] = [];
  const inductors: InductorComponent[] = [];
  const dcVoltageSources: CircuitComponent[] = [];
  const groundTerminals: string[] = [];

  for (const comp of circuit.components) {
    if (comp.type === "resistor") {
      resistors.push(comp);
    } else if (comp.type === "capacitor") {
      capacitors.push(comp);
    } else if (comp.type === "inductor") {
      inductors.push(comp);
    } else if (comp.type === "dc_voltage_source") {
      dcVoltageSources.push(comp);
    } else if (comp.type === "ac_voltage_source" || comp.type === "ac_current_source") {
      return {
        isQualified: false,
        timeConstant: null,
        tauType: null,
        reason: "Circuit contains AC sources; transient time grid must be frequency-derived.",
      };
    } else if (comp.type === "ground") {
      if (comp.terminals[0]) {
        groundTerminals.push(termKey(comp.id, comp.terminals[0].id));
      }
    }
  }

  const reactiveCount = capacitors.length + inductors.length;
  if (resistors.length !== 1 || reactiveCount !== 1) {
    return {
      isQualified: false,
      timeConstant: null,
      tauType: null,
      reason: `Circuit has ${resistors.length} resistor(s) and ${reactiveCount} reactive element(s). Single-time-constant qualification requires exactly 1 resistor and 1 reactive element.`,
    };
  }

  const resistor = resistors[0];
  const R = resistor.parameters.resistance;
  if (!Number.isFinite(R) || R <= 0) {
    return {
      isQualified: false,
      timeConstant: null,
      tauType: null,
      reason: "Resistor value must be positive and finite.",
    };
  }

  const reactiveComp = capacitors.length === 1 ? capacitors[0] : inductors[0];
  const tauType = capacitors.length === 1 ? "RC" : "RL";
  const reactiveVal =
    tauType === "RC"
      ? (reactiveComp as CapacitorComponent).parameters.capacitance
      : (reactiveComp as InductorComponent).parameters.inductance;

  if (!Number.isFinite(reactiveVal) || reactiveVal <= 0) {
    return {
      isQualified: false,
      timeConstant: null,
      tauType: null,
      reason: `${tauType === "RC" ? "Capacitance" : "Inductance"} must be positive and finite.`,
    };
  }

  if (reactiveComp.terminals.length < 2 || resistor.terminals.length < 2) {
    return {
      isQualified: false,
      timeConstant: null,
      tauType: null,
      reason: "Components must have at least 2 terminals.",
    };
  }

  // Construct small-signal deactivated graph G_0
  const dsu = new DisjointSet();

  // Wires connect endpoints
  for (const conn of circuit.connections) {
    dsu.union(endpointKey(conn.source), endpointKey(conn.target));
  }

  // Independent DC voltage sources become ideal shorts (terminals merged)
  for (const src of dcVoltageSources) {
    if (src.terminals.length >= 2) {
      dsu.union(termKey(src.id, src.terminals[0].id), termKey(src.id, src.terminals[1].id));
    }
  }

  // Global Ground EDA reference: all ground symbols connect to reference node
  if (groundTerminals.length > 1) {
    for (let i = 1; i < groundTerminals.length; i++) {
      dsu.union(groundTerminals[0], groundTerminals[i]);
    }
  }

  const tX1 = termKey(reactiveComp.id, reactiveComp.terminals[0].id);
  const tX2 = termKey(reactiveComp.id, reactiveComp.terminals[1].id);
  const tR1 = termKey(resistor.id, resistor.terminals[0].id);
  const tR2 = termKey(resistor.id, resistor.terminals[1].id);

  const nX1 = dsu.find(tX1);
  const nX2 = dsu.find(tX2);
  const nR1 = dsu.find(tR1);
  const nR2 = dsu.find(tR2);

  // Check degenerate short across reactive element
  if (nX1 === nX2) {
    return {
      isQualified: false,
      timeConstant: null,
      tauType: null,
      reason: "Reactive element terminals are shorted together in the deactivated network.",
    };
  }

  // Check degenerate short across resistor
  if (nR1 === nR2) {
    return {
      isQualified: false,
      timeConstant: null,
      tauType: null,
      reason: "Resistor terminals are shorted together in the deactivated network.",
    };
  }

  // Verify that R connects directly across X
  const isDirectMatch = nR1 === nX1 && nR2 === nX2;
  const isReversedMatch = nR1 === nX2 && nR2 === nX1;

  if (!isDirectMatch && !isReversedMatch) {
    return {
      isQualified: false,
      timeConstant: null,
      tauType: null,
      reason: "Resistor is not connected across the reactive element terminals in the deactivated network.",
    };
  }

  // Calculate physical time constant
  const timeConstant = tauType === "RC" ? R * reactiveVal : reactiveVal / R;
  if (!Number.isFinite(timeConstant) || timeConstant <= 0) {
    return {
      isQualified: false,
      timeConstant: null,
      tauType: null,
      reason: "Calculated time constant is non-positive or non-finite.",
    };
  }

  return {
    isQualified: true,
    timeConstant,
    tauType,
    reason: `Qualified single-time-constant ${tauType} network (tau = ${timeConstant >= 0.001 ? timeConstant.toFixed(4) + " s" : (timeConstant * 1000).toFixed(4) + " ms"}).`,
  };
}

/**
 * Synthesizes editable initial transient time-grid settings (t_stop_s, t_step_s).
 */
export function synthesizeTransientTimeGrid(circuit: CircuitDocument): TransientGridRecommendation {
  // Extract all active AC frequencies and switch events
  const acFreqs: number[] = [];
  const eventTimes: number[] = [];
  for (const comp of circuit.components) {
    if (comp.type === "ac_voltage_source" || comp.type === "ac_current_source") {
      const f = comp.parameters.frequency;
      if (Number.isFinite(f) && f > 0) {
        acFreqs.push(f);
      }
    } else if (comp.type === "switch" && comp.parameters.events) {
      for (const ev of comp.parameters.events) {
        if (typeof ev.time_s === "number" && Number.isFinite(ev.time_s) && ev.time_s > 0) {
          eventTimes.push(ev.time_s);
        }
      }
    }
  }

  // Case A: Circuit contains AC sources
  if (acFreqs.length > 0) {
    const fMin = Math.min(...acFreqs);
    const fMax = Math.max(...acFreqs);

    // 1. Raw requested observation duration (5 full cycles of slowest wave, or at least beyond the latest switch event)
    let tStopRaw = 5.0 / fMin;
    if (eventTimes.length > 0) {
      const maxEventTime = Math.max(...eventTimes);
      // Ensure we observe at least 2 full cycles after the latest event, or at least 1.5x maxEventTime
      tStopRaw = Math.max(tStopRaw, maxEventTime + 2.0 / fMin, maxEventTime * 1.5);
    }

    // 2. Clamped observation window
    const tStopClamped = Math.max(T_STOP_MIN_S, Math.min(tStopRaw, T_STOP_MAX_S));

    // 3. Integer step count targeting 100 samples per fast-frequency cycle
    const nIdeal = Math.round(tStopClamped * 100.0 * fMax);
    let stepCount = Math.max(MIN_STEP_COUNT, Math.min(nIdeal, MAX_STEP_COUNT));

    // 4. Timestep calculation and minimum-step safeguard
    let tStep = tStopClamped / stepCount;
    if (tStep < T_STEP_MIN_S) {
      stepCount = Math.max(1, Math.min(MAX_STEP_COUNT, Math.floor(tStopClamped / T_STEP_MIN_S)));
      tStep = tStopClamped / stepCount;
    }

    // 5. Verify backend integer ratio tolerance
    if (!isIntegerStepRatio(tStopClamped, tStep)) {
      // Safe fallback if floating-point discrepancy occurs
      return createBaselineTransientGrid(
        "Floating point ratio tolerance fallback: reverted to editable baseline grid."
      );
    }

    // 6. Diagnostics on actual achieved grid
    const samplingDiagnostics = computeSamplingResolutionDiagnostics(
      tStopClamped,
      tStep,
      fMin,
      fMax
    );

    return {
      t_stop_s: tStopClamped,
      t_step_s: tStep,
      stepCount,
      isQualifiedRcRl: false,
      timeConstant: null,
      tauType: null,
      qualificationReason: `Synthesized from AC frequencies (f_min=${fMin} Hz, f_max=${fMax} Hz)${
        eventTimes.length > 0 ? " and timed switch events" : ""
      }.`,
      samplingDiagnostics,
      isBaselineFallback: false,
    };
  }

  // Case B: Passive or DC circuit with potential single-time-constant RC/RL qualification
  const rcRl = qualifyRcRlCircuit(circuit);
  if (rcRl.isQualified && rcRl.timeConstant !== null) {
    const tau = rcRl.timeConstant;
    let tStopRaw = 5.0 * tau;
    if (eventTimes.length > 0) {
      const maxEventTime = Math.max(...eventTimes);
      tStopRaw = Math.max(tStopRaw, maxEventTime + 5.0 * tau, maxEventTime * 1.5);
    }
    const tStopClamped = Math.max(T_STOP_MIN_S, Math.min(tStopRaw, T_STOP_MAX_S));

    // Target 500 steps across observation window (step = tau / 100)
    let stepCount = Math.max(MIN_STEP_COUNT, Math.min(500, MAX_STEP_COUNT));
    let tStep = tStopClamped / stepCount;
    if (tStep < T_STEP_MIN_S) {
      stepCount = Math.max(1, Math.min(MAX_STEP_COUNT, Math.floor(tStopClamped / T_STEP_MIN_S)));
      tStep = tStopClamped / stepCount;
    }

    if (!isIntegerStepRatio(tStopClamped, tStep)) {
      return createBaselineTransientGrid(
        "Floating point ratio tolerance fallback: reverted to editable baseline grid."
      );
    }

    return {
      t_stop_s: tStopClamped,
      t_step_s: tStep,
      stepCount,
      isQualifiedRcRl: true,
      timeConstant: tau,
      tauType: rcRl.tauType,
      qualificationReason: rcRl.reason,
      samplingDiagnostics: {
        kFast: null,
        mSlow: null,
        fastWaveStatus: null,
        slowWaveStatus: null,
        statusLevel: "normal",
        badgeTitle: "Qualified Time Constant",
        message: `Time grid configured for single-time-constant exponential response (5 tau = ${(tStopClamped * 1000).toFixed(2)} ms).`,
      },
      isBaselineFallback: false,
    };
  }

  // Case C: Circuit with timed switch events but without AC or qualified RC/RL (e.g. DC source + switch + resistor)
  if (eventTimes.length > 0) {
    const maxEventTime = Math.max(...eventTimes);
    // Observe at least 2x the event time, or maxEventTime + 10ms
    const tStopRaw = Math.max(maxEventTime * 2.0, maxEventTime + 0.01, BASELINE_T_STOP_S);
    const tStopClamped = Math.max(T_STOP_MIN_S, Math.min(tStopRaw, T_STOP_MAX_S));
    let stepCount = Math.max(MIN_STEP_COUNT, Math.min(500, MAX_STEP_COUNT));
    let tStep = tStopClamped / stepCount;
    if (tStep < T_STEP_MIN_S) {
      stepCount = Math.max(1, Math.min(MAX_STEP_COUNT, Math.floor(tStopClamped / T_STEP_MIN_S)));
      tStep = tStopClamped / stepCount;
    }

    if (isIntegerStepRatio(tStopClamped, tStep)) {
      return {
        t_stop_s: tStopClamped,
        t_step_s: tStep,
        stepCount,
        isQualifiedRcRl: false,
        timeConstant: null,
        tauType: null,
        qualificationReason: `Synthesized for timed switch events (max event t = ${(maxEventTime * 1000).toFixed(2)} ms).`,
        samplingDiagnostics: {
          kFast: null,
          mSlow: null,
          fastWaveStatus: null,
          slowWaveStatus: null,
          statusLevel: "normal",
          badgeTitle: "Switch Event Grid",
          message: `Time grid configured to observe switch transitions (t_stop = ${(tStopClamped * 1000).toFixed(2)} ms).`,
        },
        isBaselineFallback: false,
      };
    }
  }

  // Case D: Unqualified or generic baseline fallback
  return createBaselineTransientGrid(rcRl.reason);
}

function createBaselineTransientGrid(reason: string): TransientGridRecommendation {
  return {
    t_stop_s: BASELINE_T_STOP_S,
    t_step_s: BASELINE_T_STEP_S,
    stepCount: BASELINE_STEP_COUNT,
    isQualifiedRcRl: false,
    timeConstant: null,
    tauType: null,
    qualificationReason: reason,
    samplingDiagnostics: {
      kFast: null,
      mSlow: null,
      fastWaveStatus: null,
      slowWaveStatus: null,
      statusLevel: "normal",
      badgeTitle: "Editable Baseline Grid",
      message: "Standard baseline grid (10 ms duration, 100 µs timestep, 100 steps). Fully editable.",
    },
    isBaselineFallback: true,
  };
}

/**
 * Pure classifier function inspecting CircuitDocument to determine detected physical classification,
 * recommended solver mode, source frequency characteristics, and transient time grid.
 */
export function detectRecommendedAnalysisMode(circuit: CircuitDocument): ClassificationResult {
  const dcSources: CircuitComponent[] = [];
  const acSources: CircuitComponent[] = [];
  const sourceFrequenciesHz: number[] = [];
  const limitations: string[] = [];
  let hasSwitchEvents = false;

  for (const comp of circuit.components) {
    if (comp.type === "dc_voltage_source" || comp.type === "dc_current_source") {
      dcSources.push(comp);
    } else if (comp.type === "ac_voltage_source" || comp.type === "ac_current_source") {
      acSources.push(comp);
      const f = comp.parameters.frequency;
      if (typeof f === "number" && Number.isFinite(f) && f > 0) {
        sourceFrequenciesHz.push(f);
      } else {
        limitations.push(`Source ${comp.designator || comp.id} has invalid or non-positive frequency.`);
      }
    } else if (comp.type === "switch" && comp.parameters.events && comp.parameters.events.length > 0) {
      hasSwitchEvents = true;
    }
  }

  const hasDc = dcSources.length > 0;
  const hasAc = acSources.length > 0;
  const transientGrid = synthesizeTransientTimeGrid(circuit);

  // 0. Switching events in circuit require transient analysis
  if (hasSwitchEvents) {
    return {
      detectedMode: "mixed",
      recommendedMode: "transient",
      reason:
        "Circuit contains scheduled switching events. Transient analysis simulates dynamic topology changes and circuit response across time.",
      limitations,
      sourceFrequenciesHz,
      commonFrequencyHz: null,
      transientGrid,
    };
  }

  // 1. Mixed DC and AC Sources
  if (hasDc && hasAc) {
    return {
      detectedMode: "mixed",
      recommendedMode: "transient",
      reason:
        "Circuit contains both DC and AC sources. AC phasor analysis suppresses DC bias, while DC analysis ignores sinusoidal waveforms. Transient analysis simulates full time-domain response.",
      limitations,
      sourceFrequenciesHz,
      commonFrequencyHz: null,
      transientGrid,
    };
  }

  // 2. AC Sources Only
  if (!hasDc && hasAc) {
    if (sourceFrequenciesHz.length === 0) {
      return {
        detectedMode: "ac",
        recommendedMode: "ac",
        reason: "Circuit contains AC sources, but source frequency is missing or invalid. Falling back to default 1000 Hz AC analysis.",
        limitations,
        sourceFrequenciesHz: [1000],
        commonFrequencyHz: 1000,
        transientGrid,
      };
    }

    const firstFreq = sourceFrequenciesHz[0];
    const allUniform = sourceFrequenciesHz.every((f) => areFrequenciesEqual(f, firstFreq));

    if (allUniform) {
      return {
        detectedMode: "ac",
        recommendedMode: "ac",
        reason: `Circuit contains AC sources operating at uniform frequency (${firstFreq} Hz). AC steady-state analysis computes complex phasors and impedance.`,
        limitations,
        sourceFrequenciesHz,
        commonFrequencyHz: firstFreq,
        transientGrid,
      };
    }

    // Multiple conflicting AC frequencies
    return {
      detectedMode: "multi_freq_ac",
      recommendedMode: "transient",
      reason: `AC sources operate at multiple frequencies (${sourceFrequenciesHz.join(", ")} Hz). Single-frequency phasor analysis cannot solve multiple frequencies simultaneously. Transient analysis simulates all frequency components.`,
      limitations,
      sourceFrequenciesHz,
      commonFrequencyHz: null,
      transientGrid,
    };
  }

  // 3. DC Sources Only
  if (hasDc && !hasAc) {
    return {
      detectedMode: "dc",
      recommendedMode: "dc",
      reason: "Circuit contains DC sources only. DC steady-state analysis computes operating voltages and branch currents.",
      limitations,
      sourceFrequenciesHz: [],
      commonFrequencyHz: null,
      transientGrid,
    };
  }

  // 4. Passive Circuits (no independent sources)
  let hasNonZeroIc = false;
  for (const comp of circuit.components) {
    if (comp.type === "capacitor" && comp.parameters.initial_voltage !== 0) {
      hasNonZeroIc = true;
      break;
    }
    if (comp.type === "inductor" && comp.parameters.initial_current !== 0) {
      hasNonZeroIc = true;
      break;
    }
  }

  if (hasNonZeroIc) {
    return {
      detectedMode: "passive_ic",
      recommendedMode: "transient",
      reason: "Passive circuit with initial energy storage (non-zero initial capacitor voltage or inductor current). Transient analysis computes natural exponential discharge/charge.",
      limitations,
      sourceFrequenciesHz: [],
      commonFrequencyHz: null,
      transientGrid,
    };
  }

  // Passive zero-state
  return {
    detectedMode: "passive_zero",
    recommendedMode: "dc",
    reason: "Passive circuit with zero initial energy. Operating point yields zero-state response across all nodes.",
    limitations,
    sourceFrequenciesHz: [],
    commonFrequencyHz: null,
    transientGrid,
  };
}
