import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MeasurementsTable } from "../MeasurementsTable";
import type { SignalDefinition } from "../../../utils/waveformSignalEngine";

describe("MeasurementsTable Component", () => {
  const timePoints = [0, 0.001, 0.002, 0.003, 0.004];

  const mockVoltageSignal: SignalDefinition = {
    id: "sig_v1",
    kind: "voltage",
    sourceType: "component",
    sourceId: "r1",
    sourceName: "R1",
    label: "R1 Voltage",
    symbol: "v_{R1}(t)",
    unit: "V",
    category: "Voltage",
    rawValues: [0, 2.5, 5, 5, 5],
    values: [0, 2.5, 5, 5, 5],
    displayValues: [0, 2.5, 5, 5, 5],
    color: "#38bdf8",
    lineWidth: 1.5,
    lineStyle: "solid",
    pointMarkers: false,
    visible: true,
    isSmoothed: false,
  };

  const mockPeriodicSignal: SignalDefinition = {
    id: "sig_sine",
    kind: "voltage",
    sourceType: "component",
    sourceId: "v1",
    sourceName: "V1",
    label: "AC Sine Source",
    symbol: "v_{V1}(t)",
    unit: "V",
    category: "Voltage",
    // 1 kHz sine: 10 cycles, sample rate 100 kHz (1000 points)
    rawValues: Array.from({ length: 1000 }, (_, i) => {
      const t = i * 0.00001;
      return 5 * Math.sin(2 * Math.PI * 1000 * t);
    }),
    values: Array.from({ length: 1000 }, (_, i) => {
      const t = i * 0.00001;
      return 5 * Math.sin(2 * Math.PI * 1000 * t);
    }),
    displayValues: Array.from({ length: 1000 }, (_, i) => {
      const t = i * 0.00001;
      return 5 * Math.sin(2 * Math.PI * 1000 * t);
    }),
    color: "#4ade80",
    lineWidth: 1.5,
    lineStyle: "solid",
    pointMarkers: false,
    visible: true,
    isSmoothed: false,
  };
  const periodicTimePoints = Array.from({ length: 1000 }, (_, i) => i * 0.00001);

  it("renders empty state gracefully when no active signals", () => {
    render(
      <MeasurementsTable
        signals={[]}
        timePoints={[]}
        cursorA={null}
        cursorB={null}
      />
    );

    expect(screen.getByTestId("measurements-table")).toBeDefined();
    expect(screen.getByText("No active signals to measure.")).toBeDefined();
    expect(screen.getByText("Data: Raw Simulation (Exact)")).toBeDefined();
  });

  it("renders metrics table with exact raw simulation values", () => {
    render(
      <MeasurementsTable
        signals={[mockVoltageSignal]}
        timePoints={timePoints}
        cursorA={null}
        cursorB={null}
      />
    );

    // Header metrics
    expect(screen.getByText("Min")).toBeDefined();
    expect(screen.getByText("Max")).toBeDefined();
    expect(screen.getByText("Pk-to-Pk")).toBeDefined();
    expect(screen.getByText("RMS")).toBeDefined();
    expect(screen.getByText("Mean")).toBeDefined();

    // Data row contains formatted values
    expect(screen.getByText("0.000 V")).toBeDefined();
    expect(screen.getAllByText("5.000 V").length).toBeGreaterThanOrEqual(1);
  });

  it("displays cursor interpolation and delta readouts", () => {
    render(
      <MeasurementsTable
        signals={[mockVoltageSignal]}
        timePoints={timePoints}
        cursorA={0.001} // v = 2.5 V
        cursorB={0.002} // v = 5.0 V
      />
    );

    // Cursor readouts in top bar
    expect(screen.getAllByText("1.000 ms").length).toBeGreaterThanOrEqual(1); // Cursor A time
    expect(screen.getAllByText("2.000 ms").length).toBeGreaterThanOrEqual(1); // Cursor B time

    // Table contains Val @ A (2.5 V), Val @ B (5.0 V), ΔVal (2.5 V)
    expect(screen.getAllByText("2.500 V").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("5.000 V").length).toBeGreaterThanOrEqual(1);
  });

  it("suppresses step response metrics for periodic sinusoidal signals", () => {
    render(
      <MeasurementsTable
        signals={[mockPeriodicSignal]}
        timePoints={periodicTimePoints}
        cursorA={null}
        cursorB={null}
      />
    );

    // Sine wave frequency should be detected as 1.000 kHz
    expect(screen.getByText("1.000 kHz")).toBeDefined();
    expect(screen.getByText("1.000 ms")).toBeDefined(); // Period T = 1 ms

    // Step metrics (Rise, Fall, Settling, Overshoot) should be rendered as "—"
    const dashes = screen.getAllByText("—");
    expect(dashes.length).toBeGreaterThanOrEqual(3);
  });

  it("guards against calculating derivatives across switching discontinuities", () => {
    const switchingEvents = [0.0015]; // Switch event at t = 1.5ms

    render(
      <MeasurementsTable
        signals={[mockVoltageSignal]}
        timePoints={timePoints}
        cursorA={0.001} // 1ms
        cursorB={0.002} // 2ms (straddles switch event at 1.5ms)
        eventTimes={switchingEvents}
      />
    );

    // Top bar warns of discontinuity
    expect(screen.getByText(/⚠ Discontinuity Between Cursors/i)).toBeDefined();

    // Table displays Discont. (N/A) for slope
    expect(screen.getByText("Discont. (N/A)")).toBeDefined();
  });
});
