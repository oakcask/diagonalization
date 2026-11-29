// ゲーム状態とシミュレーション。描画から独立していて、テストやボットからも動かせる。
import { type Big, cmp, gte, isPlain, log10, max, num, rank, ZERO } from './big';
import {
  BREAKTHROUGHS,
  type BType,
  DEFS,
  type Dir,
  DX,
  DY,
  GENS,
  GRAHAM,
  genRange,
  MAX_GEN,
  NAMED,
  namedById,
  PIPE_BUILD,
  type PortDef,
  type PortKind,
  rotatePort,
  TREE3,
  UNLOCKS_BY_ASC,
} from './defs';
import {
  type EvalResult,
  evalGraph,
  type GEdge,
  type GNode,
  type Graph,
  portsOf,
  topoOrder,
} from './graph';
import { type Law, measureLaw, OMEGA, phi, phiInv } from './law';

export const MAP = 16;

export interface Building {
  id: number;
  type: BType;
  x: number;
  y: number;
  rot: number;
  size: 1 | 2;
  built: boolean;
  progress: number;
  cost: number;
  upkeep: number;
  manualStop: boolean;
  autoStop: boolean;
  ratio: number;
  bottleId: number | null;
  count: number;
  charge?: number; // カウント口に買った進み具合（世代の範囲を 1 として）
  order: number;
}

export interface Pipe {
  x: number;
  y: number;
  kind: PortKind;
  built: boolean;
  progress: number;
  cost: number;
  order: number;
}

export interface MiniItem {
  type: BType;
  x: number;
  y: number;
  size: number;
}

export interface Bottle {
  id: number;
  gen: number;
  sub: boolean;
  law: Law;
  build: number;
  upkeep: number;
  size: 1 | 2;
  power: number;
  area: number;
  reached: Big;
  mini: MiniItem[];
  pipes: { x: number; y: number; kind: PortKind }[];
  graph: Graph; // 中身（入れ子の評価用ではなく、記録として）
}

export type Status = 'play' | 'collapsed' | 'cleared';

export interface GameEvent {
  kind: 'milestone' | 'target' | 'info' | 'warn' | 'ascend' | 'collapse' | 'clear' | 'stage';
  text: string;
  sub?: string;
  t: number;
}

export interface GameState {
  version: number;
  seed: number;
  gen: number;
  time: number;
  genTime: number;
  buildings: Building[];
  pipes: Record<string, Pipe>;
  obstacles: string[];
  nextId: number;
  orderCounter: number;
  wellCount: number;
  refundPool: number;
  bottles: Bottle[];
  unlocked: BType[];
  breakthroughs: string[];
  milestones: string[];
  graceLeft: number;
  status: Status;
  targetReached: boolean;
  maxValue: Big;
  genMax: Big;
  // 具現化された物質。流れが止まっても世界に残る（流量 gate とは別）
  matter: Big;
  pendingChoice: string[] | null;
  wellType: number;
  history: { gen: number; reached: Big; time: number }[];
}

// 毎フレーム再計算される派生情報
export interface Derived {
  graph: Graph;
  nodeIds: number[]; // graph node index -> building id
  values: EvalResult;
  gate: Big; // 具現化装置に今届いている流量（反物質の生成は、これではなく回路に基準の値を入れたときの出力で決まる）
  matter: Big; // 世界に残っている物質（目標・マイルストーン・世界の段階はこれで決まる）
  linked: boolean; // 特異点から具現化装置まで配線がつながっているか
  supply: number;
  demand: number;
  surplus: number;
  breakdown: {
    base: number;
    gate: number;
    generators: number;
    bottles: number;
    milestones: number;
  };
  deficit: boolean;
  warnProjected: boolean;
  projectedDemand: number;
  speed: number;
  badNets: Set<string>; // 違反した網のパイプ
  netOf: Map<string, number>;
  connected: Map<string, boolean>; // "bid:port" -> つながっているか
  genPower: Map<number, number>;
  pipeFlow: Map<string, Big>;
}

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const key = (x: number, y: number) => `${x},${y}`;

export function graceMax(s: GameState): number {
  return 60 + s.breakthroughs.filter((b) => b === 'grace').length * 30;
}

function countBt(s: GameState, id: string): number {
  return s.breakthroughs.filter((b) => b === id).length;
}

export function xfactor(s: GameState): number {
  return 10 ** (1 + countBt(s, 'xgrade'));
}

export function wellRate(s: GameState): number {
  return s.gen;
}

export function iterRate(s: GameState): number {
  return 0.5 + 0.5 * countBt(s, 'iterspeed');
}

export function accelCap(s: GameState): number {
  return 5 + 3 * countBt(s, 'accelcap');
}

export function baseSupply(s: GameState): number {
  return 10 + 4 * (s.gen - 1) + 12 * countBt(s, 'power');
}

export function ratedGate(gen: number): number {
  return 6 * 1.6 ** (gen - 1);
}

