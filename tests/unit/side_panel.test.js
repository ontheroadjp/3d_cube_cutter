import React from 'react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { CuboidSettingsPanel, DisplaySettingsPanel, VertexLabelModal } from '../../js/ui/side_panel';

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
  getDisplayState: () => ({}),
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

describe('SidePanel Components', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('should name each dimension after the axis it changes', () => {
    const configureCubeMock = vi.fn();
    global.__engine = createEngine({ configureCube: configureCubeMock });
    render(React.createElement(CuboidSettingsPanel));
    const setDimension = (label, value) => fireEvent.change(
      screen.getByText(label).parentElement.querySelector('input'),
      { target: { value } }
    );

    setDimension('幅 (Lx)', '10');
    setDimension('高さ (Ly)', '6');
    setDimension('奥行き (Lz)', '4');
    fireEvent.click(screen.getByText('立体図形を再作成'));

    // ly is the vertical axis of the solid and lz is its depth.
    expect(configureCubeMock).toHaveBeenCalledWith(10, 6, 4);
  });

  it('should call __engine.configureCube when "Recreate Solid" is clicked', () => {
    const configureCubeMock = vi.fn();
    global.__engine = createEngine({
      configureCube: configureCubeMock,
      getCubeSize: () => ({ lx: 10, ly: 10, lz: 10 }),
    });

    render(React.createElement(CuboidSettingsPanel));

    const button = screen.getByText('立体図形を再作成');
    fireEvent.click(button);

    expect(configureCubeMock).toHaveBeenCalledWith(10, 10, 10);
  });

  it('should call __engine.configureVertexLabels when "Save" is clicked in modal', () => {
    const configureVertexLabelsMock = vi.fn();
    global.__engine = createEngine({ configureVertexLabels: configureVertexLabelsMock });

    const onClose = vi.fn();
    render(React.createElement(VertexLabelModal, { show: true, onClose }));

    const saveButton = screen.getByText('保存');
    fireEvent.click(saveButton);

    expect(configureVertexLabelsMock).toHaveBeenCalledWith(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
    expect(onClose).toHaveBeenCalled();
  });

  it('should associate every display setting label with its control and respond to label clicks', () => {
    const initialDisplay = {
      showVertexLabels: true,
      showCutSurface: true,
      showCutPoints: true,
      showNormalHelper: false,
      colorizeCutLines: false,
      showPyramid: false,
      cubeTransparent: false,
      showFaceLabels: true,
      edgeLabelMode: 'visible',
      faceColorTheme: 'blue',
    };
    const setDisplayStateMock = vi.fn();
    global.__engine = createEngine({
      getDisplayState: () => ({ ...initialDisplay }),
      setDisplayState: setDisplayStateMock,
    });

    render(React.createElement(DisplaySettingsPanel));

    const switches = [
      ['頂点ラベルを表示', 'showVertexLabels', false],
      ['切断面を表示', 'showCutSurface', false],
      ['切断点を表示', 'showCutPoints', false],
      ['法線ヘルパーを表示', 'showNormalHelper', true],
      ['切断線を色分け', 'colorizeCutLines', true],
      ['切り取られた部分を表示', 'showPyramid', true],
      ['直方体を半透明', 'cubeTransparent', true],
      ['面ラベルを表示', 'showFaceLabels', false],
    ];
    for (const [labelText, key, expected] of switches) {
      const input = screen.getByLabelText(labelText);
      expect(input.getAttribute('type')).toBe('checkbox');
      fireEvent.click(screen.getByText(labelText));
      expect(setDisplayStateMock).toHaveBeenLastCalledWith(expect.objectContaining({ [key]: expected }));
    }

    const edgeSelect = screen.getByLabelText('辺の長さ');
    expect(edgeSelect.tagName).toBe('SELECT');
    fireEvent.change(edgeSelect, { target: { value: 'popup' } });
    expect(setDisplayStateMock).toHaveBeenLastCalledWith(expect.objectContaining({ edgeLabelMode: 'popup' }));

    const radios = [
      ['赤（ピンク）系', 'red'],
      ['緑系', 'green'],
      ['カラフル', 'colorful'],
      ['青系', 'blue'],
    ];
    for (const [labelText, theme] of radios) {
      const radio = screen.getByLabelText(labelText);
      expect(radio.getAttribute('type')).toBe('radio');
      fireEvent.click(screen.getByText(labelText));
      expect(setDisplayStateMock).toHaveBeenLastCalledWith(expect.objectContaining({ faceColorTheme: theme }));
    }
  });
});
