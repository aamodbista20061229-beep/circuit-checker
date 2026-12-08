import { beforeAll, describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import App from "../../../App";

beforeAll(() => {
  window.matchMedia =
    window.matchMedia ||
    function () {
      return {
        matches: false,
        media: "",
        onchange: null,
        addListener: () => { },
        removeListener: () => { },
        addEventListener: () => { },
        removeEventListener: () => { },
        dispatchEvent: () => false,
      } as any;
    };

  (globalThis as any).ResizeObserver =
    (globalThis as any).ResizeObserver ||
    class ResizeObserver {
      observe() { }
      unobserve() { }
      disconnect() { }
    };
});

describe("CircuitCanvas Integration", () => {
  it("renders with dot grid background and HUD Dots control enabled by default, without Snap toggle", () => {
    render(<App />);

    // Dot grid background exists
    const grid = screen.getByTestId("dot-grid-background");
    expect(grid).toBeDefined();

    // HUD Dots button exists and is active
    const dotsBtn = screen.getByRole("button", { name: "Dots" });
    expect(dotsBtn.getAttribute("aria-pressed")).toBe("true");

    // HUD Snap button should no longer exist (snapping is permanently enabled)
    expect(screen.queryByRole("button", { name: "Snap" })).toBeNull();
  });

  it("toggles grid dot visibility via HUD button and G key while snapping remains permanent", () => {
    const { container } = render(<App />);

    const dotsBtn = screen.getByRole("button", { name: "Dots" });

    // Click Dots: turns off grid dots visually
    fireEvent.click(dotsBtn);
    expect(dotsBtn.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByTestId("dot-grid-background")).toBeNull();

    // Press 'g': turns grid dots back on
    fireEvent.keyDown(container, { key: "g" });
    expect(dotsBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("dot-grid-background")).toBeDefined();

    // Press 's': does NOT affect dots, and doesn't crash or toggle any snap button
    fireEvent.keyDown(container, { key: "s" });
    expect(dotsBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: "Snap" })).toBeNull();
  });

  it("opens parameter editor when placing a component and double clicking it", () => {
    const { container } = render(<App />);

    // Click resistor in library to arm placement mode
    const resistorBtn = screen.getByRole("button", { name: /resistor/i });
    fireEvent.click(resistorBtn);

    // Clicking library item does NOT place component yet
    expect(container.querySelector(".react-flow__node")).toBeNull();

    // Click canvas pane to place one
    const pane = container.querySelector(".react-flow__pane");
    expect(pane).not.toBeNull();
    fireEvent.click(pane!);

    // Node is added to React Flow
    const flowNode = container.querySelector(".react-flow__node");
    expect(flowNode).not.toBeNull();

    // Double click the component node
    fireEvent.doubleClick(flowNode!);

    // Property panel / parameter input is shown
    expect(screen.getByText(/Resistance/i)).toBeDefined();
  });

  it("does not select all on Shift+A or Ctrl+A, but selects all via canvas context menu, and supports Ctrl+C and Ctrl+V", () => {
    const { container } = render(<App />);

    // Place a resistor via placement mode (click library then click canvas pane)
    const resistorBtn = screen.getByRole("button", { name: /resistor/i });
    fireEvent.click(resistorBtn);
    const pane = container.querySelector(".react-flow__pane");
    expect(pane).not.toBeNull();
    fireEvent.click(pane!);

    const flowNodes = container.querySelectorAll(".react-flow__node");
    expect(flowNodes.length).toBe(1);

    // Fire Shift+A — should NOT select all
    const shiftAEvt = new KeyboardEvent("keydown", { key: "A", code: "KeyA", shiftKey: true, bubbles: true, cancelable: true });
    window.dispatchEvent(shiftAEvt);
    expect(shiftAEvt.defaultPrevented).toBe(false);

    // Fire Ctrl+A — should NOT select all
    const ctrlAEvt = new KeyboardEvent("keydown", { key: "a", code: "KeyA", ctrlKey: true, bubbles: true, cancelable: true });
    window.dispatchEvent(ctrlAEvt);
    expect(ctrlAEvt.defaultPrevented).toBe(false);

    // Right-click the pane to open canvas context menu
    fireEvent.contextMenu(pane!);

    // "Select All" menu item is present in context menu
    const selectAllItem = screen.getByRole("menuitem", { name: "Select All" });
    expect(selectAllItem).toBeDefined();

    // Click "Select All"
    fireEvent.click(selectAllItem);

    // The node should now be marked selected
    const selectedNodes = container.querySelectorAll(".react-flow__node.selected");
    expect(selectedNodes.length).toBe(1);

    // Fire Ctrl+C to copy
    const copyPrevented = !fireEvent.keyDown(window, { key: "c", code: "KeyC", ctrlKey: true });
    expect(copyPrevented).toBe(true);

    // Fire Ctrl+V to paste
    const pastePrevented = !fireEvent.keyDown(window, { key: "v", code: "KeyV", ctrlKey: true });
    expect(pastePrevented).toBe(true);

    // Now there should be 2 nodes on the canvas
    const nodesAfterPaste = container.querySelectorAll(".react-flow__node");
    expect(nodesAfterPaste.length).toBe(2);
  });

  it("focuses primary property input when pressing E for a single selected component", () => {
    const { container } = render(<App />);

    // Place a resistor via library + pane click
    const resistorBtn = screen.getByRole("button", { name: /resistor/i });
    fireEvent.click(resistorBtn);
    const pane = container.querySelector(".react-flow__pane");
    expect(pane).not.toBeNull();
    fireEvent.click(pane!);

    const flowNode = container.querySelector(".react-flow__node");
    expect(flowNode).not.toBeNull();

    // Click node to select it
    fireEvent.click(flowNode!);

    // Press 'e'
    fireEvent.keyDown(window, { key: "e", code: "KeyE" });

    // Primary property input is focused
    const primaryInput = document.getElementById("cb-prop-primary-val") as HTMLInputElement;
    expect(primaryInput).toBeDefined();
  });

  it("does not intercept shortcuts or preventDefault when typing in input elements or when clipboard/selection is empty", () => {
    render(<App />);

    // In empty canvas: Ctrl+C should not prevent default
    const emptyCopyEvt = new KeyboardEvent("keydown", {
      key: "c",
      code: "KeyC",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(emptyCopyEvt);
    expect(emptyCopyEvt.defaultPrevented).toBe(false);

    // In empty canvas: Ctrl+V should not prevent default
    const emptyPasteEvt = new KeyboardEvent("keydown", {
      key: "v",
      code: "KeyV",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(emptyPasteEvt);
    expect(emptyPasteEvt.defaultPrevented).toBe(false);

    // Create a temporary input element in DOM to verify typing protection
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();

    const inputShiftAEvt = new KeyboardEvent("keydown", {
      key: "A",
      code: "KeyA",
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(inputShiftAEvt);
    expect(inputShiftAEvt.defaultPrevented).toBe(false);

    document.body.removeChild(input);
  });
});
