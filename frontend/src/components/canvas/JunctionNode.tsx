import React from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";

export const JunctionNode: React.FC<NodeProps> = ({ selected, dragging }) => {
  const isDragging = Boolean(dragging);
  return (
    <div
      className="relative flex items-center justify-center rounded-full"
      data-testid="junction-node"
      data-dragging={isDragging ? "true" : "false"}
      style={{
        width: 14,
        height: 14,
        cursor: isDragging ? "grabbing" : "grab",
        backgroundColor: selected || isDragging ? "var(--accent-primary)" : "var(--text-primary)",
        border: "2px solid var(--bg-surface)",
        boxShadow: isDragging
          ? "0 8px 18px rgba(0, 0, 0, 0.45), 0 0 10px var(--accent-primary)"
          : selected
            ? "0 0 0 2px var(--accent-muted)"
            : "none",
        transform: isDragging ? "scale(1.25)" : "scale(1)",
        transformOrigin: "center center",
        transition: "transform 120ms cubic-bezier(0.2, 0, 0, 1), box-shadow 120ms cubic-bezier(0.2, 0, 0, 1)",
        zIndex: isDragging ? 50 : undefined,
      }}
    >
      <Handle
        type="source"
        position={Position.Top}
        id="junc"
        isConnectableStart
        isConnectableEnd
        style={{
          width: 0,
          height: 0,
          minWidth: 0,
          minHeight: 0,
          opacity: 0,
          top: "50%",
          left: "50%",
          transform: "translate(-50%, -50%)",
        }}
      />
    </div>
  );
};
