import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getApiBaseUrl,
  setApiBaseUrl,
  simulateCircuit,
  validateCircuit,
} from "../simulationApi";
import { SimulationApiError } from "../errors";
import type { CircuitDocument } from "../../types/circuit";

function createMockCircuit(): CircuitDocument {
  return {
    schema_version: "1.0",
    circuit_id: "test_dc_divider",
    metadata: {
      name: "DC Voltage Divider",
      description: "Test circuit for simulation API client",
    },
    components: [
      {
        id: "V1",
        designator: "V1",
        type: "dc_voltage_source",
        parameters: { voltage: 10.0 },
        terminals: [
          { id: "V1_1", name: "1", order: 0 },
          { id: "V1_2", name: "2", order: 1 },
        ],
        visual: { position: { x: 100, y: 100 }, rotation: 0, label_visible: true },
      },
      {
        id: "R1",
        designator: "R1",
        type: "resistor",
        parameters: { resistance: 1000.0 },
        terminals: [
          { id: "R1_1", name: "1", order: 0 },
          { id: "R1_2", name: "2", order: 1 },
        ],
        visual: { position: { x: 200, y: 100 }, rotation: 0, label_visible: true },
      },
      {
        id: "GND1",
        designator: "GND1",
        type: "ground",
        parameters: {},
        terminals: [{ id: "g", name: "gnd", order: 0 }],
        visual: { position: { x: 200, y: 200 }, rotation: 0, label_visible: true },
      },
    ],
    connections: [
      {
        id: "w1",
        source: { kind: "terminal", component_id: "V1", terminal_id: "V1_1" },
        target: { kind: "terminal", component_id: "R1", terminal_id: "R1_1" },
        waypoints: [],
      },
      {
        id: "w2",
        source: { kind: "terminal", component_id: "R1", terminal_id: "R1_2" },
        target: { kind: "terminal", component_id: "GND1", terminal_id: "g" },
        waypoints: [],
      },
      {
        id: "w3",
        source: { kind: "terminal", component_id: "V1", terminal_id: "V1_2" },
        target: { kind: "terminal", component_id: "GND1", terminal_id: "g" },
        waypoints: [],
      },
    ],
    junctions: [],
    analysis: {
      mode: "dc",
      ac_frequency_hz: null,
      t_stop_s: null,
      t_step_s: null,
    },
  };
}

