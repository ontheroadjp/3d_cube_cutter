import * as THREE from 'three';
import { Cube } from './js/Cube.js';
import { Cutter } from './js/Cutter.js';
import { SelectionManager } from './js/SelectionManager.js';
import { UIManager } from './js/UIManager.js';
import { DebugLogger } from './js/app/DebugLogger.js';
import { SceneController } from './js/app/SceneController.js';
import { ViewportLayout } from './js/app/ViewportLayout.js';
import { CameraController } from './js/camera/CameraController.js';
import { CutService } from './js/cutter/CutService.js';
import { getDefaultProblems } from './js/education/problemBank.js';
import type { EngineApi } from './js/engineApi.js';
import { GeometryResolver } from './js/geometry/GeometryResolver.js';
import { PointerInput } from './js/interaction/PointerInput.js';
import { LearningController } from './js/learning/LearningController.js';
import { ObjectModelManager } from './js/model/objectModelManager.js';
import { NetController } from './js/net/NetController.js';
import { NetManager } from './js/net/NetManager.js';
import { PresetController } from './js/presets/PresetController.js';
import { PresetManager } from './js/presets/PresetManager.js';
import { initReactApp } from './js/ui/reactApp.js';

const INITIAL_CUBE_SIZE = 8;

/** Creates the modules, connects them, and runs the render loop. */
class App {
    private readonly threeScene = new THREE.Scene();
    private readonly renderer = new THREE.WebGLRenderer({ antialias: true });
    private readonly ui = new UIManager();
    private readonly camera: CameraController;
    private readonly cube: Cube;
    private readonly resolver: GeometryResolver;
    private readonly selection: SelectionManager;
    private readonly presetManager: PresetManager;
    private readonly objectModelManager: ObjectModelManager;
    private readonly net: NetController;
    private readonly scene: SceneController;
    private readonly layout: ViewportLayout;
    private readonly learning: LearningController;
    private readonly pointer: PointerInput;
    private readonly presets: PresetController;
    private readonly debug: DebugLogger;

    constructor() {
        const { threeScene, renderer, ui } = this;
        const canvas = renderer.domElement;
        document.body.appendChild(canvas);

        const camera = new CameraController(canvas);
        const cube = new Cube(threeScene, INITIAL_CUBE_SIZE);
        cube.setFaceOutlineVisible(true);
        const resolver = new GeometryResolver({ size: cube.getSize(), indexMap: cube.getIndexMap() });
        const cutter = new Cutter(threeScene);
        const netManager = new NetManager();
        netManager.setResolver(resolver);
        netManager.enable2dView = false;
        const selection = new SelectionManager(threeScene, cube, ui, resolver);
        const objectModelManager = new ObjectModelManager({ cube, resolver, ui, selection });
        const cutService = new CutService({ cutter, objectModelManager, selection, resolver, ui });
        cube.setResolver(resolver);
        cutter.setEdgeHighlightColorResolver((edgeId: string) => objectModelManager.getEdgeHighlightColor(edgeId));

        this.camera = camera;
        this.cube = cube;
        this.resolver = resolver;
        this.selection = selection;
        this.objectModelManager = objectModelManager;
        this.presetManager = new PresetManager(selection, cube, cutter, resolver);

        // Modules that call each other are connected through callbacks, which run only after all exist.
        const shared = { scene: threeScene, cube, cutter, resolver, selection, objectModelManager, ui, camera };
        this.layout = new ViewportLayout({ renderer, camera: camera.camera, cube, resolver });
        this.net = new NetController({
            ...shared,
            netManager,
            clearSnap: () => this.pointer.clearSnap(),
            restoreCut: () => this.scene.showCut(),
            onAlign: () => this.debug.requestNetRootLog()
        });
        this.scene = new SceneController({
            ...shared,
            cutService,
            netManager,
            net: this.net,
            clearLearning: () => this.learning.clear(),
            isLearningFinished: () => this.learning.getState().status === 'finished',
            clearSnap: () => this.pointer.clearSnap(),
            applyLayout: () => this.layout.apply()
        });
        this.learning = new LearningController({
            ...shared,
            // The problem texts describe a cube whose vertices are named A to H.
            prepareCube: onReady => this.scene.configureCube(
                { lx: INITIAL_CUBE_SIZE, ly: INITIAL_CUBE_SIZE, lz: INITIAL_CUBE_SIZE },
                { labelMap: null, onApplied: onReady }
            ),
            executeCut: () => this.scene.executeCut()
        });
        this.pointer = new PointerInput({
            ...shared,
            canvas,
            net: this.net,
            canSnap: () => this.scene.canSnap(),
            isCutMode: () => this.scene.getUiMode() === 'cut',
            executeCut: () => this.scene.executeCut()
        });
        this.presets = new PresetController({
            ...shared,
            presetManager: this.presetManager,
            net: this.net,
            scene: this.scene
        });
        this.debug = new DebugLogger({ ...shared, net: this.net, light: this.scene.light });
    }

