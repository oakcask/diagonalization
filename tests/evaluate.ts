import { requireValue } from '../src/required';
// テクノロジーツリーを bot で比べる。計画（何を建てるか）× 購入方針（何を研究するか）。

import { DEFS } from '../src/core/defs';
import { OMEGA } from '../src/core/law';
import {
  ascend,
  canResearch,
  chooseBreakthrough,
  type GameState,
  newGame,
  startResearch,
} from '../src/core/sim';
import {
  nodeById,
  obtainable,
  setTechStop,
  stat,
  type TechTree,
  techLevel,
  treeOf,
} from '../src/core/tech';
import { type Block, build, EXTRA_WAIT, fixLayout, hooks, runUntil, STD_PLANS } from './bot';

export const IDLE_LIMIT = 36000; // 放置は 10 時間まで許す

export interface Buy {
  list: string[];
  share: number;
}
export type Policy = (s: GameState) => Buy;

export interface GenResult {
  gen: number;
  ok: boolean;
  why: string;
  target: number; // 目標に届いた時刻
  ready: number; // 建設も終わっていて目標にも届いている時刻
  idle: number; // ready までのうち、建設も研究もしていない割合
  bought: Record<string, number>;
  buy: Buy;
}

export const PLANS: Record<string, Block[][]> = {
  std: STD_PLANS,
  // 時間で回るリアクターを最後に1台足す。カウント口の上限を時間で越えられる
  hybrid: STD_PLANS.map((p, i) =>
    i === 0 ? p : [...p, { t: 'dev', type: 'iterator', bottle: i } as Block],
  ),
  // デジタイザーを第2世代で先取りする
  rush: STD_PLANS.map((p, i) =>
    i === 1
      ? [
          { t: 'dev', type: 'iterator', bottle: 1 },
          { t: 'gen' },
          { t: 'diagblk', type: 'iterator', bottle: 1 },
          { t: 'gen' },
        ]
      : p,
  ),
};

const repeat = (id: string, n: number) => Array<string>(n).fill(id);
export const POLICIES: Record<string, Policy> = {
  none: () => ({ list: [], share: 0.5 }),
  rot: (s) => ({
    list:
      s.gen === 1
        ? repeat('teeth', 4)
        : ['rotation', 'rotation', 'overdrive', ...repeat('rotation', 3)],
    share: 0.5,
  }),
  diag: (s) => ({ list: s.gen < 3 ? [] : repeat('readcap', 8), share: 0.5 }),
  mass: (s) => ({
    list:
      s.gen === 1
        ? ['core', 'parallel', 'core']
        : ['core', 'parallel', 'runup', 'runup', 'core', 'parallel', 'runup'],
    share: 0.5,
  }),
};

function upkeepOf(s: GameState, bl: Block): number {
  const k = stat(s, 'costGen') ** (s.gen - 1);
  const inner = 'bottle' in bl ? (s.bottles.find((b) => b.id === bl.bottle)?.upkeep ?? 0) : 0;
  if (bl.t === 'gen') return 1.5 * k;
  const type = bl.type;
  const own = DEFS[type].upkeep * k * (type === 'iterator' ? stat(s, 'iterUpkeep') : 1);
  return own + inner + (bl.t === 'diagblk' ? 2.5 * k : 0);
}

