import { it } from 'vitest';
import { LOTTERY, lotteryOf } from '../src/core/lottery';
import { POP } from '../src/core/pop';
import { DEFAULT_TREE } from '../src/core/trees';
import { averageTotal, runReferenceRoute, searchHypePolicy, startRoute } from './route';
import { mmss } from './smart';

const seeds = (process.env.EVAL_LOTTERY ?? '').split('-').map(Number);
for (const kv of (process.env.EVAL_SET ?? '').split(',').filter(Boolean)) {
  const [path, value] = kv.split('=');
  const [root, ...keys] = path.split('.');
  let o = (root === 'POP' ? POP : LOTTERY) as unknown as Record<string, unknown>;
  for (const k of keys.slice(0, -1)) o = o[k] as Record<string, unknown>;
  o[keys[keys.length - 1]] = Number(value);
}
const prizeScale = Number(process.env.EVAL_PRIZE ?? 1);
for (const n of DEFAULT_TREE.nodes)
  if (n.via === 'lottery')
    n.effects = n.effects.map((e) =>
      e.kind === 'unlock'
        ? e
        : { ...e, by: e.kind === 'add' ? e.by * prizeScale : 1 + (e.by - 1) * prizeScale },
    );
const hypes = (process.env.EVAL_HYPES ?? '0,0.2,0.5,1').split(',').map(Number);

it.skipIf(!process.env.EVAL_LOTTERY)(
  '煽りごとの固定ルートの所要時間とくじの結果',
  () => {
    for (let seed = seeds[0]; seed <= (seeds[1] ?? seeds[0]); seed++)
      for (const hype of hypes) {
        const give = (process.env.EVAL_GIVE ?? '')
          .split(',')
          .filter(Boolean)
          .map((x) => x.split(':'));
        const { s, runs, total } = runReferenceRoute(
          startRoute(seed),
          () => hype,
          undefined,
          (st) => {
            st.tech ??= {};
            for (const [id, lv] of give) st.tech[id] = Number(lv);
          },
        );
        process.stdout.write(
          `@${JSON.stringify({
            seed,
            hype,
            total: Math.round(total),
            gens: runs.map((r) => (r.ok ? Math.round(r.ready) : r.why)),
            built: runs.map((r) => Math.round(r.built)),
            pulls: runs.map((r) => r.lottery.pulls),
            workers: runs.map((r) => r.lottery.peakWorkers),
            lab: runs.map((r) => r.lottery.peakLabWorkers),
            won: runs.map((r) => r.lottery.won),
            drawn: lotteryOf(s).drawn.length,
          })} ${mmss(total)}\n`,
        );
      }
  },
  3600000,
);

it.skipIf(!process.env.EVAL_POLICY)(
  '世代ごとの煽りを座標降下で探す',
  () => {
    const [a, b] = (process.env.EVAL_POLICY ?? '1-6').split('-').map(Number);
    const seeds = Array.from({ length: (b ?? a) - a + 1 }, (_, i) => a + i);
    const say = (line: string) => process.stdout.write(`@@ ${line}\n`);
    const choices = (process.env.EVAL_CHOICES ?? '0,0.3,0.5,0.7').split(',').map(Number);
    const { hypes, total } = searchHypePolicy(
      seeds,
      choices,
      Number(process.env.EVAL_START ?? 0.3),
      2,
      say,
    );
    say(`best ${hypes.join(',')} ${(total / 60).toFixed(1)}m`);
  },
  3600000,
);

it.skipIf(!process.env.EVAL_HOLDOUT)(
  '探した方策を別のシードで確かめる',
  () => {
    const [a, b] = (process.env.EVAL_HOLDOUT ?? '7-16').split('-').map(Number);
    const seeds = Array.from({ length: (b ?? a) - a + 1 }, (_, i) => a + i);
    for (const policy of (process.env.EVAL_POLICIES ?? '').split(' ')) {
      const hypes = policy.split(',').map(Number);
      const total = averageTotal(seeds, (g) => hypes[(g - 1) % hypes.length]);
      process.stdout.write(`@@ ${policy} ${(total / 60).toFixed(1)}m\n`);
    }
  },
  3600000,
);
