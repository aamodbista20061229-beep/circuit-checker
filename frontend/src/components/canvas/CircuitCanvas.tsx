import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import {
  Connection,
  ConnectionMode,
  OnEdgesChange,
  OnNodesChange,
  ReactFlow,
  ViewportPortal,
  useReactFlow,
  useViewport,
  Node,
} from "@xyflow/react";
import { Tooltip } from "../ui/Tooltip";
import { ComponentCatalogItem, ComponentParameters, ComponentType } from "../../types/workspace";
import { CircuitComponent, CircuitDocument, EndpointRef, Position, WireConnection } from "../../types/circuit";
import {
  getComponentDimensions,
  getEndpointPosition,
  projectCircuitToReactFlow,
  snapComponentCenterForTerminals,
  snapToGrid,
  toBackendType,
} from "../../utils/circuitAdapter";
import {
  closestPointOnSvgPath,
  createMarqueeBox,
  isBoxIntersectingMarquee,
  isSegmentIntersectingMarquee,
  screenToFlow,
  SCHEMATIC_GRID_SIZE,
} from "../../utils/canvasGeometry";
import { DotGridBackground } from "./DotGridBackground";
import {
  findWireCrossings,
  findSnapTarget,
  calculateOrthogonalRoute,
  simplifyWaypoints,
  getAllStraightSegments,
  buildOrthogonalSvgPath,
  getComponentObstacleBoxes,
  getWireAttachmentPoints,
  computeCircuitRouting,
  type OrthogonalRoutingResult,
  type SnapTargetResult,
} from "../../utils/wireGeometry";
import { SchematicSymbol } from "../symbols/SchematicSymbols";
import { COMPONENT_CATALOG } from "../../data/componentCatalog";
import { ComponentNode } from "./ComponentNode";
import {
  buildCanvasMenuItems,
  buildComponentMenuItems,
  buildJunctionMenuItems,
  buildMultiSelectionMenuItems,
  buildWireMenuItems,
  ContextMenu,
  type ContextMenuItem,
} from "./ContextMenu";
import { JunctionNode } from "./JunctionNode";
import { WireEdge } from "./WireEdge";
import type { MeasurementSnapshot } from "../../types/measurements";
import type { useMeasurementAnnotations } from "../../hooks/useMeasurementAnnotations";
import { resolveUniqueWireCurrent } from "../../utils/wireCurrent";
import { formatMeasurementAnnotation } from "../../utils/measurementFormat";
import {
  MeasurementAnnotation,
  type MeasurementAnnotationItem,
} from "./MeasurementAnnotation";
import { RenameNodeDialog } from "./RenameNodeDialog";
import type { RemoteCollaborator } from "../../services/collaborationWsService";
import { RemoteCursorsOverlay } from "./RemoteCursorsOverlay";
import { AgentDiffOverlay } from "./AgentDiffOverlay";
import type { AgentDiff } from "../../api/agentApi";

const nodeTypes = {
  circuitComponent: ComponentNode,
  circuitJunction: JunctionNode,
};

const edgeTypes = {
  circuitWire: WireEdge,
};

export type ManipulationSource = "node_drag" | "wire_draft";

export interface ActiveManipulationState {
  activeSources: ReadonlySet<ManipulationSource>;
  isManipulating: boolean;
  reason?: string;
}

export interface CircuitCanvasHandle {
  handleEscape: () => boolean;
  closeContextMenu: (options?: { restoreFocus?: boolean }) => void;
  focusCanvas: () => void;
}

interface CircuitCanvasProps {
  circuit: CircuitDocument;
  routingMap?: Map<string, OrthogonalRoutingResult>;
  unroutableConnectionIds?: ReadonlySet<string>;
  onActiveManipulationChange?: (state: ActiveManipulationState) => void;
  onContextMenuChange?: (isOpen: boolean) => void;
  selectedCatalogItem: ComponentCatalogItem | null;
  selectedComponentId: string | null;
  selectedJunctionId?: string | null;
  selectedConnectionId: string | null;
  selectedNodeIds?: ReadonlySet<string>;
  selectedEdgeIds?: ReadonlySet<string>;
  selectedParams?: ComponentParameters;
  activePlacementItem?: ComponentCatalogItem | null;
  placementRotation?: number;
  onSetPlacementRotation?: React.Dispatch<React.SetStateAction<number>>;
  onClearPlacementMode?: () => void;
  onSetPlacementItem?: (item: ComponentCatalogItem | null) => void;
  isPropertiesOpen?: boolean;
  onCloseProperties?: () => void;
  onOpenProperties?: () => void;
  onSelectNode: (id: string | null) => void;
  onSelectEdge: (id: string | null) => void;
  onSelectNodes?: (ids: ReadonlySet<string>) => void;
  onSelectEdges?: (ids: ReadonlySet<string>) => void;
  onSelectAll?: () => void;
  onCopySelection?: () => void;
  onPasteClipboard?: () => void;
  canPaste?: boolean;
  onPlaceComponent: (
    type: ComponentType,
    position: Position,
    idOverride?: string,
    selectOnPlace?: boolean,
    rotation?: number,
  ) => void;
  onPlaceGroundAttached?: (
    position: Position,
    rotation?: number,
    target?:
      | { kind: "terminal"; componentId: string; terminalId: string }
      | { kind: "junction"; junctionId: string }
      | { kind: "segment"; connectionId: string; position: Position }
      | null,
  ) => void;
  onSplitWireAndConnect?: (
    connectionId: string,
    position: Position,
    newEndpoint: EndpointRef,
  ) => { junctionId: string; branchWireId: string } | null;
  onAddJunction?: (position: Position) => string;
  onMoveComponent: (id: string, position: Position) => void;
  onMoveJunction: (id: string, position: Position) => void;
  onRotateComponent: (id: string, deltaDeg?: number, snap?: boolean) => void;
  onConnectEndpoints: (
    source: EndpointRef,
    target: EndpointRef,
    idOverride?: string,
    waypoints?: Position[],
  ) => void;
  onUpdateWireWaypoints?: (connectionId: string, waypoints: Position[]) => void;
  onDeleteComponent: (id: string) => void;
  onDeleteJunction: (id: string) => void;
  onDeleteConnection: (id: string) => void;
  onDeleteSelected?: (nodeIds: Set<string>, edgeIds: Set<string>) => void;
  onInsertJunctionOnWire: (connectionId: string, position: Position) => void;
  onUpdateParams?: (params: ComponentParameters) => void;
  onClearSelectedComponent?: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  smartAssistanceEnabled?: boolean;
  onCreateGroup?: () => void;
  onUngroup?: (groupId?: string) => void;
  measurementSnapshot?: MeasurementSnapshot | null;
  annotationState?: ReturnType<typeof useMeasurementAnnotations>;
  collaborators?: RemoteCollaborator[];
  agentDiff?: AgentDiff | null;
  onPointerMoveFlow?: (pos: { x: number; y: number } | null) => void;
  onSelectionChangeFlow?: (selectedIds: string[]) => void;
}

const CanvasControlsHUD: React.FC<{
  showGrid: boolean;
  onToggleGrid: () => void;
}> = ({ showGrid, onToggleGrid }) => {
  const { zoomIn, zoomOut, fitView, setViewport } = useReactFlow();
  const { zoom } = useViewport();
  const [zoomPercent, setZoomPercent] = useState(100);

  useEffect(() => {
    setZoomPercent(Math.round(zoom * 100));
  }, [zoom]);

  const handleResetZoom = useCallback(() => {
    setViewport({ x: 0, y: 0, zoom: 1 }, { duration: 250 });
  }, [setViewport]);

  const handleFitView = useCallback(() => {
    fitView({ duration: 250, padding: 0.2 });
  }, [fitView]);

  return (
    <div
      className="absolute bottom-4 left-4 z-20 flex items-center gap-1 p-1 border text-xs font-mono select-none"
      style={{
        borderRadius: "var(--radius-card)",
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
        boxShadow: "var(--shadow-panel)",
      }}
    >
      <Tooltip content="Zoom Out" shortcut="Ctrl+−" position="top">
        <button
          type="button"
          onClick={() => zoomOut({ duration: 150 })}
          className="w-7 h-7 flex items-center justify-center rounded-[var(--radius-control)] cb-ghost-btn"
          aria-label="Zoom Out"
        >
          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
        </button>
      </Tooltip>

      <Tooltip content="Reset Zoom to 100%" position="top">
        <button
          type="button"
          onClick={handleResetZoom}
          className="min-w-[44px] px-2 py-1 rounded-[var(--radius-control)] text-[11px] font-medium text-[var(--text-primary)] cb-ghost-btn"
          aria-label="Reset Zoom to 100%"
        >
          {zoomPercent}%
        </button>
      </Tooltip>

      <Tooltip content="Zoom In" shortcut="Ctrl++" position="top">
        <button
          type="button"
          onClick={() => zoomIn({ duration: 150 })}
          className="w-7 h-7 flex items-center justify-center rounded-[var(--radius-control)] cb-ghost-btn"
          aria-label="Zoom In"
        >
          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
        </button>
      </Tooltip>

      <div className="h-4 w-px mx-0.5" style={{ backgroundColor: "var(--border-subtle)" }} />

      <Tooltip content={showGrid ? "Hide Dots" : "Show Dots"} position="top">
        <button
          type="button"
          onClick={onToggleGrid}
          aria-pressed={showGrid}
          className="px-2 py-1 rounded-[var(--radius-control)] text-[11px] font-medium cb-ghost-btn"
          style={{ color: showGrid ? "var(--accent-primary)" : "var(--text-muted)" }}
        >
          Dots
        </button>
      </Tooltip>

      <div className="h-4 w-px mx-0.5" style={{ backgroundColor: "var(--border-subtle)" }} />

      <Tooltip content="Fit View" shortcut="Shift+1" position="top">
        <button
          type="button"
          onClick={handleFitView}
          className="w-7 h-7 flex items-center justify-center rounded-[var(--radius-control)] cb-ghost-btn"
          aria-label="Fit View"
        >
          <svg
            className="w-3.5 h-3.5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="15 3 21 3 21 9" />
            <polyline points="9 21 3 21 3 15" />
            <line x1="21" y1="3" x2="14" y2="10" />
            <line x1="3" y1="21" x2="10" y2="14" />
          </svg>
        </button>
      </Tooltip>

      <div className="h-4 w-px mx-0.5 hidden sm:block" style={{ backgroundColor: "var(--border-subtle)" }} />

      <Tooltip content="Engineering Grid" subtitle="Minor: 20px · Major: 100px" position="top">
        <div
          className="hidden sm:flex items-center px-2 py-1 text-[10px] rounded-[var(--radius-control)]"
          style={{
            backgroundColor: "var(--bg-elevated)",
            color: "var(--text-muted)",
          }}
        >
          Grid: 20px
        </div>
      </Tooltip>
    </div>
  );
};

