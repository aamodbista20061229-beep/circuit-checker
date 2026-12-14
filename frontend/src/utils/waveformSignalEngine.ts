/**
 * Waveform Signal Engine & Numerical Analysis Library
 *
 * Implements:
 * 1. Nonuniform numerical differentiation (1st and 2nd derivatives) with 3-point Lagrange & endpoints.
 * 2. Switching event discontinuity detection and segmentation (prevents false finite differences across ideal transitions).
 * 3. Numerical smoothing (Savitzky-Golay / moving-average) as non-destructive overlays.
 * 4. Fundamental signals: v(t), i(t), dv/dt, d²v/dt², di/dt, d²i/dt² for all 2-terminal components & nodes.
 * 5. Derived quantities: Instantaneous power p(t), absorbed/delivered power, stored energy E_C(t), E_L(t),
 *    cumulative energy transferred via trapezoidal integration, and total circuit instantaneous power.
 * 6. Signal metrics: min, max, pk-to-pk, mean, RMS, peak time, rise/fall times, settling time, frequency.
 */

import type { CircuitDocument } from "../types/circuit";
import type { MeasurementSnapshot } from "../types/measurements";

export type SignalKind =
  | "voltage"
  | "current"
  | "voltage_deriv1"
  | "voltage_deriv2"
  | "current_deriv1"
  | "current_deriv2"
  | "power_instantaneous"
  | "energy_stored"
  | "energy_transferred"
  | "total_power"
  | "total_energy";

export interface SignalDefinition {
  id: string;
  kind: SignalKind;
  sourceType: "component" | "node" | "system";
  sourceId: string;
  sourceName: string;
  label: string;
  symbol: string;
  unit: string;
  values: number[]; // Guaranteed raw or smoothed values (NaN indicates discontinuity/undefined)
  rawValues: number[]; // Always untouched raw calculated samples
  displayValues?: number[];
  isDiscontinuous?: boolean;
  discontinuityIndices?: number[];
  category: "Voltage" | "Current" | "Derivatives" | "Power & Energy" | "System";
  color?: string;
  lineWidth?: number;
  lineStyle?: "solid" | "dashed" | "dotted";
  pointMarkers?: boolean;
  visible?: boolean;
  isSmoothed?: boolean;
}

export interface SignalMetrics {
  min: number;
  max: number;
  pkToPk: number;
  mean: number;
  rms: number;
  peakTime: number | null;
  riseTime: number | null; // 10% to 90% (only valid for monotonic / step transitions)
  fallTime: number | null; // 90% to 10% (only valid for monotonic / step transitions)
  settlingTime: number | null; // Within 2% band of final value (step transitions only)
  estimatedFrequencyHz: number | null;
  estimatedPeriod_s: number | null;
  overshootPercent: number | null;
  isStepResponse: boolean;
  isPeriodic: boolean;
}

export interface SwitchingInterval {
  startIdx: number;
  endIdx: number;
}

/**
 * Partitions indices into continuous segments split at switching events or discontinuities.
 * A switch event at time t_sw creates a partition boundary between indices before and after t_sw.
 */
export function partitionContinuousIntervals(
  timePoints: readonly number[],
  eventTimes: readonly number[],
  tolerance = 1e-9
): SwitchingInterval[] {
  if (timePoints.length === 0) return [];
  if (eventTimes.length === 0) {
    return [{ startIdx: 0, endIdx: timePoints.length - 1 }];
  }

  const sortedEvents = [...eventTimes].sort((a, b) => a - b);
  const intervals: SwitchingInterval[] = [];
  let currentStart = 0;

  for (let i = 0; i < timePoints.length - 1; i++) {
    const tCurrent = timePoints[i];
    const tNext = timePoints[i + 1];

    // Check if any event falls in between tCurrent and tNext (or exactly on tNext)
    const hasEvent = sortedEvents.some(
      (te) => (te > tCurrent + tolerance && te <= tNext + tolerance)
    );

    if (hasEvent) {
      intervals.push({ startIdx: currentStart, endIdx: i });
      currentStart = i + 1;
    }
  }

  if (currentStart < timePoints.length) {
    intervals.push({ startIdx: currentStart, endIdx: timePoints.length - 1 });
  }

  return intervals;
}

