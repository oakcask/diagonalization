import { fmt } from '../src/core/big';
import { pose } from '../src/core/defs';
import { proseText } from '../src/core/expr';
import { type Hex, hexDist, hexKey, neighbors, parseHex } from '../src/core/hex';
import { describeLaw, OMEGA } from '../src/core/law';
import { lotteryOf, prizes } from '../src/core/lottery';
import { employed, popOf } from '../src/core/pop';
import {
  ascend,
  type Building,
  buildTopology,
  canResearch,
  costOf,
  type Derived,
  type GameState,
  makeBottle,
  needsLab,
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
import { type Buy, IDLE_LIMIT_SECONDS } from './evaluate';
import { gateAt, type Layout, layoutPlacer, searchLayout } from './layout';

const POWER_ROWS = [5, 7, 9, 11];
const POWER_COLS = [0, 3, 6, 9, 12];
const POWER_SLOTS = POWER_ROWS.flatMap((r) => POWER_COLS.map((q) => ({ q, r })));

function widen(s: GameState) {
  for (let r = 3; r <= 12; r++)
    for (let q = 0; q < 16; q++) s.terrain.cells[hexKey({ q, r })] = { terrain: 'plain' };
}

type Tagged = Building & { pw?: true };
const isPower = (b: Building) => (b as Tagged).pw === true;

let powerSlots: (s: GameState) => Hex[] = () => POWER_SLOTS;

const ASIDE_SLOTS: Hex[] = [
  { q: 14, r: 5 },
  { q: 14, r: 8 },
  { q: 14, r: 11 },
];
let asideSlots: (s: GameState) => Hex[] = () => ASIDE_SLOTS;

function placeAside(s: GameState, type: 'lab' | 'kiosk'): Building | null {
  for (const at of asideSlots(s)) {
    const b = place(s, type, at, pose());
    if (b) return b;
  }
  return null;
}

function foundLab(s: GameState) {
  if (needsLab(s) && !s.buildings.some((b) => b.type === 'lab') && !placeAside(s, 'lab'))
    throw new Error('lab');
}

export function lotteryResearch(hype: number): string[] {
  if (hype <= 0) return [];
  return ['unlock-kiosk', ...Array<string>(Math.ceil(hype * 10 - 1e-9)).fill('hype')];
}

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
  const open = (h: Hex) => h && hexKey(h) in s.terrain.cells && !keep.has(hexKey(h));
  return Object.keys(s.terrain.cells)
    .map(parseHex)
    .filter((h) => cellsOf({ ...h, size: 3, rot: 0, mirror: false }).every(open))
    .sort((a, b) => hexDist(b, center) - hexDist(a, center));
}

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
  const l = findLayout(s, chain) ?? findLayout(s, chain, 40, 48, 96);
  if (!l) throw new Error('layout');
  return l;
}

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
  maxPowerPaybackSeconds: number;
  removePowerBeforeMainBottle: boolean;
  prioritizePowerConstruction: boolean;
  initialRebottleCount: number;
}

export interface PowerLog {
  placed: number;
  swapped: number;
  cleared: number;
}

function powerTick(
  s: GameState,
  maxPowerPaybackSeconds: number,
  prioritizePowerConstruction: boolean,
  log: PowerLog,
  most = Infinity,
) {
  if (maxPowerPaybackSeconds <= 0 || s.targetReached) return;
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
  if (!best || best.back > maxPowerPaybackSeconds) return;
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
  if (prioritizePowerConstruction) b.buildPriority = 1;
}

const usesBottle = (bl: Block) =>
  bl.t === 'diagblk' || (bl.t === 'building' && 'bottle' in bl && bl.bottle != null);

export interface GenRun {
  gen: number;
  ok: boolean;
  why: string;
  ready: number;
  built: number;
  plan: Plan;
  power: PowerLog;
  bought: Record<string, number>;
  supply: Derived['breakdown'] | null;
  bottles: number[];
  sub?: string;
  lottery: LotteryLog;
}

export interface LotteryLog {
  pulls: number;
  won: Record<string, number>;
  peakWorkers: number;
  peakLabWorkers: number;
}

