// 賢い bot：主流の配置と研究に加えて、瓶を発電所として置く・取り替える判断も探す。
//   - 主流（目標へ届く回路）は、ブロックの並びを総当たりする（evaluate.ts の searchLayouts と同じ）
//   - 発電：主流の外に瓶を置く。元が取れるまでの秒数（建設費 ÷ 正味の生成）がしきい値 pay 未満なら置き、
//     置いた瓶より良い瓶があれば、弱い瓶から取り替える
//   - アセンションの前に、発電用の瓶を残すか外すか（次の瓶の生成と建設費が変わる）
//   - 世代をまたいでビーム探索する（1世代だけ速くても、次の瓶が悪ければ後で遅れる）
import { fmt } from '../src/core/big';
import { pose } from '../src/core/defs';
import { type Hex, hexDist, hexKey, neighbors, parseHex } from '../src/core/hex';
import { describeLaw, OMEGA } from '../src/core/law';
import {
  ascend,
  type Building,
  buildTopology,
  canResearch,
  costOf,
  type Derived,
  type GameState,
  makeBottle,
  newGame,
  place,
  remove,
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
import { cellsOf } from '../src/core/wiring';
import { type Block, build, hooks, type Placer, runUntil, STD_PLANS, strip } from './bot';
import { type Buy, IDLE_LIMIT } from './evaluate';
import { gateAt, type Layout, layoutPlacer, searchLayout } from './layout';

// 発電用の瓶を置くマス。主流（r = -2..2）から離した段に、3マスの瓶も置けるよう間を空ける
const POWER_ROWS = [5, 7, 9, 11];
const POWER_COLS = [0, 3, 6, 9, 12];
const POWER_SLOTS = POWER_ROWS.flatMap((r) => POWER_COLS.map((q) => ({ q, r })));

function widen(s: GameState) {
  for (let r = 3; r <= 12; r++)
    for (let q = 0; q < 16; q++) s.terrain.cells[hexKey({ q, r })] = { terrain: 'plain' };
}

// 発電用に置いた瓶の印（structuredClone でも残る）
type Tagged = Building & { pw?: true };
const isPower = (b: Building) => (b as Tagged).pw === true;

// 発電用の瓶を置いてよいマス。strip では決まった段、実地形では主流の配置と、そのまわり1マスを避けた空き地
let powerSlots: (s: GameState) => Hex[] = () => POWER_SLOTS;

export function terrainSlots(s: GameState, l: Layout | null): Hex[] {
  const keep = new Set<string>();
  const add = (h: Hex) => {
    keep.add(hexKey(h));
    for (const n of neighbors(h)) keep.add(hexKey(n));
  };
  for (const b of s.buildings) if (!isPower(b)) for (const h of cellsOf(b)) add(h);
  if (l) {
    add(l.gate);
    for (const st of l.steps) {
      for (const it of st.items) for (const h of cellsOf(it)) add(h);
      for (const p of st.paths) for (const h of p.cells) add(h);
    }
    for (const path of l.starts) for (const h of path) add(h);
  }
  const center = { q: 0, r: 0 };
  // 3マスの瓶でも主流にかからないよう、足元が全部空いているマスだけ
  const open = (h: Hex) => h && hexKey(h) in s.terrain.cells && !keep.has(hexKey(h));
  return Object.keys(s.terrain.cells)
    .map(parseHex)
    .filter((h) => cellsOf({ ...h, size: 3, rot: 0, mirror: false }).every(open))
    .sort((a, b) => hexDist(b, center) - hexDist(a, center));
}

// 実地形で主流の配置を探す（具現化装置の位置を変えて何度か試す）
export function findLayout(
  s: GameState,
  chain: Block[],
  tries = 8,
  beam?: number,
  samples?: number,
): Layout | null {
  for (let n = 0; n < tries; n++) {
    const l = searchLayout(s, chain, {
      mirror: true,
      seed: n + 1,
      gate: gateAt(s, n),
      beam,
      samples,
    });
    if (l) return l;
  }
  return null;
}

function terrainLayout(s: GameState, chain: Block[]): Layout {
  // 環礁などで見つからないときは、探索を広げて試し直す
  const l = findLayout(s, chain) ?? findLayout(s, chain, 40, 48, 96);
  if (!l) throw new Error('layout');
  return l;
}

// 主流を置いたあと、3マスの瓶を互いに離して何本置けるか（発電用の瓶の余地）
export function powerRoom(s: GameState, l: Layout, max = 8): number {
  const taken = new Set<string>();
  let n = 0;
  for (const h of terrainSlots(s, l)) {
    const cells = cellsOf({ ...h, size: 3, rot: 0, mirror: false });
    if (cells.some((c) => taken.has(hexKey(c)))) continue;
    for (const c of cells) {
      taken.add(hexKey(c));
      for (const x of neighbors(c)) taken.add(hexKey(x));
    }
    if (++n >= max) break;
  }
  return n;
}
const net = (s: GameState, id: number | null) => {
  const bt = s.bottles.find((b) => b.id === id);
  return bt ? bt.power - bt.upkeep : 0;
};

export interface Plan {
  chain: Block[];
  buy: Buy;
  pay: number; // 元が取れるまでの秒数がこれ未満なら、発電用の瓶を置く（0 なら置かない）
  // 主流に瓶を使うブロックを置く直前に、発電用の瓶を外す。2台目以降の建設費の倍率は瓶の種類によらず
  // 数で決まるので、安い瓶を並べたままだと高い瓶が倍々になる。外した瓶は半額が返り、あとで置き直す
  clear: boolean;
  first: boolean; // 発電用の瓶を、主流より先に建てる
  // 詰め直し：世代のはじめに発電用の瓶をこの数だけ並べて詰め直し、まとめた瓶で始め直す（0 ならしない）。
  // マップが空になるので、2台目以降の建設費の倍率は最初からになる
  sub: number;
}

export interface PowerLog {
  placed: number; // 置いた回数
  swapped: number; // 取り替えた回数
  cleared: number; // 主流の瓶のために外した回数
}

// 発電用の瓶の判断。1台ずつ、建設中のものがなければ次を決める
function powerTick(s: GameState, pay: number, first: boolean, log: PowerLog, most = Infinity) {
  if (pay <= 0 || s.targetReached) return;
  if (s.buildings.some((b) => !b.built && isPower(b))) return;
  const cands = s.bottles.filter((b) => b.power - b.upkeep > 0.5);
  if (!cands.length) return;
  const each = 1 + stat(s, 'copyGrowth');
  const placed = s.buildings.filter(isPower);
  if (placed.length >= most) return;
  const worst = placed.reduce<Building | null>(
    (a, b) => (!a || net(s, b.bottleId) < net(s, a.bottleId) ? b : a),
    null,
  );
  type Act = { id: number; swap: Building | null; back: number };
  let best: Act | null = null;
  for (const bt of cands) {
    const cost = costOf(s, 'bottle', bt.id).build;
    const gain = bt.power - bt.upkeep;
    if (placed.length < 20) {
      const back = cost / gain;
      if (!best || back < best.back) best = { id: bt.id, swap: null, back };
    }
    if (worst) {
      const g = gain - net(s, worst.bottleId);
      if (g > 0.5) {
        const back = (cost / each - worst.cost * 0.5) / g;
        if (!best || back < best.back) best = { id: bt.id, swap: worst, back };
      }
    }
  }
  if (!best || best.back > pay) return;
  if (!s.unlocked.includes('bottle')) {
    if (canResearch(s, 'unlock-bottle')) startResearch(s, 'unlock-bottle');
    return;
  }
  let b: Building | null = null;
  if (best.swap) {
    const at = { q: best.swap.q, r: best.swap.r };
    remove(s, at);
    log.swapped++;
    b = place(s, 'bottle', at, pose(), best.id);
  } else {
    // 瓶にも入出力の口があるので、隣のものと直結しない場所を選ぶ
    const edges = () => {
      const t = buildTopology(s);
      return `${t.graph.edges.length}:${t.badNets.size}`;
    };
    const before = edges();
    for (const at of powerSlots(s)) {
      b = place(s, 'bottle', at, pose(), best.id);
      if (b && edges() !== before) {
        remove(s, b);
        b = null;
      }
      if (b) break;
    }
    if (b) log.placed++;
  }
  if (!b) return;
  (b as Tagged).pw = true;
  if (first) b.buildPriority = 1;
}

const usesBottle = (bl: Block) =>
  bl.t === 'diagblk' || (bl.t === 'dev' && 'bottle' in bl && bl.bottle != null);

export interface GenRun {
  gen: number;
  ok: boolean;
  why: string;
  ready: number;
  plan: Plan;
  power: PowerLog;
  bought: Record<string, number>;
  // 目標に届いた時点の反物質の内訳
  supply: Derived['breakdown'] | null;
  bottles: number[]; // 発電用に置いた瓶の id
  sub?: string; // 詰め直した瓶
}

// terrain なら実地形のまま置く（strip は地形をまっすぐな帯に差し替える）
export function runGen(s: GameState, plan: Plan, limit = IDLE_LIMIT, terrain = false): GenRun {
  const list = [...plan.buy.list];
  s.researchShare = plan.buy.share;
  const before: Record<string, number> = { ...s.tech };
  const r: GenRun = {
    gen: s.gen,
    ok: false,
    why: '',
    ready: NaN,
    plan,
    power: { placed: 0, swapped: 0, cleared: 0 },
    bought: {},
    supply: null,
    bottles: [],
  };
  const t0 = s.time;
  let phase: 'pre' | 'build' | 'run' = plan.sub > 0 ? 'pre' : 'build';
  for (const n of treeOf(s).nodes) if (n.upkeep) setTechStop(s, n.id, true);
  hooks.buildLimit = IDLE_LIMIT;
  hooks.powerLimit = IDLE_LIMIT;
  hooks.strict = true;
  hooks.fastAfter = 900;
  hooks.deadline = limit;
  hooks.upkeep = undefined;
  hooks.tick = (st, d) => {
    while (list.length && canResearch(st, list[0])) {
      if (list[0] === 'overdrive' && d.surplus < 8) break;
      startResearch(st, list.shift() as string);
    }
    if (phase === 'run' && !st.buildings.some((b) => !b.built))
      for (const id of [...(st.techStop ?? [])]) setTechStop(st, id, false);
    if (phase === 'pre') powerTick(st, Infinity, true, r.power, plan.sub);
    else powerTick(st, plan.pay, plan.first, r.power);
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
    if (phase === 'pre') {
      if (terrain) {
        powerSlots = (st) => terrainSlots(st, null);
      } else {
        strip(s, plan.chain);
        widen(s);
        powerSlots = () => POWER_SLOTS;
      }
      if (!s.bottles.some((b) => b.power - b.upkeep > 0.5)) throw new Error('nosub');
      const built = () => s.buildings.filter((b) => isPower(b) && b.built).length;
      runUntil(s, () => built() >= plan.sub && s.buildings.every((b) => b.built), IDLE_LIMIT);
      if (built() < plan.sub) throw new Error('sub');
      const b = ascend(s, true);
      r.sub = `#${b.id} power=${b.power.toFixed(1)} upkeep=${b.upkeep.toFixed(1)} build=${b.build.toFixed(0)}`;
      hooks.deadline = limit - (s.time - t0);
      phase = 'build';
    }
    let inner: Placer;
    if (terrain) {
      const l = terrainLayout(s, plan.chain);
      inner = layoutPlacer(l);
      powerSlots = (st) => terrainSlots(st, l);
    } else {
      inner = strip(s, plan.chain);
      widen(s);
      powerSlots = () => POWER_SLOTS;
    }
    const placer = {
      ...inner,
      block(st: GameState, bl: Block) {
        if (plan.clear && usesBottle(bl))
          for (const b of st.buildings.filter(isPower)) {
            remove(st, b);
            r.power.cleared++;
          }
        inner.block(st, bl);
      },
    };
    build(s, plan.chain, undefined, placer);
    phase = 'run';
    const w = runUntil(s, () => s.targetReached || s.status !== 'play', IDLE_LIMIT);
    if (s.status === 'collapsed') throw new Error('collapsed');
    if (!s.targetReached) throw new Error('stuck');
    r.ready = s.time - t0;
    r.supply = w.d.breakdown;
    r.ok = true;
  } catch (e) {
    r.why = (e as Error).message.slice(0, 40);
  } finally {
    hooks.tick = undefined;
    hooks.need = undefined;
    hooks.strict = undefined;
    hooks.fastAfter = undefined;
    hooks.deadline = undefined;
  }
  r.bottles = s.buildings.filter((b) => isPower(b) && b.built).map((b) => b.bottleId ?? 0);
  for (const id in s.tech ?? {}) {
    const n = nodeById(s, id);
    const k = techLevel(s, id) - (before[id] ?? 0);
    if (n?.via === 'research' && k > 0) r.bought[id] = k;
  }
  return r;
}

// アセンション。drop なら発電用の瓶を外してから詰める（次の瓶が安く、弱くなる）
export function finish(s: GameState, drop: boolean) {
  for (const b of s.buildings.filter((x) => isPower(x) || !x.built)) {
    if (!drop && isPower(b) && b.built) continue;
    remove(s, b);
  }
  return ascend(s);
}

const LAW_FLOOR = [1, 1, 2, 3, 4, OMEGA];

function chains(s: GameState, maxLen: number): Block[][] {
  if (s.gen === 1) return [STD_PLANS[0]];
  const last = s.bottles.filter((b) => !b.sub).at(-1)?.id ?? 1;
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

export const short = (b: Block) =>
  b.t === 'gen'
    ? 'G'
    : b.t === 'diagblk'
      ? b.type === 'diag'
        ? 'X'
        : 'D'
      : b.type === 'bottle'
        ? 'B'
        : b.type === 'iterator'
          ? 'I'
          : b.type === 'bigx'
            ? 'x'
            : 's';

const repeat = (id: string, n: number) => Array<string>(n).fill(id);

interface Attempt {
  r: GenRun;
  end: GameState; // 目標に届いた時点（アセンション前）
}

export interface SearchOpt {
  maxLen?: number;
  keep?: number; // 主流の候補をいくつ残して磨くか
  rounds?: number;
  beam?: number;
  pays?: number[];
  seed?: number;
  say?: (...a: unknown[]) => void;
  onGen?: (g: number, nodes: Node[]) => void;
  start?: Node[]; // 途中の世代から始める
}

const PAYS = [0, 60, 180, 600, 1800];

// 1世代ぶんの探索。速い順に、互いに違う計画をいくつか返す
export function searchGen(start: GameState, opt: SearchOpt): Attempt[] {
  const { maxLen = 3, keep = 3, rounds = 3, pays = PAYS } = opt;
  const g = start.gen;
  const attempt = (plan: Plan, cut: number): Attempt => {
    const c = structuredClone(start);
    const r = runGen(c, plan, cut);
    // 瓶の法則が足りない配置は、次の世代で行き詰まるので捨てる
    if (r.ok && g < 7) {
      const law = makeBottle(c, false).law;
      if (law.kind !== 'shift' || law.j < LAW_FLOOR[g - 1]) {
        r.ok = false;
        r.why = 'law';
      }
    }
    return { r, end: c };
  };
  const time = (a: Attempt | null) => (a?.r.ok ? a.r.ready : Infinity);
  let pool: Attempt[] = [];
  const cutoff = () => (pool.length >= keep ? time(pool[pool.length - 1]) : IDLE_LIMIT);
  const push = (a: Attempt) => {
    if (!a.r.ok) return;
    pool = [...pool, a].sort((x, y) => time(x) - time(y)).slice(0, keep);
  };
  // 研究しないと届かない世代のため、読み取りの研究を買う方針も試す
  const ids = treeOf(start)
    .nodes.filter(
      (n) =>
        n.via === 'research' &&
        techLevel(start, n.id) < (n.max ?? Infinity) &&
        !n.effects.some((e) => e.kind === 'unlock'),
    )
    .map((n) => n.id);
  const seeds: string[][] = [[]];
  if (g >= 3) {
    if (ids.includes('digits')) seeds.push(repeat('digits', 6));
    if (ids.includes('tower')) seeds.push(['tower']);
    if (ids.includes('arrow')) seeds.push(['tower', 'arrow'].filter((x) => ids.includes(x)));
  }
  const cand = chains(start, maxLen);
  // 主流の候補：発電はそこそこ（pay = 180）で総当たり
  for (const list of seeds)
    for (const chain of cand)
      push(
        attempt(
          { chain, buy: { list, share: 0.5 }, pay: 0, clear: false, first: false, sub: 0 },
          cutoff(),
        ),
      );
  // 主流ごとに、発電のしきい値と研究を山登りで磨く。
  // 発電用の瓶を使うと目先は速くても、建設費の倍率が瓶に持ち越されて後の世代で遅れることがある。
  // ビームで後の世代まで比べられるよう、使わない最良の計画も残す
  const plain = (a: Attempt) => a.r.plan.pay === 0 && a.r.plan.sub === 0;
  let bestPlain: Attempt | null = pool[0] ?? null;
  const out: Attempt[] = [];
  for (const p of pool) {
    let cur = p;
    for (let i = 0; i < rounds; i++) {
      let nx = cur;
      const tries: Plan[] = [];
      for (const pay of pays)
        for (const clear of [false, true])
          for (const first of [false, true])
            if (pay > 0 || (!clear && !first)) tries.push({ ...cur.r.plan, pay, clear, first });
      if (g >= 2)
        // 詰め直した瓶は発電用に置かないと意味がない
        for (const sub of [0, 2, 3, 4])
          if (sub !== cur.r.plan.sub)
            tries.push({ ...cur.r.plan, sub, pay: cur.r.plan.pay || 600, clear: true });
      for (const id of ids)
        for (const n of [1, 3])
          for (const share of [0.3, 0.8])
            tries.push({
              ...cur.r.plan,
              buy: { list: [...cur.r.plan.buy.list, ...repeat(id, n)], share },
            });
      for (const plan of tries) {
        const a = attempt(plan, time(nx));
        if (time(a) < time(nx) * 0.99) nx = a;
        if (plain(a) && time(a) < time(bestPlain)) bestPlain = a;
      }
      if (nx === cur) break;
      cur = nx;
    }
    out.push(cur);
  }
  if (bestPlain && !out.includes(bestPlain)) out.push(bestPlain);
  return out.sort((x, y) => time(x) - time(y));
}

export interface Node {
  s: GameState;
  total: number;
  runs: (GenRun & { drop?: boolean; bottle?: string })[];
}

export function smartSearch(tree: TechTree, opt: SearchOpt = {}): Node[] {
  const { beam = 3, seed = 1, say = () => {} } = opt;
  let nodes: Node[] = opt.start ?? [{ s: newGame(seed, tree), total: 0, runs: [] }];
  for (let g = nodes[0].s.gen; g <= 7; g++) {
    const next: Node[] = [];
    for (const nd of nodes) {
      const found = searchGen(nd.s, opt);
      if (!found.length) {
        next.push({
          ...nd,
          total: Infinity,
          runs: [
            ...nd.runs,
            {
              ...runGen(
                structuredClone(nd.s),
                {
                  chain: [],
                  buy: { list: [], share: 0.5 },
                  pay: 0,
                  clear: false,
                  first: false,
                  sub: 0,
                },
                1,
              ),
              why: 'none',
            },
          ],
        });
        continue;
      }
      for (const a of found) {
        if (g === 7) {
          next.push({ s: a.end, total: nd.total + a.r.ready, runs: [...nd.runs, a.r] });
          continue;
        }
        for (const drop of a.r.bottles.length ? [false, true] : [false]) {
          const s = structuredClone(a.end);
          const b = finish(s, drop);
          if (b.law.kind !== 'shift' || b.law.j < LAW_FLOOR[g - 1]) continue;
          const bottle = `#${b.id} ${describeLaw(b.law)} power=${b.power.toFixed(1)} upkeep=${b.upkeep.toFixed(1)} build=${b.build.toFixed(0)}`;
          next.push({
            s,
            total: nd.total + a.r.ready,
            runs: [...nd.runs, { ...a.r, drop, bottle }],
          });
        }
      }
    }
    if (!next.length) {
      say(`G${g}: no plan keeps the law floor`);
      for (const n of nodes) n.total = Infinity;
      break;
    }
    nodes = prune(next, beam);
    say(`G${g}: ${nodes.map((n) => mmss(n.total)).join(' / ')}`);
    opt.onGen?.(g, nodes);
    if (!Number.isFinite(nodes[0]?.total)) break;
  }
  return nodes;
}

// 合計時間だけで切ると、今の世代で少し速いが瓶を高くした（複製の割増）系統ばかり残る。
// （合計時間, 最新の瓶の建設費, 瓶の出力）でパレート非劣なものを時間順に優先し、残りを時間順で埋める。
function prune(next: Node[], beam: number): Node[] {
  const sorted = next.sort((a, b) => a.total - b.total);
  const last = (n: Node) => n.s.bottles.at(-1);
  const kept: Node[] = [];
  for (const n of sorted) {
    if (kept.length >= beam) break;
    const b = last(n);
    const dominated = kept.some((k) => {
      const kb = last(k);
      return !b || !kb || (kb.build <= b.build && kb.power >= b.power);
    });
    if (!dominated) kept.push(n);
  }
  for (const n of sorted) {
    if (kept.length >= beam) break;
    if (!kept.includes(n)) kept.push(n);
  }
  return kept.sort((a, b) => a.total - b.total);
}

export const mmss = (t: number) =>
  !Number.isFinite(t)
    ? '∞'
    : t >= 3600
      ? `${(t / 3600).toFixed(1)}h`
      : t >= 60
        ? `${(t / 60).toFixed(1)}m`
        : `${t.toFixed(0)}s`;

export function describe(n: Node): string {
  const lines = [`total ${mmss(n.total)}`];
  for (const r of n.runs) {
    const sup = r.supply;
    const parts = sup
      ? `base ${sup.base.toFixed(0)} ms ${sup.milestones.toFixed(0)} gate ${sup.gate.toFixed(0)} gens ${sup.generators.toFixed(0)} bottles ${sup.bottles.toFixed(0)}`
      : '';
    const bought = Object.entries(r.bought)
      .map(([k, v]) => k + v)
      .join(',');
    lines.push(
      `  G${r.gen} ${r.ok ? mmss(r.ready) : `×${r.why}`} chain=${r.plan.chain.map(short).join('')} pay=${r.plan.pay}${r.plan.clear ? ' clear' : ''}${r.plan.first ? ' first' : ''} share=${r.plan.buy.share} [${bought}]`,
      `     supply: ${parts}`,
      ...(r.sub ? [`     rebottled first: ${r.sub}`] : []),
      `     power bottles: ${r.bottles.map((id) => `#${id}`).join(' ') || '-'} (placed ${r.power.placed}, swapped ${r.power.swapped}, cleared ${r.power.cleared})${r.drop ? ' → dropped before ascend' : ''}`,
    );
    if (r.bottle) lines.push(`     → ${r.bottle}`);
  }
  return lines.join('\n');
}

export { fmt };

// 見つけた計画を、別のシード（地形）でそのままなぞる。terrain なら実地形に置く
export function replay(tree: TechTree, seed: number, runs: Node['runs'], terrain: boolean) {
  const s = newGame(seed, tree);
  const out: { gen: number; ok: boolean; why: string; ready: number }[] = [];
  for (const run of runs) {
    const r = runGen(s, run.plan, IDLE_LIMIT, terrain);
    if (r.ok && s.gen < 7) {
      const b = finish(s, run.drop ?? false);
      if (b.law.kind !== 'shift' || b.law.j < LAW_FLOOR[r.gen - 1]) {
        r.ok = false;
        r.why = 'law';
      }
    }
    out.push({ gen: r.gen, ok: r.ok, why: r.why, ready: r.ready });
    if (!r.ok) break;
  }
  return out;
}
