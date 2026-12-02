// OGP バナーの絵。ゲームの 3D モデルを使い、工場の入った瓶を数字の表の前に置く。
// 座標系は正射影で、1 単位 = バナーの 1px（左下が原点）。
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { type BType, DEFS } from '../../src/core/defs';
import { type Hex, hexDisc, hexKey, hexToXY } from '../../src/core/hex';
import { cellsOf } from '../../src/core/wiring';
import { centroid, gridGeometry, rockGeometry, topGeometry } from '../../src/render/island';
import {
  AMBER,
  buildingVisual,
  CYAN,
  glassBottle,
  mat,
  miniDiorama,
} from '../../src/render/meshes';
import { cloudTexture, glowTexture } from '../../src/render/textures';

const W = 1200;
const H = 630;
const LAND = hexDisc(5); // 瓶の中の工場
const LAND_R = 5.8; // その半径（マス）

// 毎回同じ絵になるように乱数を固定する
let seed = 20;
const rnd = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
Math.random = rnd;

const ITEMS = (
  [
    ['well', 0, 0],
    ['gate', 5, 0],
    ['bigx', 1, 0],
    ['generator', -2, 2],
    ['iterator', 3, 0],
    ['splitter', 0, 1],
    ['burner', 0, 2],
    ['bottle', -3, -1],
    ['accel', 1, -4],
    ['generator', -1, -3],
    ['diag', 3, -3],
    ['digitcopy', 0, 4],
  ] as [BType, number, number][]
).map(([type, q, r]) => ({
  type,
  q,
  r,
  rot: 0,
  mirror: false,
  size: type === 'bottle' ? (3 as const) : DEFS[type].size,
}));

const glow = glowTexture();
const flowMat = new THREE.MeshBasicMaterial({ color: 0xffe0a0 });

function sprite(color: number, size: number, opacity = 1): THREE.Sprite {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glow,
      color,
      opacity,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  s.scale.setScalar(size);
  return s;
}

// 工場が載った浮遊岩
function factory(): THREE.Group {
  const g = new THREE.Group();
  g.add(
    new THREE.Mesh(
      rockGeometry(LAND, 1),
      new THREE.MeshStandardMaterial({ color: 0x75609c, roughness: 0.95, flatShading: true }),
    ),
  );
  const top = new THREE.Mesh(
    topGeometry(LAND),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, emissive: 0x2a1c50 }),
  );
  top.position.y = 0.01;
  const grid = new THREE.LineSegments(
    gridGeometry(LAND),
    new THREE.LineBasicMaterial({ color: 0xaa96ff, transparent: true, opacity: 0.35 }),
  );
  grid.position.y = 0.02;
  g.add(top, grid);

  const prev = { land: LAND, mini: ITEMS, pipes: [] };
  const at = (h: Hex) => {
    const [x, z] = hexToXY(h);
    return new THREE.Vector3(x, 0, z);
  };
  const used = new Set<string>();
  for (const b of ITEMS) {
    for (const h of cellsOf(b)) used.add(hexKey(h));
    const holds = b.type === 'bottle' || b.type === 'iterator' || b.type === 'diag';
    const bv = buildingVisual(b.type, b.size, b.mirror, holds ? miniDiorama(prev) : undefined);
    const [x, z] = centroid(cellsOf(b));
    bv.group.position.set(x, 0, z);
    if (bv.spin) bv.spin.rotation[bv.spinAxis ?? 'y'] = 0.5;
    g.add(bv.group);
  }

  // パイプ：特異点から具現化装置までの本線と、発電・カウントの枝（dir は流れる向き）
  const pipe = (q: number, r: number, dir: number, color: number) => {
    if (used.has(hexKey({ q, r }))) return;
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 0.2, 0.34), mat(0x201810, color, 0.9));
    m.position.copy(at({ q, r })).setY(0.14);
    m.rotation.y = -dir * (Math.PI / 3);
    g.add(m);
    if (color !== AMBER) return;
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8), flowMat);
    dot.position.copy(m.position).setY(0.32);
    g.add(dot);
  };
  for (let q = 1; q < 5; q++) pipe(q, 0, 0, AMBER);
  pipe(-1, 1, 2, AMBER);
  for (const q of [1, 2]) pipe(q, 2, 0, CYAN);

  // 具現化装置から立ちのぼる粒
  const gate = at({ q: 5, r: 0 });
  for (let i = 0; i < 34; i++) {
    const t = i / 34;
    const c = new THREE.Color().setHSL(0.09 + t * 0.06, 1, 0.6).getHex();
    const s = sprite(c, 0.55 * (1 - t * 0.6), 0.9 * (1 - t));
    s.position.set(
      gate.x + (rnd() - 0.5) * (0.2 + t * 1.6),
      1.6 + t * 3.4,
      gate.z + (rnd() - 0.5) * (0.2 + t * 1.6),
    );
    g.add(s);
  }
  return g;
}

