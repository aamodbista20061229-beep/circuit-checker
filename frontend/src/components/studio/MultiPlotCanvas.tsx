import React, { useMemo, useRef, useState, useEffect } from "react";
import type { SignalDefinition } from "../../utils/waveformSignalEngine";
import { formatEngineering } from "../results/unitFormatting";
import { MathFormattedSignal } from "../../utils/mathTypography";
import { findNearestSample } from "../../utils/waveformSignalEngine";

export interface WaveformEventMarker {
  time_s: number;
  label: string;
  target_state?: "open" | "closed";
}

export interface SubplotConfig {
  id: string;
  title: string;
  signalIds: string[];
}

export interface DataTip {
  id: string;
  plotId: string;
  signalId: string;
  time_s: number;
  val: number;
  xOffset?: number;
  yOffset?: number;
}

export interface ReferenceLine {
  id: string;
  type: "horizontal" | "vertical";
  value: number;
  label: string;
}

export interface SignalCustomization {
  color?: string;
  lineWidth?: number; // 1, 1.5, 2, 3
  lineStyle?: "solid" | "dashed" | "dotted";
  marker?: "none" | "circle" | "square" | "cross";
  visible?: boolean;
}

export interface MultiPlotCanvasProps {
  plots: SubplotConfig[];
  signals: SignalDefinition[];
  timePoints: readonly number[];
  eventMarkers?: WaveformEventMarker[];
  activePlotId: string;
  onSelectPlot: (plotId: string) => void;
  onRemovePlot?: (plotId: string) => void;
  onRenamePlot?: (plotId: string, newTitle: string) => void;
  // Shared measurement cursors
  cursorA: number | null; // time_s
  cursorB: number | null; // time_s
  onUpdateCursorA: (time_s: number | null) => void;
  onUpdateCursorB: (time_s: number | null) => void;
  className?: string;
}

export const PLOT_COLORS = [
  "#38bdf8", // Sky blue
  "#4ade80", // Emerald green
  "#fbbf24", // Amber
  "#f472b6", // Pink
  "#a78bfa", // Purple
  "#34d399", // Mint
  "#f87171", // Coral red
  "#60a5fa", // Blue
];

