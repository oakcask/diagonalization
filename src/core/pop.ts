// 人口（Pop）。具現化装置から生まれ、設備で働いて設備を強くし、反物質を消費する。
// 仕様は docs/population.md。数値は仮で、プレイテストで決める
import type { BType } from './defs';
import { hexKey } from './hex';
import { stat, type TechState } from './tech';
import type { Term } from './terms';
import { cellsOf } from './wiring';

export interface PopState {
  count: number; // 人数
  pool: number; // 食糧プールにたまった反物質
  credits: number; // Pop 全体のクレジット残高
  jobs: Record<string, number>; // hexKey -> そのマスで働いている人数
  fed: number; // 直近のサイクルで反物質を受け取れた人数
  hungry: number[]; // 受け取れていない Pop の待ち時間（秒）。長い順（FIFO）
  tax?: number; // 直近のサイクルの税収（反物質/秒）。建設と研究に回る
}

// 調整つまみ（bot での検討用に外から変えられる）
export const POP = {
  P0: 20, // 食糧プールの初期の大きさ
  g: 1.6, // Pop が 1 人増えるごとのプールの倍率
  c: 0.5, // Pop 1 人の消費（反物質/秒）
  w: 0.6, // 賃金（クレジット/秒）。消費より少し多い
  tau: 0.5, // 購入された反物質のうち予算に戻る割合
  T: 30, // 飢えて消えるまでの時間（秒）
  feed: 1, // 食糧プールに回す量（反物質/秒）
  slotsPerCell: 1, // 1 マスあたりの労働者スロット
  deviantPenalty: 0.5, // 異端者 1 人のデバフ（1 スロットのバフに対する割合）
};

