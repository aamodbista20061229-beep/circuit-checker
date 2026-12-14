import React, { useMemo } from "react";
import type { SignalDefinition } from "../../utils/waveformSignalEngine";
import { calculateSignalMetrics } from "../../utils/waveformSignalEngine";
import { formatEngineering } from "../results/unitFormatting";
import { MathFormattedSignal } from "../../utils/mathTypography";

export interface MeasurementsTableProps {
  signals: SignalDefinition[];
  timePoints: readonly number[];
  cursorA: number | null;
  cursorB: number | null;
  eventTimes?: readonly number[];
  className?: string;
}

export const MeasurementsTable: React.FC<MeasurementsTableProps> = ({
  signals,
  timePoints,
  cursorA,
  cursorB,
  eventTimes = [],
  className = "",
}) => {
  // Precompute metrics for visible signals
  const metricsBySignal = useMemo(() => {
    const map = new Map<string, ReturnType<typeof calculateSignalMetrics>>();
    for (const sig of signals) {
      map.set(sig.id, calculateSignalMetrics(timePoints, sig.rawValues));
    }
    return map;
  }, [signals, timePoints]);

  // Cursor interpolation helper
  const interpolateAtTime = (sig: SignalDefinition, tTarget: number | null) => {
    if (tTarget === null || timePoints.length === 0) return null;
    if (tTarget <= timePoints[0]) return sig.rawValues[0];
    if (tTarget >= timePoints[timePoints.length - 1])
      return sig.rawValues[sig.rawValues.length - 1];

    for (let i = 0; i < timePoints.length - 1; i++) {
      const t0 = timePoints[i];
      const t1 = timePoints[i + 1];
      if (tTarget >= t0 && tTarget <= t1) {
        const v0 = sig.rawValues[i];
        const v1 = sig.rawValues[i + 1];
        if (!isFinite(v0) || !isFinite(v1)) return null;
        const frac = (tTarget - t0) / (t1 - t0);
        return v0 + frac * (v1 - v0);
      }
    }
    return null;
  };

  const deltaT = cursorA !== null && cursorB !== null ? cursorB - cursorA : null;
  const absDeltaT = deltaT !== null ? Math.abs(deltaT) : null;

  const hasDiscontinuityBetweenCursors = useMemo(() => {
    if (cursorA === null || cursorB === null || !eventTimes || eventTimes.length === 0) {
      return false;
    }
    const tMin = Math.min(cursorA, cursorB);
    const tMax = Math.max(cursorA, cursorB);
    return eventTimes.some((t) => t > tMin && t < tMax);
  }, [cursorA, cursorB, eventTimes]);

  return (
    <div
      className={`flex flex-col border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] select-none text-[11px] ${className}`}
      data-testid="measurements-table"
    >
      {/* Cursors Summary Bar */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-[var(--bg-inset)] border-b border-[var(--border-subtle)] text-[10.5px]">
        <div className="flex items-center gap-4">
          <span className="font-semibold text-[var(--text-muted)] uppercase tracking-wider text-[9.5px]">
            Readout Cursors
          </span>
          <div className="flex items-center gap-1.5 font-mono">
            <span className="text-sky-400 font-bold">Cursor A:</span>
            <span>{cursorA !== null ? formatEngineering(cursorA, "s") : "Off"}</span>
          </div>
          <div className="flex items-center gap-1.5 font-mono">
            <span className="text-amber-400 font-bold">Cursor B:</span>
            <span>{cursorB !== null ? formatEngineering(cursorB, "s") : "Off"}</span>
          </div>
          {absDeltaT !== null && (
            <div className="flex items-center gap-1.5 font-mono text-[var(--accent-primary)] font-bold">
              <span>Δt:</span>
              <span>{formatEngineering(absDeltaT, "s")}</span>
              <span className="text-[var(--text-muted)] font-normal">
                (1/|Δt| = {absDeltaT > 0 ? formatEngineering(1 / absDeltaT, "Hz") : "N/A"})
              </span>
            </div>
          )}
          {hasDiscontinuityBetweenCursors && (
            <span
              className="px-1.5 py-0.5 rounded text-[9.5px] font-medium bg-amber-500/20 text-amber-400 border border-amber-500/30"
              title="A switching transition occurs between Cursor A and Cursor B. Finite slope cannot be evaluated across switching events."
            >
              ⚠ Discontinuity Between Cursors
            </span>
          )}
        </div>

        {/* Data Provenance Badge */}
        <div className="flex items-center gap-2">
          <span
            className="px-2 py-0.5 rounded text-[9.5px] font-medium bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-muted)]"
            title="All measurements are computed on immutable, full-resolution raw simulation samples."
          >
            Data: Raw Simulation (Exact)
          </span>
        </div>
      </div>

      {/* Metrics Data Grid */}
      <div className="overflow-x-auto max-h-36 overflow-y-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[var(--border-subtle)] text-[9.5px] font-semibold text-[var(--text-muted)] uppercase tracking-wider bg-[var(--bg-surface)]">
              <th className="px-2.5 py-1">Signal</th>
              <th className="px-2 py-1 text-right">Min</th>
              <th className="px-2 py-1 text-right">Max</th>
              <th className="px-2 py-1 text-right">Pk-to-Pk</th>
              <th className="px-2 py-1 text-right">RMS</th>
              <th className="px-2 py-1 text-right">Mean</th>
              <th className="px-2 py-1 text-right">Freq (f)</th>
              <th className="px-2 py-1 text-right">Period (T)</th>
              <th className="px-2 py-1 text-right">Rise (10-90%)</th>
              <th className="px-2 py-1 text-right">Fall (90-10%)</th>
              <th className="px-2 py-1 text-right">Settling (2%)</th>
              <th className="px-2 py-1 text-right">Overshoot</th>
              {cursorA !== null && <th className="px-2 py-1 text-right text-sky-400">Val @ A</th>}
              {cursorB !== null && <th className="px-2 py-1 text-right text-amber-400">Val @ B</th>}
              {deltaT !== null && <th className="px-2 py-1 text-right text-[var(--accent-primary)]">ΔVal (B−A)</th>}
              {deltaT !== null && absDeltaT !== null && absDeltaT > 0 && (
                <th className="px-2 py-1 text-right text-[var(--accent-primary)]">Slope (Δ/Δt)</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]/40 font-mono text-[10px]">
            {signals.length === 0 ? (
              <tr>
                <td colSpan={15} className="px-3 py-2 text-center text-[var(--text-muted)] font-sans">
                  No active signals to measure.
                </td>
              </tr>
            ) : (
              signals.map((sig) => {
                const m = metricsBySignal.get(sig.id);
                const valA = interpolateAtTime(sig, cursorA);
                const valB = interpolateAtTime(sig, cursorB);
                const dVal = valA !== null && valB !== null ? valB - valA : null;

                return (
                  <tr key={sig.id} className="hover:bg-[var(--bg-elevated)]/50">
                    <td className="px-2.5 py-1 font-sans font-medium text-[var(--text-primary)]">
                      <MathFormattedSignal
                        label={sig.label}
                        sourceName={sig.sourceName}
                        kind={sig.kind}
                        symbol={sig.symbol}
                      />
                    </td>
                    <td className="px-2 py-1 text-right">{m ? formatEngineering(m.min, sig.unit) : "-"}</td>
                    <td className="px-2 py-1 text-right">{m ? formatEngineering(m.max, sig.unit) : "-"}</td>
                    <td className="px-2 py-1 text-right">{m ? formatEngineering(m.pkToPk, sig.unit) : "-"}</td>
                    <td className="px-2 py-1 text-right">{m ? formatEngineering(m.rms, sig.unit) : "-"}</td>
                    <td className="px-2 py-1 text-right">{m ? formatEngineering(m.mean, sig.unit) : "-"}</td>
                    <td className="px-2 py-1 text-right">
                      {m?.estimatedFrequencyHz ? formatEngineering(m.estimatedFrequencyHz, "Hz") : "—"}
                    </td>
                    <td className="px-2 py-1 text-right">
                      {m?.estimatedPeriod_s ? formatEngineering(m.estimatedPeriod_s, "s") : "—"}
                    </td>
                    <td className="px-2 py-1 text-right" title={m?.isStepResponse ? undefined : "Not a step response"}>
                      {m?.riseTime ? formatEngineering(m.riseTime, "s") : "—"}
                    </td>
                    <td className="px-2 py-1 text-right" title={m?.isStepResponse ? undefined : "Not a step response"}>
                      {m?.fallTime ? formatEngineering(m.fallTime, "s") : "—"}
                    </td>
                    <td className="px-2 py-1 text-right" title={m?.isStepResponse ? undefined : "Not a step response"}>
                      {m?.settlingTime ? formatEngineering(m.settlingTime, "s") : "—"}
                    </td>
                    <td className="px-2 py-1 text-right" title={m?.isStepResponse ? undefined : "Not a step response"}>
                      {m?.overshootPercent !== null && m?.overshootPercent !== undefined ? `${m.overshootPercent.toFixed(1)}%` : "—"}
                    </td>
                    {cursorA !== null && (
                      <td className="px-2 py-1 text-right text-sky-400">
                        {valA !== null ? formatEngineering(valA, sig.unit) : "-"}
                      </td>
                    )}
                    {cursorB !== null && (
                      <td className="px-2 py-1 text-right text-amber-400">
                        {valB !== null ? formatEngineering(valB, sig.unit) : "-"}
                      </td>
                    )}
                    {deltaT !== null && (
                      <td className="px-2 py-1 text-right text-[var(--accent-primary)] font-bold">
                        {dVal !== null ? formatEngineering(dVal, sig.unit) : "-"}
                      </td>
                    )}
                    {deltaT !== null && absDeltaT !== null && absDeltaT > 0 && (
                      <td className="px-2 py-1 text-right text-[var(--accent-primary)] font-mono">
                        {hasDiscontinuityBetweenCursors ? (
                          <span className="text-amber-400 font-sans text-[9px]" title="Discontinuous transition between cursors">
                            Discont. (N/A)
                          </span>
                        ) : dVal !== null ? (
                          `${formatEngineering(dVal / deltaT, sig.unit)}/s`
                        ) : (
                          "-"
                        )}
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
