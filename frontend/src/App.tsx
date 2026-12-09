import React, { useMemo, useState } from "react";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { ThemeProvider } from "./context/ThemeContext";
import { TopToolbar } from "./components/layout/TopToolbar";
import { ComponentLibrary } from "./components/library/ComponentLibrary";
import { CircuitCanvas } from "./components/canvas/CircuitCanvas";
import { COMPONENT_CATALOG } from "./data/componentCatalog";
import { useCircuitEditor } from "./hooks/useCircuitEditor";
import { useSimulation } from "./hooks/useSimulation";
import { AnalysisMode, ComponentCatalogItem } from "./types/workspace";
import { ResultsDock } from "./components/results/ResultsDock";

import {
  componentToDisplayParams,
  toBackendAnalysisMode,
  toCatalogType,
} from "./utils/circuitAdapter";
import { computeCircuitRouting } from "./utils/wireGeometry";



const WorkspaceApp: React.FC = () => {
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>("DC");
  const [activePlacementItem, setActivePlacementItem] = useState<ComponentCatalogItem | null>(null);
  const [placementRotation, setPlacementRotation] = useState<number>(0);
  const [isPropertiesOpen, setIsPropertiesOpen] = useState<boolean>(false);
  const editor = useCircuitEditor();
  const routing = useMemo(
    () => computeCircuitRouting(editor.circuit),
    [editor.circuit],
  );
  const simulation = useSimulation({
    circuit: editor.circuit,
    unroutableConnectionIds: routing.unroutableConnectionIds,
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
    editor.setAnalysisMode(toBackendAnalysisMode(mode));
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

  return (
    <div
      className="h-screen w-screen flex flex-col overflow-hidden"
      style={{
        backgroundColor: "var(--bg-main)",
        color: "var(--text-primary)",
      }}
    >
      <TopToolbar
        analysisMode={analysisMode}
        onAnalysisModeChange={handleAnalysisModeChange}
        canSimulate={simulation.canSimulate}
        isSimulating={simulation.isSimulating}
        isValidating={simulation.isValidating}
        simulationDisabledReason={simulation.disabledReason}
        onRunSimulation={() => {
          void simulation.runSimulation();
        }}
      />

      <div className="flex-1 w-full h-full relative overflow-hidden">
        <CircuitCanvas
          circuit={editor.circuit}
          routingMap={routing.routingMap}
          unroutableConnectionIds={routing.unroutableConnectionIds}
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
        />
      </div>

      <ResultsDock simulation={simulation} circuit={editor.circuit} />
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
