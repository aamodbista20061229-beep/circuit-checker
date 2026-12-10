import { describe, it, expect } from "vitest";
import {
  createEmptyCircuitDocument,
  createDefaultComponent,
  areFrequenciesEqual,
  componentToDisplayParams,
  applyDisplayParamsToComponent,
} from "../circuitAdapter";
import type { AnalysisConfig } from "../../types/circuit";

describe("circuitAdapter — Task 14C Phase 1 Frequency Invariants and Defaults", () => {
  describe("createEmptyCircuitDocument", () => {
    it("initializes an empty circuit document in valid DC mode with null AC and transient parameters", () => {
      const doc = createEmptyCircuitDocument("Empty Test");
      expect(doc.metadata.name).toBe("Empty Test");
      expect(doc.analysis.mode).toBe("dc");
      expect(doc.analysis.ac_frequency_hz).toBeNull();
      expect(doc.analysis.t_stop_s).toBeNull();
      expect(doc.analysis.t_step_s).toBeNull();
      expect(doc.components).toEqual([]);
      expect(doc.connections).toEqual([]);
      expect(doc.junctions).toEqual([]);
    });
  });

  describe("areFrequenciesEqual", () => {
    it("returns true for identical frequencies", () => {
      expect(areFrequenciesEqual(1000, 1000)).toBe(true);
      expect(areFrequenciesEqual(50, 50)).toBe(true);
    });

    it("evaluates frequencies within relative and absolute tolerance", () => {
      // Relative tolerance at 1000 Hz: tol = max(1e-6, 1e-6 * 1000) = 0.001 Hz (1 mHz)
      expect(areFrequenciesEqual(1000, 1000 + 1e-4)).toBe(true);
      expect(areFrequenciesEqual(1000, 1000.01)).toBe(false);

      // Relative tolerance at high frequencies (1 MHz: tol = 1e-6 * 1e6 = 1 Hz)
      expect(areFrequenciesEqual(1e6, 1e6 + 0.5)).toBe(true);
      expect(areFrequenciesEqual(1e6, 1e6 + 2.0)).toBe(false);

      // 10 MHz: tol = 10 Hz
      expect(areFrequenciesEqual(1e7, 1e7 + 5)).toBe(true);
      expect(areFrequenciesEqual(1e7, 1e7 + 15)).toBe(false);
    });

    it("returns false for non-finite and NaN values", () => {
      expect(areFrequenciesEqual(NaN, 1000)).toBe(false);
      expect(areFrequenciesEqual(1000, NaN)).toBe(false);
      expect(areFrequenciesEqual(Infinity, 1000)).toBe(false);
      expect(areFrequenciesEqual(Infinity, Infinity)).toBe(false);
      expect(areFrequenciesEqual(-Infinity, -Infinity)).toBe(false);
    });
  });

  describe("createDefaultComponent AC source frequency initialization", () => {
    it("defaults AC voltage source physical frequency to 1000 Hz outside AC mode", () => {
      const vac = createDefaultComponent("AC_VOLTAGE_SOURCE", { x: 10, y: 20 }, []);
      expect(vac.type).toBe("ac_voltage_source");
      if (vac.type === "ac_voltage_source") {
        expect(vac.parameters.frequency).toBe(1000);
        expect(vac.parameters.amplitude).toBe(5);
        expect(vac.parameters.phase_deg).toBe(0);
      }
    });

    it("defaults AC current source physical frequency to 1000 Hz outside AC mode", () => {
      const iac = createDefaultComponent("AC_CURRENT_SOURCE", { x: 10, y: 20 }, []);
      expect(iac.type).toBe("ac_current_source");
      if (iac.type === "ac_current_source") {
        expect(iac.parameters.frequency).toBe(1000);
        expect(iac.parameters.amplitude).toBe(0.01);
        expect(iac.parameters.phase_deg).toBe(0);
      }
    });

    it("inherits active AC analysis frequency when placed with active AC analysis context", () => {
      const acContext: AnalysisConfig = {
        mode: "ac",
        ac_frequency_hz: 2500,
        t_stop_s: null,
        t_step_s: null,
      };

      const vac = createDefaultComponent(
        "AC_VOLTAGE_SOURCE",
        { x: 0, y: 0 },
        [],
        undefined,
        0,
        acContext,
      );
      const iac = createDefaultComponent(
        "AC_CURRENT_SOURCE",
        { x: 0, y: 0 },
        [],
        undefined,
        0,
        acContext,
      );

      if (vac.type === "ac_voltage_source") {
        expect(vac.parameters.frequency).toBe(2500);
      }
      if (iac.type === "ac_current_source") {
        expect(iac.parameters.frequency).toBe(2500);
      }
    });

    it("falls back to 1000 Hz if analysisContext has non-positive or non-finite ac_frequency_hz", () => {
      const nullFreqContext: AnalysisConfig = {
        mode: "ac",
        ac_frequency_hz: null as unknown as number,
        t_stop_s: null,
        t_step_s: null,
      };
      const zeroFreqContext: AnalysisConfig = {
        mode: "ac",
        ac_frequency_hz: 0,
        t_stop_s: null,
        t_step_s: null,
      };
      const nanFreqContext: AnalysisConfig = {
        mode: "ac",
        ac_frequency_hz: NaN,
        t_stop_s: null,
        t_step_s: null,
      };

      const vacNull = createDefaultComponent("AC_VOLTAGE_SOURCE", { x: 0, y: 0 }, [], undefined, 0, nullFreqContext);
      const vacZero = createDefaultComponent("AC_VOLTAGE_SOURCE", { x: 0, y: 0 }, [], undefined, 0, zeroFreqContext);
      const vacNan = createDefaultComponent("AC_VOLTAGE_SOURCE", { x: 0, y: 0 }, [], undefined, 0, nanFreqContext);

      if (vacNull.type === "ac_voltage_source") expect(vacNull.parameters.frequency).toBe(1000);
      if (vacZero.type === "ac_voltage_source") expect(vacZero.parameters.frequency).toBe(1000);
      if (vacNan.type === "ac_voltage_source") expect(vacNan.parameters.frequency).toBe(1000);
    });

    it("falls back to 1000 Hz if analysisContext is in DC or transient mode even if ac_frequency_hz is set", () => {
      const dcContext: AnalysisConfig = {
        mode: "dc",
        ac_frequency_hz: 400,
        t_stop_s: null,
        t_step_s: null,
      };
      const vacDc = createDefaultComponent("AC_VOLTAGE_SOURCE", { x: 0, y: 0 }, [], undefined, 0, dcContext);
      if (vacDc.type === "ac_voltage_source") {
        expect(vacDc.parameters.frequency).toBe(1000);
      }
    });
  });

  describe("componentToDisplayParams & applyDisplayParamsToComponent", () => {
    it("round-trips AC source frequency and amplitude correctly", () => {
      const vac = createDefaultComponent("AC_VOLTAGE_SOURCE", { x: 0, y: 0 }, []);
      const displayParams = componentToDisplayParams(vac);
      expect(displayParams.value).toBe(5);
      expect(displayParams.unit).toBe("V");
      expect(displayParams.secondaryValue).toBe(1000);
      expect(displayParams.secondaryUnit).toBe("Hz");

      const modified = applyDisplayParamsToComponent(vac, {
        value: 12,
        unit: "V",
        secondaryValue: 50,
        secondaryUnit: "kHz",
        phase: 45,
      });

      if (modified.type === "ac_voltage_source") {
        expect(modified.parameters.amplitude).toBe(12);
        expect(modified.parameters.frequency).toBe(50000);
        expect(modified.parameters.phase_deg).toBe(45);
      }
    });
  });
});
