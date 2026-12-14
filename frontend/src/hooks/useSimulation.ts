import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AnalysisConfig, CircuitDocument } from "../types/circuit";
import type {
  MeasurementSnapshot,
  RawSimulationResponse,
} from "../types/measurements";
import type {
  SimulationEngine,
  SimulationResponse,
  ValidationDiagnosticItem,
  ValidationResponse,
} from "../api/types";
import { SimulationApiError } from "../api/errors";
import { simulateCircuit, validateCircuit } from "../api/simulationApi";
import {
  isMeasurementSnapshotCurrent,
  parseMeasurementSnapshot,
} from "../utils/measurementContract";
import { areFrequenciesEqual } from "../utils/circuitAdapter";

/**
 * Lifecycle states of the simulation orchestrator.
 */
export type SimulationStatus =
  | "idle"
  | "validating"
  | "simulating"
  | "success"
  | "error";

/**
 * State snapshot exposed by useSimulation.
 */
export interface SimulationState {
  status: SimulationStatus;
  isSimulating: boolean;
  isValidating: boolean;
  canSimulate: boolean;
  disabledReason?: string;
  isStale: boolean;
  latestResult: SimulationResponse | null;
  snapshot: MeasurementSnapshot | null;
  validation: ValidationResponse | null;
  error: SimulationApiError | null;
  errorMessage: string | null;
  executionDurationMs: number | null;
  lastRunTimestamp: number | null;
  configuredEngine: SimulationEngine | string;
}

/**
 * Options for triggering an individual simulation run.
 */
export interface RunSimulationOptions {
  analysisOverride?: AnalysisConfig;
  engine?: SimulationEngine | string;
}

/**
 * Configuration options for the useSimulation hook.
 */
export interface UseSimulationOptions {
  circuit: CircuitDocument;
  unroutableConnectionIds?: ReadonlySet<string>;
  engine?: SimulationEngine | string;
  isManipulating?: boolean;
  manipulationReason?: string;
  onSuccess?: (
    result: SimulationResponse,
    snapshot: MeasurementSnapshot | null,
  ) => void;
  onError?: (error: SimulationApiError) => void;
}

/**
 * Return type of the useSimulation hook.
 */
export interface UseSimulationReturn extends SimulationState {
  runSimulation: (
    options?: RunSimulationOptions,
  ) => Promise<SimulationResponse | null>;
  cancelSimulation: () => void;
  clearError: () => void;
  resetSimulation: () => void;
  applySharedSimulationResult: (
    result: SimulationResponse,
    targetCircuit?: CircuitDocument,
  ) => boolean;
  applySharedSimulationFailure: (errorPayload: {
    code: string;
    message: string;
  }) => void;
}

/**
 * Converts backend validation diagnostics with error severity into a normalized SimulationApiError.
 */
export function createValidationErrorFromDiagnostics(
  diagnostics: ValidationDiagnosticItem[],
): SimulationApiError {
  const errorItems = diagnostics.filter((d) => d.severity === "error");
  const firstError = errorItems[0] ?? diagnostics[0];
  const primaryMessage = firstError
    ? firstError.message
    : "Circuit validation failed";
  const primaryCode = firstError ? firstError.code : "CIRCUIT_VALIDATION_ERROR";

  const details = diagnostics.map((d) => ({
    field: d.component_ids.length > 0 ? d.component_ids.join(", ") : undefined,
    message: d.message,
    type: d.code,
  }));

  return new SimulationApiError({
    message: primaryMessage,
    statusCode: 422,
    code: primaryCode,
    severity: "error",
    details,
  });
}

/**
 * Preliminary simulation eligibility check for UI controls.
 * Full electrical and topological validation is performed during pre-flight validation.
 */
function getPreliminaryEligibility(
  circuit: CircuitDocument,
  unroutableConnectionIds?: ReadonlySet<string>,
  isManipulating?: boolean,
  manipulationReason?: string,
): {
  canSimulate: boolean;
  disabledReason?: string;
} {
  if (isManipulating) {
    return {
      canSimulate: false,
      disabledReason:
        manipulationReason ??
        "Finish manipulating circuit elements before simulating.",
    };
  }
  if (unroutableConnectionIds && unroutableConnectionIds.size > 0) {
    const ids = Array.from(unroutableConnectionIds).join(", ");
    return {
      canSimulate: false,
      disabledReason: `Cannot simulate: wire connection(s) cannot be routed without obstacle collision (${ids})`,
    };
  }
  if (!circuit.components || circuit.components.length === 0) {
    return {
      canSimulate: false,
      disabledReason: "Place at least one component on the canvas to simulate",
    };
  }
  return { canSimulate: true };
}

