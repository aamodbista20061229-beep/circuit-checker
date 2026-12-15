import { useCallback, useMemo, useRef, useState } from "react";
import type {
  BackendAnalysisMode,
  CircuitComponent,
  CircuitDocument,
  EndpointRef,
  Junction,
  Position,
  WireConnection,
} from "../types/circuit";
import type { CircuitGroup } from "../types/project";
import type { ComponentParameters, ComponentType } from "../types/workspace";
import {
  applyDisplayParamsToComponent,
  areFrequenciesEqual,
  createDefaultComponent,
  createEmptyCircuitDocument,
  generateEntityId,
  getTerminalOffsets,
  nextUniqueDesignator,
  snapComponentCenterForTerminals,
  splitWireAndAttachEndpoint,
  splitWireAtJunction,
  toBackendType,
} from "../utils/circuitAdapter";
import { SCHEMATIC_GRID_SIZE } from "../utils/canvasGeometry";
import {
  detectRecommendedAnalysisMode,
  synthesizeTransientTimeGrid,
  isIntegerStepRatio,
  type DetectedAnalysisMode,
  type RecommendedSolverMode,
  type ClassificationResult,
} from "../utils/analysisClassifier";

export type { DetectedAnalysisMode, RecommendedSolverMode, ClassificationResult };
export type SelectedAnalysisMode = "auto" | "dc" | "ac" | "transient";
export type MutationSource = "local" | "remote" | "initial";

export const MAX_HISTORY = 50;

interface CircuitClipboard {
  components: CircuitComponent[];
  junctions: Junction[];
  connections: WireConnection[];
  pasteCount: number;
}

interface EditorSnapshot {
  document: CircuitDocument;
  groups: CircuitGroup[];
  opId?: string;
  source?: MutationSource;
}

interface EditorHistory {
  past: EditorSnapshot[];
  present: EditorSnapshot;
  future: EditorSnapshot[];
}

function pushHistory(
  state: EditorHistory,
  nextDoc: CircuitDocument,
  nextGroups?: CircuitGroup[],
  opId?: string,
  source: MutationSource = "local"
): EditorHistory {
  const nextPast = [...state.past, state.present];
  if (nextPast.length > MAX_HISTORY) {
    nextPast.shift();
  }
  return {
    past: nextPast,
    present: {
      document: nextDoc,
      groups: nextGroups ?? state.present.groups,
      opId,
      source,
    },
    future: [],
  };
}

