import React, { useId, useMemo, useRef, useState } from "react";
import { formatEngineering } from "./unitFormatting";

export interface WaveformTrace {
  id: string;
  label: string;
  color: string;
  values: readonly number[];
  unit: string;
}

export interface WaveformPlotProps {
  timePoints: readonly number[];
  traces: WaveformTrace[];
  height?: number;
  className?: string;
}

const DEFAULT_COLORS = [
  "#38bdf8", // Sky blue
  "#4ade80", // Emerald green
  "#f472b6", // Pink
  "#fbbf24", // Amber
  "#a78bfa", // Purple
  "#34d399", // Mint
  "#f87171", // Light red
];

export const WaveformPlot: React.FC<WaveformPlotProps> = ({
  timePoints,
  traces,
  height = 200,
  className = "",
}) => {
  const chartId = useId();
  const svgRef = useRef<SVGSVGElement | null>(null);

  // Active / hidden trace selection
  const [hiddenTraceIds, setHiddenTraceIds] = useState<Set<string>>(new Set());

  // Cursor hover index for interactive crosshair
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const toggleTrace = (id: string) => {
    setHiddenTraceIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const visibleTraces = useMemo(() => {
    return traces.filter((t) => !hiddenTraceIds.has(t.id));
  }, [traces, hiddenTraceIds]);

  // Compute summary metrics (min, max, pk-to-pk) directly on raw trace values
  const traceMetrics = useMemo(() => {
    return visibleTraces.map((trace) => {
      let min: number | null = null;
      let max: number | null = null;
      let pkToPk: number | null = null;

      for (let i = 0; i < trace.values.length; i++) {
        const val = trace.values[i];
        if (typeof val === "number" && !isNaN(val) && isFinite(val)) {
          if (min === null || val < min) min = val;
          if (max === null || val > max) max = val;
        }
      }

      if (min !== null && max !== null) {
        pkToPk = max - min;
      }

      return {
        id: trace.id,
        label: trace.label,
        color: trace.color,
        unit: trace.unit,
        min,
        max,
        pkToPk,
      };
    });
  }, [visibleTraces]);

  // Compute domains
  const { tMin, tMax, yMin, yMax } = useMemo(() => {
    if (!timePoints || timePoints.length === 0) {
      return { tMin: 0, tMax: 1, yMin: -1, yMax: 1 };
    }

    const tMin = timePoints[0] ?? 0;
    const tMax = timePoints[timePoints.length - 1] ?? 1;

    let min = Infinity;
    let max = -Infinity;

    for (const trace of visibleTraces) {
      for (const val of trace.values) {
        if (!isNaN(val) && isFinite(val)) {
          if (val < min) min = val;
          if (val > max) max = val;
        }
      }
    }

    if (!isFinite(min) || !isFinite(max)) {
      min = -1;
      max = 1;
    } else if (min === max) {
      const pad = Math.abs(min) * 0.1 || 1;
      min -= pad;
      max += pad;
    } else {
      const pad = (max - min) * 0.08;
      min -= pad;
      max += pad;
    }

    return { tMin, tMax, yMin: min, yMax: max };
  }, [timePoints, visibleTraces]);

  // Dimensions
  const margin = { top: 15, right: 20, bottom: 25, left: 60 };
  const viewBoxWidth = 600;
  const viewBoxHeight = Math.max(120, height);
  const plotWidth = viewBoxWidth - margin.left - margin.right;
  const plotHeight = viewBoxHeight - margin.top - margin.bottom;

  // Scale helpers
  const scaleX = (t: number) => {
    if (tMax === tMin) return margin.left;
    return margin.left + ((t - tMin) / (tMax - tMin)) * plotWidth;
  };

  const scaleY = (y: number) => {
    if (yMax === yMin) return margin.top + plotHeight / 2;
    return margin.top + plotHeight - ((y - yMin) / (yMax - yMin)) * plotHeight;
  };

  // Generate SVG path for trace (downsample for SVG path generation if > 1000 points without mutating raw data)
  const tracePaths = useMemo(() => {
    const n = timePoints.length;
    if (n === 0) return [];

    const stride = n > 1000 ? Math.ceil(n / 800) : 1;

    return visibleTraces.map((trace) => {
      let d = "";
      for (let i = 0; i < n; i += stride) {
        const t = timePoints[i];
        const v = trace.values[i];
        if (t === undefined || v === undefined || isNaN(v)) continue;
        const x = scaleX(t);
        const y = scaleY(v);
        if (d === "") {
          d += `M ${x.toFixed(1)} ${y.toFixed(1)}`;
        } else {
          d += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
        }
      }
      // Ensure the very last point is connected if skipped by stride
      if (n > 1 && (n - 1) % stride !== 0) {
        const lastT = timePoints[n - 1];
        const lastV = trace.values[n - 1];
        if (lastT !== undefined && lastV !== undefined && !isNaN(lastV)) {
          d += ` L ${scaleX(lastT).toFixed(1)} ${scaleY(lastV).toFixed(1)}`;
        }
      }
      return { id: trace.id, color: trace.color, d };
    });
  }, [timePoints, visibleTraces, tMin, tMax, yMin, yMax, plotWidth, plotHeight]);

  // Grid ticks
  const xTicks = useMemo(() => {
    const count = 5;
    const ticks: Array<{ t: number; x: number; label: string }> = [];
    for (let i = 0; i <= count; i++) {
      const t = tMin + ((tMax - tMin) * i) / count;
      ticks.push({
        t,
        x: scaleX(t),
        label: formatEngineering(t, "s", 1),
      });
    }
    return ticks;
  }, [tMin, tMax, plotWidth]);

  const yTicks = useMemo(() => {
    const count = 4;
    const ticks: Array<{ y: number; yPos: number; label: string }> = [];
    for (let i = 0; i <= count; i++) {
      const val = yMin + ((yMax - yMin) * i) / count;
      ticks.push({
        y: val,
        yPos: scaleY(val),
        label: formatEngineering(val, "", 2),
      });
    }
    return ticks;
  }, [yMin, yMax, plotHeight]);

  // Mouse handler for hover crosshair
  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!svgRef.current || timePoints.length === 0) return;
    const rect = svgRef.current.getBoundingClientRect();
    const clientX = e.clientX - rect.left;
    const svgX = (clientX / rect.width) * viewBoxWidth;

    if (svgX < margin.left || svgX > margin.left + plotWidth) {
      setHoverIndex(null);
      return;
    }

    const tFrac = (svgX - margin.left) / plotWidth;
    const targetT = tMin + tFrac * (tMax - tMin);

    // Binary search closest time point index
    let low = 0;
    let high = timePoints.length - 1;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (timePoints[mid] < targetT) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
    const idx =
      low > 0 &&
      Math.abs(timePoints[low - 1] - targetT) < Math.abs(timePoints[low] - targetT)
        ? low - 1
        : low;

    setHoverIndex(idx);
  };

  const handleMouseLeave = () => {
    setHoverIndex(null);
  };

  if (!timePoints || timePoints.length === 0 || traces.length === 0) {
    return (
      <div
        data-testid="waveform-empty-state"
        className="w-full h-full flex flex-col items-center justify-center p-6 text-center"
        style={{ color: "var(--text-muted)" }}
      >
        <svg
          className="w-8 h-8 mb-2 opacity-50"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          <path d="M3 12h4l3 8 4-16 3 8h4" />
        </svg>
        <span className="text-xs">No transient waveform data available</span>
      </div>
    );
  }

  const hoverT = hoverIndex !== null ? timePoints[hoverIndex] : null;
  const hoverX = hoverT !== null ? scaleX(hoverT) : null;

  return (
    <div
      data-testid="waveform-plot"
      className={`flex flex-col w-full h-full select-none ${className}`}
    >
      {/* Legend & Signal Toggles & Hover Readout Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[11px]">
        {/* Signal selection pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-[var(--text-secondary)] uppercase tracking-wider text-[10px] mr-1">
            Signals:
          </span>
          {traces.map((trace) => {
            const isVisible = !hiddenTraceIds.has(trace.id);
            return (
              <button
                key={trace.id}
                type="button"
                onClick={() => toggleTrace(trace.id)}
                aria-pressed={isVisible}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border transition-all text-[11px] ${
                  isVisible
                    ? "bg-[var(--bg-main)] border-[var(--border-main)] opacity-100 font-medium"
                    : "bg-transparent border-transparent opacity-40 line-through"
                }`}
                title={isVisible ? `Hide ${trace.label}` : `Show ${trace.label}`}
              >
                <span
                  className="w-2 h-2 rounded-full inline-block"
                  style={{ backgroundColor: trace.color }}
                />
                <span style={{ color: "var(--text-primary)" }}>{trace.label}</span>
              </button>
            );
          })}
        </div>

        {/* Cursor readout when hovering */}
        {hoverIndex !== null && hoverT !== null && (
          <div
            data-testid="waveform-hover-readout"
            className="flex items-center gap-3 px-2 py-0.5 rounded bg-[var(--bg-main)] border border-[var(--border-subtle)] text-[11px] font-mono"
          >
            <span style={{ color: "var(--text-secondary)" }}>
              t: <strong className="text-[var(--text-primary)]">{formatEngineering(hoverT, "s")}</strong>
            </span>
            {visibleTraces.map((trace) => {
              const val = trace.values[hoverIndex];
              return (
                <span key={trace.id} className="flex items-center gap-1">
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: trace.color }}
                  />
                  <span style={{ color: "var(--text-muted)" }}>{trace.label}:</span>
                  <span className="font-medium" style={{ color: trace.color }}>
                    {val !== undefined ? formatEngineering(val, trace.unit) : "—"}
                  </span>
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* SVG Canvas */}
      <div className="flex-1 w-full min-h-0 relative overflow-hidden bg-[var(--bg-canvas,#121316)]">
        <svg
          ref={svgRef}
          aria-label="Transient Simulation Waveform Plot"
          viewBox={`0 0 ${viewBoxWidth} ${viewBoxHeight}`}
          preserveAspectRatio="none"
          className="w-full h-full cursor-crosshair block"
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
        >
          <defs>
            <clipPath id={`plot-area-${chartId}`}>
              <rect
                x={margin.left}
                y={margin.top}
                width={plotWidth}
                height={plotHeight}
              />
            </clipPath>
          </defs>

          {/* Background grid */}
          <g className="grid-lines" stroke="var(--border-subtle, #27272a)" strokeWidth="0.75" strokeDasharray="3 3">
            {/* Horizontal grid lines */}
            {yTicks.map((tick, i) => (
              <line
                key={`y-grid-${i}`}
                x1={margin.left}
                y1={tick.yPos}
                x2={margin.left + plotWidth}
                y2={tick.yPos}
              />
            ))}
            {/* Vertical grid lines */}
            {xTicks.map((tick, i) => (
              <line
                key={`x-grid-${i}`}
                x1={tick.x}
                y1={margin.top}
                x2={tick.x}
                y2={margin.top + plotHeight}
              />
            ))}
          </g>

          {/* Zero Y-axis line if visible */}
          {yMin < 0 && yMax > 0 && (
            <line
              x1={margin.left}
              y1={scaleY(0)}
              x2={margin.left + plotWidth}
              y2={scaleY(0)}
              stroke="var(--border-main, #52525b)"
              strokeWidth="1"
            />
          )}

          {/* Y-axis Ticks & Labels */}
          <g className="y-axis-labels" fill="var(--text-muted, #71717a)" fontSize="9" textAnchor="end">
            {yTicks.map((tick, i) => (
              <text key={`y-label-${i}`} x={margin.left - 6} y={tick.yPos + 3}>
                {tick.label}
              </text>
            ))}
          </g>

          {/* X-axis Ticks & Labels */}
          <g className="x-axis-labels" fill="var(--text-muted, #71717a)" fontSize="9" textAnchor="middle">
            {xTicks.map((tick, i) => (
              <text key={`x-label-${i}`} x={tick.x} y={margin.top + plotHeight + 16}>
                {tick.label}
              </text>
            ))}
          </g>

          {/* Waveform Traces (clipped to plot rectangle) */}
          <g clipPath={`url(#plot-area-${chartId})`}>
            {tracePaths.map((tp) => (
              <path
                key={tp.id}
                d={tp.d}
                fill="none"
                stroke={tp.color}
                strokeWidth="1.75"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
          </g>

          {/* Hover Crosshair Guide */}
          {hoverX !== null && (
            <g className="hover-crosshair" pointerEvents="none">
              <line
                x1={hoverX}
                y1={margin.top}
                x2={hoverX}
                y2={margin.top + plotHeight}
                stroke="var(--accent-primary, #38bdf8)"
                strokeWidth="1"
                strokeDasharray="2 2"
              />
              {visibleTraces.map((trace) => {
                const val = hoverIndex !== null ? trace.values[hoverIndex] : undefined;
                if (val === undefined || isNaN(val)) return null;
                const ptY = scaleY(val);
                return (
                  <circle
                    key={`dot-${trace.id}`}
                    cx={hoverX}
                    cy={ptY}
                    r="3.5"
                    fill={trace.color}
                    stroke="var(--bg-main, #18181b)"
                    strokeWidth="1.5"
                  />
                );
              })}
            </g>
          )}
        </svg>
      </div>

      {/* Transient Waveform Summary Metrics */}
      {traceMetrics.length > 0 && (
        <div
          data-testid="waveform-metrics-strip"
          className="flex flex-wrap items-center gap-3 px-3 py-2 bg-[var(--bg-main)]/60 border-t border-[var(--border-subtle)] text-[10px] font-mono"
        >
          <span className="font-sans font-semibold text-[var(--text-secondary)] uppercase tracking-wider text-[9px]">
            Signal Metrics:
          </span>
          {traceMetrics.map((m) => (
            <div
              key={m.id}
              data-testid={`trace-metrics-${m.id}`}
              className="flex items-center gap-2 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)]"
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: m.color }}
              />
              <strong className="font-sans text-[var(--text-primary)]">{m.label}</strong>
              <span>
                Min: {m.min !== null ? formatEngineering(m.min, m.unit) : "—"}
              </span>
              <span>
                Max: {m.max !== null ? formatEngineering(m.max, m.unit) : "—"}
              </span>
              <span>
                Pk-Pk: {m.pkToPk !== null ? formatEngineering(m.pkToPk, m.unit) : "—"}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export { DEFAULT_COLORS };
