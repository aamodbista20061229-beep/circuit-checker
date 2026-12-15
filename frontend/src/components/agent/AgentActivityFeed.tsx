import React from "react";
import type { AgentEvent } from "../../api/agentApi";

export interface AgentActivityFeedProps {
  events: AgentEvent[];
}

function formatToolName(toolName: string, args?: any): string {
  switch (toolName) {
    case "add_component":
      return `Added ${args?.type ? args.type.toUpperCase() : "component"} (${args?.id || ""})`;
    case "modify_component":
      return `Modified ${args?.id || "component"}`;
    case "delete_component":
      return `Deleted ${args?.id || "component"}`;
    case "connect_terminals":
    case "add_connection":
      return `Connected terminals ${args?.source_terminal || ""} → ${args?.target_terminal || ""}`;
    case "delete_connection":
      return `Removed wire connection`;
    case "add_ground":
      return `Placed ground reference`;
    case "validate_circuit":
      return `Validated electrical rules`;
    case "simulate_circuit":
      return `Simulated circuit ${args?.mode ? `(${args.mode.toUpperCase()})` : ""}`;
    default:
      return toolName.replace(/_/g, " ");
  }
}

export const AgentActivityFeed: React.FC<AgentActivityFeedProps> = ({ events }) => {
  if (events.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-1.5 overflow-y-auto max-h-[220px] pr-1 select-text text-xs">
      {events.map((evt) => {
        switch (evt.event_type) {
          case "tool_called":
            return (
              <div
                key={evt.id || evt.sequence}
                className="text-[11px] font-mono text-[var(--color-text-subtle)] flex items-center gap-1.5 pl-2 border-l-2 border-blue-500/40 py-0.5"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-pulse" />
                <span className="text-blue-400 font-medium">
                  {formatToolName(evt.payload?.tool_name, evt.payload?.arguments)}
                </span>
              </div>
            );

          case "tool_completed": {
            const isError = evt.payload?.status === "error";
            return (
              <div
                key={evt.id || evt.sequence}
                className={`text-[11px] font-mono flex items-center justify-between pl-2 border-l-2 py-0.5 ${
                  isError ? "border-red-500 text-red-400" : "border-emerald-500/60 text-[var(--color-text-muted)]"
                }`}
              >
                <span className="flex items-center gap-1.5 truncate">
                  <span>{isError ? "✗" : "✓"}</span>
                  <span>{formatToolName(evt.payload?.tool_name)}</span>
                </span>
                <span className="text-[10px] opacity-60 ml-2 shrink-0">{evt.payload?.duration_ms}ms</span>
              </div>
            );
          }

          case "validation_completed": {
            const isValid = evt.payload?.is_valid;
            return (
              <div
                key={evt.id || evt.sequence}
                className={`p-2 rounded text-xs border my-1 ${
                  isValid
                    ? "bg-emerald-950/20 border-emerald-500/30 text-emerald-300"
                    : "bg-amber-950/20 border-amber-500/30 text-amber-300"
                }`}
              >
                <div className="font-semibold flex items-center gap-1">
                  <span>{isValid ? "✓" : "⚠"}</span>
                  <span>Electrical Validation: {isValid ? "Passed" : "Issues Detected"}</span>
                </div>
                {evt.payload?.diagnostics && evt.payload.diagnostics.length > 0 && (
                  <ul className="mt-1 list-disc list-inside text-[11px] opacity-90">
                    {evt.payload.diagnostics.slice(0, 3).map((d: any, idx: number) => (
                      <li key={idx}>{d.message || d.code}</li>
                    ))}
                  </ul>
                )}
              </div>
            );
          }

          case "simulation_completed":
            return (
              <div
                key={evt.id || evt.sequence}
                className="p-2 rounded text-xs bg-indigo-950/20 border border-indigo-500/30 text-indigo-300 my-1"
              >
                <div className="font-semibold flex items-center gap-1">
                  <span>📊</span>
                  <span>Simulation Verified</span>
                </div>
                {evt.payload?.node_voltages && (
                  <div className="mt-1 text-[11px] font-mono grid grid-cols-2 gap-1 opacity-90">
                    {Object.entries(evt.payload.node_voltages).slice(0, 4).map(([node, v]) => (
                      <div key={node}>
                        V({node}): {Number(v).toFixed(2)}V
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );

          default:
            return null;
        }
      })}
    </div>
  );
};
