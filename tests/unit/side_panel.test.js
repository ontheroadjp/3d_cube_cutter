import React from 'react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { CuboidSettingsPanel, VertexLabelModal } from '../../js/ui/side_panel';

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
});
