import * as THREE from 'three';
import { type Hex, hexKey, hexToXY, neighbor, neighbors } from '../core/hex';
import { hashSeed, rng } from '../core/rng';

export const HEX_CORNER_RADIUS = 1 / Math.sqrt(3);

function corner(h: Hex, i: number, r = HEX_CORNER_RADIUS): [number, number] {
  const [x, z] = hexToXY(h);
  const a = ((i + 0.5) * Math.PI) / 3;
  return [x + r * Math.cos(a), z + r * Math.sin(a)];
}

function geometry(pos: number[], color?: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (color) g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.computeVertexNormals();
  return g;
}

export function topGeometry(cells: Hex[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const color: number[] = [];
  const base = new THREE.Color(0x544a6c);
  for (const h of cells) {
    const [x, z] = hexToXY(h);
    const v = 0.85 + rng(hashSeed(h.q, h.r, 'top'))() * 0.3;
    for (let i = 0; i < 6; i++) {
      const [ax, az] = corner(h, i);
      const [bx, bz] = corner(h, (i + 1) % 6);
      pos.push(x, 0, z, bx, 0, bz, ax, 0, az);
      for (let k = 0; k < 3; k++) color.push(base.r * v, base.g * v, base.b * v);
    }
  }
  return geometry(pos, color);
}

type Vec3 = [number, number, number];

interface RockCell {
  h: Hex;
  c: Vec3;
  ring: Vec3[];
}

function rockCells(cells: Hex[], depth: number): RockCell[] {
  const land = new Map(cells.map((h) => [hexKey(h), h]));
  const dist = new Map<string, number>();
  const queue = cells.filter((h) => neighbors(h).some((n) => !land.has(hexKey(n))));
  for (const h of queue) dist.set(hexKey(h), 0);
  for (let i = 0; i < queue.length; i++) {
    const d = dist.get(hexKey(queue[i])) ?? 0;
    for (const n of neighbors(queue[i])) {
      const k = hexKey(n);
      if (!land.has(k) || dist.has(k)) continue;
      dist.set(k, d + 1);
      queue.push(n);
    }
  }
  const point = (x: number, z: number, d: number): Vec3 => {
    const r = rng(hashSeed(x.toFixed(2), z.toFixed(2), 'rock'));
    const y = -(0.5 + depth * d + r() * depth * 0.55);
    return [x + (r() - 0.5) * 0.25, y, z + (r() - 0.5) * 0.25];
  };
  const depthAt = (hs: Hex[]) => {
    let min = Infinity;
    let sum = 0;
    for (const h of hs) {
      const d = dist.get(hexKey(h));
      min = Math.min(min, d === undefined ? -1 : d);
      sum += d ?? 0;
    }
    return min < 0 ? 0 : 0.5 + sum / hs.length;
  };
  return cells.map((h) => ({
    h,
    c: point(...hexToXY(h), 0.6 + (dist.get(hexKey(h)) ?? 0)),
    ring: Array.from({ length: 6 }, (_, i) =>
      point(...corner(h, i), depthAt([h, neighbor(h, i), neighbor(h, i + 1)])),
    ),
  }));
}

function rockFaces({ h, c, ring }: RockCell, own: Set<string>): number[] {
  const pos: number[] = [];
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    pos.push(...c, ...ring[i], ...ring[j]);
    if (own.has(hexKey(neighbor(h, j)))) continue;
    const [ax, az] = corner(h, i);
    const [bx, bz] = corner(h, j);
    pos.push(ax, 0, az, bx, 0, bz, ...ring[i]);
    pos.push(bx, 0, bz, ...ring[j], ...ring[i]);
  }
  return pos;
}

export function rockGeometry(cells: Hex[], depth = 1.5): THREE.BufferGeometry {
  const own = new Set(cells.map(hexKey));
  return geometry(rockCells(cells, depth).flatMap((r) => rockFaces(r, own)));
}

export function rockChunks(cells: Hex[], groups: Hex[][], depth = 1.5): THREE.BufferGeometry[] {
  const rocks = new Map(rockCells(cells, depth).map((r) => [hexKey(r.h), r]));
  return groups.map((g) => {
    const own = new Set(g.map(hexKey));
    return geometry(
      [...own].flatMap((k) => {
        const r = rocks.get(k);
        return r ? rockFaces(r, own) : [];
      }),
    );
  });
}

export function gridGeometry(cells: Hex[]): THREE.BufferGeometry {
  const seen = new Set<string>();
  const pos: number[] = [];
  for (const h of cells)
    for (let i = 0; i < 6; i++) {
      const [ax, az] = corner(h, i);
      const [bx, bz] = corner(h, (i + 1) % 6);
      const k = `${(ax + bx).toFixed(2)},${(az + bz).toFixed(2)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      pos.push(ax, 0, az, bx, 0, bz);
    }
  return geometry(pos);
}

export function outlineGeometry(cells: Hex[], w: number, origin: [number, number] = [0, 0]) {
  const own = new Set(cells.map(hexKey));
  const pos: number[] = [];
  const at = (p: [number, number]) => [p[0] - origin[0], 0, p[1] - origin[1]];
  for (const h of cells)
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      if (own.has(hexKey(neighbor(h, j)))) continue;
      const a = at(corner(h, i));
      const b = at(corner(h, j));
      const c = at(corner(h, i, HEX_CORNER_RADIUS - w));
      const d = at(corner(h, j, HEX_CORNER_RADIUS - w));
      pos.push(...a, ...d, ...b, ...a, ...c, ...d);
    }
  return geometry(pos);
}

export function fillGeometry(cells: Hex[], r = HEX_CORNER_RADIUS): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const h of cells) {
    const [x, z] = hexToXY(h);
    for (let i = 0; i < 6; i++) {
      const [ax, az] = corner(h, i, r);
      const [bx, bz] = corner(h, (i + 1) % 6, r);
      pos.push(x, 0, z, bx, 0, bz, ax, 0, az);
    }
  }
  return geometry(pos);
}

export function centroid(cells: Hex[]): [number, number] {
  let x = 0;
  let z = 0;
  for (const h of cells) {
    const p = hexToXY(h);
    x += p[0] / cells.length;
    z += p[1] / cells.length;
  }
  return [x, z];
}

export function boundsOf(cells: Hex[]): { x: number; z: number; r: number } {
  const ps = cells.map((h) => hexToXY(h));
  const xs = ps.map((p) => p[0]);
  const zs = ps.map((p) => p[1]);
  const x = (Math.min(...xs) + Math.max(...xs)) / 2;
  const z = (Math.min(...zs) + Math.max(...zs)) / 2;
  return {
    x,
    z,
    r: Math.max(...ps.map((p) => Math.hypot(p[0] - x, p[1] - z))) + HEX_CORNER_RADIUS,
  };
}
