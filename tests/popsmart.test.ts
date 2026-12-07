import { expect, it } from 'vitest';
import { employed, popOf } from '../src/core/pop';
import { newGame } from '../src/core/sim';
import { DEFAULT_TREE } from '../src/core/trees';
import { hooks } from './bot';
import { referencePlan } from './route';
import { finish, runGen } from './smart';

it('Pop が生まれて設備で働く既定ツリーでグラハム数まで到達できる', () => {
  const s = newGame(1, DEFAULT_TREE);
  const populations = new Map<number, { count: number; employed: number }>();
  const descriptor = Object.getOwnPropertyDescriptor(hooks, 'tick');
  let inner = hooks.tick;
  const observe: NonNullable<typeof hooks.tick> = (st, d, dt) => {
    const p = popOf(st);
    const prev = populations.get(st.gen) ?? { count: 0, employed: 0 };
    populations.set(st.gen, {
      count: Math.max(prev.count, p.count),
      employed: Math.max(prev.employed, employed(p)),
    });
    inner?.(st, d, dt);
  };
  Object.defineProperty(hooks, 'tick', {
    configurable: true,
    get: () => observe,
    set: (f: typeof hooks.tick) => {
      inner = f;
    },
  });
  try {
    for (let g = 1; g <= 7; g++) {
      const result = runGen(s, referencePlan(g));
      expect(result.ok, `第${g}世代: ${result.why}`).toBe(true);
      expect(populations.get(g)?.count).toBeGreaterThan(0);
      expect(populations.get(g)?.employed).toBeGreaterThan(0);
      if (g < 7) {
        finish(s, false);
        expect(popOf(s).count).toBe(0);
      }
    }
    expect(s.status).toBe('cleared');
  } finally {
    if (descriptor) Object.defineProperty(hooks, 'tick', descriptor);
    else Reflect.deleteProperty(hooks, 'tick');
  }
}, 30000);
