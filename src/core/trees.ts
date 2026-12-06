import { type BType, DEFS, UNLOCKS_BY_ASC } from './defs';
import { LEGACY, patchTree, registerTree, type TechNode } from './tech';

type Cost = NonNullable<TechNode['cost']>;
const RESEARCH_COST_GENERATION_SCALE = 1.6;
const linearCost = (base: number): Cost => ({
  base,
  growth: 'linear',
  genScale: RESEARCH_COST_GENERATION_SCALE,
});
const exponentialCost = (base: number, rho: number): Cost => ({
  base,
  growth: 'exp',
  rho,
  genScale: RESEARCH_COST_GENERATION_SCALE,
});

function generationUpgrade(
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
  generationUpgrade(
    'teeth',
    'シャフトの耐久性',
    linearCost(30),
    [{ kind: 'add', stat: 'xfactor', by: 1 }],
    hasBigx,
  ),
  generationUpgrade(
    'runup',
    '起動時間の削減',
    linearCost(40),
    [{ kind: 'add', stat: 'iterStart', by: 5 }],
    hasIter,
  ),
  generationUpgrade(
    'rotation',
    '回転数の引き上げ',
    exponentialCost(60, 2),
    [{ kind: 'mul', stat: 'iterRate', by: 1.25 }],
    hasIter,
  ),
  generationUpgrade(
    'core',
    '次世代の炉心',
    exponentialCost(60, 2.5),
    [{ kind: 'mul', stat: 'ratedGenerator', by: 1.2 }],
    hasGenerator,
  ),
  generationUpgrade('slowburn', '特異点の安定化', linearCost(20), [
    { kind: 'add', stat: 'burnTime', by: 10 },
  ]),
  generationUpgrade('parallel', '素早い認可', exponentialCost(50, 1.7), [
    { kind: 'mul', stat: 'copyGrowth', by: 0.9 },
  ]),
  {
    ...generationUpgrade(
      'overdrive',
      'オーバードライブ',
      { base: 300, growth: 'linear', genScale: RESEARCH_COST_GENERATION_SCALE },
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

const FIRST_GEN = new Map<BType, number>(
  Object.entries(UNLOCKS_BY_ASC).flatMap(([asc, ts]) => ts.map((t) => [t, Number(asc) + 1])),
);
FIRST_GEN.set('digitcopy', 5);
function unlock(type: BType, base: number, req: TechNode['requires']): TechNode {
  return {
    id: `unlock-${type}`,
    name: DEFS[type].name,
    via: 'research',
    requires: req,
    cost: {
      base,
      growth: 'linear',
      genScale: RESEARCH_COST_GENERATION_SCALE,
      genFrom: FIRST_GEN.get(type),
    },
    max: 1,
    scope: 'gen',
    effects: [{ kind: 'unlock', type }],
  };
}

const BASIC_UNLOCKS: TechNode[] = [
  unlock('bigx', 50, []),
  unlock('splitter', 30, []),
  unlock('generator', 60, []),
  unlock('merge', 30, [{ kind: 'node', id: 'unlock-splitter' }]),
  unlock('smallx', 100, hasBigx),
];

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
    if (type === 'iterator' || type === 'diag') req.push({ kind: 'node', id: 'unlock-bottle' });
    return unlock(type, base, req);
  }),
);

const COPIERS: TechNode[] = [unlock('digitcopy', 5000, [{ kind: 'asc', n: 4 }])];

const RESEARCH_BASE = patchTree(LEGACY, {
  id: 'research-base',
  start: [],
  drop: ['digitcopy', 'xgrade', 'power', 'accelcap', 'iterspeed'],
  set: [...BASIC_UNLOCKS, ...ASC_UNLOCKS, ...COPIERS, ...UPGRADES],
});

function permanentReadClassUpgrade(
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
    upkeep: { base: upkeep },
    effects: [{ kind: 'add', stat: 'readClass', by: 1 }],
  };
}

const DIGITS: TechNode = {
  ...generationUpgrade(
    'digits',
    'スキャナーの解像度',
    exponentialCost(250, 2),
    [{ kind: 'add', stat: 'readDigits', by: 0.5 }],
    hasBurner,
  ),
  upkeep: { base: 2, genScale: RESEARCH_COST_GENERATION_SCALE },
};
const TOWER = permanentReadClassUpgrade('tower', '多層スキャン', 20000, hasBurner, 40);
const ARROW = permanentReadClassUpgrade(
  'arrow',
  '超越スキャン',
  60000,
  [{ kind: 'node', id: 'tower' }],
  80,
);

export const DEFAULT_TREE = patchTree(RESEARCH_BASE, {
  id: 'v2-upkeep',
  base: { readClass: 1, readDigits: 1 },
  set: [DIGITS, TOWER, ARROW],
});
export const TREES = [LEGACY, DEFAULT_TREE];
for (const t of TREES) registerTree(t);

export const TREE_LABELS: Record<string, string> = {
  legacy: '研究なし（これまでの挙動）',
  'v2-upkeep': 'v2：読み取りの級＋維持費',
};
