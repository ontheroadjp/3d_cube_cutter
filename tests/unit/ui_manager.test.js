import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UIManager } from '../../js/UIManager.js';

const DEFAULT_DISPLAY = {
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
};

describe('UIManager', () => {
  beforeEach(() => {
    document.body.innerHTML = '<span id="count"></span><div id="alert-container"></div>';
  });

  afterEach(() => {
    document.body.innerHTML = '';
    delete globalThis.__setExplanation;
    vi.useRealTimers();
  });

  it('should start with the default display state', () => {
    expect(new UIManager().getDisplayState()).toEqual(DEFAULT_DISPLAY);
  });

  it('applyDisplayState should change only the given values', () => {
    const ui = new UIManager();
    ui.applyDisplayState({ showVertexLabels: false, edgeLabelMode: 'hidden', faceColorTheme: 'red' });

    expect(ui.getDisplayState()).toEqual({
      ...DEFAULT_DISPLAY, showVertexLabels: false, edgeLabelMode: 'hidden', faceColorTheme: 'red'
    });
  });

  it('setExplanation should pass the text to the mounted panel and tolerate its absence', () => {
    const ui = new UIManager();
    expect(() => ui.setExplanation('early')).not.toThrow();

    const shown = [];
    const measurement = /** @type {any} */ ({ shape: '正方形' });
    globalThis.__setExplanation = (...content) => { shown.push(content); };
    ui.setExplanation('test', measurement);
    ui.setExplanation('');
    // Text without a measurement clears the previous one.
    expect(shown).toEqual([['test', measurement], ['', null]]);
  });

  it('should show the selection count and not throw when its element is missing', () => {
    new UIManager().updateSelectionCount(2);
    expect(document.getElementById('count').textContent).toBe('2');

    document.body.innerHTML = '';
    expect(() => new UIManager().updateSelectionCount(2)).not.toThrow();
  });

  it('showMessage should remove alert after duration without global bootstrap', () => {
    vi.useFakeTimers();
    new UIManager().showMessage('テストメッセージ', 'warning', 1000);

    expect(document.querySelectorAll('.alert').length).toBe(1);
    vi.advanceTimersByTime(999);
    expect(document.querySelectorAll('.alert').length).toBe(1);
    vi.advanceTimersByTime(1);
    expect(document.querySelectorAll('.alert').length).toBe(0);
  });

  it('showMessage should remove alert when close button is clicked', () => {
    vi.useFakeTimers();
    new UIManager().showMessage('閉じるテスト', 'info', 5000);

    /** @type {HTMLButtonElement} */ (document.querySelector('.btn-close')).click();
    expect(document.querySelectorAll('.alert').length).toBe(0);
  });
});
