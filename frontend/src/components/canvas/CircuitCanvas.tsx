import React, { useCallback, useEffect, useState } from "react";
import {
  Background,
  BackgroundVariant,
  ReactFlow,
  useReactFlow,
  useViewport,
  Node,
  Edge,
} from "@xyflow/react";
import { Tooltip } from "../ui/Tooltip";
import { ComponentCatalogItem, ComponentParameters } from "../../types/workspace";
import { ComponentPropertiesPanel } from "../properties/ComponentPropertiesPanel";

interface CircuitCanvasProps {
  selectedComponent: ComponentCatalogItem | null;
  selectedParams?: ComponentParameters;
  onUpdateParams?: (params: ComponentParameters) => void;
  onClearSelectedComponent?: () => void;
}

const CanvasControlsHUD: React.FC = () => {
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
  selectedComponent,
  selectedParams,
  onUpdateParams,
  onClearSelectedComponent,
}) => {
  const initialNodes: Node[] = [];
  const initialEdges: Edge[] = [];

  return (
    <main
      className="flex-1 h-full w-full relative overflow-hidden select-none"
      style={{ backgroundColor: "var(--canvas-bg)" }}
    >
      <ReactFlow
        nodes={initialNodes}
        edges={initialEdges}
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
      >
        {/* Minor Grid Layer (20px step) */}
        <Background
          id="minor-grid"
          gap={20}
          size={1}
          color="var(--grid-minor)"
          variant={BackgroundVariant.Lines}
        />

        {/* Major Grid Layer (100px step / every 5th division) */}
        <Background
          id="major-grid"
          gap={100}
          size={1.25}
          color="var(--grid-major)"
          variant={BackgroundVariant.Lines}
        />

        <CanvasControlsHUD />

        {/* Restrained Canvas Datum Watermark */}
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
            Circuit Canvas Ready
          </p>
        </div>

        {/* Floating Contextual Component Properties Panel */}
        {selectedComponent && onUpdateParams && onClearSelectedComponent && (
          <ComponentPropertiesPanel
            component={selectedComponent}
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
    </main>
  );
};
