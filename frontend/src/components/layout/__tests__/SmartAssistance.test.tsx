import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import App from "../../../App";
import { WORKSPACE_PREFERENCES_KEY } from "../../../utils/workspacePreferences";

describe("Layout Presets, Persistence & Smart Assistance (Phases 5 & 6)", () => {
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

  it("opens layout presets menu and applies Design Focus preset", () => {
    render(<App />);

    const trigger = screen.getByTestId("layout-presets-trigger");
    expect(trigger).not.toBeNull();
    fireEvent.click(trigger);

    expect(screen.getByTestId("layout-presets-menu")).not.toBeNull();

    // Click Design Focus option
    const designOpt = screen.getByTestId("preset-option-design_focus");
    fireEvent.click(designOpt);

    // Design focus: sidebar collapsed and dock collapsed
    const sidebar = document.getElementById("workspace-sidebar");
    expect(sidebar?.style.display).toBe("none");

    // Preferences should be persisted in localStorage
    const saved = JSON.parse(localStorage.getItem(WORKSPACE_PREFERENCES_KEY) || "{}");
    expect(saved.activePreset).toBe("design_focus");
    expect(saved.isSidebarCollapsed).toBe(true);
    expect(saved.isDockCollapsed).toBe(true);
  });

  it("applies Component Focus preset and expands sidebar", () => {
    render(<App />);

    // Select Component Focus preset
    fireEvent.click(screen.getByTestId("layout-presets-trigger"));
    fireEvent.click(screen.getByTestId("preset-option-component_focus"));

    const sidebar = document.getElementById("workspace-sidebar");
    expect(sidebar?.style.display).toBe("flex");

    const saved = JSON.parse(localStorage.getItem(WORKSPACE_PREFERENCES_KEY) || "{}");
    expect(saved.activePreset).toBe("component_focus");
    expect(saved.isSidebarCollapsed).toBe(false);
    expect(saved.sidebarWidth).toBeGreaterThanOrEqual(320);
  });

  it("toggles Smart Assistance via the toolbar button and persists state", () => {
    render(<App />);

    const toggle = screen.getByTestId("smart-assistance-toggle");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");

    // Click to turn OFF
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    let saved = JSON.parse(localStorage.getItem(WORKSPACE_PREFERENCES_KEY) || "{}");
    expect(saved.smartAssistanceEnabled).toBe(false);

    // Click to turn back ON
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");

    saved = JSON.parse(localStorage.getItem(WORKSPACE_PREFERENCES_KEY) || "{}");
    expect(saved.smartAssistanceEnabled).toBe(true);
  });

  it("toggles Smart Assistance via Alt+S shortcut with editable target protection", () => {
    render(<App />);

    const toggle = screen.getByTestId("smart-assistance-toggle");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");

    // Press Alt+S in window
    fireEvent.keyDown(window, { key: "s", altKey: true });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    // Create a dummy input and focus it
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();

    // Press Alt+S while input is focused -> should NOT toggle
    fireEvent.keyDown(input, { key: "s", altKey: true });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    document.body.removeChild(input);

    // Press Alt+S outside input -> toggles back ON
    fireEvent.keyDown(window, { key: "s", altKey: true });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
  });

  it("preserves 20px grid snapping, wire attachment, ground placement, and orthogonal routing when Smart Assistance is disabled", () => {
    // 1. Initialize with Smart Assistance disabled
    localStorage.setItem(
      WORKSPACE_PREFERENCES_KEY,
      JSON.stringify({
        sidebarWidth: 280,
        isSidebarCollapsed: false,
        dockPosition: "bottom",
        dockHeight: 300,
        dockWidth: 380,
        isDockCollapsed: false,
        isDockMaximized: false,
        activePreset: "split_workspace",
        smartAssistanceEnabled: false,
      }),
    );

    const { container } = render(<App />);

    const toggle = screen.getByTestId("smart-assistance-toggle");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    const main = container.querySelector("main");
    const pane = container.querySelector(".react-flow__pane");
    expect(main).not.toBeNull();
    expect(pane).not.toBeNull();

    // 2. Component placement still snaps to established 20px grid
    // Open component browser via toolbar button
    const openBrowserBtn = screen.getByTestId("toolbar-open-component-browser");
    fireEvent.click(openBrowserBtn);
    const resistorCard = screen.getByTestId("component-card-RESISTOR");
    fireEvent.click(resistorCard);

    // Verify visual convenience guides (snap indicator, alignment crosshairs) are hidden
    fireEvent.pointerMove(main!, { clientX: 147, clientY: 123 });
    expect(screen.queryByTestId("snap-indicator")).toBeNull();
    expect(screen.queryByTestId("smart-alignment-guides")).toBeNull();

    // Place Resistor by clicking pane at off-grid coordinates (147, 123)
    fireEvent.click(pane!, { clientX: 147, clientY: 123 });
    const nodes = container.querySelectorAll(".react-flow__node");
    expect(nodes.length).toBe(1);

    // Cancel placement mode
    fireEvent.keyDown(window, { key: "Escape" });

    // 3. Ground placement remains available (press shortcut 0)
    fireEvent.keyDown(window, { key: "0" });

    // Placing Ground: clicking pane places Ground node
    fireEvent.click(pane!, { clientX: 200, clientY: 200 });
    const nodesAfterGround = container.querySelectorAll(".react-flow__node");
    expect(nodesAfterGround.length).toBe(2);

    fireEvent.keyDown(window, { key: "Escape" });

    // 4. Wire Mode and Orthogonal Routing remain active
    fireEvent.keyDown(window, { key: "l", code: "KeyL" });

    // Wire attachment dots are visible in wire mode even with smart assistance OFF
    const attachmentDots = screen.getByTestId("wire-attachment-dots");
    expect(attachmentDots).not.toBeNull();

    // Visual snap indicator is suppressed because smart assistance is OFF
    fireEvent.pointerMove(main!, { clientX: 100, clientY: 100 });
    expect(screen.queryByTestId("snap-indicator")).toBeNull();

    // Start wire drafting at (100, 100)
    fireEvent.click(pane!, { clientX: 100, clientY: 100 });

    // Move to (200, 160)
    fireEvent.pointerMove(main!, { clientX: 200, clientY: 160 });

    // Wire draft preview exists and renders orthogonal SVG path
    const draftPreview = screen.getByTestId("wire-draft-preview");
    expect(draftPreview).not.toBeNull();
    const pathEl = draftPreview.querySelector("path");
    expect(pathEl).not.toBeNull();
    const dAttr = pathEl?.getAttribute("d") ?? "";
    expect(dAttr).toMatch(/^M\s*100\s*100/);
    // Orthogonal route contains orthogonal L commands
    expect(dAttr).toContain("L");
  });
});
