// 雲海の下に降り積もって育つ世界。
// 段階ごとに作り替えるのではなく、1つの世界に要素が連続的に育ち、規模が大きくなるとカメラが引くように縮んでいく。
//   p（0〜16）: 0 粒子 → 1 塵 → 2 マグマ → 3 大地 → 4 岩 → 5 雨と川 → 6 森 → 7 山脈 → 8 大陸と海
//     → 9 村 → 10 都市 → 11 雲 → 12 惑星 → 13 恒星系 → 14 銀河 → 15 宇宙
//   雲から先（カメラが引いていくところ）は、雲の段階からの進み具合 q = p - CLOUD で書く
import * as THREE from 'three';
import { requireValue } from '../required';
import { EARTH, earthAxis, eclipticInGalaxy, orbitPoint, PLANETS, planetAt } from './solar';
import { glowTexture } from './textures';
import { makeWeb } from './web';

export const STAGE_NAMES = [
  '粒子',
  '塵',
  'マグマ',
  '大地',
  '岩',
  '雨と川',
  '森',
  '山脈',
  '大陸と海',
  '家と村',
  '都市',
  '雲',
  '惑星',
  '恒星系',
  '銀河',
  '宇宙',
];
const CLOUD = STAGE_NAMES.indexOf('雲');

const R = 80; // 惑星の半径（地表の頂点が原点）
const CENTER_Y = 4; // 遠景の中心の高さ

// 塵
const DUST_N = 14000;
const DUST_FULL = 2.2; // すべての粒が現れる進み具合

const RIVER_STEP = 1.6; // 川の1区間の長さ
// 引いていくと、地表のものは縮み具合（scale）がこの間にあるうちに地面へ沈み、テクスチャの色だけが残る
const SINK = [0.3, 0.75];
const RAIN_N = 1600;
const RAIN_TOP = 34; // 雨の降り始める高さ

// 恒星系。軌道の距離の比は実際のまま。惑星の大きさの差は縮めてある
const AU = R * 12;
const START_TURN = 1.83 + 8 * Math.PI * 2; // 公転を始める時期（J2000.0 から約8年後）。地球が画面の中を通って軌道に乗る
const SYSTEM_LIFT = 9; // 立った軌道が収まるように、恒星系の中心を持ち上げる高さ
const EARTH_SPEED = 0.16; // 地球の公転の速さ（ラジアン / 秒）
const TIME_LAPSE = 8; // 外惑星まで引いたときの、時間の早送り

// 銀河。太陽系は腕 0 の途中にある
const GALAXY_R = 40;
const SUN_T = 0.55; // 銀河の中心から太陽系までの距離（半径に対する比）
const SUN_ANGLE = -1.05; // 銀河の中での太陽系の向き。黄道面の向きもこれで決まる
// 銀河の北を上にして見るので、公転は時計回り
const GALAXY_SPEED = 0.08;
const GALAXY_OUT = 3.2; // 銀河が1つの粒になるまでの引き具合（対数）

// 銀河の腕。phase は太陽系の腕からの角度、wind は巻きの強さの比、from〜to は中心からの比、width は腕の太さ（半径に対する比）
type ArmSpec = {
  phase: number;
  wind: number;
  from: number;
  to: number;
  n: number;
  width: number;
  bright: number;
};
const GALAXY_DISK = 5000; // 腕のあいだの星の数
const GALAXY_CLUMP = 0.2; // 腕の星のうち、塊に集まる割合
const GALAXY_WOBBLE = 0.2; // 腕のうねり（ラジアン）
const BULGE_N = 1400;
const BULGE_R = 3.8;

// 短い腕のかけらがたくさん並ぶ羊毛状の渦巻。先頭が太陽系のある腕
function galaxyArms(): ArmSpec[] {
  const arms: ArmSpec[] = [
    { phase: 0, wind: 1, from: 0.2, to: 0.85, n: 1800, width: 0.042, bright: 1 },
  ];
  for (let i = 0; i < 16; i++) {
    const from = 0.12 + rnd() * 0.65;
    arms.push({
      phase: rnd() * Math.PI * 2,
      wind: 0.75 + rnd() * 0.5,
      from,
      to: from + 0.12 + rnd() * 0.22,
      n: 260 + Math.floor(rnd() * 260),
      width: 0.027 + rnd() * 0.015,
      bright: 0.6 + rnd() * 0.4,
    });
  }
  return arms;
}

// 宇宙の網目。全景で見える広がりを覆う
const WEB = { n: 80000, radius: 108, half: 12, cell: 25 };
const WEB_SIZE = 0.9;

let seedA = 1;
function rnd() {
  seedA = (seedA * 16807) % 2147483647;
  return seedA / 2147483647;
}

// a〜b の間で 0→1 になるなめらかな段差
function sm(p: number, a: number, b: number): number {
  const t = Math.max(0, Math.min(1, (p - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

const glow = glowTexture();

// 粒ごとに位置と濃さ（vGrow）を頂点シェーダーで決める Points の素材にする
function animatePoints(
  mat: THREE.PointsMaterial,
  key: string,
  uniforms: Record<string, THREE.IUniform>,
  head: string,
  body: string,
  size = 'size',
) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = `${head}\nvarying float vGrow;\n${sh.vertexShader}`
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${body}`)
      .replace('gl_PointSize = size;', `gl_PointSize = ${size} * (0.4 + 0.6 * vGrow);`);
    sh.fragmentShader = `varying float vGrow;\n${sh.fragmentShader}`.replace(
      '#include <color_fragment>',
      '#include <color_fragment>\nif (vGrow < 0.004) discard;\ndiffuseColor.a *= vGrow;',
    );
  };
  mat.customProgramCacheKey = () => key;
}

// 雨：地表の上を斜めに落ちる短い線。地面で消えて、また上から降る。amount が雨の強さ
function makeRain(
  time: THREE.IUniform<number>,
  amount: THREE.IUniform<number>,
): THREE.LineSegments {
  seedA = 31;
  const pos = new Float32Array(RAIN_N * 6); // (x, 落ち始めの位相, z) を線の両端に
  const tip = new Float32Array(RAIN_N * 2);
  for (let i = 0; i < RAIN_N; i++) {
    const r = Math.sqrt(rnd()) * 56;
    const a = rnd() * Math.PI * 2;
    const ph = rnd() * RAIN_TOP;
    pos.set([Math.cos(a) * r, ph, Math.sin(a) * r, Math.cos(a) * r, ph, Math.sin(a) * r], i * 6);
    tip.set([0, 1], i * 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('tip', new THREE.BufferAttribute(tip, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uRain: amount },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute float tip;
      uniform float uTime;
      varying float vA;
      void main() {
        vec3 p = position;
        float ground = sqrt(${(R * R).toFixed(1)} - dot(p.xz, p.xz)) - ${R.toFixed(1)};
        float h = mod(p.y - uTime * 22.0, ${RAIN_TOP.toFixed(1)});
        p.y = ground + h + tip * 1.4;
        p.x += (h + tip * 1.4) * 0.12;
        vA = tip * smoothstep(0.0, 3.0, h) * (1.0 - smoothstep(${(RAIN_TOP - 6).toFixed(1)}, ${RAIN_TOP.toFixed(1)}, h));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform float uRain;
      varying float vA;
      void main() { gl_FragColor = vec4(0.75, 0.85, 1.0, vA * uRain * 0.35); }`,
  });
  const rain = new THREE.LineSegments(g, m);
  rain.frustumCulled = false;
  return rain;
}

// 恒星系の原点にある太陽だけに照らされる惑星の素材。center は惑星の位置
function sunlit(color: number, center: THREE.Vector3): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uCenter = { value: center };
    sh.vertexShader = `uniform vec3 uCenter;\nvarying float vDay;\n${sh.vertexShader}`.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvDay = dot(normal, -normalize(uCenter));',
    );
    sh.fragmentShader = `varying float vDay;\n${sh.fragmentShader}`.replace(
      '#include <color_fragment>',
      '#include <color_fragment>\ndiffuseColor.rgb *= 0.12 + 0.88 * smoothstep(-0.15, 0.9, vDay);',
    );
  };
  mat.customProgramCacheKey = () => 'sunlit';
  return mat;
}