export const MultiPlotCanvas: React.FC<MultiPlotCanvasProps> = ({
  plots,
  signals,
  timePoints,
  eventMarkers = [],
  activePlotId,
  onSelectPlot,
  onRemovePlot,
  onRenamePlot,
  cursorA,
  cursorB,
  onUpdateCursorA,
  onUpdateCursorB,
  className = "",
}) => {
  // Shared synchronized X domain across all subplots
  const [zoomRangeX, setZoomRangeX] = useState<{ min: number; max: number } | null>(null);

  // Interaction Mode: "zoom" (box zoom), "pan" (pan view), "tip" (click to place data tip)
  const [interactionMode, setInteractionMode] = useState<"zoom" | "pan" | "tip">("zoom");

  // Snap to sample mode
  const [snapToSample, setSnapToSample] = useState(true);

  // Active dragged cursor: "A" | "B" | null
  const [draggingCursor, setDraggingCursor] = useState<"A" | "B" | null>(null);

  // Crosshair hover time
  const [hoverTime, setHoverTime] = useState<number | null>(null);

  // Data tips
  const [dataTips, setDataTips] = useState<DataTip[]>([]);

  // User reference lines
  const [referenceLines, setReferenceLines] = useState<ReferenceLine[]>([]);

  // Per-signal customization map (signalId -> customization)
  const [customizations, setCustomizations] = useState<Record<string, SignalCustomization>>({});

  // Y-axis scale mode: "linear" | "log"
  const [scaleMode, setScaleMode] = useState<"linear" | "log">("linear");

  const signalMap = useMemo(() => {
    const map = new Map<string, SignalDefinition>();
    for (const s of signals) map.set(s.id, s);
    return map;
  }, [signals]);

  const globalTMin = timePoints[0] ?? 0;
  const globalTMax = timePoints[timePoints.length - 1] ?? 1;

  const activeTMin = zoomRangeX ? zoomRangeX.min : globalTMin;
  const activeTMax = zoomRangeX ? zoomRangeX.max : globalTMax;

  const handleResetZoom = () => {
    setZoomRangeX(null);
  };

  const handleUpdateCustomization = (signalId: string, update: Partial<SignalCustomization>) => {
    setCustomizations((prev) => ({
      ...prev,
      [signalId]: { ...prev[signalId], ...update },
    }));
  };

  const handleAddReferenceLine = () => {
    const val = prompt("Enter reference value (e.g. 0, 2.5, or 0.001):");
    if (!val) return;
    const num = parseFloat(val);
    if (!isNaN(num)) {
      const type = prompt("Type 'h' for horizontal, 'v' for vertical:", "h")?.toLowerCase().startsWith("v")
        ? "vertical"
        : "horizontal";
      setReferenceLines((prev) => [
        ...prev,
        {
          id: `ref_${Date.now()}`,
          type,
          value: num,
          label: `${type === "horizontal" ? "Y" : "T"} = ${num}`,
        },
      ]);
    }
  };

  const handleAddDataTip = (tip: DataTip) => {
    setDataTips((prev) => [...prev, tip]);
  };

  const handleRemoveDataTip = (id: string) => {
    setDataTips((prev) => prev.filter((t) => t.id !== id));
  };

  // Keyboard navigation for cursors (Left / Right nudge)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const stepMultiplier = e.shiftKey ? 10 : 1;
        const targetCursor = cursorB !== null ? "B" : cursorA !== null ? "A" : null;
        if (!targetCursor) return;

        const currentT = targetCursor === "A" ? cursorA! : cursorB!;
        const { index } = findNearestSample(timePoints, currentT);
        const delta = e.key === "ArrowRight" ? stepMultiplier : -stepMultiplier;
        const nextIdx = Math.max(0, Math.min(timePoints.length - 1, index + delta));
        const nextT = timePoints[nextIdx];

        if (targetCursor === "A") onUpdateCursorA(nextT);
        else onUpdateCursorB(nextT);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [cursorA, cursorB, timePoints, onUpdateCursorA, onUpdateCursorB]);

  return (
    <div
      className={`flex flex-col h-full bg-[var(--bg-main)] text-[var(--text-primary)] select-none overflow-y-auto ${className}`}
      data-testid="multi-plot-canvas"
    >
      {/* Synchronized Scope Toolbar */}
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2 text-[11px]">
          <span className="font-semibold text-[var(--text-muted)] uppercase tracking-wider text-[10px]">
            MATLAB-Grade Scope
          </span>
          <span className="text-[var(--text-muted)]">|</span>
          <span className="font-mono text-[10px] text-[var(--text-secondary)]">
            Span: {formatEngineering(activeTMax - activeTMin, "s")}
          </span>
        </div>

        {/* Interactive Controls & Tool Modes */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {/* Interaction Mode: Box Zoom / Pan / Data Tip */}
          <div className="flex items-center rounded bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-0.5">
            <button
              onClick={() => setInteractionMode("zoom")}
              className={`px-2 py-0.5 rounded text-[10.5px] font-medium transition-colors ${
                interactionMode === "zoom"
                  ? "bg-[var(--accent-muted)] text-[var(--accent-primary)] font-semibold"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
              title="Box Zoom Mode (Click & drag to zoom time range)"
            >
              Zoom
            </button>
            <button
              onClick={() => setInteractionMode("pan")}
              className={`px-2 py-0.5 rounded text-[10.5px] font-medium transition-colors ${
                interactionMode === "pan"
                  ? "bg-[var(--accent-muted)] text-[var(--accent-primary)] font-semibold"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
              title="Pan Mode (Drag to pan time range)"
            >
              Pan
            </button>
            <button
              onClick={() => setInteractionMode("tip")}
              className={`px-2 py-0.5 rounded text-[10.5px] font-medium transition-colors ${
                interactionMode === "tip"
                  ? "bg-[var(--accent-muted)] text-[var(--accent-primary)] font-semibold"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
              title="Data Tip Mode (Click on waveform to pin measurement callout)"
            >
              Data Tip
            </button>
          </div>

          {/* Snap Mode */}
          <button
            onClick={() => setSnapToSample((prev) => !prev)}
            className={`px-2 py-0.5 rounded text-[10.5px] font-medium border transition-colors ${
              snapToSample
                ? "bg-[var(--accent-muted)] text-[var(--accent-primary)] border-[var(--accent-primary)]/40 font-semibold"
                : "bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-muted)]"
            }`}
            title="Toggle Snap to exact simulation sample points"
          >
            Snap: {snapToSample ? "ON" : "FREE"}
          </button>

          {/* Scale Mode */}
          <button
            onClick={() => setScaleMode((prev) => (prev === "linear" ? "log" : "linear"))}
            className={`px-2 py-0.5 rounded text-[10.5px] font-medium border transition-colors ${
              scaleMode === "log"
                ? "bg-purple-500/20 text-purple-400 border-purple-500/40 font-semibold"
                : "bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-muted)]"
            }`}
            title="Toggle Linear vs Logarithmic Y Scale"
          >
            Scale: {scaleMode.toUpperCase()}
          </button>

          {/* Add Reference Line */}
          <button
            onClick={handleAddReferenceLine}
            className="px-2 py-0.5 rounded text-[10.5px] font-medium bg-[var(--bg-inset)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            title="Add Horizontal/Vertical Reference Line"
          >
            + Ref Line
          </button>

          {/* Fit View */}
          <button
            onClick={handleResetZoom}
            className="px-2 py-0.5 rounded text-[10.5px] font-medium bg-[var(--bg-inset)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] transition-colors"
            title="Reset Time & Axis Scale to Full Range"
          >
            Fit View
          </button>

          <div className="w-[1px] h-3.5 bg-[var(--border-subtle)] mx-0.5" />

          {/* Cursor A Toggle */}
          <button
            onClick={() => {
              if (cursorA === null) onUpdateCursorA((activeTMin + activeTMax) * 0.35);
              else onUpdateCursorA(null);
            }}
            className={`px-2 py-0.5 rounded text-[10.5px] font-mono border transition-colors ${
              cursorA !== null
                ? "bg-sky-500/20 text-sky-400 border-sky-500/40"
                : "bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-muted)]"
            }`}
          >
            Cursor A
          </button>

          {/* Cursor B Toggle */}
          <button
            onClick={() => {
              if (cursorB === null) onUpdateCursorB((activeTMin + activeTMax) * 0.65);
              else onUpdateCursorB(null);
            }}
            className={`px-2 py-0.5 rounded text-[10.5px] font-mono border transition-colors ${
              cursorB !== null
                ? "bg-amber-500/20 text-amber-400 border-amber-500/40"
                : "bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-muted)]"
            }`}
          >
            Cursor B
          </button>
        </div>
      </div>

      {/* Subplots Container */}
      <div className="flex-1 flex flex-col gap-2 p-2 divide-y divide-[var(--border-subtle)]/40 overflow-y-auto">
        {plots.map((plot, pIdx) => {
          const plotSignals = plot.signalIds
            .map((id) => signalMap.get(id))
            .filter((s): s is SignalDefinition => !!s)
            .filter((s) => customizations[s.id]?.visible !== false);

          const isActive = plot.id === activePlotId;

          return (
            <SinglePlot
              key={plot.id}
              plot={plot}
              signals={plotSignals}
              timePoints={timePoints}
              eventMarkers={eventMarkers}
              referenceLines={referenceLines}
              customizations={customizations}
              dataTips={dataTips.filter((dt) => dt.plotId === plot.id)}
              onAddDataTip={handleAddDataTip}
              onRemoveDataTip={handleRemoveDataTip}
              onUpdateCustomization={handleUpdateCustomization}
              isActive={isActive}
              tMin={activeTMin}
              tMax={activeTMax}
              cursorA={cursorA}
              cursorB={cursorB}
              draggingCursor={draggingCursor}
              onSetDraggingCursor={setDraggingCursor}
              onUpdateCursorA={onUpdateCursorA}
              onUpdateCursorB={onUpdateCursorB}
              hoverTime={hoverTime}
              onHoverTime={setHoverTime}
              onZoomX={(min, max) => setZoomRangeX({ min, max })}
              onPanX={(deltaT) => {
                const span = activeTMax - activeTMin;
                const newMin = Math.max(globalTMin, activeTMin + deltaT);
                const newMax = Math.min(globalTMax, newMin + span);
                setZoomRangeX({ min: newMin, max: newMax });
              }}
              interactionMode={interactionMode}
              snapToSample={snapToSample}
              scaleMode={scaleMode}
              onSelect={() => onSelectPlot(plot.id)}
              onRemove={plots.length > 1 && onRemovePlot ? () => onRemovePlot(plot.id) : undefined}
              onRename={(newTitle) => onRenamePlot?.(plot.id, newTitle)}
              colorOffset={pIdx * 2}
            />
          );
        })}
      </div>
    </div>
  );
};

interface SinglePlotProps {
  plot: SubplotConfig;
  signals: SignalDefinition[];
  timePoints: readonly number[];
  eventMarkers: WaveformEventMarker[];
  referenceLines: ReferenceLine[];
  customizations: Record<string, SignalCustomization>;
  dataTips: DataTip[];
  onAddDataTip: (tip: DataTip) => void;
  onRemoveDataTip: (id: string) => void;
  onUpdateCustomization: (signalId: string, update: Partial<SignalCustomization>) => void;
  isActive: boolean;
  tMin: number;
  tMax: number;
  cursorA: number | null;
  cursorB: number | null;
  draggingCursor: "A" | "B" | null;
  onSetDraggingCursor: (c: "A" | "B" | null) => void;
  onUpdateCursorA: (t: number | null) => void;
  onUpdateCursorB: (t: number | null) => void;
  hoverTime: number | null;
  onHoverTime: (t: number | null) => void;
  onZoomX: (min: number, max: number) => void;
  onPanX: (deltaT: number) => void;
  interactionMode: "zoom" | "pan" | "tip";
  snapToSample: boolean;
  scaleMode: "linear" | "log";
  onSelect: () => void;
  onRemove?: () => void;
  onRename?: (newTitle: string) => void;
  colorOffset: number;
}

const SinglePlot: React.FC<SinglePlotProps> = ({
  plot,
  signals,
  timePoints,
  eventMarkers,
  referenceLines,
  customizations,
  dataTips,
  onAddDataTip,
  onRemoveDataTip,
  onUpdateCustomization,
  isActive,
  tMin,
  tMax,
  cursorA,
  cursorB,
  draggingCursor,
  onSetDraggingCursor,
  onUpdateCursorA,
  onUpdateCursorB,
  hoverTime,
  onHoverTime,
  onZoomX,
  onPanX,
  interactionMode,
  snapToSample,
  scaleMode,
  onSelect,
  onRemove,
  onRename,
  colorOffset,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleText, setTitleText] = useState(plot.title);

  // Custom user Y-axis limits
  const [customYLimits, setCustomYLimits] = useState<{ min: number; max: number } | null>(null);

  // Box-zoom & Pan drag state
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragCurrent, setDragCurrent] = useState<{ x: number; y: number } | null>(null);

  // Calculate local Y bounds across active signals
  const { yMin, yMax } = useMemo(() => {
    if (customYLimits) return { yMin: customYLimits.min, yMax: customYLimits.max };

    if (signals.length === 0 || timePoints.length === 0) {
      return { yMin: -1, yMax: 1 };
    }

    let min = Infinity;
    let max = -Infinity;

    for (const sig of signals) {
      for (let i = 0; i < timePoints.length; i++) {
        const t = timePoints[i];
        if (t >= tMin && t <= tMax) {
          const val = sig.values[i];
          if (isFinite(val)) {
            if (val < min) min = val;
            if (val > max) max = val;
          }
        }
      }
    }

    if (!isFinite(min) || !isFinite(max)) {
      min = -1;
      max = 1;
    } else if (min === max) {
      min -= 1;
      max += 1;
    } else {
      const margin = (max - min) * 0.1;
      min -= margin;
      max += margin;
    }

    return { yMin: min, yMax: max };
  }, [signals, timePoints, tMin, tMax, customYLimits]);

  // Dimensions
  const padLeft = 60;
  const padRight = 20;
  const padTop = 24;
  const padBottom = 24;
  const width = 640;
  const height = 190;

  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;

  const timeToX = (t: number) => {
    return padLeft + ((t - tMin) / (tMax - tMin || 1)) * plotWidth;
  };

  const xToTime = (x: number) => {
    const fraction = (x - padLeft) / plotWidth;
    return tMin + fraction * (tMax - tMin);
  };

  const valToY = (v: number) => {
    if (scaleMode === "log") {
      const safeV = Math.max(1e-12, Math.abs(v));
      const safeMin = Math.max(1e-12, Math.abs(yMin));
      const safeMax = Math.max(1e-12, Math.abs(yMax));
      const logV = Math.log10(safeV);
      const logMin = Math.log10(safeMin);
      const logMax = Math.log10(safeMax);
      return padTop + (1 - (logV - logMin) / (logMax - logMin || 1)) * plotHeight;
    }
    return padTop + (1 - (v - yMin) / (yMax - yMin || 1)) * plotHeight;
  };

  // Build SVG path strings with styling
  const paths = useMemo(() => {
    return signals.map((sig, sIdx) => {
      const cust = customizations[sig.id] || {};
      const color = cust.color || PLOT_COLORS[(colorOffset + sIdx) % PLOT_COLORS.length];
      const strokeWidth = cust.lineWidth || 1.5;
      const strokeDasharray =
        cust.lineStyle === "dashed" ? "4,3" : cust.lineStyle === "dotted" ? "2,2" : undefined;

      let pathData = "";
      let inSegment = false;
      const sampleMarkers: { x: number; y: number }[] = [];

      for (let i = 0; i < timePoints.length; i++) {
        const t = timePoints[i];
        if (t < tMin - (tMax - tMin) * 0.05 || t > tMax + (tMax - tMin) * 0.05) continue;

        const val = sig.values[i];
        if (!isFinite(val)) {
          inSegment = false;
          continue;
        }

        const x = timeToX(t);
        const y = valToY(val);

        if (!inSegment) {
          pathData += `M ${x.toFixed(2)} ${y.toFixed(2)} `;
          inSegment = true;
        } else {
          pathData += `L ${x.toFixed(2)} ${y.toFixed(2)} `;
        }

        if (cust.marker && cust.marker !== "none" && i % Math.max(1, Math.floor(timePoints.length / 50)) === 0) {
          sampleMarkers.push({ x, y });
        }
      }

      return {
        id: sig.id,
        color,
        strokeWidth,
        strokeDasharray,
        label: sig.label,
        unit: sig.unit,
        pathData,
        sampleMarkers,
        marker: cust.marker,
      };
    });
  }, [signals, timePoints, tMin, tMax, yMin, yMax, colorOffset, customizations, scaleMode]);

  // Pointer Handlers
  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * width;
    const y = ((e.clientY - rect.top) / rect.height) * height;

    if (x < padLeft || x > width - padRight || y < padTop || y > height - padBottom) return;

    // Check if clicking near Cursor A or B
    if (cursorA !== null && Math.abs(timeToX(cursorA) - x) < 8) {
      onSetDraggingCursor("A");
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if (cursorB !== null && Math.abs(timeToX(cursorB) - x) < 8) {
      onSetDraggingCursor("B");
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (interactionMode === "tip") {
      // Place data tip at closest sample on first signal
      const targetT = xToTime(x);
      const { index, time_s } = findNearestSample(timePoints, targetT);
      if (signals.length > 0) {
        const sig = signals[0];
        const val = sig.rawValues[index];
        onAddDataTip({
          id: `tip_${Date.now()}`,
          plotId: plot.id,
          signalId: sig.id,
          time_s,
          val,
        });
      }
      return;
    }

    setDragStart({ x, y });
    setDragCurrent({ x, y });
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * width;
    const y = ((e.clientY - rect.top) / rect.height) * height;
    const clampedX = Math.max(padLeft, Math.min(width - padRight, x));

    let t = xToTime(clampedX);
    if (snapToSample) {
      t = findNearestSample(timePoints, t).time_s;
    }

    onHoverTime(t);

    if (draggingCursor === "A") {
      onUpdateCursorA(t);
      return;
    }
    if (draggingCursor === "B") {
      onUpdateCursorB(t);
      return;
    }

    if (dragStart !== null) {
      if (interactionMode === "pan") {
        const deltaX = dragStart.x - clampedX;
        const deltaT = (deltaX / plotWidth) * (tMax - tMin);
        onPanX(deltaT);
        setDragStart({ x: clampedX, y });
      } else {
        setDragCurrent({ x: clampedX, y });
      }
    }
  };

  const handlePointerUp = () => {
    if (draggingCursor) {
      onSetDraggingCursor(null);
      return;
    }

    if (dragStart !== null && dragCurrent !== null && interactionMode === "zoom") {
      const minX = Math.min(dragStart.x, dragCurrent.x);
      const maxX = Math.max(dragStart.x, dragCurrent.x);
      if (maxX - minX > 8) {
        const t1 = xToTime(minX);
        const t2 = xToTime(maxX);
        onZoomX(Math.min(t1, t2), Math.max(t1, t2));
      }
    }
    setDragStart(null);
    setDragCurrent(null);
  };

  return (
    <div
      onClick={onSelect}
      className={`flex flex-col rounded border p-2 transition-all cursor-default ${
        isActive
          ? "border-[var(--accent-primary)] bg-[var(--bg-surface)] shadow-md"
          : "border-[var(--border-subtle)] bg-[var(--bg-surface)]/60 hover:border-[var(--border-strong)]"
      }`}
      data-testid={`subplot-${plot.id}`}
    >
      {/* Subplot Header */}
      <div className="flex items-center justify-between pb-1.5 mb-1 border-b border-[var(--border-subtle)]/40 text-[11px] flex-wrap gap-1">
        <div className="flex items-center gap-2">
          {isEditingTitle ? (
            <input
              type="text"
              value={titleText}
              autoFocus
              onChange={(e) => setTitleText(e.target.value)}
              onBlur={() => {
                setIsEditingTitle(false);
                onRename?.(titleText);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  setIsEditingTitle(false);
                  onRename?.(titleText);
                } else if (e.key === "Escape") {
                  setIsEditingTitle(false);
                  setTitleText(plot.title);
                }
              }}
              className="h-5 px-1 bg-[var(--bg-inset)] border border-[var(--accent-primary)] rounded font-semibold text-[11px]"
            />
          ) : (
            <span
              onDoubleClick={() => setIsEditingTitle(true)}
              className="font-semibold text-[var(--text-primary)] cursor-pointer hover:text-[var(--accent-primary)]"
              title="Double-click to rename plot"
            >
              {plot.title}
            </span>
          )}
          <span className="text-[10px] text-[var(--text-muted)] font-mono">
            ({signals.length} {signals.length === 1 ? "signal" : "signals"})
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Signal Legend Chips with Color and Style Picker */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {paths.map((p) => (
              <div
                key={p.id}
                className="flex items-center gap-1.5 px-1.5 py-0.5 rounded bg-[var(--bg-inset)] border border-[var(--border-subtle)] text-[10px]"
              >
                {/* Color Dot Button (cycles colors) */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const nextColor =
                      PLOT_COLORS[(PLOT_COLORS.indexOf(p.color) + 1) % PLOT_COLORS.length];
                    onUpdateCustomization(p.id, { color: nextColor });
                  }}
                  className="w-2.5 h-2.5 rounded-full hover:scale-125 transition-transform"
                  style={{ backgroundColor: p.color }}
                  title="Click to cycle signal color"
                />
                <span className="font-medium">
                  <MathFormattedSignal
                    label={p.label}
                    sourceName={signals.find((s) => s.id === p.id)?.sourceName}
                    kind={signals.find((s) => s.id === p.id)?.kind}
                    symbol={signals.find((s) => s.id === p.id)?.symbol}
                  />
                </span>

                {/* Line Width / Style Quick Toggle */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const currentStyle = customizations[p.id]?.lineStyle || "solid";
                    const nextStyle =
                      currentStyle === "solid" ? "dashed" : currentStyle === "dashed" ? "dotted" : "solid";
                    onUpdateCustomization(p.id, { lineStyle: nextStyle });
                  }}
                  className="text-[9px] px-1 rounded bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  title="Toggle Line Style (Solid / Dashed / Dotted)"
                >
                  {customizations[p.id]?.lineStyle === "dashed" ? "--" : customizations[p.id]?.lineStyle === "dotted" ? "··" : "—"}
                </button>
              </div>
            ))}
          </div>

          {/* Y-Limits Prompt */}
          <button
            onClick={() => {
              const res = prompt(
                "Enter Y Min, Y Max separated by comma (or blank to auto-fit):",
                `${yMin.toFixed(2)}, ${yMax.toFixed(2)}`
              );
              if (res === null) return;
              if (res.trim() === "") {
                setCustomYLimits(null);
                return;
              }
              const parts = res.split(",").map((s) => parseFloat(s.trim()));
              if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1]) && parts[0] < parts[1]) {
                setCustomYLimits({ min: parts[0], max: parts[1] });
              }
            }}
            className="px-1.5 py-0.5 rounded text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)]"
            title="Set Custom Y-Axis Limits"
          >
            Y-Lim
          </button>

          {onRemove && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onRemove();
              }}
              className="px-1.5 py-0.5 rounded text-[10px] text-[var(--text-muted)] hover:text-red-400 hover:bg-red-500/10"
              title="Remove Plot"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Vector SVG Graph Canvas */}
      <div className="relative w-full aspect-[640/190] min-h-[170px]">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          className={`w-full h-full overflow-visible ${
            interactionMode === "pan" ? "cursor-grab active:cursor-grabbing" : interactionMode === "tip" ? "cursor-crosshair" : "cursor-crosshair"
          }`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            onHoverTime(null);
            setDragStart(null);
          }}
        >
          {/* Background */}
          <rect x={padLeft} y={padTop} width={plotWidth} height={plotHeight} fill="#090B0E" rx="3" />

          {/* Horizontal Grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const y = padTop + frac * plotHeight;
            const val = yMax - frac * (yMax - yMin);
            return (
              <g key={frac}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="#1E232B"
                  strokeWidth="1"
                  strokeDasharray="2,2"
                />
                <text
                  x={padLeft - 6}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="#64748B"
                  fontSize="9"
                  fontFamily="monospace"
                >
                  {formatEngineering(val, signals[0]?.unit ?? "")}
                </text>
              </g>
            );
          })}

          {/* Vertical Grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const x = padLeft + frac * plotWidth;
            const t = tMin + frac * (tMax - tMin);
            return (
              <g key={frac}>
                <line
                  x1={x}
                  y1={padTop}
                  x2={x}
                  y2={height - padBottom}
                  stroke="#1E232B"
                  strokeWidth="1"
                  strokeDasharray="2,2"
                />
                <text
                  x={x}
                  y={height - padBottom + 12}
                  textAnchor="middle"
                  fill="#64748B"
                  fontSize="9"
                  fontFamily="monospace"
                >
                  {formatEngineering(t, "s")}
                </text>
              </g>
            );
          })}

          {/* Reference Lines */}
          {referenceLines.map((ref) => {
            if (ref.type === "horizontal") {
              if (ref.value < yMin || ref.value > yMax) return null;
              const y = valToY(ref.value);
              return (
                <g key={ref.id}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    stroke="#ec4899"
                    strokeWidth="1"
                    strokeDasharray="3,3"
                  />
                  <text x={width - padRight - 4} y={y - 3} textAnchor="end" fill="#ec4899" fontSize="8" fontWeight="bold">
                    {ref.label}
                  </text>
                </g>
              );
            } else {
              if (ref.value < tMin || ref.value > tMax) return null;
              const x = timeToX(ref.value);
              return (
                <g key={ref.id}>
                  <line
                    x1={x}
                    y1={padTop}
                    x2={x}
                    y2={height - padBottom}
                    stroke="#ec4899"
                    strokeWidth="1"
                    strokeDasharray="3,3"
                  />
                  <text x={x + 3} y={padTop + 10} fill="#ec4899" fontSize="8" fontWeight="bold">
                    {ref.label}
                  </text>
                </g>
              );
            }
          })}

          {/* Switch Event Markers */}
          {eventMarkers.map((evt, idx) => {
            if (evt.time_s < tMin || evt.time_s > tMax) return null;
            const x = timeToX(evt.time_s);
            return (
              <g key={idx} className="cursor-help">
                <line
                  x1={x}
                  y1={padTop}
                  x2={x}
                  y2={height - padBottom}
                  stroke="#F59E0B"
                  strokeWidth="1.25"
                  strokeDasharray="3,2"
                />
                <circle cx={x} cy={padTop + 6} r="3" fill="#F59E0B" />
                <title>{`Switch Event: ${evt.label} at ${formatEngineering(evt.time_s, "s")}`}</title>
              </g>
            );
          })}

          {/* Signal Waveform Traces */}
          {paths.map((p) => (
            <g key={p.id}>
              <path
                d={p.pathData}
                fill="none"
                stroke={p.color}
                strokeWidth={p.strokeWidth}
                strokeDasharray={p.strokeDasharray}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {p.sampleMarkers.map((m, mIdx) => (
                <circle key={mIdx} cx={m.x} cy={m.y} r="2" fill={p.color} />
              ))}
            </g>
          ))}

          {/* Interactive Data Tips */}
          {dataTips.map((tip) => {
            if (tip.time_s < tMin || tip.time_s > tMax) return null;
            const x = timeToX(tip.time_s);
            const y = valToY(tip.val);
            return (
              <g key={tip.id} className="cursor-pointer" onClick={() => onRemoveDataTip(tip.id)}>
                <line x1={x} y1={y} x2={x + 20} y2={y - 18} stroke="#38BDF8" strokeWidth="1" />
                <circle cx={x} cy={y} r="3" fill="#38BDF8" stroke="#fff" strokeWidth="1" />
                <rect x={x + 20} y={y - 30} width="85" height="24" rx="3" fill="#1E293B" stroke="#38BDF8" strokeWidth="1" />
                <text x={x + 24} y={y - 20} fill="#F8FAFC" fontSize="8" fontWeight="bold" fontFamily="monospace">
                  t: {formatEngineering(tip.time_s, "s")}
                </text>
                <text x={x + 24} y={y - 10} fill="#38BDF8" fontSize="8" fontWeight="bold" fontFamily="monospace">
                  v: {formatEngineering(tip.val, signals.find((s) => s.id === tip.signalId)?.unit || "")}
                </text>
                <title>Click data tip to remove</title>
              </g>
            );
          })}

          {/* Cursor A (Sky Blue) with Grabbable Handle */}
          {cursorA !== null && cursorA >= tMin && cursorA <= tMax && (
            <g className="cursor-ew-resize">
              <line
                x1={timeToX(cursorA)}
                y1={padTop}
                x2={timeToX(cursorA)}
                y2={height - padBottom}
                stroke="#38BDF8"
                strokeWidth="1.5"
              />
              <rect
                x={timeToX(cursorA) - 6}
                y={padTop - 12}
                width="12"
                height="12"
                rx="2"
                fill="#38BDF8"
              />
              <text
                x={timeToX(cursorA)}
                y={padTop - 3}
                textAnchor="middle"
                fill="#000"
                fontSize="8"
                fontWeight="bold"
              >
                A
              </text>
            </g>
          )}

          {/* Cursor B (Amber) with Grabbable Handle */}
          {cursorB !== null && cursorB >= tMin && cursorB <= tMax && (
            <g className="cursor-ew-resize">
              <line
                x1={timeToX(cursorB)}
                y1={padTop}
                x2={timeToX(cursorB)}
                y2={height - padBottom}
                stroke="#F59E0B"
                strokeWidth="1.5"
              />
              <rect
                x={timeToX(cursorB) - 6}
                y={padTop - 12}
                width="12"
                height="12"
                rx="2"
                fill="#F59E0B"
              />
              <text
                x={timeToX(cursorB)}
                y={padTop - 3}
                textAnchor="middle"
                fill="#000"
                fontSize="8"
                fontWeight="bold"
              >
                B
              </text>
            </g>
          )}

          {/* Crosshair on Hover */}
          {hoverTime !== null && hoverTime >= tMin && hoverTime <= tMax && (
            <line
              x1={timeToX(hoverTime)}
              y1={padTop}
              x2={timeToX(hoverTime)}
              y2={height - padBottom}
              stroke="#94A3B8"
              strokeWidth="0.75"
              strokeDasharray="2,2"
              opacity="0.8"
            />
          )}

          {/* Drag selection rectangle for box zoom */}
          {dragStart !== null && dragCurrent !== null && interactionMode === "zoom" && (
            <rect
              x={Math.min(dragStart.x, dragCurrent.x)}
              y={padTop}
              width={Math.abs(dragCurrent.x - dragStart.x)}
              height={plotHeight}
              fill="#38BDF8"
              opacity="0.15"
              stroke="#38BDF8"
              strokeWidth="1"
            />
          )}
        </svg>

        {signals.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-[11px] text-[var(--text-muted)] pointer-events-none">
            No signals selected for this plot. Select signals from the explorer on the left.
          </div>
        )}
      </div>
    </div>
  );
};
