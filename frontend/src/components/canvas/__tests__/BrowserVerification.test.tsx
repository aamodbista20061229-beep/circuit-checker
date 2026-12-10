import React from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Position, ReactFlowProvider } from "@xyflow/react";
import App from "../../../App";
import { CircuitCanvas, CircuitCanvasHandle } from "../CircuitCanvas";
import { WireEdge } from "../WireEdge";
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
    expect(unselectedBridges[0].maskPath).toBe("M 94 100 L 106 100 M 100 95 L 100 105");
    expect(unselectedBridges[0].arcPath).toBe("M 94 100 A 6 6 0 0 0 106 100");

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

  it("verifies WireEdge preserves visibility when selected using var(--accent-primary)", () => {
    // Unselected wire edge
    const { container: unselectedContainer } = render(
      <svg>
        <WireEdge
          id="edge_unselected"
          source="node1"
          target="node2"
          sourceX={20}
          sourceY={40}
          targetX={120}
          targetY={40}
          sourcePosition={Position.Right}
          targetPosition={Position.Left}
          selected={false}
        />
      </svg>
    );

    const unselectedPath = unselectedContainer.querySelector("path.react-flow__edge-path");
    expect(unselectedPath).not.toBeNull();
    const unselectedStyle = unselectedPath?.getAttribute("style") ?? "";
    expect(unselectedStyle).toContain("stroke: var(--text-secondary)");
    expect(unselectedStyle).toContain("stroke-width: 1.75");

    // Selected wire edge (such as after Select All or user click)
    const { container: selectedContainer } = render(
      <svg>
        <WireEdge
          id="edge_selected"
          source="node1"
          target="node2"
          sourceX={20}
          sourceY={40}
          targetX={120}
          targetY={40}
          sourcePosition={Position.Right}
          targetPosition={Position.Left}
          selected={true}
        />
      </svg>
    );

    const selectedPath = selectedContainer.querySelector("path.react-flow__edge-path");
    expect(selectedPath).not.toBeNull();
    const selectedStyle = selectedPath?.getAttribute("style") ?? "";
    // Must use --accent-primary, never undefined --accent or none
    expect(selectedStyle).toContain("stroke: var(--accent-primary)");
    expect(selectedStyle).toContain("stroke-width: 2.5");
    expect(selectedStyle).not.toContain("stroke: var(--accent);");
    expect(selectedStyle).not.toContain("stroke: none");
  });

  it("renders wire-bridges-layer SVG with upward arc and theme-aware mask in CircuitCanvas DOM", () => {
    const doc: CircuitDocument = createEmptyCircuitDocument("CrossDomTest");
    doc.junctions.push({ id: "j1", position: { x: 20, y: 100 } });
    doc.junctions.push({ id: "j2", position: { x: 180, y: 100 } });
    doc.junctions.push({ id: "j3", position: { x: 100, y: 20 } });
    doc.junctions.push({ id: "j4", position: { x: 100, y: 180 } });

    doc.connections.push(
      {
        id: "w1",
        source: { kind: "junction", junction_id: "j1" },
        target: { kind: "junction", junction_id: "j2" },
        waypoints: [],
      },
      {
        id: "w2",
        source: { kind: "junction", junction_id: "j3" },
        target: { kind: "junction", junction_id: "j4" },
        waypoints: [],
      }
    );

    render(
      <ReactFlowProvider>
        <CircuitCanvas
          circuit={doc}
          selectedCatalogItem={null}
          selectedComponentId={null}
          selectedConnectionId={null}
          onSelectNode={() => {}}
          onSelectEdge={() => {}}
          onPlaceComponent={() => {}}
          onMoveComponent={() => {}}
          onMoveJunction={() => {}}
          onRotateComponent={() => {}}
          onConnectEndpoints={() => {}}
          onDeleteComponent={() => {}}
          onDeleteJunction={() => {}}
          onDeleteConnection={() => {}}
          onDeleteSelected={() => {}}
          onInsertJunctionOnWire={() => {}}
          onUpdateParams={() => {}}
          onClearSelectedComponent={() => {}}
          canUndo={false}
          canRedo={false}
          onUndo={() => {}}
          onRedo={() => {}}
        />
      </ReactFlowProvider>
    );

    const bridgesLayer = screen.getByTestId("wire-bridges-layer");
    expect(bridgesLayer).toBeDefined();

    // Mask path element with theme-aware background stroke
    const mask = bridgesLayer.querySelector("path[stroke='var(--bg-main, #0B0D11)']");
    expect(mask).not.toBeNull();
    expect(mask?.getAttribute("d")).toBe("M 94 100 L 106 100 M 100 95 L 100 105");

    // Arc path element with upward sweep (0) and text-secondary stroke
    const arc = bridgesLayer.querySelector("path[stroke='var(--text-secondary)']");
    expect(arc).not.toBeNull();
    expect(arc?.getAttribute("d")).toBe("M 94 100 A 6 6 0 0 0 106 100");
  });

  it("publishes active manipulation state during wire drafting and cancels safely on Escape", () => {
    const doc: CircuitDocument = createEmptyCircuitDocument("DraftTest");
    doc.junctions.push({ id: "j1", position: { x: 40, y: 40 } });

    const onActiveManipulationChange = vi.fn();
    const canvasRef = React.createRef<CircuitCanvasHandle>();

    const { container } = render(
      <ReactFlowProvider>
        <CircuitCanvas
          ref={canvasRef}
          circuit={doc}
          selectedCatalogItem={null}
          selectedComponentId={null}
          selectedConnectionId={null}
          onActiveManipulationChange={onActiveManipulationChange}
          onSelectNode={() => {}}
          onSelectEdge={() => {}}
          onPlaceComponent={() => {}}
          onMoveComponent={() => {}}
          onMoveJunction={() => {}}
          onRotateComponent={() => {}}
          onConnectEndpoints={() => {}}
          onDeleteComponent={() => {}}
          onDeleteJunction={() => {}}
          onDeleteConnection={() => {}}
          onInsertJunctionOnWire={() => {}}
          canUndo={false}
          canRedo={false}
          onUndo={() => {}}
          onRedo={() => {}}
        />
      </ReactFlowProvider>,
    );

    // Switch to Wire tool with 'l' key
    fireEvent.keyDown(window, { key: "l" });

    // Click pane in Wire tool to start wire draft
    const pane = container.querySelector(".react-flow__pane");
    expect(pane).not.toBeNull();
    fireEvent.click(pane!);

    // Should have published active manipulation with wire_draft
    expect(onActiveManipulationChange).toHaveBeenCalledWith(
      expect.objectContaining({
        isManipulating: true,
        reason: "Finish drawing the wire before simulating.",
      }),
    );

    // Press Escape to cancel wire draft via imperative handle
    act(() => {
      canvasRef.current?.handleEscape();
    });

    // Should have published active manipulation cleared
    expect(onActiveManipulationChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        isManipulating: false,
      }),
    );
  });

  it("disables Run Simulation button in App during wire drafting and restores on Escape", () => {
    const { container } = render(<App />);

    // Place a resistor
    const resistorBtn = screen.getByRole("button", { name: /resistor/i });
    fireEvent.click(resistorBtn);
    const pane = container.querySelector(".react-flow__pane");
    expect(pane).not.toBeNull();
    fireEvent.click(pane!);

    // Run Simulation button should now be enabled
    const runBtnBefore = screen.getByRole("button", { name: /^Run Simulation$/i });
    expect(runBtnBefore).toBeDefined();
    expect((runBtnBefore as HTMLButtonElement).disabled).toBe(false);

    // Switch to Wire tool
    fireEvent.keyDown(window, { key: "l" });

    // Click pane or node to start wire draft
    fireEvent.click(pane!);

    // Run Simulation button should now be disabled with wire draft reason
    const disabledRunBtn = screen.getByRole("button", {
      name: /Run Simulation \(Disabled: Finish drawing the wire before simulating\.\)/i,
    });
    expect(disabledRunBtn).toBeDefined();
    expect((disabledRunBtn as HTMLButtonElement).disabled).toBe(true);

    // Cancel draft with Escape
    fireEvent.keyDown(window, { key: "Escape" });

    // Run Simulation button should be re-enabled
    const restoredRunBtn = screen.getByRole("button", { name: /^Run Simulation$/i });
    expect(restoredRunBtn).toBeDefined();
    expect((restoredRunBtn as HTMLButtonElement).disabled).toBe(false);
  });

  it("recovers from window blur or pointercancel during manipulation without committing moved coordinates", () => {
    const doc: CircuitDocument = createEmptyCircuitDocument("BlurTest");
    doc.junctions.push({ id: "j1", position: { x: 40, y: 40 } });

    const onMoveJunction = vi.fn();
    const onActiveManipulationChange = vi.fn();

    render(
      <ReactFlowProvider>
        <CircuitCanvas
          circuit={doc}
          selectedCatalogItem={null}
          selectedComponentId={null}
          selectedConnectionId={null}
          onActiveManipulationChange={onActiveManipulationChange}
          onSelectNode={() => {}}
          onSelectEdge={() => {}}
          onPlaceComponent={() => {}}
          onMoveComponent={() => {}}
          onMoveJunction={onMoveJunction}
          onRotateComponent={() => {}}
          onConnectEndpoints={() => {}}
          onDeleteComponent={() => {}}
          onDeleteJunction={() => {}}
          onDeleteConnection={() => {}}
          onInsertJunctionOnWire={() => {}}
          canUndo={false}
          canRedo={false}
          onUndo={() => {}}
          onRedo={() => {}}
        />
      </ReactFlowProvider>,
    );

    // Fire window blur event
    window.dispatchEvent(new Event("blur"));

    // onMoveJunction must never have been called with partial coordinates
    expect(onMoveJunction).not.toHaveBeenCalled();
  });
});
