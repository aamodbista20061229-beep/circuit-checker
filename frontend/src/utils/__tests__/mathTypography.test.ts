import { describe, it, expect } from "vitest";
import {
  parseSubscriptIdentifier,
  formatDesignatorUnicode,
  formatMathUnicode,
  getStandardUnitText,
} from "../mathTypography";

describe("mathTypography utilities", () => {
  it("parses component identifiers into base and subscripts correctly", () => {
    expect(parseSubscriptIdentifier("R1")).toEqual({ base: "R", sub: "1" });
    expect(parseSubscriptIdentifier("C12")).toEqual({ base: "C", sub: "12" });
    expect(parseSubscriptIdentifier("VAC1")).toEqual({ base: "VAC", sub: "1" });
    expect(parseSubscriptIdentifier("SW1")).toEqual({ base: "SW", sub: "1" });
    expect(parseSubscriptIdentifier("Vin")).toEqual({ base: "V", sub: "in" });
    expect(parseSubscriptIdentifier("Vout")).toEqual({ base: "V", sub: "out" });
    expect(parseSubscriptIdentifier("Iload")).toEqual({ base: "I", sub: "load" });
    expect(parseSubscriptIdentifier("C_filt")).toEqual({ base: "C", sub: "filt" });
    expect(parseSubscriptIdentifier("Ground")).toEqual({ base: "Ground" });
  });

  it("converts designator identifiers to clean Unicode subscripts", () => {
    expect(formatDesignatorUnicode("R1")).toBe("R₁");
    expect(formatDesignatorUnicode("C2")).toBe("C₂");
    expect(formatDesignatorUnicode("L12")).toBe("L₁₂");
    expect(formatDesignatorUnicode("Vin")).toBe("Vᵢₙ");
    expect(formatDesignatorUnicode("Vout")).toBe("Vₒᵤₜ");
    expect(formatDesignatorUnicode("SW1")).toBe("SW₁");
  });

  it("formats engineering units with proper unicode superscripts and greek symbols", () => {
    expect(formatMathUnicode("V/s^2")).toBe("V/s²");
    expect(formatMathUnicode("A/s2")).toBe("A/s²");
    expect(formatMathUnicode("W/s^2")).toBe("W/s²");
    expect(formatMathUnicode("omega = 2*pi*f")).toBe("ω = 2*π*f");
    expect(formatMathUnicode("delta t")).toBe("Δt");
  });

  it("cleans standard unit text for export", () => {
    expect(getStandardUnitText("V/s^2")).toBe("V/s²");
    expect(getStandardUnitText("A/s2")).toBe("A/s²");
    expect(getStandardUnitText("V")).toBe("V");
    expect(getStandardUnitText("A")).toBe("A");
  });
});
