import { useCallback, useState } from "react";
import type {
  BackendAnalysisMode,
  CircuitDocument,
  EndpointRef,
  Junction,
  Position,
  WireConnection,
} from "../types/circuit";
import type { ComponentParameters, ComponentType } from "../types/workspace";
import {
  applyDisplayParamsToComponent,
  createDefaultComponent,
  createEmptyCircuitDocument,
  splitWireAtJunction,
} from "../utils/circuitAdapter";

export const MAX_HISTORY = 50;

interface EditorHistory {
  past: CircuitDocument[];
  present: CircuitDocument;
  future: CircuitDocument[];
}

function pushHistory(state: EditorHistory, next: CircuitDocument): EditorHistory {
  const nextPast = [...state.past, state.present];
  if (nextPast.length > MAX_HISTORY) {
    nextPast.shift();
  }
  return {
    past: nextPast,
    present: next,
    future: [],
  };
}

export function useCircuitEditor(initialDoc?: CircuitDocument) {
  const [history, setHistory] = useState<EditorHistory>(() => ({
    past: [],
    present: initialDoc ?? createEmptyCircuitDocument(),
    future: [],
  }));
  const [selectedComponentId, setSelectedComponentId] = useState<string | null>(null);
  const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null);

  const commit = useCallback((updater: (doc: CircuitDocument) => CircuitDocument) => {
    setHistory((prev) => {
      const next = updater(prev.present);
      if (next === prev.present) return prev;
      return pushHistory(prev, next);
    });
  }, []);

  const undo = useCallback(() => {
    setHistory((prev) => {
      if (prev.past.length === 0) return prev;
      const previous = prev.past[prev.past.length - 1];
      return {
        past: prev.past.slice(0, -1),
        present: previous,
        future: [prev.present, ...prev.future].slice(0, MAX_HISTORY),
      };
    });
  }, []);

  const redo = useCallback(() => {
    setHistory((prev) => {
      if (prev.future.length === 0) return prev;
      const next = prev.future[0];
      return {
        past: [...prev.past, prev.present].slice(-MAX_HISTORY),
        present: next,
        future: prev.future.slice(1),
      };
    });
  }, []);

  const placeComponent = useCallback(
    (catalogType: ComponentType, position: Position, idOverride?: string) => {
      let createdId = "";
      commit((doc) => {
        const comp = createDefaultComponent(catalogType, position, doc.components, idOverride);
        createdId = comp.id;
        return { ...doc, components: [...doc.components, comp] };
      });
      if (createdId) {
        setSelectedComponentId(createdId);
        setSelectedConnectionId(null);
      }
      return createdId;
    },
    [commit],
  );

  const moveComponent = useCallback(
    (componentId: string, position: Position) => {
      commit((doc) => ({
        ...doc,
        components: doc.components.map((c) =>
          c.id === componentId
            ? {
                ...c,
                visual: {
                  position,
                  rotation: c.visual?.rotation ?? 0,
                  label_visible: c.visual?.label_visible ?? true,
                },
              }
            : c,
        ),
      }));
    },
    [commit],
  );

  const rotateComponent = useCallback(
    (componentId: string, deltaDeg = 90) => {
      commit((doc) => ({
        ...doc,
        components: doc.components.map((c) => {
          if (c.id !== componentId) return c;
          const prevRot = c.visual?.rotation ?? 0;
          const nextRot = ((prevRot + deltaDeg) % 360 + 360) % 360;
          return {
            ...c,
            visual: {
              position: c.visual?.position ?? { x: 0, y: 0 },
              rotation: nextRot,
              label_visible: c.visual?.label_visible ?? true,
            },
          };
        }),
      }));
    },
    [commit],
  );

  const updateComponentParams = useCallback(
    (componentId: string, displayParams: ComponentParameters) => {
      commit((doc) => ({
        ...doc,
        components: doc.components.map((c) =>
          c.id === componentId ? applyDisplayParamsToComponent(c, displayParams) : c,
        ),
      }));
    },
    [commit],
  );

  const deleteComponent = useCallback(
    (componentId: string) => {
      commit((doc) => ({
        ...doc,
        components: doc.components.filter((c) => c.id !== componentId),
        connections: doc.connections.filter(
          (w) =>
            !(w.source.kind === "terminal" && w.source.component_id === componentId) &&
            !(w.target.kind === "terminal" && w.target.component_id === componentId),
        ),
      }));
      setSelectedComponentId((prev) => (prev === componentId ? null : prev));
    },
    [commit],
  );

  const connectEndpoints = useCallback(
    (source: EndpointRef, target: EndpointRef, idOverride?: string): string | null => {
      if (
        source.kind === target.kind &&
        ((source.kind === "terminal" &&
          target.kind === "terminal" &&
          source.component_id === target.component_id &&
          source.terminal_id === target.terminal_id) ||
          (source.kind === "junction" &&
            target.kind === "junction" &&
            source.junction_id === target.junction_id))
      ) {
        return null;
      }
      const wireId = idOverride ?? `wire_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      commit((doc) => {
        const wire: WireConnection = { id: wireId, source, target, waypoints: [] };
        return { ...doc, connections: [...doc.connections, wire] };
      });
      return wireId;
    },
    [commit],
  );

  const deleteConnection = useCallback(
    (connectionId: string) => {
      commit((doc) => ({
        ...doc,
        connections: doc.connections.filter((w) => w.id !== connectionId),
      }));
      setSelectedConnectionId((prev) => (prev === connectionId ? null : prev));
    },
    [commit],
  );

  const addJunction = useCallback(
    (position: Position, idOverride?: string): string => {
      const jId = idOverride ?? `junc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      commit((doc) => {
        const junc: Junction = { id: jId, position };
        return { ...doc, junctions: [...doc.junctions, junc] };
      });
      return jId;
    },
    [commit],
  );

  const moveJunction = useCallback(
    (junctionId: string, position: Position) => {
      commit((doc) => ({
        ...doc,
        junctions: doc.junctions.map((j) =>
          j.id === junctionId ? { ...j, position } : j,
        ),
      }));
    },
    [commit],
  );

  const deleteJunction = useCallback(
    (junctionId: string) => {
      commit((doc) => ({
        ...doc,
        junctions: doc.junctions.filter((j) => j.id !== junctionId),
        connections: doc.connections.filter(
          (w) =>
            !(w.source.kind === "junction" && w.source.junction_id === junctionId) &&
            !(w.target.kind === "junction" && w.target.junction_id === junctionId),
        ),
      }));
      setSelectedComponentId((prev) => (prev === junctionId ? null : prev));
    },
    [commit],
  );

  const insertJunctionOnWire = useCallback(
    (connectionId: string, position: Position, junctionIdOverride?: string): string | null => {
      const jId =
        junctionIdOverride ??
        `junc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      let created = false;
      commit((doc) => {
        const next = splitWireAtJunction(doc, connectionId, position, jId);
        if (!next) return doc;
        created = true;
        return next;
      });
      if (created) {
        setSelectedConnectionId(null);
        setSelectedComponentId(jId);
        return jId;
      }
      return null;
    },
    [commit],
  );

  const setAnalysisMode = useCallback(
    (mode: BackendAnalysisMode) => {
      commit((doc) => ({
        ...doc,
        analysis: { ...doc.analysis, mode },
      }));
    },
    [commit],
  );

  return {
    circuit: history.present,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    selectedComponentId,
    selectedConnectionId,
    setSelectedComponentId,
    setSelectedConnectionId,
    undo,
    redo,
    placeComponent,
    moveComponent,
    rotateComponent,
    updateComponentParams,
    deleteComponent,
    connectEndpoints,
    deleteConnection,
    addJunction,
    moveJunction,
    deleteJunction,
    insertJunctionOnWire,
    setAnalysisMode,
  };
}
