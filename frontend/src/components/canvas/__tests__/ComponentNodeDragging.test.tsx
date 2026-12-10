import { beforeAll, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { ComponentNode } from "../ComponentNode";
import { JunctionNode } from "../JunctionNode";
import { createDefaultComponent } from "../../../utils/circuitAdapter";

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

describe("ComponentNode and JunctionNode Dragging Visual Feedback", () => {
  const comp = createDefaultComponent("RESISTOR", { x: 100, y: 100 }, []);

  it("renders ComponentNode with grab cursor and resting styling when not dragging", () => {
    render(
      <ReactFlowProvider>
        <ComponentNode
          id={comp.id}
          data={{ component: comp, labelSide: "bottom" }}
          selected={false}
          dragging={false}
          zIndex={0}
          isConnectable={true}
          positionAbsoluteX={100}
          positionAbsoluteY={100}
          type="circuitComponent"
          draggable={true}
          selectable={true}
          deletable={true}
        />
      </ReactFlowProvider>,
    );

    const nodeEl = screen.getByTestId(`component-node-${comp.id}`);
    expect(nodeEl).toBeDefined();
    expect(nodeEl.getAttribute("data-dragging")).toBe("false");
    expect(nodeEl.style.cursor).toBe("grab");
    expect(nodeEl.style.transform).toBe("scale(1)");
    expect(nodeEl.style.boxShadow).toBe("none");
  });

  it("renders ComponentNode with elevation lift, grabbing cursor, and shadow when dragging", () => {
    render(
      <ReactFlowProvider>
        <ComponentNode
          id={comp.id}
          data={{ component: comp, labelSide: "bottom" }}
          selected={true}
          dragging={true}
          zIndex={10}
          isConnectable={true}
          positionAbsoluteX={100}
          positionAbsoluteY={100}
          type="circuitComponent"
          draggable={true}
          selectable={true}
          deletable={true}
        />
      </ReactFlowProvider>,
    );

    const nodeEl = screen.getByTestId(`component-node-${comp.id}`);
    expect(nodeEl).toBeDefined();
    expect(nodeEl.getAttribute("data-dragging")).toBe("true");
    expect(nodeEl.style.cursor).toBe("grabbing");
    expect(nodeEl.style.transform).toBe("scale(1.03)");
    expect(nodeEl.style.backgroundColor).toBe("var(--bg-elevated)");
    expect(nodeEl.style.outline).toBe("1.5px solid var(--accent-primary)");
    expect(nodeEl.style.boxShadow).toContain("0 14px 28px");
  });

  it("renders JunctionNode with grab cursor in resting state", () => {
    render(
      <ReactFlowProvider>
        <JunctionNode
          id="junc-1"
          data={{}}
          selected={false}
          dragging={false}
          zIndex={0}
          isConnectable={true}
          positionAbsoluteX={50}
          positionAbsoluteY={50}
          type="circuitJunction"
          draggable={true}
          selectable={true}
          deletable={true}
        />
      </ReactFlowProvider>,
    );

    const juncEl = screen.getByTestId("junction-node");
    expect(juncEl).toBeDefined();
    expect(juncEl.getAttribute("data-dragging")).toBe("false");
    expect(juncEl.style.cursor).toBe("grab");
    expect(juncEl.style.transform).toBe("scale(1)");
  });

  it("renders JunctionNode with scale lift, grabbing cursor, and elevation shadow when dragging", () => {
    render(
      <ReactFlowProvider>
        <JunctionNode
          id="junc-1"
          data={{}}
          selected={false}
          dragging={true}
          zIndex={10}
          isConnectable={true}
          positionAbsoluteX={50}
          positionAbsoluteY={50}
          type="circuitJunction"
          draggable={true}
          selectable={true}
          deletable={true}
        />
      </ReactFlowProvider>,
    );

    const juncEl = screen.getByTestId("junction-node");
    expect(juncEl).toBeDefined();
    expect(juncEl.getAttribute("data-dragging")).toBe("true");
    expect(juncEl.style.cursor).toBe("grabbing");
    expect(juncEl.style.transform).toBe("scale(1.25)");
    expect(juncEl.style.boxShadow).toContain("0 8px 18px");
  });
});
