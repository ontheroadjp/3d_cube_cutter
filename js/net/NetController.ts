import * as THREE from 'three';
import type { Cube } from '../Cube.js';
import type { Cutter } from '../Cutter.js';
import { AnimationPlayer, type AnimationDispatch } from '../animation/AnimationPlayer.js';
import type { NetPlaybackMode, NetStepState } from '../engineApi.js';
import type { NetPlan, ObjectNetState } from '../model/objectModel.js';
import type { NetManager } from './NetManager.js';
import { NetFaceSelector, type NetFaceSelectorDeps } from './NetFaceSelector.js';
import { getNetCameraPose } from './netCameraPose.js';

const FACE_DURATION_SEC = 0.9;
const FACE_STAGGER_SEC = 0.8;
const READY_DELAY_MS = 1500;

type NetControllerDeps = NetFaceSelectorDeps & {
    cutter: Cutter;
    netManager: NetManager;
    /** Shows the cut again, which unfolding hides. */
    restoreCut: () => void;
    /** Runs whenever the camera starts turning to the root face. */
    onAlign: () => void;
};

/** Opens, closes and steps through the net of the solid. */
export class NetController {
    readonly selector: NetFaceSelector;
    private readonly player: AnimationPlayer;
    private plan: NetPlan | null = null;
    private direction: 'open' | 'close' = 'open';
    private playbackMode: NetPlaybackMode = 'auto';
    private stepIndex = 0;
    private stepAnimating = false;
    private readyTimeout: ReturnType<typeof setTimeout> | null = null;
    private afterFoldAction: (() => void) | null = null;
    private readonly faceProgress = new Map<string, number>();
    private readonly cameraStarts = new Map<string, { position: THREE.Vector3; target: THREE.Vector3 }>();

    constructor(private readonly deps: NetControllerDeps) {
        this.selector = new NetFaceSelector(deps);
        this.player = new AnimationPlayer({ dispatch: this.dispatch });
        deps.camera.onMoveEnd = () => this.notifyStepState();
    }

    // --- Requests from the UI ---
    startSelection() {
        if (this.deps.objectModelManager.getNetVisible() || this.selector.isActive()) return;
        this.selector.start();
    }

    toggle() {
        if (this.player.isPlaying()) return;
        if (!this.deps.objectModelManager.getNetVisible()) {
            if (this.selector.isActive()) this.selector.cancel();
            else this.selector.start();
            return;
        }
        if (this.playbackMode === 'step') {
            if (this.stepIndex > 0) {
                this.stepBackward();
                return;
            }
            globalThis.__setNetVisible?.(false);
            this.exitStepMode();
            return;
        }
        globalThis.__setNetVisible?.(false);
        this.alignAndFold();
        this.selector.clearRoot();
    }

    requestUnfold() {
        if (this.playbackMode !== 'auto') return;
        if (!this.deps.objectModelManager.getNetVisible()) return;
        if (this.player.isPlaying() || this.deps.camera.isMoving()) return;
        this.unfold();
    }

    requestFold() {
        if (!this.deps.objectModelManager.getNetVisible()) return;
        if (this.player.isPlaying()) return;
        if (this.playbackMode === 'step') {
            if (this.stepIndex > 0) this.stepBackward();
            else this.exitStepMode();
            return;
        }
        this.alignAndFold();
    }

    openAtPointer(e: MouseEvent) {
        if (this.player.isPlaying() || this.deps.camera.isMoving()) return;
        const faceId = this.selector.pick(e);
        if (faceId) this.open(faceId);
    }

    setPlaybackMode(mode: NetPlaybackMode) {
        if (this.playbackMode === mode || this.isBusy()) return;
        const stepIndex = mode === 'auto' ? 0 : this.stepIndex;
        if (mode === 'auto' && this.stepIndex > 0) this.applyStep(0);
        this.sync({ playbackMode: mode, ...this.describeStep(stepIndex) });
    }

    stepForward() {
        if (this.playbackMode !== 'step' || this.isBusy()) return;
        const faceId = this.getStepFaces()[this.stepIndex];
        if (faceId) this.playStep(faceId, 'open', this.stepIndex + 1);
    }

    stepBackward() {
        if (this.playbackMode !== 'step' || this.isBusy()) return;
        const faceId = this.getStepFaces()[this.stepIndex - 1];
        if (faceId) this.playStep(faceId, 'close', this.stepIndex - 1);
    }

