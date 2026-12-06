import { describe, expect, it } from "vitest";
import { getSmoothStepPath, Position } from "@xyflow/react";

function numbersInPath(path: string): number[] {
  return (path.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
}

describe("wire path", () => {
  it("starts and ends exactly on the handle points with offset 0", () => {
    const [path] = getSmoothStepPath({
      sourceX: 0,
      sourceY: 0,
      sourcePosition: Position.Right,
      targetX: 100,
      targetY: 100,
      targetPosition: Position.Left,
      borderRadius: 4,
      offset: 0,
    });
    const numbers = numbersInPath(path);

    expect(numbers.slice(0, 2)).toEqual([0, 0]);
    expect(numbers.slice(-2)).toEqual([100, 100]);
  });

  it("does not leave the default routing gap at the terminals", () => {
    const [path] = getSmoothStepPath({
      sourceX: 40,
      sourceY: 20,
      sourcePosition: Position.Right,
      targetX: 200,
      targetY: 20,
      targetPosition: Position.Left,
      borderRadius: 4,
      offset: 0,
    });
    const numbers = numbersInPath(path);

    expect(numbers.slice(0, 2)).toEqual([40, 20]);
    expect(numbers.slice(-2)).toEqual([200, 20]);
  });
});
