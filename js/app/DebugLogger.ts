import type * as THREE from 'three';
import type { Cube } from '../Cube.js';
import type { Cutter } from '../Cutter.js';
import type { CameraController } from '../camera/CameraController.js';
import type { NetController } from '../net/NetController.js';
import { getOutwardFaceNormal, type SolidGeometry } from '../net/netCameraPose.js';

const LOGGED_FACE_IDS = ['F:2-3-7-6', 'F:0-3-7-4', 'F:0-1-2-3'];

type DebugLoggerDeps = SolidGeometry & {
    cube: Cube;
    cutter: Cutter;
    camera: CameraController;
    net: NetController;
    light: THREE.DirectionalLight;
};

function isDebugEnabled() {
    // Set by hand in the browser console, so the flags have no declared type.
    if (Reflect.get(globalThis, '__DEBUG__') === true || Reflect.get(globalThis, 'DEBUG') === true) return true;
    try {
        return localStorage.getItem('DEBUG') === 'true' || sessionStorage.getItem('DEBUG') === 'true';
    } catch {
        return false;
    }
}

/** Logs the camera, faces and net root once each time debugging is turned on. */
export class DebugLogger {
    private enabled = isDebugEnabled();
    private cameraLogged = false;
    private facesLogged = false;
    private netRootLogged = false;

    constructor(private readonly deps: DebugLoggerDeps) {
        deps.cutter.setDebug(this.enabled);
    }

    /** Logs the net root again, because the net is about to open or close. */
    requestNetRootLog() {
        this.netRootLogged = false;
    }

    update() {
        const enabled = isDebugEnabled();
        if (enabled !== this.enabled) {
            this.enabled = enabled;
            this.deps.cutter.setDebug(enabled);
            this.cameraLogged = false;
            this.facesLogged = false;
            this.netRootLogged = false;
        }
        if (!enabled) return;
        if (!this.cameraLogged) this.logCamera();
        if (!this.facesLogged) this.logFaces();
        if (!this.netRootLogged) this.logNetRoot();
    }

    private logCamera() {
        const { camera: { camera, controls }, light } = this.deps;
        console.info('[init]', JSON.stringify({
            camera: camera.position.toArray(),
            target: controls.target.toArray(),
            up: camera.up.toArray(),
            light: light.position.toArray()
        }));
        this.cameraLogged = true;
    }

    private logFaces() {
        const { objectModelManager, resolver, light } = this.deps;
        if (!objectModelManager.getModel()) return;
        LOGGED_FACE_IDS.forEach((faceId) => {
            const normal = getOutwardFaceNormal(this.deps, faceId);
            const center = resolver.resolveFaceCenter(faceId);
            if (!normal || !center) return;
            const toLight = light.position.clone().sub(center).normalize();
            console.info('[debug] face', JSON.stringify({
                faceId,
                normal: normal.toArray(),
                center: center.toArray(),
                dotLight: Number(normal.dot(toLight).toFixed(3))
            }));
        });
        this.facesLogged = true;
    }

    private logNetRoot() {
        const { net, cube } = this.deps;
        const faceId = net.selector.getRootFaceId();
        const mesh = faceId && cube.faceMeshes.get(faceId);
        if (!mesh) return;
        const { x, y, z, w } = mesh.quaternion;
        console.info('[debug] netRoot', JSON.stringify({
            faceId,
            position: mesh.position.toArray(),
            quaternion: [x, y, z, w]
        }));
        this.netRootLogged = true;
    }
}
