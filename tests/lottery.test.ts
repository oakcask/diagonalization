import { describe, expect, it } from 'vitest';
import { pose } from '../src/core/defs';
import {
  belief,
  betPerSecond,
  CLOSED,
  creditValueTerms,
  drawDiagonal,
  drawOrdinary,
  effectiveHype,
  foodValueTerms,
  hasLottery,
  hypeCap,
  LOTTERY,
  lotteryOf,
  lotteryStep,
  nextPullIsDiagonal,
  prizeOdds,
  prizes,
  pull,
  pullsUntilDiagonal,
  reviewers,
  reviewSeconds,
  reviewStep,
  savingsOnlyHype,
  ticketPrice,
  type Venue,
} from '../src/core/lottery';
import {
  deviants,
  distractedWorkers,
  POP,
  popOf,
  popStep,
  popWagePerSecond,
} from '../src/core/pop';
import { ascend, derive, type GameState, newGame, place, step } from '../src/core/sim';
import { LEGACY, nodeById, stat, techLevel } from '../src/core/tech';
import { evalTerms } from '../src/core/terms';
import { DEFAULT_TREE, DIAGONAL_FIND } from '../src/core/trees';
import { requireValue } from '../src/required';
import { fixLayout } from './bot';

function staffed(workers = 2): GameState {
  const s = newGame(1, DEFAULT_TREE);
  fixLayout(s);
  s.unlocked = ['bigx'];
  const b = requireValue(place(s, 'bigx', { q: 3, r: 2 }, pose()));
  b.built = true;
  b.progress = b.cost;
  s.tech = { ...s.tech, hype: 10 };
  popOf(s).count = workers;
  popStep(s, 100, 0.001, false);
  return s;
}

const OPEN: Venue = { kiosk: true, labWorkers: 2 };

function sell(s: GameState, sec: number, budget = 100) {
  let house = 0;
  let tax = 0;
  for (let t = 0; t < sec; t++) {
    popStep(s, budget, 1, false);
    tax += popOf(s).tax ?? 0;
    house += lotteryStep(s, 1, t, OPEN);
  }
  return { house, tax };
}

const constant = (x: number) => () => x;

