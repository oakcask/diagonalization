// パイプの解決。パイプは「どの隣とつながるか」を自分で持ち、並んでいるだけではつながらない。
// 1マスのパイプのつなぎ口は2つまで。余っている口は、向かい合う設備のポートに自動でつながる。
import { type BuildingLike, footprint, type PipeKind, type PortKind, rotatePort } from './defs';
import { portsOf } from './graph';
import { type Hex, type HexDir, hexAdd, hexKey, neighbor, turn } from './hex';

export interface Pipe extends Hex {
  kind: PipeKind;
  ends: HexDir[]; // つなぐと決めた向き（2つまで）
  built: boolean;
  progress: number;
  cost: number;
  order: number;
}

export interface AbsPort<B extends BuildingLike = BuildingLike> {
  b: B;
  pi: number;
  at: Hex;
  dir: HexDir;
  io: 'in' | 'out';
  kind: PortKind;
}

export function absPorts<B extends BuildingLike>(b: B): AbsPort<B>[] {
  return portsOf(b.type, b.size).map((p, pi) => {
    const r = rotatePort(p, b.rot);
    return { b, pi, at: hexAdd(b, r), dir: r.dir, io: p.io, kind: p.kind };
  });
}

// ポートの向かいのマス
export const portFront = (p: Pick<AbsPort, 'at' | 'dir'>): Hex => neighbor(p.at, p.dir);

export function cellsOf(b: Pick<BuildingLike, 'q' | 'r' | 'size' | 'rot'>): Hex[] {
  return footprint(b.size, b.rot).map((h) => hexAdd(b, h));
}

// 一続きのパイプ
export interface Net<B extends BuildingLike> {
  cells: Hex[]; // 端から順に並ぶ
  ports: AbsPort<B>[];
  built: boolean; // 全部できているか
  bad: boolean; // 出口どうし・入口どうしをつないでいる
}

export interface Wiring<B extends BuildingLike> {
  nets: Net<B>[];
  netOf: Map<string, number>;
  ends: Map<string, HexDir[]>; // 実際につながっている向き（自動でつないだものを含む）
}

type Pipes = Record<string, Pipe>;

// 向かいのマスと向きから引くポートの表
function portTable<B extends BuildingLike>(buildings: B[]): Map<string, AbsPort<B>> {
  const m = new Map<string, AbsPort<B>>();
  for (const b of buildings)
    for (const p of absPorts(b)) m.set(`${hexKey(portFront(p))}:${turn(p.dir, 3)}:${p.kind}`, p);
  return m;
}

function pipeAcross(pipes: Pipes, p: Pipe, d: HexDir): Pipe | null {
  const n = pipes[hexKey(neighbor(p, d))];
  return n && n.kind === p.kind && n.ends.includes(turn(d, 3)) ? n : null;
}

