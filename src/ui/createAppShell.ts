/** Creates controls shared by the standalone page and native website scene. */
export function createAppShell(root: HTMLElement, embedded: boolean): void {
  root.innerHTML = `    <div class="app-shell">
      <header class="topbar">
        <a class="brand" href="https://forge-ecs.vikbite.eu/" aria-label="ForgeECS home">
          <img src="./brand/logo.svg" alt="" width="34" height="34" />
          <span>ForgeECS</span>
        </a>
        <span class="demo-tag">LIVE SIMULATION</span>
      </header>

      <main class="layout">
        <section class="stage-column" aria-label="N-body grid of independent systems">
          <div class="scene-frame" id="scene-frame">
            <div class="scene-vignette" aria-hidden="true"></div>
            <div class="scene-overlay">
              <span class="live-indicator"
                ><span></span> <span id="run-status">RUNNING LOCALLY</span></span
              >
              <span class="backend-label" id="backend-label">Starting renderer…</span>
            </div>
            <div class="canvas-host" id="canvas-host"></div>
            <div class="scene-hint">Drag to pan <span>·</span> Scroll to zoom</div>
            <div class="scene-camera-controls" role="group" aria-label="Camera controls">
              <button
                class="camera-button camera-step"
                id="zoom-out-button"
                type="button"
                aria-label="Zoom out"
                title="Zoom out"
              >
                −
              </button>
              <button
                class="camera-button camera-step"
                id="zoom-in-button"
                type="button"
                aria-label="Zoom in"
                title="Zoom in"
              >
                +
              </button>
              <button
                class="camera-button camera-reset"
                id="reset-view-button"
                type="button"
                aria-label="Reset camera view"
              >
                Reset view
              </button>
            </div>
          </div>
          <p class="canvas-note">
            Each cell is an independent gravity system. Bodies attract their cell siblings, with
            source-inspired trails.
          </p>
        </section>

        <aside class="control-panel">
          <div class="intro">
            <div class="eyebrow">FORGEECS SHOWCASE</div>
            <h1>N-body</h1>
            <p>
              Explore independent SimCell systems arranged on a grid. Gravity acts within each cell
              through ForgeECS relations, and PixiJS renders the moving bodies and trails.
            </p>
          </div>

          <div class="control-block">
            <div class="section-heading">
              <label for="cell-count">Systems / cells</label>
              <output id="cell-count-value">100</output>
            </div>
            <select id="cell-count" aria-label="Number of independent systems">
              <option value="1">1 cell</option>
              <option value="25">25 cells</option>
              <option value="100" selected>100 cells</option>
              <option value="400">400 cells</option>
            </select>
          </div>

          <div class="control-block">
            <div class="section-heading">
              <label for="time-scale">Time scale</label>
              <output id="time-scale-value">1.0×</output>
            </div>
            <input id="time-scale" type="range" min="0" max="3" step="0.1" value="1" />
            <div class="range-ends"><span>Paused</span><span>3.0×</span></div>
          </div>

          <div class="button-row">
            <button class="button button-primary" id="pause-button" type="button">Pause</button>
            <button class="button button-secondary" id="reset-button" type="button">Reset</button>
          </div>

          <section class="metrics" aria-label="Live performance metrics">
            <div class="metrics-title">LIVE PERFORMANCE</div>
            <div class="metric-row"><span>Frame rate</span><strong id="fps-value">—</strong></div>
            <div class="metric-row">
              <span>Active bodies</span><strong id="active-body-count-value">—</strong>
            </div>
            <div class="metric-row">
              <span>Simulation CPU</span><strong id="simulation-value">—</strong>
            </div>
            <div class="metric-row">
              <span>Renderer update CPU</span><strong id="update-value">—</strong>
            </div>
            <div class="metric-row">
              <span>Render call CPU</span><strong id="render-value">—</strong>
            </div>
            <p class="metrics-footnote">
              CPU timings show JavaScript work. GPU execution time is not measured.
            </p>
          </section>

          <footer class="panel-footer">
            <a href="https://github.com/VitProg/forge-ecs-nbody">Source on GitHub ↗</a>
            <span>ForgeECS · PixiJS 8</span>
          </footer>
        </aside>
      </main>
    </div>
`;
  if (embedded) {
    root.querySelector('.app-shell')?.classList.add('app-shell--embedded');
    root.querySelector('.brand img')?.remove();
  }
}
