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

  it("renders exactly one ResultsDock instance with bottom docking by default", () => {
    render(<App />);

    const docks = screen.getAllByTestId("results-dock");
    expect(docks).toHaveLength(1);

    const dock = docks[0];
    // Bottom dock default: has border-t class
    expect(dock.className).toContain("border-t");
  });

  it("switches docking position between bottom and right when clicking position toggle", () => {
    render(<App />);

    const posToggle = screen.getByTestId("dock-position-toggle");
    expect(posToggle.getAttribute("title")).toBe("Dock to Right");

    // Click to switch to right dock
    fireEvent.click(posToggle);

    // Verify still exactly one ResultsDock instance mounted
    const docks = screen.getAllByTestId("results-dock");
    expect(docks).toHaveLength(1);

    // Right dock has border-l class
    expect(docks[0].className).toContain("border-l");

    // Toggle button title now says "Dock to Bottom"
    expect(screen.getByTestId("dock-position-toggle").getAttribute("title")).toBe("Dock to Bottom");

    // Switch back to bottom
    fireEvent.click(screen.getByTestId("dock-position-toggle"));
    expect(screen.getAllByTestId("results-dock")).toHaveLength(1);
    expect(screen.getAllByTestId("results-dock")[0].className).toContain("border-t");
  });

  it("preserves active tab selection across dock position changes without remounting", () => {
    render(<App />);

    // Dock is expanded in default Split Workspace preset: select DC Operating Point tab
    const tableTab = screen.getByTestId("tab-table");
    fireEvent.click(tableTab);
    expect(tableTab.className).toContain("font-semibold");

    // Switch dock to right
    fireEvent.click(screen.getByTestId("dock-position-toggle"));

    // Verify tab selection is strictly preserved
    const tableTabAfter = screen.getByTestId("tab-table");
    expect(tableTabAfter.className).toContain("font-semibold");
  });

  it("renders DockSplitter when dock is expanded and handles maximize/restore", () => {
    render(<App />);

    // Dock splitter should be present in expanded mode
    const splitter = screen.getByTestId("dock-splitter");
    expect(splitter).not.toBeNull();
    expect(splitter.getAttribute("aria-orientation")).toBe("horizontal");

    // Maximize dock
    const maxBtn = screen.getByTestId("dock-maximize-toggle");
    expect(maxBtn.getAttribute("title")).toBe("Maximize Results Dock");
    fireEvent.click(maxBtn);

    // When maximized, splitter is hidden
    expect(screen.queryByTestId("dock-splitter")).toBeNull();

    // Button title changes to "Restore Results Dock"
    expect(screen.getByTestId("dock-maximize-toggle").getAttribute("title")).toBe("Restore Results Dock");

    // Click to restore
    fireEvent.click(screen.getByTestId("dock-maximize-toggle"));
    expect(screen.getByTestId("dock-splitter")).not.toBeNull();
  });
});
