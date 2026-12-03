// 賢い bot の探索。時間がかかるので EVAL_SMART=1 のときだけ動かす。
//   EVAL_SMART=1 pnpm test smart --disable-console-intercept
// EVAL_SAVE=dir で世代ごとのビームを保存し、EVAL_FROM=file でそこから続ける
import { readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { TREES } from '../src/core/trees';
import { type Node, replay, describe as show, smartSearch } from './smart';

it.skipIf(!process.env.EVAL_SMART)(
  'smart bot',
  () => {
    const id = process.env.EVAL_SMART === '1' ? 'v2-upkeep' : process.env.EVAL_SMART;
    const tree = TREES.find((t) => t.id === id);
    if (!tree) throw new Error(`unknown tree ${id}`);
    const say = (...a: unknown[]) => console.log(...a);
    const save = process.env.EVAL_SAVE;
    const from = process.env.EVAL_FROM;
    const nodes = smartSearch(tree, {
      beam: Number(process.env.EVAL_BEAM ?? 2),
      maxLen: Number(process.env.EVAL_LEN ?? 3),
      keep: Number(process.env.EVAL_KEEP ?? 2),
      rounds: Number(process.env.EVAL_ROUNDS ?? 2),
      pays: process.env.EVAL_PAYS?.split(',').map(Number),
      say,
      start: from ? (JSON.parse(readFileSync(from, 'utf8')) as Node[]) : undefined,
      onGen: (g, ns) => {
        if (save) writeFileSync(`${save}/g${g}.json`, JSON.stringify(ns));
        say(show(ns[0]));
      },
    });
    say(show(nodes[0]));
  },
  4 * 3600 * 1000,
);

// 見つけた計画を、地形のシードを変えてなぞる。
//   EVAL_TERRAIN=path/g7.json EVAL_SEEDS=1-10 pnpm test smart --disable-console-intercept
it.skipIf(!process.env.EVAL_TERRAIN)(
  'terrain spread',
  () => {
    const tree = TREES.find((t) => t.id === (process.env.EVAL_TREE ?? 'v2-upkeep'));
    if (!tree) throw new Error('unknown tree');
    const nodes = JSON.parse(readFileSync(process.env.EVAL_TERRAIN ?? '', 'utf8')) as Node[];
    const [a, b] = (process.env.EVAL_SEEDS ?? '1-10').split('-').map(Number);
    for (let seed = a; seed <= (b ?? a); seed++)
      for (const terrain of [false, true]) {
        const rs = replay(tree, seed, nodes[0].runs, terrain);
        const total = rs.every((r) => r.ok) ? rs.reduce((x, r) => x + r.ready, 0) : Infinity;
        console.log(
          `@${JSON.stringify({ seed, terrain, total, gens: rs.map((r) => (r.ok ? Math.round(r.ready) : r.why)) })}`,
        );
      }
  },
  4 * 3600 * 1000,
);
