import React, { useMemo, useState } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import { ThemeProvider } from "./context/ThemeContext";
import { TopToolbar } from "./components/layout/TopToolbar";
import { ComponentLibrary } from "./components/library/ComponentLibrary";
import { CircuitCanvas } from "./components/canvas/CircuitCanvas";
import { COMPONENT_CATALOG } from "./data/componentCatalog";
import { useCircuitEditor } from "./hooks/useCircuitEditor";
import { AnalysisMode, ComponentCatalogItem } from "./types/workspace";
import {
  componentToDisplayParams,
  toBackendAnalysisMode,
  toCatalogType,
} from "./utils/circuitAdapter";

const WorkspaceApp: React.FC = () => {
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>("DC");
  const [activePlacementItem, setActivePlacementItem] = useState<ComponentCatalogItem | null>(null);
  const [placementRotation, setPlacementRotation] = useState<number>(0);
  const [isPropertiesOpen, setIsPropertiesOpen] = useState<boolean>(false);
  const editor = useCircuitEditor();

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
      />

      <div className="flex-1 w-full h-full relative overflow-hidden">
        <CircuitCanvas
          circuit={editor.circuit}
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
            if (editor.selectedComponentId) {
              setIsPropertiesOpen(true);
            }
          }}
          onSelectNode={(id) => {
            editor.setSelectedComponentId(id);
            if (id) {
              setIsPropertiesOpen(true);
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
          onMoveComponent={editor.moveComponent}
          onMoveJunction={editor.moveJunction}
          onRotateComponent={editor.rotateComponent}
          onConnectEndpoints={editor.connectEndpoints}
          onDeleteComponent={editor.deleteComponent}
          onDeleteJunction={editor.deleteJunction}
          onDeleteConnection={editor.deleteConnection}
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
          onSelectComponent={(item) => {
            setActivePlacementItem((prev) => (prev?.id === item?.id ? null : item));
            setPlacementRotation(0);
          }}
        />
      </div>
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
