# N-body

An independent ForgeECS showcase of a small N-body gravity toy. The simulation computes softened pair forces on the CPU and publishes a compact numeric snapshot. PixiJS renders that snapshot through a shared-texture particle container.

## Live demo

- Primary demo: <https://forge-ecs.vikbite.eu/demos/nbody/>
- GitHub Pages mirror: <https://vitprog.github.io/forge-ecs-nbody/>
- Source repository: <https://github.com/VitProg/forge-ecs-nbody>

## Run locally

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm dev
```

Choose 256, 512, 1,024, or 2,048 bodies. Use the time-scale slider, pause, and reset controls. Drag to pan the scene and scroll to zoom.

The softened pairwise gravity model is an illustrative demo and does not claim high-accuracy astrophysics.

## Metrics

- Frame rate is a rolling browser requestAnimationFrame measurement.
- Simulation CPU time includes the ForgeECS query passes, pair-force and integration work, and packed snapshot writes measured by the simulation.
- Renderer update CPU time measures mapping the snapshot to Pixi particles.
- Render call CPU time measures synchronous CPU work in the Pixi renderer call. GPU execution time is not measured.

## Checks

```sh
corepack pnpm typecheck
corepack pnpm test
corepack pnpm lint
corepack pnpm format:check
corepack pnpm build
```

PixiJS's `ParticleContainer` is documented as experimental in PixiJS v8. The app uses it for the fixed 2,048-slot batch and does not make a throughput claim.

## VPS container

The static image serves the Vite build on port `8080`. It joins the external Docker network named `web` under the alias `forge-ecs-nbody`. The reverse-proxy route is managed separately.

```sh
docker build -t forge-ecs-nbody:latest .
docker run -d --name forge-ecs-nbody --restart unless-stopped --network web --network-alias forge-ecs-nbody forge-ecs-nbody:latest
```

Relative asset URLs support both the GitHub Pages project path and the `/demos/nbody/` prefix.

## License

This demo is MIT licensed. Its brand mark is copied from the MIT-licensed ForgeECS project.
