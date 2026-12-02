// 瓶の「増え方の法則」。ある座標 φ_j で一定量 d だけずらす関数として近似する。
//   j = 0: 足し算    j = 1: 掛け算（log）   j = 2: 累乗（log log）
//   3 ≤ j ≤ KLIM: 10↑^(j-1) の高さ    j = OMEGA: 矢印の入れ子の段数
// 反復 f^n(x) = φ⁻¹(φ(x) + n·d) を閉じた式で計算する。

import {
  add,
  arrowBig,
  type Big,
  cmp,
  fmt,
  heightAt,
  hyper,
  isPlain,
  KLIM,
  log10,
  max,
  mulNum,
  nestCoord,
  nestInv,
  num,
  pow10,
  ZERO,
} from './big';

export const OMEGA = KLIM + 1;

export type Law = { kind: 'shift'; j: number; d: number } | { kind: 'const'; v: Big };

export function phi(j: number, x: Big): Big {
  if (j === 0) return x;
  if (j === 1) return log10(x);
  if (j === 2) return log10(log10(x));
  if (j >= OMEGA) return num(nestCoord(x));
  return heightAt(j - 1, x);
}

export function phiInv(j: number, y: Big): Big {
  if (j === 0) return y;
  if (j === 1) return pow10(y);
  if (j === 2) return pow10(pow10(y));
  if (j >= OMEGA) return nestInv(y);
  return hyper(j - 1, y);
}

// 普通の数で測れる、最も低い座標
export function lowestCoord(x: Big, from = 0): number {
  for (let j = from; j < OMEGA; j++) if (isPlain(phi(j, x))) return j;
  return OMEGA;
}

// 0 に近い値の対数は大きな負になるので、0 で切る
function coordAt(j: number, x: Big): number {
  return Math.max(0, phi(j, x).h);
}

// 物質 m より小さい流量の伸びが、物質に加わる割合。級が近いほど 1 に近い。
// 普通の数なら足し算そのものなので 1
function closeness(m: Big, flow: Big): number {
  if (cmp(flow, m) >= 0) return 1;
  const j = lowestCoord(m);
  if (j === 0) return 1;
  return Math.min(1, coordAt(j, flow) / coordAt(j, m));
}

// 物質 m に、流量が from から to へ伸びた分を足す。
// 大きな数どうしの足し算は大きい方に吸収されるので、m を測れる座標の上で足す
export function accrue(m: Big, from: Big, to: Big): Big {
  if (cmp(to, from) <= 0) return m;
  if (cmp(to, m) >= 0) return to;
  const j = lowestCoord(m);
  const y = coordAt(j, m);
  const next = y + (coordAt(j, to) - coordAt(j, from)) * closeness(m, to);
  return next > y ? max(m, phiInv(j, num(next))) : m;
}

// 燃やされて、流れ込んだ量を下回っている物質。peak を測れる座標の上の位置 y で持つ
// （値に直すと端数が落ちる座標があるので、値のほうは毎回 y から求める）
export interface Ebb {
  peak: Big; // すでに数えた分の上限。流量がこれを超えたら、超えた分だけ物質に加わる
  y: number;
  net: number; // 正味の増える速さ（y の毎秒の変化）
}

export function startEbb(m: Big): Ebb {
  return { peak: m, y: coordAt(lowestCoord(m), m), net: 0 };
}

export function ebbMatter(e: Ebb): Big {
  return phiInv(lowestCoord(e.peak), num(e.y));
}

// 流量が from から to へ伸びた分を加える
export function ebbGrow(e: Ebb, from: Big, to: Big): Ebb {
  if (cmp(to, from) <= 0) return e;
  const peak = max(e.peak, to);
  const j = lowestCoord(peak);
  const y = j === lowestCoord(e.peak) ? e.y : coordAt(j, ebbMatter(e));
  const yt = coordAt(j, to);
  const near = j === 0 || yt >= y ? 1 : yt / y;
  return { ...e, peak, y: y + (yt - coordAt(j, from)) * near };
}

// peak の級に応じた量を燃やす。frac = 1 で peak と同じだけの物質が尽きる
export function ebbBurn(e: Ebb, frac: number): Ebb {
  return { ...e, y: e.y - coordAt(lowestCoord(e.peak), e.peak) * frac };
}

// 前の物質 m からの、座標の上での変化
export function ebbDelta(e: Ebb, m: Big): number {
  return e.y - coordAt(lowestCoord(e.peak), m);
}

export function ebbFull(e: Ebb): boolean {
  return e.y >= coordAt(lowestCoord(e.peak), e.peak);
}

