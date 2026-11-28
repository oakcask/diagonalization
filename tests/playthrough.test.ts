import { describe, expect, it } from 'vitest';
import { playthrough } from './bot';

describe('playthrough', () => {
  it('a scripted bot can reach Graham number (clear)', () => {
    const s = playthrough(1, true);
    expect(s.status).toBe('cleared');
  }, 60000);
});
