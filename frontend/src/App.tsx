import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { ThemeProvider } from "./context/ThemeContext";
import { TopToolbar } from "./components/layout/TopToolbar";
import { PanelSplitter } from "./components/layout/PanelSplitter";
import { ComponentLibrary } from "./components/library/ComponentLibrary";
import {
  CircuitCanvas,
  ActiveManipulationState,
  CircuitCanvasHandle,
} from "./components/canvas/CircuitCanvas";
import { ComponentBrowserModal } from "./components/browser/ComponentBrowserModal";
import { COMPONENT_CATALOG } from "./data/componentCatalog";
import { useCircuitEditor } from "./hooks/useCircuitEditor";
import { useSimulation } from "./hooks/useSimulation";
import { AnalysisMode, ComponentCatalogItem } from "./types/workspace";
import { ResultsDock } from "./components/results/ResultsDock";
import { DockSplitter } from "./components/layout/DockSplitter";
import {
  WorkspacePreferences,
  LayoutPresetId,
  LAYOUT_PRESETS,
  loadWorkspacePreferences,
  saveWorkspacePreferences,
  SIDEBAR_MIN_WIDTH,
  SIDEBAR_MAX_WIDTH,
  DOCK_MIN_HEIGHT,
  DOCK_MAX_HEIGHT,
  DOCK_MIN_WIDTH,
  DOCK_MAX_WIDTH,
} from "./utils/workspacePreferences";

import {
  componentToDisplayParams,
  toBackendAnalysisMode,
  toCatalogType,
} from "./utils/circuitAdapter";
import { computeCircuitRouting } from "./utils/wireGeometry";



