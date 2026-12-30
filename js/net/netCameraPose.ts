import * as THREE from 'three';
import type { GeometryResolver } from '../geometry/GeometryResolver.js';
import type { ObjectModelManager } from '../model/objectModelManager.js';

const BOTTOM_FACE_ID = 'F:0-3-2-1';
const FRONT_FACE_ID = 'F:0-4-5-1';
const MIN_LENGTH_SQ = 1e-6;

export type SolidGeometry = {
    resolver: GeometryResolver;
    objectModelManager: ObjectModelManager;
};

function getSolidCenter({ resolver, objectModelManager }: SolidGeometry) {
    const center = new THREE.Vector3();
    const positions = Object.keys(objectModelManager.getActiveSolid()?.vertices ?? {})
        .map(vertexId => resolver.resolveVertex(vertexId))
        .filter(position => position !== null);
    if (positions.length === 0) return center;
    positions.forEach(position => center.add(position));
    return center.divideScalar(positions.length);
}

export function getOutwardFaceNormal(solid: SolidGeometry, faceId: string) {
    const face = solid.resolver.resolveFace(faceId);
    if (!face) return null;
    const normal = face.normal.clone().normalize();
    const center = solid.resolver.resolveFaceCenter(faceId);
    if (center && normal.dot(center.clone().sub(getSolidCenter(solid))) < 0) normal.negate();
    return normal;
}

function projectOntoPlane(vector: THREE.Vector3, normal: THREE.Vector3) {
    return vector.clone().sub(normal.clone().multiplyScalar(vector.dot(normal)));
}

// The pose turns the chosen face to where the bottom face of an uncut solid appears.
function getReferenceFrame(solid: SolidGeometry) {
    const normal = getOutwardFaceNormal(solid, BOTTOM_FACE_ID);
    const front = getOutwardFaceNormal(solid, FRONT_FACE_ID);
    if (!normal || !front) return null;
    const projected = projectOntoPlane(front, normal);
    return {
        normal,
        basisU: projected.lengthSq() > MIN_LENGTH_SQ ? projected.normalize() : new THREE.Vector3(1, 0, 0)
    };
}

function pickFrontNormal(solid: SolidGeometry, rootFaceId: string, viewDirection: THREE.Vector3) {
    const activeSolid = solid.objectModelManager.getActiveSolid();
    if (!activeSolid) return null;
    const neighbors = solid.objectModelManager.getActiveTopologyIndex()?.faceAdjacency?.[rootFaceId];
    const candidates = neighbors ? [...neighbors] : Object.keys(activeSolid.faces).filter(id => id !== rootFaceId);
    let best: THREE.Vector3 | null = null;
    let bestScore = -Infinity;
    for (const faceId of candidates) {
        const normal = getOutwardFaceNormal(solid, faceId);
        if (!normal) continue;
        const score = normal.dot(viewDirection);
        if (score > bestScore) {
            bestScore = score;
            best = normal;
        }
    }
    return best;
}

function getAlignmentRotation(
    source: { normal: THREE.Vector3; basisU: THREE.Vector3 },
    target: { normal: THREE.Vector3; basisU: THREE.Vector3 }
) {
    const toNormal = new THREE.Quaternion().setFromUnitVectors(source.normal, target.normal);
    const from = projectOntoPlane(source.basisU.clone().applyQuaternion(toNormal), target.normal).normalize();
    const to = projectOntoPlane(target.basisU, target.normal).normalize();
    let angle = 0;
    if (from.lengthSq() > MIN_LENGTH_SQ && to.lengthSq() > MIN_LENGTH_SQ) {
        angle = Math.atan2(target.normal.dot(new THREE.Vector3().crossVectors(from, to)), from.dot(to));
    }
    return new THREE.Quaternion().setFromAxisAngle(target.normal, angle).multiply(toNormal);
}

/** Finds where the camera must stand so that the chosen face lies flat with its front neighbor towards the viewer. */
export function getNetCameraPose(solid: SolidGeometry, rootFaceId: string, { homePosition, viewDirection }: {
    homePosition: THREE.Vector3;
    viewDirection: THREE.Vector3;
}) {
    const home = { position: homePosition.clone(), up: new THREE.Vector3(0, 1, 0) };
    const face = solid.resolver.resolveFace(rootFaceId);
    const normal = getOutwardFaceNormal(solid, rootFaceId);
    const reference = getReferenceFrame(solid);
    if (!face || !normal || !reference || !solid.resolver.resolveFaceCenter(rootFaceId)) return home;

    const frontNormal = pickFrontNormal(solid, rootFaceId, viewDirection);
    const projected = frontNormal ? projectOntoPlane(frontNormal, normal) : null;
    const basisU = projected && projected.lengthSq() > MIN_LENGTH_SQ
        ? projected.normalize()
        : face.basisU.clone().normalize();
    const inverse = getAlignmentRotation({ normal, basisU }, reference).invert();
    const solidCenter = getSolidCenter(solid);
    return {
        position: home.position.sub(solidCenter).applyQuaternion(inverse).add(solidCenter),
        up: home.up.applyQuaternion(inverse)
    };
}
