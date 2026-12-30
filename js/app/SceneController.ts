import * as THREE from 'three';
import type { Cube } from '../Cube.js';
import type { Cutter } from '../Cutter.js';
import type { SelectionManager } from '../SelectionManager.js';
import type { UIManager } from '../UIManager.js';
import type { CameraController } from '../camera/CameraController.js';
import type { CutService } from '../cutter/CutService.js';
import type { UiMode } from '../engineApi.js';
import type { GeometryResolver } from '../geometry/GeometryResolver.js';
import { isValidCubeSize } from '../geometry/measurement.js';
import type { EngineEvent, ObjectModelManager } from '../model/objectModelManager.js';
import type { NetController } from '../net/NetController.js';
import type { NetManager } from '../net/NetManager.js';
import { getOutwardFaceNormal } from '../net/netCameraPose.js';
import type { DisplayState, SnapPointID } from '../types.js';

const VERTEX_COUNT = 8;
const MIN_CUT_POINTS = 3;

type LabelMap = Record<string, string> | null;

type SceneControllerDeps = {
    scene: THREE.Scene;
    cube: Cube;
    cutter: Cutter;
    resolver: GeometryResolver;
    selection: SelectionManager;
    objectModelManager: ObjectModelManager;
    cutService: CutService;
    netManager: NetManager;
    ui: UIManager;
    camera: CameraController;
    net: NetController;
    clearLearning: () => void;
    isLearningFinished: () => boolean;
    clearSnap: () => void;
    applyLayout: () => void;
};

/** Changes the solid: cuts, resets, sizes, vertex names, display settings and modes. */
export class SceneController {
    readonly light = new THREE.DirectionalLight(0xffffff, 0.7);
    private cutExecuted = false;
    private uiMode: UiMode = 'rotate';
    private mode = 'free';
    private labelMap: LabelMap = null;

    constructor(private readonly deps: SceneControllerDeps) {
        const { scene } = deps;
        scene.background = new THREE.Color(0xf8f8f8);
        scene.add(new THREE.AmbientLight(0xffffff, 0.7), this.light, this.light.target);
    }

    build() {
        this.deps.objectModelManager.subscribe(event => this.handleEngineEvent(event));
        this.deps.objectModelManager.build();
    }

    showInitialDisplay() {
        const { ui, cutter, objectModelManager } = this.deps;
        const display = ui.getDisplayState();
        objectModelManager.setDisplay(display);
        objectModelManager.applyDisplayToView(display);
        objectModelManager.applyCutDisplayToView({ cutter });
        cutter.setTransparency(objectModelManager.getDisplayState().cubeTransparent);
    }

    getUiMode() {
        return this.uiMode;
    }

    getLabelMap() {
        return this.labelMap;
    }

    canSnap() {
        return !this.cutExecuted && this.mode === 'free';
    }

    // --- Cut ---
    executeCut(): boolean {
        this.cutExecuted = !!this.deps.cutService.executeCut();
        if (this.cutExecuted && this.uiMode === 'cut') this.setUiMode('rotate');
        return this.cutExecuted;
    }

    restoreCut(cut: { snapIds: SnapPointID[]; inverted: boolean }) {
        this.cutExecuted = !!this.deps.cutService.restorePresetCut(cut);
    }

    flipCut() {
        const { cutter, cutService } = this.deps;
        const snapIds = cutter.getLastSnapIds();
        if (!snapIds || snapIds.length < MIN_CUT_POINTS) return;
        cutter.setCutInverted(!cutter.isCutInverted(), false);
        cutService.executeCut({ snapIds });
    }

    // Unfolding hides the cut, and the cutter keeps that state for later cuts.
    showCut() {
        const { cutter, objectModelManager } = this.deps;
        cutter.setVisible(true);
        objectModelManager.applyCutDisplayToView({ cutter });
    }

    // --- Reset ---
    /** Resets the scene once the net is closed. */
    reset() {
        const { net } = this.deps;
        net.whenFolded(() => this.finalizeReset());
    }

    resetToFreeMode() {
        this.reset();
        this.setMode('free');
    }

    /** Resets the scene now. Call it only while the net is closed or may close at once. */
    finalizeReset() {
        const { net, selection, cutter, objectModelManager, netManager, resolver, ui, camera } = this.deps;
        this.deps.clearLearning();
        net.reset();
        selection.reset();
        cutter.resetInversion();
        cutter.reset();
        objectModelManager.clearCutIntersections();
        objectModelManager.syncFromCube();
        this.showCut();
        const netSolid = objectModelManager.getNetDisplaySolid();
        if (netSolid) netManager.update([], netSolid, resolver);
        this.cutExecuted = false;
        this.deps.clearSnap();
        ui.setExplanation('');
        camera.moveHome();
    }

