import { describe, expect, it } from 'vitest';
import { chasePhase, layerStart, stageAt } from '../src/render/phase';

function run(from: number, to: number, limit: number) {
  const seen: number[] = [];
  let p = from;
  let t = 0;
  while (p !== to && t < limit) {
    p = chasePhase(p, to, 1 / 60);
    t += 1 / 60;
    const s = stageAt(p).s;
    if (seen[seen.length - 1] !== s) seen.push(s);
  }
  return { p, t, seen };
}

describe('下の世界の表示の追いつき', () => {
  it('成長は毎秒0.5段階までで、目標に近づくと減速する', () => {
    expect(chasePhase(0, 10, 1)).toBe(0.5);
    expect(chasePhase(9.9, 10, 0.1) - 9.9).toBeLessThan(0.05);
  });

  it('層をまたぐ急な成長でも、すべての段階を順に通る', () => {
    const r = run(0, 30, 120);
    expect(r.p).toBe(30);
    expect(r.seen).toEqual(Array.from({ length: 31 }, (_, i) => i));
    expect(r.t).toBeGreaterThan(55);
  });

  it('1フレームが長くても行き過ぎない', () => {
    expect(chasePhase(0, 0.2, 10)).toBeCloseTo(0.2);
    expect(chasePhase(5, 4.9, 10)).toBeCloseTo(4.9);
  });

  it('層の境目で次の層の始まりに移る', () => {
    expect(stageAt(15.9)).toMatchObject({ layer: 0, stage: 15 });
    expect(stageAt(16)).toMatchObject({ layer: 1, stage: 0, local: 0 });
    expect(layerStart(15.9)).toBe(0);
    expect(layerStart(16)).toBe(16);
    expect(layerStart(35.5)).toBe(32);
  });
});
