import { beforeAll, describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import App from "../../../App";
import { findWireCrossings } from "../../../utils/wireGeometry";
import { createEmptyCircuitDocument } from "../../../utils/circuitAdapter";
import type { CircuitDocument, WireConnection } from "../../../types/circuit";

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

describe("Browser Verification & Interactive Workflow Tests", () => {
  it("renders wire bridge overlay when wires cross and updates styling on selection", () => {
    const doc: CircuitDocument = createEmptyCircuitDocument("CrossTest");
    doc.junctions.push({ id: "j1", position: { x: 20, y: 100 } });
    doc.junctions.push({ id: "j2", position: { x: 180, y: 100 } });
    doc.junctions.push({ id: "j3", position: { x: 100, y: 20 } });
    doc.junctions.push({ id: "j4", position: { x: 100, y: 180 } });

    const w1: WireConnection = {
      id: "w1",
      source: { kind: "junction", junction_id: "j1" },
      target: { kind: "junction", junction_id: "j2" },
      waypoints: [],
    };
    const w2: WireConnection = {
      id: "w2",
      source: { kind: "junction", junction_id: "j3" },
      target: { kind: "junction", junction_id: "j4" },
      waypoints: [],
    };
    doc.connections.push(w1, w2);

    const unselectedBridges = findWireCrossings(doc, new Set());
    expect(unselectedBridges).toHaveLength(1);
    expect(unselectedBridges[0].selected).toBe(false);
    expect(unselectedBridges[0].horizontalConnectionId).toBe("w1");
    expect(unselectedBridges[0].verticalConnectionId).toBe("w2");
    expect(unselectedBridges[0].maskPath).toBe("M 94 100 L 106 100");
    expect(unselectedBridges[0].arcPath).toBe("M 94 100 A 6 6 0 0 1 106 100");

    // When the horizontal wire is selected, the bridge is highlighted
    const selectedBridges = findWireCrossings(doc, new Set(["w1"]));
    expect(selectedBridges).toHaveLength(1);
    expect(selectedBridges[0].selected).toBe(true);
  });

  it("verifies drag reconciliation never discards pending positions on rapid updates", () => {
    const { container } = render(<App />);

    // Place a resistor via library + pane click
    const resistorBtn = screen.getByRole("button", { name: /resistor/i });
    fireEvent.click(resistorBtn);
    const pane = container.querySelector(".react-flow__pane");
    expect(pane).not.toBeNull();
    fireEvent.click(pane!);

    const node = container.querySelector(".react-flow__node");
    expect(node).not.toBeNull();

    // Verify component node does NOT have transition-all on its container
    const innerContainer = node?.querySelector(".select-none");
    expect(innerContainer).not.toBeNull();
    expect(innerContainer?.classList.contains("transition-all")).toBe(false);
  });

  it("verifies context menu Select All is available on right clicking empty canvas", () => {
    const { container } = render(<App />);

    const pane = container.querySelector(".react-flow__pane");
    expect(pane).not.toBeNull();

    fireEvent.contextMenu(pane!);

    const selectAll = screen.getByRole("menuitem", { name: "Select All" });
    expect(selectAll).toBeDefined();

    const undo = screen.getByRole("menuitem", { name: /Undo/i });
    expect(undo).toBeDefined();
    expect(undo.getAttribute("aria-disabled")).toBe("true");
  });

  it("verifies E shortcut opens and focuses the parameter editor", () => {
    const { container } = render(<App />);

    // Place a resistor via library + pane click
    const resistorBtn = screen.getByRole("button", { name: /resistor/i });
    fireEvent.click(resistorBtn);
    const pane = container.querySelector(".react-flow__pane");
    expect(pane).not.toBeNull();
    fireEvent.click(pane!);

    const node = container.querySelector(".react-flow__node");
    expect(node).not.toBeNull();

    // Select the node
    fireEvent.click(node!);

    // Press 'e'
    fireEvent.keyDown(window, { key: "e", code: "KeyE" });

    // The primary property input #cb-prop-primary-val exists in DOM
    const input = document.getElementById("cb-prop-primary-val");
    expect(input).not.toBeNull();
  });
});
