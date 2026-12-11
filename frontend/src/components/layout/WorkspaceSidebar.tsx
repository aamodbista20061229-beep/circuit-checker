import React, { useState, useRef } from "react";
import type { CircuitComponent, Junction, WireConnection } from "../../types/circuit";
import type { CircuitGroup } from "../../types/project";
import { componentToDisplayParams } from "../../utils/circuitAdapter";
import { MathFormattedText } from "../../utils/mathTypography";
import {
  ContextMenu,
  ContextMenuItem,
  buildComponentMenuItems,
  buildJunctionMenuItems,
  buildWireMenuItems,
  buildMultiSelectionMenuItems,
} from "../canvas/ContextMenu";

interface WorkspaceSidebarProps {
  placedComponents: CircuitComponent[];
  junctions?: Junction[];
  connections?: WireConnection[];
  groups?: CircuitGroup[];
  selectedComponentId?: string | null;
  selectedNodeIds?: Set<string>;
  selectedEdgeIds?: Set<string>;
  selectedGroupId?: string | null;
  onSelectPlacedComponent?: (id: string, shiftKey?: boolean) => void;
  onSelectJunction?: (id: string, shiftKey?: boolean) => void;
  onSelectConnection?: (id: string, shiftKey?: boolean) => void;
  onSelectGroup?: (groupId: string, shiftKey?: boolean) => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  onOpenComponentBrowser?: () => void;
  onOpenProperties?: (componentId: string) => void;
  onRotateComponent?: (id: string, angleDegrees: number) => void;
  onDeleteComponent?: (id: string) => void;
  onDeleteJunction?: (id: string) => void;
  onDeleteConnection?: (id: string) => void;
  onCreateGroup?: () => void;
  onUngroup?: (groupId?: string) => void;
  onRenameGroup?: (groupId: string, newName: string) => void;
  onDeleteSelected?: () => void;
}

const COMPONENT_TYPE_LABELS: Record<string, string> = {
  resistor: "Resistor",
  capacitor: "Capacitor",
  inductor: "Inductor",
  dc_voltage_source: "DC Voltage Source",
  ac_voltage_source: "AC Voltage Source",
  dc_current_source: "DC Current Source",
  ac_current_source: "AC Current Source",
  switch: "Switch",
  ground: "Ground",
};

function formatComponentType(type: string): string {
  return COMPONENT_TYPE_LABELS[type] ?? type;
}

function formatComponentValue(comp: CircuitComponent): string {
  if (comp.type === "ground") return "0 V (Ref)";
  const p = componentToDisplayParams(comp);
  if (comp.type === "ac_voltage_source" || comp.type === "ac_current_source") {
    const ph = p.phase !== undefined ? p.phase : 0;
    return `${p.value} ${p.unit} ∠ ${ph}°`;
  }
  return `${p.value} ${p.unit}`;
}

