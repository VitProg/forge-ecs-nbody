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
import './styles.css';
import { createAppShell } from './ui/createAppShell';
export interface NBodyDemo {
  readonly ready: Promise<void>;
  dispose(): void;
}
/** Mounts one owned scene and releases it on route exit, including pending startup. */
export function mountDemo(host: HTMLElement, options: { embedded?: boolean } = {}): NBodyDemo {
  const root = document.createElement('div');
  root.className = 'forge-nbody-demo';
  host.appendChild(root);
  createAppShell(root, options.embedded ?? false);
  const listeners = new AbortController();
  let initialized = false;
  let frameRequestId = 0;
  let resizeObserver: ResizeObserver | undefined;
  let releaseRenderer: (() => void) | undefined;
  const activePointers = new Map<number, { x: number; y: number }>();
  const appShell = root.querySelector<HTMLElement>('.app-shell');
  const canvasHost = root.querySelector<HTMLDivElement>('#canvas-host');
  const sceneFrame = root.querySelector<HTMLDivElement>('#scene-frame');
  const cellCountSelect = root.querySelector<HTMLSelectElement>('#cell-count');
  const cellCountValue = root.querySelector<HTMLOutputElement>('#cell-count-value');
  const activeBodyCountValue = root.querySelector<HTMLElement>('#active-body-count-value');
  const zoomOutButton = root.querySelector<HTMLButtonElement>('#zoom-out-button');
  const zoomInButton = root.querySelector<HTMLButtonElement>('#zoom-in-button');
  const resetViewButton = root.querySelector<HTMLButtonElement>('#reset-view-button');
  const timeScaleInput = root.querySelector<HTMLInputElement>('#time-scale');
  const timeScaleValue = root.querySelector<HTMLOutputElement>('#time-scale-value');
  const pauseButton = root.querySelector<HTMLButtonElement>('#pause-button');
  const resetButton = root.querySelector<HTMLButtonElement>('#reset-button');
  const backendLabel = root.querySelector<HTMLSpanElement>('#backend-label');
  const runStatus = root.querySelector<HTMLSpanElement>('#run-status');
  const fpsValue = root.querySelector<HTMLElement>('#fps-value');
  const simulationValue = root.querySelector<HTMLElement>('#simulation-value');
  const updateValue = root.querySelector<HTMLElement>('#update-value');
  const renderValue = root.querySelector<HTMLElement>('#render-value');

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

  if (options.embedded) {
    appShell.classList.add('app-shell--embedded');
  }

  const simulation = new NBodySimulation(initialCellCount, 1);
  let disposed = false;
  let devtoolsConnection: DevtoolsConnection | undefined;
  const app = new Application();

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    listeners.abort();
    activePointers.clear();
    cancelAnimationFrame(frameRequestId);
    resizeObserver?.disconnect();
    devtoolsConnection?.dispose();
    simulation.dispose();
    if (releaseRenderer) releaseRenderer();
    else if (initialized) app.destroy({ removeView: true });
    root.remove();
  };
  const ready = (async (): Promise<void> => {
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

    initialized = true;
    if (disposed) {
      app.destroy({ removeView: true });
      return;
    }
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
    releaseRenderer = (): void => {
      app.stage.removeChild(renderer.root);
      app.destroy({ removeView: true });
      renderer.destroy();
    };
    renderer.setCellCount(simulation.cellCount);
    activeBodyCountValue.textContent = simulation.count.toLocaleString();
    app.stage.addChild(renderer.root);

    {
      void import('./debug/pixi-devtools')
        .then(({ attachNBodyDevtools }) => {
          if (disposed) return;
          devtoolsConnection = attachNBodyDevtools(simulation, renderer, app.renderer);
        })
        .catch((error: unknown) => {
          console.error('Could not attach ForgeECS DevTools to the N-body world.', error);
        });
    }

    let paused = false;
    let timeScale = Number(timeScaleInput.value);
    let zoom = 1;
    let panX = 0;
    let panY = 0;

    let previousPinchCenterX = 0;
    let previousPinchCenterY = 0;
    let previousPinchDistance = 0;
    let lastFrameTime = performance.now();
    let fpsWindowStart = lastFrameTime;
    let fpsFrames = 0;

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

    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvasHost);
    resize();

    cellCountSelect.addEventListener(
      'change',
      () => {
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
      },
      { signal: listeners.signal },
    );

    timeScaleInput.addEventListener(
      'input',
      () => {
        timeScale = Math.min(Math.max(Number(timeScaleInput.value), 0), MAX_TIME_SCALE);
        const label = `${timeScale.toFixed(1)}×`;
        timeScaleValue.value = label;
        timeScaleValue.textContent = label;
        updateRunStatus();
      },
      { signal: listeners.signal },
    );

    pauseButton.addEventListener(
      'click',
      () => {
        paused = !paused;
        pauseButton.textContent = paused ? 'Resume' : 'Pause';
        updateRunStatus();
      },
      { signal: listeners.signal },
    );

    resetButton.addEventListener(
      'click',
      () => {
        simulation.reset(Number(cellCountSelect.value), 1);
        renderer.setCellCount(simulation.cellCount);
        renderer.clearTrails();
        activeBodyCountValue.textContent = simulation.count.toLocaleString();
        resetCameraView();
      },
      { signal: listeners.signal },
    );

    canvasHost.addEventListener(
      'pointerdown',
      (event: PointerEvent) => {
        activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        canvasHost.setPointerCapture(event.pointerId);
        rebasePointerGesture();
      },
      { signal: listeners.signal },
    );

    canvasHost.addEventListener(
      'pointermove',
      (event: PointerEvent) => {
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
      },
      { signal: listeners.signal },
    );

    const endPointer = (event: PointerEvent): void => {
      if (!activePointers.delete(event.pointerId)) {
        return;
      }

      rebasePointerGesture();
    };

    canvasHost.addEventListener('pointerup', endPointer, { signal: listeners.signal });
    canvasHost.addEventListener('pointercancel', endPointer, { signal: listeners.signal });
    canvasHost.addEventListener('lostpointercapture', endPointer, { signal: listeners.signal });

    zoomOutButton.addEventListener(
      'click',
      () => {
        const bounds = canvasHost.getBoundingClientRect();
        zoomAt(1 / 1.2, bounds.left + bounds.width * 0.5, bounds.top + bounds.height * 0.5);
      },
      { signal: listeners.signal },
    );

    zoomInButton.addEventListener(
      'click',
      () => {
        const bounds = canvasHost.getBoundingClientRect();
        zoomAt(1.2, bounds.left + bounds.width * 0.5, bounds.top + bounds.height * 0.5);
      },
      { signal: listeners.signal },
    );

    resetViewButton.addEventListener('click', resetCameraView, { signal: listeners.signal });

    canvasHost.addEventListener(
      'wheel',
      (event: WheelEvent) => {
        event.preventDefault();
        zoom = clampZoom(zoom * Math.exp(-event.deltaY * 0.001));
      },
      { ...{ passive: false }, signal: listeners.signal },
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
  })().catch((error: unknown) => {
    const cancelled = disposed;
    dispose();
    if (!cancelled) throw error;
  });
  return { ready, dispose };
}
