import { describe, expect, it } from 'vitest';
import {
  add,
  arrowBig,
  type Big,
  cmp,
  fmt,
  hyper,
  KLIM,
  log10,
  mulNum,
  nestCoord,
  nestInv,
  norm,
  num,
  pow10,
  sub,
  toNumber,
} from '../src/core/big';
import {
  accrue,
  applyLaw,
  applyLifted,
  describeLaw,
  ebbBurn,
  ebbGrow,
  ebbMatter,
  measureLaw,
  OMEGA,
  phi,
  phiInv,
  startEbb,
} from '../src/core/law';

describe('Big', () => {
  it('represents h directly at k=0 and as the height of k arrows at n=0', () => {
    expect(norm(0, 0, 42)).toEqual(num(42));
    expect(norm(0, 1, 30)).toEqual(pow10(num(30)));
    for (const arrows of [2, 3, 4, 20]) expect(norm(0, arrows, 10)).toEqual(hyper(arrows, num(10)));
    expect(toNumber(norm(0, 2, 1.5))).toBeCloseTo(10 ** Math.sqrt(10), 8);
  });

  it('n counts repeated nesting of the arrow count', () => {
    const inner = hyper(4, num(10));
    const nested = arrowBig(inner, num(10));
    expect(nested).toEqual({ n: 1, k: 4, h: 10 });
    expect(arrowBig(nested, num(10))).toEqual({ n: 2, k: 4, h: 10 });
  });

  it('normalizes overflowing heights and arrow counts into the next level', () => {
    expect(num(1e10)).toEqual({ n: 0, k: 1, h: 10 });
    expect(norm(0, KLIM, 10)).toEqual({ n: 1, k: 0, h: KLIM });
    expect(norm(0, 1, 1e10).k).toBe(2);
  });

  it('rounds an exponent boundary without displaying a mantissa of ten', () => {
    expect(fmt(norm(0, 1, 12.999999999999998))).toBe('1.00e13');
  });

  it('formats and orders', () => {
    expect(fmt(num(123))).toBe('123');
    const g = pow10(num(100));
    expect(fmt(g)).toBe('1.00e100');
    const gp = pow10(g);
    expect(fmt(gp)).toBe('10^10^100');
    expect(cmp(gp, g)).toBe(1);
    expect(fmt(hyper(2, num(100)))).toBe('10↑↑100.00');
    expect(fmt(log10(gp))).toBe('1.00e100');
    expect(fmt(add(g, g))).toBe('2.00e100');
    expect(fmt(mulNum(g, 1e5))).toBe('1.00e105');
  });
  it('spells out values below 1e10 without exponent notation, even inside towers and arrows', () => {
    expect(fmt(num(9_876_543_210))).toBe('9,876,543,210');
    expect(fmt(norm(0, 1, 12_345_678))).toBe('10^12,345,678');
    expect(fmt(norm(0, 2, 9_876_543))).toBe('10↑↑9,876,543');
  });
  it('arrow numbers', () => {
    const a = hyper(3, num(10));
    expect(fmt(a)).toBe('10↑↑↑10.00');
    const A = arrowBig(num(500), num(10));
    expect(A.n).toBe(1);
    expect(cmp(A, hyper(99, num(5)))).toBe(1);
  });

  it('subtracts nonnegative amounts across the exponent boundary', () => {
    expect(sub(num(6000), num(500))).toEqual(num(5500));
    expect(toNumber(sub(num(1e12), num(500)))).toBeCloseTo(1e12 - 500, 2);
    expect(toNumber(sub(num(1e12), num(1e12 - 1)))).toBeCloseTo(1, 2);
    expect(sub(num(10), num(20))).toEqual(num(0));
    expect(sub(num(1e12), num(1e12))).toEqual(num(0));
    expect(sub(hyper(3, num(10)), num(6000))).toEqual(hyper(3, num(10)));
  });
});

describe('ebb growth', () => {
  it('keeps a loss of 500 when the output grows from 6000 to a trillion', () => {
    const from = num(6000);
    const ebb = ebbBurn(startEbb(from), 500 / 6000);
    const grown = ebbGrow(ebb, from, num(1e12));
    expect(toNumber(ebbMatter(grown))).toBeCloseTo(1e12 - 500, 2);
  });

  it('preserves the lost amount while growing within an exponent coordinate', () => {
    const from = num(1e12);
    const ebb = ebbBurn(startEbb(from), 1 / 12);
    expect(toNumber(ebbMatter(ebb))).toBeCloseTo(1e11, 2);
    const grown = ebbGrow(ebb, from, num(1e13));
    expect(toNumber(ebbMatter(grown))).toBeCloseTo(9.1e12, 1);
  });

  it('does not amplify a loss when growth is split across coordinate boundaries', () => {
    const from = num(6000);
    const ebb = ebbBurn(startEbb(from), 500 / 6000);
    const halfway = num(1e10);
    const to = num(1e12);
    const split = ebbGrow(ebbGrow(ebb, from, halfway), halfway, to);
    const whole = ebbGrow(ebb, from, to);
    expect(toNumber(ebbMatter(split))).toBeCloseTo(toNumber(ebbMatter(whole)), 2);
  });

  it('adds growth below the peak without restoring the burned matter', () => {
    const ebb = ebbBurn(startEbb(num(6000)), 500 / 6000);
    expect(ebbMatter(ebbGrow(ebb, num(100), num(150)))).toEqual(num(5550));
    expect(ebbGrow(ebb, num(150), num(100))).toBe(ebb);
    expect(ebbGrow(ebb, num(6000), num(6000))).toBe(ebb);
  });

  it('changes coordinates when accumulated growth overtakes the peak', () => {
    const ebb = ebbBurn(startEbb(num(1e9)), 0.1);
    const grown = ebbGrow(ebb, num(0), num(9.5e9));
    expect(toNumber(ebbMatter(grown))).toBeCloseTo(1.04e10, 3);
  });

  it('lets higher arrow classes dominate earlier losses', () => {
    const from = hyper(50, num(10));
    const ebb = ebbBurn(startEbb(from), 0.1);
    const to: Big = { n: 1, k: 3, h: 5 };
    const grown = ebbMatter(ebbGrow(ebb, from, to));
    expect(grown.n).toBe(to.n);
    expect(grown.k).toBe(to.k);
    expect(grown.h).toBeCloseTo(to.h, 8);
  });
});

