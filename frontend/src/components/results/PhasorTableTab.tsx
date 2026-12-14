import React, { useMemo } from "react";
import type { CircuitDocument } from "../../types/circuit";
import type { MeasurementSnapshot, RawACResult } from "../../types/measurements";
import type { SimulationResponse } from "../../api/types";
import {
  calculateComplexImpedance,
  classifyAcPower,
  formatEngineering,
  formatPhasorPolar,
  formatPhasorRect,
  normalizePhaseDeg,
} from "./unitFormatting";
import { MathFormattedText } from "../../utils/mathTypography";

export interface PhasorTableTabProps {
  snapshot: MeasurementSnapshot | null;
  latestResult: SimulationResponse | null;
  circuit: CircuitDocument;
  isStale?: boolean;
}

export const PhasorTableTab: React.FC<PhasorTableTabProps> = ({
  snapshot,
  latestResult,
  circuit,
  isStale = false,
}) => {
  const componentMap = useMemo(() => {
    const map = new Map<string, (typeof circuit.components)[0]>();
    for (const comp of circuit.components) {
      map.set(comp.id, comp);
    }
    return map;
  }, [circuit.components]);

  if (!snapshot || snapshot.mode !== "ac") {
    return (
      <div
        data-testid="phasors-empty"
        className="flex items-center justify-center p-8 text-center text-xs text-[var(--text-muted)]"
      >
        No AC phasor simulation results available. Run an AC simulation to inspect phasors and complex power.
      </div>
    );
  }

  // Extract AC metadata (frequency, omega)
  const acRaw = latestResult?.result as RawACResult | undefined;
  const frequencyHz = acRaw?.frequency_hz ?? 60;
  const omegaRadS = acRaw?.omega_rad_s ?? 2 * Math.PI * frequencyHz;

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
      data-testid="phasor-table-tab"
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
            Circuit modified — phasor measurements reflect prior simulation run.
          </span>
        </div>
      )}

      {/* AC Frequency Header */}
      <div className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[10.5px]">
        <div className="flex items-center gap-4">
          <span className="text-[var(--text-secondary)]">
            Frequency (<span className="italic font-serif">f</span>):{" "}
            <strong className="text-[var(--text-primary)] font-mono">
              {formatEngineering(frequencyHz, "Hz")}
            </strong>
          </span>
          <span className="text-[var(--text-secondary)]">
            Angular Velocity (<span className="italic font-serif">ω</span>):{" "}
            <strong className="text-[var(--text-primary)] font-mono">
              {formatEngineering(omegaRadS, "rad/s")}
            </strong>
          </span>
        </div>
        <span className="text-[10px] text-[var(--text-muted)]">
          Phasors: Peak Amplitude & RMS (|V| / √2) • <span className="italic font-serif">S</span> = <span className="italic font-serif">P</span> + <span className="italic font-serif">jQ</span> (Passive Sign Convention)
        </span>
      </div>

      <div className="flex flex-col md:flex-row gap-2.5 flex-1 min-h-0">
        {/* Node Phasors Table */}
        <div className="flex-1 flex flex-col min-w-0 border border-[var(--border-subtle)] rounded bg-[var(--bg-elevated)] overflow-hidden">
          <div className="px-3 py-2 bg-[var(--bg-main)] border-b border-[var(--border-subtle)] font-semibold text-[11px] text-[var(--text-secondary)] uppercase tracking-wider flex items-center justify-between">
            <span>Node Phasors</span>
            <span className="text-[10px] text-[var(--text-muted)] font-normal">
              {nodeEntries.length} nodes
            </span>
          </div>
          <div className="overflow-x-auto overflow-y-auto flex-1 font-mono">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)] bg-[var(--bg-elevated)]">
                  <th className="py-1.5 px-3 font-semibold font-sans">Node</th>
                  <th className="py-1.5 px-3 font-semibold">|V<sub>peak</sub>|</th>
                  <th className="py-1.5 px-3 font-semibold">V<sub>RMS</sub></th>
                  <th className="py-1.5 px-3 font-semibold">Polar Form</th>
                  <th className="py-1.5 px-3 font-semibold">Rectangular Form</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] text-[11px]">
                {nodeEntries.map(([nodeId, vMeas]) => {
                  const nodeInfo = nodes[nodeId];
                  const isGround = nodeInfo?.is_ground ?? false;

                  const real = vMeas.kind === "phasor" ? vMeas.value.real : 0;
                  const imag = vMeas.kind === "phasor" ? vMeas.value.imag : 0;
                  const mag = Math.sqrt(real * real + imag * imag);
                  const rms = mag / Math.SQRT2;
                  const phaseDeg = normalizePhaseDeg(
                    (Math.atan2(imag, real) * 180) / Math.PI,
                  );

                  return (
                    <tr key={nodeId} className="hover:bg-[var(--bg-main)]/50 transition-colors">
                      <td className="py-1.5 px-3 font-sans font-medium flex items-center gap-1.5">
                        <span className="text-[var(--text-primary)]">
                          <MathFormattedText text={nodeId} />
                        </span>
                        {isGround && (
                          <span className="px-1.5 py-0.2 rounded text-[9px] font-sans font-semibold bg-emerald-500/20 text-emerald-300">
                            GND
                          </span>
                        )}
                      </td>
                      <td className="py-1.5 px-3 text-[var(--text-primary)]">
                        {formatEngineering(mag, "V")}
                      </td>
                      <td className="py-1.5 px-3 text-[var(--text-secondary)]">
                        {formatEngineering(rms, "V")}
                      </td>
                      <td className="py-1.5 px-3 text-[var(--text-primary)] font-semibold">
                        {formatPhasorPolar(mag, phaseDeg, "V")}
                      </td>
                      <td className="py-1.5 px-3 text-[var(--text-muted)]">
                        {formatPhasorRect(real, imag, "V")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Component Complex Power Table */}
        <div className="flex-[1.4] flex flex-col min-w-0 border border-[var(--border-subtle)] rounded bg-[var(--bg-elevated)] overflow-hidden">
          <div className="px-3 py-2 bg-[var(--bg-main)] border-b border-[var(--border-subtle)] font-semibold text-[11px] text-[var(--text-secondary)] uppercase tracking-wider flex items-center justify-between">
            <span>Component Complex Power & PF</span>
            <span className="text-[10px] text-[var(--text-muted)] font-normal">
              Q &gt; 0 Lagging (Inductive), Q &lt; 0 Leading (Capacitive)
            </span>
          </div>
          <div className="overflow-x-auto overflow-y-auto flex-1 font-mono">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)] bg-[var(--bg-elevated)]">
                  <th className="py-1.5 px-3 font-semibold font-sans">Comp</th>
                  <th className="py-1.5 px-3 font-semibold">P (Real)</th>
                  <th className="py-1.5 px-3 font-semibold">Q (Reactive)</th>
                  <th className="py-1.5 px-3 font-semibold">|S|</th>
                  <th className="py-1.5 px-3 font-semibold">PF_mag</th>
                  <th className="py-1.5 px-3 font-semibold font-sans text-center">Direction</th>
                  <th className="py-1.5 px-3 font-semibold font-sans text-center">Type</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] text-[11px]">
                {componentEntries.map(([compId]) => {
                  const comp = componentMap.get(compId);
                  const sMeas = snapshot.componentPowers[compId];

                  const pVal = sMeas && sMeas.kind === "phasor" ? sMeas.value.real : 0;
                  const qVal = sMeas && sMeas.kind === "phasor" ? sMeas.value.imag : 0;

                  const { sMag, pfMag, direction, reactiveState } = classifyAcPower(
                    pVal,
                    qVal,
                  );

                  return (
                    <tr key={compId} className="hover:bg-[var(--bg-main)]/50 transition-colors">
                      <td className="py-1.5 px-3 font-sans font-medium">
                        <span className="text-[var(--text-primary)] font-semibold">
                          <MathFormattedText text={comp?.designator ?? compId} />
                        </span>
                      </td>
                      <td className="py-1.5 px-3 text-[var(--text-primary)] font-semibold">
                        {formatEngineering(pVal, "W")}
                      </td>
                      <td className="py-1.5 px-3 text-[var(--text-secondary)]">
                        {formatEngineering(qVal, "VAR")}
                      </td>
                      <td className="py-1.5 px-3 text-[var(--text-primary)]">
                        {formatEngineering(sMag, "VA")}
                      </td>
                      <td className="py-1.5 px-3 text-[var(--text-primary)]">
                        {pfMag !== null ? pfMag.toFixed(3) : "—"}
                      </td>
                      <td className="py-1.5 px-3 text-center">
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-sans font-semibold uppercase ${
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
                      <td className="py-1.5 px-3 text-center">
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-sans font-semibold uppercase ${
                            reactiveState === "Lagging"
                              ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                              : reactiveState === "Leading"
                              ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/30"
                              : "bg-zinc-500/10 text-zinc-400"
                          }`}
                        >
                          {reactiveState}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Component Phasors & Complex Impedance Table */}
      <div className="flex flex-col border border-[var(--border-subtle)] rounded bg-[var(--bg-elevated)] overflow-hidden">
        <div className="px-3 py-2 bg-[var(--bg-main)] border-b border-[var(--border-subtle)] font-semibold text-[11px] text-[var(--text-secondary)] uppercase tracking-wider flex items-center justify-between">
          <span>Component Branch Phasors & Complex Impedance (Z = V / I)</span>
          <span className="text-[10px] text-[var(--text-muted)] font-normal">
            Zero current (|I| &lt; 10⁻¹² A) reports Open Circuit (N/A) • V_RMS = |V| / √2
          </span>
        </div>
        <div className="overflow-x-auto overflow-y-auto max-h-56 font-mono">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)] bg-[var(--bg-elevated)]">
                <th className="py-1.5 px-3 font-semibold font-sans">Comp</th>
                <th className="py-1.5 px-3 font-semibold">|V_peak|</th>
                <th className="py-1.5 px-3 font-semibold">V_RMS</th>
                <th className="py-1.5 px-3 font-semibold">V Phasor (Polar)</th>
                <th className="py-1.5 px-3 font-semibold">V Phasor (Rect)</th>
                <th className="py-1.5 px-3 font-semibold">|I_peak|</th>
                <th className="py-1.5 px-3 font-semibold">I_RMS</th>
                <th className="py-1.5 px-3 font-semibold">I Phasor (Polar)</th>
                <th className="py-1.5 px-3 font-semibold">I Phasor (Rect)</th>
                <th className="py-1.5 px-3 font-semibold">Z (Polar)</th>
                <th className="py-1.5 px-3 font-semibold">Z (Rectangular)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-[11px]">
              {componentEntries.map(([compId, vMeas]) => {
                const comp = componentMap.get(compId);
                const iMeas = snapshot.branchCurrents[compId];

                const vr = vMeas && vMeas.kind === "phasor" ? vMeas.value.real : 0;
                const vi = vMeas && vMeas.kind === "phasor" ? vMeas.value.imag : 0;
                const vMag = Math.sqrt(vr * vr + vi * vi);
                const vRms = vMag / Math.SQRT2;
                const vPhase = normalizePhaseDeg(
                  (Math.atan2(vi, vr) * 180) / Math.PI,
                );

                const ir = iMeas && iMeas.kind === "phasor" ? iMeas.value.real : 0;
                const ii = iMeas && iMeas.kind === "phasor" ? iMeas.value.imag : 0;
                const iMag = Math.sqrt(ir * ir + ii * ii);
                const iRms = iMag / Math.SQRT2;
                const iPhase = normalizePhaseDeg(
                  (Math.atan2(ii, ir) * 180) / Math.PI,
                );

                const zResult = calculateComplexImpedance(vr, vi, ir, ii);

                return (
                  <tr key={compId} className="hover:bg-[var(--bg-main)]/50 transition-colors">
                    <td className="py-1.5 px-3 font-sans font-medium text-[var(--text-primary)]">
                      <MathFormattedText text={comp?.designator ?? compId} />
                    </td>
                    <td className="py-1.5 px-3 text-[var(--text-primary)]">
                      {formatEngineering(vMag, "V")}
                    </td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)]">
                      {formatEngineering(vRms, "V")}
                    </td>
                    <td className="py-1.5 px-3 text-[var(--text-primary)] font-semibold">
                      {formatPhasorPolar(vMag, vPhase, "V")}
                    </td>
                    <td className="py-1.5 px-3 text-[var(--text-muted)]">
                      {formatPhasorRect(vr, vi, "V")}
                    </td>
                    <td className="py-1.5 px-3 text-[var(--text-primary)]">
                      {formatEngineering(iMag, "A")}
                    </td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)]">
                      {formatEngineering(iRms, "A")}
                    </td>
                    <td className="py-1.5 px-3 text-[var(--text-primary)] font-semibold">
                      {formatPhasorPolar(iMag, iPhase, "A")}
                    </td>
                    <td className="py-1.5 px-3 text-[var(--text-muted)]">
                      {formatPhasorRect(ir, ii, "A")}
                    </td>
                    <td className="py-1.5 px-3 text-[var(--text-primary)] font-semibold">
                      {zResult.polarFormatted}
                    </td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)]">
                      {zResult.rectangularFormatted}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
