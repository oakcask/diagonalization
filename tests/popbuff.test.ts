// 一時的：バフの強さを bot で比べる
import { it } from 'vitest';
import { POP, POP_BUFF, popOf } from '../src/core/pop';
import { DEFAULT_TREE } from '../src/core/trees';
import { hooks, playthrough } from './bot';
import { PLANS, POLICIES, row, runPolicy } from './evaluate';

const SETS: Record<string, Record<string, number>> = {
  off: {},
  new: {},
};

let maxPop = 0;
hooks.tick = (s) => {
  maxPop = Math.max(maxPop, popOf(s).count);
};

it('buff sweep', () => {
  const base = { ...POP_BUFF };
  const feed = POP.feed;
  for (const [name, set] of Object.entries(SETS)) {
    Object.assign(POP_BUFF, base, set);
    POP.feed = name === 'off' ? 0 : feed;
    try {
      const ts: string[] = [];
      for (const seed of [1, 2, 3]) {
        maxPop = 0;
        const s = playthrough(seed, false);
        ts.push(
          `${(s.time / 60).toFixed(1)}(${s.history.map((h) => (h.time / 60).toFixed(1)).join('/')})`,
        );
      }
      console.log(`@play ${name.padEnd(4)} ${ts.join('  ')}`);
      console.log(
        `@policy ${row(`${name}/std/mass`, runPolicy(DEFAULT_TREE, PLANS.std, POLICIES.mass))}`,
      );
    } finally {
      Object.assign(POP_BUFF, base);
      POP.feed = feed;
    }
  }
}, 3600000);