export function ratedGenerator(gen: number): number {
  return 9 * 1.6 ** (gen - 1);
}

// 名前のある数の並びを目盛りにした尺度。i 番目の数で i になる。
// 区間の中は、両端の比が COORD_RATIO 以内に収まる最も低い座標 φ_j で測る。
// 増え方の法則が一定（φ_j で一定量ずつ進む）なら、目盛りもほぼ一定の速さで進む。
// rank のままだと k の繰り上がりの前後で目盛りが詰まり、たとえば 10^10^10 から先のグーゴルプレックスまでがほとんど動かない。
// 比が COORD_LOG_RATIO を超える広い区間は φ_j の対数で測り、前半を少し速く進める（反物質の立ち上がりを早めるため）。
const COORD_RATIO = 20;
const COORD_LOG_RATIO = 10;
const NAMED_VALUES = NAMED.filter((n) => n.id !== 'tree3').map((n) => n.value);
const NAMED_RANKS = NAMED_VALUES.map(rank);

function plainPhi(j: number, x: Big): number | null {
  const y = phi(j, x);
  return isPlain(y) && Number.isFinite(y.h) ? y.h : null;
}

interface Coord {
  j: number;
  log: boolean;
  a: number;
  b: number;
}

function coordOf(c: Coord, y: number): number {
  return c.log ? Math.log(Math.max(1e-300, y)) : y;
}

const NAMED_COORDS: (Coord | null)[] = NAMED_VALUES.slice(0, -1).map((va, i) => {
  const vb = NAMED_VALUES[i + 1];
  for (let j = 0; j <= OMEGA; j++) {
    const ya = plainPhi(j, va);
    const yb = plainPhi(j, vb);
    if (ya === null || yb === null || ya <= 0 || yb <= ya || yb / ya > COORD_RATIO) continue;
    const c = { j, log: yb / ya > COORD_LOG_RATIO, a: 0, b: 0 };
    c.a = coordOf(c, ya);
    c.b = coordOf(c, yb);
    return c;
  }
  return null;
});

export function mindex(v: Big): number {
  const r = rank(v);
  const L = NAMED_RANKS;
  if (r <= L[0]) return r / L[0] - 1;
  for (let i = 0; i + 1 < L.length; i++) {
    if (r >= L[i + 1]) continue;
    const c = NAMED_COORDS[i];
    const y = c ? plainPhi(c.j, v) : null;
    if (c && y !== null) return i + Math.max(0, Math.min(1, (coordOf(c, y) - c.a) / (c.b - c.a)));
    return i + (r - L[i]) / (L[i + 1] - L[i]);
  }
  return L.length - 1 + Math.min(1, (r - L[L.length - 1]) / 100);
}

// mindex の逆関数（最初の名前のある数から先だけ）
function mindexInv(m: number): Big {
  const last = NAMED_VALUES.length - 1;
  const i = Math.max(0, Math.min(last, Math.floor(m)));
  const c = NAMED_COORDS[i];
  if (i === last || !c) return NAMED_VALUES[i];
  const y = c.a + (c.b - c.a) * Math.max(0, m - i);
  return phiInv(c.j, num(c.log ? Math.exp(y) : y));
}

export function utilization(gen: number, v: Big): number {
  const [lo, hi] = genRange(gen);
  const a = mindex(lo);
  return Math.max(0, Math.min(1, (mindex(v) - a) / (mindex(hi) - a)));
}

// 反物質炉は前の目標から、今の目標までの道のりの 35% の級で定格に達する
function genScale(gen: number): [number, number] {
  const [lo, hi] = genRange(gen);
  const a = mindex(lo);
  return [a, a + (mindex(hi) - a) * 0.35];
}

export function genUtilization(gen: number, v: Big): number {
  const [a, b] = genScale(gen);
  return Math.max(0, Math.min(1, (mindex(v) - a) / (b - a)));
}

// 対消滅炉が定格に達する入力
export function genRatedInput(gen: number): Big {
  return mindexInv(genScale(gen)[1]);
}

// 対消滅炉の効率：入力のうち、定格に達するまでに使われる量の割合（定格までは 1、余分に流し込むほど下がる）
export function genEfficiency(gen: number, v: Big): number {
  const rated = genRatedInput(gen);
  if (cmp(v, rated) <= 0) return 1;
  const a = log10(rated);
  const b = log10(v);
  if (!isPlain(b)) return 0; // 差が大きすぎて比を数で表せない
  return 10 ** (a.h - b.h);
}

