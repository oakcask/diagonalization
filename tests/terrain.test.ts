import { describe, expect, it } from 'vitest';
import { hexAdd, hexDisc, hexKey, parseHex, rotateHex } from '../src/core/hex';
import {
  drawTerrain,
  hasCell,
  MAP_AREA,
  makeTerrain,
  rimOf,
  SHAPES,
  shapeFor,
  type Terrain,
  walkDist,
} from '../src/core/terrain';

const SEEDS = Array.from({ length: 100 }, (_, i) => i * 37 + 1);
const GENS = [1, 2, 3, 4, 5, 6, 7];
const each = (f: (t: Terrain, seed: number, gen: number) => void) => {
  for (const seed of SEEDS) for (const gen of GENS) f(makeTerrain(seed, gen), seed, gen);
};

// 三角3マスの設備を、すき間を見つけしだい置いていったときの数
function packTriangles(t: Terrain): number {
  const free = new Set(Object.keys(t.cells));
  free.delete('0,0');
  free.delete(hexKey(t.gate));
  let n = 0;
  for (const k of Object.keys(t.cells))
    for (let rot = 0; rot < 6; rot++) {
      const tri = [
        { q: 0, r: 0 },
        { q: 1, r: 0 },
        { q: 0, r: 1 },
      ].map((h) => hexKey(hexAdd(parseHex(k), rotateHex(h, rot))));
      if (!tri.every((c) => free.has(c))) continue;
      for (const c of tri) free.delete(c);
      n++;
    }
  return n;
}

describe('terrain', () => {
  it('is determined by the seed and generation', () => {
    expect(makeTerrain(5, 3)).toEqual(makeTerrain(5, 3));
    expect(makeTerrain(5, 3).cells).not.toEqual(makeTerrain(6, 3).cells);
    expect(makeTerrain(5, 3).cells).not.toEqual(makeTerrain(5, 4).cells);
  });

  it('uses every shape once in a run', () => {
    for (const seed of SEEDS)
      expect(new Set(GENS.map((g) => shapeFor(seed, g))).size).toBe(Object.keys(SHAPES).length);
  });

  it('is connected, has a fixed area, and keeps the center clear', () => {
    each((t) => {
      expect(Object.keys(t.cells)).toHaveLength(MAP_AREA);
      expect(walkDist(t).size).toBe(MAP_AREA);
      for (const h of hexDisc(2)) expect(hasCell(t, h)).toBe(true);
    });
  });

  it('starts the gate on the rim, away from the center', () => {
    each((t) => {
      expect(rimOf(t).map(hexKey)).toContain(hexKey(t.gate));
      expect(walkDist(t).get(hexKey(t.gate))).toBeGreaterThanOrEqual(7);
    });
  });

  it('has room for large buildings', () => {
    each((t, seed, gen) => {
      const n = packTriangles(t);
      expect(n, `seed ${seed} gen ${gen}\n${drawTerrain(t)}`).toBeGreaterThanOrEqual(40);
    });
  });
});