/**
 * Computes first derivative on a continuous interval with nonuniform timesteps.
 * Uses 3-point Lagrange interpolation for internal points, forward difference at start,
 * and backward difference at end.
 */
export function differentiateContinuousInterval(
  t: readonly number[],
  y: readonly number[],
  startIdx: number,
  endIdx: number
): number[] {
  const len = endIdx - startIdx + 1;
  const result: number[] = new Array(len).fill(0);

  if (len === 1) {
    result[0] = 0;
    return result;
  }

  if (len === 2) {
    const dt = t[endIdx] - t[startIdx];
    const deriv = dt !== 0 ? (y[endIdx] - y[startIdx]) / dt : 0;
    result[0] = deriv;
    result[1] = deriv;
    return result;
  }

  // Forward difference at start
  const dt0 = t[startIdx + 1] - t[startIdx];
  result[0] = dt0 !== 0 ? (y[startIdx + 1] - y[startIdx]) / dt0 : 0;

  // 3-point Lagrange for internal points:
  // f'(x1) = (y0 * (2*x1 - x1 - x2)/((x0-x1)(x0-x2))) + ...
  // which simplifies for nonuniform steps:
  for (let k = 1; k < len - 1; k++) {
    const idx = startIdx + k;
    const t0 = t[idx - 1];
    const t1 = t[idx];
    const t2 = t[idx + 1];
    const y0 = y[idx - 1];
    const y1 = y[idx];
    const y2 = y[idx + 1];

    const h0 = t1 - t0;
    const h1 = t2 - t1;

    if (h0 <= 0 || h1 <= 0) {
      result[k] = 0;
      continue;
    }

    // Standard 3-point formula for non-equidistant grid:
    // f'(x1) = - h1 / (h0 * (h0 + h1)) * y0 - (h0 - h1) / (h0 * h1) * y1 + h0 / (h1 * (h0 + h1)) * y2
    const d = - (h1 / (h0 * (h0 + h1))) * y0 - ((h0 - h1) / (h0 * h1)) * y1 + (h0 / (h1 * (h0 + h1))) * y2;
    result[k] = isFinite(d) ? d : 0;
  }

  // Backward difference at end
  const dtEnd = t[endIdx] - t[endIdx - 1];
  result[len - 1] = dtEnd !== 0 ? (y[endIdx] - y[endIdx - 1]) / dtEnd : 0;

  return result;
}

/**
 * Computes the first numerical derivative with explicit discontinuity handling.
 * Points spanning across switching boundaries are marked as NaN (discontinuous/undefined),
 * preventing spurious infinite or massive spikes.
 */
export function computeDerivative(
  timePoints: readonly number[],
  values: readonly number[],
  eventTimes: readonly number[] = []
): { derivative: number[]; discontinuityIndices: number[] } {
  const n = timePoints.length;
  if (n === 0) return { derivative: [], discontinuityIndices: [] };
  if (n === 1) return { derivative: [0], discontinuityIndices: [] };

  const derivative = new Array<number>(n).fill(NaN);
  const discontinuityIndices: number[] = [];

  const intervals = partitionContinuousIntervals(timePoints, eventTimes);

  for (let i = 0; i < intervals.length; i++) {
    const interval = intervals[i];
    const segDeriv = differentiateContinuousInterval(
      timePoints,
      values,
      interval.startIdx,
      interval.endIdx
    );

    for (let k = 0; k < segDeriv.length; k++) {
      derivative[interval.startIdx + k] = segDeriv[k];
    }

    // Boundary between this interval and next is a discontinuity
    if (i < intervals.length - 1) {
      discontinuityIndices.push(interval.endIdx);
    }
  }

  return { derivative, discontinuityIndices };
}

/**
 * Computes the second numerical derivative by differentiating the first derivative
 * within continuous segments.
 */
export function computeSecondDerivative(
  timePoints: readonly number[],
  values: readonly number[],
  eventTimes: readonly number[] = []
): { secondDerivative: number[]; discontinuityIndices: number[] } {
  const { derivative, discontinuityIndices } = computeDerivative(
    timePoints,
    values,
    eventTimes
  );

  const n = timePoints.length;
  const secondDerivative = new Array<number>(n).fill(NaN);

  const intervals = partitionContinuousIntervals(timePoints, eventTimes);

  for (const interval of intervals) {
    const segValues = derivative.slice(interval.startIdx, interval.endIdx + 1);
    const segDeriv2 = differentiateContinuousInterval(
      timePoints,
      segValues,
      interval.startIdx,
      interval.endIdx
    );

    for (let k = 0; k < segDeriv2.length; k++) {
      secondDerivative[interval.startIdx + k] = segDeriv2[k];
    }
  }

  return { secondDerivative, discontinuityIndices };
}