export function runGen(s: GameState, blocks: Block[], buy: Buy): GenResult {
  const g = s.gen;
  const list = [...buy.list];
  s.researchShare = buy.share;
  const before: Record<string, number> = { ...s.tech };
  const r: GenResult = {
    gen: g,
    ok: false,
    why: '',
    target: NaN,
    ready: NaN,
    idle: 0,
    bought: {},
    buy,
  };
  let idle = 0;
  let phase: 'build' | 'run' = 'build';
  for (const n of treeOf(s).nodes) if (n.upkeep) setTechStop(s, n.id, true);
  hooks.buildLimit = IDLE_LIMIT;
  hooks.powerLimit = IDLE_LIMIT;
  hooks.strict = true;
  hooks.fastAfter = 900;
  hooks.upkeep = upkeepOf;
  hooks.tick = (st, d, dt) => {
    while (list.length && canResearch(st, list[0])) {
      // 維持費が払えるようになるまでオーバードライブは見送る
      if (list[0] === 'overdrive' && d.surplus < 8 * stat(st, 'costGen') ** (st.gen - 1)) break;
      startResearch(st, list.shift() as string);
    }
    // 級の維持費は、建て終わってから払う
    const building = st.buildings.some((b) => !b.built);
    if (phase === 'run' && !building)
      for (const id of [...(st.techStop ?? [])]) setTechStop(st, id, false);
    if (s.targetReached && Number.isNaN(r.target)) r.target = s.genTime;
    const busy = !!st.research?.length || st.buildings.some((b) => !b.built);
    if (!busy && Number.isNaN(r.ready)) idle += dt;
  };
  hooks.need = (st, types) => {
    for (const t of types) {
      if (st.unlocked.includes(t)) continue;
      const n = treeOf(st).nodes.find((x) =>
        x.effects.some((e) => e.kind === 'unlock' && e.type === t),
      );
      const pre = n?.requires.flatMap((c) => (c.kind === 'node' ? [c.id] : [])) ?? [];
      runUntil(
        st,
        () => {
          for (const id of [...pre, n?.id ?? '']) if (canResearch(st, id)) startResearch(st, id);
          return st.unlocked.includes(t);
        },
        IDLE_LIMIT,
      );
    }
  };
  try {
    fixLayout(s);
    build(s, blocks);
    phase = 'run';
    runUntil(s, () => s.targetReached || s.status !== 'play', IDLE_LIMIT);
    if (s.status === 'collapsed') throw new Error('collapsed');
    if (!s.targetReached) throw new Error('stuck');
    r.ready = s.genTime;
    if (Number.isNaN(r.target)) r.target = s.genTime;
    r.ok = true;
  } catch (e) {
    r.why = (e as Error).message.slice(0, 40);
  } finally {
    hooks.tick = undefined;
    hooks.need = undefined;
    hooks.upkeep = undefined;
    hooks.strict = undefined;
    hooks.fastAfter = undefined;
  }
  r.idle = idle / (Number.isNaN(r.ready) ? s.genTime : r.ready);
  for (const id in s.tech ?? {}) {
    const n = requireValue(nodeById(s, id));
    const k = techLevel(s, id) - (before[id] ?? 0);
    if (n.via === 'research' && k > 0) r.bought[id] = k;
  }
  return r;
}

export function finishGen(s: GameState) {
  runUntil(s, () => false, EXTRA_WAIT[s.gen - 1]);
  ascend(s);
  if (s.pendingChoice) chooseBreakthrough(s, s.pendingChoice[0]);
}

export function runPolicy(tree: TechTree, plan: Block[][], policy: Policy, seed = 1): GenResult[] {
  const s = newGame(seed, tree);
  const out: GenResult[] = [];
  for (let g = 1; g <= plan.length; g++) {
    const r = runGen(s, plan[g - 1], policy(s));
    out.push(r);
    if (!r.ok) break;
    if (g < plan.length) finishGen(s);
  }
  return out;
}

// 世代ごとに、購入順に1つずつ足して最速を探す（山登り。最適とは限らない）
export function search(tree: TechTree, plan: Block[][], ban: string[] = [], seed = 1): GenResult[] {
  let s = newGame(seed, tree);
  const out: GenResult[] = [];
  for (let g = 1; g <= plan.length; g++) {
    const start = structuredClone(s);
    const attempt = (buy: Buy, limit?: number) => {
      const c = structuredClone(start);
      hooks.deadline = limit;
      const r = runGen(c, plan[g - 1], buy);
      hooks.deadline = undefined;
      return { r, c };
    };
    let best = attempt({ list: [], share: 0.5 });
    const time = (a: typeof best) => (a.r.ok ? a.r.ready : Infinity);
    const ids = treeOf(s)
      .nodes.filter(
        (n) =>
          n.via === 'research' &&
          n.scope === 'gen' &&
          !ban.includes(n.id) &&
          !n.effects.some((e) => e.kind === 'unlock'),
      )
      .map((n) => n.id);
    const starts = !best.r.ok && ids.includes('readcap') ? [repeat('readcap', 8)] : [];
    for (const l of starts) {
      const a = attempt({ list: l, share: 0.5 });
      if (time(a) < time(best)) best = a;
    }
    for (let round = 0; round < 8; round++) {
      let next = best;
      for (const id of ids)
        for (const n of [1, 3])
          for (const share of [0.3, 0.8]) {
            const a = attempt({ list: [...best.r.buy.list, ...repeat(id, n)], share }, time(next));
            if (time(a) < time(next) * 0.99) next = a;
          }
      if (next === best) break;
      best = next;
    }
    out.push(best.r);
    if (!best.r.ok) break;
    s = best.c;
    if (g < plan.length) finishGen(s);
  }
  return out;
}

