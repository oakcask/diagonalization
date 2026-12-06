import { requireValue } from '../required';
// ゲーム状態とシミュレーション。描画から独立していて、テストやボットからも動かせる。
import {
  type Big,
  cmp,
  gte,
  isPlain,
  KLIM,
  log10,
  max,
  norm,
  num,
  pow10,
  rank,
  toNumber,
  ZERO,
} from './big';
import {
  type BType,
  type BuildingLike,
  DEFS,
  GENS,
  GRAHAM,
  genRange,
  MAX_GEN,
  NAMED,
  namedById,
  type PipeKind,
  type Pose,
  type Size,
  TREE3,
} from './defs';
import {
  canFlip,
  type EvalCtx,
  type EvalResult,
  evalGraph,
  type GEdge,
  type GNode,
  type Graph,
  topoOrder,
} from './graph';
import {
  HEX_DIRS,
  type Hex,
  type HexDir,
  hexAdd,
  hexKey,
  hexToXY,
  neighbor,
  parseHex,
  turn,
} from './hex';
import {
  accrue,
  type Ebb,
  ebbBurn,
  ebbDelta,
  ebbFull,
  ebbGrow,
  ebbMatter,
  type Law,
  measureLaw,
  OMEGA,
  phi,
  phiInv,
  startEbb,
} from './law';
import {
  type Labor,
  laborFactor,
  laborOf,
  laborPower,
  newPop,
  type PopState,
  popDemand,
  popStep,
  type Worker,
  workersOf,
} from './pop';
import { hashSeed, rng } from './rng';
import { hasCell, makeTerrain, rimOf, type Terrain } from './terrain';
import {
  type AbsPort,
  absPorts,
  cellsOf,
  linkPipes,
  type Pipe,
  portFront,
  resolveWiring,
} from './wiring';

export { type AbsPort, absPorts, cellsOf, type Pipe, portFront };

import {
  applyUnlocks,
  available,
  expireGenTech,
  gainTech,
  grantAuto,
  LEGACY,
  nodeById,
  researchCost,
  stat,
  statFactors,
  statTerms,
  type TechTree,
  techLevel,
  techUpkeep,
  treeOf,
  upkeepNodes,
} from './tech';
import { evalTerms, type Term } from './terms';

export interface Building extends BuildingLike {
  id: number;
  built: boolean;
  progress: number;
  cost: number;
  upkeep: number;
  manualStop: boolean;
  autoStop: boolean;
  ratio: number;
  bottleId: number | null; // 瓶だけが持つ。リアクターが使う瓶は docksOf で決まる
  count: number;
  charge?: number; // カウント口に買った進み具合（世代の範囲を 1 として）
  order: number; // 置いた順（自動停止と瓶の割り当てに使う）
  buildPriority?: number; // 建設の優先度。大きいほど先、同じなら置いた順
}

export type MiniItem = BuildingLike;

export interface Bottle {
  id: number;
  gen: number;
  sub: boolean;
  law: Law;
  build: number;
  upkeep: number;
  size: Size;
  power: number;
  area: number;
  reached: Big;
  land: Hex[];
  mini: MiniItem[];
  pipes: (Hex & { kind: PipeKind; ends: HexDir[] })[];
  graph: Graph; // 中身（入れ子の評価用ではなく、記録として）
  snap?: BottleSnap; // 詰めた時点の状態（覗く用）。労働者の配置も含む
}

// 瓶に残す、詰めた時点の状態。入れ子にならないよう瓶の一覧は持たず、覗くときに外の世界の棚を使う
export type BottleSnap = Omit<GameState, 'bottles' | 'history' | 'log'>;

export type Status = 'play' | 'collapsed' | 'cleared';

export interface GameEvent {
  kind:
    | 'milestone'
    | 'target'
    | 'info'
    | 'built'
    | 'warn'
    | 'ascend'
    | 'rebottle'
    | 'collapse'
    | 'clear'
    | 'stage';
  text: string;
  sub?: string;
  bottle?: number; // アセンションで詰めた瓶
  t: number;
}

export type LogKind = 'info' | 'built' | 'warn' | 'milestone' | 'ascend' | 'world';
// 画面右のログの1行。t はゲーム内時間（秒）
export interface LogEntry {
  t: number;
  kind: LogKind;
  text: string;
}

export interface GameState {
  version: number;
  seed: number;
  gen: number;
  time: number;
  genTime: number;
  buildings: Building[];
  pipes: Record<string, Pipe>;
  terrain: Terrain;
  nextId: number;
  orderCounter: number;
  wellCount: number;
  refundPool: number;
  bottles: Bottle[];
  unlocked: BType[];
  breakthroughs: string[];
  treeId?: string; // テクノロジーツリー（古いセーブには無い。legacy とみなす）
  tech?: Record<string, number>; // 取った段数
  techPaid?: Record<string, number>; // テクノロジーの維持費を払い続けている時間（秒）
  techOff?: string[]; // 反物質不足で止まっているテクノロジー
  techStop?: string[]; // 手で止めているテクノロジー
  research?: { id: string; cost: number; progress: number }[]; // 研究キュー（先頭から進む）
  researchShare?: number; // 余剰反物質のうち研究に回す割合
  milestones: string[];
  ebb: Ebb | null; // 燃やされて減った物質（減っていなければ null）
  status: Status;
  targetReached: boolean;
  maxValue: Big;
  genMax: Big;
  // 具現化された物質。流れが止まっても世界に残る（流量 gate とは別）
  matter: Big;
  pendingChoice: string[] | null;
  wellType: number;
  history: { gen: number; reached: Big; time: number }[];
  log?: LogEntry[];
  pop?: PopState; // 人口（古いセーブには無い。0 人から始まる）
}

// 毎フレーム再計算される派生情報
export interface Derived {
  graph: Graph;
  nodeIds: number[]; // graph node index -> building id
  values: EvalResult;
  gate: Big; // 具現化装置に今届いている流量（反物質の生成は、これを入力とした対消滅炉と同じ）
  matter: Big; // 世界に残っている物質（目標・マイルストーン・世界の段階はこれで決まる）
  linked: boolean; // 特異点から具現化装置まで配線がつながっているか
  supply: number;
  demand: number; // 稼働中の維持費
  need: number; // 自動停止している設備も動かした場合の維持費
  surplus: number; // need を払った残り。これがなくなると建設も研究も止まる
  breakdown: {
    base: number;
    gate: number;
    generators: number;
    bottles: number;
    milestones: number;
  };
  shortage: number; // 反物質の不足率（止まっている分も含めた維持費のうち、払えない割合）
  warnProjected: boolean;
  projectedDemand: number;
  speed: number;
  badNets: Set<string>; // 違反した網のパイプ
  netOf: Map<string, number>;
  connected: Map<string, boolean>; // "bid:port" -> つながっているか
  genPower: Map<number, number>;
  accelAdd: Map<number, number>; // 時間圧縮機ごとの、時間の速さへの上乗せ
  pipeEnds: Map<string, HexDir[]>;
  routes: Map<string, Hex[]>;
  docks: Map<number, Dock>; // リアクターの id -> ドックの瓶
  closed: Map<string, boolean>; // ドックに挿した瓶の閉じた口 -> そこで流れが切れているか
  labor: Map<number, Labor>; // 設備の id -> 労働者
  workers: Worker[]; // スロットを埋めている Pop（マスごと）
  popDemand: number; // Pop 全員の消費（反物質/秒）。維持費を払った残りから差し引く
  popTax: number; // 直近のサイクルの税収（反物質/秒）。維持費には使えず、建設と研究に回る
}

// 反物質がまったく足りないとき、世界の物質が燃え尽きるまでの秒数
export function burnTime(s: GameState): number {
  return stat(s, 'burnTime');
}

// 自動停止している設備の維持費
function stoppedUpkeep(s: GameState, docks: Map<number, Dock>): number {
  return s.buildings.reduce(
    (a, b) => a + (b.built && !b.manualStop && b.autoStop ? upkeepOf(s, b, docks) : 0),
    0,
  );
}

export function xfactor(s: GameState): number {
  return stat(s, 'xfactor');
}

