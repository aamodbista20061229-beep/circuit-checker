import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { TopToolbar, TopToolbarProps } from "../TopToolbar";
import { ThemeProvider } from "../../../context/ThemeContext";

beforeAll(() => {
  window.matchMedia =
    window.matchMedia ||
    function () {
      return {
        matches: false,
        media: "",
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      } as any;
    };
});

function renderToolbar(props: Partial<TopToolbarProps> = {}) {
  const defaultProps: TopToolbarProps = {
    analysisMode: "DC",
    onAnalysisModeChange: vi.fn(),
    canSimulate: false,
    isSimulating: false,
    simulationDisabledReason: "Place at least one component on the canvas to simulate",
    onRunSimulation: vi.fn(),
    ...props,
  };

  return {
    ...render(
      <ThemeProvider>
        <TopToolbar {...defaultProps} />
      </ThemeProvider>,
    ),
    props: defaultProps,
  };
}

describe("TopToolbar Simulation Controls (Task 14 Phase 3)", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ status: "ok" }),
      }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders Run Simulation button disabled when canSimulate is false", () => {
    renderToolbar({
      canSimulate: false,
      simulationDisabledReason: "Place at least one component on the canvas to simulate",
    });

    const button = screen.getByTestId("run-simulation-button");
    expect(button).toBeDefined();
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.className).toContain("cursor-not-allowed");
    expect(button.className).toContain("opacity-55");
    expect(button.getAttribute("aria-busy")).toBe("false");
    expect(button.getAttribute("aria-label")).toContain("Disabled: Place at least one component");
  });

  it("renders Run Simulation button enabled when canSimulate is true and not simulating", () => {
    renderToolbar({
      canSimulate: true,
      isSimulating: false,
    });

    const button = screen.getByTestId("run-simulation-button");
    expect(button).toBeDefined();
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(button.className).toContain("cursor-pointer");
    expect(button.className).toContain("opacity-100");
    expect(button.getAttribute("aria-label")).toBe("Run Simulation");
    expect(button.getAttribute("aria-busy")).toBe("false");
    expect(screen.queryByTestId("simulation-spinner")).toBeNull();
  });

  it("invokes onRunSimulation when enabled button is clicked", () => {
    const onRun = vi.fn();
    renderToolbar({
      canSimulate: true,
      isSimulating: false,
      onRunSimulation: onRun,
    });

    const button = screen.getByTestId("run-simulation-button");
    fireEvent.click(button);

    expect(onRun).toHaveBeenCalledTimes(1);
  });

  it("does not invoke onRunSimulation when clicked while disabled", () => {
    const onRun = vi.fn();
    renderToolbar({
      canSimulate: false,
      isSimulating: false,
      onRunSimulation: onRun,
    });

    const button = screen.getByTestId("run-simulation-button");
    fireEvent.click(button);

    expect(onRun).not.toHaveBeenCalled();
  });

  it("renders loading spinner, Simulating... label, and aria-busy when isSimulating is true", () => {
    const onRun = vi.fn();
    renderToolbar({
      canSimulate: true,
      isSimulating: true,
      onRunSimulation: onRun,
    });

    const button = screen.getByTestId("run-simulation-button");
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.getAttribute("aria-label")).toBe("Simulating circuit...");
    expect(screen.getByTestId("simulation-spinner")).toBeDefined();
    expect(screen.getByText("Simulating...")).toBeDefined();

    fireEvent.click(button);
    expect(onRun).not.toHaveBeenCalled();
  });

  it("renders loading spinner, Validating... label, and aria-busy when isValidating is true", () => {
    const onRun = vi.fn();
    renderToolbar({
      canSimulate: true,
      isSimulating: true,
      isValidating: true,
      onRunSimulation: onRun,
    });

    const button = screen.getByTestId("run-simulation-button");
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.getAttribute("aria-label")).toBe("Validating circuit...");
    expect(screen.getByTestId("simulation-spinner")).toBeDefined();
    expect(screen.getByText("Validating...")).toBeDefined();

    fireEvent.click(button);
    expect(onRun).not.toHaveBeenCalled();
  });

  it("invokes onRunSimulation when Ctrl+Enter or Cmd+Enter is pressed while eligible", () => {
    const onRun = vi.fn();
    renderToolbar({
      canSimulate: true,
      isSimulating: false,
      onRunSimulation: onRun,
    });

    // Ctrl+Enter (Windows/Linux)
    fireEvent.keyDown(window, { key: "Enter", ctrlKey: true });
    expect(onRun).toHaveBeenCalledTimes(1);

    // Cmd+Enter (macOS)
    fireEvent.keyDown(window, { key: "Enter", metaKey: true });
    expect(onRun).toHaveBeenCalledTimes(2);
  });

  it("ignores Ctrl+Enter when canSimulate is false", () => {
    const onRun = vi.fn();
    renderToolbar({
      canSimulate: false,
      isSimulating: false,
      onRunSimulation: onRun,
    });

    fireEvent.keyDown(window, { key: "Enter", ctrlKey: true });
    expect(onRun).not.toHaveBeenCalled();
  });

  it("ignores Ctrl+Enter when isSimulating is true", () => {
    const onRun = vi.fn();
    renderToolbar({
      canSimulate: true,
      isSimulating: true,
      onRunSimulation: onRun,
    });

    fireEvent.keyDown(window, { key: "Enter", ctrlKey: true });
    expect(onRun).not.toHaveBeenCalled();
  });

  it("ignores Ctrl+Enter when event target is an input, textarea, select, or contenteditable element", () => {
    const onRun = vi.fn();
    const { container } = renderToolbar({
      canSimulate: true,
      isSimulating: false,
      onRunSimulation: onRun,
    });

    // Create and append an input inside container
    const input = document.createElement("input");
    container.appendChild(input);
    fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
    expect(onRun).not.toHaveBeenCalled();

    // Textarea
    const textarea = document.createElement("textarea");
    container.appendChild(textarea);
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    expect(onRun).not.toHaveBeenCalled();

    // Select
    const select = document.createElement("select");
    container.appendChild(select);
    fireEvent.keyDown(select, { key: "Enter", ctrlKey: true });
    expect(onRun).not.toHaveBeenCalled();

    // ContentEditable div
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    container.appendChild(editable);
    fireEvent.keyDown(editable, { key: "Enter", ctrlKey: true });
    expect(onRun).not.toHaveBeenCalled();
  });

  it("ignores key repeat on Ctrl+Enter (repeat === true)", () => {
    const onRun = vi.fn();
    renderToolbar({
      canSimulate: true,
      isSimulating: false,
      onRunSimulation: onRun,
    });

    fireEvent.keyDown(window, { key: "Enter", ctrlKey: true, repeat: true });
    expect(onRun).not.toHaveBeenCalled();
  });

  it("does not trigger on plain Enter, Ctrl+Shift+Enter, or Ctrl+Alt+Enter", () => {
    const onRun = vi.fn();
    renderToolbar({
      canSimulate: true,
      isSimulating: false,
      onRunSimulation: onRun,
    });

    // Plain Enter
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onRun).not.toHaveBeenCalled();

    // Ctrl+Shift+Enter
    fireEvent.keyDown(window, { key: "Enter", ctrlKey: true, shiftKey: true });
    expect(onRun).not.toHaveBeenCalled();

    // Ctrl+Alt+Enter
    fireEvent.keyDown(window, { key: "Enter", ctrlKey: true, altKey: true });
    expect(onRun).not.toHaveBeenCalled();
  });

  it("renders AnalysisModeDropdown and passes analysis mode change", () => {
    const onModeChange = vi.fn();
    renderToolbar({
      analysisMode: "DC",
      onAnalysisModeChange: onModeChange,
    });

    const trigger = screen.getByRole("button", { name: /Analysis Mode: DC Steady-State/i });
    expect(trigger).toBeDefined();

    fireEvent.click(trigger);
    const acOption = screen.getByText("AC — AC Steady-State");
    fireEvent.click(acOption);

    expect(onModeChange).toHaveBeenCalledWith("AC");
  });

  it("disables Run Simulation button and shows active manipulation reason", () => {
    const onRun = vi.fn();
    renderToolbar({
      canSimulate: false,
      isSimulating: false,
      simulationDisabledReason: "Finish moving the selected element before simulating.",
      onRunSimulation: onRun,
    });

    const runBtn = screen.getByRole("button", {
      name: /Run Simulation \(Disabled: Finish moving the selected element before simulating\.\)/i,
    });
    expect(runBtn).toBeDefined();
    expect((runBtn as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(runBtn);
    expect(onRun).not.toHaveBeenCalled();

    // Ctrl+Enter is ignored
    fireEvent.keyDown(window, { key: "Enter", ctrlKey: true });
    expect(onRun).not.toHaveBeenCalled();

    // Meta+Enter (Cmd+Enter on macOS) is ignored
    fireEvent.keyDown(window, { key: "Enter", metaKey: true });
    expect(onRun).not.toHaveBeenCalled();
  });

  it("renders Components browser button and invokes onOpenComponentBrowser on click", () => {
    const onOpen = vi.fn();
    renderToolbar({
      onOpenComponentBrowser: onOpen,
      isManipulating: false,
    });

    const button = screen.getByTestId("toolbar-open-component-browser");
    expect(button).toBeDefined();
    expect((button as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("disables Components browser button during active manipulation", () => {
    const onOpen = vi.fn();
    renderToolbar({
      onOpenComponentBrowser: onOpen,
      isManipulating: true,
    });

    const button = screen.getByTestId("toolbar-open-component-browser");
    expect(button).toBeDefined();
    expect((button as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(button);
    expect(onOpen).not.toHaveBeenCalled();
  });
});

describe("TopToolbar AC Frequency Input (Task 14C Phase 3)", () => {
  it("does not render AC frequency input when analysis mode is DC or Transient", () => {
    const { rerender } = renderToolbar({ analysisMode: "DC" });
    expect(screen.queryByTestId("toolbar-ac-frequency-input")).toBeNull();

    rerender(
      <ThemeProvider>
        <TopToolbar
          analysisMode="Transient"
          onAnalysisModeChange={vi.fn()}
        />
      </ThemeProvider>,
    );
    expect(screen.queryByTestId("toolbar-ac-frequency-input")).toBeNull();
  });

  it("renders AC frequency input with formatted frequency when analysis mode is AC", () => {
    renderToolbar({
      analysisMode: "AC",
      acFrequencyHz: 1000,
    });

    const input = screen.getByTestId("toolbar-ac-frequency-input") as HTMLInputElement;
    expect(input).toBeDefined();
    expect(input.value).toBe("1 kHz");
  });

  it("calls onAcFrequencyChange with parsed Hz when pressing Enter on valid input", () => {
    const onFrequencyChange = vi.fn();
    renderToolbar({
      analysisMode: "AC",
      acFrequencyHz: 1000,
      onAcFrequencyChange: onFrequencyChange,
    });

    const input = screen.getByTestId("toolbar-ac-frequency-input") as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "500 Hz" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onFrequencyChange).toHaveBeenCalledWith(500);
    expect(input.value).toBe("500 Hz");
  });

  it("calls onAcFrequencyChange with parsed Hz on blur with SI prefixes", () => {
    const onFrequencyChange = vi.fn();
    renderToolbar({
      analysisMode: "AC",
      acFrequencyHz: 1000,
      onAcFrequencyChange: onFrequencyChange,
    });

    const input = screen.getByTestId("toolbar-ac-frequency-input") as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "2.5 MHz" } });
    fireEvent.blur(input);

    expect(onFrequencyChange).toHaveBeenCalledWith(2500000);
    expect(input.value).toBe("2.5 MHz");
  });

  it("rejects non-positive and invalid inputs without invoking onAcFrequencyChange", () => {
    const onFrequencyChange = vi.fn();
    renderToolbar({
      analysisMode: "AC",
      acFrequencyHz: 1000,
      onAcFrequencyChange: onFrequencyChange,
    });

    const input = screen.getByTestId("toolbar-ac-frequency-input") as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "-100" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onFrequencyChange).not.toHaveBeenCalled();

    // On blur, reverts to previous valid value
    fireEvent.blur(input);
    expect(input.value).toBe("1 kHz");
  });

  it("reverts to previous frequency on Escape without calling onAcFrequencyChange", () => {
    const onFrequencyChange = vi.fn();
    renderToolbar({
      analysisMode: "AC",
      acFrequencyHz: 1000,
      onAcFrequencyChange: onFrequencyChange,
    });

    const input = screen.getByTestId("toolbar-ac-frequency-input") as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "50000" } });
    fireEvent.keyDown(input, { key: "Escape" });

    expect(onFrequencyChange).not.toHaveBeenCalled();
    expect(input.value).toBe("1 kHz");
  });

  it("disables frequency input when isSimulating is true", () => {
    renderToolbar({
      analysisMode: "AC",
      acFrequencyHz: 1000,
      isSimulating: true,
    });

    const input = screen.getByTestId("toolbar-ac-frequency-input") as HTMLInputElement;
    expect(input.disabled).toBe(true);
  });

  it("renders TransientGridControls when effectiveMode is transient", () => {
    const onGridChange = vi.fn();
    renderToolbar({
      analysisMode: "Transient",
      effectiveMode: "transient",
      transientGrid: { t_stop_s: 0.01, t_step_s: 0.0001 },
      onTransientGridChange: onGridChange,
    });

    const trigger = screen.getByTestId("transient-grid-trigger");
    expect(trigger).toBeDefined();
    expect(screen.getByText("10 ms / 100 µs")).toBeDefined();
    expect(screen.getByText("100 pts")).toBeDefined();
  });

  it("renders recommendation banner when mixed sources detected and switches to Transient", () => {
    const onModeChange = vi.fn();
    renderToolbar({
      analysisMode: "DC",
      effectiveMode: "dc",
      detectedMode: "mixed",
      onAnalysisModeChange: onModeChange,
    });

    const banner = screen.getByTestId("toolbar-mode-recommendation-banner");
    expect(banner).toBeDefined();
    expect(screen.getByText("Mixed DC/AC sources detected.")).toBeDefined();

    const switchBtn = screen.getByTestId("toolbar-switch-to-transient-btn");
    fireEvent.click(switchBtn);
    expect(onModeChange).toHaveBeenCalledWith("Transient");
  });
});
