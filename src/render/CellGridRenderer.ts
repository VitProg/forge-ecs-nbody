import { Container, Graphics, Particle, ParticleContainer, Texture } from 'pixi.js';
import { N_BODY_RENDER_STRIDE } from '../simulation/n-body-simulation.js';

const BODY_COLORS = [
  0x7ce0bd, 0xa2e9c9, 0xf0cd88, 0xe9a989, 0x94bde5, 0xd1a6e8, 0x65cfd3, 0xe8e5c4,
];

const PARTICLE_DIAMETER = 48;
const TRAIL_SAMPLES = 24;
const TRAIL_SAMPLE_INTERVAL = 1 / 24;
const BODY_RADIUS_SCALE = 0.055;

export class CellGridRenderer {
  readonly root = new Container();
  private readonly field = new Graphics();
  private readonly trails = new Graphics();
  private readonly particleContainer: ParticleContainer;
  private readonly particles: Particle[] = [];
  private readonly texture: Texture;
  private readonly trailX: Float32Array;
  private readonly trailY: Float32Array;
  private readonly trailLengths: Uint8Array;
  private readonly trailWriteIndices: Uint8Array;
  private width = 1;
  private height = 1;
  private zoom = 1;
  private panX = 0;
  private panY = 0;
  private gridDimension = 10;
  private trailElapsed = 0;

  constructor(capacity: number) {
    this.texture = this.createParticleTexture();
    this.trailX = new Float32Array(capacity * TRAIL_SAMPLES);
    this.trailY = new Float32Array(capacity * TRAIL_SAMPLES);
    this.trailLengths = new Uint8Array(capacity);
    this.trailWriteIndices = new Uint8Array(capacity);
    this.particleContainer = new ParticleContainer({
      texture: this.texture,
      dynamicProperties: {
        position: true,
        vertex: true,
        color: true,
      },
    });

    for (let index = 0; index < capacity; index += 1) {
      const particle = new Particle({
        texture: this.texture,
        anchorX: 0.5,
        anchorY: 0.5,
        scaleX: 0,
        scaleY: 0,
        tint: BODY_COLORS[index % BODY_COLORS.length] ?? BODY_COLORS[0]!,
      });
      this.particles.push(particle);
      this.particleContainer.addParticle(particle);
    }

    this.root.addChild(this.field, this.trails, this.particleContainer);
  }

  resize(width: number, height: number): void {
    this.width = Math.max(width, 1);
    this.height = Math.max(height, 1);
    this.drawField();
  }

  /** Exposes existing particles only when the optional inspector requests them. */
  inspectionParticles(): readonly Particle[] {
    return this.particles;
  }

  setCellCount(cellCount: number): void {
    this.gridDimension = Math.max(1, Math.ceil(Math.sqrt(Math.max(cellCount, 1))));
    this.drawField();
  }

  setCamera(zoom: number, panX: number, panY: number): void {
    if (this.zoom === zoom && this.panX === panX && this.panY === panY) {
      return;
    }

    this.zoom = zoom;
    this.panX = panX;
    this.panY = panY;
    this.drawField();
  }

  clearTrails(): void {
    this.trailLengths.fill(0);
    this.trailWriteIndices.fill(0);
    this.trailElapsed = 0;
    this.trails.clear();
  }

  update(snapshot: Float32Array, count: number, elapsedSeconds: number): void {
    const scale = (Math.min(this.width, this.height) * 0.86 * this.zoom) / this.gridDimension;
    const centerX = this.width * 0.5 + this.panX;
    const centerY = this.height * 0.5 + this.panY;
    this.trailElapsed += elapsedSeconds;
    const sampleTrail = this.trailElapsed >= TRAIL_SAMPLE_INTERVAL;
    if (sampleTrail) {
      this.trailElapsed %= TRAIL_SAMPLE_INTERVAL;
    }

    for (let index = 0; index < this.particles.length; index += 1) {
      const particle = this.particles[index];
      if (particle === undefined) {
        continue;
      }

      const offset = index * N_BODY_RENDER_STRIDE;
      if (index >= count) {
        particle.scaleX = 0;
        particle.scaleY = 0;
        this.trailLengths[index] = 0;
        continue;
      }

      const worldX = (snapshot[offset] ?? 0) + 0.5;
      const worldY = (snapshot[offset + 1] ?? 0) + 0.5;
      const size = snapshot[offset + 2] ?? 1;
      const colorIndex = Math.trunc(snapshot[offset + 3] ?? 0);
      particle.x = centerX + worldX * scale;
      particle.y = centerY + worldY * scale;
      particle.scaleX = (size * scale * BODY_RADIUS_SCALE * 2) / PARTICLE_DIAMETER;
      particle.scaleY = particle.scaleX;
      particle.tint = BODY_COLORS[colorIndex % BODY_COLORS.length] ?? BODY_COLORS[0]!;

      if (sampleTrail) {
        this.addTrailSample(index, worldX, worldY);
      }
    }

    this.drawTrails(count, scale, centerX, centerY);
  }

