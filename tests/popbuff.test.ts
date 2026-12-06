import { expect, it } from 'vitest';
import { POP, popOf } from '../src/core/pop';
import { playthrough } from './bot';

it.each([false, true])(
  'Pop enabled=%s: 複数シードでクリアできる',
  (enabled) => {
    const feed = POP.feedPerSecond;
    POP.feedPerSecond = enabled ? feed : 0;
    try {
      for (const seed of [1, 2, 3]) {
        const s = playthrough(seed, false);
        expect(s.status, `seed=${seed}`).toBe('cleared');
        if (enabled) expect(popOf(s).count).toBeGreaterThan(0);
        else expect(popOf(s).count).toBe(0);
      }
    } finally {
      POP.feedPerSecond = feed;
    }
  },
  30000,
);
