// 太陽系の惑星の軌道。J2000.0 の軌道要素によるケプラー運動
// 数値の出典は docs/astronomical-data.md
import * as THREE from 'three';

export interface Planet {
  name: string;
  a: number; // 軌道長半径（au）
  e: number; // 離心率
  i: number; // 軌道傾斜角（度）
  L: number; // 平均黄経（度）
  peri: number; // 近日点黄経（度）
  node: number; // 昇交点黄経（度）
  size: number; // 半径（地球を 1 とする）
  color: number;
}

// 出典: NASA JPL, Approximate Positions of the Planets（1800〜2050 年の表）
export const PLANETS: Planet[] = [
  [
    '水星',
    0.38709927,
    0.20563593,
    7.00497902,
    252.2503235,
    77.45779628,
    48.33076593,
    0.383,
    0xa89888,
  ],
  [
    '金星',
    0.72333566,
    0.00677672,
    3.39467605,
    181.9790995,
    131.60246718,
    76.67984255,
    0.949,
    0xe8cf98,
  ],
  ['地球', 1.00000261, 0.01671123, 0, 100.46457166, 102.93768193, 0, 1, 0x3a6ab0],
  [
    '火星',
    1.52371034,
    0.0933941,
    1.84969142,
    -4.55343205,
    -23.94362959,
    49.55953891,
    0.532,
    0xc8603a,
  ],
  [
    '木星',
    5.202887,
    0.04838624,
    1.30439695,
    34.39644051,
    14.72847983,
    100.47390909,
    11.21,
    0xd8b08a,
  ],
  [
    '土星',
    9.53667594,
    0.05386179,
    2.48599187,
    49.95424423,
    92.59887831,
    113.66242448,
    9.45,
    0xe6d09a,
  ],
  [
    '天王星',
    19.18916464,
    0.04725744,
    0.77263783,
    313.23810451,
    170.9542763,
    74.01692503,
    4.01,
    0x9adbe0,
  ],
  [
    '海王星',
    30.06992276,
    0.00859048,
    1.77004347,
    -55.12002969,
    44.96476227,
    131.78422574,
    3.88,
    0x4a70e0,
  ],
].map(([name, a, e, i, L, peri, node, size, color]) => ({
  name,
  a,
  e,
  i,
  L,
  peri,
  node,
  size,
  color,
})) as Planet[];

export const EARTH = 2;
const OBLIQUITY = 23.4393; // 地球の赤道傾斜角（度、J2000.0）

const RAD = Math.PI / 180;

// 平均近点角 M から離心近点角を求める（ケプラー方程式）
export function solveKepler(M: number, e: number): number {
  const m = M % (Math.PI * 2);
  let E = m + e * Math.sin(m);
  for (let k = 0; k < 5; k++) E -= (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
  return E;
}

// 離心近点角 E のときの日心位置（au）。黄道面を XZ 平面、黄道の北を +Y とし、公転は北から見て反時計回り
export function orbitPoint(p: Planet, E: number, out = new THREE.Vector3()): THREE.Vector3 {
  const x = p.a * (Math.cos(E) - p.e);
  const y = p.a * Math.sqrt(1 - p.e * p.e) * Math.sin(E);
  const w = (p.peri - p.node) * RAD;
  const n = p.node * RAD;
  const u = x * Math.cos(w) - y * Math.sin(w);
  const v = x * Math.sin(w) + y * Math.cos(w);
  const vi = v * Math.cos(p.i * RAD);
  return out.set(
    u * Math.cos(n) - vi * Math.sin(n),
    v * Math.sin(p.i * RAD),
    -(u * Math.sin(n) + vi * Math.cos(n)),
  );
}

// J2000.0 から、地球が平均して turn ラジアン公転しただけの時間がたったときの日心位置（au）
export function planetAt(p: Planet, turn: number, out?: THREE.Vector3): THREE.Vector3 {
  const M = (p.L - p.peri) * RAD + turn * (PLANETS[EARTH].a / p.a) ** 1.5;
  return orbitPoint(p, solveKepler(M, p.e), out);
}

// 地球の自転軸の北の向き（黄道座標。黄経 90 度の側に傾き、公転しても向きは変わらない）
export function earthAxis(): THREE.Vector3 {
  return new THREE.Vector3(0, Math.cos(OBLIQUITY * RAD), -Math.sin(OBLIQUITY * RAD));
}

// 銀経・銀緯（度）の向き。銀河の北を +Y とし、銀河の中心から見て XZ 平面の角度 sunAngle に太陽があるとする
function galactic(l: number, b: number, sunAngle: number): THREE.Vector3 {
  const a = sunAngle + Math.PI - l * RAD; // 銀経は北から見て反時計回り（+X から -Z へ）
  const c = Math.cos(b * RAD);
  return new THREE.Vector3(c * Math.cos(a), Math.sin(b * RAD), c * Math.sin(a));
}

// 黄道座標（orbitPoint の座標系）から銀河の座標系への回転。
// 黄道面は銀河面から約 60 度傾き、黄道の北極はおおよそ太陽系が銀河を公転する向きを向く
export function eclipticInGalaxy(sunAngle: number): THREE.Quaternion {
  const north = galactic(96.384, 29.811, sunAngle); // 黄道の北極
  const equinox = galactic(96.337, -60.189, sunAngle); // 春分点
  const z = new THREE.Vector3().crossVectors(equinox, north).normalize();
  const x = new THREE.Vector3().crossVectors(north, z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, north, z));
}
