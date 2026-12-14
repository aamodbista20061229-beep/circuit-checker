import React, { useEffect, useMemo, useRef, useState } from "react";
import type { CircuitDocument } from "../../types/circuit";
import type { UseSimulationReturn } from "../../hooks/useSimulation";
import {
  discoverAvailableSignals,
  type SignalDefinition,
  type SmoothingConfig,
  DEFAULT_SMOOTHING_CONFIG,
} from "../../utils/waveformSignalEngine";
import { SignalBrowser } from "./SignalBrowser";
import { MultiPlotCanvas, type SubplotConfig } from "./MultiPlotCanvas";
import { MeasurementsTable } from "./MeasurementsTable";
import { SmoothingPopover } from "./SmoothingPopover";
import { generateWaveformCsv, downloadCsvFile } from "../../utils/waveformExport";

export interface WaveformStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  isMinimized?: boolean;
  onToggleMinimize?: () => void;
  simulation: UseSimulationReturn;
  circuit: CircuitDocument;
}

export const WaveformStudioModal: React.FC<WaveformStudioModalProps> = ({
  isOpen,
  onClose,
  isMinimized: isMinimizedProp = false,
  onToggleMinimize,
  simulation,
  circuit,
}) => {
  const [smoothingConfig, setSmoothingConfig] = useState<SmoothingConfig>(DEFAULT_SMOOTHING_CONFIG);
  const [isSmoothingPopoverOpen, setIsSmoothingPopoverOpen] = useState(false);
  const isMinimized = isMinimizedProp;

  // Helper to compute horizontally centered and top-offset position
  const computeCenteredPosition = (w: number) => {
    const vpW = typeof window !== "undefined" ? window.innerWidth : 1280;
    const initialX = Math.max(16, Math.round((vpW - w) / 2));
    const initialY = 48; // Near the top with consistent comfortable margin below toolbar
    return { x: initialX, y: initialY };
  };

  // Position and Size for floating workspace
  const [size, setSize] = useState(() => {
    const vpW = typeof window !== "undefined" ? window.innerWidth : 1280;
    const vpH = typeof window !== "undefined" ? window.innerHeight : 800;
    const targetW = Math.min(1080, Math.max(680, vpW - 64));
    const targetH = Math.min(620, Math.max(420, vpH - 120));
    return { width: targetW, height: targetH };
  });

  const [pos, setPos] = useState(() => computeCenteredPosition(size.width));

  // Whenever the modal opens (transitions from closed to open), center horizontally near top
  const prevIsOpenRef = useRef(false);
  useEffect(() => {
    if (isOpen && !prevIsOpenRef.current) {
      const vpW = typeof window !== "undefined" ? window.innerWidth : 1280;
      const vpH = typeof window !== "undefined" ? window.innerHeight : 800;
      const targetW = Math.min(1080, Math.max(680, vpW - 64));
      const targetH = Math.min(620, Math.max(420, vpH - 120));
      setSize({ width: targetW, height: targetH });
      setPos(computeCenteredPosition(targetW));
    }
    prevIsOpenRef.current = isOpen;
  }, [isOpen]);

  const isDraggingRef = useRef(false);
  const dragOffsetRef = useRef({ x: 0, y: 0 });
  const isResizingRef = useRef(false);
  const resizeStartRef = useRef({ x: 0, y: 0, width: 0, height: 0 });

  // Multi-plot Subplot configurations
  const [plots, setPlots] = useState<SubplotConfig[]>([
    { id: "p1", title: "Plot 1: Voltages", signalIds: [] },
    { id: "p2", title: "Plot 2: Currents", signalIds: [] },
  ]);
  const [activePlotId, setActivePlotId] = useState<string>("p1");

  // Shared Cursors
  const [cursorA, setCursorA] = useState<number | null>(null);
  const [cursorB, setCursorB] = useState<number | null>(null);

  // Keyboard Escape listener
  useEffect(() => {
    if (!isOpen || isMinimized) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isMinimized, onClose]);

  // Extract switch event markers
  const eventMarkers = useMemo(() => {
    const markers: { time_s: number; label: string; target_state?: "open" | "closed" }[] = [];
    for (const comp of circuit.components) {
      if (comp.type === "switch") {
        const events = (comp.parameters as any).switching_events ?? [];
        for (const evt of events) {
          markers.push({
            time_s: evt.time_s,
            label: `${comp.designator} → ${evt.target_state}`,
            target_state: evt.target_state,
          });
        }
      }
    }
    return markers.sort((a, b) => a.time_s - b.time_s);
  }, [circuit]);

  const eventTimes = useMemo(() => eventMarkers.map((m) => m.time_s), [eventMarkers]);

  // Discover all signals
  const allSignals = useMemo(() => {
    return discoverAvailableSignals(circuit, simulation.snapshot, eventTimes, smoothingConfig);
  }, [circuit, simulation.snapshot, eventTimes, smoothingConfig]);

  const timePoints = useMemo(() => {
    if (!simulation.snapshot || simulation.snapshot.mode !== "transient") return [];
    const firstNode = Object.keys(simulation.snapshot.nodeVoltages)[0];
    const meas = simulation.snapshot.nodeVoltages[firstNode];
    return (meas && meas.kind === "waveform") ? meas.timePoints : [];
  }, [simulation.snapshot]);

  // Seed default signals if plots are empty
  useEffect(() => {
    if (allSignals.length > 0 && plots[0].signalIds.length === 0 && (plots[1]?.signalIds.length ?? 0) === 0) {
      const vSigs = allSignals.filter((s) => s.kind === "voltage").slice(0, 2).map((s) => s.id);
      const iSigs = allSignals.filter((s) => s.kind === "current").slice(0, 2).map((s) => s.id);

      setPlots([
        { id: "p1", title: "Plot 1: Voltages (V)", signalIds: vSigs },
        { id: "p2", title: "Plot 2: Currents (A)", signalIds: iSigs },
      ]);
    }
  }, [allSignals]);

  // Toggle signal in active plot
  const handleToggleSignalInPlot = (plotId: string, signalId: string) => {
    setPlots((prev) =>
      prev.map((p) => {
        if (p.id !== plotId) return p;
        const exists = p.signalIds.includes(signalId);
        const nextIds = exists
          ? p.signalIds.filter((id) => id !== signalId)
          : [...p.signalIds, signalId];
        return { ...p, signalIds: nextIds };
      })
    );
  };

  const handleAddPlot = () => {
    const nextNum = plots.length + 1;
    const newPlot: SubplotConfig = {
      id: `p${Date.now()}`,
      title: `Plot ${nextNum}`,
      signalIds: [],
    };
    setPlots((prev) => [...prev, newPlot]);
    setActivePlotId(newPlot.id);
  };

  const handleRemovePlot = (plotId: string) => {
    setPlots((prev) => prev.filter((p) => p.id !== plotId));
    if (activePlotId === plotId) {
      const remaining = plots.filter((p) => p.id !== plotId);
      if (remaining.length > 0) setActivePlotId(remaining[0].id);
    }
  };

  const handleRenamePlot = (plotId: string, newTitle: string) => {
    setPlots((prev) =>
      prev.map((p) => (p.id === plotId ? { ...p, title: newTitle } : p))
    );
  };

  // CSV Export
  const handleExportCsv = () => {
    const activeIds = new Set(plots.flatMap((p) => p.signalIds));
    const exportSignals = allSignals.filter((s) => activeIds.has(s.id));
    const csv = generateWaveformCsv({
      timePoints,
      signals: exportSignals.length > 0 ? exportSignals : allSignals,
      circuitTitle: circuit.schema_version ? "Circuit Simulation" : "Circuit",
      runId: simulation.snapshot?.runId,
    });
    downloadCsvFile(csv, "simulation_waveforms.csv");
  };

  // Natural dragging via top bar
  const handleMouseDownHeader = (e: React.MouseEvent) => {
    isDraggingRef.current = true;
    dragOffsetRef.current = {
      x: e.clientX - pos.x,
      y: e.clientY - pos.y,
    };

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!isDraggingRef.current) return;
      setPos({
        x: Math.max(16, Math.min(window.innerWidth - 320, moveEvent.clientX - dragOffsetRef.current.x)),
        y: Math.max(44, Math.min(window.innerHeight - 80, moveEvent.clientY - dragOffsetRef.current.y)),
      });
    };

    const handleMouseUp = () => {
      isDraggingRef.current = false;
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  // Natural corner resize
  const handleMouseDownResize = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    isResizingRef.current = true;
    resizeStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      width: size.width,
      height: size.height,
    };

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!isResizingRef.current) return;
      const dx = moveEvent.clientX - resizeStartRef.current.x;
      const dy = moveEvent.clientY - resizeStartRef.current.y;
      setSize({
        width: Math.max(720, Math.min(window.innerWidth - pos.x - 16, resizeStartRef.current.width + dx)),
        height: Math.max(440, Math.min(window.innerHeight - pos.y - 16, resizeStartRef.current.height + dy)),
      });
    };

    const handleMouseUp = () => {
      isResizingRef.current = false;
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  if (!isOpen) return null;

  if (isMinimized) {
    return (
      <div
        className="fixed bottom-4 right-4 z-50 flex items-center gap-2.5 px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-lg backdrop-blur-md cursor-pointer hover:border-[var(--accent-primary)] transition-all select-none"
        onClick={onToggleMinimize}
        data-testid="waveform-studio-minimized-pill"
        title="Click to restore Waveform Studio"
      >
        <div className="w-2 h-2 rounded-full bg-[var(--accent-primary)] animate-pulse" />
        <span className="font-semibold text-xs tracking-tight">Waveform Studio</span>
        <span className="text-[10px] px-1.5 py-0.2 rounded font-mono bg-[var(--bg-elevated)] text-[var(--text-muted)] border border-[var(--border-subtle)]">
          {plots.length} {plots.length === 1 ? "Plot" : "Plots"}
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          className="ml-1 text-[var(--text-muted)] hover:text-red-400 p-0.5 rounded transition-colors text-xs"
          title="Close Waveform Studio"
          aria-label="Close"
        >
          ✕
        </button>
      </div>
    );
  }

  const activeSignalMap = new Map<string, SignalDefinition>();
  for (const s of allSignals) activeSignalMap.set(s.id, s);

  const activeIdsList = Array.from(new Set(plots.flatMap((p) => p.signalIds)));
  const visibleSignalsInStudio = activeIdsList
    .map((id) => activeSignalMap.get(id))
    .filter((s): s is SignalDefinition => !!s);

  const activeSignalsByPlot = plots.reduce((acc, p) => {
    acc[p.id] = p.signalIds;
    return acc;
  }, {} as Record<string, string[]>);

  return (
    <div
      className="fixed z-50 flex flex-col rounded-xl border overflow-hidden backdrop-blur-md transition-shadow"
      style={{
        left: pos.x,
        top: pos.y,
        width: size.width,
        height: size.height,
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
        color: "var(--text-primary)",
        boxShadow: "var(--shadow-panel)",
      }}
      data-testid="waveform-studio-modal"
    >
      {/* Studio Header Bar - Circuit Builder native integrated header */}
      <div
        onMouseDown={handleMouseDownHeader}
        className="flex items-center justify-between px-3 h-10 border-b select-none shrink-0 cursor-move"
        style={{
          borderColor: "var(--border-subtle)",
          backgroundColor: "var(--bg-main)",
        }}
      >
        <div className="flex items-center gap-2.5">
          <div
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: "var(--accent-primary)" }}
          />
          <span className="font-semibold text-[12px] tracking-tight">
            Waveform Studio
          </span>
          <span className="text-[10px] px-1.5 py-0.2 rounded font-mono text-[var(--text-muted)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
            {timePoints.length} points
          </span>
        </div>

        {/* Global Controls */}
        <div
          className="flex items-center gap-2"
          onMouseDown={(e) => e.stopPropagation()}
        >
          {/* Smoothing Configuration Button */}
          <button
            type="button"
            onClick={() => setIsSmoothingPopoverOpen(true)}
            className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors flex items-center gap-1.5 ${
              smoothingConfig.enabled
                ? "bg-[var(--accent-muted)] text-[var(--accent-primary)] border-[var(--accent-primary)]/40 font-semibold"
                : "bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]"
            }`}
            title="Configure Display Smoothing (preserves raw simulation samples for measurements)"
            data-testid="waveform-studio-smoothing-btn"
          >
            <span>Smooth: {smoothingConfig.enabled ? "ON" : "OFF"}</span>
            <span className="text-[9px] opacity-70">▾</span>
          </button>

          {/* Add Subplot */}
          <button
            type="button"
            onClick={handleAddPlot}
            className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-[var(--bg-elevated)] hover:bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            title="Add Subplot"
          >
            <span className="text-[12px] leading-none">+</span>
            <span>Plot</span>
          </button>

          {/* Export CSV */}
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-2 py-1 rounded text-[11px] font-medium bg-[var(--bg-elevated)] hover:bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            title="Export raw signal data to CSV"
          >
            Export CSV
          </button>

          <div className="w-[1px] h-4 bg-[var(--border-subtle)] mx-0.5" />

          {/* Window Actions: Only Minimize and Close per Section 13 */}
          <div className="flex items-center gap-1">
            {onToggleMinimize && (
              <button
                type="button"
                onClick={onToggleMinimize}
                className="w-7 h-7 flex items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
                title="Minimize Waveform Studio"
                data-testid="waveform-studio-minimize-btn"
                aria-label="Minimize"
              >
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 flex items-center justify-center rounded text-[var(--text-muted)] hover:text-red-400 hover:bg-red-500/10 transition-colors"
              title="Close Waveform Studio"
              data-testid="waveform-studio-close-btn"
              aria-label="Close"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* Main Studio Body */}
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden relative">
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left: Signal Explorer */}
          <SignalBrowser
            signals={allSignals}
            activeSignalIdsByPlot={activeSignalsByPlot}
            activePlotId={activePlotId}
            plots={plots}
            onSelectPlot={setActivePlotId}
            onToggleSignalInPlot={handleToggleSignalInPlot}
            className="w-64 shrink-0"
          />

          {/* Right: Multi-plot Graph Area */}
          <MultiPlotCanvas
            plots={plots}
            signals={allSignals}
            timePoints={timePoints}
            eventMarkers={eventMarkers}
            activePlotId={activePlotId}
            onSelectPlot={setActivePlotId}
            onRemovePlot={handleRemovePlot}
            onRenamePlot={handleRenamePlot}
            cursorA={cursorA}
            cursorB={cursorB}
            onUpdateCursorA={setCursorA}
            onUpdateCursorB={setCursorB}
            className="flex-1"
          />
        </div>

        {/* Bottom: Engineering Measurements & Cursor Delta Readouts */}
        <MeasurementsTable
          signals={visibleSignalsInStudio}
          timePoints={timePoints}
          cursorA={cursorA}
          cursorB={cursorB}
          eventTimes={eventTimes}
          className="shrink-0"
        />

        {/* Subtle, non-OS natural resize grip at bottom-right corner */}
        <div
          onMouseDown={handleMouseDownResize}
          className="absolute right-0 bottom-0 w-3.5 h-3.5 cursor-nwse-resize flex items-end justify-end p-0.5 opacity-40 hover:opacity-100 transition-opacity"
          title="Resize workspace"
        >
          <svg className="w-2.5 h-2.5 text-[var(--text-muted)]" viewBox="0 0 10 10" fill="currentColor">
            <circle cx="8" cy="8" r="1" />
            <circle cx="5" cy="8" r="1" />
            <circle cx="8" cy="5" r="1" />
          </svg>
        </div>
      </div>

      {/* Smoothing Configuration Modal Popover */}
      <SmoothingPopover
        isOpen={isSmoothingPopoverOpen}
        onClose={() => setIsSmoothingPopoverOpen(false)}
        config={smoothingConfig}
        onChangeConfig={setSmoothingConfig}
      />
    </div>
  );
};
