import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

vi.mock('../../js/utils.js', () => ({
  createLabel: (text) => {
    const sprite = new THREE.Sprite();
    sprite.name = text;
    return sprite;
  },
  createMarker: () => new THREE.Mesh(),
}));

import { SelectionManager } from '../../js/SelectionManager.js';
import { Cube } from '../../js/Cube.js';
import { GeometryResolver } from '../../js/geometry/GeometryResolver.js';
import { ObjectModelManager } from '../../js/model/objectModelManager.js';

describe('SelectionManager', () => {
  it('should add a snap point and update selection count', () => {
    const scene = new THREE.Scene();
    const cube = { size: 10 };
    const ui = { updateSelectionCount: vi.fn() };

    const manager = new SelectionManager(scene, cube, ui, null);
    const point = new THREE.Vector3(0, 0, 0);
    manager.addPoint({ point, snapId: 'V:0' });

    expect(manager.getSelectedSnapIds()).toEqual(['V:0']);
    expect(manager.markers.length).toBe(2);
    expect(ui.updateSelectionCount).toHaveBeenCalledWith(1);
  });

  it('should resolve selected point via resolver', () => {
    const scene = new THREE.Scene();
    const cube = { size: 10 };
    const ui = { updateSelectionCount: vi.fn() };
    const resolver = {
      resolveSnapPoint: () => new THREE.Vector3(1, 2, 3)
    };

    const manager = new SelectionManager(scene, cube, ui, resolver);
    manager.addPoint({ snapId: 'V:0' });

    const point = manager.getSelectedPoint(0);
    expect(point?.x).toBe(1);
    expect(point?.y).toBe(2);
    expect(point?.z).toBe(3);
  });

  it('should show both lengths when an edge is divided 1:2', () => {
    const scene = new THREE.Scene();
    const ui = { updateSelectionCount: vi.fn() };
    const resolver = new GeometryResolver({ size: { lx: 8, ly: 8, lz: 8 } });
    const manager = new SelectionManager(scene, { size: 8 }, ui, resolver);

    manager.addPoint({ snapId: 'E:0-1@1/3' });

    const shown = scene.children.map((object) => object.name);
    expect(shown).toContain('2.67cm');
    expect(shown).toContain('5.33cm');
  });

  it('should apply the current vertex label visibility to newly added points', () => {
    const scene = new THREE.Scene();
    const ui = { updateSelectionCount: vi.fn() };
    const resolver = new GeometryResolver({ size: { lx: 8, ly: 8, lz: 8 } });
    const manager = new SelectionManager(scene, { size: 8 }, ui, resolver);

    manager.toggleVertexLabels(false);
    manager.addPoint({ snapId: 'V:0' });
    manager.addPoint({ snapId: 'E:0-1@1/2' });

    expect(manager.pointLabels).toHaveLength(2);
    expect(manager.pointLabels.every((sprite) => sprite.visible === false)).toBe(true);
    expect(manager.pointMarkers.every((mesh) => mesh.visible === true)).toBe(true);

    manager.toggleVertexLabels(true);
    expect(manager.pointLabels.every((sprite) => sprite.visible === true)).toBe(true);
  });

  it('should toggle only point sphere markers with setCutPointsVisible', () => {
    const scene = new THREE.Scene();
    const ui = { updateSelectionCount: vi.fn() };
    const resolver = new GeometryResolver({ size: { lx: 8, ly: 8, lz: 8 } });
    const manager = new SelectionManager(scene, { size: 8 }, ui, resolver);

    manager.addPoint({ snapId: 'E:0-1@1/2' });
    manager.setCutPointsVisible(false);

    expect(manager.pointMarkers).toHaveLength(1);
    expect(manager.pointMarkers[0].visible).toBe(false);
    expect(manager.pointLabels[0].visible).toBe(true);
    expect(manager.splitEdgeLabels.every((sprite) => sprite.visible === true)).toBe(true);

    manager.setCutPointsVisible(true);
    expect(manager.pointMarkers[0].visible).toBe(true);
  });

  it('should keep edge labels hidden after reset when edgeLabelMode is hidden', () => {
    const scene = new THREE.Scene();
    const cube = new Cube(scene, 8);
    const resolver = new GeometryResolver({ size: cube.getSize(), indexMap: cube.getIndexMap() });
    cube.setResolver(resolver);
    const ui = { updateSelectionCount: vi.fn() };
    const selection = new SelectionManager(scene, cube, ui, resolver);
    const modelManager = new ObjectModelManager({ cube, resolver, ui: null, selection });
    modelManager.build();
    cube.syncWithModel(modelManager.getModel());
    modelManager.applyDisplayToView({
      ...modelManager.getDisplayState(),
      edgeLabelMode: 'hidden',
    });

    selection.addPoint({ snapId: 'E:0-1@1/2' });
    selection.reset();

    expect(cube.edgeLabels.get('E:0-1').visible).toBe(false);

    cube.setEdgeLabelMode('visible');
    expect(cube.edgeLabels.get('E:0-1').visible).toBe(true);
  });
});
