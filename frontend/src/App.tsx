import React, { useState } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import { ThemeProvider } from "./context/ThemeContext";
import { TopToolbar } from "./components/layout/TopToolbar";
import { ComponentLibrary } from "./components/library/ComponentLibrary";
import { CircuitCanvas } from "./components/canvas/CircuitCanvas";
import { AnalysisMode, ComponentCatalogItem, ComponentParameters } from "./types/workspace";

const WorkspaceApp: React.FC = () => {
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>("DC");
  const [selectedComponent, setSelectedComponent] = useState<ComponentCatalogItem | null>(null);
  const [paramsMap, setParamsMap] = useState<Record<string, ComponentParameters>>({});

  const handleUpdateParams = (params: ComponentParameters) => {
    if (!selectedComponent) return;
    setParamsMap((prev) => ({
      ...prev,
      [selectedComponent.id]: params,
    }));
  };

  const currentParams = selectedComponent
    ? paramsMap[selectedComponent.id] || selectedComponent.defaultParams
    : undefined;

  return (
    <div
      className="h-screen w-screen flex flex-col overflow-hidden"
      style={{
        backgroundColor: "var(--bg-main)",
        color: "var(--text-primary)",
      }}
    >
      {/* 52px Fixed Top Engineering Toolbar */}
      <TopToolbar
        analysisMode={analysisMode}
        onAnalysisModeChange={setAnalysisMode}
      />

      {/* Main Workspace Area (Full-Bleed Engineering Canvas with Floating Overlays) */}
      <div className="flex-1 w-full h-full relative overflow-hidden">
        <CircuitCanvas
          selectedComponent={selectedComponent}
          selectedParams={currentParams}
          onUpdateParams={handleUpdateParams}
          onClearSelectedComponent={() => setSelectedComponent(null)}
        />
        <ComponentLibrary
          selectedComponent={selectedComponent}
          paramsMap={paramsMap}
          onSelectComponent={setSelectedComponent}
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
