import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { CircuitDocument, EndpointRef, Position } from "../../types/circuit";
import {
  projectCircuitToReactFlow,
  snapComponentCenterForTerminals,
  snapToGrid,
  toBackendType,
} from "../../utils/circuitAdapter";
import { closestPointOnSvgPath, screenToFlow, SCHEMATIC_GRID_SIZE } from "../../utils/canvasGeometry";
import { DotGridBackground } from "./DotGridBackground";
import { findWireCrossings } from "../../utils/wireGeometry";
import { SchematicSymbol } from "../symbols/SchematicSymbols";
import { COMPONENT_CATALOG } from "../../data/componentCatalog";
import { ComponentNode } from "./ComponentNode";
import {
  buildCanvasMenuItems,
  buildComponentMenuItems,
  buildJunctionMenuItems,
  buildWireMenuItems,
  ContextMenu,
  type ContextMenuItem,
} from "./ContextMenu";
import { JunctionNode } from "./JunctionNode";
import { WireEdge } from "./WireEdge";
import { ComponentPropertiesPanel } from "../properties/ComponentPropertiesPanel";

const nodeTypes = {
  circuitComponent: ComponentNode,
  circuitJunction: JunctionNode,
};

const edgeTypes = {
  circuitWire: WireEdge,
};

