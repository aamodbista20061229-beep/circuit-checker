/**
 * Frequency formatting and parsing utility for AC steady-state analysis.
 * Converts user input with SI prefixes (Hz, kHz, MHz, GHz) to canonical Hz,
 * formats frequencies for display, and validates positive finite numerical bounds.
 */

export interface FrequencyParseResult {
  valid: boolean;
  frequencyHz?: number;
  error?: string;
  warning?: string;
}

/**
 * Parses user frequency strings with optional SI prefixes into canonical positive finite Hz.
 *
 * Supported formats:
 * - Pure numbers: "1000", "50", "2.5e3"
 * - Units with or without space: "1000 Hz", "500Hz", "1 kHz", "10kHz", "2.5 MHz", "1GHz"
 * - Short prefix: "1k", "2.5M", "1G"
 */
export function parseFrequencyString(input: string): FrequencyParseResult {
  const trimmed = input.trim();
  if (!trimmed) {
    return { valid: false, error: "Frequency cannot be empty." };
  }

  // Regex matches: numeric part (optional exponential) and optional unit/prefix
  const match = trimmed.match(
    /^([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*([a-zA-Zµu]?Hz|[a-zA-Zµu])?$/i,
  );

  if (!match) {
    return {
      valid: false,
      error: `Invalid frequency format: "${input}". Use format like 1 kHz, 500 Hz, or 2.5 MHz.`,
    };
  }

  const numPart = parseFloat(match[1]);
  if (!Number.isFinite(numPart)) {
    return { valid: false, error: "Frequency must be a finite number." };
  }

  if (numPart <= 0) {
    return { valid: false, error: "Frequency must be strictly positive (> 0)." };
  }

  const rawUnit = (match[2] || "").trim().toLowerCase();
  let multiplier = 1;

  if (rawUnit === "" || rawUnit === "hz") {
    multiplier = 1;
  } else if (rawUnit === "khz" || rawUnit === "k") {
    multiplier = 1e3;
  } else if (rawUnit === "mhz" || rawUnit === "m") {
    multiplier = 1e6;
  } else if (rawUnit === "ghz" || rawUnit === "g") {
    multiplier = 1e9;
  } else {
    return {
      valid: false,
      error: `Unrecognized frequency unit: "${match[2]}". Supported units: Hz, kHz, MHz, GHz.`,
    };
  }

  const frequencyHz = numPart * multiplier;
  if (!Number.isFinite(frequencyHz) || frequencyHz <= 0) {
    return { valid: false, error: "Frequency must be a positive finite number." };
  }

  // Soft warning for THz+ frequencies (no hard backend restriction)
  let warning: string | undefined;
  if (frequencyHz > 1e12) {
    warning = "Frequencies above 1 THz may encounter numerical precision limits.";
  }

  return { valid: true, frequencyHz, warning };
}

/**
 * Convenience helper returning numeric Hz or null on invalid input.
 */
export function parseFrequencyToHz(input: string): number | null {
  const res = parseFrequencyString(input);
  return res.valid && typeof res.frequencyHz === "number" ? res.frequencyHz : null;
}

/**
 * Formats a numeric frequency in Hz into a human-readable engineering unit string.
 * Examples:
 * - 60 -> "60 Hz"
 * - 1000 -> "1 kHz"
 * - 2500000 -> "2.5 MHz"
 * - 1000000000 -> "1 GHz"
 */
export function formatFrequency(hz: number | null | undefined): string {
  if (hz == null || !Number.isFinite(hz) || hz <= 0) {
    return "—";
  }

  const cleanNum = (val: number): string => {
    // Format to max 4 decimal places, trimming trailing zeros
    const str = val.toFixed(4);
    return parseFloat(str).toString();
  };

  if (hz >= 1e9) {
    return `${cleanNum(hz / 1e9)} GHz`;
  }
  if (hz >= 1e6) {
    return `${cleanNum(hz / 1e6)} MHz`;
  }
  if (hz >= 1e3) {
    return `${cleanNum(hz / 1e3)} kHz`;
  }
  return `${cleanNum(hz)} Hz`;
}
