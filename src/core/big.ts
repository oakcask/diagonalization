// 巨大数の表現。
// n = 0 のとき値は V(k, h) = 10 ↑^k h（h は実数の高さ。線形補間で拡張）。
//   k = 0: そのままの数 h（< 1e10）
//   k = 1: 10^h
//   k ≥ 2: 10 ↑^k h
// n ≥ 1 のとき値は A^n(V(k, h))。A(x) = 10 ↑^x 10（矢印の本数そのものが数になる段）。
// 正規化：h が 1e10 以上なら一段上の k に、k が KLIM 以上なら n を一つ上げる。

export interface Big {
  n: number;
  k: number;
  h: number;
}

export const KLIM = 100;
const HL = 1e10;

export const ZERO: Big = { n: 0, k: 0, h: 0 };

export function num(h: number): Big {
  return norm(0, 0, h);
}

export function isPlain(a: Big): boolean {
  return a.n === 0 && a.k === 0;
}

// V(k, h) を double で。表せなければ Infinity。
function plainV(k: number, h: number): number {
  if (k === 0) return h;
  if (k === 1) return 10 ** h;
  if (h <= 0) return Math.max(0, 1 + h);
  if (h <= 1) return 10 ** h;
  if (h >= 3) return Infinity;
  const inner = plainV(k, h - 1);
  if (!Number.isFinite(inner)) return Infinity;
  if (k - 1 >= 2 && inner >= 3) return Infinity;
  return plainV(k - 1, inner);
}

// V(k, h) = x となる h（x は普通の数）。
export function slogPlain(k: number, x: number): number {
  if (k === 0) return x;
  if (k === 1) return x > 0 ? Math.log10(x) : -400;
  if (x < 1) return Math.max(-1, x - 1);
  if (x <= 10) return Math.log10(x);
  return 1 + slogPlain(k, slogPlain(k - 1, x));
}

export function norm(n: number, k: number, h: number): Big {
  if (Number.isNaN(h)) h = 0;
  if (h === Infinity) h = HL * 0.999;
  if (h === -Infinity) h = -1e300;
  while (h >= HL) {
    if (k === 0) {
      k = 1;
      h = Math.log10(h);
    } else {
      h = 1 + slogPlain(k + 1, h);
      k = k + 1;
    }
  }
  while (k >= 1) {
    let below: number;
    if (k === 1) below = 10 ** h;
    else if (h <= 0) {
      k = 0;
      h = Math.max(0, 1 + h);
      break;
    } else if (h <= 1) below = h;
    else below = plainV(k, h - 1);
    if (below < HL) {
      k--;
      h = below;
    } else break;
  }
  if (k >= KLIM) {
    n += 1;
    h = k;
    k = 0;
  }
  if (n >= 1 && k === 0 && h < KLIM) {
    // A(h) に戻せる
    const kk = Math.max(1, Math.floor(h));
    return norm(n - 1, kk, 10);
  }
  if (n > 1e15) n = 1e15;
  return { n, k, h };
}

export function cmp(a: Big, b: Big): number {
  if (a.n !== b.n) return a.n < b.n ? -1 : 1;
  if (a.k !== b.k) return a.k < b.k ? -1 : 1;
  if (a.h !== b.h) return a.h < b.h ? -1 : 1;
  return 0;
}

export function max(a: Big, b: Big): Big {
  return cmp(a, b) >= 0 ? a : b;
}

export function gte(a: Big, b: Big): boolean {
  return cmp(a, b) >= 0;
}

export function add(a: Big, b: Big): Big {
  if (cmp(a, b) < 0) [a, b] = [b, a];
  if (isPlain(a)) return norm(0, 0, a.h + b.h);
  if (a.n === 0 && a.k === 1) {
    if (isPlain(b)) return norm(0, 1, a.h + Math.log10(Math.max(1e-300, 1 + b.h / 10 ** a.h)));
    if (b.n === 0 && b.k === 1) return norm(0, 1, a.h + Math.log10(1 + 10 ** (b.h - a.h)));
  }
  return a;
}

export function mulNum(a: Big, c: number): Big {
  if (c <= 0) return ZERO;
  if (isPlain(a)) return norm(0, 0, a.h * c);
  if (a.n === 0 && a.k === 1) return norm(0, 1, a.h + Math.log10(c));
  return a;
}

export function log10(a: Big): Big {
  if (isPlain(a)) return num(a.h > 0 ? Math.log10(a.h) : -400);
  if (a.n === 0 && a.k === 1) return num(a.h);
  if (a.n === 0 && a.k === 2) return norm(0, 2, a.h - 1);
  return a;
}

export function pow10(a: Big): Big {
  return hyper(1, a);
}

// V(k, h) = a となる高さ h（Big）。
export function heightAt(k: number, a: Big): Big {
  if (k === 0) return a;
  if (a.n > 0) return a;
  if (a.k > k + 1) return a;
  if (a.k === k + 1) return a.h > 1 ? norm(0, k + 1, a.h - 1) : num(a.h);
  if (a.k === k) return num(a.h);
  return num(slogBig(k, a));
}

function slogBig(k: number, a: Big): number {
  if (isPlain(a)) return slogPlain(k, a.h);
  return 1 + slogBig(k, heightAt(k - 1, a));
}

