/**
 * Real-Time Collaboration WebSocket Service (Task 16 Phase 1).
 *
 * Responsibilities:
 * - Single-use ticket acquisition and authenticated WebSocket connection.
 * - Multi-tab client instance identification (tab-scoped UUID).
 * - Handshake buffering reception (guaranteed Frame #1 room_snapshot).
 * - Heartbeat management: 15-second client ping, 35-second client-side watchdog timeout.
 * - Ephemeral cursor (canvas coordinates) and selection broadcasting.
 * - Presence aggregation and remote collaborator tracking with deterministic color palette.
 * - Revision-gap detection.
 */

import { createWsTicket } from "../api/projectsApi";

export const CLIENT_PING_INTERVAL_MS = 15000;
export const WATCHDOG_TIMEOUT_MS = 35000;

const COLLABORATOR_COLORS = [
  "#2563EB", // Blue
  "#7C3AED", // Violet
  "#DB2777", // Pink
  "#EA580C", // Orange
  "#16A34A", // Green
  "#0D9488", // Teal
  "#D97706", // Amber
  "#4F46E5", // Indigo
];

export function getCollaboratorColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash << 5) - hash + id.charCodeAt(i);
    hash |= 0;
  }
  const index = Math.abs(hash) % COLLABORATOR_COLORS.length;
  return COLLABORATOR_COLORS[index];
}

export interface RemoteCollaborator {
  clientInstanceId: string;
  sessionId: string;
  userName: string;
  role: string;
  cursor: { x: number; y: number } | null;
  selectedIds: string[];
  color: string;
}

export type ConnectionStatus = "disconnected" | "connecting" | "connected";

export interface SimulationStartedEvent {
  projectId: string;
  circuitRevision: number;
  fingerprint: string;
  mode: string;
  startedAt: string;
  startedBy?: Record<string, unknown>;
}

export interface SimulationCompletedEvent {
  projectId: string;
  runId: string;
  circuitRevision: number;
  fingerprint: string;
  mode: string;
  completedAt: string;
  summary?: Record<string, unknown>;
}

export interface SimulationFailedEvent {
  projectId: string;
  runId: string | null;
  circuitRevision: number;
  fingerprint: string;
  mode: string;
  error: { code: string; message: string };
  failedAt: string;
}

export interface LatestSimulationSnapshot {
  runId: string;
  circuitRevision: number;
  mode: string;
  status: "completed" | "failed";
  completedAt: string;
  error?: { code: string; message: string } | null;
}

export interface CollaborationCallbacks {
  onStatusChange?: (status: ConnectionStatus) => void;
  onCollaboratorsChange?: (collaborators: RemoteCollaborator[]) => void;
  onRevisionGap?: (remoteRevision: number) => void;
  onSimulationStarted?: (event: SimulationStartedEvent) => void;
  onSimulationCompleted?: (event: SimulationCompletedEvent) => void;
  onSimulationFailed?: (event: SimulationFailedEvent) => void;
  onRoomSnapshot?: (snapshot: {
    currentRevision: number;
    latestSimulation: LatestSimulationSnapshot | null;
  }) => void;
}

export class CollaborationWsService {
  private ws: WebSocket | null = null;
  private projectId: string | null = null;
  private clientInstanceId: string;
  private pingTimer: number | null = null;
  private watchdogTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private collaborators = new Map<string, RemoteCollaborator>();
  private status: ConnectionStatus = "disconnected";
  private callbacks: CollaborationCallbacks = {};
  private reconnectAttempts = 0;
  private isDisposed = false;
  private lastCursorSent = 0;
  private pendingCursor: { x: number; y: number } | null = null;
  private cursorThrottleTimer: number | null = null;

  constructor() {
    this.clientInstanceId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `tab_${Math.random().toString(36).slice(2, 11)}`;
  }

  public getClientInstanceId(): string {
    return this.clientInstanceId;
  }

  public setCallbacks(callbacks: CollaborationCallbacks): void {
    this.callbacks = callbacks;
  }

  public getCollaborators(): RemoteCollaborator[] {
    return Array.from(this.collaborators.values());
  }

  public getStatus(): ConnectionStatus {
    return this.status;
  }