/**
 * Cumulative numerical integration using trapezoidal rule for nonuniform timesteps.
 * Initial condition y(0) = initialValue (defaults to 0).
 */
export function computeCumulativeIntegral(
  timePoints: readonly number[],
  values: readonly number[],
  initialValue = 0
): number[] {
  const n = timePoints.length;
  if (n === 0) return [];
  const integral = new Array<number>(n).fill(0);
  integral[0] = initialValue;

  let current = initialValue;
  for (let i = 1; i < n; i++) {
    const dt = timePoints[i] - timePoints[i - 1];
    const y0 = values[i - 1];
    const y1 = values[i];
    if (isFinite(y0) && isFinite(y1) && dt > 0) {
      current += 0.5 * (y0 + y1) * dt;
    }
    integral[i] = current;
  }

  return integral;
}

export type SmoothingMethod = "moving_average" | "gaussian" | "savitzky_golay";

export interface SmoothingConfig {
  enabled: boolean;
  method: SmoothingMethod;
  windowSize: number; // Odd number >= 3
}

export const DEFAULT_SMOOTHING_CONFIG: SmoothingConfig = {
  enabled: false,
  method: "moving_average",
  windowSize: 5,
};

/**
 * Moving-average smoothing filter preserving array length.
 * Operates strictly on a copy and never mutates original samples.
 */
export function applyMovingAverageSmoothing(
  values: readonly number[],
  windowSize = 5
): number[] {
  const n = values.length;
  if (n < windowSize) return [...values];

  const result = new Array<number>(n);
  const half = Math.floor(Math.max(3, windowSize) / 2);

  for (let i = 0; i < n; i++) {
    let sum = 0;
    let count = 0;
    for (let w = -half; w <= half; w++) {
      const idx = i + w;
      if (idx >= 0 && idx < n) {
        const val = values[idx];
        if (val !== undefined && isFinite(val) && !isNaN(val)) {
          sum += val;
          count++;
        }
      }
    }
    result[i] = count > 0 ? sum / count : values[i];
  }

  return result;
}

/**
 * Gaussian smoothing filter.
 */
export function applyGaussianSmoothing(
  values: readonly number[],
  windowSize = 5,
  sigma = 1.0
): number[] {
  const n = values.length;
  if (n < windowSize) return [...values];

  const half = Math.floor(Math.max(3, windowSize) / 2);
  const weights: number[] = [];
  let weightSum = 0;
  for (let w = -half; w <= half; w++) {
    const weight = Math.exp(-(w * w) / (2 * sigma * sigma));
    weights.push(weight);
    weightSum += weight;
  }
  const normWeights = weights.map((w) => w / weightSum);

  const result = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let count = 0;
    let activeWeightSum = 0;
    for (let w = -half; w <= half; w++) {
      const idx = i + w;
      if (idx >= 0 && idx < n) {
        const val = values[idx];
        if (val !== undefined && isFinite(val) && !isNaN(val)) {
          const wt = normWeights[w + half];
          sum += val * wt;
          activeWeightSum += wt;
          count++;
        }
      }
    }
    result[i] = activeWeightSum > 0 ? sum / activeWeightSum : values[i];
  }

  return result;
}

/**
 * Savitzky-Golay quadratic/cubic 5-point smoothing filter:
 * [-3, 12, 17, 12, -3] / 35.
 */
