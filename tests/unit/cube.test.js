import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

vi.mock('../../js/utils.js', () => ({
  createLabel: () => new THREE.Sprite(),
}));

import { Cube } from '../../js/Cube.js';
import { GeometryResolver } from '../../js/geometry/GeometryResolver.js';
import { ObjectModelManager } from '../../js/model/objectModelManager.js';

describe('Cube', () => {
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
});