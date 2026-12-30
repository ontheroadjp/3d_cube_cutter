import type {
  CubeSize,
  DisplayState,
  LearningProblem,
  Preset,
  SnapPointID,
  UserPresetForm,
  UserPresetState
} from './types.js';
import type { CutMeasurement } from './geometry/cutMeasurement.js';
import type { ObjectNetState } from './model/objectModel.js';

export type UiMode = 'rotate' | 'cut' | 'net';
export type NetPlaybackMode = ObjectNetState['playbackMode'];

export type NetStepState = {
  mode: NetPlaybackMode;
  stepIndex: number;
  stepCount: number;
  isPlaying: boolean;
};

type LearningProgress = {
  problem: LearningProblem;
  /** Number of completed steps. */
  stepIndex: number;
  totalSteps: number;
};

export type LearningState =
  | { status: 'list' }
  | (LearningProgress & { status: 'active'; instruction?: string; reason?: string; isRunning: boolean })
  | (LearningProgress & { status: 'finished' });

/** Everything the UI may ask of the engine. Both sides are checked against this single definition. */
export type EngineApi = {
  getSelectedSnapIds: () => SnapPointID[];
  projectSnapPointToClient: (id: SnapPointID) => { x: number; y: number; z: number } | null;
  getDisplayState: () => DisplayState;
  setDisplayState: (display: Partial<DisplayState>) => void;
  getPresets: () => Preset[];
  applyPreset: (name: string) => void;
  setMode: (mode: string) => void;
  flipCut: () => void;
  toggleNet: () => void;
  resetScene: () => void;
  getLearningProblems: () => LearningProblem[];
  getLearningState: () => LearningState;
  /** Starts the problem on the standard cube, also when it is already in progress. */
  startLearningSolution: (problem: LearningProblem) => void;
  advanceLearningStep: () => void;
  /** Skips the remaining steps and cuts. */
  finishLearning: () => void;
  /** Leaves the problem and returns to the list. */
  stopLearning: () => void;
  listUserPresets: () => UserPresetState[];
  isUserPresetStorageEnabled: () => boolean;
  saveUserPreset: (form: UserPresetForm) => Promise<void>;
  cancelUserPresetEdit: () => void;
  applyUserPreset: (id: string) => void;
  editUserPreset: (id: string) => void;
  deleteUserPreset: (id: string) => Promise<void>;
  configureVertexLabels: (labels: string[]) => void;
  getVertexLabelMap: () => Record<string, string> | null;
  configureCube: (lx: number, ly: number, lz: number) => void;
  getCubeSize: () => CubeSize;
  setPanelOpen: (open: boolean) => void;
  getUiMode: () => UiMode;
  setUiMode: (mode: UiMode) => void;
  startNetSelection: () => void;
  startNetUnfold: () => void;
  startNetFold: () => void;
  getNetStateName: () => ObjectNetState['state'];
  getNetVisible: () => boolean;
  getNetStepInfo: () => NetStepState;
  setNetPlaybackMode: (mode: NetPlaybackMode) => void;
  stepNetForward: () => void;
  stepNetBackward: () => void;
};

// The engine reports changes through the callbacks below. A component registers its callback
// while it is mounted, so the engine must call them with `?.`.
declare global {
  var __engine: EngineApi | undefined;
  var __setExplanation: ((text: string, measurement: CutMeasurement | null) => void) | undefined;
  var __setLearningState: ((state: LearningState) => void) | undefined;
  var __setReactMode: ((mode: string) => void) | undefined;
  var __setUiMode: ((mode: UiMode) => void) | undefined;
  var __setSidePanelUiMode: ((mode: UiMode) => void) | undefined;
  var __setDisplayState: ((display: DisplayState) => void) | undefined;
  var __setNetVisible: ((visible: boolean) => void) | undefined;
  var __setNetStepState: ((state: NetStepState) => void) | undefined;
  var __refreshUserPresets: (() => void) | undefined;
}

/** The engine is registered before React mounts, so a missing engine is a startup error. */
export function getEngine(): EngineApi {
  if (!globalThis.__engine) throw new Error('The engine is not ready.');
  return globalThis.__engine;
}
