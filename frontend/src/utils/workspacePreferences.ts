export type DockPosition = "bottom" | "right";

export type LayoutPresetId =
  | "design_focus"
  | "component_focus"
  | "simulation_focus"
  | "split_workspace";

export interface WorkspacePreferences {
  sidebarWidth: number;
  isSidebarCollapsed: boolean;
  inspectorWidth: number;
  isInspectorCollapsed: boolean;
  dockPosition: DockPosition;
  dockHeight: number;
  dockWidth: number;
  isDockCollapsed: boolean;
  isDockMaximized: boolean;
  activePreset: LayoutPresetId | "custom";
  smartAssistanceEnabled: boolean;
}

export const WORKSPACE_PREFERENCES_KEY = "cb_workspace_preferences_v1";

export const SIDEBAR_MIN_WIDTH = 240;
export const SIDEBAR_MAX_WIDTH = 420;
export const SIDEBAR_DEFAULT_WIDTH = 280;

export const INSPECTOR_MIN_WIDTH = 240;
export const INSPECTOR_MAX_WIDTH = 420;
export const INSPECTOR_DEFAULT_WIDTH = 280;

export const DOCK_MIN_HEIGHT = 160;
export const DOCK_MAX_HEIGHT = 600;
export const DOCK_DEFAULT_HEIGHT = 300;

export const DOCK_MIN_WIDTH = 280;
export const DOCK_MAX_WIDTH = 600;
export const DOCK_DEFAULT_WIDTH = 380;

export const DOCK_HEADER_HEIGHT = 38;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export const DEFAULT_WORKSPACE_PREFERENCES: WorkspacePreferences = {
  sidebarWidth: SIDEBAR_DEFAULT_WIDTH,
  isSidebarCollapsed: false,
  inspectorWidth: INSPECTOR_DEFAULT_WIDTH,
  isInspectorCollapsed: false,
  dockPosition: "bottom",
  dockHeight: DOCK_DEFAULT_HEIGHT,
  dockWidth: DOCK_DEFAULT_WIDTH,
  isDockCollapsed: false,
  isDockMaximized: false,
  activePreset: "split_workspace",
  smartAssistanceEnabled: true,
};

export interface LayoutPresetDefinition {
  id: LayoutPresetId;
  label: string;
  description: string;
  apply: (current: WorkspacePreferences) => WorkspacePreferences;
}

export const LAYOUT_PRESETS: Record<LayoutPresetId, LayoutPresetDefinition> = {
  design_focus: {
    id: "design_focus",
    label: "Design Focus",
    description: "Maximized canvas with collapsed sidebar and results dock",
    apply: (current) => ({
      ...current,
      isSidebarCollapsed: true,
      isDockCollapsed: true,
      isDockMaximized: false,
      activePreset: "design_focus",
    }),
  },
  component_focus: {
    id: "component_focus",
    label: "Component Focus",
    description: "Expanded component library with collapsed results dock",
    apply: (current) => ({
      ...current,
      isSidebarCollapsed: false,
      sidebarWidth: clamp(Math.max(current.sidebarWidth, 320), SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH),
      isDockCollapsed: true,
      isDockMaximized: false,
      activePreset: "component_focus",
    }),
  },
  simulation_focus: {
    id: "simulation_focus",
    label: "Simulation Focus",
    description: "Expanded results dock with collapsed sidebar for analysis",
    apply: (current) => ({
      ...current,
      isSidebarCollapsed: true,
      isDockCollapsed: false,
      dockHeight:
        current.dockPosition === "bottom"
          ? clamp(Math.max(current.dockHeight, 420), DOCK_MIN_HEIGHT, DOCK_MAX_HEIGHT)
          : current.dockHeight,
      dockWidth:
        current.dockPosition === "right"
          ? clamp(Math.max(current.dockWidth, 450), DOCK_MIN_WIDTH, DOCK_MAX_WIDTH)
          : current.dockWidth,
      isDockMaximized: false,
      activePreset: "simulation_focus",
    }),
  },
  split_workspace: {
    id: "split_workspace",
    label: "Split Workspace",
    description: "Balanced layout with docked sidebar and standard results dock",
    apply: (current) => ({
      ...current,
      isSidebarCollapsed: false,
      sidebarWidth: SIDEBAR_DEFAULT_WIDTH,
      isDockCollapsed: false,
      dockPosition: "bottom",
      dockHeight: DOCK_DEFAULT_HEIGHT,
      isDockMaximized: false,
      activePreset: "split_workspace",
    }),
  },
};

