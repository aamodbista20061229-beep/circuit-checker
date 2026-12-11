import React, { useState, useEffect, useRef, useId } from "react";
import { formatTimeSeconds, parseTimeString } from "../../utils/timeFormatting";
import { isIntegerStepRatio } from "../../utils/analysisClassifier";
import { Tooltip } from "../ui/Tooltip";

export interface TransientGridControlsProps {
  tStopS?: number | null;
  tStepS?: number | null;
  onGridChange?: (grid: { t_stop_s: number; t_step_s: number }) => void;
  onResetGrid?: () => void;
  onSnapGrid?: () => void;
  recommendedGrid?: { t_stop_s: number; t_step_s: number };
  samplingDiagnostics?: {
    fastCycleResolutionK?: number | null;
    slowWaveCyclesObserved?: number | null;
    isIntegerStep?: boolean;
    stepRatio?: number;
    diagnosticMessage?: string;
    warningSeverity?: "normal" | "warning" | "severe";
    kFast?: number | null;
    mSlow?: number | null;
    fastWaveStatus?: any;
    slowWaveStatus?: any;
    statusLevel?: any;
    badgeTitle?: string;
    message?: string;
  };
  disabled?: boolean;
}

export const TransientGridControls: React.FC<TransientGridControlsProps> = ({
  tStopS = 0.01,
  tStepS = 0.0001,
  onGridChange,
  onResetGrid,
  onSnapGrid,
  recommendedGrid: _recommendedGrid,
  samplingDiagnostics,
  disabled = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();

  const currentStop = tStopS ?? 0.01;
  const currentStep = tStepS ?? 0.0001;

  const [stopInput, setStopInput] = useState(() => formatTimeSeconds(currentStop));
  const [stepInput, setStepInput] = useState(() => formatTimeSeconds(currentStep));
  const [stopError, setStopError] = useState<string | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);

  // Sync prop changes
  useEffect(() => {
    setStopInput(formatTimeSeconds(currentStop));
    setStopError(null);
  }, [currentStop]);

  useEffect(() => {
    setStepInput(formatTimeSeconds(currentStep));
    setStepError(null);
  }, [currentStep]);

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return;

    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [isOpen]);

  const numSteps =
    currentStep > 0 && currentStop >= currentStep
      ? Math.round(currentStop / currentStep)
      : 0;

  const isIntegerGrid = isIntegerStepRatio(currentStop, currentStep);

  const commitStopValue = (val: string) => {
    const res = parseTimeString(val);
    if (!res.valid || typeof res.timeSeconds !== "number") {
      setStopError(res.error ?? "Invalid stop time.");
      return;
    }
    if (res.timeSeconds < currentStep) {
      setStopError("Stop time must be >= timestep.");
      return;
    }
    setStopError(null);
    setStopInput(formatTimeSeconds(res.timeSeconds));
    onGridChange?.({ t_stop_s: res.timeSeconds, t_step_s: currentStep });
  };

  const commitStepValue = (val: string) => {
    const res = parseTimeString(val);
    if (!res.valid || typeof res.timeSeconds !== "number") {
      setStepError(res.error ?? "Invalid timestep.");
      return;
    }
    if (res.timeSeconds > currentStop) {
      setStepError("Timestep must be <= stop time.");
      return;
    }
    setStepError(null);
    setStepInput(formatTimeSeconds(res.timeSeconds));
    onGridChange?.({ t_stop_s: currentStop, t_step_s: res.timeSeconds });
  };

  const severityColor =
    !isIntegerGrid || samplingDiagnostics?.warningSeverity === "severe"
      ? "#EF4444"
      : samplingDiagnostics?.warningSeverity === "warning"
      ? "#F59E0B"
      : "#10B981";

  return (
    <div
      ref={containerRef}
      className="transient-grid-controls-container"
      style={{ position: "relative", display: "inline-block" }}
    >
      {/* Trigger Button */}
      <Tooltip
        content="Transient Time-Grid Settings"
        subtitle={`Stop: ${formatTimeSeconds(currentStop)}, Step: ${formatTimeSeconds(currentStep)} (${numSteps} steps)`}
      >
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          aria-controls={popoverId}
          aria-label={`Transient Grid: ${formatTimeSeconds(currentStop)} stop, ${formatTimeSeconds(currentStep)} step`}
          disabled={disabled}
          onClick={() => !disabled && setIsOpen((prev) => !prev)}
          data-testid="transient-grid-trigger"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "6px",
            height: "36px",
            padding: "0 10px",
            borderRadius: "var(--radius-control, 4px)",
            border: `1px solid ${isOpen ? "var(--accent-primary, #3B82F6)" : isIntegerGrid ? "var(--border-subtle, #333)" : "#EF4444"}`,
            background: "var(--bg-inset, #181818)",
            color: "var(--text-primary, #fff)",
            fontSize: "12px",
            fontWeight: 500,
            cursor: disabled ? "not-allowed" : "pointer",
            opacity: disabled ? 0.6 : 1,
            transition: "all 150ms ease",
          }}
        >
          <svg
            viewBox="0 0 20 20"
            width="14"
            height="14"
            fill="none"
            stroke={severityColor}
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="10" cy="10" r="8" />
            <polyline points="10 6 10 10 13 13" />
          </svg>

          <span style={{ fontFamily: "monospace", fontSize: "11px" }}>
            {formatTimeSeconds(currentStop)} / {formatTimeSeconds(currentStep)}
          </span>

          <span
            style={{
              fontSize: "10px",
              padding: "1px 4px",
              borderRadius: "2px",
              background: isIntegerGrid ? "rgba(255, 255, 255, 0.08)" : "rgba(239, 68, 68, 0.2)",
              color: isIntegerGrid ? "var(--text-secondary, #aaa)" : "#EF4444",
              fontWeight: 600,
            }}
          >
            {isIntegerGrid ? `${numSteps} pts` : "Non-int!"}
          </span>
        </button>
      </Tooltip>

      {/* Popover Settings Panel */}
      {isOpen && (
        <div
          id={popoverId}
          role="dialog"
          aria-label="Transient Grid Configuration"
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            left: 0,
            width: "320px",
            backgroundColor: "var(--bg-elevated, #252525)",
            border: "1px solid var(--border-subtle, #383838)",
            borderRadius: "var(--radius-card, 8px)",
            boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.5), 0 8px 10px -6px rgba(0, 0, 0, 0.5)",
            padding: "12px",
            zIndex: 100,
            fontSize: "12px",
            color: "var(--text-primary, #fff)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
            <span style={{ fontWeight: 600, fontSize: "13px" }}>Transient Time-Grid</span>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              style={{
                background: "transparent",
                border: "none",
                color: "var(--text-secondary, #999)",
                cursor: "pointer",
                padding: "2px",
              }}
              aria-label="Close"
            >
              ✕
            </button>
          </div>

          {/* Grid inputs */}
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <div>
              <label style={{ display: "block", fontSize: "11px", color: "var(--text-secondary, #aaa)", marginBottom: "3px" }}>
                Stop Time (t_stop):
              </label>
              <input
                type="text"
                data-testid="transient-tstop-input"
                value={stopInput}
                onChange={(e) => setStopInput(e.target.value)}
                onBlur={() => commitStopValue(stopInput)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitStopValue(stopInput);
                  }
                }}
                style={{
                  width: "100%",
                  height: "28px",
                  padding: "0 8px",
                  borderRadius: "4px",
                  border: `1px solid ${stopError ? "#EF4444" : "var(--border-subtle, #444)"}`,
                  background: "var(--bg-inset, #181818)",
                  color: "var(--text-primary, #fff)",
                  fontSize: "12px",
                  fontFamily: "monospace",
                }}
              />
              {stopError && (
                <div style={{ color: "#EF4444", fontSize: "10px", marginTop: "2px" }}>{stopError}</div>
              )}
            </div>

            <div>
              <label style={{ display: "block", fontSize: "11px", color: "var(--text-secondary, #aaa)", marginBottom: "3px" }}>
                Timestep (t_step):
              </label>
              <input
                type="text"
                data-testid="transient-tstep-input"
                value={stepInput}
                onChange={(e) => setStepInput(e.target.value)}
                onBlur={() => commitStepValue(stepInput)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitStepValue(stepInput);
                  }
                }}
                style={{
                  width: "100%",
                  height: "28px",
                  padding: "0 8px",
                  borderRadius: "4px",
                  border: `1px solid ${stepError ? "#EF4444" : "var(--border-subtle, #444)"}`,
                  background: "var(--bg-inset, #181818)",
                  color: "var(--text-primary, #fff)",
                  fontSize: "12px",
                  fontFamily: "monospace",
                }}
              />
              {stepError && (
                <div style={{ color: "#EF4444", fontSize: "10px", marginTop: "2px" }}>{stepError}</div>
              )}
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "var(--text-secondary, #aaa)", padding: "4px 0" }}>
              <span>Total Points:</span>
              <span style={{ fontWeight: 600, color: "var(--text-primary, #fff)" }}>{numSteps}</span>
            </div>
          </div>

          {/* Non-integer step ratio alert */}
          {!isIntegerGrid && (
            <div
              data-testid="non-integer-step-alert"
              style={{
                marginTop: "8px",
                padding: "8px",
                borderRadius: "4px",
                background: "rgba(239, 68, 68, 0.15)",
                border: "1px solid rgba(239, 68, 68, 0.3)",
                color: "#FCA5A5",
                fontSize: "11px",
              }}
            >
              <div style={{ fontWeight: 600, marginBottom: "4px" }}>Non-Integer Step Ratio</div>
              <div style={{ marginBottom: "6px" }}>
                Timestep does not divide stop time evenly. Backend solver requires an exact integer grid.
              </div>
              {onSnapGrid && (
                <button
                  type="button"
                  data-testid="snap-integer-step-button"
                  onClick={() => onSnapGrid()}
                  style={{
                    padding: "3px 8px",
                    borderRadius: "3px",
                    background: "#EF4444",
                    color: "#fff",
                    border: "none",
                    fontSize: "10px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Snap Step to Integer
                </button>
              )}
            </div>
          )}

          {/* Sampling diagnostics */}
          {samplingDiagnostics &&
            (samplingDiagnostics.fastCycleResolutionK ?? samplingDiagnostics.kFast) != null && (
            <div
              data-testid="sampling-diagnostics-card"
              style={{
                marginTop: "10px",
                padding: "8px",
                borderRadius: "4px",
                background: "var(--bg-inset, #181818)",
                border: "1px solid var(--border-subtle, #383838)",
                fontSize: "11px",
              }}
            >
              {(() => {
                const kVal = samplingDiagnostics.fastCycleResolutionK ?? samplingDiagnostics.kFast ?? null;
                const mVal = samplingDiagnostics.slowWaveCyclesObserved ?? samplingDiagnostics.mSlow ?? null;
                const msg = samplingDiagnostics.diagnosticMessage ?? samplingDiagnostics.message ?? "";
                return (
                  <>
                    <div style={{ display: "flex", gap: "6px", marginBottom: "4px", flexWrap: "wrap" }}>
                      {kVal !== null && (
                        <span
                          style={{
                            padding: "2px 6px",
                            borderRadius: "3px",
                            background:
                              kVal >= 25
                                ? "rgba(16, 185, 129, 0.2)"
                                : kVal >= 10
                                ? "rgba(245, 158, 11, 0.2)"
                                : "rgba(239, 68, 68, 0.2)",
                            color:
                              kVal >= 25
                                ? "#10B981"
                                : kVal >= 10
                                ? "#F59E0B"
                                : "#EF4444",
                            fontWeight: 600,
                            fontSize: "10px",
                          }}
                        >
                          K: {kVal.toFixed(1)} (Fast-wave)
                        </span>
                      )}

                      {mVal !== null && (
                        <span
                          style={{
                            padding: "2px 6px",
                            borderRadius: "3px",
                            background:
                              mVal >= 5
                                ? "rgba(16, 185, 129, 0.2)"
                                : mVal >= 1
                                ? "rgba(245, 158, 11, 0.2)"
                                : "rgba(239, 68, 68, 0.2)",
                            color:
                              mVal >= 5
                                ? "#10B981"
                                : mVal >= 1
                                ? "#F59E0B"
                                : "#EF4444",
                            fontWeight: 600,
                            fontSize: "10px",
                          }}
                        >
                          M: {mVal.toFixed(1)} cycles (Slow-wave)
                        </span>
                      )}
                    </div>
                    {msg && (
                      <div style={{ color: "var(--text-secondary, #aaa)", lineHeight: "1.3" }}>
                        {msg}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          )}

          {/* Quick Actions */}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "6px", marginTop: "10px" }}>
            {onResetGrid && (
              <button
                type="button"
                data-testid="reset-transient-grid-button"
                onClick={() => onResetGrid()}
                style={{
                  padding: "4px 8px",
                  borderRadius: "4px",
                  background: "transparent",
                  border: "1px solid var(--border-subtle, #444)",
                  color: "var(--text-secondary, #ccc)",
                  fontSize: "11px",
                  cursor: "pointer",
                }}
              >
                Reset to Recommended
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
