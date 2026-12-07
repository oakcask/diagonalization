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
import { DEFAULT_TREE, TREES } from '../src/core/trees';
import { requireValue } from '../src/required';
import { builtLab } from './lab';

const PRICE = requireValue(DEFAULT_TREE.base?.researchPrice);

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
  it('legacy 以外では、研究所のほかの施設は自分で研究するまで解放されない', () => {
    for (const t of TREES)
      if (t.id !== LEGACY.id) {
        expect(t.start, t.id).toEqual(['lab']);
        expect(
          t.nodes
            .filter((n) => n.via !== 'research' && n.effects.some((e) => e.kind === 'unlock'))
            .map((n) => n.id),
          t.id,
        ).toEqual([]);
      }
    const s = newGame(1, DEFAULT_TREE);
    expect(s.unlocked).toEqual(['lab']);
    builtLab(s);
    expect(queueResearch(s, 'unlock-iterator')).toBe(false);
    for (const t of ['bigx', 'splitter', 'generator', 'merge', 'smallx'] as const) {
      expect(queueResearch(s, `unlock-${t}`), t).toBe(true);
      for (let i = 0; i < 60 * PRICE; i++) step(s, 0.25);
      expect(s.unlocked).toContain(t);
    }
    s.gen = MAX_GEN - 1;
    ascend(s);
    builtLab(s);
    expect(s.pendingChoice).toBeNull();
    for (let i = 0; i < 400 * PRICE; i++) step(s, 0.25);
    const types = Object.values(UNLOCKS_BY_ASC).flat();
    for (const type of [...types, 'digitcopy'] as const) expect(s.unlocked).not.toContain(type);
    expect(queueResearch(s, 'unlock-iterator')).toBe(false);
    expect(obtainable(s, 'diag')).toBe(true);
    expect(obtainable(newGame(1, DEFAULT_TREE), 'diag')).toBe(false);
    expect(queueResearch(s, 'unlock-bottle')).toBe(true);
    for (let i = 0; i < 4000 * PRICE; i++) step(s, 0.25);
    for (const type of [...types.filter((t) => t !== 'bottle'), 'digitcopy'])
      expect(queueResearch(s, `unlock-${type}`), type).toBe(true);
    for (let i = 0; i < 12000 * PRICE; i++) step(s, 0.25);
    for (const type of [...types, 'digitcopy'] as const) expect(s.unlocked).toContain(type);
  });
  it('施設はアセンションで失い、研究し直す。詰め直しでは失わない', () => {
    const s = newGame(1, DEFAULT_TREE);
    s.gen = 2;
    builtLab(s);
    for (const t of ['bigx', 'bottle', 'iterator']) {
      queueResearch(s, `unlock-${t}`);
      for (let i = 0; i < 400 * PRICE; i++) step(s, 0.25);
    }
    expect(s.unlocked).toEqual(['lab', 'bigx', 'bottle', 'iterator']);
    ascend(s, true);
    expect(s.unlocked).toEqual(['lab', 'bigx', 'bottle', 'iterator']);
    s.tech = { ...s.tech, tower: 1 };
    ascend(s);
    expect(s.unlocked).toEqual(['lab']);
    expect(s.tech).toEqual({ tower: 1 });
    const iter = DEFAULT_TREE.nodes.find((n) => n.id === 'unlock-iterator') as TechNode;
    expect(researchCost(s, iter)).toBeCloseTo(600 * 1.6 * PRICE);
    expect(queueResearch(s, 'unlock-iterator')).toBe(false);
    expect(queueResearch(s, 'unlock-bottle')).toBe(true);
    const l = newGame(1);
    l.gen = 2;
    step(l, 0.25);
    const had = [...l.unlocked];
    ascend(l);
    expect(l.unlocked).toEqual(expect.arrayContaining(had));
  });
  it('余剰反物質で研究が進み、値段が上がる', () => {
    const s = newGame(1, DEFAULT_TREE);
    const teeth = DEFAULT_TREE.nodes.find((n) => n.id === 'teeth') as TechNode;
    expect(startResearch(s, 'teeth')).toBe(false);
    s.tech = { 'unlock-bigx': 1 };
    expect(researchCost(s, teeth)).toBeCloseTo(30 * PRICE);
    builtLab(s);
    expect(startResearch(s, 'teeth')).toBe(true);
    expect(startResearch(s, 'teeth')).toBe(false);
    expect(startResearch(s, 'rotation')).toBe(false);
    for (let i = 0; i < 20 * PRICE; i++) step(s, 0.25);
    expect(techLevel(s, 'teeth')).toBe(1);
    expect(xfactor(s)).toBe(11);
    expect(researchCost(s, teeth)).toBeCloseTo(60 * PRICE);
  });
  it('研究所が稼働していないと研究は進まない', () => {
    const s = newGame(1, DEFAULT_TREE);
    queueResearch(s, 'unlock-bigx');
    for (let i = 0; i < 400; i++) step(s, 0.25);
    expect(s.research?.[0].progress).toBe(0);
    const lab = builtLab(s);
    for (let i = 0; i < 4; i++) step(s, 0.25);
    const moving = s.research?.[0].progress ?? 0;
    expect(moving).toBeGreaterThan(0);
    lab.manualStop = true;
    for (let i = 0; i < 4; i++) step(s, 0.25);
    expect(s.research?.[0].progress).toBe(moving);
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
  it('維持費のあるテクノロジーは、払っている間だけ効く', () => {
    const s = newGame(1, DEFAULT_TREE);
    s.gen = 4;
    s.tech = { ...s.tech, 'unlock-burner': 1, digits: 1, tower: 1 };
    const limit = () => toNumber(requireValue(readLimit(s)));
    for (let i = 0; i < 800; i++) step(s, 0.25);
    expect(s.techOff).toContain('tower');
    expect(limit()).toBeCloseTo(10 ** 1.5);
    expect(s.status).toBe('play');
    setTechStop(s, 'tower', true);
    setTechStop(s, 'tower', false);
    expect(limit()).toBeCloseTo(10 ** 1.5);
    step(s, 0.25);
    expect(limit()).toBeCloseTo(10 ** 1.5);
    s.breakthroughs = [];
    s.milestones = NAMED.map((n) => n.id);
    for (let i = 0; i < 2; i++) step(s, 0.25);
    expect(s.techOff).not.toContain('tower');
    expect(limit()).toBeCloseTo(10 ** (10 ** 0.5));
  });
  it('同じ研究を続けて並べると高くなり、外すと戻る', () => {
    const s = newGame(1, DEFAULT_TREE);
    s.tech = { 'unlock-bigx': 1, 'unlock-generator': 1 };
    queueResearch(s, 'teeth');
    queueResearch(s, 'teeth');
    queueResearch(s, 'core');
    expect(s.research?.map((r) => r.cost / PRICE)).toEqual([30, 60, 60]);
    cancelResearch(s, 0);
    expect(s.research?.map((r) => [r.id, r.cost / PRICE])).toEqual([
      ['teeth', 30],
      ['core', 60],
    ]);
    const full = newGame(1, DEFAULT_TREE);
    full.tech = { ...full.tech, 'unlock-iterator': 1 };
    expect(queueResearch(full, 'overdrive')).toBe(true);
    expect(queueResearch(full, 'overdrive')).toBe(false);
  });
  it('キューの研究を最優先にできる。同じ研究は段の順を保つ', () => {
    const s = newGame(1, DEFAULT_TREE);
    s.tech = { 'unlock-bigx': 1, 'unlock-generator': 1 };
    for (const id of ['core', 'teeth', 'core', 'teeth', 'teeth']) queueResearch(s, id);
    requireValue(s.research)[0].progress = 5;
    expect(promoteResearch(s, 3)).toBe(true);
    expect(s.research?.map((r) => [r.id, r.cost / PRICE, r.progress])).toEqual([
      ['teeth', 30, 0],
      ['teeth', 60, 0],
      ['core', 60, 5],
      ['core', 150, 0],
      ['teeth', 90, 0],
    ]);
    expect(promoteResearch(s, 0)).toBe(false);
    expect(promoteResearch(s, 1)).toBe(false);
    expect(promoteResearch(s, 9)).toBe(false);
  });
  it('オーバードライブは維持費がなくても手で止められる', () => {
    const s = newGame(1, DEFAULT_TREE);
    s.tech = { ...s.tech, overdrive: 1 };
    expect(iterRate(s)).toBe(1);
    setTechStop(s, 'overdrive', true);
    expect(iterRate(s)).toBe(0.5);
    setTechStop(s, 'overdrive', false);
    expect(iterRate(s)).toBe(1);
  });
  it('legacy には読み取りの上限がない', () => {
    expect(readLimit(newGame(1))).toBeUndefined();
  });
});
