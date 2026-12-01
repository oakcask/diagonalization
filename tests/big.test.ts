import { describe, expect, it } from 'vitest';
import {
  add,
  arrowBig,
  type Big,
  cmp,
  fmt,
  hyper,
  log10,
  mulNum,
  nestCoord,
  nestInv,
  norm,
  num,
  pow10,
} from '../src/core/big';
import { accrue, applyLaw, applyLifted, describeLaw, measureLaw, OMEGA } from '../src/core/law';

describe('Big', () => {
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
  it('arrow numbers', () => {
    const a = hyper(3, num(10));
    expect(fmt(a)).toBe('10↑↑↑10.00');
    const A = arrowBig(num(500), num(10));
    expect(A.n).toBe(1);
    expect(cmp(A, hyper(99, num(5)))).toBe(1);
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
