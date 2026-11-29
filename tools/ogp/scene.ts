// OGP バナーの絵。ゲームの 3D モデルを使い、7 世代の瓶を対角線上に並べる。
// 座標系は正射影で、1 単位 = バナーの 1px（左下が原点）。
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { type BType, DEFS } from '../../src/core/defs';
import type { MiniItem } from '../../src/core/sim';
import {
  AMBER,
  buildingVisual,
  CYAN,
  glassBottle,
  mat,
  miniDiorama,
  rockGeometry,
} from '../../src/render/meshes';
import { cloudTexture, glowTexture, groundTexture } from '../../src/render/textures';

const W = 1200;
const H = 630;
const N = 10; // 瓶の中の工場の広さ（マス）

// 毎回同じ絵になるように乱数を固定する
let seed = 20;
const rnd = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
Math.random = rnd;

type Item = [BType, number, number];
const CORE: Item[] = [
  ['well', 0, 4],
  ['gate', 9, 4],
];
// 世代ごとに増えていく設備
const ADDED: Item[][] = [
  [
    ['bigx', 2, 4],
    ['generator', 6, 6],
  ],
  [['iterator', 5, 4]],
  [
    ['splitter', 4, 4],
    ['burner', 4, 5],
  ],
  [
    ['bottle', 1, 1],
    ['accel', 4, 1],
  ],
  [['generator', 1, 7]],
  [['diag', 7, 1]],
  [['fullcopy', 4, 8]],
];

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

// 世代 gen の工場が載った浮遊岩
function factory(gen: number): THREE.Group {
  const g = new THREE.Group();
  g.add(
    new THREE.Mesh(
      rockGeometry(N / 2 + 0.2, 6.6, 7),
      new THREE.MeshStandardMaterial({ color: 0x75609c, roughness: 0.95, flatShading: true }),
    ),
  );
  const map = groundTexture();
  map.repeat.setScalar(N / 16);
  const top = new THREE.Mesh(
    new THREE.PlaneGeometry(N, N),
    new THREE.MeshStandardMaterial({ map, roughness: 0.9, color: 0xd8c8ff, emissive: 0x2a1c50 }),
  );
  top.rotation.x = -Math.PI / 2;
  top.position.y = 0.01;
  g.add(top);

  const items = [...CORE, ...ADDED.slice(0, gen).flat()];
  const prev: MiniItem[] = [...CORE, ...ADDED.slice(0, gen - 1).flat()].map(([type, x, y]) => ({
    type,
    x: x * 1.6,
    y: y * 1.6,
    size: DEFS[type].size * 1.6,
  })) as MiniItem[];
  const prevPipes = Array.from({ length: 16 }, (_, x) => ({ x, y: 7, kind: 'm' }));
  const at = (x: number, y: number, size = 1) =>
    new THREE.Vector3(x + size / 2 - N / 2, 0, y + size / 2 - N / 2);
  const used = new Set<string>();
  for (const [type, x, y] of items) {
    const size = type === 'bottle' ? 2 : DEFS[type].size;
    for (let i = 0; i < size * size; i++) used.add(`${x + (i % size)},${y + Math.floor(i / size)}`);
    const holds = type === 'bottle' || type === 'iterator' || type === 'diag';
    const bv = buildingVisual(type, size, holds ? miniDiorama(prev, prevPipes) : undefined);
    bv.group.position.copy(at(x, y, size));
    if (bv.spin) bv.spin.rotation[bv.spinAxis ?? 'y'] = 0.5;
    g.add(bv.group);
  }

  // パイプ：特異点から具現化装置までの本線と、発電・カウントの枝
  const main: [number, number][] = Array.from({ length: N - 2 }, (_, i) => [i + 1, 4]);
  const branch: [number, number][] = [
    [8, 5],
    [8, 6],
  ];
  const count: [number, number][] =
    gen >= 3
      ? [
          [4, 6],
          [5, 6],
        ]
      : [];
  const pipe = (x: number, y: number, color: number) => {
    if (used.has(`${x},${y}`)) return;
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 0.2, 0.34), mat(0x201810, color, 0.9));
    m.position.copy(at(x, y)).setY(0.14);
    if (y !== 4 && color === AMBER) m.rotation.y = Math.PI / 2;
    g.add(m);
    if (color !== AMBER) return;
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8), flowMat);
    dot.position.copy(m.position).setY(0.32);
    g.add(dot);
  };
  for (const [x, y] of [...main, ...branch]) pipe(x, y, AMBER);
  for (const [x, y] of count) pipe(x, y, CYAN);

  // 具現化装置から立ちのぼる粒
  const gate = at(9, 4);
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

function bottle(gen: number, r: number): THREE.Group {
  const g = new THREE.Group();
  const f = factory(gen);
  f.scale.setScalar(0.86 / (N / Math.SQRT2));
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

// 7 世代の瓶：x, y（左上が原点の px）, 半径, 大目標
const BOTTLES: [number, number, number, string][] = [
  [72, 70, 17, '10<sup>8</sup>'],
  [142, 98, 23, '10<sup>303</sup>'],
  [229, 133, 31, '10<sup>3000003</sup>'],
  [339, 177, 42, '10<sup>10<sup>100</sup></sup>'],
  [478, 233, 58, '10↑↑100'],
  [664, 290, 84, '10↑<sup>googol</sup>10'],
  [938, 360, 222, ''],
];

// 背景の数字の表（カントールの対角線論法）。対角線の近くだけ明るい
function digitTable(): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = W * 2;
  c.height = H * 2;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.scale(2, 2);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '15px "JetBrains Mono"';
  for (let y = 14; y < H; y += 28)
    for (let x = 18; x < W; x += 36) {
      const d = Math.abs(y - (41 + x * 0.34));
      const near = Math.exp(-((d / 46) ** 2));
      const a = 0.09 + near * 0.3;
      g.fillStyle = near > 0.45 ? `rgba(255,190,100,${a})` : `rgba(160,140,255,${a})`;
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
  // 瓶をつらぬく対角線
  const [x0, y0] = [-40, 25];
  const [x1, y1] = [938, 360];
  for (let i = 0; i < 420; i++) {
    const t = i / 420;
    const s = sprite(AMBER, 4 + t * 9, 0.1 + t * 0.14);
    s.position.set(x0 + (x1 - x0) * t, H - (y0 + (y1 - y0) * t), -600);
    scene.add(s);
  }
}

// 右上のグラハム数の星座
function graham(scene: THREE.Scene, labels: HTMLElement) {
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
  addLabel(labels, 1108, 152, 'グラハム数 g<sub>64</sub>', '#ffd27a', 18);
}

function addLabel(el: HTMLElement, x: number, y: number, html: string, color = '', size = 0) {
  const s = document.createElement('span');
  s.innerHTML = html;
  s.style.left = `${x}px`;
  s.style.top = `${y}px`;
  if (color) s.style.color = color;
  if (size) s.style.fontSize = `${size}px`;
  el.append(s);
}

async function main() {
  await Promise.all(
    ['700 16px "JetBrains Mono"', '15px "JetBrains Mono"'].map((f) => document.fonts.load(f)),
  );
  const banner = document.getElementById('banner') as HTMLElement;
  const labels = document.getElementById('labels') as HTMLElement;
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
  graham(scene, labels);
  BOTTLES.forEach(([x, y, r, label], i) => {
    const b = bottle(i + 1, r);
    b.position.set(x, H - y, 0);
    scene.add(b);
    if (label) addLabel(labels, x + r * 0.3, y - r * 1.22 - 6, label, '', 13 + i);
  });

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
