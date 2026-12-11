/**
 * Authoritative frontend CircuitDocument types matching backend/app/schemas/components.py & circuit.py.
 */

export type BackendComponentType =
  | "resistor"
  | "capacitor"
  | "inductor"
  | "dc_voltage_source"
  | "ac_voltage_source"
  | "dc_current_source"
  | "ac_current_source"
  | "switch"
  | "ground";

export type BackendAnalysisMode = "dc" | "ac" | "transient";

export interface Terminal {
  id: string;
  name: string;
  order: number;
}

export interface Position {
  x: number;
  y: number;
}

export interface VisualMetadata {
  position: Position;
  rotation: number;
  label_visible: boolean;
}

export interface ResistorParams {
  resistance: number;
}

export interface CapacitorParams {
  capacitance: number;
  initial_voltage: number;
}

export interface InductorParams {
  inductance: number;
  initial_current: number;
}

export interface DCVoltageSourceParams {
  voltage: number;
}

export interface DCCurrentSourceParams {
  current: number;
}

export interface ACVoltageSourceParams {
  amplitude: number;
  frequency: number;
  phase_deg: number;
  dc_offset: number;
}

export interface ACCurrentSourceParams {
  amplitude: number;
  frequency: number;
  phase_deg: number;
  dc_offset: number;
}

export interface SwitchEvent {
  time_s: number;
  target_state: "open" | "closed";
}

export interface SwitchParams {
  initial_state: "open" | "closed";
  events: SwitchEvent[];
}

export type GroundParams = Record<string, never>;

interface ComponentBase {
  id: string;
  designator: string;
  terminals: Terminal[];
  visual: VisualMetadata | null;
}

export interface ResistorComponent extends ComponentBase {
  type: "resistor";
  parameters: ResistorParams;
}

export interface CapacitorComponent extends ComponentBase {
  type: "capacitor";
  parameters: CapacitorParams;
}

export interface InductorComponent extends ComponentBase {
  type: "inductor";
  parameters: InductorParams;
}

export interface DCVoltageSourceComponent extends ComponentBase {
  type: "dc_voltage_source";
  parameters: DCVoltageSourceParams;
}

export interface ACVoltageSourceComponent extends ComponentBase {
  type: "ac_voltage_source";
  parameters: ACVoltageSourceParams;
}

export interface DCCurrentSourceComponent extends ComponentBase {
  type: "dc_current_source";
  parameters: DCCurrentSourceParams;
}

export interface ACCurrentSourceComponent extends ComponentBase {
  type: "ac_current_source";
  parameters: ACCurrentSourceParams;
}

export interface SwitchComponent extends ComponentBase {
  type: "switch";
  parameters: SwitchParams;
}

export interface GroundComponent extends ComponentBase {
  type: "ground";
  parameters: GroundParams;
}

export type CircuitComponent =
  | ResistorComponent
  | CapacitorComponent
  | InductorComponent
  | DCVoltageSourceComponent
  | ACVoltageSourceComponent
  | DCCurrentSourceComponent
  | ACCurrentSourceComponent
  | SwitchComponent
  | GroundComponent;

export interface TerminalEndpointRef {
  kind: "terminal";
  component_id: string;
  terminal_id: string;
}

export interface JunctionEndpointRef {
  kind: "junction";
  junction_id: string;
}

export type EndpointRef = TerminalEndpointRef | JunctionEndpointRef;

export interface WireConnection {
  id: string;
  source: EndpointRef;
  target: EndpointRef;
  waypoints: Position[];
}

export interface Junction {
  id: string;
  position: Position | null;
}

export interface AnalysisConfig {
  mode: BackendAnalysisMode;
  ac_frequency_hz: number | null;
  t_stop_s: number | null;
  t_step_s: number | null;
}

export interface CircuitMetadata {
  name: string;
  description?: string | null;
}

export interface CircuitDocument {
  schema_version: "1.0";
  circuit_id: string;
  metadata: CircuitMetadata;
  components: CircuitComponent[];
  connections: WireConnection[];
  junctions: Junction[];
  analysis: AnalysisConfig;
}
