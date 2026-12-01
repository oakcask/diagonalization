// 反転の評価は時間がかかるので EVAL_MIRROR（地形のシードをコンマ区切り）のときだけ動かす。
//   EVAL_MIRROR=1,2 pnpm test layout --disable-console-intercept
import { describe, expect, it } from 'vitest';
import type { GameState } from '../src/core/sim';
import { playthrough, STD_PLANS, strip } from './bot';
import { gateAt, type LayoutOpt, layoutPlacer, netTurn, searchLayout } from './layout';

const TRIES = 8;

// 実際の地形で通しで遊ぶ
function play(seed: number, opt: LayoutOpt) {
  const gens: { area: number; turns: number; tries: number; mirrored: number }[] = [];
  const s = playthrough(seed, false, (st, plan) => {
    for (let n = 0; n < TRIES; n++) {
      const l = searchLayout(st, plan, { ...opt, seed: n + 1, gate: gateAt(st, n) });
      if (!l) continue;
      gens.push({ area: l.area, turns: l.turns, tries: n + 1, mirrored: l.mirrored });
      return layoutPlacer(l);
    }
    throw new Error(`no layout in generation ${st.gen}`);
  });
  return { s, gens };
}

describe('layout bot', () => {
  it('measures turns clockwise', () => {
    const p = (...c: [number, number][]) => netTurn(c.map(([q, r]) => ({ q, r })));
    expect(p([0, 0], [1, 0], [2, 0])).toBe(0);
    expect(p([0, 0], [1, 0], [1, 1], [0, 2])).toBe(2);
    expect(p([0, 0], [1, 0], [2, -1], [2, -2])).toBe(-2);
  });

  it('clears the game on real terrain with mirrored facilities', () => {
    const { s, gens } = play(1, { mirror: true, beam: 6, samples: 12 });
    expect(s.status).toBe('cleared');
    expect(gens.some((g) => g.mirrored > 0)).toBe(true);
  }, 60000);
});

describe.skipIf(!process.env.EVAL_MIRROR)('反転の評価', () => {
  it('反転の有無を比べる', () => {
    const say = (o: object) => console.log(`@${JSON.stringify(o)}`);
    for (const ts of (process.env.EVAL_MIRROR ?? '').split(',').map(Number)) {
      const states: GameState[] = [];
      playthrough(ts, false, (st, plan) => {
        states.push(structuredClone(st));
        return strip(st, plan);
      });
      for (const st of states)
        for (const hand of [0, 1, -1] as const)
          for (let n = 0; n < 4; n++)
            for (const mirror of [false, true]) {
              const l = searchLayout(st, STD_PLANS[st.gen - 1], {
                mirror,
                hand,
                seed: n + 1,
                gate: gateAt(st, n),
              });
              say({
                kind: 'layout',
                ts,
                gen: st.gen,
                hand,
                n,
                mirror,
                ok: !!l,
                area: l?.area,
                turns: l?.turns,
                mirrored: l?.mirrored,
                flippable: l?.flippable,
              });
            }
      for (const mirror of [false, true]) {
        try {
          const { s, gens } = play(ts, { mirror });
          say({ kind: 'play', ts, mirror, status: s.status, time: s.time, gens });
        } catch (e) {
          say({ kind: 'play', ts, mirror, status: (e as Error).message });
        }
      }
    }
  }, 7200000);
});