// 1 スロットあたりのバフ。倍率系は ×(1 + これ)、反物質を生む設備は 1 人の消費 c に対する割合
// 反物質を生む設備のバフは、税で戻る分を引いた消費 c·(1−τ) より小さくし、Pop の上限が反物質で決まるようにする
export const POP_BUFF: Partial<Record<BType, number>> = {
  bigx: 0.2, // 倍率
  smallx: 0.6, // 倍率（1 マスなので 1 スロットが大きい）
  iterator: 0.5, // 時間で回る速さ
  accel: 0.5, // 時間の速さへの上乗せ
  generator: 0.45, // 反物質の生成（c に対して）。1 − τ 未満
  bottle: 0.45, // 反物質の生成（c に対して）。1 − τ 未満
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

// 世代とともに増える倍率（建設費・維持費と同じ）
export function popScale(s: PopHost): number {
  return stat(s, 'costGen') ** (s.gen - 1);
}

// Pop 1 人の消費（反物質/秒）
export function popCost(s: PopHost): number {
  return POP.c * popScale(s);
}

export function popWage(s: PopHost): number {
  return POP.w * popScale(s);
}

export function feedRate(s: PopHost): number {
  return POP.feed * popScale(s);
}

// N 人いるときのプールの大きさ
export function poolSize(s: PopHost, n = s.pop?.count ?? 0): number {
  return POP.P0 * POP.g ** n * popScale(s);
}

// Pop 全員の消費（反物質/秒）
export function popDemand(s: PopHost): number {
  return (s.pop?.count ?? 0) * popCost(s);
}

export function popOf(s: PopHost): PopState {
  s.pop ??= newPop();
  return s.pop;
}

// バフが効く設備か。idle はバフが効かない設備の id（リアクターのドックに挿した瓶は発電しない）
function buffed(b: Site, idle: Set<number> | undefined): boolean {
  return !!POP_BUFF[b.type] && !idle?.has(b.id);
}

const slotCache = new WeakMap<
  PopHost,
  {
    sites: { ref: Site; snapshot: Site; buff: boolean }[];
    cells: { key: string; b: Site }[];
  }
>();

// スロットのあるマス。埋める順（バフが効く設備が先、その中では建設順）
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
        buff === buffed(b, idle)
      );
    })
  )
    return cached.cells;
  const cells = s.buildings
    .filter((b) => b.built && !NO_SLOTS.includes(b.type))
    .sort((a, b) => Number(buffed(b, idle)) - Number(buffed(a, idle)) || a.order - b.order)
    .flatMap((b) => cellsOf(b).map((h) => ({ key: hexKey(h), b })));
  slotCache.set(s, {
    sites: s.buildings.map((b) => ({ ref: b, snapshot: { ...b }, buff: buffed(b, idle) })),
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

// 雇用を整える（いまは自動で配置するだけ）。埋める順にスロットを埋め直すので、
// 設備がなくなった労働者や、よりよいスロットが空いたときの労働者もすぐ移る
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
  work: number; // 働いている人数
  dev: number; // 異端者（スロットを埋めたまま、労働を拒否している）
}

export interface Worker {
  key: string; // 働いているマス（hexKey）
  id: number; // 設備の id
  i: number; // そのマスの何人目か
  dev: boolean; // 異端者か
  hunger: number; // 飢えて消えるまでの進み具合（0〜1）。異端者だけ
}

// スロットを埋めている Pop を、埋める順に並べる。異端者は埋める順の後ろのスロットから数える。
// 飢えて Pop が減ると後ろのスロットから空くので、後ろの異端者ほど待ち時間の長い方を割り当てる
// （失業者は受け取れない Pop の FIFO の先頭にいる）
export function workersOf(s: PopHost, idle?: Set<number>): Worker[] {
  const p = s.pop;
  if (!p?.count) return [];
  const out: Worker[] = [];
  for (const { key, b } of slotCells(s, idle))
    for (let i = 0; i < (p.jobs[key] ?? 0); i++)
      out.push({ key, id: b.id, i, dev: false, hunger: 0 });
  const dev = Math.min(deviants(p), out.length);
  const jobless = Math.max(0, p.count - out.length);
  for (let j = 0; j < dev; j++) {
    const w = out[out.length - 1 - j];
    w.dev = true;
    w.hunger = Math.min(1, (p.hungry[jobless + j] ?? 0) / POP.T);
  }
  return out;
}

// 設備の id -> 労働者
export function laborOf(s: PopHost, idle?: Set<number>, workers = workersOf(s, idle)) {
  const out = new Map<number, Labor>();
  for (const w of workers) {
    const l = out.get(w.id) ?? { work: 0, dev: 0 };
    if (w.dev) l.dev++;
    else l.work++;
    out.set(w.id, l);
  }
  return out;
}

// バフの強さ（1 スロットのバフを 1 として）。異端者はマイナス
export function laborUnits(l: Labor | undefined): number {
  return l ? l.work - POP.deviantPenalty * l.dev : 0;
}

// 倍率系のバフ（倍積の倍率、回る速さ、時間の速さ）
export function laborFactor(type: BType, l: Labor | undefined): number {
  const k = POP_BUFF[type];
  if (!k || type === 'generator' || type === 'bottle') return 1;
  return Math.max(0, 1 + k * laborUnits(l));
}

// 反物質を生む設備のバフ（反物質/秒）。u は稼働率
export function laborPower(s: PopHost, type: BType, l: Labor | undefined, u: number): number {
  const k = POP_BUFF[type];
  if (!k || (type !== 'generator' && type !== 'bottle')) return 0;
  return k * popCost(s) * u * laborUnits(l);
}

// 内訳の1行（倍率系は mul、反物質を生む設備は add）。効かなければ空
export function laborTerms(s: PopHost, type: BType, l: Labor | undefined, u = 1): Term[] {
  if (!l || !POP_BUFF[type] || !(l.work + l.dev)) return [];
  const label = `労働者 ${l.work} 人${l.dev ? `・異端者 ${l.dev} 人` : ''}`;
  if (type === 'generator' || type === 'bottle') {
    const value = laborPower(s, type, l, u);
    return value ? [{ label, op: 'add', value }] : [];
  }
  const value = laborFactor(type, l);
  return value !== 1 ? [{ label, op: 'mul', value, diff: true }] : [];
}

export interface PopStepResult {
  budget: number; // Pop の消費と食糧プールを差し引いた、残りの予算
  born: number;
  starved: number;
}

// 1 サイクル分。budget は維持費を払った残り（反物質。dt 秒分）。
// 消費（予約）→ 食糧プール → 残りを返す。linked は物質が具現化装置まで流れているか
export function popStep(
  s: PopHost,
  budget: number,
  dt: number,
  linked: boolean,
  idle?: Set<number>,
): PopStepResult {
  const p = popOf(s);
  assignJobs(s, idle);
  const res: PopStepResult = { budget, born: 0, starved: 0 };
  if (dt <= 0) return res;
  const cost = popCost(s) * dt;
  // 雇われている Pop（クレジットを持つ）が先に受け取る。結果として失業者から先に飢える
  const fed = Math.min(p.count, Math.floor(budget / cost + 1e-9));
  budget -= fed * cost;
  const buyers = Math.min(fed, Math.floor(p.credits / cost + 1e-9));
  p.credits -= buyers * cost;
  budget += buyers * cost * POP.tau;
  p.tax = (buyers * cost * POP.tau) / dt;
  p.fed = fed;
  // 受け取れなかった Pop の待ち時間。受け取れたら、新しく飢えた方から戻る
  const unfed = p.count - fed;
  while (p.hungry.length > unfed) p.hungry.pop();
  while (p.hungry.length < unfed) p.hungry.push(0);
  for (let i = 0; i < p.hungry.length; i++) p.hungry[i] += dt;
  while (p.hungry.length && p.hungry[0] >= POP.T) {
    p.hungry.shift();
    p.count--;
    res.starved++;
  }
  // 賃金は、働いている（異端者でない）Pop だけが受け取る
  p.credits += (employed(p) - deviants(p)) * popWage(s) * dt;
  // 食糧プール：飢えている Pop がいる間はたまらない
  if (unfed === 0 && linked) {
    const put = Math.min(budget, feedRate(s) * dt);
    budget -= put;
    p.pool += put;
    for (let size = poolSize(s); p.pool >= size; size = poolSize(s)) {
      p.pool -= size;
      p.count++;
      p.fed++; // 生まれたばかりの Pop はプールで満たされている
      res.born++;
    }
  }
  if (res.born || res.starved) assignJobs(s, idle);
  res.budget = budget;
  return res;
}