describe('研究助成くじの売上', () => {
  it('既定のツリーにだけ賞品があり、旧ツリーではくじが売られない', () => {
    expect(hasLottery(newGame(1, DEFAULT_TREE))).toBe(true);
    const legacy = newGame(1, LEGACY);
    expect(hasLottery(legacy)).toBe(false);
    expect(lotteryStep(legacy, 1, 0, OPEN)).toBe(0);
  });

  it('煽らなければ Pop の貯金には手を付けず、くじも引かれない', () => {
    const s = staffed();
    const { house } = sell(s, 20);
    expect(house).toBe(0);
    expect(lotteryOf(s).pulls).toBe(0);
    expect(popOf(s).credits).toBeGreaterThan(0);
  });

  it('煽った割合だけ賃金がくじに回り、その一部が胴元の取り分として戻る', () => {
    const s = staffed();
    lotteryOf(s).hype = 0.5;
    popOf(s).credits = 1000;
    const before = popOf(s).credits;
    const house = lotteryStep(s, 1, 0, OPEN);
    const bet = 0.5 * 2 * popWagePerSecond(s);
    expect(betPerSecond(s, OPEN)).toBeCloseTo(bet);
    expect(popOf(s).credits).toBeCloseTo(before - bet);
    expect(house).toBeCloseTo(bet * LOTTERY.houseCut);
  });

  it('くじ売り場が稼働していなければ、煽っても売れない', () => {
    const s = staffed();
    lotteryOf(s).hype = 1;
    popOf(s).credits = 1000;
    expect(lotteryStep(s, 1, 0, CLOSED)).toBe(0);
    expect(popOf(s).credits).toBe(1000);
    expect(effectiveHype(s, CLOSED)).toBe(0);
  });

  it('煽れるのは「射幸心の研究」の段で決まる上限まで', () => {
    const s = staffed();
    lotteryOf(s).hype = 1;
    s.tech = { ...s.tech, hype: 0 };
    expect(hypeCap(s)).toBe(0);
    expect(effectiveHype(s, OPEN)).toBe(0);
    s.tech = { ...s.tech, hype: 3 };
    expect(hypeCap(s)).toBeCloseTo(0.3);
    expect(effectiveHype(s, OPEN)).toBeCloseTo(0.3);
    lotteryOf(s).hype = 0.2;
    expect(effectiveHype(s, OPEN)).toBeCloseTo(0.2);
  });

  it('貯金が尽きた Pop はそれ以上賭けられない', () => {
    const s = staffed();
    lotteryOf(s).hype = 1;
    popOf(s).credits = 0.1;
    lotteryStep(s, 1, 0, OPEN);
    expect(popOf(s).credits).toBe(0);
    expect(lotteryOf(s).fund).toBeCloseTo(0.1);
  });

  it('余った貯金だけを賭けさせるなら税収は減らず、煽りすぎると食費が削られて税収が落ちる', () => {
    expect(savingsOnlyHype()).toBeCloseTo(1 - POP.consumptionPerSecond / POP.wagePerSecond);
    const taxAt = (hype: number) => {
      const s = staffed();
      lotteryOf(s).hype = hype;
      return sell(s, 120).tax;
    };
    const honest = taxAt(0);
    expect(taxAt(0.1)).toBeCloseTo(honest, 0);
    expect(taxAt(1)).toBeLessThan(honest / 2);
  });

  it('余った貯金だけなら上の空は出ず、煽りすぎると食費を払えない Pop が上の空になって設備の足を引く', () => {
    const careful = staffed();
    lotteryOf(careful).hype = 0.1;
    sell(careful, 60);
    expect(distractedWorkers(popOf(careful))).toBe(0);
    const reckless = staffed();
    lotteryOf(reckless).hype = 1;
    sell(reckless, 60);
    const p = popOf(reckless);
    expect(distractedWorkers(p)).toBeGreaterThan(0);
    expect(deviants(p)).toBe(distractedWorkers(p));
    expect(betPerSecond(reckless, OPEN)).toBeCloseTo(2 * popWagePerSecond(reckless));
  });

  it('食費の税よりも胴元の取り分のほうが小さい', () => {
    expect(evalTerms(creditValueTerms())).toBeLessThan(evalTerms(foodValueTerms()));
  });

  it('同じ世代で引くほど値上がりし、次の世代では元に戻る', () => {
    const s = staffed();
    const first = ticketPrice(s);
    pull(s, 0);
    expect(ticketPrice(s)).toBeCloseTo(first * LOTTERY.priceGrowth);
    ascend(s);
    expect(lotteryOf(s).pullsThisGen).toBe(0);
    expect(lotteryOf(s).pulls).toBe(1);
  });

  it('値段が貯まるたびに 1 回引かれる', () => {
    const s = staffed();
    const l = lotteryOf(s);
    l.hype = 1;
    l.fund = ticketPrice(s) * (1 + LOTTERY.priceGrowth) + 0.01;
    popOf(s).credits = 0;
    lotteryStep(s, 0.001, 0, OPEN);
    expect(l.pulls).toBe(2);
    expect(l.review).toHaveLength(2);
  });
});

