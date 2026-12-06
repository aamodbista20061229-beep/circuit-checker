import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Connection,
  ConnectionMode,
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
import { closestPointOnSvgPath, screenToFlow } from "../../utils/canvasGeometry";
import { SchematicSymbol } from "../symbols/SchematicSymbols";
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
  selectedConnectionId: string | null;
  selectedParams?: ComponentParameters;
  onSelectNode: (id: string | null) => void;
  onSelectEdge: (id: string | null) => void;
  onPlaceComponent: (type: ComponentType, position: Position) => void;
  onMoveComponent: (id: string, position: Position) => void;
  onMoveJunction: (id: string, position: Position) => void;
  onRotateComponent: (id: string, deltaDeg?: number) => void;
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
  snapEnabled: boolean;
  onToggleGrid: () => void;
  onToggleSnap: () => void;
}> = ({ showGrid, snapEnabled, onToggleGrid, onToggleSnap }) => {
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

      <Tooltip content={snapEnabled ? "Disable Snap" : "Enable Snap (20px)"} position="top">
        <button
          type="button"
          onClick={onToggleSnap}
          aria-pressed={snapEnabled}
          className="px-2 py-1 rounded-[var(--radius-control)] text-[11px] font-medium cb-ghost-btn"
          style={{ color: snapEnabled ? "var(--accent)" : "var(--text-muted)" }}
        >
          Snap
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
  selectedConnectionId,
  selectedParams,
  onSelectNode,
  onSelectEdge,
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
  const { zoom } = useViewport();
  const [showGrid, setShowGrid] = useState(true);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const canvasRef = useRef<HTMLElement | null>(null);
  const [dragPreview, setDragPreview] = useState<{ type: ComponentType; position: Position } | null>(null);
  const [livePositions, setLivePositions] = useState<Record<string, Position>>({});
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    items: ContextMenuItem[];
  } | null>(null);

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  const { nodes, edges } = useMemo(() => {
    const projected = projectCircuitToReactFlow(circuit, selectedComponentId, selectedConnectionId);
    if (Object.keys(livePositions).length === 0) return projected;
    return {
      ...projected,
      nodes: projected.nodes.map((n) =>
        livePositions[n.id] ? { ...n, position: livePositions[n.id] } : n,
      ),
    };
  }, [circuit, selectedComponentId, selectedConnectionId, livePositions]);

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
        const pos = snapEnabled
          ? snapComponentCenterForTerminals(toBackendType(rawType), flowPos, 0, 20)
          : flowPos;
        setDragPreview({ type: rawType, position: pos });
      }
    },
    [screenToFlowPosition, snapEnabled],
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
      const pos = snapEnabled
        ? snapComponentCenterForTerminals(toBackendType(rawType), flowPos, 0, 20)
        : flowPos;
      onPlaceComponent(rawType, pos);
    },
    [screenToFlowPosition, snapEnabled, onPlaceComponent],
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

  const handleNodesChange: OnNodesChange = useCallback((changes) => {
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
  }, []);

  const handleNodeDragStop = useCallback(
    (_: unknown, node: Node) => {
      setLivePositions((prev) => {
        if (!(node.id in prev)) return prev;
        const next = { ...prev };
        delete next[node.id];
        return next;
      });
      if (junctionIds.has(node.id)) {
        const pos = snapEnabled ? snapToGrid(node.position, 20) : node.position;
        onMoveJunction(node.id, pos);
      } else {
        const comp = circuit.components.find((c) => c.id === node.id);
        const pos =
          snapEnabled && comp
            ? snapComponentCenterForTerminals(
                comp.type,
                node.position,
                comp.visual?.rotation ?? 0,
                20,
              )
            : node.position;
        onMoveComponent(node.id, pos);
      }
    },
    [junctionIds, snapEnabled, circuit.components, onMoveJunction, onMoveComponent],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      // A context menu owns the keyboard while open (arrow navigation,
      // Escape, action activation) so canvas shortcuts must not fire.
      if (contextMenu) return;
      if (e.key === "Escape") {
        setDragPreview(null);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setNodes((nds) => nds.map((n) => ({ ...n, selected: true })));
        setEdges((eds) => eds.map((ed) => ({ ...ed, selected: true })));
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
        } else if (selectedComponentId) {
          if (junctionIds.has(selectedComponentId)) {
            onDeleteJunction(selectedComponentId);
          } else {
            onDeleteComponent(selectedComponentId);
          }
        }
      } else if (
        e.key.toLowerCase() === "r" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        selectedComponentId &&
        !junctionIds.has(selectedComponentId)
      ) {
        e.preventDefault();
        onRotateComponent(selectedComponentId, e.shiftKey ? -90 : 90);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    selectedComponentId,
    selectedConnectionId,
    junctionIds,
    onDeleteComponent,
    onDeleteJunction,
    onDeleteConnection,
    onRotateComponent,
    onUndo,
    onRedo,
    contextMenu,
  ]);

  const isEmpty = circuit.components.length === 0 && circuit.junctions.length === 0;

  return (
    <main
      ref={canvasRef}
      tabIndex={0}
      className="flex-1 h-full w-full relative overflow-hidden select-none outline-none"
      style={{ backgroundColor: "var(--canvas-bg)" }}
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
        onConnect={handleConnect}
        onNodeDragStop={handleNodeDragStop}
        onNodeClick={(_, node) => {
          onSelectNode(node.id);
          onSelectEdge(null);
        }}
        onEdgeClick={(_, edge) => {
          onSelectEdge(edge.id);
          onSelectNode(null);
        }}
        onPaneClick={() => {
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
                onRotateCW: () => onRotateComponent(node.id, 90),
                onRotateCCW: () => onRotateComponent(node.id, -90),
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
          const items = buildCanvasMenuItems({
            canUndo,
            canRedo,
            onUndo,
            onRedo,
            onFitView: () => fitView({ duration: 250, padding: 0.2 }),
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
        {/* Dotted Schematic Workspace (20px logical grid) */}
        {showGrid && zoom >= 0.35 && (
          <Background
            id="dot-grid"
            gap={20}
            size={1.5}
            color="var(--grid-major)"
            variant={BackgroundVariant.Dots}
          />
        )}

        <CanvasControlsHUD
          showGrid={showGrid}
          snapEnabled={snapEnabled}
          onToggleGrid={() => setShowGrid((v) => !v)}
          onToggleSnap={() => setSnapEnabled((v) => !v)}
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
        {selectedCatalogItem && onUpdateParams && onClearSelectedComponent && (
          <ComponentPropertiesPanel
            component={selectedCatalogItem}
            currentParams={selectedParams}
            onUpdateParams={onUpdateParams}
            onClose={onClearSelectedComponent}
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
