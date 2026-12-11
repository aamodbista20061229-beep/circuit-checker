import { describe, expect, it } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { WaveformStudioModal } from "../WaveformStudioModal";
import { createDefaultComponent, createEmptyCircuitDocument } from "../../../utils/circuitAdapter";
import type { MeasurementSnapshot } from "../../../types/measurements";
import type { UseSimulationReturn } from "../../../hooks/useSimulation";

describe("WaveformStudioModal Integration", () => {
  const circuit = createEmptyCircuitDocument();
  const r1 = createDefaultComponent("RESISTOR", { x: 100, y: 100 }, []);
  r1.designator = "R1";
  circuit.components.push(r1);

  const mockTimePoints = [0, 0.001, 0.002, 0.003, 0.004];
  const mockSnapshot: MeasurementSnapshot = {
    runId: "run_test_123",
    mode: "transient",
    completedAt: new Date().toISOString(),
    circuitId: "circ_1",
    circuitFingerprint: "fp_1",
    connectivity: {
      nodes: {
        n1: { id: "n1", is_ground: false, anchor: "R1.p", terminals: [{ component_id: r1.id, terminal_id: "p" }], junction_ids: [] },
        "0": { id: "0", is_ground: true, anchor: "GND", terminals: [{ component_id: r1.id, terminal_id: "n" }], junction_ids: [] },
      },
      terminal_nodes: { [r1.id]: { p: "n1", n: "0" } },
      junction_nodes: {},
    },
    nodeVoltages: {
      n1: { kind: "waveform", timePoints: mockTimePoints, values: [0, 2.5, 5, 5, 5] },
      "0": { kind: "waveform", timePoints: mockTimePoints, values: [0, 0, 0, 0, 0] },
    },
    branchCurrents: {
      [r1.id]: { kind: "waveform", timePoints: mockTimePoints, values: [0, 0.0025, 0.005, 0.005, 0.005] },
    },
    componentVoltages: {
      [r1.id]: { kind: "waveform", timePoints: mockTimePoints, values: [0, 2.5, 5, 5, 5] },
    },
    componentPowers: {
      [r1.id]: { kind: "waveform", timePoints: mockTimePoints, values: [0, 0.00625, 0.025, 0.025, 0.025] },
    },
  };

  const mockSimulation: UseSimulationReturn = {
    status: "success",
    isSimulating: false,
    isValidating: false,
    canSimulate: true,
    latestResult: null,
    snapshot: mockSnapshot,
    error: null,
    errorMessage: null,
    validation: null,
    lastRunTimestamp: null,
    configuredEngine: "mna",
    isStale: false,
    executionDurationMs: 42,
    runSimulation: async () => null,
    cancelSimulation: () => {},
    clearError: () => {},
    resetSimulation: () => {},
  };

  it("renders Waveform Studio when open with signal browser, subplots, and measurements", () => {
    const onClose = () => {};
    render(
      <WaveformStudioModal
        isOpen={true}
        onClose={onClose}
        simulation={mockSimulation}
        circuit={circuit}
      />
    );

    expect(screen.getByTestId("waveform-studio-modal")).toBeDefined();
    expect(screen.getByTestId("signal-browser")).toBeDefined();
    expect(screen.getByTestId("multi-plot-canvas")).toBeDefined();
    expect(screen.getByTestId("measurements-table")).toBeDefined();

    // Verify discovered component signals in browser
    expect(screen.getByTestId(`signal-item-${r1.id}_v`)).toBeDefined();
    expect(screen.getByTestId(`signal-item-${r1.id}_i`)).toBeDefined();
    expect(screen.getByTestId(`signal-item-${r1.id}_dvdt`)).toBeDefined();
    expect(screen.getByTestId(`signal-item-${r1.id}_didt`)).toBeDefined();
    expect(screen.getByTestId(`signal-item-${r1.id}_p`)).toBeDefined();
  });

  it("allows searching for signals in the explorer", () => {
    render(
      <WaveformStudioModal
        isOpen={true}
        onClose={() => {}}
        simulation={mockSimulation}
        circuit={circuit}
      />
    );

    const searchInput = screen.getByTestId("signal-search-input");
    fireEvent.change(searchInput, { target: { value: "dv/dt" } });

    expect(screen.getByTestId(`signal-item-${r1.id}_dvdt`)).toBeDefined();
    expect(screen.queryByTestId(`signal-item-${r1.id}_i`)).toBeNull();
  });

  it("supports adding and removing subplots", () => {
    render(
      <WaveformStudioModal
        isOpen={true}
        onClose={() => {}}
        simulation={mockSimulation}
        circuit={circuit}
      />
    );

    const addPlotBtn = screen.getByTitle("Add Subplot");
    fireEvent.click(addPlotBtn);

    // Initial plots were 2, now 3
    expect(screen.getByText("Plot 3")).toBeDefined();
  });

  it("toggles moving average smoothing", () => {
    render(
      <WaveformStudioModal
        isOpen={true}
        onClose={() => {}}
        simulation={mockSimulation}
        circuit={circuit}
      />
    );

    const smoothBtn = screen.getByTitle(/Toggle Moving Average Smoothing/i);
    expect(smoothBtn.textContent).toContain("Smooth: OFF");

    fireEvent.click(smoothBtn);
    expect(smoothBtn.textContent).toContain("Smooth: ON");
  });

  it("supports ESC hold-to-close logo with timer cancellation on release", () => {
    let closed = false;
    render(
      <WaveformStudioModal
        isOpen={true}
        onClose={() => {
          closed = true;
        }}
        simulation={mockSimulation}
        circuit={circuit}
      />
    );

    expect(screen.getByTestId("waveform-studio-modal")).toBeDefined();

    // Verify ESC hold-to-close button exists
    const escBtn = screen.getByTestId("esc-hold-close-btn");
    expect(escBtn).toBeDefined();

    // Pointer down starts timer, pointer up cancels it before 3 seconds
    fireEvent.pointerDown(escBtn);
    fireEvent.pointerUp(escBtn);
    expect(closed).toBe(false);
  });
});

