import * as THREE from 'three';
import type { Cube } from '../Cube.js';
import type { Cutter } from '../Cutter.js';
import type { SelectionManager } from '../SelectionManager.js';
import type { UIManager } from '../UIManager.js';
import type { CameraController } from '../camera/CameraController.js';
import type { GeometryResolver } from '../geometry/GeometryResolver.js';
import { snapToEdge } from '../geometry/measurement.js';
import { canonicalizeSnapPointId } from '../geometry/snapPointId.js';
import type { ObjectModelManager } from '../model/objectModelManager.js';
import type { NetController } from '../net/NetController.js';
import type { SnapPointID } from '../types.js';
import { emptyTap, pickTouch, trackTap } from './touchPicking.js';

const MARKER_COLOR = 0x808080;
const MIDPOINT_MARKER_COLOR = 0x00ff00;
const MAX_POINTS = 3;
const MIN_CROSS_LENGTH_SQ = 1e-6;

type Hit = { object: THREE.Object3D; point: THREE.Vector3 };
type SnapPoint = Hit & { snapId: SnapPointID; isMidpoint: boolean };

type PointerInputDeps = {
    canvas: HTMLCanvasElement;
    scene: THREE.Scene;
    cube: Cube;
    cutter: Cutter;
    resolver: GeometryResolver;
    selection: SelectionManager;
    objectModelManager: ObjectModelManager;
    ui: UIManager;
    camera: CameraController;
    net: NetController;
    /** Whether the solid is still uncut and its points may be chosen freely. */
    canSnap: () => boolean;
    isCutMode: () => boolean;
    executeCut: () => void;
};

