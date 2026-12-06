import { requireValue } from '../required';
import { add, type Big, cmp, isPlain, log10, mulNum, num, pow10, ZERO } from './big';
import { type BType, DEFS, type PortDef, type Size } from './defs';
import { applyLaw, applyLifted, type Law } from './law';

export interface GraphNode {
  type: BType;
  active: boolean;
  ratio: number;
  bottleId: number | null;
  count: number; // 時間で回った回数（瓶の中では固定）
  size: Size;
  hasCountInput: boolean;
  cap?: number; // カウント口を通した出力の上限（進み具合の目盛り）。買った分だけ進める
  boost?: number; // 労働者による倍率のバフ（倍積の倍率に掛ける）
}

export interface GraphEdge {
  from: number;
  fromPort: number;
  to: number;
  toPort: number;
}

export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  order: number[]; // 評価順（閉路に入ったものは含まない）
  cyclic: boolean[];
}

export interface EvaluationContext {
  laws: Map<number, Law>;
  xfactor: number;
  readLimit?: Big; // デジタイザーのカウントの上限
  progress?: (v: Big) => number; // cap を測る目盛り
}

export interface GraphEvaluation {
  inputs: Big[][];
  outputs: Big[][];
  gate: Big;
}

export function portsOf(type: BType, size: Size): PortDef[] {
  if (type === 'bottle' && size === 3) return DEFS.iterator.ports.slice(0, 2);
  return DEFS[type].ports;
}

export function canFlip(type: BType, size: Size): boolean {
  if (DEFS[type].fixed) return false;
  return size > 1 || portsOf(type, size).some((p) => p.dir % 3 !== 0);
}

export function topoOrder(n: number, edges: GraphEdge[]): { order: number[]; cyclic: boolean[] } {
  const incomingEdgeCounts = new Array(n).fill(0);
  const outgoingNodes: number[][] = Array.from({ length: n }, () => []);
  for (const e of edges) {
    outgoingNodes[e.from].push(e.to);
    incomingEdgeCounts[e.to]++;
  }
  const q: number[] = [];
  for (let i = 0; i < n; i++) if (incomingEdgeCounts[i] === 0) q.push(i);
  const order: number[] = [];
  while (q.length) {
    const v = requireValue(q.shift());
    order.push(v);
    for (const w of outgoingNodes[v]) if (--incomingEdgeCounts[w] === 0) q.push(w);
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

export function evalGraph(graph: Graph, input: Big, context: EvaluationContext): GraphEvaluation {
  const nodeCount = graph.nodes.length;
  const inputs: Big[][] = graph.nodes.map((node) => portsOf(node.type, node.size).map(() => ZERO));
  const outputs: Big[][] = graph.nodes.map((node) => portsOf(node.type, node.size).map(() => ZERO));
  const inEdges: GraphEdge[][] = Array.from({ length: nodeCount }, () => []);
  for (const e of graph.edges) inEdges[e.to].push(e);
  let gate: Big = ZERO;
  for (const i of graph.order) {
    const node = graph.nodes[i];
    for (const e of inEdges[i]) inputs[i][e.toPort] = outputs[e.from][e.fromPort];
    const ports = portsOf(node.type, node.size);
    const nodeInputs = inputs[i];
    const nodeOutputs = outputs[i];
    const x = nodeInputs[0] ?? ZERO;
    if (!node.active && node.type !== 'well' && node.type !== 'gate') {
      const first = ports.findIndex((p) => p.io === 'out' && p.kind === 'm');
      if (first >= 0 && ports[0].kind === 'm') nodeOutputs[first] = x;
      continue;
    }
    const law = node.bottleId != null ? context.laws.get(node.bottleId) : undefined;
    switch (node.type) {
      case 'well': {
        const used = new Set(graph.edges.filter((e) => e.from === i).map((e) => e.fromPort));
        const share = used.size > 1 ? mulNum(input, 1 / used.size) : input;
        ports.forEach((_, portIndex) => {
          nodeOutputs[portIndex] = !used.size || used.has(portIndex) ? share : ZERO;
        });
        break;
      }
      case 'gate':
        gate = x;
        break;
      case 'merge':
        nodeOutputs[2] = add(nodeInputs[0], nodeInputs[1]);
        break;
      case 'bigx':
      case 'smallx':
        nodeOutputs[1] = mulNum(x, context.xfactor * (node.boost ?? 1));
        break;
      case 'splitter':
        nodeOutputs[1] = mulNum(x, node.ratio);
        nodeOutputs[2] = mulNum(x, 1 - node.ratio);
        break;
      case 'iterator': {
        if (!law) nodeOutputs[1] = x;
        else if (node.hasCountInput)
          nodeOutputs[1] = nonneg(
            capped((n) => applyLaw(law, x, n), nodeInputs[2], node.cap, context.progress),
          );
        else nodeOutputs[1] = nonneg(applyLaw(law, x, num(node.count)));
        break;
      }
      case 'bottle':
        nodeOutputs[1] = law ? nonneg(applyLaw(law, x, num(1))) : x;
        break;
      case 'diag': {
        if (!law) nodeOutputs[1] = x;
        else if (node.hasCountInput)
          nodeOutputs[1] = nonneg(
            capped((m) => applyLifted(law, x, m), nodeInputs[2], node.cap, context.progress),
          );
        else nodeOutputs[1] = nonneg(applyLaw(law, x, num(1)));
        break;
      }
      case 'burner':
        nodeOutputs[1] = digits(x, context.readLimit);
        break;
      case 'digitcopy':
        nodeOutputs[1] = x;
        nodeOutputs[2] = digits(x, context.readLimit);
        break;
      default:
        break;
    }
  }
  return { inputs, outputs, gate };
}
