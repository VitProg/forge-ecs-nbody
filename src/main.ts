import { Application, RendererType } from 'pixi.js';
import { CellGridRenderer } from './render/CellGridRenderer.js';
import {
  MAX_N_BODY_COUNT,
  MAX_TIME_SCALE,
  NBodySimulation,
} from './simulation/n-body-simulation.js';

const CAPACITY = MAX_N_BODY_COUNT;
const initialCellCount = 100;
const canvasHost = document.querySelector<HTMLDivElement>('#canvas-host');
const sceneFrame = document.querySelector<HTMLDivElement>('#scene-frame');
const cellCountSelect = document.querySelector<HTMLSelectElement>('#cell-count');
const cellCountValue = document.querySelector<HTMLOutputElement>('#cell-count-value');
const activeBodyCountValue = document.querySelector<HTMLElement>('#active-body-count-value');
const timeScaleInput = document.querySelector<HTMLInputElement>('#time-scale');
const timeScaleValue = document.querySelector<HTMLOutputElement>('#time-scale-value');
const pauseButton = document.querySelector<HTMLButtonElement>('#pause-button');
const resetButton = document.querySelector<HTMLButtonElement>('#reset-button');
const backendLabel = document.querySelector<HTMLSpanElement>('#backend-label');
const runStatus = document.querySelector<HTMLSpanElement>('#run-status');
const fpsValue = document.querySelector<HTMLElement>('#fps-value');
const simulationValue = document.querySelector<HTMLElement>('#simulation-value');
const updateValue = document.querySelector<HTMLElement>('#update-value');
const renderValue = document.querySelector<HTMLElement>('#render-value');

if (
  canvasHost === null ||
  sceneFrame === null ||
  cellCountSelect === null ||
  cellCountValue === null ||
  activeBodyCountValue === null ||
  timeScaleInput === null ||
  timeScaleValue === null ||
  pauseButton === null ||
  resetButton === null ||
  backendLabel === null ||
  runStatus === null ||
  fpsValue === null ||
  simulationValue === null ||
  updateValue === null ||
  renderValue === null
) {
  throw new Error('The N-body demo controls are missing from the document.');
}

const simulation = new NBodySimulation(initialCellCount, 1);
const app = new Application();
await app.init({
  width: Math.max(canvasHost.clientWidth, 1),
  height: Math.max(canvasHost.clientHeight, 1),
  backgroundColor: 0x090d13,
  antialias: true,
  autoStart: false,
  sharedTicker: false,
  resolution: Math.min(window.devicePixelRatio || 1, 2),
  preference: ['webgpu', 'webgl'],
});

app.ticker.stop();
canvasHost.appendChild(app.canvas);
if (app.renderer.type === RendererType.WEBGPU) {
  backendLabel.textContent = 'WebGPU';
} else if (app.renderer.type === RendererType.WEBGL) {
  backendLabel.textContent = 'WebGL2';
} else {
  backendLabel.textContent = 'PixiJS';
}

const renderer = new CellGridRenderer(CAPACITY);
renderer.setCellCount(simulation.cellCount);
activeBodyCountValue.textContent = simulation.count.toLocaleString();
app.stage.addChild(renderer.root);

let paused = false;
let timeScale = Number(timeScaleInput.value);
let zoom = 1;
let panX = 0;
let panY = 0;
let dragging = false;
let lastPointerX = 0;
let lastPointerY = 0;
let lastFrameTime = performance.now();
let fpsWindowStart = lastFrameTime;
let fpsFrames = 0;
let frameRequestId = 0;
let disposed = false;

const formatMs = (milliseconds: number): string => {
  return `${milliseconds.toFixed(2)} ms`;
};

const updateRunStatus = (): void => {
  if (paused) {
    runStatus.textContent = 'PAUSED';
  } else if (timeScale === 0) {
    runStatus.textContent = 'TIME SCALE ZERO';
  } else {
    runStatus.textContent = 'RUNNING LOCALLY';
  }
};

const resize = (): void => {
  const width = Math.max(canvasHost.clientWidth, 1);
  const height = Math.max(canvasHost.clientHeight, 1);
  app.renderer.resize(width, height);
  renderer.resize(width, height);
};

