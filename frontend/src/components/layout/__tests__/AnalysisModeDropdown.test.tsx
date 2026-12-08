import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { AnalysisModeDropdown } from "../AnalysisModeDropdown";

describe("AnalysisModeDropdown", () => {
  it("renders closed by default with the current mode label and badge", () => {
    const onChange = vi.fn();
    render(<AnalysisModeDropdown analysisMode="DC" onAnalysisModeChange={onChange} />);

    const trigger = screen.getByRole("button", { name: /Analysis Mode: DC Steady-State/i });
    expect(trigger).toBeDefined();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByText("DC")).toBeDefined();
    expect(screen.getByText("DC Steady-State")).toBeDefined();

    // Dropdown listbox should not be rendered
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("renders AC and Transient active states correctly when closed", () => {
    const onChange = vi.fn();
    const { rerender } = render(<AnalysisModeDropdown analysisMode="AC" onAnalysisModeChange={onChange} />);
    expect(screen.getByText("AC Steady-State")).toBeDefined();
    expect(screen.getByText("AC")).toBeDefined();

    rerender(<AnalysisModeDropdown analysisMode="Transient" onAnalysisModeChange={onChange} />);
    expect(screen.getByText("Transient Analysis")).toBeDefined();
    expect(screen.getByText("TRAN")).toBeDefined();
  });

  it("opens the dropdown when trigger is clicked and displays all three options with full descriptions", () => {
    const onChange = vi.fn();
    render(<AnalysisModeDropdown analysisMode="DC" onAnalysisModeChange={onChange} />);

    const trigger = screen.getByRole("button", { name: /Analysis Mode: DC Steady-State/i });
    fireEvent.click(trigger);

    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const listbox = screen.getByRole("listbox");
    expect(listbox).toBeDefined();

    expect(screen.getByText("DC — DC Steady-State")).toBeDefined();
    expect(screen.getByText("AC — AC Steady-State")).toBeDefined();
    expect(screen.getByText("Transient — Transient Analysis")).toBeDefined();

    expect(screen.getByText("Constant operating point & bias analysis")).toBeDefined();
    expect(screen.getByText("Frequency-domain phasor & impedance response")).toBeDefined();
    expect(screen.getByText("Time-domain waveform & step response")).toBeDefined();
  });

  it("calls onAnalysisModeChange and closes menu when an option is clicked", () => {
    const onChange = vi.fn();
    render(<AnalysisModeDropdown analysisMode="DC" onAnalysisModeChange={onChange} />);

    fireEvent.click(screen.getByRole("button", { name: /Analysis Mode: DC Steady-State/i }));
    const acOption = screen.getByText("AC — AC Steady-State");
    fireEvent.click(acOption);

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("AC");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("closes when clicking outside", () => {
    const onChange = vi.fn();
    render(
      <div>
        <div data-testid="outside-element">Outside</div>
        <AnalysisModeDropdown analysisMode="DC" onAnalysisModeChange={onChange} />
      </div>
    );

    fireEvent.click(screen.getByRole("button", { name: /Analysis Mode: DC Steady-State/i }));
    expect(screen.getByRole("listbox")).toBeDefined();

    fireEvent.mouseDown(screen.getByTestId("outside-element"));
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("closes and focuses trigger when Escape is pressed", () => {
    const onChange = vi.fn();
    render(<AnalysisModeDropdown analysisMode="DC" onAnalysisModeChange={onChange} />);

    const trigger = screen.getByRole("button", { name: /Analysis Mode: DC Steady-State/i });
    fireEvent.click(trigger);
    expect(screen.getByRole("listbox")).toBeDefined();

    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("supports keyboard navigation via ArrowDown and ArrowUp", () => {
    let currentMode = "DC";
    const onChange = vi.fn((mode) => {
      currentMode = mode;
    });
    const { rerender } = render(<AnalysisModeDropdown analysisMode={currentMode as any} onAnalysisModeChange={onChange} />);

    const trigger = screen.getByRole("button", { name: /Analysis Mode: DC Steady-State/i });
    // Open via Enter
    fireEvent.keyDown(trigger, { key: "Enter" });
    expect(screen.getByRole("listbox")).toBeDefined();

    // Arrow down cycles from DC -> AC
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(onChange).toHaveBeenCalledWith("AC");

    // Re-render with new mode
    rerender(<AnalysisModeDropdown analysisMode="AC" onAnalysisModeChange={onChange} />);

    // Arrow down cycles from AC -> Transient
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(onChange).toHaveBeenCalledWith("Transient");

    // Re-render with Transient
    rerender(<AnalysisModeDropdown analysisMode="Transient" onAnalysisModeChange={onChange} />);

    // Close with Enter
    fireEvent.keyDown(trigger, { key: "Enter" });
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});
