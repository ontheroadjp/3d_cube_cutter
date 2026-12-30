// tests/Cutter.test.js

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

vi.mock('../js/utils.js', () => ({
    createLabel: vi.fn(() => ({
        position: {
            copy: vi.fn(function() { return this; }),
            add: vi.fn(function() { return this; })
        },
        scale: {
            copy: vi.fn(function() { return this; }),
            add: vi.fn(function() { return this; })
        },
        visible: false,
    })),
    createMarker: vi.fn((position) => ({
        position: {
            x: position ? position.x : 0,
            y: position ? position.y : 0,
            z: position ? position.z : 0,
            clone: vi.fn(function() { return {...this}; })
        },
        geometry: { dispose: vi.fn() },
        material: { dispose: vi.fn() },
        userData: {}
    }))
}));

import { Cutter } from '../js/Cutter.js';
import { Cube } from '../js/Cube.js';
import { GeometryResolver } from '../js/geometry/GeometryResolver.js';
import { PRESETS } from '../js/presets/presetData.js';
import { buildUserPresetState }from '../js/presets/userPresetState.js';
import { buildCubeStructure } from '../js/structure/structureModel.js';
import { buildObjectModelData } from '../js/model/objectModelBuilder.js';
import { getDefaultIndexMap } from '../js/geometry/indexMap.js';

const createTestScene = () => {
    const scene = new THREE.Scene();
    scene.add = vi.fn();
    scene.remove = vi.fn();
    return scene;
};

const getVolumeOfMesh = (mesh) => {
    if (!mesh || !mesh.geometry || !mesh.geometry.attributes.position) return 0;
    
    const position = mesh.geometry.attributes.position;
    const index = mesh.geometry.index;
    let volume = 0;
    const p1 = new THREE.Vector3(), p2 = new THREE.Vector3(), p3 = new THREE.Vector3();

    if (index) {
        for (let i = 0; i < index.count; i += 3) {
            p1.fromBufferAttribute(position, index.getX(i));
            p2.fromBufferAttribute(position, index.getX(i + 1));
            p3.fromBufferAttribute(position, index.getX(i + 2));
            volume += p1.dot(p2.cross(p3));
        }
    } else {
        for (let i = 0; i < position.count; i += 3) {
            p1.fromBufferAttribute(position, i);
            p2.fromBufferAttribute(position, i + 1);
            p3.fromBufferAttribute(position, i + 2);
            volume += p1.dot(p2.cross(p3));
        }
    }
    return Math.abs(volume / 6);
};


