import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { TransientGridControls } from "../TransientGridControls";

describe("TransientGridControls", () => {
  it("renders closed with formatted stop time, timestep, and point count", () => {
    render(
      <TransientGridControls
        tStopS={0.01}
        tStepS={0.0001}
      />,
    );

    const trigger = screen.getByTestId("transient-grid-trigger");
    expect(trigger).toBeDefined();
    expect(screen.getByText("10 ms / 100 µs")).toBeDefined();
    expect(screen.getByText("100 pts")).toBeDefined();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens popover dialog when clicked and displays inputs", () => {
    render(
      <TransientGridControls
        tStopS={0.01}
        tStepS={0.0001}
      />,
    );

    const trigger = screen.getByTestId("transient-grid-trigger");
    fireEvent.click(trigger);

    expect(screen.getByRole("dialog")).toBeDefined();
    const stopInput = screen.getByTestId("transient-tstop-input") as HTMLInputElement;
    const stepInput = screen.getByTestId("transient-tstep-input") as HTMLInputElement;

    expect(stopInput.value).toBe("10 ms");
    expect(stepInput.value).toBe("100 µs");
  });

  it("commits valid stop time and invokes onGridChange", () => {
    const onGridChange = vi.fn();
    render(
      <TransientGridControls
        tStopS={0.01}
        tStepS={0.0001}
        onGridChange={onGridChange}
      />,
    );

    fireEvent.click(screen.getByTestId("transient-grid-trigger"));
    const stopInput = screen.getByTestId("transient-tstop-input");

    fireEvent.change(stopInput, { target: { value: "20 ms" } });
    fireEvent.blur(stopInput);

    expect(onGridChange).toHaveBeenCalledWith({
      t_stop_s: 0.02,
      t_step_s: 0.0001,
    });
  });

  it("commits valid timestep and invokes onGridChange", () => {
    const onGridChange = vi.fn();
    render(
      <TransientGridControls
        tStopS={0.01}
        tStepS={0.0001}
        onGridChange={onGridChange}
      />,
    );

    fireEvent.click(screen.getByTestId("transient-grid-trigger"));
    const stepInput = screen.getByTestId("transient-tstep-input");

    fireEvent.change(stepInput, { target: { value: "50 us" } });
    fireEvent.blur(stepInput);

    expect(onGridChange).toHaveBeenCalledWith({
      t_stop_s: 0.01,
      t_step_s: 0.00005,
    });
  });

  it("shows non-integer step ratio alert and invokes onSnapGrid", () => {
    const onSnap = vi.fn();
    render(
      <TransientGridControls
        tStopS={0.01}
        tStepS={0.003}
        onSnapGrid={onSnap}
      />,
    );

    expect(screen.getByText("Non-int!")).toBeDefined();

    fireEvent.click(screen.getByTestId("transient-grid-trigger"));
    expect(screen.getByTestId("non-integer-step-alert")).toBeDefined();

    const snapBtn = screen.getByTestId("snap-integer-step-button");
    fireEvent.click(snapBtn);
    expect(onSnap).toHaveBeenCalledTimes(1);
  });

  it("displays sampling diagnostics and resets grid to recommended", () => {
    const onReset = vi.fn();
    render(
      <TransientGridControls
        tStopS={0.01}
        tStepS={0.0001}
        onResetGrid={onReset}
        recommendedGrid={{ t_stop_s: 0.005, t_step_s: 0.00005 }}
        samplingDiagnostics={{
          fastCycleResolutionK: 50,
          slowWaveCyclesObserved: 5,
          isIntegerStep: true,
          stepRatio: 100,
          diagnosticMessage: "Sampling resolution and observation window are adequate.",
          warningSeverity: "normal",
        }}
      />,
    );

    fireEvent.click(screen.getByTestId("transient-grid-trigger"));
    expect(screen.getByTestId("sampling-diagnostics-card")).toBeDefined();
    expect(screen.getByText("K: 50.0 (Fast-wave)")).toBeDefined();
    expect(screen.getByText("M: 5.0 cycles (Slow-wave)")).toBeDefined();

    const resetBtn = screen.getByTestId("reset-transient-grid-button");
    fireEvent.click(resetBtn);
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});
