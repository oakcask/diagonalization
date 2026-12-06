// 各戦略の主流が、いろいろなシードの地形に置けるか。時間がかかるので EVAL_FIT（シードの範囲）のときだけ動かす。
//   EVAL_FIT=1-50 pnpm test fit --disable-console-intercept
// 置けなければ、探索の幅と具現化装置の候補を広げて試し直す（それでも駄目なら本当に置けない見込みが高い）
import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import { hexKey } from '../src/core/hex';
import { type GameState, gateRot } from '../src/core/sim';
import { makeTerrain } from '../src/core/terrain';
import '../src/core/trees';
import type { Block } from './bot';
import { STD_PLANS } from './bot';
import { findLayout, type Node, powerRoom } from './smart';

const G: Block = { t: 'gen' };
const I = (b: number): Block => ({ t: 'building', type: 'iterator', bottle: b });
const B = (b: number): Block => ({ t: 'building', type: 'bottle', bottle: b });
const D = (b: number): Block => ({ t: 'diagblk', type: 'iterator', bottle: b });
const X = (b: number): Block => ({ t: 'diagblk', type: 'diag', bottle: b });
const parse = (code: string, b: number): Block[] =>
  [...code].map((c) => ({ G, I: I(b), B: B(b), D: D(b), X: X(b) })[c] as Block);

// 世代ごとに、どの戦略がどの主流を使うか（smart の探索結果から）
const CHAINS: Record<number, Record<string, string[]>> = {
  2: { II: ['all'] },
  3: { IGGD: ['all'] },
  4: { BGGD: ['pareto'], BGD: ['pareto#3'], IGGD: ['ctl', 'beam'] },
  5: { IGGD: ['pareto', 'pow'], BGGD: ['ctl', 'beam'] },
  6: { BGGX: ['all'] },
  7: { BGGD: ['pareto', 'ctl'], GGGI: ['beam', 'pow'] },
};

// 世代 g・シード seed の地形を用意する（瓶の大きさは見つけた系統と同じ）
function mapOf(base: GameState, seed: number, gen: number): GameState {
  const s = structuredClone(base);
  s.seed = seed;
  s.gen = gen;
  s.terrain = makeTerrain(seed, gen);
  s.pipes = {};
  s.buildings = s.buildings.filter((b) => b.type === 'well' || b.type === 'gate');
  const gate = s.buildings.find((b) => b.type === 'gate');
  if (gate) {
    Object.assign(gate, s.terrain.gate);
    gate.rot = gateRot(s, gate);
  }
  return s;
}

it.skipIf(!process.env.EVAL_FIT)(
  'fits chains on terrain',
  () => {
    const [a, b] = (process.env.EVAL_FIT ?? '1').split('-').map(Number);
    const from = process.env.EVAL_BASE ?? '';
    const base = (JSON.parse(readFileSync(from, 'utf8')) as Node[])[0].s;
    for (let seed = a; seed <= (b ?? a); seed++)
      for (let gen = 1; gen <= 7; gen++) {
        const chains: [string, Block[]][] =
          gen === 1
            ? [['xxGxsGxs', STD_PLANS[0]]]
            : Object.keys(CHAINS[gen]).map((c) => [c, parse(c, gen - 1)]);
        for (const [code, chain] of chains) {
          const s = mapOf(base, seed, gen);
          const t0 = Date.now();
          let level = 'normal';
          let l = findLayout(s, chain);
          if (!l) {
            level = 'wide';
            l = findLayout(s, chain, 40, 48, 96);
          }
          if (!l) level = 'none';
          const room = l ? powerRoom(s, l) : 0;
          console.log(
            `@${JSON.stringify({
              seed,
              gen,
              code,
              shape: s.terrain.shape,
              cells: Object.keys(s.terrain.cells).length,
              gate: hexKey(s.terrain.gate),
              level,
              area: l?.area,
              room,
              ms: Date.now() - t0,
            })}`,
          );
        }
      }
  },
  12 * 3600 * 1000,
);