const resizeObserver = new ResizeObserver(resize);
resizeObserver.observe(canvasHost);
resize();

cellCountSelect.addEventListener('change', () => {
  const cellCount = Number(cellCountSelect.value);
  simulation.reset(cellCount, 1);
  renderer.setCellCount(simulation.cellCount);
  renderer.clearTrails();
  cellCountValue.value = cellCount.toLocaleString();
  cellCountValue.textContent = cellCount.toLocaleString();
  activeBodyCountValue.textContent = simulation.count.toLocaleString();
  zoom = 1;
  panX = 0;
  panY = 0;
});

timeScaleInput.addEventListener('input', () => {
  timeScale = Math.min(Math.max(Number(timeScaleInput.value), 0), MAX_TIME_SCALE);
  const label = `${timeScale.toFixed(1)}×`;
  timeScaleValue.value = label;
  timeScaleValue.textContent = label;
  updateRunStatus();
});

pauseButton.addEventListener('click', () => {
  paused = !paused;
  pauseButton.textContent = paused ? 'Resume' : 'Pause';
  updateRunStatus();
});

resetButton.addEventListener('click', () => {
  simulation.reset(Number(cellCountSelect.value), 1);
  renderer.setCellCount(simulation.cellCount);
  renderer.clearTrails();
  activeBodyCountValue.textContent = simulation.count.toLocaleString();
  zoom = 1;
  panX = 0;
  panY = 0;
});

canvasHost.addEventListener('pointerdown', (event: PointerEvent) => {
  dragging = true;
  lastPointerX = event.clientX;
  lastPointerY = event.clientY;
  canvasHost.setPointerCapture(event.pointerId);
});

canvasHost.addEventListener('pointermove', (event: PointerEvent) => {
  if (!dragging) {
    return;
  }
  panX += event.clientX - lastPointerX;
  panY += event.clientY - lastPointerY;
  lastPointerX = event.clientX;
  lastPointerY = event.clientY;
});

canvasHost.addEventListener('pointerup', () => {
  dragging = false;
});
canvasHost.addEventListener('pointercancel', () => {
  dragging = false;
});
canvasHost.addEventListener(
  'wheel',
  (event: WheelEvent) => {
    event.preventDefault();
    zoom = Math.min(2.5, Math.max(0.55, zoom * Math.exp(-event.deltaY * 0.001)));
  },
  { passive: false },
);

const frame = (timestamp: number): void => {
  if (disposed) {
    return;
  }

  const elapsedSeconds = Math.min(Math.max((timestamp - lastFrameTime) / 1000, 0), 0.1);
  lastFrameTime = timestamp;

  if (!paused && timeScale > 0) {
    simulation.step(elapsedSeconds, timeScale);
  }

  renderer.setCamera(zoom, panX, panY);
  const updateStart = performance.now();
  renderer.update(simulation.renderData, simulation.count, elapsedSeconds);
  const updateCpuMs = performance.now() - updateStart;

  const renderStart = performance.now();
  app.renderer.render(app.stage);
  const renderCpuMs = performance.now() - renderStart;

  fpsFrames += 1;
  if (timestamp - fpsWindowStart >= 500) {
    const fps = (fpsFrames * 1000) / (timestamp - fpsWindowStart);
    fpsValue.textContent = `${fps.toFixed(0)} FPS`;
    simulationValue.textContent =
      paused || timeScale === 0 ? '—' : formatMs(simulation.lastStepCpuMs);
    updateValue.textContent = formatMs(updateCpuMs);
    renderValue.textContent = formatMs(renderCpuMs);
    fpsFrames = 0;
    fpsWindowStart = timestamp;
  }

  frameRequestId = requestAnimationFrame(frame);
};

frameRequestId = requestAnimationFrame(frame);

window.addEventListener('pagehide', (event: PageTransitionEvent) => {
  if (event.persisted) {
    return;
  }

  disposed = true;
  cancelAnimationFrame(frameRequestId);
  resizeObserver.disconnect();
  simulation.dispose();
  app.stage.removeChild(renderer.root);
  renderer.destroy();
  app.destroy({ removeView: true });
});
