import { describe, it, expect, beforeEach } from "vitest";
import {
  DEFAULT_WORKSPACE_PREFERENCES,
  LAYOUT_PRESETS,
  WORKSPACE_PREFERENCES_KEY,
  loadWorkspacePreferences,
  saveWorkspacePreferences,
  clamp,
} from "../workspacePreferences";

describe("workspacePreferences utility", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("returns default preferences when localStorage is empty", () => {
    const prefs = loadWorkspacePreferences();
    expect(prefs).toEqual(DEFAULT_WORKSPACE_PREFERENCES);
    expect(prefs.sidebarWidth).toBe(280);
    expect(prefs.isSidebarCollapsed).toBe(false);
    expect(prefs.dockPosition).toBe("bottom");
    expect(prefs.dockHeight).toBe(300);
    expect(prefs.activePreset).toBe("split_workspace");
    expect(prefs.smartAssistanceEnabled).toBe(true);
  });

  it("saves and loads preferences correctly from localStorage", () => {
    const customPrefs = {
      ...DEFAULT_WORKSPACE_PREFERENCES,
      sidebarWidth: 340,
      isSidebarCollapsed: true,
      dockPosition: "right" as const,
      dockWidth: 450,
      activePreset: "custom" as const,
      smartAssistanceEnabled: false,
    };

    saveWorkspacePreferences(customPrefs);
    const loaded = loadWorkspacePreferences();
    expect(loaded).toEqual(customPrefs);
  });

  it("clamps out-of-range numerical dimensions on load", () => {
    localStorage.setItem(
      WORKSPACE_PREFERENCES_KEY,
      JSON.stringify({
        sidebarWidth: 9999, // exceeds max 420
        dockHeight: 50,     // below min 160
        dockWidth: 100,     // below min 280
      }),
    );

    const loaded = loadWorkspacePreferences();
    expect(loaded.sidebarWidth).toBe(420);
    expect(loaded.dockHeight).toBe(160);
    expect(loaded.dockWidth).toBe(280);
  });

  it("falls back gracefully on malformed JSON in localStorage", () => {
    localStorage.setItem(WORKSPACE_PREFERENCES_KEY, "invalid-json{{");
    const loaded = loadWorkspacePreferences();
    expect(loaded).toEqual(DEFAULT_WORKSPACE_PREFERENCES);
  });

  it("applies Design Focus preset correctly", () => {
    const preset = LAYOUT_PRESETS.design_focus;
    const result = preset.apply(DEFAULT_WORKSPACE_PREFERENCES);

    expect(result.isSidebarCollapsed).toBe(true);
    expect(result.isDockCollapsed).toBe(true);
    expect(result.isDockMaximized).toBe(false);
    expect(result.activePreset).toBe("design_focus");
  });

  it("applies Component Focus preset correctly", () => {
    const preset = LAYOUT_PRESETS.component_focus;
    const result = preset.apply(DEFAULT_WORKSPACE_PREFERENCES);

    expect(result.isSidebarCollapsed).toBe(false);
    expect(result.sidebarWidth).toBeGreaterThanOrEqual(320);
    expect(result.isDockCollapsed).toBe(true);
    expect(result.activePreset).toBe("component_focus");
  });

  it("applies Simulation Focus preset correctly", () => {
    const preset = LAYOUT_PRESETS.simulation_focus;
    const result = preset.apply(DEFAULT_WORKSPACE_PREFERENCES);

    expect(result.isSidebarCollapsed).toBe(true);
    expect(result.isDockCollapsed).toBe(false);
    expect(result.dockHeight).toBeGreaterThanOrEqual(420);
    expect(result.activePreset).toBe("simulation_focus");
  });

  it("applies Split Workspace preset correctly", () => {
    const preset = LAYOUT_PRESETS.split_workspace;
    const modified = {
      ...DEFAULT_WORKSPACE_PREFERENCES,
      isSidebarCollapsed: true,
      dockPosition: "right" as const,
      isDockCollapsed: true,
    };
    const result = preset.apply(modified);

    expect(result.isSidebarCollapsed).toBe(false);
    expect(result.sidebarWidth).toBe(280);
    expect(result.dockPosition).toBe("bottom");
    expect(result.isDockCollapsed).toBe(false);
    expect(result.activePreset).toBe("split_workspace");
  });

  it("clamps values accurately", () => {
    expect(clamp(10, 20, 30)).toBe(20);
    expect(clamp(50, 20, 30)).toBe(30);
    expect(clamp(25, 20, 30)).toBe(25);
  });
});
