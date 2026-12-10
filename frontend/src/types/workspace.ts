export type ThemeMode = "dark" | "light";

export type AnalysisMode = "Auto" | "DC" | "AC" | "Transient";

export type ComponentCategory = "Basic Components" | "Sources" | "Connections";

export type ComponentType =
  | "RESISTOR"
  | "INDUCTOR"
  | "CAPACITOR"
  | "DC_VOLTAGE_SOURCE"
  | "AC_VOLTAGE_SOURCE"
  | "DC_CURRENT_SOURCE"
  | "AC_CURRENT_SOURCE"
  | "GROUND";

export interface ComponentParameters {
  value: number;
  unit: string;
  secondaryValue?: number; // e.g. frequency in Hz
  secondaryUnit?: string;
  phase?: number;          // e.g. phase in degrees
}

export interface ComponentCatalogItem {
  id: ComponentType;
  type: ComponentType;
  name: string;
  prefix: string;
  category: ComponentCategory;
  defaultValueDisplay: string;
  unit: string;
  description: string;
  terminalCount: number;
  keywords: string[];
  defaultParams?: ComponentParameters;
}
