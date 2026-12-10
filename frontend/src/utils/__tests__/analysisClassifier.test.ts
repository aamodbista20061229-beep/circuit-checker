import { describe, it, expect } from "vitest";
import {
  detectRecommendedAnalysisMode,
  synthesizeTransientTimeGrid,
  qualifyRcRlCircuit,
  isIntegerStepRatio,
  computeSamplingResolutionDiagnostics,
  T_STOP_MIN_S,
  T_STOP_MAX_S,
  BASELINE_T_STOP_S,
  BASELINE_T_STEP_S,
} from "../analysisClassifier";
import { CircuitDocument, CircuitComponent, WireConnection } from "../../types/circuit";

function createMockCircuit(
  components: CircuitComponent[],
  connections: WireConnection[] = []
): CircuitDocument {
  return {
    schema_version: "1.0",
    circuit_id: "test-circuit",
    metadata: { name: "Test Circuit" },
    components,
    connections,
    junctions: [],
    analysis: {
      mode: "dc",
      ac_frequency_hz: null,
      t_stop_s: null,
      t_step_s: null,
    },
  };
}

describe("analysisClassifier — Pure Analysis Mode Classifier", () => {
  it("classifies empty circuit as passive_zero with recommended mode dc", () => {
    const circuit = createMockCircuit([]);
    const result = detectRecommendedAnalysisMode(circuit);
    expect(result.detectedMode).toBe("passive_zero");
    expect(result.recommendedMode).toBe("dc");
    expect(result.transientGrid.isBaselineFallback).toBe(true);
  });

  it("classifies circuit with only DC voltage source as dc with recommended mode dc", () => {
    const circuit = createMockCircuit([
      {
        id: "v1",
        designator: "V1",
        type: "dc_voltage_source",
        parameters: { voltage: 5 },
        terminals: [
          { id: "p", name: "+", order: 0 },
          { id: "n", name: "-", order: 1 },
        ],
        visual: null,
      },
      {
        id: "r1",
        designator: "R1",
        type: "resistor",
        parameters: { resistance: 1000 },
        terminals: [
          { id: "1", name: "1", order: 0 },
          { id: "2", name: "2", order: 1 },
        ],
        visual: null,
      },
    ]);
    const result = detectRecommendedAnalysisMode(circuit);
    expect(result.detectedMode).toBe("dc");
    expect(result.recommendedMode).toBe("dc");
  });

  it("classifies circuit with single AC source as ac with recommended mode ac", () => {
    const circuit = createMockCircuit([
      {
        id: "v_ac",
        designator: "V_AC1",
        type: "ac_voltage_source",
        parameters: { amplitude: 5, frequency: 1000, phase_deg: 0, dc_offset: 0 },
        terminals: [
          { id: "p", name: "+", order: 0 },
          { id: "n", name: "-", order: 1 },
        ],
        visual: null,
      },
    ]);
    const result = detectRecommendedAnalysisMode(circuit);
    expect(result.detectedMode).toBe("ac");
    expect(result.recommendedMode).toBe("ac");
    expect(result.commonFrequencyHz).toBe(1000);
    expect(result.transientGrid.samplingDiagnostics.fastWaveStatus).toBe("adequate");
    expect(result.transientGrid.samplingDiagnostics.slowWaveStatus).toBe("adequate");
  });

  it("classifies multiple AC sources with uniform frequency as ac", () => {
    const circuit = createMockCircuit([
      {
        id: "v_ac1",
        designator: "V_AC1",
        type: "ac_voltage_source",
        parameters: { amplitude: 5, frequency: 1000, phase_deg: 0, dc_offset: 0 },
        terminals: [
          { id: "p", name: "+", order: 0 },
          { id: "n", name: "-", order: 1 },
        ],
        visual: null,
      },
      {
        id: "v_ac2",
        designator: "V_AC2",
        type: "ac_voltage_source",
        parameters: { amplitude: 10, frequency: 1000.0000001, phase_deg: 45, dc_offset: 0 },
        terminals: [
          { id: "p", name: "+", order: 0 },
          { id: "n", name: "-", order: 1 },
        ],
        visual: null,
      },
    ]);
    const result = detectRecommendedAnalysisMode(circuit);
    expect(result.detectedMode).toBe("ac");
    expect(result.recommendedMode).toBe("ac");
    expect(result.commonFrequencyHz).toBe(1000);
  });

  it("classifies multiple AC sources with conflicting frequencies as multi_freq_ac and recommends transient", () => {
    const circuit = createMockCircuit([
      {
        id: "v_ac1",
        designator: "V_AC1",
        type: "ac_voltage_source",
        parameters: { amplitude: 5, frequency: 60, phase_deg: 0, dc_offset: 0 },
        terminals: [
          { id: "p", name: "+", order: 0 },
          { id: "n", name: "-", order: 1 },
        ],
        visual: null,
      },
      {
        id: "v_ac2",
        designator: "V_AC2",
        type: "ac_voltage_source",
        parameters: { amplitude: 1, frequency: 1000, phase_deg: 0, dc_offset: 0 },
        terminals: [
          { id: "p", name: "+", order: 0 },
          { id: "n", name: "-", order: 1 },
        ],
        visual: null,
      },
    ]);
    const result = detectRecommendedAnalysisMode(circuit);
    expect(result.detectedMode).toBe("multi_freq_ac");
    expect(result.recommendedMode).toBe("transient");
    expect(result.commonFrequencyHz).toBeNull();
    expect(result.sourceFrequenciesHz).toEqual([60, 1000]);
  });

  it("classifies mixed DC and AC sources as mixed and recommends transient", () => {
    const circuit = createMockCircuit([
      {
        id: "v_dc",
        designator: "V1",
        type: "dc_voltage_source",
        parameters: { voltage: 12 },
        terminals: [
          { id: "p", name: "+", order: 0 },
          { id: "n", name: "-", order: 1 },
        ],
        visual: null,
      },
      {
        id: "v_ac",
        designator: "V_AC1",
        type: "ac_voltage_source",
        parameters: { amplitude: 2, frequency: 1000, phase_deg: 0, dc_offset: 0 },
        terminals: [
          { id: "p", name: "+", order: 0 },
          { id: "n", name: "-", order: 1 },
        ],
        visual: null,
      },
    ]);
    const result = detectRecommendedAnalysisMode(circuit);
    expect(result.detectedMode).toBe("mixed");
    expect(result.recommendedMode).toBe("transient");
  });

  it("classifies passive circuit with capacitor initial_voltage as passive_ic and recommends transient", () => {
    const circuit = createMockCircuit([
      {
        id: "c1",
        designator: "C1",
        type: "capacitor",
        parameters: { capacitance: 1e-6, initial_voltage: 5.0 },
        terminals: [
          { id: "1", name: "1", order: 0 },
          { id: "2", name: "2", order: 1 },
        ],
        visual: null,
      },
      {
        id: "r1",
        designator: "R1",
        type: "resistor",
        parameters: { resistance: 1000 },
        terminals: [
          { id: "1", name: "1", order: 0 },
          { id: "2", name: "2", order: 1 },
        ],
        visual: null,
      },
    ]);
    const result = detectRecommendedAnalysisMode(circuit);
    expect(result.detectedMode).toBe("passive_ic");
    expect(result.recommendedMode).toBe("transient");
  });

  it("classifies passive circuit with inductor initial_current as passive_ic and recommends transient", () => {
    const circuit = createMockCircuit([
      {
        id: "l1",
        designator: "L1",
        type: "inductor",
        parameters: { inductance: 1e-3, initial_current: 0.1 },
        terminals: [
          { id: "1", name: "1", order: 0 },
          { id: "2", name: "2", order: 1 },
        ],
        visual: null,
      },
    ]);
    const result = detectRecommendedAnalysisMode(circuit);
    expect(result.detectedMode).toBe("passive_ic");
    expect(result.recommendedMode).toBe("transient");
  });
});