export function wellRate(s: GameState): number {
  return s.gen;
}

export function iterRate(s: GameState): number {
  return stat(s, 'iterRate');
}

export function accelCap(s: GameState): number {
  return stat(s, 'accelCap');
}

// デジタイザーが出せるカウントの上限 10 ↑^級 高さ。瓶の中では効かない
export function readLimit(s: GameState): Big | undefined {
  const c = stat(s, 'readClass');
  if (!Number.isFinite(c)) return undefined;
  const k = Math.min(Math.floor(c), KLIM - 1);
  const h = stat(s, 'readDigits');
  if (!Number.isFinite(h)) return k >= 2 ? { n: 0, k, h: 9.9e9 } : pow10(num(10));
  return norm(0, k, h);
}

export function baseSupplyTerms(s: GameState): Term[] {
  return [
    { label: '基本', op: 'base', value: 10 },
    { label: `第${s.gen}世代`, op: 'add', value: 4 * (s.gen - 1) },
    ...statFactors(s, 'baseSupply', 'add'),
  ];
}

const RATED_GENERATOR = 9;
const RATED_GROWTH = 1.6;

function ratedTerms(s: GameState, base: number, st: 'ratedGenerator'): Term[] {
  return [
    { label: '基本の定格', op: 'base', value: base },
    { label: `第${s.gen}世代`, op: 'mul', value: RATED_GROWTH ** (s.gen - 1) },
    ...statFactors(s, st, 'mul'),
  ];
}

// 稼働率 u のときの生成（具現化装置も、届いた物質で対消滅炉と同じだけ生む）
export function generatorTerms(s: GameState, u: number): Term[] {
  return [
    ...ratedTerms(s, RATED_GENERATOR, 'ratedGenerator'),
    { label: '稼働率', op: 'mul', value: u, pct: true },
  ];
}

// 時間圧縮機による時間の速さ
export function speedTerms(s: GameState, accelAdd: Map<number, number>): Term[] {
  return [
    { label: '基本', op: 'base', value: 1 },
    ...[...accelAdd.values()].map(
      (value, i, all): Term => ({
        label: all.length > 1 ? `${DEFS.accel.name} ${i + 1}台目` : DEFS.accel.name,
        op: 'add',
        value,
      }),
    ),
    { label: '上限', op: 'cap', value: accelCap(s) },
  ];
}

