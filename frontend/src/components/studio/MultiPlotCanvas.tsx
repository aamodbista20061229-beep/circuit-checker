import React, { useMemo, useRef, useState, useEffect } from "react";
import type { SignalDefinition } from "../../utils/waveformSignalEngine";
import { formatEngineering } from "../results/unitFormatting";
import { MathFormattedSignal, MathFormattedUnit } from "../../utils/mathTypography";
import { findNearestSample } from "../../utils/waveformSignalEngine";
import { ReferenceLinesPopover } from "./ReferenceLinesPopover";
import { AxisLimitsPopover } from "./AxisLimitsPopover";
import { exportSvgElement, exportPngElement } from "../../utils/waveformExport";

export interface WaveformEventMarker {
  time_s: number;
  label: string;
  target_state?: "open" | "closed";
}

export interface SubplotConfig {
  id: string;
  title: string;
  signalIds: string[];
  gridVisible?: boolean;
  legendVisible?: boolean;
  showPeakMarkers?: boolean;
  primaryLimits?: { min: number; max: number } | null;
  secondaryLimits?: { min: number; max: number } | null;
  scaleMode?: "linear" | "log";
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
  color?: string;
  axis?: "primary" | "secondary";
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
  onMovePlotUp?: (plotId: string) => void;
  onMovePlotDown?: (plotId: string) => void;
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
  "#e879f9", // Fuchsia
  "#fb923c", // Orange
];

/**
 * Computes autoscaled Y-axis limits with proper 10% headroom and handling of
 * constant values (e.g. 5V DC), zero signals, and near-zero microvolts/picoamps.
 */
export function computeAutoscaleLimits(
  signals: SignalDefinition[],
  timePoints: readonly number[],
  tMin: number,
  tMax: number
): { min: number; max: number } {
  if (signals.length === 0 || timePoints.length === 0) {
    return { min: -1, max: 1 };
  }

  let min = Infinity;
  let max = -Infinity;
  let foundSample = false;

  for (const sig of signals) {
    const vals = sig.displayValues ?? sig.rawValues ?? (sig as any).values ?? [];
    const len = Math.min(timePoints.length, vals.length);
    for (let i = 0; i < len; i++) {
      const t = timePoints[i];
      if (t >= tMin && t <= tMax) {
        const val = vals[i];
        if (val !== undefined && isFinite(val) && !isNaN(val)) {
          foundSample = true;
          if (val < min) min = val;
          if (val > max) max = val;
        }
      }
    }
  }

  if (!foundSample || !isFinite(min) || !isFinite(max)) {
    return { min: -1, max: 1 };
  }

  if (min === max) {
    if (min === 0) {
      return { min: -1, max: 1 };
    }
    const delta = Math.abs(min) * 0.1 || 1;
    return { min: min - delta, max: max + delta };
  }

  const span = max - min;
  if (span < 1e-12) {
    const center = (min + max) / 2;
    return { min: center - 1e-6, max: center + 1e-6 };
  }

  const margin = span * 0.1;
  return { min: min - margin, max: max + margin };
}