export function applySavitzkyGolaySmoothing(values: readonly number[]): number[] {
  const n = values.length;
  if (n < 5) return [...values];

  const result = new Array<number>(n);
  const coeffs = [-3, 12, 17, 12, -3];
  const norm = 35;

  // Endpoints using 3-point moving average
  result[0] = values[0];
  result[1] = isFinite(values[0]) && isFinite(values[1]) && isFinite(values[2])
    ? (values[0] + values[1] + values[2]) / 3
    : values[1];

  for (let i = 2; i < n - 2; i++) {
    let sum = 0;
    let valid = true;
    for (let k = -2; k <= 2; k++) {
      const v = values[i + k];
      if (!isFinite(v)) {
        valid = false;
        break;
      }
      sum += coeffs[k + 2] * v;
    }
    result[i] = valid ? sum / norm : values[i];
  }

  result[n - 2] = isFinite(values[n - 3]) && isFinite(values[n - 2]) && isFinite(values[n - 1])
    ? (values[n - 3] + values[n - 2] + values[n - 1]) / 3
    : values[n - 2];
  result[n - 1] = values[n - 1];

  return result;
}

/**
 * Applies the selected smoothing method according to config.
 */
export function applyConfiguredSmoothing(
  values: readonly number[],
  config: boolean | Partial<SmoothingConfig>
): number[] {
  if (!config) return [...values];
  const resolved: SmoothingConfig = typeof config === "boolean"
    ? { enabled: config, method: "moving_average", windowSize: 5 }
    : { ...DEFAULT_SMOOTHING_CONFIG, ...config };

  if (!resolved.enabled) return [...values];

  switch (resolved.method) {
    case "gaussian":
      return applyGaussianSmoothing(values, resolved.windowSize);
    case "savitzky_golay":
      return applySavitzkyGolaySmoothing(values);
    case "moving_average":
    default:
      return applyMovingAverageSmoothing(values, resolved.windowSize);
  }
}

/**
 * Calculates engineering measurements from a waveform time series.
 *
 * Requirements:
 * 1. Nonuniform time-weighted Mean and RMS via piecewise linear trapezoidal integration.
 * 2. Proper frequency and period detection: validates periodicity and cycle consistency;
 *    returns null for DC, aperiodic transients, or step responses.
 * 3. Step response metrics (rise time, fall time, settling time, overshoot) are strictly gated:
 *    they are reported ONLY when the waveform exhibits a genuine step/pulse transition.
 *    For periodic signals (like sine waves) or constant DC, they return null.
 * 4. Preserves immutability of simulation samples.
 */
