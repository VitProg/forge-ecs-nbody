# N-body demo task plan

## Scope

- [x] Create a standalone responsive ForgeECS N-body demo using PixiJS 8 and `@forge-ecs/core`.
- [x] Adapt the 2D Fennecs N-body example with independent SimCell systems, source slot probabilities, sibling-only Attractor relations, and a semi-implicit Euler update.
- [x] Add 1, 25, 100, and 400 cell presets, pause/reset/time-scale controls, pan/zoom, trails, and honest CPU/FPS labels.
- [x] Add semantic simulation tests, lint, formatting, typecheck, and production build.
- [x] Verify the 100-cell scene, low-speed frames, camera controls, and console health in a real browser. Save an actual screenshot for Showcase.
- [ ] Publish the updated standalone repo and GitHub Pages demo. No npm publishing.

## Implementation notes

- [x] Initialize the standalone repo, package toolchain, task plan, brand mark, and responsive UI shell.
- [x] Implement the fixed-capacity Pixi cell-grid adapter with body trails and direct CPU metrics loop.
- [x] Add Pages CI and the isolated static nginx container config.
- [x] Capture the initial galaxy prototype at `.profiles/nbody.jpg` and verify controls/resizing. The screenshot is stale after the source-style grid update.
- [x] Capture the source-style grid and trail scene at `.profiles/nbody-fennecs.jpg`. WebGPU, 100 cells, 291 bodies, and zero browser console errors were observed.

- Simulation contract is a persistent `Float32Array` snapshot with stride 4 `[worldX, worldY, size, colorIndex]`, cellCount 0..400, actual body count 0..2000, deterministic reset, resize, dispose, bounded fixed-step `step(dtSeconds, speed)`, and `lastStepCpuMs`.
- Render positions are source cell centers plus scaled local body positions, normalized by the 400-unit source grid spacing. Snapshot size includes cell scale and squared body mass.
- Renderer uses PixiJS 8's `ParticleContainer` with a shared circle texture and 2000 fixed slots.
- Use the existing ForgeECS mark from the sibling library's public brand assets.
- Simulation source belongs to the ECS agent under `src/simulation/**` and `src/metrics/**`. App/render/UI remain owned by the app agent.
