import { describe, expect, it } from 'vitest';
import { averageTotal } from './route';

const SEEDS = [1, 2];
const VARIED = [0, 0, 0.5, 0.6, 0, 0.3, 0.3];
const minutes = (hypeOf: (gen: number) => number) => averageTotal(SEEDS, hypeOf) / 60;

describe('研究助成くじのバランス（固定ルートの bot）', () => {
  it('くじなしで約 2 時間、世代ごとに煽り方を変えると 2 割以上縮み、煽りすぎると損をする', () => {
    const none = minutes(() => 0);
    const varied = minutes((gen) => VARIED[gen - 1]);
    const uniform = minutes(() => 0.3);
    const reckless = minutes(() => 1);
    expect(none).toBeGreaterThan(105);
    expect(none).toBeLessThan(140);
    expect(varied).toBeLessThan(none * 0.8);
    expect(varied).toBeLessThan(uniform);
    expect(reckless).toBeGreaterThan(varied);
  }, 120000);
});
