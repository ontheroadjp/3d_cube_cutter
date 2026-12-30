import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CameraController } from './js/camera/CameraController.js';
import { Cube } from './js/Cube.js';
import { SelectionManager } from './js/SelectionManager.js';
import { UIManager } from './js/UIManager.js';
import { Cutter } from './js/Cutter.js';
import { PresetManager } from './js/presets/PresetManager.js';
import { NetManager } from './js/net/NetManager.js';
import { NetController } from './js/net/NetController.js';
import { getOutwardFaceNormal, type SolidGeometry } from './js/net/netCameraPose.js';
import { GeometryResolver } from './js/geometry/GeometryResolver.js';
import { buildUserPresetState } from './js/presets/userPresetState.js';
import { NoopStorageAdapter, IndexedDbStorageAdapter } from './js/storage/storageAdapter.js';
import { CutService } from './js/cutter/CutService.js';
import { initReactApp } from './js/ui/reactApp.js';
import { ObjectModelManager, type EngineEvent } from './js/model/objectModelManager.js';
import type { CubeSize, DisplayState, LearningProblem, UserPresetForm, UserPresetState } from './js/types.js';
import { emptyTap, pickTouch, trackTap } from './js/interaction/touchPicking.js';
import { canonicalizeSnapPointId, normalizeSnapPointId, parseSnapPointId, type SnapPointID } from './js/geometry/snapPointId.js';
import { isValidCubeSize, snapToEdge } from './js/geometry/measurement.js';
import { createLabel, createMarker } from './js/utils.js';

const isDebugEnabled = () => {
    const flag = (globalThis as any).__DEBUG__ === true || (globalThis as any).DEBUG === true;
    if (flag) return true;
    try {
        return localStorage.getItem('DEBUG') === 'true' || sessionStorage.getItem('DEBUG') === 'true';
    } catch {
        return false;
    }
};

class App {
    isCutExecuted: boolean;
    uiMode: 'rotate' | 'cut' | 'net';
    snappedPointInfo: {
        point: THREE.Vector3;
        object: THREE.Object3D;
        snapId?: string;
        isMidpoint?: boolean;
    } | null;
    currentLabelMap: Record<string, string> | null;
    userPresets: UserPresetState[];
    editingUserPresetId: string | null;
    userPresetStorage: NoopStorageAdapter | IndexedDbStorageAdapter;
    learningLines: THREE.Line[];
    learningAnimationToken: { cancelled: boolean } | null;
    learningPlane: THREE.Mesh | null;
    learningHintLines: THREE.Line[];
    learningCutSegments: Array<{ startId: string; endId: string }>;
    learningSteps: Array<{
        instruction: string;
        reason?: string;
        action?: {
            type: 'mark' | 'hintSegment' | 'drawSegment' | 'cut' | 'message';
            snapId?: string;
            startId?: string;
            endId?: string;
            kind?: 'edge' | 'diagonal';
            index?: number;
        };
    }>;
    learningStepIndex: number;
    learningStepRunning: boolean;

    scene: THREE.Scene;
    cameraController: CameraController;
    camera: THREE.OrthographicCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    mainLight: THREE.DirectionalLight;
    debugFaceLogDone: boolean;
    debugNetLogDone: boolean;
    debugInitLogDone: boolean;
    debugEnabledLast: boolean;
    midPointHighlightMaterial: THREE.MeshBasicMaterial;
    highlightMarker: THREE.Mesh;

    ui: UIManager;
    cube: Cube;
    resolver: GeometryResolver;
    cutter: Cutter;
    netManager: NetManager;
    cutService: CutService;
    selection: SelectionManager;
    presetManager: PresetManager;
    objectModelManager: ObjectModelManager;
    currentMode: string;
    panelOpen: boolean;
    solidGeometry: SolidGeometry;
    net: NetController;
    layoutPanelOffset: number;
    layoutTargetPanelOffset: number;
    layoutTransitionStart: number;
    layoutTransitionFrom: number;
    layoutTransitionTo: number;
    layoutTransitionDuration: number;
    layoutTransitionActive: boolean;

    constructor() {
        // --- State Properties ---
        this.isCutExecuted = false;
        this.uiMode = 'rotate';
        this.snappedPointInfo = null;
        this.currentLabelMap = null;
        this.userPresets = [];
        this.editingUserPresetId = null;
        this.userPresetStorage = this.createUserPresetStorage();
        this.currentMode = 'free';
        this.panelOpen = false;
        this.layoutPanelOffset = 0;
        this.layoutTargetPanelOffset = 0;
        this.layoutTransitionStart = 0;
        this.layoutTransitionFrom = 0;
        this.layoutTransitionTo = 0;
        this.layoutTransitionDuration = 240;
        this.layoutTransitionActive = false;
        this.debugFaceLogDone = false;
        this.debugNetLogDone = false;
        this.debugInitLogDone = false;
        this.debugEnabledLast = isDebugEnabled();
        this.learningLines = [];
        this.learningAnimationToken = null;
        this.learningPlane = null;
        this.learningHintLines = [];
        this.learningCutSegments = [];
        this.learningSteps = [];
        this.learningStepIndex = 0;
        this.learningStepRunning = false;

        // --- Core Three.js Components ---
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0xf8f8f8);

        const size = 8;
        this.renderer = new THREE.WebGLRenderer({ antialias: true });
        document.body.appendChild(this.renderer.domElement);

        this.cameraController = new CameraController(this.renderer.domElement);
        this.camera = this.cameraController.camera;
        this.controls = this.cameraController.controls;

        // --- Lights and Helpers ---
        this.scene.add(new THREE.AmbientLight(0xffffff, 0.7));
        this.mainLight = new THREE.DirectionalLight(0xffffff, 0.7);
        this.mainLight.position.set(6, 8, 6);
        this.mainLight.target.position.set(0, 0, 0);
        this.scene.add(this.mainLight);
        this.scene.add(this.mainLight.target);

