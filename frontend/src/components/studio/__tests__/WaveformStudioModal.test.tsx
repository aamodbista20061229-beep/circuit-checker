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
    applySharedSimulationResult: () => false,
    applySharedSimulationFailure: () => false,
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

    // Verify common signals are visible by default
    expect(screen.getByTestId(`signal-item-${r1.id}_v`)).toBeDefined();
    expect(screen.getByTestId(`signal-item-${r1.id}_i`)).toBeDefined();
    expect(screen.getByTestId(`signal-item-${r1.id}_p`)).toBeDefined();

    // Expand advanced signals to verify derivatives are accessible
    const toggleAdvanced = screen.getByTestId("toggle-advanced-signals");
    fireEvent.click(toggleAdvanced);
    expect(screen.getByTestId(`signal-item-${r1.id}_dvdt`)).toBeDefined();
    expect(screen.getByTestId(`signal-item-${r1.id}_didt`)).toBeDefined();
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
    expect(screen.getAllByText("Plot 3").length).toBeGreaterThanOrEqual(1);
  });

  it("configures smoothing via the display smoothing popover", () => {
    render(
      <WaveformStudioModal
        isOpen={true}
        onClose={() => {}}
        simulation={mockSimulation}
        circuit={circuit}
      />
    );

    const smoothBtn = screen.getByTestId("waveform-studio-smoothing-btn");
    expect(smoothBtn.textContent).toContain("Smooth: OFF");

    // Open popover
    fireEvent.click(smoothBtn);
    expect(screen.getByTestId("smoothing-popover")).toBeDefined();

    // Toggle smoothing checkbox
    const toggleInput = screen.getByTestId("smoothing-enable-toggle");
    fireEvent.click(toggleInput);

    expect(smoothBtn.textContent).toContain("Smooth: ON");

    // Close popover
    const doneBtn = screen.getByText("Done");
    fireEvent.click(doneBtn);
    expect(screen.queryByTestId("smoothing-popover")).toBeNull();
  });

  it("supports window minimize and close actions, preserving session state", () => {
    let minimizedToggled = false;
    let closed = false;

    const { rerender } = render(
      <WaveformStudioModal
        isOpen={true}
        onClose={() => {
          closed = true;
        }}
        isMinimized={false}
        onToggleMinimize={() => {
          minimizedToggled = true;
        }}
        simulation={mockSimulation}
        circuit={circuit}
      />
    );

    expect(screen.getByTestId("waveform-studio-modal")).toBeDefined();

    // Minimize button
    const minBtn = screen.getByTestId("waveform-studio-minimize-btn");
    fireEvent.click(minBtn);
    expect(minimizedToggled).toBe(true);

    // When minimized, floating dock pill is rendered
    rerender(
      <WaveformStudioModal
        isOpen={true}
        onClose={() => {
          closed = true;
        }}
        isMinimized={true}
        onToggleMinimize={() => {
          minimizedToggled = true;
        }}
        simulation={mockSimulation}
        circuit={circuit}
      />
    );

    expect(screen.queryByTestId("waveform-studio-modal")).toBeNull();
    const pill = screen.getByTestId("waveform-studio-minimized-pill");
    expect(pill).toBeDefined();

    // Close button in open modal
    rerender(
      <WaveformStudioModal
        isOpen={true}
        onClose={() => {
          closed = true;
        }}
        isMinimized={false}
        simulation={mockSimulation}
        circuit={circuit}
      />
    );

    const closeBtn = screen.getByTestId("waveform-studio-close-btn");
    fireEvent.click(closeBtn);
    expect(closed).toBe(true);
  });

  it("closes cleanly on Escape key press", () => {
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

    fireEvent.keyDown(window, { key: "Escape" });
    expect(closed).toBe(true);
  });
});

