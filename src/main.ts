/// <reference types="vite/client" />

import { Application, RendererType } from 'pixi.js';
import type { DevtoolsConnection } from '@forge-ecs/devtools';
import { CellGridRenderer } from './render/CellGridRenderer.js';
import {
  MAX_N_BODY_COUNT,
  MAX_TIME_SCALE,
  NBodySimulation,
} from './simulation/n-body-simulation.js';

const CAPACITY = MAX_N_BODY_COUNT;
const initialCellCount = 100;
const appShell = document.querySelector<HTMLElement>('.app-shell');
const canvasHost = document.querySelector<HTMLDivElement>('#canvas-host');
const sceneFrame = document.querySelector<HTMLDivElement>('#scene-frame');
const cellCountSelect = document.querySelector<HTMLSelectElement>('#cell-count');
const cellCountValue = document.querySelector<HTMLOutputElement>('#cell-count-value');
const activeBodyCountValue = document.querySelector<HTMLElement>('#active-body-count-value');
const zoomOutButton = document.querySelector<HTMLButtonElement>('#zoom-out-button');
const zoomInButton = document.querySelector<HTMLButtonElement>('#zoom-in-button');
const resetViewButton = document.querySelector<HTMLButtonElement>('#reset-view-button');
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
  appShell === null ||
  canvasHost === null ||
  sceneFrame === null ||
  cellCountSelect === null ||
  cellCountValue === null ||
  activeBodyCountValue === null ||
  zoomOutButton === null ||
  zoomInButton === null ||
  resetViewButton === null ||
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

if (new URLSearchParams(window.location.search).get('embed') === '1') {
  appShell.classList.add('app-shell--embedded');
}

const simulation = new NBodySimulation(initialCellCount, 1);
let disposed = false;
let devtoolsConnection: DevtoolsConnection | undefined;
if (import.meta.env.DEV && !import.meta.env.SSR) {
  void import('@forge-ecs/devtools')
    .then(({ attachDevtools }) => {
      const connection = attachDevtools({ enabled: true });
      if (disposed) {
        connection.dispose();
        return;
      }

      devtoolsConnection = connection;
      simulation.attachDevtools(connection);
    })
    .catch((error: unknown) => {
      console.error('Could not attach ForgeECS DevTools to the N-body world.', error);
    });
}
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
const activePointers = new Map<number, { x: number; y: number }>();
let previousPinchCenterX = 0;
let previousPinchCenterY = 0;
let previousPinchDistance = 0;
let lastFrameTime = performance.now();
let fpsWindowStart = lastFrameTime;
let fpsFrames = 0;
let frameRequestId = 0;

const formatMs = (milliseconds: number): string => {
  return `${milliseconds.toFixed(2)} ms`;
};

const clampZoom = (value: number): number => {
  return Math.min(2.5, Math.max(0.55, value));
};

const resetCameraView = (): void => {
  zoom = 1;
  panX = 0;
  panY = 0;
};

const getPinchMetrics = (): { centerX: number; centerY: number; distance: number } | null => {
  if (activePointers.size < 2) {
    return null;
  }

  const points = Array.from(activePointers.values()).slice(0, 2);
  const first = points[0];
  const second = points[1];
  if (first === undefined || second === undefined) {
    return null;
  }

  const deltaX = second.x - first.x;
  const deltaY = second.y - first.y;
  return {
    centerX: (first.x + second.x) * 0.5,
    centerY: (first.y + second.y) * 0.5,
    distance: Math.max(Math.hypot(deltaX, deltaY), 1),
  };
};

const rebasePointerGesture = (): void => {
  const metrics = getPinchMetrics();
  if (metrics === null) {
    previousPinchCenterX = 0;
    previousPinchCenterY = 0;
    previousPinchDistance = 0;
    return;
  }

  previousPinchCenterX = metrics.centerX;
  previousPinchCenterY = metrics.centerY;
  previousPinchDistance = metrics.distance;
};

