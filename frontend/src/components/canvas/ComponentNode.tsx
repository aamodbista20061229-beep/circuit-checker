import React, { useEffect } from "react";
import { Handle, Position, useUpdateNodeInternals, type NodeProps } from "@xyflow/react";
import type { CircuitComponent } from "../../types/circuit";
import { getComponentDimensions, getTerminalOffsets, toCatalogType } from "../../utils/circuitAdapter";
import type { Position as Point } from "../../types/circuit";
import { SchematicSymbol } from "../symbols/SchematicSymbols";
import { MathFormattedText } from "../../utils/mathTypography";

type HandleSide = "left" | "right" | "top" | "bottom";

const SIDE_TO_POSITION: Record<HandleSide, Position> = {
  left: Position.Left,
  right: Position.Right,
  top: Position.Top,
  bottom: Position.Bottom,
};

function getHandleSide(offset: Point): HandleSide {
  if (offset.x < 0) return "left";
  if (offset.x > 0) return "right";
  if (offset.y < 0) return "top";
  return "bottom";
}

export const ComponentNode: React.FC<NodeProps> = ({ id, data, selected, dragging }) => {
  const { component, labelSide = "bottom" } = data as {
    component: CircuitComponent;
    labelSide?: "top" | "bottom" | "left" | "right";
  };
  const rotation = component.visual?.rotation ?? 0;
  const updateNodeInternals = useUpdateNodeInternals();

  const { width, height } = getComponentDimensions(component.type, rotation);
  const baseDimensions = getComponentDimensions(component.type, 0);
  const terminalOffsets = getTerminalOffsets(component.type, rotation);

  useEffect(() => {
    updateNodeInternals(id);
  }, [id, rotation, width, height, updateNodeInternals]);

  const isDragging = Boolean(dragging);

  return (
    <div
      className="relative select-none"
      data-testid={`component-node-${component.id}`}
      data-dragging={isDragging ? "true" : "false"}
      style={{
        width,
        height,
        cursor: isDragging ? "grabbing" : "grab",
        outline: isDragging
          ? "1.5px solid var(--accent-primary)"
          : selected
            ? "1px solid var(--accent-primary)"
            : "none",
        outlineOffset: 2,
        borderRadius: 6,
        backgroundColor: isDragging
          ? "var(--bg-elevated)"
          : selected
            ? "var(--accent-muted)"
            : "transparent",
        boxShadow: isDragging
          ? "var(--shadow-drag, 0 14px 28px -4px rgba(0, 0, 0, 0.55), 0 0 16px rgba(0, 194, 178, 0.35))"
          : selected
            ? "0 0 8px rgba(0, 194, 178, 0.12)"
            : "none",
        transform: isDragging ? "scale(1.03)" : "scale(1)",
        transformOrigin: "center center",
        transition: "transform 120ms cubic-bezier(0.2, 0, 0, 1), box-shadow 120ms cubic-bezier(0.2, 0, 0, 1), background-color 120ms cubic-bezier(0.2, 0, 0, 1)",
        zIndex: isDragging ? 50 : undefined,
      }}
    >
      {/*
        The symbol keeps its authored 80x40 (or 40x40 ground) size and is
        rotated about the node centre. The outer wrapper only changes its
        measured box so React Flow places handles on the rotated lead tips.
      */}
      <div
        className="absolute pointer-events-none"
        style={{
          left: "50%",
          top: "50%",
          width: baseDimensions.width,
          height: baseDimensions.height,
          transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
          transformOrigin: "center center",
        }}
      >
        <SchematicSymbol
          type={toCatalogType(component.type)}
          className="w-full h-full"
        />
      </div>

      {component.terminals.map((terminal, index) => {
        const offset = terminalOffsets[index];
        if (!offset) return null;
        return (
          <Handle
            key={terminal.id}
            type="source"
            position={SIDE_TO_POSITION[getHandleSide(offset)]}
            id={terminal.id}
            isConnectableStart
            isConnectableEnd
            style={{
              width: 9,
              height: 9,
              background: "var(--accent-primary)",
              border: "2px solid var(--bg-surface)",
            }}
          />
        );
      })}

      {component.visual?.label_visible !== false && (
        <span
          className={`absolute text-[10px] font-mono font-semibold leading-none whitespace-nowrap transition-all duration-100 ${selected ? "pointer-events-auto" : "pointer-events-none"
            }`}
          style={{
            color: "var(--text-primary)",
            paintOrder: "stroke fill",
            WebkitTextStroke: "3px var(--bg-canvas)",
            ...(labelSide === "right"
              ? { left: "100%", marginLeft: 6, top: "50%", transform: "translateY(-50%)" }
              : labelSide === "left"
                ? { right: "100%", marginRight: 6, top: "50%", transform: "translateY(-50%)" }
                : labelSide === "top"
                  ? { bottom: "100%", marginBottom: 4, left: "50%", transform: "translateX(-50%)" }
                  : { top: "100%", marginTop: 4, left: "50%", transform: "translateX(-50%)" }),
          }}
        >
          <span data-testid="component-node-designator">
            <MathFormattedText text={component.designator} />
          </span>
        </span>
      )}
    </div>
  );
};
