// 検証用のボット：決まった配置で各世代を進め、グラハム数まで到達できるか確かめる。
import { fmt } from '../src/core/big';
import { type BType, DEFS, pose } from '../src/core/defs';
import { type Hex, hexKey } from '../src/core/hex';
import { describeLaw } from '../src/core/law';
import {
  ascend,
  chooseBreakthrough,
  currentTarget,
  type Derived,
  type GameEvent,
  type GameState,
  newGame,
  place,
  placePath,
  remove,
  step,
} from '../src/core/sim';

// 地形に左右されないよう、まっすぐな検証用の地形に差し替える（主流は r=0 を東へ流れる）
const LEN = 16;
const at = (q: number, r = 0): Hex => ({ q, r });

export function fixLayout(s: GameState) {
  const gate = at(LEN - 1);
  s.terrain = { shape: 'continent', cells: {}, gate };
  for (let r = -2; r <= 4; r++)
    for (let q = 0; q < LEN; q++) s.terrain.cells[hexKey({ q, r })] = { terrain: 'plain' };
  for (const b of s.buildings) {
    Object.assign(b, b.type === 'gate' ? gate : at(0));
    b.rot = 0;
    b.mirror = false;
  }
}

// ツリーの評価（evaluate.ts）から差し込む。既定では何もしない
export const hooks: {
  tick?: (s: GameState, d: Derived, dt: number) => void;
  need?: (s: GameState, types: BType[]) => void; // 建てる前に解放を待つ
  upkeep?: (s: GameState, bl: Block) => number; // 置いたときに増える維持費
  strict?: boolean; // 電力が足りないまま建てずに失敗とする
  fastAfter?: number; // 待ちがこれを超えたら刻みを粗くする
  deadline?: number; // 世代の時間がこれを超えたら打ち切る
  buildLimit: number;
  powerLimit: number;
} = { buildLimit: 600, powerLimit: 300 };

export const GEN_RATIO = 0.9; // 対消滅炉へ分けずに主流に残す割合

export type Block =
  | { t: 'gen' }
  | { t: 'dev'; type: BType; bottle?: number }
  | { t: 'diagblk'; type: 'iterator' | 'diag'; bottle: number; ratio?: number };

let lastS: GameState | null = null;
function must<T>(v: T | null, what: string): T {
  if (!v)
    throw new Error(
      'place failed: ' +
        what +
        ' ' +
        JSON.stringify(lastS?.buildings.map((b) => [b.type, b.q, b.r])) +
        Object.keys(lastS?.pipes ?? {}).join(' '),
    );
  return v;
}

function clearPipes(s: GameState, fromX: number) {
  for (let x = fromX; x < LEN - 1; x++) if (s.pipes[hexKey(at(x))]) remove(s, at(x));
}

// 手前の設備から具現化装置までをつなぐ
function fillPipes(s: GameState, fromX: number) {
  const path: Hex[] = [];
  for (let x = fromX - 1; x < LEN; x++) path.push(at(x));
  placePath(s, path, 'm');
}

// x に置くリアクターのドック（上側）に瓶を置く
function plug(s: GameState, x: number, bottle: number | undefined) {
  must(place(s, 'bottle', at(x + 1, -1), pose(4), bottle ?? null), 'docked bottle');
}

// 建て終わるまで待ち、つないだまま少し流す（特異点の累計とマイルストンを育てる）
function settle(s: GameState, maxT = hooks.buildLimit, flow = 5) {
  const r = runUntil(s, () => s.buildings.every((b) => b.built), maxT);
  const w = runUntil(s, () => false, flow);
  return { d: w.d, t: r.t + w.t };
}

// 設備を実際に置く役。build はいつ置くかだけを決める
export interface Placer {
  start(s: GameState): void;
  block(s: GameState, bl: Block): void;
}

