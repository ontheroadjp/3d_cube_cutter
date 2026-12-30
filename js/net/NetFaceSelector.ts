import * as THREE from 'three';
import type { Cube } from '../Cube.js';
import type { UIManager } from '../UIManager.js';
import type { CameraController } from '../camera/CameraController.js';
import { getOutwardFaceNormal, type SolidGeometry } from './netCameraPose.js';

const HIGHLIGHT_COLOR = 0xffcc55;

export type NetFaceSelectorDeps = SolidGeometry & {
    cube: Cube;
    ui: UIManager;
    camera: CameraController;
    /** Hides the snap marker, which must not stay on screen while a face is chosen. */
    clearSnap: () => void;
};

/** Lets the user choose the face that stays in place while the net unfolds. */
export class NetFaceSelector {
    private active = false;
    private hoverFaceId: string | null = null;
    private selectedFaceId: string | null = null;
    private rootFaceId: string | null = null;

    constructor(private readonly deps: NetFaceSelectorDeps) {}

    isActive() {
        return this.active;
    }

    getRootFaceId() {
        return this.rootFaceId;
    }

    getSelectedFaceId() {
        return this.selectedFaceId;
    }

    start() {
        const { cube, ui, clearSnap } = this.deps;
        this.reset();
        this.active = true;
        cube.setFaceOutlineVisible(true);
        clearSnap();
        document.body.style.cursor = 'pointer';
        ui.showMessage('基準面を選択してください。', 'info');
    }

    cancel() {
        const { cube, ui, objectModelManager } = this.deps;
        this.reset();
        if (!objectModelManager.getNetVisible()) cube.setFaceOutlineVisible(false);
        ui.showMessage('基準面選択をキャンセルしました。', 'info');
        document.body.style.cursor = 'auto';
    }

    confirm(faceId: string) {
        this.active = false;
        this.rootFaceId = faceId;
        this.clearHover();
        this.selectedFaceId = faceId;
        this.highlight(faceId);
        this.deps.cube.setFaceOutlineVisible(true);
    }

    reset() {
        this.active = false;
        this.rootFaceId = null;
        this.clearHover();
        this.clearSelected();
    }

    /** Forgets the chosen face without repainting it. */
    release() {
        this.active = false;
        this.rootFaceId = null;
        this.selectedFaceId = null;
    }

    clearRoot() {
        this.rootFaceId = null;
    }

    clearSelected() {
        if (!this.selectedFaceId) return;
        this.clearHighlight(this.selectedFaceId);
        this.selectedFaceId = null;
    }

    handleMove(e: MouseEvent) {
        const faceId = this.pick(e);
        if (faceId === this.hoverFaceId) return;
        this.clearHover();
        this.hoverFaceId = faceId;
        if (faceId && faceId !== this.selectedFaceId) this.highlight(faceId);
        document.body.style.cursor = faceId ? 'pointer' : 'auto';
    }

    /** Returns the nearest face turned to the viewer, or the nearest face when none is. */
    pick(e: MouseEvent): string | null {
        const { cube, camera } = this.deps;
        const hits = camera.intersect(e, Array.from(cube.faceMeshes.values()))
            .filter(hit => !hit.object.userData.isCutFace);
        const viewDirection = camera.getViewDirection();
        // Hits are sorted by distance.
        const front = hits.find(({ object }) => {
            const { faceId } = object.userData;
            const normal = faceId ? getOutwardFaceNormal(this.deps, faceId) : null;
            return normal !== null && normal.dot(viewDirection) > 0;
        });
        const faceId = (front ?? hits[0])?.object.userData.faceId;
        return typeof faceId === 'string' ? faceId : null;
    }

    private clearHover() {
        if (!this.hoverFaceId) return;
        if (this.hoverFaceId !== this.selectedFaceId) this.clearHighlight(this.hoverFaceId);
        this.hoverFaceId = null;
    }

    private getFaceMaterial(faceId: string) {
        const material = this.deps.cube.faceMeshes.get(faceId)?.material;
        return material instanceof THREE.MeshBasicMaterial ? material : null;
    }

    private highlight(faceId: string) {
        this.getFaceMaterial(faceId)?.color.setHex(HIGHLIGHT_COLOR);
    }

    private clearHighlight(faceId: string) {
        if (!this.getFaceMaterial(faceId)) return;
        const { cube, objectModelManager } = this.deps;
        cube.setFaceColorTheme(objectModelManager.getDisplayState().faceColorTheme || 'blue');
        cube.resetFaceColor(faceId);
    }
}
