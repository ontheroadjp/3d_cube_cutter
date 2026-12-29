import * as THREE from 'three';
import { SUBTRACTION, INTERSECTION, Brush, Evaluator } from 'three-bvh-csg';
import type { SolidSSOT } from '../model/objectModel.js';

export type CutCSGResult = {
  resultMesh: THREE.Mesh;
  removedMesh: THREE.Mesh;
};

export class CutCSG {
  evaluator: Evaluator;

  constructor() {
    this.evaluator = new Evaluator();
    this.evaluator.attributes = ['position', 'normal'];
    this.evaluator.useGroups = true;
  }

  applyCut({
    solid,
    plane,
    planePoint,
    cutNegative,
    isTransparent,
    scene
  }: {
    solid: SolidSSOT;
    plane: THREE.Plane;
    planePoint: THREE.Vector3;
    cutNegative: boolean;
    isTransparent: boolean;
    scene: THREE.Scene;
  }): CutCSGResult | null {
    const normal = plane.normal.clone();
    if (cutNegative) normal.negate();

    const { lx, ly, lz } = solid.meta.size;
    const sizeBase = Math.max(lx, ly, lz);
    const size = sizeBase * 5;
    const geom = new THREE.BoxGeometry(size, size, size);
    const cutBrush = new (Brush as unknown as new (g: THREE.BufferGeometry) => THREE.Mesh)(geom);

    const centerOffset = normal.clone().multiplyScalar(size / 2);
    const brushPos = planePoint.clone().add(centerOffset);
    cutBrush.position.copy(brushPos);

    const defaultUp = new THREE.Vector3(0, 1, 0);
    const quaternion = new THREE.Quaternion().setFromUnitVectors(defaultUp, normal);
    cutBrush.setRotationFromQuaternion(quaternion);
    cutBrush.updateMatrixWorld();

    const geometry = new THREE.BoxGeometry(lx, ly, lz);
    const cubeBrush = new (Brush as unknown as new (g: THREE.BufferGeometry) => THREE.Mesh)(geometry);
    cubeBrush.updateMatrixWorld();

    const cubeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    cubeMat.side = THREE.DoubleSide;
    cubeMat.transparent = isTransparent;
    cubeMat.opacity = isTransparent ? 0.4 : 1.0;
    cubeMat.depthWrite = !isTransparent;

    const cutMat = new THREE.MeshBasicMaterial({
      color: 0xffcccc,
      side: THREE.DoubleSide,
      depthTest: true,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      name: 'cutFace'
    });

    cubeBrush.material = cubeMat;
    cutBrush.material = cutMat;

    const resultMesh = this.evaluator.evaluate(cubeBrush as never, cutBrush as never, SUBTRACTION) as THREE.Mesh;
    resultMesh.material = [cubeMat, cutMat];
    scene.add(resultMesh);

    const removedMesh = this.evaluator.evaluate(cubeBrush as never, cutBrush as never, INTERSECTION) as THREE.Mesh;
    removedMesh.material = [cubeMat, cutMat];
    scene.add(removedMesh);

    return { resultMesh, removedMesh };
  }
}
