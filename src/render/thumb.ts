import * as THREE from 'three';
import type { Bottle } from '../core/sim';
import { glassBottle, miniDiorama } from './meshes';

const W = 160;
const H = 180;

let thumbnailRenderer: THREE.WebGLRenderer | null = null;
const cache = new Map<number, string>();

function draw(b: Bottle): string {
  thumbnailRenderer ??= new THREE.WebGLRenderer({ antialias: true, alpha: true });
  thumbnailRenderer.setSize(W, H, false);
  thumbnailRenderer.setPixelRatio(1);
  thumbnailRenderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0x9a8cff, 0x201020, 1.1));
  const sun = new THREE.DirectionalLight(0xfff0dd, 1.8);
  sun.position.set(-3, 6, 4);
  scene.add(sun);
  const g = glassBottle(1.1);
  const mini = miniDiorama(b);
  mini.scale.setScalar(1.3);
  mini.position.y = -0.1;
  g.add(mini);
  g.rotation.y = -0.5;
  scene.add(g);
  const camera = new THREE.PerspectiveCamera(36, W / H, 0.1, 50);
  camera.position.set(0, 1.6, 4.6);
  camera.lookAt(0, 0.2, 0);
  thumbnailRenderer.render(scene, camera);
  const url = thumbnailRenderer.domElement.toDataURL('image/png');
  return url;
}

export function bottleThumb(b: Bottle): string {
  const hit = cache.get(b.id);
  if (hit != null) return hit;
  let url = '';
  try {
    url = draw(b);
  } catch {
    url = '';
  }
  cache.set(b.id, url);
  return url;
}
