import type * as THREE from 'three';
import type { Cube } from '../Cube.js';
import type { GeometryResolver } from '../geometry/GeometryResolver.js';

const SIDEBAR_WIDTH = 64;
const PANEL_WIDTH = 320;
const MODE_BAR_HEIGHT = 52;
const MESSAGE_HEIGHT_RATIO = 0.4;
const MIN_CANVAS_SIZE = 200;
const TRANSITION_MS = 240;

type ViewportLayoutDeps = {
    renderer: THREE.WebGLRenderer;
    camera: THREE.OrthographicCamera;
    cube: Cube;
    resolver: GeometryResolver;
};

const easeInOut = (t: number) => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

/** Fits the canvas and the message area beside the side panel, also while the panel slides. */
export class ViewportLayout {
    private panelOffset = 0;
    private transition: { startedAt: number; from: number; to: number } | null = null;

    constructor(private readonly deps: ViewportLayoutDeps) {}

    setPanelOpen(open: boolean) {
        this.transition = { startedAt: performance.now(), from: this.panelOffset, to: open ? PANEL_WIDTH : 0 };
    }

    /** Advances the panel transition by one frame. */
    update() {
        if (!this.transition) return;
        const { startedAt, from, to } = this.transition;
        const t = Math.min(1, (performance.now() - startedAt) / TRANSITION_MS);
        this.panelOffset = from + (to - from) * easeInOut(t);
        if (t >= 1) this.transition = null;
        this.apply();
    }

    apply() {
        const { renderer, camera, cube, resolver } = this.deps;
        const left = SIDEBAR_WIDTH + this.panelOffset;
        const width = Math.max(MIN_CANVAS_SIZE, window.innerWidth - left);
        const messageHeight = Math.round(window.innerHeight * MESSAGE_HEIGHT_RATIO);
        const height = Math.max(MIN_CANVAS_SIZE, window.innerHeight - messageHeight - MODE_BAR_HEIGHT);
        const navbarHeight = Math.round(document.querySelector('.navbar')?.getBoundingClientRect().height ?? 0);
        const properties = {
            '--sidebar-width': SIDEBAR_WIDTH,
            '--panel-offset': this.panelOffset,
            '--navbar-height': navbarHeight,
            '--message-area-height': Math.max(0, messageHeight - navbarHeight),
            '--message-area-top': navbarHeight,
            '--message-area-left': left,
            '--message-area-width': width,
            '--mode-bar-height': MODE_BAR_HEIGHT
        };
        Object.entries(properties).forEach(([name, value]) => {
            document.documentElement.style.setProperty(name, `${value}px`);
        });
        cube.resize(camera, width, height);
        resolver.setSize(cube.getSize());
        renderer.setSize(width, height);
        const { style } = renderer.domElement;
        style.position = 'fixed';
        style.top = `${messageHeight + MODE_BAR_HEIGHT}px`;
        style.left = `${left}px`;
    }
}
