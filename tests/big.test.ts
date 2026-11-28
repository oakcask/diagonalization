import { describe, expect, it } from 'vitest';
import { add, cmp, fmt, hyper, log10, mulNum, num, pow10, arrowBig } from '../src/core/big';
import { moveBuilding, newGame, place, placePipe } from '../src/core/sim';
import { applyLaw, applyLifted, measureLaw, describeLaw, OMEGA } from '../src/core/law';

describe('Big', () => {
  it('formats and orders', () => {
    expect(fmt(num(1e100 > 1e10 ? 123 : 0))).toBe('123');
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

describe('placement', () => {
  it('replaces pipes under a new building', () => {
    const s = newGame(1);
    s.obstacles = [];
    const w = s.buildings.find((b) => b.type === 'well')!;
    w.x = 0; w.y = 6;
    for (let x = 3; x < 8; x++) placePipe(s, x, 6, 'm');
    placePipe(s, 4, 7, 'm');
    const b = place(s, 'bigx', 4, 6, 0);
    expect(b).not.toBeNull();
    expect(s.pipes['4,6']).toBeUndefined();
    expect(s.pipes['5,6']).toBeUndefined();
    expect(s.pipes['4,7']).toBeUndefined();
    expect(s.pipes['3,6']).toBeDefined();
    expect(s.pipes['6,6']).toBeDefined();
    // 設備の上には置けない
    expect(place(s, 'smallx', 5, 7, 0)).toBeNull();
  });
});

describe('moving fixed buildings', () => {
  it('moves the singularity and gate, replacing pipes but not buildings', () => {
    const s = newGame(1);
    s.obstacles = [];
    const w = s.buildings.find((b) => b.type === 'well')!;
    const g = s.buildings.find((b) => b.type === 'gate')!;
    placePipe(s, 5, 5, 'm');
    expect(moveBuilding(s, w, 5, 5)).toBe(true);
    expect([w.x, w.y]).toEqual([5, 5]);
    expect(s.pipes['5,5']).toBeUndefined();
    const b = place(s, 'bigx', 8, 8, 0)!;
    expect(moveBuilding(s, g, 9, 9)).toBe(false);
    expect(moveBuilding(s, g, 15, 0)).toBe(true);
    expect(moveBuilding(s, b, 0, 0)).toBe(false);
  });
});