// 検証用の地形で、東へまっすぐ並べる
function stripPlacer(): Placer {
  let x = 1;
  return {
    start: (s) => fillPipes(s, x),
    block(s, bl) {
      clearPipes(s, x);
      if (bl.t === 'gen') {
        // 対消滅炉どうしが重ならないように1マス空ける
        if (s.buildings.some((b) => b.type === 'generator' && b.q === x - 1)) {
          placePath(s, [at(x - 1), at(x)], 'm');
          x++;
        }
        const sp = must(place(s, 'splitter', at(x), pose()), 'splitter');
        sp.ratio = GEN_RATIO;
        must(place(s, 'generator', at(x, 1), pose(1)), 'generator');
        x++;
      } else if (bl.t === 'dev') {
        if (bl.type === 'iterator') plug(s, x, bl.bottle);
        const b = must(place(s, bl.type, at(x), pose(), bl.bottle ?? null), bl.type);
        x += b.size === 1 ? 1 : 2;
      } else if (bl.t === 'diagblk') {
        const sp = must(place(s, 'splitter', at(x), pose()), 'splitter');
        sp.ratio = bl.ratio ?? 0.5;
        must(place(s, 'burner', at(x, 1), pose(1)), 'burner');
        placePath(s, [at(x, 2)], 'r');
        plug(s, x + 1, bl.bottle);
        must(place(s, bl.type, at(x + 1), pose()), bl.type);
        x += 3;
      }
      fillPipes(s, x);
    },
  };
}

// ブロックを1つずつ建てる。維持費が供給を超えそうなら、電力が育つまで待つ。
export function build(
  s: GameState,
  blocks: Block[],
  say: (...a: unknown[]) => void = () => {},
  placer: Placer = stripPlacer(),
) {
  let elapsed = 0;
  lastS = s;
  placer.start(s);
  elapsed += settle(s).t;
  for (const bl of blocks) {
    const before = s.time;
    hooks.need?.(
      s,
      bl.t === 'gen'
        ? ['splitter', 'generator']
        : bl.t === 'diagblk'
          ? ['bottle', 'splitter', 'burner', bl.type]
          : bl.type === 'iterator'
            ? ['bottle', 'iterator']
            : [bl.type],
    );
    elapsed += s.time - before;
    if (s.status !== 'play') break; // 研究を待つ間にクリアした（または崩壊した）
    // 電力の見込み
    const add =
      hooks.upkeep?.(s, bl) ??
      (bl.t === 'gen'
        ? 1.5
        : bl.t === 'diagblk'
          ? 2.5 + DEFS[bl.type].upkeep + (s.bottles.find((b) => b.id === bl.bottle)?.upkeep ?? 0)
          : DEFS[bl.type].upkeep +
            (bl.type === 'iterator' || bl.type === 'diag'
              ? (s.bottles.find((b) => b.id === bl.bottle)?.upkeep ?? 0)
              : 0));
    const r = runUntil(s, (d) => d.supply - d.demand > add + 0.5, hooks.powerLimit);
    if (hooks.strict && r.d.supply - r.d.demand <= add + 0.5) throw new Error('power');
    elapsed += r.t;
    if (r.d.supply - r.d.demand <= add + 0.5)
      say(
        `   (power tight: supply ${r.d.supply.toFixed(1)} demand ${r.d.demand.toFixed(1)} need ${add})`,
      );
    placer.block(s, bl);
    elapsed += settle(s).t;
  }
  return elapsed;
}

export function runUntil(
  s: GameState,
  cond: (d: Derived) => boolean,
  maxT: number,
  dt = 0.25,
  log?: (e: GameEvent) => void,
) {
  let d = step(s, 0);
  let t = 0;
  while (t < maxT && !cond(d) && s.status === 'play') {
    if (hooks.deadline && s.genTime > hooks.deadline) throw new Error('slow');
    const ev: GameEvent[] = [];
    const h = hooks.fastAfter && t >= hooks.fastAfter ? Math.max(dt, 5) : dt;
    d = step(s, h, ev);
    hooks.tick?.(s, d, h);
    for (const e of ev) log?.(e);
    if (process.env.BOTDBG && Math.floor(s.time * 4) % 20 === 0)
      console.log(
        `t=${s.time.toFixed(0)} gate=${fmt(d.gate)} sup=${d.supply.toFixed(1)} dem=${d.demand.toFixed(1)} grace=${s.graceLeft.toFixed(0)} q=${s.buildings.filter((b) => !b.built).length} stop=${s.buildings.filter((b) => b.autoStop).length}`,
      );
    t += h;
  }
  return { d, t };
}