describe('Cutter', () => {
    let scene, cube, solid, cutter, resolver;

    beforeEach(() => {
        scene = createTestScene();
        cube = new Cube(scene, 10);
        const structure = buildCubeStructure({ indexMap: getDefaultIndexMap() });
        const built = buildObjectModelData({
            structure,
            size: cube.getSize(),
            display: {
                showVertexLabels: true,
                showFaceLabels: true,
                edgeLabelMode: 'visible',
                showCutSurface: true,
                showPyramid: false,
                cubeTransparent: true,
                showCutPoints: true,
                colorizeCutLines: false,
                showNormalHelper: false
            }
        });
        if (!built) throw new Error('Failed to build test SolidSSOT');
        solid = built.ssot;
        resolver = new GeometryResolver({ size: solid.meta.size, indexMap: getDefaultIndexMap() });
        cutter = new Cutter(scene);
        scene.add.mockClear();
        scene.remove.mockClear();
    });

    afterEach(() => {
        cutter.reset();
    });

    it('should initialize correctly', () => {
        expect(cutter.scene).toBe(scene);
        expect(cutter.resultMesh).toBeNull();
        expect(cutter.removedMesh).toBeNull();
        expect(cutter.evaluator).toBeDefined();
    });

    it('reset should remove meshes and clear state', () => {
        cutter.resultMesh = new THREE.Mesh();
        cutter.removedMesh = new THREE.Mesh();
        cutter.outline = new THREE.Line();
        cutter.vertexMarkers.push(new THREE.Mesh());
        cutter.reset();

        expect(cutter.resultMesh).toBeNull();
        expect(cutter.removedMesh).toBeNull();
        expect(cutter.outline).toBeNull();
        expect(cutter.vertexMarkers).toEqual([]);
        expect(scene.remove).toHaveBeenCalled();
    });

    describe('cut method', () => {
        it('should perform a simple corner cut successfully and validate volume', () => {
            const snapIds = ['E:0-1@1/2', 'E:1-2@1/2', 'E:1-5@1/2'];

            const success = cutter.cut(solid, snapIds, resolver);

            expect(success).toBe(true);
            expect(cutter.resultMesh).toBeDefined();
            expect(cutter.removedMesh).toBeDefined();
            expect(cutter.outline).toBeDefined();
            expect(cutter.getIntersectionRefs().length).toBeGreaterThanOrEqual(3);
            
            const expectedRemovedVolume = (5 * 5 * 5) / 6;
            const removedVolume = getVolumeOfMesh(cutter.removedMesh);
            expect(removedVolume).toBeCloseTo(expectedRemovedVolume, 1);
        });

        it('should expose cut result with outline refs and cut segments', () => {
            const snapIds = ['E:0-1@1/2', 'E:1-2@1/2', 'E:1-5@1/2'];

            const success = cutter.cut(solid, snapIds, resolver);

            expect(success).toBe(true);
            const cutResult = cutter.getCutResult();
            const outline = cutResult.outline.points;
            expect(Array.isArray(outline)).toBe(true);
            expect(outline.length).toBeGreaterThanOrEqual(3);
            outline.forEach(ref => {
                expect(ref.id).toBeDefined();
                expect(ref.position).toBeUndefined();
                expect(cutter.resolveIntersectionPosition(ref)).toBeInstanceOf(THREE.Vector3);
            });
            expect(cutter.getOutlineRefs().length).toBe(outline.length);
            expect(cutResult.cutSegments.length).toBe(outline.length);
            cutResult.cutSegments.forEach(segment => {
                expect(segment.startId).toBeDefined();
                expect(segment.endId).toBeDefined();
            });
        });

        it('should assign faceIds to intersection refs for snapId inputs', () => {
            const snapIds = ['V:1', 'V:3', 'E:4-7@3/10'];

            const success = cutter.cut(solid, snapIds, resolver);

            expect(success).toBe(true);
            const refs = cutter.getIntersectionRefs();
            expect(refs.length).toBeGreaterThan(0);
            refs.forEach(ref => {
                expect(Array.isArray(ref.faceIds)).toBe(true);
                expect(ref.faceIds.length).toBeGreaterThan(0);
            });
        });

        it('should return false for collinear points', () => {
            const snapIds = ['E:0-1@1/4', 'E:0-1@1/2', 'E:0-1@3/4'];

            const success = cutter.cut(solid, snapIds, resolver);

            expect(success).toBe(false);
            expect(cutter.resultMesh).toBeNull();
            expect(cutter.removedMesh).toBeNull();
        });

        it('should find 4 intersection points for a square cut', () => {
            const snapIds = ['E:0-4@1/2', 'E:1-5@1/2', 'E:2-6@1/2'];
            const success = cutter.cut(solid, snapIds, resolver);

            expect(success).toBe(true);
            expect(cutter.getOutlineRefs().length).toBe(4);
        });

        it('should assign faceIds for cut segments', () => {
            const snapIds = ['E:0-1@1/2', 'E:1-2@1/2', 'E:1-5@1/2'];
            const success = cutter.cut(solid, snapIds, resolver);

            expect(success).toBe(true);
            const segments = cutter.getCutSegments();
            expect(segments.length).toBeGreaterThanOrEqual(3);
            segments.forEach(segment => {
                expect(Array.isArray(segment.faceIds)).toBe(true);
                expect(segment.faceIds.length).toBeGreaterThan(0);
            });
        });

        it('should return face polygons with vertexIds after cut', () => {
            const snapIds = ['E:0-1@1/2', 'E:1-2@1/2', 'E:1-5@1/2'];
            const success = cutter.cut(solid, snapIds, resolver);

            expect(success).toBe(true);
            const polygons = cutter.getResultFacePolygons();
            expect(polygons.length).toBeGreaterThan(0);
            polygons.forEach(polygon => {
                expect(Array.isArray(polygon.vertexIds)).toBe(true);
                expect(polygon.vertexIds.length).toBeGreaterThan(2);
                expect(polygon.vertices).toBeUndefined();
            });
        });

        it('should resolve cut segments via resolver when positions are not stored', () => {
            const resolveSnapPoint = vi.fn((id) => {
                if (id === 'V:0') return new THREE.Vector3(0, 0, 0);
                if (id === 'V:1') return new THREE.Vector3(1, 0, 0);
                return null;
            });
            cutter.lastResolver = { resolveSnapPoint };
            cutter.cutSegments = [{ startId: 'V:0', endId: 'V:1' }];

            const segments = cutter.resolveCutSegments();

            expect(resolveSnapPoint).toHaveBeenCalledWith('V:0');
            expect(resolveSnapPoint).toHaveBeenCalledWith('V:1');
            expect(segments.length).toBe(1);
            expect(segments[0].start).toBeInstanceOf(THREE.Vector3);
            expect(segments[0].end).toBeInstanceOf(THREE.Vector3);
        });

        it('should form a closed outline loop from cut segments', () => {
            const snapIds = ['E:0-1@1/2', 'E:1-2@1/2', 'E:1-5@1/2'];
            const success = cutter.cut(solid, snapIds, resolver);

            expect(success).toBe(true);
            const segments = cutter.getCutSegments();
            const degrees = new Map();
            segments.forEach(seg => {
                degrees.set(seg.startId, (degrees.get(seg.startId) || 0) + 1);
                degrees.set(seg.endId, (degrees.get(seg.endId) || 0) + 1);
            });
            degrees.forEach(deg => {
                expect(deg).toBe(2);
            });
        });
    });

    describe('getCutFaceNormal method', () => {
        const ON_PLANE_TOLERANCE = 1e-6;

        // Splits the original vertices by the side of the cut face that the normal points to.
        const verticesBySide = (normal) => {
            const origin = resolver.resolveSnapPoint(cutter.getOutlineRefs()[0].id);
            const sides = { outside: [], inside: [] };
            Object.keys(solid.vertices).forEach((id) => {
                const distance = resolver.resolveVertex(id).sub(origin).dot(normal);
                if (distance > ON_PLANE_TOLERANCE) sides.outside.push(id);
                if (distance < -ON_PLANE_TOLERANCE) sides.inside.push(id);
            });
            return sides;
        };
        const keptVertices = () => {
            const kept = new Set(
                cutter.getResultFacePolygons()
                    .filter((face) => face.type === 'original')
                    .flatMap((face) => face.vertexIds)
            );
            const outline = new Set(cutter.getOutlineRefs().map((ref) => ref.id));
            return Object.keys(solid.vertices).filter((id) => kept.has(id) && !outline.has(id));
        };
        const removedVertices = () => {
            const present = new Set(cutter.getResultFacePolygons().flatMap((face) => face.vertexIds));
            return Object.keys(solid.vertices).filter((id) => !present.has(id));
        };

        it('should be null without a cut', () => {
            expect(cutter.getCutFaceNormal()).toBeNull();
        });

        it.each(PRESETS)('should point from the kept solid to the removed side for $name', ({ snapIds }) => {
            expect(cutter.cut(solid, snapIds, resolver)).toBe(true);
            const polygons = structuredClone(cutter.getResultFacePolygons());
            const outline = structuredClone(cutter.getOutlineRefs());

            const { outside, inside } = verticesBySide(cutter.getCutFaceNormal());

            expect(inside.length).toBeGreaterThan(0);
            expect(outside.length).toBeGreaterThan(0);
            expect(inside.sort()).toEqual(keptVertices().sort());
            expect(outside.sort()).toEqual(removedVertices().sort());
            expect(cutter.getResultFacePolygons()).toEqual(polygons);
            expect(cutter.getOutlineRefs()).toEqual(outline);
        });

        it('should follow the kept side when the cut is flipped', () => {
            cutter.cut(solid, ['V:1', 'V:3', 'E:4-7@3/10'], resolver);
            const before = verticesBySide(cutter.getCutFaceNormal());

            cutter.flipCut();
            const after = verticesBySide(cutter.getCutFaceNormal());

            expect(after.outside.sort()).toEqual(before.inside.sort());
            expect(after.inside.sort()).toEqual(before.outside.sort());
        });

        // One preset per kept side: only one of them goes through the reversed normal.
        it.each(['台形', '正三角形'])('should not expose the cutting plane to changes for %s', (name) => {
            const { snapIds } = PRESETS.find((preset) => preset.name === name);
            cutter.cut(solid, snapIds, resolver);
            const original = cutter.cutPlane.clone();

            cutter.getCutFaceNormal().multiplyScalar(5);

            expect(cutter.cutPlane.equals(original)).toBe(true);
        });
    });

    describe('flipCut method', () => {
        it('should swap resultMesh and removedMesh volumes after flipping', () => {
            const snapIds = ['E:0-1@1/2', 'E:1-2@1/2', 'E:1-5@1/2'];
            cutter.cut(solid, snapIds, resolver);

            const initialResultVolume = getVolumeOfMesh(cutter.resultMesh);
            const initialRemovedVolume = getVolumeOfMesh(cutter.removedMesh);
            const totalCubeVolume = 10 * 10 * 10;

            cutter.flipCut();

            const flippedResultVolume = getVolumeOfMesh(cutter.resultMesh);
            const flippedRemovedVolume = getVolumeOfMesh(cutter.removedMesh);

            expect(flippedResultVolume).toBeCloseTo(initialRemovedVolume, 1);
            expect(flippedRemovedVolume).toBeCloseTo(initialResultVolume, 1);
            expect(flippedResultVolume + flippedRemovedVolume).toBeCloseTo(totalCubeVolume, 1);
        });

        it('should keep outline and cut segments consistent with intersection refs', () => {
            const snapIds = ['E:0-1@1/2', 'E:1-2@1/2', 'E:1-5@1/2'];
            const success = cutter.cut(solid, snapIds, resolver);

            expect(success).toBe(true);
            const outlineRefs = cutter.getOutlineRefs();
            const cutSegments = cutter.getCutSegments();

            expect(outlineRefs.length).toBeGreaterThanOrEqual(3);
            expect(cutSegments.length).toBe(outlineRefs.length);

            outlineRefs.forEach(ref => {
                expect(ref.id).toBeDefined();
                expect(ref.position).toBeUndefined();
                expect(cutter.resolveIntersectionPosition(ref)).toBeInstanceOf(THREE.Vector3);
            });

            const ids = new Set(outlineRefs.map(ref => ref.id));
            cutSegments.forEach(seg => {
                expect(ids.has(seg.startId)).toBe(true);
                expect(ids.has(seg.endId)).toBe(true);
            });
        });

        it('should recompute identical cut results from saved user preset cut points', () => {
            const snapIds = ['E:0-1@1/2', 'E:1-2@1/2', 'E:1-5@1/2'];
            cutter.cut(solid, snapIds, resolver);

            const selection = { getSelectedSnapIds: () => snapIds };
            const ui = { getDisplayState: () => null };
            const state = buildUserPresetState({ cube, selection, cutter, ui });

            const cutter2 = new Cutter(scene);
            cutter2.setCutInverted(state.cut.inverted, false);
            const recomputed = cutter2.cut(solid, state.cut.snapPoints, resolver);

            expect(recomputed).toBe(true);
            expect(cutter2.getOutlineRefs().map((ref) => ref.id)).toEqual(state.cut.result.outline);
            expect(cutter2.getIntersectionRefs().map((ref) => ref.id)).toEqual(
                state.cut.result.intersections.map((ref) => ref.id)
            );
            expect(cutter2.getCutSegments()).toEqual(state.cut.result.cutSegments);
            expect(cutter2.getResultFacePolygons()).toEqual(cutter.getResultFacePolygons());

            cutter2.reset();
        });
    });
});