describe("analysisClassifier — RC/RL Qualification Under Small-Signal Source Deactivation", () => {
  it("qualifies a closed parallel RC loop and synthesizes exact tau grid", () => {
    const circuit = createMockCircuit(
      [
        {
          id: "c1",
          designator: "C1",
          type: "capacitor",
          parameters: { capacitance: 1e-6, initial_voltage: 5.0 },
          terminals: [
            { id: "1", name: "1", order: 0 },
            { id: "2", name: "2", order: 1 },
          ],
          visual: null,
        },
        {
          id: "r1",
          designator: "R1",
          type: "resistor",
          parameters: { resistance: 1000 },
          terminals: [
            { id: "1", name: "1", order: 0 },
            { id: "2", name: "2", order: 1 },
          ],
          visual: null,
        },
      ],
      [
        {
          id: "w1",
          source: { kind: "terminal", component_id: "c1", terminal_id: "1" },
          target: { kind: "terminal", component_id: "r1", terminal_id: "1" },
          waypoints: [],
        },
        {
          id: "w2",
          source: { kind: "terminal", component_id: "c1", terminal_id: "2" },
          target: { kind: "terminal", component_id: "r1", terminal_id: "2" },
          waypoints: [],
        },
      ]
    );

    const qualification = qualifyRcRlCircuit(circuit);
    expect(qualification.isQualified).toBe(true);
    expect(qualification.tauType).toBe("RC");
    expect(qualification.timeConstant).toBeCloseTo(0.001, 10); // tau = 1k * 1uF = 1 ms

    const grid = synthesizeTransientTimeGrid(circuit);
    expect(grid.isQualifiedRcRl).toBe(true);
    expect(grid.timeConstant).toBeCloseTo(0.001, 10);
    expect(grid.t_stop_s).toBeCloseTo(0.005, 10); // 5 tau = 5 ms
    expect(grid.stepCount).toBe(500);
    expect(grid.t_step_s).toBeCloseTo(0.00001, 10);
    expect(isIntegerStepRatio(grid.t_stop_s, grid.t_step_s)).toBe(true);
  });

  it("qualifies series RL loop through a deactivated DC voltage source (short circuit)", () => {
    const circuit = createMockCircuit(
      [
        {
          id: "v1",
          designator: "V1",
          type: "dc_voltage_source",
          parameters: { voltage: 10 },
          terminals: [
            { id: "p", name: "+", order: 0 },
            { id: "n", name: "-", order: 1 },
          ],
          visual: null,
        },
        {
          id: "r1",
          designator: "R1",
          type: "resistor",
          parameters: { resistance: 100 },
          terminals: [
            { id: "1", name: "1", order: 0 },
            { id: "2", name: "2", order: 1 },
          ],
          visual: null,
        },
        {
          id: "l1",
          designator: "L1",
          type: "inductor",
          parameters: { inductance: 10e-3, initial_current: 0.05 },
          terminals: [
            { id: "1", name: "1", order: 0 },
            { id: "2", name: "2", order: 1 },
          ],
          visual: null,
        },
      ],
      [
        // Loop: V1(+) -> R1(1), R1(2) -> L1(1), L1(2) -> V1(-)
        {
          id: "w1",
          source: { kind: "terminal", component_id: "v1", terminal_id: "p" },
          target: { kind: "terminal", component_id: "r1", terminal_id: "1" },
          waypoints: [],
        },
        {
          id: "w2",
          source: { kind: "terminal", component_id: "r1", terminal_id: "2" },
          target: { kind: "terminal", component_id: "l1", terminal_id: "1" },
          waypoints: [],
        },
        {
          id: "w3",
          source: { kind: "terminal", component_id: "l1", terminal_id: "2" },
          target: { kind: "terminal", component_id: "v1", terminal_id: "n" },
          waypoints: [],
        },
      ]
    );

    // In deactivated network, V1(+) and V1(-) are shorted together!
    // So R1(1) connects to L1(2) through the short, and R1(2) connects to L1(1).
    // Exactly 1 resistor connected across 1 inductor.
    const qualification = qualifyRcRlCircuit(circuit);
    expect(qualification.isQualified).toBe(true);
    expect(qualification.tauType).toBe("RL");
    expect(qualification.timeConstant).toBeCloseTo(10e-3 / 100, 10); // 0.1 ms
  });

  it("rejects circuit with multiple resistors and falls back to baseline grid", () => {
    const circuit = createMockCircuit([
      {
        id: "c1",
        designator: "C1",
        type: "capacitor",
        parameters: { capacitance: 1e-6, initial_voltage: 5.0 },
        terminals: [
          { id: "1", name: "1", order: 0 },
          { id: "2", name: "2", order: 1 },
        ],
        visual: null,
      },
      {
        id: "r1",
        designator: "R1",
        type: "resistor",
        parameters: { resistance: 1000 },
        terminals: [
          { id: "1", name: "1", order: 0 },
          { id: "2", name: "2", order: 1 },
        ],
        visual: null,
      },
      {
        id: "r2",
        designator: "R2",
        type: "resistor",
        parameters: { resistance: 2000 },
        terminals: [
          { id: "1", name: "1", order: 0 },
          { id: "2", name: "2", order: 1 },
        ],
        visual: null,
      },
    ]);

    const qualification = qualifyRcRlCircuit(circuit);
    expect(qualification.isQualified).toBe(false);

    const grid = synthesizeTransientTimeGrid(circuit);
    expect(grid.isQualifiedRcRl).toBe(false);
    expect(grid.isBaselineFallback).toBe(true);
    expect(grid.t_stop_s).toBe(BASELINE_T_STOP_S);
    expect(grid.t_step_s).toBe(BASELINE_T_STEP_S);
  });

  it("rejects degenerate shorted capacitor and falls back to baseline", () => {
    const circuit = createMockCircuit(
      [
        {
          id: "c1",
          designator: "C1",
          type: "capacitor",
          parameters: { capacitance: 1e-6, initial_voltage: 5.0 },
          terminals: [
            { id: "1", name: "1", order: 0 },
            { id: "2", name: "2", order: 1 },
          ],
          visual: null,
        },
        {
          id: "r1",
          designator: "R1",
          type: "resistor",
          parameters: { resistance: 1000 },
          terminals: [
            { id: "1", name: "1", order: 0 },
            { id: "2", name: "2", order: 1 },
          ],
          visual: null,
        },
      ],
      [
        // Wire directly shorting capacitor terminals 1 and 2
        {
          id: "short_wire",
          source: { kind: "terminal", component_id: "c1", terminal_id: "1" },
          target: { kind: "terminal", component_id: "c1", terminal_id: "2" },
          waypoints: [],
        },
      ]
    );

    const qualification = qualifyRcRlCircuit(circuit);
    expect(qualification.isQualified).toBe(false);
    expect(qualification.reason).toContain("shorted");
  });

  it("rejects disconnected/open circuit and falls back to baseline", () => {
    const circuit = createMockCircuit([
      {
        id: "c1",
        designator: "C1",
        type: "capacitor",
        parameters: { capacitance: 1e-6, initial_voltage: 5.0 },
        terminals: [
          { id: "1", name: "1", order: 0 },
          { id: "2", name: "2", order: 1 },
        ],
        visual: null,
      },
      {
        id: "r1",
        designator: "R1",
        type: "resistor",
        parameters: { resistance: 1000 },
        terminals: [
          { id: "1", name: "1", order: 0 },
          { id: "2", name: "2", order: 1 },
        ],
        visual: null,
      },
    ]); // No wires connecting them

    const qualification = qualifyRcRlCircuit(circuit);
    expect(qualification.isQualified).toBe(false);
    expect(qualification.reason).toContain("not connected across");
  });
});