export function resolveWiring<B extends BuildingLike>(pipes: Pipes, buildings: B[]): Wiring<B> {
  const table = portTable(buildings);
  const portAt = (p: Pipe, d: HexDir) => table.get(`${hexKey(p)}:${d}:${p.kind}`);
  const ends = new Map<string, HexDir[]>();
  for (const k in pipes) {
    const p = pipes[k];
    ends.set(
      k,
      p.ends.filter((d) => pipeAcross(pipes, p, d) || portAt(p, d)),
    );
  }
  const nets: Net<B>[] = [];
  const netOf = new Map<string, number>();
  const linksOf = (p: Pipe) =>
    p.ends.flatMap((d) => {
      const n = pipeAcross(pipes, p, d);
      return n ? [n] : [];
    });
  for (const k in pipes) {
    if (netOf.has(k)) continue;
    // 端まで戻ってから順にたどる（輪なら1周して止まる）
    let start = pipes[k];
    let from: Pipe | null = null;
    for (;;) {
      const back: Pipe | undefined = linksOf(start).find((n) => n !== from);
      if (!back || back === pipes[k]) break;
      from = start;
      start = back;
    }
    const cells: Pipe[] = [];
    for (let c: Pipe | undefined = start; c; ) {
      cells.push(c);
      netOf.set(hexKey(c), nets.length);
      c = linksOf(c).find((n) => !netOf.has(hexKey(n)));
    }
    const ports: AbsPort<B>[] = [];
    const open: { p: Pipe; d: HexDir; port: AbsPort<B>; bend: number }[] = [];
    for (const c of cells) {
      const own = ends.get(hexKey(c)) ?? [];
      for (const d of own) {
        const port = portAt(c, d);
        if (port && !pipeAcross(pipes, c, d)) ports.push(port);
      }
      if (own.length >= 2) continue;
      for (let i = 0; i < 6; i++) {
        const d = i as HexDir;
        const port = portAt(c, d);
        if (!port || own.includes(d)) continue;
        open.push({ p: c, d, port, bend: own.length ? bend(own[0], d) : 0 });
      }
    }
    const room = (c: Pipe) => 2 - (ends.get(hexKey(c))?.length ?? 0);
    const attach = (o: (typeof open)[number]) => {
      ends.get(hexKey(o.p))?.push(o.d);
      ports.push(o.port);
    };
    open.sort((a, b) => a.bend - b.bend);
    if (ports.length === 1) {
      const o = open.find((x) => x.port.io !== ports[0].io && x.port.b !== ports[0].b);
      if (o) attach(o);
    } else if (ports.length === 0) {
      // 出口と入口の組のうち、いちばん曲がりの少ないもの
      let best: [(typeof open)[number], (typeof open)[number]] | null = null;
      let score = Infinity;
      for (const a of open)
        for (const b of open) {
          if (a.port.io !== 'out' || b.port.io !== 'in' || a.port.b === b.port.b) continue;
          if (a.p === b.p && room(a.p) < 2) continue;
          const v = a.p === b.p ? bend(a.d, b.d) : a.bend + b.bend;
          if (v < score) {
            best = [a, b];
            score = v;
          }
        }
      if (best) best.forEach(attach);
      else if (open.length) attach(open[0]);
    }
    const outs = ports.filter((p) => p.io === 'out').length;
    nets.push({
      cells: cells.map(({ q, r }) => ({ q, r })),
      ports,
      built: cells.every((c) => c.built),
      bad: outs > 1 || ports.length - outs > 1,
    });
  }
  return { nets, netOf, ends };
}

// まっすぐなら 0、折り返すほど大きい
function bend(a: HexDir, b: HexDir): number {
  const t = turn(b, -a);
  return 3 - Math.min(t, 6 - t);
}

// 隣り合う2マスをつなぐ。どちらかの口が埋まっていればつながない
export function linkPipes(pipes: Pipes, buildings: BuildingLike[], a: Hex, dir: HexDir): boolean {
  const b = neighbor(a, dir);
  const pa = pipes[hexKey(a)];
  const pb = pipes[hexKey(b)];
  const table = portTable(buildings);
  const room = (p: Pipe, d: HexDir) => {
    p.ends = p.ends.filter(
      (e) => pipeAcross(pipes, p, e) || table.has(`${hexKey(p)}:${e}:${p.kind}`),
    );
    return p.ends.includes(d) || p.ends.length < 2;
  };
  const back = turn(dir, 3);
  if (pa && pb) {
    if (pa.kind !== pb.kind || pipeAcross(pipes, pa, dir)) return false;
    const okA = room(pa, dir);
    const okB = room(pb, back);
    if (!okA || !okB) return false;
    pa.ends.push(dir);
    pb.ends.push(back);
    return true;
  }
  const p = pa ?? pb;
  const d = pa ? dir : back;
  if (!p || !table.has(`${hexKey(p)}:${d}:${p.kind}`) || p.ends.includes(d) || !room(p, d))
    return false;
  p.ends.push(d);
  return true;
}
