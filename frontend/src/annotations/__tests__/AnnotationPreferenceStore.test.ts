import { beforeEach, describe, expect, it } from "vitest";
import {
  LocalStorageAnnotationPreferenceStore,
  createDefaultPreferences,
  type AnnotationPreferences,
} from "../AnnotationPreferenceStore";

describe("LocalStorageAnnotationPreferenceStore", () => {
  let store: LocalStorageAnnotationPreferenceStore;

  beforeEach(() => {
    window.localStorage.clear();
    store = new LocalStorageAnnotationPreferenceStore();
  });

  it("returns null when no preferences are stored", () => {
    expect(store.load("circuit_1")).toBeNull();
  });

  it("saves and loads preferences round-trip", () => {
    const prefs: AnnotationPreferences = {
      ...createDefaultPreferences(),
      globalVisible: false,
      components: {
        r1: { voltage: true, current: true, power: false },
      },
      wires: {
        w1: { current: true },
      },
      junctions: {
        j1: { voltage: true, nodeName: true },
      },
      nodeNames: {
        "r1:t0": {
          anchor: "r1:t0",
          memberTerminals: ["r1:t0", "v1:t1"],
          name: "V_IN",
        },
      },
    };

    store.save("circuit_1", prefs);
    const loaded = store.load("circuit_1");

    expect(loaded).toEqual(prefs);
  });

  it("isolates preferences between different circuits", () => {
    const prefs1: AnnotationPreferences = {
      ...createDefaultPreferences(),
      globalVisible: true,
      components: { r1: { voltage: true } },
    };
    const prefs2: AnnotationPreferences = {
      ...createDefaultPreferences(),
      globalVisible: false,
      components: { r2: { current: true } },
    };

    store.save("circuit_1", prefs1);
    store.save("circuit_2", prefs2);

    expect(store.load("circuit_1")?.components.r1?.voltage).toBe(true);
    expect(store.load("circuit_1")?.components.r2).toBeUndefined();

    expect(store.load("circuit_2")?.components.r2?.current).toBe(true);
    expect(store.load("circuit_2")?.components.r1).toBeUndefined();
  });

  it("handles corrupted JSON gracefully", () => {
    window.localStorage.setItem("cb_annotation_prefs_corrupt", "not a json string {{{");
    expect(store.load("corrupt")).toBeNull();
  });

  it("clears stored preferences", () => {
    const prefs = createDefaultPreferences();
    store.save("circuit_to_clear", prefs);
    expect(store.load("circuit_to_clear")).not.toBeNull();

    store.clear("circuit_to_clear");
    expect(store.load("circuit_to_clear")).toBeNull();
  });
});
