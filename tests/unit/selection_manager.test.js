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
import { GeometryResolver } from '../../js/geometry/GeometryResolver.js';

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
});