describe("analysisClassifier — Numerical Safety & Transient Grid Boundaries", () => {
  it("enforces observation window limits (T_STOP_MIN_S and T_STOP_MAX_S)", () => {
    // Ultra high frequency: 10 GHz -> raw t_stop = 5 / 10e9 = 0.5 ns < 1 ns
    const circuitHigh = createMockCircuit([
      {
        id: "v_ac",
        designator: "V1",
        type: "ac_voltage_source",
        parameters: { amplitude: 1, frequency: 10e9, phase_deg: 0, dc_offset: 0 },
        terminals: [
          { id: "1", name: "1", order: 0 },
          { id: "2", name: "2", order: 1 },
        ],
        visual: null,
      },
    ]);
    const gridHigh = synthesizeTransientTimeGrid(circuitHigh);
    expect(gridHigh.t_stop_s).toBe(T_STOP_MIN_S); // Clamped to 1 ns

    // Ultra low frequency: 0.01 Hz -> raw t_stop = 5 / 0.01 = 500 s > 100 s
    const circuitLow = createMockCircuit([
      {
        id: "v_ac",
        designator: "V1",
        type: "ac_voltage_source",
        parameters: { amplitude: 1, frequency: 0.01, phase_deg: 0, dc_offset: 0 },
        terminals: [
          { id: "1", name: "1", order: 0 },
          { id: "2", name: "2", order: 1 },
        ],
        visual: null,
      },
    ]);
    const gridLow = synthesizeTransientTimeGrid(circuitLow);
    expect(gridLow.t_stop_s).toBe(T_STOP_MAX_S); // Clamped to 100 s
  });

  it("guarantees integer step ratio matching backend math.isclose contract", () => {
    expect(isIntegerStepRatio(0.01, 0.0001)).toBe(true);
    expect(isIntegerStepRatio(1.0, 0.001)).toBe(true);
    expect(isIntegerStepRatio(0.005, 0.00001)).toBe(true);
    expect(isIntegerStepRatio(10.0, 3.0)).toBe(false); // non-integer ratio
    expect(isIntegerStepRatio(0.001, 0.01)).toBe(false); // t_step > t_stop
    expect(isIntegerStepRatio(0, 0.001)).toBe(false);
    expect(isIntegerStepRatio(0.01, -0.001)).toBe(false);
  });
});

