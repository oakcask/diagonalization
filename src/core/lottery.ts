import {
  employed,
  hungryDeviants,
  POP,
  type PopHost,
  type PopState,
  populationGenerationScale,
  popWagePerSecond,
} from './pop';
import { rng } from './rng';
import {
  available,
  gainTech,
  nodeById,
  type Rarity,
  stat,
  type TechNode,
  techLevel,
  treeOf,
} from './tech';
import type { Term } from './terms';
import { DIAGONAL_FIND } from './trees';

export const LOTTERY = {
  ticketBase: 24,
  priceGrowth: 1.05,
  houseCut: 0.2,
  pityEvery: 10,
  baseReviewers: 1,
  odds: { 1: 0.8, 2: 0.18, 3: 0.02 } as Record<Rarity, number>,
  reviewSeconds: { 1: 30, 2: 120, 3: 900 } as Record<Rarity, number>,
  diagonalReviewSeconds: 10,
  beliefBase: 0.98,
};

export const RARITY_MARK: Record<Rarity, string> = { 1: '↑', 2: '↑↑', 3: '↑↑↑' };
export const GRAHAM_GOSPEL = { mark: '↑↑↑↑', name: 'グラハムの福音', odds: '1 / グラハム数' };

export interface Preprint {
  ticket: number;
  id: string;
  left: number;
  total: number;
}

export interface LotteryState {
  hype: number;
  fund: number;
  pullsThisGen: number;
  pulls: number;
  drawn: string[];
  dry: number;
  review: Preprint[];
}

export interface LotteryHost extends PopHost {
  seed: number;
  lottery?: LotteryState;
}

export interface LotteryEvent {
  kind: 'info';
  text: string;
  t: number;
}

type EventSink = { push(e: LotteryEvent): unknown };

export interface Venue {
  kiosk: boolean;
  labWorkers: number;
}

export const CLOSED: Venue = { kiosk: false, labWorkers: 0 };

export function newLottery(): LotteryState {
  return { hype: 0, fund: 0, pullsThisGen: 0, pulls: 0, drawn: [], dry: 0, review: [] };
}

export function lotteryOf(s: LotteryHost): LotteryState {
  s.lottery ??= newLottery();
  return s.lottery;
}

export function prizes(s: LotteryHost): TechNode[] {
  return treeOf(s).nodes.filter((n) => n.via === 'lottery');
}

export function hasLottery(s: LotteryHost): boolean {
  return prizes(s).length > 0;
}

export function ticketPrice(s: LotteryHost): number {
  return (
    LOTTERY.ticketBase *
    populationGenerationScale(s) *
    LOTTERY.priceGrowth ** lotteryOf(s).pullsThisGen
  );
}

function paidWorkers(p: PopState | undefined): number {
  return p ? employed(p) - hungryDeviants(p) : 0;
}

export function hypeCap(s: LotteryHost): number {
  return Math.min(1, stat(s, 'hypeCap'));
}

export function effectiveHype(s: LotteryHost, venue: Venue): number {
  return venue.kiosk ? Math.min(lotteryOf(s).hype, hypeCap(s)) : 0;
}

export function reviewers(venue: Venue): number {
  return LOTTERY.baseReviewers + venue.labWorkers;
}

export function betPerSecond(s: LotteryHost, venue: Venue): number {
  return effectiveHype(s, venue) * paidWorkers(s.pop) * popWagePerSecond(s);
}

export function savingsOnlyHype(): number {
  return 1 - POP.consumptionPerSecond / POP.wagePerSecond;
}

export function nextPullIsDiagonal(l: LotteryState): boolean {
  return (l.pulls + 1) % LOTTERY.pityEvery === 0;
}

export function pullsUntilDiagonal(l: LotteryState): number {
  return LOTTERY.pityEvery - (l.pulls % LOTTERY.pityEvery);
}

export function belief(l: LotteryState): number {
  return 1 - LOTTERY.beliefBase ** l.dry;
}

function drawable(s: LotteryHost): TechNode[] {
  return prizes(s).filter((n) => n.id !== DIAGONAL_FIND && available(s, n));
}

function rollRarity(r: () => number): Rarity {
  let x = r();
  for (const k of [3, 2, 1] as const) {
    if (x < LOTTERY.odds[k]) return k;
    x -= LOTTERY.odds[k];
  }
  return 1;
}

function pick<T>(r: () => number, xs: T[]): T {
  return xs[Math.floor(r() * xs.length)];
}

export function prizeOdds(s: LotteryHost, n: TechNode): number {
  const pool = drawable(s);
  if (!pool.includes(n)) return 0;
  const tier = n.rarity ?? 1;
  return LOTTERY.odds[tier] / pool.filter((m) => (m.rarity ?? 1) === tier).length;
}

export function drawOrdinary(s: LotteryHost, r: () => number): TechNode {
  const pool = drawable(s);
  const want = rollRarity(r);
  const nearest = [want, ...([1, 2, 3] as const).filter((k) => k !== want)].find((k) =>
    pool.some((n) => n.rarity === k),
  );
  const same = pool.filter((n) => n.rarity === nearest);
  return same.length ? pick(r, same) : diagonalFind(s);
}

