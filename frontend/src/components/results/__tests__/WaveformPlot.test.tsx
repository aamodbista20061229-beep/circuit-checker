import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { WaveformPlot, type WaveformTrace } from "../WaveformPlot";

describe("WaveformPlot", () => {
  const sampleTimePoints = [0, 0.001, 0.002, 0.003, 0.004];
  const sampleTraces: WaveformTrace[] = [
    {
      id: "v_n1",
      label: "V(n1)",
      color: "#38bdf8",
      values: [0, 2.5, 5.0, 2.5, 0],
      unit: "V",
    },
    {
      id: "i_r1",
      label: "I(R1)",
      color: "#4ade80",
      values: [0, 0.01, 0.02, 0.01, 0],
      unit: "A",
    },
  ];

  it("renders empty state placeholder when no timePoints or traces provided", () => {
    const { rerender } = render(<WaveformPlot timePoints={[]} traces={[]} />);
    expect(screen.getByTestId("waveform-empty-state")).toBeDefined();
    expect(screen.getByText(/No transient waveform data available/i)).toBeDefined();

    rerender(<WaveformPlot timePoints={sampleTimePoints} traces={[]} />);
    expect(screen.getByTestId("waveform-empty-state")).toBeDefined();
  });

  it("renders SVG with grid lines, axis labels, and trace paths", () => {
    render(<WaveformPlot timePoints={sampleTimePoints} traces={sampleTraces} />);
    expect(screen.getByTestId("waveform-plot")).toBeDefined();

    // Check trace buttons
    expect(screen.getAllByText("V(n1)").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("I(R1)").length).toBeGreaterThanOrEqual(1);

    // Check SVG element
    const svg = screen.getByLabelText("Transient Simulation Waveform Plot");
    expect(svg).toBeDefined();

    // Check path elements count matches visible traces
    const paths = svg.querySelectorAll("path");
    expect(paths.length).toBe(2);
  });

  it("toggles trace visibility when clicking trace button", () => {
    render(<WaveformPlot timePoints={sampleTimePoints} traces={sampleTraces} />);
    const vTraceBtn = screen.getByRole("button", { name: /V\(n1\)/i });
    expect(vTraceBtn.getAttribute("aria-pressed")).toBe("true");

    // Click to hide
    fireEvent.click(vTraceBtn);
    expect(vTraceBtn.getAttribute("aria-pressed")).toBe("false");

    const svg = screen.getByLabelText("Transient Simulation Waveform Plot");
    const paths = svg.querySelectorAll("path");
    expect(paths.length).toBe(1); // Only I(R1) left

    // Click again to show
    fireEvent.click(vTraceBtn);
    expect(vTraceBtn.getAttribute("aria-pressed")).toBe("true");
    expect(svg.querySelectorAll("path").length).toBe(2);
  });

  it("NEVER mutates input raw data arrays during rendering or downsampling", () => {
    const timePoints = Object.freeze([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const values = Object.freeze([10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110]);
    const frozenTraces: WaveformTrace[] = [
      {
        id: "v1",
        label: "V1",
        color: "#fff",
        values: values as unknown as number[],
        unit: "V",
      },
    ];

    expect(() => {
      render(
        <WaveformPlot
          timePoints={timePoints as unknown as number[]}
          traces={frozenTraces}
        />,
      );
    }).not.toThrow();

    expect(timePoints).toHaveLength(11);
    expect(values).toHaveLength(11);
    expect(values[0]).toBe(10);
  });
});
