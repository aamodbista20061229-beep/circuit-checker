import { describe, it, expect } from "vitest";
import {
  buildSimulateRequestPayload,
} from "../serialization";
import type { CircuitDocument, AnalysisConfig } from "../../types/circuit";

function createBaseCircuit(analysis: AnalysisConfig): CircuitDocument {
  return {
    schema_version: "1.0",
    circuit_id: "test_circuit_14c",
    metadata: {
      name: "Test Circuit 14C",
      description: "Serialization Parity Test",
    },
    components: [
      {
        id: "V1",
        designator: "V1",
        type: "ac_voltage_source",
        parameters: { amplitude: 5, frequency: 1000, phase_deg: 0, dc_offset: 0 },
        terminals: [
          { id: "V1_1", name: "pos", order: 0 },
          { id: "V1_2", name: "neg", order: 1 },
        ],
        visual: { position: { x: 100, y: 100 }, rotation: 0, label_visible: true },
      },
    ],
    connections: [],
    junctions: [],
    analysis,
  };
}

describe("Task 14C Phase 2: Serialization Parity & Faithfulness", () => {
  it("enforces strict value parity between root payload.analysis and nested payload.circuit.analysis in AC mode", () => {
    const circuit = createBaseCircuit({
      mode: "ac",
      ac_frequency_hz: 2500,
      t_stop_s: null,
      t_step_s: null,
    });

    const payload = buildSimulateRequestPayload({ circuit });

    expect(payload.analysis).toEqual({
      mode: "ac",
      ac_frequency_hz: 2500,
      t_stop_s: null,
      t_step_s: null,
    });

    expect(payload.circuit.analysis).toEqual(payload.analysis);
  });

  it("propagates explicit analysis override to BOTH root payload.analysis and nested payload.circuit.analysis", () => {
    // Document is in DC mode
    const circuit = createBaseCircuit({
      mode: "dc",
      ac_frequency_hz: null,
      t_stop_s: null,
      t_step_s: null,
    });

    // Caller overrides with AC analysis at 50 kHz
    const overrideAnalysis: AnalysisConfig = {
      mode: "ac",
      ac_frequency_hz: 50000,
      t_stop_s: null,
      t_step_s: null,
    };

    const payload = buildSimulateRequestPayload({
      circuit,
      analysis: overrideAnalysis,
    });

    expect(payload.analysis).toEqual({
      mode: "ac",
      ac_frequency_hz: 50000,
      t_stop_s: null,
      t_step_s: null,
    });
    expect(payload.circuit.analysis).toEqual(payload.analysis);
  });

  it("never synthesizes fallback default frequencies during serialization when ac_frequency_hz is null, zero, negative, or invalid", () => {
    // Null frequency in AC mode
    const nullCircuit = createBaseCircuit({
      mode: "ac",
      ac_frequency_hz: null as unknown as number,
      t_stop_s: null,
      t_step_s: null,
    });
    const nullPayload = buildSimulateRequestPayload({ circuit: nullCircuit });
    expect(nullPayload.analysis.ac_frequency_hz).toBeNull();
    expect(nullPayload.circuit.analysis.ac_frequency_hz).toBeNull();

    // Zero frequency
    const zeroCircuit = createBaseCircuit({
      mode: "ac",
      ac_frequency_hz: 0,
      t_stop_s: null,
      t_step_s: null,
    });
    const zeroPayload = buildSimulateRequestPayload({ circuit: zeroCircuit });
    expect(zeroPayload.analysis.ac_frequency_hz).toBe(0);
    expect(zeroPayload.circuit.analysis.ac_frequency_hz).toBe(0);

    // Negative frequency
    const negCircuit = createBaseCircuit({
      mode: "ac",
      ac_frequency_hz: -100,
      t_stop_s: null,
      t_step_s: null,
    });
    const negPayload = buildSimulateRequestPayload({ circuit: negCircuit });
    expect(negPayload.analysis.ac_frequency_hz).toBe(-100);
    expect(negPayload.circuit.analysis.ac_frequency_hz).toBe(-100);

    // NaN frequency
    const nanCircuit = createBaseCircuit({
      mode: "ac",
      ac_frequency_hz: NaN,
      t_stop_s: null,
      t_step_s: null,
    });
    const nanPayload = buildSimulateRequestPayload({ circuit: nanCircuit });
    expect(nanPayload.analysis.ac_frequency_hz).toBeNaN();
    expect(nanPayload.circuit.analysis.ac_frequency_hz).toBeNaN();
  });

  it("strictly clears ac_frequency_hz in DC and Transient modes across root and nested analysis", () => {
    // Circuit with lingering ac_frequency_hz in DC mode
    const dcCircuit = createBaseCircuit({
      mode: "dc",
      ac_frequency_hz: 1000,
      t_stop_s: null,
      t_step_s: null,
    });
    const dcPayload = buildSimulateRequestPayload({ circuit: dcCircuit });
    expect(dcPayload.analysis).toEqual({
      mode: "dc",
      ac_frequency_hz: null,
      t_stop_s: null,
      t_step_s: null,
    });
    expect(dcPayload.circuit.analysis).toEqual(dcPayload.analysis);

    // Circuit with lingering ac_frequency_hz in Transient mode
    const transientCircuit = createBaseCircuit({
      mode: "transient",
      ac_frequency_hz: 1000,
      t_stop_s: 0.01,
      t_step_s: 0.0001,
    });
    const transientPayload = buildSimulateRequestPayload({ circuit: transientCircuit });
    expect(transientPayload.analysis).toEqual({
      mode: "transient",
      ac_frequency_hz: null,
      t_stop_s: 0.01,
      t_step_s: 0.0001,
    });
    expect(transientPayload.circuit.analysis).toEqual(transientPayload.analysis);
  });

  it("faithfully preserves component parameters and structures without altering physical source frequencies", () => {
    const circuit: CircuitDocument = {
      schema_version: "1.0",
      circuit_id: "multi_source_circuit",
      metadata: { name: "Multi Source", description: null },
      components: [
        {
          id: "V1",
          designator: "V1",
          type: "ac_voltage_source",
          parameters: { amplitude: 10, frequency: 1000, phase_deg: 0, dc_offset: 0 },
          terminals: [{ id: "V1_1", name: "pos", order: 0 }, { id: "V1_2", name: "neg", order: 1 }],
          visual: null,
        },
        {
          id: "I1",
          designator: "I1",
          type: "ac_current_source",
          parameters: { amplitude: 0.05, frequency: 500, phase_deg: 90, dc_offset: 0 },
          terminals: [{ id: "I1_1", name: "1", order: 0 }, { id: "I1_2", name: "2", order: 1 }],
          visual: null,
        },
      ],
      connections: [],
      junctions: [],
      analysis: {
        mode: "ac",
        ac_frequency_hz: 1000,
        t_stop_s: null,
        t_step_s: null,
      },
    };

    const payload = buildSimulateRequestPayload({ circuit });
    // Physical frequencies must NOT be modified or normalized by serialization
    expect((payload.circuit.components[0].parameters as any).frequency).toBe(1000);
    expect((payload.circuit.components[1].parameters as any).frequency).toBe(500);
  });
});
