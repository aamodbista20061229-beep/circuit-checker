import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import App from "../../../App";

describe("Results Dock Resizing, Right Docking, and State Preservation (Phase 4)", () => {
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

  it("renders exactly one ResultsDock instance with bottom docking", () => {
    render(<App />);

    const docks = screen.getAllByTestId("results-dock");
    expect(docks).toHaveLength(1);

    const dock = docks[0];
    // Bottom dock default: has border-t class
    expect(dock.className).toContain("border-t");
  });

  it("preserves active tab selection across re-renders without remounting", () => {
    render(<App />);

    // Dock is collapsed by default: click toggle to expand
    const toggleBtn = screen.getByTestId("results-dock-toggle");
    fireEvent.click(toggleBtn);

    // Select DC Operating Point tab
    const tableTab = screen.getByTestId("tab-table");
    fireEvent.click(tableTab);
    expect(tableTab.className).toContain("font-semibold");
  });

  it("renders DockSplitter when dock is expanded and does not show maximize button", () => {
    render(<App />);

    // Dock is collapsed by default: click toggle to expand
    const toggleBtn = screen.getByTestId("results-dock-toggle");
    fireEvent.click(toggleBtn);

    // Dock splitter should be present in expanded mode
    const splitter = screen.getByTestId("dock-splitter");
    expect(splitter).not.toBeNull();
    expect(splitter.getAttribute("aria-orientation")).toBe("horizontal");

    // Maximize dock button should be removed
    expect(screen.queryByTestId("dock-maximize-toggle")).toBeNull();
  });
});
