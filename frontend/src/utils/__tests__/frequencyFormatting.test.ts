import { describe, it, expect } from "vitest";
import {
  parseFrequencyString,
  parseFrequencyToHz,
  formatFrequency,
} from "../frequencyFormatting";

describe("frequencyFormatting", () => {
  describe("parseFrequencyString", () => {
    it("parses pure numbers without units as Hz", () => {
      expect(parseFrequencyString("60")).toEqual({
        valid: true,
        frequencyHz: 60,
        warning: undefined,
      });
      expect(parseFrequencyString("1000")).toEqual({
        valid: true,
        frequencyHz: 1000,
        warning: undefined,
      });
      expect(parseFrequencyString("2.5e3")).toEqual({
        valid: true,
        frequencyHz: 2500,
        warning: undefined,
      });
    });

    it("parses frequencies with Hz units (case insensitive, optional spaces)", () => {
      expect(parseFrequencyString("50 Hz")).toEqual({
        valid: true,
        frequencyHz: 50,
        warning: undefined,
      });
      expect(parseFrequencyString("500hz")).toEqual({
        valid: true,
        frequencyHz: 500,
        warning: undefined,
      });
      expect(parseFrequencyString("  120  HZ  ")).toEqual({
        valid: true,
        frequencyHz: 120,
        warning: undefined,
      });
    });

    it("parses kHz and k prefixes correctly", () => {
      expect(parseFrequencyString("1 kHz")).toEqual({
        valid: true,
        frequencyHz: 1000,
        warning: undefined,
      });
      expect(parseFrequencyString("2.5khz")).toEqual({
        valid: true,
        frequencyHz: 2500,
        warning: undefined,
      });
      expect(parseFrequencyString("10k")).toEqual({
        valid: true,
        frequencyHz: 10000,
        warning: undefined,
      });
    });

    it("parses MHz and M prefixes correctly", () => {
      expect(parseFrequencyString("1 MHz")).toEqual({
        valid: true,
        frequencyHz: 1000000,
        warning: undefined,
      });
      expect(parseFrequencyString("10.7mhz")).toEqual({
        valid: true,
        frequencyHz: 10700000,
        warning: undefined,
      });
      expect(parseFrequencyString("2.4M")).toEqual({
        valid: true,
        frequencyHz: 2400000,
        warning: undefined,
      });
    });

    it("parses GHz and G prefixes correctly", () => {
      expect(parseFrequencyString("1 GHz")).toEqual({
        valid: true,
        frequencyHz: 1000000000,
        warning: undefined,
      });
      expect(parseFrequencyString("2.4ghz")).toEqual({
        valid: true,
        frequencyHz: 2400000000,
        warning: undefined,
      });
      expect(parseFrequencyString("5G")).toEqual({
        valid: true,
        frequencyHz: 5000000000,
        warning: undefined,
      });
    });

    it("emits a soft warning for frequencies > 1 THz without failing", () => {
      const res = parseFrequencyString("2000 GHz");
      expect(res.valid).toBe(true);
      expect(res.frequencyHz).toBe(2e12);
      expect(res.warning).toContain("1 THz");
    });

    it("rejects empty or whitespace-only strings", () => {
      expect(parseFrequencyString("").valid).toBe(false);
      expect(parseFrequencyString("   ").valid).toBe(false);
    });

    it("rejects non-positive numbers (0, negative)", () => {
      const resZero = parseFrequencyString("0 Hz");
      expect(resZero.valid).toBe(false);
      expect(resZero.error).toContain("strictly positive");

      const resNeg = parseFrequencyString("-100 kHz");
      expect(resNeg.valid).toBe(false);
      expect(resNeg.error).toContain("strictly positive");
    });

    it("rejects non-numeric and malformed strings", () => {
      expect(parseFrequencyString("abc").valid).toBe(false);
      expect(parseFrequencyString("100 apples").valid).toBe(false);
      expect(parseFrequencyString("100 kHz extra").valid).toBe(false);
      expect(parseFrequencyString("NaN").valid).toBe(false);
    });

    it("rejects unsupported frequency units", () => {
      const res = parseFrequencyString("100 rad/s");
      expect(res.valid).toBe(false);
      expect(res.error).toContain("Invalid frequency format");
    });
  });

  describe("parseFrequencyToHz", () => {
    it("returns numeric Hz on valid input and null on invalid", () => {
      expect(parseFrequencyToHz("1 kHz")).toBe(1000);
      expect(parseFrequencyToHz("invalid")).toBeNull();
      expect(parseFrequencyToHz("-50")).toBeNull();
    });
  });

  describe("formatFrequency", () => {
    it("returns dash for invalid or non-positive values", () => {
      expect(formatFrequency(null)).toBe("—");
      expect(formatFrequency(undefined)).toBe("—");
      expect(formatFrequency(0)).toBe("—");
      expect(formatFrequency(-100)).toBe("—");
      expect(formatFrequency(NaN)).toBe("—");
    });

    it("formats Hz range (< 1 kHz)", () => {
      expect(formatFrequency(60)).toBe("60 Hz");
      expect(formatFrequency(500)).toBe("500 Hz");
      expect(formatFrequency(999)).toBe("999 Hz");
      expect(formatFrequency(12.5)).toBe("12.5 Hz");
    });

    it("formats kHz range (1 kHz to < 1 MHz)", () => {
      expect(formatFrequency(1000)).toBe("1 kHz");
      expect(formatFrequency(2500)).toBe("2.5 kHz");
      expect(formatFrequency(455000)).toBe("455 kHz");
    });

    it("formats MHz range (1 MHz to < 1 GHz)", () => {
      expect(formatFrequency(1000000)).toBe("1 MHz");
      expect(formatFrequency(10700000)).toBe("10.7 MHz");
    });

    it("formats GHz range (>= 1 GHz)", () => {
      expect(formatFrequency(1000000000)).toBe("1 GHz");
      expect(formatFrequency(2400000000)).toBe("2.4 GHz");
    });
  });
});
