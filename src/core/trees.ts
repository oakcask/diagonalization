import { type BType, DEFS, UNLOCKS_BY_ASC } from './defs';
import { LEGACY, patchTree, type Rarity, registerTree, type TechNode } from './tech';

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

const HYPE_STEP = 0.1;
const LOTTERY_RESEARCH: TechNode[] = [
  unlock('kiosk', 20, []),
  generationUpgrade(
    'hype',
    '射幸心の研究',
    linearCost(10),
    [{ kind: 'add', stat: 'hypeCap', by: HYPE_STEP }],
    [{ kind: 'node', id: 'unlock-kiosk' }],
    Math.round(1 / HYPE_STEP),
  ),
];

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

export const DIAGONAL_FIND = 'lot-diagonal';

function prize(
  id: string,
  name: string,
  rarity: Rarity,
  effects: TechNode['effects'],
  requires: TechNode['requires'] = [],
): TechNode {
  return {
    id,
    name,
    via: 'lottery',
    rarity,
    requires,
    scope: rarity === 3 ? 'permanent' : 'gen',
    effects,
  };
}

const PRIZES: TechNode[] = [
  prize('lot-teeth', '偶然の歯車', 1, [{ kind: 'add', stat: 'xfactor', by: 0.7 }], hasBigx),
  prize('lot-slowburn', '燃えにくい偶然', 1, [{ kind: 'add', stat: 'burnTime', by: 7 }]),
  prize(
    'lot-core',
    '炉心のまぐれ',
    1,
    [{ kind: 'mul', stat: 'ratedGenerator', by: 1.17 }],
    hasGenerator,
  ),
  prize('lot-drip', '泉のしずく', 1, [{ kind: 'add', stat: 'baseSupply', by: 4 }]),
  prize('lot-grant', '少額の助成金', 1, [{ kind: 'mul', stat: 'researchPrice', by: 0.83 }]),
  prize('lot-rotation', '回転の閃き', 2, [{ kind: 'mul', stat: 'iterRate', by: 1.21 }], hasIter),
  prize('lot-rumor', '泉の噂', 2, [{ kind: 'add', stat: 'baseSupply', by: 11 }]),
  prize('lot-permit', '審査の手違い', 2, [{ kind: 'mul', stat: 'copyGrowth', by: 0.89 }]),
  prize('lot-bigrant', '大型助成金', 2, [{ kind: 'mul', stat: 'researchPrice', by: 0.58 }]),
  prize('lot-revelation', '倍積の啓示', 3, [{ kind: 'mul', stat: 'xfactor', by: 1.7 }]),
  prize('lot-loophole', '時間の抜け道', 3, [{ kind: 'add', stat: 'accelCap', by: 1 }]),
  prize('lot-gusher', '反物質の湧出', 3, [{ kind: 'add', stat: 'baseSupply', by: 13 }]),
  prize('lot-miracle', '施工の奇跡', 3, [{ kind: 'mul', stat: 'buildPrice', by: 0.69 }]),
  { ...prize(DIAGONAL_FIND, '対角線上の新発見', 1, []), scope: 'permanent' },
];

export const DEFAULT_TREE = patchTree(RESEARCH_BASE, {
  id: 'v2-upkeep',
  start: ['lab'],
  base: { readClass: 1, readDigits: 1, researchPrice: 2.6, buildPrice: 2.6 },
  set: [DIGITS, TOWER, ARROW, ...LOTTERY_RESEARCH, ...PRIZES],
});
export const TREES = [LEGACY, DEFAULT_TREE];
for (const t of TREES) registerTree(t);
