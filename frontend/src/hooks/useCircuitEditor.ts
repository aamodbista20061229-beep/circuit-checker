import { useCallback, useMemo, useState } from "react";
import type {
  BackendAnalysisMode,
  CircuitComponent,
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
  generateEntityId,
  getTerminalOffsets,
  nextUniqueDesignator,
  snapComponentCenterForTerminals,
  splitWireAndAttachEndpoint,
  splitWireAtJunction,
} from "../utils/circuitAdapter";
import { SCHEMATIC_GRID_SIZE } from "../utils/canvasGeometry";

export const MAX_HISTORY = 50;

interface CircuitClipboard {
  components: CircuitComponent[];
  junctions: Junction[];
  connections: WireConnection[];
  pasteCount: number;
}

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
  const [selectedNodeIds, setSelectedNodeIds] = useState<ReadonlySet<string>>(() => new Set());
  const [selectedEdgeIds, setSelectedEdgeIds] = useState<ReadonlySet<string>>(() => new Set());
  const [clipboard, setClipboard] = useState<CircuitClipboard | null>(null);

  // Derived exclusive accessors
  const selectedComponentId = useMemo(() => {
    if (selectedNodeIds.size !== 1) return null;
    const id = Array.from(selectedNodeIds)[0];
    return history.present.components.some((c) => c.id === id) ? id : null;
  }, [selectedNodeIds, history.present.components]);

  const selectedJunctionId = useMemo(() => {
    if (selectedNodeIds.size !== 1) return null;
    const id = Array.from(selectedNodeIds)[0];
    return history.present.junctions.some((j) => j.id === id) ? id : null;
  }, [selectedNodeIds, history.present.junctions]);

  const selectedConnectionId = useMemo(() => {
    if (selectedEdgeIds.size !== 1) return null;
    const id = Array.from(selectedEdgeIds)[0];
    return history.present.connections.some((w) => w.id === id) ? id : null;
  }, [selectedEdgeIds, history.present.connections]);

  const selectAll = useCallback(() => {
    const allNodeIds = new Set<string>([
      ...history.present.components.map((c) => c.id),
      ...history.present.junctions.map((j) => j.id),
    ]);
    const allEdgeIds = new Set<string>(history.present.connections.map((w) => w.id));
    setSelectedNodeIds(allNodeIds);
    setSelectedEdgeIds(allEdgeIds);
  }, [history.present.components, history.present.junctions, history.present.connections]);

  const selectElements = useCallback(
    (nodeIds: Iterable<string>, edgeIds: Iterable<string> = []) => {
      setSelectedNodeIds(new Set(nodeIds));
      setSelectedEdgeIds(new Set(edgeIds));
    },
    [],
  );

  const clearSelection = useCallback(() => {
    setSelectedNodeIds(new Set());
    setSelectedEdgeIds(new Set());
  }, []);

  const setSelectedComponentId = useCallback((id: string | null) => {
    setSelectedNodeIds(id ? new Set([id]) : new Set());
    if (id) {
      setSelectedEdgeIds(new Set());
    }
  }, []);

  const setSelectedConnectionId = useCallback((id: string | null) => {
    setSelectedEdgeIds(id ? new Set([id]) : new Set());
    if (id) {
      setSelectedNodeIds(new Set());
    }
  }, []);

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
    (
      catalogType: ComponentType,
      position: Position,
      idOverride?: string,
      selectOnPlace = true,
      rotation = 0,
    ) => {
      let createdId = "";
      commit((doc) => {
        const comp = createDefaultComponent(catalogType, position, doc.components, idOverride, rotation);
        createdId = comp.id;
        return { ...doc, components: [...doc.components, comp] };
      });
      if (createdId && selectOnPlace) {
        setSelectedComponentId(createdId);
        setSelectedConnectionId(null);
      }
      return createdId;
    },
    [commit, setSelectedComponentId, setSelectedConnectionId],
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
    (componentId: string, deltaDeg = 90, snap = true) => {
      commit((doc) => ({
        ...doc,
        components: doc.components.map((c) => {
          if (c.id !== componentId) return c;
          const prevRot = c.visual?.rotation ?? 0;
          const nextRot = ((prevRot + deltaDeg) % 360 + 360) % 360;
          const currentPos = c.visual?.position ?? { x: 0, y: 0 };
          const finalPos = snap
            ? snapComponentCenterForTerminals(
                c.type,
                currentPos,
                nextRot,
                SCHEMATIC_GRID_SIZE,
              )
            : currentPos;
          return {
            ...c,
            visual: {
              position: finalPos,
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
      setSelectedNodeIds((prev) => {
        if (!prev.has(componentId)) return prev;
        const next = new Set(prev);
        next.delete(componentId);
        return next;
      });
    },
    [commit],
  );

  const connectEndpoints = useCallback(
    (source: EndpointRef, target: EndpointRef, idOverride?: string, waypoints: Position[] = []): string | null => {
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
        const wire: WireConnection = { id: wireId, source, target, waypoints };
        return { ...doc, connections: [...doc.connections, wire] };
      });
      return wireId;
    },
    [commit],
  );

  const updateWireWaypoints = useCallback(
    (connectionId: string, waypoints: Position[]) => {
      commit((doc) => ({
        ...doc,
        connections: doc.connections.map((w) =>
          w.id === connectionId ? { ...w, waypoints } : w,
        ),
      }));
    },
    [commit],
  );

  const splitWireAndConnect = useCallback(
    (
      connectionId: string,
      position: Position,
      newEndpoint: EndpointRef,
      newJunctionId?: string,
      branchWireId?: string,
    ): { junctionId: string; branchWireId: string } | null => {
      let result: { junctionId: string; branchWireId: string } | null = null;
      commit((doc) => {
        const res = splitWireAndAttachEndpoint(
          doc,
          connectionId,
          position,
          newEndpoint,
          newJunctionId,
          branchWireId,
        );
        if (!res) return doc;
        result = { junctionId: res.junctionId, branchWireId: res.branchWireId };
        return res.doc;
      });
      return result;
    },
    [commit],
  );

  const placeGroundAttached = useCallback(
    (
      position: Position,
      rotation = 0,
      target?:
        | { kind: "terminal"; componentId: string; terminalId: string }
        | { kind: "junction"; junctionId: string }
        | { kind: "segment"; connectionId: string; position: Position }
        | null,
    ): string => {
      // Calculate ground center so its terminal pin lands exactly at `position`
      const offsets = getTerminalOffsets("ground", rotation);
      const pinOffset = offsets[0] ?? { x: 0, y: -20 };
      const groundCenter: Position = {
        x: position.x - pinOffset.x,
        y: position.y - pinOffset.y,
      };

      const designator = nextUniqueDesignator("ground", history.present.components);
      const groundId = `comp_${designator.toLowerCase()}_${Math.random().toString(36).slice(2, 7)}`;

      commit((doc) => {
        const groundComp = createDefaultComponent("GROUND", groundCenter, doc.components, groundId, rotation);
        const groundTerminal: EndpointRef = {
          kind: "terminal",
          component_id: groundComp.id,
          terminal_id: groundComp.terminals[0]?.id ?? `${groundComp.id}_gnd`,
        };

        let nextDoc: CircuitDocument = {
          ...doc,
          components: [...doc.components, groundComp],
        };

        if (target) {
          if (target.kind === "terminal") {
            const wireId = `wire_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
            const wire: WireConnection = {
              id: wireId,
              source: groundTerminal,
              target: { kind: "terminal", component_id: target.componentId, terminal_id: target.terminalId },
              waypoints: [],
            };
            nextDoc = { ...nextDoc, connections: [...nextDoc.connections, wire] };
          } else if (target.kind === "junction") {
            const wireId = `wire_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
            const wire: WireConnection = {
              id: wireId,
              source: groundTerminal,
              target: { kind: "junction", junction_id: target.junctionId },
              waypoints: [],
            };
            nextDoc = { ...nextDoc, connections: [...nextDoc.connections, wire] };
          } else if (target.kind === "segment") {
            // Check if a junction already exists at this exact point
            const existingJunc = nextDoc.junctions.find(
              (j) => j.position && Math.abs(j.position.x - target.position.x) < 1e-4 && Math.abs(j.position.y - target.position.y) < 1e-4,
            );

            if (existingJunc) {
              const wireId = `wire_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
              const wire: WireConnection = {
                id: wireId,
                source: groundTerminal,
                target: { kind: "junction", junction_id: existingJunc.id },
                waypoints: [],
              };
              nextDoc = { ...nextDoc, connections: [...nextDoc.connections, wire] };
            } else {
              const splitRes = splitWireAndAttachEndpoint(
                nextDoc,
                target.connectionId,
                target.position,
                groundTerminal,
              );
              if (splitRes) {
                nextDoc = splitRes.doc;
              }
            }
          }
        }

        return nextDoc;
      });
      return groundId;
    },
    [commit, history.present.components],
  );


  const deleteConnection = useCallback(
    (connectionId: string) => {
      commit((doc) => ({
        ...doc,
        connections: doc.connections.filter((w) => w.id !== connectionId),
      }));
      setSelectedEdgeIds((prev) => {
        if (!prev.has(connectionId)) return prev;
        const next = new Set(prev);
        next.delete(connectionId);
        return next;
      });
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
      setSelectedNodeIds((prev) => {
        if (!prev.has(junctionId)) return prev;
        const next = new Set(prev);
        next.delete(junctionId);
        return next;
      });
    },
    [commit],
  );

  const deleteSelectedElements = useCallback(
    (nodeIds: Set<string>, edgeIds: Set<string>) => {
      if (nodeIds.size === 0 && edgeIds.size === 0) return;
      commit((doc) => {
        const nextComponents = doc.components.filter((c) => !nodeIds.has(c.id));
        const nextJunctions = doc.junctions.filter((j) => !nodeIds.has(j.id));
        const nextConnections = doc.connections.filter((w) => {
          if (edgeIds.has(w.id)) return false;
          if (w.source.kind === "terminal" && nodeIds.has(w.source.component_id)) return false;
          if (w.target.kind === "terminal" && nodeIds.has(w.target.component_id)) return false;
          if (w.source.kind === "junction" && nodeIds.has(w.source.junction_id)) return false;
          if (w.target.kind === "junction" && nodeIds.has(w.target.junction_id)) return false;
          return true;
        });
        return {
          ...doc,
          components: nextComponents,
          junctions: nextJunctions,
          connections: nextConnections,
        };
      });
      setSelectedNodeIds((prev) => {
        const next = new Set(prev);
        nodeIds.forEach((id) => next.delete(id));
        return next;
      });
      setSelectedEdgeIds((prev) => {
        const next = new Set(prev);
        edgeIds.forEach((id) => next.delete(id));
        return next;
      });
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

  const copySelection = useCallback(() => {
    if (selectedNodeIds.size === 0 && selectedEdgeIds.size === 0) {
      return false;
    }

    const doc = history.present;
    const copiedComponents = doc.components
      .filter((c) => selectedNodeIds.has(c.id))
      .map((c) => JSON.parse(JSON.stringify(c)) as CircuitComponent);

    const copiedJunctions = doc.junctions
      .filter((j) => selectedNodeIds.has(j.id))
      .map((j) => JSON.parse(JSON.stringify(j)) as Junction);

    const copiedNodeIdSet = new Set<string>([
      ...copiedComponents.map((c) => c.id),
      ...copiedJunctions.map((j) => j.id),
    ]);

    // Copy wires ONLY if BOTH endpoints are inside the copied set (no dangling wires)
    const copiedConnections = doc.connections
      .filter((w) => {
        const sourceIn =
          w.source.kind === "terminal"
            ? copiedNodeIdSet.has(w.source.component_id)
            : copiedNodeIdSet.has(w.source.junction_id);
        const targetIn =
          w.target.kind === "terminal"
            ? copiedNodeIdSet.has(w.target.component_id)
            : copiedNodeIdSet.has(w.target.junction_id);
        return sourceIn && targetIn;
      })
      .map((w) => JSON.parse(JSON.stringify(w)) as WireConnection);

    if (copiedComponents.length === 0 && copiedJunctions.length === 0) {
      return false;
    }

    setClipboard({
      components: copiedComponents,
      junctions: copiedJunctions,
      connections: copiedConnections,
      pasteCount: 1,
    });
    return true;
  }, [selectedNodeIds, selectedEdgeIds, history.present]);

  const pasteClipboard = useCallback(() => {
    if (!clipboard || (clipboard.components.length === 0 && clipboard.junctions.length === 0)) {
      return false;
    }

    const currentDoc = history.present;
    const delta = 20 * clipboard.pasteCount;
    const existingIds = new Set<string>([
      ...currentDoc.components.map((c) => c.id),
      ...currentDoc.junctions.map((j) => j.id),
      ...currentDoc.connections.map((w) => w.id),
    ]);

    const accumulatedComponents = [...currentDoc.components];
    const idMap = new Map<string, string>();
    const terminalMap = new Map<string, string>();

    // 1. Duplicate components with fresh IDs, sequential designators, and translated coordinates
    const newComponents: CircuitComponent[] = clipboard.components.map((oldComp) => {
      const freshDesignator = nextUniqueDesignator(oldComp.type, accumulatedComponents);
      const freshId = generateEntityId("comp", freshDesignator.toLowerCase(), existingIds);
      existingIds.add(freshId);
      idMap.set(oldComp.id, freshId);

      const freshTerminals = oldComp.terminals.map((t, idx) => {
        const termSuffix = oldComp.type === "ground" ? "gnd" : `${idx + 1}`;
        const freshTermId = `${freshId}_${termSuffix}`;
        terminalMap.set(t.id, freshTermId);
        return {
          ...t,
          id: freshTermId,
        };
      });

      const translatedPos: Position = {
        x: (oldComp.visual?.position.x ?? 0) + delta,
        y: (oldComp.visual?.position.y ?? 0) + delta,
      };

      const pasted: CircuitComponent = {
        ...JSON.parse(JSON.stringify(oldComp)),
        id: freshId,
        designator: freshDesignator,
        terminals: freshTerminals,
        visual: oldComp.visual
          ? {
              ...oldComp.visual,
              position: translatedPos,
            }
          : null,
      };

      accumulatedComponents.push(pasted);
      return pasted;
    });

    // 2. Duplicate junctions with fresh IDs and translated coordinates
    const newJunctions: Junction[] = clipboard.junctions.map((oldJunc) => {
      const freshJId = generateEntityId("junc", undefined, existingIds);
      existingIds.add(freshJId);
      idMap.set(oldJunc.id, freshJId);

      const translatedPos: Position | null = oldJunc.position
        ? {
            x: oldJunc.position.x + delta,
            y: oldJunc.position.y + delta,
          }
        : null;

      return {
        id: freshJId,
        position: translatedPos,
      };
    });

    // 3. Duplicate and remap internal connections with translated waypoints
    const newConnections: WireConnection[] = clipboard.connections.map((oldConn) => {
      const freshWireId = generateEntityId("wire", undefined, existingIds);
      existingIds.add(freshWireId);

      const remapEndpoint = (ref: EndpointRef): EndpointRef => {
        if (ref.kind === "terminal") {
          return {
            kind: "terminal",
            component_id: idMap.get(ref.component_id) ?? ref.component_id,
            terminal_id: terminalMap.get(ref.terminal_id) ?? ref.terminal_id,
          };
        }
        return {
          kind: "junction",
          junction_id: idMap.get(ref.junction_id) ?? ref.junction_id,
        };
      };

      return {
        id: freshWireId,
        source: remapEndpoint(oldConn.source),
        target: remapEndpoint(oldConn.target),
        waypoints: (oldConn.waypoints ?? []).map((wp) => ({
          x: wp.x + delta,
          y: wp.y + delta,
        })),
      };
    });

    // Commit all changes in a single undo step
    commit((doc) => ({
      ...doc,
      components: [...doc.components, ...newComponents],
      junctions: [...doc.junctions, ...newJunctions],
      connections: [...doc.connections, ...newConnections],
    }));

    // Update selection to the newly pasted elements
    const pastedNodeIds = new Set<string>([
      ...newComponents.map((c) => c.id),
      ...newJunctions.map((j) => j.id),
    ]);
    const pastedEdgeIds = new Set<string>(newConnections.map((w) => w.id));
    setSelectedNodeIds(pastedNodeIds);
    setSelectedEdgeIds(pastedEdgeIds);

    // Increment pasteCount for subsequent cascade paste without mutating clipboard items
    setClipboard((prev) => (prev ? { ...prev, pasteCount: prev.pasteCount + 1 } : null));
    return true;
  }, [clipboard, history.present, commit]);

  const canPaste = Boolean(
    clipboard && (clipboard.components.length > 0 || clipboard.junctions.length > 0),
  );

  return {
    circuit: history.present,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    selectedNodeIds,
    selectedEdgeIds,
    selectedComponentId,
    selectedJunctionId,
    selectedConnectionId,
    setSelectedNodeIds,
    setSelectedEdgeIds,
    setSelectedComponentId,
    setSelectedConnectionId,
    selectAll,
    selectElements,
    clearSelection,
    canPaste,
    copySelection,
    pasteClipboard,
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
    deleteSelectedElements,
    insertJunctionOnWire,
    updateWireWaypoints,
    splitWireAndConnect,
    placeGroundAttached,
    setAnalysisMode,
  };
}
