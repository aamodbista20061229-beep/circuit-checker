import React from "react";
import type { AgentDiff } from "../../api/agentApi";

export interface AgentDiffOverlayProps {
  diff: AgentDiff | null;
}

export const AgentDiffOverlay: React.FC<AgentDiffOverlayProps> = ({ diff }) => {
  if (!diff) return null;

  const hasChanges =
    diff.added_components.length > 0 ||
    diff.modified_components.length > 0 ||
    diff.removed_components.length > 0 ||
    diff.added_wires.length > 0 ||
    diff.removed_wires.length > 0;

  if (!hasChanges) return null;

  return (
    <div data-testid="agent-diff-overlay" className="pointer-events-none select-none z-20">
      {/* Added Components Ghost Previews */}
      {diff.added_components.map((comp) => {
        const x = comp.position?.x ?? 0;
        const y = comp.position?.y ?? 0;
        const isGround = comp.type === "ground";
        const width = isGround ? 40 : 80;
        const height = 40;

        return (
          <div
            key={`added-${comp.id}`}
            data-testid={`agent-ghost-added-${comp.id}`}
            className="absolute rounded border-2 border-dashed border-emerald-500 bg-emerald-500/15 flex flex-col items-center justify-center pointer-events-none transition-all shadow-sm"
            style={{
              left: x - width / 2,
              top: y - height / 2,
              width,
              height,
              transform: `rotate(${comp.rotation || 0}deg)`,
            }}
          >
            <span className="text-[10px] font-bold text-emerald-400 bg-emerald-950/80 px-1 py-0.2 rounded leading-tight shadow">
              +{comp.type.toUpperCase()}
            </span>
          </div>
        );
      })}

      {/* Modified Components Highlighting */}
      {diff.modified_components.map((comp) => {
        const pos = comp.after_position || comp.before_position || { x: 0, y: 0 };
        const isGround = comp.type === "ground";
        const width = isGround ? 40 : 80;
        const height = 40;

        return (
          <div
            key={`mod-${comp.id}`}
            data-testid={`agent-ghost-modified-${comp.id}`}
            className="absolute rounded border-2 border-dashed border-amber-500 bg-amber-500/15 flex flex-col items-center justify-center pointer-events-none shadow-sm"
            style={{
              left: pos.x - width / 2,
              top: pos.y - height / 2,
              width,
              height,
              transform: `rotate(${comp.after_rotation ?? comp.before_rotation ?? 0}deg)`,
            }}
          >
            <span className="text-[9px] font-bold text-amber-400 bg-amber-950/80 px-1 py-0.2 rounded leading-tight shadow">
              ~{comp.id}
            </span>
          </div>
        );
      })}

      {/* Removed Components Highlighting */}
      {diff.removed_components.map((comp) => (
        <div
          key={`rem-${comp.id}`}
          data-testid={`agent-ghost-removed-${comp.id}`}
          className="absolute"
        >
          {/* Tagged removal badge */}
        </div>
      ))}
    </div>
  );
};
