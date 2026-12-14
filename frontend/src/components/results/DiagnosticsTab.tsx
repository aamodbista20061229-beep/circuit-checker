import React from "react";
import type { ValidationDiagnosticItem } from "../../api/types";
import type { SimulationApiError } from "../../api/errors";
import { formatEngineering } from "./unitFormatting";

export interface DiagnosticsTabProps {
  diagnostics?: ValidationDiagnosticItem[];
  error?: SimulationApiError | null;
  verification?: Record<string, unknown> | null;
  onSelectComponent?: (id: string) => void;
}

export const DiagnosticsTab: React.FC<DiagnosticsTabProps> = ({
  diagnostics = [],
  error,
  verification,
  onSelectComponent,
}) => {
  // Parse verification payload if available
  const verData = verification as
    | {
        status?: string;
        mode?: string;
        discrepancy_count?: number;
        max_absolute_error?: number;
        max_relative_error?: number;
        comparisons?: Array<{
          target: string;
          mna_value: number | { real: number; imag: number };
          spice_value: number | { real: number; imag: number };
          absolute_error: number;
          relative_error: number;
          passed: boolean;
        }>;
      }
    | undefined;

  const hasErrors = error !== null && error !== undefined;
  const hasDiagnostics = diagnostics && diagnostics.length > 0;
  const hasVerification = verData !== undefined && verData !== null;

  return (
    <div
      data-testid="diagnostics-tab"
      className="flex flex-col gap-4 p-4 h-full overflow-y-auto text-xs"
    >
      {/* Simulation or Validation Error Banner if present */}
      {hasErrors && (
        <div
          data-testid="diagnostics-error-banner"
          role="alert"
          className="p-3.5 rounded border border-rose-500/30 bg-rose-500/10 text-rose-200 flex flex-col gap-2"
        >
          <div className="flex items-center gap-2 text-rose-400 font-semibold text-[13px]">
            <svg
              className="w-4 h-4 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            <span>
              {error.code ? `[${error.code}] ` : ""}
              {error.message}
            </span>
          </div>

          {error.suggestion && (
            <div className="text-[11px] text-rose-300/90 pl-6">
              💡 <strong>Suggestion:</strong> {error.suggestion}
            </div>
          )}

          {error.details && error.details.length > 0 && (
            <div className="pl-6 pt-1 text-[11px] text-rose-300/80">
              <span className="font-semibold">Context details:</span>
              <ul className="list-disc list-inside mt-0.5 space-y-0.5">
                {error.details.map((d, i) => (
                  <li key={i}>
                    {d.field ? <strong className="font-mono">{d.field}: </strong> : null}
                    {d.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Pre-Flight Validation Diagnostics List */}
      <div className="border border-[var(--border-subtle)] rounded bg-[var(--bg-elevated)] overflow-hidden">
        <div className="px-3 py-2 bg-[var(--bg-main)] border-b border-[var(--border-subtle)] font-semibold text-[11px] text-[var(--text-secondary)] uppercase tracking-wider flex items-center justify-between">
          <span>Pre-Flight Topology Checks</span>
          <span className="text-[10px] text-[var(--text-muted)] font-normal">
            {hasDiagnostics ? `${diagnostics.length} item(s)` : "Topology valid"}
          </span>
        </div>

        {hasDiagnostics ? (
          <div className="divide-y divide-[var(--border-subtle)]">
            {diagnostics.map((diag, idx) => (
              <div
                key={idx}
                className="px-3 py-2 flex items-start gap-2.5 text-[11px]"
              >
                <span
                  className={`px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider shrink-0 mt-0.5 ${
                    diag.severity === "error"
                      ? "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                      : diag.severity === "warning"
                      ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                      : "bg-blue-500/20 text-blue-300 border border-blue-500/30"
                  }`}
                >
                  {diag.severity}
                </span>
                <div className="flex-1">
                  <div className="font-medium text-[var(--text-primary)]">
                    {diag.message}
                  </div>
                  {((diag.component_ids?.length ?? 0) > 0 || (diag.node_ids?.length ?? 0) > 0) && (
                    <div className="text-[10px] text-[var(--text-muted)] font-mono mt-1 flex flex-wrap items-center gap-1.5">
                      {(diag.component_ids || []).map((cid) => (
                        <button
                          key={cid}
                          type="button"
                          onClick={() => onSelectComponent?.(cid)}
                          aria-label={`Focus component ${cid}`}
                          className="px-1.5 py-0.5 rounded bg-[var(--bg-inset)] hover:bg-[var(--accent-muted)]/40 text-[var(--text-secondary)] hover:text-[var(--accent-primary)] border border-[var(--border-subtle)] hover:border-[var(--accent-primary)]/50 transition-colors flex items-center gap-1 cursor-pointer font-medium"
                          title={`Click to select component '${cid}' in schematic`}
                        >
                          <svg className="w-2.5 h-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                            <circle cx="12" cy="12" r="10" />
                            <polyline points="12 8 8 12 12 16" />
                            <line x1="16" y1="12" x2="8" y2="12" />
                          </svg>
                          <span>{cid}</span>
                        </button>
                      ))}
                      {(diag.node_ids?.length ?? 0) > 0 && (
                        <span className="text-[10px] text-[var(--text-muted)]">
                          {(diag.component_ids?.length ?? 0) > 0 && "• "}
                          Nodes: {diag.node_ids?.join(", ")}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-4 text-center text-[var(--text-muted)] flex items-center justify-center gap-2">
            <svg
              className="w-4 h-4 text-emerald-400"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <polyline points="20 6 9 17 4 12" />
            </svg>
            <span>Pre-flight topological validation passed with 0 errors or warnings.</span>
          </div>
        )}
      </div>

      {/* ngspice Verification Cross-Check Section */}
      {hasVerification && verData && (
        <div
          data-testid="diagnostics-verification-section"
          className="border border-[var(--border-subtle)] rounded bg-[var(--bg-elevated)] overflow-hidden"
        >
          <div className="px-3 py-2 bg-[var(--bg-main)] border-b border-[var(--border-subtle)] font-semibold text-[11px] text-[var(--text-secondary)] uppercase tracking-wider flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span>ngspice Cross-Verification</span>
              <span
                className={`px-1.5 py-0.2 rounded text-[9px] font-semibold uppercase ${
                  verData.status === "passed"
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                    : "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                }`}
              >
                {verData.status ?? "unknown"}
              </span>
            </div>
            <span className="text-[10px] text-[var(--text-muted)] font-normal font-mono">
              Max Rel Err:{" "}
              {verData.max_relative_error !== undefined
                ? `${(verData.max_relative_error * 100).toFixed(4)}%`
                : "—"}
            </span>
          </div>

          {verData.comparisons && verData.comparisons.length > 0 ? (
            <div className="overflow-x-auto font-mono text-[11px]">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)] bg-[var(--bg-elevated)]">
                    <th className="py-1.5 px-3 font-semibold font-sans">Target</th>
                    <th className="py-1.5 px-3 font-semibold">MNA Solver</th>
                    <th className="py-1.5 px-3 font-semibold">ngspice Reference</th>
                    <th className="py-1.5 px-3 font-semibold">Abs Error</th>
                    <th className="py-1.5 px-3 font-semibold">Rel Error</th>
                    <th className="py-1.5 px-3 font-semibold font-sans text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {verData.comparisons.map((c, i) => {
                    const formatVal = (v: number | { real: number; imag: number }) => {
                      if (typeof v === "number") return formatEngineering(v, "");
                      return `${formatEngineering(v.real, "")} + j${formatEngineering(v.imag, "")}`;
                    };

                    return (
                      <tr key={i} className="hover:bg-[var(--bg-main)]/50">
                        <td className="py-1.5 px-3 font-medium text-[var(--text-primary)]">
                          {c.target}
                        </td>
                        <td className="py-1.5 px-3 text-[var(--text-primary)]">
                          {formatVal(c.mna_value)}
                        </td>
                        <td className="py-1.5 px-3 text-[var(--text-secondary)]">
                          {formatVal(c.spice_value)}
                        </td>
                        <td className="py-1.5 px-3 text-[var(--text-muted)]">
                          {formatEngineering(c.absolute_error, "")}
                        </td>
                        <td className="py-1.5 px-3 text-[var(--text-muted)]">
                          {(c.relative_error * 100).toFixed(3)}%
                        </td>
                        <td className="py-1.5 px-3 text-center">
                          <span
                            className={`inline-block px-1.5 py-0.2 rounded text-[9px] font-sans font-semibold uppercase ${
                              c.passed
                                ? "text-emerald-400"
                                : "text-rose-400"
                            }`}
                          >
                            {c.passed ? "PASS" : "FAIL"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-3 text-[var(--text-muted)] text-center">
              No comparison discrepancies recorded.
            </div>
          )}
        </div>
      )}
    </div>
  );
};
