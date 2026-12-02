import { requireValue } from '../required';
// 地形の生成。シードと世代だけで決まる。特異点は原点に固定する
import { type Hex, hexDisc, hexDist, hexKey, hexToXY, neighbors, parseHex } from './hex';
import { hashSeed, rng } from './rng';

export const MAP_AREA = 200; // 全世代で同じマス数
export const MAP_RADIUS = 16; // 原点からこれより遠くへは広がらない
const HOLES = [4, 8]; // 内側に空ける穴の数
const CORE_RADIUS = 2; // 特異点のまわりは必ず空ける

export type ShapeId = 'continent' | 'crescent' | 'twins' | 'atoll' | 'peninsula' | 'rift' | 'star';
export const SHAPES: Record<ShapeId, string> = {
  continent: '大陸',
  crescent: '三日月',
  twins: '双子島',
  atoll: '環礁',
  peninsula: '半島',
  rift: '亀裂',
  star: '星形',
};

// 地形効果は将来ここに足す
export type TerrainId = 'plain';

export interface Cell {
  terrain: TerrainId;
}

export interface Terrain {
  shape: ShapeId;
  cells: Record<string, Cell>;
  gate: Hex; // 具現化装置の初期位置
}

export function hasCell(t: Terrain, h: Hex): boolean {
  return hexKey(h) in t.cells;
}

// 世代ごとの型。第1世代は大陸。1つのシードの中では、全部の型を使い切るまで重ならない
export function shapeFor(seed: number, gen: number): ShapeId {
  const [first, ...pool] = Object.keys(SHAPES) as ShapeId[];
  const r = rng(hashSeed(seed, 'shapes'));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return [first, ...pool][(gen - 1) % (pool.length + 1)];
}

// なめらかなノイズ（-1〜1）
function noise(seed: number, scale: number): (x: number, y: number) => number {
  const at = (ix: number, iy: number) => rng(hashSeed(seed, ix, iy))() * 2 - 1;
  const ease = (t: number) => t * t * (3 - 2 * t);
  return (x, y) => {
    const ix = Math.floor(x / scale);
    const iy = Math.floor(y / scale);
    const u = ease(x / scale - ix);
    const v = ease(y / scale - iy);
    const a = at(ix, iy) * (1 - u) + at(ix + 1, iy) * u;
    const b = at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u;
    return a * (1 - v) + b * v;
  };
}

type Field = (x: number, y: number) => number;

const disc =
  (cx: number, cy: number, radius: number): Field =>
  (x, y) =>
    radius - Math.hypot(x - cx, y - cy);

// 原点から東へ伸びる帯
const spoke =
  (length: number, half: number): Field =>
  (x, y) =>
    half - Math.hypot(x - Math.max(0, Math.min(length, x)), y);

const rotated =
  (f: Field, a: number): Field =>
  (x, y) =>
    f(x * Math.cos(a) + y * Math.sin(a), y * Math.cos(a) - x * Math.sin(a));

const union =
  (...fs: Field[]): Field =>
  (x, y) =>
    Math.max(...fs.map((f) => f(x, y)));

// 型のスコア（高いところから陸になる）。長さはマス単位
function shapeField(shape: ShapeId, r: () => number): Field {
  const spread = (a: number, b: number) => a + (b - a) * r();
  switch (shape) {
    case 'continent': {
      const k = spread(1, 1.35);
      return (x, y) => -Math.hypot(x / k, y * k);
    }
    case 'crescent': {
      // 弧の中央に原点がある
      const R = spread(5.5, 7);
      return (x, y) => {
        const a = Math.abs(Math.atan2(y, x + R));
        return -Math.abs(Math.hypot(x + R, y) - R) - Math.max(0, a - 2) * R * 2 - a;
      };
    }
    case 'twins': {
      const d = spread(5.5, 6.5);
      const k = spread(0.85, 1.15);
      return union(
        disc(d, 0, 5 * k),
        disc(-d, 0, 5 / k),
        spoke(d, 1.2),
        rotated(spoke(d, 1.2), Math.PI),
      );
    }
    case 'atoll': {
      const R = spread(7.2, 8);
      const n = 2 + Math.floor(r() * 2);
      const spokes = Array.from({ length: n }, (_, i) =>
        rotated(spoke(R, 1.7), ((i + spread(-0.12, 0.12)) * 2 * Math.PI) / n),
      );
      return union((x, y) => 1.7 - Math.abs(Math.hypot(x, y) - R), disc(0, 0, 3), ...spokes);
    }
    case 'peninsula': {
      const d = spread(3, 4);
      return union(disc(-d, 0, 6.6), rotated(spoke(11.5, 1.9), spread(-0.4, 0.4)));
    }
    case 'rift': {
      const off = spread(2.8, 3.6);
      const dir = r() < 0.5 ? 1 : -1;
      const bend = spread(1.5, 3);
      return (x, y) => {
        const crack = Math.abs(y - off - Math.sin(x / bend) * 0.8);
        const open = dir * x > -4.5; // 片側はつながっている
        return -Math.hypot(x, y - 1) - (open && crack < 0.85 ? 100 : 0);
      };
    }
    case 'star': {
      const n = 3 + Math.floor(r() * 3);
      const arms = Array.from({ length: n }, (_, i) =>
        rotated(spoke(spread(9, 11), 1.6), ((i + spread(-0.15, 0.15)) * 2 * Math.PI) / n),
      );
      return union(disc(0, 0, 4.5), ...arms);
    }
  }
}

