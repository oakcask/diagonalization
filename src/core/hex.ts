// hex の座標（axial、pointy-top）。x は東、y は南が正（画面・three.js の x,z と同じ向き）
export interface Hex {
  q: number;
  r: number;
}

// 方向：0=東から時計回りに 60°ずつ（東 南東 南西 西 北西 北東）
export type HexDir = 0 | 1 | 2 | 3 | 4 | 5;
export const HEX_DIRS: readonly Hex[] = [
  { q: 1, r: 0 },
  { q: 0, r: 1 },
  { q: -1, r: 1 },
  { q: -1, r: 0 },
  { q: 0, r: -1 },
  { q: 1, r: -1 },
];

const SQRT3 = Math.sqrt(3);

export const hexKey = (h: Hex) => `${h.q},${h.r}`;

export function parseHex(k: string): Hex {
  const [q, r] = k.split(',').map(Number);
  return { q, r };
}

export function hexAdd(a: Hex, b: Hex): Hex {
  return { q: a.q + b.q, r: a.r + b.r };
}

export function neighbor(h: Hex, d: number): Hex {
  return hexAdd(h, HEX_DIRS[turn(d, 0)]);
}

export function neighbors(h: Hex): Hex[] {
  return HEX_DIRS.map((d) => hexAdd(h, d));
}

// 方向を 60°×steps だけ時計回りに回す
export function turn(d: number, steps: number): HexDir {
  return ((((d + steps) % 6) + 6) % 6) as HexDir;
}

// 原点を軸に 60°×steps だけ時計回りに回す
export function rotateHex(h: Hex, steps: number): Hex {
  let { q, r } = h;
  for (let i = turn(steps, 0); i > 0; i--) [q, r] = [0 - r, q + r];
  return { q, r };
}

// 東西の軸で裏返す（方向 d は -d になる）
export function mirrorHex(h: Hex): Hex {
  return { q: h.q + h.r, r: 0 - h.r };
}

export function hexDist(a: Hex, b: Hex): number {
  const q = a.q - b.q;
  const r = a.r - b.r;
  return (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2;
}

// 隣り合うマスの中心どうしの距離を 1 とする平面座標
export function hexToXY(h: Hex): [number, number] {
  return [h.q + h.r / 2, (h.r * SQRT3) / 2];
}

export function xyToHex(x: number, y: number): Hex {
  const fr = (y * 2) / SQRT3;
  const fq = x - fr / 2;
  let q = Math.round(fq);
  let r = Math.round(fr);
  const s = Math.round(-fq - fr);
  const dq = Math.abs(q - fq);
  const dr = Math.abs(r - fr);
  const ds = Math.abs(s + fq + fr);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  return { q: q + 0, r: r + 0 };
}

// 原点から距離 radius 以内のマス
export function hexDisc(radius: number): Hex[] {
  const out: Hex[] = [];
  for (let q = -radius; q <= radius; q++)
    for (let r = Math.max(-radius, -q - radius); r <= Math.min(radius, -q + radius); r++)
      out.push({ q, r });
  return out;
}

// a から b までの直線上のマス（両端を含む）
export function hexLine(a: Hex, b: Hex): Hex[] {
  const n = hexDist(a, b);
  const [ax, ay] = hexToXY(a);
  const [bx, by] = hexToXY(b);
  // 境目ちょうどで揺れないよう、わずかにずらす
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = n ? i / n : 0;
    return xyToHex(ax + (bx - ax) * t + 1e-6, ay + (by - ay) * t + 2e-6);
  });
}
