import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rat } from '../../js/geometry/rational.js';
import { initReactApp } from '../../js/ui/reactApp.js';

const DISPLAY = {
  showVertexLabels: true,
  showFaceLabels: true,
  edgeLabelMode: 'visible',
  showCutSurface: true,
  showPyramid: false,
  cubeTransparent: true,
  showCutPoints: true,
  colorizeCutLines: false,
  showNormalHelper: false,
  faceColorTheme: 'blue'
};

const COMMANDS = [
  'projectSnapPointToClient', 'setDisplayState', 'applyPreset', 'setMode', 'flipCut', 'toggleNet', 'resetScene',
  'startLearningSolution', 'advanceLearningStep', 'finishLearning', 'stopLearning',
  'saveUserPreset', 'cancelUserPresetEdit', 'applyUserPreset', 'editUserPreset', 'deleteUserPreset',
  'configureVertexLabels', 'configureCube', 'setPanelOpen', 'setUiMode', 'startNetSelection',
  'startNetUnfold', 'startNetFold', 'setNetPlaybackMode', 'stepNetForward', 'stepNetBackward'
];

const createEngine = (overrides = {}) => ({
  ...Object.fromEntries(COMMANDS.map(name => [name, vi.fn()])),
  getSelectedSnapIds: () => [],
  getDisplayState: () => DISPLAY,
  getPresets: () => [],
  getLearningProblems: () => [],
  getLearningState: () => ({ status: 'list' }),
  listUserPresets: () => [],
  isUserPresetStorageEnabled: () => true,
  getVertexLabelMap: () => null,
  getCubeSize: () => ({ lx: 8, ly: 8, lz: 8 }),
  getUiMode: () => 'rotate',
  getNetStateName: () => 'closed',
  getNetVisible: () => false,
  getNetStepInfo: () => ({ mode: 'auto', stepIndex: 0, stepCount: 0, isPlaying: false }),
  ...overrides
});

describe('reactApp init', () => {
  const startApp = (engine = {}) => {
    global.__engine = createEngine(engine);
    act(() => initReactApp());
  };

  beforeEach(() => {
    document.body.innerHTML = `
      <div id="react-root"></div>
      <div id="mode-bar-root"></div>
      <div id="react-side-panel-root"></div>
    `;
  });

  afterEach(() => {
    cleanup();
    document.body.innerHTML = '';
    delete global.__engine;
  });

  it('should mount the explanation, mode bar and side panel', () => {
    startApp();

    act(() => global.__setExplanation('頂点 A を通る切断面です。'));

    expect(screen.getByText('頂点 A を通る切断面です。')).toBeTruthy();
    expect(screen.getByText('切断')).toBeTruthy();
    expect(screen.getByTitle('Settings')).toBeTruthy();
  });

  it('should show the measurement only together with its cut', () => {
    startApp();
    const board = document.getElementById('react-root');
    act(() => global.__setExplanation('切断しました。', {
      shape: '正三角形',
      keptFraction: rat(47, 48),
      removedFraction: rat(1, 48),
      keptVolume: rat(1504, 3),
      removedVolume: rat(32, 3),
      sectionAreaSquared: rat(192)
    }));
    ['約501.33cm³（全体の 47/48）', '約10.67cm³（全体の 1/48）', '47 : 1', '約13.86cm²']
      .forEach(value => expect(board.textContent).toContain(value));

    act(() => global.__setExplanation('次の手順', null));
    expect(board.textContent).toBe('解説次の手順');
  });

  it('should configure vertex labels from the settings panel', () => {
    const configureVertexLabels = vi.fn();
    startApp({ configureVertexLabels, getVertexLabelMap: () => null });

    fireEvent.click(screen.getByTitle('Settings'));
    fireEvent.click(screen.getByText('頂点ラベルを設定...'));
    fireEvent.change(screen.getByDisplayValue('A'), { target: { value: 'x' } });
    fireEvent.click(screen.getByText('保存'));

    expect(configureVertexLabels).toHaveBeenCalledWith(['X', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
  });

  it('should configure the solid dimensions from the settings panel', () => {
    const configureCube = vi.fn();
    startApp({ configureCube, getCubeSize: () => ({ lx: 8, ly: 8, lz: 8 }) });

    fireEvent.click(screen.getByTitle('Settings'));
    fireEvent.click(screen.getByText('立体図形'));
    screen.getAllByRole('spinbutton').forEach((input, index) => {
      fireEvent.change(input, { target: { value: ['10', '6', '4'][index] } });
    });
    fireEvent.click(screen.getByText('立体図形を再作成'));

    expect(configureCube).toHaveBeenCalledWith(10, 6, 4);
  });
});