    getStepInfo(): NetStepState {
        const { playbackMode, stepIndex } = this.deps.objectModelManager.getNetState();
        return {
            mode: playbackMode,
            stepIndex,
            stepCount: this.getStepFaces().length,
            isPlaying: this.isBusy()
        };
    }

    // --- Requests from the scene ---
    /**
     * Runs the action once the net is closed, or now when no fold can precede it.
     * A later call replaces a waiting action, so an action must contain its own reset:
     * work done outside it would be cleared when the fold completes (#228).
     */
    whenFolded(action: () => void) {
        this.afterFoldAction = action;
        const playing = this.player.isPlaying();
        // Only a full fold runs the waiting action; unfolding and single steps do not.
        if (this.plan) {
            if (playing && this.direction === 'close' && !this.stepAnimating) return;
            if (!playing && this.deps.objectModelManager.getNetVisible()) {
                // A pending camera move could otherwise start another fold or unfold step.
                this.cancelPending();
                this.fold();
                if (this.player.isPlaying()) return;
            }
        }
        this.runAfterFoldAction();
    }

    /** Closes the net at once, without animation. */
    reset() {
        this.selector.reset();
        this.resetStep();
        this.cancelPending();
        this.deps.cube.setFaceOutlineVisible(false);
        this.player.stop();
        this.applyStep(0);
        this.hide();
        globalThis.__setNetVisible?.(false);
    }

    /** Takes over the playback state after the model changed it. */
    applyModelState() {
        const { playbackMode, stepIndex } = this.deps.objectModelManager.getNetState();
        this.playbackMode = playbackMode;
        this.stepIndex = stepIndex;
        this.notifyStepState();
    }

    update() {
        // A full fold requested between steps reports no change of its own, so the step controls
        // would stay enabled while it plays.
        if (this.deps.objectModelManager.getNetState().state !== 'closed') this.notifyStepState();
    }

    // --- Opening and closing ---
    private open(rootFaceId: string) {
        const { objectModelManager, netManager, camera, onAlign } = this.deps;
        onAlign();
        this.selector.confirm(rootFaceId);
        objectModelManager.setNetVisible(true);
        globalThis.__setNetVisible?.(true);
        this.createPlan(rootFaceId);
        this.notifyStepState();
        const view = this.getView(rootFaceId);
        netManager.show();
        if (!view) {
            this.unfold();
            return;
        }
        const bounds = this.getOpenBounds();
        const zoom = bounds ? camera.zoomForBounds(bounds, view) : camera.camera.zoom;
        camera.moveTo({
            ...view,
            zoom: camera.camera.zoom,
            onComplete: () => camera.moveTo({ ...view, zoom, onComplete: () => this.prepareAfterDelay() })
        });
    }

    private createPlan(rootFaceId: string) {
        const { objectModelManager, netManager } = this.deps;
        const model = objectModelManager.getModel();
        const solid = objectModelManager.getActiveSolid();
        if (!model || !solid) return;
        this.plan = netManager.generateNetPlan(solid, {
            rootFaceId,
            topologyIndex: objectModelManager.getActiveTopologyIndex() || undefined,
            faceAdjacency: model.derived.cut?.faceAdjacency,
            vertexSnapMap: model.derived.cut?.vertexSnapMap,
            excludeFaceIds: Object.entries(objectModelManager.getActiveFacePresentation())
                .filter(([, presentation]) => presentation?.isCutFace)
                .map(([faceId]) => faceId)
        });
    }

    private prepareAfterDelay() {
        if (this.readyTimeout) clearTimeout(this.readyTimeout);
        this.readyTimeout = setTimeout(() => {
            const { objectModelManager, netManager, resolver } = this.deps;
            const solid = objectModelManager.getNetDisplaySolid();
            if (solid) netManager.update(objectModelManager.getCutSegments(), solid, resolver);
            if (this.playbackMode === 'step') this.applyStep(0);
            this.sync({ playbackMode: this.playbackMode, stepIndex: 0, state: 'closed', progress: 0 });
            this.selector.clearSelected();
        }, READY_DELAY_MS);
    }

