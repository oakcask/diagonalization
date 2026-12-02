import { requireValue } from '../required';
// 回路の評価。工場（マップ）と瓶の中身の両方で使う。
import { add, type Big, cmp, isPlain, log10, mulNum, num, pow10, ZERO } from './big';
import { type BType, DEFS, type PortDef, type Size } from './defs';
import { applyLaw, applyLifted, type Law } from './law';

export interface GNode {
  type: BType;
  active: boolean;
  ratio: number;
  bottleId: number | null;
  count: number; // 時間で回った回数（瓶の中では固定）
  size: Size;
  rotWired: boolean;
  cap?: number; // カウント口を通した出力の上限（進み具合の目盛り）。買った分だけ進める
}

export interface GEdge {
  from: number;
  fromPort: number;
  to: number;
  toPort: number;
}

export interface Graph {
  nodes: GNode[];
  edges: GEdge[];
  order: number[]; // 評価順（閉路に入ったものは含まない）
  cyclic: boolean[];
}

export interface EvalCtx {
  laws: Map<number, Law>;
  xfactor: number;
  readLimit?: Big; // デジタイザーのカウントの上限
  progress?: (v: Big) => number; // cap を測る目盛り
}

export interface EvalResult {
  ins: Big[][];
  outs: Big[][];
  gate: Big;
}

export function portsOf(type: BType, size: Size): PortDef[] {
  if (type === 'bottle' && size === 3) return DEFS.iterator.ports.slice(0, 2);
  return DEFS[type].ports;
}

// 裏返すと形が変わるか
export function canFlip(type: BType, size: Size): boolean {
  if (DEFS[type].fixed) return false;
  return size > 1 || portsOf(type, size).some((p) => p.dir % 3 !== 0);
}

export function topoOrder(n: number, edges: GEdge[]): { order: number[]; cyclic: boolean[] } {
  const indeg = new Array(n).fill(0);
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (const e of edges) {
    adj[e.from].push(e.to);
    indeg[e.to]++;
  }
  const q: number[] = [];
  for (let i = 0; i < n; i++) if (indeg[i] === 0) q.push(i);
  const order: number[] = [];
  while (q.length) {
    const v = requireValue(q.shift());
    order.push(v);
    for (const w of adj[v]) if (--indeg[w] === 0) q.push(w);
  }
  const cyclic = new Array(n).fill(true);
  for (const v of order) cyclic[v] = false;
  return { order, cyclic };
}

// 出力が目盛り cap を超えないように、カウントを 10^e の形で絞る
function capped(
  f: (n: Big) => Big,
  n: Big,
  cap: number | undefined,
  progress: ((v: Big) => number) | undefined,
): Big {
  const out = f(n);
  if (cap == null || !progress || progress(out) <= cap) return out;
  let lo = 0;
  let hi = isPlain(n) ? Math.log10(Math.max(1, n.h)) : 1e12;
  if (progress(f(num(1))) > cap) return f(ZERO);
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (progress(f(pow10(num(mid)))) <= cap) lo = mid;
    else hi = mid;
  }
  return f(pow10(num(lo)));
}

function nonneg(a: Big): Big {
  return isPlain(a) && a.h < 0 ? ZERO : a;
}

function digits(x: Big, limit: Big | undefined): Big {
  const d = nonneg(log10(x));
  return limit && cmp(d, limit) > 0 ? limit : d;
}

export function evalGraph(g: Graph, input: Big, ctx: EvalCtx): EvalResult {
  const N = g.nodes.length;
  const ins: Big[][] = g.nodes.map((nd) => portsOf(nd.type, nd.size).map(() => ZERO));
  const outs: Big[][] = g.nodes.map((nd) => portsOf(nd.type, nd.size).map(() => ZERO));
  const inEdges: GEdge[][] = Array.from({ length: N }, () => []);
  for (const e of g.edges) inEdges[e.to].push(e);
  let gate: Big = ZERO;
  for (const i of g.order) {
    const nd = g.nodes[i];
    for (const e of inEdges[i]) ins[i][e.toPort] = outs[e.from][e.fromPort];
    const ports = portsOf(nd.type, nd.size);
    const inp = ins[i];
    const o = outs[i];
    const x = inp[0] ?? ZERO;
    if (!nd.active && nd.type !== 'well' && nd.type !== 'gate') {
      // 止まった設備は素通し
      const first = ports.findIndex((p) => p.io === 'out' && p.kind === 'm');
      if (first >= 0 && ports[0].kind === 'm') o[first] = x;
      continue;
    }
    const law = nd.bottleId != null ? ctx.laws.get(nd.bottleId) : undefined;
    switch (nd.type) {
      case 'well': {
        // つながった口に等分する（物質は複製できない）
        const used = new Set(g.edges.filter((e) => e.from === i).map((e) => e.fromPort));
        const share = used.size > 1 ? mulNum(input, 1 / used.size) : input;
        ports.forEach((_, pi) => {
          o[pi] = !used.size || used.has(pi) ? share : ZERO;
        });
        break;
      }
      case 'gate':
        gate = x;
        break;
      case 'merge':
        o[2] = add(inp[0], inp[1]);
        break;
      case 'bigx':
      case 'smallx':
        o[1] = mulNum(x, ctx.xfactor);
        break;
      case 'splitter':
        o[1] = mulNum(x, nd.ratio);
        o[2] = mulNum(x, 1 - nd.ratio);
        break;
      case 'iterator': {
        if (!law) o[1] = x;
        else if (nd.rotWired)
          o[1] = nonneg(capped((n) => applyLaw(law, x, n), inp[2], nd.cap, ctx.progress));
        else o[1] = nonneg(applyLaw(law, x, num(nd.count)));
        break;
      }
      case 'bottle':
        o[1] = law ? nonneg(applyLaw(law, x, num(1))) : x;
        break;
      case 'diag': {
        if (!law) o[1] = x;
        else if (nd.rotWired)
          o[1] = nonneg(capped((m) => applyLifted(law, x, m), inp[2], nd.cap, ctx.progress));
        else o[1] = nonneg(applyLaw(law, x, num(1)));
        break;
      }
      case 'burner':
        o[1] = digits(x, ctx.readLimit);
        break;
      case 'digitcopy':
        o[1] = x;
        o[2] = digits(x, ctx.readLimit);
        break;
      case 'fullcopy':
        o[1] = x;
        o[2] = x;
        break;
      default:
        break;
    }
  }
  return { ins, outs, gate };
}