describe('矢印のレアリティ', () => {
  it('排出率は合わせて 1 で、矢印が多いほど出にくい', () => {
    const { 1: a, 2: b, 3: c } = LOTTERY.odds;
    expect(a + b + c).toBeCloseTo(1);
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(c);
  });

  it('↑↑↑ だけが永続で、それ以外はこの世代かぎり', () => {
    for (const n of prizes(newGame(1, DEFAULT_TREE)))
      if (n.id !== DIAGONAL_FIND) expect(n.scope, n.id).toBe(n.rarity === 3 ? 'permanent' : 'gen');
  });

  it('引いた乱数に応じた等級が出る', () => {
    const s = staffed();
    expect(drawOrdinary(s, constant(0)).rarity).toBe(3);
    expect(drawOrdinary(s, constant(0.1)).rarity).toBe(2);
    expect(drawOrdinary(s, constant(0.99)).rarity).toBe(1);
  });

  it('まだ建てられない施設に効く賞品は出ない', () => {
    const s = staffed();
    for (let i = 0; i < 50; i++)
      expect(drawOrdinary(s, constant(i / 50)).id).not.toMatch(/lot-(runup|rotation|core)/);
  });

  it('矢印が多いほど査読に時間がかかる', () => {
    const s = staffed();
    const at = (id: string) => reviewSeconds(requireValue(nodeById(s, id)));
    expect(at('lot-teeth')).toBeLessThan(at('lot-rumor'));
    expect(at('lot-rumor')).toBeLessThan(at('lot-revelation'));
  });
});

describe('対角線天井', () => {
  it('通算 10 回ごとに天井が来る', () => {
    const s = staffed();
    const l = lotteryOf(s);
    expect(pullsUntilDiagonal(l)).toBe(LOTTERY.pityEvery);
    l.pulls = LOTTERY.pityEvery - 1;
    expect(nextPullIsDiagonal(l)).toBe(true);
    expect(pullsUntilDiagonal(l)).toBe(1);
  });

  it('天井ではそれまでに出たどれとも違う成果が出る', () => {
    const s = staffed();
    const l = lotteryOf(s);
    l.drawn = prizes(s)
      .filter((n) => n.id !== 'lot-gusher')
      .map((n) => n.id);
    expect(drawDiagonal(s, constant(0.5)).id).toBe('lot-gusher');
  });

  it('すべて出尽くしたら、効果のない「対角線上の新発見」が出る', () => {
    const s = staffed();
    lotteryOf(s).drawn = prizes(s).map((n) => n.id);
    const n = drawDiagonal(s, constant(0.5));
    expect(n.id).toBe(DIAGONAL_FIND);
    expect(n.effects).toEqual([]);
  });

  it('10 回目の抽選が天井として扱われる', () => {
    const s = staffed();
    const l = lotteryOf(s);
    l.pulls = LOTTERY.pityEvery - 1;
    l.drawn = prizes(s).map((n) => n.id);
    expect(pull(s, 0).id).toBe(DIAGONAL_FIND);
  });
});

