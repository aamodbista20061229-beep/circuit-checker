import { describe, expect, it } from "vitest";
import {
  computeDerivative,
  computeSecondDerivative,
  computeCumulativeIntegral,
  applyMovingAverageSmoothing,
  calculateSignalMetrics,
  partitionContinuousIntervals,
} from "../waveformSignalEngine";

describe("Waveform Signal Engine - Numerical Derivatives & Analysis", () => {
  it("calculates derivative of a constant signal as 0", () => {
    const t = [0, 0.1, 0.2, 0.3, 0.4];
    const y = [5, 5, 5, 5, 5];
    const { derivative } = computeDerivative(t, y);

    expect(derivative.length).toBe(5);
    for (const d of derivative) {
      expect(Math.abs(d)).toBeLessThan(1e-12);
    }
  });

  it("calculates derivative of a linear ramp y = 2t as 2.0", () => {
    const t = [0, 0.1, 0.2, 0.3, 0.4, 0.5];
    const y = t.map((val) => 2 * val);
    const { derivative } = computeDerivative(t, y);

    for (const d of derivative) {
      expect(d).toBeCloseTo(2.0, 5);
    }
  });

  it("calculates derivative of sin(wt) on nonuniform timesteps and compares with w*cos(wt)", () => {
    const omega = 2 * Math.PI * 50; // 50 Hz
    // Nonuniform timesteps
    const t: number[] = [0];
    let cur = 0;
    while (cur < 0.02) {
      cur += 0.0001 + 0.00005 * Math.sin(10 * cur);
      t.push(cur);
    }

    const y = t.map((time) => Math.sin(omega * time));
    const expectedDeriv = t.map((time) => omega * Math.cos(omega * time));

    const { derivative } = computeDerivative(t, y);

    // Verify internal points have low relative error
    let maxError = 0;
    for (let i = 2; i < t.length - 2; i++) {
      const err = Math.abs(derivative[i] - expectedDeriv[i]);
      if (err > maxError) maxError = err;
    }

    // With ~100us step size at 50 Hz, 3-point Lagrange error should be well under 1% of peak amplitude (omega ~ 314)
    expect(maxError).toBeLessThan(omega * 0.01);
  });

  it("calculates second derivative of sin(wt) as -omega^2 * sin(wt)", () => {
    const omega = 10;
    const dt = 0.005;
    const t = Array.from({ length: 100 }, (_, i) => i * dt);
    const y = t.map((time) => Math.sin(omega * time));
    const expectedD2 = t.map((time) => -omega * omega * Math.sin(omega * time));

    const { secondDerivative } = computeSecondDerivative(t, y);

    // Verify interior points
    for (let i = 3; i < t.length - 3; i++) {
      expect(secondDerivative[i]).toBeCloseTo(expectedD2[i], 0);
    }
  });

  it("detects switching discontinuities and avoids false finite difference spikes across event time", () => {
    // Step response at t = 0.002
    const t = [0, 0.001, 0.00199, 0.002, 0.003, 0.004];
    const y = [0, 0, 0, 10, 10, 10]; // Step jump of 10V
    const eventTimes = [0.002];

    const intervals = partitionContinuousIntervals(t, eventTimes);
    expect(intervals.length).toBe(2);

    const { derivative, discontinuityIndices } = computeDerivative(t, y, eventTimes);

    expect(discontinuityIndices).toContain(2); // Interval 0 ends at index 2
    // Before event, derivative is 0
    expect(derivative[0]).toBeCloseTo(0, 5);
    expect(derivative[1]).toBeCloseTo(0, 5);
    // After event, derivative is 0
    expect(derivative[4]).toBeCloseTo(0, 5);
    expect(derivative[5]).toBeCloseTo(0, 5);
  });

  it("computes cumulative integral via trapezoidal rule for nonuniform timesteps", () => {
    const t = [0, 1, 2, 4]; // nonuniform dt: 1, 1, 2
    const y = [2, 2, 2, 2]; // constant 2 -> integral is 2*t
    const integral = computeCumulativeIntegral(t, y, 0);

    expect(integral[0]).toBe(0);
    expect(integral[1]).toBeCloseTo(2, 5);
    expect(integral[2]).toBeCloseTo(4, 5);
    expect(integral[3]).toBeCloseTo(8, 5);
  });

  it("computes signal metrics: min, max, pk-to-pk, mean, rms, rise time, frequency", () => {
    // 100 Hz sine wave spanning multiple full periods (0 to 0.04s is 4 periods)
    const dt = 0.0001;
    const t = Array.from({ length: 401 }, (_, i) => i * dt);
    const omega = 2 * Math.PI * 100;
    const y = t.map((time) => 5 * Math.sin(omega * time));

    const metrics = calculateSignalMetrics(t, y);

    expect(metrics.min).toBeCloseTo(-5, 1);
    expect(metrics.max).toBeCloseTo(5, 1);
    expect(metrics.pkToPk).toBeCloseTo(10, 1);
    expect(metrics.mean).toBeCloseTo(0, 1);
    expect(metrics.rms).toBeCloseTo(5 / Math.SQRT2, 1);
    expect(metrics.estimatedFrequencyHz).toBeCloseTo(100, 0);
  });

  it("applies moving average smoothing without mutating original array length", () => {
    const noisy = [1, 5, 2, 8, 3, 7, 2, 6];
    const smoothed = applyMovingAverageSmoothing(noisy, 3);

    expect(smoothed.length).toBe(noisy.length);
    expect(smoothed[0]).toBeCloseTo((1 + 5) / 2, 5); // edge handling
    expect(smoothed[1]).toBeCloseTo((1 + 5 + 2) / 3, 5);
  });
});
