import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

vi.mock('../../js/utils.js', () => ({
  createLabel: (text) => {
    const sprite = new THREE.Sprite();
    sprite.name = text;
    return sprite;
  },
}));

import { Cube } from '../../js/Cube.js';
import { GeometryResolver } from '../../js/geometry/GeometryResolver.js';
import { ObjectModelManager } from '../../js/model/objectModelManager.js';

const createRenderedCube = () => {
  const scene = new THREE.Scene();
  const cube = new Cube(scene, 8);
  const resolver = new GeometryResolver({ size: cube.getSize(), indexMap: cube.getIndexMap() });
  cube.setResolver(resolver);
  const manager = new ObjectModelManager({ cube, resolver, ui: null });
  manager.subscribe(() => cube.syncWithModel(manager.getModel()));
  manager.build();
  return { scene, cube, resolver, manager };
};

const showCutFace = (manager, vertexIds) => manager.syncCutState({
  cutInput: { snapIds: vertexIds, inverted: false },
  facePolygons: [{ faceId: 'F:cut', type: 'cut', vertexIds }],
});

const getShownLabels = (scene) => scene.children
  .filter((object) => object instanceof THREE.Sprite)
  .map((sprite) => sprite.name);

describe('Cube', () => {
  it('should resize the solid, its labels and its cuts', () => {
    const { scene, cube, resolver, manager } = createRenderedCube();

    cube.createCube([10, 6, 4]);
    resolver.setSize(cube.getSize());
    manager.syncFromCube();

    expect(cube.getSize()).toEqual({ lx: 10, ly: 6, lz: 4 });
    expect(cube.getVertexObjectById('V:0').position.toArray()).toEqual([-5, -3, 2]);
    expect(cube.getVertexObjectById('V:6').position.toArray()).toEqual([5, 3, -2]);
    expect(getShownLabels(scene).filter((text) => text.endsWith('cm')).sort()).toEqual([
      ...Array(4).fill('10cm'), ...Array(4).fill('4cm'), ...Array(4).fill('6cm')
    ]);
    const edgeBounds = new THREE.Box3().setFromObject(cube.getEdgeObjectById('E:0-1'));
    expect(edgeBounds.max.x - edgeBounds.min.x).toBeCloseTo(10);

    showCutFace(manager, ['E:0-1@1/4', 'E:0-4@1/2', 'E:0-3@1/4']);
    expect(cube.getVertexObjectById('V:1000').position.toArray()).toEqual([-2.5, -3, 2]);
    expect(cube.getVertexObjectById('V:1001').position.toArray()).toEqual([-5, 0, 2]);
  });

  it('should set a cube from a single length', () => {
    const cube = new Cube(new THREE.Scene(), 8);
    cube.createCube(5);
    expect(cube.getSize()).toEqual({ lx: 5, ly: 5, lz: 5 });
    expect(cube.size).toBe(5);
  });

  it('should not show a non-integer edge length as an integer', () => {
    const { scene, manager } = createRenderedCube();

    showCutFace(manager, ['V:0', 'E:1-5@1/2', 'V:3']);

    expect(getShownLabels(scene)).toContain('8.94cm');
    expect(getShownLabels(scene)).not.toContain('9cm');
  });

  it('should show renamed vertices without resetting face transforms', () => {
    const { scene, cube, manager } = createRenderedCube();
    expect(getShownLabels(scene)).toContain('A');
    const face = cube.faceMeshes.get('F:0-1-5-4');
    face.position.set(1, 2, 3);

    cube.setVertexLabelMap({ 'V:0': 'X' });
    manager.refreshVertexLabels();

    expect(getShownLabels(scene)).toContain('X');
    expect(getShownLabels(scene)).not.toContain('A');
    expect(face.position.toArray()).toEqual([1, 2, 3]);
  });

  it('should resolve snap point ids from labels', () => {
    const scene = new THREE.Scene();
    const cube = new Cube(scene, 10);

    expect(cube.getSnapPointIdForVertexLabel('A')).toBe('V:0');
    expect(cube.getSnapPointIdForEdgeName('AB', 1, 2)).toBe('E:0-1@1/2');
  });

  it('should apply vertex label map to display properties', () => {
    const scene = new THREE.Scene();
    const cube = new Cube(scene, 10);

    cube.setVertexLabelMap({ 'V:0': 'X' });
    expect(cube.getDisplayLabelByIndex(0)).toBe('X');
    // Note: structure update is no longer Cube's responsibility
  });

  it('should re-sync rendered geometry when virtual vertex snap positions change', () => {
    const scene = new THREE.Scene();
    const cube = new Cube(scene, 8);
    const resolver = new GeometryResolver({ size: cube.getSize(), indexMap: cube.getIndexMap() });
    cube.setResolver(resolver);
    const manager = new ObjectModelManager({ cube, resolver, ui: null });
    manager.build();

    manager.syncCutState({
      cutInput: { snapIds: ['E:0-1@1/4', 'E:1-2@1/4', 'E:1-5@1/4'], inverted: false },
      intersections: [],
      cutSegments: [],
      facePolygons: [
        { faceId: 'F:cut', type: 'cut', vertexIds: ['E:0-1@1/4', 'E:1-2@1/4', 'E:1-5@1/4'] }
      ],
      faceAdjacency: []
    });
    cube.syncWithModel(manager.getModel());
    const posFirst = cube.getVertexObjectById('V:1000')?.position.clone();
    expect(posFirst).toBeDefined();

    manager.syncCutState({
      cutInput: { snapIds: ['E:0-1@3/4', 'E:1-2@3/4', 'E:1-5@3/4'], inverted: false },
      intersections: [],
      cutSegments: [],
      facePolygons: [
        { faceId: 'F:cut', type: 'cut', vertexIds: ['E:0-1@3/4', 'E:1-2@3/4', 'E:1-5@3/4'] }
      ],
      faceAdjacency: []
    });
    cube.syncWithModel(manager.getModel());
    const posSecond = cube.getVertexObjectById('V:1000')?.position.clone();
    expect(posSecond).toBeDefined();
    expect(posSecond.distanceTo(posFirst)).toBeGreaterThan(1);
  });

  it('should keep face transforms when display settings change', () => {
    const { cube, manager } = createRenderedCube();
    const face = cube.faceMeshes.get('F:0-1-5-4');
    face.position.set(1, 2, 3);
    face.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
    const expectedQuat = face.quaternion.toArray();

    manager.setDisplay({
      ...manager.getDisplayState(),
      showVertexLabels: false,
      showFaceLabels: false,
      edgeLabelMode: 'hidden',
      cubeTransparent: true,
    });
    manager.applyDisplayToView();

    expect(face.position.toArray()).toEqual([1, 2, 3]);
    expect(face.quaternion.toArray()).toEqual(expectedQuat);
    expect([...cube.vertexSprites.values()].every((s) => !s.visible)).toBe(true);
    expect([...cube.faceLabels.values()].every((s) => !s.visible)).toBe(true);
    expect([...cube.edgeLabels.values()].every((s) => !s.visible)).toBe(true);
    expect(face.material.transparent).toBe(true);
  });

  it('should combine edgeLabelMode with per-edge suppression', () => {
    const { cube } = createRenderedCube();
    const suppressed = cube.edgeLabels.get('E:0-1');
    const other = cube.edgeLabels.get('E:1-2');

    // Suppressing one edge survives subsequent mode re-applications.
    cube.setEdgeLabelVisible('E:0-1', false);
    expect(suppressed.visible).toBe(false);
    expect(other.visible).toBe(true);

    cube.setEdgeLabelMode('visible');
    expect(suppressed.visible).toBe(false);
    expect(other.visible).toBe(true);

    // Unsuppressing while hidden or popup must not show the edge length.
    cube.setEdgeLabelMode('hidden');
    expect(suppressed.visible).toBe(false);
    expect(other.visible).toBe(false);
    cube.setEdgeLabelVisible('E:0-1', true);
    expect(suppressed.visible).toBe(false);

    // Switching back to visible shows the previously unsuppressed edge again.
    cube.setEdgeLabelMode('visible');
    expect(suppressed.visible).toBe(true);
    expect(other.visible).toBe(true);

    cube.setEdgeLabelVisible('E:0-1', false);
    cube.setEdgeLabelMode('popup');
    cube.setEdgeLabelVisible('E:0-1', true);
    expect(suppressed.visible).toBe(false);
    cube.setEdgeLabelMode('visible');
    expect(suppressed.visible).toBe(true);
  });
});