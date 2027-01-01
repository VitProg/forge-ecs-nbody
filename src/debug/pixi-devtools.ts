import { all, type Entity, type World } from '@forge-ecs/core';
import {
  attachDevtools,
  type DevtoolsConnection,
  type RendererProvider,
} from '@forge-ecs/devtools';
import { createPixi2DProvider } from '@forge-ecs/devtools-pixi/pixi';
import { Container, Sprite, type Renderer } from 'pixi.js';
import { NBodyPosition, type NBodySimulation } from '../simulation/n-body-simulation';
import type { CellGridRenderer } from '../render/CellGridRenderer';

type ParticleSource = Pick<CellGridRenderer, 'root' | 'inspectionParticles'>;

/** Projects public particle values into an inspection-only scene, never the GPU stage. */
export function createNBodyRendererProvider(
  world: World,
  worldId: string,
  source: ParticleSource,
  renderer?: Renderer,
): { provider: RendererProvider; dispose(): void } {
  const root = new Container({ label: 'N-body particles' });
  const sprites = new WeakMap<Entity, Sprite>();
  let disposed = false;
  const spriteFor = (entity: Entity): Sprite | undefined => {
    if (disposed || !entity.isAlive || !entity.has(NBodyPosition)) return undefined;
    const particle = source.inspectionParticles()[entity.id];
    if (!particle || particle.scaleX === 0 || particle.scaleY === 0) return undefined;
    let sprite = sprites.get(entity);
    if (!sprite || sprite.destroyed) {
      sprite = new Sprite({ texture: particle.texture, label: 'Body ' + entity.id });
      sprites.set(entity, sprite);
      root.addChild(sprite);
    }
    sprite.texture = particle.texture;
    sprite.anchor.set(particle.anchorX, particle.anchorY);
    sprite.position.set(particle.x, particle.y);
    sprite.scale.set(particle.scaleX, particle.scaleY);
    sprite.rotation = particle.rotation;
    sprite.tint = particle.tint;
    sprite.alpha = particle.alpha;
    return sprite;
  };
  const provider = createPixi2DProvider(world, worldId, 'nbody-pixi-particles', {
    kind: 'pixi-2d',
    parent: root,
    active: true,
    ...(renderer ? { renderer } : {}),
    readTransform(entity) {
      if (!entity.has(NBodyPosition)) return undefined;
      return entity.read(NBodyPosition);
    },
    viewFor: spriteFor,
    eachView(ecs, visit) {
      root.position.copyFrom(source.root.position);
      root.scale.copyFrom(source.root.scale);
      root.rotation = source.root.rotation;
      root.visible = source.root.visible && !source.root.destroyed;
      const live = new Set<Sprite>();
      ecs.query(all(NBodyPosition)).forEachEntityComponents((entity) => {
        const sprite = spriteFor(entity);
        if (sprite) {
          live.add(sprite);
          visit(entity, sprite);
        }
      });
      for (const child of [...root.children]) {
        if (!live.has(child as Sprite)) child.destroy({ children: true });
      }
    },
  });
  return {
    provider: {
      ...provider,
      describe: (): ReturnType<RendererProvider['describe']> => {
        return { ...provider.describe(), label: 'N-body · Pixi particles' };
      },
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      // Sprites share application textures; destroying the inspection tree never releases them.
      root.destroy({ children: true });
    },
  };
}

/** Registers particle inspection for every replacement world using its real entities. */
export function attachNBodyDevtools(
  simulation: NBodySimulation,
  source: ParticleSource,
  renderer?: Renderer,
): DevtoolsConnection {
  const connection = attachDevtools({ enabled: true });
  const registrations = new Set<{ dispose(): void }>();
  let disposed = false;
  simulation.attachDevtools({
    addWorld(definition) {
      if (disposed) return { worldId: '', dispose(): void {} };
      const world = 'world' in definition ? definition.world : definition;
      const registered = connection.addWorld({ world, label: 'N-body' });
      let inspection: ReturnType<typeof createNBodyRendererProvider> | undefined;
      const discovery = connection.registerRendererDiscovery(registered.worldId, () => {
        inspection ??= createNBodyRendererProvider(world, registered.worldId, source, renderer);
        return [inspection.provider];
      });
      const registration = {
        worldId: registered.worldId,
        dispose(): void {
          if (!registrations.delete(registration)) return;
          discovery.dispose();
          inspection?.dispose();
          registered.dispose();
        },
      };
      registrations.add(registration);
      return registration;
    },
  });
  return {
    ...connection,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const registration of [...registrations]) registration.dispose();
      connection.dispose();
    },
  };
}
