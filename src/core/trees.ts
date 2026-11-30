// 検討中のテクノロジーツリー（docs/technology-ideas.md の4節）。新しいゲームは DEFAULT_TREE で始まる。
import { type BType, DEFS, UNLOCKS_BY_ASC } from './defs';
import { LEGACY, patchTree, registerTree, type TechNode } from './tech';

type Cost = NonNullable<TechNode['cost']>;
const GEN = 1.6;
const lin = (base: number): Cost => ({ base, growth: 'linear', genScale: GEN });
const exp = (base: number, rho: number): Cost => ({ base, growth: 'exp', rho, genScale: GEN });

function up(
  id: string,
  name: string,
  cost: Cost,
  effects: TechNode['effects'],
  requires: TechNode['requires'] = [],
  max?: number,
): TechNode {
  return { id, name, via: 'research', requires, cost, max, scope: 'gen', effects };
}

const hasIter: TechNode['requires'] = [{ kind: 'node', id: 'unlock-iterator' }];
const hasBigx: TechNode['requires'] = [{ kind: 'node', id: 'unlock-bigx' }];
const hasGenerator: TechNode['requires'] = [{ kind: 'node', id: 'unlock-generator' }];
const hasBurner: TechNode['requires'] = [{ kind: 'node', id: 'unlock-burner' }];

const UPGRADES: TechNode[] = [
  up('teeth', '歯車の増歯', lin(30), [{ kind: 'add', stat: 'xfactor', by: 1 }], hasBigx),
  up('runup', '助走', lin(40), [{ kind: 'add', stat: 'iterStart', by: 5 }], hasIter),
  up(
    'rotation',
    '回転数の引き上げ',
    exp(60, 2),
    [{ kind: 'mul', stat: 'iterRate', by: 1.25 }],
    hasIter,
  ),
  up(
    'core',
    '炉心の強化',
    exp(60, 2.5),
    [{ kind: 'mul', stat: 'ratedGenerator', by: 1.2 }],
    hasGenerator,
  ),
  up('parallel', '並列建造', exp(50, 1.7), [{ kind: 'mul', stat: 'copyGrowth', by: 0.9 }]),
  {
    ...up(
      'overdrive',
      '過給',
      { base: 300, growth: 'linear', genScale: GEN },
      [
        { kind: 'mul', stat: 'iterRate', by: 2 },
        { kind: 'mul', stat: 'iterUpkeep', by: 2 },
      ],
      hasIter,
      1,
    ),
    toggle: true,
  },
];

const READ: TechNode = up(
  'readcap',
  '読み取り桁の拡張',
  exp(250, 1.4),
  [{ kind: 'add', stat: 'readCap', by: 0.1 }],
  hasBurner,
  8,
);

// 施設の解放。この世代だけ。値段は、はじめて研究できる世代での値から、世代ごとに上がる
const FIRST_GEN = new Map<BType, number>(
  Object.entries(UNLOCKS_BY_ASC).flatMap(([asc, ts]) => ts.map((t) => [t, Number(asc) + 1])),
);
FIRST_GEN.set('digitcopy', 5).set('fullcopy', 6);
function unlock(type: BType, base: number, req: TechNode['requires']): TechNode {
  return {
    id: `unlock-${type}`,
    name: DEFS[type].name,
    via: 'research',
    requires: req,
    cost: { base, growth: 'linear', genScale: GEN, genFrom: FIRST_GEN.get(type) },
    max: 1,
    scope: 'gen',
    effects: [{ kind: 'unlock', type }],
  };
}

// 最初の世代から研究できる施設。パイプだけは研究なしで敷ける
const BASIC_UNLOCKS: TechNode[] = [
  unlock('bigx', 50, []),
  unlock('splitter', 30, []),
  unlock('generator', 60, []),
  unlock('merge', 30, [{ kind: 'node', id: 'unlock-splitter' }]),
  unlock('smallx', 100, hasBigx),
];

// アセンションで研究できるようになる施設。アセンションだけでは解放されない
const BURNER_COST = 1500;
const ASC_COST: Partial<Record<BType, number>> = {
  bottle: 200,
  iterator: 600,
  burner: BURNER_COST,
  accel: 2500,
  diag: 10000,
};
const ASC_UNLOCKS: TechNode[] = Object.entries(UNLOCKS_BY_ASC).flatMap(([asc, types]) =>
  types.map((type) => {
    const base = ASC_COST[type];
    if (base === undefined) throw new Error(`no research cost for ${type}`);
    const req: TechNode['requires'] = [{ kind: 'asc', n: Number(asc) }];
    // ドックに挿す瓶がないと動かない
    if (type === 'iterator' || type === 'diag') req.push({ kind: 'node', id: 'unlock-bottle' });
    return unlock(type, base, req);
  }),
);

