import { describe, expect, it } from 'vitest';
import { num } from '../src/core/big';
import { pose } from '../src/core/defs';
import { evalGraph } from '../src/core/graph';
import type { Hex } from '../src/core/hex';
import {
  birthPoolCapacity,
  birthPoolDepositPerSecond,
  laborOf,
  laborPower,
  POP,
  POP_BUFF,
  popConsumptionPerSecond,
  popOf,
  popStep,
  popWagePerSecond,
  slotCount,
  workersOf,
} from '../src/core/pop';
import {
  ascend,
  BALANCE,
  type Building,
  derive,
  type GameState,
  lawMap,
  makeBottle,
  newGame,
  peekState,
  place,
  placePath,
  remove,
  step,
  xfactor,
} from '../src/core/sim';
import { stat } from '../src/core/tech';
import { sig, textOf } from '../src/html';
import { requireValue } from '../src/required';
import { facilityStats, powerTip } from '../src/stats';
import { fixLayout } from './bot';
import { text } from './react-markup';

const at = (q: number, r = 0): Hex => ({ q, r });
const row = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => at(a + i));

function game(linked = true): GameState {
  const s = newGame(1);
  fixLayout(s);
  s.unlocked = ['bigx', 'smallx', 'splitter', 'generator', 'merge', 'iterator'];
  if (linked) placePath(s, row(0, 15), 'm');
  return s;
}

function put(s: GameState, type: Building['type'], h: Hex): Building {
  const b = requireValue(place(s, type, h, pose()));
  b.built = true;
  b.progress = b.cost;
  return b;
}

function run(s: GameState, sec: number, dt = 0.25) {
  for (let t = 0; t < sec; t += dt) step(s, dt);
}

describe('Pop の誕生', () => {
  it.each([1, 4, 7])('第%i世代の消費・賃金・誕生プールは世代の費用倍率で増える', (gen) => {
    const s = game();
    s.gen = gen;
    const scale = stat(s, 'costGen') ** (gen - 1);
    expect(popConsumptionPerSecond(s)).toBeCloseTo(POP.consumptionPerSecond * scale);
    expect(popWagePerSecond(s)).toBeCloseTo(POP.wagePerSecond * scale);
    expect(popWagePerSecond(s)).toBeGreaterThan(popConsumptionPerSecond(s));
    expect(birthPoolDepositPerSecond(s)).toBeCloseTo(POP.feedPerSecond * scale);
    expect(birthPoolCapacity(s, 2)).toBeCloseTo(
      POP.initialPoolSize * POP.poolGrowthFactor ** 2 * scale,
    );
  });

  it('物質が具現化装置に届いている間だけ生まれる', () => {
    const s = game();
    expect(derive(s).linked).toBe(true);
    run(s, POP.initialPoolSize / POP.feedPerSecond + 2);
    expect(popOf(s).count).toBe(1);
    const cut = game(false);
    run(cut, 60);
    expect(popOf(cut).count).toBe(0);
    expect(popOf(cut).pool).toBe(0);
  });

  it('プールは人数に応じて指数的に大きくなる', () => {
    const s = game();
    expect(birthPoolCapacity(s, 0)).toBe(POP.initialPoolSize);
    expect(birthPoolCapacity(s, 3) / birthPoolCapacity(s, 2)).toBeCloseTo(POP.poolGrowthFactor);
  });

  it('1回で何度も満杯を超えたら、その回数だけ生まれ、はみ出た分は繰り越す', () => {
    const s = game();
    const r = popStep(s, 1e6, 1000, true);
    let left = 1000 * POP.feedPerSecond;
    let n = 0;
    while (left >= birthPoolCapacity(s, n)) left -= birthPoolCapacity(s, n++);
    expect(r.born).toBe(n);
    expect(n).toBeGreaterThan(1);
    expect(popOf(s).count).toBe(n);
    expect(popOf(s).pool).toBeCloseTo(left);
  });

  it('アセンドでも詰め直しでも、Pop は持ち越さない', () => {
    for (const sub of [false, true]) {
      const s = game();
      Object.assign(popOf(s), { count: 5, pool: 10, credits: 3 });
      ascend(s, sub);
      expect(popOf(s)).toMatchObject({ count: 0, pool: 0, credits: 0 });
    }
  });
});