        const highlightMaterial = new THREE.MeshBasicMaterial({ color: 0x808080, transparent: true, opacity: 0.7 });
        this.midPointHighlightMaterial = new THREE.MeshBasicMaterial({ color: 0x00ff00, transparent: true, opacity: 0.7 });
        this.highlightMarker = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 16), highlightMaterial);
        this.highlightMarker.visible = false;
        this.scene.add(this.highlightMarker);

        // --- Managers ---
        this.ui = new UIManager();
        this.cube = new Cube(this.scene, size);
        this.cube.setFaceOutlineVisible(true);
        this.resolver = new GeometryResolver({ size: this.cube.getSize(), indexMap: this.cube.getIndexMap() });
        this.cutter = new Cutter(this.scene);
        this.cutter.setDebug(this.debugEnabledLast);
        this.netManager = new NetManager();
        this.netManager.setResolver(this.resolver);
        this.netManager.enable2dView = false;
        this.selection = new SelectionManager(this.scene, this.cube, this.ui, this.resolver);
        this.presetManager = new PresetManager(this.selection, this.cube, this.cutter, this.resolver);
        this.objectModelManager = new ObjectModelManager({
            cube: this.cube,
            resolver: this.resolver,
            ui: this.ui,
            selection: this.selection
        });
        this.cutService = new CutService({
            cutter: this.cutter,
            objectModelManager: this.objectModelManager,
            selection: this.selection,
            resolver: this.resolver,
            ui: this.ui
        });
        this.solidGeometry = { resolver: this.resolver, objectModelManager: this.objectModelManager };
        this.net = new NetController({
            ...this.solidGeometry,
            cube: this.cube,
            cutter: this.cutter,
            ui: this.ui,
            camera: this.cameraController,
            netManager: this.netManager,
            clearSnap: () => this.clearSnap(),
            restoreCut: () => this.restoreCutVisibility(),
            onAlign: () => { this.debugNetLogDone = false; }
        });
        this.cube.setResolver(this.resolver); // NEW
        this.cutter.setEdgeHighlightColorResolver((edgeId: string) => this.objectModelManager.getEdgeHighlightColor(edgeId));
    }

    init() {
        globalThis.__engine = {
            getSelectedSnapIds: () => this.selection.getSelectedSnapIds(),
            projectSnapPointToClient: id => {
                const point = this.resolver.resolveSnapPoint(id);
                return point ? this.cameraController.projectToClient(point) : null;
            },
            getDisplayState: () => this.ui.getDisplayState(),
            setDisplayState: (display) => this.applyDisplayState(display),
            getPresets: () => this.presetManager.getPresets(),
            applyPreset: (name) => this.handlePresetChange(name),
            setMode: (mode) => this.handleModeChange(mode),
            flipCut: () => this.handleFlipCutClick(),
            toggleNet: () => this.net.toggle(),
            resetScene: () => this.handleResetClick(),
            applyLearningProblem: (problem) => this.previewLearningProblem(problem),
            previewLearningProblem: (problem) => this.previewLearningProblem(problem),
            startLearningSolution: (problem) => this.startLearningSolution(problem),
            advanceLearningStep: () => this.advanceLearningStep(),
            listUserPresets: () => this.userPresets.slice(),
            isUserPresetStorageEnabled: () => this.userPresetStorage.isEnabled(),
            saveUserPreset: (form) => this.handleSaveUserPreset(form),
            cancelUserPresetEdit: () => this.handleCancelUserPresetEdit(),
            applyUserPreset: (id) => this.handleUserPresetApply(id),
            editUserPreset: (id) => this.handleUserPresetEdit(id),
            deleteUserPreset: (id) => this.handleUserPresetDelete(id),
            configureVertexLabels: (labels: string[]) => this.configureVertexLabelsFromReact(labels),
            configureCube: (lx: number, ly: number, lz: number) => this.configureCubeFromDimensions(lx, ly, lz),
            getCubeSize: () => this.cube.getSize(),
            getVertexLabelMap: () => this.currentLabelMap, // Add this line
            setPanelOpen: (open: boolean) => this.handlePanelOpenChange(open),
            getUiMode: () => this.uiMode,
            setUiMode: (mode: 'rotate' | 'cut' | 'net') => this.setUiMode(mode),
            startNetSelection: () => this.net.startSelection(),
            startNetUnfold: () => this.net.requestUnfold(),
            startNetFold: () => this.net.requestFold(),
            getNetStateName: () => this.objectModelManager.getNetState().state,
            getNetVisible: () => this.objectModelManager.getNetVisible(),
            getNetStepInfo: () => this.net.getStepInfo(),
            setNetPlaybackMode: (mode) => this.net.setPlaybackMode(mode),
            stepNetForward: () => this.net.stepForward(),
            stepNetBackward: () => this.net.stepBackward()
        };
        initReactApp();

        this.objectModelManager.subscribe((event) => this.handleEngineEvent(event));
        this.objectModelManager.build();

        this.loadUserPresets();
        this.bindEventListeners();
        this.setInitialState();
        this.handleResize();
        this.animate();
    }

    handleEngineEvent(event: EngineEvent) {
        switch (event.type) {
            case "SSOT_UPDATED": {
                const model = this.objectModelManager.getModel();
                const display = this.objectModelManager.getDisplayState();
                
                this.cube.syncWithModel(model);
                
                this.objectModelManager.applyDisplayToView(display);
                this.objectModelManager.applyCutDisplayToView({ cutter: this.cutter });
                this.cutter.setTransparency(display.cubeTransparent);
                this.selection.toggleVertexLabels(display.showVertexLabels);
                
                // Sync global/React state
                break;
            }
            case "CUT_RESULT_UPDATED": {
                const model = this.objectModelManager.getModel();
                const display = this.objectModelManager.getDisplayState();
                this.cube.syncWithModel(model);
                this.objectModelManager.applyDisplayToView(display);
                this.objectModelManager.applyCutDisplayToView({ cutter: this.cutter });
                this.cutter.setTransparency(display.cubeTransparent);
                this.selection.toggleVertexLabels(display.showVertexLabels);
                this.cutter.refreshEdgeHighlightColors();
                this.cutter.updateCutPointMarkers(this.objectModelManager.resolveCutIntersectionPositions());
                const netSolid = this.objectModelManager.getNetDisplaySolid();
                if (netSolid) {
                    this.netManager.update(this.objectModelManager.getCutSegments(), netSolid, this.resolver);
                }
                this.selection.updateSplitLabels(this.objectModelManager.getCutIntersections());
                break;
            }
            case "NET_DERIVED_UPDATED": {
                this.net.applyModelState();
                break;
            }
            case "ERROR": {
                console.error("Engine Error:", event.message);
                this.ui.showMessage(event.message, "warning");
                break;
            }
        }
    }

    setInitialState() {
        const display = this.ui.getDisplayState();
        this.objectModelManager.setDisplay(display);
        this.objectModelManager.applyDisplayToView(display);
        this.objectModelManager.applyCutDisplayToView({ cutter: this.cutter });
        const modelDisplay = this.objectModelManager.getDisplayState();
        this.cutter.setTransparency(modelDisplay.cubeTransparent);
    }

    createUserPresetStorage() {
        const adapter = new IndexedDbStorageAdapter();
        if (!adapter.isEnabled()) return new NoopStorageAdapter();
        return adapter;
    }

    async loadUserPresets() {
        try {
            const items = await this.userPresetStorage.list();
            this.userPresets = items.sort((a, b) => {
                const ta = a.updatedAt ? Date.parse(a.updatedAt) : 0;
                const tb = b.updatedAt ? Date.parse(b.updatedAt) : 0;
                return tb - ta;
            });
            globalThis.__refreshUserPresets?.();
        } catch (e) {
            console.warn('Failed to load user presets.', e);
            this.userPresets = [];
            globalThis.__refreshUserPresets?.();
        }
    }
    
    bindEventListeners() {
        // Browser Events
        let gesture = emptyTap;
        // Observe fingers over UI without taking capture away from OrbitControls.
        const pointer = (type: Parameters<typeof trackTap>[1]) => (e: PointerEvent) => {
            const result = trackTap(gesture, type, e.pointerId, { x: e.clientX, y: e.clientY },
                e.target === this.renderer.domElement && e.button === 0 && e.isPrimary);
            gesture = result.state;
            if (type === 'move' && e.pointerType !== 'touch') this.handleMouseMove(e);
            if (result.tap) this.handleTap(e);
        };
        window.addEventListener('pointerdown', pointer('down'), true);
        window.addEventListener('pointermove', pointer('move'), true);
        window.addEventListener('pointerup', pointer('up'), true);
        window.addEventListener('pointercancel', pointer('cancel'), true);
        window.addEventListener('blur', () => { gesture = emptyTap; });
        window.addEventListener('resize', this.handleResize.bind(this));
    }

    // --- Core Logic Methods ---
    executeCut() {
        const success = this.cutService.executeCut();
        this.isCutExecuted = !!success;
        if (success && this.uiMode === 'cut') {
            this.setUiMode('rotate');
        }
    }

    finalizeResetScene() {
        this.cancelLearningAnimation();
        this.clearLearningLines();
        this.clearLearningPlane();
        this.clearLearningHints();
        this.net.reset();
        this.selection.reset();
        this.cutter.resetInversion();
        this.cutter.reset();
        this.objectModelManager.clearCutIntersections();
        this.objectModelManager.syncFromCube();
        this.restoreCutVisibility();
        const netSolid = this.objectModelManager.getNetDisplaySolid();
        if (netSolid) {
            this.netManager.update([], netSolid, this.resolver);
        }
        this.isCutExecuted = false;
        this.clearSnap();
        this.ui.setExplanation('');
        this.cameraController.moveHome();
    }

    resetScene() {
        this.net.whenFolded(() => this.finalizeResetScene());
    }

    clearSnap() {
        this.highlightMarker.visible = false;
        this.snappedPointInfo = null;
    }

    // Unfolding hides the cut, and the cutter keeps that state for later cuts.
    restoreCutVisibility() {
        this.cutter.setVisible(true);
        this.objectModelManager.applyCutDisplayToView({ cutter: this.cutter });
    }

    clearLearningLines() {
        this.learningLines.forEach(line => {
            this.scene.remove(line);
            line.geometry.dispose();
            if (line.material instanceof THREE.Material) {
                line.material.dispose();
            } else if (Array.isArray(line.material)) {
                line.material.forEach(mat => mat.dispose());
            }
        });
        this.learningLines = [];
    }

    cancelLearningAnimation() {
        if (this.learningAnimationToken) {
            this.learningAnimationToken.cancelled = true;
            this.learningAnimationToken = null;
        }
        this.learningStepRunning = false;
    }

    clearLearningPlane() {
        if (!this.learningPlane) return;
        this.scene.remove(this.learningPlane);
        this.learningPlane.geometry.dispose();
        if (this.learningPlane.material instanceof THREE.Material) {
            this.learningPlane.material.dispose();
        } else if (Array.isArray(this.learningPlane.material)) {
            this.learningPlane.material.forEach(mat => mat.dispose());
        }
        this.learningPlane = null;
    }

    clearLearningHints() {
        this.learningHintLines.forEach(line => {
            this.scene.remove(line);
            line.geometry.dispose();
            if (line.material instanceof THREE.Material) {
                line.material.dispose();
            } else if (Array.isArray(line.material)) {
                line.material.forEach(mat => mat.dispose());
            }
        });
        this.learningHintLines = [];
    }

    addLearningHintSegment(segment: { startId: string; endId: string; kind?: 'edge' | 'diagonal' }) {
        const start = this.resolver.resolveSnapPoint(segment.startId);
        const end = this.resolver.resolveSnapPoint(segment.endId);
        if (!start || !end) return;
        const geometry = new THREE.BufferGeometry().setFromPoints([start, end]);
        const color = segment.kind === 'edge' ? 0x1aa27a : 0x2f7fe5;
        const material = new THREE.LineBasicMaterial({ color });
        const line = new THREE.Line(geometry, material);
        line.userData = { type: 'learning-hint', kind: segment.kind || 'diagonal' };
        this.scene.add(line);
        this.learningHintLines.push(line);
    }

    addLearningMarker(snapId: string) {
        if (!snapId) return;
        if (this.selection.getSelectedSnapIds().includes(snapId)) return;
        this.selection.addPointFromSnapId(snapId);
    }

    formatSnapInstruction(snapId: string) {
        const parsed = parseSnapPointId(snapId);
        if (!parsed) return '図に印をつけよう。';
        if (parsed.type === 'vertex') {
            const label = this.objectModelManager.getVertexLabel(`V:${parsed.vertexIndex}`);
            return `頂点${label}に印をつけよう。`;
        }
        if (parsed.type === 'edge') {
            const [label1, label2] = parsed.edgeIndex.split('-')
                .map(index => this.objectModelManager.getVertexLabel(`V:${index}`));
            const ratio = parsed.ratio;
            if (ratio && ratio.numerator * 2 === ratio.denominator) {
                return `辺${label1}${label2}の中点に印をつけよう。`;
            }
            if (ratio) {
                const left = ratio.numerator;
                const right = ratio.denominator - ratio.numerator;
                return `辺${label1}${label2}を${left}:${right}に分ける点に印をつけよう。`;
            }
            return `辺${label1}${label2}上の点に印をつけよう。`;
        }
        return '図に印をつけよう。';
    }

    setLearningPlane(plane: LearningProblem['highlightPlane']) {
        this.clearLearningPlane();
        if (!plane) return;
        const { lx, ly, lz } = this.cube.edgeLengths;
        let geometry = null;
        if (plane === 'front' || plane === 'back') {
            geometry = new THREE.PlaneGeometry(lx, ly);
        } else if (plane === 'top' || plane === 'bottom') {
            geometry = new THREE.PlaneGeometry(lx, lz);
        } else {
            geometry = new THREE.PlaneGeometry(lz, ly);
        }
        const material = new THREE.MeshBasicMaterial({
            color: 0xffd966,
            transparent: true,
            opacity: 0.25,
            side: THREE.DoubleSide,
            depthWrite: false
        });
        const mesh = new THREE.Mesh(geometry, material);
        if (plane === 'front') {
            mesh.position.set(0, 0, lz / 2);
        } else if (plane === 'back') {
            mesh.position.set(0, 0, -lz / 2);
        } else if (plane === 'top') {
            mesh.rotation.x = Math.PI / 2;
            mesh.position.set(0, ly / 2, 0);
        } else if (plane === 'bottom') {
            mesh.rotation.x = Math.PI / 2;
            mesh.position.set(0, -ly / 2, 0);
        } else if (plane === 'right') {
            mesh.rotation.y = Math.PI / 2;
            mesh.position.set(lx / 2, 0, 0);
        } else if (plane === 'left') {
            mesh.rotation.y = Math.PI / 2;
            mesh.position.set(-lx / 2, 0, 0);
        }
        this.scene.add(mesh);
        this.learningPlane = mesh;
    }

    getUserPresetState(meta = {}) {
        return buildUserPresetState({
            cube: this.cube,
            selection: this.selection,
            cutter: this.cutter,
            ui: this.ui,
            labelMap: this.currentLabelMap,
            meta
        });
    }

    applyDisplayState(display: Partial<DisplayState> = {}) {
        const current = this.objectModelManager.getDisplayState();
        const next = { ...current, ...display };
        this.ui.applyDisplayState(next);
        this.objectModelManager.setDisplay(next);
        this.objectModelManager.applyDisplayToView(next);
        this.objectModelManager.applyCutDisplayToView({ cutter: this.cutter });
        
        if (this.objectModelManager.getNetState().state !== 'closed') {
            this.cube.setVisible(false);
            this.cutter.setVisible(false);
        }
    }

    /**
     * Recreates the solid once the net is closed, then calls onApplied.
     * An invalid size keeps the current scene and any change that is still waiting.
     * Omit labelMap to keep the vertex names in use when the solid is recreated.
     */
    applyCubeConfiguration(size: unknown, { labelMap, onApplied }: {
        labelMap?: Record<string, string> | null;
        onApplied?: () => void;
    } = {}) {
        if (!isValidCubeSize(size)) {
            this.ui.showMessage('辺の長さには0より大きい数を入力してください。', 'warning');
            return;
        }
        const { lx, ly, lz } = size;
        this.net.whenFolded(() => {
            const labels = labelMap === undefined ? this.currentLabelMap : labelMap;
            this.cameraController.fitDepth({ lx, ly, lz });
            // Reset first: it re-syncs the old model, which would overwrite the new cube size.
            this.finalizeResetScene();
            this.cube.createCube([lx, ly, lz]);
            this.resolver.setSize(this.cube.getSize());
            this.currentLabelMap = labels;
            this.cube.setVertexLabelMap(labels);
            this.resolver.setLabelMap(labels);
            this.objectModelManager.syncFromCube();
            this.handleResize();
            onApplied?.();
        });
    }

    applyUserPresetState(state: UserPresetState) {
        this.applyCubeConfiguration(state.cube?.size ?? this.cube.getSize(), {
            labelMap: state.cube?.labelMap || null,
            onApplied: () => {
                this.applyDisplayState(state.display || {});
                globalThis.__setDisplayState?.(this.ui.getDisplayState());

                const snapIds = state.cut && Array.isArray(state.cut.snapPoints) ? state.cut.snapPoints : [];
                const inverted = state.cut ? !!state.cut.inverted : false;
                const success = this.cutService.restorePresetCut({ snapIds, inverted });
                this.isCutExecuted = !!success;
                this.ui.showMessage('ユーザープリセットを適用しました。', 'success');
            }
        });
    }

    // --- Event Handlers ---
    touchHit(e: PointerEvent) {
        const targets: { object: THREE.Mesh; start: THREE.Vector3; end?: THREE.Vector3 }[] = [];
        for (const object of this.cube.vertexMeshes) {
            const start = this.resolver.resolveVertex(object.userData.vertexId);
            if (start) targets.push({ object, start });
        }
        for (const object of this.cube.edgeMeshes) {
            const edge = this.resolver.resolveEdge(object.userData.edgeId);
            if (edge) targets.push({ object, start: edge.start, end: edge.end });
        }
        const hit = pickTouch({ x: e.clientX, y: e.clientY }, targets.map(({ start, end }) => ({
            start: this.cameraController.projectToClient(start), end: end && this.cameraController.projectToClient(end)
        })));
        if (!hit) return null;
        const { object, start, end } = targets[hit.index];
        // Orthographic projection preserves the fraction along a segment.
        return { object, point: end ? start.clone().lerp(end, hit.ratio) : start };
    }

    handleTap(e: PointerEvent) {
        if (this.net.selector.isActive()) {
            this.net.openAtPointer(e);
            return;
        }
        if (this.uiMode !== 'cut' || this.isCutExecuted || this.currentMode !== 'free') return;
        if (e.pointerType === 'touch') {
            this.selection.clearPreview();
            this.highlightMarker.visible = false;
            document.body.style.cursor = 'auto';
            const hit = this.touchHit(e);
            this.snappedPointInfo = hit ? this.resolveHit(hit) : null;
        } else {
            this.handleMouseMove(e);
        }
        if (!this.snappedPointInfo) return;
        if (this.selection.isObjectSelected(this.snappedPointInfo.object)) return;

        if (this.selection.selected.length === 2) {
            const p0 = this.selection.getSelectedPoint(0);
            const p1 = this.selection.getSelectedPoint(1);
            const p2 = this.snappedPointInfo.point;
            if (p0 && p1 && p2) {
                const v1 = new THREE.Vector3().subVectors(p1, p0);
                const v2 = new THREE.Vector3().subVectors(p2, p0);
                if (v1.cross(v2).lengthSq() < 1e-6) {
                    this.ui.showMessage("3つの点が同一直線上になるため、選択できません。", "warning");
                    return;
                }
            }
        }
        if (this.selection.selected.length >= 3) return;

        this.selection.addPoint(this.snappedPointInfo);
        const display = this.objectModelManager.getDisplayState();
        this.selection.toggleVertexLabels(display.showVertexLabels);

        if (this.selection.selected.length === 3) this.executeCut();
    }

    handleMouseMove(e: MouseEvent) {
        if (this.net.selector.isActive()) {
            this.net.selector.handleMove(e);
            return;
        }
        this.selection.clearPreview();

        const cutMarkers = (this.cutter.vertexMarkers || [])
            .filter(m => m.visible && m.userData && m.userData.type === 'cutPoint');
        if (cutMarkers.length) {
            const cutHits = this.cameraController.intersect(e, cutMarkers);
            if (cutHits.length > 0) {
                const marker = cutHits[0].object;
                const edgeId = marker.userData ? marker.userData.edgeId : null;
                if (edgeId) {
                    this.selection.previewSplitAtCutPoint(edgeId, marker.position);
                }
                this.highlightMarker.visible = false;
                this.snappedPointInfo = null;
                document.body.style.cursor = 'pointer';
                return;
            }
        }

        if (this.isCutExecuted || this.currentMode !== 'free') {
            this.highlightMarker.visible = false;
            this.snappedPointInfo = null;
            document.body.style.cursor = 'auto';
            return;
        }

        const intersects = this.cameraController.intersect(e, [...this.cube.vertexMeshes, ...this.cube.edgeMeshes]);
        const hit = intersects[0];
        const snap = hit && !this.selection.isObjectSelected(hit.object) ? this.resolveHit(hit) : null;
        this.snappedPointInfo = snap;
        this.highlightMarker.visible = !!snap;
        document.body.style.cursor = snap ? 'pointer' : 'auto';
        if (!snap) return;
        if (this.highlightMarker.material instanceof THREE.MeshBasicMaterial) {
            this.highlightMarker.material.color.set(snap.isMidpoint ? 0x00ff00 : 0x808080);
        }
        if (snap.object.userData.type === 'edge') {
            this.selection.previewSplit(snap.object.userData.edgeId, snap.point);
        }
        this.highlightMarker.position.copy(snap.point);
    }

    resolveHit({ object, point }: { object: THREE.Object3D; point: THREE.Vector3 }) {
        const { type, vertexId, edgeId } = object.userData;
        if (type === 'vertex') {
            if (typeof vertexId !== 'string') return null;
            const position = this.resolver.resolveVertex(vertexId);
            return position ? { object, point: position, snapId: vertexId, isMidpoint: false } : null;
        }
        if (typeof edgeId !== 'string' || !edgeId) return null;
        const edge = this.resolver.resolveEdge(edgeId);
        if (!edge) return null;
        const direction = edge.end.clone().sub(edge.start);
        const length = direction.length();
        const projected = point.clone().sub(edge.start).dot(direction.normalize());
        // The ID and the position come from one ratio, so they cannot describe different points.
        const { numerator, denominator } = snapToEdge(length, projected);
        const snapId = canonicalizeSnapPointId(`${edgeId}@${numerator}/${denominator}`);
        if (!snapId) return null;
        if (snapId.startsWith('V:')) {
            const vertex = this.cube.getVertexObjectById(snapId);
            const position = this.resolver.resolveVertex(snapId);
            return vertex && position ? { object: vertex, point: position, snapId, isMidpoint: false } : null;
        }
        return {
            object, snapId, point: edge.start.clone().lerp(edge.end, numerator / denominator),
            isMidpoint: numerator * 2 === denominator
        };
    }

    handleResize() {
        this.updateLayout(this.layoutPanelOffset);
    }

    updateLayout(panelOffsetOverride?: number) {
        const sidebarWidth = 64;
        const panelWidth = 320;
        const panelOffset = panelOffsetOverride ?? (this.panelOpen ? panelWidth : 0);
        const availableWidth = Math.max(200, window.innerWidth - sidebarWidth - panelOffset);
        const messageHeight = Math.round(window.innerHeight * 0.4);
        const modeBarHeight = 52;
        const navbar = document.querySelector('.navbar') as HTMLElement | null;
        const navbarHeight = Math.round(navbar?.getBoundingClientRect().height ?? 0);
        const messageAreaHeight = Math.max(0, messageHeight - navbarHeight);
        const availableHeight = Math.max(200, window.innerHeight - messageHeight - modeBarHeight);
        const rootStyle = document.documentElement.style;
        rootStyle.setProperty('--sidebar-width', `${sidebarWidth}px`);
        rootStyle.setProperty('--panel-offset', `${panelOffset}px`);
        rootStyle.setProperty('--navbar-height', `${navbarHeight}px`);
        rootStyle.setProperty('--message-area-height', `${messageAreaHeight}px`);
        rootStyle.setProperty('--message-area-top', `${navbarHeight}px`);
        rootStyle.setProperty('--message-area-left', `${sidebarWidth + panelOffset}px`);
        rootStyle.setProperty('--message-area-width', `${availableWidth}px`);
        rootStyle.setProperty('--mode-bar-height', `${modeBarHeight}px`);
        this.cube.resize(this.camera, availableWidth, availableHeight);
        this.resolver.setSize(this.cube.getSize());
        this.renderer.setSize(availableWidth, availableHeight);
        const canvas = this.renderer.domElement;
        canvas.style.position = 'fixed';
        canvas.style.top = `${messageHeight + modeBarHeight}px`;
        canvas.style.left = `${sidebarWidth + panelOffset}px`;
    }

    handlePanelOpenChange(open: boolean) {
        this.panelOpen = !!open;
        this.layoutTransitionFrom = this.layoutPanelOffset;
        this.layoutTransitionTo = this.panelOpen ? 320 : 0;
        this.layoutTransitionStart = performance.now();
        this.layoutTransitionActive = true;
    }

    setUiMode(mode: 'rotate' | 'cut' | 'net') {
        this.uiMode = mode;
        globalThis.__setUiMode?.(mode);
        globalThis.__setSidePanelUiMode?.(mode);
        if (mode === 'net') {
            this.net.setPlaybackMode('auto');
            this.ui.showMessage("基準面を選ぶボタンを押して、図形を展開する基準面を選択してね", "info");
        } else if (this.net.selector.isActive()) {
            this.net.selector.cancel();
        }
        this.cameraController.setRotateEnabled(mode !== 'cut');
    }

    handleModeChange(mode: string) {
        this.currentMode = mode;
        globalThis.__setReactMode?.(mode);
        if (mode === 'preset' || mode === 'learning') {
            this.resetScene();
        }
    }

    handlePresetChange(name: string) {
        this.net.whenFolded(() => {
            this.finalizeResetScene();
            this.presetManager.applyPreset(name);
            this.executeCut();
            const normal = this.cutter.getCutFaceNormal();
            if (normal) this.cameraController.focusOnFace(normal, this.cube.size);
            const display = this.objectModelManager.getDisplayState();
            this.objectModelManager.applyCutDisplayToView({ cutter: this.cutter });
            this.cutter.setTransparency(display.cubeTransparent);
            this.selection.toggleVertexLabels(display.showVertexLabels);
        });
    }

    previewLearningProblem(problem: LearningProblem | SnapPointID[]) {
        const snapIds = Array.isArray(problem)
            ? problem
            : (problem && Array.isArray(problem.snapIds) ? problem.snapIds : []);
        if (!Array.isArray(snapIds) || snapIds.length < 3) return;
        this.resetScene();
    }

    startLearningSolution(problem: LearningProblem | SnapPointID[]) {
        const snapIds = Array.isArray(problem)
            ? problem
            : (problem && Array.isArray(problem.snapIds) ? problem.snapIds : []);
        if (!Array.isArray(snapIds) || snapIds.length < 3) return { totalSteps: 0 };
        this.cancelLearningAnimation();
        this.resetScene();
        const highlightPlane = problem && !Array.isArray(problem) ? (problem as LearningProblem).highlightPlane : null;
        if (highlightPlane) {
            this.setLearningPlane(highlightPlane);
        }
        const solid = this.objectModelManager.getOriginalSolid();
        const topologyIndex = this.objectModelManager.getModel()?.derived.topologyIndex || null;
        this.cutter.setTopologyIndex(topologyIndex);
        const success = solid
            ? this.cutter.cut(solid, snapIds, this.resolver, {
                previewOnly: true,
                suppressOutline: true,
                suppressMarkers: true
            })
            : false;
        if (!success) {
            this.ui.showMessage('解答解説の準備に失敗しました。', 'warning');
            return { totalSteps: 0 };
        }
        const segments = this.cutter.getCutSegments();
        if (!segments.length) {
            this.ui.showMessage('切断線を生成できませんでした。', 'warning');
            return { totalSteps: 0 };
        }
        this.learningCutSegments = segments.map(segment => ({
            startId: segment.startId,
            endId: segment.endId
        }));

        const baseIntro = [{
            instruction: '基本方針はこうだよね。面の上で線を引いて考えるのがコツだよ。',
            reason: '空間で考えると難しいから、まず1つの面で考えるんだ。',
            action: { type: 'message' as const }
        }];

        let steps: Array<{
            instruction: string;
            reason?: string;
            action?: {
                type: 'mark' | 'hintSegment' | 'drawSegment' | 'cut' | 'message';
                snapId?: string;
                startId?: string;
                endId?: string;
                kind?: 'edge' | 'diagonal';
                index?: number;
            };
        }> = [];

        if (!Array.isArray(problem) && Array.isArray((problem as LearningProblem)?.learningSteps)) {
            steps = [...((problem as LearningProblem).learningSteps!)];
        } else {
            const givenSnapIds = !Array.isArray(problem) && Array.isArray((problem as LearningProblem)?.givenSnapIds)
                ? (problem as LearningProblem).givenSnapIds!
                : snapIds;
            const markSteps = givenSnapIds.map(snapId => ({
                instruction: `まずは問題文から分かる条件を図に書き込もう。${this.formatSnapInstruction(snapId)}`,
                reason: '問題文に書いてある条件は、最初に必ず書き込むよ。',
                action: { type: 'mark' as const, snapId }
            }));
            const hintSteps = !Array.isArray(problem) && Array.isArray((problem as LearningProblem)?.highlightSegments)
                ? (problem as LearningProblem).highlightSegments!.map(segment => ({
                    instruction: segment.kind === 'diagonal'
                        ? '対角線を引こう。'
                        : '辺をなぞって確かめよう。',
                    reason: '問題文にある線は切断面に必ず含まれるよ。',
                    action: {
                        type: 'hintSegment' as const,
                        startId: segment.startId,
                        endId: segment.endId,
                        kind: segment.kind
                    }
                }))
                : [];
            steps = [...baseIntro, ...markSteps, ...hintSteps];
        }

        const segmentInstructions = !Array.isArray(problem) && Array.isArray((problem as LearningProblem)?.segmentInstructions)
            ? (problem as LearningProblem).segmentInstructions!
            : [
                '同じ面にある点をまっすぐ結んでみよう。',
                'となりの面でも線をつないでいこう。',
                '次の面でも同じように線を引こう。',
                '線が別の面へ移動したら、その面でも結ぼう。',
                '最後の面まで線をつなげよう。',
                'もう一度、同じ面の点を結んでいこう。'
            ];
        const segmentReasons = !Array.isArray(problem) && Array.isArray((problem as LearningProblem)?.segmentReasons)
            ? (problem as LearningProblem).segmentReasons!
            : [
                '同じ面にある点は直線で結んでいいんだ。',
                '切断線は面と面の境目を通って移動するよ。',
                '面が変わっても線の向きはつながっているよ。',
                '同じルールで次の面に線を引けばOKだよ。',
                '線をつないでいくと形が閉じるよ。',
                '最後まで線をつないで切断面を完成させよう。'
            ];
        const drawSteps = this.learningCutSegments.map((_, index) => ({
            instruction: segmentInstructions[Math.min(index, segmentInstructions.length - 1)] || '同じ面の点を結んでいこう。',
            reason: segmentReasons[Math.min(index, segmentReasons.length - 1)] || '同じ面にある点は直線で結んでいいんだ。',
            action: { type: 'drawSegment' as const, index }
        }));

        steps = [...steps, ...drawSteps, { instruction: '最後に切断を実行するよ。', action: { type: 'cut' as const } }];
        this.learningSteps = steps;
        this.learningStepIndex = 0;
        this.learningStepRunning = false;
        return { totalSteps: steps.length };
    }

    async advanceLearningStep() {
        if (this.learningStepRunning) return { done: false };
        const step = this.learningSteps[this.learningStepIndex];
        if (!step) return { done: true };
        this.learningStepRunning = true;
        this.ui.setExplanation(step.instruction);
        const action = step.action;
        if (!action || action.type === 'message') {
            // 説明のみ
        } else if (action.type === 'mark' && action.snapId) {
            this.addLearningMarker(action.snapId);
        } else if (action.type === 'hintSegment' && action.startId && action.endId) {
            this.addLearningHintSegment({
                startId: action.startId,
                endId: action.endId,
                kind: action.kind
            });
        } else if (action.type === 'drawSegment') {
            const token = { cancelled: false };
            this.learningAnimationToken = token;
            const segment = typeof action.index === 'number' ? this.learningCutSegments[action.index] : null;
            if (segment) {
                await this.animateLearningSegment(segment, token);
            }
            if (token.cancelled) {
                this.learningStepRunning = false;
                return { done: false, instruction: step.instruction, reason: step.reason };
            }
        } else if (action.type === 'cut') {
            this.clearLearningLines();
            this.clearLearningPlane();
            this.clearLearningHints();
            this.executeCut();
        }
        this.learningStepIndex += 1;
        this.learningStepRunning = false;
        const done = this.learningStepIndex >= this.learningSteps.length;
        return {
            done,
            stepIndex: this.learningStepIndex,
            totalSteps: this.learningSteps.length,
            instruction: step.instruction,
            reason: step.reason
        };
    }

    animateLearningSegment(segment: { startId: string; endId: string }, token: { cancelled: boolean }) {
        return new Promise((resolve) => {
            const start = this.resolver.resolveSnapPoint(segment.startId);
            const end = this.resolver.resolveSnapPoint(segment.endId);
            if (!start || !end) {
                resolve(null);
                return;
            }
            const positions = new Float32Array([
                start.x, start.y, start.z,
                start.x, start.y, start.z
            ]);
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
            const material = new THREE.LineBasicMaterial({ color: 0xff0000 });
            const line = new THREE.Line(geometry, material);
            this.scene.add(line);
            this.learningLines.push(line);

            const duration = 5000;
            const startTime = performance.now();
            const step = (now: number) => {
                if (token.cancelled) {
                    resolve(null);
                    return;
                }
                const t = Math.min((now - startTime) / duration, 1);
                const current = new THREE.Vector3().lerpVectors(start, end, t);
                positions[3] = current.x;
                positions[4] = current.y;
                positions[5] = current.z;
                geometry.attributes.position.needsUpdate = true;
                if (t < 1) {
                    requestAnimationFrame(step);
                } else {
                    resolve(null);
                }
            };
            requestAnimationFrame(step);
        });
    }

    handleResetClick() {
        this.resetScene();
        this.handleModeChange('free');
    }

    configureCubeFromDimensions(lx: number, ly: number, lz: number) {
        this.applyCubeConfiguration({ lx, ly, lz });
    }

    configureVertexLabelsFromReact(labels: string[]) {
        if (labels.length !== 8) {
            this.ui.showMessage("頂点ラベルは8個必要です。", "warning");
            return;
        }
        const unique = new Set(labels);
        if (unique.size !== labels.length) {
            this.ui.showMessage("頂点ラベルは重複できません。", "warning");
            return;
        }
        const labelMap: Record<string, string> = {};
        labels.forEach((label, index) => {
            labelMap[`V:${index}`] = label;
        });
        this.currentLabelMap = labelMap;
        this.cube.setVertexLabelMap(labelMap);
        this.resolver.setLabelMap(labelMap);
        this.objectModelManager.refreshVertexLabels();
        this.cutService.refreshExplanation();
    }

    handleCancelUserPresetEdit() {
        this.editingUserPresetId = null;
    }

    async handleSaveUserPreset(form: UserPresetForm) {
        if (!this.userPresetStorage.isEnabled()) {
            this.ui.showMessage('保存機能は利用できません。', 'warning');
            return;
        }
        if (!form.name) {
            this.ui.showMessage('プリセット名を入力してください。', 'warning');
            return;
        }
        const now = () => new Date().toISOString();
        const existing = this.userPresets.find(p => p.id === this.editingUserPresetId);
        const meta = {
            id: existing ? existing.id : undefined,
            createdAt: existing ? existing.createdAt : undefined,
            updatedAt: now(),
            name: form.name,
            category: form.category || undefined,
            description: form.description || undefined
        };
        const state = this.getUserPresetState(meta);
        if (!state) return;
        await this.userPresetStorage.save(state);
        await this.loadUserPresets();
        this.editingUserPresetId = null;
        this.ui.showMessage(existing ? 'ユーザープリセットを更新しました。' : 'ユーザープリセットを保存しました。', 'success');
    }

    handleUserPresetApply(id: string) {
        const state = this.userPresets.find(p => p.id === id);
        if (!state) return;
        this.applyUserPresetState(state);
    }

    handleUserPresetEdit(id: string) {
        const state = this.userPresets.find(p => p.id === id);
        if (!state) return;
        this.editingUserPresetId = state.id;
    }

    async handleUserPresetDelete(id: string) {
        const target = this.userPresets.find(p => p.id === id);
        if (!target) return;
        const ok = confirm(`「${target.name}」を削除しますか？`);
        if (!ok) return;
        await this.userPresetStorage.remove(id);
        await this.loadUserPresets();
        if (this.editingUserPresetId === id) {
            this.editingUserPresetId = null;
        }
        this.ui.showMessage('ユーザープリセットを削除しました。', 'success');
    }

    handleFlipCutClick() {
        const snapIds = this.cutter.getLastSnapIds();
        if (!snapIds || snapIds.length < 3) return;
        this.cutter.setCutInverted(!this.cutter.isCutInverted(), false);
        this.cutService.executeCut({ snapIds });
    }

    // --- Animation Loop ---
    animate() {
        requestAnimationFrame(this.animate.bind(this));
        this.mainLight.position.copy(this.camera.position);
        this.mainLight.target.position.copy(this.controls.target);
        this.mainLight.target.updateMatrixWorld();
        const debugEnabled = isDebugEnabled();
        if (debugEnabled !== this.debugEnabledLast) {
            this.debugEnabledLast = debugEnabled;
            this.cutter.setDebug(debugEnabled);
            if (debugEnabled) {
                this.debugInitLogDone = false;
                this.debugFaceLogDone = false;
                this.debugNetLogDone = false;
            }
        }
        if (debugEnabled && !this.debugInitLogDone) {
            console.info('[init]', JSON.stringify({
                camera: this.camera.position.toArray(),
                target: this.controls.target.toArray(),
                up: this.camera.up.toArray(),
                light: this.mainLight.position.toArray()
            }));
            this.debugInitLogDone = true;
        }
        if (debugEnabled && !this.debugFaceLogDone) {
            const model = this.objectModelManager.getModel();
            if (model) {
                const faceIds = ['F:2-3-7-6', 'F:0-3-7-4', 'F:0-1-2-3'];
                faceIds.forEach((faceId) => {
                    const normal = getOutwardFaceNormal(this.solidGeometry, faceId);
                    const center = this.resolver.resolveFaceCenter(faceId);
                    if (!normal || !center) return;
                    const toLight = this.mainLight.position.clone().sub(center).normalize();
                    const dot = normal.dot(toLight);
                    console.info('[debug] face', JSON.stringify({
                        faceId,
                        normal: normal.toArray(),
                        center: center.toArray(),
                        dotLight: Number(dot.toFixed(3))
                    }));
                });
                this.debugFaceLogDone = true;
            }
        }
        if (this.cube.faceOutlineVisible) {
            const cameraDir = this.camera.position.clone().sub(this.controls.target).normalize();
            this.cube.faceOutlines.forEach((outline, faceId) => {
                const normal = getOutwardFaceNormal(this.solidGeometry, faceId);
                if (!normal) return;
                const isFront = normal.dot(cameraDir) > 0;
                outline.visible = this.cube.faceOutlineVisible && isFront;
                const hidden = this.cube.faceHiddenOutlines.get(faceId);
                if (hidden) {
                    hidden.visible = this.cube.faceOutlineVisible && !isFront;
                }
            });
        }
        const netRootFaceId = this.net.selector.getRootFaceId();
        if (debugEnabled && !this.debugNetLogDone && netRootFaceId) {
            const mesh = this.cube.faceMeshes.get(netRootFaceId);
            if (mesh) {
                console.info('[debug] netRoot', JSON.stringify({
                    faceId: netRootFaceId,
                    position: mesh.position.toArray(),
                    quaternion: [mesh.quaternion.x, mesh.quaternion.y, mesh.quaternion.z, mesh.quaternion.w]
                }));
                this.debugNetLogDone = true;
            }
        }
        if (this.layoutTransitionActive) {
            const elapsed = performance.now() - this.layoutTransitionStart;
            const t = Math.min(1, elapsed / this.layoutTransitionDuration);
            const eased = t < 0.5
                ? 2 * t * t
                : 1 - Math.pow(-2 * t + 2, 2) / 2;
            this.layoutPanelOffset = this.layoutTransitionFrom + (this.layoutTransitionTo - this.layoutTransitionFrom) * eased;
            this.updateLayout(this.layoutPanelOffset);
            if (t >= 1) {
                this.layoutPanelOffset = this.layoutTransitionTo;
                this.layoutTransitionActive = false;
                this.updateLayout(this.layoutPanelOffset);
            }
        }
        
        this.net.update();
        this.cameraController.update();
        this.renderer.render(this.scene, this.camera);
    }
}

// --- Application Start ---
const app = new App();
app.init();
