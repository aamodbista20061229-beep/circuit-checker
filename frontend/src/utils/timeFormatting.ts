/**
 * Time formatting and parsing utilities for Circuit Checker transient simulation.
 *
 * Supports SI engineering prefixes (s, ms, us/µs, ns, ps) and strict positive finite checks.
 */

export function formatTimeSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return "0 s";
  }
  if (seconds >= 1) {
    return `${parseFloat(seconds.toFixed(4))} s`;
  }
  if (seconds >= 1e-3) {
    return `${parseFloat((seconds * 1e3).toFixed(4))} ms`;
  }
  if (seconds >= 1e-6) {
    return `${parseFloat((seconds * 1e6).toFixed(4))} µs`;
  }
  if (seconds >= 1e-9) {
    return `${parseFloat((seconds * 1e9).toFixed(4))} ns`;
  }
  return `${parseFloat((seconds * 1e12).toFixed(4))} ps`;
}

export interface ParseTimeResult {
  valid: boolean;
  timeSeconds?: number;
  error?: string;
}

export function parseTimeString(input: string): ParseTimeResult {
  const trimmed = input.trim();
  if (!trimmed) {
    return { valid: false, error: "Time value cannot be empty." };
  }

  // Regex matches number (int, float, scientific) and optional unit suffix
  const match = trimmed.match(/^([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*([a-zA-Zµμ]*)$/);
  if (!match) {
    return {
      valid: false,
      error: "Invalid time format. Example: 10 ms, 100 us, 0.05 s",
    };
  }

  const numericPart = parseFloat(match[1]);
  if (!Number.isFinite(numericPart) || numericPart <= 0) {
    return {
      valid: false,
      error: "Time must be a positive finite number.",
    };
  }

  const rawUnit = match[2].toLowerCase();
  let multiplier = 1;

  if (rawUnit === "" || rawUnit === "s" || rawUnit === "sec") {
    multiplier = 1;
  } else if (rawUnit === "ms" || rawUnit === "msec") {
    multiplier = 1e-3;
  } else if (rawUnit === "us" || rawUnit === "µs" || rawUnit === "μs" || rawUnit === "usec") {
    multiplier = 1e-6;
  } else if (rawUnit === "ns" || rawUnit === "nsec") {
    multiplier = 1e-9;
  } else if (rawUnit === "ps" || rawUnit === "psec") {
    multiplier = 1e-12;
  } else {
    return {
      valid: false,
      error: `Unknown unit "${match[2]}". Supported units: s, ms, us (µs), ns, ps.`,
    };
  }

  const finalSeconds = numericPart * multiplier;
  if (!Number.isFinite(finalSeconds) || finalSeconds <= 0) {
    return {
      valid: false,
      error: "Computed time must be a positive finite number.",
    };
  }

  // Normalize floating point representation
  const cleanSeconds = Number(finalSeconds.toPrecision(12));

  return {
    valid: true,
    timeSeconds: cleanSeconds,
  };
}
