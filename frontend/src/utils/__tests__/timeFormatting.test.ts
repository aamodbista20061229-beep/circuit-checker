import { describe, it, expect } from "vitest";
import { formatTimeSeconds, parseTimeString } from "../timeFormatting";

describe("timeFormatting", () => {
  describe("formatTimeSeconds", () => {
    it("formats seconds >= 1 s", () => {
      expect(formatTimeSeconds(1.5)).toBe("1.5 s");
      expect(formatTimeSeconds(2)).toBe("2 s");
    });

    it("formats milliseconds", () => {
      expect(formatTimeSeconds(0.01)).toBe("10 ms");
      expect(formatTimeSeconds(0.005)).toBe("5 ms");
      expect(formatTimeSeconds(0.1234)).toBe("123.4 ms");
    });

    it("formats microseconds", () => {
      expect(formatTimeSeconds(1e-4)).toBe("100 µs");
      expect(formatTimeSeconds(2.5e-5)).toBe("25 µs");
    });

    it("formats nanoseconds and picoseconds", () => {
      expect(formatTimeSeconds(5e-9)).toBe("5 ns");
      expect(formatTimeSeconds(100e-12)).toBe("100 ps");
    });

    it("handles zero and non-positive safely", () => {
      expect(formatTimeSeconds(0)).toBe("0 s");
      expect(formatTimeSeconds(-1)).toBe("0 s");
      expect(formatTimeSeconds(NaN)).toBe("0 s");
    });
  });

  describe("parseTimeString", () => {
    it("parses seconds", () => {
      const res = parseTimeString("1.5 s");
      expect(res.valid).toBe(true);
      expect(res.timeSeconds).toBe(1.5);
    });

    it("parses milliseconds", () => {
      const res = parseTimeString("10 ms");
      expect(res.valid).toBe(true);
      expect(res.timeSeconds).toBeCloseTo(0.01, 9);
    });

    it("parses microseconds (us, µs, μs)", () => {
      expect(parseTimeString("100 us").timeSeconds).toBeCloseTo(1e-4, 9);
      expect(parseTimeString("50 µs").timeSeconds).toBeCloseTo(5e-5, 9);
      expect(parseTimeString("25 μs").timeSeconds).toBeCloseTo(2.5e-5, 9);
    });

    it("parses nanoseconds and picoseconds", () => {
      expect(parseTimeString("10 ns").timeSeconds).toBeCloseTo(1e-8, 12);
      expect(parseTimeString("500 ps").timeSeconds).toBeCloseTo(5e-10, 15);
    });

    it("parses numbers without unit as seconds", () => {
      const res = parseTimeString("0.05");
      expect(res.valid).toBe(true);
      expect(res.timeSeconds).toBe(0.05);
    });

    it("rejects invalid, negative, or zero times", () => {
      expect(parseTimeString("").valid).toBe(false);
      expect(parseTimeString("0 s").valid).toBe(false);
      expect(parseTimeString("-5 ms").valid).toBe(false);
      expect(parseTimeString("abc").valid).toBe(false);
      expect(parseTimeString("10 MHz").valid).toBe(false);
    });
  });
});
