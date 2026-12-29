# N-body demo task plan

## Scope

- [x] Build a standalone, responsive ForgeECS 2D galaxy demo using PixiJS 8 and `@forge-ecs/core`.
- [x] Render a deterministic softened-gravity N-body simulation with a bounded fixed-step accumulator and safe presets through 2048 bodies.
- [x] Add pause, reset, time-scale controls, pan/zoom, and honest FPS, simulation CPU, renderer-update CPU, and render-submission CPU metrics.
- [x] Add meaningful simulation and UI-independent tests, lint, formatting, typecheck, and production build.
- [x] Verify actual browser pixels, controls, resize, and console health. Save an actual screenshot for Showcase.
- [ ] Publish the standalone repo and GitHub Pages demo. No npm publishing.

## Implementation notes

- [x] Initialize the standalone repo, package toolchain, task plan, brand mark, and responsive UI shell.
- [x] Implement the fixed-capacity Pixi particle adapter and direct CPU metrics loop.
- [x] Add Pages CI and the isolated static nginx container config.
- [x] Capture the real WebGPU browser render at `.profiles/nbody.jpg` and verify controls/resizing. App-origin console errors are zero. Chromium/Pixi emits one WebGPU power-preference warning on Windows.

- Simulation contract is a persistent `Float32Array` snapshot with stride 4 `[x, y, size, colorIndex]`, count 0..2048, deterministic reset, resize, dispose, bounded fixed-step `step(dtSeconds, speed)`, and `lastStepCpuMs`.
- Positions use normalized coordinates around `[-1, 1]`, size is radius-like `0.012..0.04`, and color index is `0..7`.
- Renderer uses PixiJS 8's `ParticleContainer` with a shared circle texture and 2048 fixed slots.
- Use the existing ForgeECS mark from the sibling library's public brand assets.
- Simulation source belongs to the ECS agent under `src/simulation/**` and `src/metrics/**`. App/render/UI remain owned by the app agent.