    /** Turns the camera to the root face, then folds. */
    private alignAndFold() {
        const { camera, onAlign } = this.deps;
        if (this.player.isPlaying() || camera.isMoving()) return;
        const rootFaceId = this.selector.getRootFaceId() || this.selector.getSelectedFaceId();
        if (!rootFaceId) {
            this.fold();
            return;
        }
        onAlign();
        const view = this.getView(rootFaceId);
        if (!view) {
            this.fold();
            return;
        }
        camera.moveTo({ ...view, zoom: camera.camera.zoom, onComplete: () => this.fold() });
    }

    private unfold() {
        const { camera, cube, cutter, clearSnap } = this.deps;
        if (this.player.isPlaying()) return;
        camera.stopFocus();
        cube.setVisible(true);
        cutter.setVisible(false);
        clearSnap();
        this.selector.clearSelected();
        this.faceProgress.clear();
        this.direction = 'open';
        this.sync({ playbackMode: 'auto', stepIndex: 0 });
        this.playAll(() => this.notifyStepState());
    }

    private fold() {
        const { camera, cube, restoreCut } = this.deps;
        if (this.player.isPlaying()) return;
        camera.stopFocus();
        if (!this.plan) return;
        this.setAllFacesOpen(this.faceProgress);
        this.direction = 'close';
        this.playAll(() => {
            this.hide();
            this.selector.clearSelected();
            cube.setFaceOutlineVisible(false);
            if (this.runAfterFoldAction()) return;
            restoreCut();
            camera.moveHomeAfterZoom();
            this.notifyStepState();
        });
    }

    private exitStepMode() {
        this.stepAnimating = false;
        this.selector.release();
        this.applyStep(0);
        this.hide();
        this.deps.cube.setFaceOutlineVisible(false);
        this.resetStep();
        this.deps.camera.moveHome();
    }

    private hide() {
        this.deps.objectModelManager.setNetVisible(false);
        this.deps.netManager.hide();
    }

    /** Takes the waiting action before running it, so it can never run twice. */
    private runAfterFoldAction(): boolean {
        const action = this.afterFoldAction;
        this.afterFoldAction = null;
        if (!action) return false;
        action();
        return true;
    }

    private cancelPending() {
        this.deps.camera.cancelMove();
        if (this.readyTimeout) clearTimeout(this.readyTimeout);
        this.readyTimeout = null;
    }

    // --- Camera and bounds ---
    private getView(rootFaceId: string) {
        const { camera, resolver } = this.deps;
        const center = this.plan && resolver.resolveFaceCenter(this.plan.rootFaceId);
        if (!center) return null;
        const pose = getNetCameraPose(this.deps, rootFaceId, {
            homePosition: camera.getHomePosition(),
            viewDirection: camera.getViewDirection()
        });
        return { ...pose, target: center.clone() };
    }

    private getOpenBounds() {
        if (!this.plan) return null;
        const { cube } = this.deps;
        const meshes = Array.from(cube.faceMeshes.values());
        const poses = meshes.map(mesh => ({ mesh, position: mesh.position.clone(), quaternion: mesh.quaternion.clone() }));
        cube.applyNetPlan(this.plan, 0, this.setAllFacesOpen(new Map()));
        const visible = meshes.filter(mesh => mesh.visible);
        const bounds = new THREE.Box3();
        visible.forEach(mesh => bounds.union(new THREE.Box3().setFromObject(mesh)));
        poses.forEach(({ mesh, position, quaternion }) => {
            mesh.position.copy(position);
            mesh.quaternion.copy(quaternion);
        });
        return visible.length ? bounds : null;
    }

    private setAllFacesOpen(progress: Map<string, number>) {
        progress.clear();
        this.plan?.faceOrder.forEach((faceId) => {
            if (faceId !== this.plan?.rootFaceId) progress.set(faceId, 1);
        });
        return progress;
    }

    // --- Playback ---
    private isBusy() {
        return this.player.isPlaying() || this.stepAnimating || this.deps.camera.isMoving();
    }

    private playAll(onComplete: () => void) {
        if (!this.plan) return;
        const { position } = this.deps.camera.camera;
        const { target } = this.deps.camera.controls;
        this.cameraStarts.clear();
        this.player.play(this.deps.netManager.buildUnfoldAnimationSpec(this.plan, {
            startAtSec: 0,
            faceDurationSec: FACE_DURATION_SEC,
            staggerSec: FACE_STAGGER_SEC,
            cameraStartAtSec: 0,
            cameraDurationSec: 0.01,
            cameraPosition: { x: position.x, y: position.y, z: position.z },
            cameraTarget: { x: target.x, y: target.y, z: target.z }
        }), onComplete);
    }