    // --- Solid ---
    /**
     * Recreates the solid once the net is closed, then calls onApplied.
     * An invalid size keeps the current scene and any change that is still waiting.
     * Omit labelMap to keep the vertex names in use when the solid is recreated.
     */
    configureCube(size: unknown, { labelMap, onApplied }: { labelMap?: LabelMap; onApplied?: () => void } = {}) {
        const { ui, net, camera, cube, resolver, objectModelManager, applyLayout } = this.deps;
        if (!isValidCubeSize(size)) {
            ui.showMessage('辺の長さには0より大きい数を入力してください。', 'warning');
            return;
        }
        const { lx, ly, lz } = size;
        net.whenFolded(() => {
            const labels = labelMap === undefined ? this.labelMap : labelMap;
            camera.fitDepth({ lx, ly, lz });
            // Reset first: it re-syncs the old model, which would overwrite the new cube size.
            this.finalizeReset();
            cube.createCube([lx, ly, lz]);
            resolver.setSize(cube.getSize());
            this.applyLabelMap(labels);
            objectModelManager.syncFromCube();
            applyLayout();
            onApplied?.();
        });
    }

    configureVertexLabels(labels: string[]) {
        const { ui, objectModelManager, cutService } = this.deps;
        if (labels.length !== VERTEX_COUNT) {
            ui.showMessage('頂点ラベルは8個必要です。', 'warning');
            return;
        }
        if (new Set(labels).size !== labels.length) {
            ui.showMessage('頂点ラベルは重複できません。', 'warning');
            return;
        }
        this.applyLabelMap(Object.fromEntries(labels.map((label, index) => [`V:${index}`, label])));
        objectModelManager.refreshVertexLabels();
        cutService.refreshExplanation();
    }

    private applyLabelMap(labelMap: LabelMap) {
        this.labelMap = labelMap;
        this.deps.cube.setVertexLabelMap(labelMap);
        this.deps.resolver.setLabelMap(labelMap);
    }

    // --- Display and modes ---
    applyDisplayState(display: Partial<DisplayState> = {}) {
        const { ui, objectModelManager, cube, cutter } = this.deps;
        const next = { ...objectModelManager.getDisplayState(), ...display };
        ui.applyDisplayState(next);
        objectModelManager.setDisplay(next);
        objectModelManager.applyDisplayToView(next);
        objectModelManager.applyCutDisplayToView({ cutter });
        if (objectModelManager.getNetState().state !== 'closed') {
            cube.setVisible(false);
            cutter.setVisible(false);
        }
    }

    setMode(mode: string) {
        // Half-solved problems leave marks and guides behind, and one may still wait for the net to close.
        const leavesUnfinishedLearning = this.mode === 'learning' && !this.deps.isLearningFinished();
        this.mode = mode;
        globalThis.__setReactMode?.(mode);
        if (mode === 'preset' || mode === 'learning' || leavesUnfinishedLearning) this.reset();
    }

    setUiMode(mode: UiMode) {
        const { net, ui, camera } = this.deps;
        this.uiMode = mode;
        globalThis.__setUiMode?.(mode);
        globalThis.__setSidePanelUiMode?.(mode);
        if (mode === 'net') {
            net.setPlaybackMode('auto');
            ui.showMessage('基準面を選ぶボタンを押して、図形を展開する基準面を選択してね', 'info');
        } else if (net.selector.isActive()) {
            net.selector.cancel();
        }
        camera.setRotateEnabled(mode !== 'cut');
    }

    // --- View ---
    /** Turns the light and the face outlines to the viewer. */
    update() {
        const { cube, camera: { camera, controls } } = this.deps;
        this.light.position.copy(camera.position);
        this.light.target.position.copy(controls.target);
        this.light.target.updateMatrixWorld();
        if (!cube.faceOutlineVisible) return;
        const viewDirection = this.deps.camera.getViewDirection();
        cube.faceOutlines.forEach((outline, faceId) => {
            const normal = getOutwardFaceNormal(this.deps, faceId);
            if (!normal) return;
            outline.visible = normal.dot(viewDirection) > 0;
            const hidden = cube.faceHiddenOutlines.get(faceId);
            if (hidden) hidden.visible = !outline.visible;
        });
    }

    private handleEngineEvent(event: EngineEvent) {
        const { cutter, selection, objectModelManager, netManager, resolver, net, ui } = this.deps;
        switch (event.type) {
            case 'SSOT_UPDATED':
                this.showModel();
                break;
            case 'CUT_RESULT_UPDATED': {
                this.showModel();
                cutter.refreshEdgeHighlightColors();
                cutter.updateCutPointMarkers(objectModelManager.resolveCutIntersectionPositions());
                const netSolid = objectModelManager.getNetDisplaySolid();
                if (netSolid) netManager.update(objectModelManager.getCutSegments(), netSolid, resolver);
                selection.updateSplitLabels(objectModelManager.getCutIntersections());
                break;
            }
            case 'NET_DERIVED_UPDATED':
                net.applyModelState();
                break;
            case 'ERROR':
                console.error('Engine Error:', event.message);
                ui.showMessage(event.message, 'warning');
                break;
        }
    }

    private showModel() {
        const { cube, cutter, selection, objectModelManager } = this.deps;
        const display = objectModelManager.getDisplayState();
        cube.syncWithModel(objectModelManager.getModel());
        objectModelManager.applyDisplayToView(display);
        objectModelManager.applyCutDisplayToView({ cutter });
        cutter.setTransparency(display.cubeTransparent);
        selection.toggleVertexLabels(display.showVertexLabels);
    }
}
