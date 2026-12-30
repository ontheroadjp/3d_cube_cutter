import * as THREE from 'three';
import type { Cube } from '../Cube.js';
import type { Cutter } from '../Cutter.js';
import type { SelectionManager } from '../SelectionManager.js';
import type { UIManager } from '../UIManager.js';
import type { LearningStepResult } from '../engineApi.js';
import type { GeometryResolver } from '../geometry/GeometryResolver.js';
import { parseSnapPointId } from '../geometry/snapPointId.js';
import type { ObjectModelManager } from '../model/objectModelManager.js';
import type { LearningProblem, LearningStep, SnapPointID } from '../types.js';

const DRAW_DURATION_MS = 5000;
const DRAW_COLOR = 0xff0000;
const EDGE_HINT_COLOR = 0x1aa27a;
const DIAGONAL_HINT_COLOR = 0x2f7fe5;

const INTRO_STEP: LearningStep = {
    instruction: '基本方針はこうだよね。面の上で線を引いて考えるのがコツだよ。',
    reason: '空間で考えると難しいから、まず1つの面で考えるんだ。',
    action: { type: 'message' }
};

const SEGMENT_INSTRUCTIONS = [
    '同じ面にある点をまっすぐ結んでみよう。',
    'となりの面でも線をつないでいこう。',
    '次の面でも同じように線を引こう。',
    '線が別の面へ移動したら、その面でも結ぼう。',
    '最後の面まで線をつなげよう。',
    'もう一度、同じ面の点を結んでいこう。'
];

const SEGMENT_REASONS = [
    '同じ面にある点は直線で結んでいいんだ。',
    '切断線は面と面の境目を通って移動するよ。',
    '面が変わっても線の向きはつながっているよ。',
    '同じルールで次の面に線を引けばOKだよ。',
    '線をつないでいくと形が閉じるよ。',
    '最後まで線をつないで切断面を完成させよう。'
];

type Segment = { startId: SnapPointID; endId: SnapPointID };
type GuideLine = THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
type GuidePlane = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

type LearningControllerDeps = {
    scene: THREE.Scene;
    cube: Cube;
    cutter: Cutter;
    resolver: GeometryResolver;
    selection: SelectionManager;
    objectModelManager: ObjectModelManager;
    ui: UIManager;
    resetScene: () => void;
    executeCut: () => void;
};

const toProblem = (problem: LearningProblem | SnapPointID[]): Partial<LearningProblem> =>
    Array.isArray(problem) ? { snapIds: problem } : problem ?? {};

const hasCutPoints = ({ snapIds }: Partial<LearningProblem>) => Array.isArray(snapIds) && snapIds.length >= 3;

/** Walks through the solution of a cutting problem, one step at a time. */
export class LearningController {
    private guides: Array<GuideLine | GuidePlane> = [];
    private animation: { cancelled: boolean } | null = null;
    private cutSegments: Segment[] = [];
    private steps: LearningStep[] = [];
    private stepIndex = 0;
    private stepRunning = false;

    constructor(private readonly deps: LearningControllerDeps) {}

    preview(problem: LearningProblem | SnapPointID[]) {
        if (hasCutPoints(toProblem(problem))) this.deps.resetScene();
    }

    start(source: LearningProblem | SnapPointID[]) {
        const { cutter, objectModelManager, resolver, ui, resetScene } = this.deps;
        const problem = toProblem(source);
        if (!hasCutPoints(problem)) return { totalSteps: 0 };
        this.cancelAnimation();
        resetScene();
        if (problem.highlightPlane) this.showPlane(problem.highlightPlane);

        const solid = objectModelManager.getOriginalSolid();
        cutter.setTopologyIndex(objectModelManager.getModel()?.derived.topologyIndex || null);
        const success = solid && cutter.cut(solid, problem.snapIds, resolver, {
            previewOnly: true,
            suppressOutline: true,
            suppressMarkers: true
        });
        if (!success) {
            ui.showMessage('解答解説の準備に失敗しました。', 'warning');
            return { totalSteps: 0 };
        }
        const segments = cutter.getCutSegments();
        if (!segments.length) {
            ui.showMessage('切断線を生成できませんでした。', 'warning');
            return { totalSteps: 0 };
        }
        this.cutSegments = segments.map(({ startId, endId }) => ({ startId, endId }));
        this.steps = [
            ...(problem.learningSteps ?? this.createGivenSteps(problem)),
            ...this.createDrawSteps(problem),
            { instruction: '最後に切断を実行するよ。', action: { type: 'cut' } }
        ];
        this.stepIndex = 0;
        this.stepRunning = false;
        return { totalSteps: this.steps.length };
    }

