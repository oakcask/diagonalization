export interface Hex {
  q: number;
  r: number;
}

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

export function turn(d: number, steps: number): HexDir {
  return ((((d + steps) % 6) + 6) % 6) as HexDir;
}

export function rotateHex(h: Hex, steps: number): Hex {
  let { q, r } = h;
  for (let i = turn(steps, 0); i > 0; i--) [q, r] = [0 - r, q + r];
  return { q, r };
}

export function mirrorHex(h: Hex): Hex {
  return { q: h.q + h.r, r: 0 - h.r };
}

export function hexDist(a: Hex, b: Hex): number {
  const q = a.q - b.q;
  const r = a.r - b.r;
  return (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2;
}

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

export function hexDisc(radius: number): Hex[] {
  const out: Hex[] = [];
  for (let q = -radius; q <= radius; q++)
    for (let r = Math.max(-radius, -q - radius); r <= Math.min(radius, -q + radius); r++)
      out.push({ q, r });
  return out;
}

const LINE_BOUNDARY_NUDGE = [1e-6, 2e-6] as const;

export function hexLine(a: Hex, b: Hex): Hex[] {
  const n = hexDist(a, b);
  const [ax, ay] = hexToXY(a);
  const [bx, by] = hexToXY(b);
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = n ? i / n : 0;
    return xyToHex(
      ax + (bx - ax) * t + LINE_BOUNDARY_NUDGE[0],
      ay + (by - ay) * t + LINE_BOUNDARY_NUDGE[1],
    );
  });
}
