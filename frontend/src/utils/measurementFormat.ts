/**
 * Formatting utilities for on-canvas contextual measurement annotations.
 *
 * Formats:
 * - DC: Scalar values with SI prefixes (e.g. "5.000 V", "10.00 mA", "50.00 mW").
 * - AC: Polar phasors for V & I (|V| ∠ θ°) and real/reactive power for S (P + jQ).
 * - Transient: Final time-point value with timestamp (e.g. "5.000 V (t = 10.00 ms)").
 */

import type { MeasurementValue } from "../types/measurements";
import { formatEngineering } from "../components/results/unitFormatting";

export type MeasurementQuantity = "voltage" | "current" | "power";

const QUANTITY_UNITS: Record<MeasurementQuantity, string> = {
  voltage: "V",
  current: "A",
  power: "W",
};

/**
 * Formats an angle in radians to degrees normalized to (-180, 180] degrees.
 */
export function formatPhaseDegrees(rad: number): string {
  let deg = (rad * 180) / Math.PI;
  // Normalize to (-180, 180]
  deg = ((((deg + 180) % 360) + 360) % 360) - 180;
  if (Math.abs(deg) < 1e-4) deg = 0;
  if (Math.abs(deg + 180) < 1e-4) deg = 180;
  return `${deg.toFixed(1)}°`;
}

/**
 * Formats a measurement value according to its quantity type and analysis mode.
 */
export function formatMeasurementAnnotation(
  value: MeasurementValue | null | undefined,
  quantity: MeasurementQuantity,
): string {
  if (!value) return "—";

  const defaultUnit = QUANTITY_UNITS[quantity];

  // 1. Scalar (DC)
  if (value.kind === "scalar") {
    return formatEngineering(value.value, defaultUnit);
  }

  // 2. Phasor (AC)
  if (value.kind === "phasor") {
    const { real, imag } = value.value;

    if (quantity === "power") {
      // Complex power S = P + jQ
      const pStr = formatEngineering(real, "W");
      const qStr = formatEngineering(imag, "var");
      return `P: ${pStr}, Q: ${qStr}`;
    }

    // Voltage or Current: Polar magnitude & phase
    const magnitude = Math.hypot(real, imag);
    const phaseRad = Math.atan2(imag, real);
    const magStr = formatEngineering(magnitude, defaultUnit);
    const phaseStr = formatPhaseDegrees(phaseRad);

    return `${magStr} ∠ ${phaseStr}`;
  }

  // 3. Waveform (Transient)
  if (value.kind === "waveform") {
    if (value.values.length === 0) return "—";

    const lastIdx = value.values.length - 1;
    const finalVal = value.values[lastIdx];
    const finalTime = value.timePoints[lastIdx] ?? 0;

    const valStr = formatEngineering(finalVal, defaultUnit);
    const timeStr = formatEngineering(finalTime, "s");

    return `${valStr} (t = ${timeStr})`;
  }

  return "—";
}
