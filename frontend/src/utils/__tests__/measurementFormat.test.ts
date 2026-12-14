import { describe, expect, it } from "vitest";
import { formatMeasurementAnnotation, formatPhaseDegrees } from "../measurementFormat";

describe("formatMeasurementAnnotation", () => {
  it("formats null or undefined values as '—'", () => {
    expect(formatMeasurementAnnotation(null, "voltage")).toBe("—");
    expect(formatMeasurementAnnotation(undefined, "current")).toBe("—");
  });

  it("formats DC scalar voltages, currents, and powers", () => {
    expect(formatMeasurementAnnotation({ kind: "scalar", value: 5.0 }, "voltage")).toBe("5.000 V");
    expect(formatMeasurementAnnotation({ kind: "scalar", value: 0.0125 }, "current")).toBe("12.500 mA");
    expect(formatMeasurementAnnotation({ kind: "scalar", value: 0.0625 }, "power")).toBe("62.500 mW");
    expect(formatMeasurementAnnotation({ kind: "scalar", value: -0.005 }, "current")).toBe("-5.000 mA");
  });

  it("formats AC phasors into polar form (|V| ∠ θ°)", () => {
    // 3V real, 4V imag -> magnitude 5V, phase atan2(4, 3) = 53.1°
    const acVoltage = {
      kind: "phasor" as const,
      value: { real: 3.0, imag: 4.0 },
    };
    expect(formatMeasurementAnnotation(acVoltage, "voltage")).toBe("5.000 V ∠ 53.1°");

    // Purely real: 10 mA ∠ 0.0°
    const acCurrent = {
      kind: "phasor" as const,
      value: { real: 0.01, imag: 0 },
    };
    expect(formatMeasurementAnnotation(acCurrent, "current")).toBe("10.000 mA ∠ 0.0°");
  });

  it("formats AC complex power into real P and reactive Q", () => {
    const acPower = {
      kind: "phasor" as const,
      value: { real: 0.1, imag: 0.05 }, // 100 mW real, 50 mvar reactive
    };
    expect(formatMeasurementAnnotation(acPower, "power")).toBe("P: 100.000 mW, Q: 50.000 mvar");
  });

  it("formats Transient waveforms into final time-point value with timestamp", () => {
    const transientVoltage = {
      kind: "waveform" as const,
      timePoints: [0, 0.001, 0.002, 0.005],
      values: [0, 2.5, 4.8, 5.0],
    };
    expect(formatMeasurementAnnotation(transientVoltage, "voltage")).toBe("5.000 V (t = 5.000 ms)");
  });

  it("normalizes phase angles correctly in formatPhaseDegrees", () => {
    expect(formatPhaseDegrees(0)).toBe("0.0°");
    expect(formatPhaseDegrees(Math.PI / 2)).toBe("90.0°");
    expect(formatPhaseDegrees(-Math.PI / 2)).toBe("-90.0°");
    expect(formatPhaseDegrees(Math.PI)).toBe("180.0°");
  });
});
