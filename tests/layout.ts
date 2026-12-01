// 実際の地形に回路を置くボット。置く位置・回転・反転・配管の経路をビームサーチで探す。
import { type BType, DEFS, orientPort, type PipeKind, type Pose, pose } from '../src/core/defs';
import { portsOf } from '../src/core/graph';
import { HEX_DIRS, type Hex, hexAdd, hexKey, neighbor, turn } from '../src/core/hex';
import { hashSeed, rng } from '../src/core/rng';
import {
  type AbsPort,
  absPorts,
  buildTopology,
  cellsOf,
  type GameState,
  gateRot,
  type MiniItem,
  moveBuilding,
  place,
  placePath,
  portFront,
  remove,
} from '../src/core/sim';
import { rimOf } from '../src/core/terrain';
import { type Block, GEN_RATIO, type Placer } from './bot';

export interface LayoutOpt {
  mirror: boolean; // 反転を使うか
  seed?: number;
  gate?: Hex; // 具現化装置を移す先
  beam?: number;
  samples?: number; // 状態ごとに試す置き方の数（反転の有無によらず同じ）
  hand?: -1 | 0 | 1; // 主流をどちら回りに 180° 以上巻かせるか（1 は時計回り）
}

interface Item extends MiniItem {
  bottleId: number | null;
  ratio?: number;
}
interface Path {
  cells: Hex[]; // 出口のマスから入口のマスまで（両端は設備）
  kind: PipeKind;
}
interface Step {
  items: Item[];
  paths: Path[];
}
interface State {
  used: Set<string>;
  items: Item[];
  steps: Step[];
  direct: Set<string>; // 直結してよい口の組
  tip: AbsPort<Item>; // 主流の先端
  flow: Hex[]; // 主流が通るマス
  exit: Hex[]; // 先端から具現化装置まで
  score: number;
}

export interface Layout {
  gate: Hex;
  steps: Step[];
  starts: Hex[][]; // steps を i 個置いた時点での、先端から具現化装置までの経路
  area: number; // 設備とパイプのマス数
  turns: number; // 主流の曲がりの合計（60°単位、時計回りが正）
  mirrored: number;
  flippable: number;
}

const REACH = 7; // 次の設備までのパイプの長さの上限
const ROOM = 30; // 先端のまわり（5マス以内）に残しておきたい空き
const BROOD = 3; // 1つの状態から残す子の数

const key = (p: { at: Hex; dir: number }) => `${hexKey(p.at)}:${p.dir}`;

interface Reach {
  h: Hex;
  from: Reach | null;
  n: number;
}

// from から空きマスを max マスまでたどる
function flood(free: (h: Hex) => boolean, from: Hex, max: number, goal?: string) {
  const out = new Map<string, Reach>();
  if (!free(from)) return out;
  out.set(hexKey(from), { h: from, from: null, n: 1 });
  for (const [k, r] of out) {
    if (k === goal) break;
    if (r.n >= max) continue;
    for (const d of HEX_DIRS) {
      const h = hexAdd(r.h, d);
      const nk = hexKey(h);
      if (!out.has(nk) && free(h)) out.set(nk, { h, from: r, n: r.n + 1 });
    }
  }
  return out;
}

function pathTo(r: Reach | null | undefined): Hex[] {
  const out: Hex[] = [];
  for (let c = r; c; c = c.from) out.push(c.h);
  return out.reverse();
}

export function netTurn(cells: Hex[]): number {
  const dirs: number[] = [];
  for (let i = 1; i < cells.length; i++) {
    const k = hexKey({ q: cells[i].q - cells[i - 1].q, r: cells[i].r - cells[i - 1].r });
    dirs.push(HEX_DIRS.findIndex((h) => hexKey(h) === k));
  }
  let sum = 0;
  for (let i = 1; i < dirs.length; i++) {
    const t = turn(dirs[i] - dirs[i - 1], 0);
    sum += t > 3 ? t - 6 : t;
  }
  return sum;
}

