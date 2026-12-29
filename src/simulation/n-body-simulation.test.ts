import { describe, expect, it } from 'vitest';
import {
  accumulatePairwiseAccelerations,
  MAX_CELL_COUNT,
  MAX_FRAME_DELTA_SECONDS,
  MAX_STEP_SECONDS,
  N_BODY_RENDER_STRIDE,
  NBodySimulation,
} from './n-body-simulation.js';

function allFinite(data: Float32Array): boolean {
  return Array.from(data).every(Number.isFinite);
}

describe('NBodySimulation', () => {
  it('creates the seeded 100-cell source layout and resets deterministically', () => {
    const first = new NBodySimulation(100, 42);
    const second = new NBodySimulation(100, 42);
    const initialBuffer = first.renderData;
    const initial = initialBuffer.slice();

    expect(first.cellCount).toBe(100);
    expect(first.count).toBeGreaterThan(200);
    expect(first.count).toBeLessThan(400);
    expect(first.renderData).toHaveLength(first.count * N_BODY_RENDER_STRIDE);
    expect(first.renderData).toEqual(second.renderData);
    expect(allFinite(first.renderData)).toBe(true);

    for (let offset = 0; offset < first.renderData.length; offset += N_BODY_RENDER_STRIDE) {
      expect(first.renderData[offset + 2]).toBeGreaterThan(0);
      expect(first.renderData[offset + 3]).toBeGreaterThanOrEqual(0);
      expect(first.renderData[offset + 3]).toBeLessThan(8);
    }

    first.step(1 / 30, 1);
    expect(first.renderData).not.toEqual(initial);
    first.reset();

    expect(first.renderData).toBe(initialBuffer);
    expect(first.renderData).toEqual(initial);
    first.dispose();
    second.dispose();
  });

  it('uses the original directed attraction and repeated inward term over relation targets', () => {
    const ids = [0, 1];
    const adjacency = new Uint32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0]);
    const neighborCounts = new Uint8Array([2, 2]);
    const accelerationX = new Float64Array(2);
    const accelerationY = new Float64Array(2);

    accumulatePairwiseAccelerations(
      ids,
      new Float64Array([-1, 1]),
      new Float64Array([0, 0]),
      new Float64Array([2, 3]),
      adjacency,
      neighborCounts,
      accelerationX,
      accelerationY,
    );

    expect(accelerationX[0]).toBeCloseTo(1500.0025, 6);
    expect(accelerationX[1]).toBeCloseTo(-666.6683333333, 6);
    expect(accelerationY).toEqual(new Float64Array(2));

    accumulatePairwiseAccelerations(
      ids,
      new Float64Array([1, 1]),
      new Float64Array([0, 0]),
      new Float64Array([1, 1]),
      adjacency,
      neighborCounts,
      accelerationX,
      accelerationY,
    );

    expect(accelerationX[0]).toBeCloseTo(-0.005, 12);
    expect(accelerationX[1]).toBeCloseTo(-0.005, 12);
    expect(allFinite(new Float32Array([...accelerationX, ...accelerationY]))).toBe(true);
  });

  it('caps frame delta and substeps and freezes without resetting the snapshot while paused', () => {
    const longFrame = new NBodySimulation(25, 7);
    const cappedFrame = new NBodySimulation(25, 7);
    const paused = longFrame.renderData.slice();

    longFrame.step(MAX_FRAME_DELTA_SECONDS, 0);
    expect(longFrame.renderData).toEqual(paused);
    expect(longFrame.lastStepCpuMs).toBe(0);

    longFrame.step(60, 3);
    cappedFrame.step(MAX_FRAME_DELTA_SECONDS, 3);
    expect(longFrame.renderData).toEqual(cappedFrame.renderData);
    expect(allFinite(longFrame.renderData)).toBe(true);
    longFrame.dispose();
    cappedFrame.dispose();
  });

  it('resizes cells repeatedly and releases owned buffers', () => {
    const simulation = new NBodySimulation(1, 3);
    const initialBuffer = simulation.renderData;

    simulation.resize(MAX_CELL_COUNT, 9);
    expect(simulation.cellCount).toBe(MAX_CELL_COUNT);
    expect(simulation.count).toBeGreaterThan(1000);
    expect(simulation.count).toBeLessThanOrEqual(MAX_CELL_COUNT * 5);
    expect(simulation.renderData).toHaveLength(simulation.count * N_BODY_RENDER_STRIDE);
    expect(simulation.renderData).not.toBe(initialBuffer);
    expect(allFinite(simulation.renderData)).toBe(true);

    simulation.resize(0, 9);
    expect(simulation.cellCount).toBe(0);
    expect(simulation.count).toBe(0);
    expect(simulation.renderData).toHaveLength(0);
    simulation.step(1, 1);

    simulation.resize(31, 9);
    expect(simulation.cellCount).toBe(31);
    expect(simulation.count).toBeGreaterThan(50);
    expect(simulation.renderData).toHaveLength(simulation.count * N_BODY_RENDER_STRIDE);
    simulation.dispose();
    expect(simulation.renderData).toHaveLength(0);
  });

  it('rejects invalid cell counts, seeds, deltas, and time scales', () => {
    expect(() => {
      return new NBodySimulation(-1);
    }).toThrow(RangeError);
    expect(() => {
      return new NBodySimulation(MAX_CELL_COUNT + 1);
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
      simulation.resize(MAX_CELL_COUNT + 1);
    }).toThrow(RangeError);
    simulation.dispose();
  });

  it('keeps the reference system finite for 60 simulated seconds', () => {
    const simulation = new NBodySimulation(100, 1);
    const renderData = simulation.renderData;

    for (let frame = 0; frame < 60 * 120; frame += 1) {
      simulation.step(1 / 120, 1);
    }

    expect(simulation.renderData).toBe(renderData);
    expect(simulation.count).toBeGreaterThan(250);
    expect(allFinite(renderData)).toBe(true);
    simulation.dispose();
  });

  it('interpolates low-speed frames into the persistent snapshot and freezes when paused', () => {
    const simulation = new NBodySimulation(25, 37);
    const renderData = simulation.renderData;
    const previousFrame = renderData.slice();
    let changedFrames = 0;
    let largestFrameMotion = 0;

    for (let frame = 0; frame < 40; frame += 1) {
      simulation.step(1 / 60, 0.1);
      let frameChanged = false;

      for (let offset = 0; offset < renderData.length; offset += N_BODY_RENDER_STRIDE) {
        const deltaX = Math.abs(renderData[offset]! - previousFrame[offset]!);
        const deltaY = Math.abs(renderData[offset + 1]! - previousFrame[offset + 1]!);
        const motion = Math.hypot(deltaX, deltaY);
        largestFrameMotion = Math.max(largestFrameMotion, motion);
        frameChanged ||= motion > 1e-8;
      }

      if (frameChanged) {
        changedFrames += 1;
      }

      previousFrame.set(renderData);
    }

    expect(simulation.renderData).toBe(renderData);
    expect(changedFrames).toBeGreaterThan(20);
    expect(largestFrameMotion).toBeLessThan(0.05);

    const pausedFrame = renderData.slice();
    simulation.step(1 / 60, 0);
    expect(renderData).toEqual(pausedFrame);
    simulation.dispose();
  });

  it('exposes the reference fixed-step size', () => {
    expect(MAX_STEP_SECONDS).toBe(1 / 60);
  });
});
