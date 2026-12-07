import { pose } from '../src/core/defs';
import { parseHex } from '../src/core/hex';
import { type Building, type GameState, place } from '../src/core/sim';

export function builtLab(s: GameState): Building {
  if (!s.unlocked.includes('lab')) s.unlocked.push('lab');
  for (const k in s.terrain.cells) {
    const b = place(s, 'lab', parseHex(k), pose());
    if (b) return Object.assign(b, { built: true, progress: b.cost });
  }
  throw new Error('no room for a lab');
}