// 見つからなければ null
export function searchLayout(s: GameState, blocks: Block[], opt: LayoutOpt): Layout | null {
  const { mirror, seed = 1, beam = 12, samples = 24, hand = 0 } = opt;
  const rand = rng(hashSeed('layout', seed, s.seed, s.gen, hand));
  const land = new Set(Object.keys(s.terrain.cells));
  const fixed: Item[] = s.buildings.map((b) =>
    b.type === 'gate' && opt.gate ? { ...b, ...opt.gate, rot: gateRot(s, opt.gate) } : { ...b },
  );
  const well = fixed.find((b) => b.type === 'well') as Item;
  const gate = absPorts(fixed.find((b) => b.type === 'gate') as Item)[0];
  const sizeOf = (t: BType, id: number | null) =>
    t === 'bottle' ? (s.bottles.find((b) => b.id === id)?.size ?? 1) : DEFS[t].size;
  const free = (used: Set<string>) => (h: Hex) => land.has(hexKey(h)) && !used.has(hexKey(h));
  const mirrors = mirror ? [false, true] : [false];

  // 口どうしが意図せず直結していないか
  const clean = (items: Item[], direct: Set<string>) => {
    const ins = new Map<string, AbsPort<Item>>();
    for (const b of items)
      for (const p of absPorts(b)) if (p.io === 'in') ins.set(`${key(p)}:${p.kind}`, p);
    for (const b of items)
      for (const p of absPorts(b)) {
        if (p.io !== 'out') continue;
        const q = ins.get(`${hexKey(portFront(p))}:${turn(p.dir, 3)}:${p.kind}`);
        if (q && !direct.has(`${key(p)}>${key(q)}`)) return false;
      }
    return true;
  };

  // 置いている途中の一手。置けなければ投げる
  class Draft {
    used: Set<string>;
    items: Item[];
    direct: Set<string>;
    step: Step = { items: [], paths: [] };
    flow: Hex[];
    constructor(st: State) {
      this.used = new Set(st.used);
      this.items = [...st.items];
      this.direct = new Set(st.direct);
      this.flow = [...st.flow];
    }
    add(it: Item) {
      for (const h of cellsOf(it)) this.used.add(hexKey(h));
      this.items.push(it);
      this.step.items.push(it);
    }
    lay(a: AbsPort<Item>, b: AbsPort<Item>, mid: Hex[]) {
      if (!mid.length) this.direct.add(`${key(a)}>${key(b)}`);
      for (const h of mid) this.used.add(hexKey(h));
      this.step.paths.push({ cells: [a.at, ...mid, b.at], kind: a.kind as PipeKind });
    }
    // 出口 a に、入口 pi をつないで設備を置く
    attach(a: AbsPort<Item>, type: BType, bottleId: number | null = null): Item {
      const size = sizeOf(type, bottleId);
      const def = portsOf(type, size)[0];
      const ok = free(this.used);
      const front = portFront(a);
      const cand: { it: Item; mid: Hex[]; cost: number }[] = [];
      const heat = 0.5 + 4 * rand() ** 2;
      const consider = (at: Hex, dir: number, mid: Hex[]) => {
        for (const m of mirrors) {
          const p: Pose = { mirror: m, rot: turn(dir - (m ? -def.dir : def.dir), 0) };
          const o = orientPort(def, p);
          const it: Item = {
            type,
            size,
            bottleId,
            ...p,
            q: at.q - o.q,
            r: at.r - o.r,
          };
          const onPath = new Set(mid.map(hexKey));
          if (cellsOf(it).every((h) => ok(h) && !onPath.has(hexKey(h))))
            cand.push({ it, mid, cost: mid.length - heat * Math.log(1 - rand()) });
        }
      };
      consider(front, turn(a.dir, 3), []);
      for (const r of flood(ok, front, REACH).values()) {
        const mid = pathTo(r);
        const end = mid[mid.length - 1];
        for (let d = 0; d < 6; d++) consider(neighbor(end, d), turn(d, 3), mid);
      }
      if (!cand.length) throw new Error('no room');
      const best = cand.reduce((x, y) => (y.cost < x.cost ? y : x));
      this.add(best.it);
      this.lay(a, absPorts(best.it)[0], best.mid);
      return best.it;
    }
    route(a: AbsPort<Item>, b: AbsPort<Item>) {
      if (hexKey(portFront(a)) === hexKey(b.at) && a.dir === turn(b.dir, 3))
        return this.lay(a, b, []);
      const goal = hexKey(portFront(b));
      const end = flood(free(this.used), portFront(a), 12, goal).get(goal);
      if (!end) throw new Error('no route');
      this.lay(a, b, pathTo(end));
    }
    // ドックに瓶を挿す
    plug(reactor: Item, bottleId: number) {
      const dock = absPorts(reactor).find((p) => p.kind === 'b') as AbsPort<Item>;
      const front = portFront(dock);
      const size = sizeOf('bottle', bottleId);
      const cand: Item[] = [];
      for (const m of size > 1 ? mirrors : [false])
        for (let rot = 0; rot < 6; rot++) {
          const p = { rot, mirror: m };
          for (const c of cellsOf({ q: 0, r: 0, size, ...p }))
            cand.push({
              type: 'bottle',
              size,
              bottleId,
              ...p,
              q: front.q - c.q,
              r: front.r - c.r,
            });
        }
      const ok = cand.filter(
        (it) => cellsOf(it).every(free(this.used)) && clean([...this.items, it], this.direct),
      );
      if (!ok.length) throw new Error('no dock');
      this.add(ok[Math.floor(rand() * ok.length)]);
    }
    through(it: Item, inPort: AbsPort<Item>, out: AbsPort<Item>) {
      const last = this.step.paths.find(
        (p) => hexKey(p.cells[p.cells.length - 1]) === hexKey(inPort.at) && p.kind === 'm',
      );
      this.flow.push(...(last?.cells.slice(1) ?? []));
      if (it.size > 1 && hexKey(out.at) !== hexKey(inPort.at)) this.flow.push(out.at);
    }
  }

  const finish = (d: Draft, tip: AbsPort<Item>, prev: State): State | null => {
    if (!clean(d.items, d.direct)) return null;
    const goal = hexKey(portFront(gate));
    const direct = hexKey(portFront(tip)) === hexKey(gate.at) && tip.dir === turn(gate.dir, 3);
    const open = free(d.used);
    const end = flood(open, portFront(tip), Infinity, goal).get(goal);
    if (!direct && !end) return null;
    const exit = direct ? [] : pathTo(end);
    const left = blocks.length - prev.steps.length - 1;
    const room = left > 0 ? flood(open, portFront(tip), 5).size : ROOM;
    const t = netTurn([...d.flow, ...exit, gate.at]);
    const lack = hand ? Math.max(0, 3 - hand * t) : 0;
    return {
      used: d.used,
      items: d.items,
      direct: d.direct,
      tip,
      flow: d.flow,
      exit,
      steps: [...prev.steps, d.step],
      score: d.used.size + exit.length + 4 * lack + Math.max(0, ROOM - room) + rand(),
    };
  };

  const expand = (st: State, bl: Block): State | null => {
    const d = new Draft(st);
    try {
      if (bl.t === 'dev') {
        const id = bl.bottle ?? null;
        const it = d.attach(st.tip, bl.type, bl.type === 'bottle' ? id : null);
        const ps = absPorts(it);
        const out = ps.find((p) => p.io === 'out') as AbsPort<Item>;
        d.through(it, ps[0], out);
        if (bl.type === 'iterator' && id != null) d.plug(it, id);
        return finish(d, out, st);
      }
      // 分配器。どちらの出口を主流にするかも選ぶ
      const sp = d.attach(st.tip, 'splitter');
      const ps = absPorts(sp);
      const swap = rand() < 0.5;
      const [main, side] = swap ? [ps[2], ps[1]] : [ps[1], ps[2]];
      const keep = bl.t === 'gen' ? GEN_RATIO : (bl.ratio ?? 0.5);
      sp.ratio = swap ? 1 - keep : keep;
      d.through(sp, ps[0], main);
      if (bl.t === 'gen') {
        d.attach(side, 'generator');
        return finish(d, main, st);
      }
      const burner = d.attach(side, 'burner');
      const it = d.attach(main, bl.type);
      const ip = absPorts(it);
      d.route(absPorts(burner)[1], ip[2]);
      d.through(it, ip[0], ip[1]);
      d.plug(it, bl.bottle);
      return finish(d, ip[1], st);
    } catch {
      return null;
    }
  };

  const used = new Set(fixed.map((b) => hexKey(b)));
  let states: State[] = [];
  for (const tip of absPorts(well)) {
    const none: State = {
      used,
      items: fixed,
      steps: [],
      direct: new Set(),
      tip,
      flow: [well],
      exit: [],
      score: 0,
    };
    const st = finish(new Draft(none), tip, none);
    if (st) states.push({ ...st, steps: [] });
  }
  const starts = new Map<State, Hex[][]>(states.map((st) => [st, [st.exit]]));
  for (const bl of blocks) {
    const next: State[] = [];
    for (const st of states) {
      const brood: State[] = [];
      for (let i = 0; i < samples; i++) {
        const n = expand(st, bl);
        if (n) brood.push(n);
      }
      brood.sort((a, b) => a.score - b.score);
      for (const n of brood.slice(0, BROOD)) {
        starts.set(n, [...(starts.get(st) as Hex[][]), n.exit]);
        next.push(n);
      }
    }
    states = next.sort((a, b) => a.score - b.score).slice(0, beam);
  }
  const best = states.find((st) => !hand || hand * turnsOf(st) >= 3);
  if (!best) return null;
  const placed = best.steps.flatMap((x) => x.items);
  return {
    gate: { q: gate.at.q, r: gate.at.r },
    steps: best.steps,
    starts: starts.get(best) as Hex[][],
    area: best.used.size + best.exit.length,
    turns: turnsOf(best),
    mirrored: placed.filter((b) => b.mirror).length,
    flippable: placed.filter((b) => b.size > 1 || b.type === 'splitter').length,
  };

  function turnsOf(st: State) {
    return netTurn([...st.flow, ...st.exit, gate.at]);
  }
}