/** Turns taps and mouse moves on the canvas into cut points and net faces. */
export class PointerInput {
    private snapPoint: SnapPoint | null = null;
    private readonly markerMaterial = new THREE.MeshBasicMaterial({ color: MARKER_COLOR, transparent: true, opacity: 0.7 });
    private readonly marker = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 16), this.markerMaterial);

    constructor(private readonly deps: PointerInputDeps) {
        this.marker.visible = false;
        deps.scene.add(this.marker);
    }

    listen() {
        let gesture = emptyTap;
        // Observe fingers over UI without taking capture away from OrbitControls.
        const pointer = (type: Parameters<typeof trackTap>[1]) => (e: PointerEvent) => {
            const result = trackTap(gesture, type, e.pointerId, { x: e.clientX, y: e.clientY },
                e.target === this.deps.canvas && e.button === 0 && e.isPrimary);
            gesture = result.state;
            if (type === 'move' && e.pointerType !== 'touch') this.handleMove(e);
            if (result.tap) this.handleTap(e);
        };
        window.addEventListener('pointerdown', pointer('down'), true);
        window.addEventListener('pointermove', pointer('move'), true);
        window.addEventListener('pointerup', pointer('up'), true);
        window.addEventListener('pointercancel', pointer('cancel'), true);
        window.addEventListener('blur', () => { gesture = emptyTap; });
    }

    clearSnap() {
        this.marker.visible = false;
        this.snapPoint = null;
    }

    private handleTap(e: PointerEvent) {
        const { net, selection, objectModelManager, canSnap, isCutMode, executeCut } = this.deps;
        if (net.selector.isActive()) {
            net.openAtPointer(e);
            return;
        }
        if (!isCutMode() || !canSnap()) return;
        if (e.pointerType === 'touch') {
            selection.clearPreview();
            this.marker.visible = false;
            document.body.style.cursor = 'auto';
            const hit = this.pickTouched(e);
            this.snapPoint = hit && this.resolveSnap(hit);
        } else {
            this.handleMove(e);
        }
        const snap = this.snapPoint;
        if (!snap || selection.isObjectSelected(snap.object)) return;
        if (this.isCollinear(snap.point)) {
            this.deps.ui.showMessage('3つの点が同一直線上になるため、選択できません。', 'warning');
            return;
        }
        if (selection.selected.length >= MAX_POINTS) return;

        selection.addPoint(snap);
        selection.toggleVertexLabels(objectModelManager.getDisplayState().showVertexLabels);
        if (selection.selected.length === MAX_POINTS) executeCut();
    }

    private handleMove(e: MouseEvent) {
        const { net, selection, cube, camera, canSnap } = this.deps;
        if (net.selector.isActive()) {
            net.selector.handleMove(e);
            return;
        }
        selection.clearPreview();
        if (this.previewCutPoint(e)) return;
        if (!canSnap()) {
            this.clearSnap();
            document.body.style.cursor = 'auto';
            return;
        }

        const hit = camera.intersect(e, [...cube.vertexMeshes, ...cube.edgeMeshes])[0];
        const snap = hit && !selection.isObjectSelected(hit.object) ? this.resolveSnap(hit) : null;
        this.snapPoint = snap;
        this.marker.visible = !!snap;
        document.body.style.cursor = snap ? 'pointer' : 'auto';
        if (!snap) return;
        this.markerMaterial.color.set(snap.isMidpoint ? MIDPOINT_MARKER_COLOR : MARKER_COLOR);
        if (snap.object.userData.type === 'edge') {
            selection.previewSplit(snap.object.userData.edgeId, snap.point);
        }
        this.marker.position.copy(snap.point);
    }

    /** Shows how a cut point divides its edge while the mouse is over the point. */
    private previewCutPoint(e: MouseEvent) {
        const { cutter, camera, selection } = this.deps;
        const markers = cutter.vertexMarkers.filter(marker => marker.visible && marker.userData.type === 'cutPoint');
        const marker = camera.intersect(e, markers)[0]?.object;
        if (!marker) return false;
        if (marker.userData.edgeId) selection.previewSplitAtCutPoint(marker.userData.edgeId, marker.position);
        this.clearSnap();
        document.body.style.cursor = 'pointer';
        return true;
    }

    private isCollinear(point: THREE.Vector3) {
        const { selection } = this.deps;
        if (selection.selected.length !== 2) return false;
        const first = selection.getSelectedPoint(0);
        const second = selection.getSelectedPoint(1);
        if (!first || !second) return false;
        return second.clone().sub(first).cross(point.clone().sub(first)).lengthSq() < MIN_CROSS_LENGTH_SQ;
    }

    private pickTouched(e: PointerEvent): Hit | null {
        const { cube, resolver, camera } = this.deps;
        const targets: { object: THREE.Mesh; start: THREE.Vector3; end?: THREE.Vector3 }[] = [];
        for (const object of cube.vertexMeshes) {
            const start = resolver.resolveVertex(object.userData.vertexId);
            if (start) targets.push({ object, start });
        }
        for (const object of cube.edgeMeshes) {
            const edge = resolver.resolveEdge(object.userData.edgeId);
            if (edge) targets.push({ object, start: edge.start, end: edge.end });
        }
        const hit = pickTouch({ x: e.clientX, y: e.clientY }, targets.map(({ start, end }) => ({
            start: camera.projectToClient(start), end: end && camera.projectToClient(end)
        })));
        if (!hit) return null;
        const { object, start, end } = targets[hit.index];
        // Orthographic projection preserves the fraction along a segment.
        return { object, point: end ? start.clone().lerp(end, hit.ratio) : start };
    }

    private resolveSnap({ object, point }: Hit): SnapPoint | null {
        const { cube, resolver } = this.deps;
        const { type, vertexId, edgeId } = object.userData;
        if (type === 'vertex') {
            if (typeof vertexId !== 'string') return null;
            const position = resolver.resolveVertex(vertexId);
            return position ? { object, point: position, snapId: vertexId, isMidpoint: false } : null;
        }
        if (typeof edgeId !== 'string' || !edgeId) return null;
        const edge = resolver.resolveEdge(edgeId);
        if (!edge) return null;
        const direction = edge.end.clone().sub(edge.start);
        const length = direction.length();
        const projected = point.clone().sub(edge.start).dot(direction.normalize());
        // The ID and the position come from one ratio, so they cannot describe different points.
        const { numerator, denominator } = snapToEdge(length, projected);
        const snapId = canonicalizeSnapPointId(`${edgeId}@${numerator}/${denominator}`);
        if (!snapId) return null;
        if (snapId.startsWith('V:')) {
            const vertex = cube.getVertexObjectById(snapId);
            const position = resolver.resolveVertex(snapId);
            return vertex && position ? { object: vertex, point: position, snapId, isMidpoint: false } : null;
        }
        return {
            object, snapId, point: edge.start.clone().lerp(edge.end, numerator / denominator),
            isMidpoint: numerator * 2 === denominator
        };
    }
}