// 時間で回る再帰的リアクターの、毎秒の回数
export function iterRateTerms(s: GameState, speed: number): Term[] {
  return [...statTerms(s, 'iterRate'), { label: '時間の速さ', op: 'mul', value: speed }];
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

export function plainPhi(j: number, x: Big): number | null {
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

// mindex の逆関数
function mindexInv(m: number): Big {
  // 最初の名前のある数まで（普通の数。rank は桁数 / 10）
  if (m < 0) return num(10 ** ((m + 1) * NAMED_RANKS[0] * 10));
  const last = NAMED_VALUES.length - 1;
  const i = Math.max(0, Math.min(last, Math.floor(m)));
  const c = NAMED_COORDS[i];
  if (i === last || !c) return NAMED_VALUES[i];
  const y = c.a + (c.b - c.a) * Math.max(0, m - i);
  return phiInv(c.j, num(c.log ? Math.exp(y) : y));
}

// 対消滅炉は前の目標から、今の目標までの道のりのこの割合の級で定格に達する
export const GEN_RATED_SPAN = 0.35;
// 前の目標での稼働率。前の世代の瓶が重くて動かせなくても、それより小さい物質で反物質を増やせるようにする
export const GEN_START_UTIL = 0.3;
// 物質が少しでも流れていれば（GEN_FLOOR_INPUT 以上）、発散プリズムと合わせた維持費のこの倍数を生む。
// 稼働率で決めると、定格の大きい後の世代ほど得になりすぎる
const GEN_FLOOR_RETURN = 1.5;
export const GEN_FLOOR_INPUT = num(10);

// GEN_FLOOR_INPUT での稼働率
export function genFloorUtil(gen: number): number {
  if (gen <= 1) return 0;
  const upkeep = DEFS.generator.upkeep + DEFS.splitter.upkeep;
  return (GEN_FLOOR_RETURN * upkeep) / (RATED_GENERATOR * RATED_GROWTH ** (gen - 1));
}

// 稼働率の折れ線：[級, 稼働率]。第1世代には前の目標がないので、助走の区間もない
function genCurve(gen: number): [number, number][] {
  const [lo, hi] = genRange(gen);
  const a = mindex(lo);
  const rated: [number, number] = [a + (mindex(hi) - a) * GEN_RATED_SPAN, 1];
  if (gen <= 1) return [[a, 0], rated];
  return [
    [mindex(num(1)), 0],
    [mindex(GEN_FLOOR_INPUT), genFloorUtil(gen)],
    [a, GEN_START_UTIL],
    rated,
  ];
}

// 折れ線を、from 番目の座標から to 番目の座標へ読む
function readCurve(pts: [number, number][], x: number, from: 0 | 1, to: 0 | 1): number {
  const i = pts.findIndex((p) => x <= p[from]);
  if (i === 0) return pts[0][to];
  if (i < 0) return pts[pts.length - 1][to];
  const [p, q] = [pts[i - 1], pts[i]];
  return p[to] + ((q[to] - p[to]) * (x - p[from])) / (q[from] - p[from]);
}

export function genUtilization(gen: number, v: Big): number {
  return readCurve(genCurve(gen), mindex(v), 0, 1);
}

// 稼働率がちょうど u になる、対消滅炉の入力
export function genInputAt(gen: number, u: number): Big {
  if (u <= 0) return gen <= 1 ? genRange(gen)[0] : num(1);
  return mindexInv(readCurve(genCurve(gen), u, 1, 0));
}

// 対消滅炉が定格に達する入力
export function genRatedInput(gen: number): Big {
  return genInputAt(gen, 1);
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
  s.terrain = makeTerrain(s.seed, s.gen);
  s.buildings = [];
  s.pipes = {};
  addFixed(s, 'well', CENTER);
  const gate = addFixed(s, 'gate', s.terrain.gate);
  gate.rot = gateRot(s, gate);
  s.wellType = Math.floor(rng(hashSeed(s.seed, s.gen, 'well'))() * 4);
}

const CENTER: Hex = { q: 0, r: 0 };

function dirToward(a: Hex, b: Hex): HexDir {
  const [ax, ay] = hexToXY(a);
  const [bx, by] = hexToXY(b);
  return turn(Math.round(Math.atan2(by - ay, bx - ax) / (Math.PI / 3)), 0);
}

// 具現化装置を at に置いたときの向き。入口を、なるべく特異点に近い向きで陸に向ける
export function gateRot(s: GameState, at: Hex): number {
  const best = turn(dirToward(at, CENTER), 3);
  const ok = (rot: number) => hasCell(s.terrain, neighbor(at, turn(rot, 3)));
  return [0, 1, -1, 2, -2, 3].map((t) => turn(best, t)).find(ok) ?? best;
}

function addFixed(s: GameState, type: BType, at: Hex): Building {
  const b: Building = {
    id: s.nextId++,
    type,
    q: at.q,
    r: at.r,
    rot: 0,
    mirror: false,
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
  };
  s.buildings.push(b);
  return b;
}

export function newGame(seed: number, tree: TechTree = LEGACY): GameState {
  const s: GameState = {
    version: 3,
    seed,
    gen: 1,
    time: 0,
    genTime: 0,
    buildings: [],
    pipes: {},
    terrain: makeTerrain(seed, 1),
    nextId: 1,
    orderCounter: 1,
    wellCount: 0,
    refundPool: 0,
    bottles: [],
    unlocked: [...tree.start],
    breakthroughs: [],
    treeId: tree.id,
    tech: {},
    research: [],
    researchShare: 0.5,
    milestones: [],
    ebb: null,
    status: 'play',
    targetReached: false,
    maxValue: ZERO,
    genMax: ZERO,
    matter: ZERO,
    pendingChoice: null,
    wellType: 0,
    history: [],
    pop: newPop(),
  };
  grantAuto(s);
  layoutMap(s);
  return s;
}

// ---- 占有と配置 ----
export interface Occupant {
  b?: Building;
  p?: Pipe;
}

export function occupancy(s: GameState): Map<string, Occupant> {
  const m = new Map<string, Occupant>();
  for (const b of s.buildings) for (const h of cellsOf(b)) m.set(hexKey(h), { b });
  for (const k in s.pipes) m.set(k, { p: s.pipes[k] });
  return m;
}

export function sizeFor(s: GameState, type: BType, bottleId: number | null): Size {
  if (type === 'bottle') return s.bottles.find((b) => b.id === bottleId)?.size ?? 1;
  return DEFS[type].size;
}

// 瓶は中身によらず、まとめて数える
export function countOf(s: GameState, type: BType): number {
  return s.buildings.filter((b) => b.type === type).length;
}

// 瓶まわりの釣り合い（bot での検討用に外から変えられる）
export const BALANCE = {
  bottleBuild: 0.7, // 瓶の建設費 = 工場（置いた瓶も含む）の建設費の合計 × これ
  bottleUpkeep: 0.4, // 瓶の維持費 = 工場の維持費の合計 × これ
  bottlePower: 0.5, // 瓶の生成 = 工場の生成 × これ
  bottlePowerCap: Infinity, // 瓶の生成は維持費 × これまで
  milestoneSupply: 1, // マイルストン1個あたりの供給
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
  let upkeep = DEFS[type].upkeep;
  if (type === 'bottle') upkeep = s.bottles.find((b) => b.id === bottleId)?.upkeep ?? 0;
  else upkeep *= stat(s, 'costGen') ** (s.gen - 1);
  return { build: evalTerms(buildTerms(s, type, bottleId)), upkeep };
}

// 次の1台の建設費
export function buildTerms(s: GameState, type: BType, bottleId: number | null): Term[] {
  const bottleBuild = s.bottles.find((b) => b.id === bottleId)?.build ?? 0;
  const base = type === 'bottle' ? bottleBuild : DEFS[type].build;
  const terms: Term[] = [{ label: '基本の建設費', op: 'base', value: base }];
  if (type !== 'bottle')
    terms.push({
      label: `第${s.gen}世代`,
      op: 'mul',
      value: stat(s, 'costGen') ** (s.gen - 1),
    });
  const n = countOf(s, type);
  const growth = statTerms(s, 'copyGrowth');
  let each = 1 + growth[0].value;
  terms.push({ label: `設置済み × ${n}`, op: 'mul', value: each ** n });
  // 研究ごとの割引。「設置済み」と全部掛けると (1 + copyGrowth) ** n になる
  growth.slice(1).forEach((t, i) => {
    const next = 1 + evalTerms(growth.slice(0, i + 2));
    terms.push({ label: t.label, op: 'mul', value: (next / each) ** n, diff: true });
    each = next;
  });
  return terms;
}

export interface Dock {
  bottle: Building;
  live: boolean; // 挿して使っている（false なら、どちらかが建設中か、瓶が止めてある）
}

// ドックの向かいにある瓶
export function bottleAtDock(s: GameState, b: Building): Building | null {
  const p = absPorts(b).find((x) => x.kind === 'b');
  if (!p) return null;
  const front = hexKey(portFront(p));
  return (
    s.buildings.find((x) => x.type === 'bottle' && cellsOf(x).some((h) => hexKey(h) === front)) ??
    null
  );
}

// リアクターの id -> 使う瓶。1つの瓶は1台だけが使い、先に置いたリアクターが優先
export function docksOf(s: GameState): Map<number, Dock> {
  const out = new Map<number, Dock>();
  const used = new Set<number>();
  for (const b of [...s.buildings].sort((x, y) => x.order - y.order)) {
    const bottle = bottleAtDock(s, b);
    if (!bottle || used.has(bottle.id)) continue;
    used.add(bottle.id);
    out.set(b.id, { bottle, live: b.built && bottle.built && !bottle.manualStop });
  }
  return out;
}

// ドックの向かいのマスの状態。open=瓶を置ける hit=瓶がつながる blocked=塞がっている
export interface DockSpot {
  reactor: Building;
  port: AbsPort<Building>;
  cell: Hex; // ドックの向かい
  state: 'open' | 'hit' | 'blocked';
  bottle: Building | null; // つながる瓶
}

function dockSpot(s: GameState, docks: Map<number, Dock>, reactor: Building): DockSpot | null {
  const port = absPorts(reactor).find((p) => p.kind === 'b');
  if (!port) return null;
  const cell = portFront(port);
  const bottle = docks.get(reactor.id)?.bottle ?? null;
  const key = hexKey(cell);
  const taken = s.buildings.some((b) => cellsOf(b).some((h) => hexKey(h) === key));
  const state = bottle ? 'hit' : taken || !hasCell(s.terrain, cell) ? 'blocked' : 'open';
  return { reactor, port, cell, state, bottle };
}

// 設備を置こうとしているときに示すドック。瓶なら空いているドックすべて、リアクターなら自分のドック
export function placingDocks(
  s: GameState,
  type: BType,
  at: Hex | null,
  pose: Pose,
  bottleId: number | null,
): DockSpot[] {
  const ghost: Building | null = at && {
    ...at,
    ...pose,
    id: -1,
    type,
    size: sizeFor(s, type, bottleId),
    built: false,
    progress: 0,
    cost: 0,
    upkeep: 0,
    manualStop: false,
    autoStop: false,
    ratio: 0.5,
    bottleId: type === 'bottle' ? bottleId : null,
    count: 0,
    order: s.orderCounter,
  };
  const valid = ghost && !canPlace(s, type, ghost, pose, bottleId);
  if (type !== 'bottle') {
    if (!ghost || !valid) return [];
    const after = { ...s, buildings: [...s.buildings, ghost] };
    const spot = dockSpot(after, docksOf(after), ghost);
    return spot ? [spot] : [];
  }
  const before = docksOf(s);
  const after = valid ? { ...s, buildings: [...s.buildings, ghost] } : s;
  const docks = docksOf(after);
  return s.buildings.flatMap((b) => {
    const spot = before.has(b.id) ? null : dockSpot(after, docks, b);
    // ゴーストが重なっていても、先に置いたリアクターに取られるドックは塞がっている扱い
    return spot && spot.state !== 'blocked' ? [spot] : [];
  });
}

// 瓶がドックにつながったら、その瓶を通る流れが切れるか（瓶とリアクターは建設予定でもよい）
export function placedCut(s: GameState, { reactor, bottle }: DockSpot): boolean {
  if (!bottle) return false;
  const buildings = s.buildings
    .filter((b) => b.id !== reactor.id && b.id !== bottle.id)
    .concat({ ...reactor, built: true }, { ...bottle, built: true, manualStop: false });
  // 置くマスにあるパイプは撤去される
  const pipes = { ...s.pipes };
  for (const b of [reactor, bottle]) for (const h of cellsOf(b)) delete pipes[hexKey(h)];
  const { closed } = buildTopology({ ...s, buildings, pipes });
  return absPorts(bottle).some((p) => closed.get(`${bottle.id}:${p.pi}`));
}

// 置いてあるリアクターの、空いているドック
export function emptyDock(s: GameState, b: Building): DockSpot | null {
  const docks = docksOf(s);
  return docks.has(b.id) ? null : dockSpot(s, docks, b);
}

// 挿して使っている瓶（口は閉じている）
export function liveBottles(docks: Map<number, Dock>): Set<number> {
  return new Set([...docks.values()].filter((k) => k.live).map((k) => k.bottle.id));
}

export function upkeepOf(s: GameState, b: Building, docks = docksOf(s)): number {
  return evalTerms(upkeepTerms(s, b, docks));
}

// 挿した瓶の維持費は、瓶ではなくリアクターが払う
export function upkeepTerms(s: GameState, b: Building, docks = docksOf(s)): Term[] {
  const terms: Term[] = [{ label: '基本の維持費', op: 'base', value: b.upkeep }];
  if (b.type === 'bottle' && liveBottles(docks).has(b.id))
    terms.push({ label: 'リアクターが払う', op: 'mul', value: 0 });
  if (b.type === 'iterator') terms.push(...statFactors(s, 'iterUpkeep', 'mul'));
  const k = docks.get(b.id);
  if (k?.live) terms.push({ label: `瓶 #${k.bottle.bottleId}`, op: 'add', value: k.bottle.upkeep });
  return terms;
}

// 上流（出力がここに流れ込む設備。自分も含む）の、評価グラフでの番号
function upstreamOf(d: Derived, id: number): Set<number> {
  const seen = new Set([d.nodeIds.indexOf(id)]);
  for (const v of seen) for (const e of d.graph.edges) if (e.to === v) seen.add(e.from);
  return seen;
}

// 上流の設備を、流れる順に
export function upstream(s: GameState, d: Derived, id: number): Building[] {
  const seen = upstreamOf(d, id);
  return d.graph.order
    .filter((i) => seen.has(i) && d.nodeIds[i] !== id)
    .flatMap((i) => s.buildings.filter((b) => b.id === d.nodeIds[i]));
}

// 時間で回る再帰的リアクター1台の、毎秒の回数（労働者のバフを含む）
export function iterRateOf(s: GameState, d: Derived, id: number): number {
  return evalTerms(iterRateTerms(s, d.speed)) * laborFactor('iterator', d.labor.get(id));
}

// 時間で回っている再帰的リアクター
export function isTurning(nd: GNode): boolean {
  return nd.type === 'iterator' && nd.active && nd.bottleId != null && !nd.rotWired;
}

// 時間で回るリアクターの回転が、具現化装置の流量を伸ばすか（読み取りの上限などで効かないこともある）。
// 小さな伸びが丸めで消えないよう、長く回してみる
export function turningGrows(s: GameState, d: Derived): boolean {
  if (!d.graph.nodes.some(isTurning)) return false;
  const turns = iterRate(s) * 3600;
  const nodes = d.graph.nodes.map((nd) =>
    isTurning(nd) ? { ...nd, count: nd.count + turns } : nd,
  );
  const gate = evalGraph({ ...d.graph, nodes }, num(s.wellCount), evalCtx(s)).gate;
  return cmp(gate, d.gate) > 0;
}

// 座標 φ_j での値。j = 0 は値そのもの
function growthCoord(j: number, x: Big): number | null {
  if (j > 0) return plainPhi(j, x);
  const v = toNumber(x);
  return Number.isFinite(v) ? v : null;
}

export interface GrowthPart {
  id: number; // 特異点か、時間で回る再帰的リアクター
  d: number; // 測れないほど小さければ 0
  tiny?: true; // 今の座標の値に比べて小さすぎ、浮動小数の差では測れない
}

// 座標の値 y0 に対して、これより小さい伸びは丸め誤差に埋もれる
const GROWTH_RESOLUTION = 1e-12;

// 具現化装置の流量の、今から1秒間の伸び（座標 φ_j）。parts は、それだけを1秒進めたときの伸び。
// 座標で測れなければ null
export function growthParts(
  s: GameState,
  d: Derived,
  j: number,
): { total: number; parts: GrowthPart[] } | null {
  const gate = s.buildings.find((b) => b.type === 'gate');
  const well = s.buildings.find((b) => b.type === 'well');
  const y0 = growthCoord(j, d.gate);
  if (!gate || !well || !d.linked || y0 === null) return null;
  const ctx = evalCtx(s);
  const up = upstreamOf(d, gate.id);
  const after = (moved: (id: number) => boolean): number | null => {
    const nodes = d.graph.nodes.map((nd, i) =>
      isTurning(nd) && moved(d.nodeIds[i])
        ? { ...nd, count: nd.count + iterRateOf(s, d, d.nodeIds[i]) }
        : nd,
    );
    const x = num(s.wellCount + (moved(well.id) ? wellRate(s) : 0));
    const y = growthCoord(j, evalGraph({ ...d.graph, nodes }, x, ctx).gate);
    return y === null ? null : y - y0;
  };
  const tiny = (g: number) => Math.abs(g) <= Math.abs(y0) * GROWTH_RESOLUTION;
  const all = after(() => true);
  if (all === null) return null;
  const total = tiny(all) ? 0 : all;
  const parts: GrowthPart[] = [];
  d.graph.nodes.forEach((nd, i) => {
    const id = d.nodeIds[i];
    if (!up.has(i) || (id !== well.id && !isTurning(nd))) return;
    const g = after((x) => x === id);
    if (g !== null) parts.push(tiny(g) ? { id, d: 0, tiny: true } : { id, d: g });
  });
  return { total, parts };
}

// 上流（出力がここに流れ込む設備）のうち、素通しになっているもの（停止中、瓶のないリアクター）
export function stalledUpstream(s: GameState, d: Derived, id: number): Building[] {
  const seen = upstreamOf(d, id);
  return s.buildings.filter((b) => {
    const i = d.nodeIds.indexOf(b.id);
    if (b.id === id || DEFS[b.type].fixed || !seen.has(i)) return false;
    const nd = d.graph.nodes[i];
    return !nd.active || ((b.type === 'iterator' || b.type === 'diag') && nd.bottleId == null);
  });
}

export function canPlace(
  s: GameState,
  type: BType,
  at: Hex,
  pose: Pose,
  bottleId: number | null,
): string | null {
  if (s.status !== 'play') return 'ゲームは終わっています';
  if (!s.unlocked.includes(type)) return 'まだ解放されていません';
  if (type === 'bottle' && !s.bottles.some((b) => b.id === bottleId)) return '瓶がありません';
  const max = DEFS[type].maxCount;
  if (max && countOf(s, type) >= max) return `${DEFS[type].name}は ${max} 台までです`;
  const size = sizeFor(s, type, bottleId);
  const occ = occupancy(s);
  for (const h of cellsOf({ ...at, size, ...pose })) {
    if (!hasCell(s.terrain, h)) return 'マップの外です';
    const o = occ.get(hexKey(h));
    if (o && !o.p) return 'ふさがっています'; // パイプの上は置き換えられる
  }
  return null;
}

export function place(
  s: GameState,
  type: BType,
  at: Hex,
  pose: Pose,
  bottleId: number | null = null,
): Building | null {
  if (canPlace(s, type, at, pose, bottleId)) return null;
  const size = sizeFor(s, type, bottleId);
  // 下にあるパイプは撤去して置き換える
  for (const h of cellsOf({ ...at, size, ...pose })) if (s.pipes[hexKey(h)]) remove(s, h);
  const { build, upkeep } = costOf(s, type, bottleId);
  const b: Building = {
    id: s.nextId++,
    type,
    q: at.q,
    r: at.r,
    rot: turn(pose.rot, 0),
    mirror: pose.mirror,
    size,
    built: build <= 0,
    progress: 0,
    cost: build,
    upkeep,
    manualStop: false,
    autoStop: false,
    ratio: 0.5,
    bottleId: type === 'bottle' ? bottleId : null,
    count: type === 'iterator' ? stat(s, 'iterStart') : 0,
    order: s.orderCounter++,
  };
  s.buildings.push(b);
  return b;
}

// 1マス分のパイプを置く。無料で、置いた瞬間に完成する
export function placePipe(s: GameState, at: Hex, kind: PipeKind): boolean {
  if (s.status !== 'play') return false;
  if (!hasCell(s.terrain, at)) return false;
  if (kind === 'r' && !s.unlocked.includes('burner')) return false;
  if (occupancy(s).has(hexKey(at))) return false;
  s.pipes[hexKey(at)] = { q: at.q, r: at.r, kind, ends: [] };
  return true;
}

// 隣り合うマスを順にたどってパイプを敷き、たどった順につなぐ。
// 端が設備なら、そのポートにつなぐ。最後に敷けた位置の番号を返す（1つも敷けなければ -1）
export function placePath(s: GameState, path: Hex[], kind: PipeKind): number {
  let last = -1;
  for (let i = 0; i < path.length; i++) {
    const at = path[i];
    const o = occupancy(s).get(hexKey(at));
    if (!o && !placePipe(s, at, kind)) break;
    if (o?.p && o.p.kind !== kind) break;
    if (o?.b && i > 0 && i < path.length - 1) break;
    if (i > 0) {
      const d = HEX_DIRS.findIndex((h) => hexKey(hexAdd(path[i - 1], h)) === hexKey(at));
      if (d < 0) break;
      linkPipes(s.pipes, s.buildings, path[i - 1], turn(d, 0));
    }
    last = i;
  }
  return last;
}

// 1マスだけ置いたパイプを、口の余っている隣のパイプにつなぐ
export function linkLoose(s: GameState, at: Hex) {
  const p = s.pipes[hexKey(at)];
  if (!p) return;
  const { ends } = resolveWiring(s.pipes, s.buildings);
  let room = 2 - (ends.get(hexKey(at))?.length ?? 0);
  for (let d = 0; d < 6 && room > 0; d++) {
    const k = hexKey(neighbor(at, d));
    if ((ends.get(k)?.length ?? 2) < 2 && linkPipes(s.pipes, s.buildings, at, turn(d, 0))) room--;
  }
}

export function remove(s: GameState, at: Hex): boolean {
  const occ = occupancy(s).get(hexKey(at));
  if (!occ) return false;
  if (occ.p) {
    delete s.pipes[hexKey(at)];
    for (const d of occ.p.ends) {
      const n = s.pipes[hexKey(neighbor(at, d))];
      if (n) n.ends = n.ends.filter((e) => e !== turn(d, 3));
    }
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

function fits(s: GameState, b: Building, p: Pose): boolean {
  const occ = occupancy(s);
  return cellsOf({ ...b, ...p }).every((h) => {
    const o = occ.get(hexKey(h));
    return hasCell(s.terrain, h) && (!o || o.b === b);
  });
}

// 60°回す。ふさがっている向きは飛ばす
export function rotateBuilding(s: GameState, b: Building): boolean {
  if (b.type === 'well') return false; // 6方向とも同じ
  for (let t = 1; t < 6; t++) {
    const rot = turn(b.rot, t);
    if (!fits(s, b, { rot, mirror: b.mirror })) continue;
    b.rot = rot;
    return true;
  }
  return false;
}

// 裏返す。主流の入口と出口は動かさない。
// 裏返した先がふさがっていれば 60°ずらす（占めるマスが変わらないので、必ず置ける）
export function flipBuilding(s: GameState, b: Building): boolean {
  if (!canFlip(b.type, b.size)) return false;
  const mirror = !b.mirror;
  if (!fits(s, b, { rot: b.rot, mirror })) b.rot = turn(b.rot, mirror ? 1 : -1);
  b.mirror = mirror;
  return true;
}

// 特異点は動かせない。具現化装置は、無料でほかの縁のマスへ移せる
export function canMove(s: GameState, b: Building, at: Hex): string | null {
  if (s.status !== 'play') return 'ゲームは終わっています';
  if (!DEFS[b.type].rimOnly) return `${DEFS[b.type].name}は移動できません`;
  if (!hasCell(s.terrain, at)) return 'マップの外です';
  if (!rimOf(s.terrain).some((h) => hexKey(h) === hexKey(at))) return '岩の縁にしか置けません';
  const o = occupancy(s).get(hexKey(at));
  return o && !o.p && o.b !== b ? 'ふさがっています' : null;
}

export function moveBuilding(s: GameState, b: Building, at: Hex): boolean {
  if (canMove(s, b, at)) return false;
  if (s.pipes[hexKey(at)]) remove(s, at);
  b.q = at.q;
  b.r = at.r;
  b.rot = gateRot(s, at);
  return true;
}

// ---- 配線の解決 ----
export interface Topology {
  graph: Graph;
  nodeIds: number[];
  badNets: Set<string>;
  netOf: Map<string, number>;
  connected: Map<string, boolean>;
  pipeEnds: Map<string, HexDir[]>; // パイプが実際につながっている向き
  routes: Map<string, Hex[]>; // "to:toPort" -> 通るパイプのマス（出口から入口の順）
  docks: Map<number, Dock>;
  closed: Map<string, boolean>;
  labor: Map<number, Labor>;
  workers: Worker[];
}

type Connections = Omit<Topology, 'graph' | 'labor' | 'workers'> &
  Pick<Graph, 'edges' | 'order' | 'cyclic'>;

// 配線だけを再利用する。状態は直接編集されることもあるため、参照だけでなく値も比較する。
// グラフのノード（稼働状態・反復回数・労働者の倍率など）は毎回作り直す。
const connectionCache = new WeakMap<
  GameState,
  {
    buildings: { ref: Building; snapshot: Building }[];
    pipes: { key: string; ref: Pipe; snapshot: Pipe }[];
    value: Connections;
  }
>();

function connectionsOf(s: GameState): Connections {
  const cached = connectionCache.get(s);
  if (
    cached &&
    cached.buildings.length === s.buildings.length &&
    cached.buildings.every(({ ref, snapshot: a }, i) => {
      const b = s.buildings[i];
      return (
        ref === b &&
        a.id === b.id &&
        a.type === b.type &&
        a.q === b.q &&
        a.r === b.r &&
        a.rot === b.rot &&
        a.mirror === b.mirror &&
        a.size === b.size &&
        a.order === b.order &&
        a.built === b.built &&
        a.manualStop === b.manualStop
      );
    })
  ) {
    let i = 0;
    let matches = true;
    for (const k in s.pipes) {
      const p = s.pipes[k];
      const old = cached.pipes[i++];
      if (
        !old ||
        old.key !== k ||
        old.ref !== p ||
        old.snapshot.q !== p.q ||
        old.snapshot.r !== p.r ||
        old.snapshot.kind !== p.kind ||
        old.snapshot.ends.length !== p.ends.length ||
        !old.snapshot.ends.every((d, j) => d === p.ends[j])
      ) {
        matches = false;
        break;
      }
    }
    if (matches && i === cached.pipes.length) return cached.value;
  }
  const value = resolveConnections(s);
  connectionCache.set(s, {
    buildings: s.buildings.map((b) => ({ ref: b, snapshot: { ...b } })),
    pipes: Object.entries(s.pipes).map(([key, p]) => ({
      key,
      ref: p,
      snapshot: { ...p, ends: [...p.ends] },
    })),
    value,
  });
  return value;
}

// 建設中の設備も配線には含め、素通しとして扱う
function resolveConnections(s: GameState): Connections {
  const live = s.buildings;
  const idx = new Map<number, number>();
  live.forEach((b, i) => {
    idx.set(b.id, i);
  });
  const portIn = new Map<string, AbsPort<Building>>();
  for (const b of live)
    for (const p of absPorts(b))
      if (p.io === 'in') portIn.set(`${hexKey(p.at)}:${p.dir}:${p.kind}`, p);
  const wiring = resolveWiring(s.pipes, live);
  const edges: GEdge[] = [];
  const connected = new Map<string, boolean>();
  const routes = new Map<string, Hex[]>();
  const docks = docksOf(s);
  const docked = liveBottles(docks);
  // 挿した瓶の口は閉じる
  const closed = new Map<string, boolean>();
  for (const b of live)
    if (docked.has(b.id)) for (const p of absPorts(b)) closed.set(`${b.id}:${p.pi}`, false);
  const connect = (a: AbsPort<Building>, c: AbsPort<Building>, route: Hex[]) => {
    const ends = [a, c].map((p) => `${p.b.id}:${p.pi}`);
    if (ends.some((k) => closed.has(k))) {
      for (const k of ends)
        if (closed.has(k)) closed.set(k, true);
        else connected.set(k, true);
      return;
    }
    const to = idx.get(c.b.id) as number;
    edges.push({ from: idx.get(a.b.id) as number, fromPort: a.pi, to, toPort: c.pi });
    routes.set(`${to}:${c.pi}`, route);
    connected.set(`${a.b.id}:${a.pi}`, true);
    connected.set(`${c.b.id}:${c.pi}`, true);
  };
  // 設備どうしの直結
  for (const b of live)
    for (const p of absPorts(b)) {
      if (p.io !== 'out') continue;
      const op = portIn.get(`${hexKey(portFront(p))}:${turn(p.dir, 3)}:${p.kind}`);
      if (op) connect(p, op, []);
    }
  const badNets = new Set<string>();
  for (const net of wiring.nets) {
    if (net.bad) {
      for (const h of net.cells) badNets.add(hexKey(h));
      continue;
    }
    const out = net.ports.find((p) => p.io === 'out');
    const into = net.ports.find((p) => p.io === 'in');
    if (out && into && out.b !== into.b) {
      const first = hexKey(portFront(out)) === hexKey(net.cells[0]);
      connect(out, into, first ? net.cells : [...net.cells].reverse());
    } else if (net.ports.length < 2)
      for (const p of net.ports) if (!docked.has(p.b.id)) connected.set(`${p.b.id}:${p.pi}`, true);
  }
  const netOf = wiring.netOf;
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
  for (const [id, k] of docks)
    if (k.live) {
      const b = live.find((x) => x.id === id) as Building;
      connected.set(`${id}:${absPorts(b).find((p) => p.kind === 'b')?.pi}`, true);
    }
  const { order, cyclic } = topoOrder(live.length, dedup);
  return {
    edges: dedup,
    order,
    cyclic,
    nodeIds: live.map((b) => b.id),
    badNets,
    netOf,
    connected,
    pipeEnds: wiring.ends,
    routes,
    docks,
    closed,
  };
}

export function buildTopology(s: GameState): Topology {
  const { edges, order, cyclic, ...connections } = connectionsOf(s);
  const live = s.buildings;
  const { docks } = connections;
  const docked = liveBottles(docks);
  const bottleOf = (b: Building): number | null => {
    const k = docks.get(b.id);
    return k ? (k.live ? k.bottle.bottleId : null) : b.bottleId;
  };
  const workers = workersOf(s, docked);
  const labor = laborOf(s, docked, workers);
  const nodes: GNode[] = live.map((b) => {
    const nd: GNode = {
      type: b.type,
      active: b.built && !b.manualStop && !b.autoStop && !docked.has(b.id),
      ratio: b.ratio,
      bottleId: bottleOf(b),
      count: b.count,
      size: b.size,
      rotWired: false,
    };
    const boost =
      b.type === 'bigx' || b.type === 'smallx' ? laborFactor(b.type, labor.get(b.id)) : 1;
    if (boost !== 1) nd.boost = boost;
    return nd;
  });
  for (const e of edges) {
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
  const readCap = stat(s, 'readCap');
  // 世代の範囲の 100% に達したら上限は無くなる（ちょうど目標の手前で止まらないように）
  if (readCap < 1 - 1e-9) {
    const [lo, hi] = genRange(s.gen);
    const a = mindex(lo);
    const b = mindex(hi);
    for (const nd of nodes)
      if (nd.rotWired) nd.cap = Math.min(nd.cap ?? Infinity, a + (b - a) * readCap);
  }
  return { ...connections, labor, workers, graph: { nodes, edges, order, cyclic } };
}

// パイプの流れ。flow はつながっている出口の値、cut は瓶の閉じた口につながっているか
export function pipeFlow(s: GameState, d: Derived, cell: Hex): { flow: Big | null; cut: boolean } {
  const net = d.netOf.get(hexKey(cell));
  const kind = s.pipes[hexKey(cell)]?.kind;
  let flow: Big | null = null;
  let cut = false;
  for (const b of s.buildings)
    for (const p of absPorts(b)) {
      const front = hexKey(portFront(p));
      // 口の前を通るだけで、その口につながっていないパイプもある
      if (p.kind !== kind || d.netOf.get(front) !== net) continue;
      if (!d.pipeEnds.get(front)?.includes(turn(p.dir, 3))) continue;
      if (d.closed.has(`${b.id}:${p.pi}`)) cut = true;
      else if (p.io === 'out') flow = d.values.outs[d.nodeIds.indexOf(b.id)]?.[p.pi] ?? null;
    }
  return { flow, cut };
}

export function lawMap(s: GameState): Map<number, Law> {
  return new Map(s.bottles.map((b) => [b.id, b.law]));
}

// ---- 研究 ----
export function canResearch(s: GameState, id: string): boolean {
  const n = nodeById(s, id);
  return (
    s.status === 'play' &&
    n?.via === 'research' &&
    available(s, n) &&
    !s.research?.some((r) => r.id === id)
  );
}

export function startResearch(s: GameState, id: string): boolean {
  if (!canResearch(s, id)) return false;
  s.research ??= [];
  s.research.push({ id, cost: researchCost(s, requireValue(nodeById(s, id))), progress: 0 });
  return true;
}

// 同じ研究を続けてキューに並べる（値段は並んでいる分だけ上がる）
export function canQueueResearch(s: GameState, id: string): boolean {
  const n = nodeById(s, id);
  const ahead = (s.research ?? []).filter((r) => r.id === id).length;
  return (
    s.status === 'play' &&
    n?.via === 'research' &&
    available(s, n) &&
    techLevel(s, id) + ahead < (n.max ?? Infinity)
  );
}

export function queueResearch(s: GameState, id: string): boolean {
  if (!canQueueResearch(s, id)) return false;
  s.research ??= [];
  const ahead = s.research.filter((r) => r.id === id).length;
  s.research.push({ id, cost: researchCost(s, requireValue(nodeById(s, id)), ahead), progress: 0 });
  return true;
}

// キューから外す。進みは失われ、後ろに並ぶ同じ研究は1段ぶん安くなる
export function cancelResearch(s: GameState, index: number) {
  const q = s.research ?? [];
  q.splice(index, 1);
  q.forEach((r, i) => {
    const ahead = q.slice(0, i).filter((o) => o.id === r.id).length;
    r.cost = researchCost(s, requireValue(nodeById(s, r.id)), ahead);
  });
}

// キューの項目を最優先にする。同じ研究は段の順に進むので、手前に並ぶ同じ研究もまとめて先頭に移す
export function canPromoteResearch(s: GameState, index: number): boolean {
  const q = s.research ?? [];
  return index < q.length && q.slice(0, index).some((r) => r.id !== q[index].id);
}

export function promoteResearch(s: GameState, index: number): boolean {
  if (!canPromoteResearch(s, index)) return false;
  const q = requireValue(s.research);
  const id = q[index].id;
  const moved = q.filter((r, i) => i <= index && r.id === id);
  s.research = [...moved, ...q.filter((r) => !moved.includes(r))];
  return true;
}

// 建設キュー（先頭から進む）
export function buildQueue(s: GameState): Building[] {
  return s.buildings
    .filter((b) => !b.built)
    .sort((a, b) => (b.buildPriority ?? 0) - (a.buildPriority ?? 0) || a.order - b.order);
}

export function promoteBuild(s: GameState, id: number): boolean {
  const q = buildQueue(s);
  const b = q.find((o) => o.id === id);
  if (!b || b === q[0]) return false;
  b.buildPriority = (q[0].buildPriority ?? 0) + 1;
  return true;
}

// 研究キューに反物質を流し込み、余りを返す
function advanceResearch(s: GameState, budget: number, events: GameEvent[]): number {
  const q = s.research ?? [];
  while (q.length && budget > 0) {
    const r = q[0];
    const use = Math.min(r.cost - r.progress, budget);
    r.progress += use;
    budget -= use;
    if (r.progress < r.cost - 1e-9) break;
    q.shift();
    const n = requireValue(nodeById(s, r.id));
    gainTech(s, n);
    // 何段も取れるものは、取った段も添える（研究パネルの Lv 表示と同じ条件）
    const lv = n.max === 1 ? '' : ` Lv${techLevel(s, n.id)}`;
    events.push({ kind: 'info', text: `研究完了：${n.name}${lv}`, t: s.time });
  }
  return budget;
}

// ---- 1ステップ ----
function wellLinked(g: Graph): boolean {
  const from = g.nodes.findIndex((n) => n.type === 'well');
  const seen = new Set([from]);
  const stack = [from];
  while (stack.length) {
    const v = requireValue(stack.pop());
    if (g.nodes[v].type === 'gate') return true;
    for (const e of g.edges)
      if (e.from === v && !seen.has(e.to)) {
        seen.add(e.to);
        stack.push(e.to);
      }
  }
  return false;
}

function evalCtx(s: GameState): EvalCtx {
  return { laws: lawMap(s), xfactor: xfactor(s), progress: mindex, readLimit: readLimit(s) };
}

export function derive(s: GameState): Derived {
  const topo = buildTopology(s);
  const ctx = evalCtx(s);
  const values = evalGraph(topo.graph, num(s.wellCount), ctx);
  const gate = values.gate;
  const matter = s.ebb ? ebbMatter(ebbGrow(s.ebb, s.ebb.peak, gate)) : max(s.matter, gate);
  const linked = wellLinked(topo.graph);
  const byId = new Map(s.buildings.map((b) => [b.id, b]));
  let genP = 0;
  let bottleP = 0;
  const accelAdd = new Map<number, number>();
  const genPower = new Map<number, number>();
  const docked = liveBottles(topo.docks);
  const labor = topo.labor;
  topo.graph.nodes.forEach((nd, i) => {
    const b = requireValue(byId.get(topo.nodeIds[i]));
    const l = labor.get(b.id);
    if (nd.type === 'generator' && b.built && !b.manualStop) {
      const u = genUtilization(s.gen, values.ins[i][0]);
      const p = Math.max(0, evalTerms(generatorTerms(s, u)) + laborPower(s, 'generator', l, u));
      genPower.set(b.id, p);
      genP += p;
    }
    // 瓶は物質が流れ込んでいるときだけ発電する
    if (
      nd.type === 'bottle' &&
      b.built &&
      !b.manualStop &&
      !docked.has(b.id) &&
      cmp(values.ins[i][0], ZERO) > 0
    ) {
      const bt = s.bottles.find((x) => x.id === b.bottleId);
      if (bt) {
        const p = Math.max(0, bt.power + laborPower(s, 'bottle', l, 1));
        genPower.set(b.id, p);
        bottleP += p;
      }
    }
    if (nd.type === 'accel' && nd.active) {
      const r = values.ins[i][0];
      const add = isPlain(r) ? Math.log10(1 + Math.max(0, r.h)) : 1e9;
      accelAdd.set(b.id, add * laborFactor('accel', l));
    }
  });
  // 具現化装置は、届いた物質を流し込んだ対消滅炉と同じだけ生む（物質は消費しない）
  const gateP = evalTerms(generatorTerms(s, genUtilization(s.gen, gate)));
  const base = evalTerms(baseSupplyTerms(s));
  const ms = s.milestones.length * BALANCE.milestoneSupply;
  const supply = base + ms + gateP + genP + bottleP;
  let demand = 0;
  let projected = 0;
  for (const b of s.buildings) {
    const u = upkeepOf(s, b, topo.docks);
    if (b.built && !b.manualStop && !b.autoStop) demand += u;
    if (!b.manualStop) projected += u;
    // 建設中のリアクターができると、ドックの瓶は発電しなくなる
    const k = topo.docks.get(b.id);
    if (k && !b.built) projected += genPower.get(k.bottle.id) ?? 0;
  }
  // 維持費のあるテクノロジーは設備より先に止まるので、不足には数えない
  const idle = stoppedUpkeep(s, topo.docks);
  const owed = demand + idle;
  for (const n of upkeepNodes(s)) {
    const u = techUpkeep(s, n);
    if (s.techOff?.includes(n.id)) continue;
    demand += u;
    projected += u;
  }
  const need = demand + idle;
  return {
    graph: topo.graph,
    nodeIds: topo.nodeIds,
    values,
    gate,
    matter,
    linked,
    supply,
    demand,
    need,
    surplus: Math.max(0, supply - need),
    breakdown: { base, gate: gateP, generators: genP, bottles: bottleP, milestones: ms },
    shortage: owed > supply + 1e-9 ? 1 - supply / owed : 0,
    warnProjected: projected > supply + 1e-9 && projected > need + 1e-9,
    projectedDemand: projected,
    speed: evalTerms(speedTerms(s, accelAdd)),
    badNets: topo.badNets,
    netOf: topo.netOf,
    connected: topo.connected,
    genPower,
    accelAdd,
    pipeEnds: topo.pipeEnds,
    routes: topo.routes,
    docks: topo.docks,
    closed: topo.closed,
    labor,
    workers: topo.workers,
    popDemand: popDemand(s),
    popTax: s.pop?.tax ?? 0,
  };
}

// 反物質が足りない間、世界の物質を燃やす。燃やす量が増える量を超えると物質は減り始める。
// 燃やすものがなくなったら true（まだ何も放出していなければ、燃やすものもない）
function burnMatter(s: GameState, d: Derived, dt: number, before: Big): boolean {
  const frac = (d.shortage * dt) / burnTime(s);
  if (frac > 0 && cmp(s.matter, ZERO) > 0) s.ebb = ebbBurn(s.ebb ?? startEbb(s.matter), frac);
  if (!s.ebb) return false;
  if (dt > 0) s.ebb.net = ebbDelta(s.ebb, before) / dt;
  if (s.ebb.y <= 0) {
    s.ebb = null;
    s.matter = d.matter = ZERO;
    s.status = 'collapsed';
    return true;
  }
  s.matter = ebbMatter(s.ebb);
  // 流れ込んだ量に追いついたら、もとどおり流量から数える
  if (ebbFull(s.ebb)) {
    s.matter = max(s.matter, s.ebb.peak);
    s.ebb = null;
  }
  d.matter = s.matter;
  return false;
}

export function step(s: GameState, dt: number, events: GameEvent[] = []): Derived {
  let d = derive(s);
  if (s.status !== 'play') return d;
  const before = s.matter;
  s.time += dt;
  s.genTime += dt;
  // 具現化装置まで配線が途切れている間は特異点も止まる（つなぎ直すと、切る前の続きから流れる）
  if (d.linked) s.wellCount += wellRate(s) * dt;
  // 時間で回る反復器
  if (BALANCE.countMode !== 'buy')
    d.graph.nodes.forEach((nd, i) => {
      if (isTurning(nd)) {
        const b = requireValue(s.buildings.find((x) => x.id === d.nodeIds[i]));
        b.count += iterRateOf(s, d, b.id) * dt;
      }
    });
  // 流量が世界にある量より小さくても、時間で伸びた分は物質に加わる。
  // 配線や停止の切り替えで跳ねた分を数えないよう、回路を固定したまま測る
  if (d.linked && cmp(d.gate, s.ebb?.peak ?? s.matter) < 0) {
    const counts = new Map(s.buildings.map((b) => [b.id, b.count]));
    const nodes = d.graph.nodes.map((nd, i) => ({
      ...nd,
      count: counts.get(d.nodeIds[i]) ?? nd.count,
    }));
    const grown = evalGraph({ ...d.graph, nodes }, num(s.wellCount), evalCtx(s)).gate;
    if (!s.ebb) s.matter = accrue(s.matter, d.gate, grown);
    // peak を超えた分は、あとで流量から数える
    else s.ebb = ebbGrow(s.ebb, d.gate, cmp(grown, s.ebb.peak) > 0 ? s.ebb.peak : grown);
  }
  // 反物質：不足なら新しいものから自動停止、余裕ができたら古いものから再開
  const cands = s.buildings
    .filter((b) => b.built && !b.manualStop && !DEFS[b.type].generates)
    .sort((a, b) => b.order - a.order);
  let demand = d.demand;
  // 足りなければ、施設より先に維持費のあるテクノロジーを止める
  const powered = upkeepNodes(s);
  for (const n of [...powered].reverse()) {
    if (demand <= d.supply + 1e-9) break;
    if (s.techOff?.includes(n.id)) continue;
    s.techOff = [...(s.techOff ?? []), n.id];
    // 止まったばかりのものが細かく行き来しても、通知はくり返さない
    if ((s.techPaid?.[n.id] ?? 0) > 5)
      events.push({ kind: 'warn', text: `反物質不足で停止：${n.name}`, t: s.time });
    if (s.techPaid) s.techPaid[n.id] = 0;
    demand -= techUpkeep(s, n);
  }
  if (demand > d.supply + 1e-9) {
    for (const b of cands) {
      if (demand <= d.supply + 1e-9) break;
      if (b.autoStop) continue;
      b.autoStop = true;
      demand -= upkeepOf(s, b, d.docks);
    }
    // 反物質を生む設備しか残っていないのに足りない場合も赤字
  } else {
    const stopped = cands.filter((b) => b.autoStop).sort((a, b) => a.order - b.order);
    for (const b of stopped) {
      const u = upkeepOf(s, b, d.docks);
      if (demand + u <= d.supply * 0.98) {
        b.autoStop = false;
        demand += u;
      } else break;
    }
  }
  for (const n of powered) {
    const u = techUpkeep(s, n);
    if (s.techOff?.includes(n.id)) {
      if (demand + u > d.supply * 0.98 || s.buildings.some((b) => b.autoStop)) continue;
      s.techOff = s.techOff.filter((id) => id !== n.id);
      demand += u;
    }
    s.techPaid ??= {};
    s.techPaid[n.id] = (s.techPaid[n.id] ?? 0) + dt;
  }
  // 回数を買う分を先に取り分け、建設で余った分もあとで回数に回す
  // 自動停止で浮いた分は余剰ではない。不足している間は建設も研究も進まない
  let budget = Math.max(0, d.supply - demand - stoppedUpkeep(s, d.docks)) * dt;
  // Pop の消費と食糧プール。足りなければ先に飢えるのは Pop で、設備は止まらない
  const ps = popStep(s, budget, dt, d.linked, liveBottles(d.docks));
  budget = ps.budget;
  if (ps.born)
    events.push({
      kind: 'info',
      text: `Pop が生まれた（${s.pop?.count} 人）${ps.born > 1 ? ` ×${ps.born}` : ''}`,
      t: s.time,
    });
  if (ps.starved)
    events.push({
      kind: 'warn',
      text: `反物質を受け取れなかった Pop ${ps.starved} 人が飢えて消えた`,
      t: s.time,
    });
  const buying = BALANCE.countMode !== 'time';
  let spend = buying ? budget * BALANCE.countShare : 0;
  budget -= spend;
  // 研究：割り当て分を先に使う。建設がなければ、余りも後で研究に回す
  let forResearch = s.research?.length ? budget * (s.researchShare ?? 0.5) : 0;
  budget -= forResearch;
  forResearch = advanceResearch(s, forResearch, events);
  budget += forResearch;
  // 建設：余剰反物質と返却分を、キューの順に流し込む
  for (const item of buildQueue(s)) {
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
      const name = item.bottleId != null ? `瓶 #${item.bottleId}` : DEFS[item.type].name;
      events.push({ kind: 'built', text: `完了：${name}`, t: s.time });
    }
    if (budget <= 0 && s.refundPool <= 0) break;
  }
  if (budget > 0) budget = advanceResearch(s, budget, events);
  if (buying) {
    // 回数を買う：瓶を使う設備（時間で回るリアクターと、カウント口をつないだもの）に等分する
    spend += budget;
    const users = d.graph.nodes
      .map((nd, i) => [nd, i] as const)
      .filter(
        ([nd]) => nd.active && nd.bottleId != null && (nd.rotWired || nd.type === 'iterator'),
      );
    for (const [nd, i] of users) {
      const b = requireValue(s.buildings.find((x) => x.id === d.nodeIds[i]));
      const share = spend / users.length;
      const k = 1.6 ** (s.gen - 1);
      if (nd.rotWired) b.charge = (b.charge ?? 0) + share / (BALANCE.rangePrice * k);
      else b.count += (share / (BALANCE.countPrice * k)) * d.speed;
    }
  }
  const closedBefore = d.closed;
  d = derive(s);
  // 建設が終わって瓶がドックにつながると、その瓶を通る流れが切れる
  const cut = s.buildings.find((b) =>
    absPorts(b).some(
      (p) => d.closed.get(`${b.id}:${p.pi}`) && !closedBefore.has(`${b.id}:${p.pi}`),
    ),
  );
  if (cut)
    events.push({
      kind: 'warn',
      text: `瓶 #${cut.bottleId} がドックにつながり、入出力の口が閉じた（流れが切れています）`,
      t: s.time,
    });
  // 物質は世界に残す
  s.matter = d.matter;
  if (s.ebb) s.ebb = ebbGrow(s.ebb, s.ebb.peak, d.gate);
  if (burnMatter(s, d, dt, before)) {
    events.push({
      kind: 'collapse',
      text: '世界が崩壊した',
      sub: '宇宙は始まりまで巻き戻った',
      t: s.time,
    });
    return d;
  }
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
  grantAuto(s);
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
export function makeBottle(s: GameState, sub: boolean): Bottle {
  const d = derive(s);
  const t = buildTopology(s);
  const graph = t.graph;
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
    if (!b.manualStop) upkeep += upkeepOf(s, b, d.docks);
  }
  // 詰めた時点の Pop の消費も維持費に含める（瓶の中の Pop は、詰めたあとは計算しない）
  upkeep += popDemand(s);
  const area =
    s.buildings.filter((b) => b.built).reduce((a, b) => a + b.size, 0) +
    Object.keys(s.pipes).length;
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
    size: area <= 12 ? 1 : 3,
    power,
    area,
    reached: d.matter,
    land: Object.keys(s.terrain.cells).map(parseHex),
    mini: s.buildings
      .filter((b) => b.built)
      .map((b) => ({ type: b.type, q: b.q, r: b.r, rot: b.rot, mirror: b.mirror, size: b.size })),
    pipes: Object.values(s.pipes).map((p) => ({
      q: p.q,
      r: p.r,
      kind: p.kind,
      ends: t.pipeEnds.get(hexKey(p)) ?? [],
    })),
    graph,
    snap: snapshotOf(s),
  };
}

export function snapshotOf(s: GameState): BottleSnap {
  const { bottles: _b, history: _h, log: _l, ...rest } = s;
  return structuredClone(rest);
}

// 瓶の中を覗くための、凍った状態。棚（入れ子の瓶の参照先）は外の世界のものを使う
export function peekState(s: GameState, bottle: Bottle): GameState | null {
  return bottle.snap ? peekSnap(s, bottle.snap) : null;
}

export function peekSnap(s: GameState, snap: BottleSnap): GameState {
  return { ...structuredClone(snap), bottles: s.bottles, history: [], log: [] };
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
    expireGenTech(s);
    s.research = [];
    grantAuto(s);
    if (asc >= treeOf(s).choiceFromAsc) s.pendingChoice = choices(s);
    events.push({
      kind: 'ascend',
      text: `第${s.gen}世代へ`,
      sub: `瓶 #${bottle.id} を手に入れた`,
      bottle: bottle.id,
      t: s.time,
    });
    const open = treeOf(s).nodes.filter(
      (n) =>
        n.via === 'research' &&
        n.requires.some((c) => c.kind === 'asc' && c.n === asc) &&
        available(s, n),
    );
    if (open.length)
      events.push({
        kind: 'info',
        text: `研究できるようになった：${open.map((n) => n.name).join('、')}`,
        t: s.time,
      });
  } else {
    events.push({
      kind: 'rebottle',
      bottle: bottle.id,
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
  s.ebb = null;
  // Pop・食糧プール・クレジットは持ち越さない
  s.pop = newPop();
  layoutMap(s);
  return bottle;
}

function choices(s: GameState): string[] | null {
  const r = rng(s.seed * 17 + s.gen * 101);
  const pool = treeOf(s)
    .nodes.filter((n) => n.via === 'choice' && available(s, n))
    .map((n) => n.id);
  const out: string[] = [];
  while (out.length < 3 && pool.length) out.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  return out.length ? out : null;
}

export function chooseBreakthrough(s: GameState, id: string) {
  if (!s.pendingChoice?.includes(id)) return;
  s.breakthroughs.push(id);
  const n = nodeById(s, id);
  if (n) applyUnlocks(s, n);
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