function shift(j: number, d: number, x: Big, n: Big): Big {
  if (j >= 1 && isPlain(x) && x.h <= 0) return x;
  if (j >= 2 && isPlain(x) && x.h <= 1.0001) return x;
  const step = mulNum(n, Math.abs(d));
  if (d < 0 && !isPlain(step)) return j <= 1 ? ZERO : x;
  const delta = d >= 0 ? step : num(-step.h);
  return phiInv(j, add(phi(j, x), delta));
}

// f^n(x)
export function applyLaw(law: Law, x: Big, n: Big): Big {
  if (law.kind === 'const') return isPlain(n) && n.h <= 0 ? x : law.v;
  if (isPlain(n) && n.h <= 0) return x;
  return shift(law.j, law.d, x, n);
}

// 対角化炉：法則を L 段持ち上げて1回適用する。L が巨大なら矢印の本数そのものが大きくなる。
export function applyLifted(law: Law, x: Big, m: Big): Big {
  const once = applyLaw(law, x, num(1));
  if (law.kind === 'const') return once;
  if (law.j >= OMEGA) return applyLaw(law, x, add(m, num(1)));
  if (isPlain(m) && m.h < 1) return once;
  const L = isPlain(m) ? num(Math.floor(m.h)) : m;
  const K = add(num(law.j - 1), L); // 矢印の本数
  if (isPlain(K) && K.h + 1 < OMEGA) {
    const j2 = Math.floor(K.h) + 1;
    return max(once, phiInv(j2, add(phi(j2, x), num(1))));
  }
  return max(once, arrowBig(K, x));
}

function plainVal(a: Big): number | null {
  if (!isPlain(a)) return null;
  if (!Number.isFinite(a.h)) return null;
  return a.h;
}

export function measureLaw(f: (x: Big) => Big): Law {
  const P = num(1000);
  const a = f(P);
  const b = f(num(1e6));
  if (cmp(a, b) === 0) return { kind: 'const', v: a };
  const xs: Big[] = [P];
  for (let i = 0; i < 5; i++) xs.push(f(xs[i]));
  for (let j = 0; j <= OMEGA; j++) {
    if (j > 3 && j < OMEGA) {
      // 値が届いていない高い段は飛ばす
      const top = xs[xs.length - 1];
      if (top.n === 0 && top.k + 1 < j - 1) continue;
    }
    const vals = xs.map((x) => plainVal(phi(j, x)));
    if (vals.some((v) => v === null)) continue;
    const v = vals as number[];
    const ds = v.slice(1).map((y, i) => y - v[i]);
    const d3 = ds[ds.length - 2];
    const d4 = ds[ds.length - 1];
    if (j < OMEGA && d4 > 0 && d4 > d3 * 1.05 + 1e-9) continue;
    if (j < OMEGA && j > 0 && d4 < 0 && d3 >= 0) continue;
    return { kind: 'shift', j, d: d4 };
  }
  return { kind: 'shift', j: OMEGA, d: 1 };
}

export function lawLevel(law: Law): number {
  return law.kind === 'const' ? -1 : law.j;
}

function sig(x: number): string {
  if (Math.abs(x) >= 1e4 || (Math.abs(x) < 0.01 && x !== 0)) return x.toExponential(2);
  return x.toFixed(2).replace(/\.?0+$/, '');
}

export function describeLaw(law: Law): string {
  if (law.kind === 'const') return `定数（${fmt(law.v)}）`;
  const { j, d } = law;
  if (Math.abs(d) < 1e-9) return '素通し';
  if (j === 0) return `+${sig(d)}（加算）`;
  if (j === 1)
    return d >= 0 ? `×${fmt(pow10(num(d)))}（乗算）` : `×${(10 ** d).toPrecision(3)}（縮小）`;
  if (j === 2) return `^${fmt(pow10(num(d)))}（累乗）`;
  if (j === 3) return `指数の塔 +${sig(d)}段（10↑↑）`;
  if (j >= OMEGA) return `矢印の入れ子 +${sig(d)}重（f_ω級）`;
  const arrows = j - 1;
  return `10${arrows <= 4 ? '↑'.repeat(arrows) : `↑^${arrows}`} +${sig(d)}`;
}

export function lawClass(law: Law): string {
  if (law.kind === 'const') return '定数';
  const j = law.j;
  if (j === 0) return '加算';
  if (j === 1) return '乗算';
  if (j === 2) return '累乗';
  if (j === 3) return '指数';
  if (j === 4) return 'テトレーション';
  if (j === 5) return 'ペンテーション';
  if (j >= OMEGA) return '矢印の対角化';
  return `${j - 1}本矢印`;
}
