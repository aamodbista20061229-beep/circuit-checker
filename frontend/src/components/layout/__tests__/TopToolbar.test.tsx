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

describe("TopToolbar Simulation Controls (Professional VS Codium Minimalism)", () => {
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

    const input = document.createElement("input");
    container.appendChild(input);
    fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
    expect(onRun).not.toHaveBeenCalled();

    const textarea = document.createElement("textarea");
    container.appendChild(textarea);
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    expect(onRun).not.toHaveBeenCalled();

    const select = document.createElement("select");
    container.appendChild(select);
    fireEvent.keyDown(select, { key: "Enter", ctrlKey: true });
    expect(onRun).not.toHaveBeenCalled();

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

    fireEvent.keyDown(window, { key: "Enter" });
    expect(onRun).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "Enter", ctrlKey: true, shiftKey: true });
    expect(onRun).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "Enter", ctrlKey: true, altKey: true });
    expect(onRun).not.toHaveBeenCalled();
  });

  it("renders Add Component button and invokes onOpenComponentBrowser on click", () => {
    const onOpen = vi.fn();
    renderToolbar({
      onOpenComponentBrowser: onOpen,
      isManipulating: false,
    });

    const button = screen.getByRole("button", { name: "Browse Components" });
    expect(button).toBeDefined();

    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("renders layout presets icon and triggers popover", () => {
    const onSelect = vi.fn();
    renderToolbar({
      onSelectPreset: onSelect,
    });

    const layoutBtn = screen.getByTestId("layout-presets-trigger");
    expect(layoutBtn).toBeDefined();
    fireEvent.click(layoutBtn);

    expect(screen.getByTestId("layout-presets-menu")).toBeDefined();
    expect(screen.getByText("Split Workspace")).toBeDefined();
  });

  it("renders help button and invokes onOpenHelp on click", () => {
    const onHelp = vi.fn();
    renderToolbar({
      onOpenHelp: onHelp,
    });

    const helpBtn = screen.getByTestId("toolbar-help-btn");
    expect(helpBtn).toBeDefined();
    fireEvent.click(helpBtn);
    expect(onHelp).toHaveBeenCalledTimes(1);
  });

  it("does not render duplicate floating results window toggle button", () => {
    renderToolbar();
    expect(screen.queryByTestId("toolbar-toggle-results")).toBeNull();
  });

  it("does not render standalone measurement visibility or smart assistance toggle buttons", () => {
    renderToolbar();
    expect(screen.queryByTestId("measurements-visibility-toggle")).toBeNull();
    expect(screen.queryByTestId("smart-assistance-toggle")).toBeNull();
  });
});
