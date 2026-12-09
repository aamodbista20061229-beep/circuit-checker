/**
 * Engineering unit formatting and power classification utilities for Circuit Checker Results Dock.
 *
 * All functions follow authoritative physical and mathematical solver conventions:
 * - Passive sign convention: P > 0 absorbing, P < 0 supplying.
 * - AC power: S = P + jQ, where Q > 0 is inductive (lagging) and Q < 0 is capacitive (leading).
 * - DC power direction dual-threshold: epsP = max(1e-15 W, 1e-6 * P_scale).
 * - AC power direction & reactive threshold: epsS = 1e-6 * |S|.
 */

export interface EngineeringPrefix {
  factor: number;
  prefix: string;
}

const PREFIXES: EngineeringPrefix[] = [
  { factor: 1e9, prefix: "G" },
  { factor: 1e6, prefix: "M" },
  { factor: 1e3, prefix: "k" },
  { factor: 1, prefix: "" },
  { factor: 1e-3, prefix: "m" },
  { factor: 1e-6, prefix: "μ" },
  { factor: 1e-9, prefix: "n" },
  { factor: 1e-12, prefix: "p" },
];

/**
 * Formats a numerical value using SI engineering prefix (powers of 10^3).
 *
 * @param value Number to format
 * @param unit Unit symbol (e.g. "V", "A", "W", "Ω", "Hz")
 * @param precision Number of decimal places (default: 3)
 */
export function formatEngineering(
  value: number,
  unit: string = "",
  precision: number = 3,
): string {
  if (isNaN(value)) {
    return `NaN ${unit}`.trim();
  }
  if (!isFinite(value)) {
    return `${value > 0 ? "+" : "-"}∞ ${unit}`.trim();
  }
  if (value === 0) {
    return `${(0).toFixed(precision)} ${unit}`.trim();
  }

  const absVal = Math.abs(value);
  const sign = value < 0 ? "-" : "";

  // Find suitable prefix
  let matchedPrefix = PREFIXES[PREFIXES.length - 1]; // default to smallest (pico)
  for (const p of PREFIXES) {
    if (absVal >= p.factor * 0.99999999) {
      matchedPrefix = p;
      break;
    }
  }

  const scaled = absVal / matchedPrefix.factor;
  const unitStr = matchedPrefix.prefix ? `${matchedPrefix.prefix}${unit}` : unit;
  return `${sign}${scaled.toFixed(precision)} ${unitStr}`.trim();
}

/**
 * Formats a phasor in polar notation: |V| ∠ θ°.
 */
export function formatPhasorPolar(
  mag: number,
  phaseDeg: number,
  unit: string = "",
  precision: number = 3,
): string {
  const formattedMag = formatEngineering(mag, unit, precision);
  return `${formattedMag} ∠ ${phaseDeg.toFixed(1)}°`;
}

/**
 * Formats a phasor in rectangular notation: V_real + jV_imag.
 */
export function formatPhasorRect(
  real: number,
  imag: number,
  unit: string = "",
  precision: number = 3,
): string {
  const realStr = formatEngineering(real, "", precision);
  const sign = imag >= 0 ? "+" : "-";
  const imagStr = formatEngineering(Math.abs(imag), "", precision);
  const unitStr = unit ? ` ${unit}` : "";
  return `${realStr} ${sign} j${imagStr}${unitStr}`;
}

export type DcPowerDirection = "Absorbing" | "Supplying" | "Neutral";

/**
 * Classifies DC power direction using the dual-threshold policy:
 * epsP = max(1e-15 W, 1e-6 * P_scale)
 *
 * NOTE on mixed-power circuits:
 * Because P_scale is circuit-wide, a physically meaningful low-power component
 * can fall below epsP when another component has much higher power.
 * "Neutral" means within the chosen presentation tolerance, not necessarily physically zero.
 */
export function classifyDcPowerDirection(
  power: number,
  pScale: number,
): DcPowerDirection {
  const epsP = Math.max(1e-15, 1e-6 * Math.max(0, pScale));
  if (power > epsP) {
    return "Absorbing";
  }
  if (power < -epsP) {
    return "Supplying";
  }
  return "Neutral";
}

export interface AcPowerClassification {
  sMag: number;
  pfMag: number | null;
  direction: "Absorbing" | "Supplying" | "Purely Reactive" | "Idle / Zero Current";
  reactiveState: "Lagging" | "Leading" | "Unity";
}

/**
 * Classifies AC complex power S = P + jQ according to the verified solver conventions:
 * - S_mag = sqrt(P^2 + Q^2)
 * - If S_mag < 1e-12 VA: Idle / zero current (pf is null / not applicable)
 * - PF_mag = min(1.0, |P| / S_mag)
 * - Power direction: Absorbing if P > 1e-6*S_mag, Supplying if P < -1e-6*S_mag, else Purely Reactive
 * - Reactive state: Lagging (inductive) if Q > 1e-6*S_mag, Leading (capacitive) if Q < -1e-6*S_mag, else Unity
 */
export function classifyAcPower(p: number, q: number): AcPowerClassification {
  const sMag = Math.sqrt(p * p + q * q);

  if (sMag < 1e-12) {
    return {
      sMag,
      pfMag: null,
      direction: "Idle / Zero Current",
      reactiveState: "Unity",
    };
  }

  const pfMag = Math.min(1.0, Math.abs(p) / sMag);
  const epsS = 1e-6 * sMag;

  let direction: AcPowerClassification["direction"];
  if (p > epsS) {
    direction = "Absorbing";
  } else if (p < -epsS) {
    direction = "Supplying";
  } else {
    direction = "Purely Reactive";
  }

  let reactiveState: AcPowerClassification["reactiveState"];
  if (q > epsS) {
    reactiveState = "Lagging";
  } else if (q < -epsS) {
    reactiveState = "Leading";
  } else {
    reactiveState = "Unity";
  }

  return {
    sMag,
    pfMag,
    direction,
    reactiveState,
  };
}
