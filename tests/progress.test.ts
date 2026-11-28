import { describe, expect, it } from 'vitest';
import { hyper, norm, num, pow10 } from '../src/core/big';
import { GENS, namedById } from '../src/core/defs';
import { progressInfo } from '../src/ui';

const t = (g: number) => namedById(GENS[g - 1].target).value;

describe('progressInfo', () => {
  it('uses a scale where progress is readable', () => {
    expect(progressInfo(num(1e7), t(1))).toMatchObject({ unit: '値', ratio: 0.1 });
    expect(progressInfo(norm(0, 1, 150), t(2))).toMatchObject({ unit: '桁数' });
    expect(progressInfo(norm(0, 1, 150), t(2)).ratio).toBeCloseTo(150 / 303);
    expect(progressInfo(pow10(pow10(num(50))), t(4)).ratio).toBeCloseTo(0.5);
    expect(progressInfo(hyper(2, num(40)), t(5))).toMatchObject({ unit: '塔の高さ（10↑↑）' });
    expect(progressInfo(hyper(2, num(40)), t(5)).ratio).toBeCloseTo(0.4);
    expect(progressInfo({ n: 30, k: 4, h: 3 }, t(7))).toMatchObject({ unit: '矢印の入れ子' });
    expect(progressInfo(t(3), t(3)).ratio).toBe(1);
    for (let g = 1; g <= 7; g++) console.log(g, JSON.stringify(progressInfo(num(5000), t(g))));
  });
});
