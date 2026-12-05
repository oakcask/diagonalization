import { describe, expect, it } from 'vitest';
import { toNumber } from '../src/core/big';
import { MAX_GEN, NAMED, UNLOCKS_BY_ASC } from '../src/core/defs';
import {
  ascend,
  cancelResearch,
  iterRate,
  newGame,
  promoteResearch,
  queueResearch,
  readLimit,
  startResearch,
  step,
  xfactor,
} from '../src/core/sim';
import {
  LEGACY,
  obtainable,
  patchTree,
  researchCost,
  STAT_BASE,
  setTechStop,
  stat,
  statTerms,
  type TechNode,
  techLevel,
  validateTree,
} from '../src/core/tech';
import { evalTerms } from '../src/core/terms';
import { DEFAULT_TREE, TREE_LABELS, TREES, V1, V1_CAP, V2_UP } from '../src/core/trees';
import { requireValue } from '../src/required';

const node = (id: string, rest: Partial<TechNode> = {}): TechNode => ({
  id,
  name: id,
  via: 'research',
  requires: [],
  cost: { base: 10, growth: 'linear' },
  scope: 'gen',
  effects: [],
  ...rest,
});

describe('テクノロジーツリー', () => {
  it('計算用の係数は停止状態・取得段数を含めて表示の内訳と一致する', () => {
    for (const tree of TREES) {
      const s = newGame(1, tree);
      s.gen = 4;
      for (const n of tree.nodes) {
        s.tech ??= {};
        s.tech[n.id] = n.max ?? 3;
      }
      for (const stop of [false, true]) {
        for (const n of tree.nodes) setTechStop(s, n.id, stop);
        for (const st of Object.keys(STAT_BASE) as (keyof typeof STAT_BASE)[]) {
          expect(stat(s, st)).toBe(evalTerms(statTerms(s, st)));
          expect(stat(s, st, () => 2)).toBe(evalTerms(statTerms(s, st, () => 2)));
        }
      }
    }
  });
  it('用意したツリーはすべて正しい', () => {
    for (const t of TREES) expect(validateTree(t), t.id).toEqual([]);
  });
  it('循環、存在しない id、必須施設の解放漏れを見つける', () => {
    const cyc = patchTree(LEGACY, {
      id: 'x',
      set: [
        node('a', { requires: [{ kind: 'node', id: 'b' }] }),
        node('b', { requires: [{ kind: 'node', id: 'a' }] }),
        node('c', { requires: [{ kind: 'node', id: 'nope' }] }),
      ],
    });
    expect(validateTree(cyc)).toEqual(
      expect.arrayContaining(['a is unreachable', 'b is unreachable', 'c requires unknown nope']),
    );
    const lost = patchTree(LEGACY, { id: 'y', drop: ['unlock-burner'] });
    expect(validateTree(lost)).toContain('burner is never unlocked');
  });
  it('legacy 以外では、施設は自分で研究するまで解放されない', () => {
    for (const t of TREES)
      if (t.id !== LEGACY.id)
        expect(
          [...t.start, ...t.nodes.filter((n) => n.via !== 'research').map((n) => n.id)],
          t.id,
        ).toEqual([]);
    const s = newGame(1, DEFAULT_TREE);
    expect(s.unlocked).toEqual([]);
    expect(queueResearch(s, 'unlock-iterator')).toBe(false); // アセンション前
    // 基本の施設は、何も建てなくても基本供給だけで研究できる
    for (const t of ['bigx', 'splitter', 'generator', 'merge', 'smallx'] as const) {
      expect(queueResearch(s, `unlock-${t}`), t).toBe(true);
      for (let i = 0; i < 60; i++) step(s, 0.25);
      expect(s.unlocked).toContain(t);
    }
    s.gen = MAX_GEN - 1;
    ascend(s);
    expect(s.pendingChoice).toBeNull();
    for (let i = 0; i < 400; i++) step(s, 0.25);
    const types = Object.values(UNLOCKS_BY_ASC).flat();
    for (const type of [...types, 'digitcopy'] as const) expect(s.unlocked).not.toContain(type);
    expect(queueResearch(s, 'unlock-iterator')).toBe(false); // 封印宇宙が先
    expect(obtainable(s, 'diag')).toBe(true);
    expect(obtainable(newGame(1, DEFAULT_TREE), 'diag')).toBe(false);
    expect(queueResearch(s, 'unlock-bottle')).toBe(true);
    for (let i = 0; i < 4000; i++) step(s, 0.25);
    for (const type of [...types.filter((t) => t !== 'bottle'), 'digitcopy'])
      expect(queueResearch(s, `unlock-${type}`), type).toBe(true);
    for (let i = 0; i < 12000; i++) step(s, 0.25); // 供給 34/秒で待つ
    for (const type of [...types, 'digitcopy'] as const) expect(s.unlocked).toContain(type);
  });
  it('施設はアセンションで失い、研究し直す。詰め直しでは失わない', () => {
    const s = newGame(1, DEFAULT_TREE);
    s.gen = 2;
    for (const t of ['bigx', 'bottle', 'iterator']) {
      queueResearch(s, `unlock-${t}`);
      for (let i = 0; i < 400; i++) step(s, 0.25);
    }
    expect(s.unlocked).toEqual(['bigx', 'bottle', 'iterator']);
    ascend(s, true);
    expect(s.unlocked).toEqual(['bigx', 'bottle', 'iterator']);
    s.tech = { ...s.tech, tower: 1 };
    ascend(s);
    expect(s.unlocked).toEqual([]);
    expect(s.tech).toEqual({ tower: 1 }); // 永続は残る
    const iter = DEFAULT_TREE.nodes.find((n) => n.id === 'unlock-iterator') as TechNode;
    expect(researchCost(s, iter)).toBeCloseTo(600 * 1.6);
    expect(queueResearch(s, 'unlock-iterator')).toBe(false); // 封印宇宙も取り直し
    expect(queueResearch(s, 'unlock-bottle')).toBe(true);
    // legacy は失わない
    const l = newGame(1);
    l.gen = 2;
    step(l, 0.25);
    const had = [...l.unlocked];
    ascend(l);
    expect(l.unlocked).toEqual(expect.arrayContaining(had));
  });
  it('余剰反物質で研究が進み、値段が上がる', () => {
    const s = newGame(1, V1);
    const teeth = V1.nodes.find((n) => n.id === 'teeth') as TechNode;
    expect(startResearch(s, 'teeth')).toBe(false); // 倍積エンジンが先
    s.tech = { 'unlock-bigx': 1 };
    expect(researchCost(s, teeth)).toBe(30);
    expect(startResearch(s, 'teeth')).toBe(true);
    expect(startResearch(s, 'teeth')).toBe(false); // 研究中
    expect(startResearch(s, 'rotation')).toBe(false); // 前提を満たさない
    for (let i = 0; i < 20; i++) step(s, 0.25); // 10/秒 × 5 秒
    expect(techLevel(s, 'teeth')).toBe(1);
    expect(xfactor(s)).toBe(11);
    expect(researchCost(s, teeth)).toBe(60);
  });
  it('tree の情報が無い古いセーブは legacy とみなす', () => {
    const s = newGame(1);
    delete s.treeId;
    delete s.tech;
    delete s.research;
    s.breakthroughs = ['iterspeed', 'iterspeed', 'xgrade'];
    step(s, 0.25);
    expect(iterRate(s)).toBe(1.5);
    expect(xfactor(s)).toBe(100);
    expect(s.unlocked).not.toContain('iterator');
  });
  it('読み取り上限は差分で入る', () => {
    expect(V1.base?.readCap).toBeUndefined();
    expect(V1_CAP.base?.readCap).toBe(0.2);
  });
  it('維持費のあるテクノロジーは、払っている間だけ効く', () => {
    const s = newGame(1, V2_UP);
    s.gen = 4;
    // 高さ 1.5：級 1 なら 10^1.5、塔なら 10↑↑1.5 = 10^10^0.5
    s.tech = { ...s.tech, 'unlock-burner': 1, digits: 1, tower: 1 };
    const limit = () => toNumber(requireValue(readLimit(s)));
    // 供給 22 では維持費 40 を払えない（高さの維持費 8 は払える）
    for (let i = 0; i < 800; i++) step(s, 0.25);
    expect(s.techOff).toContain('tower');
    expect(limit()).toBeCloseTo(10 ** 1.5);
    expect(s.status).toBe('play');
    // 入れ直しても、払えなければ一瞬も効かない
    setTechStop(s, 'tower', true);
    setTechStop(s, 'tower', false);
    expect(limit()).toBeCloseTo(10 ** 1.5);
    step(s, 0.25);
    expect(limit()).toBeCloseTo(10 ** 1.5);
    // 供給を足すとすぐに効く
    s.breakthroughs = [];
    s.milestones = NAMED.map((n) => n.id);
    for (let i = 0; i < 2; i++) step(s, 0.25);
    expect(s.techOff).not.toContain('tower');
    expect(limit()).toBeCloseTo(10 ** (10 ** 0.5));
  });
  it('同じ研究を続けて並べると高くなり、外すと戻る', () => {
    const s = newGame(1, V1);
    s.tech = { 'unlock-bigx': 1, 'unlock-generator': 1 };
    queueResearch(s, 'teeth');
    queueResearch(s, 'teeth');
    queueResearch(s, 'core');
    expect(s.research?.map((r) => r.cost)).toEqual([30, 60, 60]);
    cancelResearch(s, 0);
    expect(s.research?.map((r) => [r.id, r.cost])).toEqual([
      ['teeth', 30],
      ['core', 60],
    ]);
    const full = newGame(1, V1);
    full.tech = { ...full.tech, 'unlock-iterator': 1 };
    expect(queueResearch(full, 'overdrive')).toBe(true);
    expect(queueResearch(full, 'overdrive')).toBe(false); // 1回まで
  });
  it('キューの研究を最優先にできる。同じ研究は段の順を保つ', () => {
    const s = newGame(1, V1);
    s.tech = { 'unlock-bigx': 1, 'unlock-generator': 1 };
    for (const id of ['core', 'teeth', 'core', 'teeth', 'teeth']) queueResearch(s, id);
    requireValue(s.research)[0].progress = 5;
    expect(promoteResearch(s, 3)).toBe(true);
    expect(s.research?.map((r) => [r.id, r.cost, r.progress])).toEqual([
      ['teeth', 30, 0],
      ['teeth', 60, 0],
      ['core', 60, 5], // 進みは残る
      ['core', 150, 0],
      ['teeth', 90, 0],
    ]);
    expect(promoteResearch(s, 0)).toBe(false);
    expect(promoteResearch(s, 1)).toBe(false); // 前に並ぶのは同じ研究だけ
    expect(promoteResearch(s, 9)).toBe(false);
  });
  it('オーバードライブは維持費がなくても手で止められる', () => {
    const s = newGame(1, V1);
    s.tech = { ...s.tech, overdrive: 1 };
    expect(iterRate(s)).toBe(1);
    setTechStop(s, 'overdrive', true);
    expect(iterRate(s)).toBe(0.5);
    setTechStop(s, 'overdrive', false);
    expect(iterRate(s)).toBe(1);
  });
  it('ツリーにはすべて呼び名がある', () => {
    for (const t of TREES) expect(TREE_LABELS[t.id], t.id).toBeTruthy();
  });
  it('legacy には読み取りの上限がない', () => {
    expect(readLimit(newGame(1))).toBeUndefined();
  });
});
