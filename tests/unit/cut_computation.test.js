import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { computeCutState } from '../../js/cutter/CutComputation.js';
import { Cutter } from '../../js/Cutter.js';
import { CutService } from '../../js/cutter/CutService.js';
import { SelectionManager } from '../../js/SelectionManager.js';
import { Cube } from '../../js/Cube.js';
import { GeometryResolver } from '../../js/geometry/GeometryResolver.js';
import { measureCut } from '../../js/geometry/cutMeasurement.js';
import { getDefaultIndexMap } from '../../js/geometry/indexMap.js';
import { buildCubeStructure } from '../../js/structure/structureModel.js';
import { buildObjectModelData } from '../../js/model/objectModelBuilder.js';
import { ObjectModelManager } from '../../js/model/objectModelManager.js';
import { NetManager } from '../../js/net/NetManager.js';
import { buildUserPresetState } from '../../js/presets/userPresetState.js';
import { generateExplanation } from '../../js/education/explanationGenerator.js';
import { GeometryValidator } from '../../scripts/GeometryValidator.js';

vi.mock('../../js/utils.js', () => ({
  createLabel: vi.fn(() => new THREE.Sprite()),
  createMarker: vi.fn((position) => ({
    position: position ? position.clone() : new THREE.Vector3(),
    geometry: { dispose: vi.fn() },
    material: { dispose: vi.fn() },
    visible: true,
    userData: {}
  }))
}));

const DEFAULT_DISPLAY = {
  showVertexLabels: true,
  showFaceLabels: true,
  edgeLabelMode: 'visible',
  showCutSurface: true,
  showPyramid: false,
  cubeTransparent: true,
  showCutPoints: true,
  colorizeCutLines: false,
  showNormalHelper: false
};

const createSolidAndResolver = (size = { lx: 8, ly: 8, lz: 8 }) => {
  const structure = buildCubeStructure({ indexMap: getDefaultIndexMap() });
  const built = buildObjectModelData({
    structure,
    size,
    display: DEFAULT_DISPLAY
  });
  if (!built) throw new Error('Failed to build object model data');
  const resolver = new GeometryResolver({ size, indexMap: getDefaultIndexMap() });
  return { ssot: built.ssot, structure, resolver };
};

