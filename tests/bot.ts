// 検証用のボット：決まった配置で各世代を進め、グラハム数まで到達できるか確かめる。
import { fmt } from '../src/core/big';
import { type BType, DEFS } from '../src/core/defs';
import { describeLaw } from '../src/core/law';
import {
  ascend,
  chooseBreakthrough,
  currentTarget,
  type Derived,
  type GameEvent,
  type GameState,
  MAP,
  newGame,
  place,
  placePipe,
  remove,
  step,
} from '../src/core/sim';

const Y = 6;

export function fixLayout(s: GameState) {
  s.obstacles = [];
  const well = s.buildings.find((b) => b.type === 'well')!;
  const gate = s.buildings.find((b) => b.type === 'gate')!;
  well.x = 0;
  well.y = Y;
  well.rot = 0;
  gate.x = MAP - 1;
  gate.y = Y;
  gate.rot = 0;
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
        JSON.stringify(lastS?.buildings.map((b) => [b.type, b.x, b.y])) +
        Object.keys(lastS?.pipes ?? {}).join(' '),
    );
  return v;
}

function clearPipes(s: GameState, fromX: number) {
  for (let x = fromX; x < MAP - 1; x++) if (s.pipes[`${x},${Y}`]) remove(s, x, Y);
}

function fillPipes(s: GameState, fromX: number) {
  for (let x = fromX; x < MAP - 1; x++) placePipe(s, x, Y, 'm');
}

// 建て終わるまで待ち、つないだまま少し流す（特異点の累計とマイルストンを育てる）
function settle(s: GameState, maxT = hooks.buildLimit, flow = 5) {
  const r = runUntil(
    s,
    () => s.buildings.every((b) => b.built) && Object.values(s.pipes).every((p) => p.built),
    maxT,
  );
  const w = runUntil(s, () => false, flow);
  return { d: w.d, t: r.t + w.t };
}

// ブロックを1つずつ建てる。維持費が供給を超えそうなら、電力が育つまで待つ。
export function build(s: GameState, blocks: Block[], say: (...a: unknown[]) => void = () => {}) {
  let x = 1;
  let genCount = 0;
  let elapsed = 0;
  lastS = s;
  fillPipes(s, x);
  elapsed += settle(s).t;
  for (const bl of blocks) {
    const before = s.time;
    hooks.need?.(
      s,
      bl.t === 'gen'
        ? ['splitter', 'generator']
        : bl.t === 'diagblk'
          ? ['splitter', 'burner', bl.type]
          : [bl.type],
    );
    elapsed += s.time - before;
    if (s.status !== 'play') break; // 研究を待つ間にクリアした（または崩壊した）
    const w =
      (bl.t === 'gen' ? (genCount > 0 ? 2 : 1) : bl.t === 'diagblk' ? 3 : DEFS[bl.type].size) + 0;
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
    clearPipes(s, x);
    if (bl.t === 'gen') {
      if (s.buildings.some((b) => b.type === 'generator' && b.x === x - 2)) {
        placePipe(s, x, Y, 'm');
        x++;
      }
      const sp = must(place(s, 'splitter', x, Y, 0), 'splitter');
      sp.ratio = 0.9;
      placePipe(s, x, Y + 1, 'm');
      placePipe(s, x, Y + 2, 'm');
      must(place(s, 'generator', x - 1, Y + 3, 1), 'generator');
      genCount++;
      x++;
    } else if (bl.t === 'dev') {
      const b = must(place(s, bl.type, x, Y, 0, bl.bottle ?? null), bl.type);
      if (bl.bottle != null) b.bottleId = bl.bottle;
      x += b.size;
    } else if (bl.t === 'diagblk') {
      const sp = must(place(s, 'splitter', x, Y, 0), 'splitter');
      sp.ratio = bl.ratio ?? 0.5;
      must(place(s, 'burner', x, Y + 1, 1), 'burner');
      placePipe(s, x, Y + 2, 'r');
      placePipe(s, x + 1, Y + 2, 'r');
      const it = must(place(s, bl.type, x + 1, Y, 0), bl.type);
      it.bottleId = bl.bottle;
      x += 3;
    }
    void w;
    fillPipes(s, x);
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
        `t=${s.time.toFixed(0)} gate=${fmt(d.gate)} sup=${d.supply.toFixed(1)} dem=${d.demand.toFixed(1)} grace=${s.graceLeft.toFixed(0)} q=${s.buildings.filter((b) => !b.built).length}+${Object.values(s.pipes).filter((p) => !p.built).length} stop=${s.buildings.filter((b) => b.autoStop).length}`,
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

export function playthrough(seed = 1, verbose = true) {
  const s = newGame(seed);
  const say = (...a: unknown[]) => verbose && console.log(...a);
  let total = 0;
  for (let g = 1; g <= 7; g++) {
    if (s.pendingChoice)
      chooseBreakthrough(
        s,
        s.pendingChoice.includes('iterspeed') ? 'iterspeed' : s.pendingChoice[0],
      );
    fixLayout(s);
    const bt = build(s, STD_PLANS[g - 1], say);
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