const zoomAt = (factor: number, anchorX: number, anchorY: number): void => {
  const bounds = canvasHost.getBoundingClientRect();
  const localX = anchorX - bounds.left;
  const localY = anchorY - bounds.top;
  const centerX = bounds.width * 0.5;
  const centerY = bounds.height * 0.5;
  const priorZoom = zoom;
  const nextZoom = clampZoom(priorZoom * factor);
  const ratio = nextZoom / priorZoom;

  panX = localX - centerX - (localX - centerX - panX) * ratio;
  panY = localY - centerY - (localY - centerY - panY) * ratio;
  zoom = nextZoom;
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
  resetCameraView();
});

canvasHost.addEventListener('pointerdown', (event: PointerEvent) => {
  activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  canvasHost.setPointerCapture(event.pointerId);
  rebasePointerGesture();
});

canvasHost.addEventListener('pointermove', (event: PointerEvent) => {
  const previous = activePointers.get(event.pointerId);
  if (previous === undefined) {
    return;
  }

  activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (activePointers.size === 1) {
    panX += event.clientX - previous.x;
    panY += event.clientY - previous.y;
    return;
  }

  const metrics = getPinchMetrics();
  if (metrics === null || previousPinchDistance <= 0) {
    rebasePointerGesture();
    return;
  }

  const bounds = canvasHost.getBoundingClientRect();
  const previousAnchorX = previousPinchCenterX - bounds.left;
  const previousAnchorY = previousPinchCenterY - bounds.top;
  const currentAnchorX = metrics.centerX - bounds.left;
  const currentAnchorY = metrics.centerY - bounds.top;
  const centerX = bounds.width * 0.5;
  const centerY = bounds.height * 0.5;
  const priorZoom = zoom;
  const nextZoom = clampZoom(priorZoom * (metrics.distance / previousPinchDistance));
  const ratio = nextZoom / priorZoom;

  panX = currentAnchorX - centerX - (previousAnchorX - centerX - panX) * ratio;
  panY = currentAnchorY - centerY - (previousAnchorY - centerY - panY) * ratio;
  zoom = nextZoom;
  previousPinchCenterX = metrics.centerX;
  previousPinchCenterY = metrics.centerY;
  previousPinchDistance = metrics.distance;
});

const endPointer = (event: PointerEvent): void => {
  if (!activePointers.delete(event.pointerId)) {
    return;
  }

  rebasePointerGesture();
};

canvasHost.addEventListener('pointerup', endPointer);
canvasHost.addEventListener('pointercancel', endPointer);
canvasHost.addEventListener('lostpointercapture', endPointer);

zoomOutButton.addEventListener('click', () => {
  const bounds = canvasHost.getBoundingClientRect();
  zoomAt(1 / 1.2, bounds.left + bounds.width * 0.5, bounds.top + bounds.height * 0.5);
});

zoomInButton.addEventListener('click', () => {
  const bounds = canvasHost.getBoundingClientRect();
  zoomAt(1.2, bounds.left + bounds.width * 0.5, bounds.top + bounds.height * 0.5);
});

resetViewButton.addEventListener('click', resetCameraView);

canvasHost.addEventListener(
  'wheel',
  (event: WheelEvent) => {
    event.preventDefault();
    zoom = clampZoom(zoom * Math.exp(-event.deltaY * 0.001));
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

const dispose = (): void => {
  if (disposed) {
    return;
  }
  disposed = true;
  activePointers.clear();
  cancelAnimationFrame(frameRequestId);
  resizeObserver.disconnect();
  simulation.dispose();
  devtoolsConnection?.dispose();
  app.stage.removeChild(renderer.root);
  renderer.destroy();
  app.destroy({ removeView: true });
};

window.addEventListener('pagehide', (event: PageTransitionEvent) => {
  if (!event.persisted) {
    dispose();
  }
});

const hotModule = (import.meta as ImportMeta & { hot?: { dispose(callback: () => void): void } })
  .hot;
hotModule?.dispose(dispose);
