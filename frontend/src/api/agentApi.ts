/**
 * API client and WebSocket URL helpers for the Circuit Builder AI Agent.
 */

import { apiFetch } from "./client";
import type { CircuitDocument } from "../types/circuit";

export type AgentTaskStatus =
  | "pending"
  | "planning"
  | "executing"
  | "evaluating"
  | "review_pending"
  | "completed"
  | "failed"
  | "cancelled";

export interface AgentDiff {
  added_components: Array<{
    id: string;
    type: string;
    position: { x: number; y: number };
    rotation: number;
    properties: Record<string, any>;
  }>;
  modified_components: Array<{
    id: string;
    type: string;
    before_properties: Record<string, any>;
    after_properties: Record<string, any>;
    before_position?: { x: number; y: number };
    after_position?: { x: number; y: number };
    before_rotation?: number;
    after_rotation?: number;
  }>;
  removed_components: Array<{
    id: string;
    type: string;
  }>;
  added_wires: Array<{
    id: string;
    start: any;
    end: any;
  }>;
  removed_wires: Array<{
    id: string;
  }>;
  added_junctions: Array<{
    id: string;
    position: { x: number; y: number };
  }>;
  removed_junctions: Array<{
    id: string;
  }>;
}

export interface AgentTaskResponse {
  task_id: string;
  project_id?: string | null;
  status: AgentTaskStatus;
  goal: string;
  base_revision?: number | null;
  ticket?: string | null;
  plan?: any;
  summary?: string | null;
  diff?: AgentDiff | null;
  error_code?: string | null;
  error_message?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApplyAgentTaskResponse {
  task_id: string;
  status: string;
  resulting_doc?: CircuitDocument;
  revision?: number | null;
  summary: string;
}

export interface AgentEvent {
  id: string;
  task_id: string;
  sequence: number;
  event_type:
    | "task_started"
    | "task_resumed"
    | "step_started"
    | "plan_updated"
    | "agent_message"
    | "tool_called"
    | "tool_completed"
    | "validation_completed"
    | "simulation_completed"
    | "step_completed"
    | "task_completed"
    | "task_failed"
    | "task_cancelled";
  payload: Record<string, any>;
  created_at: string;
}

export async function createGuestAgentTask(
  circuit: CircuitDocument,
  goal: string,
): Promise<AgentTaskResponse> {
  return apiFetch<AgentTaskResponse>("/api/v1/agent/guest/tasks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ circuit, goal }),
  });
}

export async function getGuestAgentTask(
  taskId: string,
): Promise<AgentTaskResponse> {
  return apiFetch<AgentTaskResponse>(`/api/v1/agent/guest/tasks/${encodeURIComponent(taskId)}`);
}

export async function applyGuestAgentTask(
  taskId: string,
): Promise<ApplyAgentTaskResponse> {
  return apiFetch<ApplyAgentTaskResponse>(
    `/api/v1/agent/guest/tasks/${encodeURIComponent(taskId)}/apply`,
    {
      method: "POST",
    },
  );
}

export async function cancelGuestAgentTask(
  taskId: string,
): Promise<{ task_id: string; status: string }> {
  return apiFetch<{ task_id: string; status: string }>(
    `/api/v1/agent/guest/tasks/${encodeURIComponent(taskId)}/cancel`,
    {
      method: "POST",
    },
  );
}

export async function retryGuestAgentTask(
  taskId: string,
): Promise<AgentTaskResponse> {
  return apiFetch<AgentTaskResponse>(
    `/api/v1/agent/guest/tasks/${encodeURIComponent(taskId)}/retry`,
    {
      method: "POST",
    },
  );
}

export async function createProjectAgentTask(
  projectId: string,
  goal: string,
  baseRevision?: number,
): Promise<AgentTaskResponse> {
  return apiFetch<AgentTaskResponse>(
    `/api/v1/projects/${encodeURIComponent(projectId)}/agent/tasks`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ goal, base_revision: baseRevision }),
    },
  );
}

export async function getProjectAgentTask(
  projectId: string,
  taskId: string,
): Promise<AgentTaskResponse> {
  return apiFetch<AgentTaskResponse>(
    `/api/v1/projects/${encodeURIComponent(projectId)}/agent/tasks/${encodeURIComponent(taskId)}`,
  );
}

export async function applyProjectAgentTask(
  projectId: string,
  taskId: string,
): Promise<ApplyAgentTaskResponse> {
  return apiFetch<ApplyAgentTaskResponse>(
    `/api/v1/projects/${encodeURIComponent(projectId)}/agent/tasks/${encodeURIComponent(taskId)}/apply`,
    {
      method: "POST",
    },
  );
}

export async function cancelProjectAgentTask(
  projectId: string,
  taskId: string,
): Promise<{ task_id: string; status: string }> {
  return apiFetch<{ task_id: string; status: string }>(
    `/api/v1/projects/${encodeURIComponent(projectId)}/agent/tasks/${encodeURIComponent(taskId)}/cancel`,
    {
      method: "POST",
    },
  );
}

export async function retryProjectAgentTask(
  projectId: string,
  taskId: string,
): Promise<AgentTaskResponse> {
  return apiFetch<AgentTaskResponse>(
    `/api/v1/projects/${encodeURIComponent(projectId)}/agent/tasks/${encodeURIComponent(taskId)}/retry`,
    {
      method: "POST",
    },
  );
}

export function getAgentWsUrl(ticket: string, lastSeq: number = 0): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const host = window.location.host;
  return `${protocol}//${host}/api/v1/agent/ws?ticket=${encodeURIComponent(ticket)}&last_seq=${lastSeq}`;
}
