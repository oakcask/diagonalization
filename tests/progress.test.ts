import { describe, expect, it } from 'vitest';
import { hyper, norm, num, pow10 } from '../src/core/big';
import { GENS, NAMED, namedById } from '../src/core/defs';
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

  it('measures triple exponentials by the digits of the digits of the digits', () => {
    const skewes = namedById('skewes').value;
    const p = progressInfo(namedById('googolplex').value, skewes);
    expect(p).toMatchObject({ unit: '桁数の桁数の桁数', cur: '2.00', goal: '34.00' });
    expect(p.ratio).toBeCloseTo(2 / 34);
    expect(progressInfo(num(0), skewes).ratio).toBe(0);
    expect(progressInfo(skewes, skewes).ratio).toBe(1);
    expect(progressInfo(skewes, namedById('googolplexplex').value).ratio).toBeCloseTo(0.34);
  });

  it('compares the number of arrows when the target is a single nest', () => {
    const named = (id: string) => namedById(id).value;
    const p = progressInfo(named('arrow50'), named('arrowgoogol'));
    expect(p).toMatchObject({ unit: '矢印数の桁数', cur: '1.70', goal: '100' });
    expect(progressInfo(named('arrowgoogol'), named('arrowgoogol')).ratio).toBe(1);
    const g2 = named('g2');
    const at = ['g1', 'hex10', 'arrow50', 'arrowgoogol'].map((id) => progressInfo(named(id), g2));
    for (const [i, q] of at.entries()) {
      expect(q).toMatchObject({ unit: '矢印数の高さ（10↑↑↑↑）', goal: '2.40' });
      expect(q.ratio).toBeLessThan(1);
      if (i) expect(q.ratio).toBeGreaterThanOrEqual(at[i - 1].ratio);
    }
    expect(progressInfo(num(5000), g2).ratio).toBe(0);
    expect(progressInfo(g2, g2).ratio).toBe(1);
    expect(progressInfo(named('g10'), g2).ratio).toBe(1);
  });

  it('has a finite goal for every named number', () => {
    for (const n of NAMED) {
      const p = progressInfo(num(5000), n.value);
      expect(p.goal, n.id).not.toContain('Infinity');
    }
  });
});