function layoutMap(s: GameState) {
  const r = rng(s.seed * 31 + s.gen * 7919);
  const wy = 2 + Math.floor(r() * (MAP - 4));
  const gy = 2 + Math.floor(r() * (MAP - 4));
  const wx = Math.floor(r() * 2);
  const gx = MAP - 1 - Math.floor(r() * 2);
  s.buildings = [];
  s.pipes = {};
  s.obstacles = [];
  addFixed(s, 'well', wx, wy);
  addFixed(s, 'gate', gx, gy);
  const nObs = 4 + Math.floor(r() * 5);
  for (let i = 0; i < nObs * 3 && s.obstacles.length < nObs; i++) {
    const x = 2 + Math.floor(r() * (MAP - 4));
    const y = Math.floor(r() * MAP);
    if (Math.abs(y - wy) <= 1 || Math.abs(y - gy) <= 1) continue;
    const k = key(x, y);
    if (!s.obstacles.includes(k)) s.obstacles.push(k);
  }
  s.wellType = Math.floor(r() * 4);
}

function addFixed(s: GameState, type: BType, x: number, y: number) {
  s.buildings.push({
    id: s.nextId++,
    type,
    x,
    y,
    rot: 0,
    size: 1,
    built: true,
    progress: 0,
    cost: 0,
    upkeep: 0,
    manualStop: false,
    autoStop: false,
    ratio: 0.5,
    bottleId: null,
    count: 0,
    order: s.orderCounter++,
  });
}

export function newGame(seed: number): GameState {
  const s: GameState = {
    version: 1,
    seed,
    gen: 1,
    time: 0,
    genTime: 0,
    buildings: [],
    pipes: {},
    obstacles: [],
    nextId: 1,
    orderCounter: 1,
    wellCount: 0,
    refundPool: 0,
    bottles: [],
    unlocked: ['merge', 'bigx', 'smallx', 'splitter', 'generator'],
    breakthroughs: [],
    milestones: [],
    graceLeft: 60,
    status: 'play',
    targetReached: false,
    maxValue: ZERO,
    genMax: ZERO,
    matter: ZERO,
    pendingChoice: null,
    wellType: 0,
    history: [],
  };
  layoutMap(s);
  return s;
}

// ---- 占有と配置 ----
export function cellsOf(b: { x: number; y: number; size: number }): [number, number][] {
  const r: [number, number][] = [];
  for (let dy = 0; dy < b.size; dy++)
    for (let dx = 0; dx < b.size; dx++) r.push([b.x + dx, b.y + dy]);
  return r;
}

export function occupancy(
  s: GameState,
): Map<string, { b?: Building; p?: Pipe; obstacle?: boolean }> {
  const m = new Map<string, { b?: Building; p?: Pipe; obstacle?: boolean }>();
  for (const k of s.obstacles) m.set(k, { obstacle: true });
  for (const b of s.buildings) for (const [x, y] of cellsOf(b)) m.set(key(x, y), { b });
  for (const k in s.pipes) m.set(k, { p: s.pipes[k] });
  return m;
}

export function sizeFor(s: GameState, type: BType, bottleId: number | null): 1 | 2 {
  if (type === 'bottle') return s.bottles.find((b) => b.id === bottleId)?.size ?? 1;
  return DEFS[type].size;
}

export function countOf(s: GameState, type: BType, bottleId: number | null): number {
  return s.buildings.filter(
    (b) => b.type === type && (type !== 'bottle' || b.bottleId === bottleId),
  ).length;
}

// 瓶まわりの釣り合い（bot での検討用に外から変えられる）
export const BALANCE = {
  bottleBuild: 0.5, // 瓶の建設費 = 工場の建設費の合計 × これ
  bottleUpkeep: 0.4, // 瓶の維持費 = 工場の維持費の合計 × これ
  bottlePower: 0.5, // 瓶の生成 = 工場の生成 × これ
  bottlePowerCap: Infinity, // 瓶の生成は維持費 × これまで
  iterPaysBottle: false, // 再帰的リアクター・対角化超越炉は入れる瓶の建設費も払う
  milestoneSupply: 1, // マイルストン1個あたりの供給
  gateRefInput: 10, // 具現化装置の生成を測るときに回路へ入れる基準の値
  // 回数の買い方：time=時間で回る（現状） buy=反物質で買うだけ mixed=時間＋買い足し
  countMode: 'time' as 'time' | 'buy' | 'mixed',
  countShare: 0.5, // 余剰反物質のうち回数に回す割合
  countPrice: 2, // 時間で回る再帰的リアクターの1回の値段（世代ごとに ×1.6）
  rangePrice: 3500, // カウント口の出力を、世代の範囲（前の目標→今の目標）の分だけ進める値段（世代ごとに ×1.6）
};

export function costOf(
  s: GameState,
  type: BType,
  bottleId: number | null,
): { build: number; upkeep: number } {
  let build = DEFS[type].build;
  let upkeep = DEFS[type].upkeep;
  if (type === 'bottle') {
    const bt = s.bottles.find((b) => b.id === bottleId);
    build = bt?.build ?? 0;
    upkeep = bt?.upkeep ?? 0;
  } else if (BALANCE.iterPaysBottle && (type === 'iterator' || type === 'diag')) {
    build += s.bottles.find((b) => b.id === (bottleId ?? latestBottle(s)))?.build ?? 0;
  }
  const n = countOf(s, type, bottleId);
  return { build: build * 2 ** n, upkeep };
}

