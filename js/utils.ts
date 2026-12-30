import * as THREE from 'three';

const LABEL_HEIGHT = 128;
const LABEL_FONT = '64px Arial';
const LABEL_PADDING = 8;

export function createLabel(text: string, scale=0.5, color = 'black'): THREE.Sprite {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to acquire 2d context for label rendering.');
  }
  ctx.font = LABEL_FONT;
  canvas.width = Math.max(LABEL_HEIGHT, Math.ceil(ctx.measureText(text).width) + LABEL_PADDING);
  canvas.height = LABEL_HEIGHT;
  // Resizing a canvas clears its context state, so the font must be set again.
  ctx.font = LABEL_FONT;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  const material = new THREE.SpriteMaterial({ map: texture, depthTest: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(scale * canvas.width / canvas.height, scale, scale);
  return sprite;
}

export function createMarker(
  position: THREE.Vector3,
  scene: THREE.Scene,
  color = 0xff0000,
  isOutline = false,
  parent?: THREE.Object3D
): THREE.Mesh {
  const material = new THREE.MeshBasicMaterial({ color: color, wireframe: isOutline });
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 16), material);
  m.position.copy(position);
  if (parent) {
    parent.add(m);
  } else {
    scene.add(m);
  }
  return m;
}
