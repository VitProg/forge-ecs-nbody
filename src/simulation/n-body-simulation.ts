import { all, createWorld, F32, I32, numericComponent } from '@forge-ecs/core';

const Position = numericComponent({ x: F32, y: F32 });
const Velocity = numericComponent({ x: F32, y: F32 });
const Mass = numericComponent({ value: F32 });
const Size = numericComponent({ value: F32 });
const Color = numericComponent({ index: I32 });

export const N_BODY_RENDER_STRIDE = 4;
export const MAX_N_BODY_COUNT = 2048;
export const MAX_STEP_SECONDS = 1 / 120;
export const MAX_FRAME_DELTA_SECONDS = 0.1;
export const MAX_SUBSTEPS = 4;
export const MAX_TIME_SCALE = 3;

const GRAVITATIONAL_CONSTANT = 0.0015;
const SOFTENING_LENGTH = 0.025;
const MIN_RADIUS = 0.012;
const RADIUS_RANGE = 0.028;
const GALAXY_ARMS = 3;
const FULL_TURN = Math.PI * 2;

interface DenseEntityIds {
  readonly length: number;
  readonly [index: number]: number;
}

/** Adds softened pairwise accelerations while preserving equal-and-opposite forces. */
export function accumulatePairwiseAccelerations(
  ids: DenseEntityIds,
  positionsX: ArrayLike<number>,
  positionsY: ArrayLike<number>,
  masses: ArrayLike<number>,
  accelerationX: Float64Array,
  accelerationY: Float64Array,
  gravitationalConstant = GRAVITATIONAL_CONSTANT,
  softeningLength = SOFTENING_LENGTH,
): void {
  const count = ids.length;

  if (!Number.isSafeInteger(count) || count < 0 || count > MAX_N_BODY_COUNT) {
    throw new RangeError('Body count must be an integer from 0 through 2048');
  }

  if (
    positionsX.length < count ||
    positionsY.length < count ||
    masses.length < count ||
    accelerationX.length < count ||
    accelerationY.length < count
  ) {
    throw new RangeError('Pairwise force buffers are shorter than the body count');
  }

  if (!Number.isFinite(gravitationalConstant) || gravitationalConstant < 0) {
    throw new RangeError('Gravitational constant must be finite and non-negative');
  }

  if (!Number.isFinite(softeningLength) || softeningLength <= 0) {
    throw new RangeError('Softening length must be finite and positive');
  }

  accelerationX.fill(0, 0, count);
  accelerationY.fill(0, 0, count);

  for (let offset = 0; offset < count; offset += 1) {
    const id = ids[offset]!;
    const positionX = positionsX[id]!;
    const positionY = positionsY[id]!;
    const mass = masses[id]!;

    if (
      id !== offset ||
      !Number.isFinite(positionX) ||
      !Number.isFinite(positionY) ||
      !Number.isFinite(mass) ||
      mass <= 0
    ) {
      throw new RangeError(
        'Pairwise calculation requires dense live IDs, finite positions, and positive masses',
      );
    }
  }

  for (let leftOffset = 0; leftOffset < count; leftOffset += 1) {
    const leftId = ids[leftOffset]!;
    const leftX = positionsX[leftId]!;
    const leftY = positionsY[leftId]!;
    const leftMass = masses[leftId]!;

    for (let rightOffset = leftOffset + 1; rightOffset < count; rightOffset += 1) {
      const rightId = ids[rightOffset]!;
      const deltaX = positionsX[rightId]! - leftX;
      const deltaY = positionsY[rightId]! - leftY;
      const distanceSquared = deltaX * deltaX + deltaY * deltaY + softeningLength * softeningLength;
      const inverseDistanceCubed = 1 / (distanceSquared * Math.sqrt(distanceSquared));
      const leftAcceleration = gravitationalConstant * masses[rightId]! * inverseDistanceCubed;
      const rightAcceleration = gravitationalConstant * leftMass * inverseDistanceCubed;

      accelerationX[leftId] = accelerationX[leftId]! + leftAcceleration * deltaX;
      accelerationY[leftId] = accelerationY[leftId]! + leftAcceleration * deltaY;
      accelerationX[rightId] = accelerationX[rightId]! - rightAcceleration * deltaX;
      accelerationY[rightId] = accelerationY[rightId]! - rightAcceleration * deltaY;
    }
  }
}

