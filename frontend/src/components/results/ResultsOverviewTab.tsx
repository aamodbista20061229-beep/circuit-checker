import React from "react";
import type { SimulationStatus } from "../../hooks/useSimulation";
import type { MeasurementSnapshot } from "../../types/measurements";
import type { BackendAnalysisMode, CircuitDocument } from "../../types/circuit";
import { formatEngineering } from "./unitFormatting";

export interface ResultsOverviewTabProps {
  status: SimulationStatus;
  mode: BackendAnalysisMode;
  snapshot: MeasurementSnapshot | null;
  circuit: CircuitDocument;
  isStale: boolean;
  executionDurationMs: number | null;
  lastRunTimestamp: number | null;
  canSimulate: boolean;
  isSimulating: boolean;
  configuredEngine?: string;
  verification?: Record<string, unknown> | null;
  onRerun: () => void;
}

export const ResultsOverviewTab: React.FC<ResultsOverviewTabProps> = ({
  status,
  mode,
  snapshot,
  circuit,
  isStale,
  executionDurationMs,
  lastRunTimestamp,
  canSimulate,
  isSimulating,
  configuredEngine = "mna",
  verification = null,
  onRerun,
}) => {
  const componentCount = circuit.components.length;
  const nodeCount = snapshot
    ? Object.keys(snapshot.connectivity.nodes).length
    : 0;

  // Derive quick summary stats from snapshot (DC, AC, or Transient)
  let totalAbsorbedPower = 0;
  let maxNodeVoltage = 0;

  if (snapshot) {
    if (snapshot.mode === "dc") {
      for (const val of Object.values(snapshot.componentPowers)) {
        if (val.kind === "scalar" && val.value > 0) {
          totalAbsorbedPower += val.value;
        }
      }
      for (const val of Object.values(snapshot.nodeVoltages)) {
        if (val.kind === "scalar") {
          const absV = Math.abs(val.value);
          if (absV > maxNodeVoltage) maxNodeVoltage = absV;
        }
      }
    } else if (snapshot.mode === "ac") {
      for (const val of Object.values(snapshot.componentPowers)) {
        if (val.kind === "phasor" && val.value.real > 0) {
          totalAbsorbedPower += val.value.real;
        }
      }
      for (const val of Object.values(snapshot.nodeVoltages)) {
        if (val.kind === "phasor") {
          const mag = Math.sqrt(
            val.value.real * val.value.real + val.value.imag * val.value.imag,
          );
          if (mag > maxNodeVoltage) maxNodeVoltage = mag;
        }
      }
    } else if (snapshot.mode === "transient") {
      // In Transient mode:
      // 1. Max |V| is the maximum node voltage magnitude across all nodes and all time points.
      // 2. Total absorbed power is the peak instantaneous absorbed power: max_t sum_{comp, p_comp(t)>0} p_comp(t).
      const compIds = Object.keys(snapshot.componentVoltages);
      const firstNodeMeas = Object.values(snapshot.nodeVoltages)[0];
      const numPoints = (firstNodeMeas && firstNodeMeas.kind === "waveform") ? firstNodeMeas.values.length : 0;

      if (numPoints > 0) {
        const pAbsPerSample = new Float64Array(numPoints);
        for (const cid of compIds) {
          const vMeas = snapshot.componentVoltages[cid];
          const iMeas = snapshot.branchCurrents[cid];
          if (vMeas?.kind === "waveform" && iMeas?.kind === "waveform") {
            const vArr = vMeas.values;
            const iArr = iMeas.values;
            const len = Math.min(numPoints, vArr.length, iArr.length);
            for (let k = 0; k < len; k++) {
              const p = vArr[k] * iArr[k];
              if (p > 0 && isFinite(p)) {
                pAbsPerSample[k] += p;
              }
            }
          }
        }
        for (let k = 0; k < numPoints; k++) {
          if (pAbsPerSample[k] > totalAbsorbedPower) {
            totalAbsorbedPower = pAbsPerSample[k];
          }
        }
      }

      for (const val of Object.values(snapshot.nodeVoltages)) {
        if (val.kind === "waveform") {
          for (const sample of val.values) {
            if (isFinite(sample)) {
              const absV = Math.abs(sample);
              if (absV > maxNodeVoltage) maxNodeVoltage = absV;
            }
          }
        }
      }
    }
  }

  const formattedTime = lastRunTimestamp
    ? new Date(lastRunTimestamp).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "—";

  return (
    <div
      data-testid="results-overview-tab"
      className="flex flex-col gap-2 p-2.5 h-full overflow-y-auto text-xs"
    >
      {/* Stale Result Warning Banner */}
      {isStale && (
        <div
          data-testid="stale-result-banner"
          role="status"
          className="flex items-center justify-between px-3 py-2 rounded border bg-amber-500/10 border-amber-500/30 text-amber-300"
        >
          <div className="flex items-center gap-2">
            <svg
              className="w-4 h-4 shrink-0 text-amber-400"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
            <span className="font-medium">
              Circuit modified — results may be out of date.
            </span>
          </div>
          <button
            type="button"
            onClick={onRerun}
            disabled={!canSimulate || isSimulating}
            className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Re-run Simulation
          </button>
        </div>
      )}

      {/* Grid of Key Info Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {/* Status & Engine Card */}
        <div className="p-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex flex-col gap-0.5">
          <span className="text-[9.5px] uppercase tracking-wider text-[var(--text-muted)]">
            Solver & Verification
          </span>
          <span className="font-semibold text-xs text-[var(--text-primary)]">
            MNA (numerical)
          </span>
          <span className="text-[10.5px] text-[var(--text-secondary)]">
            ngspice:{" "}
            <strong className="font-medium text-[var(--text-primary)]">
              {verification
                ? verification.status === "verified"
                  ? "Verified"
                  : verification.status === "verified_with_differences"
                  ? "Verified with differences"
                  : verification.status === "mismatch_detected"
                  ? "Mismatch detected"
                  : verification.status === "simulation_failed"
                  ? "Failed"
                  : verification.status === "verification_unavailable"
                  ? "Unavailable"
                  : String(verification.status ?? "Reported")
                : configuredEngine === "ngspice"
                ? "Requested (no report)"
                : "Not requested"}
            </strong>
          </span>
          <span className="text-[9.5px] text-[var(--text-muted)] font-mono">
            Mode: {mode.toUpperCase()}
            {configuredEngine && ` • Req: ${configuredEngine.toUpperCase()}`}
          </span>
        </div>

        {/* Execution Timing Card */}
        <div className="p-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex flex-col gap-0.5">
          <span className="text-[9.5px] uppercase tracking-wider text-[var(--text-muted)]">
            Execution Time
          </span>
          <span className="font-semibold text-xs text-[var(--text-primary)]">
            {executionDurationMs !== null
              ? `${executionDurationMs.toFixed(1)} ms`
              : "—"}
          </span>
          <span className="text-[10.5px] text-[var(--text-secondary)]">
            Last run: {formattedTime}
          </span>
        </div>

        {/* Circuit Topology Card */}
        <div className="p-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex flex-col gap-0.5">
          <span className="text-[9.5px] uppercase tracking-wider text-[var(--text-muted)]">
            Circuit Topology
          </span>
          <span className="font-semibold text-xs text-[var(--text-primary)]">
            {componentCount} components
          </span>
          <span className="text-[10.5px] text-[var(--text-secondary)]">
            {nodeCount > 0 ? `${nodeCount} electrical nodes` : "Unsolved nodes"}
          </span>
        </div>

        {/* Electrical Summary Card */}
        <div className="p-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex flex-col gap-0.5">
          <span className="text-[9.5px] uppercase tracking-wider text-[var(--text-muted)]">
            Circuit Scale
          </span>
          <span className="font-semibold text-xs text-[var(--text-primary)]">
            {maxNodeVoltage > 0 ? `Max |V|: ${formatEngineering(maxNodeVoltage, "V")}` : "0.000 V"}
          </span>
          <span className="text-[10.5px] text-[var(--text-secondary)]">
            {mode === "transient" ? "Peak P_abs: " : "Total P_abs: "}
            {formatEngineering(totalAbsorbedPower, "W")}
          </span>
        </div>
      </div>

      {/* State details & run note */}
      <div className="px-2.5 py-1 rounded bg-[var(--bg-main)] border border-[var(--border-subtle)] text-[10.5px] text-[var(--text-secondary)] flex items-center justify-between">
        <span>
          Status:{" "}
          <strong
            className={`capitalize ${
              status === "success"
                ? "text-emerald-400"
                : status === "error"
                ? "text-rose-400"
                : "text-[var(--text-primary)]"
            }`}
          >
            {status}
          </strong>
        </span>
        <span className="text-[var(--text-muted)]">
          {snapshot ? `Run ID: ${snapshot.runId}` : "No simulation snapshot"}
        </span>
      </div>
    </div>
  );
};
