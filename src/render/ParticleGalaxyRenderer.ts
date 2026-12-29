import { Container, Graphics, Particle, ParticleContainer, Texture } from 'pixi.js';
import { N_BODY_RENDER_STRIDE } from '../simulation/n-body-simulation.js';

const BODY_COLORS = [
  0x7ce0bd, 0xa2e9c9, 0xf0cd88, 0xe9a989, 0x94bde5, 0xd1a6e8, 0x65cfd3, 0xe8e5c4,
];

const PARTICLE_DIAMETER = 48;

export class ParticleGalaxyRenderer {
  readonly root = new Container();
  private readonly field = new Graphics();
  private readonly particleContainer: ParticleContainer;
  private readonly particles: Particle[] = [];
  private readonly texture: Texture;
  private width = 1;
  private height = 1;
  private zoom = 1;
  private panX = 0;
  private panY = 0;

  constructor(capacity: number) {
    this.texture = this.createParticleTexture();
    this.particleContainer = new ParticleContainer({
      texture: this.texture,
      dynamicProperties: {
        position: true,
        vertex: true,
        color: true,
      },
    });
    this.particleContainer.blendMode = 'add';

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

    this.root.addChild(this.field, this.particleContainer);
  }

  resize(width: number, height: number): void {
    this.width = Math.max(width, 1);
    this.height = Math.max(height, 1);
    this.drawField();
  }

  setCamera(zoom: number, panX: number, panY: number): void {
    this.zoom = zoom;
    this.panX = panX;
    this.panY = panY;
  }

  update(snapshot: Float32Array, count: number): void {
    const scale = Math.min(this.width, this.height) * 0.44 * this.zoom;
    const centerX = this.width * 0.5 + this.panX;
    const centerY = this.height * 0.5 + this.panY;

    for (let index = 0; index < this.particles.length; index += 1) {
      const particle = this.particles[index];
      if (particle === undefined) {
        continue;
      }

      const offset = index * N_BODY_RENDER_STRIDE;
      if (index >= count) {
        particle.scaleX = 0;
        particle.scaleY = 0;
        continue;
      }

      const x = snapshot[offset] ?? 0;
      const y = snapshot[offset + 1] ?? 0;
      const size = snapshot[offset + 2] ?? 0.02;
      const colorIndex = Math.trunc(snapshot[offset + 3] ?? 0);
      particle.x = centerX + x * scale;
      particle.y = centerY + y * scale;
      particle.scaleX = (size * scale * 2) / PARTICLE_DIAMETER;
      particle.scaleY = particle.scaleX;
      particle.tint = BODY_COLORS[colorIndex % BODY_COLORS.length] ?? BODY_COLORS[0]!;
    }
  }

  destroy(): void {
    this.root.destroy({ children: true });
    this.texture.destroy(true);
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
    gradient.addColorStop(0.18, 'rgba(255,255,255,0.82)');
    gradient.addColorStop(0.58, 'rgba(255,255,255,0.24)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, PARTICLE_DIAMETER, PARTICLE_DIAMETER);
    return Texture.from(canvas);
  }

  private drawField(): void {
    const centerX = this.width * 0.5;
    const centerY = this.height * 0.5;
    const radius = Math.min(this.width, this.height) * 0.42;
    this.field.clear();

    for (let ring = 1; ring <= 4; ring += 1) {
      this.field.circle(centerX, centerY, radius * (ring / 4)).stroke({
        color: ring === 4 ? 0x53646d : 0x34434c,
        alpha: ring === 4 ? 0.16 : 0.1,
        width: 1,
      });
    }

    let seed = 0x7a11ce;
    const random = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };

    for (let star = 0; star < 90; star += 1) {
      const angle = random() * Math.PI * 2;
      const distance = radius * (0.25 + random() * 0.95);
      const size = 0.5 + random() * 0.9;
      this.field
        .circle(centerX + Math.cos(angle) * distance, centerY + Math.sin(angle) * distance, size)
        .fill({ color: star % 9 === 0 ? 0xefc579 : 0x9aadb8, alpha: 0.16 + random() * 0.34 });
    }
  }
}