/**
 * React hook that manages the simulation lifecycle, state transitions,
 * pre-flight validation gating, concurrency control, and measurement snapshots.
 */
export function useSimulation(
  options: UseSimulationOptions,
): UseSimulationReturn {
  const {
    circuit,
    unroutableConnectionIds,
    engine: defaultEngine = "mna",
    isManipulating = false,
    manipulationReason,
    onSuccess,
    onError,
  } = options;

  // State
  const [status, setStatus] = useState<SimulationStatus>("idle");
  const [latestResult, setLatestResult] = useState<SimulationResponse | null>(null);
  const [snapshot, setSnapshot] = useState<MeasurementSnapshot | null>(null);
  const [validation, setValidation] = useState<ValidationResponse | null>(null);
  const [error, setError] = useState<SimulationApiError | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [executionDurationMs, setExecutionDurationMs] = useState<number | null>(null);
  const [lastRunTimestamp, setLastRunTimestamp] = useState<number | null>(null);

  // Concurrency and lifecycle refs
  const isRunningRef = useRef<boolean>(false);
  const currentRunIdRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Keep references to props to prevent stale closures without re-triggering callbacks
  const circuitRef = useRef(circuit);
  circuitRef.current = circuit;
  const unroutableConnectionIdsRef = useRef(unroutableConnectionIds);
  unroutableConnectionIdsRef.current = unroutableConnectionIds;
  const isManipulatingRef = useRef(isManipulating);
  isManipulatingRef.current = isManipulating;
  const manipulationReasonRef = useRef(manipulationReason);
  manipulationReasonRef.current = manipulationReason;
  const defaultEngineRef = useRef(defaultEngine);
  defaultEngineRef.current = defaultEngine;
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  // Cleanup on unmount: invalidate current run and abort any active controller
  useEffect(() => {
    return () => {
      isRunningRef.current = false;
      currentRunIdRef.current += 1;
      if (abortControllerRef.current) {
        const controller = abortControllerRef.current;
        abortControllerRef.current = null;
        controller.abort();
      }
    };
  }, []);

  // Run simulation handler
  const runSimulation = useCallback(
    async (
      runOptions?: RunSimulationOptions,
    ): Promise<SimulationResponse | null> => {
      // 1. Synchronous duplicate-run prevention guard
      if (isRunningRef.current) {
        return null;
      }
      isRunningRef.current = true;

      // 2. Increment run ID and allocate new AbortController
      currentRunIdRef.current += 1;
      const thisRunId = currentRunIdRef.current;
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const currentCircuit = circuitRef.current;
      const effectiveAnalysis =
        runOptions?.analysisOverride ?? currentCircuit.analysis;
      const effectiveCircuit: CircuitDocument = runOptions?.analysisOverride
        ? { ...currentCircuit, analysis: runOptions.analysisOverride }
        : currentCircuit;
      const effectiveEngine =
        runOptions?.engine ?? defaultEngineRef.current ?? "mna";

      // 3. Clear previous error and transition to validating
      setError(null);
      setErrorMessage(null);

      // Check active canvas manipulation synchronous pre-flight gate
      if (isManipulatingRef.current) {
        const manipError = new SimulationApiError({
          message:
            manipulationReasonRef.current ??
            "Cannot simulate while circuit elements are being manipulated.",
          code: "ACTIVE_MANIPULATION",
          statusCode: 0,
          severity: "error",
        });
        setStatus("error");
        setError(manipError);
        setErrorMessage(manipError.toUserMessage());
        onErrorRef.current?.(manipError);
        isRunningRef.current = false;
        abortControllerRef.current = null;
        return null;
      }

      // Check unroutable connections pre-flight gate
      const unroutableIds = unroutableConnectionIdsRef.current;
      if (unroutableIds && unroutableIds.size > 0) {
        const ids = Array.from(unroutableIds).join(", ");
        const routingError = new SimulationApiError({
          message: `Cannot simulate: wire connection(s) cannot be routed without obstacle collision (${ids})`,
          code: "UNROUTABLE_CONNECTIONS",
          statusCode: 0,
          severity: "error",
        });
        setStatus("error");
        setError(routingError);
        setErrorMessage(routingError.toUserMessage());
        onErrorRef.current?.(routingError);
        isRunningRef.current = false;
        abortControllerRef.current = null;
        return null;
      }

      setStatus("validating");

      const startTime = performance.now();

      try {
        // 4. Pre-flight circuit validation
        const valResponse = await validateCircuit({
          circuit: effectiveCircuit,
          signal: controller.signal,
        });

        // Verify request has not been invalidated
        if (thisRunId !== currentRunIdRef.current) {
          return null;
        }

        setValidation(valResponse);

        // Check if there are blocking errors
        const hasBlockingErrors =
          !valResponse.is_valid ||
          valResponse.diagnostics.some((d) => d.severity === "error");

        if (hasBlockingErrors) {
          const valError = createValidationErrorFromDiagnostics(
            valResponse.diagnostics,
          );
          setStatus("error");
          setError(valError);
          setErrorMessage(valError.toUserMessage());
          onErrorRef.current?.(valError);
          return null;
        }

        // 4b. Local AC Preflight Validation
        if (effectiveAnalysis.mode === "ac") {
          const acFreq = effectiveAnalysis.ac_frequency_hz;
          if (
            typeof acFreq !== "number" ||
            !Number.isFinite(acFreq) ||
            acFreq <= 0
          ) {
            const preflightError = new SimulationApiError({
              message:
                "AC analysis mode requires a positive finite frequency in Hz.",
              code: "INVALID_AC_ANALYSIS_FREQUENCY",
              statusCode: 0,
              severity: "error",
              suggestion:
                "Specify a positive operating frequency in the toolbar or analysis settings.",
              details: [
                ...valResponse.diagnostics.map((d) => ({
                  field:
                    d.component_ids.length > 0
                      ? d.component_ids.join(", ")
                      : undefined,
                  message: d.message,
                  type: d.code,
                })),
                {
                  field: "analysis.ac_frequency_hz",
                  message:
                    "AC analysis mode requires a positive finite frequency in Hz.",
                  type: "INVALID_AC_ANALYSIS_FREQUENCY",
                },
              ],
            });
            setStatus("error");
            setError(preflightError);
            setErrorMessage(preflightError.toUserMessage());
            onErrorRef.current?.(preflightError);
            return null;
          }

          const acSources = effectiveCircuit.components.filter(
            (c) =>
              c.type === "ac_voltage_source" || c.type === "ac_current_source",
          );

          const invalidSource = acSources.find((s) => {
            const f = s.parameters.frequency;
            return typeof f !== "number" || !Number.isFinite(f) || f <= 0;
          });

          if (invalidSource) {
            const preflightError = new SimulationApiError({
              message: `AC source ${invalidSource.designator} requires a positive finite frequency in Hz.`,
              code: "INVALID_AC_SOURCE_PARAMETER",
              statusCode: 0,
              severity: "error",
              suggestion:
                "Update the component frequency to a positive finite value.",
              details: [
                ...valResponse.diagnostics.map((d) => ({
                  field:
                    d.component_ids.length > 0
                      ? d.component_ids.join(", ")
                      : undefined,
                  message: d.message,
                  type: d.code,
                })),
                {
                  field: invalidSource.id,
                  message: `AC source ${invalidSource.designator} has invalid frequency: ${invalidSource.parameters.frequency}`,
                  type: "INVALID_AC_SOURCE_PARAMETER",
                },
              ],
            });
            setStatus("error");
            setError(preflightError);
            setErrorMessage(preflightError.toUserMessage());
            onErrorRef.current?.(preflightError);
            return null;
          }

          if (acSources.length > 1) {
            const firstFreq = acSources[0].parameters.frequency as number;
            const mismatchedSource = acSources.find(
              (s) =>
                !areFrequenciesEqual(
                  s.parameters.frequency as number,
                  firstFreq,
                ),
            );

            if (mismatchedSource) {
              const f1 = firstFreq;
              const f2 = mismatchedSource.parameters.frequency;
              const preflightError = new SimulationApiError({
                message: `AC phasor analysis requires all AC sources to operate at the same frequency. Found sources with differing frequencies (${f1} Hz and ${f2} Hz). Use Transient analysis to simulate multi-frequency circuits.`,
                code: "AC_FREQUENCY_MISMATCH",
                statusCode: 0,
                severity: "error",
                suggestion:
                  'Synchronize AC source frequencies or use "Set All to Common Frequency" in the toolbar.',
                details: [
                  ...valResponse.diagnostics.map((d) => ({
                    field:
                      d.component_ids.length > 0
                        ? d.component_ids.join(", ")
                        : undefined,
                    message: d.message,
                    type: d.code,
                  })),
                  {
                    field: `${acSources[0].id}, ${mismatchedSource.id}`,
                    message: `AC source frequency mismatch: ${acSources[0].designator} (${f1} Hz) vs ${mismatchedSource.designator} (${f2} Hz)`,
                    type: "AC_FREQUENCY_MISMATCH",
                  },
                ],
              });
              setStatus("error");
              setError(preflightError);
              setErrorMessage(preflightError.toUserMessage());
              onErrorRef.current?.(preflightError);
              return null;
            }
          }
        }

        // 5. Transition to solver execution
        setStatus("simulating");

        // 6. Solver execution
        const simResponse = await simulateCircuit({
          circuit: effectiveCircuit,
          analysis: effectiveAnalysis,
          engine: effectiveEngine,
          signal: controller.signal,
        });

        // Verify request has not been invalidated
        if (thisRunId !== currentRunIdRef.current) {
          return null;
        }

        const endTime = performance.now();
        const duration = Math.round(endTime - startTime);
        const now = Date.now();

        // Check if solver response returned status === "failed"
        if (simResponse.status === "failed") {
          const errMsg =
            (typeof simResponse.error?.message === "string" &&
              simResponse.error.message) ||
            "Simulation solver failed";
          const simError = new SimulationApiError({
            message: errMsg,
            code:
              (typeof simResponse.error?.code === "string" &&
                simResponse.error.code) ||
              "SOLVER_ERROR",
            statusCode: 500,
            severity: "error",
            details: Array.isArray(simResponse.error?.details)
              ? (simResponse.error.details as any)
              : [],
          });
          setStatus("error");
          setError(simError);
          setErrorMessage(simError.toUserMessage());
          onErrorRef.current?.(simError);
          return null;
        }

        // 7. Parse measurement snapshot
        const parsedSnapshot = parseMeasurementSnapshot(
          effectiveCircuit,
          simResponse as unknown as RawSimulationResponse,
        );

        // 8. Commit success
        setLatestResult(simResponse);
        setSnapshot(parsedSnapshot);
        setStatus("success");
        setError(null);
        setErrorMessage(null);
        setExecutionDurationMs(duration);
        setLastRunTimestamp(now);

        onSuccessRef.current?.(simResponse, parsedSnapshot);
        return simResponse;
      } catch (err) {
        // Verify request has not been invalidated
        if (thisRunId !== currentRunIdRef.current) {
          return null;
        }

        const normalizedError =
          err instanceof SimulationApiError
            ? err
            : new SimulationApiError({
                message:
                  err instanceof Error
                    ? err.message
                    : "An unexpected error occurred during simulation",
                code: "UNEXPECTED_ERROR",
                severity: "error",
                cause: err,
              });

        // User cancellation / abort is not a simulation error
        if (normalizedError.isAborted || controller.signal.aborted) {
          setStatus("idle");
          return null;
        }

        setStatus("error");
        setError(normalizedError);
        setErrorMessage(normalizedError.toUserMessage());
        onErrorRef.current?.(normalizedError);
        return null;
      } finally {
        if (thisRunId === currentRunIdRef.current) {
          isRunningRef.current = false;
          abortControllerRef.current = null;
        }
      }
    },
    [],
  );

  // User-initiated cancellation
  const cancelSimulation = useCallback(() => {
    if (!isRunningRef.current) return;
    isRunningRef.current = false;
    currentRunIdRef.current += 1; // Invalidate run ID FIRST
    if (abortControllerRef.current) {
      const controller = abortControllerRef.current;
      abortControllerRef.current = null;
      controller.abort(); // Abort controller SECOND
    }
    setStatus("idle");
  }, []);

  // Dismiss / clear error
  const clearError = useCallback(() => {
    setError(null);
    setErrorMessage(null);
    setStatus((prev) => (prev === "error" ? "idle" : prev));
  }, []);

  // Full reset
  const resetSimulation = useCallback(() => {
    if (isRunningRef.current) {
      isRunningRef.current = false;
      currentRunIdRef.current += 1; // Invalidate run ID FIRST
      if (abortControllerRef.current) {
        const controller = abortControllerRef.current;
        abortControllerRef.current = null;
        controller.abort(); // Abort controller SECOND
      }
    }
    setStatus("idle");
    setLatestResult(null);
    setSnapshot(null);
    setValidation(null);
    setError(null);
    setErrorMessage(null);
    setExecutionDurationMs(null);
    setLastRunTimestamp(null);
  }, []);

  const applySharedSimulationResult = useCallback(
    (
      simResponse: SimulationResponse,
      targetCircuit?: CircuitDocument,
    ): boolean => {
      // 1. In-flight local run protection: never overwrite an actively calculating local run
      if (isRunningRef.current) {
        return false;
      }

      const effectiveCircuit = targetCircuit ?? circuitRef.current;

      // 2. Check if solver failed
      if (simResponse.status === "failed") {
        const errMsg =
          (typeof simResponse.error?.message === "string" &&
            simResponse.error.message) ||
          "Simulation solver failed";
        const simError = new SimulationApiError({
          message: errMsg,
          code:
            (typeof simResponse.error?.code === "string" &&
              simResponse.error.code) ||
            "SOLVER_ERROR",
          statusCode: 422,
          severity: "error",
          details: Array.isArray(simResponse.error?.details)
            ? (simResponse.error.details as any)
            : [],
        });
        setStatus("error");
        setError(simError);
        setErrorMessage(simError.toUserMessage());
        return false;
      }

      // 3. Parse measurement snapshot against current circuit
      const parsedSnapshot = parseMeasurementSnapshot(
        effectiveCircuit,
        simResponse as unknown as RawSimulationResponse,
      );

      // If topology does not match current circuit, do not apply as active snapshot
      if (!parsedSnapshot) {
        return false;
      }

      // 4. Commit shared result
      setLatestResult(simResponse);
      setSnapshot(parsedSnapshot);
      setStatus("success");
      setError(null);
      setErrorMessage(null);
      setExecutionDurationMs(null);
      setLastRunTimestamp(Date.now());

      onSuccessRef.current?.(simResponse, parsedSnapshot);
      return true;
    },
    [],
  );

  const applySharedSimulationFailure = useCallback(
    (errorPayload: { code: string; message: string }): void => {
      if (isRunningRef.current) return;
      const simError = new SimulationApiError({
        message: errorPayload.message || "Simulation failed",
        code: errorPayload.code || "SOLVER_ERROR",
        statusCode: 422,
        severity: "error",
      });
      setStatus("error");
      setError(simError);
      setErrorMessage(simError.toUserMessage());
    },
    [],
  );

  // Derived properties
  const preliminary = useMemo(
    () =>
      getPreliminaryEligibility(
        circuit,
        unroutableConnectionIds,
        isManipulating,
        manipulationReason,
      ),
    [circuit, unroutableConnectionIds, isManipulating, manipulationReason],
  );

  const isSimulating = status === "simulating" || status === "validating";
  const isValidating = status === "validating";

  const canSimulate = preliminary.canSimulate && !isSimulating;
  const disabledReason = isSimulating
    ? isValidating
      ? "Validating circuit..."
      : "Simulation in progress..."
    : preliminary.disabledReason;

  const isStale = useMemo(() => {
    if (!snapshot) return false;
    if (status === "error") return true;
    return !isMeasurementSnapshotCurrent(snapshot, circuit);
  }, [snapshot, circuit, status]);

  return {
    status,
    isSimulating,
    isValidating,
    canSimulate,
    disabledReason,
    isStale,
    latestResult,
    snapshot,
    validation,
    error,
    errorMessage,
    executionDurationMs,
    lastRunTimestamp,
    configuredEngine: defaultEngine,
    runSimulation,
    cancelSimulation,
    clearError,
    resetSimulation,
    applySharedSimulationResult,
    applySharedSimulationFailure,
  };
}