// 配置も探す。長さ maxLen までの並びを総当たりし、速い順の数個で購入順を探す。
// 瓶の法則が std と同じ級に届かない配置は、次の世代で行き詰まるので捨てる。
const LAW_FLOOR = [1, 1, 2, 3, 4, OMEGA];

function layouts(s: GameState, maxLen: number): Block[][] {
  if (s.gen === 1) return [STD_PLANS[0]];
  const last = s.bottles[s.bottles.length - 1].id;
  const alpha: Block[] = [
    { t: 'gen' },
    { t: 'dev', type: 'iterator', bottle: last },
    { t: 'dev', type: 'bottle', bottle: last },
  ];
  if (obtainable(s, 'burner')) alpha.push({ t: 'diagblk', type: 'iterator', bottle: last });
  if (obtainable(s, 'diag')) alpha.push({ t: 'diagblk', type: 'diag', bottle: last });
  const out: Block[][] = [];
  let level: Block[][] = [[]];
  for (let i = 0; i < maxLen; i++) {
    level = level.flatMap((l) => alpha.map((b) => [...l, b]));
    out.push(...level);
  }
  return out.filter((l) => l.some((b) => b.t !== 'gen'));
}

export interface LayoutResult extends GenResult {
  layout: string;
  free: number; // 研究なしの最速
}

const short = (b: Block) =>
  b.t === 'gen'
    ? 'G'
    : b.t === 'diagblk'
      ? b.type === 'diag'
        ? 'X'
        : 'D'
      : b.type === 'bottle'
        ? 'B'
        : 'I';

