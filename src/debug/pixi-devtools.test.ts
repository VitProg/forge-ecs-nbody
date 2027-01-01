import { BufferImageSource, Container, Particle, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { NBodySimulation } from '../simulation/n-body-simulation';
import { attachNBodyDevtools, createNBodyRendererProvider } from './pixi-devtools';

function fixture(): {
  simulation: NBodySimulation;
  particles: Particle[];
  texture: Texture;
  source: { root: Container; inspectionParticles(): readonly Particle[] };
  dispose(): void;
} {
  const simulation = new NBodySimulation(1, 1);
  const texture = new Texture({
    source: new BufferImageSource({
      resource: new Uint8Array([255, 255, 255, 255]),
      width: 1,
      height: 1,
      format: 'rgba8unorm',
    }),
  });
  const particles = Array.from({ length: 10 }, (_, index) => {
    return new Particle({
      texture,
      x: index * 10,
      y: 20,
      scaleX: 1,
      scaleY: 1,
    });
  });
  const root = new Container();
  return {
    simulation,
    particles,
    texture,
    source: {
      root,
      inspectionParticles: (): readonly Particle[] => {
        return particles;
      },
    },
    dispose(): void {
      simulation.dispose();
      root.destroy();
      texture.destroy(true);
    },
  };
}

describe('N-body particle inspection', () => {
  it('links particles to bodies, reads live positions and preserves shared textures', () => {
    const f = fixture();
    let world: Parameters<typeof createNBodyRendererProvider>[0] | undefined;
    f.simulation.attachDevtools({
      addWorld(value) {
        world = 'world' in value ? value.world : value;
        return { worldId: 'test-world', dispose(): void {} };
      },
    });
    const inspection = createNBodyRendererProvider(world!, 'test-world', f.source);
    const session = inspection.provider.beginSession('test');
    try {
      const items = session.children().items;
      expect(items.length).toBe(f.simulation.count);
      expect(items[0]!.target.entity?.id).toBe(0);
      f.particles[0]!.x = 77;
      expect(session.resolve(items[0]!.target.nodeId)?.details).toMatchObject({ local: { x: 77 } });
      expect(session.inspectViews(items[0]!.target.entity!)).toHaveLength(1);
      f.particles[0]!.scaleX = 0;
      expect(session.resolve(items[0]!.target.nodeId)).toBeNull();
    } finally {
      session.dispose();
      inspection.dispose();
      expect(f.texture.destroyed).toBe(false);
      f.dispose();
    }
  });

  it('replaces its world and renderer registration together after reset', () => {
    const f = fixture();
    const connection = attachNBodyDevtools(f.simulation, f.source);
    const worlds = (): ReturnType<typeof connection.request> => {
      return connection.request({ v: 1, id: 'worlds', op: 'listWorlds' });
    };
    try {
      const first = worlds().data as { items: { id: string }[] };
      const firstId = first.items[0]!.id;
      expect(
        connection.request({ v: 1, id: 'discover', op: 'renderer.discover', worldId: firstId }),
      ).toMatchObject({ ok: true, data: [{ id: 'nbody-pixi-particles' }] });
      f.simulation.reset(1, 2);
      const second = worlds().data as { items: { id: string }[] };
      expect(second.items).toHaveLength(1);
      const secondId = second.items[0]!.id;
      expect(secondId).not.toBe(firstId);
      expect(
        connection.request({ v: 1, id: 'old', op: 'renderer.discover', worldId: firstId }).ok,
      ).toBe(false);
      expect(
        connection.request({ v: 1, id: 'new', op: 'renderer.discover', worldId: secondId }),
      ).toMatchObject({ ok: true, data: [{ id: 'nbody-pixi-particles' }] });
    } finally {
      connection.dispose();
      f.dispose();
    }
  });
});