export function calculateSignalMetrics(
  timePoints: readonly number[],
  values: readonly number[]
): SignalMetrics {
  const validPairs: { t: number; v: number }[] = [];
  for (let i = 0; i < timePoints.length; i++) {
    const val = values[i];
    if (val !== undefined && isFinite(val) && !isNaN(val)) {
      validPairs.push({ t: timePoints[i], v: val });
    }
  }

  if (validPairs.length === 0) {
    return {
      min: 0,
      max: 0,
      pkToPk: 0,
      mean: 0,
      rms: 0,
      peakTime: null,
      riseTime: null,
      fallTime: null,
      settlingTime: null,
      estimatedFrequencyHz: null,
      estimatedPeriod_s: null,
      overshootPercent: null,
      isStepResponse: false,
      isPeriodic: false,
    };
  }

  if (validPairs.length === 1) {
    const v0 = validPairs[0].v;
    return {
      min: v0,
      max: v0,
      pkToPk: 0,
      mean: v0,
      rms: Math.abs(v0),
      peakTime: validPairs[0].t,
      riseTime: null,
      fallTime: null,
      settlingTime: null,
      estimatedFrequencyHz: null,
      estimatedPeriod_s: null,
      overshootPercent: null,
      isStepResponse: false,
      isPeriodic: false,
    };
  }

  let min = Infinity;
  let max = -Infinity;
  let peakTime: number | null = null;

  for (let i = 0; i < validPairs.length; i++) {
    const { t, v } = validPairs[i];
    if (v < min) min = v;
    if (v > max) {
      max = v;
      peakTime = t;
    }
  }

  const pkToPk = max - min;

  // Time-weighted Mean and RMS for nonuniform time-steps:
  // integral(y(t) dt) = sum( (y_i + y_{i+1})/2 * dt )
  // integral(y(t)^2 dt) = sum( (y_i^2 + y_i*y_{i+1} + y_{i+1}^2)/3 * dt )
  let weightedIntegral = 0;
  let weightedIntegralSq = 0;
  let totalTime = 0;

  for (let i = 0; i < validPairs.length - 1; i++) {
    const dt = validPairs[i + 1].t - validPairs[i].t;
    if (dt > 0) {
      const y0 = validPairs[i].v;
      const y1 = validPairs[i + 1].v;
      weightedIntegral += 0.5 * (y0 + y1) * dt;
      weightedIntegralSq += ((y0 * y0 + y0 * y1 + y1 * y1) / 3) * dt;
      totalTime += dt;
    }
  }

  const mean = totalTime > 0 ? weightedIntegral / totalTime : validPairs[0].v;
  const rms = totalTime > 0 ? Math.sqrt(Math.max(0, weightedIntegralSq / totalTime)) : Math.abs(validPairs[0].v);

  // Periodicity / Frequency Detection:
  // Only evaluate if pkToPk is non-negligible
  const scale = Math.max(Math.abs(min), Math.abs(max), 1e-12);
  const isVarying = pkToPk > 1e-9 && pkToPk / scale > 0.005;

  let estimatedFrequencyHz: number | null = null;
  let estimatedPeriod_s: number | null = null;
  let isPeriodic = false;

  if (isVarying) {
    // Find positive-slope zero crossings of AC component (v - mean)
    const zeroCrossings: number[] = [];
    for (let i = 0; i < validPairs.length - 1; i++) {
      const v1 = validPairs[i].v - mean;
      const v2 = validPairs[i + 1].v - mean;
      if ((v1 <= 0 && v2 > 0) || (v1 < 0 && v2 >= 0)) {
        const dv = v2 - v1;
        const frac = dv !== 0 ? -v1 / dv : 0;
        const tCross = validPairs[i].t + frac * (validPairs[i + 1].t - validPairs[i].t);
        if (zeroCrossings.length === 0 || tCross - zeroCrossings[zeroCrossings.length - 1] > 1e-12) {
          zeroCrossings.push(tCross);
        }
      }
    }

    if (zeroCrossings.length >= 3) {
      const periods: number[] = [];
      for (let i = 1; i < zeroCrossings.length; i++) {
        periods.push(zeroCrossings[i] - zeroCrossings[i - 1]);
      }
      const avgP = periods.reduce((a, b) => a + b, 0) / periods.length;
      // Check consistency of periods (variance / std dev < 20%)
      const variance = periods.reduce((acc, p) => acc + Math.pow(p - avgP, 2), 0) / periods.length;
      const stdDev = Math.sqrt(variance);

      if (avgP > 0 && stdDev / avgP < 0.20) {
        isPeriodic = true;
        estimatedPeriod_s = avgP;
        estimatedFrequencyHz = 1 / avgP;
      }
    }
  }

  // Step Response Detection:
  // Step metrics (rise time, fall time, settling time, overshoot) are only physically meaningful
  // when the signal transitions between an initial plateau and a final settled level.
  // Must NOT be reported for periodic oscillations (sine waves) or flat DC signals.
  let riseTime: number | null = null;
  let fallTime: number | null = null;
  let settlingTime: number | null = null;
  let overshootPercent: number | null = null;
  let isStepResponse = false;

  if (!isPeriodic && isVarying && validPairs.length >= 5) {
    const initialVal = validPairs[0].v;
    const finalVal = validPairs[validPairs.length - 1].v;
    const stepDelta = finalVal - initialVal;
    const stepMagnitude = Math.abs(stepDelta);

    // For a step response, the net change should be at least 40% of peak-to-peak range
    if (stepMagnitude >= 0.40 * pkToPk) {
      isStepResponse = true;

      // Direction of step
      const isStepUp = stepDelta > 0;
      const lowLevel = initialVal + (isStepUp ? 0.1 : -0.1) * stepMagnitude;
      const highLevel = initialVal + (isStepUp ? 0.9 : -0.9) * stepMagnitude;

      let t10: number | null = null;
      let t90: number | null = null;

      for (let i = 0; i < validPairs.length; i++) {
        const { t, v } = validPairs[i];
        if (isStepUp) {
          if (t10 === null && v >= lowLevel) t10 = t;
          if (t90 === null && v >= highLevel) t90 = t;
        } else {
          if (t10 === null && v <= lowLevel) t10 = t;
          if (t90 === null && v <= highLevel) t90 = t;
        }
      }

      if (isStepUp && t10 !== null && t90 !== null && t90 >= t10) {
        riseTime = t90 - t10;
      } else if (!isStepUp && t10 !== null && t90 !== null && t10 >= t90) {
        fallTime = t10 - t90;
      }

      // Settling time: time to enter and remain within 2% band of final value
      const settleTol = Math.max(0.02 * stepMagnitude, 1e-9);
      for (let i = validPairs.length - 1; i >= 0; i--) {
        if (Math.abs(validPairs[i].v - finalVal) > settleTol) {
          if (i + 1 < validPairs.length) {
            settlingTime = validPairs[i + 1].t;
          }
          break;
        }
      }

      // Overshoot percentage
      if (isStepUp) {
        if (max > finalVal + 1e-12) {
          overshootPercent = ((max - finalVal) / stepMagnitude) * 100;
        } else {
          overshootPercent = 0;
        }
      } else {
        if (min < finalVal - 1e-12) {
          overshootPercent = ((finalVal - min) / stepMagnitude) * 100;
        } else {
          overshootPercent = 0;
        }
      }
    }
  }

  return {
    min,
    max,
    pkToPk,
    mean,
    rms,
    peakTime,
    riseTime,
    fallTime,
    settlingTime,
    estimatedFrequencyHz,
    estimatedPeriod_s,
    overshootPercent,
    isStepResponse,
    isPeriodic,
  };
}

