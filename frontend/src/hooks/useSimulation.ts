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
): {
  canSimulate: boolean;
  disabledReason?: string;
} {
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

      // Check unroutable connections pre-flight gate
      const unroutableIds = unroutableConnectionIdsRef.current;
      if (unroutableIds && unroutableIds.size > 0) {
        const ids = Array.from(unroutableIds).join(", ");
        const routingError = new SimulationApiError({
          message: `Cannot simulate: wire connection(s) cannot be routed without obstacle collision (${ids})`,
          code: "UNROUTABLE_CONNECTIONS",
          statusCode: 422,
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

  // Derived properties
  const preliminary = useMemo(
    () => getPreliminaryEligibility(circuit, unroutableConnectionIds),
    [circuit, unroutableConnectionIds],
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
    return !isMeasurementSnapshotCurrent(snapshot, circuit);
  }, [snapshot, circuit]);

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
    runSimulation,
    cancelSimulation,
    clearError,
    resetSimulation,
  };
}
