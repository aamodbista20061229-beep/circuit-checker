import React, { useEffect, useState } from "react";
import type { CircuitDocument } from "../../types/circuit";
import type { UseSimulationReturn } from "../../hooks/useSimulation";
import type { DockPosition } from "../../utils/workspacePreferences";
import { ResultsOverviewTab } from "./ResultsOverviewTab";
import { ResultsTableTab } from "./ResultsTableTab";
import { PhasorTableTab } from "./PhasorTableTab";
import { DiagnosticsTab } from "./DiagnosticsTab";

export type ResultsTabId =
  | "overview"
  | "table"
  | "phasors"
  | "diagnostics";

export interface ResultsDockProps {
  simulation: UseSimulationReturn;
  circuit: CircuitDocument;
  className?: string;
  dockPosition?: DockPosition;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  dockHeight?: number;
  dockWidth?: number;
  onSelectComponent?: (id: string) => void;
}

export const ResultsDock: React.FC<ResultsDockProps> = ({
  simulation,
  circuit,
  className = "",
  dockPosition = "bottom",
  isCollapsed: isCollapsedProp,
  onToggleCollapse,
  dockHeight = 300,
  dockWidth = 380,
  onSelectComponent,
}) => {
  const [internalCollapsed, setInternalCollapsed] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<ResultsTabId>("overview");

  const isCollapsed = isCollapsedProp !== undefined ? isCollapsedProp : internalCollapsed;

  const handleToggleCollapse = () => {
    if (onToggleCollapse) {
      onToggleCollapse();
    } else {
      setInternalCollapsed((prev) => !prev);
    }
  };

  const handleHeaderClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest("button, [role='button'], input, select, a")) {
      return;
    }
    handleToggleCollapse();
  };

  const mode = simulation.snapshot?.mode ?? circuit.analysis.mode;
  const hasResults = simulation.snapshot !== null;
  const inFlight = simulation.isSimulating || simulation.isValidating;

  // Auto-expand and select appropriate tab on successful simulation run
  useEffect(() => {
    if (simulation.status === "success" && simulation.snapshot) {
      if (isCollapsed) {
        handleToggleCollapse();
      }
      // Select the most natural tab for the analysis mode
      if (simulation.snapshot.mode === "ac") {
        setActiveTab("phasors");
      } else if (simulation.snapshot.mode === "transient") {
        setActiveTab("overview");
      } else {
        setActiveTab("table");
      }
    }
  }, [simulation.status, simulation.snapshot?.runId]);

  // Auto-expand and switch to diagnostics on simulation or validation error
  useEffect(() => {
    if (simulation.status === "error") {
      if (isCollapsed) {
        handleToggleCollapse();
      }
      setActiveTab("diagnostics");
    }
  }, [simulation.status, simulation.error]);

  const diagnosticsCount =
    (simulation.validation?.diagnostics?.length ?? 0) +
    (simulation.error ? 1 : 0);

  if (dockPosition === "right" && isCollapsed) {
    return (
      <div
        data-testid="results-dock"
        className={`w-[38px] h-full border-l border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex flex-col items-center py-2 z-30 select-none ${className}`}
        style={{ backgroundColor: "var(--bg-elevated)" }}
      >
        <button
          type="button"
          onClick={handleToggleCollapse}
          data-testid="results-dock-toggle"
          className="w-7 h-7 flex items-center justify-center rounded hover:bg-[var(--bg-main)] text-[var(--text-primary)] transition-colors"
          title="Expand Results Dock"
          aria-expanded={false}
          aria-label="Expand Results Dock"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <div
          className="mt-6 text-[10.5px] font-semibold tracking-wider text-[var(--text-secondary)] uppercase select-none cursor-pointer"
          style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
          onClick={handleToggleCollapse}
        >
          SIMULATION RESULTS
        </div>
        {simulation.isStale && hasResults && (
          <span className="w-2 h-2 mt-4 rounded-full bg-amber-400 animate-pulse" title="Stale results" />
        )}
        {diagnosticsCount > 0 && (
          <span className="mt-3 px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-rose-500 text-white">
            {diagnosticsCount}
          </span>
        )}
      </div>
    );
  }

  const isBottom = dockPosition === "bottom";

  return (
    <div
      data-testid="results-dock"
      className={`bg-[var(--bg-elevated)] transition-[height,width] duration-200 ease-in-out flex flex-col z-30 select-none ${
        isBottom ? "w-full border-t" : "h-full border-l"
      } border-[var(--border-subtle)] ${className}`}
      style={{
        height: isBottom ? (isCollapsed ? 38 : dockHeight) : "100%",
        width: !isBottom ? (isCollapsed ? 38 : dockWidth) : "100%",
        backgroundColor: "var(--bg-elevated)",
      }}
    >
      {/* Dock Bar / Header */}
      <div
        onClick={handleHeaderClick}
        className="h-[38px] px-3 flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-main)] text-xs shrink-0 cursor-pointer select-none transition-colors hover:bg-[var(--bg-elevated)]/40"
        title={isCollapsed ? "Click header to expand Simulation Results" : undefined}
      >
        {/* Left: Collapsed toggle, Mode, and Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto whitespace-nowrap min-w-0">
          {/* Expand/Collapse Button */}
          <button
            type="button"
            onClick={handleToggleCollapse}
            data-testid="results-dock-toggle"
            className="flex items-center gap-1.5 px-2 py-1 rounded hover:bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium transition-colors shrink-0"
            title={isCollapsed ? "Expand Results Dock" : "Collapse Results Dock"}
            aria-expanded={!isCollapsed}
          >
            <svg
              className={`w-3.5 h-3.5 transition-transform duration-200 ${
                isCollapsed ? "rotate-0" : "rotate-180"
              }`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              {isBottom ? (
                <polyline points="18 15 12 9 6 15" />
              ) : (
                <polyline points="9 18 15 12 9 6" />
              )}
            </svg>
            <span className="font-semibold text-[11px] tracking-wide whitespace-nowrap">
              SIMULATION RESULTS
            </span>
          </button>

          {/* Collapsed Expand Hint */}
          {isCollapsed && (
            <span className="text-[10px] text-[var(--text-secondary)] opacity-70 hidden sm:inline-flex items-center gap-1 select-none">
              <span>(Click to expand)</span>
            </span>
          )}

          {/* Mode Pill */}
          <span className="px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] shrink-0 whitespace-nowrap">
            {mode}
          </span>

          {/* Stale Pill */}
          {simulation.isStale && hasResults && (
            <span
              data-testid="stale-pill"
              className="px-2 py-0.5 rounded text-[10px] font-medium bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1 shrink-0 whitespace-nowrap"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
              Stale
            </span>
          )}

          {/* Tabs (visible when expanded) */}
          {!isCollapsed && (
            <div className="flex items-center gap-1 ml-2 pl-2 border-l border-[var(--border-subtle)] whitespace-nowrap">
              <button
                type="button"
                onClick={() => setActiveTab("overview")}
                data-testid="tab-overview"
                className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                  activeTab === "overview"
                    ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm font-semibold"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/50"
                }`}
              >
                Overview
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("table")}
                data-testid="tab-table"
                className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                  activeTab === "table"
                    ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm font-semibold"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/50"
                }`}
              >
                DC Operating Point
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("phasors")}
                data-testid="tab-phasors"
                className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                  activeTab === "phasors"
                    ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm font-semibold"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/50"
                }`}
              >
                AC Phasors
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("diagnostics")}
                data-testid="tab-diagnostics"
                className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                  activeTab === "diagnostics"
                    ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm font-semibold"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/50"
                }`}
              >
                <span>Diagnostics</span>
                {diagnosticsCount > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[9px] font-bold ${
                      simulation.error
                        ? "bg-rose-500 text-white"
                        : "bg-amber-500 text-black"
                    }`}
                  >
                    {diagnosticsCount}
                  </span>
                )}
              </button>
            </div>
          )}
        </div>

        {/* Right: Status badge, Run/Cancel controls */}
        <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
          {/* Status Indicator */}
          {inFlight ? (
            <div className="flex items-center gap-1.5 text-sky-400 font-medium text-[11px]">
              <span className="w-2 h-2 rounded-full border-2 border-sky-400 border-t-transparent animate-spin" />
              <span>{simulation.isValidating ? "Validating..." : "Simulating..."}</span>
            </div>
          ) : simulation.status === "error" ? (
            <div
              data-testid="results-dock-error-badge"
              className="flex items-center gap-1.5 text-rose-400 font-medium text-[11px]"
            >
              <span className="w-2 h-2 rounded-full bg-rose-400" />
              <span>
                {simulation.error?.code === "CIRCUIT_VALIDATION_ERROR" ||
                simulation.validation?.diagnostics?.some((d) => d.severity === "error")
                  ? "Validation Error"
                  : "Simulation Error"}
              </span>
              {diagnosticsCount > 0 && (
                <span
                  data-testid="dock-header-diagnostics-badge"
                  className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-rose-500 text-white"
                  title={`${diagnosticsCount} diagnostic issue(s)`}
                >
                  {diagnosticsCount}
                </span>
              )}
            </div>
          ) : simulation.isStale && hasResults ? (
            <div
              data-testid="results-dock-stale-badge"
              className="flex items-center gap-1.5 text-amber-400 font-medium text-[11px]"
            >
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
              <span>Stale Results (Circuit Modified)</span>
            </div>
          ) : hasResults && simulation.status === "success" ? (
            <div className="flex items-center gap-1.5 text-emerald-400 font-medium text-[11px]">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              <span>Ready ({simulation.executionDurationMs?.toFixed(1) ?? "0"} ms)</span>
            </div>
          ) : (
            <span className="text-[11px] text-[var(--text-muted)]">
              Ready to simulate
            </span>
          )}

          {/* Cancel Button (when running) */}
          {inFlight && (
            <button
              type="button"
              onClick={simulation.cancelSimulation}
              data-testid="dock-cancel-button"
              className="px-2.5 py-1 rounded bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 font-medium text-[11px] transition-colors border border-rose-500/30"
            >
              Cancel
            </button>
          )}

          {/* Quick Re-run Button */}
          {!inFlight && hasResults && (
            <button
              type="button"
              onClick={() => {
                void simulation.runSimulation();
              }}
              disabled={!simulation.canSimulate}
              data-testid="dock-rerun-button"
              className="px-2.5 py-1 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-main)] text-[var(--text-primary)] font-medium text-[11px] transition-colors border border-[var(--border-subtle)] disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Re-run
            </button>
          )}




          {/* Minimize / Expand Icon Button */}
          <button
            type="button"
            onClick={handleToggleCollapse}
            aria-label={isCollapsed ? "Expand panel" : "Collapse panel"}
            className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
          >
            <svg
              className={`w-4 h-4 transition-transform duration-200 ${
                isCollapsed ? "rotate-0" : "rotate-180"
              }`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              {isBottom ? (
                <polyline points="18 15 12 9 6 15" />
              ) : (
                <polyline points="9 18 15 12 9 6" />
              )}
            </svg>
          </button>
        </div>
      </div>

      {/* Expanded Content Area with In-flight Preservation Overlay */}
      {!isCollapsed && (
        <div className="flex-1 min-h-0 relative overflow-hidden bg-[var(--bg-elevated)]">
          {/* Subtle in-flight loading overlay preserving previous results underneath */}
          {inFlight && (
            <div
              data-testid="dock-loading-overlay"
              className="absolute inset-0 bg-[var(--bg-elevated)]/60 backdrop-blur-[1px] z-20 flex items-center justify-center gap-2 pointer-events-none"
            >
              <div className="flex items-center gap-2.5 px-4 py-2 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] shadow-md text-xs font-medium text-[var(--text-primary)]">
                <span className="w-3.5 h-3.5 rounded-full border-2 border-sky-400 border-t-transparent animate-spin" />
                <span>
                  {simulation.isValidating
                    ? "Validating topology..."
                    : "Running MNA numerical simulation..."}
                </span>
              </div>
            </div>
          )}

          {/* Active Tab Content */}
          <div className="w-full h-full flex flex-col min-h-0 overflow-hidden">
            {activeTab === "overview" && (
              <ResultsOverviewTab
                status={simulation.status}
                mode={mode}
                snapshot={simulation.snapshot}
                circuit={circuit}
                isStale={simulation.isStale}
                executionDurationMs={simulation.executionDurationMs}
                lastRunTimestamp={simulation.lastRunTimestamp}
                canSimulate={simulation.canSimulate}
                isSimulating={simulation.isSimulating}
                configuredEngine={simulation.configuredEngine}
                verification={simulation.latestResult?.verification}
                onRerun={() => {
                  void simulation.runSimulation();
                }}
              />
            )}

            {activeTab === "table" && (
              <ResultsTableTab
                snapshot={simulation.snapshot}
                circuit={circuit}
                isStale={simulation.isStale}
              />
            )}

            {activeTab === "phasors" && (
              <PhasorTableTab
                snapshot={simulation.snapshot}
                latestResult={simulation.latestResult}
                circuit={circuit}
                isStale={simulation.isStale}
              />
            )}

            {activeTab === "diagnostics" && (
              <DiagnosticsTab
                diagnostics={simulation.validation?.diagnostics}
                error={simulation.error}
                verification={simulation.latestResult?.verification}
                onSelectComponent={onSelectComponent}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
