import { describe, expect, it } from 'vitest';
import { num, ZERO } from '../src/core/big';
import {
  costOf,
  derive,
  gateTerms,
  generatorTerms,
  genUtilization,
  iterRateTerms,
  makeBottle,
  newGame,
  place,
  remove,
  stalledUpstream,
  step,
  utilization,
} from '../src/core/sim';
import { stat, statFactors } from '../src/core/tech';
import { evalTerms } from '../src/core/terms';
import { V1, V2_WARM } from '../src/core/trees';
import { buildCostLines, facilityStats, powerTip, termLines } from '../src/stats';

const text = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

// 特異点 → 倍積 → 具現化装置を直結する
function line(tree = V1) {
  const s = newGame(3, tree);
  s.unlocked.push('smallx', 'generator', 'iterator', 'accel', 'burner', 'splitter');
  const cells: typeof s.terrain.cells = {};
  for (let r = -4; r <= 4; r++)
    for (let q = -2; q <= 15; q++) cells[`${q},${r}`] = { terrain: 'plain' };
  s.terrain = { shape: 'continent', cells, gate: { q: 2, r: 0 } };
  for (const b of s.buildings) {
    if (b.type === 'well') Object.assign(b, { q: 0, r: 0, rot: 0 });
    if (b.type === 'gate') Object.assign(b, { q: 2, r: 0, rot: 0 });
  }
  const x = place(s, 'smallx', { q: 1, r: 0 }, 0)!;
  x.built = true;
  return { s, x };
}
const stats = (s: Parameters<typeof derive>[0], id: number) => {
  const b = s.buildings.find((q) => q.id === id)!;
  return new Map(facilityStats(s, derive(s), b).map((st) => [text(st.label).trim(), st]));
};

describe('値の内訳', () => {
  it('順に足す・掛ける・頭打ちにする', () => {
    expect(
      evalTerms([
        { label: '', op: 'base', value: 2 },
        { label: '', op: 'add', value: 3 },
        { label: '', op: 'mul', value: 4 },
        { label: '', op: 'cap', value: 15 },
      ]),
    ).toBe(15);
  });
  it('係数を項に分けても積は変わらない', () => {
    const { s } = line();
    s.tech = { core: 3, rotation: 2, overdrive: 1 };
    const f = statFactors(s, 'ratedGenerator', 'mul');
    expect(f.map((t) => t.label)).toEqual(['炉心の強化 3段']);
    expect(f[0].value).toBeCloseTo(stat(s, 'ratedGenerator'));
    expect(evalTerms(iterRateTerms(s, 2))).toBeCloseTo(0.5 * 1.25 ** 2 * 2 * 2);
  });
  it('値を変えない項は出さない', () => {
    const t = termLines([
      { label: '基本', op: 'base', value: 1 },
      { label: 'なし', op: 'mul', value: 1 },
      { label: 'ゼロ', op: 'add', value: 0 },
      { label: '半分', op: 'mul', value: 0.5, pct: true },
    ]);
    expect(t.map(text)).toHaveLength(2);
    expect(t[1]).toContain('bad');
    expect(text(t[1])).toContain('×50%');
  });
});