export function searchLayouts(
  tree: TechTree,
  opt: { maxLen?: number; keep?: number; rounds?: number; limit?: number; seed?: number } = {},
): LayoutResult[] {
  const { maxLen = 4, keep = 4, rounds = 5, limit = IDLE_LIMIT, seed = 1 } = opt;
  let s = newGame(seed, tree);
  const out: LayoutResult[] = [];
  for (let g = 1; g <= 7; g++) {
    const start = structuredClone(s);
    const attempt = (blocks: Block[], buy: Buy, cut: number) => {
      const c = structuredClone(start);
      hooks.deadline = cut;
      const r = runGen(c, blocks, buy);
      hooks.deadline = undefined;
      let next: GameState | null = null;
      if (r.ok && g < 7) {
        next = structuredClone(c);
        finishGen(next);
        const law = next.bottles[g - 1].law;
        if (law.kind !== 'shift' || law.j < LAW_FLOOR[g - 1]) {
          r.ok = false;
          r.why = 'law';
        }
      }
      return { r, next, blocks, buy };
    };
    type A = ReturnType<typeof attempt>;
    const time = (a: A | null) => (a?.r.ok ? a.r.ready : Infinity);
    const cand = layouts(start, maxLen);
    // 研究なしの最速
    let pool: A[] = [];
    const cutoff = () => (pool.length >= keep ? time(pool[pool.length - 1]) : limit);
    // 研究しないと届かない世代のため、読み取りの研究を一通り買う方針も試す。
    // 配置に要る施設の解放は hooks.need が研究する
    const ids = treeOf(s)
      .nodes.filter(
        (n) =>
          n.via === 'research' &&
          techLevel(s, n.id) < (n.max ?? Infinity) &&
          !n.effects.some((e) => e.kind === 'unlock'),
      )
      .map((n) => n.id);
    const reads = ['digits', 'tower', 'arrow'].filter((id) => ids.includes(id));
    const seeds: string[][] = [[]];
    // 高さはどの級でも効くので、級を上げる研究にも高さを添える
    if (g >= 3)
      for (const id of reads) {
        const klass = id === 'arrow' ? ['tower', 'arrow'] : id === 'tower' ? ['tower'] : [];
        for (const d of klass.length ? [0, 2, 4] : [6])
          seeds.push([...klass.filter((x) => ids.includes(x)), ...repeat('digits', d)]);
      }
    let free = Infinity;
    for (const list of seeds)
      for (const blocks of cand) {
        const a = attempt(
          blocks,
          { list, share: 0.5 },
          list.length ? cutoff() : Math.min(limit, Math.max(cutoff(), 1)),
        );
        if (!a.r.ok) continue;
        if (!list.length) free = Math.min(free, a.r.ready);
        pool = [...pool, a].sort((x, y) => time(x) - time(y)).slice(0, keep);
      }
    let best: A | null = pool[0] ?? null;
    for (const p of pool) {
      let cur = p;
      for (let i = 0; i < rounds; i++) {
        let nx = cur;
        for (const id of ids)
          for (const n of [1, 3])
            for (const share of [0.3, 0.8]) {
              const a = attempt(
                cur.blocks,
                { list: [...cur.buy.list, ...repeat(id, n)], share },
                time(nx),
              );
              if (time(a) < time(nx) * 0.99) nx = a;
            }
        if (nx === cur) break;
        cur = nx;
      }
      if (time(cur) < time(best)) best = cur;
    }
    if (!best) {
      out.push({
        gen: g,
        ok: false,
        why: 'none',
        target: NaN,
        ready: NaN,
        idle: 0,
        bought: {},
        buy: { list: [], share: 0 },
        layout: '',
        free,
      });
      break;
    }
    out.push({ ...best.r, layout: best.blocks.map(short).join(''), free });
    if (process.env.EVAL_PROGRESS) console.log(`  ${layoutRow(out.slice(-1))}`);
    if (best.next) s = best.next;
  }
  return out;
}

export function layoutRow(rs: LayoutResult[]): string {
  return rs
    .map(
      (r) =>
        `G${r.gen} ${r.ok ? mmss(r.ready) : `×${r.why}`} (free ${Number.isFinite(r.free) ? mmss(r.free) : '∞'}) ${r.layout} ${Object.entries(
          r.bought,
        )
          .map(([k, v]) => k + v)
          .join(',')}`,
    )
    .join('\n    ');
}

const mmss = (t: number) =>
  t >= 3600
    ? `${(t / 3600).toFixed(1)}h`
    : t >= 60
      ? `${(t / 60).toFixed(1)}m`
      : `${t.toFixed(0)}s`;

export function total(rs: GenResult[]): number {
  return rs.length === 7 && rs.every((r) => r.ok) ? rs.reduce((a, r) => a + r.ready, 0) : Infinity;
}

export function row(label: string, rs: GenResult[]): string {
  const cells = Array.from({ length: 7 }, (_, i) => {
    const r = rs[i];
    return !r ? '-' : r.ok ? mmss(r.ready) : `×${r.why}`;
  });
  const t = total(rs);
  const idle = rs.reduce((a, r) => a + r.idle * (r.ok ? r.ready : 0), 0);
  const note = Number.isFinite(t) ? `${mmss(t)} idle ${((idle / t) * 100).toFixed(0)}%` : '';
  return [label.padEnd(26), ...cells.map((c) => c.padStart(9)), note.padStart(16)].join(' ');
}

export function boughtRow(rs: GenResult[]): string {
  return rs
    .map(
      (r) =>
        `G${r.gen}[${Object.entries(r.bought)
          .map(([k, v]) => `${k}${v}`)
          .join(' ')}]`,
    )
    .join(' ');
}
