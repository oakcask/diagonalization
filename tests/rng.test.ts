import { describe, expect, it } from 'vitest';
import { hashSeed, rng } from '../src/core/rng';

describe('用途ごとの乱数', () => {
  it('同じシードと用途なら同じ列を再現する', () => {
    const first = rng(hashSeed(17, 3, 'terrain'));
    const replay = rng(hashSeed(17, 3, 'terrain'));
    expect(Array.from({ length: 20 }, first)).toEqual(Array.from({ length: 20 }, replay));
  });

  it('別用途で乱数を使っても、元の用途の列は変わらない', () => {
    const terrain = rng(hashSeed(17, 3, 'terrain'));
    const replay = rng(hashSeed(17, 3, 'terrain'));
    const decoration = rng(hashSeed(17, 3, 'decoration'));
    expect(hashSeed(17, 3, 'terrain')).not.toBe(hashSeed(17, 3, 'decoration'));
    for (let i = 0; i < 20; i++) {
      for (let j = 0; j <= i; j++) decoration();
      expect(terrain()).toBe(replay());
    }
  });
});
