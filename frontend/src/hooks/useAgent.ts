/**
 * React hook managing AI Agent state, task lifecycle, WebSocket event streaming,
 * and live schematic canvas preview overlay.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { CircuitDocument } from "../types/circuit";
import {
  applyGuestAgentTask,
  applyProjectAgentTask,
  cancelGuestAgentTask,
  cancelProjectAgentTask,
  createGuestAgentTask,
  createProjectAgentTask,
  getAgentWsUrl,
  retryGuestAgentTask,
  retryProjectAgentTask,
  type AgentDiff,
  type AgentEvent,
  type AgentTaskStatus,
} from "../api/agentApi";

export interface ChatMessage {
  id: string;
  sender: "user" | "assistant";
  text: string;
  timestamp: number;
  status?: "running" | "completed" | "error";
  isReadOnly?: boolean;
  diff?: AgentDiff | null;
}

export function hasDiffChanges(diff?: AgentDiff | null): boolean {
  if (!diff) return false;
  return (
    (diff.added_components?.length ?? 0) > 0 ||
    (diff.modified_components?.length ?? 0) > 0 ||
    (diff.removed_components?.length ?? 0) > 0 ||
    (diff.added_wires?.length ?? 0) > 0 ||
    (diff.removed_wires?.length ?? 0) > 0 ||
    (diff.added_junctions?.length ?? 0) > 0 ||
    (diff.removed_junctions?.length ?? 0) > 0
  );
}

export interface UseAgentOptions {
  projectId?: string | null;
  currentCircuit: CircuitDocument;
  onApplyChanges: (resultingDoc: CircuitDocument, summary: string) => Promise<void> | void;
}

export interface UseAgentResult {
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  status: AgentTaskStatus | "idle";
  taskId: string | null;
  messages: ChatMessage[];
  events: AgentEvent[];
  previewDiff: AgentDiff | null;
  validationFindings: any[];
  simulationSummary: any | null;
  error: string | null;
  isRetryable: boolean;
  canResume: boolean;
  isSubmitting: boolean;
  startTask: (goal: string) => Promise<void>;
  retryTask: () => Promise<void>;
  cancelTask: () => Promise<void>;
  applyTask: () => Promise<void>;
  discardTask: () => void;
  clearHistory: () => void;
}

export function useAgent({
  projectId,
  currentCircuit,
  onApplyChanges,
}: UseAgentOptions): UseAgentResult {
  const [isOpen, setIsOpen] = useState(false);
  const [status, setStatus] = useState<AgentTaskStatus | "idle">("idle");
  const [taskId, setTaskId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [previewDiff, setPreviewDiff] = useState<AgentDiff | null>(null);
  const [validationFindings, setValidationFindings] = useState<any[]>([]);
  const [simulationSummary, setSimulationSummary] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRetryable, setIsRetryable] = useState(false);
  const [canResume, setCanResume] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const pingIntervalRef = useRef<number | null>(null);
  const currentCircuitRef = useRef(currentCircuit);
  currentCircuitRef.current = currentCircuit;

  const cleanupWs = useCallback(() => {
    if (pingIntervalRef.current) {
      clearInterval(pingIntervalRef.current);
      pingIntervalRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.onerror = null;
      wsRef.current.onmessage = null;
      wsRef.current.close();
      wsRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupWs();
    };
  }, [cleanupWs]);

  const connectWs = useCallback((ticket: string) => {
    cleanupWs();
    const url = getAgentWsUrl(ticket, 0);
    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onopen = () => {
      pingIntervalRef.current = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "ping" }));
        }
      }, 15000);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === "pong") return;

        const agentEvt = msg as AgentEvent;
        if (!agentEvt.event_type) return;

        setEvents((prev) => {
          if (prev.some((e) => e.sequence === agentEvt.sequence)) {
            return prev;
          }
          return [...prev, agentEvt];
        });

        // Handle specific event transitions
        switch (agentEvt.event_type) {
          case "task_started":
          case "task_resumed":
          case "step_started":
            setStatus("executing");
            setError(null);
            break;
          case "agent_message":
            if (agentEvt.payload?.text) {
              setMessages((prev) => {
                const copy = [...prev];
                const lastIdx = copy.map((m) => m.sender).lastIndexOf("assistant");
                if (lastIdx >= 0) {
                  const existing = copy[lastIdx];
                  copy[lastIdx] = {
                    ...existing,
                    text: existing.text
                      ? `${existing.text}\n\n${agentEvt.payload.text}`
                      : agentEvt.payload.text,
                  };
                }
                return copy;
              });
            }
            break;
          case "validation_completed":
            if (agentEvt.payload?.diagnostics) {
              setValidationFindings(agentEvt.payload.diagnostics);
            }
            break;
          case "simulation_completed":
            setSimulationSummary(agentEvt.payload);
            break;
          case "task_completed": {
            const diff = agentEvt.payload?.diff;
            const hasChanges = hasDiffChanges(diff);
            const summary = agentEvt.payload?.summary || "";

            if (hasChanges) {
              setStatus("review_pending");
              setPreviewDiff(diff);
            } else {
              // Read-only / informational request (e.g. "Explain this circuit")
              setStatus("completed");
              setPreviewDiff(null);
            }

            if (agentEvt.payload?.validation?.diagnostics) {
              setValidationFindings(agentEvt.payload.validation.diagnostics);
            }

            setMessages((prev) => {
              const copy = [...prev];
              const lastIdx = copy.map((m) => m.sender).lastIndexOf("assistant");
              if (lastIdx >= 0) {
                const existing = copy[lastIdx];
                copy[lastIdx] = {
                  ...existing,
                  text: existing.text || summary || "Task completed.",
                  status: "completed",
                  isReadOnly: !hasChanges,
                  diff: hasChanges ? diff : null,
                };
              }
              return copy;
            });

            cleanupWs();
            break;
          }
          case "task_failed":
            setStatus("failed");
            setError(agentEvt.payload?.error || "Agent task failed");
            setIsRetryable(agentEvt.payload?.is_retryable ?? false);
            setCanResume(agentEvt.payload?.can_resume ?? false);
            setMessages((prev) => {
              const copy = [...prev];
              const lastIdx = copy.map((m) => m.sender).lastIndexOf("assistant");
              if (lastIdx >= 0) {
                const existing = copy[lastIdx];
                copy[lastIdx] = {
                  ...existing,
                  text: existing.text || agentEvt.payload?.error || "Task failed",
                  status: "error",
                };
              }
              return copy;
            });
            cleanupWs();
            break;
          case "task_cancelled":
            setStatus("cancelled");
            setMessages((prev) => {
              const copy = [...prev];
              const lastIdx = copy.map((m) => m.sender).lastIndexOf("assistant");
              if (lastIdx >= 0) {
                const existing = copy[lastIdx];
                copy[lastIdx] = {
                  ...existing,
                  text: existing.text || "Task cancelled by user.",
                  status: "completed",
                };
              }
              return copy;
            });
            cleanupWs();
            break;
          default:
            break;
        }
      } catch (err) {
        console.warn("Failed to parse agent event:", err);
      }
    };

    ws.onerror = (err) => {
      console.warn("Agent WebSocket error:", err);
    };

    ws.onclose = () => {
      if (pingIntervalRef.current) {
        clearInterval(pingIntervalRef.current);
        pingIntervalRef.current = null;
      }
    };
  }, [cleanupWs]);

  const startTask = useCallback(async (goal: string) => {
    if (!goal.trim()) return;

    setIsSubmitting(true);
    setError(null);
    setIsRetryable(false);
    setCanResume(false);
    setEvents([]);
    setPreviewDiff(null);
    setValidationFindings([]);
    setSimulationSummary(null);
    setStatus("planning");

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      sender: "user",
      text: goal.trim(),
      timestamp: Date.now(),
    };
    const assistantMsg: ChatMessage = {
      id: `assistant-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      sender: "assistant",
      text: "",
      timestamp: Date.now(),
      status: "running",
    };
    setMessages((prev) => [...prev, userMsg, assistantMsg]);

    try {
      let resp;
      if (projectId) {
        resp = await createProjectAgentTask(projectId, goal);
      } else {
        resp = await createGuestAgentTask(currentCircuitRef.current, goal);
      }

      setTaskId(resp.task_id);
      setStatus(resp.status);

      if (resp.ticket) {
        connectWs(resp.ticket);
      }
    } catch (err: any) {
      setError(err?.message || "Failed to start agent task");
      setStatus("failed");
    } finally {
      setIsSubmitting(false);
    }
  }, [projectId, connectWs]);

  const cancelTask = useCallback(async () => {
    if (!taskId) return;
    try {
      if (projectId) {
        await cancelProjectAgentTask(projectId, taskId);
      } else {
        await cancelGuestAgentTask(taskId);
      }
      setStatus("cancelled");
      cleanupWs();
    } catch (err: any) {
      console.warn("Failed to cancel agent task:", err);
    }
  }, [projectId, taskId, cleanupWs]);

  const retryTask = useCallback(async () => {
    if (!taskId) return;
    setIsSubmitting(true);
    setError(null);
    setStatus("executing");

    setMessages((prev) => {
      const copy = [...prev];
      const lastIdx = copy.map((m) => m.sender).lastIndexOf("assistant");
      if (lastIdx >= 0) {
        copy[lastIdx] = {
          ...copy[lastIdx],
          status: "running",
        };
      }
      return copy;
    });

    try {
      let resp;
      if (projectId) {
        resp = await retryProjectAgentTask(projectId, taskId);
      } else {
        resp = await retryGuestAgentTask(taskId);
      }

      setStatus(resp.status);
      if (resp.ticket) {
        connectWs(resp.ticket);
      }
    } catch (err: any) {
      setError(err?.message || "Failed to resume agent task");
      setStatus("failed");
    } finally {
      setIsSubmitting(false);
    }
  }, [projectId, taskId, connectWs]);

  const applyTask = useCallback(async () => {
    if (!taskId) return;
    setIsSubmitting(true);
    try {
      let resp;
      if (projectId) {
        resp = await applyProjectAgentTask(projectId, taskId);
      } else {
        resp = await applyGuestAgentTask(taskId);
      }

      if (resp.resulting_doc) {
        await onApplyChanges(resp.resulting_doc, resp.summary);
      }
      setPreviewDiff(null);
      setStatus("completed");
      setMessages((prev) => {
        const copy = [...prev];
        const lastIdx = copy.map((m) => m.sender).lastIndexOf("assistant");
        if (lastIdx >= 0) {
          copy[lastIdx] = {
            ...copy[lastIdx],
            status: "completed",
          };
        }
        return copy;
      });
    } catch (err: any) {
      setError(err?.message || "Failed to apply changes");
    } finally {
      setIsSubmitting(false);
    }
  }, [projectId, taskId, onApplyChanges]);

  const discardTask = useCallback(() => {
    setPreviewDiff(null);
    setStatus("idle");
    setTaskId(null);
    setEvents([]);
    setError(null);
    cleanupWs();
  }, [cleanupWs]);

  const clearHistory = useCallback(() => {
    setMessages([]);
    setEvents([]);
    setPreviewDiff(null);
    setStatus("idle");
    setTaskId(null);
    setError(null);
    cleanupWs();
  }, [cleanupWs]);

  return {
    isOpen,
    setIsOpen,
    status,
    taskId,
    messages,
    events,
    previewDiff,
    validationFindings,
    simulationSummary,
    error,
    isRetryable,
    canResume,
    isSubmitting,
    startTask,
    retryTask,
    cancelTask,
    applyTask,
    discardTask,
    clearHistory,
  };
}
