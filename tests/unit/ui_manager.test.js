import { afterEach, describe, expect, it, vi } from 'vitest';
import { UIManager } from '../../js/UIManager.js';

const originalDocument = global.document;

const createDocumentStub = () => {
  const elements = new Map();
  const createEl = (id) => {
    const el = { id, style: {}, classList: { add() {}, remove() {} }, textContent: '' };
    return el;
  };
  [
    'tooltip',
    'count',
    'alert-container',
    'explanation-panel',
    'explanation-text'
  ].forEach(id => elements.set(id, createEl(id)));

  global.document = /** @type {any} */ ({
    getElementById: (id) => elements.get(id) || null
  });
  return elements;
};

const createDocumentStubWithoutCount = () => {
  const elements = new Map();
  const createEl = (id) => {
    const el = { id, style: {}, classList: { add() {}, remove() {} }, textContent: '' };
    return el;
  };
  [
    'tooltip',
    'alert-container',
    'explanation-panel',
    'explanation-text'
  ].forEach(id => elements.set(id, createEl(id)));

  global.document = /** @type {any} */ ({
    getElementById: (id) => elements.get(id) || null
  });
  return elements;
};

describe('UIManager', () => {
  afterEach(() => {
    global.document = originalDocument;
  });
  it('setExplanation should toggle panel visibility', () => {
    const elements = createDocumentStub();
    const ui = new UIManager();
    const panel = elements.get('explanation-panel');
    const text = elements.get('explanation-text');

    ui.setExplanation('test');
    expect(text.textContent).toBe('test');
    expect(panel.style.display).toBe('block');

    ui.setExplanation('');
    expect(text.textContent).toBe('');
    expect(panel.style.display).toBe('none');
  });

  it('applyDisplayState should update internal state without DOM controls', () => {
    createDocumentStub();
    const ui = new UIManager();

    ui.applyDisplayState({
      showVertexLabels: false,
      showFaceLabels: false,
      edgeLabelMode: 'hidden',
      showCutSurface: false,
      showPyramid: true,
      cubeTransparent: false,
      showCutPoints: false,
      colorizeCutLines: true,
      faceColorTheme: 'red'
    });

    expect(ui.getDisplayState()).toEqual({
      showVertexLabels: false,
      showFaceLabels: false,
      edgeLabelMode: 'hidden',
      showCutSurface: false,
      showPyramid: true,
      cubeTransparent: false,
      showCutPoints: false,
      colorizeCutLines: true,
      showNormalHelper: false,
      faceColorTheme: 'red'
    });
  });

  it('getDisplayState should reflect toggles when present', () => {
    const elements = createDocumentStub();
    const createInput = (checked = false) => ({ checked });
    const createSelect = (value = 'visible') => ({ value });

    elements.set('edgeLabelMode', createSelect('popup'));
    elements.set('toggleVertexLabels', createInput(false));
    elements.set('toggleFaceLabels', createInput(true));
    elements.set('toggleCutSurface', createInput(false));
    elements.set('toggleCutPoints', createInput(true));
    elements.set('toggleCutLineColor', createInput(true));
    elements.set('togglePyramid', createInput(true));
    elements.set('toggleCubeTransparency', createInput(false));

    const ui = new UIManager();
    const state = ui.getDisplayState();

    expect(state).toEqual({
      showVertexLabels: false,
      showFaceLabels: true,
      edgeLabelMode: 'popup',
      showCutSurface: false,
      showPyramid: true,
      cubeTransparent: false,
      showCutPoints: true,
      colorizeCutLines: true,
      showNormalHelper: false,
      faceColorTheme: 'blue'
    });
  });

  it('should allow disabling legacy controls without accessing legacy DOM', () => {
    createDocumentStub();
    const ui = new UIManager({ legacyControls: false });

    ui.showSettingsPanels(false);
    ui.showSettingsPanel('display');
    ui.resetToFreeSelectMode();

    expect(ui.getDisplayState()).toEqual({
      showVertexLabels: true,
      showFaceLabels: true,
      edgeLabelMode: 'visible',
      showCutSurface: true,
      showPyramid: false,
      cubeTransparent: false,
      showCutPoints: true,
      colorizeCutLines: false,
      showNormalHelper: false,
      faceColorTheme: 'blue'
    });
  });

  it('should not throw when selection count element is missing', () => {
    createDocumentStubWithoutCount();
    const ui = new UIManager();

    ui.updateSelectionCount(2);
    expect(ui.getDisplayState().showVertexLabels).toBe(true);
  });

  it('showMessage should remove alert after duration without global bootstrap', () => {
    vi.useFakeTimers();
    try {
      const container = document.createElement('div');
      container.id = 'alert-container';
      const originalGetElementById = document.getElementById.bind(document);
      vi.spyOn(document, 'getElementById').mockImplementation((id) =>
        id === 'alert-container' ? container : originalGetElementById(id)
      );
      delete /** @type {any} */ (globalThis).bootstrap;

      const ui = new UIManager({ legacyControls: false });
      ui.showMessage('テストメッセージ', 'warning', 1000);

      expect(container.querySelectorAll('.alert').length).toBe(1);
      vi.advanceTimersByTime(999);
      expect(container.querySelectorAll('.alert').length).toBe(1);
      vi.advanceTimersByTime(1);
      expect(container.querySelectorAll('.alert').length).toBe(0);
    } finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });

  it('showMessage should remove alert when close button is clicked', () => {
    vi.useFakeTimers();
    try {
      const container = document.createElement('div');
      container.id = 'alert-container';
      const originalGetElementById = document.getElementById.bind(document);
      vi.spyOn(document, 'getElementById').mockImplementation((id) =>
        id === 'alert-container' ? container : originalGetElementById(id)
      );

      const ui = new UIManager({ legacyControls: false });
      ui.showMessage('閉じるテスト', 'info', 5000);

      const closeBtn = /** @type {HTMLButtonElement | null} */ (container.querySelector('.btn-close'));
      expect(closeBtn).not.toBeNull();
      closeBtn?.click();

      expect(container.querySelectorAll('.alert').length).toBe(0);
    } finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });

});
