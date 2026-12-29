import { describe, expect, it } from 'vitest';
import {
  accumulatePairwiseAccelerations,
  MAX_FRAME_DELTA_SECONDS,
  MAX_N_BODY_COUNT,
  N_BODY_RENDER_STRIDE,
  NBodySimulation,
} from './n-body-simulation.js';

describe('NBodySimulation', () => {
  it('creates a deterministic finite galaxy and resets it in place', () => {
    const first = new NBodySimulation(512, 42);
    const second = new NBodySimulation(512, 42);
    const initialBuffer = first.renderData;
    const initial = initialBuffer.slice();

    expect(first.renderData).toEqual(second.renderData);
    expect(first.renderData).toHaveLength(512 * N_BODY_RENDER_STRIDE);
    expect(Array.from(first.renderData).every(Number.isFinite)).toBe(true);

    for (let offset = 0; offset < first.renderData.length; offset += N_BODY_RENDER_STRIDE) {
      expect(first.renderData[offset]).toBeGreaterThanOrEqual(-1);
      expect(first.renderData[offset]).toBeLessThanOrEqual(1);
      expect(first.renderData[offset + 1]).toBeGreaterThanOrEqual(-1);
      expect(first.renderData[offset + 1]).toBeLessThanOrEqual(1);
      expect(first.renderData[offset + 2]).toBeGreaterThanOrEqual(0.012);
      expect(first.renderData[offset + 2]).toBeLessThanOrEqual(0.04);
      expect(first.renderData[offset + 3]).toBeGreaterThanOrEqual(0);
      expect(first.renderData[offset + 3]).toBeLessThan(8);
    }

    first.step(1 / 30, 1);
    expect(first.renderData).not.toEqual(initial);
    expect(first.lastStepCpuMs).toBeGreaterThanOrEqual(0);
    first.reset();

    expect(first.renderData).toBe(initialBuffer);
    expect(first.renderData).toEqual(initial);
    first.dispose();
    second.dispose();
  });

  it('applies equal-and-opposite softened forces, including coincident bodies', () => {
    const ids = [0, 1];
    const accelerationX = new Float64Array(2);
    const accelerationY = new Float64Array(2);

    accumulatePairwiseAccelerations(
      ids,
      new Float64Array([-1, 1]),
      new Float64Array([0, 0]),
      new Float64Array([2, 3]),
      accelerationX,
      accelerationY,
    );

    expect(accelerationX[0]).toBeGreaterThan(0);
    expect(accelerationX[1]).toBeLessThan(0);
    expect(2 * accelerationX[0]! + 3 * accelerationX[1]!).toBeCloseTo(0, 12);
    expect(accelerationY[0]).toBe(0);
    expect(accelerationY[1]).toBe(0);

    accumulatePairwiseAccelerations(
      ids,
      new Float64Array([0, 0]),
      new Float64Array([0, 0]),
      new Float64Array([1, 1]),
      accelerationX,
      accelerationY,
    );

    expect(Array.from(accelerationX).every(Number.isFinite)).toBe(true);
    expect(Array.from(accelerationY).every(Number.isFinite)).toBe(true);
    expect(accelerationX).toEqual(new Float64Array(2));
    expect(accelerationY).toEqual(new Float64Array(2));
  });

  it('caps frame delta and substeps deterministically and does not advance when paused', () => {
    const longFrame = new NBodySimulation(128, 7);
    const cappedFrame = new NBodySimulation(128, 7);
    const paused = longFrame.renderData.slice();

    longFrame.step(MAX_FRAME_DELTA_SECONDS, 0);
    expect(longFrame.renderData).toEqual(paused);
    expect(longFrame.lastStepCpuMs).toBe(0);

    longFrame.step(60, 3);
    cappedFrame.step(MAX_FRAME_DELTA_SECONDS, 3);
    expect(longFrame.renderData).toEqual(cappedFrame.renderData);
    expect(Array.from(longFrame.renderData).every(Number.isFinite)).toBe(true);

    longFrame.dispose();
    cappedFrame.dispose();
  });

  it('resizes repeatedly, handles zero bodies, and releases owned buffers', () => {
    const simulation = new NBodySimulation(4, 3);
    const initialBuffer = simulation.renderData;

    simulation.resize(MAX_N_BODY_COUNT, 9);
    expect(simulation.count).toBe(MAX_N_BODY_COUNT);
    expect(simulation.renderData).toHaveLength(MAX_N_BODY_COUNT * N_BODY_RENDER_STRIDE);
    expect(simulation.renderData).not.toBe(initialBuffer);
    expect(Array.from(simulation.renderData).every(Number.isFinite)).toBe(true);

    simulation.resize(0, 9);
    expect(simulation.count).toBe(0);
    expect(simulation.renderData).toHaveLength(0);
    simulation.step(1, 1);
    expect(simulation.lastStepCpuMs).toBe(0);

    simulation.resize(31, 9);
    expect(simulation.count).toBe(31);
    expect(simulation.renderData).toHaveLength(31 * N_BODY_RENDER_STRIDE);
    simulation.dispose();
    expect(simulation.renderData).toHaveLength(0);
  });

  it('rejects invalid counts, seeds, deltas, and time scales', () => {
    expect(() => {
      return new NBodySimulation(-1);
    }).toThrow(RangeError);
    expect(() => {
      return new NBodySimulation(MAX_N_BODY_COUNT + 1);
    }).toThrow(RangeError);
    expect(() => {
      return new NBodySimulation(1.5);
    }).toThrow(RangeError);
    expect(() => {
      return new NBodySimulation(1, Number.NaN);
    }).toThrow(RangeError);

    const simulation = new NBodySimulation(1);
    expect(() => {
      simulation.step(-0.1, 1);
    }).toThrow(RangeError);
    expect(() => {
      simulation.step(Number.POSITIVE_INFINITY, 1);
    }).toThrow(RangeError);
    expect(() => {
      simulation.step(0.01, 3.1);
    }).toThrow(RangeError);
    expect(() => {
      simulation.resize(MAX_N_BODY_COUNT + 1);
    }).toThrow(RangeError);
    simulation.dispose();
  });
});