describe("simulationApi client", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setApiBaseUrl("");
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setApiBaseUrl("");
  });

  it("1. calls correct request URL and HTTP method for simulateCircuit", async () => {
    const mockResponse = {
      run_id: "run-123",
      project_id: null,
      revision: null,
      mode: "dc",
      status: "completed",
      result: {
        circuit_id: "test_dc_divider",
        node_voltages: { n0: 0, n1: 10 },
      },
      error: null,
      verification: null,
      created_at: "2026-12-08T20:00:00Z",
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => mockResponse,
    });
    globalThis.fetch = fetchMock;

    const circuit = createMockCircuit();
    const res = await simulateCircuit({ circuit });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [callUrl, callOptions] = fetchMock.mock.calls[0];
    expect(callUrl).toBe("/api/v1/circuits/simulate");
    expect(callOptions.method).toBe("POST");
    expect(callOptions.headers).toEqual({
      "Content-Type": "application/json",
      Accept: "application/json",
    });
    expect(res.run_id).toBe("run-123");
    expect(res.status).toBe("completed");
  });

  it("1b. respects custom API base URL", async () => {
    setApiBaseUrl("http://localhost:8000");
    expect(getApiBaseUrl()).toBe("http://localhost:8000");

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        run_id: "run-abc",
        status: "completed",
      }),
    });
    globalThis.fetch = fetchMock;

    await simulateCircuit({ circuit: createMockCircuit() });
    const [callUrl] = fetchMock.mock.calls[0];
    expect(callUrl).toBe("http://localhost:8000/api/v1/circuits/simulate");
  });

  it("2. serializes circuit document, components, terminals, and connections correctly", async () => {
    let capturedBody: any = null;
    const fetchMock = vi.fn().mockImplementation((_url, options) => {
      capturedBody = JSON.parse(options.body);
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ run_id: "run-serialized", status: "completed" }),
      });
    });
    globalThis.fetch = fetchMock;

    const circuit = createMockCircuit();
    await simulateCircuit({ circuit });

    expect(capturedBody).not.toBeNull();
    expect(capturedBody.engine).toBe("mna");
    expect(capturedBody.analysis).toEqual({
      mode: "dc",
      ac_frequency_hz: null,
      t_stop_s: null,
      t_step_s: null,
    });

    const c = capturedBody.circuit;
    expect(c.schema_version).toBe("1.0");
    expect(c.circuit_id).toBe("test_dc_divider");
    expect(c.metadata.name).toBe("DC Voltage Divider");
    expect(c.components).toHaveLength(3);

    // Verify Ground has empty parameters
    const gnd = c.components.find((comp: any) => comp.type === "ground");
    expect(gnd).toBeDefined();
    expect(gnd.parameters).toEqual({});
    expect(gnd.terminals[0].id).toBe("g");

    // Verify Resistor
    const r1 = c.components.find((comp: any) => comp.type === "resistor");
    expect(r1).toBeDefined();
    expect(r1.parameters.resistance).toBe(1000);

    // Verify connections
    expect(c.connections).toHaveLength(3);
    expect(c.connections[0].source).toEqual({
      kind: "terminal",
      component_id: "V1",
      terminal_id: "V1_1",
    });
  });

  it("3. correctly parses successful DC simulation response", async () => {
    const backendData = {
      run_id: "f1aa5781-8876-4e84-a038-3aa1e2c632ed",
      project_id: null,
      revision: null,
      mode: "dc",
      status: "completed",
      result: {
        circuit_id: "test_dc_divider",
        node_voltages: { n0: 0.0, n1: 10.0 },
        branch_currents: { V1: -0.01, R1: 0.01 },
        component_voltages: { V1: 10.0, R1: 10.0 },
        component_powers: { V1: -0.1, R1: 0.1 },
        connectivity: {
          nodes: {
            n0: { id: "n0", is_ground: true, anchor: "terminal:GND1:g", terminals: [], junction_ids: [] },
            n1: { id: "n1", is_ground: false, anchor: "terminal:R1:R1_1", terminals: [], junction_ids: [] },
          },
          terminal_nodes: { GND1: { g: "n0" } },
          junction_nodes: {},
        },
      },
      error: null,
      verification: null,
      created_at: "2026-12-08T20:30:00Z",
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => backendData,
    });

    const response = await simulateCircuit({ circuit: createMockCircuit() });

    expect(response.run_id).toBe("f1aa5781-8876-4e84-a038-3aa1e2c632ed");
    expect(response.mode).toBe("dc");
    expect(response.status).toBe("completed");
    expect(response.result).toBeDefined();
    expect((response.result as any).node_voltages).toEqual({ n0: 0.0, n1: 10.0 });
    expect((response.result as any).branch_currents).toEqual({ V1: -0.01, R1: 0.01 });
  });

  it("4a. configures and serializes AC analysis requests properly", async () => {
    let capturedBody: any = null;
    globalThis.fetch = vi.fn().mockImplementation((_url, options) => {
      capturedBody = JSON.parse(options.body);
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ run_id: "ac-run", mode: "ac", status: "completed" }),
      });
    });

    const circuit = createMockCircuit();
    await simulateCircuit({
      circuit,
      analysis: {
        mode: "ac",
        ac_frequency_hz: 5000,
        t_stop_s: null,
        t_step_s: null,
      },
      engine: "mna",
    });

    expect(capturedBody.analysis).toEqual({
      mode: "ac",
      ac_frequency_hz: 5000,
      t_stop_s: null,
      t_step_s: null,
    });
    expect(capturedBody.circuit.analysis.mode).toBe("ac");
    expect(capturedBody.circuit.analysis.ac_frequency_hz).toBe(5000);
  });

  it("4b. configures and serializes transient analysis requests properly", async () => {
    let capturedBody: any = null;
    globalThis.fetch = vi.fn().mockImplementation((_url, options) => {
      capturedBody = JSON.parse(options.body);
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ run_id: "tr-run", mode: "transient", status: "completed" }),
      });
    });

    const circuit = createMockCircuit();
    await simulateCircuit({
      circuit,
      analysis: {
        mode: "transient",
        ac_frequency_hz: null,
        t_stop_s: 0.005,
        t_step_s: 0.00005,
      },
      engine: "ngspice",
    });

    expect(capturedBody.engine).toBe("ngspice");
    expect(capturedBody.analysis).toEqual({
      mode: "transient",
      ac_frequency_hz: null,
      t_stop_s: 0.005,
      t_step_s: 0.00005,
    });
  });

  it("5a. handles backend 422 SINGULAR_CIRCUIT error with suggestion", async () => {
    const errorPayload = {
      error: {
        code: "SINGULAR_CIRCUIT",
        message: "Circuit matrix is singular: Matrix is rank deficient",
        severity: "error",
        request_id: "req-999",
        suggestion: "Ensure the circuit has a ground reference component (GND) and no floating subcircuits or nodes.",
        details: [],
      },
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 422,
      json: async () => errorPayload,
    });

    await expect(simulateCircuit({ circuit: createMockCircuit() })).rejects.toThrow(SimulationApiError);

    try {
      await simulateCircuit({ circuit: createMockCircuit() });
    } catch (err) {
      expect(err).toBeInstanceOf(SimulationApiError);
      const apiErr = err as SimulationApiError;
      expect(apiErr.statusCode).toBe(422);
      expect(apiErr.code).toBe("SINGULAR_CIRCUIT");
      expect(apiErr.isSingularCircuit).toBe(true);
      expect(apiErr.isValidationError).toBe(true);
      expect(apiErr.requestId).toBe("req-999");
      expect(apiErr.suggestion).toContain("Ensure the circuit has a ground reference");
      expect(apiErr.toUserMessage()).toContain("Matrix is rank deficient");
      expect(apiErr.toUserMessage()).toContain("Ensure the circuit has a ground reference");
    }
  });

  it("5b. handles backend 422 SIMULATION_VALIDATION_ERROR and Pydantic field details", async () => {
    const validationErrorPayload = {
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed.",
        severity: "error",
        request_id: "req-888",
        suggestion: null,
        details: [
          {
            field: "body.analysis.ac_frequency_hz",
            message: "Field required",
            type: "missing",
          },
        ],
      },
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 422,
      json: async () => validationErrorPayload,
    });

    try {
      await simulateCircuit({ circuit: createMockCircuit() });
    } catch (err) {
      expect(err).toBeInstanceOf(SimulationApiError);
      const apiErr = err as SimulationApiError;
      expect(apiErr.statusCode).toBe(422);
      expect(apiErr.code).toBe("VALIDATION_ERROR");
      expect(apiErr.isValidationError).toBe(true);
      expect(apiErr.details).toHaveLength(1);
      expect(apiErr.details[0].field).toBe("body.analysis.ac_frequency_hz");
      expect(apiErr.details[0].message).toBe("Field required");
    }
  });

  it("6. handles network failure / server offline cleanly", async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));

    try {
      await simulateCircuit({ circuit: createMockCircuit() });
      expect.unreachable("Should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(SimulationApiError);
      const apiErr = err as SimulationApiError;
      expect(apiErr.statusCode).toBe(0);
      expect(apiErr.code).toBe("NETWORK_ERROR");
      expect(apiErr.isNetworkError).toBe(true);
      expect(apiErr.message).toContain("Failed to fetch");
      expect(apiErr.suggestion).toContain("backend server is running");
    }
  });

  it("7. handles request cancellation via AbortSignal", async () => {
    const controller = new AbortController();
    globalThis.fetch = vi.fn().mockImplementation((_url, options) => {
      if (options?.signal?.aborted) {
        return Promise.reject(new DOMException("The user aborted a request.", "AbortError"));
      }
      return new Promise((_, reject) => {
        options?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The user aborted a request.", "AbortError"));
        });
      });
    });

    const promise = simulateCircuit({
      circuit: createMockCircuit(),
      signal: controller.signal,
    });

    controller.abort();

    try {
      await promise;
      expect.unreachable("Should have thrown AbortError");
    } catch (err) {
      expect(err).toBeInstanceOf(SimulationApiError);
      const apiErr = err as SimulationApiError;
      expect(apiErr.isAborted).toBe(true);
      expect(apiErr.code).toBe("ABORT_ERROR");
      expect(apiErr.message).toContain("cancelled");
    }
  });

  it("8. validates circuit topology via validateCircuit endpoint", async () => {
    const mockValResponse = {
      circuit_id: "test_dc_divider",
      is_valid: true,
      readiness: { dc: true, ac: false, transient: false },
      diagnostics: [
        {
          code: "NO_INDEPENDENT_SOURCE",
          severity: "info",
          message: "Circuit operates in zero-state without excitation.",
          component_ids: [],
          node_ids: [],
        },
      ],
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => mockValResponse,
    });

    const circuit = createMockCircuit();
    const result = await validateCircuit({ circuit });

    expect(result.circuit_id).toBe("test_dc_divider");
    expect(result.is_valid).toBe(true);
    expect(result.readiness.dc).toBe(true);
    expect(result.diagnostics).toHaveLength(1);
  });
});
