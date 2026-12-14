import { renderHook, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSimulation } from "../useSimulation";
import { simulateCircuit, validateCircuit } from "../../api/simulationApi";
import { SimulationApiError } from "../../api/errors";
import type { CircuitDocument } from "../../types/circuit";
import type {
  SimulationResponse,
  ValidationResponse,
} from "../../api/types";

// Mock the API client functions
vi.mock("../../api/simulationApi", () => ({
  validateCircuit: vi.fn(),
  simulateCircuit: vi.fn(),
}));

/**
 * Creates a valid test circuit for unit tests.
 */
function createMockCircuit(): CircuitDocument {
  return {
    schema_version: "1.0",
    circuit_id: "test-circuit-1",
    metadata: {
      name: "DC Voltage Divider",
      description: "Test circuit for useSimulation hook",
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

/**
 * Creates a valid mock validation response.
 */
function createMockValidationSuccess(): ValidationResponse {
  return {
    circuit_id: "test-circuit-1",
    is_valid: true,
    readiness: { dc: true, ac: false, transient: false },
    diagnostics: [],
  };
}

/**
 * Creates a successful mock simulation response.
 */
function createMockSimulationSuccess(): SimulationResponse {
  return {
    run_id: "run-test-123",
    project_id: null,
    revision: 1,
    mode: "dc",
    status: "completed",
    result: {
      circuit_id: "test-circuit-1",
      node_voltages: { "1": 10.0, "0": 0.0 },
      branch_currents: { V1: -0.01, R1: 0.01 },
      component_voltages: { R1: 10.0, V1: 10.0 },
      component_powers: { R1: 0.1, V1: -0.1 },
      connectivity: {
        nodes: {
          "0": {
            id: "0",
            is_ground: true,
            anchor: "GND1.g",
            terminals: [
              { component_id: "GND1", terminal_id: "g" },
              { component_id: "R1", terminal_id: "R1_2" },
              { component_id: "V1", terminal_id: "V1_2" },
            ],
            junction_ids: [],
          },
          "1": {
            id: "1",
            is_ground: false,
            anchor: "V1.V1_1",
            terminals: [
              { component_id: "V1", terminal_id: "V1_1" },
              { component_id: "R1", terminal_id: "R1_1" },
            ],
            junction_ids: [],
          },
        },
        terminal_nodes: {
          V1: { V1_1: "1", V1_2: "0" },
          R1: { R1_1: "1", R1_2: "0" },
          GND1: { g: "0" },
        },
        junction_nodes: {},
      },
    },
    error: null,
    verification: null,
    created_at: "2026-03-30T12:00:00Z",
  };
}

/**
 * Helper to produce controlled deferred promises for testing async stages.
 */
function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: any) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("useSimulation hook (Task 14 Phase 4)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // 1. Initial idle state
  it("initializes in idle state with correct default values", () => {
    const circuit = createMockCircuit();
    const { result } = renderHook(() => useSimulation({ circuit }));

    expect(result.current.status).toBe("idle");
    expect(result.current.isSimulating).toBe(false);
    expect(result.current.isValidating).toBe(false);
    expect(result.current.canSimulate).toBe(true);
    expect(result.current.disabledReason).toBeUndefined();
    expect(result.current.isStale).toBe(false);
    expect(result.current.latestResult).toBeNull();
    expect(result.current.snapshot).toBeNull();
    expect(result.current.validation).toBeNull();
    expect(result.current.error).toBeNull();
    expect(result.current.errorMessage).toBeNull();
    expect(result.current.executionDurationMs).toBeNull();
    expect(result.current.lastRunTimestamp).toBeNull();
  });

  // 2. Preliminary eligibility
  it("evaluates preliminary simulation eligibility based on component count", () => {
    const emptyCircuit: CircuitDocument = {
      ...createMockCircuit(),
      components: [],
    };
    const { result, rerender } = renderHook(
      ({ c }) => useSimulation({ circuit: c }),
      { initialProps: { c: emptyCircuit } },
    );

    expect(result.current.canSimulate).toBe(false);
    expect(result.current.disabledReason).toBe(
      "Place at least one component on the canvas to simulate",
    );

    rerender({ c: createMockCircuit() });
    expect(result.current.canSimulate).toBe(true);
    expect(result.current.disabledReason).toBeUndefined();
  });

  // 3. Successful full simulation flow
  it("executes successful simulation flow through validating, simulating, and success", async () => {
    const valDeferred = createDeferred<ValidationResponse>();
    const simDeferred = createDeferred<SimulationResponse>();

    vi.mocked(validateCircuit).mockReturnValue(valDeferred.promise);
    vi.mocked(simulateCircuit).mockReturnValue(simDeferred.promise);

    const onSuccess = vi.fn();
    const onError = vi.fn();
    const circuit = createMockCircuit();

    const { result } = renderHook(() =>
      useSimulation({ circuit, onSuccess, onError }),
    );

    let runPromise: Promise<SimulationResponse | null>;
    act(() => {
      runPromise = result.current.runSimulation();
    });

    // Step A: In validating phase
    expect(result.current.status).toBe("validating");
    expect(result.current.isValidating).toBe(true);
    expect(result.current.isSimulating).toBe(true);
    expect(validateCircuit).toHaveBeenCalledTimes(1);
    expect(simulateCircuit).not.toHaveBeenCalled();

    // Step B: Resolve validation
    const mockVal = createMockValidationSuccess();
    await act(async () => {
      valDeferred.resolve(mockVal);
    });

    // Step C: In simulating phase
    expect(result.current.status).toBe("simulating");
    expect(result.current.isValidating).toBe(false);
    expect(result.current.isSimulating).toBe(true);
    expect(result.current.validation).toEqual(mockVal);
    expect(simulateCircuit).toHaveBeenCalledTimes(1);

    // Step D: Resolve solver
    const mockSim = createMockSimulationSuccess();
    await act(async () => {
      simDeferred.resolve(mockSim);
      await runPromise;
    });

    // Step E: Success phase
    expect(result.current.status).toBe("success");
    expect(result.current.isSimulating).toBe(false);
    expect(result.current.isValidating).toBe(false);
    expect(result.current.latestResult).toEqual(mockSim);
    expect(result.current.snapshot).not.toBeNull();
    expect(result.current.snapshot?.circuitId).toBe("test-circuit-1");
    expect(result.current.error).toBeNull();
    expect(result.current.errorMessage).toBeNull();
    expect(result.current.executionDurationMs).toBeTypeOf("number");
    expect(result.current.lastRunTimestamp).toBeTypeOf("number");

    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledWith(mockSim, result.current.snapshot);
    expect(onError).not.toHaveBeenCalled();
  });

  // 4. Analysis override mapping
  it("maps optional analysisOverride to simulation request and circuit document", async () => {
    vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());
    vi.mocked(simulateCircuit).mockResolvedValue(createMockSimulationSuccess());

    const circuit = createMockCircuit();
    const { result } = renderHook(() => useSimulation({ circuit }));

    const acOverride = {
      mode: "ac" as const,
      ac_frequency_hz: 1000,
      t_stop_s: null,
      t_step_s: null,
    };

    await act(async () => {
      await result.current.runSimulation({ analysisOverride: acOverride });
    });

    expect(validateCircuit).toHaveBeenCalledWith(
      expect.objectContaining({
        circuit: expect.objectContaining({
          analysis: acOverride,
        }),
      }),
    );

    expect(simulateCircuit).toHaveBeenCalledWith(
      expect.objectContaining({
        analysis: acOverride,
        circuit: expect.objectContaining({
          analysis: acOverride,
        }),
      }),
    );
  });

  // 5. Engine selection mapping
  it("respects custom engine option in hook and in runSimulation", async () => {
    vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());
    vi.mocked(simulateCircuit).mockResolvedValue(createMockSimulationSuccess());

    const circuit = createMockCircuit();
    const { result } = renderHook(() =>
      useSimulation({ circuit, engine: "ngspice" }),
    );

    await act(async () => {
      await result.current.runSimulation();
    });

    expect(simulateCircuit).toHaveBeenCalledWith(
      expect.objectContaining({
        engine: "ngspice",
      }),
    );

    await act(async () => {
      await result.current.runSimulation({ engine: "mna" });
    });

    expect(simulateCircuit).toHaveBeenCalledWith(
      expect.objectContaining({
        engine: "mna",
      }),
    );
  });

  // 6. Pre-flight validation error blocks solver
  it("blocks solver execution and reports error when validation diagnostics contain errors", async () => {
    const invalidValidation: ValidationResponse = {
      circuit_id: "test-circuit-1",
      is_valid: false,
      readiness: { dc: false, ac: false, transient: false },
      diagnostics: [
        {
          code: "MISSING_GROUND",
          severity: "error",
          message: "Circuit has no ground reference (node 0)",
          component_ids: [],
          node_ids: [],
        },
      ],
    };

    vi.mocked(validateCircuit).mockResolvedValue(invalidValidation);
    const onError = vi.fn();
    const circuit = createMockCircuit();

    const { result } = renderHook(() => useSimulation({ circuit, onError }));

    let res: SimulationResponse | null = null;
    await act(async () => {
      res = await result.current.runSimulation();
    });

    expect(res).toBeNull();
    expect(simulateCircuit).not.toHaveBeenCalled();
    expect(result.current.status).toBe("error");
    expect(result.current.isSimulating).toBe(false);
    expect(result.current.isValidating).toBe(false);
    expect(result.current.error).toBeInstanceOf(SimulationApiError);
    expect(result.current.error?.code).toBe("MISSING_GROUND");
    expect(result.current.errorMessage).toContain("Circuit has no ground reference");
    expect(onError).toHaveBeenCalledTimes(1);
  });

  // 7. Validation warnings do not block solver
  it("allows solver execution when validation returns warnings only", async () => {
    const warningValidation: ValidationResponse = {
      circuit_id: "test-circuit-1",
      is_valid: true,
      readiness: { dc: true, ac: false, transient: false },
      diagnostics: [
        {
          code: "UNCONNECTED_TERMINAL",
          severity: "warning",
          message: "Terminal 2 of R2 is unconnected",
          component_ids: ["R2"],
          node_ids: [],
        },
      ],
    };

    vi.mocked(validateCircuit).mockResolvedValue(warningValidation);
    vi.mocked(simulateCircuit).mockResolvedValue(createMockSimulationSuccess());

    const circuit = createMockCircuit();
    const { result } = renderHook(() => useSimulation({ circuit }));

    await act(async () => {
      await result.current.runSimulation();
    });

    expect(simulateCircuit).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("success");
  });

  // 8. Solver failure in response envelope
  it("handles status failed response from simulation solver", async () => {
    vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());
    vi.mocked(simulateCircuit).mockResolvedValue({
      run_id: "run-failed",
      project_id: null,
      revision: 1,
      mode: "dc",
      status: "failed",
      result: null,
      error: {
        code: "SINGULAR_MATRIX",
        message: "Circuit matrix is singular. Check for floating nodes.",
      },
      verification: null,
      created_at: "2026-03-30T12:00:00Z",
    });

    const onError = vi.fn();
    const circuit = createMockCircuit();
    const { result } = renderHook(() => useSimulation({ circuit, onError }));

    let res: SimulationResponse | null = null;
    await act(async () => {
      res = await result.current.runSimulation();
    });

    expect(res).toBeNull();
    expect(result.current.status).toBe("error");
    expect(result.current.error?.code).toBe("SINGULAR_MATRIX");
    expect(result.current.errorMessage).toContain("Circuit matrix is singular");
    expect(onError).toHaveBeenCalledTimes(1);
  });

  // 9. Network / HTTP exception rejection
  it("handles HTTP or network exceptions rejected during simulation", async () => {
    vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());
    vi.mocked(simulateCircuit).mockRejectedValue(
      new SimulationApiError({
        message: "Failed to connect to simulation server",
        code: "NETWORK_ERROR",
        statusCode: 0,
      }),
    );

    const onError = vi.fn();
    const circuit = createMockCircuit();
    const { result } = renderHook(() => useSimulation({ circuit, onError }));

    let res: SimulationResponse | null = null;
    await act(async () => {
      res = await result.current.runSimulation();
    });

    expect(res).toBeNull();
    expect(result.current.status).toBe("error");
    expect(result.current.error?.code).toBe("NETWORK_ERROR");
    expect(onError).toHaveBeenCalledTimes(1);
  });

  // 10. Synchronous duplicate-run prevention
  it("prevents duplicate concurrent runs synchronously without starting another request", async () => {
    const valDeferred = createDeferred<ValidationResponse>();
    vi.mocked(validateCircuit).mockReturnValue(valDeferred.promise);

    const circuit = createMockCircuit();
    const { result } = renderHook(() => useSimulation({ circuit }));

    let run1Promise: Promise<SimulationResponse | null>;
    let run2Result: SimulationResponse | null = "initial" as any;

    act(() => {
      run1Promise = result.current.runSimulation();
      // Synchronously trigger duplicate run while run1 is in flight
      run2Result = null;
      void result.current.runSimulation().then((res) => {
        run2Result = res;
      });
    });

    expect(validateCircuit).toHaveBeenCalledTimes(1);
    expect(run2Result).toBeNull();

    // Finish run1
    await act(async () => {
      valDeferred.resolve(createMockValidationSuccess());
      vi.mocked(simulateCircuit).mockResolvedValue(createMockSimulationSuccess());
      await run1Promise;
    });

    expect(result.current.status).toBe("success");
    expect(validateCircuit).toHaveBeenCalledTimes(1);
  });

  // 11. User cancellation via cancelSimulation()
  it("cancels in-flight simulation and resets status to idle without error", async () => {
    const valDeferred = createDeferred<ValidationResponse>();
    vi.mocked(validateCircuit).mockReturnValue(valDeferred.promise);

    const onError = vi.fn();
    const circuit = createMockCircuit();
    const { result } = renderHook(() => useSimulation({ circuit, onError }));

    let runPromise: Promise<SimulationResponse | null>;
    act(() => {
      runPromise = result.current.runSimulation();
    });

    expect(result.current.status).toBe("validating");

    // Cancel in-flight run
    act(() => {
      result.current.cancelSimulation();
    });

    expect(result.current.status).toBe("idle");
    expect(result.current.isSimulating).toBe(false);
    expect(result.current.error).toBeNull();
    expect(onError).not.toHaveBeenCalled();

    // Late resolve of the deferred promise
    await act(async () => {
      valDeferred.resolve(createMockValidationSuccess());
      const res = await runPromise;
      expect(res).toBeNull();
    });

    expect(result.current.status).toBe("idle");
  });

  // 12. Clear error
  it("clears error and resets status to idle without wiping snapshot or latestResult", async () => {
    vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());
    vi.mocked(simulateCircuit).mockResolvedValue(createMockSimulationSuccess());

    const circuit = createMockCircuit();
    const { result } = renderHook(() => useSimulation({ circuit }));

    // Run 1: success
    await act(async () => {
      await result.current.runSimulation();
    });

    expect(result.current.status).toBe("success");
    const preservedSnapshot = result.current.snapshot;
    const preservedResult = result.current.latestResult;
    expect(preservedSnapshot).not.toBeNull();

    // Run 2: failure
    vi.mocked(simulateCircuit).mockRejectedValue(
      new SimulationApiError({ message: "Server error", statusCode: 500 }),
    );

    await act(async () => {
      await result.current.runSimulation();
    });

    expect(result.current.status).toBe("error");
    expect(result.current.error).not.toBeNull();
    expect(result.current.latestResult).toBe(preservedResult);
    expect(result.current.snapshot).toBe(preservedSnapshot);

    // Clear error
    act(() => {
      result.current.clearError();
    });

    expect(result.current.status).toBe("idle");
    expect(result.current.error).toBeNull();
    expect(result.current.errorMessage).toBeNull();
    // Results preserved
    expect(result.current.latestResult).toBe(preservedResult);
    expect(result.current.snapshot).toBe(preservedSnapshot);
  });

  // 13. Reset simulation
  it("resets all simulation state and snapshot to baseline null and idle", async () => {
    vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());
    vi.mocked(simulateCircuit).mockResolvedValue(createMockSimulationSuccess());

    const circuit = createMockCircuit();
    const { result } = renderHook(() => useSimulation({ circuit }));

    await act(async () => {
      await result.current.runSimulation();
    });

    expect(result.current.status).toBe("success");
    expect(result.current.snapshot).not.toBeNull();

    act(() => {
      result.current.resetSimulation();
    });

    expect(result.current.status).toBe("idle");
    expect(result.current.latestResult).toBeNull();
    expect(result.current.snapshot).toBeNull();
    expect(result.current.validation).toBeNull();
    expect(result.current.error).toBeNull();
    expect(result.current.errorMessage).toBeNull();
    expect(result.current.executionDurationMs).toBeNull();
    expect(result.current.lastRunTimestamp).toBeNull();
  });

  // 14. Unmount cleanup
  it("aborts active controller and prevents state updates after unmount", async () => {
    const valDeferred = createDeferred<ValidationResponse>();
    vi.mocked(validateCircuit).mockReturnValue(valDeferred.promise);

    const circuit = createMockCircuit();
    const { result, unmount } = renderHook(() => useSimulation({ circuit }));

    let runPromise: Promise<SimulationResponse | null>;
    act(() => {
      runPromise = result.current.runSimulation();
    });

    expect(result.current.status).toBe("validating");

    unmount();

    // Late resolve should not throw or cause errors
    await act(async () => {
      valDeferred.resolve(createMockValidationSuccess());
      const res = await runPromise;
      expect(res).toBeNull();
    });
  });

  // 15. Reactive staleness
  it("marks snapshot as stale when circuit document modifications occur", async () => {
    vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());
    vi.mocked(simulateCircuit).mockResolvedValue(createMockSimulationSuccess());

    const circuit = createMockCircuit();
    const { result, rerender } = renderHook(
      ({ c }) => useSimulation({ circuit: c }),
      { initialProps: { c: circuit } },
    );

    await act(async () => {
      await result.current.runSimulation();
    });

    expect(result.current.status).toBe("success");
    expect(result.current.isStale).toBe(false);

    // Modify circuit component value
    const modifiedCircuit: CircuitDocument = {
      ...circuit,
      components: circuit.components.map((c) =>
        c.id === "R1" ? ({ ...c, parameters: { resistance: 2200 } } as typeof c) : c,
      ),
    };

    rerender({ c: modifiedCircuit });

    expect(result.current.isStale).toBe(true);
  });

  // 16. Execution duration and timestamp tracking
  it("tracks execution duration and last run timestamp on successful completion", async () => {
    vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());
    vi.mocked(simulateCircuit).mockResolvedValue(createMockSimulationSuccess());

    const circuit = createMockCircuit();
    const { result } = renderHook(() => useSimulation({ circuit }));

    const before = Date.now();
    await act(async () => {
      await result.current.runSimulation();
    });
    const after = Date.now();

    expect(result.current.executionDurationMs).toBeGreaterThanOrEqual(0);
    expect(result.current.lastRunTimestamp).toBeGreaterThanOrEqual(before);
    expect(result.current.lastRunTimestamp).toBeLessThanOrEqual(after);
  });

  // 17. Cancel during validation followed by late rejection
  it("cancels in-flight validation and ensures late rejection does not update state or invoke onError", async () => {
    const valDeferred = createDeferred<ValidationResponse>();
    vi.mocked(validateCircuit).mockReturnValue(valDeferred.promise);

    const onError = vi.fn();
    const circuit = createMockCircuit();
    const { result } = renderHook(() => useSimulation({ circuit, onError }));

    let runPromise: Promise<SimulationResponse | null>;
    act(() => {
      runPromise = result.current.runSimulation();
    });

    expect(result.current.status).toBe("validating");

    act(() => {
      result.current.cancelSimulation();
    });

    expect(result.current.status).toBe("idle");
    expect(result.current.isSimulating).toBe(false);
    expect(result.current.error).toBeNull();

    await act(async () => {
      valDeferred.reject(
        new SimulationApiError({
          message: "Validation network timeout",
          statusCode: 504,
          code: "GATEWAY_TIMEOUT",
        }),
      );
      const res = await runPromise;
      expect(res).toBeNull();
    });

    expect(result.current.status).toBe("idle");
    expect(result.current.error).toBeNull();
    expect(result.current.errorMessage).toBeNull();
    expect(onError).not.toHaveBeenCalled();
  });

  // 18. Cancel during simulation followed by late resolution
  it("cancels in-flight simulation and ensures late resolution does not update state or invoke onSuccess", async () => {
    vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());
    const simDeferred = createDeferred<SimulationResponse>();
    vi.mocked(simulateCircuit).mockReturnValue(simDeferred.promise);

    const onSuccess = vi.fn();
    const circuit = createMockCircuit();
    const { result } = renderHook(() => useSimulation({ circuit, onSuccess }));

    let runPromise: Promise<SimulationResponse | null>;
    act(() => {
      runPromise = result.current.runSimulation();
    });

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.status).toBe("simulating");

    act(() => {
      result.current.cancelSimulation();
    });

    expect(result.current.status).toBe("idle");
    expect(result.current.isSimulating).toBe(false);

    await act(async () => {
      simDeferred.resolve(createMockSimulationSuccess());
      const res = await runPromise;
      expect(res).toBeNull();
    });

    expect(result.current.status).toBe("idle");
    expect(result.current.latestResult).toBeNull();
    expect(result.current.snapshot).toBeNull();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  // 19. Cancel during simulation followed by late rejection
  it("cancels in-flight simulation and ensures late rejection does not update state or invoke onError", async () => {
    vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());
    const simDeferred = createDeferred<SimulationResponse>();
    vi.mocked(simulateCircuit).mockReturnValue(simDeferred.promise);

    const onError = vi.fn();
    const circuit = createMockCircuit();
    const { result } = renderHook(() => useSimulation({ circuit, onError }));

    let runPromise: Promise<SimulationResponse | null>;
    act(() => {
      runPromise = result.current.runSimulation();
    });

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.status).toBe("simulating");

    act(() => {
      result.current.cancelSimulation();
    });

    expect(result.current.status).toBe("idle");
    expect(result.current.isSimulating).toBe(false);

    await act(async () => {
      simDeferred.reject(
        new SimulationApiError({
          message: "Solver process crashed",
          statusCode: 500,
          code: "SOLVER_CRASH",
        }),
      );
      const res = await runPromise;
      expect(res).toBeNull();
    });

    expect(result.current.status).toBe("idle");
    expect(result.current.error).toBeNull();
    expect(result.current.errorMessage).toBeNull();
    expect(onError).not.toHaveBeenCalled();
  });

  // 20. Reset during in-flight request: invalidates, aborts, resets state, and releases guard
  it("resets simulation while request is in-flight, releasing guard and aborting request", async () => {
    const valDeferred = createDeferred<ValidationResponse>();
    vi.mocked(validateCircuit).mockReturnValue(valDeferred.promise);

    const circuit = createMockCircuit();
    const { result } = renderHook(() => useSimulation({ circuit }));

    act(() => {
      void result.current.runSimulation();
    });

    expect(result.current.status).toBe("validating");
    expect(result.current.isSimulating).toBe(true);

    act(() => {
      result.current.resetSimulation();
    });

    expect(result.current.status).toBe("idle");
    expect(result.current.isSimulating).toBe(false);
    expect(result.current.latestResult).toBeNull();
    expect(result.current.snapshot).toBeNull();
    expect(result.current.validation).toBeNull();
    expect(result.current.error).toBeNull();
    expect(result.current.errorMessage).toBeNull();

    // Verify synchronous guard was released: starting a new run succeeds
    const valDeferred2 = createDeferred<ValidationResponse>();
    vi.mocked(validateCircuit).mockReturnValue(valDeferred2.promise);

    act(() => {
      void result.current.runSimulation();
    });

    expect(result.current.status).toBe("validating");
    expect(result.current.isSimulating).toBe(true);

    act(() => {
      result.current.cancelSimulation();
    });
  });

  // 21. Late resolution after reset cannot restore old results
  it("ignores late resolution after resetSimulation without restoring stale results or invoking onSuccess", async () => {
    vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());
    const simDeferred = createDeferred<SimulationResponse>();
    vi.mocked(simulateCircuit).mockReturnValue(simDeferred.promise);

    const onSuccess = vi.fn();
    const circuit = createMockCircuit();
    const { result } = renderHook(() => useSimulation({ circuit, onSuccess }));

    let runPromise: Promise<SimulationResponse | null>;
    act(() => {
      runPromise = result.current.runSimulation();
    });

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.status).toBe("simulating");

    act(() => {
      result.current.resetSimulation();
    });

    expect(result.current.status).toBe("idle");

    await act(async () => {
      simDeferred.resolve(createMockSimulationSuccess());
      const res = await runPromise;
      expect(res).toBeNull();
    });

    expect(result.current.status).toBe("idle");
    expect(result.current.latestResult).toBeNull();
    expect(result.current.snapshot).toBeNull();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  // 22. Late rejection after reset cannot restore error state or invoke stale callbacks
  it("ignores late rejection after resetSimulation without setting error state or invoking onError", async () => {
    const valDeferred = createDeferred<ValidationResponse>();
    vi.mocked(validateCircuit).mockReturnValue(valDeferred.promise);

    const onError = vi.fn();
    const circuit = createMockCircuit();
    const { result } = renderHook(() => useSimulation({ circuit, onError }));

    let runPromise: Promise<SimulationResponse | null>;
    act(() => {
      runPromise = result.current.runSimulation();
    });

    expect(result.current.status).toBe("validating");

    act(() => {
      result.current.resetSimulation();
    });

    expect(result.current.status).toBe("idle");

    await act(async () => {
      valDeferred.reject(
        new SimulationApiError({
          message: "Connection refused",
          statusCode: 503,
          code: "SERVICE_UNAVAILABLE",
        }),
      );
      const res = await runPromise;
      expect(res).toBeNull();
    });

    expect(result.current.status).toBe("idle");
    expect(result.current.error).toBeNull();
    expect(result.current.errorMessage).toBeNull();
    expect(onError).not.toHaveBeenCalled();
  });

  // 23. Successful Run 1 followed by cancelled Run 2 preserves Run 1's result and snapshot
  it("cancelling Run 2 preserves Run 1 successful result and snapshot intact", async () => {
    vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());
    vi.mocked(simulateCircuit).mockResolvedValue(createMockSimulationSuccess());

    const circuit = createMockCircuit();
    const { result } = renderHook(() => useSimulation({ circuit }));

    // Run 1: success
    await act(async () => {
      await result.current.runSimulation();
    });

    expect(result.current.status).toBe("success");
    const run1Result = result.current.latestResult;
    const run1Snapshot = result.current.snapshot;
    expect(run1Result).not.toBeNull();
    expect(run1Snapshot).not.toBeNull();

    // Prepare Run 2 with pending validation
    const valDeferred2 = createDeferred<ValidationResponse>();
    vi.mocked(validateCircuit).mockReturnValue(valDeferred2.promise);

    let run2Promise: Promise<SimulationResponse | null>;
    act(() => {
      run2Promise = result.current.runSimulation();
    });

    expect(result.current.status).toBe("validating");

    // Cancel Run 2
    act(() => {
      result.current.cancelSimulation();
    });

    expect(result.current.status).toBe("idle");
    expect(result.current.latestResult).toBe(run1Result);
    expect(result.current.snapshot).toBe(run1Snapshot);
    expect(result.current.error).toBeNull();

    // Late resolve Run 2 validation
    await act(async () => {
      valDeferred2.resolve(createMockValidationSuccess());
      const res = await run2Promise;
      expect(res).toBeNull();
    });

    expect(result.current.status).toBe("idle");
    expect(result.current.latestResult).toBe(run1Result);
    expect(result.current.snapshot).toBe(run1Snapshot);
  });

  // 24. Unroutable connection IDs gate
  it("blocks simulation and sets disabledReason when unroutableConnectionIds is non-empty", async () => {
    const circuit = createMockCircuit();
    const unroutableConnectionIds = new Set(["w1"]);
    const { result } = renderHook(() =>
      useSimulation({ circuit, unroutableConnectionIds }),
    );

    expect(result.current.canSimulate).toBe(false);
    expect(result.current.disabledReason).toContain("Cannot simulate: wire connection(s) cannot be routed without obstacle collision (w1)");

    let simResult: SimulationResponse | null = null;
    await act(async () => {
      simResult = await result.current.runSimulation();
    });

    expect(simResult).toBeNull();
    expect(result.current.status).toBe("error");
    expect(result.current.errorMessage).toContain("Cannot simulate: wire connection(s) cannot be routed without obstacle collision (w1)");
    expect(validateCircuit).not.toHaveBeenCalled();
    expect(simulateCircuit).not.toHaveBeenCalled();
  });

  // 25. Active canvas manipulation preliminary eligibility gate
  it("disables canSimulate and provides manipulationReason when isManipulating is true", () => {
    const circuit = createMockCircuit();
    const { result, rerender } = renderHook(
      (props: { isManipulating: boolean; manipulationReason?: string }) =>
        useSimulation({
          circuit,
          isManipulating: props.isManipulating,
          manipulationReason: props.manipulationReason,
        }),
      {
        initialProps: {
          isManipulating: true,
          manipulationReason: "Finish moving the selected element before simulating.",
        },
      },
    );

    expect(result.current.canSimulate).toBe(false);
    expect(result.current.disabledReason).toBe(
      "Finish moving the selected element before simulating.",
    );

    // Rerender with wire draft reason
    rerender({
      isManipulating: true,
      manipulationReason: "Finish drawing the wire before simulating.",
    });

    expect(result.current.canSimulate).toBe(false);
    expect(result.current.disabledReason).toBe(
      "Finish drawing the wire before simulating.",
    );
  });

  // 26. Active canvas manipulation synchronous pre-flight gate in runSimulation
  it("blocks runSimulation synchronously when isManipulating is true and dispatches 0 network requests", async () => {
    const circuit = createMockCircuit();
    const onError = vi.fn();
    const { result } = renderHook(() =>
      useSimulation({
        circuit,
        isManipulating: true,
        manipulationReason: "Finish moving the selected element before simulating.",
        onError,
      }),
    );

    let simResult: SimulationResponse | null = null;
    await act(async () => {
      simResult = await result.current.runSimulation();
    });

    expect(simResult).toBeNull();
    expect(result.current.status).toBe("error");
    expect(result.current.error?.code).toBe("ACTIVE_MANIPULATION");
    expect(result.current.errorMessage).toBe(
      "Finish moving the selected element before simulating.",
    );
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "ACTIVE_MANIPULATION",
        message: "Finish moving the selected element before simulating.",
      }),
    );
    expect(validateCircuit).not.toHaveBeenCalled();
    expect(simulateCircuit).not.toHaveBeenCalled();
  });

  // 27. Transitioning isManipulating from true to false restores simulation eligibility
  it("restores simulation eligibility when manipulation finishes", async () => {
    vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());
    vi.mocked(simulateCircuit).mockResolvedValue(createMockSimulationSuccess());

    const circuit = createMockCircuit();
    const { result, rerender } = renderHook(
      (props: { isManipulating: boolean }) =>
        useSimulation({
          circuit,
          isManipulating: props.isManipulating,
        }),
      {
        initialProps: { isManipulating: true },
      },
    );

    expect(result.current.canSimulate).toBe(false);

    // End manipulation
    rerender({ isManipulating: false });

    expect(result.current.canSimulate).toBe(true);
    expect(result.current.disabledReason).toBeUndefined();

    // Now simulation runs normally
    await act(async () => {
      const res = await result.current.runSimulation();
      expect(res).not.toBeNull();
    });

    expect(result.current.status).toBe("success");
    expect(validateCircuit).toHaveBeenCalledTimes(1);
    expect(simulateCircuit).toHaveBeenCalledTimes(1);
  });

  // 28. Active manipulation takes precedence over unroutable connections in UI eligibility
  it("displays active manipulation reason over unroutable connections while manipulating", () => {
    const circuit = createMockCircuit();
    const unroutableConnectionIds = new Set(["w_unroutable"]);
    const { result } = renderHook(() =>
      useSimulation({
        circuit,
        unroutableConnectionIds,
        isManipulating: true,
        manipulationReason: "Finish moving the selected element before simulating.",
      }),
    );

    expect(result.current.canSimulate).toBe(false);
    expect(result.current.disabledReason).toBe(
      "Finish moving the selected element before simulating.",
    );
  });

  // 29. Unroutable connections still block simulation after manipulation ends
  it("falls back to blocking unroutable connections when manipulation ends", () => {
    const circuit = createMockCircuit();
    const unroutableConnectionIds = new Set(["w_unroutable"]);
    const { result, rerender } = renderHook(
      (props: { isManipulating: boolean }) =>
        useSimulation({
          circuit,
          unroutableConnectionIds,
          isManipulating: props.isManipulating,
          manipulationReason: "Finish moving the selected element before simulating.",
        }),
      {
        initialProps: { isManipulating: true },
      },
    );

    expect(result.current.canSimulate).toBe(false);
    expect(result.current.disabledReason).toBe(
      "Finish moving the selected element before simulating.",
    );

    // Release drag/manipulation
    rerender({ isManipulating: false });

    expect(result.current.canSimulate).toBe(false);
    expect(result.current.disabledReason).toContain(
      "Cannot simulate: wire connection(s) cannot be routed without obstacle collision (w_unroutable)",
    );
  });

  // Task 14C Phase 2: AC Preflight Validation Gating Tests
  describe("Task 14C Phase 2: AC Preflight Validation Gating", () => {
    function createMockAcCircuit(
      analysisFreq: number | null = 1000,
      sourceFreqs: number[] = [1000],
    ): CircuitDocument {
      const components: CircuitDocument["components"] = sourceFreqs.map((freq, idx) => ({
        id: `VAC${idx + 1}`,
        designator: `V${idx + 1}`,
        type: "ac_voltage_source",
        parameters: { amplitude: 5, frequency: freq, phase_deg: 0, dc_offset: 0 },
        terminals: [
          { id: `VAC${idx + 1}_1`, name: "pos", order: 0 },
          { id: `VAC${idx + 1}_2`, name: "neg", order: 1 },
        ],
        visual: { position: { x: 100 * (idx + 1), y: 100 }, rotation: 0, label_visible: true },
      }));

      components.push({
        id: "GND1",
        designator: "GND1",
        type: "ground",
        parameters: {},
        terminals: [{ id: "g", name: "gnd", order: 0 }],
        visual: { position: { x: 100, y: 200 }, rotation: 0, label_visible: true },
      });

      return {
        schema_version: "1.0",
        circuit_id: "test_ac_circuit",
        metadata: { name: "AC Test Circuit", description: null },
        components,
        connections: [],
        junctions: [],
        analysis: {
          mode: "ac",
          ac_frequency_hz: analysisFreq,
          t_stop_s: null,
          t_step_s: null,
        },
      };
    }

    it("30. rejects missing or null AC analysis frequency before calling simulateCircuit", async () => {
      vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());
      const circuit = createMockAcCircuit(null, [1000]);
      const onError = vi.fn();
      const { result } = renderHook(() => useSimulation({ circuit, onError }));

      let simResult: SimulationResponse | null = null;
      await act(async () => {
        simResult = await result.current.runSimulation();
      });

      expect(simResult).toBeNull();
      expect(result.current.status).toBe("error");
      expect(result.current.error?.code).toBe("INVALID_AC_ANALYSIS_FREQUENCY");
      expect(result.current.error?.statusCode).toBe(0); // Not misrepresenting as HTTP 422
      expect(validateCircuit).toHaveBeenCalledTimes(1);
      expect(simulateCircuit).not.toHaveBeenCalled();
      expect(onError).toHaveBeenCalledWith(
        expect.objectContaining({ code: "INVALID_AC_ANALYSIS_FREQUENCY" }),
      );
    });

    it("31. rejects zero, negative, NaN, and infinite AC analysis frequencies", async () => {
      vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());

      for (const invalidFreq of [0, -50, NaN, Infinity, -Infinity]) {
        vi.clearAllMocks();
        vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());

        const circuit = createMockAcCircuit(invalidFreq, [1000]);
        const { result } = renderHook(() => useSimulation({ circuit }));

        let simResult: SimulationResponse | null = null;
        await act(async () => {
          simResult = await result.current.runSimulation();
        });

        expect(simResult).toBeNull();
        expect(result.current.error?.code).toBe("INVALID_AC_ANALYSIS_FREQUENCY");
        expect(validateCircuit).toHaveBeenCalledTimes(1);
        expect(simulateCircuit).not.toHaveBeenCalled();
      }
    });

    it("32. rejects invalid or non-positive physical AC source frequencies", async () => {
      vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());
      const circuit = createMockAcCircuit(1000, [0]); // Source frequency is 0
      const onError = vi.fn();
      const { result } = renderHook(() => useSimulation({ circuit, onError }));

      let simResult: SimulationResponse | null = null;
      await act(async () => {
        simResult = await result.current.runSimulation();
      });

      expect(simResult).toBeNull();
      expect(result.current.status).toBe("error");
      expect(result.current.error?.code).toBe("INVALID_AC_SOURCE_PARAMETER");
      expect(result.current.error?.statusCode).toBe(0);
      expect(validateCircuit).toHaveBeenCalledTimes(1);
      expect(simulateCircuit).not.toHaveBeenCalled();
    });

    it("33. rejects multi-frequency AC sources beyond approved tolerance with AC_FREQUENCY_MISMATCH", async () => {
      vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());
      // Conflicting sources: 1000 Hz and 50 Hz
      const circuit = createMockAcCircuit(1000, [1000, 50]);
      const onError = vi.fn();
      const { result } = renderHook(() => useSimulation({ circuit, onError }));

      let simResult: SimulationResponse | null = null;
      await act(async () => {
        simResult = await result.current.runSimulation();
      });

      expect(simResult).toBeNull();
      expect(result.current.status).toBe("error");
      expect(result.current.error?.code).toBe("AC_FREQUENCY_MISMATCH");
      expect(result.current.error?.statusCode).toBe(0);
      expect(result.current.errorMessage).toContain("multi-frequency");
      expect(validateCircuit).toHaveBeenCalledTimes(1);
      expect(simulateCircuit).not.toHaveBeenCalled();
      expect(onError).toHaveBeenCalledWith(
        expect.objectContaining({ code: "AC_FREQUENCY_MISMATCH" }),
      );
    });

    it("34. accepts multi-frequency AC sources within tolerance and dispatches simulation", async () => {
      vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());
      vi.mocked(simulateCircuit).mockResolvedValue(createMockSimulationSuccess());

      // Sources within relative/absolute tolerance (1000 Hz and 1000.0000001 Hz)
      const circuit = createMockAcCircuit(1000, [1000, 1000.0000001]);
      const { result } = renderHook(() => useSimulation({ circuit }));

      let simResult: SimulationResponse | null = null;
      await act(async () => {
        simResult = await result.current.runSimulation();
      });

      expect(simResult).not.toBeNull();
      expect(result.current.status).toBe("success");
      expect(validateCircuit).toHaveBeenCalledTimes(1);
      expect(simulateCircuit).toHaveBeenCalledTimes(1);
    });

    it("35. allows simulation to proceed when backend validation returns warnings and preserves them in state", async () => {
      const warningResponse: ValidationResponse = {
        circuit_id: "test-circuit-warning",
        is_valid: true,
        readiness: { dc: true, ac: true, transient: false },
        diagnostics: [
          {
            code: "FLOATING_JUNCTION",
            message: "Unconnected junction detected.",
            severity: "warning",
            component_ids: [],
            node_ids: [],
          },
        ],
      };
      vi.mocked(validateCircuit).mockResolvedValue(warningResponse);
      vi.mocked(simulateCircuit).mockResolvedValue(createMockSimulationSuccess());

      const circuit = createMockAcCircuit(1000, [1000]);
      const { result } = renderHook(() => useSimulation({ circuit }));

      let simResult: SimulationResponse | null = null;
      await act(async () => {
        simResult = await result.current.runSimulation();
      });

      expect(simResult).not.toBeNull();
      expect(result.current.status).toBe("success");
      expect(result.current.validation).toEqual(warningResponse);
      expect(validateCircuit).toHaveBeenCalledTimes(1);
      expect(simulateCircuit).toHaveBeenCalledTimes(1);
    });

    it("36. blocks simulation when backend validation returns blocking error before AC preflight", async () => {
      const errorResponse: ValidationResponse = {
        circuit_id: "test-circuit-error",
        is_valid: false,
        readiness: { dc: false, ac: false, transient: false },
        diagnostics: [
          {
            code: "NO_GROUND",
            message: "Circuit must contain a reference ground.",
            severity: "error",
            component_ids: [],
            node_ids: [],
          },
        ],
      };
      vi.mocked(validateCircuit).mockResolvedValue(errorResponse);

      // Circuit with both backend error (NO_GROUND) and AC preflight issue (null freq)
      const circuit = createMockAcCircuit(null, [1000]);
      const { result } = renderHook(() => useSimulation({ circuit }));

      let simResult: SimulationResponse | null = null;
      await act(async () => {
        simResult = await result.current.runSimulation();
      });

      expect(simResult).toBeNull();
      expect(result.current.status).toBe("error");
      expect(result.current.error?.code).toBe("NO_GROUND");
      expect(validateCircuit).toHaveBeenCalledTimes(1);
      expect(simulateCircuit).not.toHaveBeenCalled();
    });

    it("37. dispatches DC and Transient simulations without AC-specific preflight blocks", async () => {
      vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());
      vi.mocked(simulateCircuit).mockResolvedValue(createMockSimulationSuccess());

      // DC circuit with no ac_frequency_hz
      const dcCircuit = createMockCircuit();
      const { result } = renderHook(() => useSimulation({ circuit: dcCircuit }));

      let simResult: SimulationResponse | null = null;
      await act(async () => {
        simResult = await result.current.runSimulation();
      });

      expect(simResult).not.toBeNull();
      expect(result.current.status).toBe("success");
      expect(validateCircuit).toHaveBeenCalledTimes(1);
      expect(simulateCircuit).toHaveBeenCalledTimes(1);
    });

    it("38. marks previous snapshot as stale when a subsequent simulation attempt fails validation", async () => {
      vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());
      vi.mocked(simulateCircuit).mockResolvedValue(createMockSimulationSuccess());

      const circuit = createMockCircuit();
      const { result } = renderHook(() => useSimulation({ circuit }));

      // Run 1: Succeeds
      await act(async () => {
        await result.current.runSimulation();
      });

      expect(result.current.status).toBe("success");
      expect(result.current.snapshot).not.toBeNull();
      expect(result.current.isStale).toBe(false);

      // Run 2: Validation fails with blocking error
      const errorResponse: ValidationResponse = {
        circuit_id: "test-circuit-1",
        is_valid: false,
        readiness: { dc: false, ac: false, transient: false },
        diagnostics: [
          {
            code: "MISSING_GROUND",
            message: "Missing ground reference",
            severity: "error",
            component_ids: [],
            node_ids: [],
          },
        ],
      };
      vi.mocked(validateCircuit).mockResolvedValue(errorResponse);

      await act(async () => {
        await result.current.runSimulation();
      });

      expect(result.current.status).toBe("error");
      expect(simulateCircuit).toHaveBeenCalledTimes(1); // Not called for run 2
      expect(result.current.snapshot).not.toBeNull(); // Retained
      expect(result.current.isStale).toBe(true); // Marked stale!
    });

    it("39. prevents incoming remote simulation result from overwriting active local simulation", async () => {
      const deferred = createDeferred<SimulationResponse>();
      vi.mocked(validateCircuit).mockResolvedValue(createMockValidationSuccess());
      vi.mocked(simulateCircuit).mockReturnValue(deferred.promise);

      const circuit = createMockCircuit();
      const { result } = renderHook(() => useSimulation({ circuit }));

      // Trigger local simulation - remains pending in simulating state
      let runPromise: Promise<SimulationResponse | null>;
      act(() => {
        runPromise = result.current.runSimulation();
      });

      await act(async () => {
        await Promise.resolve();
      });

      expect(result.current.isSimulating).toBe(true);
      expect(result.current.status).toBe("simulating");
      expect(result.current.latestResult).toBeNull();
      expect(result.current.snapshot).toBeNull();

      // Create a distinct remote simulation result
      const remoteResponse: SimulationResponse = {
        ...createMockSimulationSuccess(),
        run_id: "remote-run-999",
      };

      // Attempt to apply remote result while local run is active
      let applied = false;
      act(() => {
        applied = result.current.applySharedSimulationResult(remoteResponse);
      });

      // Must return false and leave state completely untouched
      expect(applied).toBe(false);
      expect(result.current.isSimulating).toBe(true);
      expect(result.current.status).toBe("simulating");
      expect(result.current.latestResult).toBeNull();
      expect(result.current.snapshot).toBeNull();

      // Attempt to apply remote failure while local run is active
      act(() => {
        result.current.applySharedSimulationFailure({
          code: "REMOTE_FAIL",
          message: "Remote solver failed",
        });
      });

      // Must not overwrite active status with error
      expect(result.current.status).toBe("simulating");
      expect(result.current.error).toBeNull();

      // Now resolve local simulation
      const localResponse = createMockSimulationSuccess();
      await act(async () => {
        deferred.resolve(localResponse);
        await runPromise;
      });

      // Local run succeeds and its own result is committed
      expect(result.current.status).toBe("success");
      expect(result.current.latestResult?.run_id).toBe("run-test-123");
      expect(result.current.snapshot).not.toBeNull();
    });
  });
});