    async advance(): Promise<LearningStepResult> {
        if (this.stepRunning) return { done: false };
        const step = this.steps[this.stepIndex];
        if (!step) return { done: true };
        const { instruction, reason } = step;
        this.stepRunning = true;
        this.deps.ui.setExplanation(instruction);
        const completed = await this.runAction(step.action);
        this.stepRunning = false;
        if (!completed) return { done: false, instruction, reason };
        this.stepIndex += 1;
        return {
            done: this.stepIndex >= this.steps.length,
            stepIndex: this.stepIndex,
            totalSteps: this.steps.length,
            instruction,
            reason
        };
    }

    /** Stops the running step and removes every guide from the scene. */
    clear() {
        this.cancelAnimation();
        this.removeGuides();
    }

    private cancelAnimation() {
        if (this.animation) this.animation.cancelled = true;
        this.animation = null;
        this.stepRunning = false;
    }

    private removeGuides() {
        this.guides.forEach((guide) => {
            this.deps.scene.remove(guide);
            guide.geometry.dispose();
            guide.material.dispose();
        });
        this.guides = [];
    }

    private addGuide(guide: GuideLine | GuidePlane) {
        this.deps.scene.add(guide);
        this.guides.push(guide);
    }

    private createGivenSteps(problem: Partial<LearningProblem>): LearningStep[] {
        const markSteps = (problem.givenSnapIds ?? problem.snapIds ?? []).map((snapId): LearningStep => ({
            instruction: `まずは問題文から分かる条件を図に書き込もう。${this.formatSnapInstruction(snapId)}`,
            reason: '問題文に書いてある条件は、最初に必ず書き込むよ。',
            action: { type: 'mark', snapId }
        }));
        const hintSteps = (problem.highlightSegments ?? []).map((segment): LearningStep => ({
            instruction: segment.kind === 'diagonal' ? '対角線を引こう。' : '辺をなぞって確かめよう。',
            reason: '問題文にある線は切断面に必ず含まれるよ。',
            action: { type: 'hintSegment', ...segment }
        }));
        return [INTRO_STEP, ...markSteps, ...hintSteps];
    }

    private createDrawSteps({ segmentInstructions, segmentReasons }: Partial<LearningProblem>): LearningStep[] {
        const instructions = segmentInstructions ?? SEGMENT_INSTRUCTIONS;
        const reasons = segmentReasons ?? SEGMENT_REASONS;
        // A longer outline than the texts cover repeats the last one.
        return this.cutSegments.map((_, index) => ({
            instruction: instructions[Math.min(index, instructions.length - 1)] || '同じ面の点を結んでいこう。',
            reason: reasons[Math.min(index, reasons.length - 1)] || '同じ面にある点は直線で結んでいいんだ。',
            action: { type: 'drawSegment', index }
        }));
    }

    private formatSnapInstruction(snapId: SnapPointID) {
        const { objectModelManager } = this.deps;
        const parsed = parseSnapPointId(snapId);
        if (parsed?.type === 'vertex') {
            return `頂点${objectModelManager.getVertexLabel(`V:${parsed.vertexIndex}`)}に印をつけよう。`;
        }
        if (parsed?.type !== 'edge') return '図に印をつけよう。';
        const edge = parsed.edgeIndex.split('-').map(index => objectModelManager.getVertexLabel(`V:${index}`)).join('');
        if (!parsed.ratio) return `辺${edge}上の点に印をつけよう。`;
        const { numerator, denominator } = parsed.ratio;
        if (numerator * 2 === denominator) return `辺${edge}の中点に印をつけよう。`;
        return `辺${edge}を${numerator}:${denominator - numerator}に分ける点に印をつけよう。`;
    }

