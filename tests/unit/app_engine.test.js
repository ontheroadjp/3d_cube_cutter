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

  describe('learning mode', () => {
    const LINE_MS = 5100;
    // Problem title, shape and the share of the smaller part on the standard cube.
    const PROBLEMS = [
      ['3頂点切断の基本', '正三角形', '1/6'],
      ['中点切断', '正六角形', '1/2'],
      ['辺の比率切断', '二等辺三角形', '21/2000'],
      ['台形切断', '台形', '139/600'],
      ['水平な切断', '正方形（長方形の特別な形）', '3/10'],
      ['対角線を含む切断', '長方形', '1/2'],
      ['正方形切断', '正方形（長方形の特別な形）', '1/4'],
      ['五角形切断', '五角形', '5/16'],
      ['ひし形切断', 'ひし形', '1/2'],
      ['正六角形切断', '正六角形', '1/2'],
    ];
    const panel = () => document.querySelector('.chatgpt-panel');
    const board = () => document.getElementById('react-root').textContent;
    const button = name => [...panel().querySelectorAll('button')]
      .find(({ textContent }) => textContent === name || textContent.startsWith(`${name}やさしい`)
        || textContent.startsWith(`${name}ふつう`) || textContent.startsWith(`${name}むずかしい`));
    const press = async (name) => {
      expect(button(name), name).toBeTruthy();
      button(name).click();
      await run(50);
    };
    const openPanel = async () => {
      /** @type {HTMLButtonElement} */ (document.querySelector('[title="Learning"]')).click();
      await run(300);
    };
    const guideCount = () => {
      let count = 0;
      // Vertices are red as well, but only the drawn section lines are red lines.
      screen3d.scene.children.forEach(({ isLine, material }) => {
        if (isLine && material.color.getHex() === 0xff0000) count += 1;
      });
      return count;
    };
    const advanceTo = async (status) => {
      while (api().getLearningState().status !== status) {
        await press('次へ');
        if (api().getLearningState().isRunning) await run(LINE_MS);
      }
    };

    it('lists every problem with its difficulty and announces the standard cube', async () => {
      await openPanel();
      expect(api().getLearningProblems().map(({ title }) => title)).toEqual(PROBLEMS.map(([title]) => title));
      PROBLEMS.forEach(([title]) => expect(button(title), title).toBeTruthy());
      expect(panel().textContent).toContain('1辺8cmの立方体');
      expect(panel().textContent).toContain('自動で戻りません');
    });

    it.each(PROBLEMS)('completes %s from the panel', async (title, shape, smallerPart) => {
      await openPanel();
      await press(title);
      const { problem } = api().getLearningState();
      await advanceTo('finished');

      expect(api().getSelectedSnapIds()).toEqual(problem.snapIds);
      expect(panel().textContent).toContain('完成！');
      expect(button('次へ')).toBeUndefined();
      expect(board()).toContain(`切断面の形は ${shape} です。`);
      expect(board()).toContain('切断面の面積');
      expect(board()).toContain(`全体の ${smallerPart}）`);
    });

    it('shows the step, its reason and the progress, and ignores a second press while drawing', async () => {
      await openPanel();
      await press('3頂点切断の基本');
      expect(panel().textContent).toContain('手順 0 / 8');
      await press('次へ');
      await press('次へ');
      expect(panel().textContent).toContain('頂点Aに印をつけよう。');
      expect(panel().textContent).toContain('問題文にある条件は最初に書き込むよ。');
      expect(api().getSelectedSnapIds()).toEqual(['V:0']);
      await press('次へ');
      await press('次へ');

      await press('次へ');
      expect(button('次へ').disabled).toBe(true);
      api().advanceLearningStep();
      await run(LINE_MS);
      expect(panel().textContent).toContain('手順 5 / 8');
      expect(button('次へ').disabled).toBe(false);
    });

    it('cuts at once, and the interrupted line changes nothing afterwards', async () => {
      await openPanel();
      await press('3頂点切断の基本');
      for (let i = 0; i < 5; i += 1) await press('次へ');
      expect(api().getLearningState().isRunning).toBe(true);
      await press('今すぐ切断');
      const result = board();
      expect(api().getLearningState()).toMatchObject({ status: 'finished', stepIndex: 8 });
      expect(result).toContain('全体の 1/6');

      await run(LINE_MS);
      expect(api().getLearningState().status).toBe('finished');
      expect(board()).toBe(result);
    });

    it('exchanges the measured parts when the cut is inverted', async () => {
      await openPanel();
      await press('3頂点切断の基本');
      api().flipCut();
      expect(api().getLearningState().status).toBe('active');
      await press('今すぐ切断');
      expect(board()).toContain('5 : 1');
      api().flipCut();
      await run(50);
      expect(board()).toContain('1 : 5');
    });

    it('restarts and returns to the list without leftovers', async () => {
      await openPanel();
      await press('3頂点切断の基本');
      for (let i = 0; i < 5; i += 1) await press('次へ');
      expect(guideCount()).toBeGreaterThan(0);
      await press('最初から');
      expect(api().getLearningState()).toMatchObject({ status: 'active', stepIndex: 0, isRunning: false });
      expect(api().getSelectedSnapIds()).toEqual([]);
      expect(guideCount()).toBe(0);
      expect(board()).toBe('');
      await run(LINE_MS);
      expect(api().getLearningState().stepIndex).toBe(0);

      await advanceTo('finished');
      await press('一覧に戻る');
      expect(button('台形切断')).toBeTruthy();
      expect(api().getSelectedSnapIds()).toEqual([]);
      expect(board()).toBe('');
    });

    it('drops a half-solved problem on reset and when the panel closes, but keeps a finished cut', async () => {
      await openPanel();
      await press('3頂点切断の基本');
      for (let i = 0; i < 5; i += 1) await press('次へ');
      api().resetScene();
      await run(LINE_MS);
      expect(api().getLearningState()).toEqual({ status: 'list' });
      expect(board()).toBe('');

      const close = async () => {
        /** @type {HTMLButtonElement} */ (panel().querySelector('[title="閉じる"]')).click();
        await run(300);
      };
      await openPanel();
      await press('3頂点切断の基本');
      await press('次へ');
      await press('次へ');
      await close();
      expect(api().getLearningState()).toEqual({ status: 'list' });
      expect(api().getSelectedSnapIds()).toEqual([]);

      await openPanel();
      await press('3頂点切断の基本');
      await press('今すぐ切断');
      await close();
      expect(api().getSelectedSnapIds()).toHaveLength(3);
      expect(board()).toContain('全体の 1/6');
    });

    it('starts on the standard cube and leaves it in place afterwards', async () => {
      api().configureCube(10, 6, 4);
      api().configureVertexLabels(['P', 'Q', 'R', 'S', 'T', 'U', 'W', 'X']);
      await openPanel();
      expect(api().getCubeSize()).toEqual({ lx: 10, ly: 6, lz: 4 });
      await press('3頂点切断の基本');
      expect(api().getCubeSize()).toEqual({ lx: 8, ly: 8, lz: 8 });
      await press('今すぐ切断');
      expect(board()).toContain('頂点 A を通る切断面です。');
      await press('一覧に戻る');
      expect(api().getCubeSize()).toEqual({ lx: 8, ly: 8, lz: 8 });
      expect(api().getVertexLabelMap()).toBeNull();
    });

    it('waits for a folding net before it starts, and stops while a net is open', async () => {
      await openNet();
      api().startNetUnfold();
      await settle();
      await openPanel();
      await press('3頂点切断の基本');
      expect(api().getNetVisible()).toBe(true);
      expect(api().getLearningState()).toEqual({ status: 'list' });
      await settle();
      expect(api().getNetVisible()).toBe(false);
      expect(api().getLearningState()).toMatchObject({ status: 'active', stepIndex: 0 });
      await press('次へ');
      await press('次へ');
      expect(api().getSelectedSnapIds()).toEqual(['V:0']);

      await run(2000);
      await openNet();
      await press('次へ');
      await press('今すぐ切断');
      expect(api().getLearningState()).toMatchObject({ status: 'active', stepIndex: 2 });
      expect(document.getElementById('alert-container').textContent).toContain('展開図を閉じてから');
    });
  });

  describe('display settings', () => {
    const FACE_DIAGONALS = [['V:0', 'V:5'], ['V:1', 'V:6'], ['V:4', 'V:6'], ['V:0', 'V:2'], ['V:0', 'V:7'], ['V:3', 'V:6']];
    const isShown = (object) => {
      for (let node = object; node; node = node.parent) {
        if (!node.visible) return false;
      }
      return true;
    };
    const collect = (predicate) => {
      const found = [];
      screen3d.scene.traverse((object) => {
        if (predicate(object)) found.push(object);
      });
      return found;
    };
    const visibleSprites = () => collect((obj) => obj.isSprite && isShown(obj));
    const faceMeshes = () => collect((obj) => obj.userData?.type === 'face');
    const facePoseSnapshot = () => faceMeshes().map((mesh) => ({
      faceId: mesh.userData.faceId,
      visible: isShown(mesh),
      position: mesh.position.toArray(),
      quaternion: mesh.quaternion.toArray(),
    }));
    const visibleSelectionMarkers = () => collect(
      (obj) => obj.isMesh && obj.geometry?.type === 'SphereGeometry' && obj.material?.opacity === 1
        && !obj.userData?.type && isShown(obj)
    );
    const visibleCutPointMarkers = () => collect((obj) => obj.userData?.type === 'cutPoint' && isShown(obj));
    const visibleRemovedMeshes = () => collect((obj) => obj.isMesh && Array.isArray(obj.material) && isShown(obj));
    const visibleEducationEdges = () => collect((obj) => obj.userData?.type === 'education-edge' && isShown(obj));
    const openNetAnyFace = async () => {
      api().setUiMode('net');
      api().startNetSelection();
      for (const ids of FACE_DIAGONALS) {
        const [a, b] = ids.map((id) => api().projectSnapPointToClient(id));
        click({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        if (api().getNetVisible()) {
          await settle();
          await run(1600);
          return;
        }
      }
      throw new Error('No base face could be selected.');
    };

    it('keeps disabled labels hidden while the net opens, unfolds, folds and closes', async () => {
      api().setDisplayState({ showVertexLabels: false, showFaceLabels: false, edgeLabelMode: 'hidden' });
      expect(visibleSprites()).toHaveLength(0);

      await openNet();
      expect(visibleSprites()).toHaveLength(0);

      api().startNetUnfold();
      await settle();
      expect(turnedFaces()).toBe(FACE_COUNT - 1);
      expect(visibleSprites()).toHaveLength(0);

      api().startNetFold();
      await settle();
      expect(api().getNetVisible()).toBe(false);
      expect(visibleSprites()).toHaveLength(0);
    });

    it('applies display settings without hiding or resetting an open net in auto and step playback', async () => {
      await openNet();
      api().startNetUnfold();
      await settle();
      const autoPoses = facePoseSnapshot();
      const initialColor = faceMeshes()[0].material.color.getHex();

      api().setDisplayState({
        showVertexLabels: false,
        showFaceLabels: false,
        edgeLabelMode: 'hidden',
        cubeTransparent: true,
        faceColorTheme: 'red',
      });

      expect(facePoseSnapshot()).toEqual(autoPoses);
      expect(turnedFaces()).toBe(FACE_COUNT - 1);
      expect(visibleSprites()).toHaveLength(0);
      expect(faceMeshes().every((mesh) => mesh.material.transparent === true)).toBe(true);
      expect(faceMeshes()[0].material.color.getHex()).not.toBe(initialColor);

      api().resetScene();
      await settle();
      await run(200);

      await openNet();
      api().setNetPlaybackMode('step');
      api().stepNetForward();
      await settle();
      const stepPoses = facePoseSnapshot();
      const stepTurned = turnedFaces();
      expect(stepTurned).toBeGreaterThan(0);

      api().setDisplayState({ showVertexLabels: true, cubeTransparent: false, faceColorTheme: 'green' });

      expect(facePoseSnapshot()).toEqual(stepPoses);
      expect(turnedFaces()).toBe(stepTurned);
      expect(faceMeshes().every((mesh) => isShown(mesh))).toBe(true);
      expect(faceMeshes().every((mesh) => mesh.material.transparent === false)).toBe(true);
      expect(visibleSprites().length).toBeGreaterThan(0);
    });

    it('hides selected point markers after a cut including triangle presets, while keeping pre-cut picks visible', async () => {
      api().setDisplayState({ showCutPoints: false });
      api().setUiMode('cut');
      clickSnap('V:0');
      clickSnap('V:2');
      await run(50);
      expect(visibleSelectionMarkers()).toHaveLength(2);

      // Toggling another display setting before a cut keeps the selected picks visible.
      api().setDisplayState({ cubeTransparent: true });
      expect(visibleSelectionMarkers()).toHaveLength(2);

      api().applyPreset(TRIANGLE);
      await run(100);
      expect(visibleSelectionMarkers()).toHaveLength(0);
      expect(visibleCutPointMarkers()).toHaveLength(0);

      api().setDisplayState({ showCutPoints: true });
      expect(visibleSelectionMarkers()).toHaveLength(3);

      api().setDisplayState({ showCutPoints: false });
      expect(visibleSelectionMarkers()).toHaveLength(0);
    });

    it('follows the vertex label setting for marked points in learning mode', async () => {
      api().setDisplayState({ showVertexLabels: false, showFaceLabels: false, edgeLabelMode: 'hidden' });
      api().startLearningSolution(api().getLearningProblems()[0]);
      await run(100);

      api().advanceLearningStep();
      api().advanceLearningStep();
      await run(50);
      expect(api().getSelectedSnapIds()).toEqual(['V:0']);
      expect(visibleSelectionMarkers()).toHaveLength(1);
      expect(visibleSprites()).toHaveLength(0);

      api().setDisplayState({ showVertexLabels: true });
      expect(visibleSprites().length).toBeGreaterThan(0);

      api().setDisplayState({ showVertexLabels: false });
      expect(visibleSprites()).toHaveLength(0);
    });

    it('keeps edge lengths hidden after a rejected cut and preserves split lengths on setting changes', async () => {
      api().setDisplayState({ showVertexLabels: false, showFaceLabels: false, edgeLabelMode: 'hidden' });
      api().setUiMode('cut');
      // Three non-collinear points on the front face cannot split the solid.
      ['E:0-1@1/2', 'E:1-5@1/2', 'V:4'].forEach(clickSnap);
      await run(100);
      expect(api().getSelectedSnapIds()).toEqual([]);
      expect(visibleSprites()).toHaveLength(0);

      api().setDisplayState({ edgeLabelMode: 'visible' });
      const initialEdgeCount = visibleSprites().length;
      api().setUiMode('cut');
      clickSnap('E:0-1@1/2');
      await run(50);
      expect(visibleSprites()).toHaveLength(initialEdgeCount - 1 + 2);

      api().setDisplayState({ cubeTransparent: true });
      expect(visibleSprites()).toHaveLength(initialEdgeCount - 1 + 2);
    });

    it('shows split edge lengths when hovering a computed cut point in popup mode', async () => {
      api().setDisplayState({ showVertexLabels: false, showFaceLabels: false, edgeLabelMode: 'popup', showCutPoints: true });
      api().applyPreset(TRAPEZOID);
      await run(4000);
      expect(visibleSprites()).toHaveLength(0);

      const computedPoint = api().projectSnapPointToClient('E:4-5@3/10');
      pointer('pointermove', computedPoint);
      expect(visibleSprites()).toHaveLength(2);

      pointer('pointermove', { x: 0, y: 0 });
      expect(visibleSprites()).toHaveLength(0);
    });

    it('keeps cut overlays hidden during auto unfold on display change and restores them after closing via step mode', async () => {
      api().applyPreset(TRAPEZOID);
      await run(4000);

      await openNetAnyFace();
      api().startNetUnfold();
      await settle();

      api().setDisplayState({ showPyramid: true, showCutPoints: true, showNormalHelper: true });
      expect(visibleRemovedMeshes()).toHaveLength(0);
      expect(visibleCutPointMarkers()).toHaveLength(0);
      expect(visibleEducationEdges()).toHaveLength(0);

      api().setNetPlaybackMode('step');
      api().startNetFold();
      await settle();
      expect(api().getNetVisible()).toBe(false);
      expect(visibleRemovedMeshes()).toHaveLength(1);
      expect(visibleCutPointMarkers().length).toBeGreaterThan(0);
      expect(visibleEducationEdges().length).toBeGreaterThan(0);
    });
  });
});
