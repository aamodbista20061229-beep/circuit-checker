import React, { useState } from "react";
import type { CircuitComponent, Junction, WireConnection } from "../../types/circuit";
import type { CircuitGroup } from "../../types/project";
import type { ComponentParameters } from "../../types/workspace";
import { COMPONENT_CATALOG } from "../../data/componentCatalog";
import { ComponentPropertiesPanel } from "../properties/ComponentPropertiesPanel";
import { componentToDisplayParams } from "../../utils/circuitAdapter";

export interface ContextualInspectorProps {
  // Selection states
  selectedComponent?: CircuitComponent | null;
  selectedJunction?: Junction | null;
  selectedConnection?: WireConnection | null;
  selectedGroup?: CircuitGroup | null;
  selectedNodeIds: Set<string>;
  selectedEdgeIds: Set<string>;
  
  // Entire circuit context
  allComponents: CircuitComponent[];
  allJunctions: Junction[];
  allConnections: WireConnection[];
  allGroups: CircuitGroup[];

  // Component parameter editing
  currentParams?: ComponentParameters;
  onUpdateParams?: (params: ComponentParameters) => void;

  // Group actions
  onCreateGroup?: () => void;
  onUngroup?: (groupId: string) => void;
  onRenameGroup?: (groupId: string, newName: string) => void;
  onRemoveFromGroup?: (elementId: string) => void;

  // Deletion
  onDeleteSelected?: () => void;

  // Panel close
  onClose?: () => void;
  isPropertiesOpen?: boolean;
}

