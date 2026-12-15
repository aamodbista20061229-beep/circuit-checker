import React, { useEffect, useRef, useState } from "react";
import { AgentActivityFeed } from "./AgentActivityFeed";
import type { UseAgentResult } from "../../hooks/useAgent";

export interface AgentPanelProps {
  agent: UseAgentResult;
  onClose: () => void;
}

const EXAMPLE_PROMPTS = [
  "Build a 10V voltage divider.",
  "Create an RC low-pass filter.",
  "Explain this circuit.",
  "Find and fix circuit errors.",
];

export const AgentPanel: React.FC<AgentPanelProps> = ({ agent, onClose }) => {
  const [promptInput, setPromptInput] = useState("");
  const [showActivityLog, setShowActivityLog] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof messagesEndRef.current?.scrollIntoView === "function") {
      messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [agent.messages, agent.events, agent.status]);

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!promptInput.trim() || agent.status === "planning" || agent.status === "executing") {
      return;
    }
    const goal = promptInput.trim();
    setPromptInput("");
    void agent.startTask(goal);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleChipClick = (promptText: string) => {
    if (agent.status === "planning" || agent.status === "executing") return;
    void agent.startTask(promptText);
  };

  const isRunning = agent.status === "planning" || agent.status === "executing";
  const isReviewPending = agent.status === "review_pending";

  const getStatusBadge = () => {
    switch (agent.status) {
      case "planning":
        return (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-500/20 text-blue-400 border border-blue-500/30">
            Planning
          </span>
        );
      case "executing":
        return (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/20 text-amber-400 border border-amber-500/30 animate-pulse">
            Running
          </span>
        );
      case "review_pending":
        return (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
            Review Pending
          </span>
        );
      case "completed":
        return (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
            Applied
          </span>
        );
      case "failed":
        return (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-red-500/20 text-red-400 border border-red-500/30">
            Failed
          </span>
        );
      case "cancelled":
        return (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-zinc-500/20 text-zinc-400 border border-zinc-500/30">
            Cancelled
          </span>
        );
      default:
        return (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-zinc-500/15 text-zinc-400">
            Ready
          </span>
        );
    }
  };

  const renderFormattedText = (text: string) => {
    if (!text) return null;
    const paragraphs = text.split(/\n\n+/);
    return (
      <div className="space-y-2">
        {paragraphs.map((p, idx) => {
          if (p.trim().startsWith("- ") || p.trim().startsWith("* ")) {
            const lines = p.split(/\n/).map((l) => l.replace(/^[-*]\s+/, "").trim());
            return (
              <ul key={idx} className="list-disc list-inside space-y-1 my-1 pl-1">
                {lines.map((line, lIdx) => (
                  <li key={lIdx} className="leading-relaxed">
                    {formatInline(line)}
                  </li>
                ))}
              </ul>
            );
          }
          return (
            <p key={idx} className="leading-relaxed">
              {formatInline(p)}
            </p>
          );
        })}
      </div>
    );
  };

  const formatInline = (str: string) => {
    const parts = str.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
    return parts.map((part, i) => {
      if (part.startsWith("`") && part.endsWith("`")) {
        return (
          <code
            key={i}
            className="px-1.5 py-0.5 mx-0.5 rounded text-[11px] font-mono bg-indigo-500/15 text-indigo-300 border border-indigo-500/25"
          >
            {part.slice(1, -1)}
          </code>
        );
      }
      if (part.startsWith("**") && part.endsWith("**")) {
        return (
          <strong key={i} className="font-semibold text-[var(--color-text-main)]">
            {part.slice(2, -2)}
          </strong>
        );
      }
      return part;
    });
  };

  return (
    <aside
      data-testid="agent-panel"
      className="w-full h-full flex flex-col bg-[var(--color-surface)] select-none overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 rounded-md bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 flex items-center justify-center text-white shadow-xs">
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2L14.4 7.6L20 10L14.4 12.4L12 18L9.6 12.4L4 10L9.6 7.6L12 2Z" />
            </svg>
          </div>
          <span className="font-semibold text-xs tracking-wide text-[var(--color-text-main)]">
            Circuit Assistant
          </span>
          {getStatusBadge()}
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded hover:bg-[var(--color-surface-hover)] text-[var(--color-text-subtle)] hover:text-[var(--color-text-main)] transition-colors"
          title="Close Assistant"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* Main Conversation Scroll Area */}
      <div className="flex-1 p-3.5 overflow-y-auto flex flex-col gap-3 select-text">
        {(!agent.messages || agent.messages.length === 0) && (
          <div className="my-auto flex flex-col items-center text-center px-2 py-4">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-500/20 via-purple-500/20 to-pink-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 mb-3 shadow-sm">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2L14.4 7.6L20 10L14.4 12.4L12 18L9.6 12.4L4 10L9.6 7.6L12 2Z" />
              </svg>
            </div>
            <h3 className="text-xs font-semibold text-[var(--color-text-main)] mb-1">
              How can I help with your circuit?
            </h3>
            <p className="text-[11px] text-[var(--color-text-subtle)] max-w-[260px] leading-relaxed mb-4">
              I can design new circuits, analyze behavior, and modify components autonomously.
            </p>

            <div className="w-full flex flex-col gap-1.5">
              <span className="text-[10px] font-medium text-[var(--color-text-subtle)] uppercase tracking-wider text-left pl-1">
                Suggested prompts
              </span>
              {EXAMPLE_PROMPTS.map((prompt, idx) => (
                <button
                  key={idx}
                  onClick={() => handleChipClick(prompt)}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-[var(--color-text-main)] bg-[var(--color-surface-subtle)] hover:bg-[var(--color-surface-hover)] border border-[var(--color-border-subtle)] transition-colors flex items-center justify-between group"
                >
                  <span className="truncate">{prompt}</span>
                  <span className="text-[var(--color-text-subtle)] opacity-0 group-hover:opacity-100 transition-opacity">
                    →
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Conversation Turns */}
        {agent.messages?.map((msg) => {
          if (msg.sender === "user") {
            return (
              <div
                key={msg.id}
                className="self-end max-w-[85%] rounded-2xl rounded-tr-xs bg-indigo-600/15 border border-indigo-500/25 p-3 text-xs text-[var(--color-text-main)] shadow-xs"
              >
                {msg.text}
              </div>
            );
          }

          // Assistant Message
          return (
            <div key={msg.id} className="w-full self-start flex flex-col gap-1.5 text-xs text-[var(--color-text-main)]">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold text-indigo-400">
                <span className="w-1.5 h-1.5 rounded-full bg-indigo-400" />
                <span>Assistant</span>
              </div>
              <div className="p-3 rounded-xl bg-[var(--color-surface-sunken)] border border-[var(--color-border-subtle)] leading-relaxed shadow-xs">
                {msg.text ? (
                  renderFormattedText(msg.text)
                ) : msg.status === "running" ? (
                  <div className="flex items-center gap-2 text-[var(--color-text-subtle)] py-1">
                    <span className="w-2 h-2 rounded-full bg-indigo-400 animate-ping" />
                    <span>Thinking and planning circuit actions...</span>
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}

        {/* Live Activity Feed / Execution Steps */}
        {agent.events.length > 0 && (
          <div className="mt-2 border-t border-[var(--color-border-subtle)] pt-2">
            <button
              onClick={() => setShowActivityLog((prev) => !prev)}
              className="flex items-center justify-between w-full text-[11px] font-medium text-[var(--color-text-subtle)] hover:text-[var(--color-text-main)] transition-colors py-1"
            >
              <span>Activity Steps ({agent.events.length})</span>
              <span>{showActivityLog ? "▲" : "▼"}</span>
            </button>
            {showActivityLog && (
              <div className="mt-1">
                <AgentActivityFeed events={agent.events} />
              </div>
            )}
          </div>
        )}

        {/* Error notification */}
        {agent.error && (
          <div className="p-3 rounded-xl bg-red-950/25 border border-red-500/35 text-xs text-red-200 flex flex-col gap-2 shadow-xs">
            <div className="flex items-center gap-1.5 font-semibold text-red-400">
              <span className="w-2 h-2 rounded-full bg-red-400" />
              <span>Execution Notice</span>
            </div>
            <p className="leading-relaxed text-[11px] text-red-300/90">{agent.error}</p>
            {agent.status === "failed" && agent.isRetryable && agent.canResume && (
              <div className="flex items-center gap-2 mt-1">
                <button
                  type="button"
                  onClick={agent.retryTask}
                  disabled={agent.isSubmitting}
                  className="py-1.5 px-3 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition-colors disabled:opacity-50 flex items-center gap-1.5 shadow-xs"
                >
                  <span>🔄</span>
                  <span>{agent.isSubmitting ? "Resuming..." : "Retry"}</span>
                </button>
              </div>
            )}
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Pre-commit Approval Gate */}
      {isReviewPending && (
        <div className="p-3 bg-[var(--color-surface-sunken)] border-t border-[var(--color-border-subtle)] flex flex-col gap-2 shadow-inner shrink-0">
          <div className="flex items-center gap-1.5 text-xs text-emerald-400 font-semibold">
            <span>✨</span>
            <span>Ghost preview active on canvas</span>
          </div>
          <div className="text-[11px] text-[var(--color-text-subtle)]">
            Inspect the proposed modifications on the schematic canvas. Click Apply to commit or Discard to cancel.
          </div>
          <div className="flex items-center gap-2 mt-1">
            <button
              onClick={agent.applyTask}
              disabled={agent.isSubmitting}
              className="flex-1 py-1.5 px-3 rounded text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors disabled:opacity-50 shadow-sm"
            >
              {agent.isSubmitting ? "Applying..." : "Apply Changes"}
            </button>
            <button
              onClick={agent.discardTask}
              disabled={agent.isSubmitting}
              className="py-1.5 px-3 rounded text-xs font-semibold bg-[var(--color-surface-subtle)] hover:bg-[var(--color-surface-hover)] text-[var(--color-text-muted)] border border-[var(--color-border-subtle)] transition-colors"
            >
              Discard
            </button>
          </div>
        </div>
      )}

      {/* Message Composer Area */}
      <div className="p-3 border-t border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] shrink-0">
        {isRunning ? (
          <div className="flex items-center justify-between p-2 rounded-lg bg-[var(--color-surface-sunken)] border border-amber-500/30">
            <span className="text-xs text-amber-300 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
              Autonomous agent running...
            </span>
            <button
              onClick={agent.cancelTask}
              className="py-1 px-2.5 rounded text-xs font-medium bg-red-600/20 hover:bg-red-600/30 text-red-400 border border-red-500/30 transition-colors"
            >
              Stop
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-2">
            <div className="relative rounded-xl bg-[var(--color-surface-sunken)] border border-[var(--color-border-subtle)] focus-within:border-indigo-500/60 transition-colors">
              <textarea
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask Circuit Assistant to build or modify a circuit... (e.g. Build a voltage divider)"
                rows={2}
                className="w-full text-xs p-2.5 pr-14 bg-transparent text-[var(--color-text-main)] placeholder-[var(--color-text-subtle)] focus:outline-none resize-none"
              />
              <div className="absolute right-2 bottom-2">
                <button
                  type="submit"
                  disabled={!promptInput.trim() || agent.isSubmitting}
                  className="py-1 px-2.5 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white transition-colors disabled:opacity-40 disabled:hover:bg-indigo-600 shadow-xs flex items-center gap-1"
                >
                  <span>{agent.isSubmitting ? "Starting..." : "Run"}</span>
                </button>
              </div>
            </div>
            <div className="flex items-center justify-between px-1">
              <span className="text-[10px] text-[var(--color-text-subtle)] opacity-70">
                Enter to send, Shift+Enter for newline
              </span>
            </div>
          </form>
        )}
      </div>
    </aside>
  );
};
