import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { AgentDiffOverlay } from "../AgentDiffOverlay";
import type { AgentDiff } from "../../../api/agentApi";

describe("AgentDiffOverlay", () => {
  it("renders nothing when diff is null", () => {
    const { container } = render(<AgentDiffOverlay diff={null} />);
    expect(container.firstChild).toBeNull();
  });

  it("renders nothing when diff has no changes", () => {
    const emptyDiff: AgentDiff = {
      added_components: [],
      modified_components: [],
      removed_components: [],
      added_wires: [],
      removed_wires: [],
      added_junctions: [],
      removed_junctions: [],
    };
    const { container } = render(<AgentDiffOverlay diff={emptyDiff} />);
    expect(container.firstChild).toBeNull();
  });

  it("renders ghost preview for added, modified, and removed components", () => {
    const diff: AgentDiff = {
      added_components: [
        { id: "R1", type: "resistor", position: { x: 100, y: 150 }, rotation: 0, properties: { resistance: 1000 } },
      ],
      modified_components: [
        {
          id: "R2",
          type: "resistor",
          before_properties: { resistance: 1000 },
          after_properties: { resistance: 2000 },
          before_position: { x: 200, y: 250 },
          after_position: { x: 200, y: 250 },
          before_rotation: 0,
          after_rotation: 0,
        },
      ],
      removed_components: [
        { id: "C1", type: "capacitor" },
      ],
      added_wires: [
        { id: "w1", start: { x: 100, y: 150 }, end: { x: 200, y: 250 } },
      ],
      removed_wires: [
        { id: "w2" },
      ],
      added_junctions: [],
      removed_junctions: [],
    };

    render(<AgentDiffOverlay diff={diff} />);

    expect(screen.getByTestId("agent-diff-overlay")).toBeDefined();
    expect(screen.getByTestId("agent-ghost-added-R1")).toBeDefined();
    expect(screen.getByText(/RESISTOR/i)).toBeDefined();

    expect(screen.getByTestId("agent-ghost-modified-R2")).toBeDefined();
    expect(screen.getByText(/R2/i)).toBeDefined();

    expect(screen.getByTestId("agent-ghost-removed-C1")).toBeDefined();
  });
});
