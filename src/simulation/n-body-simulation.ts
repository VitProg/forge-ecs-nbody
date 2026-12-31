import { all, createWorld, F32, I32, numericComponent, relation } from '@forge-ecs/core';
import type { Entity } from '@forge-ecs/core';
import type { DevtoolsConnection } from '@forge-ecs/devtools';

const Position = numericComponent({ x: F32, y: F32 });
const Velocity = numericComponent({ x: F32, y: F32 });
const Acceleration = numericComponent({ x: F32, y: F32 });
const Mass = numericComponent({ value: F32 });
const Size = numericComponent({ value: F32 });
const Color = numericComponent({ index: I32 });
const CellTransform = numericComponent({ x: F32, y: F32, scale: F32 });
const Attractor = relation({ many: true });

export const N_BODY_RENDER_STRIDE = 4;
export const MAX_CELL_COUNT = 400;
export const MAX_N_BODY_COUNT = MAX_CELL_COUNT * 5;
export const MAX_STEP_SECONDS = 1 / 60;
export const MAX_FRAME_DELTA_SECONDS = 0.1;
export const MAX_SUBSTEPS = 4;
export const MAX_TIME_SCALE = 3;

type DevtoolsWorldRegistrar = Pick<DevtoolsConnection, 'addWorld'>;

const CELL_SPACING = 400;
const SOURCE_SLOTS = [
  { x: -84, y: 80, chance: 1 },
  { x: 21, y: 75, chance: 1 },
  { x: -32, y: -39, chance: 0.5 },
  { x: -34, y: 117, chance: 0.3 },
  { x: 36, y: -34, chance: 0.2 },
] as const;

interface DenseEntityIds {
  readonly length: number;
  readonly [index: number]: number;
}

/** Accumulates accelerations across Attractor edges with the source formula. */
export function accumulatePairwiseAccelerations(
  ids: DenseEntityIds,
  positionsX: ArrayLike<number>,
  positionsY: ArrayLike<number>,
  masses: ArrayLike<number>,
  adjacency: Uint32Array,
  neighborCounts: Uint8Array,
  accelerationX: Float64Array,
  accelerationY: Float64Array,
): void {
  const count = ids.length;

  if (!Number.isSafeInteger(count) || count < 0 || count > MAX_N_BODY_COUNT) {
    throw new RangeError('Body count must be an integer from 0 through 2000');
  }

  if (
    positionsX.length < count ||
    positionsY.length < count ||
    masses.length < count ||
    neighborCounts.length < count ||
    adjacency.length < count * 5 ||
    accelerationX.length < count ||
    accelerationY.length < count
  ) {
    throw new RangeError('Attractor or force buffers are shorter than the body count');
  }

  accelerationX.fill(0, 0, count);
  accelerationY.fill(0, 0, count);

  for (let offset = 0; offset < count; offset += 1) {
    const id = ids[offset]!;
    const positionX = positionsX[id]!;
    const positionY = positionsY[id]!;
    const mass = masses[id]!;
    const neighborCount = neighborCounts[id]!;

    if (
      id !== offset ||
      !Number.isFinite(positionX) ||
      !Number.isFinite(positionY) ||
      !Number.isFinite(mass) ||
      mass <= 0 ||
      neighborCount > 5
    ) {
      throw new RangeError('Attractor calculation requires dense live IDs and finite body data');
    }

    for (let neighborIndex = 0; neighborIndex < neighborCount; neighborIndex += 1) {
      const targetId = adjacency[id * 5 + neighborIndex]!;
      if (targetId >= count || !Number.isFinite(masses[targetId]!) || masses[targetId]! <= 0) {
        throw new RangeError('Attractor relation points to invalid body data');
      }
    }
  }

  for (let id = 0; id < count; id += 1) {
    const selfX = positionsX[id]!;
    const selfY = positionsY[id]!;
    const selfMass = masses[id]!;
    const neighborCount = neighborCounts[id]!;

    for (let neighborIndex = 0; neighborIndex < neighborCount; neighborIndex += 1) {
      const attractorId = adjacency[id * 5 + neighborIndex]!;
      if (attractorId === id) {
        continue;
      }

      const deltaX = positionsX[attractorId]! - selfX;
      const deltaY = positionsY[attractorId]! - selfY;
      const distanceSquared = deltaX * deltaX + deltaY * deltaY;
      const distance = Math.sqrt(distanceSquared);
      const softenedDistance = Math.max(0.001, Math.pow(distanceSquared, 0.75) / 100000);
      const inverseDistance = distance > 0 ? 1 / distance : 0;
      const forceScale = masses[attractorId]! / softenedDistance / selfMass;

      accelerationX[id] = accelerationX[id]! + deltaX * inverseDistance * forceScale;
      accelerationY[id] = accelerationY[id]! + deltaY * inverseDistance * forceScale;
      accelerationX[id] = accelerationX[id]! - (selfX * 0.005) / selfMass;
      accelerationY[id] = accelerationY[id]! - (selfY * 0.005) / selfMass;
    }
  }
}