export function runGen(
  s: GameState,
  plan: Plan,
  limit = IDLE_LIMIT_SECONDS,
  terrain = false,
): GenRun {
  const list = [...lotteryResearch(plan.buy.hype ?? 0), ...plan.buy.list];
  s.researchShare = plan.buy.share;
  lotteryOf(s).hype = plan.buy.hype ?? 0;
  const before: Record<string, number> = { ...s.tech };
  const r: GenRun = {
    gen: s.gen,
    ok: false,
    why: '',
    ready: NaN,
    built: NaN,
    plan,
    power: { placed: 0, swapped: 0, cleared: 0 },
    bought: {},
    supply: null,
    bottles: [],
    lottery: { pulls: 0, won: {}, peakWorkers: 0, peakLabWorkers: 0 },
  };
  const pullsBefore = lotteryOf(s).pulls;
  const t0 = s.time;
  let phase: 'pre' | 'build' | 'run' = plan.initialRebottleCount > 0 ? 'pre' : 'build';
  for (const n of treeOf(s).nodes) if (n.upkeep) setTechStop(s, n.id, true);
  hooks.buildLimit = IDLE_LIMIT_SECONDS;
  hooks.powerLimit = IDLE_LIMIT_SECONDS;
  hooks.strict = true;
  hooks.fastAfter = 900;
  hooks.deadline = limit;
  hooks.upkeep = undefined;
  hooks.tick = (st, d) => {
    r.lottery.peakWorkers = Math.max(r.lottery.peakWorkers, employed(popOf(st)));
    r.lottery.peakLabWorkers = Math.max(r.lottery.peakLabWorkers, d.venue.labWorkers);
    while (list.length && canResearch(st, list[0])) {
      if (list[0] === 'overdrive' && d.surplus < 8) break;
      startResearch(st, list.shift() as string);
    }
    if (st.unlocked.includes('kiosk') && !st.buildings.some((b) => b.type === 'kiosk'))
      placeAside(st, 'kiosk');
    if (phase === 'run' && !st.buildings.some((b) => !b.built))
      for (const id of [...(st.techStop ?? [])]) setTechStop(st, id, false);
    if (phase === 'pre') powerTick(st, Infinity, true, r.power, plan.initialRebottleCount);
    else powerTick(st, plan.maxPowerPaybackSeconds, plan.prioritizePowerConstruction, r.power);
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
        IDLE_LIMIT_SECONDS,
      );
    }
  };
  try {
    if (phase === 'pre') {
      if (terrain) {
        powerSlots = (st) => terrainSlots(st, null);
        asideSlots = powerSlots;
      } else {
        strip(s, plan.chain);
        widen(s);
        powerSlots = () => POWER_SLOTS;
        asideSlots = () => ASIDE_SLOTS;
      }
      foundLab(s);
      if (!s.bottles.some((b) => b.power - b.upkeep > 0.5)) throw new Error('nosub');
      const built = () => s.buildings.filter((b) => isPower(b) && b.built).length;
      runUntil(
        s,
        () => built() >= plan.initialRebottleCount && s.buildings.every((b) => b.built),
        IDLE_LIMIT_SECONDS,
      );
      if (built() < plan.initialRebottleCount) throw new Error('sub');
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
      asideSlots = powerSlots;
    } else {
      inner = strip(s, plan.chain);
      widen(s);
      powerSlots = () => POWER_SLOTS;
      asideSlots = () => ASIDE_SLOTS;
    }
    foundLab(s);
    const placer = {
      ...inner,
      block(st: GameState, bl: Block) {
        if (plan.removePowerBeforeMainBottle && usesBottle(bl))
          for (const b of st.buildings.filter(isPower)) {
            remove(st, b);
            r.power.cleared++;
          }
        inner.block(st, bl);
      },
    };
    build(s, plan.chain, undefined, placer);
    r.built = s.time - t0;
    phase = 'run';
    const w = runUntil(s, () => s.targetReached || s.status !== 'play', IDLE_LIMIT_SECONDS);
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
  r.lottery.pulls = lotteryOf(s).pulls - pullsBefore;
  for (const n of prizes(s)) {
    const k = techLevel(s, n.id) - (before[n.id] ?? 0);
    if (k > 0) r.lottery.won[n.id] = k;
  }
  r.bottles = s.buildings.filter((b) => isPower(b) && b.built).map((b) => b.bottleId ?? 0);
  for (const id in s.tech ?? {}) {
    const n = nodeById(s, id);
    const k = techLevel(s, id) - (before[id] ?? 0);
    if (n?.via === 'research' && k > 0) r.bought[id] = k;
  }
  return r;
}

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
    { t: 'building', type: 'iterator', bottle: last },
    { t: 'building', type: 'bottle', bottle: last },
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
  end: GameState;
}

export interface SearchOpt {
  maxLen?: number;
  keep?: number;
  rounds?: number;
  beam?: number;
  pays?: number[];
  seed?: number;
  say?: (...a: unknown[]) => void;
  onGen?: (g: number, nodes: Node[]) => void;
  start?: Node[];
}

const PAYS = [0, 60, 180, 600, 1800];