describe('exact unified cut computation', () => {
  it('explains E:4-5@1/8, E:1-2@5/8, E:0-3@5/8 as a quadrilateral without counting interior edge points', () => {
    const { ssot, structure, resolver } = createSolidAndResolver({ lx: 8, ly: 8, lz: 8 });
    const snapIds = ['E:4-5@1/8', 'E:1-2@5/8', 'E:0-3@5/8'];

    const state = computeCutState(ssot, snapIds, resolver);
    expect(state).not.toBeNull();

    const outlineIds = state.outlineRefs.map((ref) => ref.id);
    expect(outlineIds).toHaveLength(4);
    expect(new Set(outlineIds)).toEqual(new Set(['V:4', 'V:5', 'E:1-2@5/8', 'E:0-3@5/8']));
    expect(outlineIds).not.toContain('E:4-5@1/8');

    const validation = GeometryValidator.validateStructure(state.facePolygons, resolver);
    expect(validation.isManifold).toBe(true);
    expect(validation.isOriented).toBe(true);
    expect(validation.hasDegenerateFaces).toBe(false);
    expect(validation.hasNonPlanarFaces).toBe(false);
    expect(validation.eulerCharacteristic).toBe(2);

    const explanation = generateExplanation({
      snapIds,
      outlineRefs: state.outlineRefs,
      shape: measureCut(state.facePolygons, { lx: 8, ly: 8, lz: 8 }).shape,
      structure
    });
    expect(explanation).toContain('切断面の形は 長方形 です。');
  });

  it('produces exact reduced fraction ratios not representable with denominator 1000', () => {
    const { ssot, resolver } = createSolidAndResolver({ lx: 8, ly: 8, lz: 8 });
    const snapIds = ['E:0-1@1/8', 'E:1-2@3/8', 'E:4-5@5/8'];

    const state = computeCutState(ssot, snapIds, resolver);
    expect(state).not.toBeNull();

    const crossing = state.outlineRefs.find((ref) => ref.edgeId === 'E:5-6');
    expect(crossing).toBeDefined();
    expect(crossing.id).toBe('E:5-6@9/56');
    expect(crossing.ratio).toEqual({ numerator: 9, denominator: 56 });

    const validation = GeometryValidator.validateStructure(state.facePolygons, resolver);
    expect(validation.isManifold).toBe(true);
    expect(validation.isOriented).toBe(true);
    expect(validation.hasNonPlanarFaces).toBe(false);
    expect(validation.eulerCharacteristic).toBe(2);
  });

  it('handles cuts containing one or two original edges and reversed edge IDs identically', () => {
    const { ssot, resolver } = createSolidAndResolver({ lx: 8, ly: 8, lz: 8 });

    // Two interior points on E:0-1 + opposite vertex V:6 => diagonal rectangle containing E:0-1 and E:6-7
    const twoEdgeState = computeCutState(ssot, ['E:1-0@7/8', 'E:0-1@5/8', 'V:6'], resolver);
    expect(twoEdgeState).not.toBeNull();
    expect(new Set(twoEdgeState.outlineRefs.map((r) => r.id))).toEqual(
      new Set(['V:0', 'V:1', 'V:6', 'V:7'])
    );
    const valTwoEdge = GeometryValidator.validateStructure(twoEdgeState.facePolygons, resolver);
    expect(valTwoEdge.isManifold).toBe(true);
    expect(valTwoEdge.isOriented).toBe(true);
    expect(valTwoEdge.eulerCharacteristic).toBe(2);

    // Reversed edge ID in hexagon cut
    const hexState = computeCutState(ssot, ['E:4-5@1/2', 'E:5-1@1/2', 'E:1-2@1/2'], resolver);
    expect(hexState).not.toBeNull();
    expect(hexState.outlineRefs).toHaveLength(6);
    const cutter = new Cutter(new THREE.Scene());
    expect(cutter.cut(ssot, ['E:4-5@1/2', 'E:5-1@1/2', 'E:1-2@1/2'], resolver, { previewOnly: true })).toBe(true);
    expect(cutter.getOutlineRefs().map((r) => r.id)).toEqual(hexState.outlineRefs.map((r) => r.id));
    expect(cutter.getResultFacePolygons()).toEqual(hexState.facePolygons);
  });

  it('produces identical topological results and exact fractions on non-cubic cuboids', () => {
    const cubeEnv = createSolidAndResolver({ lx: 8, ly: 8, lz: 8 });
    const cuboidEnv = createSolidAndResolver({ lx: 6, ly: 10, lz: 14 });
    const snapIds = ['E:0-1@1/8', 'E:1-2@3/8', 'E:4-5@5/8'];

    const cubeState = computeCutState(cubeEnv.ssot, snapIds, cubeEnv.resolver);
    const cuboidState = computeCutState(cuboidEnv.ssot, snapIds, cuboidEnv.resolver);

    expect(cubeState).not.toBeNull();
    expect(cuboidState).not.toBeNull();
    expect(cuboidState.outlineRefs.map((r) => r.id)).toEqual(cubeState.outlineRefs.map((r) => r.id));
    expect(cuboidState.facePolygons).toEqual(cubeState.facePolygons);
    expect(cuboidState.cutSegments).toEqual(cubeState.cutSegments);

    const validation = GeometryValidator.validateStructure(cuboidState.facePolygons, cuboidEnv.resolver);
    expect(validation.isManifold).toBe(true);
    expect(validation.isOriented).toBe(true);
    expect(validation.hasNonPlanarFaces).toBe(false);
    expect(validation.eulerCharacteristic).toBe(2);
  });

  it('rejects non-splitting planes (coplanar face, edge-only, collinear) and notifies via CutService', () => {
    const { ssot, resolver } = createSolidAndResolver({ lx: 8, ly: 8, lz: 8 });

    expect(computeCutState(ssot, ['V:0', 'V:1', 'V:5'], resolver)).toBeNull();
    expect(computeCutState(ssot, ['V:0', 'E:0-1@1/2', 'E:1-5@1/2'], resolver)).toBeNull();
    expect(computeCutState(ssot, ['E:0-1@1/4', 'E:0-1@1/2', 'E:0-1@3/4'], resolver)).toBeNull();

    const scene = new THREE.Scene();
    const cube = new Cube(scene, 8);
    const ui = {
      getDisplayState: () => DEFAULT_DISPLAY,
      setExplanation: vi.fn(),
      showMessage: vi.fn()
    };
    const selection = {
      getSelectedSnapIds: () => ['V:0', 'V:1', 'V:5'],
      reset: vi.fn(),
      toggleVertexLabels: vi.fn(),
      setEdgeLabelMode: vi.fn()
    };
    const objectModelManager = new ObjectModelManager({ cube, resolver, ui, selection });
    objectModelManager.build(DEFAULT_DISPLAY);
    const cutter = new Cutter(scene);
    const cutService = new CutService({ cutter, objectModelManager, selection, resolver, ui });

    const ok = cutService.executeCut({ snapIds: ['V:0', 'V:1', 'V:5'] });
    expect(ok).toBe(false);
    expect(selection.reset).toHaveBeenCalledTimes(1);
    expect(ui.showMessage).toHaveBeenCalledTimes(1);
    expect(Object.keys(objectModelManager.getModel().ssot.faces)).toHaveLength(6);
  });

  it('returns null safely when exact intersection ratio exceeds Number.MAX_SAFE_INTEGER', () => {
    const { ssot, resolver } = createSolidAndResolver({ lx: 8, ly: 8, lz: 8 });
    const huge = 9007199254740991;
    const state = computeCutState(
      ssot,
      [`E:0-1@1/${huge}`, `E:1-2@2/${huge - 2}`, `E:4-5@3/${huge - 4}`],
      resolver
    );
    expect(state).toBeNull();
  });

  it('rejects raw snap IDs whose numerator or denominator exceeds Number.MAX_SAFE_INTEGER before Number rounding', () => {
    const { ssot, resolver } = createSolidAndResolver({ lx: 8, ly: 8, lz: 8 });
    // 9007199254740993 / 18014398509481984 would round to 9007199254740992 / 18014398509481984 = 1/2 in IEEE 754.
    const unsafePrecisionLossId = 'E:0-1@9007199254740993/18014398509481984';
    expect(computeCutState(ssot, [unsafePrecisionLossId, 'E:1-2@1/2', 'E:1-5@1/2'], resolver)).toBeNull();

    // Also reject unsafe fractions resolved indirectly through vertexSnapMap.
    const resolverWithUnsafeMap = new GeometryResolver({
      size: ssot.meta.size,
      indexMap: getDefaultIndexMap()
    });
    resolverWithUnsafeMap.setVertexSnapMap({ 'V:1000': unsafePrecisionLossId });
    expect(
      computeCutState(ssot, ['V:1000', 'E:1-2@1/2', 'E:1-5@1/2'], resolverWithUnsafeMap)
    ).toBeNull();
  });

  it('explains a cut with displayed vertex names and keeps the cut when a vertex is renamed', () => {
    const scene = new THREE.Scene();
    const cube = new Cube(scene, 8);
    const resolver = new GeometryResolver({ size: cube.getSize(), indexMap: cube.getIndexMap() });
    const ui = {
      getDisplayState: () => DEFAULT_DISPLAY,
      setExplanation: vi.fn(),
      showMessage: vi.fn(),
      updateSelectionCount: vi.fn()
    };
    const selection = new SelectionManager(scene, cube, ui, resolver);
    const manager = new ObjectModelManager({ cube, resolver, ui, selection });
    manager.build(DEFAULT_DISPLAY);
    const cutter = new Cutter(scene);
    const cutService = new CutService({ cutter, objectModelManager: manager, selection, resolver, ui });

    cutService.refreshExplanation();
    expect(ui.setExplanation).not.toHaveBeenCalled();

    expect(cutService.executeCut({ snapIds: ['V:0', 'E:1-2@1/3', 'E:5-6@1/2'] })).toBe(true);
    const defaultText = ui.setExplanation.mock.lastCall[0];
    expect(defaultText).toContain('頂点 A を通る');
    expect(defaultText).toContain('辺 B-C 上の比率 1:2');
    expect(defaultText).toContain('辺 F-G の中点');
    expect(defaultText).not.toMatch(/[VEF]:\d/);

    const activeSolid = structuredClone(manager.getActiveSolid());
    cube.setVertexLabelMap({ 'V:0': 'X', 'V:1': 'Y' });
    manager.refreshVertexLabels();
    cutService.refreshExplanation();

    const renamedText = ui.setExplanation.mock.lastCall[0];
    expect(renamedText).toContain('頂点 X を通る');
    expect(renamedText).toContain('辺 Y-C 上の比率 1:2');
    expect(manager.getActiveSolid()).toEqual(activeSolid);
  });

  it('keeps model.ssot unchanged across CutService executeCut and flip', () => {
    const scene = new THREE.Scene();
    const cube = new Cube(scene, 8);
    const resolver = new GeometryResolver({ size: cube.getSize(), indexMap: cube.getIndexMap() });
    const ui = {
      getDisplayState: () => DEFAULT_DISPLAY,
      setExplanation: vi.fn(),
      showMessage: vi.fn()
    };
    const selection = {
      getSelectedSnapIds: () => [],
      reset: vi.fn(),
      toggleVertexLabels: vi.fn(),
      setEdgeLabelMode: vi.fn()
    };
    const manager = new ObjectModelManager({ cube, resolver, ui, selection });
    manager.build(DEFAULT_DISPLAY);
    const beforeSsot = structuredClone(manager.getModel().ssot);

    const cutter = new Cutter(scene);
    const cutService = new CutService({ cutter, objectModelManager: manager, selection, resolver, ui });
    const snapIds = ['E:4-5@1/8', 'E:1-2@5/8', 'E:0-3@5/8'];

    expect(cutService.executeCut({ snapIds })).toBe(true);
    expect(manager.getModel().ssot).toEqual(beforeSsot);
    expect(manager.getModel().cutInput).toEqual({ snapIds, inverted: false });
    expect(ui.setExplanation.mock.lastCall[0]).toContain('長方形');
    const { keptFraction, removedFraction } = ui.setExplanation.mock.lastCall[1];

    const firstActiveSolid = structuredClone(manager.getActiveSolid());
    expect(firstActiveSolid).not.toEqual(beforeSsot);

    cutter.setCutInverted(true, false);
    expect(cutService.executeCut({ snapIds })).toBe(true);
    expect(manager.getModel().ssot).toEqual(beforeSsot);
    expect(manager.getModel().cutInput).toEqual({ snapIds, inverted: true });
    expect(ui.setExplanation.mock.lastCall[1]).toMatchObject({
      keptFraction: removedFraction, removedFraction: keptFraction
    });

    const flippedActiveSolid = structuredClone(manager.getActiveSolid());
    expect(flippedActiveSolid).not.toEqual(firstActiveSolid);
    expect(flippedActiveSolid).not.toEqual(beforeSsot);

    // Unfold net on the active cut solid (excluding cut face) without modifying ssot.
    const netManager = new NetManager();
    const cutFaceIds = Object.entries(manager.getActiveFacePresentation())
      .filter(([, pres]) => pres && pres.isCutFace)
      .map(([faceId]) => faceId);
    expect(cutFaceIds).toHaveLength(1);
    const activeSolid = manager.getActiveSolid();
    const netPlan = netManager.generateNetPlan(activeSolid, {
      topologyIndex: manager.getActiveTopologyIndex() || undefined,
      faceAdjacency: manager.getCutFaceAdjacency(),
      vertexSnapMap: manager.getModel().derived.cut?.vertexSnapMap,
      excludeFaceIds: cutFaceIds
    });
    const expectedUnfoldedFaces = Object.keys(activeSolid.faces).length - cutFaceIds.length;
    expect(netPlan.faceOrder).toHaveLength(expectedUnfoldedFaces);
    expect(netPlan.hinges).toHaveLength(expectedUnfoldedFaces - 1);
    expect(manager.getModel().ssot).toEqual(beforeSsot);

    // Save user preset state, clear cut, and recompute from saved snapPoints + inverted.
    const saved = buildUserPresetState({
      cube,
      selection: { getSelectedSnapIds: () => snapIds },
      cutter,
      ui
    });
    expect(saved.cut.inverted).toBe(true);

    manager.clearCutIntersections();
    cutter.resetInversion();
    cutter.reset();
    expect(manager.getModel().ssot).toEqual(beforeSsot);
    expect(manager.getActiveSolid()).toEqual(beforeSsot);

    cutter.setCutInverted(saved.cut.inverted, false);
    expect(cutService.executeCut({ snapIds: saved.cut.snapPoints })).toBe(true);
    expect(manager.getModel().ssot).toEqual(beforeSsot);
    expect(manager.getActiveSolid()).toEqual(flippedActiveSolid);
  });

  it('rejects saved presets with 309+ digit denominators before selection resolution without hanging', () => {
    const scene = new THREE.Scene();
    const cube = new Cube(scene, 8);
    const resolver = new GeometryResolver({ size: cube.getSize(), indexMap: cube.getIndexMap() });
    const ui = {
      getDisplayState: () => DEFAULT_DISPLAY,
      setExplanation: vi.fn(),
      showMessage: vi.fn(),
      updateSelectionCount: vi.fn()
    };
    const selection = new SelectionManager(scene, cube, ui, resolver);
    const addPointSpy = vi.spyOn(selection, 'addPointFromSnapId');
    const manager = new ObjectModelManager({ cube, resolver, ui, selection });
    manager.build(DEFAULT_DISPLAY);
    const originalSsot = structuredClone(manager.getModel().ssot);
    const cutter = new Cutter(scene);
    const cutService = new CutService({ cutter, objectModelManager: manager, selection, resolver, ui });

    const hugeDenomId = `E:0-1@1/${'1'.padEnd(310, '0')}`;

    // Case 1: 3 points including a 310-digit denominator (would become Infinity -> NaN infinite loop in gcd).
    const okThree = cutService.restorePresetCut({
      snapIds: ['V:0', hugeDenomId, 'V:2'],
      inverted: true
    });
    expect(okThree).toBe(false);
    expect(addPointSpy).not.toHaveBeenCalled();
    expect(selection.getSelectedSnapIds()).toEqual([]);
    expect(ui.showMessage).toHaveBeenCalledTimes(1);
    expect(cutter.getCutState()).toBeNull();
    expect(manager.getModel().ssot).toEqual(originalSsot);
    expect(manager.getActiveSolid()).toEqual(originalSsot);

    // Case 2: fewer than 3 points including a 310-digit denominator.
    ui.showMessage.mockClear();
    addPointSpy.mockClear();
    const okTwo = cutService.restorePresetCut({
      snapIds: ['V:0', hugeDenomId],
      inverted: false
    });
    expect(okTwo).toBe(false);
    expect(addPointSpy).not.toHaveBeenCalled();
    expect(selection.getSelectedSnapIds()).toEqual([]);
    expect(ui.showMessage).toHaveBeenCalledTimes(1);
    expect(cutter.getCutState()).toBeNull();

    ui.showMessage.mockClear();
    addPointSpy.mockClear();
    const okOne = cutService.restorePresetCut({
      snapIds: [hugeDenomId],
      inverted: false
    });
    expect(okOne).toBe(false);
    expect(addPointSpy).not.toHaveBeenCalled();
    expect(selection.getSelectedSnapIds()).toEqual([]);
    expect(ui.showMessage).toHaveBeenCalledTimes(1);

    // Case 3: normal preset still restores selection, inversion, and cut cleanly.
    ui.showMessage.mockClear();
    addPointSpy.mockClear();
    const validSnapIds = ['E:4-5@1/8', 'E:1-2@5/8', 'E:0-3@5/8'];
    const okValid = cutService.restorePresetCut({
      snapIds: validSnapIds,
      inverted: true
    });
    expect(okValid).toBe(true);
    expect(addPointSpy).toHaveBeenCalledTimes(3);
    expect(selection.getSelectedSnapIds()).toEqual(validSnapIds);
    expect(cutter.isCutInverted()).toBe(true);
    expect(ui.showMessage).not.toHaveBeenCalled();
    expect(ui.setExplanation.mock.lastCall[0]).toContain('長方形');
    expect(manager.getModel().ssot).toEqual(originalSsot);
  });
});