describe('雇用', () => {
  it('特異点・具現化装置・建設中の設備には雇用せず、完成したマスに雇用する', () => {
    const s = game(false);
    expect(slotCount(s)).toBe(0);
    const building = requireValue(place(s, 'bigx', at(3, 2), pose()));
    popOf(s).count = 3;
    popStep(s, 100, 1, false);
    expect(popOf(s).jobs).toEqual({});
    building.built = true;
    popStep(s, 100, 1, false);
    expect(slotCount(s)).toBe(3 * POP.slotsPerCell);
    expect(workersOf(s)).toHaveLength(3);
    expect(workersOf(s).every((worker) => worker.buildingId === building.id)).toBe(true);
  });

  it('設備のマスごとにスロットがあり、建設順に埋まる。撤去すると暇になる', () => {
    const s = game(false);
    const a = put(s, 'bigx', at(3, 2));
    const b = put(s, 'smallx', at(8, 2));
    expect(slotCount(s)).toBe(4);
    popOf(s).count = 2;
    popStep(s, 100, 1, false);
    expect(laborOf(s).get(a.id)).toEqual({ workingCount: 2, deviantCount: 0 });
    expect(laborOf(s).has(b.id)).toBe(false);
    popOf(s).count = 4;
    popStep(s, 100, 1, false);
    expect(laborOf(s).get(b.id)).toEqual({ workingCount: 1, deviantCount: 0 });
    remove(s, at(3, 2));
    popStep(s, 100, 1, false);
    expect(laborOf(s).get(b.id)).toEqual({ workingCount: 1, deviantCount: 0 });
    expect(laborOf(s).has(a.id)).toBe(false);
  });

  it('バフが効く設備から先に埋まり、よりよいスロットが空けば移る', () => {
    const s = game(false);
    const sp = put(s, 'splitter', at(3, 2));
    popOf(s).count = 2;
    popStep(s, 100, 1, false);
    expect(laborOf(s).get(sp.id)).toEqual({ workingCount: 1, deviantCount: 0 });
    const x = put(s, 'smallx', at(8, 2));
    popStep(s, 100, 1, false);
    expect(laborOf(s).get(x.id)).toEqual({ workingCount: 1, deviantCount: 0 });
    expect(laborOf(s).get(sp.id)).toEqual({ workingCount: 1, deviantCount: 0 });
    popOf(s).count = 1;
    popStep(s, 100, 1, false);
    expect(laborOf(s).get(x.id)).toEqual({ workingCount: 1, deviantCount: 0 });
    expect(laborOf(s).has(sp.id)).toBe(false);
  });

  it('労働者は倍積の倍率を上げる', () => {
    const s = game();
    remove(s, at(5));
    remove(s, at(6));
    remove(s, at(7));
    const b = put(s, 'bigx', at(5));
    placePath(s, row(6, 15), 'm');
    const before = derive(s);
    const i = before.nodeIds.indexOf(b.id);
    expect(before.graph.nodes[i].boost).toBeUndefined();
    popOf(s).count = 3;
    popStep(s, 100, 1, true);
    const d = derive(s);
    expect(d.graph.nodes[i].boost).toBeCloseTo(1 + 3 * requireValue(POP_BUFF.bigx));
    const context = { laws: lawMap(s), xfactor: xfactor(s) };
    expect(evalGraph(d.graph, num(100), context).gate.h).toBeGreaterThan(
      evalGraph(before.graph, num(100), context).gate.h,
    );
  });

  it.each([1, 4, 7])('第%i世代でも、発電と税収だけでは労働者自身の消費を賄えない', (gen) => {
    const s = game();
    s.gen = gen;
    const netConsumption = popConsumptionPerSecond(s) * (1 - POP.taxRate);
    for (const type of ['generator', 'bottle'] as const) {
      const addedPower = laborPower(s, type, { workingCount: 1, deviantCount: 0 }, 1);
      expect(addedPower).toBeGreaterThan(0);
      expect(addedPower).toBeLessThan(netConsumption);
    }
    expect(popConsumptionPerSecond(s)).toBeGreaterThan(0);
  });
});