/** N-body cell simulation with local Attractor cliques and a packed render snapshot. */
export class NBodySimulation {
  private world = createWorld();
  private devtoolsConnection: DevtoolsWorldRegistrar | undefined;
  private devtoolsRegistration: ReturnType<DevtoolsConnection['addWorld']> | undefined;
  private currentCellCount: number;
  private currentCount = 0;
  private currentSeed: number;
  private randomState = 0;
  private accumulatorSeconds = 0;
  private forceX = new Float64Array(0);
  private forceY = new Float64Array(0);
  private previousX = new Float64Array(0);
  private previousY = new Float64Array(0);
  private adjacency = new Uint32Array(0);
  private neighborCounts = new Uint8Array(0);
  private snapshot = new Float32Array(0);
  private disposed = false;

  /** CPU milliseconds spent on physics and snapshot interpolation in the last step. */
  lastStepCpuMs = 0;

  /** Creates a deterministic SimCell grid. */
  constructor(cellCount = 100, seed = 1) {
    this.validateCellCount(cellCount);
    this.validateSeed(seed);
    this.currentCellCount = cellCount;
    this.currentSeed = seed;
    this.rebuildWorld(cellCount, seed, false);
  }

  /** Number of cells in the grid. */
  get cellCount(): number {
    return this.currentCellCount;
  }

  /** Actual body count after applying source slot probabilities. */
  get count(): number {
    return this.currentCount;
  }

  /** Persistent packed snapshot ordered as `[worldX, worldY, size, colorIndex]`. */
  get renderData(): Float32Array {
    return this.snapshot;
  }

  /** Registers the current live world with the host-owned DevTools connection. */
  attachDevtools(connection: DevtoolsWorldRegistrar): void {
    this.detachDevtoolsWorld();
    this.devtoolsConnection = connection;
    this.registerDevtoolsWorld();
  }

  /** Runs bounded fixed steps and interpolates the snapshot on every active frame. */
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
    const startedAt = performance.now();

    for (let index = 0; index < stepCount; index += 1) {
      this.advanceFixedStep(MAX_STEP_SECONDS);
      this.accumulatorSeconds -= MAX_STEP_SECONDS;
    }