/**
 * Finds the nearest sample index and time point for a given target time.
 */
export function findNearestSample(
  timePoints: readonly number[],
  targetTime: number
): { index: number; time_s: number } {
  if (timePoints.length === 0) return { index: 0, time_s: targetTime };
  let closestIdx = 0;
  let minDiff = Math.abs(timePoints[0] - targetTime);

  for (let i = 1; i < timePoints.length; i++) {
    const diff = Math.abs(timePoints[i] - targetTime);
    if (diff < minDiff) {
      minDiff = diff;
      closestIdx = i;
    }
  }

  return { index: closestIdx, time_s: timePoints[closestIdx] };
}

/**
 * Discovers all electrically valid signals for the given circuit and transient simulation snapshot.
 */
export function discoverAvailableSignals(
  circuit: CircuitDocument,
  snapshot: MeasurementSnapshot | null,
  eventTimes: readonly number[] = [],
  smoothed: boolean | Partial<SmoothingConfig> = false
): SignalDefinition[] {
  if (!snapshot || snapshot.mode !== "transient") return [];

  const timePoints = (snapshot.nodeVoltages[Object.keys(snapshot.nodeVoltages)[0]] as any)?.timePoints ?? [];
  if (!timePoints || timePoints.length === 0) return [];

  const signals: SignalDefinition[] = [];
  const totalPowerValues = new Array<number>(timePoints.length).fill(0);
  let totalStoredEnergyValues = new Array<number>(timePoints.length).fill(0);
  let hasEnergyStorage = false;

  // 1. Component Signals (Voltage, Current, Derivatives, Power, Energy)
  for (const comp of circuit.components) {
    if (comp.type === "ground") continue; // Ground is 0V reference

    const vMeas = snapshot.componentVoltages[comp.id];
    const iMeas = snapshot.branchCurrents[comp.id];

    const vRaw = (vMeas && vMeas.kind === "waveform") ? vMeas.values : null;
    const iRaw = (iMeas && iMeas.kind === "waveform") ? iMeas.values : null;

    if (!vRaw && !iRaw) continue;

    // Component Voltage v(t)
    if (vRaw) {
      const vDisplay = applyConfiguredSmoothing(vRaw, smoothed);
      signals.push({
        id: `${comp.id}_v`,
        kind: "voltage",
        sourceType: "component",
        sourceId: comp.id,
        sourceName: comp.designator,
        label: `${comp.designator} Voltage`,
        symbol: `v_{${comp.designator}}(t)`,
        unit: "V",
        values: vDisplay,
        rawValues: [...vRaw],
        category: "Voltage",
      });

      // dv/dt
      const { derivative: dvdt, discontinuityIndices: dvDisc } = computeDerivative(
        timePoints,
        vRaw,
        eventTimes
      );
      const dvDisplay = applyConfiguredSmoothing(dvdt, smoothed);
      signals.push({
        id: `${comp.id}_dvdt`,
        kind: "voltage_deriv1",
        sourceType: "component",
        sourceId: comp.id,
        sourceName: comp.designator,
        label: `${comp.designator} dv/dt`,
        symbol: `\\frac{dv_{${comp.designator}}}{dt}`,
        unit: "V/s",
        values: dvDisplay,
        rawValues: [...dvdt],
        isDiscontinuous: dvDisc.length > 0,
        discontinuityIndices: dvDisc,
        category: "Derivatives",
      });

      // d²v/dt²
      const { secondDerivative: d2vdt2 } = computeSecondDerivative(
        timePoints,
        vRaw,
        eventTimes
      );
      const d2vDisplay = applyConfiguredSmoothing(d2vdt2, smoothed);
      signals.push({
        id: `${comp.id}_d2vdt2`,
        kind: "voltage_deriv2",
        sourceType: "component",
        sourceId: comp.id,
        sourceName: comp.designator,
        label: `${comp.designator} d²v/dt²`,
        symbol: `\\frac{d^2v_{${comp.designator}}}{dt^2}`,
        unit: "V/s²",
        values: d2vDisplay,
        rawValues: [...d2vdt2],
        isDiscontinuous: dvDisc.length > 0,
        discontinuityIndices: dvDisc,
        category: "Derivatives",
      });
    }

    // Component Current i(t)
    if (iRaw) {
      const iDisplay = applyConfiguredSmoothing(iRaw, smoothed);
      signals.push({
        id: `${comp.id}_i`,
        kind: "current",
        sourceType: "component",
        sourceId: comp.id,
        sourceName: comp.designator,
        label: `${comp.designator} Current`,
        symbol: `i_{${comp.designator}}(t)`,
        unit: "A",
        values: iDisplay,
        rawValues: [...iRaw],
        category: "Current",
      });

      // di/dt
      const { derivative: didt, discontinuityIndices: diDisc } = computeDerivative(
        timePoints,
        iRaw,
        eventTimes
      );
      const diDisplay = applyConfiguredSmoothing(didt, smoothed);
      signals.push({
        id: `${comp.id}_didt`,
        kind: "current_deriv1",
        sourceType: "component",
        sourceId: comp.id,
        sourceName: comp.designator,
        label: `${comp.designator} di/dt`,
        symbol: `\\frac{di_{${comp.designator}}}{dt}`,
        unit: "A/s",
        values: diDisplay,
        rawValues: [...didt],
        isDiscontinuous: diDisc.length > 0,
        discontinuityIndices: diDisc,
        category: "Derivatives",
      });

      // d²i/dt²
      const { secondDerivative: d2idt2 } = computeSecondDerivative(
        timePoints,
        iRaw,
        eventTimes
      );
      const d2iDisplay = applyConfiguredSmoothing(d2idt2, smoothed);
      signals.push({
        id: `${comp.id}_d2idt2`,
        kind: "current_deriv2",
        sourceType: "component",
        sourceId: comp.id,
        sourceName: comp.designator,
        label: `${comp.designator} d²i/dt²`,
        symbol: `\\frac{d^2i_{${comp.designator}}}{dt^2}`,
        unit: "A/s²",
        values: d2iDisplay,
        rawValues: [...d2idt2],
        isDiscontinuous: diDisc.length > 0,
        discontinuityIndices: diDisc,
        category: "Derivatives",
      });
    }

    // Instantaneous Power p(t) = v(t) * i(t) (Passive sign convention)
    if (vRaw && iRaw) {
      const pRaw = vRaw.map((v, idx) => v * (iRaw[idx] ?? 0));
      for (let k = 0; k < timePoints.length; k++) {
        totalPowerValues[k] += pRaw[k] ?? 0;
      }

      const pDisplay = applyConfiguredSmoothing(pRaw, smoothed);
      signals.push({
        id: `${comp.id}_p`,
        kind: "power_instantaneous",
        sourceType: "component",
        sourceId: comp.id,
        sourceName: comp.designator,
        label: `${comp.designator} Power`,
        symbol: `p_{${comp.designator}}(t)`,
        unit: "W",
        values: pDisplay,
        rawValues: [...pRaw],
        category: "Power & Energy",
      });

      // Cumulative Energy Transferred integral(p(t) dt)
      const eTransferredRaw = computeCumulativeIntegral(timePoints, pRaw, 0);
      signals.push({
        id: `${comp.id}_etrans`,
        kind: "energy_transferred",
        sourceType: "component",
        sourceId: comp.id,
        sourceName: comp.designator,
        label: `${comp.designator} Energy Transferred`,
        symbol: `E_{${comp.designator},\\text{trans}}(t)`,
        unit: "J",
        values: applyConfiguredSmoothing(eTransferredRaw, smoothed),
        rawValues: [...eTransferredRaw],
        category: "Power & Energy",
      });
    }

    // Stored Reactive Energy E_C(t) = 0.5 * C * v(t)²
    if (comp.type === "capacitor" && vRaw) {
      const C = (comp.parameters as any).capacitance_f ?? 1e-6;
      const ecRaw = vRaw.map((v) => 0.5 * C * v * v);
      hasEnergyStorage = true;
      for (let k = 0; k < timePoints.length; k++) {
        totalStoredEnergyValues[k] += ecRaw[k] ?? 0;
      }

      signals.push({
        id: `${comp.id}_estored`,
        kind: "energy_stored",
        sourceType: "component",
        sourceId: comp.id,
        sourceName: comp.designator,
        label: `${comp.designator} Stored Energy`,
        symbol: `E_{${comp.designator}}(t)`,
        unit: "J",
        values: applyConfiguredSmoothing(ecRaw, smoothed),
        rawValues: [...ecRaw],
        category: "Power & Energy",
      });
    }

    // Stored Reactive Energy E_L(t) = 0.5 * L * i(t)²
    if (comp.type === "inductor" && iRaw) {
      const L = (comp.parameters as any).inductance_h ?? 1e-3;
      const elRaw = iRaw.map((i) => 0.5 * L * i * i);
      hasEnergyStorage = true;
      for (let k = 0; k < timePoints.length; k++) {
        totalStoredEnergyValues[k] += elRaw[k] ?? 0;
      }

      signals.push({
        id: `${comp.id}_estored`,
        kind: "energy_stored",
        sourceType: "component",
        sourceId: comp.id,
        sourceName: comp.designator,
        label: `${comp.designator} Stored Energy`,
        symbol: `E_{${comp.designator}}(t)`,
        unit: "J",
        values: applyConfiguredSmoothing(elRaw, smoothed),
        rawValues: [...elRaw],
        category: "Power & Energy",
      });
    }
  }

  // 2. Node Voltages
  for (const [nodeId, meas] of Object.entries(snapshot.nodeVoltages)) {
    if (meas.kind === "waveform") {
      const nodeObj = snapshot.connectivity.nodes[nodeId];
      const isGround = nodeObj?.is_ground ?? false;
      const displayName = isGround ? "Ground (0V)" : `Node ${nodeId}`;

      const vRaw = meas.values;
      const vDisplay = applyConfiguredSmoothing(vRaw, smoothed);

      signals.push({
        id: `node_${nodeId}_v`,
        kind: "voltage",
        sourceType: "node",
        sourceId: nodeId,
        sourceName: displayName,
        label: `${displayName} Voltage`,
        symbol: `v_{${nodeId}}(t)`,
        unit: "V",
        values: vDisplay,
        rawValues: [...vRaw],
        category: "Voltage",
      });
    }
  }

  // 3. System-level Total Power & Energy
  signals.push({
    id: "system_total_power",
    kind: "total_power",
    sourceType: "system",
    sourceId: "system",
    sourceName: "Circuit",
    label: "Total Instantaneous Power",
    symbol: "p_{\\text{total}}(t)",
    unit: "W",
    values: applyConfiguredSmoothing(totalPowerValues, smoothed),
    rawValues: [...totalPowerValues],
    category: "System",
  });

  if (hasEnergyStorage) {
    signals.push({
      id: "system_total_energy",
      kind: "total_energy",
      sourceType: "system",
      sourceId: "system",
      sourceName: "Circuit",
      label: "Total Stored Reactive Energy",
      symbol: "E_{\\text{reactive}}(t)",
      unit: "J",
      values: applyConfiguredSmoothing(totalStoredEnergyValues, smoothed),
      rawValues: [...totalStoredEnergyValues],
      category: "System",
    });
  }

  return signals;
}