export function getWireMidpoint(
  doc: CircuitDocument,
  wire: WireConnection,
): Position | null {
  const p1 = getEndpointPosition(doc, wire.source);
  const p2 = getEndpointPosition(doc, wire.target);
  if (!p1 || !p2) return null;
  const pts = [p1, ...(wire.waypoints ?? []), p2];
  if (pts.length === 2) {
    return { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  }
  let totalLen = 0;
  const dists: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const d = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    dists.push(d);
    totalLen += d;
  }
  let targetDist = totalLen / 2;
  for (let i = 0; i < dists.length; i++) {
    if (targetDist <= dists[i] || i === dists.length - 1) {
      const segLen = dists[i] || 1;
      const t = Math.max(0, Math.min(1, targetDist / segLen));
      return {
        x: pts[i].x + t * (pts[i + 1].x - pts[i].x),
        y: pts[i].y + t * (pts[i + 1].y - pts[i].y),
      };
    }
    targetDist -= dists[i];
  }
  return { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
}

export const CircuitCanvas = forwardRef<CircuitCanvasHandle, CircuitCanvasProps>(({
  circuit,
  routingMap,
  unroutableConnectionIds,
  onActiveManipulationChange,
  onContextMenuChange,
  selectedCatalogItem: _selectedCatalogItem,
  selectedComponentId,
  selectedJunctionId,
  selectedConnectionId,
  selectedNodeIds,
  selectedEdgeIds,
  selectedParams: _selectedParams,
  activePlacementItem,
  placementRotation = 0,
  onSetPlacementRotation,
  onClearPlacementMode,
  onSetPlacementItem,
  isPropertiesOpen: _isPropertiesOpen = false,
  onCloseProperties: _onCloseProperties,
  onOpenProperties,
  onSelectNode,
  onSelectEdge,
  onSelectNodes,
  onSelectEdges,
  onSelectAll,
  onCopySelection,
  onPasteClipboard,
  canPaste = false,
  onPlaceComponent,
  onPlaceGroundAttached,
  onSplitWireAndConnect,
  onAddJunction,
  onMoveComponent,
  onMoveJunction,
  onRotateComponent,
  onConnectEndpoints,
  onUpdateWireWaypoints: _onUpdateWireWaypoints,
  onDeleteComponent,
  onDeleteJunction,
  onDeleteConnection,
  onDeleteSelected,
  onInsertJunctionOnWire,
  onUpdateParams: _onUpdateParams,
  onClearSelectedComponent: _onClearSelectedComponent,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  smartAssistanceEnabled = true,
  onCreateGroup,
  onUngroup,
  measurementSnapshot,
  annotationState,
  collaborators,
  agentDiff,
  onPointerMoveFlow,
  onSelectionChangeFlow,
}, ref) => {
  const { screenToFlowPosition, getViewport, fitView, setNodes, setEdges } = useReactFlow();
  const [showGrid, setShowGrid] = useState(true);
  const canvasRef = useRef<HTMLElement | null>(null);
  const [activeTool, setActiveTool] = useState<"SELECT" | "WIRE">("SELECT");
  const [wireDraft, setWireDraft] = useState<{
    source: EndpointRef;
    startPoint: Position;
    waypoints: Position[];
  } | null>(null);
  const [activeCursorPos, setActiveCursorPos] = useState<Position | null>(null);
  const [activeSnapTarget, setActiveSnapTarget] = useState<SnapTargetResult | null>(null);

  const [dragPreview, setDragPreview] = useState<{ type: ComponentType; position: Position } | null>(null);
  const [placementPointerPos, setPlacementPointerPos] = useState<Position | null>(null);
  const [warningToast, setWarningToast] = useState<string | null>(null);
  const [renameNodeDialog, setRenameNodeDialog] = useState<{
    isOpen: boolean;
    anchor: string;
    memberTerminals: string[];
    currentName: string;
  } | null>(null);

  const [livePositions, setLivePositions] = useState<Record<string, Position>>({});
  const pendingPositionsRef = useRef<Map<string, Position>>(new Map());

  const activeSourcesRef = useRef<Set<ManipulationSource>>(new Set());
  const activeDragPointerIdRef = useRef<number | null>(null);
  const onActiveManipulationChangeRef = useRef(onActiveManipulationChange);

  // Synchronous active drag tracking and cancellation latch
  const activeDraggedNodeIdsRef = useRef<Set<string>>(new Set());
  const cancelledDragNodeIdsRef = useRef<Set<string>>(new Set());
  const contextMenuAnchorRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    onActiveManipulationChangeRef.current = onActiveManipulationChange;
  }, [onActiveManipulationChange]);

  const updateManipulationRegistry = useCallback(
    (action: "add" | "remove" | "clear", source?: ManipulationSource) => {
      if (action === "add" && source) {
        activeSourcesRef.current.add(source);
      } else if (action === "remove" && source) {
        activeSourcesRef.current.delete(source);
      } else if (action === "clear") {
        activeSourcesRef.current.clear();
      }

      const current = new Set(activeSourcesRef.current);
      const isManipulating = current.size > 0;
      let reason: string | undefined;
      if (current.has("node_drag")) {
        reason = "Finish moving the selected element before simulating.";
      } else if (current.has("wire_draft")) {
        reason = "Finish drawing the wire before simulating.";
      }

      onActiveManipulationChangeRef.current?.({
        activeSources: current,
        isManipulating,
        reason,
      });
    },
    [],
  );

  const updateWireDraft = useCallback(
    (
      draftOrFn:
        | {
            source: EndpointRef;
            startPoint: Position;
            waypoints: Position[];
          }
        | null
        | ((
            prev: {
              source: EndpointRef;
              startPoint: Position;
              waypoints: Position[];
            } | null,
          ) => {
            source: EndpointRef;
            startPoint: Position;
            waypoints: Position[];
          } | null),
    ) => {
      if (typeof draftOrFn !== "function") {
        if (draftOrFn !== null) {
          updateManipulationRegistry("add", "wire_draft");
        } else {
          updateManipulationRegistry("remove", "wire_draft");
        }
      }
      setWireDraft(draftOrFn);
    },
    [updateManipulationRegistry],
  );

  // Cancellation and recovery: pointercancel, window blur, and unmount
  useEffect(() => {
    const handlePointerCancel = (e: PointerEvent) => {
      if (activeSourcesRef.current.has("node_drag")) {
        if (activeDragPointerIdRef.current === null || activeDragPointerIdRef.current === e.pointerId) {
          // Do not clear cancelledDragNodeIdsRef prematurely if React Flow can still fire onNodeDragStop
          for (const id of activeDraggedNodeIdsRef.current) {
            cancelledDragNodeIdsRef.current.add(id);
          }
          activeDraggedNodeIdsRef.current.clear();
          setLivePositions({});
          pendingPositionsRef.current.clear();
          activeDragPointerIdRef.current = null;
          updateManipulationRegistry("remove", "node_drag");
        }
      }
    };

    const handleWindowBlur = () => {
      if (activeSourcesRef.current.has("node_drag")) {
        for (const id of activeDraggedNodeIdsRef.current) {
          cancelledDragNodeIdsRef.current.add(id);
        }
        activeDraggedNodeIdsRef.current.clear();
        setLivePositions({});
        pendingPositionsRef.current.clear();
        activeDragPointerIdRef.current = null;
        updateManipulationRegistry("remove", "node_drag");
      }
    };

    window.addEventListener("pointercancel", handlePointerCancel);
    window.addEventListener("blur", handleWindowBlur);

    return () => {
      window.removeEventListener("pointercancel", handlePointerCancel);
      window.removeEventListener("blur", handleWindowBlur);
    };
  }, [updateManipulationRegistry]);

  // Clean up any remaining manipulation state when unmounting
  useEffect(() => {
    return () => {
      cancelledDragNodeIdsRef.current.clear();
      activeDraggedNodeIdsRef.current.clear();
      pendingPositionsRef.current.clear();
      if (activeSourcesRef.current.size > 0) {
        activeSourcesRef.current.clear();
        onActiveManipulationChangeRef.current?.({
          activeSources: new Set(),
          isManipulating: false,
          reason: undefined,
        });
      }
    };
  }, []);

  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    items: ContextMenuItem[];
  } | null>(null);

  // Marquee Selection State (Shift + Drag)
  const [marqueeState, setMarqueeState] = useState<{
    startFlow: Position;
    currentFlow: Position;
  } | null>(null);
  const marqueeStateRef = useRef(marqueeState);
  marqueeStateRef.current = marqueeState;

  useEffect(() => {
    onContextMenuChange?.(contextMenu !== null);
  }, [contextMenu, onContextMenuChange]);
  // Fresh Refs for CircuitCanvasHandle to prevent stale closures
  const activePlacementItemRef = useRef(activePlacementItem);
  activePlacementItemRef.current = activePlacementItem;

  const wireDraftRef = useRef(wireDraft);
  wireDraftRef.current = wireDraft;

  const activeToolRef = useRef(activeTool);
  activeToolRef.current = activeTool;

  const contextMenuRef = useRef(contextMenu);
  contextMenuRef.current = contextMenu;

  const onClearPlacementModeRef = useRef(onClearPlacementMode);
  onClearPlacementModeRef.current = onClearPlacementMode;

  const onSelectNodesRef = useRef(onSelectNodes);
  onSelectNodesRef.current = onSelectNodes;

  const onSelectEdgesRef = useRef(onSelectEdges);
  onSelectEdgesRef.current = onSelectEdges;

  const onSelectNodeRef = useRef(onSelectNode);
  onSelectNodeRef.current = onSelectNode;

  const onSelectEdgeRef = useRef(onSelectEdge);
  onSelectEdgeRef.current = onSelectEdge;

  // Abort active node drag helper
  const abortActiveNodeDrag = useCallback(() => {
    setDragPreview(null);
    for (const id of activeDraggedNodeIdsRef.current) {
      cancelledDragNodeIdsRef.current.add(id);
    }
    activeDraggedNodeIdsRef.current.clear();
    setLivePositions({});
    pendingPositionsRef.current.clear();
    activeDragPointerIdRef.current = null;
    updateManipulationRegistry("remove", "node_drag");
  }, [updateManipulationRegistry]);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showWarning = useCallback((msg: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setWarningToast(msg);
    toastTimerRef.current = setTimeout(() => {
      setWarningToast(null);
    }, 3000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const effectiveNodeSelection = useMemo(() => {
    if (selectedNodeIds) return selectedNodeIds;
    if (selectedComponentId) return new Set([selectedComponentId]);
    if (selectedJunctionId) return new Set([selectedJunctionId]);
    return new Set<string>();
  }, [selectedNodeIds, selectedComponentId, selectedJunctionId]);

  const effectiveEdgeSelection = useMemo(() => {
    if (selectedEdgeIds) return selectedEdgeIds;
    if (selectedConnectionId) return new Set([selectedConnectionId]);
    return new Set<string>();
  }, [selectedEdgeIds, selectedConnectionId]);

  useEffect(() => {
    if (!onSelectionChangeFlow) return;
    const allSelectedIds = [
      ...Array.from(effectiveNodeSelection),
      ...Array.from(effectiveEdgeSelection),
    ];
    onSelectionChangeFlow(allSelectedIds);
  }, [effectiveNodeSelection, effectiveEdgeSelection, onSelectionChangeFlow]);

  const effectiveSelectionsRef = useRef({
    effectiveNodeSelection,
    effectiveEdgeSelection,
    selectedComponentId,
    selectedJunctionId,
    selectedConnectionId,
  });
  effectiveSelectionsRef.current = {
    effectiveNodeSelection,
    effectiveEdgeSelection,
    selectedComponentId,
    selectedJunctionId,
    selectedConnectionId,
  };

  // Imperative handle implementation
  useImperativeHandle(ref, () => ({
    closeContextMenu: ({ restoreFocus = true }: { restoreFocus?: boolean } = {}) => {
      if (!contextMenuRef.current) return;
      const anchor = contextMenuAnchorRef.current;
      setContextMenu(null);
      if (restoreFocus) {
        requestAnimationFrame(() => {
          if (anchor && anchor.isConnected && typeof anchor.focus === "function") {
            if (!anchor.hasAttribute("tabindex") && anchor.tagName !== "BUTTON" && anchor.tagName !== "INPUT") {
              anchor.setAttribute("tabindex", "-1");
            }
            anchor.focus();
          } else {
            canvasRef.current?.focus();
          }
        });
      }
    },
    focusCanvas: () => {
      canvasRef.current?.focus();
    },
    handleEscape: (): boolean => {
      // 1. Node Drag Cancellation
      if (activeSourcesRef.current.has("node_drag")) {
        abortActiveNodeDrag();
        return true;
      }

      // 2. Component Placement Cancellation
      if (activePlacementItemRef.current) {
        onClearPlacementModeRef.current?.();
        return true;
      }

      // 3. Wire Draft Cancellation
      if (wireDraftRef.current) {
        updateWireDraft(null);
        return true;
      }

      // 4. Return Active Tool to Select
      if (activeToolRef.current === "WIRE") {
        setActiveTool("SELECT");
        return true;
      }

      // 5. Canvas Selection Clearing
      const sel = effectiveSelectionsRef.current;
      if (
        sel.effectiveNodeSelection.size > 0 ||
        sel.effectiveEdgeSelection.size > 0 ||
        sel.selectedComponentId ||
        sel.selectedJunctionId ||
        sel.selectedConnectionId
      ) {
        onSelectNodesRef.current?.(new Set());
        onSelectEdgesRef.current?.(new Set());
        onSelectNodeRef.current?.(null);
        onSelectEdgeRef.current?.(null);
        return true;
      }

      return false;
    },
  }), [abortActiveNodeDrag, updateWireDraft]);

  const effectiveCircuit = useMemo<CircuitDocument>(() => {
    if (Object.keys(livePositions).length === 0) return circuit;
    return {
      ...circuit,
      components: circuit.components.map((c) => {
        const live = livePositions[c.id];
        return live ? ({ ...c, visual: { ...c.visual, position: live } } as CircuitComponent) : c;
      }),
      junctions: circuit.junctions.map((j) => {
        const live = livePositions[j.id];
        return live ? { ...j, position: live } : j;
      }),
    };
  }, [circuit, livePositions]);

  const routingState = useMemo(() => {
    if (Object.keys(livePositions).length === 0 && routingMap) {
      return {
        routingMap,
        unroutableConnectionIds: unroutableConnectionIds ?? new Set<string>(),
        allStraightSegments: getAllStraightSegments(effectiveCircuit),
      };
    }
    return computeCircuitRouting(effectiveCircuit);
  }, [effectiveCircuit, livePositions, routingMap, unroutableConnectionIds]);

  const crossingBridges = useMemo(
    () => findWireCrossings(effectiveCircuit, effectiveEdgeSelection, routingState.allStraightSegments),
    [effectiveCircuit, effectiveEdgeSelection, routingState.allStraightSegments],
  );

  const allStraightSegments = routingState.allStraightSegments;

  const getSafeFlowPosition = useCallback(
    (clientX?: number, clientY?: number): Position => {
      const cx = typeof clientX === "number" && Number.isFinite(clientX) ? clientX : 0;
      const cy = typeof clientY === "number" && Number.isFinite(clientY) ? clientY : 0;
      try {
        const pos = screenToFlowPosition({ x: cx, y: cy });
        if (Number.isFinite(pos?.x) && Number.isFinite(pos?.y)) {
          return pos;
        }
      } catch {
        // fallback to raw client coordinates if React Flow's container layout is not initialized (e.g. in test environments)
      }
      return { x: cx, y: cy };
    },
    [screenToFlowPosition],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      const flowPos = getSafeFlowPosition(e.clientX, e.clientY);
      setActiveCursorPos(flowPos);
      onPointerMoveFlow?.(flowPos);

      // Handle active marquee drag
      if (marqueeStateRef.current) {
        setMarqueeState((prev) => (prev ? { ...prev, currentFlow: flowPos } : null));
        return;
      }

      if (activeTool === "WIRE" || activePlacementItem) {
        const snap = findSnapTarget(flowPos, effectiveCircuit, allStraightSegments, 15, SCHEMATIC_GRID_SIZE);
        setActiveSnapTarget(snap);
      } else {
        setActiveSnapTarget(null);
      }

      if (activePlacementItem) {
        setPlacementPointerPos(flowPos);
      }
    },
    [activePlacementItem, activeTool, effectiveCircuit, allStraightSegments, getSafeFlowPosition],
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      // Shift + PointerDown on canvas pane starts Marquee Selection
      if (e.shiftKey && e.button === 0 && !activePlacementItem && activeTool !== "WIRE") {
        const target = e.target as HTMLElement | null;
        const isPane = target?.classList.contains("react-flow__pane") || target?.closest(".react-flow__pane");
        if (isPane) {
          const flowPos = getSafeFlowPosition(e.clientX, e.clientY);
          setMarqueeState({
            startFlow: flowPos,
            currentFlow: flowPos,
          });
        }
      }
    },
    [activePlacementItem, activeTool, getSafeFlowPosition],
  );

  const handlePointerUp = useCallback(
    () => {
      if (marqueeStateRef.current) {
        const m = marqueeStateRef.current;
        const box = createMarqueeBox(m.startFlow, m.currentFlow);
        const width = box.maxX - box.minX;
        const height = box.maxY - box.minY;

        // If drag was meaningful (> 4px)
        if (width > 4 || height > 4) {
          const selectedNodes = new Set<string>();
          const selectedEdges = new Set<string>();

          // Check components
          for (const c of effectiveCircuit.components) {
            const pos = c.visual?.position ?? { x: 0, y: 0 };
            const compW = c.type === "ground" ? 40 : 80;
            const compH = 40;
            const elemBox = {
              minX: pos.x - compW / 2,
              minY: pos.y - compH / 2,
              maxX: pos.x + compW / 2,
              maxY: pos.y + compH / 2,
            };
            if (isBoxIntersectingMarquee(elemBox, box)) {
              selectedNodes.add(c.id);
            }
          }

          // Check junctions
          for (const j of effectiveCircuit.junctions) {
            const pos = j.position ?? { x: 0, y: 0 };
            const juncBox = {
              minX: pos.x - 8,
              minY: pos.y - 8,
              maxX: pos.x + 8,
              maxY: pos.y + 8,
            };
            if (isBoxIntersectingMarquee(juncBox, box)) {
              selectedNodes.add(j.id);
            }
          }

          // Check wires (any orthogonal segment intersecting the marquee box)
          for (const seg of allStraightSegments) {
            if (isSegmentIntersectingMarquee({ x: seg.x1, y: seg.y1 }, { x: seg.x2, y: seg.y2 }, box)) {
              selectedEdges.add(seg.connectionId);
            }
          }

          if (onSelectNodes && onSelectEdges) {
            onSelectNodes(selectedNodes);
            onSelectEdges(selectedEdges);
          }
        }

        setMarqueeState(null);
      }
    },
    [effectiveCircuit, allStraightSegments, onSelectNodes, onSelectEdges],
  );

  const handlePointerLeave = useCallback(() => {
    setPlacementPointerPos(null);
    setActiveCursorPos(null);
    setActiveSnapTarget(null);
    onPointerMoveFlow?.(null);
  }, []);

  // Deterministic drag-stop reconciliation: clear pending positions when circuit state reflects them
  useEffect(() => {
    for (const [id, expectedPos] of pendingPositionsRef.current.entries()) {
      const comp = circuit.components.find((c) => c.id === id);
      const junc = circuit.junctions.find((j) => j.id === id);
      const actualPos = comp?.visual?.position ?? junc?.position;
      if (actualPos && actualPos.x === expectedPos.x && actualPos.y === expectedPos.y) {
        pendingPositionsRef.current.delete(id);
      }
    }
  }, [circuit]);

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  const { nodes, edges } = useMemo(() => {
    const projected = projectCircuitToReactFlow(
      effectiveCircuit,
      effectiveNodeSelection,
      effectiveEdgeSelection,
      routingState.routingMap,
    );
    return {
      ...projected,
      nodes: projected.nodes.map((n) => {
        const pending = pendingPositionsRef.current.get(n.id);
        if (pending) {
          return { ...n, position: pending };
        }
        if (livePositions[n.id]) {
          return { ...n, position: livePositions[n.id] };
        }
        return n;
      }),
    };
  }, [effectiveCircuit, effectiveNodeSelection, effectiveEdgeSelection, livePositions, routingState.routingMap]);


  const junctionIds = useMemo(
    () => new Set(circuit.junctions.map((j) => j.id)),
    [circuit.junctions],
  );

  const openParameterEditorFor = useCallback(
    (componentId: string) => {
      if (!componentId || junctionIds.has(componentId)) return;
      onSelectNode(componentId);
      if (onOpenProperties) {
        onOpenProperties();
      }
      setTimeout(() => {
        if (typeof document !== "undefined") {
          const input = document.getElementById("cb-prop-primary-val") as HTMLInputElement | null;
          if (input) {
            input.focus();
            input.select();
          }
        }
      }, 30);
    },
    [junctionIds, onSelectNode, onOpenProperties],
  );

  const handleDragOver = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      const rawType = e.dataTransfer.getData("application/circuit-component") as ComponentType;
      if (rawType) {
        const flowPos = getSafeFlowPosition(e.clientX, e.clientY);
        // Free dragging: preview follows cursor freely without forcing onto grid during drag
        setDragPreview({ type: rawType, position: flowPos });
      }
    },
    [getSafeFlowPosition],
  );

  const handleDragLeave = useCallback(() => {
    setDragPreview(null);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const rawType = e.dataTransfer.getData("application/circuit-component") as ComponentType;
      setDragPreview(null);
      if (!rawType) return;
      const flowPos = getSafeFlowPosition(e.clientX, e.clientY);
      // Always snap strictly on drop/release to valid terminal-aligned logical dots
      const pos = snapComponentCenterForTerminals(toBackendType(rawType), flowPos, 0, SCHEMATIC_GRID_SIZE);
      onPlaceComponent(rawType, pos);
    },
    [getSafeFlowPosition, onPlaceComponent],
  );

  const handleConnect = useCallback(
    (conn: Connection) => {
      if (!conn.source || !conn.target) return;
      const sourceRef: EndpointRef = junctionIds.has(conn.source)
        ? { kind: "junction", junction_id: conn.source }
        : { kind: "terminal", component_id: conn.source, terminal_id: conn.sourceHandle ?? "" };
      const targetRef: EndpointRef = junctionIds.has(conn.target)
        ? { kind: "junction", junction_id: conn.target }
        : { kind: "terminal", component_id: conn.target, terminal_id: conn.targetHandle ?? "" };
      onConnectEndpoints(sourceRef, targetRef);
    },
    [junctionIds, onConnectEndpoints],
  );

  /**
   * Resolve the actual clicked position on a wire, in flow coordinates.
   *
   * Pointer coordinates are converted with the current pane rect and viewport
   * transform, then projected onto the rendered edge path. This removes the
   * gap between the pointer and the visible stroke when the click lands inside
   * React Flow's wider edge interaction area.
   */
  const resolveEdgeInsertionPoint = useCallback(
    (event: React.MouseEvent, edgeId: string): Position => {
      const rect = canvasRef.current?.getBoundingClientRect();
      const viewport = getViewport();
      const pointer = { x: event.clientX, y: event.clientY };
      const flowPoint = rect
        ? screenToFlow(pointer, rect, viewport)
        : getSafeFlowPosition(pointer.x, pointer.y);

      const target = event.target instanceof Element ? event.target : null;
      let path =
        target
          ?.closest(".react-flow__edge")
          ?.querySelector<SVGPathElement>(".react-flow__edge-path") ?? null;

      if (!path && typeof document !== "undefined") {
        const escapedId =
          typeof CSS !== "undefined" && typeof CSS.escape === "function"
            ? CSS.escape(edgeId)
            : edgeId;
        path = document.querySelector<SVGPathElement>(
          `[data-id="${escapedId}"] .react-flow__edge-path`,
        );
      }

      let projected = flowPoint;
      if (path && typeof path.getTotalLength === "function") {
        try {
          projected = closestPointOnSvgPath(path, flowPoint);
        } catch {
          projected = flowPoint;
        }
      }

      return snapToGrid(projected, 20);
    },
    [getViewport, screenToFlowPosition],
  );

  const handleNodesChange: OnNodesChange = useCallback(
    (changes) => {
      const changesList = Array.isArray(changes) ? changes : (changes ? [changes] : []);

      // Filter out position changes for latched/cancelled nodes
      const nonCancelledChanges = changesList.filter((ch) => {
        if (ch.type === "position" && cancelledDragNodeIdsRef.current.has(ch.id)) {
          return false;
        }
        return true;
      });

      const hasPositionChange = nonCancelledChanges.some((ch) => ch.type === "position" && ch.position);
      if (hasPositionChange && !activeSourcesRef.current.has("node_drag")) {
        updateManipulationRegistry("add", "node_drag");
      }

      setLivePositions((prev) => {
        let next: Record<string, Position> | null = null;
        for (const ch of nonCancelledChanges) {
          if (ch.type === "position" && ch.position) {
            if (!next) next = { ...prev };
            next[ch.id] = ch.position;
            activeDraggedNodeIdsRef.current.add(ch.id);
          }
        }
        return next ?? prev;
      });

      if (onSelectNodes) {
        let hasSelectChange = false;
        const nextSelected = new Set(effectiveNodeSelection);
        for (const ch of changesList) {
          if (ch.type === "select") {
            hasSelectChange = true;
            if (ch.selected) {
              nextSelected.add(ch.id);
            } else {
              nextSelected.delete(ch.id);
            }
          }
        }
        if (hasSelectChange) {
          onSelectNodes(nextSelected);
        }
      }
    },
    [onSelectNodes, effectiveNodeSelection, updateManipulationRegistry],
  );

  const handleEdgesChange: OnEdgesChange = useCallback(
    (changes) => {
      const changesList = Array.isArray(changes) ? changes : (changes ? [changes] : []);
      if (onSelectEdges) {
        let hasSelectChange = false;
        const nextSelected = new Set(effectiveEdgeSelection);
        for (const ch of changesList) {
          if (ch.type === "select") {
            hasSelectChange = true;
            if (ch.selected) {
              nextSelected.add(ch.id);
            } else {
              nextSelected.delete(ch.id);
            }
          }
        }
        if (hasSelectChange) {
          onSelectEdges(nextSelected);
        }
      }
    },
    [onSelectEdges, effectiveEdgeSelection],
  );

  const handleNodeDragStop = useCallback(
    (_: unknown, node: Node) => {
      activeDragPointerIdRef.current = null;

      // Check if this node was cancelled via Escape, pointerCancel, or blur
      if (cancelledDragNodeIdsRef.current.has(node.id)) {
        cancelledDragNodeIdsRef.current.delete(node.id);
        if (cancelledDragNodeIdsRef.current.size === 0) {
          activeDraggedNodeIdsRef.current.clear();
        }
        updateManipulationRegistry("remove", "node_drag");
        setLivePositions((prev) => {
          if (!(node.id in prev)) return prev;
          const next = { ...prev };
          delete next[node.id];
          return next;
        });
        pendingPositionsRef.current.delete(node.id);
        // Safely discard: do NOT commit position to circuit document
        return;
      }

      activeDraggedNodeIdsRef.current.delete(node.id);
      updateManipulationRegistry("remove", "node_drag");
      setLivePositions((prev) => {
        if (!(node.id in prev)) return prev;
        const next = { ...prev };
        delete next[node.id];
        return next;
      });
      if (junctionIds.has(node.id)) {
        const pos = snapToGrid(node.position, SCHEMATIC_GRID_SIZE);
        pendingPositionsRef.current.set(node.id, pos);
        onMoveJunction(node.id, pos);
      } else {
        const comp = circuit.components.find((c) => c.id === node.id);
        const pos = comp
          ? snapComponentCenterForTerminals(
            comp.type,
            node.position,
            comp.visual?.rotation ?? 0,
            SCHEMATIC_GRID_SIZE,
          )
          : snapToGrid(node.position, SCHEMATIC_GRID_SIZE);
        pendingPositionsRef.current.set(node.id, pos);
        onMoveComponent(node.id, pos);
      }
    },
    [junctionIds, circuit.components, onMoveJunction, onMoveComponent, updateManipulationRegistry],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable ||
        target?.closest?.("[contenteditable='true']")
      ) {
        return;
      }
      // A context menu owns the keyboard while open (arrow navigation,
      // action activation) so canvas shortcuts must not fire.
      if (contextMenu) return;

      // Tool switches: L = Wire Mode, V = Select Mode
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "g") {
        e.preventDefault();
        if (e.shiftKey) {
          onUngroup?.();
        } else {
          onCreateGroup?.();
        }
        return;
      }

      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        const k = e.key.toLowerCase();
        if (k === "l") {
          e.preventDefault();
          if (activePlacementItem && onClearPlacementMode) {
            onClearPlacementMode();
          }
          setActiveTool("WIRE");
          updateWireDraft(null);
          setActiveSnapTarget(null);
          return;
        }
        if (k === "v") {
          e.preventDefault();
          setActiveTool("SELECT");
          updateWireDraft(null);
          return;
        }
        if (k === "w" || k === "h") {
          if (activePlacementItem && onClearPlacementMode) {
            onClearPlacementMode();
          }
        }
      }

      // Number keys 1-7, 0 for component placement
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && onSetPlacementItem) {
        const keyMap: Record<string, ComponentType> = {
          "1": "RESISTOR",
          "2": "CAPACITOR",
          "3": "INDUCTOR",
          "4": "DC_VOLTAGE_SOURCE",
          "5": "AC_VOLTAGE_SOURCE",
          "6": "DC_CURRENT_SOURCE",
          "7": "AC_CURRENT_SOURCE",
          "0": "GROUND",
        };
        if (e.key in keyMap) {
          e.preventDefault();
          const targetType = keyMap[e.key];
          const item = COMPONENT_CATALOG.find((c) => c.type === targetType) ?? null;
          if (item) {
            onSetPlacementItem(item);
          }
          return;
        }
      }

      if (
        e.key.toLowerCase() === "g" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey
      ) {
        e.preventDefault();
        setShowGrid((v) => !v);
        return;
      }
      const isEdit =
        e.key.toLowerCase() === "e" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey;

      if (isEdit) {
        if (selectedComponentId && !junctionIds.has(selectedComponentId)) {
          e.preventDefault();
          openParameterEditorFor(selectedComponentId);
          return;
        }
      }

      const isCopy =
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        (e.key.toLowerCase() === "c" || e.code === "KeyC");

      if (isCopy) {
        const hasSelection =
          effectiveNodeSelection.size > 0 ||
          effectiveEdgeSelection.size > 0 ||
          Boolean(selectedComponentId) ||
          Boolean(selectedJunctionId) ||
          Boolean(selectedConnectionId);

        if (hasSelection && onCopySelection) {
          e.preventDefault();
          onCopySelection();
        }
        return;
      }

      const isPaste =
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        (e.key.toLowerCase() === "v" || e.code === "KeyV");

      if (isPaste) {
        if (canPaste && onPasteClipboard) {
          e.preventDefault();
          onPasteClipboard();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) onRedo();
        else onUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        onRedo();
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        const totalSelectedNodes = effectiveNodeSelection.size;
        const totalSelectedEdges = effectiveEdgeSelection.size;
        const totalSelected = totalSelectedNodes + totalSelectedEdges;

        if (totalSelected === 0) return;

        if (totalSelected === 1) {
          if (effectiveEdgeSelection.size === 1) {
            const edgeId = Array.from(effectiveEdgeSelection)[0];
            e.preventDefault();
            onDeleteConnection(edgeId);
          } else if (effectiveNodeSelection.size === 1) {
            const nodeId = Array.from(effectiveNodeSelection)[0];
            e.preventDefault();
            if (junctionIds.has(nodeId)) {
              onDeleteJunction(nodeId);
            } else {
              onDeleteComponent(nodeId);
            }
          } else if (selectedConnectionId) {
            e.preventDefault();
            onDeleteConnection(selectedConnectionId);
          } else if (selectedJunctionId) {
            e.preventDefault();
            onDeleteJunction(selectedJunctionId);
          } else if (selectedComponentId) {
            e.preventDefault();
            onDeleteComponent(selectedComponentId);
          }
          return;
        }

        const totalComponents = circuit.components.length;
        const totalJunctions = circuit.junctions.length;
        const totalConnections = circuit.connections.length;
        const totalDeletable = totalComponents + totalJunctions + totalConnections;

        const isEntireCircuitSelected =
          totalDeletable > 1 &&
          circuit.components.every((c) => effectiveNodeSelection.has(c.id)) &&
          circuit.junctions.every((j) => effectiveNodeSelection.has(j.id)) &&
          circuit.connections.every((w) => effectiveEdgeSelection.has(w.id));

        if (isEntireCircuitSelected) {
          e.preventDefault();
          showWarning("All elements are selected. Deselect some elements before deleting.");
          return;
        }

        if (totalSelected > 1) {
          e.preventDefault();
          if (onDeleteSelected) {
            onDeleteSelected(new Set(effectiveNodeSelection), new Set(effectiveEdgeSelection));
          }
          return;
        }
      } else if (
        e.key.toLowerCase() === "r" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        e.preventDefault();
        const deltaDeg = e.shiftKey ? -90 : 90;
        if (activePlacementItem && onSetPlacementRotation) {
          onSetPlacementRotation((prev) => ((prev + deltaDeg) % 360 + 360) % 360);
          return;
        }
        if (selectedComponentId) {
          onRotateComponent(selectedComponentId, deltaDeg, true);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activePlacementItem,
    placementRotation,
    onSetPlacementRotation,
    onClearPlacementMode,
    onSetPlacementItem,
    onOpenProperties,
    effectiveNodeSelection,
    effectiveEdgeSelection,
    selectedComponentId,
    selectedJunctionId,
    selectedConnectionId,
    canPaste,
    onSelectAll,
    onCopySelection,
    onPasteClipboard,
    onDeleteComponent,
    onDeleteJunction,
    onDeleteConnection,
    onDeleteSelected,
    onRotateComponent,
    onUndo,
    onRedo,
    contextMenu,
    wireDraft,
    activeTool,
    setNodes,
    setEdges,
    updateWireDraft,
    updateManipulationRegistry,
  ]);

  const isEmpty = circuit.components.length === 0 && circuit.junctions.length === 0;

  return (
    <main
      ref={canvasRef}
      tabIndex={0}
      data-testid="circuit-canvas-main"
      data-active-tool={activeTool}
      data-active-placement={activePlacementItem ? activePlacementItem.type : undefined}
      className="flex-1 h-full w-full relative overflow-hidden select-none outline-none"
      style={{ backgroundColor: "var(--canvas-bg)" }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerLeave}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        nodeOrigin={[0.5, 0.5]}
        connectionMode={ConnectionMode.Loose}
        onNodesChange={handleNodesChange}
        onEdgesChange={handleEdgesChange}
        onConnect={handleConnect}
        onNodeDragStart={(e, node, nodes) => {
          cancelledDragNodeIdsRef.current.clear();
          activeDraggedNodeIdsRef.current.clear();
          if (nodes && nodes.length > 0) {
            for (const n of nodes) activeDraggedNodeIdsRef.current.add(n.id);
          } else if (node?.id) {
            activeDraggedNodeIdsRef.current.add(node.id);
          }
          if (e && "pointerId" in e && typeof (e as unknown as { pointerId: unknown }).pointerId === "number") {
            activeDragPointerIdRef.current = (e as unknown as { pointerId: number }).pointerId;
          }
          updateManipulationRegistry("add", "node_drag");
        }}
        onNodeDragStop={handleNodeDragStop}
        onNodeClick={(e, node) => {
          if (e.ctrlKey || e.metaKey) return;
          if (e.shiftKey) {
            e.stopPropagation();
            if (onSelectNodes) {
              const next = new Set(effectiveNodeSelection);
              if (next.has(node.id)) next.delete(node.id);
              else next.add(node.id);
              onSelectNodes(next);
            }
            return;
          }
          if (activeTool === "WIRE") {
            const flowPos = getSafeFlowPosition(e.clientX, e.clientY);
            const snap = findSnapTarget(flowPos, effectiveCircuit, allStraightSegments, 20, SCHEMATIC_GRID_SIZE);
            if (snap.target.kind === "terminal" || snap.target.kind === "junction") {
              const clickedEndpoint: EndpointRef =
                snap.target.kind === "terminal"
                  ? { kind: "terminal", component_id: snap.target.componentId, terminal_id: snap.target.terminalId }
                  : { kind: "junction", junction_id: snap.target.junctionId };

              if (!wireDraft) {
                updateWireDraft({
                  source: clickedEndpoint,
                  startPoint: snap.point,
                  waypoints: [],
                });
                return;
              } else {
                // Complete wire
                const prevPt = wireDraft.waypoints.length > 0
                  ? wireDraft.waypoints[wireDraft.waypoints.length - 1]
                  : wireDraft.startPoint;
                const legWaypoints = calculateOrthogonalRoute(prevPt, snap.point);
                const fullWaypoints = simplifyWaypoints([...wireDraft.waypoints, ...legWaypoints]);
                onConnectEndpoints(wireDraft.source, clickedEndpoint, undefined, fullWaypoints);
                updateWireDraft(null);
                return;
              }
            }
          }

          if (activePlacementItem && onClearPlacementMode) {
            onClearPlacementMode();
          }
          onSelectNode(node.id);
          onSelectEdge(null);
        }}
        onNodeDoubleClick={(e, node) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey) return;
          if (activeTool === "WIRE") return;
          if (activePlacementItem && onClearPlacementMode) {
            onClearPlacementMode();
          }
          openParameterEditorFor(node.id);
        }}
        onEdgeClick={(e, edge) => {
          if (e.ctrlKey || e.metaKey) return;
          if (e.shiftKey) {
            e.stopPropagation();
            if (onSelectEdges) {
              const next = new Set(effectiveEdgeSelection);
              if (next.has(edge.id)) next.delete(edge.id);
              else next.add(edge.id);
              onSelectEdges(next);
            }
            return;
          }
          if (activeTool === "WIRE") {
            const flowPos = getSafeFlowPosition(e.clientX, e.clientY);
            const snap = findSnapTarget(flowPos, effectiveCircuit, allStraightSegments, 20, SCHEMATIC_GRID_SIZE);
            if (snap.target.kind === "segment") {
              const segTarget = snap.target;
              if (!wireDraft) {
                // Click on wire segment to start wiring: split wire at snap.point and use junction as start
                const newJId = onAddJunction ? onAddJunction(snap.point) : `junc_${Date.now()}`;
                onInsertJunctionOnWire(segTarget.connectionId, snap.point);
                updateWireDraft({
                  source: { kind: "junction", junction_id: newJId },
                  startPoint: snap.point,
                  waypoints: [],
                });
                return;
              } else {
                // Complete wire on wire segment: split wire at snap.point with junction and connect wire draft to it
                const prevPt = wireDraft.waypoints.length > 0
                  ? wireDraft.waypoints[wireDraft.waypoints.length - 1]
                  : wireDraft.startPoint;
                const legWaypoints = calculateOrthogonalRoute(prevPt, snap.point);
                const fullWaypoints = simplifyWaypoints([...wireDraft.waypoints, ...legWaypoints]);
                if (onSplitWireAndConnect) {
                  onSplitWireAndConnect(segTarget.connectionId, snap.point, wireDraft.source);
                } else {
                  const newJId = onAddJunction ? onAddJunction(snap.point) : `junc_${Date.now()}`;
                  onInsertJunctionOnWire(segTarget.connectionId, snap.point);
                  onConnectEndpoints(wireDraft.source, { kind: "junction", junction_id: newJId }, undefined, fullWaypoints);
                }
                updateWireDraft(null);
                return;
              }
            }
          }

          if (activePlacementItem) {
            if (activePlacementItem.type === "GROUND" && onPlaceGroundAttached) {
              const flowPos = resolveEdgeInsertionPoint(e, edge.id);
              onPlaceGroundAttached(flowPos, placementRotation ?? 0, {
                kind: "segment",
                connectionId: edge.id,
                position: flowPos,
              });
              return;
            }
            if (onClearPlacementMode) {
              onClearPlacementMode();
            }
          }
          onSelectEdge(edge.id);
          onSelectNode(null);
        }}
        onPaneClick={(e) => {
          if (activeTool === "WIRE") {
            const flowPos = getSafeFlowPosition(e.clientX, e.clientY);
            const snap = findSnapTarget(flowPos, effectiveCircuit, allStraightSegments, 15, SCHEMATIC_GRID_SIZE);

            if (!wireDraft) {
              if (snap.target.kind === "terminal") {
                updateWireDraft({
                  source: { kind: "terminal", component_id: snap.target.componentId, terminal_id: snap.target.terminalId },
                  startPoint: snap.point,
                  waypoints: [],
                });
              } else if (snap.target.kind === "junction") {
                updateWireDraft({
                  source: { kind: "junction", junction_id: snap.target.junctionId },
                  startPoint: snap.point,
                  waypoints: [],
                });
              } else if (snap.target.kind === "segment") {
                const segTarget = snap.target;
                const newJId = onAddJunction ? onAddJunction(snap.point) : `junc_${Date.now()}`;
                onInsertJunctionOnWire(segTarget.connectionId, snap.point);
                updateWireDraft({
                  source: { kind: "junction", junction_id: newJId },
                  startPoint: snap.point,
                  waypoints: [],
                });
              } else {
                // Click on empty grid in Wire Mode: start draft from a new junction at this grid point
                const newJId = onAddJunction ? onAddJunction(snap.point) : `junc_${Date.now().toString(36)}`;
                updateWireDraft({
                  source: { kind: "junction", junction_id: newJId },
                  startPoint: snap.point,
                  waypoints: [],
                });
              }
              return;
            } else {
              // We have an active draft
              if (snap.target.kind === "terminal" || snap.target.kind === "junction") {
                const targetRef: EndpointRef =
                  snap.target.kind === "terminal"
                    ? { kind: "terminal", component_id: snap.target.componentId, terminal_id: snap.target.terminalId }
                    : { kind: "junction", junction_id: snap.target.junctionId };
                const prevPt = wireDraft.waypoints.length > 0
                  ? wireDraft.waypoints[wireDraft.waypoints.length - 1]
                  : wireDraft.startPoint;
                const legWaypoints = calculateOrthogonalRoute(prevPt, snap.point);
                const fullWaypoints = simplifyWaypoints([...wireDraft.waypoints, ...legWaypoints]);
                onConnectEndpoints(wireDraft.source, targetRef, undefined, fullWaypoints);
                updateWireDraft(null);
                return;
              } else if (snap.target.kind === "segment") {
                const segTarget = snap.target;
                const prevPt = wireDraft.waypoints.length > 0
                  ? wireDraft.waypoints[wireDraft.waypoints.length - 1]
                  : wireDraft.startPoint;
                const legWaypoints = calculateOrthogonalRoute(prevPt, snap.point);
                const fullWaypoints = simplifyWaypoints([...wireDraft.waypoints, ...legWaypoints]);
                if (onSplitWireAndConnect) {
                  onSplitWireAndConnect(segTarget.connectionId, snap.point, wireDraft.source);
                } else {
                  const newJId = onAddJunction ? onAddJunction(snap.point) : `junc_${Date.now()}`;
                  onInsertJunctionOnWire(segTarget.connectionId, snap.point);
                  onConnectEndpoints(wireDraft.source, { kind: "junction", junction_id: newJId }, undefined, fullWaypoints);
                }
                updateWireDraft(null);
                return;
              } else {
                // Click on empty grid: add intermediate waypoint
                const prevPt = wireDraft.waypoints.length > 0
                  ? wireDraft.waypoints[wireDraft.waypoints.length - 1]
                  : wireDraft.startPoint;
                const legWaypoints = calculateOrthogonalRoute(prevPt, snap.point);
                const nextWaypoints = simplifyWaypoints([
                  ...wireDraft.waypoints,
                  ...legWaypoints,
                  snap.point,
                ]);
                updateWireDraft({
                  ...wireDraft,
                  waypoints: nextWaypoints,
                });
                return;
              }
            }
          }

          if (activePlacementItem) {
            const flowPos = getSafeFlowPosition(e.clientX, e.clientY);
            const rot = placementRotation ?? 0;
            const snap = findSnapTarget(flowPos, effectiveCircuit, allStraightSegments, 15, SCHEMATIC_GRID_SIZE);

            if (activePlacementItem.type === "GROUND" && onPlaceGroundAttached) {
              if (snap.target.kind === "terminal") {
                onPlaceGroundAttached(snap.point, rot, {
                  kind: "terminal",
                  componentId: snap.target.componentId,
                  terminalId: snap.target.terminalId,
                });
                return;
              } else if (snap.target.kind === "junction") {
                onPlaceGroundAttached(snap.point, rot, {
                  kind: "junction",
                  junctionId: snap.target.junctionId,
                });
                return;
              } else if (snap.target.kind === "segment") {
                onPlaceGroundAttached(snap.point, rot, {
                  kind: "segment",
                  connectionId: snap.target.connectionId,
                  position: snap.point,
                });
                return;
              }
            }

            const snappedPos = snapComponentCenterForTerminals(
              toBackendType(activePlacementItem.type),
              snap.point,
              rot,
              SCHEMATIC_GRID_SIZE,
            );
            onPlaceComponent(activePlacementItem.type, snappedPos, undefined, false, rot);
            return;
          }
          if (onSelectNodes && onSelectEdges) {
            onSelectNodes(new Set());
            onSelectEdges(new Set());
          }
          onSelectNode(null);
          onSelectEdge(null);
          closeContextMenu();
        }}
        onNodeContextMenu={(e, node) => {
          e.preventDefault();
          const targetEl = (e.target as HTMLElement | null)?.closest?.(".react-flow__node") as HTMLElement | null;
          contextMenuAnchorRef.current = targetEl ?? (e.target as HTMLElement | null);

          // If node was already part of multi-selection, preserve selection and show multi-selection / group menu
          const isPartOfMulti = effectiveNodeSelection.has(node.id) && (effectiveNodeSelection.size + effectiveEdgeSelection.size > 1);

          if (isPartOfMulti) {
            const items = buildMultiSelectionMenuItems({
              onCreateGroup,
              onUngroup: () => onUngroup?.(),
              onDeleteSelected: () => {
                if (onDeleteSelected) {
                  onDeleteSelected(new Set(effectiveNodeSelection), new Set(effectiveEdgeSelection));
                }
              },
            });
            setContextMenu({ x: e.clientX, y: e.clientY, items });
            return;
          }

          onSelectNode(node.id);
          onSelectEdge(null);
          let items: ContextMenuItem[];
          if (junctionIds.has(node.id)) {
            const juncId = node.id;
            const juncPrefs = annotationState?.preferences.junctions[juncId] ?? {};
            const hasSnapshot = Boolean(measurementSnapshot);
            const electricalNodeId = measurementSnapshot?.connectivity.junction_nodes[juncId];
            const connNode = electricalNodeId ? measurementSnapshot?.connectivity.nodes[electricalNodeId] : undefined;

            items = buildJunctionMenuItems({
              onDelete: () => onDeleteJunction(node.id),
              measurements: annotationState ? {
                voltageChecked: Boolean(juncPrefs.voltage),
                voltageDisabled: !hasSnapshot || !electricalNodeId,
                nodeNameChecked: Boolean(juncPrefs.nodeName),
                nodeNameDisabled: !hasSnapshot || !connNode,
                onToggleVoltage: () => annotationState.toggleJunctionAnnotation(juncId, "voltage"),
                onToggleNodeName: () => annotationState.toggleJunctionAnnotation(juncId, "nodeName"),
                onRenameNode: connNode ? () => {
                  setRenameNodeDialog({
                    isOpen: true,
                    anchor: connNode.anchor,
                    memberTerminals: connNode.terminals.map((t) => `${t.component_id}:${t.terminal_id}`),
                    currentName: annotationState.nodeNamesById.get(electricalNodeId!) ?? electricalNodeId!,
                  });
                } : undefined,
                onShowAll: () => annotationState.showAllJunctionAnnotations(juncId),
                onHideAll: () => annotationState.hideAllJunctionAnnotations(juncId),
              } : undefined,
            });
          } else {
            const compId = node.id;
            const compPrefs = annotationState?.preferences.components[compId] ?? {};
            const hasSnapshot = Boolean(measurementSnapshot);

            items = buildComponentMenuItems({
              onEditParameters: () => openParameterEditorFor(node.id),
              onRotateCW: () => onRotateComponent(node.id, 90, true),
              onRotateCCW: () => onRotateComponent(node.id, -90, true),
              onDelete: () => onDeleteComponent(node.id),
              measurements: annotationState ? {
                voltageChecked: Boolean(compPrefs.voltage),
                currentChecked: Boolean(compPrefs.current),
                powerChecked: Boolean(compPrefs.power),
                disabled: !hasSnapshot,
                onToggleVoltage: () => annotationState.toggleComponentAnnotation(compId, "voltage"),
                onToggleCurrent: () => annotationState.toggleComponentAnnotation(compId, "current"),
                onTogglePower: () => annotationState.toggleComponentAnnotation(compId, "power"),
                onShowAll: () => annotationState.showAllComponentAnnotations(compId),
                onHideAll: () => annotationState.hideAllComponentAnnotations(compId),
              } : undefined,
            });
          }
          setContextMenu({ x: e.clientX, y: e.clientY, items });
        }}
        onEdgeContextMenu={(e, edge) => {
          e.preventDefault();
          const targetEl = (e.target as HTMLElement | null)?.closest?.(".react-flow__edge") as HTMLElement | null;
          contextMenuAnchorRef.current = targetEl ?? (e.target as HTMLElement | null);

          // If edge was already part of multi-selection, preserve selection
          const isPartOfMulti = effectiveEdgeSelection.has(edge.id) && (effectiveNodeSelection.size + effectiveEdgeSelection.size > 1);

          if (isPartOfMulti) {
            const items = buildMultiSelectionMenuItems({
              onCreateGroup,
              onUngroup: () => onUngroup?.(),
              onDeleteSelected: () => {
                if (onDeleteSelected) {
                  onDeleteSelected(new Set(effectiveNodeSelection), new Set(effectiveEdgeSelection));
                }
              },
            });
            setContextMenu({ x: e.clientX, y: e.clientY, items });
            return;
          }

          onSelectEdge(edge.id);
          onSelectNode(null);
          const flowPos = resolveEdgeInsertionPoint(e, edge.id);

          const wireId = edge.id;
          const wirePrefs = annotationState?.preferences.wires[wireId] ?? {};
          const hasSnapshot = Boolean(measurementSnapshot);

          let wireCurrentDisabled = !hasSnapshot;
          let wireCurrentDisabledReason: string | undefined = !hasSnapshot ? "Simulation results required" : undefined;

          if (hasSnapshot && measurementSnapshot) {
            const currentRes = resolveUniqueWireCurrent(effectiveCircuit, wireId, measurementSnapshot);
            if (currentRes.status !== "unique") {
              wireCurrentDisabled = true;
              wireCurrentDisabledReason = currentRes.reason;
            }
          }

          const wireConn = effectiveCircuit.connections.find((c) => c.id === wireId);
          let wireNodeId: string | undefined;
          if (wireConn && measurementSnapshot) {
            if (wireConn.source.kind === "terminal") {
              wireNodeId = measurementSnapshot.connectivity.terminal_nodes[wireConn.source.component_id]?.[wireConn.source.terminal_id];
            } else if (wireConn.source.kind === "junction") {
              wireNodeId = measurementSnapshot.connectivity.junction_nodes[wireConn.source.junction_id];
            }
          }

          const items = buildWireMenuItems({
            onInsertJunction: () => onInsertJunctionOnWire(edge.id, flowPos),
            onDelete: () => onDeleteConnection(edge.id),
            measurements: annotationState ? {
              currentChecked: Boolean(wirePrefs.current),
              currentDisabled: wireCurrentDisabled,
              currentDisabledReason: wireCurrentDisabledReason,
              voltageChecked: Boolean(wirePrefs.voltage),
              voltageDisabled: !hasSnapshot || !wireNodeId,
              nodeNameChecked: Boolean(wirePrefs.nodeName),
              nodeNameDisabled: !hasSnapshot || !wireNodeId,
              onToggleCurrent: () => annotationState.toggleWireAnnotation(wireId, "current"),
              onToggleVoltage: () => annotationState.toggleWireAnnotation(wireId, "voltage"),
              onToggleNodeName: () => annotationState.toggleWireAnnotation(wireId, "nodeName"),
              onShowAll: () => annotationState.showAllWireAnnotations(wireId),
              onHideAll: () => annotationState.hideAllWireAnnotations(wireId),
            } : undefined,
          });
          setContextMenu({ x: e.clientX, y: e.clientY, items });
        }}
        onPaneContextMenu={(e) => {
          e.preventDefault();
          contextMenuAnchorRef.current = canvasRef.current;
          if (activePlacementItem && onClearPlacementMode) {
            onClearPlacementMode();
          }
          const items = buildCanvasMenuItems({
            canUndo,
            canRedo,
            onUndo,
            onRedo,
            onFitView: () => fitView({ duration: 250, padding: 0.2 }),
            onSelectAll,
          });
          setContextMenu({ x: e.clientX, y: e.clientY, items });
        }}
        minZoom={0.2}
        maxZoom={3.0}
        defaultViewport={{ x: 0, y: 0, zoom: 1 }}
        zoomOnScroll={true}
        panOnScroll={false}
        panOnDrag={[1]}
        preventScrolling={true}
        zoomActivationKeyCode={null}
        panActivationKeyCode={null}
        className="w-full h-full"
        proOptions={{ hideAttribution: true }}
        deleteKeyCode={null}
        defaultEdgeOptions={{ type: "circuitWire" }}
      >
        {/* Dotted Schematic Workspace (20px minor / 100px major logical grid) */}
        <DotGridBackground showGrid={showGrid} />

        {/* Wire Attachment Dots Highlight when in Wire Mode or placing Ground */}
        {(activeTool === "WIRE" || (activePlacementItem && activePlacementItem.type === "GROUND")) && (
          <ViewportPortal>
            <svg
              data-testid="wire-attachment-dots"
              className="absolute inset-0 pointer-events-none overflow-visible w-full h-full"
              style={{ zIndex: 12 }}
            >
              {getWireAttachmentPoints(allStraightSegments, SCHEMATIC_GRID_SIZE).map((pt) => {
                const isSnapped =
                  activeSnapTarget &&
                  Math.abs(activeSnapTarget.point.x - pt.x) < 1 &&
                  Math.abs(activeSnapTarget.point.y - pt.y) < 1;
                return (
                  <circle
                    key={`wire_dot_${pt.x}_${pt.y}`}
                    cx={pt.x}
                    cy={pt.y}
                    r={isSnapped ? 4 : 2.5}
                    fill={isSnapped ? "var(--accent-primary, #3b82f6)" : "var(--accent-primary, #3b82f6)"}
                    opacity={isSnapped ? 1 : 0.65}
                    stroke="var(--bg-main, #0B0D11)"
                    strokeWidth={1}
                  />
                );
              })}
            </svg>
          </ViewportPortal>
        )}

        {/* Live Snap Target Indicator */}
        {smartAssistanceEnabled && activeSnapTarget && (activeTool === "WIRE" || activePlacementItem) && (
          <ViewportPortal>
            <div
              data-testid="snap-indicator"
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full z-30"
              style={{
                left: activeSnapTarget.point.x,
                top: activeSnapTarget.point.y,
                width: 10,
                height: 10,
                border: "2px solid var(--accent-primary, #3b82f6)",
                backgroundColor: "rgba(59, 130, 246, 0.35)",
              }}
            />
          </ViewportPortal>
        )}

        {/* Smart Assistance Alignment Guides */}
        {smartAssistanceEnabled && (activePlacementItem || activeDraggedNodeIdsRef.current.size > 0) && activeCursorPos && (
          <ViewportPortal>
            <svg
              data-testid="smart-alignment-guides"
              className="absolute inset-0 pointer-events-none overflow-visible w-full h-full"
              style={{ zIndex: 11 }}
            >
              <line
                x1={activeCursorPos.x - 4000}
                y1={activeCursorPos.y}
                x2={activeCursorPos.x + 4000}
                y2={activeCursorPos.y}
                stroke="var(--accent-primary, #3b82f6)"
                strokeDasharray="4 4"
                opacity={0.35}
              />
              <line
                x1={activeCursorPos.x}
                y1={activeCursorPos.y - 4000}
                x2={activeCursorPos.x}
                y2={activeCursorPos.y + 4000}
                stroke="var(--accent-primary, #3b82f6)"
                strokeDasharray="4 4"
                opacity={0.35}
              />
            </svg>
          </ViewportPortal>
        )}

        {/* Live Point-to-Point Wire Draft Preview */}
        {wireDraft && activeCursorPos && (
          <ViewportPortal>
            {(() => {
              const targetPt = activeSnapTarget ? activeSnapTarget.point : snapToGrid(activeCursorPos, SCHEMATIC_GRID_SIZE);
              const prevPt = wireDraft.waypoints.length > 0
                ? wireDraft.waypoints[wireDraft.waypoints.length - 1]
                : wireDraft.startPoint;
              const obstacles = getComponentObstacleBoxes(effectiveCircuit);
              const legWps = calculateOrthogonalRoute(prevPt, targetPt, false, obstacles);
              const allWps = [...wireDraft.waypoints, ...legWps];
              const pathD = buildOrthogonalSvgPath([wireDraft.startPoint, ...allWps, targetPt]);

              return (
                <svg
                  data-testid="wire-draft-preview"
                  className="absolute inset-0 pointer-events-none overflow-visible w-full h-full"
                  style={{ zIndex: 25 }}
                >
                  <path
                    d={pathD}
                    stroke="var(--accent-primary, #3b82f6)"
                    strokeWidth={2}
                    strokeDasharray="4 3"
                    fill="none"
                  />
                  {allWps.map((p, idx) => (
                    <rect
                      key={`draft_wp_${idx}`}
                      x={p.x - 3}
                      y={p.y - 3}
                      width={6}
                      height={6}
                      fill="var(--accent-primary, #3b82f6)"
                    />
                  ))}
                </svg>
              );
            })()}
          </ViewportPortal>
        )}

        {/* Wire Bridges Overlay (dedicated SVG above edges in ViewportPortal) */}
        {crossingBridges.length > 0 && (
          <ViewportPortal>
            <svg
              data-testid="wire-bridges-layer"
              className="absolute inset-0 pointer-events-none overflow-visible w-full h-full"
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                zIndex: 10,
                pointerEvents: "none",
                overflow: "visible",
              }}
            >
              {crossingBridges.map((bridge) => (
                <g key={bridge.id} data-testid={`wire-bridge-${bridge.id}`}>
                  {/* Background-colored mask covering straight horizontal wire and interrupting vertical wire */}
                  <path
                    d={bridge.maskPath}
                    stroke="var(--bg-main, #0B0D11)"
                    strokeWidth={bridge.selected ? 7 : 6}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                  />
                  {/* Upward semicircular bridge arc restoring the horizontal wire over the crossing */}
                  <path
                    d={bridge.arcPath}
                    stroke={bridge.selected ? "var(--accent-primary)" : "var(--text-secondary)"}
                    strokeWidth={bridge.selected ? 2.5 : 1.75}
                    strokeLinecap="round"
                    fill="none"
                  />
                </g>
              ))}
            </svg>
          </ViewportPortal>
        )}

        {/* On-Canvas Contextual Measurement Badges */}
        {collaborators && collaborators.length > 0 && (
          <ViewportPortal>
            <RemoteCursorsOverlay collaborators={collaborators} />
          </ViewportPortal>
        )}

        {/* AI Agent Proposed Changes Canvas Overlay */}
        {agentDiff && (
          <ViewportPortal>
            <AgentDiffOverlay diff={agentDiff} />
          </ViewportPortal>
        )}

        {annotationState && annotationState.globalVisible && (
          <ViewportPortal>
            {/* Component Measurement Badges */}
            {effectiveCircuit.components.map((comp) => {
              const prefs = annotationState.preferences.components[comp.id];
              if (!prefs || (!prefs.voltage && !prefs.current && !prefs.power)) return null;

              const items: MeasurementAnnotationItem[] = [];
              if (prefs.voltage) {
                const v = measurementSnapshot?.componentVoltages[comp.id];
                items.push({
                  label: "V",
                  value: formatMeasurementAnnotation(v, "voltage"),
                  isUnavailable: !v,
                });
              }
              if (prefs.current) {
                const i = measurementSnapshot?.branchCurrents[comp.id];
                items.push({
                  label: "I",
                  value: formatMeasurementAnnotation(i, "current"),
                  isUnavailable: !i,
                });
              }
              if (prefs.power) {
                const p = measurementSnapshot?.componentPowers[comp.id];
                items.push({
                  label: "P",
                  value: formatMeasurementAnnotation(p, "power"),
                  isUnavailable: !p,
                });
              }

              if (items.length === 0) return null;

              const rot = comp.visual?.rotation ?? 0;
              const { width } = getComponentDimensions(comp.type, rot);
              const pos = comp.visual?.position ?? { x: 0, y: 0 };
              const badgePos = {
                x: pos.x + width / 2,
                y: pos.y - 18,
              };

              return (
                <MeasurementAnnotation
                  key={`annotation-comp-${comp.id}`}
                  id={comp.id}
                  targetType="component"
                  position={badgePos}
                  items={items}
                  isStale={!annotationState.isCurrent}
                  onDismiss={() => annotationState.hideAllComponentAnnotations(comp.id)}
                />
              );
            })}

            {/* Wire Measurement Badges */}
            {effectiveCircuit.connections.map((conn) => {
              const prefs = annotationState.preferences.wires[conn.id];
              if (!prefs || (!prefs.current && !prefs.voltage && !prefs.nodeName)) return null;

              const items: MeasurementAnnotationItem[] = [];
              if (prefs.current) {
                if (measurementSnapshot) {
                  const res = resolveUniqueWireCurrent(effectiveCircuit, conn.id, measurementSnapshot);
                  if (res.status === "unique") {
                    items.push({
                      label: "I",
                      value: formatMeasurementAnnotation(res.value, "current"),
                    });
                  } else if (res.status === "ambiguous") {
                    items.push({
                      label: "I",
                      value: "Ambiguous",
                      isUnavailable: true,
                      tooltip: res.reason,
                    });
                  } else {
                    items.push({
                      label: "I",
                      value: "—",
                      isUnavailable: true,
                      tooltip: res.reason,
                    });
                  }
                } else {
                  items.push({
                    label: "I",
                    value: "—",
                    isUnavailable: true,
                  });
                }
              }

              let wireNodeId: string | undefined;
              if (measurementSnapshot) {
                if (conn.source.kind === "terminal") {
                  wireNodeId = measurementSnapshot.connectivity.terminal_nodes[conn.source.component_id]?.[conn.source.terminal_id];
                } else if (conn.source.kind === "junction") {
                  wireNodeId = measurementSnapshot.connectivity.junction_nodes[conn.source.junction_id];
                }
              }

              if (prefs.voltage) {
                const v = wireNodeId ? measurementSnapshot?.nodeVoltages[wireNodeId] : undefined;
                items.push({
                  label: "V",
                  value: formatMeasurementAnnotation(v, "voltage"),
                  isUnavailable: !v,
                });
              }

              if (prefs.nodeName) {
                const name = wireNodeId
                  ? annotationState.nodeNamesById.get(wireNodeId) ?? wireNodeId
                  : "—";
                items.push({
                  label: "Node",
                  value: name,
                  isUnavailable: !wireNodeId,
                });
              }

              if (items.length === 0) return null;

              const badgePos = getWireMidpoint(effectiveCircuit, conn);
              if (!badgePos) return null;

              return (
                <MeasurementAnnotation
                  key={`annotation-wire-${conn.id}`}
                  id={conn.id}
                  targetType="wire"
                  position={badgePos}
                  items={items}
                  isStale={!annotationState.isCurrent}
                  onDismiss={() => annotationState.hideAllWireAnnotations(conn.id)}
                />
              );
            })}

            {/* Junction Measurement Badges */}
            {effectiveCircuit.junctions.map((junc) => {
              const prefs = annotationState.preferences.junctions[junc.id];
              if (!prefs || (!prefs.voltage && !prefs.nodeName)) return null;

              const items: MeasurementAnnotationItem[] = [];
              const electricalNodeId = measurementSnapshot?.connectivity.junction_nodes[junc.id];

              if (prefs.voltage) {
                const v = electricalNodeId ? measurementSnapshot?.nodeVoltages[electricalNodeId] : undefined;
                items.push({
                  label: "V",
                  value: formatMeasurementAnnotation(v, "voltage"),
                  isUnavailable: !v,
                });
              }

              if (prefs.nodeName) {
                const name = electricalNodeId
                  ? annotationState.nodeNamesById.get(electricalNodeId) ?? electricalNodeId
                  : "—";
                items.push({
                  label: "Node",
                  value: name,
                  isUnavailable: !electricalNodeId,
                });
              }

              if (items.length === 0) return null;

              const badgePos = {
                x: (junc.position?.x ?? 0) + 24,
                y: (junc.position?.y ?? 0) - 14,
              };

              return (
                <MeasurementAnnotation
                  key={`annotation-junc-${junc.id}`}
                  id={junc.id}
                  targetType="junction"
                  position={badgePos}
                  items={items}
                  isStale={!annotationState.isCurrent}
                  onDismiss={() => annotationState.hideAllJunctionAnnotations(junc.id)}
                />
              );
            })}
          </ViewportPortal>
        )}

        <CanvasControlsHUD
          showGrid={showGrid}
          onToggleGrid={() => setShowGrid((v) => !v)}
        />

        {/* Shift+Drag Marquee Selection Box Overlay */}
        {marqueeState && (
          <ViewportPortal>
            {(() => {
              const box = createMarqueeBox(marqueeState.startFlow, marqueeState.currentFlow);
              return (
                <div
                  data-testid="marquee-selection-box"
                  className="pointer-events-none absolute border border-blue-500 bg-blue-500/15"
                  style={{
                    left: box.minX,
                    top: box.minY,
                    width: box.maxX - box.minX,
                    height: box.maxY - box.minY,
                    zIndex: 40,
                  }}
                />
              );
            })()}
          </ViewportPortal>
        )}

        {dragPreview && (
          <ViewportPortal>
            {(() => {
              const w = dragPreview.type === "GROUND" ? 40 : 80;
              const h = 40;
              return (
                <div
                  data-testid="canvas-drag-preview"
                  className="pointer-events-none flex items-center justify-center"
                  style={{
                    position: "absolute",
                    transform: `translate(${dragPreview.position.x - w / 2}px, ${dragPreview.position.y - h / 2}px) scale(1.03)`,
                    width: w,
                    height: h,
                    outline: "1.5px solid var(--accent-primary)",
                    borderRadius: 6,
                    backgroundColor: "var(--bg-elevated)",
                    boxShadow: "var(--shadow-drag, 0 14px 28px -4px rgba(0, 0, 0, 0.55), 0 0 16px rgba(0, 194, 178, 0.35))",
                    opacity: 0.88,
                    zIndex: 50,
                  }}
                >
                  <SchematicSymbol type={dragPreview.type} className="w-full h-full" />
                </div>
              );
            })()}
          </ViewportPortal>
        )}

        {/* Persistent Component Placement Ghost Preview */}
        {activePlacementItem && placementPointerPos && (
          <ViewportPortal>
            {(() => {
              const rot = placementRotation ?? 0;
              const snapped = snapComponentCenterForTerminals(
                toBackendType(activePlacementItem.type),
                placementPointerPos,
                rot,
                SCHEMATIC_GRID_SIZE,
              );
              const w = activePlacementItem.type === "GROUND" ? 40 : 80;
              const h = 40;
              return (
                <div
                  data-testid="placement-preview"
                  className="pointer-events-none flex items-center justify-center select-none"
                  style={{
                    position: "absolute",
                    transform: `translate(${snapped.x - w / 2}px, ${snapped.y - h / 2}px) rotate(${rot}deg)`,
                    width: w,
                    height: h,
                    outline: "1.5px dashed var(--accent-primary)",
                    borderRadius: 6,
                    backgroundColor: "rgba(59, 130, 246, 0.12)",
                    boxShadow: "0 0 14px rgba(59, 130, 246, 0.25)",
                    zIndex: 15,
                  }}
                >
                  <SchematicSymbol type={activePlacementItem.type} className="w-full h-full opacity-80" />
                </div>
              );
            })()}
          </ViewportPortal>
        )}

        {/* Restrained Canvas Datum Watermark */}
        {isEmpty && (
          <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center p-6 text-center select-none opacity-35">
            <div
              className="w-10 h-10 mb-2.5 rounded-[var(--radius-card)] border flex items-center justify-center"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--bg-surface)",
                color: "var(--text-muted)",
              }}
            >
              <svg
                className="w-5 h-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="2.5" />
                <path d="M12 3v6.5M12 14.5V21M3 12h6.5M14.5 12H21" />
              </svg>
            </div>
            <p className="text-[11.5px] font-medium tracking-tight" style={{ color: "var(--text-secondary)" }}>
              Drag a component onto the canvas to begin
            </p>
          </div>
        )}

        {/* Floating Contextual Component Properties Panel: in Figma layout, properties are integrated into the Contextual Inspector */}
        {/* Component properties are rendered in the right-side ContextualInspector */}


      </ReactFlow>
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={(restoreFocus?: boolean) => {
            const anchor = contextMenuAnchorRef.current;
            setContextMenu(null);
            if (restoreFocus) {
              requestAnimationFrame(() => {
                if (anchor && anchor.isConnected && typeof anchor.focus === "function") {
                  anchor.focus();
                } else {
                  canvasRef.current?.focus();
                }
              });
            }
          }}
          anchorElement={contextMenuAnchorRef.current}
        />
      )}
      {warningToast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="deletion-warning-toast"
          className="absolute bottom-6 left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-[var(--radius-card)] border flex items-center gap-2 text-[12px] font-medium shadow-lg select-none pointer-events-none"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-strong)",
            color: "var(--text-primary)",
            boxShadow: "var(--shadow-panel)",
          }}
        >
          <svg
            className="w-4 h-4 shrink-0 text-amber-500"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <line x1="12" y1="9" x2="12" y2="13" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
          <span>{warningToast}</span>
        </div>
      )}
      {renameNodeDialog && (
        <RenameNodeDialog
          isOpen={renameNodeDialog.isOpen}
          nodeId={renameNodeDialog.anchor}
          anchor={renameNodeDialog.anchor}
          currentName={renameNodeDialog.currentName}
          onSave={(newName) => {
            annotationState?.renameNode(
              renameNodeDialog.anchor,
              renameNodeDialog.memberTerminals,
              newName,
            );
            setRenameNodeDialog(null);
          }}
          onClose={() => setRenameNodeDialog(null)}
        />
      )}
    </main>
  );
});

CircuitCanvas.displayName = "CircuitCanvas";