  public async connect(projectId: string): Promise<void> {
    this.isDisposed = false;
    this.projectId = projectId;
    this.cleanupSocket();
    this.setStatus("connecting");

    try {
      // 1. Acquire single-use ticket via authenticated POST
      const { ticket } = await createWsTicket(projectId);
      if (this.isDisposed || this.projectId !== projectId) return;

      // 2. Build WebSocket URL
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const host = window.location.host;
      const wsUrl = `${protocol}//${host}/api/v1/projects/${encodeURIComponent(projectId)}/ws?ticket=${encodeURIComponent(ticket)}&client_instance_id=${encodeURIComponent(this.clientInstanceId)}`;

      // 3. Open WebSocket
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        if (this.ws !== ws) return;
        this.reconnectAttempts = 0;
        this.startHeartbeat();
      };

      ws.onmessage = (event) => {
        if (this.ws !== ws) return;
        this.resetWatchdog();
        try {
          const msg = JSON.parse(event.data as string);
          this.handleMessage(msg);
        } catch {
          // Ignore malformed payloads
        }
      };

      ws.onclose = () => {
        if (this.ws !== ws) return;
        this.handleDisconnect();
      };

      ws.onerror = () => {
        if (this.ws !== ws) return;
        this.handleDisconnect();
      };
    } catch {
      this.handleDisconnect();
    }
  }

  public disconnect(): void {
    this.isDisposed = true;
    this.cleanupSocket();
    const hadCollaborators = this.collaborators.size > 0;
    this.collaborators.clear();
    this.setStatus("disconnected");
    if (hadCollaborators) {
      this.emitCollaborators();
    }
  }

  public sendCursor(pos: { x: number; y: number } | null): void {
    if (this.status !== "connected" || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return;
    }
    const now = Date.now();
    // Throttle cursor updates to 50ms to minimize network traffic
    if (now - this.lastCursorSent >= 50) {
      this.lastCursorSent = now;
      this.ws.send(JSON.stringify({ type: "cursor_move", position: pos }));
    } else {
      this.pendingCursor = pos;
      if (!this.cursorThrottleTimer) {
        this.cursorThrottleTimer = window.setTimeout(() => {
          this.cursorThrottleTimer = null;
          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.lastCursorSent = Date.now();
            this.ws.send(JSON.stringify({ type: "cursor_move", position: this.pendingCursor }));
          }
        }, 50 - (now - this.lastCursorSent));
      }
    }
  }

  public sendSelection(selectedIds: string[]): void {
    if (this.status !== "connected" || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return;
    }
    this.ws.send(JSON.stringify({ type: "selection_change", selected_ids: selectedIds }));
  }

  private handleMessage(msg: Record<string, any>): void {
    const type = msg.type;

    if (type === "room_snapshot") {
      this.setStatus("connected");
      this.collaborators.clear();

      if (Array.isArray(msg.active_clients)) {
        for (const client of msg.active_clients) {
          if (client.client_instance_id === this.clientInstanceId) continue;
          this.collaborators.set(client.client_instance_id, {
            clientInstanceId: client.client_instance_id,
            sessionId: client.session_id,
            userName: client.user_name || "Guest",
            role: client.role || "viewer",
            cursor: client.cursor ?? null,
            selectedIds: client.selected_ids ?? [],
            color: getCollaboratorColor(client.session_id || client.client_instance_id),
          });
        }
      }
      this.emitCollaborators();

      if (typeof msg.current_revision === "number" && this.callbacks.onRevisionGap) {
        this.callbacks.onRevisionGap(msg.current_revision);
      }

      if (this.callbacks.onRoomSnapshot && typeof msg.current_revision === "number") {
        const latestSim = msg.latest_simulation
          ? {
              runId: msg.latest_simulation.run_id,
              circuitRevision: msg.latest_simulation.circuit_revision,
              mode: msg.latest_simulation.mode,
              status: msg.latest_simulation.status,
              completedAt: msg.latest_simulation.completed_at,
              error: msg.latest_simulation.error,
            }
          : null;
        this.callbacks.onRoomSnapshot({
          currentRevision: msg.current_revision,
          latestSimulation: latestSim,
        });
      }
    } else if (type === "simulation_started") {
      if (this.callbacks.onSimulationStarted) {
        this.callbacks.onSimulationStarted({
          projectId: msg.project_id,
          circuitRevision: msg.circuit_revision,
          fingerprint: msg.fingerprint,
          mode: msg.mode,
          startedAt: msg.started_at,
          startedBy: msg.started_by,
        });
      }
    } else if (type === "simulation_completed") {
      if (this.callbacks.onSimulationCompleted) {
        this.callbacks.onSimulationCompleted({
          projectId: msg.project_id,
          runId: msg.run_id,
          circuitRevision: msg.circuit_revision,
          fingerprint: msg.fingerprint,
          mode: msg.mode,
          completedAt: msg.completed_at,
          summary: msg.summary,
        });
      }
    } else if (type === "simulation_failed") {
      if (this.callbacks.onSimulationFailed) {
        this.callbacks.onSimulationFailed({
          projectId: msg.project_id,
          runId: msg.run_id ?? null,
          circuitRevision: msg.circuit_revision,
          fingerprint: msg.fingerprint,
          mode: msg.mode,
          error: msg.error || { code: "SOLVER_ERROR", message: "Simulation failed" },
          failedAt: msg.failed_at,
        });
      }
    } else if (type === "presence_join") {
      if (msg.client_instance_id && msg.client_instance_id !== this.clientInstanceId) {
        this.collaborators.set(msg.client_instance_id, {
          clientInstanceId: msg.client_instance_id,
          sessionId: msg.session_id,
          userName: msg.user_name || "Guest",
          role: msg.role || "viewer",
          cursor: null,
          selectedIds: [],
          color: getCollaboratorColor(msg.session_id || msg.client_instance_id),
        });
        this.emitCollaborators();
      }
    } else if (type === "presence_leave") {
      if (msg.client_instance_id && this.collaborators.has(msg.client_instance_id)) {
        this.collaborators.delete(msg.client_instance_id);
        this.emitCollaborators();
      }
    } else if (type === "cursor_move") {
      const col = this.collaborators.get(msg.client_instance_id);
      if (col) {
        col.cursor = msg.position ?? null;
        this.emitCollaborators();
      }
    } else if (type === "selection_change") {
      const col = this.collaborators.get(msg.client_instance_id);
      if (col) {
        col.selectedIds = Array.isArray(msg.selected_ids) ? msg.selected_ids : [];
        this.emitCollaborators();
      }
    } else if (type === "revision_update") {
      if (typeof msg.current_revision === "number" && this.callbacks.onRevisionGap) {
        this.callbacks.onRevisionGap(msg.current_revision);
      }
    } else if (type === "pong") {
      // Heartbeat acknowledged
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.resetWatchdog();

    this.pingTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: "ping", client_time: performance.now() }));
      }
    }, CLIENT_PING_INTERVAL_MS);
  }

  private resetWatchdog(): void {
    if (this.watchdogTimer) {
      window.clearTimeout(this.watchdogTimer);
    }
    this.watchdogTimer = window.setTimeout(() => {
      // Server did not respond within 35 seconds watchdog timeout
      this.handleDisconnect();
    }, WATCHDOG_TIMEOUT_MS);
  }

  private stopHeartbeat(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.watchdogTimer) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    if (this.cursorThrottleTimer) {
      clearTimeout(this.cursorThrottleTimer);
      this.cursorThrottleTimer = null;
    }
  }

  private handleDisconnect(): void {
    this.cleanupSocket();
    this.collaborators.clear();
    this.emitCollaborators();
    this.setStatus("disconnected");

    if (this.isDisposed || !this.projectId) return;

    // Exponential backoff: 1s, 2s, 4s, up to 15s
    const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts), 15000);
    this.reconnectAttempts++;

    this.reconnectTimer = window.setTimeout(() => {
      if (!this.isDisposed && this.projectId) {
        void this.connect(this.projectId);
      }
    }, delay);
  }

  private cleanupSocket(): void {
    this.stopHeartbeat();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onclose = null;
      this.ws.onerror = null;
      try {
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
  }

  private setStatus(status: ConnectionStatus): void {
    if (this.status !== status) {
      this.status = status;
      this.callbacks.onStatusChange?.(status);
    }
  }

  private emitCollaborators(): void {
    this.callbacks.onCollaboratorsChange?.(this.getCollaborators());
  }
}
