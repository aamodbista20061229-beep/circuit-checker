import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ResultsDock } from "../ResultsDock";
import type { UseSimulationReturn } from "../../../hooks/useSimulation";
import type { CircuitDocument } from "../../../types/circuit";
import type { MeasurementSnapshot } from "../../../types/measurements";
import { SimulationApiError } from "../../../api/errors";

const mockCircuit: CircuitDocument = {
  schema_version: "1.0",
  circuit_id: "test-circuit-1",
  metadata: { name: "Test Circuit" },
  analysis: {
    mode: "dc",
    ac_frequency_hz: 60,
    t_stop_s: 0.01,
    t_step_s: 0.0001,
  },
  components: [
    {
      id: "comp_v1",
      type: "dc_voltage_source",
      designator: "V1",
      parameters: { voltage: 10 },
      terminals: [
        { id: "positive", name: "+", order: 0 },
        { id: "negative", name: "-", order: 1 },
      ],
      visual: null,
    },
    {
      id: "comp_r1",
      type: "resistor",
      designator: "R1",
      parameters: { resistance: 1000 },
      terminals: [
        { id: "1", name: "1", order: 0 },
        { id: "2", name: "2", order: 1 },
      ],
      visual: null,
    },
    {
      id: "comp_gnd",
      type: "ground",
      designator: "GND1",
      parameters: {},
      terminals: [{ id: "gnd", name: "gnd", order: 0 }],
      visual: null,
    },
  ],
  connections: [],
  junctions: [],
};

const mockDcSnapshot: MeasurementSnapshot = {
  runId: "run-dc-1",
  mode: "dc",
  completedAt: new Date().toISOString(),
  circuitId: "test-circuit-1",
  circuitFingerprint: "fingerprint-123",
  connectivity: {
    nodes: {
      n0: {
        id: "n0",
        is_ground: true,
        anchor: "terminal:comp_gnd:gnd",
        terminals: [
          { component_id: "comp_gnd", terminal_id: "gnd" },
          { component_id: "comp_v1", terminal_id: "negative" },
        ],
        junction_ids: [],
      },
      n1: {
        id: "n1",
        is_ground: false,
        anchor: "terminal:comp_v1:positive",
        terminals: [
          { component_id: "comp_v1", terminal_id: "positive" },
          { component_id: "comp_r1", terminal_id: "1" },
        ],
        junction_ids: [],
      },
    },
    terminal_nodes: {
      comp_v1: { positive: "n1", negative: "n0" },
      comp_r1: { "1": "n1", "2": "n0" },
      comp_gnd: { gnd: "n0" },
    },
    junction_nodes: {},
  },
  nodeVoltages: {
    n0: { kind: "scalar", value: 0 },
    n1: { kind: "scalar", value: 10 },
  },
  branchCurrents: {
    comp_v1: { kind: "scalar", value: -0.01 },
    comp_r1: { kind: "scalar", value: 0.01 },
    comp_gnd: { kind: "scalar", value: 0 },
  },
  componentVoltages: {
    comp_v1: { kind: "scalar", value: 10 },
    comp_r1: { kind: "scalar", value: 10 },
    comp_gnd: { kind: "scalar", value: 0 },
  },
  componentPowers: {
    comp_v1: { kind: "scalar", value: -0.1 }, // Supplying
    comp_r1: { kind: "scalar", value: 0.1 }, // Absorbing
    comp_gnd: { kind: "scalar", value: 0 }, // Neutral
  },
};

function createMockSimulation(
  overrides: Partial<UseSimulationReturn> = {},
): UseSimulationReturn {
  return {
    status: "idle",
    isSimulating: false,
    isValidating: false,
    canSimulate: true,
    disabledReason: undefined,
    isStale: false,
    latestResult: null,
    snapshot: null,
    validation: null,
    error: null,
    errorMessage: null,
    executionDurationMs: null,
    lastRunTimestamp: null,
    configuredEngine: "mna",
    runSimulation: vi.fn().mockResolvedValue(null),
    cancelSimulation: vi.fn(),
    clearError: vi.fn(),
    resetSimulation: vi.fn(),
    applySharedSimulationResult: vi.fn(() => false),
    applySharedSimulationFailure: vi.fn(() => false),
    ...overrides,
  };
}

