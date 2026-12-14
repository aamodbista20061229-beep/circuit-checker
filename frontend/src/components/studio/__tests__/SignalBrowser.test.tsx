import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { SignalBrowser } from "../SignalBrowser";
import type { SignalDefinition } from "../../../utils/waveformSignalEngine";

describe("SignalBrowser Component - Progressive Disclosure", () => {
  const commonVoltageSignal: SignalDefinition = {
    id: "sig_v1",
    kind: "voltage",
    sourceType: "node",
    sourceId: "node_1",
    sourceName: "Node 1",
    label: "Node 1 Voltage",
    symbol: "v_1(t)",
    unit: "V",
    category: "Voltage",
    rawValues: [0, 5],
    values: [0, 5],
  };

  const commonCurrentSignal: SignalDefinition = {
    id: "sig_i1",
    kind: "current",
    sourceType: "component",
    sourceId: "r1",
    sourceName: "R1",
    label: "R1 Current",
    symbol: "i_{R1}(t)",
    unit: "A",
    category: "Current",
    rawValues: [0, 0.01],
    values: [0, 0.01],
  };

  const commonPowerSignal: SignalDefinition = {
    id: "sig_p1",
    kind: "power_instantaneous",
    sourceType: "component",
    sourceId: "r1",
    sourceName: "R1",
    label: "R1 Power",
    symbol: "p_{R1}(t)",
    unit: "W",
    category: "Power & Energy",
    rawValues: [0, 0.05],
    values: [0, 0.05],
  };

  const advancedDerivativeSignal: SignalDefinition = {
    id: "sig_dvdt",
    kind: "voltage_deriv1",
    sourceType: "node",
    sourceId: "node_1",
    sourceName: "Node 1",
    label: "Node 1 dv/dt",
    symbol: "\\frac{dv_1}{dt}",
    unit: "V/s",
    category: "Derivatives",
    rawValues: [1000, 0],
    values: [1000, 0],
  };

  const advancedEnergySignal: SignalDefinition = {
    id: "sig_e1",
    kind: "energy_stored",
    sourceType: "component",
    sourceId: "c1",
    sourceName: "C1",
    label: "C1 Energy",
    symbol: "E_{C1}(t)",
    unit: "J",
    category: "Power & Energy",
    rawValues: [0, 0.001],
    values: [0, 0.001],
  };

  const allSignals = [
    commonVoltageSignal,
    commonCurrentSignal,
    commonPowerSignal,
    advancedDerivativeSignal,
    advancedEnergySignal,
  ];

  it("renders common signals visible by default and keeps advanced signals collapsed", () => {
    render(
      <SignalBrowser
        signals={allSignals}
        activeSignalIdsByPlot={{ p1: ["sig_v1"] }}
        activePlotId="p1"
        onToggleSignalInPlot={vi.fn()}
      />
    );

    // Common signals are directly visible
    expect(screen.getByText("Common Signals")).toBeDefined();
    expect(screen.getByTestId("signal-item-sig_v1")).toBeDefined();
    expect(screen.getByTestId("signal-item-sig_i1")).toBeDefined();
    expect(screen.getByTestId("signal-item-sig_p1")).toBeDefined();

    // Advanced signals header button is visible, but the list is collapsed
    expect(screen.getByTestId("toggle-advanced-signals")).toBeDefined();
    expect(screen.queryByTestId("advanced-signals-list")).toBeNull();
    expect(screen.queryByTestId("signal-item-sig_dvdt")).toBeNull();
    expect(screen.queryByTestId("signal-item-sig_e1")).toBeNull();
  });

  it("expands advanced signals when toggle button is clicked", () => {
    render(
      <SignalBrowser
        signals={allSignals}
        activeSignalIdsByPlot={{ p1: [] }}
        activePlotId="p1"
        onToggleSignalInPlot={vi.fn()}
      />
    );

    const toggleBtn = screen.getByTestId("toggle-advanced-signals");
    fireEvent.click(toggleBtn);

    // Advanced list now visible
    expect(screen.getByTestId("advanced-signals-list")).toBeDefined();
    expect(screen.getByTestId("signal-item-sig_dvdt")).toBeDefined();
    expect(screen.getByTestId("signal-item-sig_e1")).toBeDefined();

    // Clicking again collapses it
    fireEvent.click(toggleBtn);
    expect(screen.queryByTestId("advanced-signals-list")).toBeNull();
  });

  it("automatically searches and expands across both common and advanced signals", () => {
    render(
      <SignalBrowser
        signals={allSignals}
        activeSignalIdsByPlot={{ p1: [] }}
        activePlotId="p1"
        onToggleSignalInPlot={vi.fn()}
      />
    );

    const searchInput = screen.getByTestId("signal-search-input");
    fireEvent.change(searchInput, { target: { value: "dv/dt" } });

    // Should automatically match and reveal the derivative signal
    expect(screen.getByTestId("signal-item-sig_dvdt")).toBeDefined();
    // Common signals that don't match are filtered out
    expect(screen.queryByTestId("signal-item-sig_v1")).toBeNull();
  });

  it("toggles signal assignment in plot when checkbox clicked", () => {
    const handleToggle = vi.fn();
    render(
      <SignalBrowser
        signals={allSignals}
        activeSignalIdsByPlot={{ p1: ["sig_v1"] }}
        activePlotId="p1"
        onToggleSignalInPlot={handleToggle}
      />
    );

    const checkbox = screen.getByTestId("signal-item-sig_i1").querySelector("input");
    expect(checkbox).toBeDefined();
    fireEvent.click(checkbox!);

    expect(handleToggle).toHaveBeenCalledWith("p1", "sig_i1");
  });
});
