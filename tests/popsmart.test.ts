// 既定ツリーで Pop と研究を使い、全7世代をクリアする回帰シナリオ。
import { expect, it } from 'vitest';
import { employed, popOf } from '../src/core/pop';
import { newGame } from '../src/core/sim';
import { DEFAULT_TREE } from '../src/core/trees';
import { hooks, STD_PLANS } from './bot';
import { finish, type Plan, runGen } from './smart';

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
  // runGen が設定する研究・発電の判断と一緒に、実際の Pop の活動を観測する。
  Object.defineProperty(hooks, 'tick', {
    configurable: true,
    get: () => observe,
    set: (f: typeof hooks.tick) => {
      inner = f;
    },
  });
  try {
    for (let g = 1; g <= 7; g++) {
      const chain: Plan['chain'] =
        g === 1
          ? STD_PLANS[0]
          : g === 2
            ? [
                { t: 'dev', type: 'iterator', bottle: 1 },
                { t: 'dev', type: 'iterator', bottle: 1 },
              ]
            : g === 7
              ? STD_PLANS[6]
              : [
                  { t: 'dev', type: 'iterator', bottle: g - 1 },
                  { t: 'gen' },
                  { t: 'diagblk', type: g === 6 ? 'diag' : 'iterator', bottle: g - 1 },
                ];
      // 第6世代は読み取りの級と桁数を研究し、その維持費を追加の発電所で支える。
      if (g === 6) chain.splice(2, 0, { t: 'gen' });
      const list =
        g === 2
          ? ['parallel']
          : g === 3
            ? Array<string>(6).fill('digits')
            : g === 6
              ? ['tower', 'arrow', 'digits', 'digits', 'digits']
              : [];
      const result = runGen(s, {
        chain,
        buy: { list, share: g === 2 ? 0.3 : 0.8 },
        pay: 0,
        clear: false,
        first: false,
        sub: 0,
      });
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
