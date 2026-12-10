import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import App from "../../../App";

describe("Sidebar Collapse and Refinement (Phase 3)", () => {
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

  it("renders sidebar initially expanded with PanelSplitter and accessible collapse button", () => {
    render(<App />);

    const sidebar = document.getElementById("workspace-sidebar");
    expect(sidebar).not.toBeNull();
    expect(sidebar?.style.display).toBe("flex");

    // PanelSplitter should be present when expanded
    const splitter = document.getElementById("sidebar-splitter");
    expect(splitter).not.toBeNull();

    // Collapse button should be present in ComponentLibrary header
    const collapseBtn = screen.getByTestId("collapse-sidebar-button");
    expect(collapseBtn).not.toBeNull();
    expect(collapseBtn.getAttribute("aria-label")).toBe("Collapse Sidebar");
  });

  it("collapses sidebar when clicking the collapse button in ComponentLibrary", () => {
    render(<App />);

    const collapseBtn = screen.getByTestId("collapse-sidebar-button");
    fireEvent.click(collapseBtn);

    // Sidebar should be collapsed (display: none)
    const sidebar = document.getElementById("workspace-sidebar");
    expect(sidebar?.style.display).toBe("none");

    // PanelSplitter should be unmounted/hidden when collapsed to prevent ghost hit targets
    const splitter = document.getElementById("sidebar-splitter");
    expect(splitter).toBeNull();

    // Toolbar sidebar toggle should now show "Expand Sidebar"
    const toolbarToggle = screen.getByTestId("toolbar-toggle-sidebar");
    expect(toolbarToggle.getAttribute("aria-label")).toBe("Expand Sidebar");
    expect(toolbarToggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("re-expands sidebar when clicking the toolbar toggle button", () => {
    render(<App />);

    // Collapse first
    const collapseBtn = screen.getByTestId("collapse-sidebar-button");
    fireEvent.click(collapseBtn);

    const toolbarToggle = screen.getByTestId("toolbar-toggle-sidebar");
    fireEvent.click(toolbarToggle);

    // Sidebar should be restored to display: flex
    const sidebar = document.getElementById("workspace-sidebar");
    expect(sidebar?.style.display).toBe("flex");

    // Splitter restored
    expect(document.getElementById("sidebar-splitter")).not.toBeNull();
  });

  it("preserves centered component browser modal shortcuts ('P' and '/') independently of sidebar state", () => {
    render(<App />);

    // Collapse sidebar
    const collapseBtn = screen.getByTestId("collapse-sidebar-button");
    fireEvent.click(collapseBtn);

    // Press 'P' -> ComponentBrowserModal should open
    fireEvent.keyDown(window, { key: "p" });
    expect(screen.getByTestId("component-browser-modal")).not.toBeNull();

    // Press Escape -> Modal closes
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("component-browser-modal")).toBeNull();
  });

  it("preserves saved desktop preferences in localStorage during narrow viewport presentation and restores them when wide", () => {
    // 1. Load a desktop preference with the sidebar expanded
    const desktopPrefs = {
      sidebarWidth: 320,
      isSidebarCollapsed: false,
      dockPosition: "bottom",
      dockHeight: 300,
      dockWidth: 380,
      isDockCollapsed: false,
      isDockMaximized: false,
      activePreset: "split_workspace",
      smartAssistanceEnabled: true,
    };
    localStorage.setItem("cb_workspace_preferences_v1", JSON.stringify(desktopPrefs));
    window.innerWidth = 1280;

    render(<App />);

    // Initially expanded
    const sidebar = document.getElementById("workspace-sidebar");
    expect(sidebar).not.toBeNull();
    expect(sidebar?.style.display).toBe("flex");

    // 2. Simulate a viewport narrower than 1024px
    window.innerWidth = 800;
    fireEvent(window, new Event("resize"));

    // 3. Verify the effective presentation collapses the sidebar
    expect(sidebar?.style.display).toBe("none");

    // 4. Verify the saved desktop preference remains unchanged in localStorage
    const savedAfterNarrow = JSON.parse(
      localStorage.getItem("cb_workspace_preferences_v1") || "{}"
    );
    expect(savedAfterNarrow.isSidebarCollapsed).toBe(false);
    expect(savedAfterNarrow.sidebarWidth).toBe(320);

    // 5. Simulate returning to a viewport wider than 1024px
    window.innerWidth = 1440;
    fireEvent(window, new Event("resize"));

    // 6. Verify the saved expanded sidebar preference is restored
    expect(sidebar?.style.display).toBe("flex");
  });
});
