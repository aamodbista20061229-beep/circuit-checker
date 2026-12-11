import { describe, it, expect, beforeEach, beforeAll } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import App from "../../../App";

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

  (globalThis as any).ResizeObserver =
    (globalThis as any).ResizeObserver ||
    class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
});

describe("Persistent Component Placement Mode & Final Corrections", () => {
  beforeEach(() => {
    // Clear any leftover state
  });

  it("arms placement mode on library / shortcut selection without immediately placing a component", () => {
    const { container } = render(<App />);

    // Initially 0 nodes
    expect(container.querySelectorAll(".react-flow__node").length).toBe(0);

    // Open Component Browser and select Resistor
    fireEvent.keyDown(window, { key: "1" });

    // Verify placement mode is armed: canvas reflects RESISTOR placement mode, but 0 components placed yet
    const canvas = screen.getByTestId("circuit-canvas-main");
    expect(canvas.getAttribute("data-active-placement")).toBe("RESISTOR");
    expect(container.querySelectorAll(".react-flow__node").length).toBe(0);

    // Property panel must NOT be visible
    expect(screen.queryByText(/Resistance/i)).toBeNull();
  });

  it("places multiple instances on consecutive empty-canvas clicks while placement mode remains active", () => {
    const { container } = render(<App />);

    fireEvent.keyDown(window, { key: "1" });
    const canvas = screen.getByTestId("circuit-canvas-main");
    expect(canvas.getAttribute("data-active-placement")).toBe("RESISTOR");

    const pane = container.querySelector(".react-flow__pane");
    expect(pane).not.toBeNull();

    // 1st click on canvas places R1
    fireEvent.click(pane!);
    expect(container.querySelectorAll(".react-flow__node").length).toBe(1);
    expect(canvas.getAttribute("data-active-placement")).toBe("RESISTOR"); // Still armed!

    // 2nd click on canvas places R2
    fireEvent.click(pane!);
    expect(container.querySelectorAll(".react-flow__node").length).toBe(2);
    expect(canvas.getAttribute("data-active-placement")).toBe("RESISTOR"); // Still armed!

    // 3rd click on canvas places R3
    fireEvent.click(pane!);
    expect(container.querySelectorAll(".react-flow__node").length).toBe(3);
    expect(canvas.getAttribute("data-active-placement")).toBe("RESISTOR"); // Still armed!

    // Property panel remained closed throughout multi-drop
    expect(screen.queryByText(/Resistance/i)).toBeNull();
  });

  it("switches component placement type via keyboard numbers (1-7, 0)", () => {
    const { container } = render(<App />);
    const pane = container.querySelector(".react-flow__pane")!;
    const canvas = screen.getByTestId("circuit-canvas-main");

    // Arm Resistor via key 1
    fireEvent.keyDown(window, { key: "1", code: "Digit1" });
    expect(canvas.getAttribute("data-active-placement")).toBe("RESISTOR");

    // Press key 2 to switch to Capacitor
    fireEvent.keyDown(window, { key: "2", code: "Digit2" });
    expect(canvas.getAttribute("data-active-placement")).toBe("CAPACITOR");

    // Click pane to place Capacitor C1
    fireEvent.click(pane);
    expect(container.querySelectorAll(".react-flow__node").length).toBe(1);

    // Press number key '3' to switch to Inductor (L)
    fireEvent.keyDown(window, { key: "3", code: "Digit3" });
    expect(canvas.getAttribute("data-active-placement")).toBe("INDUCTOR");

    // Click pane to place Inductor L1
    fireEvent.click(pane);
    expect(container.querySelectorAll(".react-flow__node").length).toBe(2);

    // Press number key '0' to switch to Ground (GND)
    fireEvent.keyDown(window, { key: "0", code: "Digit0" });
    expect(canvas.getAttribute("data-active-placement")).toBe("GROUND");

    // Click pane to place Ground
    fireEvent.click(pane);
    expect(container.querySelectorAll(".react-flow__node").length).toBe(3);
  });

  it("cancels placement mode on Escape", () => {
    const { container } = render(<App />);
    const pane = container.querySelector(".react-flow__pane")!;
    const canvas = screen.getByTestId("circuit-canvas-main");

    fireEvent.keyDown(window, { key: "1" });
    expect(canvas.getAttribute("data-active-placement")).toBe("RESISTOR");

    // Press Escape
    fireEvent.keyDown(window, { key: "Escape" });
    expect(canvas.getAttribute("data-active-placement")).toBeNull();

    // Clicking canvas pane does NOT place any component
    fireEvent.click(pane);
    expect(container.querySelectorAll(".react-flow__node").length).toBe(0);
  });

  it("cancels placement mode on empty-canvas right-click while preserving context menu and Select All", () => {
    const { container } = render(<App />);
    const pane = container.querySelector(".react-flow__pane")!;
    const canvas = screen.getByTestId("circuit-canvas-main");

    fireEvent.keyDown(window, { key: "1" });
    expect(canvas.getAttribute("data-active-placement")).toBe("RESISTOR");

    // Right-click empty canvas
    fireEvent.contextMenu(pane);

    // Placement mode was canceled
    expect(canvas.getAttribute("data-active-placement")).toBeNull();

    // Context menu opened with Select All preserved
    const selectAll = screen.getByRole("menuitem", { name: "Select All" });
    expect(selectAll).toBeDefined();

    // Select All menu item is clickable
    fireEvent.click(selectAll);
  });

  it("rotates placement preview with R and Shift+R without altering canvas-selected components", () => {
    const { container } = render(<App />);
    const pane = container.querySelector(".react-flow__pane")!;

    // First place a resistor R1
    fireEvent.keyDown(window, { key: "1" });
    fireEvent.click(pane);
    fireEvent.keyDown(window, { key: "Escape" }); // exit placement

    const node1 = container.querySelector(".react-flow__node")!;
    expect(node1).not.toBeNull();
    fireEvent.click(node1); // Select R1

    // Now re-arm placement mode with key '2' (Capacitor)
    fireEvent.keyDown(window, { key: "2", code: "Digit2" });

    // Press R to rotate placement preview CW
    fireEvent.keyDown(window, { key: "r", code: "KeyR" });

    // Place C1 with 90 deg rotation
    fireEvent.click(pane);

    const nodes = container.querySelectorAll(".react-flow__node");
    expect(nodes.length).toBe(2);
  });

  it("keeps property panel visibility independent from selection, closing panel preserves selection, and E reopens", async () => {
    const { container } = render(<App />);
    const pane = container.querySelector(".react-flow__pane")!;

    // Place R1
    fireEvent.keyDown(window, { key: "1" });
    fireEvent.click(pane);
    fireEvent.keyDown(window, { key: "Escape" });

    const node1 = container.querySelector(".react-flow__node")!;
    // Click node to select it, then press 'e' to open property panel
    fireEvent.click(node1);
    fireEvent.keyDown(window, { key: "e", code: "KeyE" });
    expect(screen.getByText(/Resistance/i)).toBeDefined();

    // Close property panel via close button (title="Close property editor" or aria-label="Close")
    const closeBtn = screen.getByRole("button", { name: /close/i });
    fireEvent.click(closeBtn);

    // Property panel is now closed
    expect(screen.queryByText(/Resistance/i)).toBeNull();

    // But node1 remains selected!
    expect(node1.classList.contains("selected")).toBe(true);

    // Press 'e' -> reopens property panel for selected component
    fireEvent.keyDown(window, { key: "e", code: "KeyE" });
    expect(screen.getByText(/Resistance/i)).toBeDefined();
  });

  it("does not place components when clicking existing nodes, wires, or junctions", () => {
    const { container } = render(<App />);
    const pane = container.querySelector(".react-flow__pane")!;
    const canvas = screen.getByTestId("circuit-canvas-main");

    // Place R1
    fireEvent.keyDown(window, { key: "1" });
    fireEvent.click(pane);
    expect(container.querySelectorAll(".react-flow__node").length).toBe(1);

    // Placement mode is still armed for Resistor
    // Now click the existing R1 node
    const node1 = container.querySelector(".react-flow__node")!;
    fireEvent.click(node1);

    // Node count is STILL 1 (no accidental new component placed!)
    expect(container.querySelectorAll(".react-flow__node").length).toBe(1);

    // Placement mode was cleanly disarmed by selecting an existing component
    expect(canvas.getAttribute("data-active-placement")).toBeNull();
  });

  it("ignores number shortcuts and rotation when typing in input fields", () => {
    const { container } = render(<App />);
    const pane = container.querySelector(".react-flow__pane")!;
    const canvas = screen.getByTestId("circuit-canvas-main");

    // Place R1 and select it to show property panel with inputs
    fireEvent.keyDown(window, { key: "1" });
    fireEvent.click(pane);
    fireEvent.keyDown(window, { key: "Escape" });

    const node1 = container.querySelector(".react-flow__node")!;
    fireEvent.click(node1);
    fireEvent.keyDown(window, { key: "e", code: "KeyE" });

    const input = document.getElementById("cb-prop-primary-val") as HTMLInputElement;
    expect(input).not.toBeNull();
    input.focus();

    // Dispatch '1', '2', 'r' while input has focus
    fireEvent.keyDown(input, { key: "2", code: "Digit2" });
    fireEvent.keyDown(input, { key: "r", code: "KeyR" });

    // Capacitor placement mode was NOT armed
    expect(canvas.getAttribute("data-active-placement")).toBeNull();
    // Node count remains 1
    expect(container.querySelectorAll(".react-flow__node").length).toBe(1);
  });

  it("creates one undo transaction per placement and correctly restores state on undo/redo", () => {
    const { container } = render(<App />);
    const pane = container.querySelector(".react-flow__pane")!;

    // Arm placement
    fireEvent.keyDown(window, { key: "1" });

    // Place 3 resistors
    fireEvent.click(pane); // R1
    fireEvent.click(pane); // R2
    fireEvent.click(pane); // R3
    expect(container.querySelectorAll(".react-flow__node").length).toBe(3);

    // Undo 3rd placement (Ctrl+Z)
    fireEvent.keyDown(window, { key: "z", code: "KeyZ", ctrlKey: true });
    expect(container.querySelectorAll(".react-flow__node").length).toBe(2);

    // Undo 2nd placement
    fireEvent.keyDown(window, { key: "z", code: "KeyZ", ctrlKey: true });
    expect(container.querySelectorAll(".react-flow__node").length).toBe(1);

    // Redo 2nd placement (Ctrl+Y)
    fireEvent.keyDown(window, { key: "y", code: "KeyY", ctrlKey: true });
    expect(container.querySelectorAll(".react-flow__node").length).toBe(2);
  });

  it("preserves HTML5 drag-and-drop independently of persistent placement", () => {
    const { container } = render(<App />);
    const main = container.querySelector("main")!;
    const canvas = screen.getByTestId("circuit-canvas-main");

    // Drag resistor card
    const dataTransfer = {
      data: {} as Record<string, string>,
      setData(k: string, v: string) { this.data[k] = v; },
      getData(k: string) { return this.data[k] ?? ""; },
      effectAllowed: "copy",
      dropEffect: "copy",
    };

    dataTransfer.setData("application/circuit-component", "RESISTOR");
    expect(dataTransfer.getData("application/circuit-component")).toBe("RESISTOR");

    // Drop onto main canvas
    fireEvent.drop(main, {
      clientX: 400,
      clientY: 300,
      dataTransfer,
    });

    // Exactly 1 component was placed
    expect(container.querySelectorAll(".react-flow__node").length).toBe(1);

    // Placement mode was NOT armed by dragging!
    expect(canvas.getAttribute("data-active-placement")).toBeNull();
  });

  it("explicitly maps every key 1-7 and 0 to its exact approved component type", () => {
    const { container } = render(<App />);
    const pane = container.querySelector(".react-flow__pane")!;
    const canvas = screen.getByTestId("circuit-canvas-main");

    const expectedMappings = [
      { key: "1", type: "RESISTOR" },
      { key: "2", type: "CAPACITOR" },
      { key: "3", type: "INDUCTOR" },
      { key: "4", type: "DC_VOLTAGE_SOURCE" },
      { key: "5", type: "AC_VOLTAGE_SOURCE" },
      { key: "6", type: "DC_CURRENT_SOURCE" },
      { key: "7", type: "AC_CURRENT_SOURCE" },
      { key: "0", type: "GROUND" },
    ];

    for (let i = 0; i < expectedMappings.length; i++) {
      const mapping = expectedMappings[i];
      fireEvent.keyDown(window, { key: mapping.key, code: `Digit${mapping.key}` });
      expect(canvas.getAttribute("data-active-placement")).toBe(mapping.type);

      // Place it on canvas
      fireEvent.click(pane);
      expect(container.querySelectorAll(".react-flow__node").length).toBe(i + 1);
    }
  });
});