export function iterUpkeep(s: GameState, b: Building): number {
  let u = b.upkeep;
  if ((b.type === 'iterator' || b.type === 'diag') && b.bottleId != null) {
    u += s.bottles.find((x) => x.id === b.bottleId)?.upkeep ?? 0;
  }
  return u;
}

export function canPlace(
  s: GameState,
  type: BType,
  x: number,
  y: number,
  bottleId: number | null,
): string | null {
  if (s.status !== 'play') return 'ゲームは終わっています';
  if (!s.unlocked.includes(type)) return 'まだ解放されていません';
  if (type === 'bottle' && !s.bottles.some((b) => b.id === bottleId)) return '瓶がありません';
  const max = DEFS[type].maxCount;
  if (max && countOf(s, type, null) >= max) return `${DEFS[type].name}は ${max} 台までです`;
  const size = sizeFor(s, type, bottleId);
  const occ = occupancy(s);
  for (const [cx, cy] of cellsOf({ x, y, size })) {
    if (cx < 0 || cy < 0 || cx >= MAP || cy >= MAP) return 'マップの外です';
    const o = occ.get(key(cx, cy));
    if (o && !o.p) return 'ふさがっています'; // パイプの上は置き換えられる
  }
  return null;
}

export function place(
  s: GameState,
  type: BType,
  x: number,
  y: number,
  rot: number,
  bottleId: number | null = null,
): Building | null {
  if (canPlace(s, type, x, y, bottleId)) return null;
  const size = sizeFor(s, type, bottleId);
  // 下にあるパイプは撤去して置き換える（撤去と同じく半額返却）
  for (const [cx, cy] of cellsOf({ x, y, size })) if (s.pipes[key(cx, cy)]) remove(s, cx, cy);
  const { build, upkeep } = costOf(s, type, bottleId);
  const b: Building = {
    id: s.nextId++,
    type,
    x,
    y,
    rot: rot & 3,
    size,
    built: build <= 0,
    progress: 0,
    cost: build,
    upkeep,
    manualStop: false,
    autoStop: false,
    ratio: 0.5,
    bottleId:
      type === 'bottle'
        ? bottleId
        : type === 'iterator' || type === 'diag'
          ? latestBottle(s)
          : null,
    count: 0,
    order: s.orderCounter++,
  };
  s.buildings.push(b);
  return b;
}

function latestBottle(s: GameState): number | null {
  return s.bottles.length ? s.bottles[s.bottles.length - 1].id : null;
}

export function placePipe(s: GameState, x: number, y: number, kind: PortKind): boolean {
  if (s.status !== 'play') return false;
  if (x < 0 || y < 0 || x >= MAP || y >= MAP) return false;
  if (kind === 'r' && !s.unlocked.includes('burner')) return false;
  if (occupancy(s).has(key(x, y))) return false;
  s.pipes[key(x, y)] = {
    x,
    y,
    kind,
    built: false,
    progress: 0,
    cost: PIPE_BUILD,
    order: s.orderCounter++,
  };
  return true;
}

export function remove(s: GameState, x: number, y: number): boolean {
  const occ = occupancy(s).get(key(x, y));
  if (!occ) return false;
  if (occ.p) {
    s.refundPool += occ.p.built ? occ.p.cost * 0.5 : occ.p.progress * 0.5;
    delete s.pipes[key(x, y)];
    return true;
  }
  if (occ.b) {
    if (DEFS[occ.b.type].fixed) return false;
    const b = occ.b;
    s.refundPool += (b.built ? b.cost : b.progress) * 0.5;
    s.buildings = s.buildings.filter((o) => o !== b);
    return true;
  }
  return false;
}

export function rotateBuilding(s: GameState, b: Building) {
  b.rot = (b.rot + 1) & 3;
  void s;
}

// 特異点（井戸）と具現化装置（門）は、無料で別の場所へ移せる
export function canMove(s: GameState, b: Building, x: number, y: number): string | null {
  if (s.status !== 'play') return 'ゲームは終わっています';
  if (!DEFS[b.type].fixed) return `${DEFS[b.type].name}は移動できません`;
  const occ = occupancy(s);
  for (const [cx, cy] of cellsOf({ x, y, size: b.size })) {
    if (cx < 0 || cy < 0 || cx >= MAP || cy >= MAP) return 'マップの外です';
    const o = occ.get(key(cx, cy));
    if (o && !o.p && o.b !== b) return 'ふさがっています';
  }
  return null;
}

export function moveBuilding(s: GameState, b: Building, x: number, y: number): boolean {
  if (canMove(s, b, x, y)) return false;
  for (const [cx, cy] of cellsOf({ x, y, size: b.size }))
    if (s.pipes[key(cx, cy)]) remove(s, cx, cy);
  b.x = x;
  b.y = y;
  return true;
}