export function loadWorkspacePreferences(): WorkspacePreferences {
  try {
    const raw = localStorage.getItem(WORKSPACE_PREFERENCES_KEY);
    if (!raw) {
      return { ...DEFAULT_WORKSPACE_PREFERENCES };
    }
    const parsed = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return { ...DEFAULT_WORKSPACE_PREFERENCES };
    }

    const sidebarWidth =
      typeof parsed.sidebarWidth === "number"
        ? clamp(parsed.sidebarWidth, SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH)
        : SIDEBAR_DEFAULT_WIDTH;

    const isSidebarCollapsed =
      typeof parsed.isSidebarCollapsed === "boolean"
        ? parsed.isSidebarCollapsed
        : DEFAULT_WORKSPACE_PREFERENCES.isSidebarCollapsed;

    const inspectorWidth =
      typeof parsed.inspectorWidth === "number"
        ? clamp(parsed.inspectorWidth, INSPECTOR_MIN_WIDTH, INSPECTOR_MAX_WIDTH)
        : INSPECTOR_DEFAULT_WIDTH;

    const isInspectorCollapsed =
      typeof parsed.isInspectorCollapsed === "boolean"
        ? parsed.isInspectorCollapsed
        : DEFAULT_WORKSPACE_PREFERENCES.isInspectorCollapsed;

    const dockPosition: DockPosition =
      parsed.dockPosition === "right" ? "right" : "bottom";

    const dockHeight =
      typeof parsed.dockHeight === "number"
        ? clamp(parsed.dockHeight, DOCK_MIN_HEIGHT, DOCK_MAX_HEIGHT)
        : DOCK_DEFAULT_HEIGHT;

    const dockWidth =
      typeof parsed.dockWidth === "number"
        ? clamp(parsed.dockWidth, DOCK_MIN_WIDTH, DOCK_MAX_WIDTH)
        : DOCK_DEFAULT_WIDTH;

    const isDockCollapsed =
      typeof parsed.isDockCollapsed === "boolean"
        ? parsed.isDockCollapsed
        : DEFAULT_WORKSPACE_PREFERENCES.isDockCollapsed;

    const isDockMaximized =
      typeof parsed.isDockMaximized === "boolean"
        ? parsed.isDockMaximized
        : DEFAULT_WORKSPACE_PREFERENCES.isDockMaximized;

    const validPresets: (LayoutPresetId | "custom")[] = [
      "design_focus",
      "component_focus",
      "simulation_focus",
      "split_workspace",
      "custom",
    ];
    const activePreset = validPresets.includes(parsed.activePreset)
      ? parsed.activePreset
      : "split_workspace";

    const smartAssistanceEnabled =
      typeof parsed.smartAssistanceEnabled === "boolean"
        ? parsed.smartAssistanceEnabled
        : DEFAULT_WORKSPACE_PREFERENCES.smartAssistanceEnabled;

    return {
      sidebarWidth,
      isSidebarCollapsed,
      inspectorWidth,
      isInspectorCollapsed,
      dockPosition,
      dockHeight,
      dockWidth,
      isDockCollapsed,
      isDockMaximized,
      activePreset,
      smartAssistanceEnabled,
    };
  } catch {
    return { ...DEFAULT_WORKSPACE_PREFERENCES };
  }
}

export function saveWorkspacePreferences(preferences: WorkspacePreferences): void {
  try {
    localStorage.setItem(WORKSPACE_PREFERENCES_KEY, JSON.stringify(preferences));
  } catch {
    // Non-fatal if localStorage is restricted
  }
}