/** Stores deterministic softened-gravity galaxy state in Forge ECS numeric columns. */
export class NBodySimulation {
  private world = createWorld();
  private currentCount: number;
  private currentSeed: number;
  private randomState = 0;
  private accumulatorSeconds = 0;
  private forceX = new Float64Array(0);
  private forceY = new Float64Array(0);
  private snapshot = new Float32Array(0);
  private disposed = false;

  /** CPU milliseconds spent in ECS query passes and force/integration work on the last step. */
  lastStepCpuMs = 0;

  /** Creates a seeded galaxy with a bounded number of bodies. */
  constructor(count = 512, seed = 1) {
    this.validateCount(count);
    this.validateSeed(seed);
    this.currentCount = count;
    this.currentSeed = seed;
    this.rebuildWorld(count, seed, false);
  }

  /** Number of active bodies in this simulation. */
  get count(): number {
    return this.currentCount;
  }

  /** Persistent packed records in `[x, y, radius, colorIndex]` order. */
  get renderData(): Float32Array {
    return this.snapshot;
  }

  /** Runs a bounded fixed-step accumulator with a maximum time scale of three. */
  step(dtSeconds: number, speed: number): void {
    this.validateStepInput(dtSeconds, speed);

    if (dtSeconds === 0 || speed === 0 || this.currentCount === 0) {
      this.lastStepCpuMs = 0;
      return;
    }

    this.accumulatorSeconds = Math.min(
      this.accumulatorSeconds + Math.min(dtSeconds, MAX_FRAME_DELTA_SECONDS) * speed,
      MAX_STEP_SECONDS * MAX_SUBSTEPS,
    );

    const stepCount = Math.min(
      Math.floor(this.accumulatorSeconds / MAX_STEP_SECONDS),
      MAX_SUBSTEPS,
    );

    if (stepCount === 0) {
      this.lastStepCpuMs = 0;
      return;
    }

    const startedAt = performance.now();

    for (let index = 0; index < stepCount; index += 1) {
      this.advanceFixedStep(MAX_STEP_SECONDS);
      this.accumulatorSeconds -= MAX_STEP_SECONDS;
    }

    this.lastStepCpuMs = performance.now() - startedAt;
  }

  /** Resets the galaxy deterministically and preserves the snapshot buffer when count is unchanged. */
  reset(count = this.currentCount, seed = this.currentSeed): void {
    this.validateCount(count);
    this.validateSeed(seed);
    this.rebuildWorld(count, seed, true);
  }

  /** Changes the active body count and returns to a seeded initial state. */
  resize(count: number, seed = this.currentSeed): void {
    this.reset(count, seed);
  }