export function searchGen(start: GameState, opt: SearchOpt): Attempt[] {
  const { maxLen = 3, keep = 3, rounds = 3, pays = PAYS } = opt;
  const g = start.gen;
  const attempt = (plan: Plan, cut: number): Attempt => {
    const c = structuredClone(start);
    const r = runGen(c, plan, cut);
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
  const cutoff = () => (pool.length >= keep ? time(pool[pool.length - 1]) : IDLE_LIMIT_SECONDS);
  const push = (a: Attempt) => {
    if (!a.r.ok) return;
    pool = [...pool, a].sort((x, y) => time(x) - time(y)).slice(0, keep);
  };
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
  for (const list of seeds)
    for (const chain of cand)
      push(
        attempt(
          {
            chain,
            buy: { list, share: 0.5 },
            maxPowerPaybackSeconds: 0,
            removePowerBeforeMainBottle: false,
            prioritizePowerConstruction: false,
            initialRebottleCount: 0,
          },
          cutoff(),
        ),
      );
  const plain = (a: Attempt) =>
    a.r.plan.maxPowerPaybackSeconds === 0 && a.r.plan.initialRebottleCount === 0;
  let bestPlain: Attempt | null = pool[0] ?? null;
  const out: Attempt[] = [];
  for (const p of pool) {
    let cur = p;
    for (let i = 0; i < rounds; i++) {
      let nx = cur;
      const tries: Plan[] = [];
      for (const maxPowerPaybackSeconds of pays)
        for (const removePowerBeforeMainBottle of [false, true])
          for (const prioritizePowerConstruction of [false, true])
            if (
              maxPowerPaybackSeconds > 0 ||
              (!removePowerBeforeMainBottle && !prioritizePowerConstruction)
            )
              tries.push({
                ...cur.r.plan,
                maxPowerPaybackSeconds,
                removePowerBeforeMainBottle,
                prioritizePowerConstruction,
              });
      if (g >= 2)
        for (const initialRebottleCount of [0, 2, 3, 4])
          if (initialRebottleCount !== cur.r.plan.initialRebottleCount)
            tries.push({
              ...cur.r.plan,
              initialRebottleCount,
              maxPowerPaybackSeconds: cur.r.plan.maxPowerPaybackSeconds || 600,
              removePowerBeforeMainBottle: true,
            });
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
    for (const node of nodes) {
      const found = searchGen(node.s, opt);
      if (!found.length) {
        next.push({
          ...node,
          total: Infinity,
          runs: [
            ...node.runs,
            {
              ...runGen(
                structuredClone(node.s),
                {
                  chain: [],
                  buy: { list: [], share: 0.5 },
                  maxPowerPaybackSeconds: 0,
                  removePowerBeforeMainBottle: false,
                  prioritizePowerConstruction: false,
                  initialRebottleCount: 0,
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
          next.push({ s: a.end, total: node.total + a.r.ready, runs: [...node.runs, a.r] });
          continue;
        }
        for (const drop of a.r.bottles.length ? [false, true] : [false]) {
          const s = structuredClone(a.end);
          const b = finish(s, drop);
          if (b.law.kind !== 'shift' || b.law.j < LAW_FLOOR[g - 1]) continue;
          const bottle = `#${b.id} ${proseText(describeLaw(b.law))} power=${b.power.toFixed(1)} upkeep=${b.upkeep.toFixed(1)} build=${b.build.toFixed(0)}`;
          next.push({
            s,
            total: node.total + a.r.ready,
            runs: [...node.runs, { ...a.r, drop, bottle }],
          });
        }
      }
    }
    if (!next.length) {
      say(`G${g}: no plan keeps the law floor`);
      for (const n of nodes) n.total = Infinity;
      break;
    }
    nodes = pruneByTimeCostAndPower(next, beam);
    say(`G${g}: ${nodes.map((n) => mmss(n.total)).join(' / ')}`);
    opt.onGen?.(g, nodes);
    if (!Number.isFinite(nodes[0]?.total)) break;
  }
  return nodes;
}

function pruneByTimeCostAndPower(next: Node[], beam: number): Node[] {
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
      `  G${r.gen} ${r.ok ? mmss(r.ready) : `×${r.why}`} chain=${r.plan.chain.map(short).join('')} pay=${r.plan.maxPowerPaybackSeconds}${r.plan.removePowerBeforeMainBottle ? ' clear' : ''}${r.plan.prioritizePowerConstruction ? ' first' : ''} share=${r.plan.buy.share} [${bought}]`,
      `     supply: ${parts}`,
      ...(r.sub ? [`     rebottled first: ${r.sub}`] : []),
      `     power bottles: ${r.bottles.map((id) => `#${id}`).join(' ') || '-'} (placed ${r.power.placed}, swapped ${r.power.swapped}, cleared ${r.power.cleared})${r.drop ? ' → dropped before ascend' : ''}`,
    );
    if (r.bottle) lines.push(`     → ${r.bottle}`);
  }
  return lines.join('\n');
}

export { fmt };

export function replay(tree: TechTree, seed: number, runs: Node['runs'], terrain: boolean) {
  const s = newGame(seed, tree);
  const out: { gen: number; ok: boolean; why: string; ready: number }[] = [];
  for (const run of runs) {
    const r = runGen(s, run.plan, IDLE_LIMIT_SECONDS, terrain);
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