// 見つけた配置を、ブロックごとに実際に置く
export function layoutPlacer(l: Layout): Placer {
  let i = 0;
  let exit: Hex[] = [];
  let tip: Hex = { q: 0, r: 0 };
  const close = (s: GameState) => {
    const gate = s.buildings.find((b) => b.type === 'gate') as Hex;
    exit = l.starts[i];
    placePath(s, [tip, ...exit, gate], 'm');
    const t = buildTopology(s);
    // 意図した配線だけがつながっているか
    const want = 1 + l.steps.slice(0, i).reduce((n, st) => n + st.paths.length, 0);
    if (t.graph.edges.length !== want || t.badNets.size)
      throw new Error(`wiring: ${t.graph.edges.length} edges, want ${want}`);
  };
  return {
    start(s) {
      const gate = s.buildings.find((b) => b.type === 'gate');
      if (gate && hexKey(gate) !== hexKey(l.gate)) moveBuilding(s, gate, l.gate);
      close(s);
    },
    block(s) {
      for (const h of exit) remove(s, h);
      const st = l.steps[i++];
      for (const it of st.items) {
        const b = place(s, it.type, it, pose(it.rot, it.mirror), it.bottleId);
        if (!b) throw new Error(`place: ${it.type} ${hexKey(it)}`);
        if (it.ratio != null) b.ratio = it.ratio;
      }
      for (const p of st.paths) placePath(s, p.cells, p.kind);
      tip = tipOf(st, tip);
      close(s);
    },
  };
}

// 一手で主流の先端になった出口のマス
function tipOf(st: Step, prev: Hex): Hex {
  const head = st.items.find(
    (b) => b.type !== 'splitter' && b.type !== 'generator' && b.type !== 'burner',
  );
  if (!head) return st.items[0] ?? prev;
  const p = absPorts(head).find((x) => x.io === 'out') as AbsPort<Item>;
  return p.at;
}

// n 回目に試す具現化装置の位置。0 回目は初期位置のまま
export function gateAt(s: GameState, n: number): Hex | undefined {
  if (!n) return undefined;
  const rim = rimOf(s.terrain).filter((h) => h.q || h.r);
  return rim[Math.floor(rng(hashSeed('gate', s.seed, s.gen, n))() * rim.length)];
}