// ---- 配線の解決 ----
interface AbsPort {
  b: Building;
  pi: number;
  x: number;
  y: number;
  dir: Dir;
  io: 'in' | 'out';
  kind: PortKind;
}

export function absPorts(b: Building): AbsPort[] {
  return portsOf(b.type, b.size).map((p, pi) => {
    const r = rotatePort(p, b.size, b.rot);
    return { b, pi, x: b.x + r.lx, y: b.y + r.ly, dir: r.dir, io: p.io, kind: p.kind };
  });
}

export interface Topology {
  graph: Graph;
  nodeIds: number[];
  badNets: Set<string>;
  netOf: Map<string, number>;
  connected: Map<string, boolean>;
  pipeEdge: Map<string, number>; // pipe key -> edge index
}

// 建設中の設備も配線には含め、素通しとして扱う（opts.builtOnly で除外）
export function buildTopology(s: GameState, opts: { builtOnly?: boolean } = {}): Topology {
  const live = s.buildings.filter((b) => b.built || !opts.builtOnly);
  const idx = new Map<number, number>();
  live.forEach((b, i) => {
    idx.set(b.id, i);
  });
  const cellB = new Map<string, Building>();
  for (const b of live) for (const [x, y] of cellsOf(b)) cellB.set(key(x, y), b);
  // パイプ網
  const netOf = new Map<string, number>();
  let nets = 0;
  for (const k in s.pipes) {
    const p = s.pipes[k];
    if (!p.built || netOf.has(k)) continue;
    const id = nets++;
    const stack = [p];
    netOf.set(k, id);
    while (stack.length) {
      const c = stack.pop()!;
      for (let d = 0; d < 4; d++) {
        const nk = key(c.x + DX[d], c.y + DY[d]);
        const np = s.pipes[nk];
        if (np && np.built && np.kind === p.kind && !netOf.has(nk)) {
          netOf.set(nk, id);
          stack.push(np);
        }
      }
    }
  }
  const netPorts: { outs: AbsPort[]; ins: AbsPort[] }[] = Array.from({ length: nets }, () => ({
    outs: [],
    ins: [],
  }));
  const edges: GEdge[] = [];
  const connected = new Map<string, boolean>();
  for (const b of live) {
    for (const ap of absPorts(b)) {
      const nx = ap.x + DX[ap.dir];
      const ny = ap.y + DY[ap.dir];
      const nk = key(nx, ny);
      const other = cellB.get(nk);
      if (other && ap.io === 'out') {
        for (const op of absPorts(other)) {
          if (
            op.x === nx &&
            op.y === ny &&
            op.dir === (ap.dir + 2) % 4 &&
            op.io === 'in' &&
            op.kind === ap.kind
          ) {
            edges.push({
              from: idx.get(b.id)!,
              fromPort: ap.pi,
              to: idx.get(other.id)!,
              toPort: op.pi,
            });
            connected.set(`${b.id}:${ap.pi}`, true);
            connected.set(`${other.id}:${op.pi}`, true);
          }
        }
      }
      const pipe = s.pipes[nk];
      if (pipe && pipe.built && pipe.kind === ap.kind) {
        const net = netOf.get(nk)!;
        (ap.io === 'out' ? netPorts[net].outs : netPorts[net].ins).push(ap);
      }
    }
  }
  const badNets = new Set<string>();
  const badIds = new Set<number>();
  netPorts.forEach((np, id) => {
    if (np.outs.length > 1 || np.ins.length > 1) {
      badIds.add(id);
      return;
    }
    if (np.outs.length === 1 && np.ins.length === 1) {
      const a = np.outs[0];
      const c = np.ins[0];
      if (a.b === c.b) return;
      edges.push({ from: idx.get(a.b.id)!, fromPort: a.pi, to: idx.get(c.b.id)!, toPort: c.pi });
      connected.set(`${a.b.id}:${a.pi}`, true);
      connected.set(`${c.b.id}:${c.pi}`, true);
    } else {
      for (const ap of [...np.outs, ...np.ins]) connected.set(`${ap.b.id}:${ap.pi}`, true);
    }
  });
  for (const [k, id] of netOf) if (badIds.has(id)) badNets.add(k);
  // 入口に2本入るのを防ぐ（直結とパイプの両方）
  const seen = new Set<string>();
  const dedup: GEdge[] = [];
  for (const e of edges) {
    const k = `${e.to}:${e.toPort}`;
    const k2 = `o${e.from}:${e.fromPort}`;
    if (seen.has(k) || seen.has(k2)) continue;
    seen.add(k);
    seen.add(k2);
    dedup.push(e);
  }
  const nodes: GNode[] = live.map((b) => ({
    type: b.type,
    active: b.built && !b.manualStop && !b.autoStop,
    ratio: b.ratio,
    bottleId: b.bottleId,
    count: b.count,
    size: b.size,
    rotWired: false,
  }));
  for (const e of dedup) {
    const nd = nodes[e.to];
    if ((nd.type === 'iterator' || nd.type === 'diag') && e.toPort === 2) nd.rotWired = true;
  }
  if (BALANCE.countMode !== 'time') {
    const [lo, hi] = genRange(s.gen);
    const a = mindex(lo);
    const b = mindex(hi);
    nodes.forEach((nd, i) => {
      if (nd.rotWired) nd.cap = a + (b - a) * (live[i].charge ?? 0);
    });
  }
  const { order, cyclic } = topoOrder(nodes.length, dedup);
  const pipeEdge = new Map<string, number>();
  return {
    graph: { nodes, edges: dedup, order, cyclic },
    nodeIds: live.map((b) => b.id),
    badNets,
    netOf,
    connected,
    pipeEdge,
  };
}

