import { describe, it, expect } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useCircuitEditor } from "../useCircuitEditor";
import { createEmptyCircuitDocument } from "../../utils/circuitAdapter";

describe("useCircuitEditor - mutationVersion tracking and atomic replacement", () => {
  it("initializes mutationVersion monotonically starting at 1", () => {
    const { result } = renderHook(() => useCircuitEditor());
    expect(result.current.mutationVersion).toBe(1);
    expect(result.current.getMutationVersion()).toBe(1);
  });

  it("increments mutationVersion monotonically on commit", () => {
    const { result } = renderHook(() => useCircuitEditor());
    const v1 = result.current.getMutationVersion();

    act(() => {
      result.current.placeComponent("RESISTOR", { x: 100, y: 100 });
    });

    const v2 = result.current.getMutationVersion();
    expect(v2).toBeGreaterThan(v1);
    expect(v2).toBe(2);
  });

  it("increments mutationVersion monotonically on undo and redo (never rolls backwards)", () => {
    const { result } = renderHook(() => useCircuitEditor());
    
    act(() => {
      result.current.placeComponent("RESISTOR", { x: 100, y: 100 });
    });
    const vAfterAdd = result.current.getMutationVersion();
    expect(vAfterAdd).toBe(2);

    // Undo should increment mutationVersion to reflect state mutation
    act(() => {
      result.current.undo();
    });
    const vAfterUndo = result.current.getMutationVersion();
    expect(vAfterUndo).toBeGreaterThan(vAfterAdd);
    expect(vAfterUndo).toBe(3);

    // Redo should increment mutationVersion as well
    act(() => {
      result.current.redo();
    });
    const vAfterRedo = result.current.getMutationVersion();
    expect(vAfterRedo).toBeGreaterThan(vAfterUndo);
    expect(vAfterRedo).toBe(4);
  });

  it("increments mutationVersion monotonically on loadProject", () => {
    const { result } = renderHook(() => useCircuitEditor());
    const initialVersion = result.current.getMutationVersion();

    const newCircuit = createEmptyCircuitDocument();
    act(() => {
      result.current.loadProject(newCircuit, []);
    });

    const vAfterLoad = result.current.getMutationVersion();
    expect(vAfterLoad).toBeGreaterThan(initialVersion);
  });

  it("replaces document and increments mutationVersion if expected version matches", () => {
    const { result } = renderHook(() => useCircuitEditor());
    const expectedVersion = result.current.getMutationVersion();

    const targetCircuit = createEmptyCircuitDocument();
    let replaced = false;

    act(() => {
      replaced = result.current.replaceDocumentIfVersionMatches(
        expectedVersion,
        targetCircuit,
        []
      );
    });

    expect(replaced).toBe(true);
    expect(result.current.getMutationVersion()).toBeGreaterThan(expectedVersion);
    expect(result.current.circuit).toEqual(targetCircuit);
  });

  it("rejects document replacement and does NOT mutate if expected version does not match", () => {
    const { result } = renderHook(() => useCircuitEditor());
    const initialVersion = result.current.getMutationVersion();

    // User makes a concurrent edit
    act(() => {
      result.current.placeComponent("CAPACITOR", { x: 200, y: 200 });
    });

    const currentVersion = result.current.getMutationVersion();
    expect(currentVersion).toBeGreaterThan(initialVersion);

    const circuitBefore = result.current.circuit;
    const staleCircuit = createEmptyCircuitDocument();
    let replaced = false;

    // Attempting replacement using stale expected version
    act(() => {
      replaced = result.current.replaceDocumentIfVersionMatches(
        initialVersion, // Stale version!
        staleCircuit,
        []
      );
    });

    expect(replaced).toBe(false);
    expect(result.current.getMutationVersion()).toBe(currentVersion);
    expect(result.current.circuit).toBe(circuitBefore);
  });
});
