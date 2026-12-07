import type { BType } from './defs';
import { hexKey } from './hex';
import { stat, type TechState } from './tech';
import type { Term } from './terms';
import { cellsOf } from './wiring';

export interface PopState {
  count: number;
  pool: number;
  credits: number;
  jobs: Record<string, number>;
  fed: number;
  hungry: number[];
  tax?: number;
  paid?: number;
  distracted?: number;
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
  deviantPenalty: 1,
};

export const POP_BUFF: Partial<Record<BType, number>> = {
  bigx: 0.2,
  smallx: 0.6,
  iterator: 0.5,
  accel: 0.5,
  generator: 0.45,
  bottle: 0.45,
};

const BUILDINGS_WITHOUT_WORKER_SLOTS: BType[] = ['well', 'gate', 'kiosk'];

export function hasWorkerSlots(type: BType): boolean {
  return !BUILDINGS_WITHOUT_WORKER_SLOTS.includes(type);
}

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

export interface PopHost extends TechState {
  pop?: PopState;
  buildings: Site[];
}

export function populationGenerationScale(s: PopHost): number {
  return stat(s, 'costGen') ** (s.gen - 1);
}

export function popConsumptionPerSecond(s: PopHost): number {
  return POP.consumptionPerSecond * populationGenerationScale(s);
}

export function popWagePerSecond(s: PopHost): number {
  return POP.wagePerSecond * populationGenerationScale(s);
}

export function birthPoolDepositPerSecond(s: PopHost): number {
  return POP.feedPerSecond * populationGenerationScale(s);
}

export function birthPoolCapacity(s: PopHost, n = s.pop?.count ?? 0): number {
  return POP.initialPoolSize * POP.poolGrowthFactor ** n * populationGenerationScale(s);
}

export function popDemand(s: PopHost): number {
  return (s.pop?.count ?? 0) * popConsumptionPerSecond(s);
}

export function popOf(s: PopHost): PopState {
  s.pop ??= newPop();
  return s.pop;
}

function staffedFirst(b: Site, buffExcludedBuildingIds: Set<number> | undefined): boolean {
  return !!POP_BUFF[b.type] && !buffExcludedBuildingIds?.has(b.id);
}

const slotCache = new WeakMap<
  PopHost,
  {
    sites: { ref: Site; snapshot: Site; buff: boolean }[];
    cells: { key: string; b: Site }[];
  }
>();

function prioritizedWorkerCells(
  s: PopHost,
  buffExcludedBuildingIds?: Set<number>,
): { key: string; b: Site }[] {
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
        buff === staffedFirst(b, buffExcludedBuildingIds)
      );
    })
  )
    return cached.cells;
  const cells = s.buildings
    .filter((b) => b.built && hasWorkerSlots(b.type))
    .sort(
      (a, b) =>
        Number(staffedFirst(b, buffExcludedBuildingIds)) -
          Number(staffedFirst(a, buffExcludedBuildingIds)) || a.order - b.order,
    )
    .flatMap((b) => cellsOf(b).map((h) => ({ key: hexKey(h), b })));
  slotCache.set(s, {
    sites: s.buildings.map((b) => ({
      ref: b,
      snapshot: { ...b },
      buff: staffedFirst(b, buffExcludedBuildingIds),
    })),
    cells,
  });
  return cells;
}

export function slotCount(s: PopHost): number {
  return prioritizedWorkerCells(s).length * POP.slotsPerCell;
}

export function employed(p: PopState): number {
  let n = 0;
  for (const k in p.jobs) n += p.jobs[k];
  return n;
}

export function hungryDeviants(p: PopState): number {
  return Math.max(0, employed(p) - Math.min(p.fed, p.count));
}

export function distractedWorkers(p: PopState): number {
  return Math.min(p.distracted ?? 0, employed(p) - hungryDeviants(p));
}

export function deviants(p: PopState): number {
  return hungryDeviants(p) + distractedWorkers(p);
}

export function assignJobs(s: PopHost, buffExcludedBuildingIds?: Set<number>) {
  const p = popOf(s);
  p.jobs = {};
  let left = p.count;
  if (left <= 0) return;
  for (const { key } of prioritizedWorkerCells(s, buffExcludedBuildingIds)) {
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

export function workersOf(s: PopHost, buffExcludedBuildingIds?: Set<number>): Worker[] {
  const p = s.pop;
  if (!p?.count) return [];
  const out: Worker[] = [];
  for (const { key, b } of prioritizedWorkerCells(s, buffExcludedBuildingIds))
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

export function laborOf(
  s: PopHost,
  buffExcludedBuildingIds?: Set<number>,
  workers = workersOf(s, buffExcludedBuildingIds),
) {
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
  return k * popConsumptionPerSecond(s) * u * laborUnits(labor);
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
  budget: number;
  born: number;
  starved: number;
}

export function popStep(
  s: PopHost,
  budgetAfterUpkeep: number,
  dt: number,
  linked: boolean,
  buffExcludedBuildingIds?: Set<number>,
): PopStepResult {
  let budget = budgetAfterUpkeep;
  const p = popOf(s);
  assignJobs(s, buffExcludedBuildingIds);
  const result: PopStepResult = { budget, born: 0, starved: 0 };
  if (dt <= 0) return result;
  const consumptionPerPop = popConsumptionPerSecond(s) * dt;
  const fed = Math.min(p.count, Math.floor(budget / consumptionPerPop + 1e-9));
  budget -= fed * consumptionPerPop;
  const buyers = Math.min(fed, Math.floor(p.credits / consumptionPerPop + 1e-9));
  p.credits -= buyers * consumptionPerPop;
  budget += buyers * consumptionPerPop * POP.taxRate;
  p.tax = (buyers * consumptionPerPop * POP.taxRate) / dt;
  p.paid = buyers;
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
  p.credits += (employed(p) - hungryDeviants(p)) * popWagePerSecond(s) * dt;
  if (unfed === 0 && linked) {
    const birthPoolDeposit = Math.min(budget, birthPoolDepositPerSecond(s) * dt);
    budget -= birthPoolDeposit;
    p.pool += birthPoolDeposit;
    for (let size = birthPoolCapacity(s); p.pool >= size; size = birthPoolCapacity(s)) {
      p.pool -= size;
      p.count++;
      p.fed++;
      result.born++;
    }
  }
  if (result.born || result.starved) assignJobs(s, buffExcludedBuildingIds);
  result.budget = budget;
  return result;
}