export function lawMap(s: GameState): Map<number, Law> {
  return new Map(s.bottles.map((b) => [b.id, b.law]));
}

// ---- 1ステップ ----
function wellLinked(g: Graph): boolean {
  const from = g.nodes.findIndex((n) => n.type === 'well');
  const seen = new Set([from]);
  const stack = [from];
  while (stack.length) {
    const v = stack.pop()!;
    if (g.nodes[v].type === 'gate') return true;
    for (const e of g.edges)
      if (e.from === v && !seen.has(e.to)) {
        seen.add(e.to);
        stack.push(e.to);
      }
  }
  return false;
}

export function derive(s: GameState): Derived {
  const topo = buildTopology(s);
  const ctx = { laws: lawMap(s), xfactor: xfactor(s), progress: mindex };
  const values = evalGraph(topo.graph, num(s.wellCount), ctx);
  const gate = values.gate;
  const matter = max(s.matter, gate);
  const linked = wellLinked(topo.graph);
  const byId = new Map(s.buildings.map((b) => [b.id, b]));
  let genP = 0;
  let bottleP = 0;
  let accelSum = 0;
  const genPower = new Map<number, number>();
  topo.graph.nodes.forEach((nd, i) => {
    const b = byId.get(topo.nodeIds[i])!;
    if (nd.type === 'generator' && b.built && !b.manualStop) {
      const p = ratedGenerator(s.gen) * genUtilization(s.gen, values.ins[i][0]);
      genPower.set(b.id, p);
      genP += p;
    }
    if (nd.type === 'bottle' && b.built && !b.manualStop) {
      const bt = s.bottles.find((x) => x.id === b.bottleId);
      if (bt) {
        genPower.set(b.id, bt.power);
        bottleP += bt.power;
      }
    }
    if (nd.type === 'accel' && nd.active) {
      const r = values.ins[i][0];
      accelSum += isPlain(r) ? Math.log10(1 + Math.max(0, r.h)) : 1e9;
    }
  });
  // 具現化装置の生成は、回路を基準の入力で評価した出力で決まる（特異点の累計には左右されない）
  const gateP =
    ratedGate(s.gen) *
    utilization(s.gen, evalGraph(topo.graph, num(BALANCE.gateRefInput), ctx).gate);
  const base = baseSupply(s);
  const ms = s.milestones.length * BALANCE.milestoneSupply;
  const supply = base + ms + gateP + genP + bottleP;
  let demand = 0;
  let projected = 0;
  for (const b of s.buildings) {
    const u = iterUpkeep(s, b);
    if (b.built && !b.manualStop && !b.autoStop) demand += u;
    if (!b.manualStop && !b.autoStop) projected += u;
  }
  const deficit = s.buildings.some((b) => b.autoStop);
  // パイプを流れる量（表示用）
  const pipeFlow = new Map<string, Big>();
  return {
    graph: topo.graph,
    nodeIds: topo.nodeIds,
    values,
    gate,
    matter,
    linked,
    supply,
    demand,
    surplus: Math.max(0, supply - demand),
    breakdown: { base, gate: gateP, generators: genP, bottles: bottleP, milestones: ms },
    deficit,
    warnProjected: projected > supply + 1e-9 && projected > demand,
    projectedDemand: projected,
    speed: Math.min(accelCap(s), 1 + accelSum),
    badNets: topo.badNets,
    netOf: topo.netOf,
    connected: topo.connected,
    genPower,
    pipeFlow,
  };
}