export const ContextualInspector: React.FC<ContextualInspectorProps> = ({
  selectedComponent,
  selectedJunction,
  selectedConnection,
  selectedGroup,
  selectedNodeIds,
  selectedEdgeIds,
  allComponents,
  allJunctions,
  allConnections,
  allGroups,
  currentParams,
  onUpdateParams,
  onCreateGroup,
  onUngroup,
  onRenameGroup,
  onDeleteSelected,
  onClose,
  isPropertiesOpen = true,
}) => {
  const [editingGroupName, setEditingGroupName] = useState<string | null>(null);
  const [groupNameInput, setGroupNameInput] = useState<string>("");

  const totalSelectedCount = selectedNodeIds.size + selectedEdgeIds.size;
  const isMultiSelection = totalSelectedCount > 1;

  // 1. Multi-selection inspector: Figma precision + MATLAB engineering information design
  if (isMultiSelection) {
    const selectedComps = allComponents.filter((c) => selectedNodeIds.has(c.id));
    const selectedJuncs = allJunctions.filter((j) => selectedNodeIds.has(j.id));
    const selectedWires = allConnections.filter((w) => selectedEdgeIds.has(w.id));

    // Check if the current selection exactly matches or belongs to a group
    const matchingGroup = allGroups.find(
      (g) =>
        g.memberIds.length === totalSelectedCount &&
        g.memberIds.every((id) => selectedNodeIds.has(id) || selectedEdgeIds.has(id)),
    );

    // Multi-selection parameter analysis (mixed values inspection)
    const distinctTypes = Array.from(new Set(selectedComps.map((c) => c.type)));
    const sameType = distinctTypes.length === 1 && selectedComps.length > 1;
    const sameUnits = sameType && new Set(selectedComps.map((c) => componentToDisplayParams(c).unit)).size === 1;
    const sameValues = sameType && new Set(selectedComps.map((c) => componentToDisplayParams(c).value)).size === 1;

    return (
      <div
        data-testid="contextual-inspector"
        className="w-full h-full flex flex-col select-none overflow-y-auto text-[11px]"
        style={{
          backgroundColor: "var(--bg-surface)",
          color: "var(--text-primary)",
        }}
      >
        {/* Compact Figma Header */}
        <div
          className="h-9 px-3 flex items-center justify-between border-b shrink-0"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[11px] font-semibold text-[var(--text-primary)]">Multiple Selection</span>
          </div>
          <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-[var(--bg-inset)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-semibold">
            {totalSelectedCount} items
          </span>
        </div>

        {/* Section 1: Breakdown Table */}
        <div className="border-b divide-y divide-[var(--border-subtle)]" style={{ borderColor: "var(--border-subtle)" }}>
          <div className="h-7 px-3 flex items-center text-[10px] uppercase font-semibold tracking-wider text-[var(--text-secondary)]">
            Selection Composition
          </div>
          <div className="px-3 py-1.5">
            <table className="w-full border-collapse text-[11px]">
              <tbody>
                <tr className="h-6 border-b border-[var(--border-subtle)]/40">
                  <td className="text-[var(--text-muted)] py-0.5">Components</td>
                  <td className="font-mono text-right text-[var(--text-primary)] py-0.5">{selectedComps.length}</td>
                </tr>
                <tr className="h-6 border-b border-[var(--border-subtle)]/40">
                  <td className="text-[var(--text-muted)] py-0.5">Junctions</td>
                  <td className="font-mono text-right text-[var(--text-primary)] py-0.5">{selectedJuncs.length}</td>
                </tr>
                <tr className="h-6">
                  <td className="text-[var(--text-muted)] py-0.5">Wires</td>
                  <td className="font-mono text-right text-[var(--text-primary)] py-0.5">{selectedWires.length}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Section 2: Shared Properties & Mixed Values */}
        {selectedComps.length > 0 && (
          <div className="border-b divide-y divide-[var(--border-subtle)]" style={{ borderColor: "var(--border-subtle)" }}>
            <div className="h-7 px-3 flex items-center text-[10px] uppercase font-semibold tracking-wider text-[var(--text-secondary)]">
              Shared Parameters
            </div>
            <div className="px-3 py-1.5">
              <table className="w-full border-collapse text-[11px]">
                <tbody>
                  <tr className="h-6 border-b border-[var(--border-subtle)]/40">
                    <td className="text-[var(--text-muted)] py-0.5">Type</td>
                    <td className="font-mono text-right text-[var(--text-primary)] py-0.5">
                      {sameType ? distinctTypes[0].toUpperCase() : "Mixed Types"}
                    </td>
                  </tr>
                  <tr className="h-6">
                    <td className="text-[var(--text-muted)] py-0.5">Value</td>
                    <td className="font-mono text-right text-[var(--text-secondary)] py-0.5">
                      {sameType && sameValues && sameUnits
                        ? `${componentToDisplayParams(selectedComps[0]).value} ${componentToDisplayParams(selectedComps[0]).unit}`
                        : "Mixed Values (Individual)"}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Section 3: Group Operations */}
        <div className="border-b divide-y divide-[var(--border-subtle)]" style={{ borderColor: "var(--border-subtle)" }}>
          <div className="h-7 px-3 flex items-center text-[10px] uppercase font-semibold tracking-wider text-[var(--text-secondary)]">
            Hierarchy
          </div>
          <div className="p-3">
            {matchingGroup ? (
              <button
                type="button"
                onClick={() => onUngroup?.(matchingGroup.id)}
                className="w-full py-1 px-2.5 rounded border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[11px] font-medium transition-colors text-center"
                data-testid="inspector-ungroup-btn"
              >
                Ungroup Selection ({matchingGroup.name})
              </button>
            ) : (
              <button
                type="button"
                onClick={onCreateGroup}
                className="w-full py-1 px-2.5 rounded border border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white hover:opacity-90 text-[11px] font-medium transition-opacity text-center"
                data-testid="inspector-create-group-btn"
              >
                Create Group (Ctrl+G)
              </button>
            )}
          </div>
        </div>

        {/* Section 4: Actions */}
        <div className="mt-auto p-3 border-t" style={{ borderColor: "var(--border-subtle)" }}>
          <button
            type="button"
            onClick={onDeleteSelected}
            className="w-full py-1 px-2.5 rounded border border-red-500/30 text-red-400 hover:bg-red-500/10 transition-colors text-[11px] font-medium text-center"
            data-testid="inspector-delete-btn"
          >
            Delete Selection (Delete)
          </button>
        </div>
      </div>
    );
  }

  // 2. Single group selected inspector
  if (selectedGroup) {
    const isEditing = editingGroupName === selectedGroup.id;
    return (
      <div
        data-testid="contextual-inspector"
        className="w-full h-full flex flex-col select-none overflow-y-auto text-[11px]"
        style={{
          backgroundColor: "var(--bg-surface)",
          color: "var(--text-primary)",
        }}
      >
        {/* Figma Header */}
        <div
          className="h-9 px-3 flex items-center justify-between border-b shrink-0"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          {isEditing ? (
            <input
              type="text"
              value={groupNameInput}
              onChange={(e) => setGroupNameInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  onRenameGroup?.(selectedGroup.id, groupNameInput.trim() || selectedGroup.name);
                  setEditingGroupName(null);
                } else if (e.key === "Escape") {
                  setEditingGroupName(null);
                }
              }}
              onBlur={() => {
                onRenameGroup?.(selectedGroup.id, groupNameInput.trim() || selectedGroup.name);
                setEditingGroupName(null);
              }}
              className="px-1.5 py-0.5 rounded bg-[var(--bg-inset)] border border-[var(--accent-primary)] text-[11px] font-medium outline-none flex-1 mr-2"
              autoFocus
            />
          ) : (
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[11px] font-semibold text-[var(--text-primary)] truncate">
                {selectedGroup.name}
              </span>
              <button
                type="button"
                onClick={() => {
                  setEditingGroupName(selectedGroup.id);
                  setGroupNameInput(selectedGroup.name);
                }}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-0.5"
                title="Rename Group"
              >
                <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                  <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                </svg>
              </button>
            </div>
          )}
          <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-[var(--bg-inset)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-semibold">
            Group
          </span>
        </div>

        {/* Group Properties Table */}
        <div className="border-b divide-y divide-[var(--border-subtle)]" style={{ borderColor: "var(--border-subtle)" }}>
          <div className="h-7 px-3 flex items-center text-[10px] uppercase font-semibold tracking-wider text-[var(--text-secondary)]">
            Group Details
          </div>
          <div className="px-3 py-1.5">
            <table className="w-full border-collapse text-[11px]">
              <tbody>
                <tr className="h-6 border-b border-[var(--border-subtle)]/40">
                  <td className="text-[var(--text-muted)] py-0.5">Identifier</td>
                  <td className="font-mono text-right text-[var(--text-secondary)] py-0.5 truncate">{selectedGroup.id}</td>
                </tr>
                <tr className="h-6 border-b border-[var(--border-subtle)]/40">
                  <td className="text-[var(--text-muted)] py-0.5">Member Count</td>
                  <td className="font-mono text-right text-[var(--text-primary)] py-0.5 font-semibold">
                    {selectedGroup.memberIds.length}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Membership List */}
        <div className="border-b divide-y divide-[var(--border-subtle)]" style={{ borderColor: "var(--border-subtle)" }}>
          <div className="h-7 px-3 flex items-center justify-between text-[10px] uppercase font-semibold tracking-wider text-[var(--text-secondary)]">
            <span>Members</span>
            <span className="font-mono text-[10px] text-[var(--text-muted)] lowercase">{selectedGroup.memberIds.length} elements</span>
          </div>
          <div className="p-2 space-y-1 max-h-48 overflow-y-auto">
            {selectedGroup.memberIds.map((id) => (
              <div
                key={id}
                className="px-2 py-1 rounded bg-[var(--bg-inset)] border border-[var(--border-subtle)] font-mono text-[10.5px] text-[var(--text-secondary)] flex items-center justify-between"
              >
                <span className="truncate">{id}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Group Actions */}
        <div className="p-3 space-y-2">
          <button
            type="button"
            onClick={() => onUngroup?.(selectedGroup.id)}
            className="w-full py-1 px-2.5 rounded border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[11px] font-medium transition-colors text-center"
            data-testid="inspector-ungroup-btn"
          >
            Ungroup (Ctrl+Shift+G)
          </button>
        </div>

        <div className="mt-auto p-3 border-t" style={{ borderColor: "var(--border-subtle)" }}>
          <button
            type="button"
            onClick={onDeleteSelected}
            className="w-full py-1 px-2.5 rounded border border-red-500/30 text-red-400 hover:bg-red-500/10 transition-colors text-[11px] font-medium text-center"
          >
            Delete Group Elements
          </button>
        </div>
      </div>
    );
  }

  // 3. Single component selected inspector: Delegate to ComponentPropertiesPanel
  if (selectedComponent) {
    const catalogItem = COMPONENT_CATALOG.find((c) => {
      const bType = selectedComponent.type;
      const map: Record<string, string> = {
        resistor: "RESISTOR",
        capacitor: "CAPACITOR",
        inductor: "INDUCTOR",
        dc_voltage_source: "DC_VOLTAGE_SOURCE",
        ac_voltage_source: "AC_VOLTAGE_SOURCE",
        dc_current_source: "DC_CURRENT_SOURCE",
        ac_current_source: "AC_CURRENT_SOURCE",
        switch: "SWITCH",
        ground: "GROUND",
      };
      return c.id === map[bType];
    });

    if (catalogItem && onUpdateParams && isPropertiesOpen) {
      return (
        <div data-testid="contextual-inspector" className="w-full h-full">
          <ComponentPropertiesPanel
            component={catalogItem}
            currentParams={currentParams || componentToDisplayParams(selectedComponent)}
            onUpdateParams={onUpdateParams}
            onClose={onClose || (() => {})}
          />
        </div>
      );
    }
  }

  // 4. Single junction selected inspector: MATLAB engineering layout
  if (selectedJunction) {
    return (
      <div
        data-testid="contextual-inspector"
        className="w-full h-full flex flex-col select-none overflow-y-auto text-[11px]"
        style={{
          backgroundColor: "var(--bg-surface)",
          color: "var(--text-primary)",
        }}
      >
        <div
          className="h-9 px-3 flex items-center justify-between border-b shrink-0"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[11px] font-semibold text-[var(--text-primary)]">Electrical Junction</span>
          </div>
          <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-[var(--bg-inset)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-semibold truncate max-w-[120px]">
            {selectedJunction.id}
          </span>
        </div>

        <div className="border-b divide-y divide-[var(--border-subtle)]" style={{ borderColor: "var(--border-subtle)" }}>
          <div className="h-7 px-3 flex items-center text-[10px] uppercase font-semibold tracking-wider text-[var(--text-secondary)]">
            Coordinates
          </div>
          <div className="px-3 py-1.5">
            <table className="w-full border-collapse text-[11px]">
              <tbody>
                <tr className="h-6 border-b border-[var(--border-subtle)]/40">
                  <td className="text-[var(--text-muted)] py-0.5">X Coordinate</td>
                  <td className="font-mono text-right text-[var(--text-primary)] py-0.5">
                    {selectedJunction.position ? `${Math.round(selectedJunction.position.x)} px` : "—"}
                  </td>
                </tr>
                <tr className="h-6">
                  <td className="text-[var(--text-muted)] py-0.5">Y Coordinate</td>
                  <td className="font-mono text-right text-[var(--text-primary)] py-0.5">
                    {selectedJunction.position ? `${Math.round(selectedJunction.position.y)} px` : "—"}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="border-b divide-y divide-[var(--border-subtle)]" style={{ borderColor: "var(--border-subtle)" }}>
          <div className="h-7 px-3 flex items-center text-[10px] uppercase font-semibold tracking-wider text-[var(--text-secondary)]">
            Topology
          </div>
          <div className="px-3 py-1.5">
            <table className="w-full border-collapse text-[11px]">
              <tbody>
                <tr className="h-6">
                  <td className="text-[var(--text-muted)] py-0.5">Equipotential Net</td>
                  <td className="font-mono text-right text-emerald-400 py-0.5">Valid Node</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-auto p-3 border-t" style={{ borderColor: "var(--border-subtle)" }}>
          <button
            type="button"
            onClick={onDeleteSelected}
            className="w-full py-1 px-2.5 rounded border border-red-500/30 text-red-400 hover:bg-red-500/10 transition-colors text-[11px] font-medium text-center"
          >
            Delete Junction (Delete)
          </button>
        </div>
      </div>
    );
  }

  // 5. Single wire connection selected inspector: MATLAB engineering layout
  if (selectedConnection) {
    const srcStr = selectedConnection.source.kind === "terminal"
      ? `${selectedConnection.source.component_id}.${selectedConnection.source.terminal_id}`
      : `Junction ${selectedConnection.source.junction_id}`;

    const tgtStr = selectedConnection.target.kind === "terminal"
      ? `${selectedConnection.target.component_id}.${selectedConnection.target.terminal_id}`
      : `Junction ${selectedConnection.target.junction_id}`;

    return (
      <div
        data-testid="contextual-inspector"
        className="w-full h-full flex flex-col select-none overflow-y-auto text-[11px]"
        style={{
          backgroundColor: "var(--bg-surface)",
          color: "var(--text-primary)",
        }}
      >
        <div
          className="h-9 px-3 flex items-center justify-between border-b shrink-0"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[11px] font-semibold text-[var(--text-primary)]">Wire Connection</span>
          </div>
          <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-[var(--bg-inset)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-semibold truncate max-w-[120px]">
            {selectedConnection.id}
          </span>
        </div>

        <div className="border-b divide-y divide-[var(--border-subtle)]" style={{ borderColor: "var(--border-subtle)" }}>
          <div className="h-7 px-3 flex items-center text-[10px] uppercase font-semibold tracking-wider text-[var(--text-secondary)]">
            Connection Endpoints
          </div>
          <div className="px-3 py-1.5">
            <table className="w-full border-collapse text-[11px]">
              <tbody>
                <tr className="h-6 border-b border-[var(--border-subtle)]/40">
                  <td className="text-[var(--text-muted)] py-0.5">Source</td>
                  <td className="font-mono text-right text-[var(--text-primary)] py-0.5 truncate max-w-[140px]">{srcStr}</td>
                </tr>
                <tr className="h-6">
                  <td className="text-[var(--text-muted)] py-0.5">Target</td>
                  <td className="font-mono text-right text-[var(--text-primary)] py-0.5 truncate max-w-[140px]">{tgtStr}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="border-b divide-y divide-[var(--border-subtle)]" style={{ borderColor: "var(--border-subtle)" }}>
          <div className="h-7 px-3 flex items-center text-[10px] uppercase font-semibold tracking-wider text-[var(--text-secondary)]">
            Geometry & Routing
          </div>
          <div className="px-3 py-1.5">
            <table className="w-full border-collapse text-[11px]">
              <tbody>
                <tr className="h-6 border-b border-[var(--border-subtle)]/40">
                  <td className="text-[var(--text-muted)] py-0.5">Routing Mode</td>
                  <td className="font-mono text-right text-[var(--text-secondary)] py-0.5">Orthogonal Manhattan</td>
                </tr>
                <tr className="h-6">
                  <td className="text-[var(--text-muted)] py-0.5">Waypoints</td>
                  <td className="font-mono text-right text-[var(--text-primary)] py-0.5">
                    {selectedConnection.waypoints.length} point{selectedConnection.waypoints.length === 1 ? "" : "s"}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-auto p-3 border-t" style={{ borderColor: "var(--border-subtle)" }}>
          <button
            type="button"
            onClick={onDeleteSelected}
            className="w-full py-1 px-2.5 rounded border border-red-500/30 text-red-400 hover:bg-red-500/10 transition-colors text-[11px] font-medium text-center"
          >
            Delete Wire (Delete)
          </button>
        </div>
      </div>
    );
  }

  // 6. Default / No selection: Minimal Restrained Empty State (No Circuit Overview dashboard)
  return (
    <div
      data-testid="contextual-inspector"
      className="w-full h-full flex flex-col select-none overflow-y-auto text-[11px]"
      style={{
        backgroundColor: "var(--bg-surface)",
        color: "var(--text-primary)",
      }}
    >
      <div
        className="h-9 px-3 flex items-center justify-between border-b shrink-0"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <span className="text-[11px] font-semibold text-[var(--text-primary)]">Properties</span>
        <span className="text-[10px] font-mono text-[var(--text-muted)]">No Selection</span>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-[var(--text-muted)]">
        <svg
          className="w-8 h-8 mb-2 opacity-30"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          <circle cx="12" cy="12" r="9" strokeDasharray="3 3" />
          <path d="M12 8v8M8 12h8" />
        </svg>
        <p className="text-[11px] font-medium text-[var(--text-secondary)]">No Element Selected</p>
        <p className="text-[10px] mt-1 max-w-[170px] leading-relaxed">
          Select a component, wire, junction, or group to inspect and edit its parameters.
        </p>
      </div>
    </div>
  );
};
