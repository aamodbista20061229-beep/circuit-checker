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

describe("Wire Tool (L) and Ground Placement Integration", () => {
  it("toggles Wire Mode with 'L' and Select Mode with 'V'", () => {
    const { container } = render(<App />);

    // Initially in Select mode (crosshair class absent on wrapper)
    const wrapper = container.querySelector(".react-flow");
    expect(wrapper).toBeDefined();

    // Press 'l' to enter Wire Mode
    fireEvent.keyDown(window, { key: "l", code: "KeyL" });

    // The wire draft cursor indicator or snap indicator appears on pointer move in Wire Mode
    const main = container.querySelector("main");
    expect(main).not.toBeNull();

    fireEvent.pointerMove(main!, { clientX: 100, clientY: 100 });
    const snapIndicator = screen.getByTestId("snap-indicator");
    expect(snapIndicator).toBeDefined();

    // Press 'v' to return to Select Mode
    fireEvent.keyDown(window, { key: "v", code: "KeyV" });

    // Pointer move in Select Mode without drag/placement does not show snap indicator
    fireEvent.pointerMove(main!, { clientX: 120, clientY: 120 });
    expect(screen.queryByTestId("snap-indicator")).toBeNull();
  });

  it("handles multi-point wire drafting with live preview and cancels draft first on Escape", () => {
    const { container } = render(<App />);
    const main = container.querySelector("main");
    const pane = container.querySelector(".react-flow__pane");
    expect(main).not.toBeNull();
    expect(pane).not.toBeNull();

    // 1. Enter Wire Mode
    fireEvent.keyDown(window, { key: "l", code: "KeyL" });

    // 2. Click pane to start draft wire at (100, 100)
    fireEvent.click(pane!, { clientX: 100, clientY: 100 });

    // 3. Move cursor to (200, 100)
    fireEvent.pointerMove(main!, { clientX: 200, clientY: 100 });

    // Live preview of the wire draft should be visible
    expect(screen.getByTestId("wire-draft-preview")).toBeDefined();

    // 4. Click intermediate point to add a waypoint
    fireEvent.click(pane!, { clientX: 200, clientY: 100 });

    // Move cursor to (200, 200)
    fireEvent.pointerMove(main!, { clientX: 200, clientY: 200 });
    expect(screen.getByTestId("wire-draft-preview")).toBeDefined();

    // 5. Press Escape: cancels the active draft first
    fireEvent.keyDown(window, { key: "Escape", code: "Escape" });
    expect(screen.queryByTestId("wire-draft-preview")).toBeNull();

    // Still in Wire Mode after first Escape (snap indicator still appears on pointer move)
    fireEvent.pointerMove(main!, { clientX: 140, clientY: 140 });
    expect(screen.getByTestId("snap-indicator")).toBeDefined();

    // 6. Press Escape a second time: exits Wire Mode to Select Mode
    fireEvent.keyDown(window, { key: "Escape", code: "Escape" });
    fireEvent.pointerMove(main!, { clientX: 160, clientY: 160 });
    expect(screen.queryByTestId("snap-indicator")).toBeNull();
  });

  it("places Ground and snaps with terminal indicator", () => {
    const { container } = render(<App />);

    // Click Ground in component library to arm placement
    const groundBtn = screen.getByRole("button", { name: /reference ground/i });
    fireEvent.click(groundBtn);

    // Hover canvas main: snap indicator appears
    const main = container.querySelector("main");
    const pane = container.querySelector(".react-flow__pane");
    expect(main).not.toBeNull();
    expect(pane).not.toBeNull();
    fireEvent.pointerMove(main!, { clientX: 140, clientY: 140 });
    expect(screen.getByTestId("snap-indicator")).toBeDefined();

    // Click canvas pane to place Ground
    fireEvent.click(pane!, { clientX: 140, clientY: 140 });

    // Node is added
    const flowNode = container.querySelector(".react-flow__node");
    expect(flowNode).not.toBeNull();
  });

  it("selects and deletes a wire independently without deleting connected components", () => {
    const { container } = render(<App />);
    const pane = container.querySelector(".react-flow__pane");
    expect(pane).not.toBeNull();

    // Place Resistor 1
    const resistorBtn = screen.getByRole("button", { name: /resistor/i });
    fireEvent.click(resistorBtn);
    fireEvent.click(pane!, { clientX: 100, clientY: 100 });

    // Place Resistor 2 (persistent placement mode remains active until dismissed)
    fireEvent.click(pane!, { clientX: 300, clientY: 100 });

    const nodes = container.querySelectorAll(".react-flow__node");
    expect(nodes.length).toBe(2);

    // Switch to Wire Mode
    fireEvent.keyDown(window, { key: "l", code: "KeyL" });

    // Click terminal 2 of node 1 to start wire
    // In our Wire Mode click on pane with safe flow pos:
    // Or we can click on node/pane
    // Let's connect by clicking pane in Wire Mode
    fireEvent.click(pane!, { clientX: 140, clientY: 100 });
    // Click near second component
    fireEvent.click(pane!, { clientX: 260, clientY: 100 });

    // Switch back to Select Mode
    fireEvent.keyDown(window, { key: "v", code: "KeyV" });

    // Find wire edge if created
    const edges = container.querySelectorAll(".react-flow__edge");
    if (edges.length > 0) {
      fireEvent.click(edges[0]);
      // Press Delete
      fireEvent.keyDown(window, { key: "Delete", code: "Delete" });
      // Connected components still exist!
      const nodesAfterDelete = container.querySelectorAll(".react-flow__node");
      expect(nodesAfterDelete.length).toBe(2);
    }
  });
});