export function step(s: GameState, dt: number, events: GameEvent[] = []): Derived {
  let d = derive(s);
  if (s.status !== 'play') return d;
  s.time += dt;
  s.genTime += dt;
  // 具現化装置まで配線が途切れている間は特異点も止まる（つなぎ直すと、切る前の続きから流れる）
  if (d.linked) s.wellCount += wellRate(s) * dt;
  // 時間で回る反復器
  if (BALANCE.countMode !== 'buy')
    d.graph.nodes.forEach((nd, i) => {
      if (nd.type === 'iterator' && nd.active && !nd.rotWired) {
        const b = s.buildings.find((x) => x.id === d.nodeIds[i])!;
        b.count += iterRate(s) * d.speed * dt;
      }
    });
  // 反物質：不足なら新しいものから自動停止、余裕ができたら古いものから再開
  const cands = s.buildings
    .filter((b) => b.built && !b.manualStop && !DEFS[b.type].generates)
    .sort((a, b) => b.order - a.order);
  let demand = d.demand;
  if (demand > d.supply + 1e-9) {
    for (const b of cands) {
      if (demand <= d.supply + 1e-9) break;
      if (b.autoStop) continue;
      b.autoStop = true;
      demand -= iterUpkeep(s, b);
    }
    // 反物質を生む設備しか残っていないのに足りない場合も赤字
  } else {
    const stopped = cands.filter((b) => b.autoStop).sort((a, b) => a.order - b.order);
    for (const b of stopped) {
      const u = iterUpkeep(s, b);
      if (demand + u <= d.supply * 0.98) {
        b.autoStop = false;
        demand += u;
      } else break;
    }
  }
  const deficit = s.buildings.some((b) => b.autoStop) || demand > d.supply + 1e-9;
  if (deficit) {
    s.graceLeft -= dt;
    if (s.graceLeft <= 0) {
      s.graceLeft = 0;
      s.status = 'collapsed';
      events.push({
        kind: 'collapse',
        text: '世界が崩壊した',
        sub: '反物質の不足が続き、工場が止まった',
        t: s.time,
      });
    }
  } else {
    s.graceLeft = Math.min(graceMax(s), s.graceLeft + dt * 0.5);
  }
  // 回数を買う分を先に取り分け、建設で余った分もあとで回数に回す
  let budget = Math.max(0, d.supply - demand) * dt;
  const buying = BALANCE.countMode !== 'time';
  let spend = buying ? budget * BALANCE.countShare : 0;
  budget -= spend;
  // 建設：余剰反物質と返却分を、置いた順に流し込む
  const queue: (Building | Pipe)[] = [
    ...s.buildings.filter((b) => !b.built),
    ...Object.values(s.pipes).filter((p) => !p.built),
  ].sort((a, b) => a.order - b.order);
  for (const item of queue) {
    const need = item.cost - item.progress;
    const fromRefund = Math.min(need, s.refundPool);
    s.refundPool -= fromRefund;
    item.progress += fromRefund;
    const fromBudget = Math.min(item.cost - item.progress, budget);
    budget -= fromBudget;
    item.progress += fromBudget;
    if (item.progress >= item.cost - 1e-9) {
      item.built = true;
      item.progress = item.cost;
    }
    if (budget <= 0 && s.refundPool <= 0) break;
  }
  if (buying) {
    // 回数を買う：瓶を使う設備（時間で回るリアクターと、カウント口をつないだもの）に等分する
    spend += budget;
    const users = d.graph.nodes
      .map((nd, i) => [nd, i] as const)
      .filter(
        ([nd]) => nd.active && nd.bottleId != null && (nd.rotWired || nd.type === 'iterator'),
      );
    for (const [nd, i] of users) {
      const b = s.buildings.find((x) => x.id === d.nodeIds[i])!;
      const share = spend / users.length;
      const k = 1.6 ** (s.gen - 1);
      if (nd.rotWired) b.charge = (b.charge ?? 0) + share / (BALANCE.rangePrice * k);
      else b.count += (share / (BALANCE.countPrice * k)) * d.speed;
    }
  }
  d = derive(s);
  d.deficit = deficit;
  // 物質は世界に残す
  s.matter = d.matter;
  // 記録とマイルストーン
  const g = s.matter;
  if (cmp(g, s.maxValue) > 0) s.maxValue = g;
  if (cmp(g, s.genMax) > 0) s.genMax = g;
  for (const nm of NAMED) {
    if (nm.id === 'tree3' || s.milestones.includes(nm.id)) continue;
    if (gte(g, nm.value)) {
      s.milestones.push(nm.id);
      events.push({ kind: 'milestone', text: nm.name, sub: nm.note, t: s.time });
    }
  }
  const target = namedById(GENS[s.gen - 1].target);
  if (!s.targetReached && gte(g, target.value)) {
    s.targetReached = true;
    if (s.gen < MAX_GEN)
      events.push({
        kind: 'target',
        text: `大目標「${target.name}」に到達`,
        sub: 'アセンション（瓶詰め）ができます',
        t: s.time,
      });
  }
  if (gte(g, GRAHAM)) {
    s.status = 'cleared';
    s.history.push({ gen: s.gen, reached: s.genMax, time: s.genTime });
    events.push({ kind: 'clear', text: 'グラハム数を超えた', sub: 'CLEAR', t: s.time });
  }
  return d;
}

// ---- アセンション ----
export function snapshotGraph(s: GameState): Graph {
  const t = buildTopology(s, { builtOnly: true });
  return t.graph;
}

