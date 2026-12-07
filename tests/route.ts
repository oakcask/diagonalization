import { type GameState, newGame } from '../src/core/sim';
import { DEFAULT_TREE } from '../src/core/trees';
import { STD_PLANS } from './bot';
import { finish, type GenRun, type Plan, runGen } from './smart';

export function referencePlan(gen: number, hype = 0): Plan {
  const chain: Plan['chain'] =
    gen === 1
      ? STD_PLANS[0]
      : gen === 2
        ? [
            { t: 'building', type: 'iterator', bottle: 1 },
            { t: 'building', type: 'iterator', bottle: 1 },
          ]
        : gen === 7
          ? STD_PLANS[6]
          : [
              { t: 'building', type: 'iterator', bottle: gen - 1 },
              { t: 'gen' },
              { t: 'diagblk', type: gen === 6 ? 'diag' : 'iterator', bottle: gen - 1 },
            ];
  if (gen === 6) chain.splice(2, 0, { t: 'gen' });
  const list =
    gen === 2
      ? ['parallel']
      : gen === 3
        ? Array<string>(6).fill('digits')
        : gen === 6
          ? ['tower', 'arrow', 'digits', 'digits', 'digits']
          : [];
  return {
    chain,
    buy: { list, share: gen === 2 ? 0.3 : 0.8, hype },
    maxPowerPaybackSeconds: 0,
    removePowerBeforeMainBottle: false,
    prioritizePowerConstruction: false,
    initialRebottleCount: 0,
  };
}

export interface RouteRun {
  s: GameState;
  runs: GenRun[];
  total: number;
}

export function runReferenceRoute(
  s: GameState,
  hypeOf: (gen: number) => number = () => 0,
  onGen?: (s: GameState, run: GenRun) => void,
  beforeGen?: (s: GameState) => void,
): RouteRun {
  const runs: GenRun[] = [];
  for (let g = s.gen; g <= 7; g++) {
    beforeGen?.(s);
    const run = runGen(s, referencePlan(g, hypeOf(g)));
    runs.push(run);
    onGen?.(s, run);
    if (!run.ok) break;
    if (g < 7) finish(s, false);
  }
  const total =
    runs.every((r) => r.ok) && runs.length === 7 ? runs.reduce((a, r) => a + r.ready, 0) : Infinity;
  return { s, runs, total };
}

export const startRoute = (seed: number) => newGame(seed, DEFAULT_TREE);

export function averageTotal(seeds: number[], hypeOf: (gen: number) => number): number {
  let sum = 0;
  for (const seed of seeds) sum += runReferenceRoute(startRoute(seed), hypeOf).total;
  return sum / seeds.length;
}

export function searchHypePolicy(
  seeds: number[],
  choices: number[],
  start: number,
  rounds = 2,
  say: (line: string) => void = () => {},
): { hypes: number[]; total: number } {
  const hypes = Array<number>(7).fill(start);
  let best = averageTotal(seeds, (g) => hypes[g - 1]);
  say(`start ${hypes.join(',')} ${(best / 60).toFixed(1)}m`);
  for (let round = 0; round < rounds; round++) {
    let moved = false;
    for (let g = 0; g < 7; g++)
      for (const h of choices) {
        if (h === hypes[g]) continue;
        const trial = hypes.map((x, i) => (i === g ? h : x));
        const total = averageTotal(seeds, (gen) => trial[gen - 1]);
        if (total < best * 0.998) {
          best = total;
          hypes[g] = h;
          moved = true;
          say(`G${g + 1}→${h}: ${hypes.join(',')} ${(best / 60).toFixed(1)}m`);
        }
      }
    if (!moved) break;
  }
  return { hypes, total: best };
}