// 複製器。legacy では3択だが、研究で取る
const COPIERS: TechNode[] = [
  unlock('digitcopy', 5000, [{ kind: 'asc', n: 4 }]),
  unlock('fullcopy', 20000, [
    { kind: 'asc', n: 5 },
    { kind: 'node', id: 'unlock-digitcopy' },
  ]),
];

export const V1 = patchTree(LEGACY, {
  id: 'v1',
  start: [],
  drop: ['digitcopy', 'fullcopy', 'xgrade', 'power', 'accelcap', 'iterspeed', 'grace'],
  set: [...BASIC_UNLOCKS, ...ASC_UNLOCKS, ...COPIERS, ...UPGRADES],
});
// デジタイザーの読み取りに上限。はじめは世代の範囲の 20%
export const V1_CAP = patchTree(V1, { id: 'v1-cap', base: { readCap: 0.2 }, set: [READ] });
// 施設の研究にマイルストンの条件も付ける
export const V1_UNLOCK = patchTree(V1_CAP, {
  id: 'v1-cap-unlock',
  set: [
    unlock('merge', 30, [{ kind: 'milestone', id: 'hyaku' }]),
    unlock('smallx', 100, [{ kind: 'milestone', id: 'man' }]),
    unlock('accel', 2500, [{ kind: 'milestone', id: 'micrillion' }]),
  ],
});
// デジタイザーをグーゴル到達で先に研究できる（上限なしと、上限あり）
const EARLY = unlock('burner', BURNER_COST, [{ kind: 'milestone', id: 'googol' }]);
export const V1_EARLY = patchTree(V1, { id: 'v1-early', set: [EARLY] });
export const V1_CAP_EARLY = patchTree(V1_CAP, { id: 'v1-cap-early', set: [EARLY] });
// 建設費と維持費を世代ごとに ×1.6
export const V1_CAP_COST = patchTree(V1_CAP, { id: 'v1-cap-cost', base: { costGen: 1.6 } });

// 読み取りを級で制限する。桁（級 1）から始め、級を上げる研究は永続
function klass(
  id: string,
  name: string,
  base: number,
  req: TechNode['requires'],
  upkeep: number,
): TechNode {
  return {
    id,
    name,
    via: 'research',
    requires: req,
    cost: { base, growth: 'linear' },
    max: 1,
    scope: 'permanent',
    upkeep: upkeep ? { base: upkeep } : undefined,
    effects: [{ kind: 'add', stat: 'readClass', by: 1 }],
  };
}
function classTree(id: string, opt: { upkeep: number; warmup?: number }) {
  const digits = up(
    'digits',
    '読み取り桁の拡張',
    exp(250, 2),
    [{ kind: 'add', stat: 'readDigits', by: 0.5 }],
    hasBurner,
  );
  const tower = klass('tower', '塔の読み取り', 20000, hasBurner, 40 * opt.upkeep);
  const arrow = klass(
    'arrow',
    '矢印の読み取り',
    60000,
    [{ kind: 'node', id: 'tower' }],
    80 * opt.upkeep,
  );
  if (opt.upkeep) digits.upkeep = { base: 2 * opt.upkeep, genScale: GEN };
  for (const n of [digits, tower, arrow]) if (opt.warmup) n.warmup = opt.warmup;
  return patchTree(V1, {
    id,
    base: { readClass: 1, readDigits: 1 },
    set: [digits, tower, arrow],
  });
}
export const V2 = classTree('v2-class', { upkeep: 0 });
export const V2_UP = classTree('v2-upkeep', { upkeep: 1 });
export const V2_WARM = classTree('v2-warmup', { upkeep: 1, warmup: 180 });
export const V2_WARM_HARD = classTree('v2-warmup-x2', { upkeep: 2, warmup: 180 });

export const DEFAULT_TREE = V2_WARM;
export const TREES = [
  LEGACY,
  V1,
  V1_CAP,
  V1_UNLOCK,
  V1_EARLY,
  V1_CAP_EARLY,
  V1_CAP_COST,
  V2,
  V2_UP,
  V2_WARM,
  V2_WARM_HARD,
];
for (const t of TREES) registerTree(t);

// タイトル画面での呼び名
export const TREE_LABELS: Record<string, string> = {
  legacy: '研究なし（これまでの挙動）',
  v1: 'v1：改良と施設の研究',
  'v1-cap': 'v1：読み取り桁の上限',
  'v1-cap-unlock': 'v1：桁の上限＋施設にマイルストン条件',
  'v1-early': 'v1：デジタイザー先取り',
  'v1-cap-early': 'v1：桁の上限＋デジタイザー先取り',
  'v1-cap-cost': 'v1：桁の上限＋建設費の増加',
  'v2-class': 'v2：読み取りの級（研究コストのみ）',
  'v2-upkeep': 'v2：読み取りの級＋維持費',
  'v2-warmup': 'v2：読み取りの級＋維持費＋起動時間',
  'v2-warmup-x2': 'v2：同上、維持費2倍',
};