export function makeBottle(s: GameState, sub: boolean): Bottle {
  const d = derive(s);
  const graph = snapshotGraph(s);
  // 瓶の中では時間は止まる：回った回数は固定
  // カウント口の上限は外の世界の制約なので、瓶の中では外す
  graph.nodes = graph.nodes.map((n) => ({ ...n, cap: undefined }));
  const ctx = { laws: lawMap(s), xfactor: xfactor(s), progress: mindex };
  const law = measureLaw((x) => evalGraph(graph, x, ctx).gate);
  let build = 0;
  let upkeep = 0;
  for (const b of s.buildings) {
    if (!b.built) continue;
    build += b.cost;
    if (!b.manualStop) upkeep += iterUpkeep(s, b);
  }
  for (const k in s.pipes) if (s.pipes[k].built) build += s.pipes[k].cost;
  const area =
    s.buildings.filter((b) => b.built).reduce((a, b) => a + b.size * b.size, 0) +
    Object.values(s.pipes).filter((p) => p.built).length;
  const power = Math.min(
    BALANCE.bottlePower * (d.breakdown.gate + d.breakdown.generators + d.breakdown.bottles),
    BALANCE.bottlePowerCap * upkeep * BALANCE.bottleUpkeep,
  );
  return {
    id: s.bottles.length ? Math.max(...s.bottles.map((b) => b.id)) + 1 : 1,
    gen: s.gen,
    sub,
    law,
    build: Math.max(10, build * BALANCE.bottleBuild),
    upkeep: upkeep * BALANCE.bottleUpkeep,
    size: area <= 12 ? 1 : 2,
    power,
    area,
    reached: d.matter,
    mini: s.buildings
      .filter((b) => b.built)
      .map((b) => ({ type: b.type, x: b.x, y: b.y, size: b.size })),
    pipes: Object.values(s.pipes)
      .filter((p) => p.built)
      .map((p) => ({ x: p.x, y: p.y, kind: p.kind })),
    graph,
  };
}

export function canAscend(s: GameState): boolean {
  return s.status === 'play' && s.targetReached && s.gen < MAX_GEN && !s.pendingChoice;
}

export function canSubBottle(s: GameState): boolean {
  return (
    s.status === 'play' &&
    !s.pendingChoice &&
    s.buildings.some((b) => b.built && !DEFS[b.type].fixed)
  );
}

export function ascend(s: GameState, sub = false, events: GameEvent[] = []): Bottle {
  const bottle = makeBottle(s, sub);
  s.bottles.push(bottle);
  if (!sub) {
    s.history.push({ gen: s.gen, reached: s.genMax, time: s.genTime });
    s.gen += 1;
    const asc = s.gen - 1;
    for (const t of UNLOCKS_BY_ASC[asc] ?? []) if (!s.unlocked.includes(t)) s.unlocked.push(t);
    if (asc >= 4) s.pendingChoice = choices(s);
    events.push({
      kind: 'ascend',
      text: `第${s.gen}世代へ`,
      sub: `瓶 #${bottle.id} を手に入れた`,
      t: s.time,
    });
  } else {
    events.push({
      kind: 'ascend',
      text: `瓶 #${bottle.id} に詰め直した`,
      sub: `第${s.gen}世代のまま`,
      t: s.time,
    });
  }
  s.genTime = 0;
  s.wellCount = 0;
  s.refundPool = 0;
  s.targetReached = false;
  s.genMax = ZERO;
  s.matter = ZERO;
  s.graceLeft = graceMax(s);
  layoutMap(s);
  return bottle;
}

function choices(s: GameState): string[] {
  const r = rng(s.seed * 17 + s.gen * 101);
  const pool = BREAKTHROUGHS.filter((b) => {
    if (b.id === 'digitcopy' && s.breakthroughs.includes('digitcopy')) return false;
    if (
      b.id === 'fullcopy' &&
      (s.breakthroughs.includes('fullcopy') || !s.breakthroughs.includes('digitcopy'))
    )
      return false;
    return true;
  }).map((b) => b.id);
  const out: string[] = [];
  while (out.length < 3 && pool.length) out.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  return out;
}

export function chooseBreakthrough(s: GameState, id: string) {
  if (!s.pendingChoice?.includes(id)) return;
  s.breakthroughs.push(id);
  if (id === 'digitcopy') s.unlocked.push('digitcopy');
  if (id === 'fullcopy') s.unlocked.push('fullcopy');
  if (id === 'grace') s.graceLeft = graceMax(s);
  s.pendingChoice = null;
}

export function currentTarget(s: GameState) {
  return namedById(GENS[s.gen - 1].target);
}

export function nextNamed(v: Big) {
  return NAMED.find((n) => cmp(n.value, v) > 0) ?? NAMED[NAMED.length - 1];
}

export function bestBottleLevel(s: GameState): number {
  return s.bottles.reduce((a, b) => Math.max(a, b.law.kind === 'shift' ? b.law.j : -1), -1);
}

export { log10, max, TREE3 };

export function rotatePortAbs(p: PortDef, b: Building): Dir {
  return rotatePort(p, b.size, b.rot).dir;
}