interface CircuitCanvasProps {
  circuit: CircuitDocument;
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
  onMoveComponent: (id: string, position: Position) => void;
  onMoveJunction: (id: string, position: Position) => void;
  onRotateComponent: (id: string, deltaDeg?: number, snap?: boolean) => void;
  onConnectEndpoints: (source: EndpointRef, target: EndpointRef) => void;
  onDeleteComponent: (id: string) => void;
  onDeleteJunction: (id: string) => void;
  onDeleteConnection: (id: string) => void;
  onInsertJunctionOnWire: (connectionId: string, position: Position) => void;
  onUpdateParams?: (params: ComponentParameters) => void;
  onClearSelectedComponent?: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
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
          style={{ color: showGrid ? "var(--accent)" : "var(--text-muted)" }}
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

export const CircuitCanvas: React.FC<CircuitCanvasProps> = ({
  circuit,
  selectedCatalogItem,
  selectedComponentId,
  selectedJunctionId,
  selectedConnectionId,
  selectedNodeIds,
  selectedEdgeIds,
  selectedParams,
  activePlacementItem,
  placementRotation = 0,
  onSetPlacementRotation,
  onClearPlacementMode,
  onSetPlacementItem,
  isPropertiesOpen = false,
  onCloseProperties,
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
  onMoveComponent,
  onMoveJunction,
  onRotateComponent,
  onConnectEndpoints,
  onDeleteComponent,
  onDeleteJunction,
  onDeleteConnection,
  onInsertJunctionOnWire,
  onUpdateParams,
  onClearSelectedComponent,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
}) => {
  const { screenToFlowPosition, getViewport, fitView, setNodes, setEdges } = useReactFlow();
  const [showGrid, setShowGrid] = useState(true);
  const canvasRef = useRef<HTMLElement | null>(null);
  const [dragPreview, setDragPreview] = useState<{ type: ComponentType; position: Position } | null>(null);
  const [placementPointerPos, setPlacementPointerPos] = useState<Position | null>(null);
  const [livePositions, setLivePositions] = useState<Record<string, Position>>({});
  const pendingPositionsRef = useRef<Map<string, Position>>(new Map());
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    items: ContextMenuItem[];
  } | null>(null);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (activePlacementItem) {
        const flowPos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
        setPlacementPointerPos(flowPos);
      }
    },
    [activePlacementItem, screenToFlowPosition],
  );

  const handlePointerLeave = useCallback(() => {
    setPlacementPointerPos(null);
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

  const { nodes, edges } = useMemo(() => {
    const projected = projectCircuitToReactFlow(circuit, effectiveNodeSelection, effectiveEdgeSelection);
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
  }, [circuit, effectiveNodeSelection, effectiveEdgeSelection, livePositions]);

  const crossingBridges = useMemo(
    () => findWireCrossings(circuit, effectiveEdgeSelection),
    [circuit, effectiveEdgeSelection],
  );

  const junctionIds = useMemo(
    () => new Set(circuit.junctions.map((j) => j.id)),
    [circuit.junctions],
  );

  const handleDragOver = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      const rawType = e.dataTransfer.getData("application/circuit-component") as ComponentType;
      if (rawType) {
        const flowPos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
        // Free dragging: preview follows cursor freely without forcing onto grid during drag
        setDragPreview({ type: rawType, position: flowPos });
      }
    },
    [screenToFlowPosition],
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
      const flowPos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      // Always snap strictly on drop/release to valid terminal-aligned logical dots
      const pos = snapComponentCenterForTerminals(toBackendType(rawType), flowPos, 0, SCHEMATIC_GRID_SIZE);
      onPlaceComponent(rawType, pos);
    },
    [screenToFlowPosition, onPlaceComponent],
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
        : screenToFlowPosition(pointer);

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
      setLivePositions((prev) => {
        let next: Record<string, Position> | null = null;
        for (const ch of changes) {
          if (ch.type === "position" && ch.position) {
            if (!next) next = { ...prev };
            next[ch.id] = ch.position;
          }
        }
        return next ?? prev;
      });

      if (onSelectNodes) {
        let hasSelectChange = false;
        const nextSelected = new Set(effectiveNodeSelection);
        for (const ch of changes) {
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
    [onSelectNodes, effectiveNodeSelection],
  );

  const handleEdgesChange: OnEdgesChange = useCallback(
    (changes) => {
      if (onSelectEdges) {
        let hasSelectChange = false;
        const nextSelected = new Set(effectiveEdgeSelection);
        for (const ch of changes) {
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
    [junctionIds, circuit.components, onMoveJunction, onMoveComponent],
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
      // Escape, action activation) so canvas shortcuts must not fire.
      if (contextMenu) return;

      if (e.key === "Escape") {
        setDragPreview(null);
        if (activePlacementItem && onClearPlacementMode) {
          e.preventDefault();
          onClearPlacementMode();
          return;
        }
        if (onSelectNodes && onSelectEdges) {
          onSelectNodes(new Set());
          onSelectEdges(new Set());
        }
        onSelectNode(null);
        onSelectEdge(null);
        return;
      }

      // Tool switches: w, v, h cancel placement mode
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        const k = e.key.toLowerCase();
        if ((k === "w" || k === "v" || k === "h") && activePlacementItem && onClearPlacementMode) {
          onClearPlacementMode();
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
          if (onOpenProperties) {
            onOpenProperties();
          } else {
            onSelectNode(selectedComponentId);
          }
          setTimeout(() => {
            const input = document.getElementById("cb-prop-primary-val") as HTMLInputElement | null;
            if (input) {
              input.focus();
              input.select();
            }
          }, 0);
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
        if (selectedConnectionId) {
          onDeleteConnection(selectedConnectionId);
        } else if (selectedJunctionId) {
          onDeleteJunction(selectedJunctionId);
        } else if (selectedComponentId) {
          onDeleteComponent(selectedComponentId);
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
    onRotateComponent,
    onUndo,
    onRedo,
    contextMenu,
    setNodes,
    setEdges,
  ]);

  const isEmpty = circuit.components.length === 0 && circuit.junctions.length === 0;

  return (
    <main
      ref={canvasRef}
      tabIndex={0}
      className="flex-1 h-full w-full relative overflow-hidden select-none outline-none"
      style={{ backgroundColor: "var(--canvas-bg)" }}
      onPointerMove={handlePointerMove}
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
        onNodeDragStop={handleNodeDragStop}
        onNodeClick={(e, node) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey) return;
          if (activePlacementItem && onClearPlacementMode) {
            onClearPlacementMode();
          }
          onSelectNode(node.id);
          onSelectEdge(null);
        }}
        onNodeDoubleClick={(e, node) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey) return;
          if (activePlacementItem && onClearPlacementMode) {
            onClearPlacementMode();
          }
          onSelectNode(node.id);
          onSelectEdge(null);
        }}
        onEdgeClick={(e, edge) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey) return;
          if (activePlacementItem && onClearPlacementMode) {
            onClearPlacementMode();
          }
          onSelectEdge(edge.id);
          onSelectNode(null);
        }}
        onPaneClick={(e) => {
          if (activePlacementItem) {
            const flowPos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
            const rot = placementRotation ?? 0;
            const snappedPos = snapComponentCenterForTerminals(
              toBackendType(activePlacementItem.type),
              flowPos,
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
          onSelectNode(node.id);
          onSelectEdge(null);
          const items = junctionIds.has(node.id)
            ? buildJunctionMenuItems({
              onDelete: () => onDeleteJunction(node.id),
            })
            : buildComponentMenuItems({
              onEditParameters: () => onSelectNode(node.id),
              onRotateCW: () => onRotateComponent(node.id, 90, true),
              onRotateCCW: () => onRotateComponent(node.id, -90, true),
              onDelete: () => onDeleteComponent(node.id),
            });
          setContextMenu({ x: e.clientX, y: e.clientY, items });
        }}
        onEdgeContextMenu={(e, edge) => {
          e.preventDefault();
          onSelectEdge(edge.id);
          onSelectNode(null);
          // Resolve the actual wire point from the click (not the pointer's
          // raw position) and snap it to the active 20px grid.
          const flowPos = resolveEdgeInsertionPoint(e, edge.id);
          const items = buildWireMenuItems({
            onInsertJunction: () => onInsertJunctionOnWire(edge.id, flowPos),
            onDelete: () => onDeleteConnection(edge.id),
          });
          setContextMenu({ x: e.clientX, y: e.clientY, items });
        }}
        onPaneContextMenu={(e) => {
          e.preventDefault();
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
        defaultEdgeOptions={{ type: "circuitWire" }}
      >
        {/* Dotted Schematic Workspace (20px minor / 100px major logical grid) */}
        <DotGridBackground showGrid={showGrid} />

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
              }}
            >
              {crossingBridges.map((bridge) => (
                <g key={bridge.id} data-testid={`wire-bridge-${bridge.id}`}>
                  {/* Straight background-colored centerline mask covering the crossed vertical wire */}
                  <path
                    d={bridge.maskPath}
                    stroke="var(--canvas-bg, #0B0D11)"
                    strokeWidth={bridge.selected ? 6 : 5}
                    strokeLinecap="round"
                    fill="none"
                  />
                  {/* Curved bridge arc restoring the horizontal wire over the crossing */}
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

        <CanvasControlsHUD
          showGrid={showGrid}
          onToggleGrid={() => setShowGrid((v) => !v)}
        />

        {dragPreview && (
          <ViewportPortal>
            {(() => {
              const w = dragPreview.type === "GROUND" ? 40 : 80;
              const h = 40;
              return (
                <div
                  className="pointer-events-none flex items-center justify-center opacity-55"
                  style={{
                    position: "absolute",
                    transform: `translate(${dragPreview.position.x - w / 2}px, ${dragPreview.position.y - h / 2}px)`,
                    width: w,
                    height: h,
                    outline: "1.5px dashed var(--accent-primary)",
                    borderRadius: 6,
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

        {/* Floating Contextual Component Properties Panel */}
        {isPropertiesOpen && selectedCatalogItem && onUpdateParams && (
          <ComponentPropertiesPanel
            component={selectedCatalogItem}
            currentParams={selectedParams}
            onUpdateParams={onUpdateParams}
            onClose={onCloseProperties ?? onClearSelectedComponent ?? (() => {})}
          />
        )}

        {/* Floating Bottom-Right AI Assistant Shortcut */}
        <div className="absolute bottom-4 right-4 z-20">
          <Tooltip
            content="Ask AI Assistant"
            shortcut="Ctrl+K"
            subtitle="Available in upcoming AI integration tasks"
            position="top-left"
          >
            <button
              type="button"
              disabled
              className="flex items-center gap-2 h-9 px-3 rounded-[var(--radius-card)] border text-[12px] font-medium cb-interactive"
              style={{
                backgroundColor: "var(--bg-surface)",
                boxShadow: "var(--shadow-panel)",
              }}
            >
              <svg
                className="w-3.5 h-3.5 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 2a10 10 0 1 0 10 10H12V2z" />
                <path d="M12 12 2.1 12a10.1 10.1 0 0 0 9.9 10" />
                <path d="M12 12V2.1a10.1 10.1 0 0 1 10 9.9" />
              </svg>
              <span className="hidden sm:inline">Ask AI Assistant</span>
              <span className="sm:hidden">AI</span>
            </button>
          </Tooltip>
        </div>
      </ReactFlow>
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={closeContextMenu}
        />
      )}
    </main>
  );
};