export const MultiPlotCanvas: React.FC<MultiPlotCanvasProps> = ({
  plots,
  signals,
  timePoints,
  eventMarkers = [],
  activePlotId,
  onSelectPlot,
  onRemovePlot,
  onRenamePlot,
  onMovePlotUp,
  onMovePlotDown,
  cursorA,
  cursorB,
  onUpdateCursorA,
  onUpdateCursorB,
  className = "",
}) => {
  // Data tip mode toggle (when active, clicking on plot pins a data tip)
  const [isDataTipActive, setIsDataTipActive] = useState(false);

  // Active dragged cursor: "A" | "B" | null
  const [draggingCursor, setDraggingCursor] = useState<"A" | "B" | null>(null);

  // Hover time for synchronized crosshair
  const [hoverTime, setHoverTime] = useState<number | null>(null);

  // Data tips
  const [dataTips, setDataTips] = useState<DataTip[]>([]);

  // User reference lines (shared across plots)
  const [referenceLines, setReferenceLines] = useState<ReferenceLine[]>([]);
  const [isRefLinePopoverOpen, setIsRefLinePopoverOpen] = useState(false);

  // Per-signal customization map (signalId -> customization)
  const [customizations, setCustomizations] = useState<Record<string, SignalCustomization>>({});

  // Axis Limits Popover state
  const [activeLimitsPlotId, setActiveLimitsPlotId] = useState<string | null>(null);

  // Subplot settings map (grid, legend, peak markers, custom limits, scaleMode)
  const [plotSettings, setPlotSettings] = useState<
    Record<
      string,
      {
        gridVisible: boolean;
        legendVisible: boolean;
        showPeakMarkers: boolean;
        scaleMode: "linear" | "log";
        primaryLimits: { min: number; max: number } | null;
        secondaryLimits: { min: number; max: number } | null;
      }
    >
  >({});

  const signalMap = useMemo(() => {
    const map = new Map<string, SignalDefinition>();
    for (const s of signals) map.set(s.id, s);
    return map;
  }, [signals]);

  const globalTMin = timePoints[0] ?? 0;
  const globalTMax = timePoints[timePoints.length - 1] ?? 1;

  const activeTMin = globalTMin;
  const activeTMax = globalTMax;

  const handleUpdateCustomization = (signalId: string, update: Partial<SignalCustomization>) => {
    setCustomizations((prev) => ({
      ...prev,
      [signalId]: { ...prev[signalId], ...update },
    }));
  };

  const handleAddReferenceLine = (line: Omit<ReferenceLine, "id">) => {
    setReferenceLines((prev) => [
      ...prev,
      {
        id: `ref_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        ...line,
      },
    ]);
  };

  const handleUpdateReferenceLine = (id: string, update: Partial<ReferenceLine>) => {
    setReferenceLines((prev) =>
      prev.map((l) => (l.id === id ? { ...l, ...update } : l))
    );
  };

  const handleDeleteReferenceLine = (id: string) => {
    setReferenceLines((prev) => prev.filter((l) => l.id !== id));
  };

  const handleAddDataTip = (tip: DataTip) => {
    setDataTips((prev) => [...prev, tip]);
  };

  const handleRemoveDataTip = (id: string) => {
    setDataTips((prev) => prev.filter((t) => t.id !== id));
  };

  const handleUpdateDataTipOffset = (id: string, xOffset: number, yOffset: number) => {
    setDataTips((prev) =>
      prev.map((t) => (t.id === id ? { ...t, xOffset, yOffset } : t))
    );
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

  // Active plot config for reference lines & axis limits
  const activePlot = plots.find((p) => p.id === activePlotId);
  const activePlotSignals = activePlot
    ? activePlot.signalIds.map((id) => signalMap.get(id)).filter((s): s is SignalDefinition => !!s)
    : [];

  const activePlotPrimaryUnit = activePlotSignals[0]?.unit ?? "V";
  const activePlotSecondarySignals = activePlotSignals.filter((s) => s.unit !== activePlotPrimaryUnit);
  const activePlotHasSecondaryAxis = activePlotSecondarySignals.length > 0;
  const activePlotSecondaryUnit = activePlotSecondarySignals[0]?.unit ?? "";

  // Active plot config for axis limits popover
  const activePlotForLimits = plots.find((p) => p.id === activeLimitsPlotId);
  const limitsPlotSignals = activePlotForLimits
    ? activePlotForLimits.signalIds.map((id) => signalMap.get(id)).filter((s): s is SignalDefinition => !!s)
    : [];
  const limitsPlotPrimaryUnit = limitsPlotSignals[0]?.unit ?? "V";
  const limitsPlotPrimarySignals = limitsPlotSignals.filter((s) => s.unit === limitsPlotPrimaryUnit);
  const limitsPlotSecondarySignals = limitsPlotSignals.filter((s) => s.unit !== limitsPlotPrimaryUnit);

  const autoLimitsPrimary = useMemo(() => {
    return computeAutoscaleLimits(limitsPlotPrimarySignals, timePoints, activeTMin, activeTMax);
  }, [limitsPlotPrimarySignals, timePoints, activeTMin, activeTMax]);

  const autoLimitsSecondary = useMemo(() => {
    return computeAutoscaleLimits(limitsPlotSecondarySignals, timePoints, activeTMin, activeTMax);
  }, [limitsPlotSecondarySignals, timePoints, activeTMin, activeTMax]);

  const currentActivePlotSettings = activeLimitsPlotId
    ? plotSettings[activeLimitsPlotId] ?? {
        gridVisible: true,
        legendVisible: true,
        showPeakMarkers: false,
        scaleMode: "linear",
        primaryLimits: null,
        secondaryLimits: null,
      }
    : null;

  return (
    <div
      className={`flex flex-col h-full bg-[var(--bg-main)] text-[var(--text-primary)] select-none overflow-y-auto ${className}`}
      data-testid="multi-plot-canvas"
    >
      {/* Scope Master Toolbar */}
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
          {/* Data Tip Mode Toggle */}
          <button
            onClick={() => setIsDataTipActive((prev) => !prev)}
            className={`px-2 py-0.5 rounded text-[10.5px] font-medium border transition-colors ${
              isDataTipActive
                ? "bg-[var(--accent-muted)] text-[var(--accent-primary)] border-[var(--accent-primary)]/40 font-semibold"
                : "bg-[var(--bg-inset)] hover:bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
            title="Toggle Data Tip Mode (Click on waveform to pin measurement callout)"
          >
            Data Tip
          </button>

          {/* Add Reference Line */}
          <button
            onClick={() => setIsRefLinePopoverOpen(true)}
            className="px-2 py-0.5 rounded text-[10.5px] font-medium bg-[var(--bg-inset)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors flex items-center gap-1"
            title="Manage Horizontal and Vertical Reference Lines"
          >
            <span>+ Ref Line</span>
            {referenceLines.length > 0 && (
              <span className="w-1.5 h-1.5 rounded-full bg-pink-500" />
            )}
          </button>

          <div className="w-[1px] h-3.5 bg-[var(--border-subtle)] mx-0.5" />

          {/* Cursor A Toggle & Position Readout */}
          <button
            onClick={() => {
              if (cursorA === null) onUpdateCursorA((activeTMin + activeTMax) * 0.35);
              else onUpdateCursorA(null);
            }}
            className={`px-2 py-0.5 rounded text-[10.5px] font-mono border transition-colors flex items-center gap-1 ${
              cursorA !== null
                ? "bg-sky-500/20 text-sky-400 border-sky-500/40 font-semibold"
                : "bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-muted)]"
            }`}
            title="Toggle Cursor A (Drag directly across plot)"
          >
            <span>Cursor A</span>
            {cursorA !== null && (
              <span className="text-[9.5px] text-sky-300 font-normal">
                ({formatEngineering(cursorA, "s")})
              </span>
            )}
          </button>

          {/* Cursor B Toggle & Position Readout */}
          <button
            onClick={() => {
              if (cursorB === null) onUpdateCursorB((activeTMin + activeTMax) * 0.65);
              else onUpdateCursorB(null);
            }}
            className={`px-2 py-0.5 rounded text-[10.5px] font-mono border transition-colors flex items-center gap-1 ${
              cursorB !== null
                ? "bg-amber-500/20 text-amber-400 border-amber-500/40 font-semibold"
                : "bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-muted)]"
            }`}
            title="Toggle Cursor B (Drag directly across plot)"
          >
            <span>Cursor B</span>
            {cursorB !== null && (
              <span className="text-[9.5px] text-amber-300 font-normal">
                ({formatEngineering(cursorB, "s")})
              </span>
            )}
          </button>

          {/* Reset Cursors */}
          {(cursorA !== null || cursorB !== null) && (
            <button
              onClick={() => {
                onUpdateCursorA(null);
                onUpdateCursorB(null);
              }}
              className="text-[10px] text-[var(--text-muted)] hover:text-red-400 px-1 py-0.5"
              title="Reset both cursors"
            >
              Clear Cursors
            </button>
          )}
        </div>
      </div>

      {/* Subplots List Container */}
      <div className="flex-1 flex flex-col gap-2 p-2 divide-y divide-[var(--border-subtle)]/40 overflow-y-auto">
        {plots.map((plot, pIdx) => {
          const plotSignals = plot.signalIds
            .map((id) => signalMap.get(id))
            .filter((s): s is SignalDefinition => !!s)
            .filter((s) => customizations[s.id]?.visible !== false);

          const isActive = plot.id === activePlotId;
          const settings = plotSettings[plot.id] ?? {
            gridVisible: true,
            legendVisible: true,
            showPeakMarkers: false,
            scaleMode: "linear",
            primaryLimits: null,
            secondaryLimits: null,
          };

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
              onUpdateDataTipOffset={handleUpdateDataTipOffset}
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
              isDataTipActive={isDataTipActive}
              settings={settings}
              onUpdateSettings={(update) => {
                setPlotSettings((prev) => ({
                  ...prev,
                  [plot.id]: {
                    ...(prev[plot.id] ?? {
                      gridVisible: true,
                      legendVisible: true,
                      showPeakMarkers: false,
                      scaleMode: "linear",
                      primaryLimits: null,
                      secondaryLimits: null,
                    }),
                    ...update,
                  },
                }));
              }}
              onOpenAxisLimits={() => setActiveLimitsPlotId(plot.id)}
              onSelect={() => onSelectPlot(plot.id)}
              onRemove={plots.length > 1 && onRemovePlot ? () => onRemovePlot(plot.id) : undefined}
              onRename={(newTitle) => onRenamePlot?.(plot.id, newTitle)}
              onMoveUp={pIdx > 0 && onMovePlotUp ? () => onMovePlotUp(plot.id) : undefined}
              onMoveDown={pIdx < plots.length - 1 && onMovePlotDown ? () => onMovePlotDown(plot.id) : undefined}
              colorOffset={pIdx * 2}
            />
          );
        })}
      </div>

      {/* Reference Lines Manager Dialog */}
      <ReferenceLinesPopover
        isOpen={isRefLinePopoverOpen}
        onClose={() => setIsRefLinePopoverOpen(false)}
        referenceLines={referenceLines}
        onAddReferenceLine={handleAddReferenceLine}
        onUpdateReferenceLine={handleUpdateReferenceLine}
        onDeleteReferenceLine={handleDeleteReferenceLine}
        primaryUnit={activePlotPrimaryUnit}
        secondaryUnit={activePlotSecondaryUnit}
        hasSecondaryAxis={activePlotHasSecondaryAxis}
      />

      {/* Y-Axis Limits Configuration Dialog */}
      {currentActivePlotSettings && activePlotForLimits && (
        <AxisLimitsPopover
          isOpen={activeLimitsPlotId !== null}
          onClose={() => setActiveLimitsPlotId(null)}
          plotTitle={activePlotForLimits.title}
          primaryUnit={limitsPlotPrimaryUnit}
          currentPrimaryLimits={currentActivePlotSettings.primaryLimits}
          autoPrimaryLimits={autoLimitsPrimary}
          onApplyPrimaryLimits={(limits) => {
            if (activeLimitsPlotId) {
              setPlotSettings((prev) => ({
                ...prev,
                [activeLimitsPlotId]: {
                  ...(prev[activeLimitsPlotId] ?? {
                    gridVisible: true,
                    legendVisible: true,
                    showPeakMarkers: false,
                    scaleMode: "linear",
                    primaryLimits: null,
                    secondaryLimits: null,
                  }),
                  primaryLimits: limits,
                },
              }));
            }
          }}
          hasSecondaryAxis={activePlotHasSecondaryAxis}
          secondaryUnit={activePlotSecondaryUnit}
          currentSecondaryLimits={currentActivePlotSettings.secondaryLimits}
          autoSecondaryLimits={autoLimitsSecondary}
          onApplySecondaryLimits={(limits) => {
            if (activeLimitsPlotId) {
              setPlotSettings((prev) => ({
                ...prev,
                [activeLimitsPlotId]: {
                  ...(prev[activeLimitsPlotId] ?? {
                    gridVisible: true,
                    legendVisible: true,
                    showPeakMarkers: false,
                    scaleMode: "linear",
                    primaryLimits: null,
                    secondaryLimits: null,
                  }),
                  secondaryLimits: limits,
                },
              }));
            }
          }}
          scaleMode={currentActivePlotSettings.scaleMode}
          onToggleScaleMode={(mode) => {
            if (activeLimitsPlotId) {
              setPlotSettings((prev) => ({
                ...prev,
                [activeLimitsPlotId]: {
                  ...(prev[activeLimitsPlotId] ?? {
                    gridVisible: true,
                    legendVisible: true,
                    showPeakMarkers: false,
                    scaleMode: "linear",
                    primaryLimits: null,
                    secondaryLimits: null,
                  }),
                  scaleMode: mode,
                },
              }));
            }
          }}
        />
      )}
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
  onUpdateDataTipOffset: (id: string, xOffset: number, yOffset: number) => void;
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
  isDataTipActive: boolean;
  settings: {
    gridVisible: boolean;
    legendVisible: boolean;
    showPeakMarkers: boolean;
    scaleMode: "linear" | "log";
    primaryLimits: { min: number; max: number } | null;
    secondaryLimits: { min: number; max: number } | null;
  };
  onUpdateSettings: (update: Partial<SinglePlotProps["settings"]>) => void;
  onOpenAxisLimits: () => void;
  onSelect: () => void;
  onRemove?: () => void;
  onRename?: (newTitle: string) => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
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
  onUpdateDataTipOffset,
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
  isDataTipActive,
  settings,
  onUpdateSettings,
  onOpenAxisLimits,
  onSelect,
  onRemove,
  onRename,
  onMoveUp,
  onMoveDown,
  colorOffset,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleText, setTitleText] = useState(plot.title);

  // Active dragging state for data tips
  const [draggingDataTipId, setDraggingDataTipId] = useState<string | null>(null);

  // Hover position within SVG for dynamic curve data display
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);

  // 1. Partition signals by physical dimension/unit:
  // Primary unit is defined by the first signal in the plot
  const primaryUnit = signals[0]?.unit ?? "V";
  const primarySignals = signals.filter((s) => s.unit === primaryUnit);
  const secondarySignals = signals.filter((s) => s.unit !== primaryUnit);
  const hasSecondaryAxis = secondarySignals.length > 0;
  const secondaryUnit = secondarySignals[0]?.unit ?? "";

  // 2. Compute independent Y bounds for Primary and Secondary axes
  // Use full simulation span so vertical bounds remain rock-solid and stable during horizontal panning
  const autoLimitsPrimary = useMemo(() => {
    const globalT0 = timePoints[0] ?? tMin;
    const globalT1 = timePoints[timePoints.length - 1] ?? tMax;
    return computeAutoscaleLimits(primarySignals, timePoints, globalT0, globalT1);
  }, [primarySignals, timePoints, tMin, tMax]);

  const autoLimitsSecondary = useMemo(() => {
    const globalT0 = timePoints[0] ?? tMin;
    const globalT1 = timePoints[timePoints.length - 1] ?? tMax;
    return computeAutoscaleLimits(secondarySignals, timePoints, globalT0, globalT1);
  }, [secondarySignals, timePoints, tMin, tMax]);

  const yMinPrimary = settings.primaryLimits ? settings.primaryLimits.min : autoLimitsPrimary.min;
  const yMaxPrimary = settings.primaryLimits ? settings.primaryLimits.max : autoLimitsPrimary.max;

  const yMinSecondary = settings.secondaryLimits ? settings.secondaryLimits.min : autoLimitsSecondary.min;
  const yMaxSecondary = settings.secondaryLimits ? settings.secondaryLimits.max : autoLimitsSecondary.max;

  // Geometry dimensions
  const padLeft = 68;
  const padRight = hasSecondaryAxis ? 68 : 24;
  const padTop = 26;
  const padBottom = 26;
  const width = 660;
  const height = 195;

  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;

  const timeToX = (t: number) => {
    return padLeft + ((t - tMin) / (tMax - tMin || 1)) * plotWidth;
  };

  const xToTime = (x: number) => {
    const fraction = (x - padLeft) / (plotWidth || 1);
    return tMin + fraction * (tMax - tMin);
  };

  const valToYPrimary = (v: number) => {
    if (settings.scaleMode === "log") {
      const safeV = Math.max(1e-12, Math.abs(v));
      const safeMin = Math.max(1e-12, Math.abs(yMinPrimary));
      const safeMax = Math.max(1e-12, Math.abs(yMaxPrimary));
      const logV = Math.log10(safeV);
      const logMin = Math.log10(safeMin);
      const logMax = Math.log10(safeMax);
      return padTop + (1 - (logV - logMin) / (logMax - logMin || 1)) * plotHeight;
    }
    return padTop + (1 - (v - yMinPrimary) / (yMaxPrimary - yMinPrimary || 1)) * plotHeight;
  };

  const valToYSecondary = (v: number) => {
    if (settings.scaleMode === "log") {
      const safeV = Math.max(1e-12, Math.abs(v));
      const safeMin = Math.max(1e-12, Math.abs(yMinSecondary));
      const safeMax = Math.max(1e-12, Math.abs(yMaxSecondary));
      const logV = Math.log10(safeV);
      const logMin = Math.log10(safeMin);
      const logMax = Math.log10(safeMax);
      return padTop + (1 - (logV - logMin) / (logMax - logMin || 1)) * plotHeight;
    }
    return padTop + (1 - (v - yMinSecondary) / (yMaxSecondary - yMinSecondary || 1)) * plotHeight;
  };

  // Build SVG paths for each signal trace using its appropriate axis
  const paths = useMemo(() => {
    return signals.map((sig, sIdx) => {
      const isSec = sig.unit !== primaryUnit;
      const valToY = isSec ? valToYSecondary : valToYPrimary;

      const cust = customizations[sig.id] || {};
      const color = cust.color || PLOT_COLORS[(colorOffset + sIdx) % PLOT_COLORS.length];
      const strokeWidth = cust.lineWidth || 1.5;
      const strokeDasharray =
        cust.lineStyle === "dashed" ? "4,3" : cust.lineStyle === "dotted" ? "2,2" : undefined;

      let pathData = "";
      let inSegment = false;
      const sampleMarkers: { x: number; y: number }[] = [];
      let peakPoint: { x: number; y: number; val: number } | null = null;
      let minPoint: { x: number; y: number; val: number } | null = null;

      const totalSamples = timePoints.length;
      // Downsample step for silky display performance if samples > 1500
      const decimateStep = totalSamples > 2000 ? Math.floor(totalSamples / 1000) : 1;

      const vals = sig.displayValues ?? sig.rawValues ?? (sig as any).values ?? [];
      for (let i = 0; i < totalSamples; i += decimateStep) {
        const t = timePoints[i];
        if (t < tMin - (tMax - tMin) * 0.05 || t > tMax + (tMax - tMin) * 0.05) continue;

        const val = vals[i];
        if (val === undefined || !isFinite(val) || isNaN(val)) {
          inSegment = false;
          continue;
        }

        const x = timeToX(t);
        const y = Math.max(padTop, Math.min(height - padBottom, valToY(val)));

        if (!inSegment) {
          pathData += `M ${x.toFixed(1)} ${y.toFixed(1)}`;
          inSegment = true;
        } else {
          pathData += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
        }

        // Peak / Min tracking
        if (!peakPoint || val > peakPoint.val) {
          peakPoint = { x, y, val };
        }
        if (!minPoint || val < minPoint.val) {
          minPoint = { x, y, val };
        }

        // Sample markers for small series
        if (totalSamples <= 60 || cust.marker === "circle") {
          sampleMarkers.push({ x, y });
        }
      }

      return {
        id: sig.id,
        label: sig.label,
        unit: sig.unit,
        isSecondary: isSec,
        color,
        strokeWidth,
        strokeDasharray,
        pathData,
        sampleMarkers,
        peakPoint: settings.showPeakMarkers ? peakPoint : null,
        minPoint: settings.showPeakMarkers ? minPoint : null,
      };
    });
  }, [
    signals,
    timePoints,
    tMin,
    tMax,
    primaryUnit,
    yMinPrimary,
    yMaxPrimary,
    yMinSecondary,
    yMaxSecondary,
    customizations,
    colorOffset,
    settings.scaleMode,
    settings.showPeakMarkers,
  ]);

  // Hover inspection points for curves and dynamic data display
  const hoverPoints = useMemo(() => {
    if (hoverTime === null || signals.length === 0 || timePoints.length === 0) return [];
    const { index, time_s } = findNearestSample(timePoints, hoverTime);

    let minDistance = Infinity;
    const items = signals.map((sig, sigIdx) => {
      const vals = sig.displayValues ?? sig.rawValues ?? (sig as any).values ?? [];
      const val = vals[index] ?? 0;
      const isSec = sig.unit !== primaryUnit;
      const sy = isSec ? valToYSecondary(val) : valToYPrimary(val);
      const cust = customizations[sig.id] || {};
      const color = cust.color || PLOT_COLORS[(colorOffset + sigIdx) % PLOT_COLORS.length];
      const distY = hoverPos ? Math.abs(hoverPos.y - sy) : Infinity;
      if (distY < minDistance) {
        minDistance = distY;
      }

      return {
        sig,
        val,
        time_s,
        x: timeToX(time_s),
        y: sy,
        color,
        distY,
      };
    });

    return items.map((item) => ({
      ...item,
      isClosest: hoverPos !== null && item.distY === minDistance && minDistance < 50,
    }));
  }, [
    hoverTime,
    hoverPos,
    signals,
    timePoints,
    primaryUnit,
    yMinPrimary,
    yMaxPrimary,
    yMinSecondary,
    yMaxSecondary,
    tMin,
    tMax,
    customizations,
    colorOffset,
    settings.scaleMode,
  ]);

  // Pointer event handlers with cursor hit-test and dragging support
  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const clientX = typeof e.clientX === "number" ? e.clientX : 0;
    const rectLeft = rect.left || 0;
    const rectW = rect.width > 0 ? rect.width : width;
    const x = rect.width > 0 ? ((clientX - rectLeft) / rectW) * width : clientX;

    // Check hit test for Cursor A line/handle (within 10px)
    if (cursorA !== null && cursorA >= tMin && cursorA <= tMax) {
      const xA = timeToX(cursorA);
      if (Math.abs(x - xA) <= 10) {
        onSetDraggingCursor("A");
        if (typeof e.currentTarget.setPointerCapture === "function") {
          e.currentTarget.setPointerCapture(e.pointerId);
        }
        return;
      }
    }

    // Check hit test for Cursor B line/handle (within 10px)
    if (cursorB !== null && cursorB >= tMin && cursorB <= tMax) {
      const xB = timeToX(cursorB);
      if (Math.abs(x - xB) <= 10) {
        onSetDraggingCursor("B");
        if (typeof e.currentTarget.setPointerCapture === "function") {
          e.currentTarget.setPointerCapture(e.pointerId);
        }
        return;
      }
    }

    // Data tip placement in Data Tip mode
    if (isDataTipActive) {
      const targetT = xToTime(x);
      const { index, time_s } = findNearestSample(timePoints, targetT);
      if (signals.length > 0) {
        const sig = signals[0];
        const val = sig.rawValues[index];
        onAddDataTip({
          id: `tip_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          plotId: plot.id,
          signalId: sig.id,
          time_s,
          val,
        });
      }
      return;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const clientX = typeof e.clientX === "number" ? e.clientX : 0;
    const clientY = typeof e.clientY === "number" ? e.clientY : 0;
    const rectLeft = rect.left || 0;
    const rectTop = rect.top || 0;
    const rectW = rect.width > 0 ? rect.width : width;
    const rectH = rect.height > 0 ? rect.height : height;
    const x = rect.width > 0 ? ((clientX - rectLeft) / rectW) * width : clientX;
    const y = rect.height > 0 ? ((clientY - rectTop) / rectH) * height : clientY;
    const clampedX = Math.max(padLeft, Math.min(width - padRight, x));

    const t = Math.max(tMin, Math.min(tMax, xToTime(clampedX)));

    onHoverTime(t);
    setHoverPos({ x: clampedX, y });

    if (draggingCursor === "A") {
      onUpdateCursorA(t);
      return;
    }
    if (draggingCursor === "B") {
      onUpdateCursorB(t);
      return;
    }

    if (draggingDataTipId !== null) {
      // Reposition data tip callout box
      const tip = dataTips.find((dt) => dt.id === draggingDataTipId);
      if (tip) {
        const baseX = timeToX(tip.time_s);
        const sig = signals.find((s) => s.id === tip.signalId);
        const isSec = sig && sig.unit !== primaryUnit;
        const baseY = isSec ? valToYSecondary(tip.val) : valToYPrimary(tip.val);
        onUpdateDataTipOffset(draggingDataTipId, x - baseX, y - baseY);
      }
      return;
    }
  };

  const handlePointerUp = () => {
    if (draggingCursor) {
      onSetDraggingCursor(null);
      return;
    }
    if (draggingDataTipId) {
      setDraggingDataTipId(null);
      return;
    }
  };

  return (
    <div
      onClick={onSelect}
      className={`flex flex-col rounded-lg border p-2 transition-all cursor-default ${
        isActive
          ? "border-[var(--accent-primary)] bg-[var(--bg-surface)] shadow-md ring-1 ring-[var(--accent-primary)]/30"
          : "border-[var(--border-subtle)] bg-[var(--bg-surface)]/60 hover:border-[var(--border-strong)]"
      }`}
      data-testid={`subplot-${plot.id}`}
    >
      {/* Subplot Header Controls Bar */}
      <div className="flex items-center justify-between pb-1.5 mb-1 border-b border-[var(--border-subtle)]/40 text-[11px] flex-wrap gap-1">
        <div className="flex items-center gap-2">
          {/* Plot Title (Editable) */}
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
              className="font-semibold text-[var(--text-primary)] cursor-pointer hover:text-[var(--accent-primary)] flex items-center gap-1"
              title="Double-click to rename plot"
            >
              <span>{plot.title}</span>
              <span className="text-[10px] text-[var(--text-muted)] hover:opacity-100 opacity-60">✎</span>
            </span>
          )}

          {/* Unit badges */}
          <div className="flex items-center gap-1 font-mono text-[9px]">
            <span className="px-1.5 py-0.2 rounded bg-[var(--bg-inset)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
              Left: <MathFormattedUnit unit={primaryUnit} />
            </span>
            {hasSecondaryAxis && (
              <span className="px-1.5 py-0.2 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300">
                Right: <MathFormattedUnit unit={secondaryUnit} />
              </span>
            )}
          </div>
        </div>

        {/* Subplot Actions */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {/* Signal Legend Chips with Color and Style Picker */}
          {settings.legendVisible && (
            <div className="flex items-center gap-1 flex-wrap">
              {paths.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--bg-inset)] border border-[var(--border-subtle)] text-[10px]"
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
                    className="w-2.5 h-2.5 rounded-full hover:scale-125 transition-transform shrink-0"
                    style={{ backgroundColor: p.color }}
                    title="Click to cycle signal color"
                  />
                  <span className="font-medium truncate max-w-[120px]">
                    <MathFormattedSignal
                      label={p.label}
                      sourceName={signals.find((s) => s.id === p.id)?.sourceName}
                      kind={signals.find((s) => s.id === p.id)?.kind}
                      symbol={signals.find((s) => s.id === p.id)?.symbol}
                    />
                  </span>

                  {p.isSecondary && (
                    <span className="text-[8.5px] font-mono text-amber-400 font-semibold">(R)</span>
                  )}

                  {/* Line Style Toggle */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const currentStyle = customizations[p.id]?.lineStyle || "solid";
                      const nextStyle =
                        currentStyle === "solid" ? "dashed" : currentStyle === "dashed" ? "dotted" : "solid";
                      onUpdateCustomization(p.id, { lineStyle: nextStyle });
                    }}
                    className="text-[9px] px-1 rounded bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] font-mono"
                    title="Toggle Line Style (Solid / Dashed / Dotted)"
                  >
                    {customizations[p.id]?.lineStyle === "dashed" ? "--" : customizations[p.id]?.lineStyle === "dotted" ? "··" : "—"}
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Grid Toggle */}
          <button
            onClick={() => onUpdateSettings({ gridVisible: !settings.gridVisible })}
            className={`px-1.5 py-0.5 rounded text-[10px] font-medium border transition-colors ${
              settings.gridVisible
                ? "bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                : "bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-muted)] line-through"
            }`}
            title="Toggle Grid Lines"
          >
            Grid
          </button>

          {/* Peak / Min Markers Toggle */}
          <button
            onClick={() => onUpdateSettings({ showPeakMarkers: !settings.showPeakMarkers })}
            className={`px-1.5 py-0.5 rounded text-[10px] font-medium border transition-colors ${
              settings.showPeakMarkers
                ? "bg-[var(--accent-muted)] text-[var(--accent-primary)] border-[var(--accent-primary)]/40 font-semibold"
                : "bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-muted)]"
            }`}
            title="Toggle Peak and Minimum Markers"
          >
            Peaks
          </button>

          {/* Y-Limits Popover Trigger */}
          <button
            onClick={onOpenAxisLimits}
            className="px-1.5 py-0.5 rounded text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] bg-[var(--bg-inset)] hover:bg-[var(--bg-elevated)] transition-colors"
            title="Configure Y-Axis Limits & Scale"
          >
            Y-Limits
          </button>

          {/* Export SVG / PNG */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              if (svgRef.current) exportSvgElement(svgRef.current, `${plot.title.replace(/\s+/g, "_")}.svg`);
            }}
            className="px-1.5 py-0.5 rounded text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] bg-[var(--bg-inset)] hover:bg-[var(--bg-elevated)]"
            title="Export Plot as SVG"
          >
            SVG
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              if (svgRef.current) exportPngElement(svgRef.current, `${plot.title.replace(/\s+/g, "_")}.png`);
            }}
            className="px-1.5 py-0.5 rounded text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] bg-[var(--bg-inset)] hover:bg-[var(--bg-elevated)]"
            title="Export Plot as PNG"
          >
            PNG
          </button>

          {/* Move Plot Up / Down */}
          {onMoveUp && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onMoveUp();
              }}
              className="px-1 text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              title="Move Plot Up"
            >
              ▲
            </button>
          )}
          {onMoveDown && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onMoveDown();
              }}
              className="px-1 text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              title="Move Plot Down"
            >
              ▼
            </button>
          )}

          {/* Remove Plot */}
          {onRemove && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onRemove();
              }}
              className="px-1.5 py-0.5 rounded text-[10px] text-[var(--text-muted)] hover:text-red-400 hover:bg-red-500/10 ml-0.5"
              title="Remove Plot"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Vector SVG Graph Canvas */}
      <div className="relative w-full aspect-[660/195] min-h-[175px]">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          className={`w-full h-full overflow-visible ${
            isDataTipActive ? "cursor-crosshair" : "cursor-default"
          }`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            onHoverTime(null);
            setHoverPos(null);
            onSetDraggingCursor(null);
            setDraggingDataTipId(null);
          }}
          onPointerCancel={() => {
            onHoverTime(null);
            setHoverPos(null);
            onSetDraggingCursor(null);
            setDraggingDataTipId(null);
          }}
          onLostPointerCapture={() => {
            onSetDraggingCursor(null);
            setDraggingDataTipId(null);
          }}
        >
          {/* Plot Clipping Path */}
          <defs>
            <clipPath id={`plot-clip-${plot.id}`}>
              <rect x={padLeft} y={padTop} width={plotWidth} height={plotHeight} />
            </clipPath>
          </defs>

          {/* Plot Background */}
          <rect x={padLeft} y={padTop} width={plotWidth} height={plotHeight} fill="#090B0E" rx="3" />

          {/* Horizontal Grid lines & Left Primary Y-Axis Ticks */}
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const y = padTop + frac * plotHeight;
            const valPrimary = yMaxPrimary - frac * (yMaxPrimary - yMinPrimary);
            return (
              <g key={`y-prim-${frac}`}>
                {settings.gridVisible && (
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    stroke="#1E232B"
                    strokeWidth="1"
                    strokeDasharray="2,2"
                  />
                )}
                {/* Left Y Axis Tick Label */}
                <text
                  x={padLeft - 6}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="#94A3B8"
                  fontSize="8.5"
                  fontFamily="monospace"
                >
                  {formatEngineering(valPrimary, primaryUnit)}
                </text>
              </g>
            );
          })}

          {/* Right Secondary Y-Axis Ticks (if secondary axis is active) */}
          {hasSecondaryAxis &&
            [0, 0.25, 0.5, 0.75, 1].map((frac) => {
              const y = padTop + frac * plotHeight;
              const valSecondary = yMaxSecondary - frac * (yMaxSecondary - yMinSecondary);
              return (
                <text
                  key={`y-sec-${frac}`}
                  x={width - padRight + 6}
                  y={y + 3.5}
                  textAnchor="start"
                  fill="#F59E0B"
                  fontSize="8.5"
                  fontFamily="monospace"
                >
                  {formatEngineering(valSecondary, secondaryUnit)}
                </text>
              );
            })}

          {/* Vertical Grid lines & Time Ticks */}
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const x = padLeft + frac * plotWidth;
            const t = tMin + frac * (tMax - tMin);
            return (
              <g key={`x-grid-${frac}`}>
                {settings.gridVisible && (
                  <line
                    x1={x}
                    y1={padTop}
                    x2={x}
                    y2={height - padBottom}
                    stroke="#1E232B"
                    strokeWidth="1"
                    strokeDasharray="2,2"
                  />
                )}
                <text
                  x={x}
                  y={height - padBottom + 13}
                  textAnchor="middle"
                  fill="#94A3B8"
                  fontSize="8.5"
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
              const isSec = ref.axis === "secondary";
              const yMinRef = isSec ? yMinSecondary : yMinPrimary;
              const yMaxRef = isSec ? yMaxSecondary : yMaxPrimary;
              if (ref.value < yMinRef || ref.value > yMaxRef) return null;
              const y = isSec ? valToYSecondary(ref.value) : valToYPrimary(ref.value);
              const color = ref.color || "#ec4899";

              return (
                <g key={ref.id} className="pointer-events-none select-none">
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    stroke={color}
                    strokeWidth="1.25"
                    strokeDasharray="3,3"
                  />
                  <text
                    x={width - padRight - 4}
                    y={y - 3}
                    textAnchor="end"
                    fill={color}
                    fontSize="8"
                    fontWeight="bold"
                    fontFamily="monospace"
                  >
                    {ref.label}
                  </text>
                </g>
              );
            } else {
              if (ref.value < tMin || ref.value > tMax) return null;
              const x = timeToX(ref.value);
              const color = ref.color || "#ec4899";
              return (
                <g key={ref.id} className="pointer-events-none select-none">
                  <line
                    x1={x}
                    y1={padTop}
                    x2={x}
                    y2={height - padBottom}
                    stroke={color}
                    strokeWidth="1.25"
                    strokeDasharray="3,3"
                  />
                  <text
                    x={x + 3}
                    y={padTop + 10}
                    fill={color}
                    fontSize="8"
                    fontWeight="bold"
                    fontFamily="monospace"
                  >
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
              <g key={idx} className="cursor-help pointer-events-none">
                <line
                  x1={x}
                  y1={padTop}
                  x2={x}
                  y2={height - padBottom}
                  stroke="#F59E0B"
                  strokeWidth="1.25"
                  strokeDasharray="3,2"
                />
                <circle cx={x} cy={padTop + 5} r="3" fill="#F59E0B" />
                <title>{`Switch Event: ${evt.label} at ${formatEngineering(evt.time_s, "s")}`}</title>
              </g>
            );
          })}

          {/* Signal Waveform Traces (Clipped to plot area) */}
          <g clipPath={`url(#plot-clip-${plot.id})`}>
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
                  <circle key={mIdx} cx={m.x} cy={m.y} r="1.5" fill={p.color} />
                ))}

                {/* Peak Marker */}
                {p.peakPoint && (
                  <g>
                    <circle cx={p.peakPoint.x} cy={p.peakPoint.y} r="3" fill={p.color} stroke="#fff" strokeWidth="1" />
                    <text
                      x={p.peakPoint.x}
                      y={Math.max(padTop + 10, p.peakPoint.y - 6)}
                      textAnchor="middle"
                      fill={p.color}
                      fontSize="7.5"
                      fontFamily="monospace"
                      fontWeight="bold"
                    >
                      ▲ {formatEngineering(p.peakPoint.val, p.unit)}
                    </text>
                  </g>
                )}

                {/* Min Marker */}
                {p.minPoint && (
                  <g>
                    <circle cx={p.minPoint.x} cy={p.minPoint.y} r="3" fill={p.color} stroke="#fff" strokeWidth="1" />
                    <text
                      x={p.minPoint.x}
                      y={Math.min(height - padBottom - 2, p.minPoint.y + 11)}
                      textAnchor="middle"
                      fill={p.color}
                      fontSize="7.5"
                      fontFamily="monospace"
                      fontWeight="bold"
                    >
                      ▼ {formatEngineering(p.minPoint.val, p.unit)}
                    </text>
                  </g>
                )}
              </g>
            ))}
          </g>

          {/* Interactive Data Tips */}
          {dataTips.map((tip) => {
            if (tip.time_s < tMin || tip.time_s > tMax) return null;
            const x = timeToX(tip.time_s);
            const sig = signals.find((s) => s.id === tip.signalId);
            const isSec = sig && sig.unit !== primaryUnit;
            const y = isSec ? valToYSecondary(tip.val) : valToYPrimary(tip.val);

            const offsetX = tip.xOffset ?? 20;
            const offsetY = tip.yOffset ?? -28;
            const boxX = x + offsetX;
            const boxY = y + offsetY;

            return (
              <g key={tip.id} className="cursor-move select-none">
                <line x1={x} y1={y} x2={boxX + 4} y2={boxY + 12} stroke="#38BDF8" strokeWidth="1" />
                <circle cx={x} cy={y} r="3" fill="#38BDF8" stroke="#fff" strokeWidth="1" />

                {/* Callout Box */}
                <rect
                  x={boxX}
                  y={boxY}
                  width="92"
                  height="26"
                  rx="3"
                  fill="#1E293B"
                  stroke="#38BDF8"
                  strokeWidth="1"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDraggingDataTipId(tip.id);
                  }}
                />
                <text x={boxX + 5} y={boxY + 10} fill="#F8FAFC" fontSize="7.5" fontWeight="bold" fontFamily="monospace">
                  t: {formatEngineering(tip.time_s, "s")}
                </text>
                <text x={boxX + 5} y={boxY + 20} fill="#38BDF8" fontSize="7.5" fontWeight="bold" fontFamily="monospace">
                  v: {formatEngineering(tip.val, sig?.unit || "")}
                </text>

                {/* Delete button on data tip */}
                <text
                  x={boxX + 82}
                  y={boxY + 10}
                  fill="#EF4444"
                  fontSize="8"
                  fontWeight="bold"
                  className="cursor-pointer hover:scale-125"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveDataTip(tip.id);
                  }}
                >
                  ✕
                </text>
              </g>
            );
          })}

          {/* Cursor A (Sky Blue) with Grabbable Hit Area & Top Handle */}
          {cursorA !== null && cursorA >= tMin && cursorA <= tMax && (
            <g className="cursor-ew-resize">
              {/* Invisible wide hit test area for easy dragging */}
              <line
                x1={timeToX(cursorA)}
                y1={padTop - 12}
                x2={timeToX(cursorA)}
                y2={height - padBottom}
                stroke="transparent"
                strokeWidth="18"
              />
              <line
                x1={timeToX(cursorA)}
                y1={padTop}
                x2={timeToX(cursorA)}
                y2={height - padBottom}
                stroke="#38BDF8"
                strokeWidth={draggingCursor === "A" ? 2.5 : 1.5}
                filter={draggingCursor === "A" ? "drop-shadow(0 0 4px #38BDF8)" : undefined}
              />
              {/* Top Handle */}
              <rect
                x={timeToX(cursorA) - 7}
                y={padTop - 14}
                width="14"
                height="14"
                rx="3"
                fill="#38BDF8"
                stroke="#0284c7"
                strokeWidth="1"
              />
              <text
                x={timeToX(cursorA)}
                y={padTop - 4}
                textAnchor="middle"
                fill="#000"
                fontSize="8.5"
                fontWeight="bold"
                fontFamily="sans-serif"
              >
                A
              </text>
            </g>
          )}

          {/* Cursor B (Amber) with Grabbable Hit Area & Top Handle */}
          {cursorB !== null && cursorB >= tMin && cursorB <= tMax && (
            <g className="cursor-ew-resize">
              {/* Invisible wide hit test area */}
              <line
                x1={timeToX(cursorB)}
                y1={padTop - 12}
                x2={timeToX(cursorB)}
                y2={height - padBottom}
                stroke="transparent"
                strokeWidth="18"
              />
              <line
                x1={timeToX(cursorB)}
                y1={padTop}
                x2={timeToX(cursorB)}
                y2={height - padBottom}
                stroke="#F59E0B"
                strokeWidth={draggingCursor === "B" ? 2.5 : 1.5}
                filter={draggingCursor === "B" ? "drop-shadow(0 0 4px #F59E0B)" : undefined}
              />
              {/* Top Handle */}
              <rect
                x={timeToX(cursorB) - 7}
                y={padTop - 14}
                width="14"
                height="14"
                rx="3"
                fill="#F59E0B"
                stroke="#d97706"
                strokeWidth="1"
              />
              <text
                x={timeToX(cursorB)}
                y={padTop - 4}
                textAnchor="middle"
                fill="#000"
                fontSize="8.5"
                fontWeight="bold"
                fontFamily="sans-serif"
              >
                B
              </text>
            </g>
          )}

          {/* Crosshair, Curve Data Markers, and Dynamic Floating Card on Hover */}
          {hoverTime !== null && hoverTime >= tMin && hoverTime <= tMax && (
            <g className="pointer-events-none select-none">
              {/* Vertical Crosshair Line */}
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

              {/* Glowing intersection dots on each curve */}
              {hoverPoints.map((hp) => (
                <circle
                  key={`hover-point-${hp.sig.id}`}
                  cx={hp.x}
                  cy={hp.y}
                  r={hp.isClosest ? 4.5 : 3}
                  fill={hp.color}
                  stroke="#FFFFFF"
                  strokeWidth={hp.isClosest ? 2 : 1.2}
                  opacity={hp.y >= padTop - 2 && hp.y <= height - padBottom + 2 ? 1 : 0}
                />
              ))}

              {/* Dynamic Floating Data Card on Hover */}
              {hoverPos !== null &&
                draggingCursor === null &&
                draggingDataTipId === null &&
                hoverPoints.length > 0 &&
                (() => {
                  const cardW = 145;
                  const cardH = 22 + hoverPoints.length * 15;
                  let cardX = hoverPos.x + 14;
                  if (cardX + cardW > width - padRight) {
                    cardX = hoverPos.x - 14 - cardW;
                  }
                  cardX = Math.max(padLeft + 4, Math.min(width - padRight - cardW - 4, cardX));

                  let cardY = hoverPos.y - cardH / 2;
                  if (cardY < padTop + 4) {
                    cardY = padTop + 4;
                  } else if (cardY + cardH > height - padBottom - 4) {
                    cardY = height - padBottom - 4 - cardH;
                  }

                  const sampleTime = hoverPoints[0]?.time_s ?? hoverTime;

                  return (
                    <g data-testid="hover-data-card">
                      {/* Tooltip Background Card */}
                      <rect
                        x={cardX}
                        y={cardY}
                        width={cardW}
                        height={cardH}
                        rx="4"
                        fill="#0F172A"
                        fillOpacity="0.95"
                        stroke="#334155"
                        strokeWidth="1"
                      />

                      {/* Header: Sample Time */}
                      <text
                        x={cardX + 8}
                        y={cardY + 12}
                        fill="#94A3B8"
                        fontSize="8"
                        fontFamily="monospace"
                        fontWeight="bold"
                      >
                        t: {formatEngineering(sampleTime, "s")}
                      </text>

                      {/* Subtle Divider */}
                      <line
                        x1={cardX + 6}
                        y1={cardY + 16}
                        x2={cardX + cardW - 6}
                        y2={cardY + 16}
                        stroke="#1E293B"
                        strokeWidth="0.75"
                      />

                      {/* Signal Value Rows */}
                      {hoverPoints.map((hp, idx) => {
                        const rowY = cardY + 27 + idx * 15;
                        return (
                          <g key={`hover-row-${hp.sig.id}`}>
                            {/* Color Dot Indicator */}
                            <circle
                              cx={cardX + 11}
                              cy={rowY - 2.5}
                              r={hp.isClosest ? 3.5 : 2.5}
                              fill={hp.color}
                            />

                            {/* Signal Label */}
                            <text
                              x={cardX + 18}
                              y={rowY}
                              fill={hp.isClosest ? "#38BDF8" : "#E2E8F0"}
                              fontSize="8"
                              fontFamily="monospace"
                              fontWeight={hp.isClosest ? "bold" : "normal"}
                            >
                              {hp.sig.label.length > 10 ? hp.sig.label.slice(0, 10) + "…" : hp.sig.label}
                            </text>

                            {/* Formatted Signal Value */}
                            <text
                              x={cardX + cardW - 8}
                              y={rowY}
                              textAnchor="end"
                              fill={hp.color}
                              fontSize="8"
                              fontFamily="monospace"
                              fontWeight="bold"
                            >
                              {formatEngineering(hp.val, hp.sig.unit)}
                            </text>
                          </g>
                        );
                      })}
                    </g>
                  );
                })()}
            </g>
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