  /** Disposes world storage and invalidates the render snapshot. */
  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.world.dispose();
    this.snapshot = new Float32Array(0);
    this.forceX = new Float64Array(0);
    this.forceY = new Float64Array(0);
    this.currentCount = 0;
    this.accumulatorSeconds = 0;
    this.lastStepCpuMs = 0;
    this.disposed = true;
  }

  /** Advances positions with a velocity-Verlet step using pairwise softened gravity. */
  private advanceFixedStep(dt: number): void {
    const query = this.world.query(all(Position, Velocity, Mass, Size, Color));

    query.forEachColumns((ids, positions, velocities, masses) => {
      accumulatePairwiseAccelerations(
        ids,
        positions.x,
        positions.y,
        masses.value,
        this.forceX,
        this.forceY,
      );

      const halfDt = dt * 0.5;

      for (const id of ids) {
        const velocityX = velocities.x[id]! + this.forceX[id]! * halfDt;
        const velocityY = velocities.y[id]! + this.forceY[id]! * halfDt;

        velocities.x[id] = velocityX;
        velocities.y[id] = velocityY;
        positions.x[id] += velocityX * dt;
        positions.y[id] += velocityY * dt;
      }
    });

    query.forEachColumns((ids, positions, velocities, masses, sizes, colors) => {
      accumulatePairwiseAccelerations(
        ids,
        positions.x,
        positions.y,
        masses.value,
        this.forceX,
        this.forceY,
      );

      const halfDt = dt * 0.5;
      const output = this.snapshot;

      for (const id of ids) {
        velocities.x[id] += this.forceX[id]! * halfDt;
        velocities.y[id] += this.forceY[id]! * halfDt;

        const offset = id * N_BODY_RENDER_STRIDE;
        output[offset] = positions.x[id]!;
        output[offset + 1] = positions.y[id]!;
        output[offset + 2] = sizes.value[id]!;
        output[offset + 3] = colors.index[id]!;
      }
    });
  }

  /** Recreates the world and optionally keeps same-count renderer memory stable. */
  private rebuildWorld(count: number, seed: number, replaceExisting: boolean): void {
    const countChanged = count !== this.currentCount;

    if (replaceExisting && !this.disposed) {
      this.world.dispose();
    }

    this.world = createWorld();
    this.currentCount = count;
    this.currentSeed = seed;
    this.randomState = seed >>> 0;
    this.accumulatorSeconds = 0;
    this.lastStepCpuMs = 0;
    this.disposed = false;

    if (!replaceExisting || countChanged || this.snapshot.length !== count * N_BODY_RENDER_STRIDE) {
      this.snapshot = new Float32Array(count * N_BODY_RENDER_STRIDE);
      this.forceX = new Float64Array(count);
      this.forceY = new Float64Array(count);
    } else {
      this.snapshot.fill(0);
      this.forceX.fill(0);
      this.forceY.fill(0);
    }

    this.world.types
      .component(Position)
      .component(Velocity)
      .component(Mass)
      .component(Size)
      .component(Color);
    this.world.initialize();
    this.populateGalaxy();
  }

  /** Populates a three-arm disk with deterministic masses, radii, and tangential velocities. */
  private populateGalaxy(): void {
    for (let index = 0; index < this.currentCount; index += 1) {
      const randomRadius = this.nextRandom();
      const radialDistance = 0.08 + Math.sqrt(randomRadius) * 0.92;
      const arm = Math.floor(this.nextRandom() * GALAXY_ARMS);
      const jitter = (this.nextRandom() - 0.5) * 0.5;
      const angle = (arm * FULL_TURN) / GALAXY_ARMS + radialDistance * 2.4 + jitter;
      const mass = 0.75 + this.nextRandom() * 0.5;
      const radius = MIN_RADIUS + this.nextRandom() * RADIUS_RANGE;
      const colorIndex = Math.floor(this.nextRandom() * 8);
      const orbitalSpeed = Math.sqrt(GRAVITATIONAL_CONSTANT * MAX_N_BODY_COUNT * radialDistance);
      const x = Math.cos(angle) * radialDistance;
      const y = Math.sin(angle) * radialDistance;
      const velocityX = -Math.sin(angle) * orbitalSpeed;
      const velocityY = Math.cos(angle) * orbitalSpeed;

      this.world
        .newEntity()
        .set(Position, { x, y })
        .set(Velocity, { x: velocityX, y: velocityY })
        .set(Mass, { value: mass })
        .set(Size, { value: radius })
        .set(Color, { index: colorIndex });

      const offset = index * N_BODY_RENDER_STRIDE;
      this.snapshot[offset] = x;
      this.snapshot[offset + 1] = y;
      this.snapshot[offset + 2] = radius;
      this.snapshot[offset + 3] = colorIndex;
    }
  }

  /** Validates count before allocating simulation or ECS storage. */
  private validateCount(count: number): void {
    if (!Number.isSafeInteger(count) || count < 0 || count > MAX_N_BODY_COUNT) {
      throw new RangeError('Body count must be an integer from 0 through 2048');
    }
  }

  /** Validates deterministic seed as an integer. */
  private validateSeed(seed: number): void {
    if (!Number.isSafeInteger(seed)) {
      throw new RangeError('Seed must be a safe integer');
    }
  }

  /** Validates frame time and user-visible simulation speed. */
  private validateStepInput(dtSeconds: number, speed: number): void {
    if (!Number.isFinite(dtSeconds) || dtSeconds < 0) {
      throw new RangeError('Delta time must be finite and non-negative');
    }

    if (!Number.isFinite(speed) || speed < 0 || speed > MAX_TIME_SCALE) {
      throw new RangeError('Time scale must be finite and between 0 and 3');
    }
  }

  /** Returns a deterministic uniform value without allocating during population. */
  private nextRandom(): number {
    const next = (this.randomState + 0x6d2b79f5) >>> 0;
    this.randomState = next;
    let value = next;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  }
}
