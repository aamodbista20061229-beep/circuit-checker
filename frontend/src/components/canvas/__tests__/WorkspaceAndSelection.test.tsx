import { beforeAll, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import App from "../../../App";
import { CircuitCanvas } from "../CircuitCanvas";
import { ComponentNode } from "../ComponentNode";
import { ReactFlowProvider } from "@xyflow/react";
import type { CircuitComponent } from "../../../types/circuit";
import { createDefaultComponent, createEmptyCircuitDocument } from "../../../utils/circuitAdapter";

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

  if (typeof (window as any).DOMMatrixReadOnly === "undefined") {
    (window as any).DOMMatrixReadOnly = class DOMMatrixReadOnly {
      m11 = 1; m12 = 0; m21 = 0; m22 = 1; m41 = 0; m42 = 0;
      a = 1; b = 0; c = 0; d = 1; e = 0; f = 0;
      constructor() {}
    };
  }
});

describe("Workspace and Selection Verification", () => {
  it("Workspace tab renders placed components, badges count, and allows selecting them", () => {
    const { container } = render(<App />);

    // Initially in library tab, switch to Workspace tab
    const workspaceTabBtn = screen.getByRole("tab", { name: /Workspace/i });
    fireEvent.click(workspaceTabBtn);

    // Empty state should be visible
    expect(screen.getByText("No Placed Components")).toBeDefined();

    // Place a Resistor: switch to Library tab
    const libraryTabBtn = screen.getByRole("tab", { name: /Components/i });
    fireEvent.click(libraryTabBtn);

    const resistorBtn = screen.getByRole("button", { name: /resistor/i });
    fireEvent.click(resistorBtn);

    const pane = container.querySelector(".react-flow__pane");
    expect(pane).not.toBeNull();
    fireEvent.click(pane!);

    // Place a Capacitor
    const capBtn = screen.getByRole("button", { name: /capacitor/i });
    fireEvent.click(capBtn);
    fireEvent.click(pane!);

    // Switch back to Workspace tab
    fireEvent.click(workspaceTabBtn);

    // Empty state is no longer visible
    expect(screen.queryByText("No Placed Components")).toBeNull();

    // Count badge pill shows "2"
    expect(screen.getByTestId("workspace-count-badge").textContent).toBe("2");

    // Table rows are rendered with ref, type, value
    const r1Row = screen.getByTestId("workspace-item-R1");
    expect(r1Row).toBeDefined();
    expect(r1Row.textContent).toContain("R1");
    expect(r1Row.textContent).toContain("Resistor");
    expect(r1Row.textContent).toContain("1000 Ω");

    const c1Row = screen.getByTestId("workspace-item-C1");
    expect(c1Row).toBeDefined();
    expect(c1Row.textContent).toContain("C1");
    expect(c1Row.textContent).toContain("Capacitor");
    expect(c1Row.textContent).toContain("1 µF");

    // Clicking R1 row selects it without auto-opening properties panel
    fireEvent.click(r1Row);
    expect(screen.queryByText(/Resistance/i)).toBeNull();

    // Explicit 'e' shortcut opens the properties panel for selected component
    fireEvent.keyDown(window, { key: "e", code: "KeyE" });
    expect(screen.getByText(/Resistance/i)).toBeDefined();
  });

  it("prevents bulk deletion and shows warning toast on Delete/Backspace when multiple items selected", () => {
    const { container } = render(<App />);

    // Place two resistors
    const resistorBtn = screen.getByRole("button", { name: /resistor/i });
    fireEvent.click(resistorBtn);
    const pane = container.querySelector(".react-flow__pane");
    fireEvent.click(pane!);
    fireEvent.click(pane!);

    expect(container.querySelectorAll(".react-flow__node").length).toBe(2);

    // Select All via Context Menu
    fireEvent.contextMenu(pane!);
    const selectAllItem = screen.getByRole("menuitem", { name: "Select All" });
    fireEvent.click(selectAllItem);

    // Verify both nodes are selected
    expect(container.querySelectorAll(".react-flow__node.selected").length).toBe(2);

    // Press Delete key
    fireEvent.keyDown(window, { key: "Delete", code: "Delete" });

    // Warning toast must appear with specific safety message
    const toast = screen.getByTestId("deletion-warning-toast");
    expect(toast).toBeDefined();
    expect(toast.textContent).toContain("All elements are selected. Deselect some elements before deleting.");

    // Both nodes must remain on canvas and remain selected
    expect(container.querySelectorAll(".react-flow__node").length).toBe(2);
    expect(container.querySelectorAll(".react-flow__node.selected").length).toBe(2);

    // Press Backspace key - still prevented
    fireEvent.keyDown(window, { key: "Backspace", code: "Backspace" });
    expect(container.querySelectorAll(".react-flow__node").length).toBe(2);
  });

  it("allows single component deletion when only one component is selected", () => {
    const { container } = render(<App />);

    // Place one resistor
    const resistorBtn = screen.getByRole("button", { name: /resistor/i });
    fireEvent.click(resistorBtn);
    const pane = container.querySelector(".react-flow__pane");
    fireEvent.click(pane!);

    const nodes = container.querySelectorAll(".react-flow__node");
    expect(nodes.length).toBe(1);

    // Click to select the single node
    fireEvent.click(nodes[0]);

    // Press Delete key
    fireEvent.keyDown(window, { key: "Delete", code: "Delete" });

    // Node is deleted
    expect(container.querySelectorAll(".react-flow__node").length).toBe(0);
    // Warning toast was not shown
    expect(screen.queryByTestId("deletion-warning-toast")).toBeNull();
  });

  it("unifies E shortcut and context menu Edit Parameter, and preserves selection when closing properties panel", async () => {
    const { container } = render(<App />);

    // Place a resistor
    const resistorBtn = screen.getByRole("button", { name: /resistor/i });
    fireEvent.click(resistorBtn);
    const pane = container.querySelector(".react-flow__pane");
    fireEvent.click(pane!);

    const node = container.querySelector(".react-flow__node");
    expect(node).not.toBeNull();

    // Right-click node to open component context menu
    fireEvent.contextMenu(node!);
    const editParamItem = screen.getByRole("menuitem", { name: /Edit Parameter/i });
    expect(editParamItem).toBeDefined();

    // Click "Edit Parameter"
    fireEvent.click(editParamItem);

    // Properties panel opens and primary input exists
    await waitFor(() => {
      const input = document.getElementById("cb-prop-primary-val");
      expect(input).not.toBeNull();
    });

    // Close properties panel
    const closeBtn = screen.getByRole("button", { name: /close/i });
    fireEvent.click(closeBtn);

    // Panel is closed
    expect(document.getElementById("cb-prop-primary-val")).toBeNull();

    // Press 'e' key: panel reopens and focuses input
    fireEvent.keyDown(window, { key: "e", code: "KeyE" });
    await waitFor(() => {
      const input = document.getElementById("cb-prop-primary-val");
      expect(input).not.toBeNull();
    });
  });

  it("renders ComponentNode with refined 1px solid outline and background tint when selected", () => {
    const mockComponent: CircuitComponent = {
      id: "r1",
      type: "resistor",
      designator: "R1",
      terminals: [
        { id: "r1-1", name: "1", order: 1 },
        { id: "r1-2", name: "2", order: 2 },
      ],
      parameters: { resistance: 1000 },
      visual: { position: { x: 0, y: 0 }, rotation: 0, label_visible: true },
    };

    // Render unselected ComponentNode inside ReactFlowProvider
    const { container: unselectedContainer } = render(
      <ReactFlowProvider>
        <ComponentNode
          {...({
            id: "r1",
            data: { component: mockComponent },
            selected: false,
            type: "circuitComponent",
            zIndex: 1,
            isConnectable: true,
            dragging: false,
          } as any)}
        />
      </ReactFlowProvider>
    );

    const unselectedBox = unselectedContainer.querySelector(".select-none") as HTMLElement;
    expect(unselectedBox.style.outline).toBe("none");
    expect(unselectedBox.style.backgroundColor).toBe("transparent");

    // Render selected ComponentNode
    const { container: selectedContainer } = render(
      <ReactFlowProvider>
        <ComponentNode
          {...({
            id: "r1",
            data: { component: mockComponent },
            selected: true,
            type: "circuitComponent",
            zIndex: 1,
            isConnectable: true,
            dragging: false,
          } as any)}
        />
      </ReactFlowProvider>
    );

    const selectedBox = selectedContainer.querySelector(".select-none") as HTMLElement;
    expect(selectedBox.style.outline).toBe("1px solid var(--accent-primary)");
    expect(selectedBox.style.backgroundColor).toBe("var(--accent-muted)");
    expect(selectedBox.style.boxShadow).toContain("0 0 8px");
  });

  it("updates component list after placement, value editing, deletion, and undo/redo", async () => {
    const { container } = render(<App />);

    // Place Resistor R1
    const resistorBtn = screen.getByRole("button", { name: /resistor/i });
    fireEvent.click(resistorBtn);
    const pane = container.querySelector(".react-flow__pane");
    fireEvent.click(pane!);

    // Switch to Workspace tab
    const workspaceTabBtn = screen.getByRole("tab", { name: /Workspace/i });
    fireEvent.click(workspaceTabBtn);

    // R1 row is present with initial value 1000 Ω
    expect(screen.getByTestId("workspace-item-R1").textContent).toContain("1000 Ω");

    // Click R1 row to select it, then press 'e' to open properties panel
    fireEvent.click(screen.getByTestId("workspace-item-R1"));
    expect(screen.queryByText(/Resistance/i)).toBeNull();
    fireEvent.keyDown(window, { key: "e", code: "KeyE" });

    // Edit parameter value
    const input = screen.getByLabelText(/Resistance/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "4700" } });
    input.blur();

    // Workspace tab reflects the updated value 4700 Ω
    await waitFor(() => {
      expect(screen.getByTestId("workspace-item-R1").textContent).toContain("4700 Ω");
    });

    // Delete R1
    fireEvent.keyDown(window, { key: "Delete", code: "Delete" });

    // R1 removed from Workspace tab and empty state appears
    await waitFor(() => {
      expect(screen.queryByTestId("workspace-item-R1")).toBeNull();
      expect(screen.getByText("No Placed Components")).toBeDefined();
    });

    // Undo restores R1
    fireEvent.keyDown(window, { key: "z", code: "KeyZ", ctrlKey: true });
    await waitFor(() => {
      expect(screen.getByTestId("workspace-item-R1")).toBeDefined();
    });

    // Redo deletes R1 again
    fireEvent.keyDown(window, { key: "y", code: "KeyY", ctrlKey: true });
    await waitFor(() => {
      expect(screen.queryByTestId("workspace-item-R1")).toBeNull();
    });
  });

  it("ignores Delete, Backspace, and E when typing inside input fields", () => {
    const { container } = render(<App />);

    // Place a resistor
    const resistorBtn = screen.getByRole("button", { name: /resistor/i });
    fireEvent.click(resistorBtn);
    const pane = container.querySelector(".react-flow__pane");
    fireEvent.click(pane!);

    const node = container.querySelector(".react-flow__node");
    fireEvent.click(node!);
    fireEvent.keyDown(window, { key: "e", code: "KeyE" });

    // Open properties panel and find input
    const input = document.getElementById("cb-prop-primary-val") as HTMLInputElement;
    expect(input).not.toBeNull();

    // Type inside input: Delete and Backspace should NOT delete the component
    fireEvent.keyDown(input, { key: "Delete", code: "Delete" });
    expect(container.querySelectorAll(".react-flow__node").length).toBe(1);

    fireEvent.keyDown(input, { key: "Backspace", code: "Backspace" });
    expect(container.querySelectorAll(".react-flow__node").length).toBe(1);

    // Type 'e' inside input: should not trigger shortcut
    fireEvent.keyDown(input, { key: "e", code: "KeyE" });
    expect(container.querySelectorAll(".react-flow__node").length).toBe(1);
  });

  it("deletes partial multi-selection via onDeleteSelected when not all elements are selected", () => {
    const onDeleteSelected = vi.fn();
    const doc = createEmptyCircuitDocument("Test");
    const r1 = createDefaultComponent("RESISTOR", { x: 0, y: 0 }, [], "r1");
    const r2 = createDefaultComponent("RESISTOR", { x: 100, y: 0 }, [r1], "r2");
    const r3 = createDefaultComponent("RESISTOR", { x: 200, y: 0 }, [r1, r2], "r3");
    doc.components = [r1, r2, r3];

    render(
      <ReactFlowProvider>
        <CircuitCanvas
          circuit={doc}
          selectedCatalogItem={null}
          selectedComponentId={null}
          selectedConnectionId={null}
          selectedNodeIds={new Set(["r1", "r2"])}
          selectedEdgeIds={new Set()}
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
          onDeleteSelected={onDeleteSelected}
          onInsertJunctionOnWire={() => {}}
          canUndo={false}
          canRedo={false}
          onUndo={() => {}}
          onRedo={() => {}}
        />
      </ReactFlowProvider>
    );

    // Press Delete key
    fireEvent.keyDown(window, { key: "Delete", code: "Delete" });

    // onDeleteSelected was called with the two selected nodes
    expect(onDeleteSelected).toHaveBeenCalledTimes(1);
    const [calledNodeIds, calledEdgeIds] = onDeleteSelected.mock.calls[0];
    expect(calledNodeIds.has("r1")).toBe(true);
    expect(calledNodeIds.has("r2")).toBe(true);
    expect(calledNodeIds.size).toBe(2);
    expect(calledEdgeIds.size).toBe(0);
  });

  it("blocks deletion and shows warning toast when all elements in the circuit are selected", () => {
    const onDeleteSelected = vi.fn();
    const doc = createEmptyCircuitDocument("Test");
    const r1 = createDefaultComponent("RESISTOR", { x: 0, y: 0 }, [], "r1");
    const r2 = createDefaultComponent("RESISTOR", { x: 100, y: 0 }, [r1], "r2");
    doc.components = [r1, r2];

    render(
      <ReactFlowProvider>
        <CircuitCanvas
          circuit={doc}
          selectedCatalogItem={null}
          selectedComponentId={null}
          selectedConnectionId={null}
          selectedNodeIds={new Set(["r1", "r2"])}
          selectedEdgeIds={new Set()}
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
          onDeleteSelected={onDeleteSelected}
          onInsertJunctionOnWire={() => {}}
          canUndo={false}
          canRedo={false}
          onUndo={() => {}}
          onRedo={() => {}}
        />
      </ReactFlowProvider>
    );

    // Press Delete key
    fireEvent.keyDown(window, { key: "Delete", code: "Delete" });

    // Blocked: onDeleteSelected not called
    expect(onDeleteSelected).not.toHaveBeenCalled();

    // Warning toast displayed
    const toast = screen.getByTestId("deletion-warning-toast");
    expect(toast.textContent).toContain("All elements are selected. Deselect some elements before deleting.");
  });

  it("right-clicking another component opens that component's parameters", async () => {
    const { container } = render(<App />);

    // Place Resistor R1
    const resistorBtn = screen.getByRole("button", { name: /resistor/i });
    fireEvent.click(resistorBtn);
    const pane = container.querySelector(".react-flow__pane");
    fireEvent.click(pane!);

    // Place Capacitor C1
    const capBtn = screen.getByRole("button", { name: /capacitor/i });
    fireEvent.click(capBtn);
    fireEvent.click(pane!);

    const nodes = container.querySelectorAll(".react-flow__node");
    expect(nodes.length).toBe(2);

    // Select R1 and open its properties
    fireEvent.click(nodes[0]);
    fireEvent.keyDown(window, { key: "e", code: "KeyE" });
    await waitFor(() => {
      expect(screen.getByText(/Resistance/i)).toBeDefined();
    });

    // Right-click C1 (nodes[1]) and select Edit Parameter
    fireEvent.contextMenu(nodes[1]);
    const editParamItem = screen.getByRole("menuitem", { name: /Edit Parameter/i });
    fireEvent.click(editParamItem);

    // Properties panel now shows Capacitance
    await waitFor(() => {
      expect(screen.getByText(/Capacitance/i)).toBeDefined();
    });
  });
});
