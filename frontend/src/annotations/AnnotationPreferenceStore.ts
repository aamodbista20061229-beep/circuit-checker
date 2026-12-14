/**
 * Storage abstraction for contextual measurement annotation preferences.
 *
 * Annotations and custom node names are pure UI presentation preferences and
 * must NEVER enter the CircuitDocument electrical state, simulation payloads,
 * simulation fingerprints, or undo/redo history.
 */

export interface ComponentAnnotationPreferences {
  voltage?: boolean;
  current?: boolean;
  power?: boolean;
}

export interface WireAnnotationPreferences {
  current?: boolean;
  voltage?: boolean;
  nodeName?: boolean;
}

export interface JunctionAnnotationPreferences {
  voltage?: boolean;
  nodeName?: boolean;
}

export interface CustomNodeNameRecord {
  anchor: string;
  memberTerminals: string[]; // Sorted list of "componentId:terminalId"
  name: string;
}

export interface AnnotationPreferences {
  version: number;
  globalVisible: boolean;
  components: Record<string, ComponentAnnotationPreferences>;
  wires: Record<string, WireAnnotationPreferences>;
  junctions: Record<string, JunctionAnnotationPreferences>;
  nodeNames: Record<string, CustomNodeNameRecord>;
}

export const PREFERENCE_SCHEMA_VERSION = 1;

export function createDefaultPreferences(): AnnotationPreferences {
  return {
    version: PREFERENCE_SCHEMA_VERSION,
    globalVisible: true,
    components: {},
    wires: {},
    junctions: {},
    nodeNames: {},
  };
}

export interface AnnotationPreferenceStore {
  load(circuitId: string): AnnotationPreferences | null;
  save(circuitId: string, preferences: AnnotationPreferences): void;
  clear(circuitId: string): void;
}

const STORAGE_KEY_PREFIX = "cb_annotation_prefs_";

export class LocalStorageAnnotationPreferenceStore implements AnnotationPreferenceStore {
  private memoryFallback = new Map<string, AnnotationPreferences>();

  load(circuitId: string): AnnotationPreferences | null {
    if (!circuitId) return null;

    try {
      if (typeof window !== "undefined" && window.localStorage) {
        const raw = window.localStorage.getItem(`${STORAGE_KEY_PREFIX}${circuitId}`);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (
            parsed &&
            typeof parsed === "object" &&
            typeof parsed.version === "number" &&
            typeof parsed.globalVisible === "boolean" &&
            typeof parsed.components === "object" &&
            typeof parsed.wires === "object" &&
            typeof parsed.junctions === "object" &&
            typeof parsed.nodeNames === "object"
          ) {
            return parsed as AnnotationPreferences;
          }
        }
      }
    } catch {
      // Fall through to memory fallback
    }

    return this.memoryFallback.get(circuitId) ?? null;
  }

  save(circuitId: string, preferences: AnnotationPreferences): void {
    if (!circuitId) return;

    this.memoryFallback.set(circuitId, preferences);

    try {
      if (typeof window !== "undefined" && window.localStorage) {
        window.localStorage.setItem(
          `${STORAGE_KEY_PREFIX}${circuitId}`,
          JSON.stringify(preferences),
        );
      }
    } catch {
      // Ignore quota errors or storage restrictions
    }
  }

  clear(circuitId: string): void {
    if (!circuitId) return;

    this.memoryFallback.delete(circuitId);

    try {
      if (typeof window !== "undefined" && window.localStorage) {
        window.localStorage.removeItem(`${STORAGE_KEY_PREFIX}${circuitId}`);
      }
    } catch {
      // Ignore
    }
  }
}