    this.interpolateRenderSnapshot();
    this.lastStepCpuMs = performance.now() - startedAt;
  }

  /** Recreates the cells with the current seed by default. */
  reset(cellCount = this.currentCellCount, seed = this.currentSeed): void {
    this.validateCellCount(cellCount);
    this.validateSeed(seed);
    this.rebuildWorld(cellCount, seed, true);
  }

  /** Changes the cell count and recreates the seeded initial state. */
  resize(cellCount: number, seed = this.currentSeed): void {
    this.reset(cellCount, seed);
  }

  /** Disposes the ECS world and all simulation-owned buffers. */
  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.detachDevtoolsWorld();
    this.world.dispose();
    this.snapshot = new Float32Array(0);
    this.forceX = new Float64Array(0);
    this.forceY = new Float64Array(0);
    this.previousX = new Float64Array(0);
    this.previousY = new Float64Array(0);
    this.adjacency = new Uint32Array(0);
    this.neighborCounts = new Uint8Array(0);
    this.currentCount = 0;
    this.currentCellCount = 0;
    this.accumulatorSeconds = 0;
    this.lastStepCpuMs = 0;
    this.disposed = true;
  }

  /** Applies the source semi-implicit Euler step and updates previous positions. */
  private advanceFixedStep(dt: number): void {
    const query = this.world.query(all(Position, Velocity, Mass, Acceleration));

    query.forEachColumns((ids, positions, velocities, masses, accelerations) => {
      for (const id of ids) {
        this.previousX[id] = positions.x[id]!;
        this.previousY[id] = positions.y[id]!;
      }

      accumulatePairwiseAccelerations(
        ids,
        positions.x,
        positions.y,
        masses.value,
        this.adjacency,
        this.neighborCounts,
        this.forceX,
        this.forceY,
      );

      for (const id of ids) {
        accelerations.x[id] = this.forceX[id]!;
        accelerations.y[id] = this.forceY[id]!;
        velocities.x[id] += dt * accelerations.x[id]!;
        velocities.y[id] += dt * accelerations.y[id]!;
        positions.x[id] += dt * velocities.x[id]!;
        positions.y[id] += dt * velocities.y[id]!;
      }
    });
  }

  /** Interpolates positions into the persistent buffer without per-body allocations. */
  private interpolateRenderSnapshot(): void {
    const alpha = Math.min(1, this.accumulatorSeconds / MAX_STEP_SECONDS);
    const query = this.world.query(all(Position, Size, Color, CellTransform));

    query.forEachColumns((ids, positions, sizes, colors, transforms) => {
      const output = this.snapshot;

      for (const id of ids) {
        const offset = id * N_BODY_RENDER_STRIDE;
        const localX = this.previousX[id]! + (positions.x[id]! - this.previousX[id]!) * alpha;
        const localY = this.previousY[id]! + (positions.y[id]! - this.previousY[id]!) * alpha;
        output[offset] = (transforms.x[id]! + localX * transforms.scale[id]!) / CELL_SPACING;
        output[offset + 1] = (transforms.y[id]! + localY * transforms.scale[id]!) / CELL_SPACING;
        output[offset + 2] = sizes.value[id]! * transforms.scale[id]!;
        output[offset + 3] = colors.index[id]!;
      }
    });
  }

  /** Recreates the ECS world and preserves the packed buffer when body count is unchanged. */
  private rebuildWorld(cellCount: number, seed: number, replaceExisting: boolean): void {
    const previousSnapshot = this.snapshot;
    const previousCount = this.currentCount;

    if (replaceExisting && !this.disposed) {
      this.detachDevtoolsWorld();
      this.world.dispose();
    }

    this.world = createWorld();
    this.currentCellCount = cellCount;
    this.currentCount = 0;
    this.currentSeed = seed;
    this.randomState = seed >>> 0;
    this.accumulatorSeconds = 0;
    this.lastStepCpuMs = 0;
    this.disposed = false;
    this.world.types
      .component(Position)
      .component(Velocity)
      .component(Acceleration)
      .component(Mass)
      .component(Size)
      .component(Color)
      .component(CellTransform)
      .relation(Attractor);
    this.world.initialize();

    const bodyCount = this.countBodiesForSeed(seed, cellCount);
    this.currentCount = bodyCount;
    this.randomState = seed >>> 0;
    this.snapshot =
      previousCount === bodyCount && previousSnapshot.length === bodyCount * N_BODY_RENDER_STRIDE
        ? previousSnapshot
        : new Float32Array(bodyCount * N_BODY_RENDER_STRIDE);
    this.snapshot.fill(0);
    this.forceX = new Float64Array(bodyCount);
    this.forceY = new Float64Array(bodyCount);
    this.previousX = new Float64Array(bodyCount);
    this.previousY = new Float64Array(bodyCount);
    this.adjacency = new Uint32Array(bodyCount * 5);
    this.neighborCounts = new Uint8Array(bodyCount);
    this.populateCells();
    this.registerDevtoolsWorld();
  }

  /** Adds the actual simulation descriptors for the current ECS world. */
  private registerDevtoolsWorld(): void {
    if (this.devtoolsConnection === undefined || this.disposed) {
      return;
    }

    this.devtoolsRegistration = this.devtoolsConnection.addWorld({
      world: this.world,
      label: 'N-body simulation',
      observeCore: true,
      descriptors: [
        { id: 'position', definition: Position, label: 'Position' },
        { id: 'velocity', definition: Velocity, label: 'Velocity' },
        { id: 'acceleration', definition: Acceleration, label: 'Acceleration' },
        { id: 'mass', definition: Mass, label: 'Mass' },
        { id: 'size', definition: Size, label: 'Size' },
        { id: 'color', definition: Color, label: 'Color' },
        { id: 'cell-transform', definition: CellTransform, label: 'Cell transform' },
        { id: 'attractor', definition: Attractor, label: 'Attractor' },
      ],
    });
  }

  /** Detaches the old world registration before replacing or disposing its world. */
  private detachDevtoolsWorld(): void {
    this.devtoolsRegistration?.dispose();
    this.devtoolsRegistration = undefined;
  }

  /** Creates cells and source body slots without truncating the final cell. */
  private populateCells(): void {
    const dimension = Math.max(1, Math.ceil(Math.sqrt(this.currentCellCount)));
    const sourceGroups: Entity[][] = [];
    let bodyIndex = 0;

    for (let cellIndex = 0; cellIndex < this.currentCellCount; cellIndex += 1) {
      const gridX = (cellIndex % dimension) - dimension * 0.5;
      const gridY = cellIndex / dimension - dimension * 0.5;
      const centerX = gridX * CELL_SPACING;
      const centerY = gridY * CELL_SPACING;
      const scale = this.nextRandom() + 0.3;
      const hue = (((centerX / 1300 + centerY / 700) % 1) + 1) % 1;
      const colorIndex = Math.floor(hue * 8) % 8;
      const cellEntities: Entity[] = [];
      const cellPositions: Array<{ x: number; y: number; mass: number }> = [];

      for (const slot of SOURCE_SLOTS) {
        if (this.nextRandom() >= slot.chance) {
          continue;
        }

        const mass = 0.75 + this.nextRandom() * 0.5;
        const velocityX = this.nextRandom() * 100 - 50;
        const velocityY = this.nextRandom() * 100 - 50;
        const entity = this.world
          .newEntity()
          .set(Position, { x: slot.x, y: slot.y })
          .set(Velocity, { x: velocityX, y: velocityY })
          .set(Acceleration, { x: 0, y: 0 })
          .set(Mass, { value: mass })
          .set(Size, { value: mass * mass })
          .set(Color, { index: colorIndex })
          .set(CellTransform, { x: centerX, y: centerY, scale });

        cellEntities.push(entity);
        cellPositions.push({ x: slot.x, y: slot.y, mass });
        bodyIndex += 1;
      }

      for (const source of cellEntities) {
        for (const target of cellEntities) {
          source.link(Attractor, target);
        }
      }

      sourceGroups.push(cellEntities);
      for (let localIndex = 0; localIndex < cellEntities.length; localIndex += 1) {
        const id = cellEntities[localIndex]!.gid.id;
        const offset = id * N_BODY_RENDER_STRIDE;
        const position = cellPositions[localIndex]!;
        this.previousX[id] = position.x;
        this.previousY[id] = position.y;
        this.snapshot[offset] = (centerX + position.x * scale) / CELL_SPACING;
        this.snapshot[offset + 1] = (centerY + position.y * scale) / CELL_SPACING;
        this.snapshot[offset + 2] = position.mass * position.mass * scale;
        this.snapshot[offset + 3] = colorIndex;
      }
    }

    this.currentCount = bodyIndex;
    this.cacheAttractorAdjacency(sourceGroups);
  }

  /** Copies registered relation targets into a dense buffer for the hot loop. */
  private cacheAttractorAdjacency(sourceGroups: readonly Entity[][]): void {
    for (const group of sourceGroups) {
      for (const source of group) {
        const sourceId = source.gid.id;
        const targets = source.targets(Attractor);
        this.neighborCounts[sourceId] = targets.length;

        for (let index = 0; index < targets.length; index += 1) {
          this.adjacency[sourceId * 5 + index] = targets[index]!.id;
        }
      }
    }
  }

  /** Counts bodies with the same seeded pass to allocate the exact snapshot size. */
  private countBodiesForSeed(seed: number, cellCount: number): number {
    const savedState = this.randomState;
    this.randomState = seed >>> 0;
    let bodyCount = 0;

    for (let cellIndex = 0; cellIndex < cellCount; cellIndex += 1) {
      this.nextRandom();

      for (const slot of SOURCE_SLOTS) {
        if (this.nextRandom() >= slot.chance) {
          continue;
        }

        bodyCount += 1;
        this.nextRandom();
        this.nextRandom();
        this.nextRandom();
      }
    }

    this.randomState = savedState;
    return bodyCount;
  }

  /** Validates cell count before allocating ECS and packed render storage. */
  private validateCellCount(cellCount: number): void {
    if (!Number.isSafeInteger(cellCount) || cellCount < 0 || cellCount > MAX_CELL_COUNT) {
      throw new RangeError('Cell count must be an integer from 0 through 400');
    }
  }

  /** Validates the simulation seed. */
  private validateSeed(seed: number): void {
    if (!Number.isSafeInteger(seed)) {
      throw new RangeError('Seed must be a safe integer');
    }
  }

  /** Validates the delta and user-visible time scale. */
  private validateStepInput(dtSeconds: number, speed: number): void {
    if (!Number.isFinite(dtSeconds) || dtSeconds < 0) {
      throw new RangeError('Delta time must be finite and non-negative');
    }

    if (!Number.isFinite(speed) || speed < 0 || speed > MAX_TIME_SCALE) {
      throw new RangeError('Time scale must be finite and between 0 and 3');
    }
  }

  /** Generates a deterministic uniform value without hot-loop allocations. */
  private nextRandom(): number {
    const next = (this.randomState + 0x6d2b79f5) >>> 0;
    this.randomState = next;
    let value = next;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  }
}