export function useCircuitEditor(initialDoc?: CircuitDocument, initialGroups?: CircuitGroup[]) {
  const mutationVersionRef = useRef<number>(1);
  const [mutationVersion, setMutationVersion] = useState<number>(1);
  const lastMutationSourceRef = useRef<MutationSource>("initial");

  const [history, setHistory] = useState<EditorHistory>(() => ({
    past: [],
    present: {
      document: initialDoc ?? createEmptyCircuitDocument(),
      groups: initialGroups ?? [],
      source: "initial",
    },
    future: [],
  }));
  const [selectedNodeIds, setSelectedNodeIds] = useState<ReadonlySet<string>>(() => new Set());
  const [selectedEdgeIds, setSelectedEdgeIds] = useState<ReadonlySet<string>>(() => new Set());
  const [clipboard, setClipboard] = useState<CircuitClipboard | null>(null);

  // Analysis Mode & Classification State (UI State, not document undo/redo state)
  const [selectedAnalysisMode, setSelectedAnalysisMode] = useState<SelectedAnalysisMode>("auto");

  // Pure classification derived from present circuit document
  const classification = useMemo<ClassificationResult>(
    () => detectRecommendedAnalysisMode(history.present.document),
    [history.present.document],
  );

  const detectedMode = classification.detectedMode;
  const recommendedMode = classification.recommendedMode;

  const effectiveMode = useMemo<BackendAnalysisMode>(() => {
    if (selectedAnalysisMode === "auto") {
      return recommendedMode ?? "dc";
    }
    return selectedAnalysisMode;
  }, [selectedAnalysisMode, recommendedMode]);

  const resetToAutoMode = useCallback(() => {
    setSelectedAnalysisMode("auto");
  }, []);

  const loadProject = useCallback(
    (doc: CircuitDocument, newGroups?: CircuitGroup[], opId?: string, source: MutationSource = "remote") => {
      mutationVersionRef.current += 1;
      lastMutationSourceRef.current = source;
      setMutationVersion(mutationVersionRef.current);
      setHistory({
        past: [],
        present: {
          document: doc,
          groups: newGroups ?? [],
          opId,
          source,
        },
        future: [],
      });
      setSelectedNodeIds(new Set());
      setSelectedEdgeIds(new Set());
    },
    []
  );

  const recordCommittedOpId = useCallback((opId: string) => {
    setHistory((prev) => ({
      ...prev,
      present: {
        ...prev.present,
        opId,
      },
    }));
  }, []);

  const getCurrentOpId = useCallback((): string | undefined => {
    return history.present.opId;
  }, [history.present.opId]);

  const getNextRedoOpId = useCallback((): string | undefined => {
    return history.future[0]?.opId;
  }, [history.future]);

  const replaceDocumentIfVersionMatches = useCallback(
    (expectedVersion: number, newDoc: CircuitDocument, newGroups?: CircuitGroup[], source: MutationSource = "remote"): boolean => {
      if (mutationVersionRef.current !== expectedVersion) {
        return false;
      }
      mutationVersionRef.current += 1;
      lastMutationSourceRef.current = source;
      setMutationVersion(mutationVersionRef.current);
      setHistory({
        past: [],
        present: {
          document: newDoc,
          groups: newGroups ?? [],
          source,
        },
        future: [],
      });
      setSelectedNodeIds(new Set());
      setSelectedEdgeIds(new Set());
      return true;
    },
    [],
  );

  const getMutationVersion = useCallback(() => mutationVersionRef.current, []);
  const getLastMutationSource = useCallback(() => lastMutationSourceRef.current, []);

  // Synchronized active circuit for consumer components
  const activeCircuit = useMemo<CircuitDocument>(() => {
    if (selectedAnalysisMode !== "auto") {
      return history.present.document;
    }
    const baseAnalysis = history.present.document.analysis;
    const resolvedMode = effectiveMode;
    let resolvedAcFreq = baseAnalysis.ac_frequency_hz;
    let resolvedTStop = baseAnalysis.t_stop_s;
    let resolvedTStep = baseAnalysis.t_step_s;

    if (
      resolvedMode === "ac" &&
      (resolvedAcFreq === null || !Number.isFinite(resolvedAcFreq) || resolvedAcFreq <= 0)
    ) {
      resolvedAcFreq = classification.commonFrequencyHz ?? 1000;
    }
    if (
      resolvedMode === "transient" &&
      (resolvedTStop === null ||
        resolvedTStep === null ||
        !isIntegerStepRatio(resolvedTStop, resolvedTStep))
    ) {
      resolvedTStop = classification.transientGrid.t_stop_s;
      resolvedTStep = classification.transientGrid.t_step_s;
    }

    if (
      baseAnalysis.mode === resolvedMode &&
      baseAnalysis.ac_frequency_hz === resolvedAcFreq &&
      baseAnalysis.t_stop_s === resolvedTStop &&
      baseAnalysis.t_step_s === resolvedTStep
    ) {
      return history.present.document;
    }

    return {
      ...history.present.document,
      analysis: {
        ...baseAnalysis,
        mode: resolvedMode,
        ac_frequency_hz: resolvedAcFreq,
        t_stop_s: resolvedTStop,
        t_step_s: resolvedTStep,
      },
    };
  }, [history.present.document, selectedAnalysisMode, effectiveMode, classification]);

  // Derived exclusive accessors
  const selectedComponentId = useMemo(() => {
    if (selectedNodeIds.size !== 1) return null;
    const id = Array.from(selectedNodeIds)[0];
    return history.present.document.components.some((c) => c.id === id) ? id : null;
  }, [selectedNodeIds, history.present.document.components]);

  const selectedJunctionId = useMemo(() => {
    if (selectedNodeIds.size !== 1) return null;
    const id = Array.from(selectedNodeIds)[0];
    return history.present.document.junctions.some((j) => j.id === id) ? id : null;
  }, [selectedNodeIds, history.present.document.junctions]);

  const selectedConnectionId = useMemo(() => {
    if (selectedEdgeIds.size !== 1) return null;
    const id = Array.from(selectedEdgeIds)[0];
    return history.present.document.connections.some((w) => w.id === id) ? id : null;
  }, [selectedEdgeIds, history.present.document.connections]);

  const selectedGroupId = useMemo(() => {
    const totalSelected = selectedNodeIds.size + selectedEdgeIds.size;
    if (totalSelected === 0) return null;
    const match = history.present.groups.find(
      (g) =>
        g.memberIds.length === totalSelected &&
        g.memberIds.every((id) => selectedNodeIds.has(id) || selectedEdgeIds.has(id)),
    );
    return match ? match.id : null;
  }, [selectedNodeIds, selectedEdgeIds, history.present.groups]);

  const selectAll = useCallback(() => {
    const allNodeIds = new Set<string>([
      ...history.present.document.components.map((c) => c.id),
      ...history.present.document.junctions.map((j) => j.id),
    ]);
    const allEdgeIds = new Set<string>(history.present.document.connections.map((w) => w.id));
    setSelectedNodeIds(allNodeIds);
    setSelectedEdgeIds(allEdgeIds);
  }, [history.present.document.components, history.present.document.junctions, history.present.document.connections]);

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

  const commit = useCallback(
    (updater: (doc: CircuitDocument, groups: CircuitGroup[]) => { doc: CircuitDocument; groups?: CircuitGroup[] } | CircuitDocument) => {
      setHistory((prev) => {
        const result = updater(prev.present.document, prev.present.groups);
        let nextDoc: CircuitDocument;
        let nextGroups: CircuitGroup[] | undefined;
        if ("doc" in result && "components" in (result as { doc: CircuitDocument }).doc) {
          nextDoc = (result as { doc: CircuitDocument; groups?: CircuitGroup[] }).doc;
          nextGroups = (result as { doc: CircuitDocument; groups?: CircuitGroup[] }).groups;
        } else {
          nextDoc = result as CircuitDocument;
        }

        // Clean up group membership if elements were removed
        const validIds = new Set<string>([
          ...nextDoc.components.map((c) => c.id),
          ...nextDoc.junctions.map((j) => j.id),
          ...nextDoc.connections.map((w) => w.id),
        ]);
        const prevGroups = prev.present.groups;
        const groupsToClean = nextGroups ?? prevGroups;
        const cleanedGroups = groupsToClean.length > 0
          ? groupsToClean
              .map((g) => ({
                ...g,
                memberIds: g.memberIds.filter((id) => validIds.has(id)),
              }))
              .filter((g) => g.memberIds.length > 0)
          : groupsToClean;

        const groupsUnchanged = cleanedGroups === prevGroups ||
          (cleanedGroups.length === prevGroups.length &&
           cleanedGroups.every((g, idx) => g.id === prevGroups[idx].id && g.name === prevGroups[idx].name && g.memberIds.length === prevGroups[idx].memberIds.length));

        if (nextDoc === prev.present.document && groupsUnchanged) {
          return prev;
        }
        mutationVersionRef.current += 1;
        setMutationVersion(mutationVersionRef.current);
        return pushHistory(prev, nextDoc, cleanedGroups);
      });
    },
    [],
  );

  const undo = useCallback(() => {
    setHistory((prev) => {
      if (prev.past.length === 0) return prev;
      mutationVersionRef.current += 1;
      setMutationVersion(mutationVersionRef.current);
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
      mutationVersionRef.current += 1;
      setMutationVersion(mutationVersionRef.current);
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
    ): string => {
      const bType = toBackendType(catalogType);
      const designator = nextUniqueDesignator(bType, history.present.document.components);
      const createdId =
        idOverride ??
        `comp_${designator.toLowerCase()}_${Math.random().toString(36).slice(2, 7)}`;

      commit((doc) => {
        const comp = createDefaultComponent(
          catalogType,
          position,
          doc.components,
          createdId,
          rotation,
          doc.analysis,
        );
        return { ...doc, components: [...doc.components, comp] };
      });
      if (selectOnPlace) {
        setSelectedComponentId(createdId);
        setSelectedConnectionId(null);
      }
      return createdId;
    },
    [commit, history.present.document.components, setSelectedComponentId, setSelectedConnectionId],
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
      commit((doc) => {
        const targetComp = doc.components.find((c) => c.id === componentId);
        if (!targetComp) return doc;

        const updatedComp = applyDisplayParamsToComponent(targetComp, displayParams);
        const nextComponents = doc.components.map((c) =>
          c.id === componentId ? updatedComp : c,
        );

        // If the updated component is an AC source, evaluate AC frequency synchronization
        if (
          updatedComp.type === "ac_voltage_source" ||
          updatedComp.type === "ac_current_source"
        ) {
          const newPhysicalFreq = updatedComp.parameters.frequency;
          const allAcSources = nextComponents.filter(
            (c): c is typeof updatedComp =>
              c.type === "ac_voltage_source" || c.type === "ac_current_source",
          );

          if (allAcSources.length === 1) {
            // Exactly one AC source exists: synchronize analysis frequency if valid positive finite
            if (
              typeof newPhysicalFreq === "number" &&
              Number.isFinite(newPhysicalFreq) &&
              newPhysicalFreq > 0
            ) {
              return {
                ...doc,
                components: nextComponents,
                analysis: {
                  ...doc.analysis,
                  ac_frequency_hz: newPhysicalFreq,
                },
              };
            }
          } else if (allAcSources.length > 1) {
            // Multiple AC sources exist: check if all physical source frequencies match
            const firstFreq = allAcSources[0].parameters.frequency;
            const allMatch =
              typeof firstFreq === "number" &&
              Number.isFinite(firstFreq) &&
              firstFreq > 0 &&
              allAcSources.every((s) => areFrequenciesEqual(s.parameters.frequency, firstFreq));

            if (allMatch) {
              return {
                ...doc,
                components: nextComponents,
                analysis: {
                  ...doc.analysis,
                  ac_frequency_hz: firstFreq,
                },
              };
            }
            // If they remain different, preserve existing analysis frequency and leave mismatch unresolved
          }
        }

        return {
          ...doc,
          components: nextComponents,
        };
      });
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

      const designator = nextUniqueDesignator("ground", history.present.document.components);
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
    [commit, history.present.document.components],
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
    (mode: BackendAnalysisMode | SelectedAnalysisMode) => {
      if (mode === "auto") {
        setSelectedAnalysisMode("auto");
        return;
      }

      setSelectedAnalysisMode(mode);

      commit((doc) => {
        if (mode === "dc") {
          return {
            ...doc,
            analysis: {
              ...doc.analysis,
              mode: "dc",
              ac_frequency_hz: null,
              t_stop_s: doc.analysis.t_stop_s,
              t_step_s: doc.analysis.t_step_s,
            },
          };
        }

        if (mode === "transient") {
          const hasValidTransient =
            typeof doc.analysis.t_stop_s === "number" &&
            Number.isFinite(doc.analysis.t_stop_s) &&
            doc.analysis.t_stop_s > 0 &&
            typeof doc.analysis.t_step_s === "number" &&
            Number.isFinite(doc.analysis.t_step_s) &&
            doc.analysis.t_step_s > 0 &&
            isIntegerStepRatio(doc.analysis.t_stop_s, doc.analysis.t_step_s);

          const grid = hasValidTransient
            ? { t_stop_s: doc.analysis.t_stop_s, t_step_s: doc.analysis.t_step_s }
            : synthesizeTransientTimeGrid(doc);

          return {
            ...doc,
            analysis: {
              ...doc.analysis,
              mode: "transient",
              ac_frequency_hz: null,
              t_stop_s: grid.t_stop_s,
              t_step_s: grid.t_step_s,
            },
          };
        }

        // Entering AC mode:
        // 1. Preserve existing analysis frequency if positive and finite
        const existingFreq = doc.analysis.ac_frequency_hz;
        let resolvedFreq: number;

        if (
          typeof existingFreq === "number" &&
          Number.isFinite(existingFreq) &&
          existingFreq > 0
        ) {
          resolvedFreq = existingFreq;
        } else {
          // 2. Adopt first valid positive finite physical AC source frequency
          const acSources = doc.components.filter(
            (c) => c.type === "ac_voltage_source" || c.type === "ac_current_source",
          );
          const firstValidSource = acSources.find((s) => {
            const f = s.parameters.frequency;
            return typeof f === "number" && Number.isFinite(f) && f > 0;
          });

          // 3. Fallback to 1000 Hz if none exists
          resolvedFreq = firstValidSource ? firstValidSource.parameters.frequency : 1000;
        }

        // 4. Preserve physical parameters of all sources; never silently rewrite them
        // 5. Preserve valid transient configuration
        return {
          ...doc,
          analysis: {
            ...doc.analysis,
            mode: "ac",
            ac_frequency_hz: resolvedFreq,
            t_stop_s: doc.analysis.t_stop_s,
            t_step_s: doc.analysis.t_step_s,
          },
        };
      });
    },
    [commit],
  );

  const resetTransientTimeGrid = useCallback(() => {
    commit((doc) => {
      const recommended = synthesizeTransientTimeGrid(doc);
      return {
        ...doc,
        analysis: {
          ...doc.analysis,
          t_stop_s: recommended.t_stop_s,
          t_step_s: recommended.t_step_s,
        },
      };
    });
  }, [commit]);

  const setTransientTimeGrid = useCallback(
    (t_stop_s: number, t_step_s: number) => {
      commit((doc) => ({
        ...doc,
        analysis: {
          ...doc.analysis,
          t_stop_s,
          t_step_s,
        },
      }));
    },
    [commit],
  );

  const snapTransientTimeGridToIntegerStep = useCallback(() => {
    commit((doc) => {
      const tStop = doc.analysis.t_stop_s;
      const tStep = doc.analysis.t_step_s;
      if (
        typeof tStop !== "number" ||
        typeof tStep !== "number" ||
        !Number.isFinite(tStop) ||
        !Number.isFinite(tStep) ||
        tStop <= 0 ||
        tStep <= 0 ||
        tStep > tStop
      ) {
        return doc;
      }
      const numSteps = Math.max(1, Math.round(tStop / tStep));
      const snappedStep = tStop / numSteps;
      return {
        ...doc,
        analysis: {
          ...doc.analysis,
          t_step_s: snappedStep,
        },
      };
    });
  }, [commit]);

  const setCommonAcFrequency = useCallback(
    (frequency: number) => {
      if (!Number.isFinite(frequency) || frequency <= 0) {
        return;
      }

      commit((doc) => {
        const nextComponents = doc.components.map((c) => {
          if (c.type === "ac_voltage_source" || c.type === "ac_current_source") {
            return {
              ...c,
              parameters: {
                ...c.parameters,
                frequency,
              },
            };
          }
          return c;
        });

        return {
          ...doc,
          components: nextComponents,
          analysis: {
            ...doc.analysis,
            ac_frequency_hz: frequency,
          },
        };
      });
    },
    [commit],
  );

  const copySelection = useCallback(() => {
    if (selectedNodeIds.size === 0 && selectedEdgeIds.size === 0) {
      return false;
    }

    const doc = history.present.document;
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
  }, [selectedNodeIds, selectedEdgeIds, history.present.document]);

  const pasteClipboard = useCallback(() => {
    if (!clipboard || (clipboard.components.length === 0 && clipboard.junctions.length === 0)) {
      return false;
    }

    const currentDoc = history.present.document;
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
  }, [clipboard, history.present.document, commit]);

  const canPaste = Boolean(
    clipboard && (clipboard.components.length > 0 || clipboard.junctions.length > 0),
  );

  // --- FIGMA-STYLE GROUPS IMPLEMENTATION ---

  const groups = history.present.groups;

  const createGroup = useCallback(
    (name?: string): string | null => {
      const selectedMembers = [...Array.from(selectedNodeIds), ...Array.from(selectedEdgeIds)];
      if (selectedMembers.length === 0) return null;

      const groupId = `grp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const defaultName = name || `Group ${history.present.groups.length + 1}`;

      commit((doc, prevGroups) => {
        // Enforce: No overlapping group membership.
        // Remove selected elements from any existing group first.
        const cleanedExisting = prevGroups.map((g) => ({
          ...g,
          memberIds: g.memberIds.filter((id) => !selectedMembers.includes(id)),
        })).filter((g) => g.memberIds.length > 0);

        const newGroup: CircuitGroup = {
          id: groupId,
          name: defaultName,
          memberIds: selectedMembers,
        };

        return {
          doc,
          groups: [...cleanedExisting, newGroup],
        };
      });

      return groupId;
    },
    [selectedNodeIds, selectedEdgeIds, history.present.groups, commit],
  );

  const ungroup = useCallback(
    (groupId: string) => {
      commit((doc, prevGroups) => {
        const nextGroups = prevGroups.filter((g) => g.id !== groupId);
        return {
          doc,
          groups: nextGroups,
        };
      });
    },
    [commit],
  );

  const renameGroup = useCallback(
    (groupId: string, newName: string) => {
      const trimmed = newName.trim();
      if (!trimmed) return;
      commit((doc, prevGroups) => ({
        doc,
        groups: prevGroups.map((g) => (g.id === groupId ? { ...g, name: trimmed } : g)),
      }));
    },
    [commit],
  );

  const removeFromGroup = useCallback(
    (elementId: string) => {
      commit((doc, prevGroups) => ({
        doc,
        groups: prevGroups
          .map((g) => ({
            ...g,
            memberIds: g.memberIds.filter((id) => id !== elementId),
          }))
          .filter((g) => g.memberIds.length > 0),
      }));
    },
    [commit],
  );

  const moveGroup = useCallback(
    (groupId: string, delta: Position) => {
      if (delta.x === 0 && delta.y === 0) return;
      commit((doc, prevGroups) => {
        const targetGroup = prevGroups.find((g) => g.id === groupId);
        if (!targetGroup) return doc;

        const memberSet = new Set(targetGroup.memberIds);

        // 1. Translate member components
        const nextComponents = doc.components.map((c) => {
          if (!memberSet.has(c.id)) return c;
          const currentPos = c.visual?.position ?? { x: 0, y: 0 };
          return {
            ...c,
            visual: {
              ...c.visual,
              position: {
                x: currentPos.x + delta.x,
                y: currentPos.y + delta.y,
              },
              rotation: c.visual?.rotation ?? 0,
              label_visible: c.visual?.label_visible ?? true,
            },
          };
        });

        // 2. Translate member junctions
        const nextJunctions = doc.junctions.map((j) => {
          if (!memberSet.has(j.id)) return j;
          const currentPos = j.position ?? { x: 0, y: 0 };
          return {
            ...j,
            position: {
              x: currentPos.x + delta.x,
              y: currentPos.y + delta.y,
            },
          };
        });

        // 3. For internal wires (both endpoints in group): translate waypoints by delta.
        // For external wires (only one endpoint in group): do not translate waypoints (let dynamic routing adjust).
        const nextConnections = doc.connections.map((w) => {
          const sourceInGroup =
            w.source.kind === "terminal"
              ? memberSet.has(w.source.component_id)
              : memberSet.has(w.source.junction_id);
          const targetInGroup =
            w.target.kind === "terminal"
              ? memberSet.has(w.target.component_id)
              : memberSet.has(w.target.junction_id);

          const isInternal = sourceInGroup && targetInGroup;

          if (isInternal && w.waypoints && w.waypoints.length > 0) {
            return {
              ...w,
              waypoints: w.waypoints.map((wp) => ({
                x: wp.x + delta.x,
                y: wp.y + delta.y,
              })),
            };
          }
          return w;
        });

        return {
          doc: {
            ...doc,
            components: nextComponents,
            junctions: nextJunctions,
            connections: nextConnections,
          },
          groups: prevGroups,
        };
      });
    },
    [commit],
  );

  const selectGroup = useCallback(
    (groupId: string, shiftKey = false) => {
      const targetGroup = history.present.groups.find((g) => g.id === groupId);
      if (!targetGroup) return;

      const groupNodeIds = new Set<string>();
      const groupEdgeIds = new Set<string>();

      const doc = history.present.document;
      const compIds = new Set(doc.components.map((c) => c.id));
      const juncIds = new Set(doc.junctions.map((j) => j.id));
      const connIds = new Set(doc.connections.map((w) => w.id));

      for (const id of targetGroup.memberIds) {
        if (compIds.has(id) || juncIds.has(id)) {
          groupNodeIds.add(id);
        } else if (connIds.has(id)) {
          groupEdgeIds.add(id);
        }
      }

      if (shiftKey) {
        setSelectedNodeIds((prev) => {
          const next = new Set(prev);
          groupNodeIds.forEach((id) => {
            if (next.has(id)) next.delete(id);
            else next.add(id);
          });
          return next;
        });
        setSelectedEdgeIds((prev) => {
          const next = new Set(prev);
          groupEdgeIds.forEach((id) => {
            if (next.has(id)) next.delete(id);
            else next.add(id);
          });
          return next;
        });
      } else {
        setSelectedNodeIds(groupNodeIds);
        setSelectedEdgeIds(groupEdgeIds);
      }
    },
    [history.present.groups, history.present.document],
  );

  return {
    circuit: activeCircuit,
    groups,
    loadProject,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    selectedNodeIds,
    selectedEdgeIds,
    selectedComponentId,
    selectedJunctionId,
    selectedConnectionId,
    selectedGroupId,
    createGroup,
    ungroup,
    renameGroup,
    removeFromGroup,
    moveGroup,
    selectGroup,
    // Task 14D Phase 2:
    selectedAnalysisMode,
    setSelectedAnalysisMode,
    resetToAutoMode,
    detectedMode,
    recommendedMode,
    effectiveMode,
    classification,
    setTransientTimeGrid,
    resetTransientTimeGrid,
    snapTransientTimeGridToIntegerStep,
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
    setCommonAcFrequency,
    mutationVersion,
    getMutationVersion,
    getLastMutationSource,
    replaceDocumentIfVersionMatches,
    recordCommittedOpId,
    getCurrentOpId,
    getNextRedoOpId,
  };
}
