import { useCallback, useEffect, useRef, useState } from "react";
import type { CircuitDocument } from "../types/circuit";
import type { ProjectDocument } from "../types/project";
import type { SimulationResponse } from "../api/types";
import {
  CollaborationWsService,
  type ConnectionStatus,
  type RemoteCollaborator,
  type SimulationCompletedEvent,
  type LatestSimulationSnapshot,
} from "../services/collaborationWsService";
import { getProjectSimulationRun } from "../api/simulationApi";
import { computeCircuitFingerprint } from "../utils/measurementContract";

export interface UseCollaborationOptions {
  projectId: string | null;
  currentProjectDoc: ProjectDocument | null;
  circuit: CircuitDocument;
  isSimulating: boolean;
  lastRunTimestamp: number | null;
  onApplyRemoteSimulation: (
    result: SimulationResponse,
    targetCircuit?: CircuitDocument
  ) => boolean;
  onApplyRemoteSimulationFailure: (errorPayload: {
    code: string;
    message: string;
  }) => void;
  onRevisionGap: (remoteRevision: number) => Promise<void>;
}

export interface UseCollaborationReturn {
  connectionStatus: ConnectionStatus;
  collaborators: RemoteCollaborator[];
  broadcastCursor: (pos: { x: number; y: number } | null) => void;
  broadcastSelection: (ids: string[]) => void;
}

