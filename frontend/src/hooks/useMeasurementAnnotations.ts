import { useCallback, useEffect, useMemo, useState } from "react";
import type { CircuitDocument } from "../types/circuit";
import type { MeasurementSnapshot } from "../types/measurements";
import { isMeasurementSnapshotCurrent } from "../utils/measurementContract";
import {
  LocalStorageAnnotationPreferenceStore,
  createDefaultPreferences,
  type AnnotationPreferenceStore,
  type AnnotationPreferences,
  type CustomNodeNameRecord,
} from "../annotations/AnnotationPreferenceStore";

const defaultStore = new LocalStorageAnnotationPreferenceStore();

export interface UseMeasurementAnnotationsOptions {
  circuit: CircuitDocument;
  snapshot: MeasurementSnapshot | null;
  store?: AnnotationPreferenceStore;
}

export function useMeasurementAnnotations({
  circuit,
  snapshot,
  store = defaultStore,
}: UseMeasurementAnnotationsOptions) {
  const [preferences, setPreferences] = useState<AnnotationPreferences>(() => {
    return store.load(circuit.circuit_id) ?? createDefaultPreferences();
  });

  // Reload preferences whenever circuit_id changes
  useEffect(() => {
    const loaded = store.load(circuit.circuit_id);
    setPreferences(loaded ?? createDefaultPreferences());
  }, [circuit.circuit_id, store]);

  // Save preferences whenever they change
  const updatePreferences = useCallback(
    (updater: (prev: AnnotationPreferences) => AnnotationPreferences) => {
      setPreferences((prev) => {
        const next = updater(prev);
        store.save(circuit.circuit_id, next);
        return next;
      });
    },
    [circuit.circuit_id, store],
  );

  const isCurrent = useMemo(() => {
    return snapshot ? isMeasurementSnapshotCurrent(snapshot, circuit) : false;
  }, [snapshot, circuit]);

  // Derived resolved custom node names matching anchor + memberTerminals
  const resolvedNodeNamesByAnchor = useMemo(() => {
    const map = new Map<string, string>();
    if (!snapshot) return map;

    for (const node of Object.values(snapshot.connectivity.nodes)) {
      const stored = preferences.nodeNames[node.anchor];
      if (!stored) continue;

      const currentTerminals = node.terminals
        .map((t) => `${t.component_id}:${t.terminal_id}`)
        .sort();

      const storedTerminals = [...stored.memberTerminals].sort();

      // Exact set match
      if (
        currentTerminals.length === storedTerminals.length &&
        currentTerminals.every((t, i) => t === storedTerminals[i])
      ) {
        map.set(node.anchor, stored.name);
      }
    }

    return map;
  }, [snapshot, preferences.nodeNames]);

  // Map from electrical node ID to custom or default display name
  const nodeNamesById = useMemo(() => {
    const map = new Map<string, string>();
    if (!snapshot) return map;

    for (const node of Object.values(snapshot.connectivity.nodes)) {
      const customName = resolvedNodeNamesByAnchor.get(node.anchor);
      if (customName) {
        map.set(node.id, customName);
      } else if (node.is_ground) {
        map.set(node.id, "0 (GND)");
      } else {
        map.set(node.id, node.id);
      }
    }

    return map;
  }, [snapshot, resolvedNodeNamesByAnchor]);

  // Actions
  const setGlobalVisible = useCallback(
    (visible: boolean) => {
      updatePreferences((prev) => ({
        ...prev,
        globalVisible: visible,
      }));
    },
    [updatePreferences],
  );

  const toggleComponentAnnotation = useCallback(
    (componentId: string, type: "voltage" | "current" | "power") => {
      updatePreferences((prev) => {
        const comp = prev.components[componentId] ?? {};
        return {
          ...prev,
          components: {
            ...prev.components,
            [componentId]: {
              ...comp,
              [type]: !comp[type],
            },
          },
        };
      });
    },
    [updatePreferences],
  );

  const showAllComponentAnnotations = useCallback(
    (componentId: string) => {
      updatePreferences((prev) => ({
        ...prev,
        globalVisible: true,
        components: {
          ...prev.components,
          [componentId]: { voltage: true, current: true, power: true },
        },
      }));
    },
    [updatePreferences],
  );

  const hideAllComponentAnnotations = useCallback(
    (componentId: string) => {
      updatePreferences((prev) => ({
        ...prev,
        components: {
          ...prev.components,
          [componentId]: { voltage: false, current: false, power: false },
        },
      }));
    },
    [updatePreferences],
  );

  const toggleWireAnnotation = useCallback(
    (wireId: string, type: "current" | "voltage" | "nodeName") => {
      updatePreferences((prev) => {
        const wire = prev.wires[wireId] ?? {};
        return {
          ...prev,
          wires: {
            ...prev.wires,
            [wireId]: {
              ...wire,
              [type]: !wire[type],
            },
          },
        };
      });
    },
    [updatePreferences],
  );

  const showAllWireAnnotations = useCallback(
    (wireId: string) => {
      updatePreferences((prev) => ({
        ...prev,
        globalVisible: true,
        wires: {
          ...prev.wires,
          [wireId]: { current: true, voltage: true, nodeName: true },
        },
      }));
    },
    [updatePreferences],
  );

  const hideAllWireAnnotations = useCallback(
    (wireId: string) => {
      updatePreferences((prev) => ({
        ...prev,
        wires: {
          ...prev.wires,
          [wireId]: { current: false, voltage: false, nodeName: false },
        },
      }));
    },
    [updatePreferences],
  );

  const toggleJunctionAnnotation = useCallback(
    (junctionId: string, type: "voltage" | "nodeName") => {
      updatePreferences((prev) => {
        const junc = prev.junctions[junctionId] ?? {};
        return {
          ...prev,
          junctions: {
            ...prev.junctions,
            [junctionId]: {
              ...junc,
              [type]: !junc[type],
            },
          },
        };
      });
    },
    [updatePreferences],
  );

  const showAllJunctionAnnotations = useCallback(
    (junctionId: string) => {
      updatePreferences((prev) => ({
        ...prev,
        globalVisible: true,
        junctions: {
          ...prev.junctions,
          [junctionId]: { voltage: true, nodeName: true },
        },
      }));
    },
    [updatePreferences],
  );

  const hideAllJunctionAnnotations = useCallback(
    (junctionId: string) => {
      updatePreferences((prev) => ({
        ...prev,
        junctions: {
          ...prev.junctions,
          [junctionId]: { voltage: false, nodeName: false },
        },
      }));
    },
    [updatePreferences],
  );

  const renameNode = useCallback(
    (anchor: string, memberTerminals: string[], newName: string) => {
      const trimmed = newName.trim();
      updatePreferences((prev) => {
        const nextNames = { ...prev.nodeNames };
        if (!trimmed) {
          delete nextNames[anchor];
        } else {
          nextNames[anchor] = {
            anchor,
            memberTerminals: [...memberTerminals].sort(),
            name: trimmed,
          } satisfies CustomNodeNameRecord;
        }
        return {
          ...prev,
          nodeNames: nextNames,
        };
      });
    },
    [updatePreferences],
  );

  return {
    preferences,
    globalVisible: preferences.globalVisible,
    isCurrent,
    resolvedNodeNamesByAnchor,
    nodeNamesById,
    setGlobalVisible,
    toggleComponentAnnotation,
    showAllComponentAnnotations,
    hideAllComponentAnnotations,
    toggleWireAnnotation,
    showAllWireAnnotations,
    hideAllWireAnnotations,
    toggleJunctionAnnotation,
    showAllJunctionAnnotations,
    hideAllJunctionAnnotations,
    renameNode,
  };
}
