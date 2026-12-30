import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const screen3d = vi.hoisted(() => ({ scene: null, camera: null }));

// Only the browser's drawing boundary is replaced: jsdom has neither WebGL nor a canvas context.
vi.mock('three', async (importOriginal) => {
  const three = await importOriginal();
  class WebGLRenderer {
    constructor() {
      const canvas = document.createElement('canvas');
      canvas.setPointerCapture = () => {};
      canvas.releasePointerCapture = () => {};
      canvas.getBoundingClientRect = () => /** @type {DOMRect} */ ({
        left: parseFloat(canvas.style.left), top: parseFloat(canvas.style.top),
        width: canvas.width, height: canvas.height
      });
      this.domElement = canvas;
    }
    setSize(width, height) {
      this.domElement.width = width;
      this.domElement.height = height;
    }
    render(scene, camera) {
      // The real renderer does this, and picking relies on it.
      scene.updateMatrixWorld();
      camera.updateMatrixWorld();
      screen3d.scene = scene;
      screen3d.camera = camera;
    }
  }
  return { ...three, WebGLRenderer };
});

const TRAPEZOID = '台形';
const TRIANGLE = '正三角形 (角切り)';
const FACE_COUNT = 6;
// Opposite corners of the front face; their midpoint is the face center.
const FRONT_DIAGONAL = ['V:0', 'V:5'];
const PAGE = `
  <nav class="navbar"></nav><span id="count"></span>
  <div id="react-root"></div><div id="alert-container"></div>
  <div id="mode-bar-root"></div><div id="react-side-panel-root"></div>`;