describe('accrue', () => {
  it('is plain addition for plain numbers', () => {
    expect(accrue(num(1e6), num(100), num(150)).h).toBe(1e6 + 50);
  });

  it('adds growth in the coordinate of the total, less the further the flow is', () => {
    const digits = (x: number) => norm(0, 1, x);
    const gain = (f: number) => accrue(digits(1000), digits(f), digits(f + 1)).h - 1000;
    expect(gain(998)).toBeCloseTo(0.999);
    expect(gain(499)).toBeCloseTo(0.5);
    expect(gain(1)).toBeLessThan(0.01);
    expect(accrue(digits(1000), num(0), num(3)).h).toBeLessThan(1000.001);
    expect(accrue(digits(1000), digits(500), digits(400))).toEqual(digits(1000));
  });

  it('follows the flow once it overtakes', () => {
    expect(accrue(num(100), num(90), num(200))).toEqual(num(200));
  });

  it('grows at every class and never shrinks', () => {
    const tops = [norm(0, 1, 5e9), norm(0, 2, 8), norm(0, 2, 1e6), norm(0, 5, 40)];
    tops.push({ n: 0, k: 99, h: 1e6 }, { n: 1, k: 1, h: 50 }, { n: 30, k: 4, h: 100 });
    for (const m of tops) {
      const f = norm(m.n, m.k, m.h * 0.9);
      const to = norm(m.n, m.k, m.h * 0.91);
      const r = accrue(m, f, to);
      expect(cmp(r, m), JSON.stringify(m)).toBe(1);
      expect(cmp(accrue(r, f, to), r)).toBe(1);
    }
  });

  it('crosses the gaps of the nest coordinate in small steps', () => {
    for (const n of [0, 3]) {
      let m: Big = { n, k: 2, h: 3 };
      for (let i = 0; i < 20000; i++) {
        const next = nestInv(num(nestCoord(m) + 1e-4));
        expect(cmp(next, m)).toBe(1);
        m = next;
      }
      expect(nestCoord(m)).toBeGreaterThan(n + 1);
    }
  });
});

describe('Law', () => {
  it.each([
    [0, num(10), 2, num(16)],
    [1, num(100), 2, num(1e8)],
    [2, pow10(num(10)), Math.log10(2), pow10(num(80))],
  ])('iteration shifts coordinate %i by count times the law step', (j, value, d, expected) => {
    const result = applyLaw({ kind: 'shift', j, d }, value, num(3));
    expect(result.n).toBe(expected.n);
    expect(result.k).toBe(expected.k);
    expect(result.h).toBeCloseTo(expected.h, 8);
  });

  it('higher coordinates measure hyperoperation height and invert back to the value', () => {
    for (const j of [3, 4, 5, 20]) {
      const value = hyper(j - 1, num(10));
      expect(phi(j, value)).toEqual(num(10));
      expect(phiInv(j, num(10))).toEqual(value);
      expect(applyLaw({ kind: 'shift', j, d: 2 }, value, num(3))).toEqual(hyper(j - 1, num(16)));
    }
  });

  it('measures multiplicative / power / exponential', () => {
    const m = measureLaw((x) => mulNum(x, 1e4));
    expect(m).toMatchObject({ kind: 'shift', j: 1 });
    const p = measureLaw((x) => applyLaw({ kind: 'shift', j: 1, d: 4 }, x, log10(x)));
    expect(p).toMatchObject({ kind: 'shift', j: 2 });
    const e = measureLaw((x) => applyLaw(p, x, log10(x)));
    expect(e).toMatchObject({ kind: 'shift', j: 3 });
    const t = measureLaw((x) => applyLaw(e, x, log10(x)));
    expect(t).toMatchObject({ kind: 'shift', j: 4 });
    const pe = measureLaw((x) => applyLaw(t, x, log10(x)));
    expect(pe.kind === 'shift' && pe.j >= 5).toBe(true);
    const w = measureLaw((x) => applyLifted(pe, x, log10(applyLaw(pe, x, num(20)))));
    expect(w).toMatchObject({ kind: 'shift', j: OMEGA });
    const g = applyLaw(w, num(100), num(70));
    expect(g.n).toBeGreaterThanOrEqual(64);
    for (const l of [m, p, e, t, pe, w]) console.log(describeLaw(l), JSON.stringify(l));
  });
});
