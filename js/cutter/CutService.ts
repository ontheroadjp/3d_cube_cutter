import type { ObjectModelManager } from '../model/objectModelManager.js';
import type { SnapPointID } from '../types.js';
import type { Cutter } from '../Cutter.js';
import type { SelectionManager } from '../SelectionManager.js';
import type { UIManager } from '../UIManager.js';
import type { GeometryResolver } from '../geometry/GeometryResolver.js';
import type { SolidSSOT } from '../model/objectModel.js';
import { generateExplanation } from '../education/explanationGenerator.js';

const INVALID_CUT_MESSAGE = 'この3点では立体を切断できません。点を選択し直してください。';

export class CutService {
  cutter: Cutter;
  objectModelManager: ObjectModelManager;
  selection: SelectionManager;
  resolver: GeometryResolver;
  ui: UIManager;

  constructor({
    cutter,
    objectModelManager,
    selection,
    resolver,
    ui
  }: {
    cutter: Cutter;
    objectModelManager: ObjectModelManager;
    selection: SelectionManager;
    resolver: GeometryResolver;
    ui: UIManager;
  }) {
    this.cutter = cutter;
    this.objectModelManager = objectModelManager;
    this.selection = selection;
    this.resolver = resolver;
    this.ui = ui;
  }

  executeCut({ snapIds, structure }: { snapIds?: SnapPointID[]; structure?: SolidSSOT | null } = {}) {
    const ids = snapIds && snapIds.length ? snapIds : this.selection.getSelectedSnapIds();
    if (ids.length < 3) return false;

    const solid = this.objectModelManager.getOriginalSolid();
    if (!solid) return false;
    const topologyIndex = this.objectModelManager.getModel()?.derived.topologyIndex || null;
    this.cutter.setTopologyIndex(topologyIndex);

    const success = this.cutter.cut(solid, ids, this.resolver);
    const cutState = success ? this.cutter.getCutState() : null;
    if (!success || !cutState) {
      console.warn('切断処理に失敗しました。点を選択し直してください。');
      this.selection.reset();
      if (this.ui && typeof this.ui.showMessage === 'function') {
        this.ui.showMessage(INVALID_CUT_MESSAGE, 'warning');
      }
      return false;
    }

    this.objectModelManager.applyCutDisplayToView({ cutter: this.cutter });
    const modelDisplay = this.objectModelManager.getDisplayState();
    this.cutter.setTransparency(modelDisplay.cubeTransparent);

    this.objectModelManager.syncCutState({
      cutInput: {
        snapIds: ids.slice(),
        inverted: this.cutter.isCutInverted(),
      },
      intersections: cutState.intersections,
      outlineRefs: cutState.outlineRefs,
      cutSegments: cutState.cutSegments,
      facePolygons: cutState.facePolygons,
      faceAdjacency: cutState.faceAdjacency,
    });

    const explanation = generateExplanation({
      snapIds: ids,
      outlineRefs: cutState.outlineRefs,
      structure: structure || solid,
    });
    this.ui.setExplanation(explanation);

    return true;
  }
}