describe('engine API', () => {
  let listeners;
  const api = () => globalThis.__engine;
  const run = ms => vi.advanceTimersByTimeAsync(ms);
  const settle = async () => {
    for (let i = 0; i < 40; i += 1) {
      await run(500);
      if (!api().getNetStepInfo().isPlaying) return;
    }
    throw new Error('The net did not settle.');
  };
  const pointer = (type, { x, y }) => document.querySelector('canvas').dispatchEvent(
    new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, bubbles: true })
  );
  const click = point => ['pointermove', 'pointerdown', 'pointerup'].forEach(type => pointer(type, point));
  const clickSnap = id => click(api().projectSnapPointToClient(id));
  const faceTurns = () => {
    const turns = [];
    screen3d.scene.traverse(({ userData, quaternion }) => {
      if (userData.type === 'face') turns.push(quaternion.w);
    });
    return turns;
  };
  const turnedFaces = () => faceTurns().filter(w => Math.abs(w) < 0.999).length;
  const openNet = async () => {
    api().setUiMode('net');
    api().startNetSelection();
    const [a, b] = FRONT_DIAGONAL.map(id => api().projectSnapPointToClient(id));
    click({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    expect(api().getNetVisible()).toBe(true);
    await settle();
    await run(1600);
  };

  beforeEach(async () => {
    vi.useFakeTimers({
      toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout', 'Date']
    });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(/** @type {any} */ ({
      measureText: () => ({ width: 40 }), fillText() {}, clearRect() {}
    }));
    listeners = [];
    const add = window.addEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation((...args) => {
      listeners.push(args);
      add(...args);
    });
    document.body.innerHTML = PAGE;
    vi.resetModules();
    await import('../../main.ts');
    await run(100);
  });

  afterEach(() => {
    listeners.forEach(args => window.removeEventListener(...args));
    vi.restoreAllMocks();
    vi.useRealTimers();
    document.body.innerHTML = '';
    delete globalThis.__engine;
  });

  it('applies a preset, turns the camera to the cut face and flips the cut', async () => {
    const start = screen3d.camera.position.clone();
    api().applyPreset(TRAPEZOID);
    expect(api().getSelectedSnapIds()).toHaveLength(3);
    await run(4000);
    expect(document.getElementById('react-root').textContent).toContain('頂点 B を通る切断面です。');
    expect(screen3d.camera.position.distanceTo(start)).toBeGreaterThan(1);

    const turned = screen3d.camera.position.clone();
    const selected = api().getSelectedSnapIds();
    api().flipCut();
    await run(1000);
    expect(api().getSelectedSnapIds()).toEqual(selected);
    expect(screen3d.camera.position.distanceTo(turned)).toBeLessThan(1e-6);
  });

  it('cuts through three clicked vertices only in cut mode', async () => {
    clickSnap('V:0');
    expect(api().getSelectedSnapIds()).toEqual([]);

    api().setUiMode('cut');
    ['V:0', 'V:2', 'V:5'].forEach(clickSnap);
    await run(100);
    expect(api().getSelectedSnapIds()).toEqual(['V:0', 'V:2', 'V:5']);
    expect(api().getUiMode()).toBe('rotate');
    expect(document.getElementById('react-root').textContent).toContain('解説');

    api().resetScene();
    await run(100);
    expect(api().getSelectedSnapIds()).toEqual([]);
    expect(document.getElementById('react-root').textContent).toBe('');
  });

  it('resizes the solid, keeps vertex names and rejects invalid input', async () => {
    const labels = ['P', 'Q', 'R', 'S', 'T', 'U', 'W', 'X'];
    api().configureVertexLabels(labels);
    api().configureCube(10, 6, 4);
    expect(api().getCubeSize()).toEqual({ lx: 10, ly: 6, lz: 4 });
    expect(Object.values(api().getVertexLabelMap())).toEqual(labels);

    api().applyPreset(TRAPEZOID);
    const selected = api().getSelectedSnapIds();
    api().configureCube(0, 6, 4);
    api().configureVertexLabels(['A', 'A', 'C', 'D', 'E', 'F', 'G', 'H']);
    expect(api().getCubeSize()).toEqual({ lx: 10, ly: 6, lz: 4 });
    expect(Object.values(api().getVertexLabelMap())).toEqual(labels);
    expect(api().getSelectedSnapIds()).toEqual(selected);
    expect(document.querySelectorAll('.alert')).toHaveLength(2);
  });

  it('unfolds every face and folds them back', async () => {
    await openNet();
    expect(turnedFaces()).toBe(0);

    api().startNetUnfold();
    expect(api().getNetStepInfo().isPlaying).toBe(true);
    await settle();
    expect(turnedFaces()).toBe(FACE_COUNT - 1);

    api().startNetFold();
    await settle();
    expect(api().getNetVisible()).toBe(false);
    expect(turnedFaces()).toBe(0);
  });

  it('moves one face for each step', async () => {
    await openNet();
    api().setNetPlaybackMode('step');
    api().stepNetForward();
    await settle();
    expect(api().getNetStepInfo()).toEqual({ mode: 'step', stepIndex: 1, stepCount: FACE_COUNT - 1, isPlaying: false });
    // The opposite face hangs on the first face, so it turns along with it.
    expect(turnedFaces()).toBe(2);
    api().stepNetForward();
    await settle();
    expect(turnedFaces()).toBe(3);

    api().stepNetBackward();
    await settle();
    expect(turnedFaces()).toBe(2);
    api().startNetFold();
    await settle();
    expect(api().getNetStepInfo().stepIndex).toBe(0);
    api().startNetFold();
    await settle();
    expect(api().getNetVisible()).toBe(false);
  });

  it('applies the last change once a folding net is closed', async () => {
    await openNet();
    api().startNetUnfold();
    await settle();
    api().applyPreset(TRIANGLE);
    api().applyPreset(TRAPEZOID);
    expect(api().getNetVisible()).toBe(true);
    expect(api().getSelectedSnapIds()).toEqual([]);

    await settle();
    expect(api().getNetVisible()).toBe(false);
    const applied = api().getSelectedSnapIds();
    api().applyPreset(TRAPEZOID);
    expect(api().getSelectedSnapIds()).toEqual(applied);
    expect(applied).toHaveLength(3);
  });

  it('walks through a learning solution and ends with the cut', async () => {
    const { totalSteps } = api().startLearningSolution(['V:0', 'V:2', 'V:5']);
    // One introduction, three marks, three lines and the cut.
    expect(totalSteps).toBe(8);
    const steps = [];
    for (let i = 0; i < totalSteps; i += 1) {
      const step = api().advanceLearningStep();
      await run(5100);
      steps.push(await step);
    }
    expect(steps[1].instruction).toContain('頂点Aに印をつけよう。');
    expect(steps.map(({ done }) => done)).toEqual([...Array(7).fill(false), true]);
    expect(api().getSelectedSnapIds()).toEqual(['V:0', 'V:2', 'V:5']);
    expect(await api().advanceLearningStep()).toEqual({ done: true });
  });
});
