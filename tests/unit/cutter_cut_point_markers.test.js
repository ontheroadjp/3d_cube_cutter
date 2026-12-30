import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Cutter } from '../../js/Cutter.js';

describe('Cutter cut point markers', () => {
  it('creates markers for intersection refs only', () => {
    const scene = new THREE.Scene();
    const cutter = new Cutter(scene);

    cutter.lastResolver = {
      resolveSnapPoint: (id) => {
        if (id === 'V:0') return new THREE.Vector3(0, 0, 0);
        if (id === 'E:0-1@1/2') return new THREE.Vector3(0.5, 0, 0);
        if (id === 'V:1') return new THREE.Vector3(1, 0, 0);
        return null;
      }
    };
    cutter.updateCutPointMarkers([
      { id: 'V:0', type: 'snap' },
      { id: 'E:0-1@1/2', type: 'intersection' },
      { id: 'V:1', type: 'intersection' }
    ]);

    expect(cutter.vertexMarkers.length).toBe(2);
  });

  it('resolves marker positions via resolver when position is missing', () => {
    const scene = new THREE.Scene();
    const cutter = new Cutter(scene);
    cutter.lastResolver = {
      resolveSnapPoint: (id) => {
        if (id === 'E:0-1@1/2') return new THREE.Vector3(0.5, 0, 0);
        if (id === 'V:1') return new THREE.Vector3(1, 0, 0);
        return null;
      }
    };

    cutter.updateCutPointMarkers([
      { id: 'E:0-1@1/2', type: 'intersection' },
      { id: 'V:1', type: 'intersection' }
    ]);

    expect(cutter.vertexMarkers.length).toBe(2);
  });

  it('attaches cutPoint metadata with normalized edgeId for hover previews', () => {
    const scene = new THREE.Scene();
    const cutter = new Cutter(scene);
    cutter.lastResolver = {
      resolveSnapPoint: (id) => {
        if (id === 'E:0-1@1/2') return new THREE.Vector3(0.5, 0, 0);
        if (id === 'E:4-5@3/10') return new THREE.Vector3(-0.4, 1, 1);
        if (id === 'V:1') return new THREE.Vector3(1, 0, 0);
        return null;
      }
    };

    cutter.updateCutPointMarkers([
      { id: 'E:0-1@1/2', type: 'intersection', edgeId: '0-1' },
      { id: 'E:4-5@3/10', type: 'intersection' },
      { id: 'V:1', type: 'intersection' }
    ]);

    expect(cutter.vertexMarkers.map((m) => m.userData)).toEqual([
      { type: 'cutPoint', edgeId: 'E:0-1', snapId: 'E:0-1@1/2', ratio: { numerator: 1, denominator: 2 } },
      { type: 'cutPoint', edgeId: 'E:4-5', snapId: 'E:4-5@3/10', ratio: { numerator: 3, denominator: 10 } },
      { type: 'cutPoint', edgeId: null, snapId: 'V:1', ratio: null },
    ]);
  });

  it('keeps removedMesh hidden when cutter itself is hidden', () => {
    const scene = new THREE.Scene();
    const cutter = new Cutter(scene);
    cutter.removedMesh = new THREE.Mesh();

    cutter.setVisible(false);
    cutter.togglePyramid(true);
    expect(cutter.removedMesh.visible).toBe(false);

    cutter.setVisible(true);
    cutter.togglePyramid(true);
    expect(cutter.removedMesh.visible).toBe(true);

    cutter.togglePyramid(false);
    expect(cutter.removedMesh.visible).toBe(false);
  });
});