describe('査読と再現実験', () => {
  it('当たっても査読が終わるまで効かない', () => {
    const s = staffed();
    const n = requireValue(nodeById(s, 'lot-rumor'));
    lotteryOf(s).review.push({ ticket: 1, id: n.id, left: 10, total: 10 });
    const base = stat(s, 'baseSupply');
    reviewStep(s, 9, 0, OPEN);
    expect(stat(s, 'baseSupply')).toBe(base);
    const events: { text: string }[] = [];
    reviewStep(s, 1, 0, OPEN, events);
    const [effect] = n.effects;
    expect(stat(s, 'baseSupply')).toBe(base + (effect.kind === 'add' ? effect.by : NaN));
    expect(events[0].text).toMatch(/査読通過/);
  });

  it('外部の査読者に、研究所で働く労働者の数だけ査読者が加わる', () => {
    const s = staffed();
    const l = lotteryOf(s);
    const lab = { kiosk: false, labWorkers: 2 };
    expect(reviewers(CLOSED)).toBe(LOTTERY.baseReviewers);
    expect(reviewers(lab)).toBe(LOTTERY.baseReviewers + 2);
    for (let i = 0; i <= reviewers(lab); i++)
      l.review.push({ ticket: i, id: 'lot-slowburn', left: 10, total: 10 });
    reviewStep(s, 4, 0, lab);
    expect(l.review.map((p) => p.left)).toEqual([...Array<number>(reviewers(lab)).fill(6), 10]);
  });

  it('同じ成果がかぶると再現性が確認されて段が上がる', () => {
    const s = staffed();
    const l = lotteryOf(s);
    l.review.push(
      { ticket: 3, id: 'lot-slowburn', left: 1, total: 1 },
      { ticket: 4, id: 'lot-slowburn', left: 1, total: 1 },
    );
    const events: { text: string }[] = [];
    reviewStep(s, 1, 0, OPEN, events);
    expect(techLevel(s, 'lot-slowburn')).toBe(2);
    expect(events.map((e) => e.text)).toEqual([
      '査読通過：燃えにくい偶然',
      '再現性が確認された：燃えにくい偶然 Lv2',
    ]);
  });

  it('昇天すると、この世代かぎりの成果は査読中のものも失効し、↑↑↑ は残る', () => {
    const s = staffed();
    const l = lotteryOf(s);
    s.tech = { ...s.tech, 'lot-slowburn': 1, 'lot-gusher': 1 };
    l.review.push(
      { ticket: 5, id: 'lot-rumor', left: 5, total: 5 },
      { ticket: 6, id: 'lot-revelation', left: 5, total: 5 },
    );
    ascend(s);
    expect(techLevel(s, 'lot-slowburn')).toBe(0);
    expect(techLevel(s, 'lot-gusher')).toBe(1);
    expect(l.review.map((p) => p.id)).toEqual(['lot-revelation']);
  });

  it('ゲームの進行では、建ったくじ売り場で売れ、手の空いた労働者が研究所で査読者になる', () => {
    const s = staffed(2);
    s.unlocked.push('kiosk', 'lab');
    lotteryOf(s).hype = 1;
    popOf(s).credits = 10_000;
    const run = (sec: number) => {
      for (let t = 0; t < sec * 4; t++) step(s, 0.25);
    };
    run(60);
    expect(lotteryOf(s).pulls).toBe(0);
    const kiosk = requireValue(place(s, 'kiosk', { q: 7, r: 2 }, pose()));
    Object.assign(kiosk, { built: true, progress: kiosk.cost });
    run(60);
    expect(derive(s).venue.kiosk).toBe(true);
    expect(lotteryOf(s).pulls).toBeGreaterThan(0);
    const lab = requireValue(place(s, 'lab', { q: 9, r: 2 }, pose()));
    Object.assign(lab, { built: true, progress: lab.cost });
    step(s, 0.25);
    expect(derive(s).venue.labWorkers).toBe(0);
    popOf(s).count = 5;
    step(s, 0.25);
    expect(derive(s).venue.labWorkers).toBe(2);
  });
});

describe('当たりごとの排出率', () => {
  it('引ける当たりの排出率を足すと 1 になり、対角線上の新発見は通常の抽選では出ない', () => {
    const s = staffed(2);
    const odds = prizes(s).map((n) => prizeOdds(s, n));
    expect(odds.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    expect(prizeOdds(s, requireValue(nodeById(s, DIAGONAL_FIND)))).toBe(0);
  });
});

describe('「そろそろ出る」メーター', () => {
  it('↑↑↑ が出ないほど確信が高まり、出ると冷める', () => {
    const s = staffed();
    const l = lotteryOf(s);
    expect(belief(l)).toBe(0);
    let rarity = pull(s, 0).rarity;
    while (rarity !== 3) {
      expect(belief(l)).toBeCloseTo(1 - LOTTERY.beliefBase ** l.dry);
      rarity = pull(s, 0).rarity;
    }
    expect(belief(l)).toBe(0);
  });

  it('確信がどれだけ高くても排出は変わらない', () => {
    const s = staffed();
    const l = lotteryOf(s);
    const draws = (dry: number) => {
      l.dry = dry;
      return Array.from({ length: 30 }, (_, i) => drawOrdinary(s, constant(i / 30)).id);
    };
    expect(draws(500)).toEqual(draws(0));
  });
});
