import React, { useId, useMemo, useRef, useState } from "react";
import { formatEngineering } from "./unitFormatting";

export interface WaveformTrace {
  id: string;
  label: string;
  color: string;
  values: readonly number[];
  unit: string;
}

export interface WaveformEventMarker {
  time_s: number;
  label: string;
  target_state?: "open" | "closed";
}

export interface WaveformPlotProps {
  timePoints: readonly number[];
  traces: WaveformTrace[];
  eventMarkers?: WaveformEventMarker[];
  height?: number;
  className?: string;
}

export const DEFAULT_COLORS = [
  "#38bdf8", // Sky blue
  "#4ade80", // Emerald green
  "#fbbf24", // Amber
  "#f472b6", // Pink
  "#a78bfa", // Purple
  "#34d399", // Mint
  "#f87171", // Coral red
];

export const WaveformPlot: React.FC<WaveformPlotProps> = ({
  timePoints,
  traces,
  eventMarkers = [],
  height = 240,
  className = "",
}) => {
  const chartId = useId();
  const svgRef = useRef<SVGSVGElement | null>(null);

  // Active / hidden trace selection
  const [hiddenTraceIds, setHiddenTraceIds] = useState<Set<string>>(new Set());

  // Cursor hover index for interactive crosshair
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  // Zoom / Viewport state (tMin, tMax, yMin, yMax scale multipliers)
  const [zoomRangeX, setZoomRangeX] = useState<{ min: number; max: number } | null>(null);
  const [zoomRangeY, setZoomRangeY] = useState<{ min: number; max: number } | null>(null);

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

  const visibleTraces = useMemo(
    () => traces.filter((t) => !hiddenTraceIds.has(t.id)),
    [traces, hiddenTraceIds]
  );

  // Compute base domain ranges across all visible traces
  const { dataTMin, dataTMax, dataYMin, dataYMax } = useMemo(() => {
    if (timePoints.length === 0) {
      return { dataTMin: 0, dataTMax: 1, dataYMin: -1, dataYMax: 1 };
    }
    const t0 = timePoints[0] ?? 0;
    const t1 = timePoints[timePoints.length - 1] ?? 1;

    let minVal = Infinity;
    let maxVal = -Infinity;

    for (const trace of visibleTraces) {
      for (const val of trace.values) {
        if (!isNaN(val) && isFinite(val)) {
          if (val < minVal) minVal = val;
          if (val > maxVal) maxVal = val;
        }
      }
    }

    if (!isFinite(minVal) || !isFinite(maxVal)) {
      minVal = -1;
      maxVal = 1;
    } else if (minVal === maxVal) {
      minVal -= 1;
      maxVal += 1;
    } else {
      // 8% margin padding for clean headroom
      const pad = (maxVal - minVal) * 0.08;
      minVal -= pad;
      maxVal += pad;
    }

    return {
      dataTMin: t0,
      dataTMax: t1 <= t0 ? t0 + 1e-6 : t1,
      dataYMin: minVal,
      dataYMax: maxVal,
    };
  }, [timePoints, visibleTraces]);

  const tMin = zoomRangeX ? zoomRangeX.min : dataTMin;
  const tMax = zoomRangeX ? zoomRangeX.max : dataTMax;
  const yMin = zoomRangeY ? zoomRangeY.min : dataYMin;
  const yMax = zoomRangeY ? zoomRangeY.max : dataYMax;

  // ViewBox layout dimensions (responsive viewBox coordinate space)
  const viewBoxWidth = 640;
  const viewBoxHeight = height;
  const margin = { top: 18, right: 24, bottom: 22, left: 56 };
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

  // Generate SVG paths downsampled for performance when points > 1200
  const tracePaths = useMemo(() => {
    const n = timePoints.length;
    if (n === 0) return [];

    const stride = n > 1200 ? Math.ceil(n / 1000) : 1;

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
    const ticks: Array<{ val: number; y: number; label: string }> = [];
    for (let i = 0; i <= count; i++) {
      const v = yMin + ((yMax - yMin) * i) / count;
      ticks.push({
        val: v,
        y: scaleY(v),
        label: formatEngineering(v, visibleTraces[0]?.unit || "", 1),
      });
    }
    return ticks;
  }, [yMin, yMax, plotHeight, visibleTraces]);

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!svgRef.current || timePoints.length === 0) return;
    const rect = svgRef.current.getBoundingClientRect();
    const clientX = e.clientX - rect.left;
    const normX = clientX / rect.width;
    const svgX = normX * viewBoxWidth;

    if (svgX < margin.left || svgX > margin.left + plotWidth) {
      setHoverIndex(null);
      return;
    }

    const t = tMin + ((svgX - margin.left) / plotWidth) * (tMax - tMin);

    let low = 0;
    let high = timePoints.length - 1;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (timePoints[mid] < t) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
    setHoverIndex(low);
  };

  const resetZoom = () => {
    setZoomRangeX(null);
    setZoomRangeY(null);
  };

  const zoomIn = () => {
    const cx = (tMin + tMax) / 2;
    const dx = (tMax - tMin) * 0.35;
    setZoomRangeX({ min: cx - dx, max: cx + dx });
  };

  const zoomOut = () => {
    const cx = (tMin + tMax) / 2;
    const dx = (tMax - tMin) * 0.75;
    setZoomRangeX({ min: Math.max(dataTMin, cx - dx), max: Math.min(dataTMax, cx + dx) });
  };

  const isZoomed = zoomRangeX !== null || zoomRangeY !== null;

  return (
    <div
      data-testid="waveform-plot"
      className={`flex flex-col w-full h-full min-h-0 select-none text-[11px] ${className}`}
    >
      {/* Waveform Controls Header: Signal Chips + Zoom Buttons */}
      <div
        data-testid="waveform-metrics-strip"
        className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-inset)]/40 shrink-0"
      >
        <div className="flex flex-wrap items-center gap-1.5 min-w-0" data-testid="waveform-legend">
          {traces.map((trace) => {
            const isHidden = hiddenTraceIds.has(trace.id);
            return (
              <button
                key={trace.id}
                type="button"
                onClick={() => toggleTrace(trace.id)}
                aria-pressed={!isHidden}
                className={`flex items-center gap-1.5 px-2 py-0.5 rounded text-[10.5px] font-mono border transition-all ${
                  isHidden
                    ? "opacity-40 border-transparent bg-transparent text-[var(--text-muted)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                }`}
                title={`Click to ${isHidden ? "show" : "hide"} ${trace.label}`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: trace.color }}
                />
                <span className="font-medium truncate max-w-[120px]">{trace.label}</span>
              </button>
            );
          })}
        </div>

        {/* Zoom & Fit Actions */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={zoomIn}
            className="w-5 h-5 flex items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            title="Zoom In (Time Axis)"
          >
            +
          </button>
          <button
            type="button"
            onClick={zoomOut}
            className="w-5 h-5 flex items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            title="Zoom Out (Time Axis)"
          >
            -
          </button>
          {isZoomed && (
            <button
              type="button"
              onClick={resetZoom}
              className="px-1.5 py-0.5 rounded text-[10px] font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--accent-primary)] hover:border-[var(--accent-primary)]"
            >
              Reset Fit
            </button>
          )}
        </div>
      </div>

      {/* SVG Canvas Area */}
      <div className="relative w-full flex-1 min-h-[160px] bg-[var(--bg-surface)] flex items-center justify-center overflow-hidden">
        {timePoints.length === 0 || visibleTraces.length === 0 ? (
          <div data-testid="waveform-empty-state" className="text-[11px] text-[var(--text-muted)]">
            No transient waveform data available
          </div>
        ) : (
          <svg
            ref={svgRef}
            aria-label="Transient Simulation Waveform Plot"
            viewBox={`0 0 ${viewBoxWidth} ${viewBoxHeight}`}
            preserveAspectRatio="none"
            className="w-full h-full cursor-crosshair"
            onPointerMove={handlePointerMove}
            onPointerLeave={() => setHoverIndex(null)}
          >
            <defs>
              <clipPath id={`${chartId}-plot-area`}>
                <rect
                  x={margin.left}
                  y={margin.top}
                  width={plotWidth}
                  height={plotHeight}
                />
              </clipPath>
            </defs>

            {/* Gridlines */}
            <g className="gridlines">
              {xTicks.map((tick, i) => (
                <line
                  key={`x-${i}`}
                  x1={tick.x}
                  x2={tick.x}
                  y1={margin.top}
                  y2={margin.top + plotHeight}
                  stroke="var(--border-subtle)"
                  strokeWidth="0.75"
                  strokeDasharray="2 2"
                  opacity="0.6"
                />
              ))}
              {yTicks.map((tick, i) => (
                <line
                  key={`y-${i}`}
                  x1={margin.left}
                  x2={margin.left + plotWidth}
                  y1={tick.y}
                  y2={tick.y}
                  stroke="var(--border-subtle)"
                  strokeWidth="0.75"
                  strokeDasharray="2 2"
                  opacity="0.6"
                />
              ))}
              {/* Zero datum line */}
              {yMin < 0 && yMax > 0 && (
                <line
                  x1={margin.left}
                  x2={margin.left + plotWidth}
                  y1={scaleY(0)}
                  y2={scaleY(0)}
                  stroke="var(--text-muted)"
                  strokeWidth="1"
                  opacity="0.5"
                />
              )}
            </g>

            {/* Axes Labels */}
            <g className="axes-labels text-[9.5px] font-mono select-none" fill="var(--text-muted)">
              {xTicks.map((tick, i) => (
                <text
                  key={`xt-${i}`}
                  x={tick.x}
                  y={viewBoxHeight - 4}
                  textAnchor="middle"
                >
                  {tick.label}
                </text>
              ))}
              {yTicks.map((tick, i) => (
                <text
                  key={`yt-${i}`}
                  x={margin.left - 6}
                  y={tick.y + 3}
                  textAnchor="end"
                >
                  {tick.label}
                </text>
              ))}
            </g>

            {/* Signal Traces */}
            <g clipPath={`url(#${chartId}-plot-area)`}>
              {tracePaths.map((tp) => (
                <path
                  key={tp.id}
                  d={tp.d}
                  fill="none"
                  stroke={tp.color}
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}

              {/* Event Markers (e.g. Switch transitions) */}
              {eventMarkers.map((em, idx) => {
                const emX = scaleX(em.time_s);
                if (emX < margin.left || emX > margin.left + plotWidth) return null;
                return (
                  <g key={`em-${idx}`}>
                    <line
                      x1={emX}
                      x2={emX}
                      y1={margin.top}
                      y2={margin.top + plotHeight}
                      stroke="#fbbf24"
                      strokeWidth="1.5"
                      strokeDasharray="3 2"
                    />
                    <rect
                      x={emX - 22}
                      y={margin.top + 2}
                      width={44}
                      height={14}
                      rx={2}
                      fill="var(--bg-elevated)"
                      stroke="#fbbf24"
                      strokeWidth="0.75"
                    />
                    <text
                      x={emX}
                      y={margin.top + 12}
                      fill="#fbbf24"
                      fontSize="8.5"
                      fontFamily="monospace"
                      textAnchor="middle"
                      fontWeight="bold"
                    >
                      {em.target_state ? em.target_state.toUpperCase() : "EVENT"}
                    </text>
                  </g>
                );
              })}

              {/* Crosshair & Cursor Inspector */}
              {hoverIndex !== null && timePoints[hoverIndex] !== undefined && (
                <g className="crosshair">
                  <line
                    x1={scaleX(timePoints[hoverIndex])}
                    x2={scaleX(timePoints[hoverIndex])}
                    y1={margin.top}
                    y2={margin.top + plotHeight}
                    stroke="var(--accent-primary)"
                    strokeWidth="1"
                    strokeDasharray="2 2"
                  />
                  {visibleTraces.map((trace) => {
                    const val = trace.values[hoverIndex];
                    if (val === undefined || isNaN(val)) return null;
                    return (
                      <circle
                        key={trace.id}
                        cx={scaleX(timePoints[hoverIndex])}
                        cy={scaleY(val)}
                        r="3"
                        fill={trace.color}
                        stroke="var(--bg-surface)"
                        strokeWidth="1.5"
                      />
                    );
                  })}
                </g>
              )}
            </g>
          </svg>
        )}
      </div>

      {/* Crosshair Readout Bar - Fixed at the very bottom */}
      <div className="h-6 px-3 border-t border-[var(--border-subtle)] bg-[var(--bg-inset)]/60 text-[10px] font-mono shrink-0 flex items-center overflow-x-auto whitespace-nowrap">
        {hoverIndex !== null && timePoints[hoverIndex] !== undefined ? (
          <div className="flex items-center gap-3">
            <span className="text-[var(--text-muted)]">
              t = <span className="text-[var(--text-primary)] font-bold">{formatEngineering(timePoints[hoverIndex], "s", 3)}</span>
            </span>
            {visibleTraces.map((trace) => (
              <span key={trace.id} className="flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: trace.color }} />
                <span className="text-[var(--text-muted)]">{trace.label}:</span>
                <span className="text-[var(--text-primary)] font-bold">
                  {formatEngineering(trace.values[hoverIndex] ?? 0, trace.unit, 3)}
                </span>
              </span>
            ))}
          </div>
        ) : (
          <span className="text-[var(--text-muted)] text-[9.5px] tracking-wide">
            Hover over waveform to inspect exact instantaneous values at cursor
          </span>
        )}
      </div>
    </div>
  );
};
