# N-body

An independent ForgeECS showcase adapting the 2D N-body example from Fennecs. It places SimCell systems on a grid, follows the source initialization and sibling-only Attractor/semi-implicit Euler structure, and publishes a compact numeric snapshot for a separately adapted PixiJS renderer. This app uses its own seeded PRNG, so random trajectories are not claimed to be bit-identical to a Godot run.

## Live demo

- Primary demo: <https://forge-ecs.vikbite.eu/demos/nbody/>
- GitHub Pages mirror: <https://vitprog.github.io/forge-ecs-nbody/>
- Source repository: <https://github.com/VitProg/forge-ecs-nbody>

## Run locally

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm dev
```

Choose 1, 25, 100, or 400 independent cells. Each cell has five source-inspired body slots with probabilities 1, 1, 0.5, 0.3, and 0.2. The actual body total is shown separately. Use the time-scale slider, pause, and reset controls. Drag to pan the grid and scroll to zoom.

The adapted physics is a small illustrative 2D demo and does not claim high-accuracy astrophysics. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for attribution and the Fennecs MIT license notice.

## ForgeECS DevTools

The public showcase, including the `?embed=1` presentation, connects ForgeECS DevTools to the live N-body ECS world. The panel exposes the simulation's actual `Position`, `Velocity`, `Acceleration`, `Mass`, `Size`, `Color`, and `Cell transform` components, plus the real sibling-only `Attractor` relation. Reset replaces the simulation world and refreshes its registration. Page teardown and Vite HMR dispose the registration and connection.

Open **Scene** and choose **N-body · Pixi particles** to inspect individual bodies,
their rendered positions and textures, pick a body on the canvas, or navigate to
its ECS entity. Resetting the simulation replaces the inspection targets along
with the world.

Install or load the Chrome extension from the [ForgeECS DevTools releases](https://github.com/VitProg/forge-ecs-devtools/releases). For an embedded showcase, add the iframe page URL in the extension's Settings before inspecting it. This demo does not register placeholder events or systems, and it does not instrument system timings.

## Metrics

- Frame rate is a rolling browser requestAnimationFrame measurement.
- Simulation CPU time includes ForgeECS relation queries, acceleration and integration work, and packed snapshot writes measured by the simulation.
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

PixiJS's `ParticleContainer` is documented as experimental in PixiJS v8. The app uses it for the fixed 2,000-slot batch and does not make a throughput claim.

## VPS container

The static image serves the Vite build on port `8080`. It joins the external Docker network named `web` under the alias `forge-ecs-nbody`. The reverse-proxy route is managed separately.

```sh
docker build -t forge-ecs-nbody:latest .
docker run -d --name forge-ecs-nbody --restart unless-stopped --network web --network-alias forge-ecs-nbody forge-ecs-nbody:latest
```

Relative asset URLs support both the GitHub Pages project path and the `/demos/nbody/` prefix.

## License

This demo is MIT licensed. Its brand mark is copied from the MIT-licensed ForgeECS project.

## Native website integration

The standalone application and website share `mountDemo(host, { embedded: true })`.
The returned handle exposes `ready: Promise<void>` and an idempotent `dispose()`.
Call `dispose()` on route exit, including while startup is pending. It releases
the world, DevTools connection, renderer, animation loop and control listeners.

Build the native browser module with `corepack pnpm build:native`. Serve the
complete `dist-native/` directory, load `scene.css`, then dynamically import
`scene.js` and call its exported `mountDemo`. Its CSS is scoped to the scene.
The documentation site's `site:demos` command builds pinned source revisions
and includes both standalone pages and native modules in the static site output.