function diagonalFind(s: LotteryHost): TechNode {
  const n = nodeById(s, DIAGONAL_FIND);
  if (!n) throw new Error('tree has no diagonal find');
  return n;
}

export function drawDiagonal(s: LotteryHost, r: () => number): TechNode {
  const { drawn } = lotteryOf(s);
  const unseen = drawable(s).filter((n) => !drawn.includes(n.id));
  return unseen.length ? pick(r, unseen) : diagonalFind(s);
}

export function reviewSeconds(n: TechNode): number {
  return n.id === DIAGONAL_FIND
    ? LOTTERY.diagonalReviewSeconds
    : LOTTERY.reviewSeconds[n.rarity ?? 1];
}

export function rarityMark(n: TechNode): string {
  return n.id === DIAGONAL_FIND ? '対角線' : RARITY_MARK[n.rarity ?? 1];
}

export const RARITY_NAME: Record<Rarity, string> = { 1: 'レア度 1', 2: 'レア度 2', 3: 'レア度 3' };

export function rarityScope(k: Rarity): string {
  return k === 3 ? '永続' : 'この世代かぎり';
}

export type RarityTier = Rarity | 'diagonal' | 'gospel';

export function rarityTier(n: TechNode): RarityTier {
  return n.id === DIAGONAL_FIND ? 'diagonal' : (n.rarity ?? 1);
}

export function rarityTip(n: TechNode): string {
  if (n.id === DIAGONAL_FIND)
    return '対角線天井の産物：これまでのどれとも違うことだけは保証されている';
  return rarityKindTip(n.rarity ?? 1);
}

export function rarityKindTip(k: Rarity): string {
  return `${RARITY_NAME[k]}（排出率 ${Math.round(LOTTERY.odds[k] * 100)}%、${rarityScope(k)}）`;
}

export function pull(s: LotteryHost, t: number, events: EventSink = []): TechNode {
  const l = lotteryOf(s);
  const diagonal = nextPullIsDiagonal(l);
  const r = rng(s.seed * 7919 + l.pulls * 104729 + 13);
  const n = diagonal ? drawDiagonal(s, r) : drawOrdinary(s, r);
  const ticket = l.pulls;
  l.pulls++;
  l.pullsThisGen++;
  l.dry = n.rarity === 3 ? 0 : l.dry + 1;
  if (!l.drawn.includes(n.id)) l.drawn.push(n.id);
  const total = reviewSeconds(n);
  l.review.push({ ticket, id: n.id, left: total, total });
  if (diagonal)
    events.push({
      kind: 'info',
      text: `対角線天井：これまでのどれとも違う「${n.name}」が出た（査読へ）`,
      t,
    });
  else if ((n.rarity ?? 1) >= 2)
    events.push({ kind: 'info', text: `くじ：${rarityMark(n)} ${n.name} が当たった（査読へ）`, t });
  return n;
}

export function reviewStep(
  s: LotteryHost,
  dt: number,
  t: number,
  venue: Venue,
  events: EventSink = [],
) {
  const l = lotteryOf(s);
  for (const p of l.review.slice(0, reviewers(venue))) p.left -= dt;
  for (const p of l.review.filter((x) => x.left <= 1e-9)) {
    const n = nodeById(s, p.id);
    if (!n) continue;
    const replicated = techLevel(s, n.id) > 0;
    gainTech(s, n);
    events.push({
      kind: 'info',
      text: replicated
        ? `再現性が確認された：${n.name} Lv${techLevel(s, n.id)}`
        : `査読通過：${n.name}`,
      t,
    });
  }
  l.review = l.review.filter((x) => x.left > 1e-9);
}

export function lotteryStep(
  s: LotteryHost,
  dt: number,
  t: number,
  venue: Venue,
  events: EventSink = [],
): number {
  if (!hasLottery(s)) return 0;
  const l = lotteryOf(s);
  const p = s.pop;
  const hype = effectiveHype(s, venue);
  let house = 0;
  if (p) p.distracted = hype > 0 ? Math.max(0, p.fed - (p.paid ?? p.fed)) : 0;
  if (p && hype > 0) {
    const bet = Math.min(p.credits, betPerSecond(s, venue) * dt);
    p.credits -= bet;
    l.fund += bet;
    house = bet * LOTTERY.houseCut;
    for (let price = ticketPrice(s); l.fund >= price; price = ticketPrice(s)) {
      l.fund -= price;
      pull(s, t, events);
    }
  }
  reviewStep(s, dt, t, venue, events);
  return house;
}

export function expireLottery(s: LotteryHost) {
  const l = lotteryOf(s);
  l.fund = 0;
  l.pullsThisGen = 0;
  l.review = l.review.filter((p) => nodeById(s, p.id)?.scope === 'permanent');
}

export function creditValueTerms(): Term[] {
  return [
    { label: 'くじ 1 クレジット', op: 'base', value: 1 },
    { label: '胴元の取り分', op: 'mul', value: LOTTERY.houseCut },
  ];
}

export function foodValueTerms(): Term[] {
  return [
    { label: '食費 1 クレジット', op: 'base', value: 1 },
    { label: '税', op: 'mul', value: POP.taxRate },
  ];
}