describe('反物質の受け取りと飢え', () => {
  it('給付を先に払い、残額の範囲で誕生プールへ積み立てる', () => {
    const s = game();
    const p = popOf(s);
    p.count = 2;
    const consumption = 2 * popConsumptionPerSecond(s);
    const deposit = birthPoolDepositPerSecond(s) / 2;
    const result = popStep(s, consumption + deposit, 1, true);
    expect(p.fed).toBe(2);
    expect(p.pool).toBeCloseTo(deposit);
    expect(p.tax).toBe(0);
    expect(result.budget).toBeCloseTo(0);
    expect(result.born).toBe(0);
  });

  it('受け取れる人数が増えると短い飢餓待ちから解消し、全員が回復すると待ち時間をリセットする', () => {
    const s = game(false);
    const p = popOf(s);
    p.count = 4;
    p.hungry = [20, 10, 5];
    popStep(s, 2 * popConsumptionPerSecond(s), 1, false);
    expect(p.hungry).toEqual([21, 11]);
    popStep(s, 4 * popConsumptionPerSecond(s), 1, false);
    expect(p.hungry).toEqual([]);
    popStep(s, popConsumptionPerSecond(s), 1, false);
    expect(p.hungry).toEqual([1, 1, 1]);
  });

  it('Pop の消費は維持費のあとに差し引かれ、不足に数えない', () => {
    const s = game();
    popOf(s).count = 1000;
    const d = step(s, 0.25);
    expect(d.shortage).toBe(0);
    expect(s.buildings.some((b) => b.autoStop)).toBe(false);
    expect(popOf(s).fed).toBeLessThan(1000);
  });

  it('雇われている Pop が先に受け取り、受け取れなければ異端者になる', () => {
    const s = game(false);
    const b = put(s, 'bigx', at(3, 2));
    popOf(s).count = 5;
    popStep(s, 2 * popConsumptionPerSecond(s), 1, false);
    expect(popOf(s).fed).toBe(2);
    expect(laborOf(s).get(b.id)).toEqual({ workingCount: 2, deviantCount: 1 });
    popStep(s, 5 * popConsumptionPerSecond(s), 1, false);
    expect(laborOf(s).get(b.id)).toEqual({ workingCount: 3, deviantCount: 0 });
  });

  it('マスごとの労働者：異端者は後ろのスロットから、後ろほど早く飢える', () => {
    const s = game(false);
    const b = put(s, 'bigx', at(3, 2));
    popOf(s).count = 5;
    popStep(s, popConsumptionPerSecond(s), 1, false);
    popStep(s, popConsumptionPerSecond(s), 1, false);
    popOf(s).hungry = [20, 15, 12, 6];
    const ws = workersOf(s);
    expect(ws.map((w) => w.buildingId)).toEqual([b.id, b.id, b.id]);
    expect(new Set(ws.map((w) => w.cellKey)).size).toBe(3);
    expect(ws.map((w) => w.isDeviant)).toEqual([false, true, true]);
    expect(ws.map((w) => w.starvationProgress)).toEqual([
      0,
      6 / POP.starvationSeconds,
      12 / POP.starvationSeconds,
    ]);
    expect(laborOf(s, undefined, ws).get(b.id)).toEqual({ workingCount: 1, deviantCount: 2 });
  });

  it('飢餓の制限時間まで受け取れないと飢えて消え、その間プールはたまらない', () => {
    const s = game();
    popOf(s).count = 3;
    let starved = 0;
    for (let t = 0; t < POP.starvationSeconds - 1; t++)
      starved += popStep(s, popConsumptionPerSecond(s), 1, true).starved;
    expect(starved).toBe(0);
    expect(popOf(s).pool).toBe(0);
    for (let t = 0; t < 2; t++) starved += popStep(s, popConsumptionPerSecond(s), 1, true).starved;
    expect(starved).toBe(2);
    expect(popOf(s).count).toBe(1);
  });

  it('クレジットで買った分の一部は予算に戻る', () => {
    const s = game(false);
    put(s, 'bigx', at(3, 2));
    const p = popOf(s);
    p.count = 2;
    popStep(s, 100, 1, false);
    expect(p.credits).toBeCloseTo(2 * POP.wagePerSecond);
    const r = popStep(s, 100, 1, false);
    expect(r.budget).toBeCloseTo(100 - 2 * POP.consumptionPerSecond * (1 - POP.taxRate));
    const idle = game(false);
    popOf(idle).count = 2;
    popOf(idle).credits = 0;
    expect(popStep(idle, 100, 1, false).budget).toBeCloseTo(100 - 2 * POP.consumptionPerSecond);
  });
});

