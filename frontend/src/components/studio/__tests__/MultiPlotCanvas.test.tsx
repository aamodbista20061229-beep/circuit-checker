import { describe, expect, it } from "vitest";
import { render, screen, fireEvent, createEvent } from "@testing-library/react";
import { MultiPlotCanvas } from "../MultiPlotCanvas";
import type { SignalDefinition } from "../../../utils/waveformSignalEngine";

describe("MultiPlotCanvas Component", () => {
  const timePoints = [0, 0.001, 0.002, 0.003, 0.004];

  const voltageSignal: SignalDefinition = {
    id: "sig_v",
    kind: "voltage",
    sourceType: "component",
    sourceId: "r1",
    sourceName: "R1",
    label: "R1 Voltage",
    symbol: "v_{R1}(t)",
    unit: "V",
    category: "Voltage",
    rawValues: [0, 2.5, 5.0, 5.0, 5.0],
    values: [0, 2.5, 5.0, 5.0, 5.0],
    displayValues: [0, 2.5, 5.0, 5.0, 5.0],
    color: "#38bdf8",
    lineWidth: 1.5,
    lineStyle: "solid",
    pointMarkers: false,
    visible: true,
    isSmoothed: false,
  };

  const currentSignal: SignalDefinition = {
    id: "sig_i",
    kind: "current",
    sourceType: "component",
    sourceId: "r1",
    sourceName: "R1",
    label: "R1 Current",
    symbol: "i_{R1}(t)",
    unit: "A",
    category: "Current",
    rawValues: [0, 0.0025, 0.005, 0.005, 0.005],
    values: [0, 0.0025, 0.005, 0.005, 0.005],
    displayValues: [0, 0.0025, 0.005, 0.005, 0.005],
    color: "#4ade80",
    lineWidth: 1.5,
    lineStyle: "solid",
    pointMarkers: false,
    visible: true,
    isSmoothed: false,
  };

  const derivativeSignal: SignalDefinition = {
    id: "sig_dvdt",
    kind: "voltage_deriv1",
    sourceType: "component",
    sourceId: "r1",
    sourceName: "R1",
    label: "R1 dv/dt",
    symbol: "\\frac{dv_{R1}}{dt}",
    unit: "V/s",
    category: "Derivatives",
    rawValues: [2500, 2500, 0, 0, 0],
    values: [2500, 2500, 0, 0, 0],
    displayValues: [2500, 2500, 0, 0, 0],
    color: "#f59e0b",
    lineWidth: 1.5,
    lineStyle: "solid",
    pointMarkers: false,
    visible: true,
    isSmoothed: false,
  };

  const basePlots = [
    {
      id: "p1",
      title: "Plot 1: Multivariable",
      signalIds: ["sig_v", "sig_i"],
    },
  ];

  it("renders subplot canvas with dual Y-axes for different physical units (V and A)", () => {
    render(
      <MultiPlotCanvas
        plots={basePlots}
        signals={[voltageSignal, currentSignal]}
        timePoints={timePoints}
        eventMarkers={[]}
        activePlotId="p1"
        onSelectPlot={() => {}}
        onRemovePlot={() => {}}
        onRenamePlot={() => {}}
        cursorA={null}
        cursorB={null}
        onUpdateCursorA={() => {}}
        onUpdateCursorB={() => {}}
      />
    );

    expect(screen.getByTestId("multi-plot-canvas")).toBeDefined();
    expect(screen.getByTestId("subplot-p1")).toBeDefined();

    // Verify both Primary (V) and Secondary (A) axes are labeled
    expect(screen.getByText(/Left:/i)).toBeDefined();
    expect(screen.getByText(/Right:/i)).toBeDefined();
  });

  it("prevents incompatible 3rd physical dimension from distorting dual axes", () => {
    const multiPlots = [
      {
        id: "p1",
        title: "Plot 1: Overloaded",
        signalIds: ["sig_v", "sig_i", "sig_dvdt"],
      },
    ];

    render(
      <MultiPlotCanvas
        plots={multiPlots}
        signals={[voltageSignal, currentSignal, derivativeSignal]}
        timePoints={timePoints}
        eventMarkers={[]}
        activePlotId="p1"
        onSelectPlot={() => {}}
        onRemovePlot={() => {}}
        onRenamePlot={() => {}}
        cursorA={null}
        cursorB={null}
        onUpdateCursorA={() => {}}
        onUpdateCursorB={() => {}}
      />
    );

    // Left axis remains V, Right axis remains A
    expect(screen.getByText(/Left:/i)).toBeDefined();
    expect(screen.getByText(/Right:/i)).toBeDefined();
    // V/s is not allowed to distort either ordinary axis
    expect(screen.queryByText(/Left:.*V\/s/i)).toBeNull();
  });

  it("opens integrated Reference Lines popover and adds a horizontal line without browser prompt()", () => {
    render(
      <MultiPlotCanvas
        plots={basePlots}
        signals={[voltageSignal, currentSignal]}
        timePoints={timePoints}
        eventMarkers={[]}
        activePlotId="p1"
        onSelectPlot={() => {}}
        onRemovePlot={() => {}}
        onRenamePlot={() => {}}
        cursorA={null}
        cursorB={null}
        onUpdateCursorA={() => {}}
        onUpdateCursorB={() => {}}
      />
    );

    const refLineBtn = screen.getByTitle("Manage Horizontal and Vertical Reference Lines");
    fireEvent.click(refLineBtn);

    // Reference Lines dialog is open
    expect(screen.getByTestId("reference-lines-dialog")).toBeDefined();

    // Type a value and add
    const valInput = screen.getByPlaceholderText("e.g. 5, -2.5, 1e-3");
    fireEvent.change(valInput, { target: { value: "3.3" } });

    const addBtn = screen.getByText("+ Add Line");
    fireEvent.click(addBtn);

    // Close popover
    const doneBtn = screen.getByText("Done");
    fireEvent.click(doneBtn);
    expect(screen.queryByTestId("reference-lines-dialog")).toBeNull();
  });

  it("opens integrated Axis Limits popover and validates limits without browser prompt()", () => {
    render(
      <MultiPlotCanvas
        plots={basePlots}
        signals={[voltageSignal, currentSignal]}
        timePoints={timePoints}
        eventMarkers={[]}
        activePlotId="p1"
        onSelectPlot={() => {}}
        onRemovePlot={() => {}}
        onRenamePlot={() => {}}
        cursorA={null}
        cursorB={null}
        onUpdateCursorA={() => {}}
        onUpdateCursorB={() => {}}
      />
    );

    const limitsBtn = screen.getByTitle("Configure Y-Axis Limits & Scale");
    fireEvent.click(limitsBtn);

    expect(screen.getByTestId("axis-limits-dialog")).toBeDefined();

    const applyBtn = screen.getByText("Apply Limits");
    fireEvent.click(applyBtn);

    expect(screen.queryByTestId("axis-limits-dialog")).toBeNull();
  });

  it("supports interactive cursor toggles and verifies no Snap control exists", () => {
    let curA: number | null = null;
    let curB: number | null = null;

    render(
      <MultiPlotCanvas
        plots={basePlots}
        signals={[voltageSignal, currentSignal]}
        timePoints={timePoints}
        eventMarkers={[]}
        activePlotId="p1"
        onSelectPlot={() => {}}
        onRemovePlot={() => {}}
        onRenamePlot={() => {}}
        cursorA={curA}
        cursorB={curB}
        onUpdateCursorA={(val) => {
          curA = val;
        }}
        onUpdateCursorB={(val) => {
          curB = val;
        }}
      />
    );

    // Cursor A toggle button
    const curABtn = screen.getByTitle("Toggle Cursor A (Drag directly across plot)");
    fireEvent.click(curABtn);
    expect(curA).not.toBeNull();

    // Cursor B toggle button
    const curBBtn = screen.getByTitle("Toggle Cursor B (Drag directly across plot)");
    fireEvent.click(curBBtn);
    expect(curB).not.toBeNull();

    // Verify Snap control is completely removed
    expect(screen.queryByText(/Snap:/i)).toBeNull();
    expect(screen.queryByTitle(/Toggle Snap/i)).toBeNull();
  });

  it("verifies pan and zoom buttons are removed, data tip mode toggles, and reference lines work on full fit view", () => {
    const { container } = render(
      <MultiPlotCanvas
        plots={basePlots}
        signals={[voltageSignal, currentSignal]}
        timePoints={timePoints}
        eventMarkers={[]}
        activePlotId="p1"
        onSelectPlot={() => {}}
        onRemovePlot={() => {}}
        onRenamePlot={() => {}}
        cursorA={0.001}
        cursorB={0.003}
        onUpdateCursorA={() => {}}
        onUpdateCursorB={() => {}}
      />
    );

    // Verify Zoom button, Pan button, and Fit View button are completely removed
    expect(screen.queryByTitle(/Box Zoom Mode/i)).toBeNull();
    expect(screen.queryByTitle(/Zoom In/i)).toBeNull();
    expect(screen.queryByTitle(/Zoom Out/i)).toBeNull();
    expect(screen.queryByTitle(/Reset Time & Axis Scale to Full Range/i)).toBeNull();
    expect(screen.queryByText("Fit View")).toBeNull();
    expect(screen.queryByTitle(/Pan Mode/i)).toBeNull();
    expect(screen.queryByRole("button", { name: "Pan" })).toBeNull();

    // Verify Data Tip mode toggle is available
    const dataTipBtn = screen.getByTitle("Toggle Data Tip Mode (Click on waveform to pin measurement callout)");
    expect(dataTipBtn).toBeDefined();
    fireEvent.click(dataTipBtn);
    expect(dataTipBtn.className).toContain("bg-[var(--accent-muted)]");

    // Toggle off Data Tip mode
    fireEvent.click(dataTipBtn);
    expect(dataTipBtn.className).not.toContain("bg-[var(--accent-muted)]");

    // Open Reference Line Popover
    const refLineBtn = screen.getByTitle("Manage Horizontal and Vertical Reference Lines");
    fireEvent.click(refLineBtn);
    expect(screen.getByTestId("reference-lines-dialog")).toBeDefined();

    // Add a reference line
    const valInput = screen.getByPlaceholderText(/e\.g\. 5, -2\.5, 1e-3/i);
    fireEvent.change(valInput, { target: { value: "3.5" } });
    const addBtn = screen.getByRole("button", { name: /\+ Add Line/i });
    fireEvent.click(addBtn);

    // Close reference line dialog
    const closeBtn = screen.getByRole("button", { name: "✕" });
    fireEvent.click(closeBtn);
    expect(screen.queryByTestId("reference-lines-dialog")).toBeNull();

    // Verify reference line rendered
    expect(container.querySelector(".pointer-events-none")).toBeDefined();

    // Reopen and delete reference line
    fireEvent.click(refLineBtn);
    const deleteBtn = screen.getByTitle(/Delete reference line/i);
    fireEvent.click(deleteBtn);
    fireEvent.click(screen.getByRole("button", { name: "✕" }));

    // Verification: Both cursors and plots remain intact and operational
    expect(screen.getByText("Cursor A")).toBeDefined();
    expect(screen.getByText("Cursor B")).toBeDefined();
    expect(screen.getByTestId("subplot-p1")).toBeDefined();
  });

  it("supports grid and peak markers toggles", () => {
    render(
      <MultiPlotCanvas
        plots={basePlots}
        signals={[voltageSignal, currentSignal]}
        timePoints={timePoints}
        eventMarkers={[]}
        activePlotId="p1"
        onSelectPlot={() => {}}
        onRemovePlot={() => {}}
        onRenamePlot={() => {}}
        cursorA={null}
        cursorB={null}
        onUpdateCursorA={() => {}}
        onUpdateCursorB={() => {}}
      />
    );

    const gridBtn = screen.getByTitle("Toggle Grid Lines");
    expect(gridBtn.textContent).toBe("Grid");
    fireEvent.click(gridBtn);

    const peaksBtn = screen.getByTitle("Toggle Peak and Minimum Markers");
    expect(peaksBtn.textContent).toBe("Peaks");
    fireEvent.click(peaksBtn);
  });

  it("strictly locks graph to full data range with no panning or wheel zooming", () => {
    let curA: number | null = 0.001;

    const { container } = render(
      <MultiPlotCanvas
        plots={basePlots}
        signals={[voltageSignal, currentSignal]}
        timePoints={timePoints}
        eventMarkers={[]}
        activePlotId="p1"
        onSelectPlot={() => {}}
        onRemovePlot={() => {}}
        onRenamePlot={() => {}}
        cursorA={curA}
        cursorB={null}
        onUpdateCursorA={(t) => {
          curA = t;
        }}
        onUpdateCursorB={() => {}}
      />
    );

    // Verify time span shows the full simulation bounds (0.000 s to 0.004 s = 4.000 ms span)
    expect(screen.getByText(/Span: 4\.000 ms/i)).toBeDefined();

    const svg = container.querySelector("[data-testid='subplot-p1'] svg");
    expect(svg).not.toBeNull();

    if (svg) {
      svg.getBoundingClientRect = () => ({
        left: 0,
        top: 0,
        width: 800,
        height: 240,
        right: 800,
        bottom: 240,
        x: 0,
        y: 0,
        toJSON: () => {},
      });

      // Pointer drag across the plot background should NOT pan or translate the time span
      const downEv1 = createEvent.pointerDown(svg);
      Object.assign(downEv1, { clientX: 300, clientY: 100, pointerId: 1 });
      fireEvent(svg, downEv1);

      const moveEv1 = createEvent.pointerMove(svg);
      Object.assign(moveEv1, { clientX: 450, clientY: 100, pointerId: 1 });
      fireEvent(svg, moveEv1);

      const upEv1 = createEvent.pointerUp(svg);
      Object.assign(upEv1, { clientX: 450, clientY: 100, pointerId: 1 });
      fireEvent(svg, upEv1);

      // Span remains strictly 4.000 ms
      expect(screen.getByText(/Span: 4\.000 ms/i)).toBeDefined();

      // Wheel event should NOT zoom or change the time span
      fireEvent.wheel(svg, { deltaY: -100 });
      expect(screen.getByText(/Span: 4\.000 ms/i)).toBeDefined();

      // Direct dragging of Cursor A works seamlessly within the locked fit view
      // Cursor A at t=0.001s is located at padLeft + (0.001/0.004) * plotWidth
      // In 660-width coordinate system: padLeft=68, padRight=68 (dual axis), plotWidth=524
      // xA = 68 + 0.25 * 524 = 199. With rect width=800, clientX = 199 * (800/660) ≈ 241.2
      const downEv2 = createEvent.pointerDown(svg);
      Object.assign(downEv2, { clientX: 241, clientY: 100, pointerId: 2 });
      fireEvent(svg, downEv2);

      const moveEv2 = createEvent.pointerMove(svg);
      Object.assign(moveEv2, { clientX: 400, clientY: 100, pointerId: 2 });
      fireEvent(svg, moveEv2);

      const upEv2 = createEvent.pointerUp(svg);
      Object.assign(upEv2, { clientX: 400, clientY: 100, pointerId: 2 });
      fireEvent(svg, upEv2);

      expect(curA).not.toBe(0.001);
    }
  });

  it("renders hover inspection markers and dynamic data card on pointer move over waveform traces", () => {
    const { container } = render(
      <MultiPlotCanvas
        plots={basePlots}
        signals={[voltageSignal, currentSignal]}
        timePoints={timePoints}
        eventMarkers={[]}
        activePlotId="p1"
        onSelectPlot={() => {}}
        onRemovePlot={() => {}}
        onRenamePlot={() => {}}
        cursorA={null}
        cursorB={null}
        onUpdateCursorA={() => {}}
        onUpdateCursorB={() => {}}
      />
    );

    const svg = container.querySelector("[data-testid='subplot-p1'] svg");
    expect(svg).not.toBeNull();

    if (svg) {
      svg.getBoundingClientRect = () => ({
        left: 0,
        top: 0,
        width: 800,
        height: 240,
        right: 800,
        bottom: 240,
        x: 0,
        y: 0,
        toJSON: () => {},
      });

      // Initially no hover data card is visible
      expect(screen.queryByTestId("hover-data-card")).toBeNull();

      // Move pointer over the middle of the plot (clientX = 400, clientY = 120)
      const moveEv = createEvent.pointerMove(svg);
      Object.assign(moveEv, { clientX: 400, clientY: 120, pointerId: 1 });
      fireEvent(svg, moveEv);

      // Dynamic hover data card is rendered
      const card = screen.getByTestId("hover-data-card");
      expect(card).toBeDefined();

      // Card displays time header and signal readouts with engineering units
      expect(card.textContent).toContain("t: 2.000 ms");
      expect(card.textContent).toContain("R1 Voltage");
      expect(card.textContent).toContain("5.000 V");
      expect(card.textContent).toContain("R1 Current");
      expect(card.textContent).toContain("5.000 mA");

      // Pointer leaves plot
      fireEvent.pointerLeave(svg);
      expect(screen.queryByTestId("hover-data-card")).toBeNull();
    }
  });
});