  destroy(): void {
    this.root.destroy({ children: true });
    this.texture.destroy(true);
  }

  private addTrailSample(index: number, worldX: number, worldY: number): void {
    const next = this.trailWriteIndices[index] ?? 0;
    const prior = (next + TRAIL_SAMPLES - 1) % TRAIL_SAMPLES;
    const trailOffset = index * TRAIL_SAMPLES;
    const deltaX = worldX - this.trailX[trailOffset + prior]!;
    const deltaY = worldY - this.trailY[trailOffset + prior]!;
    if ((this.trailLengths[index] ?? 0) > 0 && deltaX * deltaX + deltaY * deltaY < 1e-8) {
      return;
    }

    this.trailX[trailOffset + next] = worldX;
    this.trailY[trailOffset + next] = worldY;
    this.trailWriteIndices[index] = (next + 1) % TRAIL_SAMPLES;
    this.trailLengths[index] = Math.min((this.trailLengths[index] ?? 0) + 1, TRAIL_SAMPLES);
  }

  private createParticleTexture(): Texture {
    const canvas = document.createElement('canvas');
    canvas.width = PARTICLE_DIAMETER;
    canvas.height = PARTICLE_DIAMETER;
    const context = canvas.getContext('2d');
    if (context === null) {
      throw new Error('Canvas 2D context is unavailable for the particle texture.');
    }

    const gradient = context.createRadialGradient(
      PARTICLE_DIAMETER / 2,
      PARTICLE_DIAMETER / 2,
      0,
      PARTICLE_DIAMETER / 2,
      PARTICLE_DIAMETER / 2,
      PARTICLE_DIAMETER / 2,
    );
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.24, 'rgba(255,255,255,0.76)');
    gradient.addColorStop(0.7, 'rgba(255,255,255,0.2)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, PARTICLE_DIAMETER, PARTICLE_DIAMETER);
    return Texture.from(canvas);
  }

  private drawField(): void {
    const scale = (Math.min(this.width, this.height) * 0.86 * this.zoom) / this.gridDimension;
    const centerX = this.width * 0.5 + this.panX;
    const centerY = this.height * 0.5 + this.panY;
    const extent = (this.gridDimension * scale) / 2;
    this.field.clear();

    for (let index = 0; index <= this.gridDimension; index += 1) {
      const x = centerX - extent + index * scale;
      const y = centerY - extent + index * scale;
      this.field.moveTo(x, centerY - extent).lineTo(x, centerY + extent);
      this.field.moveTo(centerX - extent, y).lineTo(centerX + extent, y);
    }

    this.field.stroke({ color: 0x758890, alpha: 0.17, width: 1 });
    this.field.rect(centerX - extent, centerY - extent, extent * 2, extent * 2).stroke({
      color: 0xefc579,
      alpha: 0.2,
      width: 1,
    });
  }

  private drawTrails(count: number, scale: number, centerX: number, centerY: number): void {
    this.trails.clear();
    let hasPath = false;

    for (let index = 0; index < count; index += 1) {
      const trailLength = this.trailLengths[index] ?? 0;
      if (trailLength < 2) {
        continue;
      }

      const trailOffset = index * TRAIL_SAMPLES;
      const start =
        ((this.trailWriteIndices[index] ?? 0) + TRAIL_SAMPLES - trailLength) % TRAIL_SAMPLES;
      for (let point = 0; point < trailLength; point += 1) {
        const trailIndex = (start + point) % TRAIL_SAMPLES;
        const x = centerX + this.trailX[trailOffset + trailIndex]! * scale;
        const y = centerY + this.trailY[trailOffset + trailIndex]! * scale;
        if (point === 0) {
          this.trails.moveTo(x, y);
          hasPath = true;
        } else {
          this.trails.lineTo(x, y);
        }
      }
    }

    if (hasPath) {
      this.trails.stroke({ color: 0x89d7bc, alpha: 0.2, width: 1 });
    }
  }
}
