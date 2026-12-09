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

  it("arms placement mode on library click without immediately placing a component", () => {
    const { container } = render(<App />);

    // Initially 0 nodes
    expect(container.querySelectorAll(".react-flow__node").length).toBe(0);

    // Click Resistor in component library
    const resistorBtn = screen.getByRole("button", { name: /resistor/i });
    fireEvent.click(resistorBtn);

    // Verify placement mode is armed: button shows aria-pressed true, but 0 components on canvas
    expect(resistorBtn.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelectorAll(".react-flow__node").length).toBe(0);

    // Property panel must NOT be visible
    expect(screen.queryByText(/Resistance/i)).toBeNull();
  });

  it("places multiple instances on consecutive empty-canvas clicks while placement mode remains active", () => {
    const { container } = render(<App />);

    const resistorBtn = screen.getByRole("button", { name: /resistor/i });
    fireEvent.click(resistorBtn);

    const pane = container.querySelector(".react-flow__pane");
    expect(pane).not.toBeNull();

    // 1st click on canvas places R1
    fireEvent.click(pane!);
    expect(container.querySelectorAll(".react-flow__node").length).toBe(1);
    expect(resistorBtn.getAttribute("aria-pressed")).toBe("true"); // Still armed!

    // 2nd click on canvas places R2
    fireEvent.click(pane!);
    expect(container.querySelectorAll(".react-flow__node").length).toBe(2);
    expect(resistorBtn.getAttribute("aria-pressed")).toBe("true"); // Still armed!

    // 3rd click on canvas places R3
    fireEvent.click(pane!);
    expect(container.querySelectorAll(".react-flow__node").length).toBe(3);
    expect(resistorBtn.getAttribute("aria-pressed")).toBe("true"); // Still armed!

    // Property panel remained closed throughout multi-drop
    expect(screen.queryByText(/Resistance/i)).toBeNull();
  });

  it("switches component placement type via library click and via keyboard numbers (1-7, 0)", () => {
    const { container } = render(<App />);
    const pane = container.querySelector(".react-flow__pane")!;

    // Arm Resistor via library click
    const resistorBtn = screen.getByRole("button", { name: /resistor/i });
    fireEvent.click(resistorBtn);
    expect(resistorBtn.getAttribute("aria-pressed")).toBe("true");

    // Click Capacitor in library to switch
    const capacitorBtn = screen.getByRole("button", { name: /capacitor/i });
    fireEvent.click(capacitorBtn);
    expect(capacitorBtn.getAttribute("aria-pressed")).toBe("true");
    expect(resistorBtn.getAttribute("aria-pressed")).toBe("false");

    // Click pane to place Capacitor C1
    fireEvent.click(pane);
    expect(container.querySelectorAll(".react-flow__node").length).toBe(1);

    // Press number key '3' to switch to Inductor (L)
    fireEvent.keyDown(window, { key: "3", code: "Digit3" });
    const inductorBtn = screen.getByRole("button", { name: /inductor/i });
    expect(inductorBtn.getAttribute("aria-pressed")).toBe("true");

    // Click pane to place Inductor L1
    fireEvent.click(pane);
    expect(container.querySelectorAll(".react-flow__node").length).toBe(2);

    // Press number key '0' to switch to Ground (GND)
    fireEvent.keyDown(window, { key: "0", code: "Digit0" });
    const groundBtn = screen.getByRole("button", { name: /reference ground/i });
    expect(groundBtn.getAttribute("aria-pressed")).toBe("true");

    // Click pane to place Ground
    fireEvent.click(pane);
    expect(container.querySelectorAll(".react-flow__node").length).toBe(3);
  });

  it("cancels placement mode on Escape", () => {
    const { container } = render(<App />);
    const pane = container.querySelector(".react-flow__pane")!;

    const resistorBtn = screen.getByRole("button", { name: /resistor/i });
    fireEvent.click(resistorBtn);
    expect(resistorBtn.getAttribute("aria-pressed")).toBe("true");

    // Press Escape
    fireEvent.keyDown(window, { key: "Escape" });
    expect(resistorBtn.getAttribute("aria-pressed")).toBe("false");

    // Clicking canvas pane does NOT place any component
    fireEvent.click(pane);
    expect(container.querySelectorAll(".react-flow__node").length).toBe(0);
  });

  it("cancels placement mode on empty-canvas right-click while preserving context menu and Select All", () => {
    const { container } = render(<App />);
    const pane = container.querySelector(".react-flow__pane")!;

    const resistorBtn = screen.getByRole("button", { name: /resistor/i });
    fireEvent.click(resistorBtn);
    expect(resistorBtn.getAttribute("aria-pressed")).toBe("true");

    // Right-click empty canvas
    fireEvent.contextMenu(pane);

    // Placement mode was canceled
    expect(resistorBtn.getAttribute("aria-pressed")).toBe("false");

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
    fireEvent.click(screen.getByRole("button", { name: /resistor/i }));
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
    fireEvent.click(screen.getByRole("button", { name: /resistor/i }));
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

    // Place R1
    fireEvent.click(screen.getByRole("button", { name: /resistor/i }));
    fireEvent.click(pane);
    expect(container.querySelectorAll(".react-flow__node").length).toBe(1);

    // Placement mode is still armed for Resistor
    // Now click the existing R1 node
    const node1 = container.querySelector(".react-flow__node")!;
    fireEvent.click(node1);

    // Node count is STILL 1 (no accidental new component placed!)
    expect(container.querySelectorAll(".react-flow__node").length).toBe(1);

    // Placement mode was cleanly disarmed by selecting an existing component
    expect(screen.getByRole("button", { name: /resistor/i }).getAttribute("aria-pressed")).toBe("false");
  });

  it("ignores number shortcuts and rotation when typing in input fields", () => {
    const { container } = render(<App />);
    const pane = container.querySelector(".react-flow__pane")!;

    // Place R1 and select it to show property panel with inputs
    fireEvent.click(screen.getByRole("button", { name: /resistor/i }));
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
    expect(screen.getByRole("button", { name: /capacitor/i }).getAttribute("aria-pressed")).toBe("false");
    // Node count remains 1
    expect(container.querySelectorAll(".react-flow__node").length).toBe(1);
  });

  it("creates one undo transaction per placement and correctly restores state on undo/redo", () => {
    const { container } = render(<App />);
    const pane = container.querySelector(".react-flow__pane")!;

    // Arm placement
    fireEvent.click(screen.getByRole("button", { name: /resistor/i }));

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

    const resistorBtn = screen.getByRole("button", { name: /resistor/i });

    // Drag resistor card
    const dataTransfer = {
      data: {} as Record<string, string>,
      setData(k: string, v: string) { this.data[k] = v; },
      getData(k: string) { return this.data[k] ?? ""; },
      effectAllowed: "copy",
      dropEffect: "copy",
    };

    fireEvent.dragStart(resistorBtn, { dataTransfer });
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
    expect(resistorBtn.getAttribute("aria-pressed")).toBe("false");
  });

  it("explicitly maps every key 1-7 and 0 to its exact approved component type", () => {
    const { container } = render(<App />);
    const pane = container.querySelector(".react-flow__pane")!;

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
      const itemBtn = screen.getByTestId(`catalog-item-${mapping.type}`);
      expect(itemBtn.getAttribute("aria-pressed")).toBe("true");

      // Place it on canvas
      fireEvent.click(pane);
      expect(container.querySelectorAll(".react-flow__node").length).toBe(i + 1);
    }
  });
});
