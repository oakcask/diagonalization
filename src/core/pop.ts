// 仕様は docs/population.md。数値は仮で、プレイテストで決める
import type { BType } from './defs';
import { hexKey } from './hex';
import { stat, type TechState } from './tech';
import type { Term } from './terms';
import { cellsOf } from './wiring';

export interface PopState {
  count: number;
  pool: number; // 食糧プールにたまった反物質
  credits: number;
  jobs: Record<string, number>; // hexKey -> そのマスで働いている人数
  fed: number; // 直近のサイクルで反物質を受け取れた人数
  hungry: number[]; // 受け取れていない Pop の待ち時間（秒）。長い順（FIFO）
  tax?: number; // 直近のサイクルの税収（反物質/秒）。建設と研究に回る
}

export const POP = {
  initialPoolSize: 20,
  poolGrowthFactor: 1.6,
  consumptionPerSecond: 0.5,
  wagePerSecond: 0.6,
  taxRate: 0.5,
  starvationSeconds: 30,
  feedPerSecond: 1,
  slotsPerCell: 1,
  deviantPenalty: 0.5,
};

export const POP_BUFF: Partial<Record<BType, number>> = {
  bigx: 0.2,
  smallx: 0.6,
  iterator: 0.5,
  accel: 0.5,
  generator: 0.45,
  bottle: 0.45,
};

const NO_SLOTS: BType[] = ['well', 'gate'];

export function newPop(): PopState {
  return { count: 0, pool: 0, credits: 0, jobs: {}, fed: 0, hungry: [], tax: 0 };
}

interface Site {
  id: number;
  type: BType;
  q: number;
  r: number;
  rot: number;
  mirror: boolean;
  size: 1 | 3;
  built: boolean;
  order: number;
}

interface PopHost extends TechState {
  pop?: PopState;
  buildings: Site[];
}

export function popScale(s: PopHost): number {
  return stat(s, 'costGen') ** (s.gen - 1);
}

export function popCost(s: PopHost): number {
  return POP.consumptionPerSecond * popScale(s);
}

export function popWage(s: PopHost): number {
  return POP.wagePerSecond * popScale(s);
}

export function feedRate(s: PopHost): number {
  return POP.feedPerSecond * popScale(s);
}

export function poolSize(s: PopHost, n = s.pop?.count ?? 0): number {
  return POP.initialPoolSize * POP.poolGrowthFactor ** n * popScale(s);
}

export function popDemand(s: PopHost): number {
  return (s.pop?.count ?? 0) * popCost(s);
}

export function popOf(s: PopHost): PopState {
  s.pop ??= newPop();
  return s.pop;
}

function hasActiveBuff(b: Site, idle: Set<number> | undefined): boolean {
  return !!POP_BUFF[b.type] && !idle?.has(b.id);
}

const slotCache = new WeakMap<
  PopHost,
  {
    sites: { ref: Site; snapshot: Site; buff: boolean }[];
    cells: { key: string; b: Site }[];
  }
>();

function slotCells(s: PopHost, idle?: Set<number>): { key: string; b: Site }[] {
  const cached = slotCache.get(s);
  if (
    cached &&
    cached.sites.length === s.buildings.length &&
    cached.sites.every(({ ref, snapshot: a, buff }, i) => {
      const b = s.buildings[i];
      return (
        ref === b &&
        a.type === b.type &&
        a.q === b.q &&
        a.r === b.r &&
        a.rot === b.rot &&
        a.mirror === b.mirror &&
        a.size === b.size &&
        a.built === b.built &&
        a.order === b.order &&
        buff === hasActiveBuff(b, idle)
      );
    })
  )
    return cached.cells;
  const cells = s.buildings
    .filter((b) => b.built && !NO_SLOTS.includes(b.type))
    .sort(
      (a, b) =>
        Number(hasActiveBuff(b, idle)) - Number(hasActiveBuff(a, idle)) || a.order - b.order,
    )
    .flatMap((b) => cellsOf(b).map((h) => ({ key: hexKey(h), b })));
  slotCache.set(s, {
    sites: s.buildings.map((b) => ({ ref: b, snapshot: { ...b }, buff: hasActiveBuff(b, idle) })),
    cells,
  });
  return cells;
}

export function slotCount(s: PopHost): number {
  return slotCells(s).length * POP.slotsPerCell;
}

export function employed(p: PopState): number {
  let n = 0;
  for (const k in p.jobs) n += p.jobs[k];
  return n;
}

export function deviants(p: PopState): number {
  return Math.max(0, employed(p) - Math.min(p.fed, p.count));
}

export function assignJobs(s: PopHost, idle?: Set<number>) {
  const p = popOf(s);
  p.jobs = {};
  let left = p.count;
  if (left <= 0) return;
  for (const { key } of slotCells(s, idle)) {
    if (left <= 0) break;
    const n = Math.min(left, POP.slotsPerCell);
    p.jobs[key] = n;
    left -= n;
  }
}