// 縁だけが光るガラス
const rimMat = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  vertexShader: `varying vec3 n; void main() {
    n = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`,
  fragmentShader: `varying vec3 n; void main() {
    vec3 u = normalize(n);
    float f = pow(clamp(1.0 - abs(u.z), 0.0, 1.0), 2.6);
    float hl = pow(clamp(dot(u, normalize(vec3(-0.55, 0.62, 0.56))), 0.0, 1.0), 40.0);
    vec3 c = mix(vec3(0.42, 0.34, 1.0), vec3(0.55, 0.92, 1.0), clamp(u.y * 0.5 + 0.5, 0.0, 1.0));
    gl_FragColor = vec4(c * f * 0.95 + vec3(0.9, 0.95, 1.0) * hl * 0.35 + vec3(0.018, 0.02, 0.035), 1.0);
  }`,
});

function bottle(r: number): THREE.Group {
  const g = new THREE.Group();
  const f = factory();
  f.scale.setScalar(0.86 / LAND_R);
  f.position.y = 0.06;
  f.rotation.y = -0.62;
  const glass = glassBottle(1);
  // ガラスの面は光を反射して白く飛ぶので隠し、コルクだけ使う（輪郭は rimMat が描く）
  for (const o of glass.children) o.visible = o.name === 'cork';
  g.add(f, glass);
  g.add(new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), rimMat));
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.4, 48, 1, true), rimMat);
  neck.position.y = 1.05;
  g.add(neck);
  g.rotation.x = 0.52;
  g.scale.setScalar(r);
  return g;
}

// 背景の数字の表（カントールの対角線論法）
function digitTable(): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = W * 2;
  c.height = H * 2;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.scale(2, 2);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '15px "JetBrains Mono"';
  g.fillStyle = 'rgba(160,140,255,0.12)';
  for (let y = 14; y < H; y += 28)
    for (let x = 18; x < W; x += 36) {
      g.fillText(String(Math.floor(rnd() * 10)), x, y);
    }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(W, H),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
  );
  m.position.set(W / 2, H / 2, -700);
  return m;
}

function background(scene: THREE.Scene) {
  scene.add(digitTable());
  for (let i = 0; i < 170; i++) {
    const s = sprite(i % 5 ? 0xbfb0ff : 0xffd9a0, 3 + rnd() ** 4 * 12, 0.25 + rnd() * 0.6);
    s.position.set(rnd() * W, rnd() * H, -690);
    scene.add(s);
  }
  // 雲海
  for (let i = 0; i < 5; i++) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(1150, 420),
      new THREE.MeshBasicMaterial({
        map: cloudTexture(11 + i * 7),
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
        color: 0x7a5ab8,
      }),
    );
    m.position.set(i * 310 - 40, 20 + (i % 2) * 40, -680 + i);
    scene.add(m);
  }
  const halo = sprite(0x6a35c8, 1150, 0.22);
  halo.position.set(938, H - 370, -670);
  const warm = sprite(0xff8a3c, 560, 0.1);
  warm.position.set(1010, H - 330, -665);
  scene.add(halo, warm);
}

// 右上の星座
function constellation(scene: THREE.Scene) {
  const pts = [
    [1036, 78],
    [1072, 46],
    [1112, 62],
    [1150, 38],
    [1162, 88],
    [1124, 112],
  ].map(([x, y]) => new THREE.Vector3(x, H - y, -500));
  pts.forEach((p, i) => {
    const s = sprite(0xffd27a, i === 2 ? 44 : 22);
    s.position.copy(p);
    const core = sprite(0xffffff, i === 2 ? 16 : 9);
    core.position.copy(p);
    scene.add(s, core);
  });
  scene.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.55 }),
    ),
  );
}

async function main() {
  await document.fonts.load('15px "JetBrains Mono"');
  const banner = document.getElementById('banner') as HTMLElement;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(W, H);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  banner.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x160c30);
  const sun = new THREE.DirectionalLight(0xfff0dd, 4);
  sun.position.set(-8, 16, 14);
  const rim = new THREE.DirectionalLight(0x7a5cff, 2.2);
  rim.position.set(14, 4, -8);
  scene.add(new THREE.HemisphereLight(0x9a8cff, 0x403060, 2.4), sun, rim);
  background(scene);
  constellation(scene);
  const b = bottle(222);
  b.position.set(938, H - 360, 0);
  scene.add(b);

  const camera = new THREE.OrthographicCamera(0, W, H, 0, 1, 3000);
  camera.position.z = 1000;
  const composer = new EffectComposer(
    renderer,
    new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 }),
  );
  composer.setPixelRatio(window.devicePixelRatio);
  composer.setSize(W, H);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), 0.6, 0.45, 0.82));
  composer.addPass(new OutputPass());
  composer.render();
  document.documentElement.dataset.ready = '1';
}

main();
