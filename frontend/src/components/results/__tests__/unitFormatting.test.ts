import { describe, expect, it } from "vitest";
import {
  calculateComplexImpedance,
  classifyAcPower,
  classifyDcPowerDirection,
  formatEngineering,
  formatPhasorPolar,
  formatPhasorRect,
  normalizePhaseDeg,
} from "../unitFormatting";

describe("unitFormatting", () => {
  describe("formatEngineering", () => {
    it("formats zero with precision", () => {
      expect(formatEngineering(0, "V", 3)).toBe("0.000 V");
      expect(formatEngineering(0, "A", 2)).toBe("0.00 A");
    });

    it("formats kilo, mega, giga values", () => {
      expect(formatEngineering(1000, "Ω")).toBe("1.000 kΩ");
      expect(formatEngineering(4700000, "Ω")).toBe("4.700 MΩ");
      expect(formatEngineering(2.5e9, "Hz")).toBe("2.500 GHz");
    });

    it("formats milli, micro, nano, pico values", () => {
      expect(formatEngineering(0.005, "A")).toBe("5.000 mA");
      expect(formatEngineering(12e-6, "F")).toBe("12.000 μF");
      expect(formatEngineering(3.3e-9, "F")).toBe("3.300 nF");
      expect(formatEngineering(47e-12, "F")).toBe("47.000 pF");
    });

    it("formats negative values correctly preserving sign", () => {
      expect(formatEngineering(-15, "V")).toBe("-15.000 V");
      expect(formatEngineering(-0.0025, "A")).toBe("-2.500 mA");
    });

    it("handles NaN and Infinities gracefully", () => {
      expect(formatEngineering(NaN, "V")).toBe("NaN V");
      expect(formatEngineering(Infinity, "V")).toBe("+∞ V");
      expect(formatEngineering(-Infinity, "V")).toBe("-∞ V");
    });
  });

  describe("formatPhasorPolar", () => {
    it("formats polar phasor representation", () => {
      expect(formatPhasorPolar(10, 45, "V")).toBe("10.000 V ∠ 45.0°");
      expect(formatPhasorPolar(0.005, -90, "A")).toBe("5.000 mA ∠ -90.0°");
    });
  });

  describe("formatPhasorRect", () => {
    it("formats rectangular phasor representation with positive and negative imag parts", () => {
      expect(formatPhasorRect(5, 5, "V")).toBe("5.000 + j5.000 V");
      expect(formatPhasorRect(10, -2, "V")).toBe("10.000 - j2.000 V");
    });
  });

  describe("classifyDcPowerDirection", () => {
    it("classifies absorbing and supplying with dual threshold", () => {
      const pScale = 10; // 10 W scale -> epsP = 1e-5 W
      expect(classifyDcPowerDirection(5, pScale)).toBe("Absorbing");
      expect(classifyDcPowerDirection(-5, pScale)).toBe("Supplying");
      expect(classifyDcPowerDirection(1e-7, pScale)).toBe("Neutral");
      expect(classifyDcPowerDirection(-1e-7, pScale)).toBe("Neutral");
    });

    it("applies absolute numerical floor (1e-15 W) when pScale is zero or extremely tiny", () => {
      expect(classifyDcPowerDirection(1e-14, 0)).toBe("Absorbing");
      expect(classifyDcPowerDirection(-1e-14, 0)).toBe("Supplying");
      expect(classifyDcPowerDirection(1e-16, 0)).toBe("Neutral");
    });

    it("demonstrates documented mixed-power limitation: small power on huge scale is classified Neutral", () => {
      const pScale = 100000; // 100 kW -> epsP = 0.1 W
      expect(classifyDcPowerDirection(0.05, pScale)).toBe("Neutral"); // 50 mW classified as Neutral within tolerance
    });
  });

  describe("classifyAcPower", () => {
    it("handles zero current / idle circuits (|S| < 1e-12)", () => {
      const res = classifyAcPower(0, 0);
      expect(res.pfMag).toBeNull();
      expect(res.direction).toBe("Idle / Zero Current");
      expect(res.reactiveState).toBe("Unity");
    });

    it("computes power factor magnitude and absorbs/supplies for resistive/mixed loads", () => {
      // P = 3, Q = 4 -> |S| = 5, PF = 3/5 = 0.6
      const res = classifyAcPower(3, 4);
      expect(res.sMag).toBeCloseTo(5);
      expect(res.pfMag).toBeCloseTo(0.6);
      expect(res.direction).toBe("Absorbing");
      expect(res.reactiveState).toBe("Lagging"); // Q > 0 is inductive/lagging
    });

    it("classifies leading (capacitive) reactive power when Q < 0", () => {
      const res = classifyAcPower(4, -3);
      expect(res.sMag).toBeCloseTo(5);
      expect(res.pfMag).toBeCloseTo(0.8);
      expect(res.direction).toBe("Absorbing");
      expect(res.reactiveState).toBe("Leading");
    });

    it("classifies supplying source with negative active power", () => {
      const res = classifyAcPower(-10, 0);
      expect(res.sMag).toBeCloseTo(10);
      expect(res.pfMag).toBeCloseTo(1.0);
      expect(res.direction).toBe("Supplying");
      expect(res.reactiveState).toBe("Unity");
    });

    it("classifies purely reactive elements when active power is within relative threshold", () => {
      const res = classifyAcPower(1e-8, 10); // P is negligible compared to Q=10 (|S|=10, epsS=1e-5)
      expect(res.direction).toBe("Purely Reactive");
      expect(res.reactiveState).toBe("Lagging");
    });
  });

  describe("normalizePhaseDeg boundary behavior", () => {
    it("normalizes strictly to the (-180°, 180°] interval", () => {
      // Exact boundaries
      expect(normalizePhaseDeg(180)).toBe(180);
      expect(normalizePhaseDeg(-180)).toBe(180); // Mapped to +180°
      expect(normalizePhaseDeg(540)).toBe(180); // 540° - 360° = 180°
      expect(normalizePhaseDeg(-540)).toBe(180); // -540° + 2*360° = 180°

      // Near boundaries
      expect(normalizePhaseDeg(-179.999)).toBeCloseTo(-179.999, 4);
      expect(normalizePhaseDeg(179.999)).toBeCloseTo(179.999, 4);
      expect(normalizePhaseDeg(-180.001)).toBeCloseTo(179.999, 4);

      // Zero and sign handling
      expect(normalizePhaseDeg(0)).toBe(0);
      expect(Object.is(normalizePhaseDeg(-0), 0)).toBe(true);

      // Non-finite guards
      expect(Number.isNaN(normalizePhaseDeg(NaN))).toBe(true);
      expect(Number.isNaN(normalizePhaseDeg(Infinity))).toBe(true);
      expect(Number.isNaN(normalizePhaseDeg(-Infinity))).toBe(true);
    });
  });

  describe("calculateComplexImpedance", () => {
    it("reports Open Circuit (N/A) when current is below 1e-12 A threshold", () => {
      const res = calculateComplexImpedance(10, 0, 0, 0);
      expect(res.isOpenCircuit).toBe(true);
      expect(res.rectangularFormatted).toBe("Open Circuit (N/A)");
      expect(res.polarFormatted).toBe("Open Circuit (N/A)");
      expect(res.zMag).toBeNull();
    });

    it("computes Z = V / I accurately for resistive and reactive loads", () => {
      // V = 10 V @ 0°, I = 0.01 A @ 0° -> Z = 1000 Ω @ 0°
      const res = calculateComplexImpedance(10, 0, 0.01, 0);
      expect(res.isOpenCircuit).toBe(false);
      expect(res.r).toBeCloseTo(1000);
      expect(res.x).toBeCloseTo(0);
      expect(res.zMag).toBeCloseTo(1000);
      expect(res.phaseDeg).toBeCloseTo(0);
      expect(res.polarFormatted).toContain("1.000 kΩ ∠ 0.0°");

      // V = 10 V @ 90° (0 + j10), I = 1 A @ 0° (1 + j0) -> Z = 0 + j10 Ω (10 Ω @ 90°)
      const resInductive = calculateComplexImpedance(0, 10, 1, 0);
      expect(resInductive.r).toBeCloseTo(0);
      expect(resInductive.x).toBeCloseTo(10);
      expect(resInductive.zMag).toBeCloseTo(10);
      expect(resInductive.phaseDeg).toBeCloseTo(90);
    });

    it("handles non-finite voltage or current inputs safely", () => {
      const res = calculateComplexImpedance(NaN, 0, 1, 0);
      expect(res.isOpenCircuit).toBe(true);
      expect(res.rectangularFormatted).toBe("Open Circuit (N/A)");
    });
  });
});