export interface Labor {
  workingCount: number;
  deviantCount: number;
}

export interface Worker {
  cellKey: string;
  buildingId: number;
  slotIndex: number;
  isDeviant: boolean;
  starvationProgress: number;
}

export function workersOf(s: PopHost, idle?: Set<number>): Worker[] {
  const p = s.pop;
  if (!p?.count) return [];
  const out: Worker[] = [];
  for (const { key, b } of slotCells(s, idle))
    for (let i = 0; i < (p.jobs[key] ?? 0); i++)
      out.push({
        cellKey: key,
        buildingId: b.id,
        slotIndex: i,
        isDeviant: false,
        starvationProgress: 0,
      });
  const deviantCount = Math.min(deviants(p), out.length);
  const unemployedCount = Math.max(0, p.count - out.length);
  for (let j = 0; j < deviantCount; j++) {
    const worker = out[out.length - 1 - j];
    worker.isDeviant = true;
    worker.starvationProgress = Math.min(
      1,
      (p.hungry[unemployedCount + j] ?? 0) / POP.starvationSeconds,
    );
  }
  return out;
}

export function laborOf(s: PopHost, idle?: Set<number>, workers = workersOf(s, idle)) {
  const out = new Map<number, Labor>();
  for (const worker of workers) {
    const labor = out.get(worker.buildingId) ?? { workingCount: 0, deviantCount: 0 };
    if (worker.isDeviant) labor.deviantCount++;
    else labor.workingCount++;
    out.set(worker.buildingId, labor);
  }
  return out;
}

export function laborUnits(labor: Labor | undefined): number {
  return labor ? labor.workingCount - POP.deviantPenalty * labor.deviantCount : 0;
}

export function laborFactor(type: BType, labor: Labor | undefined): number {
  const k = POP_BUFF[type];
  if (!k || type === 'generator' || type === 'bottle') return 1;
  return Math.max(0, 1 + k * laborUnits(labor));
}

export function laborPower(s: PopHost, type: BType, labor: Labor | undefined, u: number): number {
  const k = POP_BUFF[type];
  if (!k || (type !== 'generator' && type !== 'bottle')) return 0;
  return k * popCost(s) * u * laborUnits(labor);
}

export function laborTerms(s: PopHost, type: BType, labor: Labor | undefined, u = 1): Term[] {
  if (!labor || !POP_BUFF[type] || !(labor.workingCount + labor.deviantCount)) return [];
  const label = `労働者 ${labor.workingCount} 人${labor.deviantCount ? `・異端者 ${labor.deviantCount} 人` : ''}`;
  if (type === 'generator' || type === 'bottle') {
    const value = laborPower(s, type, labor, u);
    return value ? [{ label, op: 'add', value }] : [];
  }
  const value = laborFactor(type, labor);
  return value !== 1 ? [{ label, op: 'mul', value, diff: true }] : [];
}

export interface PopStepResult {
  budget: number; // Pop の消費と食糧プールを差し引いた、残りの予算
  born: number;
  starved: number;
}

export function popStep(
  s: PopHost,
  budget: number,
  dt: number,
  linked: boolean,
  idle?: Set<number>,
): PopStepResult {
  const p = popOf(s);
  assignJobs(s, idle);
  const result: PopStepResult = { budget, born: 0, starved: 0 };
  if (dt <= 0) return result;
  const cost = popCost(s) * dt;
  const fed = Math.min(p.count, Math.floor(budget / cost + 1e-9));
  budget -= fed * cost;
  const buyers = Math.min(fed, Math.floor(p.credits / cost + 1e-9));
  p.credits -= buyers * cost;
  budget += buyers * cost * POP.taxRate;
  p.tax = (buyers * cost * POP.taxRate) / dt;
  p.fed = fed;
  const unfed = p.count - fed;
  while (p.hungry.length > unfed) p.hungry.pop();
  while (p.hungry.length < unfed) p.hungry.push(0);
  for (let i = 0; i < p.hungry.length; i++) p.hungry[i] += dt;
  while (p.hungry.length && p.hungry[0] >= POP.starvationSeconds) {
    p.hungry.shift();
    p.count--;
    result.starved++;
  }
  p.credits += (employed(p) - deviants(p)) * popWage(s) * dt;
  if (unfed === 0 && linked) {
    const put = Math.min(budget, feedRate(s) * dt);
    budget -= put;
    p.pool += put;
    for (let size = poolSize(s); p.pool >= size; size = poolSize(s)) {
      p.pool -= size;
      p.count++;
      p.fed++;
      result.born++;
    }
  }
  if (result.born || result.starved) assignJobs(s, idle);
  result.budget = budget;
  return result;
}