// 原点から、スコアの高い隣のマスを取り込んで広げる（連結とマス数が必ず保証される）
function grow(area: number, score: (h: Hex) => number): Map<string, Hex> {
  const cells = new Map(hexDisc(CORE_RADIUS).map((h) => [hexKey(h), h]));
  const frontier = new Map<string, { h: Hex; v: number }>();
  const expand = (h: Hex) => {
    for (const n of neighbors(h)) {
      const k = hexKey(n);
      if (cells.has(k) || frontier.has(k) || hexDist(n, { q: 0, r: 0 }) > MAP_RADIUS) continue;
      frontier.set(k, { h: n, v: score(n) });
    }
  };
  for (const h of [...cells.values()]) expand(h);
  while (cells.size < area) {
    let best = '';
    let bv = -Infinity;
    for (const [k, f] of frontier)
      if (f.v > bv) {
        best = k;
        bv = f.v;
      }
    const h = requireValue(frontier.get(best)).h;
    frontier.delete(best);
    cells.set(best, h);
    expand(h);
  }
  return cells;
}

// 内側に穴を空ける。まわりがすべて陸のマスだけを抜くので、陸は途切れない
function punch(cells: Map<string, Hex>, r: () => number): void {
  const n = cells.size - MAP_AREA;
  const pool = [...cells.values()].filter((h) => hexDist(h, { q: 0, r: 0 }) > CORE_RADIUS);
  for (let left = n; left > 0 && pool.length; ) {
    const h = pool.splice(Math.floor(r() * pool.length), 1)[0];
    if (!neighbors(h).every((m) => cells.has(hexKey(m)))) continue;
    cells.delete(hexKey(h));
    left--;
  }
}

// 外の虚無に面したマス（内側の穴に面しただけのマスは含まない）
export function rimOf(t: Pick<Terrain, 'cells'>): Hex[] {
  const bound = MAP_RADIUS + 1;
  const start = { q: bound, r: 0 };
  const seen = new Set([hexKey(start)]);
  const stack = [start];
  const rim = new Map<string, Hex>();
  while (stack.length) {
    for (const n of neighbors(requireValue(stack.pop()))) {
      const k = hexKey(n);
      if (k in t.cells) rim.set(k, n);
      else if (!seen.has(k) && hexDist(n, { q: 0, r: 0 }) <= bound) {
        seen.add(k);
        stack.push(n);
      }
    }
  }
  return [...rim.values()];
}

// 原点からの歩数
export function walkDist(t: Pick<Terrain, 'cells'>): Map<string, number> {
  const out = new Map([['0,0', 0]]);
  const queue: Hex[] = [{ q: 0, r: 0 }];
  for (let i = 0; i < queue.length; i++) {
    const d = requireValue(out.get(hexKey(queue[i])));
    for (const n of neighbors(queue[i])) {
      const k = hexKey(n);
      if (!(k in t.cells) || out.has(k)) continue;
      out.set(k, d + 1);
      queue.push(n);
    }
  }
  return out;
}

export function makeTerrain(seed: number, gen: number): Terrain {
  const shape = shapeFor(seed, gen);
  const r = rng(hashSeed(seed, gen, 'shape'));
  const field = rotated(shapeField(shape, r), r() * 2 * Math.PI);
  const coarse = noise(hashSeed(seed, gen, 'coarse'), 4);
  const fine = noise(hashSeed(seed, gen, 'fine'), 1.5);
  const pits = rng(hashSeed(seed, gen, 'holes'));
  const holes = HOLES[0] + Math.floor(pits() * (HOLES[1] - HOLES[0] + 1));
  const grown = grow(MAP_AREA + holes, (h) => {
    const [x, y] = hexToXY(h);
    return field(x, y) + coarse(x, y) * 1.1 + fine(x, y) * 0.5;
  });
  punch(grown, pits);
  const cells: Record<string, Cell> = {};
  for (const k of grown.keys()) cells[k] = { terrain: 'plain' };
  // 具現化装置は、いちばん遠い縁のあたりから1つ選ぶ
  const dist = walkDist({ cells });
  const rim = rimOf({ cells });
  const far = Math.max(...rim.map((h) => requireValue(dist.get(hexKey(h)))));
  const ends = rim.filter((h) => requireValue(dist.get(hexKey(h))) >= far - 1);
  const pick = rng(hashSeed(seed, gen, 'gate'));
  return { shape, cells, gate: ends[Math.floor(pick() * ends.length)] };
}

// 地形を文字で描く（調整用）
export function drawTerrain(t: Terrain): string {
  const hs = Object.keys(t.cells).map(parseHex);
  const xs = hs.map((h) => hexToXY(h)[0] * 2);
  const rs = hs.map((h) => h.r);
  const lines: string[] = [];
  for (let r = Math.min(...rs); r <= Math.max(...rs); r++) {
    let line = '';
    for (let x = Math.min(...xs); x <= Math.max(...xs); x++) {
      const h = { q: (x - r) / 2, r };
      const at = Number.isInteger(h.q) && hasCell(t, h);
      line += !at
        ? ' '
        : h.q === 0 && r === 0
          ? '@'
          : h.q === t.gate.q && r === t.gate.r
            ? 'G'
            : 'o';
    }
    lines.push(line.trimEnd());
  }
  return lines.join('\n');
}