// 10 ↑^k H（k は普通の整数、H は Big）
export function hyper(k: number, H: Big): Big {
  if (k === 0) return H;
  if (k >= KLIM) return arrowBig(num(k), H);
  if (isPlain(H)) return norm(0, k, H.h);
  if (H.n > 0) return H;
  if (H.k <= k) return norm(0, k + 1, 1 + slogBig(k + 1, H));
  if (H.k === k + 1) return norm(0, k + 1, H.h + 1);
  return H;
}

// 10 ↑^K H（K も Big）。K が大きければ A(K) で近似する。
export function arrowBig(K: Big, H: Big): Big {
  if (isPlain(K) && K.h < KLIM) return hyper(Math.max(0, Math.floor(K.h)), H);
  let r: Big;
  if (isPlain(K)) r = { n: 1, k: 0, h: K.h };
  else r = { n: Math.min(1e15, K.n + 1), k: K.k, h: K.h };
  return max(r, H);
}

// ---- 矢印の入れ子（n）の座標 ----
function uOf(h: number): number {
  return Math.log10(1 + Math.log10(1 + Math.max(0, h))) / Math.log10(11);
}

function fracOf(a: Big): number {
  return Math.min(0.999999, Math.max(0, (a.k + uOf(a.h)) / KLIM));
}

export function nestCoord(a: Big): number {
  return a.n + fracOf(a);
}

export function nestInv(s: Big): Big {
  if (!isPlain(s) || s.h > 1e15) return { n: 1e15, k: 0, h: KLIM };
  const n = Math.max(0, Math.floor(s.h));
  const f = s.h - n;
  const L = f * KLIM;
  const k = Math.floor(L);
  const u = L - k;
  const h = 10 ** (11 ** u - 1) - 1;
  const inner = norm(0, k, h);
  if (n === 0 && k === 0) return inner;
  // 正規化で k が下がり、対応する値のない座標の区間がある。その上の端の値にする
  // （丸め誤差で norm が下の段に戻さないよう、わずかに内側にする）
  const low = k === 1 ? Math.log10(HL) : 1 + slogPlain(k, HL);
  const floor: Big = k >= 1 ? { n, k, h: low * (1 + 1e-6) } : { n, k: 0, h: KLIM };
  return max(floor, n === 0 ? inner : norm(n + inner.n, inner.k, inner.h));
}

// ---- 進行度（級）の尺度。単調な実数 ----
export function rank(a: Big): number {
  if (a.n >= 1) return KLIM + (a.n - 1) + fracOf(a);
  if (a.k === 0) return a.h <= 1 ? 0 : Math.log10(a.h) / 10;
  if (a.k === 1) return 1 + Math.min(0.9999, (Math.log10(a.h) - 1) / 9);
  return (
    a.k +
    Math.min(
      0.9999,
      Math.max(0, (Math.log10(Math.max(1, a.h)) - Math.log10(2)) / (10 - Math.log10(2))),
    )
  );
}

// ---- 表記 ----
function fmtPlain(x: number): string {
  if (x < 0) return `-${fmtPlain(-x)}`;
  if (x < 1000) return x < 10 ? x.toFixed(2) : x < 100 ? x.toFixed(1) : x.toFixed(0);
  if (x < 1e6) return Math.floor(x).toLocaleString('en-US');
  const e = Math.floor(Math.log10(x));
  const m = x / 10 ** e;
  return `${m.toFixed(2)}e${e}`;
}

const ARROWS = ['', '↑', '↑↑', '↑↑↑', '↑↑↑↑'];

export function fmt(a: Big): string {
  if (a.n >= 1) {
    const inner = fmt({ n: 0, k: a.k, h: a.h });
    if (a.n === 1) return `10↑^(${inner})10`;
    if (a.n === 2) return `10↑^(10↑^(${inner})10)10`;
    return `10↑^(…)10 ×${fmtPlain(Math.floor(a.n))}重`;
  }
  if (a.k === 0) return fmtPlain(a.h);
  if (a.k === 1) {
    if (a.h < 1e6) {
      const e = Math.floor(a.h + 1e-9); // 端数で 10.00e2 のようにしない
      const m = 10 ** (a.h - e);
      return `${m.toFixed(2)}e${e}`;
    }
    return `10^${fmtPlain(a.h)}`;
  }
  if (a.k === 2 && a.h < 5) {
    // 10^10^...^y の形
    let h = a.h;
    let pre = '';
    while (h > 2) {
      pre += '10^';
      h -= 1;
    }
    const y = plainV(2, h);
    return `${pre}${fmtPlain(y)}`;
  }
  const hs = a.h < 1e6 ? a.h.toFixed(2) : fmtPlain(a.h);
  if (a.k < ARROWS.length) return `10${ARROWS[a.k]}${hs}`;
  return `10↑^${a.k} ${hs}`;
}

// 急成長階層での目安（値の大きさから）
export function strength(a: Big): string {
  if (a.n >= 2) return 'f_{ω+1}';
  if (a.n === 1) return 'f_ω';
  if (a.k >= 4) return `f_${a.k + 1}`;
  if (a.k === 3) return 'f₄';
  if (a.k === 2) return a.h < 4.5 ? 'f₂∘f₂' : 'f₃';
  if (a.k === 1) return 'f₂';
  return 'f₁';
}

export function toNumber(a: Big): number {
  if (isPlain(a)) return a.h;
  if (a.n === 0 && a.k === 1 && a.h < 308) return 10 ** a.h;
  return Infinity;
}
