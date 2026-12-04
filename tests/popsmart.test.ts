// 一時的：Pop あり／なしで賢い bot を比べる（POP_OFF=1 で Pop なし）
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { deviants, POP, popOf } from '../src/core/pop';
import type { Derived, GameState } from '../src/core/sim';
import { TREES } from '../src/core/trees';
import { hooks } from './bot';
import { replay, describe as show, smartSearch } from './smart';

const stats = new Map<
  number,
  {
    maxPop: number;
    maxDev: number;
    hungryT: number;
    t: number;
    starved: number;
    demand: number;
    surplus: number;
  }
>();
let last = 0;
let inner: typeof hooks.tick;
let on = false;
Object.defineProperty(hooks, 'tick', {
  get: () => (s: GameState, d: Derived, dt: number) => {
    if (on) {
      const g = stats.get(s.gen) ?? {
        maxPop: 0,
        maxDev: 0,
        hungryT: 0,
        t: 0,
        starved: 0,
        demand: 0,
        surplus: 0,
      };
      stats.set(s.gen, g);
      const p = popOf(s);
      if (p.count < last) g.starved += last - p.count;
      last = p.count;
      g.maxPop = Math.max(g.maxPop, p.count);
      g.maxDev = Math.max(g.maxDev, deviants(p));
      if (p.fed < p.count) g.hungryT += dt;
      g.t += dt;
      g.demand = d.popDemand;
      g.surplus = d.surplus;
    }
    inner?.(s, d, dt);
  },
  set: (f) => {
    inner = f;
  },
});

it(
  'smart pop',
  () => {
    if (process.env.POP_OFF) POP.feed = 0;
    const tag = process.env.POP_OFF ? 'off' : 'on2';
    const tree = TREES.find((t) => t.id === 'v2-upkeep');
    if (!tree) throw new Error('tree');
    const say = (...a: unknown[]) => console.log(`[${tag}]`, ...a);
    const nodes = smartSearch(tree, { beam: 2, maxLen: 3, keep: 2, rounds: 2, say });
    say(show(nodes[0]));
    writeFileSync(
      `${process.env.OUT}/smart-${tag}.json`,
      JSON.stringify(nodes[0].runs.map((r) => r.plan)),
    );
    on = true;
    const rs = replay(tree, 1, nodes[0].runs, false);
    say(`replay ${JSON.stringify(rs.map((r) => (r.ok ? Math.round(r.ready) : r.why)))}`);
    for (const [g, x] of [...stats].sort((a, b) => a[0] - b[0]))
      say(
        `  G${g} pop最大=${x.maxPop} 餓死=${x.starved} 異端最大=${x.maxDev} 飢え=${((x.hungryT / x.t) * 100).toFixed(0)}% 末:消費=${x.demand.toFixed(1)} 余剰=${x.surplus.toFixed(1)}`,
      );
  },
  4 * 3600 * 1000,
);
