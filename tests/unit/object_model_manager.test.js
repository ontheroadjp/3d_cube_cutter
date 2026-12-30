import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

vi.mock('../../js/utils.js', () => ({
  createLabel: () => new THREE.Sprite(),
}));

import { Cube } from '../../js/Cube.js';
import { GeometryResolver } from '../../js/geometry/GeometryResolver.js';
import { UIManager } from '../../js/UIManager.js';
import { ObjectModelManager } from '../../js/model/objectModelManager.js';
import { computeCutState } from '../../js/cutter/CutComputation.js';

describe('object model manager', () => {
  it('builds and updates display state', () => {
    const scene = new THREE.Scene();
    const cube = new Cube(scene, 10);
    const resolver = new GeometryResolver({ size: cube.getSize(), indexMap: cube.getIndexMap() });

    const elements = new Map();
    const createInput = (checked = false) => ({ checked });
    elements.set('edgeLabelMode', { value: 'visible' });
    elements.set('toggleVertexLabels', createInput(true));
    elements.set('toggleFaceLabels', createInput(true));
    elements.set('toggleCutSurface', createInput(true));
    elements.set('togglePyramid', createInput(false));
    elements.set('toggleCubeTransparency', createInput(true));
    elements.set('toggleCutPoints', createInput(true));
    elements.set('toggleCutLineColor', createInput(false));
    const originalDocument = globalThis.document;
    globalThis.document = {
      getElementById: (id) => elements.get(id) || null,
    };

    const ui = new UIManager();
    const manager = new ObjectModelManager({ cube, resolver, ui });
    const model = manager.build();

    expect(model).not.toBeNull();
    // Access presentation.display instead of display
    expect(model.presentation.display.showVertexLabels).toBe(true);

    manager.setDisplay({
      ...model.presentation.display,
      showVertexLabels: false
    });
    expect(manager.getModel().presentation.display.showVertexLabels).toBe(false);

    globalThis.document = originalDocument;
  });

  it('returns displayed vertex names and restores the default names', () => {
    const cube = new Cube(new THREE.Scene(), 8);
    const resolver = new GeometryResolver({ size: cube.getSize(), indexMap: cube.getIndexMap() });
    const manager = new ObjectModelManager({ cube, resolver, ui: null });
    manager.build();
    expect(manager.getVertexLabel('V:0')).toBe('A');

    cube.setVertexLabelMap({ 'V:0': 'X' });
    manager.refreshVertexLabels();
    expect(manager.getVertexLabel('V:0')).toBe('X');
    expect(manager.getVertexLabel('V:1')).toBe('B');

    cube.setVertexLabelMap(null);
    manager.refreshVertexLabels();
    expect(manager.getVertexLabel('V:0')).toBe('A');
  });

  it('tracks cut intersections on edges', () => {
    const scene = new THREE.Scene();
    const cube = new Cube(scene, 10);
    const resolver = new GeometryResolver({ size: cube.getSize(), indexMap: cube.getIndexMap() });
    const manager = new ObjectModelManager({ cube, resolver, ui: null });
    manager.build();

    manager.applyCutIntersections([
      { id: 'E:0-1@1/2', type: 'intersection' },
      { id: 'V:2', type: 'intersection' }
    ]);

    const model = manager.getModel();
    
    // Access presentation edges/vertices by ID directly (no find needed)
    const edgePres = model.presentation.edges['E:0-1'];
    const vertexPres = model.presentation.vertices['V:2'];
    
    expect(edgePres).toBeTruthy();
    expect(vertexPres).toBeTruthy();
    
    // Check flags on presentation objects
    expect(edgePres.hasCutPoint).toBe(true);
    expect(edgePres.isMidpointCut).toBe(true);
    expect(vertexPres.isCutPoint).toBe(true);

    expect(manager.getEdgeHighlightColor('E:0-1')).toBe(0x00cc66);
    expect(manager.getEdgeHighlightColor('E:1-2')).toBe(0xff8800);

    const resolved = manager.resolveCutIntersectionPositions();
    const midpoint = resolved.find(ref => ref.id === 'E:0-1@1/2');
    const vertexResolved = resolved.find(ref => ref.id === 'V:2');
    const edgeResolved = resolver.resolveEdge('E:0-1');
    expect(midpoint.position).toBeInstanceOf(THREE.Vector3);
    expect(vertexResolved.position).toBeInstanceOf(THREE.Vector3);
    if (edgeResolved) {
      const expectedMid = edgeResolved.start.clone().add(edgeResolved.end).multiplyScalar(0.5);
      expect(midpoint.position.distanceTo(expectedMid)).toBeLessThan(1e-6);
    }
  });

  it('resolves cut intersection positions via resolver', () => {
    const scene = new THREE.Scene();
    const cube = new Cube(scene, 10);
    const resolver = new GeometryResolver({ size: cube.getSize(), indexMap: cube.getIndexMap() });
    const manager = new ObjectModelManager({ cube, resolver, ui: null });
    manager.build();

    const resolveSpy = vi.spyOn(resolver, 'resolveSnapPoint');
    manager.applyCutIntersections([
      { id: 'V:0', type: 'intersection' },
      { id: 'E:0-1@1/2', type: 'intersection' }
    ]);

    const resolved = manager.resolveCutIntersectionPositions();
    const midpoint = resolved.find(ref => ref.id === 'E:0-1@1/2');
    const vertexResolved = resolved.find(ref => ref.id === 'V:0');

    expect(resolveSpy).toHaveBeenCalledWith('E:0-1@1/2');
    expect(resolveSpy).toHaveBeenCalledWith('V:0');
    expect(midpoint?.position).toBeInstanceOf(THREE.Vector3);
    expect(vertexResolved?.position).toBeInstanceOf(THREE.Vector3);
  });

  it('syncs cut segments and face polygons', () => {
    const scene = new THREE.Scene();
    const cube = new Cube(scene, 10);
    const resolver = new GeometryResolver({ size: cube.getSize(), indexMap: cube.getIndexMap() });
    const manager = new ObjectModelManager({ cube, resolver, ui: null });
    manager.build();

    const polygon = {
      faceId: 'F:test',
      type: 'original',
      vertexIds: ['V:0', 'V:1', 'V:2']
    };

    manager.syncCutState({
      intersections: [{ id: 'V:0', type: 'intersection' }],
      cutSegments: [{ startId: 'V:0', endId: 'V:1' }],
      facePolygons: [polygon],
      faceAdjacency: [{ a: 'F:test', b: 'F:neighbor' }]
    });

    const model = manager.getModel();
    // Access derived.cut instead of cut
    expect(model.derived.cut.cutSegments.length).toBe(1);
    expect(manager.getCutSegments().length).toBe(1);
    expect(model.derived.cut.facePolygons.length).toBe(1);
    expect(manager.getCutFaceAdjacency().length).toBe(1);
    expect(manager.getCutFaceAdjacency()[0].sharedEdgeIds).toBeUndefined();
  });

  it('syncs net state', () => {
    const scene = new THREE.Scene();
    const cube = new Cube(scene, 10);
    const resolver = new GeometryResolver({ size: cube.getSize(), indexMap: cube.getIndexMap() });
    const manager = new ObjectModelManager({ cube, resolver, ui: null });
    manager.build();

    manager.syncNetState({
      faces: [{ faceId: 'F:0154', delayIndex: 0 }],
      animation: { state: 'opening', progress: 0.5, duration: 1000 }
    });

    const model = manager.getModel();
    // Access derived.net instead of net
    expect(model.derived.net.faces.length).toBe(1);
    expect(model.derived.net.animation.state).toBe('opening');
    expect(model.derived.net.animation.progress).toBe(0.5);
  });

  it('syncs net timing and camera info', () => {
    const scene = new THREE.Scene();
    const cube = new Cube(scene, 10);
    const resolver = new GeometryResolver({ size: cube.getSize(), indexMap: cube.getIndexMap() });
    const manager = new ObjectModelManager({ cube, resolver, ui: null });
    manager.build();

    const camera = {
      startPos: new THREE.Vector3(1, 2, 3),
      startTarget: new THREE.Vector3(0, 0, 0),
      endPos: new THREE.Vector3(4, 5, 6),
      endTarget: new THREE.Vector3(1, 1, 1)
    };

    manager.syncNetState({
      animation: { startAt: 1234, camera }
    });

    const model = manager.getModel();
    expect(model.derived.net.animation.startAt).toBe(1234);
    expect(model.derived.net.animation.camera.endPos).toBeInstanceOf(THREE.Vector3);
    expect(model.derived.net.animation.camera.endPos.x).toBe(4);
  });

  it('keeps net camera when partial updates omit it', () => {
    const scene = new THREE.Scene();
    const cube = new Cube(scene, 10);
    const resolver = new GeometryResolver({ size: cube.getSize(), indexMap: cube.getIndexMap() });
    const manager = new ObjectModelManager({ cube, resolver, ui: null });
    manager.build();

    manager.syncNetState({
      animation: {
        camera: {
          startPos: new THREE.Vector3(1, 0, 0),
          startTarget: new THREE.Vector3(0, 0, 0),
          endPos: new THREE.Vector3(2, 0, 0),
          endTarget: new THREE.Vector3(0, 0, 0)
        }
      }
    });

    manager.syncNetState({
      animation: { progress: 0.25 }
    });

    const model = manager.getModel();
    expect(model.derived.net.animation.camera.startPos.x).toBe(1);
    expect(model.derived.net.animation.progress).toBe(0.25);
  });

  it('tracks net visibility', () => {
    const scene = new THREE.Scene();
    const cube = new Cube(scene, 10);
    const resolver = new GeometryResolver({ size: cube.getSize(), indexMap: cube.getIndexMap() });
    const manager = new ObjectModelManager({ cube, resolver, ui: null });
    manager.build();

    expect(manager.getNetVisible()).toBe(false);
    manager.setNetVisible(true);
    expect(manager.getNetVisible()).toBe(true);
    // Access derived.net.visible
    expect(manager.getModel().derived.net.visible).toBe(true);
  });

  it('applies display state to cube and selection', () => {
    const scene = new THREE.Scene();
    const cube = new Cube(scene, 10);
    const resolver = new GeometryResolver({ size: cube.getSize(), indexMap: cube.getIndexMap() });
    const selection = {
      toggleVertexLabels: vi.fn(),
      setEdgeLabelMode: vi.fn(),
    };
    const toggleTransparencySpy = vi.spyOn(cube, 'toggleTransparency');
    const manager = new ObjectModelManager({ cube, resolver, ui: null, selection });
    const cutter = {
      toggleSurface: vi.fn(),
      togglePyramid: vi.fn(),
      setCutPointsVisible: vi.fn(),
      setCutLineColorize: vi.fn(),
      setShowNormalHelper: vi.fn(),
    };

    manager.applyDisplayToView({
      showVertexLabels: false,
      showFaceLabels: true,
      edgeLabelMode: 'popup',
      showCutSurface: true,
      showPyramid: false,
      cubeTransparent: true,
      showCutPoints: true,
      colorizeCutLines: false,
      showNormalHelper: false,
      faceColorTheme: 'blue',
    });
    manager.setDisplay({
      showVertexLabels: false,
      showFaceLabels: true,
      edgeLabelMode: 'popup',
      showCutSurface: true,
      showPyramid: false,
      cubeTransparent: true,
      showCutPoints: true,
      colorizeCutLines: false,
      showNormalHelper: false,
      faceColorTheme: 'blue',
    });
    manager.applyCutDisplayToView({ cutter });

    expect(selection.toggleVertexLabels).toHaveBeenCalledWith(false);
    expect(selection.setEdgeLabelMode).toHaveBeenCalledWith('popup');
    expect(toggleTransparencySpy).toHaveBeenCalledWith(true);
    expect(cutter.toggleSurface).toHaveBeenCalledWith(true);
    expect(cutter.togglePyramid).toHaveBeenCalledWith(false);
    expect(cutter.setCutPointsVisible).toHaveBeenCalledWith(true);
    expect(cutter.setCutLineColorize).toHaveBeenCalledWith(false);

    manager.setDisplay({
      showVertexLabels: false,
      showFaceLabels: true,
      edgeLabelMode: 'popup',
      showCutSurface: false,
      showPyramid: false,
      cubeTransparent: true,
      showCutPoints: true,
      colorizeCutLines: false,
      showNormalHelper: false,
      faceColorTheme: 'blue',
    });
    manager.applyCutDisplayToView({ cutter });
    expect(cutter.toggleSurface).toHaveBeenCalledWith(false);
  });

  it('keeps ssot immutable through cut, flip, flip-back, and clear', () => {
    const scene = new THREE.Scene();
    const cube = new Cube(scene, 8);
    const resolver = new GeometryResolver({ size: cube.getSize(), indexMap: cube.getIndexMap() });
    const manager = new ObjectModelManager({ cube, resolver, ui: null });
    manager.build();

    const originalSsot = structuredClone(manager.getModel().ssot);
    const snapIds = ['E:0-1@1/2', 'E:1-2@1/2', 'E:1-5@1/2'];

    const sideA = [
      { faceId: 'F:0-3-2-1', type: 'original', vertexIds: ['V:0', 'V:3', 'V:2', 'E:1-2@1/2', 'E:0-1@1/2'] },
      { faceId: 'F:cut', type: 'cut', vertexIds: ['E:0-1@1/2', 'E:1-2@1/2', 'E:1-5@1/2'] }
    ];
    const sideB = [
      { faceId: 'F:0-3-2-1', type: 'original', vertexIds: ['V:1', 'E:0-1@1/2', 'E:1-2@1/2'] },
      { faceId: 'F:cut', type: 'cut', vertexIds: ['E:1-2@1/2', 'E:0-1@1/2', 'E:1-5@1/2'] }
    ];

    manager.syncCutState({
      cutInput: { snapIds, inverted: false },
      intersections: [{ id: 'E:0-1@1/2', type: 'snap' }],
      cutSegments: [{ startId: 'E:0-1@1/2', endId: 'E:1-2@1/2' }],
      facePolygons: sideA,
      faceAdjacency: []
    });
    expect(manager.getModel().ssot).toEqual(originalSsot);
    expect(manager.getModel().cutInput).toEqual({ snapIds, inverted: false });
    const activeA = structuredClone(manager.getActiveSolid());
    expect(Object.keys(activeA.faces)).toHaveLength(2);

    manager.syncCutState({
      cutInput: { snapIds, inverted: true },
      intersections: [{ id: 'E:0-1@1/2', type: 'snap' }],
      cutSegments: [{ startId: 'E:1-2@1/2', endId: 'E:0-1@1/2' }],
      facePolygons: sideB,
      faceAdjacency: []
    });
    expect(manager.getModel().ssot).toEqual(originalSsot);
    expect(manager.getModel().cutInput).toEqual({ snapIds, inverted: true });
    expect(manager.getActiveSolid()).not.toEqual(activeA);

    manager.syncCutState({
      cutInput: { snapIds, inverted: false },
      intersections: [{ id: 'E:0-1@1/2', type: 'snap' }],
      cutSegments: [{ startId: 'E:0-1@1/2', endId: 'E:1-2@1/2' }],
      facePolygons: sideA,
      faceAdjacency: []
    });
    expect(manager.getModel().ssot).toEqual(originalSsot);
    expect(manager.getActiveSolid()).toEqual(activeA);

    manager.clearCutIntersections();
    expect(manager.getModel().ssot).toEqual(originalSsot);
    expect(manager.getModel().cutInput).toBeNull();
    expect(manager.getActiveSolid()).toEqual(originalSsot);
  });

  it('derives 2D net display solid with only surviving original faces across cut, flip, and clear', () => {
    const scene = new THREE.Scene();
    const cube = new Cube(scene, 8);
    const resolver = new GeometryResolver({ size: cube.getSize(), indexMap: cube.getIndexMap() });
    const manager = new ObjectModelManager({ cube, resolver, ui: null });
    manager.build();

    const originalSsot = structuredClone(manager.getModel().ssot);
    const allOriginalFaceIds = Object.keys(originalSsot.faces).sort();
    expect(Object.keys(manager.getNetDisplaySolid().faces).sort()).toEqual(allOriginalFaceIds);

    // Cut along E:4-5, E:1-2@5/8, E:0-3@5/8:
    // - Larger side (default, 4 vertices > 2 vertices): keeps 5 original faces (removes F:0-1-5-4)
    // - Smaller side (flipped): keeps 4 original faces (removes F:4-5-6-7 and F:2-3-7-6)
    const snapIds = ['E:4-5@1/8', 'E:1-2@5/8', 'E:0-3@5/8'];
    const defaultCut = computeCutState(originalSsot, snapIds, resolver, { inverted: false });
    expect(defaultCut).not.toBeNull();

    manager.syncCutState({
      cutInput: { snapIds, inverted: false },
      intersections: defaultCut.intersections,
      outlineRefs: defaultCut.outlineRefs,
      cutSegments: defaultCut.cutSegments,
      facePolygons: defaultCut.facePolygons,
      faceAdjacency: defaultCut.faceAdjacency
    });
    const netSolidDefault = manager.getNetDisplaySolid();
    expect(Object.keys(netSolidDefault.faces).sort()).toEqual([
      'F:0-3-2-1',
      'F:0-4-7-3',
      'F:1-2-6-5',
      'F:2-3-7-6',
      'F:4-5-6-7'
    ]);
    expect(netSolidDefault.faces['F:0-1-5-4']).toBeUndefined();
    expect(manager.getModel().ssot).toEqual(originalSsot);

    const flippedCut = computeCutState(originalSsot, snapIds, resolver, { inverted: true });
    expect(flippedCut).not.toBeNull();

    manager.syncCutState({
      cutInput: { snapIds, inverted: true },
      intersections: flippedCut.intersections,
      outlineRefs: flippedCut.outlineRefs,
      cutSegments: flippedCut.cutSegments,
      facePolygons: flippedCut.facePolygons,
      faceAdjacency: flippedCut.faceAdjacency
    });
    const netSolidFlipped = manager.getNetDisplaySolid();
    expect(Object.keys(netSolidFlipped.faces).sort()).toEqual([
      'F:0-1-5-4',
      'F:0-3-2-1',
      'F:0-4-7-3',
      'F:1-2-6-5'
    ]);
    expect(netSolidFlipped.faces['F:4-5-6-7']).toBeUndefined();
    expect(netSolidFlipped.faces['F:2-3-7-6']).toBeUndefined();
    expect(manager.getModel().ssot).toEqual(originalSsot);

    manager.clearCutIntersections();
    expect(Object.keys(manager.getNetDisplaySolid().faces).sort()).toEqual(allOriginalFaceIds);
    expect(manager.getModel().ssot).toEqual(originalSsot);
  });
});