export const WorkspaceSidebar: React.FC<WorkspaceSidebarProps> = ({
  placedComponents = [],
  junctions = [],
  connections = [],
  groups = [],
  selectedComponentId,
  selectedNodeIds = new Set(),
  selectedEdgeIds = new Set(),
  selectedGroupId,
  onSelectPlacedComponent,
  onSelectJunction,
  onSelectConnection,
  onSelectGroup,
  onOpenComponentBrowser,
  onOpenProperties,
  onRotateComponent,
  onDeleteComponent,
  onDeleteJunction,
  onDeleteConnection,
  onCreateGroup,
  onUngroup,
  onRenameGroup,
  onDeleteSelected,
}) => {
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    items: ContextMenuItem[];
  } | null>(null);
  const contextMenuAnchorRef = useRef<HTMLElement | null>(null);

  const totalElements = placedComponents.length + junctions.length + connections.length;
  const isMultiSelection = (selectedNodeIds?.size ?? 0) + (selectedEdgeIds?.size ?? 0) > 1;

  return (
    <div
      role="region"
      aria-label="Workspace Tree"
      className="w-full h-full flex flex-col border-r select-none overflow-hidden"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
        color: "var(--text-primary)",
      }}
      data-testid="workspace-sidebar-container"
    >
      {/* Figma / VS Codium Style Header: Compact 36px height */}
      <div
        className="h-9 px-3 border-b flex items-center justify-between shrink-0"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            Layers
          </span>
          {totalElements > 0 && (
            <span
              data-testid="workspace-count-badge"
              className="px-1.5 py-0.2 rounded font-mono text-[9px] font-semibold"
              style={{
                backgroundColor: "var(--bg-inset)",
                color: "var(--text-muted)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              {totalElements}
            </span>
          )}
        </div>
      </div>

      {/* Layers Content */}
      <div className="flex-1 flex flex-col min-h-0 overflow-y-auto">
        {totalElements === 0 ? (
          <div className="flex-1 flex flex-col justify-center items-center p-6 text-center">
            <div
              className="w-9 h-9 rounded-[var(--radius-card)] flex items-center justify-center border mb-2.5"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-subtle)",
                color: "var(--accent-primary)",
              }}
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="6" rx="1.5" />
                <rect x="3" y="14" width="18" height="6" rx="1.5" />
                <circle cx="7" cy="7" r="1" fill="currentColor" stroke="none" />
                <circle cx="7" cy="17" r="1" fill="currentColor" stroke="none" />
              </svg>
            </div>
            <h4 className="text-[11.5px] font-semibold text-[var(--text-primary)]">
              Empty Schematic
            </h4>
            <p className="text-[10.5px] mt-1 leading-relaxed text-[var(--text-muted)] max-w-[180px]">
              Press <kbd className="px-1 py-0.2 rounded bg-[var(--bg-inset)] border text-[9px] font-mono">/</kbd> to browse and place components.
            </p>
            {onOpenComponentBrowser && (
              <button
                type="button"
                onClick={onOpenComponentBrowser}
                className="mt-3 px-2.5 py-1 rounded text-[11px] font-medium border border-[var(--border-subtle)] bg-[var(--bg-inset)] hover:border-[var(--border-strong)] transition-colors"
              >
                Browse Components
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {/* Groups Section */}
            {groups.length > 0 && (
              <div>
                <div
                  className="px-3 py-1 text-[9.5px] font-semibold uppercase tracking-wider flex items-center justify-between"
                  style={{ backgroundColor: "var(--bg-inset)", color: "var(--text-muted)" }}
                >
                  <span>Groups ({groups.length})</span>
                </div>
                {groups.map((grp) => {
                  const isGrpSelected = selectedGroupId === grp.id;
                  return (
                    <button
                      key={grp.id}
                      type="button"
                      onClick={(e) => onSelectGroup?.(grp.id, e.shiftKey)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        contextMenuAnchorRef.current = e.currentTarget;
                        onSelectGroup?.(grp.id, false);
                        const items: ContextMenuItem[] = [
                          {
                            id: "group-rename",
                            label: "Rename Group",
                            shortcut: "F2",
                            onSelect: () => {
                              const newName = window.prompt("Rename group:", grp.name);
                              if (newName && newName.trim()) {
                                onRenameGroup?.(grp.id, newName.trim());
                              }
                            },
                          },
                          {
                            id: "group-ungroup",
                            label: "Ungroup",
                            shortcut: "Ctrl+Shift+G",
                            onSelect: () => onUngroup?.(grp.id),
                          },
                          {
                            id: "group-delete",
                            label: "Delete Group",
                            shortcut: "Del",
                            danger: true,
                            onSelect: () => onDeleteSelected?.(),
                          },
                        ];
                        setContextMenu({ x: e.clientX, y: e.clientY, items });
                      }}
                      className="w-full px-3 py-1.5 text-left flex items-center justify-between gap-2 text-[11px] transition-colors cursor-pointer select-none"
                      style={{
                        backgroundColor: isGrpSelected ? "var(--bg-elevated)" : undefined,
                        boxShadow: isGrpSelected ? "inset 2px 0 0 0 var(--accent-primary)" : undefined,
                      }}
                      data-testid={`workspace-group-${grp.id}`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <svg className="w-3 h-3 shrink-0 text-[var(--accent-primary)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <rect x="3" y="3" width="18" height="18" rx="2" strokeDasharray="3 3" />
                        </svg>
                        <span className="font-medium truncate text-[11px] text-[var(--text-primary)]">
                          {grp.name}
                        </span>
                      </div>
                      <span className="text-[9.5px] font-mono text-[var(--text-muted)] shrink-0">
                        {grp.memberIds.length} items
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Components Section */}
            {placedComponents.length > 0 && (
              <div>
                <div
                  className="px-3 py-1 grid grid-cols-[48px_1fr_auto] gap-2 text-[9.5px] font-semibold uppercase tracking-wider shrink-0"
                  style={{ backgroundColor: "var(--bg-inset)", color: "var(--text-muted)" }}
                >
                  <span>Ref</span>
                  <span>Type</span>
                  <span className="text-right">Value</span>
                </div>
                {placedComponents.map((comp) => {
                  const isSelected =
                    comp.id === selectedComponentId ||
                    selectedNodeIds.has(comp.id);

                  return (
                    <button
                      key={comp.id}
                      type="button"
                      onClick={(e) => onSelectPlacedComponent?.(comp.id, e.shiftKey)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        contextMenuAnchorRef.current = e.currentTarget;

                        if (isMultiSelection && selectedNodeIds?.has(comp.id)) {
                          const items = buildMultiSelectionMenuItems({
                            onCreateGroup,
                            onUngroup: () => onUngroup?.(),
                            onDeleteSelected: () => onDeleteSelected?.(),
                          });
                          setContextMenu({ x: e.clientX, y: e.clientY, items });
                          return;
                        }

                        onSelectPlacedComponent?.(comp.id, false);
                        const items = buildComponentMenuItems({
                          onEditParameters: () => onOpenProperties?.(comp.id),
                          onRotateCW: () => onRotateComponent?.(comp.id, 90),
                          onRotateCCW: () => onRotateComponent?.(comp.id, -90),
                          onDelete: () => onDeleteComponent?.(comp.id),
                        });
                        setContextMenu({ x: e.clientX, y: e.clientY, items });
                      }}
                      className="w-full px-3 py-1.5 text-left grid grid-cols-[48px_1fr_auto] items-center gap-2 text-[11px] transition-colors cursor-pointer select-none"
                      style={{
                        backgroundColor: isSelected ? "var(--bg-elevated)" : undefined,
                        boxShadow: isSelected ? "inset 2px 0 0 0 var(--accent-primary)" : undefined,
                      }}
                      data-testid={`workspace-item-${comp.designator}`}
                    >
                      <span
                        className="px-1 py-0.2 rounded font-mono text-[10px] font-bold border inline-block w-fit"
                        style={{
                          backgroundColor: isSelected ? "var(--accent-muted)" : "var(--bg-inset)",
                          borderColor: isSelected ? "var(--accent-primary)" : "var(--border-subtle)",
                          color: isSelected ? "var(--accent-primary)" : "var(--text-primary)",
                        }}
                      >
                        <MathFormattedText text={comp.designator} />
                      </span>
                      <span
                        className="truncate text-[11px]"
                        style={{
                          color: isSelected ? "var(--text-primary)" : "var(--text-secondary)",
                          fontWeight: isSelected ? 600 : 400,
                        }}
                      >
                        {formatComponentType(comp.type)}
                      </span>
                      <span
                        className="font-mono text-[10.5px] font-medium text-right truncate"
                        style={{
                          color: isSelected ? "var(--accent-primary)" : "var(--text-muted)",
                        }}
                      >
                        {formatComponentValue(comp)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Junctions Section (if any) */}
            {junctions.length > 0 && (
              <div>
                <div
                  className="px-3 py-1 text-[9.5px] font-semibold uppercase tracking-wider flex items-center justify-between"
                  style={{ backgroundColor: "var(--bg-inset)", color: "var(--text-muted)" }}
                >
                  <span>Junctions ({junctions.length})</span>
                </div>
                {junctions.map((j) => {
                  const isSelected = selectedNodeIds.has(j.id);
                  return (
                    <button
                      key={j.id}
                      type="button"
                      onClick={(e) => onSelectJunction?.(j.id, e.shiftKey)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        contextMenuAnchorRef.current = e.currentTarget;

                        if (isMultiSelection && selectedNodeIds?.has(j.id)) {
                          const items = buildMultiSelectionMenuItems({
                            onCreateGroup,
                            onUngroup: () => onUngroup?.(),
                            onDeleteSelected: () => onDeleteSelected?.(),
                          });
                          setContextMenu({ x: e.clientX, y: e.clientY, items });
                          return;
                        }

                        onSelectJunction?.(j.id, false);
                        const items = buildJunctionMenuItems({
                          onDelete: () => onDeleteJunction?.(j.id),
                        });
                        setContextMenu({ x: e.clientX, y: e.clientY, items });
                      }}
                      className="w-full px-3 py-1 text-left flex items-center justify-between gap-2 text-[11px] cursor-pointer"
                      style={{
                        backgroundColor: isSelected ? "var(--bg-elevated)" : undefined,
                        boxShadow: isSelected ? "inset 2px 0 0 0 var(--accent-primary)" : undefined,
                      }}
                      data-testid={`workspace-junction-${j.id}`}
                    >
                      <span className="font-mono text-[10.5px] text-[var(--text-secondary)]">
                        {j.id}
                      </span>
                      {j.position && (
                        <span className="font-mono text-[9.5px] text-[var(--text-muted)]">
                          ({Math.round(j.position.x)}, {Math.round(j.position.y)})
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Wires Section (if any) */}
            {connections.length > 0 && (
              <div>
                <div
                  className="px-3 py-1 text-[9.5px] font-semibold uppercase tracking-wider flex items-center justify-between"
                  style={{ backgroundColor: "var(--bg-inset)", color: "var(--text-muted)" }}
                >
                  <span>Wires ({connections.length})</span>
                </div>
                {connections.map((w) => {
                  const isSelected = selectedEdgeIds.has(w.id);
                  return (
                    <button
                      key={w.id}
                      type="button"
                      onClick={(e) => onSelectConnection?.(w.id, e.shiftKey)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        contextMenuAnchorRef.current = e.currentTarget;

                        if (isMultiSelection && selectedEdgeIds?.has(w.id)) {
                          const items = buildMultiSelectionMenuItems({
                            onCreateGroup,
                            onUngroup: () => onUngroup?.(),
                            onDeleteSelected: () => onDeleteSelected?.(),
                          });
                          setContextMenu({ x: e.clientX, y: e.clientY, items });
                          return;
                        }

                        onSelectConnection?.(w.id, false);
                        const items = buildWireMenuItems({
                          onInsertJunction: () => {},
                          onDelete: () => onDeleteConnection?.(w.id),
                        });
                        setContextMenu({ x: e.clientX, y: e.clientY, items });
                      }}
                      className="w-full px-3 py-1 text-left flex items-center justify-between gap-2 text-[11px] cursor-pointer"
                      style={{
                        backgroundColor: isSelected ? "var(--bg-elevated)" : undefined,
                        boxShadow: isSelected ? "inset 2px 0 0 0 var(--accent-primary)" : undefined,
                      }}
                      data-testid={`workspace-wire-${w.id}`}
                    >
                      <span className="font-mono text-[10.5px] text-[var(--text-secondary)]">
                        {w.id}
                      </span>
                      <span className="text-[9.5px] text-[var(--text-muted)]">
                        {w.waypoints.length > 0 ? `${w.waypoints.length} waypoints` : "direct"}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={(restoreFocus?: boolean) => {
            const anchor = contextMenuAnchorRef.current;
            setContextMenu(null);
            if (restoreFocus && anchor && anchor.isConnected && typeof anchor.focus === "function") {
              anchor.focus();
            }
          }}
          anchorElement={contextMenuAnchorRef.current}
        />
      )}
    </div>
  );
};
