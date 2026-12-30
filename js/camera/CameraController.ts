import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { CubeSize } from '../types.js';

const HALF_VIEW_HEIGHT = 8;
const BASE_DISTANCE = Math.hypot(10, 8, 10);
const CLEARANCE = 2;
const BASE_FAR = 100;
// The net view places the camera three solid sizes away and unfolds faces beyond the solid.
const FAR_PER_SIZE = 8;
const HOME_YAW_DEG = 15;
const HOME_PITCH_DEG = 10;
const HOME_ZOOM = 1;
const MOVE_DURATION_MS = 650;
const BOUNDS_PADDING = 0.75;
const MIN_FIT_ZOOM = 0.3;
const MAX_FIT_ZOOM = 2.5;

export type CameraMove = {
    position: THREE.Vector3;
    target: THREE.Vector3;
    up: THREE.Vector3;
    zoom: number;
    onComplete?: () => void;
};

type ActiveMove = { startedAt: number; from: CameraMove; to: CameraMove };

/** Owns the camera and its controls: timed moves, the turn to a cut face, and view calculations. */
export class CameraController {
    readonly camera: THREE.OrthographicCamera;
    readonly controls: OrbitControls;
    /** Runs when a timed move ends, before the move's own onComplete. */
    onMoveEnd: () => void = () => {};
    private readonly homePosition: THREE.Vector3;
    private readonly raycaster = new THREE.Raycaster();
    private move: ActiveMove | null = null;
    private focusPosition: THREE.Vector3 | null = null;

    constructor(private readonly canvas: HTMLCanvasElement) {
        this.homePosition = new THREE.Vector3(
            Math.tan(THREE.MathUtils.degToRad(HOME_YAW_DEG)),
            Math.tan(THREE.MathUtils.degToRad(HOME_PITCH_DEG)),
            1
        ).normalize().multiplyScalar(BASE_DISTANCE);

        const halfWidth = HALF_VIEW_HEIGHT * window.innerWidth / window.innerHeight;
        this.camera = new THREE.OrthographicCamera(
            -halfWidth, halfWidth, HALF_VIEW_HEIGHT, -HALF_VIEW_HEIGHT, 0.1, BASE_FAR);
        this.camera.position.copy(this.homePosition);
        this.camera.lookAt(0, 0, 0);
        this.camera.zoom = HOME_ZOOM;
        this.camera.updateProjectionMatrix();

        this.controls = new OrbitControls(this.camera, canvas);
        this.controls.enableDamping = true;
        this.controls.update();
        this.controls.addEventListener('start', () => this.stopFocus());
    }

    getHomePosition() {
        return this.homePosition.clone();
    }

    setRotateEnabled(enabled: boolean) {
        this.controls.enableRotate = enabled;
    }

    // Keeps the solid, and its unfolded net, between the near and far planes.
    fitDepth({ lx, ly, lz }: CubeSize) {
        this.homePosition.setLength(Math.max(BASE_DISTANCE, Math.hypot(lx, ly, lz) / 2 + CLEARANCE));
        this.camera.far = Math.max(BASE_FAR, Math.max(lx, ly, lz) * FAR_PER_SIZE);
        this.camera.updateProjectionMatrix();
    }

    /** Direction from the point the camera looks at towards the camera. */
    getViewDirection() {
        return this.camera.position.clone().sub(this.controls.target).normalize();
    }

    projectToClient(point: THREE.Vector3) {
        const rect = this.canvas.getBoundingClientRect();
        const { x, y, z } = point.clone().project(this.camera);
        return { x: rect.left + (1 + x) * rect.width / 2, y: rect.top + (1 - y) * rect.height / 2, z };
    }

    intersect(e: MouseEvent, objects: THREE.Object3D[]) {
        const rect = this.canvas.getBoundingClientRect();
        this.raycaster.setFromCamera(new THREE.Vector2(
            ((e.clientX - rect.left) / rect.width) * 2 - 1,
            -((e.clientY - rect.top) / rect.height) * 2 + 1
        ), this.camera);
        return this.raycaster.intersectObjects(objects);
    }

    /** Turns gradually towards a cut face. */
    focusOnFace(normal: THREE.Vector3, solidSize: number) {
        const distance = solidSize * 1.5;
        const offset = new THREE.Vector3(0.5, 0.5, 0.5).normalize().multiplyScalar(distance * 0.3);
        this.focusPosition = normal.clone().multiplyScalar(distance).add(offset);
    }

    stopFocus() {
        this.focusPosition = null;
    }

    isMoving() {
        return this.move !== null;
    }

    moveTo({ position, target, up, zoom, onComplete }: CameraMove) {
        this.move = {
            startedAt: performance.now(),
            from: {
                position: this.camera.position.clone(),
                target: this.controls.target.clone(),
                up: this.camera.up.clone(),
                zoom: this.camera.zoom
            },
            to: { position: position.clone(), target: target.clone(), up: up.clone(), zoom, onComplete }
        };
    }

    moveHome() {
        this.moveTo({
            position: this.homePosition,
            target: new THREE.Vector3(),
            up: new THREE.Vector3(0, 1, 0),
            zoom: HOME_ZOOM
        });
    }

    /** Restores the zoom where the camera stands, then moves home. */
    moveHomeAfterZoom() {
        this.moveTo({
            position: this.camera.position,
            target: this.controls.target,
            up: this.camera.up,
            zoom: HOME_ZOOM,
            onComplete: () => this.moveHome()
        });
    }

    cancelMove() {
        this.move = null;
    }

    /** Finds the zoom that fits the bounds as seen from the given pose, without moving the camera. */
    zoomForBounds(bounds: THREE.Box3, { position, target, up }: Pick<CameraMove, 'position' | 'target' | 'up'>) {
        const probe = this.camera.clone();
        probe.position.copy(position);
        probe.up.copy(up);
        probe.lookAt(target);
        probe.updateMatrixWorld(true);
        const size = bounds.clone().applyMatrix4(probe.matrixWorldInverse).getSize(new THREE.Vector3());
        if (!Number.isFinite(size.x) || !Number.isFinite(size.y) || size.x <= 0 || size.y <= 0) return HOME_ZOOM;
        const zoom = Math.min(
            (this.camera.right - this.camera.left) / size.x,
            (this.camera.top - this.camera.bottom) / size.y
        ) * BOUNDS_PADDING;
        return Math.max(MIN_FIT_ZOOM, Math.min(MAX_FIT_ZOOM, zoom));
    }

    /** Advances the camera by one frame. */
    update() {
        this.updateMove();
        this.updateFocus();
        this.controls.update();
    }

    private updateMove() {
        if (!this.move) return;
        const { startedAt, from, to } = this.move;
        const t = Math.max(0, Math.min(1, (performance.now() - startedAt) / MOVE_DURATION_MS));
        this.camera.position.lerpVectors(from.position, to.position, t);
        this.controls.target.lerpVectors(from.target, to.target, t);
        this.camera.up.copy(from.up).lerp(to.up, t).normalize();
        this.camera.zoom = from.zoom + (to.zoom - from.zoom) * t;
        this.camera.lookAt(this.controls.target);
        this.camera.updateProjectionMatrix();
        if (t < 1) return;
        // Cleared first, because onComplete may start the next move.
        this.move = null;
        this.onMoveEnd();
        to.onComplete?.();
    }

    private updateFocus() {
        if (!this.focusPosition) return;
        this.camera.position.lerp(this.focusPosition, 0.05);
        if (this.camera.position.distanceTo(this.focusPosition) < 0.1) {
            this.camera.position.copy(this.focusPosition);
            this.focusPosition = null;
        }
    }
}
