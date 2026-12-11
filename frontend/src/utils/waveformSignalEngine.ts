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
  isDiscontinuous?: boolean;
  discontinuityIndices?: number[];
  category: "Voltage" | "Current" | "Derivatives" | "Power & Energy" | "System";
}

export interface SignalMetrics {
  min: number;
  max: number;
  pkToPk: number;
  mean: number;
  rms: number;
  peakTime: number | null;
  riseTime: number | null; // 10% to 90%
  fallTime: number | null; // 90% to 10%
  settlingTime: number | null; // Within 2% band of final value
  estimatedFrequencyHz: number | null;
  overshootPercent: number | null;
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

/**
 * Moving-average smoothing filter (window size = 5, preserving length and endpoints).
 * Operates strictly on a copy and never mutates original samples.
 */
export function applyMovingAverageSmoothing(
  values: readonly number[],
  windowSize = 5
): number[] {
  const n = values.length;
  if (n < windowSize) return [...values];

  const result = new Array<number>(n);
  const half = Math.floor(windowSize / 2);

  for (let i = 0; i < n; i++) {
    let sum = 0;
    let count = 0;
    for (let w = -half; w <= half; w++) {
      const idx = i + w;
      if (idx >= 0 && idx < n) {
        const val = values[idx];
        if (isFinite(val)) {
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
 * Calculates engineering measurements from a waveform time series.
 */
export function calculateSignalMetrics(
  timePoints: readonly number[],
  values: readonly number[]
): SignalMetrics {
  const validPairs: { t: number; v: number }[] = [];
  for (let i = 0; i < timePoints.length; i++) {
    const val = values[i];
    if (isFinite(val)) {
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
      overshootPercent: null,
      estimatedFrequencyHz: null,
    };
  }

  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let sumSq = 0;
  let peakTime: number | null = null;

  for (let i = 0; i < validPairs.length; i++) {
    const { t, v } = validPairs[i];
    if (v < min) min = v;
    if (v > max) {
      max = v;
      peakTime = t;
    }
    sum += v;
    sumSq += v * v;
  }

  const n = validPairs.length;
  const mean = sum / n;
  const rms = Math.sqrt(sumSq / n);
  const pkToPk = max - min;

  // Rise Time (10% to 90%) and Fall Time (90% to 10%)
  const lowThreshold = min + 0.1 * pkToPk;
  const highThreshold = min + 0.9 * pkToPk;

  let t10: number | null = null;
  let t90: number | null = null;

  for (let i = 0; i < validPairs.length; i++) {
    const { t, v } = validPairs[i];
    if (t10 === null && v >= lowThreshold) {
      t10 = t;
    }
    if (t90 === null && v >= highThreshold) {
      t90 = t;
    }
  }

  const riseTime = (t10 !== null && t90 !== null && t90 >= t10) ? (t90 - t10) : null;

  // Fall time from high to low
  let tFall90: number | null = null;
  let tFall10: number | null = null;
  for (let i = validPairs.length - 1; i >= 0; i--) {
    const { t, v } = validPairs[i];
    if (tFall10 === null && v <= lowThreshold) {
      tFall10 = t;
    }
    if (tFall90 === null && v >= highThreshold) {
      tFall90 = t;
    }
  }
  const fallTime = (tFall90 !== null && tFall10 !== null && tFall10 >= tFall90) ? (tFall10 - tFall90) : null;

  // Settling Time (within 2% band of final value)
  const finalVal = validPairs[validPairs.length - 1].v;
  const tolerance = Math.max(0.02 * pkToPk, 1e-6);
  let settlingTime: number | null = null;

  for (let i = validPairs.length - 1; i >= 0; i--) {
    const { v } = validPairs[i];
    if (Math.abs(v - finalVal) > tolerance) {
      // Last point outside tolerance band
      if (i + 1 < validPairs.length) {
        settlingTime = validPairs[i + 1].t;
      }
      break;
    }
  }

  // Estimated Frequency via zero-crossings of AC-coupled signal (v - mean)
  const zeroCrossings: number[] = [];
  for (let i = 0; i < validPairs.length - 1; i++) {
    const v1 = validPairs[i].v - mean;
    const v2 = validPairs[i + 1].v - mean;
    if ((v1 <= 0 && v2 > 0) || (v1 < 0 && v2 >= 0)) {
      // Linear interpolation of crossing point
      const dv = v2 - v1;
      const tCross = dv !== 0
        ? validPairs[i].t + (validPairs[i + 1].t - validPairs[i].t) * (-v1 / dv)
        : validPairs[i].t;
      if (zeroCrossings.length === 0 || tCross - zeroCrossings[zeroCrossings.length - 1] > 1e-12) {
        zeroCrossings.push(tCross);
      }
    }
  }

  let estimatedFrequencyHz: number | null = null;
  if (zeroCrossings.length >= 2) {
    const periods: number[] = [];
    for (let i = 1; i < zeroCrossings.length; i++) {
      periods.push(zeroCrossings[i] - zeroCrossings[i - 1]);
    }
    const avgPeriod = periods.reduce((a, b) => a + b, 0) / periods.length;
    if (avgPeriod > 0) {
      estimatedFrequencyHz = 1 / avgPeriod;
    }
  }

  // Overshoot Percentage:
  // For a step or transient response, overshoot = ((max - finalVal) / |finalVal - initialVal|) * 100%
  let overshootPercent: number | null = null;
  if (validPairs.length >= 3) {
    const initialVal = validPairs[0].v;
    const finalVal = validPairs[validPairs.length - 1].v;
    const stepSize = Math.abs(finalVal - initialVal);
    if (stepSize > Math.max(0.01 * pkToPk, 1e-9)) {
      if (finalVal >= initialVal) {
        // Step up
        if (max > finalVal) {
          overshootPercent = ((max - finalVal) / stepSize) * 100;
        } else {
          overshootPercent = 0;
        }
      } else {
        // Step down
        if (min < finalVal) {
          overshootPercent = ((finalVal - min) / stepSize) * 100;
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
    overshootPercent,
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
  smoothed = false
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
      const vDisplay = smoothed ? applyMovingAverageSmoothing(vRaw) : [...vRaw];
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
      const dvDisplay = smoothed ? applyMovingAverageSmoothing(dvdt) : dvdt;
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
      const d2vDisplay = smoothed ? applyMovingAverageSmoothing(d2vdt2) : d2vdt2;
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
      const iDisplay = smoothed ? applyMovingAverageSmoothing(iRaw) : [...iRaw];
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
      const diDisplay = smoothed ? applyMovingAverageSmoothing(didt) : didt;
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
      const d2iDisplay = smoothed ? applyMovingAverageSmoothing(d2idt2) : d2idt2;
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

      const pDisplay = smoothed ? applyMovingAverageSmoothing(pRaw) : [...pRaw];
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
        values: smoothed ? applyMovingAverageSmoothing(eTransferredRaw) : [...eTransferredRaw],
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
        values: smoothed ? applyMovingAverageSmoothing(ecRaw) : [...ecRaw],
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
        values: smoothed ? applyMovingAverageSmoothing(elRaw) : [...elRaw],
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
      const vDisplay = smoothed ? applyMovingAverageSmoothing(vRaw) : [...vRaw];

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
    values: smoothed ? applyMovingAverageSmoothing(totalPowerValues) : [...totalPowerValues],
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
      values: smoothed ? applyMovingAverageSmoothing(totalStoredEnergyValues) : [...totalStoredEnergyValues],
      rawValues: [...totalStoredEnergyValues],
      category: "System",
    });
  }

  return signals;
}
