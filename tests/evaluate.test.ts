// ツリーの比較は時間がかかるので EVAL_TREE=1 のときだけ動かす。
//   EVAL_TREE=1 pnpm test evaluate --disable-console-intercept
import { describe, it } from 'vitest';
import { TREES } from '../src/core/trees';
import {
  boughtRow,
  layoutRow,
  PLANS,
  POLICIES,
  row,
  runPolicy,
  search,
  searchLayouts,
  total,
} from './evaluate';

describe.skipIf(!process.env.EVAL_TREE)('ツリーの評価', () => {
  it.skipIf(process.env.EVAL_LAYOUT)(
    '計画 × 購入方針',
    () => {
      const only = process.env.EVAL_ONLY?.split(',');
      const say = (...a: unknown[]) => console.log(...a);
      for (const tree of TREES) {
        if (only && !only.includes(tree.id)) continue;
        const plans = Object.keys(PLANS).filter((p) => p !== 'rush' || tree.id.endsWith('early'));
        for (const p of plans)
          for (const q of Object.keys(POLICIES))
            if (tree.id !== 'legacy' || q === 'none')
              say(row(`${tree.id}/${p}/${q}`, runPolicy(tree, PLANS[p], POLICIES[q])));
        if (tree.id === 'legacy' || process.env.EVAL_SEARCH === '0') continue;
        for (const p of plans) {
          const best = search(tree, PLANS[p]);
          say(row(`${tree.id}/${p}/search`, best));
          say(`    ${boughtRow(best)}`);
          if (!process.env.EVAL_ABLATE || !Number.isFinite(total(best))) continue;
          for (const id of new Set(best.flatMap((r) => Object.keys(r.bought)))) {
            const without = search(tree, PLANS[p], [id]);
            say(`    -${id}: ${(total(without) / total(best)).toFixed(2)}x`);
          }
        }
      }
    },
    3600000,
  );
  it('配置も探す', () => {
    const only = (process.env.EVAL_LAYOUT ?? '').split(',');
    for (const tree of TREES)
      if (only.includes(tree.id))
        console.log(`${tree.id}\n    ${layoutRow(searchLayouts(tree, { keep: 3, rounds: 3 }))}`);
  }, 14400000);
});