describe("analysisClassifier — 9-State Sampling Resolution Diagnostics Matrix", () => {
  it("State 1: adequate / adequate -> Balanced Sampling (normal)", () => {
    // K = 100, M_slow = 5
    const diag = computeSamplingResolutionDiagnostics(0.05, 0.00001, 100, 1000);
    expect(diag.fastWaveStatus).toBe("adequate");
    expect(diag.slowWaveStatus).toBe("adequate");
    expect(diag.statusLevel).toBe("normal");
    expect(diag.badgeTitle).toBe("Balanced Sampling");
  });

  it("State 2: adequate / shortened -> Shortened Observation (warning)", () => {
    // K = 50, M_slow = 2
    const diag = computeSamplingResolutionDiagnostics(0.02, 0.00002, 100, 1000);
    expect(diag.fastWaveStatus).toBe("adequate");
    expect(diag.slowWaveStatus).toBe("shortened");
    expect(diag.statusLevel).toBe("warning");
    expect(diag.badgeTitle).toBe("Shortened Observation");
  });

  it("State 3: adequate / truncated -> Truncated Slow Wave (warning)", () => {
    // K = 50, M_slow = 0.5
    const diag = computeSamplingResolutionDiagnostics(0.005, 0.00002, 100, 1000);
    expect(diag.fastWaveStatus).toBe("adequate");
    expect(diag.slowWaveStatus).toBe("truncated");
    expect(diag.statusLevel).toBe("warning");
    expect(diag.badgeTitle).toBe("Truncated Slow Wave");
  });

  it("State 4: reduced / adequate -> Reduced Sampling Resolution (warning)", () => {
    // K = 20, M_slow = 5
    const diag = computeSamplingResolutionDiagnostics(0.05, 0.00005, 100, 1000);
    expect(diag.fastWaveStatus).toBe("reduced");
    expect(diag.slowWaveStatus).toBe("adequate");
    expect(diag.statusLevel).toBe("warning");
    expect(diag.badgeTitle).toBe("Reduced Sampling Resolution");
  });

  it("State 5: reduced / shortened -> Reduced Resolution & Shortened Window (warning)", () => {
    // K = 15, M_slow = 3
    const diag = computeSamplingResolutionDiagnostics(0.03, 0.00006666666666666667, 100, 1000);
    expect(diag.fastWaveStatus).toBe("reduced");
    expect(diag.slowWaveStatus).toBe("shortened");
    expect(diag.statusLevel).toBe("warning");
    expect(diag.badgeTitle).toBe("Reduced Resolution & Shortened Window");
  });

  it("State 6: reduced / truncated -> Reduced Resolution & Truncated Window (warning)", () => {
    // K = 15, M_slow = 0.8
    const diag = computeSamplingResolutionDiagnostics(0.008, 0.00006666666666666667, 100, 1000);
    expect(diag.fastWaveStatus).toBe("reduced");
    expect(diag.slowWaveStatus).toBe("truncated");
    expect(diag.statusLevel).toBe("warning");
    expect(diag.badgeTitle).toBe("Reduced Resolution & Truncated Window");
  });

  it("State 7: severe / adequate -> Fast-Wave Aliasing Risk (caution)", () => {
    // K = 5, M_slow = 5
    const diag = computeSamplingResolutionDiagnostics(0.05, 0.0002, 100, 1000);
    expect(diag.fastWaveStatus).toBe("severe");
    expect(diag.slowWaveStatus).toBe("adequate");
    expect(diag.statusLevel).toBe("caution");
    expect(diag.badgeTitle).toBe("Fast-Wave Aliasing Risk");
  });

  it("State 8: severe / shortened -> Severe Aliasing & Shortened Window (caution)", () => {
    // K = 5, M_slow = 2
    const diag = computeSamplingResolutionDiagnostics(0.02, 0.0002, 100, 1000);
    expect(diag.fastWaveStatus).toBe("severe");
    expect(diag.slowWaveStatus).toBe("shortened");
    expect(diag.statusLevel).toBe("caution");
    expect(diag.badgeTitle).toBe("Severe Aliasing & Shortened Window");
  });

  it("State 9: severe / truncated -> Critical Resolution Mismatch (caution)", () => {
    // K = 5, M_slow = 0.5
    const diag = computeSamplingResolutionDiagnostics(0.005, 0.0002, 100, 1000);
    expect(diag.fastWaveStatus).toBe("severe");
    expect(diag.slowWaveStatus).toBe("truncated");
    expect(diag.statusLevel).toBe("caution");
    expect(diag.badgeTitle).toBe("Critical Resolution Mismatch");
  });
});
