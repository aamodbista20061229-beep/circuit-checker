import React, { useMemo } from "react";
import type { CircuitDocument } from "../../types/circuit";
import type { MeasurementSnapshot } from "../../types/measurements";
import { classifyDcPowerDirection, formatEngineering } from "./unitFormatting";
import { MathFormattedText } from "../../utils/mathTypography";

export interface ResultsTableTabProps {
  snapshot: MeasurementSnapshot | null;
  circuit: CircuitDocument;
  isStale?: boolean;
}

export const ResultsTableTab: React.FC<ResultsTableTabProps> = ({
  snapshot,
  circuit,
  isStale = false,
}) => {
  // Map component IDs to component instance for quick lookup
  const componentMap = useMemo(() => {
    const map = new Map<string, (typeof circuit.components)[0]>();
    for (const comp of circuit.components) {
      map.set(comp.id, comp);
    }
    return map;
  }, [circuit.components]);

  // Compute circuit-wide P_scale for dual-threshold power direction
  const pScale = useMemo(() => {
    if (!snapshot) return 0;
    let maxAbsP = 0;
    for (const val of Object.values(snapshot.componentPowers)) {
      if (val.kind === "scalar") {
        const absVal = Math.abs(val.value);
        if (absVal > maxAbsP) maxAbsP = absVal;
      }
    }
    return maxAbsP;
  }, [snapshot]);

  if (!snapshot) {
    return (
      <div
        data-testid="results-table-empty"
        className="flex items-center justify-center p-8 text-center text-xs text-[var(--text-muted)]"
      >
        No simulation results available. Run simulation to view operating point measurements.
      </div>
    );
  }

  const nodes = snapshot.connectivity.nodes;
  const nodeEntries = Object.entries(snapshot.nodeVoltages).sort(([a], [b]) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );

  const componentEntries = Object.entries(snapshot.componentVoltages).sort(
    ([a], [b]) => {
      const compA = componentMap.get(a)?.designator ?? a;
      const compB = componentMap.get(b)?.designator ?? b;
      return compA.localeCompare(compB, undefined, { numeric: true });
    },
  );

  return (
    <div
      data-testid="results-table-tab"
      className="flex flex-col gap-2.5 p-2.5 h-full overflow-y-auto text-xs"
    >
      {/* Stale Result Warning Banner */}
      {isStale && (
        <div
          data-testid="stale-result-banner"
          role="status"
          className="flex items-center gap-2 px-3 py-1.5 rounded border bg-amber-500/10 border-amber-500/30 text-amber-300 shrink-0"
        >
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
          <span className="font-medium text-[11px]">
            Circuit modified — table displays measurements from prior simulation.
          </span>
        </div>
      )}

      <div className="flex flex-col md:flex-row gap-2.5 flex-1 min-h-0">
        {/* Node Voltages Table */}
      <div className="flex-1 flex flex-col min-w-0 border border-[var(--border-subtle)] rounded bg-[var(--bg-elevated)] overflow-hidden">
        <div className="px-3 py-2 bg-[var(--bg-main)] border-b border-[var(--border-subtle)] font-semibold text-[11px] text-[var(--text-secondary)] uppercase tracking-wider flex items-center justify-between">
          <span>Node Voltages</span>
          <span className="text-[10px] text-[var(--text-muted)] font-normal">
            {nodeEntries.length} nodes
          </span>
        </div>
        <div className="overflow-x-auto overflow-y-auto flex-1">
          <table className="w-full text-left border-collapse font-mono">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)] bg-[var(--bg-elevated)]">
                <th className="py-1.5 px-3 font-semibold">Node</th>
                <th className="py-1.5 px-3 font-semibold">Voltage (V)</th>
                <th className="py-1.5 px-3 font-semibold">Connected Terminals</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-[11px]">
              {nodeEntries.map(([nodeId, vMeas]) => {
                const nodeInfo = nodes[nodeId];
                const isGround = nodeInfo?.is_ground ?? false;
                const vVal = vMeas.kind === "scalar" ? vMeas.value : 0;

                const connectedLabels =
                  nodeInfo?.terminals.map((t) => {
                    const comp = componentMap.get(t.component_id);
                    return `${comp?.designator ?? t.component_id}:${t.terminal_id}`;
                  }) ?? [];

                return (
                  <tr key={nodeId} className="hover:bg-[var(--bg-main)]/50 transition-colors">
                    <td className="py-1.5 px-3 font-medium flex items-center gap-1.5">
                      <span className="text-[var(--text-primary)]">{nodeId}</span>
                      {isGround && (
                        <span className="px-1.5 py-0.2 rounded text-[9px] font-sans font-semibold bg-emerald-500/20 text-emerald-300">
                          GND (0 V)
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 px-3 text-[var(--text-primary)] font-semibold">
                      {formatEngineering(vVal, "V")}
                    </td>
                    <td className="py-1.5 px-3 text-[var(--text-muted)] text-[10px] truncate max-w-xs font-sans">
                      {connectedLabels.length > 0
                        ? connectedLabels.join(", ")
                        : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Component Measurements Table */}
      <div className="flex-[1.4] flex flex-col min-w-0 border border-[var(--border-subtle)] rounded bg-[var(--bg-elevated)] overflow-hidden">
        <div className="px-3 py-2 bg-[var(--bg-main)] border-b border-[var(--border-subtle)] font-semibold text-[11px] text-[var(--text-secondary)] uppercase tracking-wider flex items-center justify-between">
          <span>Component Operating Points</span>
          <span className="text-[10px] text-[var(--text-muted)] font-normal">
            Dual-threshold power: eps = {formatEngineering(Math.max(1e-15, 1e-6 * pScale), "W")}
          </span>
        </div>
        <div className="overflow-x-auto overflow-y-auto flex-1">
          <table className="w-full text-left border-collapse font-mono">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)] bg-[var(--bg-elevated)]">
                <th className="py-1.5 px-3 font-semibold font-sans">Comp</th>
                <th className="py-1.5 px-3 font-semibold">Voltage Drop (V)</th>
                <th className="py-1.5 px-3 font-semibold">Current (I)</th>
                <th className="py-1.5 px-3 font-semibold">Power (P)</th>
                <th className="py-1.5 px-3 font-semibold font-sans text-center">Direction</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-[11px]">
              {componentEntries.map(([compId, vMeas]) => {
                const comp = componentMap.get(compId);
                const iMeas = snapshot.branchCurrents[compId];
                const pMeas = snapshot.componentPowers[compId];

                const vVal = vMeas.kind === "scalar" ? vMeas.value : 0;
                const iVal = iMeas && iMeas.kind === "scalar" ? iMeas.value : 0;
                const pVal = pMeas && pMeas.kind === "scalar" ? pMeas.value : 0;

                const direction = classifyDcPowerDirection(pVal, pScale);

                return (
                  <tr key={compId} className="hover:bg-[var(--bg-main)]/50 transition-colors">
                    <td className="py-1.5 px-3 font-sans font-medium">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[var(--text-primary)] font-semibold">
                          <MathFormattedText text={comp?.designator ?? compId} />
                        </span>
                        <span className="text-[10px] text-[var(--text-muted)]">
                          ({comp?.type ?? "comp"})
                        </span>
                      </div>
                    </td>
                    <td className="py-1.5 px-3 text-[var(--text-primary)]">
                      {formatEngineering(vVal, "V")}
                    </td>
                    <td className="py-1.5 px-3 text-[var(--text-primary)]">
                      {formatEngineering(iVal, "A")}
                    </td>
                    <td className="py-1.5 px-3 text-[var(--text-primary)] font-semibold">
                      {formatEngineering(pVal, "W")}
                    </td>
                    <td className="py-1.5 px-3 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[10px] font-sans font-semibold uppercase tracking-wider ${
                          direction === "Absorbing"
                            ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                            : direction === "Supplying"
                            ? "bg-indigo-500/20 text-indigo-300 border border-indigo-500/30"
                            : "bg-zinc-500/10 text-zinc-400 border border-zinc-500/20"
                        }`}
                      >
                        {direction}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* DC Power Direction Policy & Presentation Tolerance Callout */}
        <div
          data-testid="dc-power-policy-callout"
          className="p-3 bg-[var(--bg-main)]/60 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] flex flex-col gap-1.5"
        >
          <div className="flex items-center justify-between font-medium text-[var(--text-primary)]">
            <span className="flex items-center gap-1.5">
              <svg
                className="w-3.5 h-3.5 text-sky-400 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="16" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12.01" y2="8" />
              </svg>
              <span>DC Power Direction Policy & Presentation Tolerance</span>
            </span>
            <span className="font-mono text-[10px] text-[var(--text-muted)]">
              εP = max(10⁻¹⁵ W, 10⁻⁶ × P_scale) ={" "}
              {formatEngineering(Math.max(1e-15, 1e-6 * pScale), "W")} (P_scale:{" "}
              {formatEngineering(pScale, "W")})
            </span>
          </div>
          <p className="text-[10px] text-[var(--text-muted)] leading-relaxed">
            <strong>Presentation Tolerance:</strong> The &quot;Neutral&quot; classification
            indicates that component active power satisfies |P| ≤ εP within the numerical
            presentation tolerance. It does not denote that power is physically or
            mathematically zero.
          </p>
          <p className="text-[10px] text-[var(--text-muted)] leading-relaxed">
            <strong>Mixed-Power Limitation:</strong> Because P_scale is the maximum absolute
            component power across the entire circuit, a physically meaningful low-power
            component can fall below εP when another component has much higher power. For
            example, in a circuit with a 100 kW power stage (P_scale = 100 kW gives εP =
            0.1 W), a functioning 50 mW component will be classified as Neutral.
          </p>
          <p className="text-[10px] text-[var(--text-muted)] leading-relaxed italic">
            The numerical backend power value displayed in the table remains authoritative
            and unmodified, subject to the solver&apos;s numerical precision.
          </p>
        </div>
      </div>
      </div>
    </div>
  );
};