export function useCollaboration(
  options: UseCollaborationOptions
): UseCollaborationReturn {
  const {
    projectId,
    currentProjectDoc,
    circuit,
    isSimulating,
    lastRunTimestamp,
    onApplyRemoteSimulation,
    onApplyRemoteSimulationFailure,
    onRevisionGap,
  } = options;

  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>("disconnected");
  const [collaborators, setCollaborators] = useState<RemoteCollaborator[]>([]);

  // Persistent reference to WebSocket service
  const wsServiceRef = useRef<CollaborationWsService | null>(null);

  // References to latest props to prevent stale closure bugs in WS callbacks
  const currentProjectDocRef = useRef(currentProjectDoc);
  currentProjectDocRef.current = currentProjectDoc;

  const circuitRef = useRef(circuit);
  circuitRef.current = circuit;

  const isSimulatingRef = useRef(isSimulating);
  isSimulatingRef.current = isSimulating;

  const lastRunTimestampRef = useRef(lastRunTimestamp);
  lastRunTimestampRef.current = lastRunTimestamp;

  const onApplyRemoteSimulationRef = useRef(onApplyRemoteSimulation);
  onApplyRemoteSimulationRef.current = onApplyRemoteSimulation;

  const onApplyRemoteSimulationFailureRef = useRef(onApplyRemoteSimulationFailure);
  onApplyRemoteSimulationFailureRef.current = onApplyRemoteSimulationFailure;

  const onRevisionGapRef = useRef(onRevisionGap);
  onRevisionGapRef.current = onRevisionGap;

  // Track in-flight fetch controllers to abort upon unmount or project switch
  const simFetchAbortControllerRef = useRef<AbortController | null>(null);

  // Helper to handle and validate completed simulation runs
  const handleSimulationCompleted = useCallback(
    async (event: SimulationCompletedEvent) => {
      // 1. Project match guard
      if (
        !projectId ||
        event.projectId !== projectId ||
        event.projectId !== currentProjectDocRef.current?.sync?.backendProjectId
      ) {
        return;
      }

      // 2. Active local simulation guard: never overwrite an actively calculating local run
      if (isSimulatingRef.current) {
        return;
      }

      // 3. Abort any previous simulation fetch
      if (simFetchAbortControllerRef.current) {
        simFetchAbortControllerRef.current.abort();
      }
      const controller = new AbortController();
      simFetchAbortControllerRef.current = controller;

      try {
        // Fetch EXACT run by runId
        const run = await getProjectSimulationRun(
          event.projectId,
          event.runId,
          controller.signal
        );

        // Discard if aborted or unmounted
        if (controller.signal.aborted) return;

        // 4. Pre-Application Validation & Freshness Guards
        const activeDoc = currentProjectDocRef.current;
        if (!activeDoc || !activeDoc.sync) return;

        // Ensure status is completed
        if (run.status !== "completed" || !run.result) {
          return;
        }

        // Project ID match
        if (run.project_id !== projectId) {
          return;
        }

        // Circuit revision match
        if (run.revision !== activeDoc.sync.backendRevision) {
          return;
        }

        // Electrical fingerprint match (RFC 8785 JCS canonical SHA-256)
        const currentFingerprint = computeCircuitFingerprint(circuitRef.current);
        if (event.fingerprint !== currentFingerprint) {
          return;
        }

        // Chronological monotonicity guard (never overwrite newer local result with older remote)
        if (lastRunTimestampRef.current != null && run.created_at) {
          const runTime = new Date(run.created_at).getTime();
          if (runTime < lastRunTimestampRef.current) {
            return;
          }
        }

        // 5. Apply shared simulation result
        onApplyRemoteSimulationRef.current(run, circuitRef.current);
      } catch (err: any) {
        if (err?.name === "AbortError" || controller.signal.aborted) {
          return;
        }
        console.warn("Failed to retrieve shared simulation run:", err);
      } finally {
        if (simFetchAbortControllerRef.current === controller) {
          simFetchAbortControllerRef.current = null;
        }
      }
    },
    [projectId]
  );

  // Helper to handle room snapshot latest simulation
  const handleRoomSnapshot = useCallback(
    async (snapshot: {
      currentRevision: number;
      latestSimulation: LatestSimulationSnapshot | null;
    }) => {
      if (!projectId || !snapshot.latestSimulation) return;
      if (snapshot.latestSimulation.status !== "completed") return;

      const activeDoc = currentProjectDocRef.current;
      if (!activeDoc || !activeDoc.sync) return;

      // Only hydrate if snapshot matches active backend revision
      if (snapshot.latestSimulation.circuitRevision !== activeDoc.sync.backendRevision) {
        return;
      }

      if (isSimulatingRef.current) return;

      if (simFetchAbortControllerRef.current) {
        simFetchAbortControllerRef.current.abort();
      }
      const controller = new AbortController();
      simFetchAbortControllerRef.current = controller;

      try {
        const run = await getProjectSimulationRun(
          projectId,
          snapshot.latestSimulation.runId,
          controller.signal
        );

        if (controller.signal.aborted) return;
        if (run.project_id !== projectId) return;
        if (run.revision !== activeDoc.sync.backendRevision) return;

        const currentFingerprint = computeCircuitFingerprint(circuitRef.current);
        if (computeCircuitFingerprint(circuitRef.current) !== currentFingerprint) return;

        // Apply if fingerprint matches active circuit
        onApplyRemoteSimulationRef.current(run, circuitRef.current);
      } catch (err: any) {
        if (err?.name === "AbortError" || controller.signal.aborted) return;
        console.warn("Failed to retrieve room snapshot simulation run:", err);
      } finally {
        if (simFetchAbortControllerRef.current === controller) {
          simFetchAbortControllerRef.current = null;
        }
      }
    },
    [projectId]
  );

  // WebSocket lifecycle management
  useEffect(() => {
    if (!projectId) {
      if (wsServiceRef.current) {
        wsServiceRef.current.disconnect();
        wsServiceRef.current = null;
      }
      setConnectionStatus("disconnected");
      setCollaborators([]);
      return;
    }

    const wsService = new CollaborationWsService();
    wsServiceRef.current = wsService;

    wsService.setCallbacks({
      onStatusChange: (status) => {
        setConnectionStatus(status);
      },
      onCollaboratorsChange: (cols) => {
        setCollaborators(cols);
      },
      onRevisionGap: (remoteRevision) => {
        void onRevisionGapRef.current(remoteRevision);
      },
      onSimulationStarted: () => {
        // Can be used for UI activity indicator
      },
      onSimulationCompleted: (event) => {
        void handleSimulationCompleted(event);
      },
      onSimulationFailed: (event) => {
        if (
          event.projectId === projectId &&
          event.circuitRevision === currentProjectDocRef.current?.sync?.backendRevision
        ) {
          onApplyRemoteSimulationFailureRef.current(event.error);
        }
      },
      onRoomSnapshot: (snapshot) => {
        void handleRoomSnapshot(snapshot);
      },
    });

    void wsService.connect(projectId);

    return () => {
      if (simFetchAbortControllerRef.current) {
        simFetchAbortControllerRef.current.abort();
        simFetchAbortControllerRef.current = null;
      }
      wsService.disconnect();
      if (wsServiceRef.current === wsService) {
        wsServiceRef.current = null;
      }
      setConnectionStatus("disconnected");
      setCollaborators([]);
    };
  }, [projectId, handleSimulationCompleted, handleRoomSnapshot]);

  const broadcastCursor = useCallback((pos: { x: number; y: number } | null) => {
    wsServiceRef.current?.sendCursor(pos);
  }, []);

  const broadcastSelection = useCallback((ids: string[]) => {
    wsServiceRef.current?.sendSelection(ids);
  }, []);

  return {
    connectionStatus,
    collaborators,
    broadcastCursor,
    broadcastSelection,
  };
}
