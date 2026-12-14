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

  it("accurately differentiates a 5 V, 1 kHz sinusoidal signal and its second derivative", () => {
    const f = 1000; // 1 kHz
    const omega = 2 * Math.PI * f; // ~6283.185 rad/s
    const dt = 1e-6; // 1 us step -> 1000 points per cycle
    const t = Array.from({ length: 2001 }, (_, i) => i * dt); // 2 ms = 2 cycles
    const y = t.map((time) => 5 * Math.sin(omega * time));

    const { derivative } = computeDerivative(t, y);
    const { secondDerivative } = computeSecondDerivative(t, y);

    // Peak 1st derivative is 5 * omega = 31,415.9 V/s (31.4 kV/s)
    const expectedMaxDeriv1 = 5 * omega;
    // Peak 2nd derivative is 5 * omega^2 = 197,392,088 V/s^2 (197.4 MV/s^2)
    const expectedMaxDeriv2 = 5 * omega * omega;

    // Check interior points
    const interiorDeriv1 = derivative.slice(10, 1990);
    const maxD1 = Math.max(...interiorDeriv1);
    expect(maxD1).toBeCloseTo(expectedMaxDeriv1, -2); // Within 100 V/s on 31,416 V/s (<0.5%)

    const interiorDeriv2 = secondDerivative.slice(20, 1980);
    const maxD2 = Math.max(...interiorDeriv2);
    expect(maxD2).toBeCloseTo(expectedMaxDeriv2, -5); // Within ~100k on 197M (<0.5%)
  });

  it("computes exact time-weighted mean and RMS for nonuniform sampling", () => {
    // Nonuniform time grid where the high state has many samples but small time duration
    // Interval [0, 1s]: y = 10 V
    // Step at 1s down to 0V:
    // Interval [1.0001s, 3s]: y = 0 V
    // Total duration: 3s
    // True time-weighted mean: (10*1 + 0*2)/3 = 3.333 V
    // True time-weighted RMS: sqrt((10^2 * 1 + 0 * 2)/3) = sqrt(100/3) = 5.7735 V
    // If calculated as arithmetic sample mean with 11 samples in [0, 1] and only 3 in [1, 3]:
    const t = [
      0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, // 11 points at 10V
      1.0001, 2.0, 3.0 // points at 0V
    ];
    const y = [
      10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10,
      0, 0, 0
    ];

    const metrics = calculateSignalMetrics(t, y);

    // Arithmetic mean would be (11*10 + 2*0)/13 = 8.46 V (WRONG by factor of 2.5!)
    // Time-weighted mean must be close to 3.333 V
    expect(metrics.mean).toBeCloseTo(3.333, 1);
    expect(metrics.rms).toBeCloseTo(5.7735, 1);
  });

  it("gates step response metrics so they are not reported for AC periodic sine waves", () => {
    const dt = 1e-4;
    const t = Array.from({ length: 500 }, (_, i) => i * dt);
    const omega = 2 * Math.PI * 50;
    const y = t.map((time) => 5 * Math.sin(omega * time));

    const metrics = calculateSignalMetrics(t, y);

    expect(metrics.isPeriodic).toBe(true);
    expect(metrics.isStepResponse).toBe(false);
    expect(metrics.estimatedFrequencyHz).toBeCloseTo(50, 0);
    // Crucial: Step response metrics MUST BE null for a sine wave!
    expect(metrics.riseTime).toBeNull();
    expect(metrics.fallTime).toBeNull();
    expect(metrics.settlingTime).toBeNull();
    expect(metrics.overshootPercent).toBeNull();
  });

  it("correctly calculates rise time, settling time, and overshoot for an exponential RC step response", () => {
    const tau = 1e-3; // 1 ms time constant
    const Vfinal = 10;
    const dt = 1e-5;
    const t = Array.from({ length: 600 }, (_, i) => i * dt); // 6 ms (6 time constants)
    const y = t.map((time) => Vfinal * (1 - Math.exp(-time / tau)));

    const metrics = calculateSignalMetrics(t, y);

    expect(metrics.isStepResponse).toBe(true);
    expect(metrics.isPeriodic).toBe(false);
    expect(metrics.estimatedFrequencyHz).toBeNull();

    // Theoretical 10%-90% rise time for 1-e^(-t/tau) is ln(9) * tau = 2.1972 * tau
    expect(metrics.riseTime).toBeCloseTo(2.197 * tau, 4);
    // Settling time to within 2%: e^(-t/tau) = 0.02 => t = -ln(0.02)*tau = 3.912 * tau
    expect(metrics.settlingTime).toBeCloseTo(3.91 * tau, 3);
    // Pure exponential step has no overshoot
    expect(metrics.overshootPercent).toBe(0);
  });
});
