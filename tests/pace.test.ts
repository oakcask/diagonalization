import { describe, expect, it } from 'vitest';
import { type Big, fmt, log10, num, pow10, toNumber } from '../src/core/big';
import { applyLaw } from '../src/core/law';
import { measurePace, PaceMeter, type Sample, waitFor } from '../src/core/pace';
import { derive, newGame, turningGrows } from '../src/core/sim';
import { requireValue } from '../src/required';

// 桁数が y(t) の物質を、t の手前 6 秒で測る
function measure(y: (t: number) => number, t: number, turning = true) {
  const at = (u: number): Sample => ({ t: u, v: pow10(num(y(u))) });
  const p = measurePace([at(t - 6), at(t - 3), at(t)], t, turning);
  if (!p) throw new Error('no pace');
  return { p, wait: (digits: number): Big | null => waitFor(p, at(t).v, pow10(num(digits))) };
}

describe('pace', () => {
  it('keeps a constant rate', () => {
    const { p, wait } = measure((t) => 200 + 15 * t, 60);
    expect(p.j).toBe(1);
    expect(toNumber(requireValue(wait(200 + 15 * 160)))).toBeCloseTo(100, 6);
  });

  it('counts the remaining time of a power of t down', () => {
    const y = (t: number) => 300 + 101 * Math.log10(t);
    // 同じ時刻に着くので、見込みは経った分だけ縮む
    for (const t of [30, 60, 600])
      for (const turning of [false, true])
        expect(
          toNumber(requireValue(measure(y, t, turning).wait(y(1000)))) / (1000 - t),
        ).toBeCloseTo(1, 3);
  });

  it('expresses a wait too long for a number', () => {
    const { wait } = measure((t) => 341 + Math.log10(t), 60);
    expect(toNumber(log10(requireValue(wait(3000003)))) / 2999662).toBeCloseTo(1, 4);
    expect(
      fmt(
        requireValue(
          waitFor(measure((t) => 341 + Math.log10(t), 60).p, num(1), pow10(pow10(num(100)))),
        ),
      ),
    ).toContain('10^10^');
  });

  it('does not overestimate when a constant rate is mixed in', () => {
    const y = (t: number) => 200 + 15 * t + 3 * Math.log10(t);
    for (const t of [20, 60])
      expect(toNumber(requireValue(measure(y, t).wait(y(100000)))) / (100000 - t)).toBeCloseTo(
        1,
        3,
      );
  });

  it('takes the latest rate after a sudden slowdown', () => {
    const y = (t: number) => (t < 597 ? 100 * t : 59700 + 10 * (t - 597));
    expect(toNumber(requireValue(measure(y, 600).wait(y(600) + 1000)))).toBeCloseTo(100, 3);
  });

  it('stays steady when the growth is close to the precision', () => {
    // 10^175271 倍の瓶を、桁数で回る再帰的リアクター2台と直列につないだ工場（10^10^15.7）
    const law = { kind: 'shift', j: 1, d: 175271 } as const;
    const f = (t: number) => {
      let x = applyLaw(law, num(4 * t), num(1));
      for (let i = 0; i < 2; i++) x = applyLaw(law, x, log10(x));
      return applyLaw(law, x, num(4));
    };
    const at = (t: number): Sample => ({ t, v: f(t) });
    for (const T of [60, 1800, 7200, 36000])
      for (let i = 0; i < 12; i++) {
        const t = T + i * 0.517;
        const p = measurePace([at(t - 6.1), at(t - 3.03), at(t)], t, false);
        const w = p && waitFor(p, f(t), pow10(pow10(num(100))));
        expect(w && toNumber(log10(w)) / 3.4e7).toBeGreaterThan(0.5);
        expect(w && toNumber(log10(w)) / 3.4e7).toBeLessThan(2);
      }
  });

  it('does not read a jump as a steady rate on a coordinate out of reach', () => {
    const at = (t: number, y: number): Sample => ({ t, v: pow10(num(y)) });
    const p = measurePace([at(0, 342), at(3, 342.01), at(6, 990)], 60, false);
    expect(p?.j ?? 0).toBeLessThanOrEqual(3);
  });
});

describe('PaceMeter', () => {
  it('starts over when the circuit changes, but not when it goes back and forth', () => {
    const s = newGame(1);
    const m = new PaceMeter();
    const tick = (ratio: number) => {
      s.time += 0.5;
      const d = derive(s);
      d.graph.nodes[0].ratio = ratio;
      m.record(s, d);
      return m.samples.length;
    };
    for (let i = 1; i <= 4; i++) expect(tick(0.5)).toBe(i);
    expect(tick(0.6)).toBe(1);
    expect(tick(0.5)).toBe(2);
    expect(tick(0.6)).toBe(3);
    expect(tick(0.7)).toBe(1);
  });
});

describe('turningGrows', () => {
  it('tells whether the turns reach the gate', () => {
    const s = newGame(1);
    s.wellCount = 100;
    s.bottles = [{ id: 1, law: { kind: 'shift', j: 1, d: 1 } } as (typeof s.bottles)[number]];
    const d = derive(s);
    const node = (type: 'well' | 'iterator' | 'gate') => ({
      type,
      active: true,
      ratio: 0.5,
      bottleId: type === 'iterator' ? 1 : null,
      count: 3,
      size: 1 as const,
      rotWired: false,
    });
    d.graph = {
      nodes: [node('well'), node('iterator'), node('gate')],
      edges: [
        { from: 0, fromPort: 0, to: 1, toPort: 0 },
        { from: 1, fromPort: 1, to: 2, toPort: 0 },
      ],
      order: [0, 1, 2],
      cyclic: [false, false, false],
    };
    d.gate = num(1e5);
    expect(turningGrows(s, d)).toBe(true);
    d.graph.nodes[1].rotWired = true;
    expect(turningGrows(s, d)).toBe(false);
    d.graph.nodes[1].rotWired = false;
    d.graph.edges = [{ from: 0, fromPort: 0, to: 2, toPort: 0 }];
    d.gate = num(100);
    expect(turningGrows(s, d)).toBe(false);
  });
});