    init() {
        globalThis.__engine = this.createApi();
        initReactApp();
        this.scene.build();
        this.presets.load();
        this.pointer.listen();
        window.addEventListener('resize', () => this.layout.apply());
        this.scene.showInitialDisplay();
        this.layout.apply();
        this.animate();
    }

    private createApi(): EngineApi {
        const { scene, net, learning, presets, layout } = this;
        return {
            getSelectedSnapIds: () => this.selection.getSelectedSnapIds(),
            projectSnapPointToClient: (id) => {
                const point = this.resolver.resolveSnapPoint(id);
                return point ? this.camera.projectToClient(point) : null;
            },
            getDisplayState: () => this.ui.getDisplayState(),
            setDisplayState: display => scene.applyDisplayState(display),
            getPresets: () => this.presetManager.getPresets(),
            applyPreset: name => presets.apply(name),
            setMode: mode => scene.setMode(mode),
            flipCut: () => scene.flipCut(),
            toggleNet: () => net.toggle(),
            resetScene: () => scene.resetToFreeMode(),
            getLearningProblems: () => getDefaultProblems(),
            getLearningState: () => learning.getState(),
            startLearningSolution: problem => learning.start(problem),
            advanceLearningStep: () => { learning.advance(); },
            finishLearning: () => learning.finish(),
            stopLearning: () => {
                // The reset may wait for the net to close, but the list should appear at once.
                learning.clear();
                scene.reset();
            },
            listUserPresets: () => presets.listUserPresets(),
            isUserPresetStorageEnabled: () => presets.isStorageEnabled(),
            saveUserPreset: form => presets.save(form),
            cancelUserPresetEdit: () => presets.cancelEdit(),
            applyUserPreset: id => presets.applyUserPreset(id),
            editUserPreset: id => presets.startEdit(id),
            deleteUserPreset: id => presets.remove(id),
            configureVertexLabels: labels => scene.configureVertexLabels(labels),
            getVertexLabelMap: () => scene.getLabelMap(),
            configureCube: (lx, ly, lz) => scene.configureCube({ lx, ly, lz }),
            getCubeSize: () => this.cube.getSize(),
            setPanelOpen: open => layout.setPanelOpen(open),
            getUiMode: () => scene.getUiMode(),
            setUiMode: mode => scene.setUiMode(mode),
            startNetSelection: () => net.startSelection(),
            startNetUnfold: () => net.requestUnfold(),
            startNetFold: () => net.requestFold(),
            getNetStateName: () => this.objectModelManager.getNetState().state,
            getNetVisible: () => this.objectModelManager.getNetVisible(),
            getNetStepInfo: () => net.getStepInfo(),
            setNetPlaybackMode: mode => net.setPlaybackMode(mode),
            stepNetForward: () => net.stepForward(),
            stepNetBackward: () => net.stepBackward()
        };
    }

    private readonly animate = () => {
        requestAnimationFrame(this.animate);
        this.scene.update();
        this.debug.update();
        this.layout.update();
        this.net.update();
        this.camera.update();
        this.renderer.render(this.threeScene, this.camera.camera);
    };
}

new App().init();
