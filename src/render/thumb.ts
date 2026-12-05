// 瓶の絵（結果のダイアログ用）。棚と同じガラスとジオラマを、専用の小さな描画器で描いて画像にする。
// 崩壊のあとはメインの描画器の露出が落ちているので、それとは別に持つ。
// ジオラマの材質と形状は棚と共有しているので、描いたあとも破棄しない（瓶ごとに一度だけ描く）
import * as THREE from 'three';
import type { Bottle } from '../core/sim';
import { glassBottle, miniDiorama } from './meshes';

const W = 160;
const H = 180;

let renderer: THREE.WebGLRenderer | null = null;
const cache = new Map<number, string>();

function draw(b: Bottle): string {
  renderer ??= new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(W, H, false);
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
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
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  return url;
}

// 瓶の絵の data URL。描けなければ空文字（呼ぶ側は従来の玉で代える）
export function bottleThumb(b: Bottle): string {
  const hit = cache.get(b.id);
  if (hit != null) return hit;
  let url = '';
  try {
    url = draw(b);
  } catch {
    /* WebGL が使えなくても結果は出す */
  }
  cache.set(b.id, url);
  return url;
}