describe('設備の表示', () => {
  it('具現化装置の稼働率と生成の内訳が、実際の生成と合う', () => {
    const { s, x } = line();
    const gate = s.buildings.find((b) => b.type === 'gate')!;
    const d = derive(s);
    expect(d.linked).toBe(true);
    const u = utilization(s.gen, d.gateProbe);
    expect(u).toBeGreaterThan(0);
    expect(u).toBeLessThan(1);
    expect(d.breakdown.gate).toBeCloseTo(evalTerms(gateTerms(s, u)));
    expect(stats(s, gate.id).get('稼働率')!.lines.length).toBeGreaterThan(1);
    // 止まった設備は素通しになり、稼働率が下がる理由として出る
    x.autoStop = true;
    const d2 = derive(s);
    expect(d2.breakdown.gate).toBeLessThan(d.breakdown.gate);
    expect(stalledUpstream(s, d2, gate.id)).toEqual([x]);
    expect(text(stats(s, gate.id).get('上流の素通し')!.lines.join(''))).toContain('反物質不足');
    expect(text(stats(s, x.id).get('倍率')!.value)).toContain('×1');
  });
  it('対消滅炉の生成の内訳が、実際の生成と合う', () => {
    const { s } = line();
    const g = place(s, 'generator', { q: 6, r: 0 }, 0)!;
    g.built = true;
    s.tech = { core: 2 };
    expect(derive(s).genPower.get(g.id)).toBeCloseTo(0);
    expect(evalTerms(generatorTerms(s, genUtilization(1, num(1e9))))).toBeCloseTo(9 * 1.2 ** 2);
    expect(genUtilization(1, ZERO)).toBe(0);
    expect(text(stats(s, g.id).get('反物質生成')!.lines.join(''))).toContain('炉心の強化 2段');
  });
  it('再帰的リアクターの速さと維持費は、ドックの瓶と停止を反映する', () => {
    const { s } = line();
    s.unlocked.push('bottle');
    s.bottles.push({ ...makeBottle(s, false), id: 1, upkeep: 2, power: 4 });
    const it = place(s, 'iterator', { q: 6, r: 0 }, 0)!;
    it.built = true;
    s.tech = { overdrive: 1 };
    // 瓶がなければ回らない
    expect(text(stats(s, it.id).get('回る速さ')!.value)).toContain('+0 /秒');
    expect(text(stats(s, it.id).get('ドック')!.value)).toContain('瓶がない');
    const bottle = place(s, 'bottle', { q: 7, r: -1 }, 0, 1)!;
    bottle.built = true;
    expect(derive(s).docks.get(it.id)?.live).toBe(true);
    const st = stats(s, it.id);
    expect(text(st.get('回る速さ')!.value)).toContain('+1 /秒');
    expect(text(st.get('維持費')!.lines.join(''))).toMatch(/過給 ×2 .*瓶 #1 \+2/);
    expect(text(st.get('ドック')!.value)).toContain('瓶 #1');
    // 挿した瓶は発電せず、維持費はリアクターが払う
    const bs = stats(s, bottle.id);
    expect(bs.has('反物質生成')).toBe(false);
    expect(text(bs.get('維持費')!.value)).toContain('0.0');
    expect(text(bs.get('維持費')!.lines.join(''))).toContain('リアクターが払う');
    expect(text(bs.get('ドック')!.value)).toContain('再帰的リアクター');
    it.manualStop = true;
    expect(text(stats(s, it.id).get('回る速さ')!.value)).toContain('+0 /秒');
  });
  it('上流の瓶のないリアクターが、素通しの理由に出る', () => {
    const { s, x } = line();
    const gate = s.buildings.find((b) => b.type === 'gate')!;
    remove(s, x);
    Object.assign(gate, { q: 3, r: 0 });
    place(s, 'iterator', { q: 1, r: 0 }, 0)!.built = true;
    expect(derive(s).linked).toBe(true);
    expect(text(stats(s, gate.id).get('上流の素通し')!.lines.join(''))).toContain('ドックの瓶');
  });
  it('止まっているテクノロジーが、読み取りの上限の理由に出る', () => {
    const { s } = line(V2_WARM);
    const b = place(s, 'burner', { q: 6, r: 0 }, 0)!;
    b.built = true;
    s.tech = { tower: 1 };
    s.techOff = ['tower'];
    const t = text(stats(s, b.id).get('読み取りの上限')!.lines.join(''));
    expect(t).toContain('塔の読み取り 反物質不足で停止中');
  });
  it('建設費の内訳', () => {
    const { s } = line();
    expect(costOf(s, 'smallx', null).build).toBe(90);
    expect(text(buildCostLines(s, 'smallx', null))).toContain('設置済み 1台 ×2');
    expect(buildCostLines(s, 'generator', null)).toBe('');
  });
  it('上部バーの内訳はどの状態でも作れる', () => {
    const { s } = line();
    expect(text(powerTip(s, step(s, 0.1)))).toContain('稼働率');
  });
});
