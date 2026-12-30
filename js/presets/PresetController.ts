import type { Cube } from '../Cube.js';
import type { Cutter } from '../Cutter.js';
import type { SelectionManager } from '../SelectionManager.js';
import type { UIManager } from '../UIManager.js';
import type { CameraController } from '../camera/CameraController.js';
import type { ObjectModelManager } from '../model/objectModelManager.js';
import type { NetController } from '../net/NetController.js';
import { IndexedDbStorageAdapter, NoopStorageAdapter } from '../storage/storageAdapter.js';
import type { CubeSize, DisplayState, SnapPointID, UserPresetForm, UserPresetState } from '../types.js';
import type { PresetManager } from './PresetManager.js';
import { buildUserPresetState } from './userPresetState.js';

type LabelMap = Record<string, string> | null;

type PresetControllerDeps = {
    presetManager: PresetManager;
    cube: Cube;
    cutter: Cutter;
    selection: SelectionManager;
    objectModelManager: ObjectModelManager;
    ui: UIManager;
    camera: CameraController;
    net: NetController;
    scene: {
        getLabelMap: () => LabelMap;
        finalizeReset: () => void;
        executeCut: () => void;
        restoreCut: (cut: { snapIds: SnapPointID[]; inverted: boolean }) => void;
        applyDisplayState: (display: Partial<DisplayState>) => void;
        configureCube: (size: CubeSize, options: { labelMap: LabelMap; onApplied: () => void }) => void;
    };
};

function createStorage() {
    const adapter = new IndexedDbStorageAdapter();
    return adapter.isEnabled() ? adapter : new NoopStorageAdapter();
}

const toTime = ({ updatedAt }: UserPresetState) => updatedAt ? Date.parse(updatedAt) : 0;

/** Applies the built-in presets, and keeps the presets the user saved. */
export class PresetController {
    private readonly storage = createStorage();
    private userPresets: UserPresetState[] = [];
    private editingId: string | null = null;

    constructor(private readonly deps: PresetControllerDeps) {}

    apply(name: string) {
        const { net, scene, presetManager, cube, cutter, camera, objectModelManager, selection } = this.deps;
        net.whenFolded(() => {
            scene.finalizeReset();
            presetManager.applyPreset(name);
            scene.executeCut();
            const normal = cutter.getCutFaceNormal();
            if (normal) camera.focusOnFace(normal, cube.size);
            const display = objectModelManager.getDisplayState();
            objectModelManager.applyCutDisplayToView({ cutter });
            cutter.setTransparency(display.cubeTransparent);
            selection.toggleVertexLabels(display.showVertexLabels);
        });
    }

    isStorageEnabled() {
        return this.storage.isEnabled();
    }

    listUserPresets() {
        return this.userPresets.slice();
    }

    async load() {
        try {
            const items = await this.storage.list();
            this.userPresets = items.sort((a, b) => toTime(b) - toTime(a));
        } catch (e) {
            console.warn('Failed to load user presets.', e);
            this.userPresets = [];
        }
        globalThis.__refreshUserPresets?.();
    }

    async save(form: UserPresetForm) {
        const { cube, selection, cutter, ui, scene } = this.deps;
        if (!this.storage.isEnabled()) {
            ui.showMessage('保存機能は利用できません。', 'warning');
            return;
        }
        if (!form.name) {
            ui.showMessage('プリセット名を入力してください。', 'warning');
            return;
        }
        const existing = this.editingId === null ? undefined : this.find(this.editingId);
        const state = buildUserPresetState({
            cube,
            selection,
            cutter,
            ui,
            labelMap: scene.getLabelMap(),
            meta: {
                id: existing?.id,
                createdAt: existing?.createdAt,
                updatedAt: new Date().toISOString(),
                name: form.name,
                category: form.category || undefined,
                description: form.description || undefined
            }
        });
        if (!state) return;
        await this.storage.save(state);
        await this.load();
        this.editingId = null;
        ui.showMessage(existing ? 'ユーザープリセットを更新しました。' : 'ユーザープリセットを保存しました。', 'success');
    }

    startEdit(id: string) {
        if (this.find(id)) this.editingId = id;
    }

    cancelEdit() {
        this.editingId = null;
    }

    applyUserPreset(id: string) {
        const { cube, ui, scene } = this.deps;
        const state = this.find(id);
        if (!state) return;
        scene.configureCube(state.cube?.size ?? cube.getSize(), {
            labelMap: state.cube?.labelMap || null,
            onApplied: () => {
                scene.applyDisplayState(state.display || {});
                globalThis.__setDisplayState?.(ui.getDisplayState());
                scene.restoreCut({ snapIds: state.cut?.snapPoints ?? [], inverted: !!state.cut?.inverted });
                ui.showMessage('ユーザープリセットを適用しました。', 'success');
            }
        });
    }

    async remove(id: string) {
        const target = this.find(id);
        if (!target) return;
        if (!confirm(`「${target.name}」を削除しますか？`)) return;
        await this.storage.remove(id);
        await this.load();
        if (this.editingId === id) this.editingId = null;
        this.deps.ui.showMessage('ユーザープリセットを削除しました。', 'success');
    }

    private find(id: string) {
        return this.userPresets.find(preset => preset.id === id);
    }
}
