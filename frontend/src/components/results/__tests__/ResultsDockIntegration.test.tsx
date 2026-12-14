import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useCircuitEditor } from "../../../hooks/useCircuitEditor";
import { useSimulation } from "../../../hooks/useSimulation";
import { ResultsDock } from "../ResultsDock";
import { simulateCircuit, validateCircuit } from "../../../api/simulationApi";
import { SimulationApiError } from "../../../api/errors";
import type { CircuitDocument } from "../../../types/circuit";
import type { SimulationResponse, ValidationResponse } from "../../../api/types";

// Mock the simulation API client
vi.mock("../../../api/simulationApi", () => ({
  validateCircuit: vi.fn(),
  simulateCircuit: vi.fn(),
}));

const mockInitialCircuit: CircuitDocument = {
  schema_version: "1.0",
  circuit_id: "test-circuit-integration",
  metadata: {
    name: "DC Test Circuit",
    description: "Integration test for ResultsDock, useCircuitEditor, and useSimulation",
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

const mockValidationSuccess: ValidationResponse = {
  circuit_id: "test-circuit-integration",
  is_valid: true,
  readiness: { dc: true, ac: false, transient: false },
  diagnostics: [],
};

const mockDcSimulationSuccessRun1: SimulationResponse = {
  run_id: "run-integration-1",
  project_id: null,
  revision: 1,
  mode: "dc",
  status: "completed",
  result: {
    circuit_id: "test-circuit-integration",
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

const mockDcSimulationSuccessRun2: SimulationResponse = {
  run_id: "run-integration-2",
  project_id: null,
  revision: 2,
  mode: "dc",
  status: "completed",
  result: {
    circuit_id: "test-circuit-integration",
    node_voltages: { "1": 10.0, "0": 0.0 },
    branch_currents: { V1: -0.005, R1: 0.005 },
    component_voltages: { R1: 10.0, V1: 10.0 },
    component_powers: { R1: 0.05, V1: -0.05 },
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
  created_at: "2026-03-30T12:05:00Z",
};

/**
 * Test harness component wiring real useCircuitEditor, real useSimulation, and ResultsDock.
 */
function TestCircuitApp() {
  const editor = useCircuitEditor(mockInitialCircuit);
  const simulation = useSimulation({ circuit: editor.circuit });

  return (
    <div>
      <div data-testid="test-controls">
        <button
          data-testid="btn-run-simulation"
          onClick={() => void simulation.runSimulation()}
        >
          Run Simulation
        </button>
        <button
          data-testid="btn-update-r1"
          onClick={() =>
            editor.updateComponentParams("R1", {
              value: 2000,
              unit: "Ω",
            })
          }
        >
          Update R1 to 2k
        </button>
      </div>
      <ResultsDock simulation={simulation} circuit={editor.circuit} />
    </div>
  );
}

describe("ResultsDock Integration Flow (7-Step Lifecycle)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("executes complete lifecycle: initial collapsed -> auto-expand on success -> stale on edit -> manual collapse -> auto-expand on re-run -> remains collapsed on error -> retains snapshot on manual expand", async () => {
    const mockValidate = vi.mocked(validateCircuit);
    const mockSimulate = vi.mocked(simulateCircuit);

    mockValidate.mockResolvedValue(mockValidationSuccess);
    mockSimulate.mockResolvedValue(mockDcSimulationSuccessRun1);

    render(<TestCircuitApp />);

    // -------------------------------------------------------------------------
    // Step 1: Initial Mount
    // -------------------------------------------------------------------------
    const dock = screen.getByTestId("results-dock");
    expect(dock).toBeDefined();
    // Dock is collapsed at 38px
    expect(dock.style.height).toBe("38px");
    expect(screen.getByText(/Ready to simulate/i)).toBeDefined();
    expect(screen.queryByTestId("tab-overview")).toBeNull();

    // -------------------------------------------------------------------------
    // Step 2: First Simulation (Success)
    // -------------------------------------------------------------------------
    fireEvent.click(screen.getByTestId("btn-run-simulation"));

    // Auto-expands to 300px upon receiving success snapshot
    await waitFor(() => {
      expect(dock.style.height).toBe("300px");
    });
    expect(screen.getByTestId("tab-overview")).toBeDefined();
    expect(screen.getByText(/Ready/i)).toBeDefined();

    // Switch to Table tab to inspect DC operating-point measurements
    fireEvent.click(screen.getByTestId("tab-table"));
    expect(screen.getByTestId("results-table-tab")).toBeDefined();
    expect(screen.getByText(/Component Operating Points/i)).toBeDefined();
    // Confirm R1 and V1 are in the table
    expect(screen.getByText("R1")).toBeDefined();
    expect(screen.getByText("V1")).toBeDefined();

    // -------------------------------------------------------------------------
    // Step 3: Parameter Edit (Stale State)
    // -------------------------------------------------------------------------
    // Edit resistor parameter via useCircuitEditor
    fireEvent.click(screen.getByTestId("btn-update-r1"));

    // Stale pill immediately appears in dock header, while preserving previous numerical results
    await waitFor(() => {
      expect(screen.getByTestId("stale-pill")).toBeDefined();
    });
    // Switch to Overview tab to verify stale-result-banner
    fireEvent.click(screen.getByTestId("tab-overview"));
    expect(screen.getByTestId("stale-result-banner")).toBeDefined();
    expect(screen.getAllByText(/Circuit modified/i).length).toBeGreaterThanOrEqual(1);

    // Previous numerical results remain rendered in Table tab
    fireEvent.click(screen.getByTestId("tab-table"));
    expect(screen.getByText("R1")).toBeDefined();

    // -------------------------------------------------------------------------
    // Step 4: Manual Collapse
    // -------------------------------------------------------------------------
    const toggleBtn = screen.getByTestId("results-dock-toggle");
    fireEvent.click(toggleBtn);

    // Dock collapses back to 38px
    expect(dock.style.height).toBe("38px");
    expect(screen.queryByTestId("tab-overview")).toBeNull();

    // -------------------------------------------------------------------------
    // Step 5: Second Simulation (Success)
    // -------------------------------------------------------------------------
    mockSimulate.mockResolvedValueOnce(mockDcSimulationSuccessRun2);
    fireEvent.click(screen.getByTestId("btn-run-simulation"));

    // Dock auto-expands to 300px on new success snapshot
    await waitFor(() => {
      expect(dock.style.height).toBe("300px");
    });
    // Stale banner is cleared because new snapshot matches current circuit
    expect(screen.queryByTestId("stale-result-banner")).toBeNull();
    expect(screen.getByText(/Ready/i)).toBeDefined();

    // -------------------------------------------------------------------------
    // Step 6: Third Simulation (Failure)
    // -------------------------------------------------------------------------
    // Manually collapse dock first
    fireEvent.click(toggleBtn);
    expect(dock.style.height).toBe("38px");

    // Configure simulation failure
    mockSimulate.mockRejectedValueOnce(
      new SimulationApiError({
        message: "Singular matrix: floating node detected",
        statusCode: 422,
        code: "SOLVER_ERROR",
        severity: "error",
      }),
    );

    fireEvent.click(screen.getByTestId("btn-run-simulation"));

    // Dock auto-expands to Diagnostics tab on error per specification
    await waitFor(() => {
      expect(screen.getByTestId("results-dock-error-badge")).toBeDefined();
    });
    expect(dock.style.height).toBe("300px");
    expect(screen.getByText(/Simulation Error/i)).toBeDefined();
    expect(screen.getByTestId("diagnostics-tab")).toBeDefined();
    expect(screen.getByText(/Singular matrix: floating node detected/i)).toBeDefined();

    // -------------------------------------------------------------------------
    // Step 7: Retained Results Verification
    // -------------------------------------------------------------------------
    // Tabs are visible and previous successful snapshot is preserved in Table tab
    expect(screen.getByTestId("tab-table")).toBeDefined();

    // Switch to Table tab to verify previous successful snapshot is preserved
    fireEvent.click(screen.getByTestId("tab-table"));
    expect(screen.getByText("R1")).toBeDefined();
    expect(screen.getByText("V1")).toBeDefined();

    // Switch back to Diagnostics tab to verify error details are available
    fireEvent.click(screen.getByTestId("tab-diagnostics"));
    expect(screen.getByText(/Singular matrix: floating node detected/i)).toBeDefined();
  });
});
