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
  const [catalogSelection, setCatalogSelection] = useState<ComponentCatalogItem | null>(null);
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
    return catalogSelection;
  }, [selectedInstance, catalogSelection]);

  const currentParams = useMemo(() => {
    if (selectedInstance) {
      return componentToDisplayParams(selectedInstance);
    }
    return catalogSelection?.defaultParams;
  }, [selectedInstance, catalogSelection]);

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
          selectedConnectionId={editor.selectedConnectionId}
          selectedParams={currentParams}
          onSelectNode={(id) => {
            editor.setSelectedComponentId(id);
            if (id) setCatalogSelection(null);
          }}
          onSelectEdge={editor.setSelectedConnectionId}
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
            setCatalogSelection(null);
          }}
          canUndo={editor.canUndo}
          canRedo={editor.canRedo}
          onUndo={editor.undo}
          onRedo={editor.redo}
        />
        <ComponentLibrary
          selectedComponent={catalogSelection}
          onSelectComponent={(item) => {
            setCatalogSelection(item);
            if (item) {
              editor.placeComponent(item.type, { x: 320, y: 220 });
            }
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
