import { beforeAll, beforeEach, describe, it, expect, vi } from "vitest";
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

  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
});

beforeEach(() => {
  localStorage.clear();
});

describe("WorkspaceGridLayout (Phase 1)", () => {
  it("renders with CSS Grid layout areas for toolbar, sidebar, canvas, inspector, and dock", () => {
    const { container } = render(<App />);

    // Root layout container
    const rootGrid = container.firstElementChild as HTMLElement;
    expect(rootGrid).not.toBeNull();
    expect(rootGrid.style.display).toBe("grid");
    // Inspector is hidden when no element is selected, so 3rd column is 0px
    expect(rootGrid.style.gridTemplateColumns).toBe("280px 1fr 0px");

    // Grid areas
    const header = container.querySelector("header");
    expect(header).not.toBeNull();

    const sidebar = container.querySelector("#workspace-sidebar");
    expect(sidebar).not.toBeNull();
    expect((sidebar as HTMLElement).style.gridArea).toBe("sidebar");

    const canvasContainer = container.querySelector("#workspace-canvas");
    expect(canvasContainer).not.toBeNull();
    expect((canvasContainer as HTMLElement).style.gridArea).toBe("canvas");

    const inspector = container.querySelector("#workspace-inspector");
    expect(inspector).not.toBeNull();
    expect((inspector as HTMLElement).style.gridArea).toBe("inspector");

    const dockSection = container.querySelector("#workspace-dock");
    expect(dockSection).not.toBeNull();
    expect((dockSection as HTMLElement).style.gridArea).toBe("dock");
  });

  it("houses WorkspaceSidebar inside sidebar grid area, non-overlapping with canvas", () => {
    const { container } = render(<App />);

    const sidebar = container.querySelector("#workspace-sidebar") as HTMLElement;
    expect(sidebar).not.toBeNull();

    // WorkspaceSidebar is inside sidebar
    const workspaceNav = sidebar.querySelector("[role='region'][aria-label='Workspace Tree']");
    expect(workspaceNav).not.toBeNull();

    // Canvas is in a separate sibling grid cell
    const canvasContainer = container.querySelector("#workspace-canvas") as HTMLElement;
    expect(canvasContainer.contains(workspaceNav)).toBe(false);
  });

  it("updates gridTemplateColumns when PanelSplitter is adjusted without corrupting workspace", () => {
    const { container } = render(<App />);

    const rootGrid = container.firstElementChild as HTMLElement;
    expect(rootGrid.style.gridTemplateColumns).toBe("280px 1fr 0px");

    const splitter = screen.getByRole("separator", { name: "Sidebar Resize Handle" });
    expect(splitter).toBeDefined();

    // Increase sidebar width with ArrowRight
    fireEvent.keyDown(splitter, { key: "ArrowRight" });
    expect(rootGrid.style.gridTemplateColumns).toBe("290px 1fr 0px");

    // Increase again with Shift+ArrowRight
    fireEvent.keyDown(splitter, { key: "ArrowRight", shiftKey: true });
    expect(rootGrid.style.gridTemplateColumns).toBe("310px 1fr 0px");

    // Decrease with ArrowLeft
    fireEvent.keyDown(splitter, { key: "ArrowLeft" });
    expect(rootGrid.style.gridTemplateColumns).toBe("300px 1fr 0px");
  });

  it("integrates AI Assistant drawer into CSS grid without overlapping canvas or dock", () => {
    const { container } = render(<App />);

    const rootGrid = container.firstElementChild as HTMLElement;
    expect(rootGrid.style.gridTemplateColumns).toBe("280px 1fr 0px");

    // Initially agent is closed
    expect(container.querySelector("#workspace-agent")).toBeNull();

    // Toggle assistant open
    const toggleBtn = screen.getByRole("button", { name: "Toggle AI Circuit Assistant" });
    fireEvent.click(toggleBtn);

    // Grid allocates 360px column for the assistant
    expect(rootGrid.style.gridTemplateColumns).toBe("280px 1fr 0px 360px");

    const agentDrawer = container.querySelector("#workspace-agent") as HTMLElement;
    expect(agentDrawer).not.toBeNull();
    expect(agentDrawer.style.gridArea).toBe("agent");

    // Sibling cells are separate in the grid layout
    const canvas = container.querySelector("#workspace-canvas") as HTMLElement;
    expect(canvas.contains(agentDrawer)).toBe(false);
  });
});
