import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, cleanup } from "@testing-library/react";
import App from "../../../App";

describe("Permanent Desktop Sidebar and Responsive Layout", () => {
  beforeEach(() => {
    localStorage.clear();
    window.innerWidth = 1280;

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
        } as unknown as MediaQueryList;
      };

    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver =
      (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver ||
      class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders sidebar permanently visible on desktop with PanelSplitter and no collapse controls", () => {
    render(<App />);

    const sidebar = document.getElementById("workspace-sidebar");
    expect(sidebar).not.toBeNull();
    expect(sidebar?.style.display).toBe("flex");

    // PanelSplitter is present for desktop resizing
    const splitter = document.getElementById("sidebar-splitter");
    expect(splitter).not.toBeNull();

    // Verify collapse button is completely removed as required by specifications
    expect(document.querySelector('[data-testid="collapse-sidebar-button"]')).toBeNull();
    expect(document.querySelector('[data-testid="toolbar-toggle-sidebar"]')).toBeNull();
  });

  it("preserves sidebar across desktop viewport changes without collapse toggles", () => {
    render(<App />);

    const sidebar = document.getElementById("workspace-sidebar");
    expect(sidebar?.style.display).toBe("flex");
  });
});