describe("ResultsDock", () => {
  it("renders in collapsed state (height 38px) by default with Ready message", () => {
    const simulation = createMockSimulation();
    render(<ResultsDock simulation={simulation} circuit={mockCircuit} />);

    const dock = screen.getByTestId("results-dock");
    expect(dock).toBeDefined();
    expect(dock.style.height).toBe("38px");

    expect(screen.getByText(/SIMULATION RESULTS/i)).toBeDefined();
    expect(screen.getByText(/Ready to simulate/i)).toBeDefined();
    expect(screen.queryByTestId("tab-overview")).toBeNull();
  });

  it("expands and collapses when clicking the toggle header button", () => {
    const simulation = createMockSimulation();
    render(<ResultsDock simulation={simulation} circuit={mockCircuit} />);

    const toggleBtn = screen.getByTestId("results-dock-toggle");
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");

    // Click to expand
    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("results-dock").style.height).toBe("300px");

    // Tabs should now be visible
    expect(screen.getByTestId("tab-overview")).toBeDefined();
    expect(screen.getByTestId("tab-table")).toBeDefined();
    expect(screen.queryByTestId("tab-waveforms")).toBeNull();
    expect(screen.getByTestId("tab-phasors")).toBeDefined();
    expect(screen.getByTestId("tab-diagnostics")).toBeDefined();

    // Click to collapse
    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByTestId("results-dock").style.height).toBe("38px");
    expect(screen.queryByTestId("tab-overview")).toBeNull();
  });

  it("auto-expands and switches to DC table on successful DC simulation", () => {
    const simulation = createMockSimulation({
      status: "success",
      snapshot: mockDcSnapshot,
      executionDurationMs: 4.2,
      lastRunTimestamp: Date.now(),
    });

    render(<ResultsDock simulation={simulation} circuit={mockCircuit} />);

    const dock = screen.getByTestId("results-dock");
    expect(dock.style.height).toBe("300px");

    // DC Operating Point tab should be active
    expect(screen.getByTestId("results-table-tab")).toBeDefined();

    // Verify node voltages table contains n0 (GND) and n1
    expect(screen.getByText("n0")).toBeDefined();
    expect(screen.getByText("GND (0 V)")).toBeDefined();
    expect(screen.getByText("n1")).toBeDefined();
    expect(screen.getAllByText("10.000 V").length).toBeGreaterThanOrEqual(1);

    // Verify component table contains R1 and V1 with power directions
    expect(screen.getByLabelText("R1")).toBeDefined();
    expect(screen.getByLabelText("V1")).toBeDefined();
    expect(screen.getByText("Absorbing")).toBeDefined();
    expect(screen.getByText("Supplying")).toBeDefined();
  });

  it("switches tabs when clicking different tab headers", () => {
    const simulation = createMockSimulation({
      status: "success",
      snapshot: mockDcSnapshot,
    });

    render(<ResultsDock simulation={simulation} circuit={mockCircuit} />);

    // Initially on table tab
    expect(screen.getByTestId("results-table-tab")).toBeDefined();

    // Click Overview tab
    fireEvent.click(screen.getByTestId("tab-overview"));
    expect(screen.getByTestId("results-overview-tab")).toBeDefined();
    expect(screen.getByText(/Solver & Verification/i)).toBeDefined();

    // Click Diagnostics tab
    fireEvent.click(screen.getByTestId("tab-diagnostics"));
    expect(screen.getByTestId("diagnostics-tab")).toBeDefined();
  });

  it("renders Stale banner and pill when circuit has been modified", () => {
    const simulation = createMockSimulation({
      status: "success",
      snapshot: mockDcSnapshot,
      isStale: true,
    });

    render(<ResultsDock simulation={simulation} circuit={mockCircuit} />);

    expect(screen.getByTestId("stale-pill")).toBeDefined();
    expect(screen.getByText("Stale")).toBeDefined();

    // Switch to Overview tab to check stale banner
    fireEvent.click(screen.getByTestId("tab-overview"));
    expect(screen.getByTestId("stale-result-banner")).toBeDefined();
    expect(screen.getByText(/Circuit modified — results may be out of date/i)).toBeDefined();
  });

  it("displays loading overlay and Cancel button during in-flight simulation while preserving previous results", () => {
    const cancelMock = vi.fn();
    const simulation = createMockSimulation({
      status: "simulating",
      isSimulating: true,
      snapshot: mockDcSnapshot, // Previous results preserved!
      cancelSimulation: cancelMock,
    });

    render(<ResultsDock simulation={simulation} circuit={mockCircuit} />);

    // Dock can be opened to see loading overlay over previous results
    fireEvent.click(screen.getByTestId("results-dock-toggle"));

    expect(screen.getByTestId("dock-loading-overlay")).toBeDefined();
    expect(screen.getByText(/Running MNA numerical simulation.../i)).toBeDefined();

    // Cancel button in dock header
    const cancelBtn = screen.getByTestId("dock-cancel-button");
    expect(cancelBtn).toBeDefined();

    fireEvent.click(cancelBtn);
    expect(cancelMock).toHaveBeenCalledTimes(1);
  });

  it("triggers re-run when clicking Re-run button", () => {
    const rerunMock = vi.fn().mockResolvedValue(null);
    const simulation = createMockSimulation({
      status: "success",
      snapshot: mockDcSnapshot,
      runSimulation: rerunMock,
    });

    render(<ResultsDock simulation={simulation} circuit={mockCircuit} />);

    const rerunBtn = screen.getByTestId("dock-rerun-button");
    expect(rerunBtn).toBeDefined();

    fireEvent.click(rerunBtn);
    expect(rerunMock).toHaveBeenCalledTimes(1);
  });

  it("auto-expands dock to Diagnostics tab on simulation error and displays error details", () => {
    const error = new SimulationApiError({
      message: "Matrix singular: missing ground reference",
      code: "SINGULAR_CIRCUIT",
      statusCode: 422,
      suggestion: "Add a ground (GND) component",
    });

    const simulation = createMockSimulation({
      status: "error",
      error,
      errorMessage: error.message,
      snapshot: null,
    });

    render(<ResultsDock simulation={simulation} circuit={mockCircuit} />);

    // Auto-expands to 300px on error
    expect(screen.getByTestId("results-dock").style.height).toBe("300px");
    expect(screen.getByText("Simulation Error")).toBeDefined();

    // Diagnostics tab is automatically selected
    expect(screen.getByTestId("diagnostics-tab")).toBeDefined();
    expect(screen.getByText(/Matrix singular: missing ground reference/i)).toBeDefined();
    expect(screen.getByText(/Add a ground \(GND\) component/i)).toBeDefined();
  });

  it("retains previous results when subsequent run fails with an error", () => {
    const error = new SimulationApiError({
      message: "Transient convergence failure",
      code: "SOLVER_CONVERGENCE_ERROR",
      statusCode: 422,
    });

    const simulation = createMockSimulation({
      status: "error",
      error,
      errorMessage: error.message,
      snapshot: mockDcSnapshot, // Previous snapshot retained!
    });

    render(<ResultsDock simulation={simulation} circuit={mockCircuit} />);

    // Dock auto-expands on error, previous results retained and accessible via table tab
    expect(screen.getByTestId("results-dock").style.height).toBe("300px");
    fireEvent.click(screen.getByTestId("tab-table"));
    expect(screen.getByTestId("results-table-tab")).toBeDefined();
    expect(screen.getByLabelText("R1")).toBeDefined();
  });

  it("auto-expands and renders AC Phasors tab on AC simulation", () => {
    const acSnapshot: MeasurementSnapshot = {
      runId: "run-ac-1",
      mode: "ac",
      completedAt: new Date().toISOString(),
      circuitId: "test-circuit-1",
      circuitFingerprint: "fp-ac",
      connectivity: mockDcSnapshot.connectivity,
      nodeVoltages: {
        n0: { kind: "phasor", value: { real: 0, imag: 0 } },
        n1: { kind: "phasor", value: { real: 10, imag: 0 } },
      },
      branchCurrents: {
        comp_r1: { kind: "phasor", value: { real: 0.01, imag: 0 } },
      },
      componentVoltages: {
        comp_r1: { kind: "phasor", value: { real: 10, imag: 0 } },
      },
      componentPowers: {
        comp_r1: { kind: "phasor", value: { real: 0.05, imag: 0 } },
      },
    };

    const simulation = createMockSimulation({
      status: "success",
      snapshot: acSnapshot,
      latestResult: {
        run_id: "run-ac-1",
        project_id: null,
        revision: null,
        mode: "ac",
        status: "completed",
        result: {
          circuit_id: "test-circuit-1",
          frequency_hz: 1000,
          omega_rad_s: 6283.18,
          node_voltages: { n0: { real: 0, imag: 0 }, n1: { real: 10, imag: 0 } },
          branch_currents: {},
          component_voltages: {},
          complex_powers: {},
          connectivity: mockDcSnapshot.connectivity,
        },
        error: null,
        verification: null,
        created_at: new Date().toISOString(),
      },
    });

    render(<ResultsDock simulation={simulation} circuit={mockCircuit} />);

    expect(screen.getByTestId("phasor-table-tab")).toBeDefined();
    expect(screen.getByText("1.000 kHz")).toBeDefined();
    expect(screen.getByText("6.283 krad/s")).toBeDefined();
    expect(screen.getByText("Node Phasors")).toBeDefined();
    expect(screen.getByText(/Component Branch Phasors & Complex Impedance/i)).toBeDefined();
    expect(screen.getByText("Component Complex Power & PF")).toBeDefined();
  });

  it("auto-expands and switches to Overview tab on Transient simulation", () => {
    const transSnapshot: MeasurementSnapshot = {
      runId: "run-trans-1",
      mode: "transient",
      completedAt: new Date().toISOString(),
      circuitId: "test-circuit-1",
      circuitFingerprint: "fp-trans",
      connectivity: mockDcSnapshot.connectivity,
      nodeVoltages: {
        n1: {
          kind: "waveform",
          timePoints: [0, 0.001, 0.002],
          values: [0, 5, 10],
        },
      },
      branchCurrents: {
        comp_r1: {
          kind: "waveform",
          timePoints: [0, 0.001, 0.002],
          values: [0, 0.005, 0.01],
        },
      },
      componentVoltages: {},
      componentPowers: {},
    };

    const simulation = createMockSimulation({
      status: "success",
      snapshot: transSnapshot,
    });

    render(<ResultsDock simulation={simulation} circuit={mockCircuit} />);

    expect(screen.getByTestId("results-overview-tab")).toBeDefined();
    expect(screen.queryByTestId("tab-waveforms")).toBeNull();
  });

  it("displays ngspice verification comparison in Diagnostics tab when verification data is present", () => {
    const simulation = createMockSimulation({
      status: "success",
      snapshot: mockDcSnapshot,
      latestResult: {
        run_id: "run-ver-1",
        project_id: null,
        revision: null,
        mode: "dc",
        status: "completed",
        result: {},
        error: null,
        verification: {
          status: "passed",
          mode: "dc",
          discrepancy_count: 0,
          max_absolute_error: 1.2e-8,
          max_relative_error: 0.000001,
          comparisons: [
            {
              target: "V(n1)",
              mna_value: 10.0,
              spice_value: 10.00000001,
              absolute_error: 1e-8,
              relative_error: 1e-9,
              passed: true,
            },
          ],
        },
        created_at: new Date().toISOString(),
      },
    });

    render(<ResultsDock simulation={simulation} circuit={mockCircuit} />);

    fireEvent.click(screen.getByTestId("tab-diagnostics"));

    expect(screen.getByTestId("diagnostics-verification-section")).toBeDefined();
    expect(screen.getByText("ngspice Cross-Verification")).toBeDefined();
    expect(screen.getByText("V(n1)")).toBeDefined();
    expect(screen.getByText("PASS")).toBeDefined();
  });

  it("calls onSelectComponent when clicking an affected component ID in Diagnostics tab", () => {
    const onSelect = vi.fn();
    const error = new SimulationApiError({
      message: "Unconnected terminal on resistor R1",
      code: "DISCONNECTED_TERMINAL",
      statusCode: 422,
    });

    const simulation = createMockSimulation({
      status: "error",
      error,
      errorMessage: error.message,
      snapshot: null,
      validation: {
        circuit_id: "test-circuit-1",
        is_valid: false,
        readiness: { dc: false, ac: false, transient: false },
        diagnostics: [
          {
            code: "DISCONNECTED_TERMINAL",
            message: "Resistor R1 terminal is unconnected",
            severity: "error",
            component_ids: ["R1"],
            node_ids: [],
          },
        ],
      },
    });

    render(
      <ResultsDock
        simulation={simulation}
        circuit={mockCircuit}
        onSelectComponent={onSelect}
      />
    );

    const compBtn = screen.getByRole("button", { name: "Focus component R1" });
    expect(compBtn).toBeDefined();
    fireEvent.click(compBtn);
    expect(onSelect).toHaveBeenCalledWith("R1");
  });
});
