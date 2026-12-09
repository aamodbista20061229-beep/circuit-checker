import React from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";

export const JunctionNode: React.FC<NodeProps> = ({ selected }) => {
  return (
    <div
      className="relative flex items-center justify-center rounded-full"
      style={{
        width: 14,
        height: 14,
        backgroundColor: selected ? "var(--accent-primary)" : "var(--text-primary)",
        border: "2px solid var(--bg-surface)",
        boxShadow: selected ? "0 0 0 2px var(--accent-muted)" : "none",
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