const WorkspaceApp: React.FC = () => {
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>("Auto");
  const [preferences, setPreferences] = useState<WorkspacePreferences>(() =>
    loadWorkspacePreferences(),
  );
  const [activePlacementItem, setActivePlacementItem] = useState<ComponentCatalogItem | null>(null);
  const [placementRotation, setPlacementRotation] = useState<number>(0);
  const [isPropertiesOpen, setIsPropertiesOpen] = useState<boolean>(false);
  const [isComponentBrowserOpen, setIsComponentBrowserOpen] = useState<boolean>(false);
  const [isContextMenuOpen, setIsContextMenuOpen] = useState<boolean>(false);
  const [canvasManipulation, setCanvasManipulation] = useState<ActiveManipulationState>({
    activeSources: new Set(),
    isManipulating: false,
  });
  const canvasRef = useRef<CircuitCanvasHandle>(null);

  // Synchronous ref for centralized keydown coordination without stale closures
  const coordinatorStateRef = useRef({
    isComponentBrowserOpen,
    isContextMenuOpen,
    isPropertiesOpen,
    isManipulating: canvasManipulation.isManipulating,
    smartAssistanceEnabled: preferences.smartAssistanceEnabled,
  });
  coordinatorStateRef.current = {
    isComponentBrowserOpen,
    isContextMenuOpen,
    isPropertiesOpen,
    isManipulating: canvasManipulation.isManipulating,
    smartAssistanceEnabled: preferences.smartAssistanceEnabled,
  };

  // Sync preferences to localStorage on changes
  useEffect(() => {
    saveWorkspacePreferences(preferences);
  }, [preferences]);

  // Responsive screen size tracking (< 1024px)
  const [isNarrowScreen, setIsNarrowScreen] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      return window.innerWidth < 1024;
    }
    return false;
  });

  useEffect(() => {
    const handleResize = () => {
      setIsNarrowScreen(window.innerWidth < 1024);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const effectiveSidebarCollapsed = preferences.isSidebarCollapsed || isNarrowScreen;
  const effectiveSidebarWidth = effectiveSidebarCollapsed ? 0 : preferences.sidebarWidth;
  const isBottomDock = preferences.dockPosition === "bottom";

  const handleSidebarResize = (newWidth: number) => {
    setPreferences((prev) => ({
      ...prev,
      sidebarWidth: newWidth,
      activePreset: "custom",
    }));
  };

  const handleToggleSidebar = () => {
    setPreferences((prev) => ({
      ...prev,
      isSidebarCollapsed: !prev.isSidebarCollapsed,
      activePreset: "custom",
    }));
  };

  const handleToggleDockPosition = () => {
    setPreferences((prev) => ({
      ...prev,
      dockPosition: prev.dockPosition === "bottom" ? "right" : "bottom",
      activePreset: "custom",
    }));
  };

  const handleToggleDockCollapse = () => {
    setPreferences((prev) => ({
      ...prev,
      isDockCollapsed: !prev.isDockCollapsed,
      activePreset: "custom",
    }));
  };

  const handleToggleDockMaximize = () => {
    setPreferences((prev) => ({
      ...prev,
      isDockMaximized: !prev.isDockMaximized,
      isDockCollapsed: false,
      activePreset: "custom",
    }));
  };

  const handleDockResize = (newSize: number) => {
    setPreferences((prev) => ({
      ...prev,
      ...(prev.dockPosition === "bottom"
        ? { dockHeight: newSize }
        : { dockWidth: newSize }),
      activePreset: "custom",
    }));
  };

  const handleSelectPreset = (presetId: LayoutPresetId) => {
    const preset = LAYOUT_PRESETS[presetId];
    if (preset) {
      setPreferences((prev) => preset.apply(prev));
    }
  };

  const handleToggleSmartAssistance = () => {
    setPreferences((prev) => ({
      ...prev,
      smartAssistanceEnabled: !prev.smartAssistanceEnabled,
    }));
  };

  const editor = useCircuitEditor();
  const routing = useMemo(
    () => computeCircuitRouting(editor.circuit),
    [editor.circuit],
  );
  const simulation = useSimulation({
    circuit: editor.circuit,
    unroutableConnectionIds: routing.unroutableConnectionIds,
    isManipulating: canvasManipulation.isManipulating,
    manipulationReason: canvasManipulation.reason,
  });
  const { setCenter, getZoom } = useReactFlow();

  const selectedInstance = useMemo(
    () => editor.circuit.components.find((c) => c.id === editor.selectedComponentId) ?? null,
    [editor.circuit.components, editor.selectedComponentId],
  );

  const selectedCatalogItem = useMemo(() => {
    if (selectedInstance) {
      const catType = toCatalogType(selectedInstance.type);
      return COMPONENT_CATALOG.find((item) => item.type === catType) ?? null;
    }
    return null;
  }, [selectedInstance]);

  const currentParams = useMemo(() => {
    if (selectedInstance) {
      return componentToDisplayParams(selectedInstance);
    }
    return undefined;
  }, [selectedInstance]);

  const handleAnalysisModeChange = (mode: AnalysisMode) => {
    setAnalysisMode(mode);
    if (mode === "Auto") {
      editor.resetToAutoMode();
    } else {
      editor.setSelectedAnalysisMode(toBackendAnalysisMode(mode));
    }
  };

  const handleResetToAutoMode = () => {
    setAnalysisMode("Auto");
    editor.resetToAutoMode();
  };

  const handleSelectPlacedComponent = (id: string) => {
    editor.setSelectedComponentId(id);
    setActivePlacementItem(null);
    const comp = editor.circuit.components.find((c) => c.id === id);
    if (comp?.visual?.position) {
      try {
        setCenter(comp.visual.position.x, comp.visual.position.y, {
          duration: 300,
          zoom: getZoom?.() ?? 1,
        });
      } catch {
        // Safe fallback if viewport not yet initialized
      }
    }
  };

  const handleSelectFromBrowser = useCallback((item: ComponentCatalogItem) => {
    setActivePlacementItem(item);
    setPlacementRotation(0);
    setIsComponentBrowserOpen(false);
    canvasRef.current?.focusCanvas();
  }, []);

  // Centralized global Escape and Component Browser shortcut coordinator
  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null): boolean => {
      if (!target || !(target instanceof HTMLElement)) return false;
      const tagName = target.tagName;
      return (
        tagName === "INPUT" ||
        tagName === "TEXTAREA" ||
        tagName === "SELECT" ||
        target.isContentEditable ||
        target.getAttribute("role") === "textbox"
      );
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      // 1. Centralized Escape Coordinator
      if (event.key === "Escape") {
        const state = coordinatorStateRef.current;

        // Priority 1: Component Browser Modal
        if (state.isComponentBrowserOpen) {
          event.preventDefault();
          setIsComponentBrowserOpen(false);
          return;
        }

        // Priority 2: Context Menu
        if (state.isContextMenuOpen) {
          event.preventDefault();
          canvasRef.current?.closeContextMenu({ restoreFocus: true });
          return;
        }

        // Priority 3: Properties Panel
        if (state.isPropertiesOpen) {
          event.preventDefault();
          setIsPropertiesOpen(false);
          return;
        }

        // Priority 4: Canvas Cancellations (node drag -> placement -> wire draft -> active tool -> selection)
        const handled = canvasRef.current?.handleEscape();
        if (handled) {
          event.preventDefault();
          return;
        }
        return;
      }

      // 2. Component Browser Shortcuts ('P', 'p', or '/')
      if (event.key === "/" || event.key === "p" || event.key === "P") {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (isEditableTarget(event.target)) return;
        if (coordinatorStateRef.current.isComponentBrowserOpen) return;
        if (coordinatorStateRef.current.isManipulating) return;

        event.preventDefault();
        event.stopPropagation();
        setIsComponentBrowserOpen(true);
        return;
      }

      // 3. Smart Assistance Shortcut (Alt+S)
      if (
        event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        (event.key === "s" || event.key === "S")
      ) {
        if (isEditableTarget(event.target)) return;
        event.preventDefault();
        event.stopPropagation();
        handleToggleSmartAssistance();
        return;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  return (
    <div
      className="h-screen w-screen overflow-hidden"
      style={{
        backgroundColor: "var(--bg-main)",
        color: "var(--text-primary)",
        display: "grid",
        gridTemplateAreas: isBottomDock
          ? `
              "toolbar toolbar"
              "sidebar canvas"
              "dock    dock"
            `
          : `
              "toolbar toolbar toolbar"
              "sidebar canvas  dock"
            `,
        gridTemplateColumns: isBottomDock
          ? `${effectiveSidebarWidth}px 1fr`
          : preferences.isDockMaximized
          ? `${effectiveSidebarWidth}px minmax(80px, 15%) 1fr`
          : `${effectiveSidebarWidth}px 1fr ${
              preferences.isDockCollapsed ? 38 : preferences.dockWidth
            }px`,
        gridTemplateRows: isBottomDock
          ? preferences.isDockMaximized
            ? "var(--toolbar-height, 52px) minmax(80px, 15%) 1fr"
            : `var(--toolbar-height, 52px) 1fr ${
                preferences.isDockCollapsed ? 38 : preferences.dockHeight
              }px`
          : "var(--toolbar-height, 52px) 1fr",
      }}
    >
      <header style={{ gridArea: "toolbar" }} className="w-full">
        <TopToolbar
          analysisMode={
            editor.selectedAnalysisMode === "auto"
              ? "Auto"
              : editor.selectedAnalysisMode === "ac"
              ? "AC"
              : editor.selectedAnalysisMode === "transient"
              ? "Transient"
              : "DC"
          }
          onAnalysisModeChange={handleAnalysisModeChange}
          selectedAnalysisMode={editor.selectedAnalysisMode}
          detectedMode={editor.detectedMode}
          recommendedMode={editor.recommendedMode}
          effectiveMode={editor.effectiveMode}
          classification={editor.classification}
          onResetToAutoMode={handleResetToAutoMode}
          acFrequencyHz={editor.circuit.analysis.ac_frequency_hz}
          onAcFrequencyChange={editor.setCommonAcFrequency}
          transientGrid={{
            t_stop_s: editor.circuit.analysis.t_stop_s,
            t_step_s: editor.circuit.analysis.t_step_s,
          }}
          onTransientGridChange={editor.setTransientTimeGrid}
          onResetTransientGrid={editor.resetTransientTimeGrid}
          onSnapTransientGrid={editor.snapTransientTimeGridToIntegerStep}
          canSimulate={simulation.canSimulate}
          isSimulating={simulation.isSimulating}
          isValidating={simulation.isValidating}
          simulationDisabledReason={simulation.disabledReason}
          onRunSimulation={() => {
            void simulation.runSimulation();
          }}
          onOpenComponentBrowser={() => setIsComponentBrowserOpen(true)}
          isManipulating={canvasManipulation.isManipulating}
          isSidebarCollapsed={effectiveSidebarCollapsed}
          onToggleSidebar={handleToggleSidebar}
          activePreset={preferences.activePreset}
          onSelectPreset={handleSelectPreset}
          smartAssistanceEnabled={preferences.smartAssistanceEnabled}
          onToggleSmartAssistance={handleToggleSmartAssistance}
        />
      </header>

      <aside
        id="workspace-sidebar"
        style={{
          gridArea: "sidebar",
          width: effectiveSidebarWidth,
          display: effectiveSidebarCollapsed ? "none" : "flex",
        }}
        className="relative h-full flex flex-row overflow-hidden"
      >
        <div className="flex-1 h-full min-w-0 overflow-hidden">
          <ComponentLibrary
            activePlacementItem={activePlacementItem}
            selectedComponent={activePlacementItem}
            placedComponents={editor.circuit.components}
            selectedComponentId={editor.selectedComponentId}
            onSelectPlacedComponent={handleSelectPlacedComponent}
            onSelectComponent={(item) => {
              setActivePlacementItem((prev) => (prev?.id === item?.id ? null : item));
              setPlacementRotation(0);
            }}
            isCollapsed={effectiveSidebarCollapsed}
            onToggleCollapse={handleToggleSidebar}
          />
        </div>
        {!effectiveSidebarCollapsed && (
          <PanelSplitter
            width={preferences.sidebarWidth}
            minWidth={SIDEBAR_MIN_WIDTH}
            maxWidth={SIDEBAR_MAX_WIDTH}
            onResize={handleSidebarResize}
          />
        )}
      </aside>

      <div
        id="workspace-canvas"
        style={{ gridArea: "canvas" }}
        className="relative w-full h-full min-w-0 overflow-hidden"
      >
        <CircuitCanvas
          ref={canvasRef}
          onContextMenuChange={setIsContextMenuOpen}
          circuit={editor.circuit}
          routingMap={routing.routingMap}
          unroutableConnectionIds={routing.unroutableConnectionIds}
          onActiveManipulationChange={setCanvasManipulation}
          selectedCatalogItem={selectedCatalogItem}
          selectedComponentId={editor.selectedComponentId}
          selectedJunctionId={editor.selectedJunctionId}
          selectedConnectionId={editor.selectedConnectionId}
          selectedNodeIds={editor.selectedNodeIds}
          selectedEdgeIds={editor.selectedEdgeIds}
          selectedParams={currentParams}
          activePlacementItem={activePlacementItem}
          placementRotation={placementRotation}
          onSetPlacementRotation={setPlacementRotation}
          onClearPlacementMode={() => {
            setActivePlacementItem(null);
            setPlacementRotation(0);
          }}
          onSetPlacementItem={(item) => {
            setActivePlacementItem(item);
            setPlacementRotation(0);
          }}
          smartAssistanceEnabled={preferences.smartAssistanceEnabled}
          isPropertiesOpen={isPropertiesOpen}
          onCloseProperties={() => {
            setIsPropertiesOpen(false);
          }}
          onOpenProperties={() => {
            setIsPropertiesOpen(true);
          }}
          onSelectNode={(id) => {
            editor.setSelectedComponentId(id);
            if (id) {
              setActivePlacementItem(null);
            } else {
              setIsPropertiesOpen(false);
            }
          }}
          onSelectEdge={(id) => {
            editor.setSelectedConnectionId(id);
            if (id) {
              setIsPropertiesOpen(false);
              setActivePlacementItem(null);
            }
          }}
          onSelectNodes={editor.setSelectedNodeIds}
          onSelectEdges={editor.setSelectedEdgeIds}
          onSelectAll={editor.selectAll}
          onCopySelection={editor.copySelection}
          onPasteClipboard={editor.pasteClipboard}
          canPaste={editor.canPaste}
          onPlaceComponent={editor.placeComponent}
          onPlaceGroundAttached={editor.placeGroundAttached}
          onSplitWireAndConnect={editor.splitWireAndConnect}
          onAddJunction={editor.addJunction}
          onMoveComponent={editor.moveComponent}
          onMoveJunction={editor.moveJunction}
          onRotateComponent={editor.rotateComponent}
          onConnectEndpoints={editor.connectEndpoints}
          onUpdateWireWaypoints={editor.updateWireWaypoints}
          onDeleteComponent={editor.deleteComponent}
          onDeleteJunction={editor.deleteJunction}
          onDeleteConnection={editor.deleteConnection}
          onDeleteSelected={editor.deleteSelectedElements}
          onInsertJunctionOnWire={editor.insertJunctionOnWire}
          onUpdateParams={(params) => {
            if (selectedInstance) {
              editor.updateComponentParams(selectedInstance.id, params);
            }
          }}
          onClearSelectedComponent={() => {
            editor.setSelectedComponentId(null);
            setIsPropertiesOpen(false);
          }}
          canUndo={editor.canUndo}
          canRedo={editor.canRedo}
          onUndo={editor.undo}
          onRedo={editor.redo}
        />
      </div>

      <section
        id="workspace-dock"
        style={{ gridArea: "dock" }}
        className={
          isBottomDock
            ? "w-full shrink-0 relative flex flex-col"
            : "h-full shrink-0 relative flex flex-row"
        }
      >
        {!preferences.isDockCollapsed && !preferences.isDockMaximized && (
          <DockSplitter
            orientation={isBottomDock ? "horizontal" : "vertical"}
            size={isBottomDock ? preferences.dockHeight : preferences.dockWidth}
            minSize={isBottomDock ? DOCK_MIN_HEIGHT : DOCK_MIN_WIDTH}
            maxSize={isBottomDock ? DOCK_MAX_HEIGHT : DOCK_MAX_WIDTH}
            onResize={handleDockResize}
          />
        )}
        <ResultsDock
          key="results-dock-singleton"
          simulation={simulation}
          circuit={editor.circuit}
          dockPosition={preferences.dockPosition}
          onToggleDockPosition={handleToggleDockPosition}
          isCollapsed={preferences.isDockCollapsed}
          onToggleCollapse={handleToggleDockCollapse}
          isMaximized={preferences.isDockMaximized}
          onToggleMaximize={handleToggleDockMaximize}
          dockHeight={preferences.dockHeight}
          dockWidth={preferences.dockWidth}
        />
      </section>

      <ComponentBrowserModal
        isOpen={isComponentBrowserOpen}
        onClose={() => setIsComponentBrowserOpen(false)}
        onSelectComponent={handleSelectFromBrowser}
        activePlacementItemId={activePlacementItem?.id}
      />
    </div>
  );
};

export default function App() {
  return (
    <ThemeProvider>
      <ReactFlowProvider>
        <WorkspaceApp />
      </ReactFlowProvider>
    </ThemeProvider>
  );
}
