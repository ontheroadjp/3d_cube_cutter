import type { ObjectModelManager } from '../model/objectModelManager.js';
import type { SnapPointID } from '../types.js';
import type { Cutter } from '../Cutter.js';
import type { SelectionManager } from '../SelectionManager.js';
import type { UIManager } from '../UIManager.js';
import type { GeometryResolver } from '../geometry/GeometryResolver.js';
import { generateExplanation } from '../education/explanationGenerator.js';
import { measureCut } from '../geometry/cutMeasurement.js';
import { hasSafeSnapPointFraction } from './CutComputation.js';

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

  executeCut({ snapIds }: { snapIds?: SnapPointID[] } = {}) {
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

    this.refreshExplanation();

    return true;
  }

  /** Regenerates the explanation of the current cut, for example after a vertex is renamed. */
  refreshExplanation() {
    const model = this.objectModelManager.getModel();
    if (!model?.cutInput) return;
    const measurement = measureCut(model.derived.cut?.facePolygons ?? [], model.ssot.meta.size);
    // Labels are presentation data and are not stored in the original solid (#216).
    this.ui.setExplanation(generateExplanation({
      snapIds: model.cutInput.snapIds,
      outlineRefs: model.derived.cut?.outlineRefs,
      shape: measurement?.shape,
      structure: {
        vertices: model.presentation.vertices,
        edges: model.ssot.edges,
        faces: model.ssot.faces,
      },
    }), measurement);
  }

  restorePresetCut({
    snapIds,
    inverted = false
  }: {
    snapIds?: SnapPointID[];
    inverted?: boolean;
  } = {}): boolean {
    const ids = Array.isArray(snapIds) ? snapIds : [];
    this.selection.reset();

    // Validate every raw snap ID with BigInt before selection/resolver calls so denominators
    // with 309+ digits cannot convert to Infinity and hang normalizeSnapPointId -> gcd.
    if (ids.some((id) => !hasSafeSnapPointFraction(id))) {
      this.cutter.setCutInverted(false, false);
      if (this.ui && typeof this.ui.showMessage === 'function') {
        this.ui.showMessage(INVALID_CUT_MESSAGE, 'warning');
      }
      return false;
    }

    ids.forEach((snapId) => this.selection.addPointFromSnapId(snapId));
    this.cutter.setCutInverted(!!inverted, false);

    if (ids.length < 3) {
      return false;
    }

    return this.executeCut({ snapIds: ids });
  }
}
