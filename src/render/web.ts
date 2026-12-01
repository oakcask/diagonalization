// 宇宙の網目：空洞（ボイド）どうしの境の稜に銀河が集まり、フィラメントになる。
// 一様に散らばった銀河を、空洞の中心のボロノイ分割の稜へ寄せて作る
import * as THREE from 'three';

export interface Web {
  from: Float32Array; // 集まる前の位置
  to: Float32Array; // 集まったあとの位置
  node: Float32Array; // 網の結び目への近さ（0〜1）
  field: Float32Array; // フィラメントに集まらない銀河は 1
}

export interface WebShape {
  n: number; // 銀河の数
  radius: number; // 広がりの半径
  half: number; // 厚みの半分
  cell: number; // 空洞の間隔
}

const FIELD = 0.06; // フィラメントに集まらない銀河の割合
const THICK = 0.024; // フィラメントの太さ（空洞の間隔に対する比）

const BEND = 0.045; // フィラメントの曲がり（空洞の間隔に対する比）

type Near = [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];

// 空洞の中心。原点を囲む正四面体を必ず置き、原点（私たちの銀河）を網の結び目にする
export function voidCenters(s: WebShape, rnd: () => number): THREE.Vector3[] {
  const r0 = s.cell * 0.62;
  const out = [
    [1, 1, 1],
    [1, -1, -1],
    [-1, 1, -1],
    [-1, -1, 1],
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z).setLength(r0));
  // 端の銀河にも外側の空洞があるように、ひとまわり広く置く
  const R = s.radius + s.cell;
  const H = s.half + s.cell;
  for (let miss = 0; miss < 400; ) {
    const v = new THREE.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1);
    v.multiply(new THREE.Vector3(R, H, R));
    if (v.length() < r0 * 1.15 || out.some((c) => c.distanceTo(v) < s.cell * 0.75)) miss++;
    else {
      out.push(v);
      miss = 0;
    }
  }
  return out;
}

// 近い順に4つの空洞
function nearest(p: THREE.Vector3, centers: THREE.Vector3[]): Near {
  const best = [centers[0], centers[0], centers[0], centers[0]] as Near;
  const d = [Infinity, Infinity, Infinity, Infinity];
  for (const c of centers) {
    const x = c.distanceToSquared(p);
    if (x >= d[3]) continue;
    let k = 3;
    for (; k > 0 && d[k - 1] > x; k--) {
      d[k] = d[k - 1];
      best[k] = best[k - 1];
    }
    d[k] = x;
    best[k] = c;
  }
  return best;
}

// 近くの空洞だけを調べられるように、縦の柱に分けて引く。空洞はすきまなく並ぶので、近い4つは必ず候補に入る
function nearby(centers: THREE.Vector3[], cell: number): (p: THREE.Vector3) => THREE.Vector3[] {
  const columns = new Map<string, THREE.Vector3[]>();
  return (p) => {
    const i = Math.round(p.x / cell);
    const k = Math.round(p.z / cell);
    const key = `${i},${k}`;
    let list = columns.get(key);
    if (!list) {
      list = centers.filter((c) => Math.hypot(c.x - i * cell, c.z - k * cell) < cell * 2.5);
      if (list.length < 4) list = centers;
      columns.set(key, list);
    }
    return list;
  };
}

// フィラメントをゆるやかに曲げる。原点は動かさない
function bend(p: THREE.Vector3, cell: number) {
  const k = (Math.PI * 2) / (cell * 0.62);
  const w = (u: number, v: number) =>
    cell * BEND * (Math.sin(k * u) + 0.6 * Math.sin(k * 1.7 * v + u * k * 0.4));
  p.set(p.x + w(p.z, p.y), p.y + w(p.x, p.z), p.z + w(p.y, p.x));
}

// a と b から等距離の面を n・x = h で表したときの、p から面までの n 方向のずれ
function gap(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, n: THREE.Vector3): number {
  return (b.lengthSq() - a.lengthSq()) / 2 - n.dot(p);
}

export function makeWeb(s: WebShape, rnd: () => number): Web {
  const centers = voidCenters(s, rnd);
  const rich = new Map<string, number>(); // フィラメントごとの銀河の多さ
  const web: Web = {
    from: new Float32Array(s.n * 3),
    to: new Float32Array(s.n * 3),
    node: new Float32Array(s.n),
    field: new Float32Array(s.n),
  };
  const gauss = () => rnd() + rnd() + rnd() - 1.5;
  const p = new THREE.Vector3();
  const x = new THREE.Vector3();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const d = new THREE.Vector3();

  const around = nearby(centers, s.cell);

  // x をいちばん近い稜に寄せ、稜をなす空洞を返す。決まらなければ null
  const toEdge = (): Near | null => {
    let v = nearest(x, around(x));
    for (let k = 0; k < 5; k++) {
      a.subVectors(v[1], v[0]);
      b.subVectors(v[2], v[0]);
      const ga = gap(x, v[0], v[1], a);
      const gb = gap(x, v[0], v[2], b);
      const aa = a.lengthSq();
      const bb = b.lengthSq();
      const ab = a.dot(b);
      const det = aa * bb - ab * ab;
      if (det < 1e-6 * aa * bb) return null;
      x.addScaledVector(a, (ga * bb - gb * ab) / det).addScaledVector(b, (gb * aa - ga * ab) / det);
      const w = nearest(x, around(x));
      // 寄せた先でも、同じ3つがいちばん近い
      if (w[3] !== v[0] && w[3] !== v[1] && w[3] !== v[2]) return w;
      v = w;
    }
    return null;
  };

  for (let i = 0; i < s.n; ) {
    const r = Math.sqrt(rnd()) * s.radius;
    const t = rnd() * Math.PI * 2;
    p.set(Math.cos(t) * r, (rnd() * 2 - 1) * s.half, Math.sin(t) * r);
    x.copy(p);
    const field = i > 0 && rnd() < FIELD;
    let node = 0;
    if (i === 0) {
      // 私たちの銀河
      p.set(0, 0, 0);
      x.copy(p);
      node = 1;
    } else if (!field) {
      const v = toEdge();
      if (!v || x.distanceTo(p) > s.cell) continue;
      const key = [v[0], v[1], v[2]]
        .map((e) => centers.indexOf(e))
        .sort((m, n) => m - n)
        .join();
      let keep = rich.get(key);
      if (keep === undefined) {
        keep = 0.12 + 0.88 * rnd();
        rich.set(key, keep);
      }
      if (rnd() > keep) continue;
      // 稜に沿って、近いほうの結び目へ寄せる
      a.subVectors(v[1], v[0]);
      b.subVectors(v[2], v[0]);
      c.subVectors(v[3], v[0]);
      d.crossVectors(a, b).normalize();
      const along = gap(x, v[0], v[3], c) / (c.dot(d) || 1e-9);
      if (Math.abs(along) < s.cell * 0.5) {
        const pull = rnd() ** 3 * 0.95;
        x.addScaledVector(d, along * pull);
        node = Math.max(0, 1 - (Math.abs(along) * (1 - pull)) / (s.cell * 0.12));
      }
      bend(x, s.cell);
      const thick = s.cell * THICK * (1 + node * 0.8);
      x.x += gauss() * thick;
      x.y += gauss() * thick;
      x.z += gauss() * thick;
    }
    p.toArray(web.from, i * 3);
    x.toArray(web.to, i * 3);
    web.node[i] = node;
    web.field[i] = field ? 1 : 0;
    i++;
  }
  return web;
}