// 大地のまだらな広がり：頂上から外へ、つぎはぎに現れてつながっていく
// heat は (全体の赤熱, ひび割れの光)。マグマの海が冷えると、ひびの光が最後まで残る
function growLand(
  mat: THREE.MeshStandardMaterial,
  grow: THREE.IUniform<number>,
  heat: THREE.IUniform<THREE.Vector2>,
) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uLand = grow;
    sh.uniforms.uHeat = heat;
    sh.vertexShader = `varying vec3 vLand;\n${sh.vertexShader}`.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvLand = position;',
    );
    sh.fragmentShader = `
      uniform float uLand;
      uniform vec2 uHeat;
      varying vec3 vLand;
      float landHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      float landNoise(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(landHash(i), landHash(i + vec3(1, 0, 0)), f.x),
              mix(landHash(i + vec3(0, 1, 0)), landHash(i + vec3(1, 1, 0)), f.x), f.y),
          mix(mix(landHash(i + vec3(0, 0, 1)), landHash(i + vec3(1, 0, 1)), f.x),
              mix(landHash(i + vec3(0, 1, 1)), landHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
      ${sh.fragmentShader}`
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
      if (uLand < 1.0) {
        float far = vLand.y > 0.0 ? length(vLand.xz) / ${R.toFixed(1)} : 1.0;
        float n = 0.55 * landNoise(vLand * 0.16) + 0.3 * landNoise(vLand * 0.4)
          + 0.15 * landNoise(vLand * 1.1);
        float th = 0.95 - uLand * 1.35;
        diffuseColor.a *= smoothstep(th, th + 0.4, 0.5 * (1.0 - far) + 0.5 * n);
        if (diffuseColor.a < 0.004) discard;
      }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
      if (uHeat.y > 0.0) {
        float n = 0.6 * landNoise(vLand * 0.3) + 0.4 * landNoise(vLand * 0.9);
        float crack = pow(1.0 - abs(n - 0.5) * 2.0, 14.0);
        float swirl = landNoise(vLand * 0.08 + vec3(0.0, 0.0, uLand * 2.0));
        totalEmissiveRadiance += vec3(1.0, 0.26, 0.04)
          * (uHeat.x * (0.05 + 0.2 * swirl * swirl) + uHeat.y * crack * 0.7);
      }`,
      );
  };
  mat.customProgramCacheKey = () => 'land';
}

// 地表の点：原点のまわり (x, z) を、半径 R の球面の上に乗せる
function onSurface(x: number, z: number, lift = 0): { p: THREE.Vector3; n: THREE.Vector3 } {
  const n = new THREE.Vector3(x, R, z).normalize();
  return {
    p: n
      .clone()
      .multiplyScalar(R + lift)
      .add(new THREE.Vector3(0, -R, 0)),
    n,
  };
}

// 緯度 lat（度）の帯に、経度方向の縮みを打ち消した楕円を描く（正距円筒図法のテクスチャ）
function blob(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  fade: string,
) {
  const lat = Math.abs(90 - (y / 512) * 180);
  const sx = 1 / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  for (const dx of [-1024, 0, 1024]) {
    g.save();
    g.translate(x + dx, y);
    g.scale(sx, 1);
    const grd = g.createRadialGradient(0, 0, 0, 0, 0, r);
    grd.addColorStop(0, color);
    grd.addColorStop(1, fade);
    g.fillStyle = grd;
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
}

// 北の大陸の海岸線：北極からの角度（ラジアン）を経度 phi ごとに決める。
// 近景で見下ろす地表は北極のまわりにあるので、山並みのあたりから先に海が見える
function coastAt(phi: number): number {
  const deg =
    24 +
    3.2 * Math.sin(3 * phi + 0.7) +
    2.2 * Math.sin(5 * phi + 2.1) +
    1.2 * Math.sin(9 * phi + 4);
  return (deg * Math.PI) / 180;
}
// 地表の (x, z) が北の大陸の上にあるか。pad は海岸から離す距離
function onLand(x: number, z: number, pad = 0): boolean {
  const theta = Math.atan(Math.hypot(x, z) / R);
  // SphereGeometry の経度は (x, z) = (-cos, sin) の向きに進む
  return theta < coastAt(Math.atan2(z, -x)) - pad / R;
}

function planetTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = requireValue(c.getContext('2d'));
  g.fillStyle = '#1d4a80';
  g.fillRect(0, 0, 1024, 512);
  seedA = 4242;
  const land = (a = 1) => {
    const green = 90 + rnd() * 50;
    return [
      `rgba(${60 + rnd() * 40},${green},${40 + rnd() * 20},${a})`,
      `rgba(70,${green - 20},40,0)`,
    ];
  };
  // 北の大陸：地表のものが育つところ
  const row = (phi: number) => (coastAt(phi) / Math.PI) * 512;
  g.fillStyle = 'rgb(64,102,48)';
  g.beginPath();
  g.moveTo(0, 0);
  for (let i = 0; i <= 256; i++) g.lineTo(i * 4, row((i / 256) * Math.PI * 2));
  g.lineTo(1024, 0);
  g.fill();
  for (let i = 0; i < 60; i++) {
    const [a, b] = land(0.7);
    const x = rnd() * 1024;
    blob(g, x, rnd() * (row((x / 1024) * Math.PI * 2) - 12), 8 + rnd() * 14, a, b);
  }
  // 沖の小島
  for (let i = 0; i < 14; i++) {
    const [a, b] = land();
    const x = rnd() * 1024;
    blob(g, x, row((x / 1024) * Math.PI * 2) + 14 + rnd() * 30, 3 + rnd() * 6, a, b);
  }
  // ほかの大陸
  for (let k = 0; k < 8; k++) {
    const cx = rnd() * 1024;
    const cy = 170 + rnd() * 250;
    const blobs = 30 + Math.floor(rnd() * 40);
    for (let i = 0; i < blobs; i++) {
      const [a, b] = land();
      blob(g, cx + (rnd() - 0.5) * 260, cy + (rnd() - 0.5) * 120, 12 + rnd() * 34, a, b);
    }
    // 北の大陸の森や山脈と同じ色で、ほかの大陸にも森と山脈を描く。赤道に近いほど砂漠が出る
    const desert = 1 - Math.abs(cy - 256) / 90;
    for (let i = 0; i < 26; i++) {
      const x = cx + (rnd() - 0.5) * 180;
      const y = cy + (rnd() - 0.5) * 80;
      if (rnd() < desert) blob(g, x, y, 8 + rnd() * 16, '#b49a6acc', '#b49a6a00');
      else blob(g, x, y, 5 + rnd() * 12, '#2f5a2acc', '#2f5a2a00');
    }
    let mx = cx + (rnd() - 0.5) * 120;
    let my = cy + (rnd() - 0.5) * 50;
    let dir = rnd() * Math.PI * 2;
    for (let i = 0; i < 14; i++) {
      blob(g, mx, my, 4 + rnd() * 5, '#6a6a70dd', '#6a6a7000');
      dir += (rnd() - 0.5) * 0.6;
      mx += Math.cos(dir) * 7;
      my += Math.sin(dir) * 4;
    }
  }
  // 南極の氷
  const ice = g.createLinearGradient(0, 0, 0, 512);
  ice.addColorStop(0.92, 'rgba(240,250,255,0)');
  ice.addColorStop(1, 'rgba(240,250,255,0.9)');
  g.fillStyle = ice;
  g.fillRect(0, 0, 1024, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 縁の雲：引きはじめに、地表のものを置いた範囲の縁を覆う雲の帯（北極から 18〜40 度）
function veilTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = requireValue(c.getContext('2d'));
  seedA = 515;
  for (let i = 0; i < 900; i++) {
    const deg = 29 + (rnd() + rnd() + rnd() - 1.5) * 9;
    const y = (deg / 180) * 512;
    blob(
      g,
      rnd() * 1024,
      y,
      5 + rnd() * 9,
      `rgba(255,255,255,${0.2 + rnd() * 0.25})`,
      'rgba(255,255,255,0)',
    );
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 雲：白いまだらを、赤道のまわりと中緯度に多めに散らす
function cloudTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = requireValue(c.getContext('2d'));
  seedA = 777;
  for (let i = 0; i < 420; i++) {
    const band =
      rnd() < 0.5 ? 256 + (rnd() - 0.5) * 120 : rnd() < 0.5 ? 150 + rnd() * 60 : 300 + rnd() * 60;
    const y = rnd() < 0.25 ? 30 + rnd() * 450 : band;
    const x = rnd() * 1024;
    // 筋になった雲：小さな塊を横に並べる
    const n = 2 + Math.floor(rnd() * 5);
    const r = 6 + rnd() * 16;
    for (let j = 0; j < n; j++)
      blob(
        g,
        x + j * r * 0.9,
        y + (rnd() - 0.5) * r * 0.6,
        r * (0.6 + rnd() * 0.6),
        `rgba(255,255,255,${0.25 + rnd() * 0.3})`,
        'rgba(255,255,255,0)',
      );
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Grower {
  mesh: THREE.InstancedMesh;
  items: { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3; t: number }[];
  a: number;
  b: number;
  mode: 'scale' | 'rise';
  half: number; // 'rise' で地面から持ち上げる、形の下半分の高さ
  gone?: [number, number]; // この間で消えていく（森は村と都市に切り開かれる）
  last: number; // 前のフレームの育ち具合。変わらなければ並べ直さない
}

type Placed = { x: number; z: number; s: THREE.Vector3; lift: number; yaw?: number };

export class WorldView {
  group = new THREE.Group();
  private surface = new THREE.Group(); // 惑星と地表のもの
  private dust: THREE.Points;
  private dustMat: THREE.PointsMaterial;
  private dustP = { value: 0 };
  private time = { value: 0 };
  private land = { value: 0 };
  private planet: THREE.Mesh;
  private planetMat: THREE.MeshStandardMaterial;
  private sea: THREE.Mesh;
  private seaMat: THREE.MeshStandardMaterial;
  private clouds: THREE.Mesh;
  private cloudMat: THREE.MeshStandardMaterial;
  private veil: THREE.Mesh;
  private veilMat: THREE.MeshStandardMaterial;
  private rain: THREE.LineSegments;
  private rainP = { value: 0 };
  private heat = { value: new THREE.Vector2() };
  private atmo: THREE.Mesh;
  private moon: THREE.Mesh;
  private growers: Grower[] = [];
  private system = new THREE.Group(); // 恒星系
  private sunMat: THREE.SpriteMaterial;
  private sun: THREE.Sprite;
  private earthTilt: THREE.Quaternion; // 画面の縦から実際の自転軸への回転
  private orbitMats: THREE.LineBasicMaterial[] = []; // PLANETS の順
  private planets: {
    mesh: THREE.Mesh;
    mats: THREE.Material[];
    k: number;
    r: number;
    giant: boolean;
  }[] = [];
  private galaxy: THREE.Group;
  private galaxyMat!: THREE.PointsMaterial;
  private bulgeMat!: THREE.PointsMaterial;
  private haloMat!: THREE.SpriteMaterial;
  private core!: THREE.Sprite;
  private galaxyGrow = { value: 0 };
  private galaxyWind = { value: 0 };
  private webZoom = { value: 1 };
  private webGather = { value: 0 };
  private universe: THREE.Points;
  private hue = 0;
  private spin = 0;
  private orbitTurn = 0; // 公転を始めてから時間とともに回った角度
  private galaxyTurn = 0;

  constructor() {
    // 粒子と塵：進むほど多くの粒が現れ、降り積もって地表になる。position は降り積もる先
    seedA = 11;
    const pos = new Float32Array(DUST_N * 3);
    const fall = new Float32Array(DUST_N * 3); // 現れる進み具合、落ち始める高さ、揺れの位相
    for (let i = 0; i < DUST_N; i++) {
      const r = Math.sqrt(rnd()) * 58;
      const a = rnd() * Math.PI * 2;
      onSurface(Math.cos(a) * r, Math.sin(a) * r, 0.1).p.toArray(pos, i * 3);
      // 現れた粒の数は進み具合の1.6乗で増える
      fall.set(
        [0.04 + rnd() ** (1 / 1.6) * (DUST_FULL - 0.04), 5 + rnd() * 16, rnd() * 6.28],
        i * 3,
      );
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    dg.setAttribute('fall', new THREE.BufferAttribute(fall, 3));
    this.dustMat = new THREE.PointsMaterial({
      size: 0.8,
      map: glow,
      color: 0xffd38a,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    animatePoints(
      this.dustMat,
      'dust',
      { uP: this.dustP, uTime: this.time },
      'attribute vec3 fall; uniform float uP; uniform float uTime;',
      `float up = 1.0 - smoothstep(fall.x, fall.x + 1.1, uP);
      vGrow = smoothstep(fall.x, fall.x + 0.15, uP);
      transformed.y += up * (fall.y + sin(uTime * 0.5 + fall.z) * 0.8);
      transformed.x += up * sin(uTime * 0.23 + fall.z * 3.0) * 1.6;
      transformed.z += up * cos(uTime * 0.19 + fall.z * 5.0) * 1.6;`,
    );
    this.dust = new THREE.Points(dg, this.dustMat);
    this.dust.frustumCulled = false;

    // 惑星（最初は地表の一部だけが見える）。降り積もった塵はマグマの海になり、冷えて大地になる
    this.planetMat = new THREE.MeshStandardMaterial({
      color: 0x5a4636,
      roughness: 0.95,
      transparent: true,
    });
    growLand(this.planetMat, this.land, this.heat);
    this.planet = new THREE.Mesh(new THREE.SphereGeometry(R, 96, 64), this.planetMat);
    this.planet.position.y = -R;
    this.planet.renderOrder = -2; // 大地 → 海 → 塵の順に重ねる
    // 大陸と海の層：地表の上にフェードインする
    const seaTex = planetTexture();
    this.seaMat = new THREE.MeshStandardMaterial({
      map: seaTex,
      roughness: 0.6,
      metalness: 0.05,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.sea = new THREE.Mesh(new THREE.SphereGeometry(R + 0.08, 96, 64), this.seaMat);
    this.sea.position.y = -R;
    this.sea.renderOrder = -1;
    // 雲：引きはじめると地表を覆い、惑星のまわりをゆっくり流れる
    this.cloudMat = new THREE.MeshStandardMaterial({
      map: cloudTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      roughness: 1,
    });
    this.clouds = new THREE.Mesh(new THREE.SphereGeometry(R * 1.02, 64, 32), this.cloudMat);
    this.clouds.position.y = -R;
    this.veilMat = new THREE.MeshStandardMaterial({
      map: veilTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      roughness: 1,
    });
    this.veil = new THREE.Mesh(new THREE.SphereGeometry(R * 1.03, 64, 48), this.veilMat);
    this.veil.position.y = -R;
    this.atmo = new THREE.Mesh(
      new THREE.SphereGeometry(R * 1.06, 64, 32),
      new THREE.MeshBasicMaterial({
        color: 0x88ccff,
        transparent: true,
        opacity: 0,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    );
    this.atmo.position.y = -R;
    this.moon = new THREE.Mesh(
      new THREE.SphereGeometry(R * 0.22, 32, 16),
      new THREE.MeshStandardMaterial({ color: 0xaaaaaa, transparent: true, opacity: 0 }),
    );
    this.moon.position.set(R * 2.2, -R * 0.6, R * 0.6);
    this.rain = makeRain(this.time, this.rainP);
    this.surface.add(
      this.planet,
      this.sea,
      this.clouds,
      this.veil,
      this.atmo,
      this.moon,
      this.dust,
      this.rain,
    );

    // 水の通り道：雨が湖にたまり、川になって外の海へ流れる
    const lakes: { x: number; z: number; r: number; w: number }[] = [];
    const river: { x: number; z: number; w: number; yaw: number }[] = [];
    for (let k = 0; k < 5; k++) {
      let a = (k / 5) * Math.PI * 2 + rnd() * 0.8;
      let r = 16 + rnd() * 5;
      let x = Math.cos(a) * r;
      let z = Math.sin(a) * r;
      lakes.push({ x, z, r: 2 + rnd() * 1.6, w: 0.6 + rnd() * 0.4 });
      while (onLand(x, z) && r < 60) {
        a += (rnd() - 0.5) * 0.55;
        const dx = Math.cos(a) * RIVER_STEP;
        const dz = Math.sin(a) * RIVER_STEP;
        river.push({
          x: x + dx / 2,
          z: z + dz / 2,
          w: 0.45 + (r - 16) * 0.025,
          yaw: Math.atan2(dx, dz),
        });
        x += dx;
        z += dz;
        // 外へ向かう向きに少し引き戻す
        a = Math.atan2(z, x) * 0.3 + a * 0.7;
        r = Math.hypot(x, z);
      }
    }
    for (let k = 0; k < 6; k++) {
      const a = rnd() * Math.PI * 2;
      const r = 20 + rnd() * 14;
      const l = {
        x: Math.cos(a) * r,
        z: Math.sin(a) * r,
        r: 1.4 + rnd() * 2.6,
        w: 0.5 + rnd() * 0.5,
      };
      if (onLand(l.x, l.z, l.r + 1)) lakes.push(l);
    }
    const wet = (x: number, z: number, pad: number) =>
      lakes.some((l) => Math.hypot(x - l.x, z - l.z) < l.r + pad) ||
      river.some((s) => Math.hypot(x - s.x, z - s.z) < s.w + pad);
    // 水のない場所を、中心からの距離 r0〜r1 で探す
    const dry = (r0: number, r1: number, pad: number) => {
      for (;;) {
        const r = r0 + Math.sqrt(rnd()) * (r1 - r0);
        const a = rnd() * Math.PI * 2;
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        if (onLand(x, z, pad) && !wet(x, z, pad)) return { x, z };
      }
    };

    // 地表に増えていくもの
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x8a7a66,
      roughness: 0.9,
      flatShading: true,
    });
    this.addGrower(new THREE.DodecahedronGeometry(0.6, 0), rockMat, 320, 3.4, 5, 'scale', () => {
      const big = 0.4 + rnd() ** 2 * 3;
      return {
        ...dry(3, 39, 0.8),
        s: new THREE.Vector3(big, big * (0.5 + rnd() * 0.6), big),
        lift: 0,
      };
    });
    const water = new THREE.MeshStandardMaterial({
      color: 0x2f6aa8,
      roughness: 0.15,
      metalness: 0.2,
    });
    this.addGrower(
      new THREE.CylinderGeometry(1, 1, 0.06, 20),
      water,
      lakes.length,
      4.9,
      5.8,
      'scale',
      (i) => {
        const l = lakes[i];
        return { x: l.x, z: l.z, s: new THREE.Vector3(l.r, 1, l.r * l.w), lift: 0.04 };
      },
    );
    this.addGrower(
      new THREE.BoxGeometry(1, 0.06, RIVER_STEP * 1.15),
      water,
      river.length,
      5.1,
      6,
      'scale',
      (i) => {
        const s = river[i];
        return { x: s.x, z: s.z, s: new THREE.Vector3(s.w, 1, 1), lift: 0.04, yaw: s.yaw };
      },
    );
    const leaf = new THREE.MeshStandardMaterial({
      color: 0x2f5a2a,
      roughness: 0.9,
      flatShading: true,
    });
    const tree = () => {
      const h = 0.7 + rnd() * 0.7;
      return new THREE.Vector3(0.8 + rnd() * 0.4, h, 0.8 + rnd() * 0.4);
    };
    // 真ん中の森は、村と都市ができると切り開かれる
    const treeGeo = new THREE.ConeGeometry(0.8, 2.6, 6);
    this.addGrower(
      treeGeo,
      leaf,
      160,
      5.9,
      6.8,
      'rise',
      () => ({ ...dry(2, 16, 0.8), s: tree(), lift: 0 }),
      [8.8, 10.4],
    );
    this.addGrower(treeGeo, leaf, 520, 6, 7, 'rise', () => ({
      ...dry(16, 46, 0.8),
      s: tree(),
      lift: 0,
    }));
    const mount = new THREE.MeshStandardMaterial({ color: 0x6a6a70, flatShading: true });
    this.addGrower(new THREE.ConeGeometry(3, 6, 5), mount, 70, 6.9, 8, 'rise', () => ({
      ...dry(18, 44, 3),
      s: new THREE.Vector3(0.6 + rnd() * 0.8, 0.4 + rnd() * 0.9, 0.6 + rnd() * 0.8),
      lift: 0,
    }));
    const wall = new THREE.MeshStandardMaterial({
      color: 0xd8c8a8,
      emissive: 0xffaa55,
      emissiveIntensity: 0.25,
    });
    this.addGrower(new THREE.BoxGeometry(1, 0.8, 1), wall, 140, 8.9, 10, 'scale', () => ({
      ...dry(2, 16, 0.8),
      s: new THREE.Vector3(1, 1, 1),
      lift: 0.4,
    }));
    const tower = new THREE.MeshStandardMaterial({
      color: 0x4a5060,
      emissive: 0xffd080,
      emissiveIntensity: 0.3,
      roughness: 0.6,
    });
    this.addGrower(new THREE.BoxGeometry(1, 1, 1), tower, 220, 9.9, 11, 'rise', (i) => {
      const gx = (i % 15) - 7;
      const gz = Math.floor(i / 15) - 7;
      const d = Math.hypot(gx, gz);
      const h = Math.max(0.6, 9 - d) * (0.4 + rnd());
      return { x: gx * 1.5 + 0.3, z: gz * 1.5 + 0.3, s: new THREE.Vector3(1.05, h, 1.05), lift: 0 };
    });
    this.paintGrowers(seaTex);

    // 恒星系：地球のほかの惑星と、太陽と軌道
    this.sunMat = new THREE.SpriteMaterial({
      map: glow,
      color: 0xffcc66,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sun = new THREE.Sprite(this.sunMat);
    this.system.add(this.sun);
    this.system.quaternion.copy(eclipticInGalaxy(SUN_ANGLE));
    this.earthTilt = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      earthAxis().applyQuaternion(this.system.quaternion),
    );
    PLANETS.forEach((pl, k) => {
      const lm = new THREE.LineBasicMaterial({
        color: 0x9a90c0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      this.orbitMats.push(lm);
      const path = Array.from({ length: 512 }, (_, j) =>
        orbitPoint(pl, (j / 512) * Math.PI * 2).multiplyScalar(AU),
      );
      this.system.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(path), lm));
      if (k === EARTH) return;
      const r = R * pl.size ** 0.8;
      const mesh = new THREE.Mesh<THREE.SphereGeometry, THREE.Material>(
        new THREE.SphereGeometry(r, 32, 20),
      );
      mesh.material = sunlit(pl.color, mesh.position);
      const mats: THREE.Material[] = [mesh.material];
      if (pl.name === '土星') {
        const rm = new THREE.MeshBasicMaterial({
          color: 0xc8b488,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        mats.push(rm);
        // C 環の内側から A 環の外側まで（出典は docs/astronomical-data.md）
        const ring = new THREE.Mesh(new THREE.RingGeometry(r * 1.24, r * 2.27, 64), rm);
        ring.rotation.x = -Math.PI / 2 + (26.73 * Math.PI) / 180;
        mesh.add(ring);
      }
      this.planets.push({ mesh, mats, k, r, giant: k > EARTH + 1 });
      this.system.add(mesh);
    });

    // 銀河と宇宙
    this.galaxy = this.makeGalaxy();
    this.universe = this.makeUniverse();
    this.group.add(this.surface, this.system, this.galaxy, this.universe);
    this.apply(0, 0);
  }

  private addGrower(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    n: number,
    a: number,
    b: number,
    mode: 'scale' | 'rise',
    f: (i: number) => Placed,
    gone?: [number, number],
  ) {
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.frustumCulled = false;
    const items: Grower['items'] = [];
    for (let i = 0; i < n; i++) {
      const it = f(i);
      const { p, n: nn } = onSurface(it.x, it.z, it.lift);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), nn);
      const yaw = it.yaw ?? rnd() * 6.28;
      q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw));
      items.push({ p, q, s: it.s, t: rnd() });
    }
    // 内側から先に育つように、しきい値を距離順に並べ替える
    const order = items
      .map((it, i) => [it.p.x * it.p.x + it.p.z * it.p.z + Math.random() * 40, i])
      .sort((x, y) => x[0] - y[0]);
    order.forEach(([, i], k) => {
      items[i].t = k / n;
    });
    geo.computeBoundingBox();
    const box = requireValue(geo.boundingBox);
    this.growers.push({ mesh, items, a, b, mode, half: -box.min.y, gone, last: -1 });
    this.surface.add(mesh);
  }

  // 地表のものを、惑星のテクスチャに同じ色の点として描き込む。
  // 引いて物が見えなくなっても、森や山や街の色が地表に残る（切り開かれる森は描かない）
  private paintGrowers(tex: THREE.CanvasTexture) {
    const g = requireValue((tex.image as HTMLCanvasElement).getContext('2d'));
    const px = 512 / (Math.PI * R); // 地表の長さ 1 がテクスチャの縦の何ピクセルか
    for (const gr of this.growers) {
      if (gr.gone) continue;
      const hex = (gr.mesh.material as THREE.MeshStandardMaterial).color.getHexString();
      const box = requireValue(gr.mesh.geometry.boundingBox);
      const foot = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
      for (const it of gr.items) {
        const theta = Math.atan2(Math.hypot(it.p.x, it.p.z), it.p.y + R);
        const u = Math.atan2(it.p.z, -it.p.x) / (Math.PI * 2);
        const r = Math.max(1.5, foot * Math.max(it.s.x, it.s.z) * px * 1.3);
        blob(g, (u - Math.floor(u)) * 1024, (theta / Math.PI) * 512, r, `#${hex}e0`, `#${hex}00`);
      }
    }
    tex.needsUpdate = true;
  }

  // 銀河の中の点（回る前）。腕は太陽系のところを支点にして巻く。頂点シェーダーと同じ式
  private armPoint(t: number, wind: number): THREE.Vector3 {
    const a = SUN_ANGLE - (t - SUN_T) * 5 * wind;
    return new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(t * GALAXY_R);
  }

  private makeGalaxy(): THREE.Group {
    seedA = 99;
    const galaxy = galaxyArms();
    const group = new THREE.Group();
    const points = (n: number, size: number, f: (i: number, c: THREE.Color) => THREE.Vector3) => {
      const pos = new Float32Array(n * 3);
      const col = new Float32Array(n * 3);
      const c = new THREE.Color();
      for (let i = 0; i < n; i++) {
        f(i, c).toArray(pos, i * 3);
        c.toArray(col, i * 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const m = new THREE.PointsMaterial({
        size,
        map: glow,
        vertexColors: true,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const p = new THREE.Points(g, m);
      p.frustumCulled = false;
      group.add(p);
      return { g, m };
    };
    const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.732; // 標準偏差 1

    // 腕と円盤の星を1つずつ作る。position は (中心からの比, 厚みの方向, 腕の中での角度のずれ)
    type Star = { t: number; y: number; off: number; own: number; arm: ArmSpec | null; sz: number };
    const stars: Star[] = [];
    const c0 = new THREE.Color();
    const colors: number[] = [];
    galaxy.forEach((a, k) => {
      const own = k === 0 ? 1 : 0;
      // 星の生まれる塊。腕にそって点々と並ぶ
      const clumps = Array.from({ length: Math.max(3, Math.round(a.n / 200)) }, () => ({
        t: a.from + (a.to - a.from) * rnd(),
        off: gauss() * 0.6,
      }));
      for (let i = 0; i < a.n; i++) {
        const inClump = rnd() < GALAXY_CLUMP;
        let t: number;
        let off: number;
        if (inClump) {
          const cl = clumps[Math.floor(rnd() * clumps.length)];
          t = cl.t + gauss() * 0.01;
          off = cl.off + gauss() * 0.3;
        } else {
          t = a.from + (a.to - a.from) * rnd() ** 0.9;
          off = gauss();
          if (off < 0) off *= 0.6; // 腕の内側の縁はくっきり、外側はぼんやり
        }
        t = Math.max(0.04, t);
        // 腕の太さは中心からの距離によらずほぼ同じにする
        off *= (a.width / Math.max(t, 0.1)) * (1 + 0.35 * Math.sin(t * 23 + k * 2));
        // 腕の端は薄れる
        const taper = Math.max(0, Math.min(1, (t - a.from) / 0.08, (a.to - t) / 0.15)) * a.bright;
        if (inClump) {
          if (rnd() < 0.5) c0.setHSL(0.93 + rnd() * 0.04, 0.7, 0.45 + rnd() * 0.1);
          else c0.setHSL(0.58 + rnd() * 0.04, 0.75, 0.55 + rnd() * 0.15);
        } else if (rnd() > (t - 0.08) / 0.3) {
          c0.setHSL(0.08 + rnd() * 0.05, 0.6, 0.5 + rnd() * 0.25); // 内側は年老いた星で黄色い
        } else {
          c0.setHSL(0.57 + rnd() * 0.08, 0.5, 0.5 + rnd() * 0.35);
        }
        c0.multiplyScalar(0.25 + 0.75 * taper);
        colors.push(c0.r, c0.g, c0.b);
        stars.push({
          t,
          y: gauss() * (inClump ? 0.3 : 0.55 - 0.3 * t),
          off,
          own,
          arm: a,
          sz: inClump ? 0.7 + rnd() * 0.5 : 0.5 + rnd() ** 6 * 1.6,
        });
      }
    });
    // 腕のあいだにも広がる、指数関数的に薄れる円盤
    for (let i = 0; i < GALAXY_DISK; i++) {
      let t = 2;
      while (t > 1.15) t = 0.05 - Math.log(1 - rnd()) * 0.3;
      c0.setHSL(0.08 + rnd() * 0.06, 0.35, 0.22 + rnd() * 0.22);
      colors.push(c0.r, c0.g, c0.b);
      stars.push({
        t,
        y: gauss() * 0.5,
        off: (rnd() * 2 - 1) * Math.PI,
        own: 0,
        arm: null,
        sz: 0.45 + rnd() * 0.3,
      });
    }
    const n = stars.length;
    const arm = new Float32Array(n * 4); // 太陽系の腕か、現れる順の乱れ、腕の向き、巻きの強さ
    const sz = new Float32Array(n);
    const arms = points(n, 0.9, (i, c) => {
      const s = stars[i];
      arm.set([s.own, rnd(), s.arm?.phase ?? 0, s.arm?.wind ?? 1], i * 4);
      sz[i] = s.sz;
      c.setRGB(colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2]);
      return new THREE.Vector3(s.t, s.y, s.off);
    });
    arms.g.setAttribute('arm', new THREE.BufferAttribute(arm, 4));
    arms.g.setAttribute('sz', new THREE.BufferAttribute(sz, 1));
    this.galaxyMat = arms.m;
    animatePoints(
      arms.m,
      'galaxy',
      { uGrow: this.galaxyGrow, uWind: this.galaxyWind },
      'attribute vec4 arm; attribute float sz; uniform float uGrow; uniform float uWind;',
      // 太陽系のある腕は太陽系から両側へ伸び、中心に届くと、残りの腕が中心から外へ伸びる。
      // 腕はところどころでうねる（太陽系のところではうねらない）
      `float own = arm.x;
      float from = own * ${SUN_T.toFixed(3)};
      float wait = mix(0.36 + 0.2 * position.x, 0.5 * abs(position.x - from), own) + 0.14 * arm.y;
      vGrow = smoothstep(wait, wait + 0.3, uGrow);
      float t = mix(from, position.x, vGrow);
      float ang = ${SUN_ANGLE.toFixed(3)} + arm.z
        - (t - ${SUN_T.toFixed(3)}) * 5.0 * uWind * arm.w
        + ${GALAXY_WOBBLE.toFixed(3)} * uWind * sin((t - ${SUN_T.toFixed(3)}) * 9.0 + arm.z * 3.0)
        + position.z * (0.25 + 0.75 * vGrow);
      transformed = vec3(cos(ang) * t * ${GALAXY_R.toFixed(1)}, position.y, sin(ang) * t * ${GALAXY_R.toFixed(1)});`,
      'size * sz',
    );

    // バルジ
    this.bulgeMat = points(BULGE_N, 0.9, (_, c) => {
      c.setHSL(0.08 + rnd() * 0.06, 0.8, 0.5 + rnd() * 0.25);
      return new THREE.Vector3(gauss() * BULGE_R, gauss() * BULGE_R * 0.65, gauss() * BULGE_R);
    }).m;
    const light = (color: number, w: number, h: number) => {
      const m = new THREE.SpriteMaterial({
        map: glow,
        color,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(m);
      sprite.scale.set(w, h, 1);
      group.add(sprite);
      return sprite;
    };
    this.haloMat = light(0xffb870, 24, 15).material;
    this.core = light(0xffe2b0, 9, 6.5);
    return group;
  }

  private makeUniverse(): THREE.Points {
    seedA = 123;
    const web = makeWeb(WEB, rnd);
    const col = new Float32Array(WEB.n * 3);
    const look = new Float32Array(WEB.n * 2); // 明るさ、現れる順の乱れ
    const c = new THREE.Color();
    const warm = new THREE.Color();
    for (let i = 0; i < WEB.n; i++) {
      // 結び目ほど明るい暖色、フィラメントは青紫
      const k = web.node[i];
      c.setHSL(0.64 + rnd() * 0.12, 0.55, 0.6 + rnd() * 0.2);
      c.lerp(warm.setHSL(0.07 + rnd() * 0.05, 0.85, 0.68), k * 0.85);
      c.toArray(col, i * 3);
      const bright = (0.6 + 0.3 * rnd() + 0.2 * k) * (1 - 0.6 * web.field[i]);
      look.set([i === 0 ? 1 : bright, rnd()], i * 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(web.to, 3));
    g.setAttribute('from', new THREE.BufferAttribute(web.from, 3));
    g.setAttribute('look', new THREE.BufferAttribute(look, 2));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.PointsMaterial({
      size: WEB_SIZE,
      map: glow,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    animatePoints(
      m,
      'web',
      { uZoom: this.webZoom, uGather: this.webGather },
      'attribute vec3 from; attribute vec2 look; uniform float uZoom; uniform float uGather;',
      // 私たちの銀河のまわりから外へ、散らばった銀河がフィラメントに集まっていく。
      // 引く途中で雲海の上や画面の外へはみ出す粒は、縁でぼかして隠す
      `float wait = 0.5 * min(1.0, length(position.xz) / ${WEB.radius.toFixed(1)}) + 0.1 * look.y;
      float pulled = smoothstep(wait, wait + 0.4, uGather);
      transformed = mix(from, position, pulled) * uZoom;
      vGrow = look.x * (0.45 + 0.55 * pulled)
        * (1.0 - smoothstep(${(WEB.half - 4).toFixed(1)}, ${(WEB.half + 1).toFixed(1)}, abs(transformed.y)))
        * (1.0 - smoothstep(${(WEB.radius * 0.65).toFixed(1)}, ${WEB.radius.toFixed(1)}, length(transformed.xz)));`,
    );
    const p = new THREE.Points(g, m);
    p.frustumCulled = false;
    return p;
  }

  // 地表に増えていくもの。引いていくと地面へ沈み、テクスチャに描いた同じ色に置き換わる
  private growSurface(p: number, scale: number) {
    const o = new THREE.Object3D();
    const up = new THREE.Vector3();
    const flat = sm(scale, SINK[0], SINK[1]);
    for (const g of this.growers) {
      const prog = flat > 0 ? sm(p, g.a, g.b) * (g.gone ? 1 - sm(p, g.gone[0], g.gone[1]) : 1) : 0;
      // 育ち具合と沈み具合が前のフレームと同じなら、並べ直さない
      const key = prog + flat * 2;
      if (key === g.last) continue;
      g.last = key;
      let n = 0;
      for (const it of g.items) {
        const k = Math.max(0, Math.min(1, (prog - it.t) * 6));
        if (k <= 0) continue;
        o.position.copy(it.p);
        o.quaternion.copy(it.q);
        // 'scale' は全体が大きくなり、'rise' は地面から伸びる。どちらも flat の分だけ低くなる
        const rise = g.mode === 'rise';
        const h = it.s.y * k;
        if (rise) o.scale.set(it.s.x, h * flat, it.s.z);
        else
          o.scale
            .copy(it.s)
            .multiplyScalar(k)
            .setY(h * flat);
        // 'rise' は底を地面に合わせる。'scale' はもとの置き場所から、低くなった分だけ下げる
        o.position.add(up.set(0, g.half * (h * flat - (rise ? 0 : h)), 0).applyQuaternion(it.q));
        o.updateMatrix();
        g.mesh.setMatrixAt(n++, o.matrix);
      }
      g.mesh.count = n;
      g.mesh.instanceMatrix.needsUpdate = true;
      g.mesh.visible = n > 0;
    }
  }

  // p: 層の中での進み具合（0〜12）。値が下がれば世界も逆にたどって崩れていく。
  update(p: number, hue: number, dt: number, paused: boolean) {
    if (!paused) {
      this.spin += dt;
      this.time.value = this.spin;
      const q = p - CLOUD;
      // 公転はゆっくり始まる。まだ始まっていない段階では、始まる位置に戻しておく
      // 外惑星まで引くと、遅い公転も見えるように時間を早送りする
      const rate = EARTH_SPEED * sm(q, 1.6, 2.4) * (1 + (TIME_LAPSE - 1) * sm(q, 2.4, 2.85));
      this.orbitTurn = q < 1.6 ? 0 : this.orbitTurn + dt * rate;
      this.galaxyTurn = q < 2.8 ? 0 : this.galaxyTurn + dt * GALAXY_SPEED * sm(q, 2.8, 3.6);
    }
    this.apply(p, hue);
  }

  private apply(p: number, hue: number) {
    if (hue !== this.hue) {
      this.hue = hue;
      this.dustMat.color.setHex(0xffd38a).offsetHSL(hue, 0, 0);
    }
    // 粒子が増えながら降りて塵になり、積もったところから赤く溶けた大地が広がって冷えていく
    this.dustP.value = p;
    this.dustMat.opacity = (0.55 + sm(p, 0, 1) * 0.35) * (1 - sm(p, 2.3, 3.3));
    this.dust.visible = p > 0 && this.dustMat.opacity > 0.01;
    this.land.value = Math.max(0, Math.min(1, (p - 1) / 1.9));
    const opaque = this.land.value >= 1;
    if (this.planetMat.transparent === opaque) {
      this.planetMat.transparent = !opaque;
      this.planetMat.needsUpdate = true;
    }
    this.planet.visible = this.land.value > 0;
    this.heat.value.set(
      sm(p, 1.3, 2.2) * (1 - sm(p, 2.5, 3.1)),
      sm(p, 1.5, 2.3) * (1 - sm(p, 2.7, 3.5)),
    );
    // 黒い溶岩 → 土の色 → 雨のあと緑の大地 → 大陸と海
    const cool = sm(p, 2.6, 3.8);
    const life = sm(p, 5.5, 7);
    this.planetMat.color
      .setRGB(
        0.14 + 0.21 * cool - 0.1 * life,
        0.1 + 0.17 * cool + 0.13 * life,
        0.09 + 0.12 * cool - 0.02 * life,
      )
      .offsetHSL(hue, 0, 0);
    this.rainP.value = sm(p, 4.5, 5) * (1 - sm(p, 5.8, 6.4));
    this.rain.visible = this.rainP.value > 0.01;
    this.seaMat.opacity = sm(p, 7.7, 8.8);
    this.sea.visible = this.seaMat.opacity > 0.01;
    const q = p - CLOUD;
    // 引いていく：雲 → 惑星 → 恒星系 → 銀河 → 宇宙
    // z は対数で表したカメラの引き具合。1 引くごとにおよそ 1/4 になる
    // 恒星系では、内惑星の軌道が収まるところから海王星の軌道が収まるところまで引く
    const z =
      sm(q, 0, 1.6) * 1.6 + sm(q, 1.6, 2.3) * 1.5 + sm(q, 2.4, 2.85) * 2.04 + sm(q, 2.9, 3.4) * 1.3;
    const out = sm(q, 3.9, 4.45); // 銀河が1つの粒になるまで引く
    const scale = 0.25 ** z;
    // 惑星の中心が、引くほど画面の中央（原点の少し上）に来る
    const centerUp = sm(q, 0, 1.6);
    this.surface.scale.setScalar(scale);
    this.growSurface(p, scale);

    // 太陽系の銀河での位置。画面の中心は太陽系から銀河の中心へ移り、太陽系は公転を始める
    const gal = Math.max(0, Math.min(1, (q - 2.95) / 0.85));
    const galScale = (1.2 + 1.4 * (1 - sm(q, 2.9, 3.8))) * 0.25 ** (out * GALAXY_OUT);
    const wind = 0.35 + 0.65 * sm(q, 3, 3.85);
    const galTurn = -(this.galaxyTurn + sm(q, 2.95, 3.85) * 0.9);
    const toCore = sm(q, 2.95, 3.65);
    const sunPos = this.armPoint(SUN_T, wind)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), galTurn)
      .multiplyScalar(galScale);
    const focus = sunPos.clone().multiplyScalar(toCore);
    this.galaxy.position.copy(sunPos).multiplyScalar(toCore - 1);

    // 地球の軌道での位置。画面の中心は地球から太陽へ移り、地球は公転を始める
    const toSun = sm(q, 1.65, 2.3);
    const turn = START_TURN + this.orbitTurn + sm(q, 1.65, 2.4) * 1.2;
    const earth = planetAt(PLANETS[EARTH], turn)
      .applyQuaternion(this.system.quaternion)
      .multiplyScalar(AU * scale);
    this.system.position
      .copy(earth)
      .multiplyScalar(toSun - 1)
      .add(focus);
    this.surface.position.copy(earth).multiplyScalar(toSun).add(focus);
    const lift = CENTER_Y + SYSTEM_LIFT * (toSun - sm(q, 2.95, 3.4));
    this.surface.position.y += R * scale * centerUp + lift * centerUp;
    this.system.position.y += lift;
    this.galaxy.position.y = CENTER_Y;
    const shown = 1 - sm(q, 2.9, 3.25);
    for (const pl of this.planets) {
      planetAt(PLANETS[pl.k], turn, pl.mesh.position).multiplyScalar(AU);
      // 外惑星は、海王星の軌道まで引いても見える大きさを保つ
      pl.mesh.scale.setScalar(pl.giant ? Math.max(1, 0.42 / (pl.r * scale)) : 1);
      const o = (pl.giant ? sm(q, 2.4, 2.6) : sm(q, 1.6, 2.2)) * shown;
      for (const m of pl.mats) m.opacity = o;
      pl.mesh.visible = o > 0.01;
    }
    // 地球は公転を始めながら、自転軸を実際の向きへゆっくり傾ける。中心の位置は変えない
    const up = new THREE.Vector3(0, 1, 0);
    const tilt = new THREE.Quaternion().slerp(this.earthTilt, sm(q, 1.5, 2.5));
    this.surface.quaternion.setFromAxisAngle(up, this.spin * 0.02 * centerUp).premultiply(tilt);
    this.surface.position.addScaledVector(up.clone().applyQuaternion(tilt).sub(up), R * scale);
    // 雲は都市の上に湧き、引いていくと惑星を包む。地表より少しだけ速く流れる
    this.cloudMat.opacity = sm(q, 0.1, 0.9) * 0.9;
    this.clouds.visible = this.cloudMat.opacity > 0.01;
    this.clouds.rotation.y = this.spin * 0.008;
    // 縁の雲は地表のものが沈みきるまで残り、惑星になると晴れる
    this.veilMat.opacity = sm(q, 0, 0.5) * (1 - sm(q, 1.1, 1.7)) * 0.8;
    this.veil.visible = this.veilMat.opacity > 0.01;
    this.veil.rotation.y = this.spin * 0.005;
    (this.atmo.material as THREE.MeshBasicMaterial).opacity = sm(q, 0.6, 1.4) * 0.18;
    (this.moon.material as THREE.MeshStandardMaterial).opacity = sm(q, 0.8, 1.6);
    this.moon.visible = (this.moon.material as THREE.MeshStandardMaterial).opacity > 0.01;
    // 恒星系
    const sys = sm(q, 1.6, 2.4);
    const away = 1 - sm(q, 3.9, 4.15);
    this.system.visible = sys > 0.01 && away > 0.01;
    this.system.scale.setScalar(scale);
    this.sunMat.opacity = sys * away;
    // 小さくなっても、腕の中の1つの星として見える大きさを保つ
    this.sun.scale.setScalar(Math.max(R * 5, (1.6 + 0.8 * sm(q, 2.9, 3.3)) / scale));
    // 軌道の線は、画面に収まる大きさまで縮むにつれて現れる
    this.orbitMats.forEach((m, k) => {
      m.opacity = sys * 0.5 * shown * (1 - sm(PLANETS[k].a * AU * scale, 50, 110));
    });
    // 地球も恒星系と一緒に小さくなり、太陽のまわりの一点になる
    this.surface.visible = scale * R > 0.06 || q < 2;
    // 銀河：太陽系から腕が伸び、最後にバルジが光り始める
    const galFade = 1 - sm(out, 0.5, 0.95);
    const bulge = sm(q, 3.35, 3.85);
    this.galaxyGrow.value = gal;
    this.galaxyWind.value = wind;
    this.galaxyMat.opacity = 0.9 * galFade;
    this.bulgeMat.opacity = bulge * 0.7 * galFade;
    this.haloMat.opacity = bulge * 0.3 * galFade;
    this.core.material.opacity = bulge;
    // 縮むにつれて粒も小さくし、光が固まって白く飛ばないようにする
    this.galaxyMat.size = this.bulgeMat.size = 0.9 * Math.min(1, galScale * 1.4);
    // 縮みきった銀河は、網目の中の1つの光として残る
    const core = Math.max(1, 1.5 / (9 * galScale));
    this.core.scale.set(9 * core, 6.5 * core + 2.5 * core * out, 1);
    this.galaxy.visible = gal > 0;
    this.galaxy.scale.setScalar(galScale);
    this.galaxy.rotation.y = galTurn;
    // 宇宙：銀河と同じ割合で縮みながら周りの銀河が現れ、網目に集まる
    const um = this.universe.material as THREE.PointsMaterial;
    um.opacity = sm(q, 4, 4.3);
    this.universe.visible = um.opacity > 0.01;
    this.webZoom.value = 0.25 ** ((out - 1) * GALAXY_OUT) * (1 + 0.5 * (1 - sm(q, 4.4, 5)));
    this.webGather.value = sm(q, 4.2, 4.85);
    this.universe.position.y = CENTER_Y;
    this.universe.rotation.y = this.spin * 0.012;
  }
}
