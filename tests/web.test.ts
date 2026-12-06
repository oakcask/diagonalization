import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { makeWeb, voidCenters, type WebShape } from '../src/render/web';

const SHAPE: WebShape = { galaxyCount: 1500, radius: 80, halfThickness: 16, voidSpacing: 28 };

function lcg(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

function offEdge(p: Vector3, centers: Vector3[]): number {
  const d = centers.map((c) => c.distanceTo(p)).sort((m, n) => m - n);
  return d[2] - d[0];
}

describe('宇宙の網目', () => {
  const centers = voidCenters(SHAPE, lcg(7));
  const web = makeWeb(SHAPE, lcg(7));
  const at = (arr: Float32Array, i: number) => new Vector3().fromArray(arr, i * 3);

  it('私たちの銀河は原点の結び目にある', () => {
    expect(at(web.to, 0).length()).toBe(0);
    const d = centers.map((c) => c.length()).sort((m, n) => m - n);
    expect(d[3] - d[0]).toBeLessThan(1e-9);
    expect(d[4]).toBeGreaterThan(d[3]);
  });

  it('銀河は空洞の境の稜に集まる', () => {
    let before = 0;
    let after = 0;
    let n = 0;
    for (let i = 0; i < SHAPE.galaxyCount; i++) {
      if (web.field[i]) continue;
      before += offEdge(at(web.from, i), centers);
      after += offEdge(at(web.to, i), centers);
      n++;
    }
    expect(n).toBeGreaterThan(SHAPE.galaxyCount * 0.8);
    expect(after).toBeLessThan(before * 0.5);
  });

  it('値が壊れず、遠くへ飛ばない', () => {
    for (let i = 0; i < SHAPE.galaxyCount; i++)
      expect(at(web.to, i).distanceTo(at(web.from, i))).toBeLessThan(SHAPE.voidSpacing * 2);
  });
});