// 世代ごとの配置
export const STD_PLANS: Block[][] = [
  [
    { t: 'dev', type: 'bigx' },
    { t: 'dev', type: 'bigx' },
    { t: 'gen' },
    { t: 'dev', type: 'bigx' },
    { t: 'dev', type: 'smallx' },
    { t: 'gen' },
    { t: 'dev', type: 'bigx' },
    { t: 'dev', type: 'smallx' },
  ],
  [
    { t: 'dev', type: 'iterator', bottle: 1 },
    { t: 'gen' },
    { t: 'dev', type: 'iterator', bottle: 1 },
    { t: 'gen' },
  ],
  [
    { t: 'dev', type: 'iterator', bottle: 2 },
    { t: 'gen' },
    { t: 'diagblk', type: 'iterator', bottle: 2 },
    { t: 'gen' },
    { t: 'dev', type: 'iterator', bottle: 2 },
  ],
  [
    { t: 'dev', type: 'bottle', bottle: 3 },
    { t: 'gen' },
    { t: 'diagblk', type: 'iterator', bottle: 3 },
    { t: 'gen' },
    { t: 'diagblk', type: 'iterator', bottle: 3 },
  ],
  [
    { t: 'diagblk', type: 'iterator', bottle: 4 },
    { t: 'gen' },
    { t: 'dev', type: 'iterator', bottle: 4 },
    { t: 'gen' },
  ],
  [
    { t: 'dev', type: 'iterator', bottle: 5 },
    { t: 'gen' },
    { t: 'diagblk', type: 'diag', bottle: 5 },
    { t: 'gen' },
  ],
  [{ t: 'dev', type: 'iterator', bottle: 6 }, { t: 'gen' }],
];
export const EXTRA_WAIT = [20, 60, 60, 60, 60, 30, 0];

// 世代ごとの置き方。既定では検証用の地形に差し替えて、まっすぐ並べる
export type Layouter = (s: GameState, blocks: Block[]) => Placer;
export const strip: Layouter = (s) => {
  fixLayout(s);
  return stripPlacer();
};

export function playthrough(seed = 1, verbose = true, layout: Layouter = strip) {
  const s = newGame(seed);
  const say = (...a: unknown[]) => verbose && console.log(...a);
  let total = 0;
  for (let g = 1; g <= 7; g++) {
    if (s.pendingChoice)
      chooseBreakthrough(
        s,
        s.pendingChoice.includes('iterspeed') ? 'iterspeed' : s.pendingChoice[0],
      );
    const plan = STD_PLANS[g - 1];
    const bt = build(s, plan, say, layout(s, plan));
    total += bt;
    say(`  built in ${bt.toFixed(0)}s`);
    const tgt = currentTarget(s);
    const r = runUntil(
      s,
      () => s.targetReached || s.status !== 'play',
      3600,
      0.25,
      (e) => say(`   [${e.kind}] ${e.text}`),
    );
    total += r.t;
    say(
      `G${g}: target ${tgt.name} reached=${s.targetReached} in ${r.t.toFixed(0)}s  gate=${fmt(r.d.gate)} supply=${r.d.supply.toFixed(1)} demand=${r.d.demand.toFixed(1)} status=${s.status}`,
    );
    if (s.status !== 'play') break;
    if (g === 7) break;
    const w = runUntil(s, () => false, EXTRA_WAIT[g - 1]);
    total += w.t;
    const b = ascend(s);
    say(
      `   bottle #${b.id}: ${describeLaw(b.law)} size=${b.size} upkeep=${b.upkeep.toFixed(1)} build=${b.build.toFixed(0)} power=${b.power.toFixed(1)} gate=${fmt(w.d.gate)}`,
    );
  }
  say(`total ${(total / 60).toFixed(1)} min, status=${s.status}, max=${fmt(s.maxValue)}`);
  return s;
}