    private playStep(faceId: string, direction: 'open' | 'close', nextIndex: number) {
        const hingeEdgeId = this.plan?.hinges.find(hinge => hinge.childFaceId === faceId)?.hingeEdgeId;
        if (!hingeEdgeId) return;
        this.applyStep(this.stepIndex);
        this.stepAnimating = true;
        this.direction = direction;
        this.sync({
            ...this.describeStep(this.stepIndex),
            playbackMode: 'step',
            state: direction === 'open' ? 'opening' : 'closing'
        });
        this.player.play({
            id: 'net-step',
            version: 1,
            timeline: [{
                id: `net-step-${faceId}`,
                at: 0,
                duration: FACE_DURATION_SEC,
                ease: 'easeOutCubic',
                action: 'rotateFace',
                targets: { type: 'netFaces', ids: [faceId] },
                params: { faceId, hingeEdgeId, angleRad: Math.PI / 2 }
            }]
        }, () => {
            this.stepAnimating = false;
            this.applyStep(nextIndex);
            this.sync({ playbackMode: 'step', ...this.describeStep(nextIndex) });
        });
    }

    private readonly dispatch: AnimationDispatch = (stepId, _action, _targets, params, progress, easedProgress) => {
        if (!this.plan || !params) return;
        if ('faceId' in params) {
            this.faceProgress.set(params.faceId, this.direction === 'open' ? easedProgress : 1 - easedProgress);
            this.deps.cube.applyNetPlan(this.plan, 0, this.faceProgress);
        } else if ('lookAt' in params) {
            const { camera, controls } = this.deps.camera;
            const start = this.cameraStarts.get(stepId)
                ?? { position: camera.position.clone(), target: controls.target.clone() };
            this.cameraStarts.set(stepId, start);
            const { position, lookAt } = params;
            camera.position.lerpVectors(start.position, new THREE.Vector3(position.x, position.y, position.z), progress);
            controls.target.lerpVectors(start.target, new THREE.Vector3(lookAt.x, lookAt.y, lookAt.z), progress);
            camera.lookAt(controls.target);
        } else if ('visible' in params) {
            this.deps.objectModelManager.setNetVisible(params.visible);
        }
    };

    private getStepFaces() {
        if (!this.plan) return [];
        const { rootFaceId, hinges, faceOrder } = this.plan;
        const hingeChildren = new Set(hinges.map(hinge => hinge.childFaceId));
        return faceOrder.filter(faceId => faceId !== rootFaceId && hingeChildren.has(faceId));
    }

    private describeStep(stepIndex: number): Pick<ObjectNetState, 'stepIndex' | 'state' | 'progress'> {
        const stepCount = this.getStepFaces().length;
        return {
            stepIndex,
            state: stepIndex > 0 ? 'open' : 'closed',
            progress: stepCount > 0 ? Math.max(0, Math.min(1, stepIndex / stepCount)) : 0
        };
    }

    /** Shows the net with the first stepIndex faces open and the others closed. */
    private applyStep(stepIndex: number) {
        this.faceProgress.clear();
        if (!this.plan) return;
        this.getStepFaces().slice(0, stepIndex).forEach(faceId => this.faceProgress.set(faceId, 1));
        this.deps.cube.applyNetPlan(this.plan, 0, this.faceProgress);
    }

    private resetStep() {
        this.stepAnimating = false;
        this.faceProgress.clear();
        this.sync({ playbackMode: this.playbackMode, stepIndex: 0, state: 'closed', progress: 0 });
    }

    /** Records a playback change here and in the model, then reports it to the UI. */
    private sync(change: Partial<ObjectNetState>) {
        this.playbackMode = change.playbackMode ?? this.playbackMode;
        this.stepIndex = change.stepIndex ?? this.stepIndex;
        this.deps.objectModelManager.syncNetState({ animation: change });
        this.notifyStepState();
    }

    private notifyStepState() {
        globalThis.__setNetStepState?.(this.getStepInfo());
    }
}
