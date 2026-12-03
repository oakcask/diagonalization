import { describe, expect, it } from 'vitest';
import { num, pow10, toNumber, ZERO } from '../src/core/big';
import { GOOGOLPLEX, GRAHAM, pose } from '../src/core/defs';
import { OMEGA } from '../src/core/law';
import {
  costOf,
  derive,
  generatorTerms,
  genUtilization,
  growthParts,
  iterRateTerms,
  makeBottle,
  newGame,
  place,
  remove,
  stalledUpstream,
  step,
} from '../src/core/sim';
import { researchCost, stat, statFactors } from '../src/core/tech';
import { evalTerms } from '../src/core/terms';
import { V1, V2_UP } from '../src/core/trees';
import { requireValue } from '../src/required';
import {
  buildCostLines,
  facilityStats,
  matterTip,
  powerTip,
  rateLabel,
  researchTip,
  techUpkeepTip,
  termLines,
} from '../src/stats';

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
  const x = requireValue(place(s, 'smallx', { q: 1, r: 0 }, pose()));
  x.built = true;
  return { s, x };
}
const stats = (s: Parameters<typeof derive>[0], id: number) => {
  const b = requireValue(s.buildings.find((q) => q.id === id));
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
    expect(f.map((t) => t.label)).toEqual(['次世代の炉心 × 3']);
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
    const gate = requireValue(s.buildings.find((b) => b.type === 'gate'));
    // 生成は届いた物質で決まる（対消滅炉と同じ）ので、特異点から少し流しておく
    s.wellCount = 10;
    const d = derive(s);
    expect(d.linked).toBe(true);
    const u = genUtilization(s.gen, d.gate);
    expect(u).toBeGreaterThan(0);
    expect(u).toBeLessThan(1);
    expect(d.breakdown.gate).toBeCloseTo(evalTerms(generatorTerms(s, u)));
    expect(requireValue(stats(s, gate.id).get('稼働率')).lines.length).toBeGreaterThan(1);
    // 止まった設備は素通しになり、稼働率が下がる理由として出る
    x.autoStop = true;
    const d2 = derive(s);
    expect(d2.breakdown.gate).toBeLessThan(d.breakdown.gate);
    expect(stalledUpstream(s, d2, gate.id)).toEqual([x]);
    expect(text(requireValue(stats(s, gate.id).get('上流の素通し')).lines.join(''))).toContain(
      '反物質不足',
    );
    expect(text(requireValue(stats(s, x.id).get('倍率')).value)).toContain('×1');
  });
  it('対消滅炉の生成の内訳が、実際の生成と合う', () => {
    const { s } = line();
    const g = requireValue(place(s, 'generator', { q: 6, r: 0 }, pose()));
    g.built = true;
    s.tech = { core: 2 };
    expect(derive(s).genPower.get(g.id)).toBeCloseTo(0);
    expect(evalTerms(generatorTerms(s, genUtilization(1, num(1e9))))).toBeCloseTo(9 * 1.2 ** 2);
    expect(genUtilization(1, ZERO)).toBe(0);
    expect(text(requireValue(stats(s, g.id).get('反物質生成')).lines.join(''))).toContain(
      '次世代の炉心 × 2',
    );
  });
  it('再帰的リアクターの速さと維持費は、ドックの瓶と停止を反映する', () => {
    const { s } = line();
    s.unlocked.push('bottle');
    s.bottles.push({ ...makeBottle(s, false), id: 1, upkeep: 2, power: 4 });
    const it = requireValue(place(s, 'iterator', { q: 6, r: 0 }, pose()));
    it.built = true;
    s.tech = { overdrive: 1 };
    // 瓶がなければ回らない
    expect(text(requireValue(stats(s, it.id).get('回る速さ')).value)).toContain('+0 /秒');
    expect(text(requireValue(stats(s, it.id).get('ドック')).value)).toContain('瓶がない');
    const bottle = requireValue(place(s, 'bottle', { q: 7, r: -1 }, pose(), 1));
    bottle.built = true;
    expect(derive(s).docks.get(it.id)?.live).toBe(true);
    const st = stats(s, it.id);
    expect(text(requireValue(st.get('回る速さ')).value)).toContain('+1 /秒');
    expect(text(requireValue(st.get('維持費')).lines.join(''))).toMatch(
      /オーバードライブ ×2 .*瓶 #1 \+2/,
    );
    expect(text(requireValue(st.get('ドック')).value)).toContain('瓶 #1');
    // 挿した瓶は発電せず、維持費はリアクターが払う
    const bs = stats(s, bottle.id);
    expect(bs.has('反物質生成')).toBe(false);
    expect(text(requireValue(bs.get('維持費')).value)).toContain('0.0');
    expect(text(requireValue(bs.get('維持費')).lines.join(''))).toContain('リアクターが払う');
    expect(text(requireValue(bs.get('ドック')).value)).toContain('再帰的リアクター');
    expect(text(requireValue(bs.get('状態')).value)).toContain('リアクターの部品');
    expect(text(requireValue(bs.get('状態')).lines.join(''))).toContain('閉鎖');
    it.manualStop = true;
    expect(text(requireValue(stats(s, it.id).get('回る速さ')).value)).toContain('+0 /秒');
  });
  it('上流の瓶のないリアクターが、素通しの理由に出る', () => {
    const { s, x } = line();
    const gate = requireValue(s.buildings.find((b) => b.type === 'gate'));
    remove(s, x);
    Object.assign(gate, { q: 3, r: 0 });
    requireValue(place(s, 'iterator', { q: 1, r: 0 }, pose())).built = true;
    expect(derive(s).linked).toBe(true);
    expect(text(requireValue(stats(s, gate.id).get('上流の素通し')).lines.join(''))).toContain(
      'ドックの瓶',
    );
  });
  it('止まっているテクノロジーが、読み取りの上限の理由に出る', () => {
    const { s } = line(V2_UP);
    const b = requireValue(place(s, 'burner', { q: 6, r: 0 }, pose()));
    b.built = true;
    s.tech = { tower: 1 };
    s.techOff = ['tower'];
    const t = text(requireValue(stats(s, b.id).get('読み取りの上限')).lines.join(''));
    expect(t).toContain('多層スキャン 反物質不足で停止中');
  });
  it('建設費の内訳', () => {
    const { s } = line();
    expect(costOf(s, 'smallx', null).build).toBe(90);
    expect(text(buildCostLines(s, 'smallx', null))).toContain('設置済み × 1 ×2');
    expect(buildCostLines(s, 'generator', null)).toBe('');
  });
  it('素早い認可の割引が、量と割合で出る', () => {
    const { s, x } = line();
    s.buildings.push({ ...x, id: 9001 }, { ...x, id: 9002 });
    s.tech = { parallel: 2 };
    // 45 × 2³ = 360 → 45 × 1.81³ = 266.8
    expect(costOf(s, 'smallx', null).build).toBeCloseTo(45 * 1.81 ** 3);
    expect(text(buildCostLines(s, 'smallx', null))).toMatch(
      /266\.8 .*設置済み × 3 ×8 .*素早い認可 × 2 −93\.2（−26%）/,
    );
    // 1台目は割引がない
    expect(buildCostLines(s, 'generator', null)).toBe('');
  });
  it('研究の値段の内訳が、実際の値段と合う', () => {
    const { s } = line(V2_UP);
    s.gen = 3;
    s.tech = { teeth: 2, digits: 3 };
    for (const n of V2_UP.nodes.filter((x) => x.via === 'research'))
      for (const ahead of [0, 2]) {
        const { base, growth, rho = 1, genScale = 1, genFrom = 1 } = requireValue(n.cost);
        const lv = (s.tech[n.id] ?? 0) + ahead;
        const want = base * (growth === 'linear' ? lv + 1 : rho ** lv) * genScale ** (3 - genFrom);
        expect(researchCost(s, n, ahead), n.id).toBeCloseTo(want);
      }
    const node = (id: string) => requireValue(V2_UP.nodes.find((n) => n.id === id));
    const teeth = text(researchTip(s, node('teeth'), '増歯', 1));
    // (30 + 30×2 + 30) × 1.6² → 次の段は 30×1.6² 高い
    expect(teeth).toMatch(
      /Lv4 .*◈ 308 .*取得済み × 2 \+60 .*先にキューにある × 1 \+30 .*第3世代 ×2.56/,
    );
    expect(teeth).toMatch(/次の段（Lv5） ◈ 384 .*次の世代（Lv1 から） ◈ 123 /);
    const digits = text(researchTip(s, node('digits'), '桁', 0));
    expect(digits).toContain('取得済み × 3 ×8');
    // 永続で1段だけのものは、値段が動かない
    const tower = text(researchTip(s, node('tower'), '塔', 0));
    expect(tower).toContain('20000');
    expect(tower).not.toContain('次の');
    expect(text(techUpkeepTip(s, node('digits')))).toContain('取得済み × 3 ×3');
    // 最終世代では次の世代を出さない
    s.gen = 7;
    expect(text(researchTip(s, node('teeth'), '増歯', 0))).not.toContain('次の世代');
  });
  it('物質の伸びの内訳が、実際の1秒の伸びと合う', () => {
    const { s, x } = line();
    s.unlocked.push('bottle');
    s.wellCount = 20;
    s.bottles.push({ ...makeBottle(s, false), id: 1, law: { kind: 'shift', j: 1, d: 0.1 } });
    remove(s, x);
    const gate = requireValue(s.buildings.find((b) => b.type === 'gate'));
    Object.assign(gate, { q: 3, r: 0 });
    const it = requireValue(place(s, 'iterator', { q: 1, r: 0 }, pose()));
    requireValue(place(s, 'bottle', { q: 2, r: -1 }, pose(), 1)).built = true;
    it.built = true;
    it.count = 2;
    const d = derive(s);
    expect(d.linked).toBe(true);
    // φ_0（値そのもの）：x·10^(0.1n)。それぞれ1秒だけ進める
    const g = requireValue(growthParts(s, d, 0));
    const k = 10 ** 0.2;
    const r = 10 ** 0.05;
    expect(g.parts.map((p) => p.d)).toEqual([
      expect.closeTo(k, 6),
      expect.closeTo(20 * k * (r - 1), 6),
    ]);
    expect(g.total).toBeCloseTo(21 * k * r - 20 * k);
    expect(toNumber(step(s, 1).gate)).toBeCloseTo(20 * k + g.total);
    const t = text(matterTip(s, derive(s), { label: '速さ', title: '' }, 0));
    expect(t).toMatch(/流量の伸び.*再帰的リアクター（瓶 #1） \+.*特異点の湧き出し \+/);
    expect(t).toContain('同時に進む分');
    expect(t).toContain('リアクターの回る速さ');
    // 止めると寄与が消え、素通しの理由と、流量が下回っていることが出る
    it.manualStop = true;
    const d2 = derive(s);
    expect(requireValue(growthParts(s, d2, 0)).parts).toHaveLength(1);
    const t2 = text(matterTip(s, d2, { label: '速さ', title: '' }, null));
    expect(t2).toContain('手動停止');
    expect(t2).toContain('今の流量');
  });
  it('丸め誤差に埋もれる小さな伸びは、値を出さない', () => {
    const { s, x } = line();
    s.unlocked.push('bottle');
    s.wellCount = 20;
    s.bottles.push({ ...makeBottle(s, false), id: 1, law: { kind: 'shift', j: 1, d: 3e11 } });
    remove(s, x);
    const gate = requireValue(s.buildings.find((b) => b.type === 'gate'));
    Object.assign(gate, { q: 3, r: 0 });
    const it = requireValue(place(s, 'iterator', { q: 1, r: 0 }, pose()));
    requireValue(place(s, 'bottle', { q: 2, r: -1 }, pose(), 1)).built = true;
    it.built = true;
    it.count = 2;
    const d = derive(s);
    // φ_2 で特異点の寄与（×1.05）は浮動小数の差では測れない
    const g = requireValue(growthParts(s, d, 2));
    expect(g.parts.find((p) => p.tiny)).toEqual({ id: 1, d: 0, tiny: true });
    const t = text(matterTip(s, d, { label: '', title: '' }, 2));
    expect(t).toContain('特異点の湧き出し 測れないほど小さい');
  });
  it('1 にごく近い累乗は、今の値に対する倍率で表す', () => {
    const at = pow10(num(5.384e15)); // 10^10^15.7
    const d = (digits: number) => Math.log10(1 + digits / 5.384e15);
    expect(rateLabel(2, 1.37654e-9 * Math.LOG10E, at)).toMatch(/^×10\^7\.41e6 \/秒$/);
    expect(rateLabel(2, -1.37654e-9 * Math.LOG10E, at)).toMatch(/^÷10\^7\.41e6 \/秒$/);
    // 桁数の増え方そのものが大きいとき
    expect(rateLabel(2, d(1e13), at)).toBe('×10^10^13.0 /秒');
    // 累乗として読める速さと、測れない大きさの値は累乗のまま
    expect(rateLabel(2, Math.log10(1.5), at)).toBe('^1.50 /秒');
    expect(rateLabel(2, 1e-3, GRAHAM)).toMatch(/^\^1\.002/);
  });
  it('毎秒の変化がごく小さければ、1 進むのにかかる時間で表す', () => {
    expect(rateLabel(0, 0.5, num(3))).toBe('+0.50 /秒');
    expect(rateLabel(0, 1 / 30, num(3))).toBe('30秒ごとに +1');
    expect(rateLabel(0, -1 / 90, num(3))).toBe('1.5分ごとに −1');
    expect(rateLabel(1, 1 / (3 * 86400), num(3))).toBe('3日ごとに ×10');
    expect(rateLabel(1, -1 / 7200, num(3))).toBe('2時間ごとに ÷10');
    expect(rateLabel(2, 1e-9, GRAHAM)).toBe('32年ごとに ^10');
    expect(rateLabel(3, 1 / 600, GRAHAM)).toBe('10分ごとに 塔 +1段');
    expect(rateLabel(3, 2, GRAHAM)).toBe('塔 +2段 /秒');
    expect(rateLabel(OMEGA, 1e-12, GRAHAM)).toBe('3.17e4年ごとに 矢印の入れ子 +1重');
    // 桁数の増え方が遅いとき
    const at = pow10(num(5.384e15));
    expect(rateLabel(2, Math.LOG10E / 3600 / 5.384e15, at)).toBe('1時間ごとに ×10');
  });
  it('桁数の伸びを、流量の桁数と並べて出す', () => {
    const { s, x } = line();
    remove(s, x);
    s.unlocked.push('bottle');
    s.wellCount = 0.001;
    s.bottles.push({
      ...makeBottle(s, false),
      id: 1,
      size: 1,
      law: { kind: 'shift', j: 1, d: 2e10 },
    });
    requireValue(place(s, 'bottle', { q: 1, r: 0 }, pose(), 1)).built = true;
    expect(derive(s).linked).toBe(true);
    // 特異点の累計が1秒で 0.001 から 1.001 になる
    const t = text(matterTip(s, derive(s), { label: '', title: '' }, 2));
    expect(t).toMatch(/流量の伸び（今後1秒） ×.* 桁数の伸び \+3\.0\d 桁（全 2\.00e10 桁）/);
  });
  it('物質の内訳は、途切れていても巨大な値でも作れる', () => {
    const { s, x } = line();
    for (const v of [num(5), GOOGOLPLEX, GRAHAM]) {
      const d = { ...derive(s), gate: v, matter: v };
      for (const j of [null, 0, 1, 2, OMEGA])
        expect(text(matterTip(s, d, { label: '', title: '' }, j))).not.toMatch(
          /NaN|Infinity|undefined/,
        );
    }
    remove(s, x);
    const d = derive(s);
    expect(growthParts(s, d, 0)).toBe(null);
    expect(text(matterTip(s, d, { label: '停止', title: '' }, null))).toContain('途切れている');
  });
  it('上部バーの内訳はどの状態でも作れる', () => {
    const { s } = line();
    expect(text(powerTip(s, step(s, 0.1)))).toContain('稼働率');
  });
});