describe('瓶詰め', () => {
  it('瓶の維持費には、詰めた時点の Pop の消費が入る', () => {
    const s = game();
    const base = makeBottle(s, true).upkeep;
    popOf(s).count = 4;
    expect(makeBottle(s, true).upkeep - base).toBeCloseTo(
      4 * popConsumptionPerSecond(s) * BALANCE.bottleUpkeep,
    );
  });

  it('詰めた時点の状態と労働者の配置を残し、あとから覗ける', () => {
    const s = game(false);
    const a = put(s, 'bigx', at(3, 2));
    put(s, 'smallx', at(8, 2));
    popOf(s).count = 2;
    popStep(s, 100, 1, false);
    const before = derive(s).labor.get(a.id);
    s.wellType = (s.wellType + 1) % 4;
    const well = s.wellType;
    const bottle = ascend(s, true);
    expect(s.buildings.some((b) => b.id === a.id && b.type === 'bigx')).toBe(false);
    const fs = requireValue(peekState(s, bottle));
    expect(fs.bottles).toBe(s.bottles);
    expect(fs.pop?.count).toBe(2);
    expect(fs.wellType).toBe(well);
    expect(s.wellType).not.toBe(well);
    expect(derive(fs).labor.get(a.id)).toEqual(before);
    requireValue(fs.pop).count = 0;
    expect(bottle.snap?.pop?.count).toBe(2);
  });
});

describe('ツールチップ', () => {
  it('労働者のバフは、効く値の内訳に1行として入る', () => {
    const s = game(false);
    const b = put(s, 'bigx', at(3, 2));
    popOf(s).count = 3;
    popStep(s, 100, 1, false);
    const d = derive(s);
    const stats = facilityStats(s, d, b);
    const rate = requireValue(stats.find((x) => x.label === '倍率'));
    expect(rate.value).toBe(`×${sig(xfactor(s) * (1 + 3 * requireValue(POP_BUFF.bigx)))}`);
    expect(text(rate.lines)).toContain('労働者 3 人');
    expect(textOf(requireValue(stats.find((x) => x.label === '労働者')).value)).toBe('3 / 3 人');
  });

  it('税収は供給に入れず、Pop の正味の消費から引く', () => {
    const s = game(false);
    put(s, 'bigx', at(3, 2));
    popOf(s).count = 2;
    popStep(s, 100, 1, false);
    popStep(s, 100, 1, false);
    const d = derive(s);
    expect(d.popTax).toBeCloseTo(2 * POP.consumptionPerSecond * POP.taxRate);
    const tip = text(powerTip(s, d));
    expect(tip).not.toContain('税収（Pop の購入）');
    expect(tip).toContain(`供給 ${d.supply.toFixed(1)} /秒`);
    expect(tip).toContain(`Pop の消費 ${(d.popDemand - d.popTax).toFixed(1)} /秒`);
    expect(tip).toContain(`税収 −${d.popTax.toFixed(1)} /秒`);
  });
});