    /** Returns false when the step was cancelled before it finished. */
    private async runAction(action: LearningStep['action']): Promise<boolean> {
        const { selection, executeCut } = this.deps;
        if (action?.type === 'mark' && action.snapId) {
            if (!selection.getSelectedSnapIds().includes(action.snapId)) selection.addPointFromSnapId(action.snapId);
        } else if (action?.type === 'hintSegment' && action.startId && action.endId) {
            this.addHint({ startId: action.startId, endId: action.endId }, action.kind);
        } else if (action?.type === 'drawSegment') {
            const token = { cancelled: false };
            this.animation = token;
            const segment = action.index === undefined ? undefined : this.cutSegments[action.index];
            if (segment) await this.drawSegment(segment, token);
            return !token.cancelled;
        } else if (action?.type === 'cut') {
            this.removeGuides();
            executeCut();
        }
        return true;
    }

    private resolveSegment({ startId, endId }: Segment) {
        const start = this.deps.resolver.resolveSnapPoint(startId);
        const end = this.deps.resolver.resolveSnapPoint(endId);
        return start && end ? { start, end } : null;
    }

    private addHint(segment: Segment, kind: 'edge' | 'diagonal' = 'diagonal') {
        const points = this.resolveSegment(segment);
        if (!points) return;
        const line = new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([points.start, points.end]),
            new THREE.LineBasicMaterial({ color: kind === 'edge' ? EDGE_HINT_COLOR : DIAGONAL_HINT_COLOR })
        );
        line.userData = { type: 'learning-hint', kind };
        this.addGuide(line);
    }

    private showPlane(plane: LearningProblem['highlightPlane']) {
        const { lx, ly, lz } = this.deps.cube.edgeLengths;
        const horizontal = plane === 'top' || plane === 'bottom';
        const sideways = plane === 'left' || plane === 'right';
        const mesh = new THREE.Mesh(
            new THREE.PlaneGeometry(sideways ? lz : lx, horizontal ? lz : ly),
            new THREE.MeshBasicMaterial({
                color: 0xffd966,
                transparent: true,
                opacity: 0.25,
                side: THREE.DoubleSide,
                depthWrite: false
            })
        );
        const side = plane === 'front' || plane === 'top' || plane === 'right' ? 0.5 : -0.5;
        if (horizontal) {
            mesh.rotation.x = Math.PI / 2;
            mesh.position.y = ly * side;
        } else if (sideways) {
            mesh.rotation.y = Math.PI / 2;
            mesh.position.x = lx * side;
        } else {
            mesh.position.z = lz * side;
        }
        this.addGuide(mesh);
    }

    private drawSegment(segment: Segment, token: { cancelled: boolean }): Promise<void> {
        const points = this.resolveSegment(segment);
        if (!points) return Promise.resolve();
        const { start, end } = points;
        const position = new THREE.BufferAttribute(new Float32Array([...start.toArray(), ...start.toArray()]), 3);
        const geometry = new THREE.BufferGeometry().setAttribute('position', position);
        this.addGuide(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: DRAW_COLOR })));
        const startedAt = performance.now();
        return new Promise((resolve) => {
            const draw = (now: number) => {
                if (token.cancelled) {
                    resolve();
                    return;
                }
                const t = Math.min((now - startedAt) / DRAW_DURATION_MS, 1);
                const { x, y, z } = new THREE.Vector3().lerpVectors(start, end, t);
                position.setXYZ(1, x, y, z);
                position.needsUpdate = true;
                if (t < 1) requestAnimationFrame(draw);
                else resolve();
            };
            requestAnimationFrame(draw);
        });
    }
}
