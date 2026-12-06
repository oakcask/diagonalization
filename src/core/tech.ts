import { type BType, NAMED, UNLOCKS_BY_ASC } from './defs';
import { evalTerms, type Term } from './terms';

export type Stat =
  | 'xfactor' // 倍積の倍率
  | 'iterRate' // 時間で回る再帰的リアクターの速さ（/秒）
  | 'iterStart' // 新しく建てた再帰的リアクターの最初の回転数
  | 'iterUpkeep' // 再帰的リアクター自体の維持費の倍率
  | 'accelCap' // 時間圧縮機の上限
  | 'baseSupply' // 基本供給への上乗せ
  | 'burnTime' // 反物質がまったく足りないとき、世界の物質が燃え尽きるまでの秒数
  | 'ratedGenerator' // 対消滅炉（と具現化装置）の定格の倍率
  | 'copyGrowth' // 2台目以降の建設費の倍率 = 1 + これ
  | 'readCap' // カウント口を通した出力の上限（世代の範囲を 1 として）
  | 'readClass' // デジタイザーが読める級（1: 10^h、2: 10↑↑h、3: 10↑↑↑h …）
  | 'readDigits' // 読める高さ。カウントの上限は 10 ↑^readClass これ
  | 'costGen'; // 建設費と維持費に掛ける、世代ごとの倍率

export const STAT_BASE: Record<Stat, number> = {
  xfactor: 10,
  iterRate: 0.5,
  iterStart: 0,
  iterUpkeep: 1,
  accelCap: 5,
  baseSupply: 0,
  burnTime: 60,
  ratedGenerator: 1,
  copyGrowth: 1,
  readCap: Infinity,
  readClass: Infinity,
  readDigits: Infinity,
  costGen: 1,
};

export type Cond =
  | { kind: 'milestone'; id: string }
  | { kind: 'asc'; n: number } // アセンションの回数
  | { kind: 'node'; id: string; level?: number };

export type Effect =
  | { kind: 'unlock'; type: BType }
  | { kind: 'add' | 'mul'; stat: Stat; by: number }; // 段数ぶん加算・乗算する

export interface TechNode {
  id: string;
  name: string;
  via: 'research' | 'auto' | 'choice';
  requires: Cond[];
  // n 段目（0 から）の値段。linear: base·(n+1)、exp: base·rho^n。genScale があれば ×genScale^(世代−genFrom)、genFrom は省略時 1
  cost?: {
    base: number;
    growth: 'linear' | 'exp';
    rho?: number;
    genScale?: number;
    genFrom?: number;
  };
  max?: number; // 省略時は無限
  scope: 'gen' | 'permanent';
  // 効いている間の維持費（1段あたり）。払えなくなると止まる
  upkeep?: { base: number; genScale?: number };
  toggle?: boolean; // 維持費がなくても手で止められる（維持費のあるものは常に止められる）
  effects: Effect[];
}

export interface TechTree {
  id: string;
  start: BType[]; // 最初から建てられる施設
  choiceFromAsc: number; // この回数のアセンションから3択が出る
  base?: Partial<Record<Stat, number>>;
  nodes: TechNode[];
}

export interface TechState {
  gen: number;
  treeId?: string;
  tech?: Record<string, number>;
  techPaid?: Record<string, number>; // 維持費を払い続けている時間（秒）
  techOff?: string[]; // 反物質不足で止まっているもの
  techStop?: string[]; // 手で止めているもの
  breakthroughs: string[];
  milestones: string[];
  unlocked: BType[];
}

const UNLOCK_NODES: TechNode[] = Object.entries(UNLOCKS_BY_ASC).flatMap(([asc, types]) =>
  types.map((type) => ({
    id: `unlock-${type}`,
    name: type,
    via: 'auto' as const,
    requires: [{ kind: 'asc' as const, n: Number(asc) }],
    max: 1,
    scope: 'permanent' as const,
    effects: [{ kind: 'unlock' as const, type }],
  })),
);

function choice(id: string, name: string, effects: Effect[], rest: Partial<TechNode> = {}) {
  const node: TechNode = {
    id,
    name,
    via: 'choice',
    requires: [],
    scope: 'permanent',
    effects,
    ...rest,
  };
  return node;
}

// 今のゲームの挙動。3択の並び順は乱数の引き方に影響するので変えない
export const LEGACY: TechTree = {
  id: 'legacy',
  start: ['merge', 'bigx', 'smallx', 'splitter', 'generator'],
  choiceFromAsc: 4,
  nodes: [
    ...UNLOCK_NODES,
    choice('digitcopy', '階数的複製器', [{ kind: 'unlock', type: 'digitcopy' }], { max: 1 }),
    choice('xgrade', '倍積エンジンの等級', [{ kind: 'mul', stat: 'xfactor', by: 10 }]),
    choice('power', '反物質の泉', [{ kind: 'add', stat: 'baseSupply', by: 12 }]),
    choice('accelcap', '時間加速の上限', [{ kind: 'add', stat: 'accelCap', by: 3 }]),
    choice('iterspeed', '速い再帰', [{ kind: 'add', stat: 'iterRate', by: 0.5 }]),
  ],
};

const registry = new Map<string, TechTree>([[LEGACY.id, LEGACY]]);

export function registerTree(tree: TechTree): TechTree {
  const errors = validateTree(tree);
  if (errors.length) throw new Error(`tree ${tree.id}: ${errors.join(', ')}`);
  registry.set(tree.id, tree);
  return tree;
}

export function treeOf(s: { treeId?: string }): TechTree {
  const id = s.treeId ?? LEGACY.id;
  const t = registry.get(id);
  if (!t) throw new Error(`unknown tech tree: ${id}`);
  return t;
}

export function patchTree(
  base: TechTree,
  p: {
    id: string;
    start?: BType[];
    choiceFromAsc?: number;
    base?: TechTree['base'];
    drop?: string[];
    set?: TechNode[];
  },
): TechTree {
  const set = new Map((p.set ?? []).map((n) => [n.id, n]));
  const kept = base.nodes
    .filter((n) => !p.drop?.includes(n.id))
    .map((n) => {
      const r = set.get(n.id);
      set.delete(n.id);
      return r ?? n;
    });
  return {
    id: p.id,
    start: p.start ?? base.start,
    choiceFromAsc: p.choiceFromAsc ?? base.choiceFromAsc,
    base: { ...base.base, ...p.base },
    nodes: [...kept, ...set.values()],
  };
}

export function validateTree(tree: TechTree): string[] {
  const errors: string[] = [];
  const byId = new Map<string, TechNode>();
  for (const n of tree.nodes) {
    if (byId.has(n.id)) errors.push(`duplicate id ${n.id}`);
    byId.set(n.id, n);
    if (n.via === 'research' && !n.cost) errors.push(`${n.id} has no cost`);
    if (n.cost?.growth === 'exp' && !(n.cost.rho && n.cost.rho > 1))
      errors.push(`${n.id} needs rho > 1`);
    if (n.via === 'auto' && n.max !== 1) errors.push(`${n.id}: auto node needs max 1`);
  }
  for (const n of tree.nodes)
    for (const c of n.requires) {
      if (c.kind === 'node' && !byId.has(c.id)) errors.push(`${n.id} requires unknown ${c.id}`);
      if (c.kind === 'node' && (c.level ?? 1) > (byId.get(c.id)?.max ?? Infinity))
        errors.push(`${n.id} requires ${c.id} beyond its max`);
      if (c.kind === 'milestone' && !NAMED.some((m) => m.id === c.id && m.id !== 'tree3'))
        errors.push(`${n.id} requires unknown milestone ${c.id}`);
    }
  const ok = new Set<string>();
  for (let changed = true; changed; ) {
    changed = false;
    for (const n of tree.nodes) {
      if (ok.has(n.id) || n.requires.some((c) => c.kind === 'node' && !ok.has(c.id))) continue;
      ok.add(n.id);
      changed = true;
    }
  }
  for (const n of tree.nodes) if (!ok.has(n.id)) errors.push(`${n.id} is unreachable`);
  const types = new Set(tree.start);
  for (const n of tree.nodes)
    if (ok.has(n.id) && n.via !== 'choice')
      for (const e of n.effects) if (e.kind === 'unlock') types.add(e.type);
  for (const t of ['bigx', 'iterator', 'bottle', 'burner', 'diag'] as const)
    if (!types.has(t)) errors.push(`${t} is never unlocked`);
  return errors;
}

export function nodeById(s: TechState, id: string): TechNode | undefined {
  return treeOf(s).nodes.find((n) => n.id === id);
}

export function techLevel(s: TechState, id: string): number {
  let n = s.tech?.[id] ?? 0;
  for (const b of s.breakthroughs) if (b === id) n++;
  return n;
}

export function activeLevel(s: TechState, n: TechNode): number {
  const lv = techLevel(s, n.id);
  return lv && runState(s, n) === 'on' ? lv : 0;
}

export function techUpkeep(s: TechState, n: TechNode): number {
  if (!n.upkeep) return 0;
  return evalTerms(techUpkeepTerms(s, n));
}

export function techUpkeepTerms(s: TechState, n: TechNode): Term[] {
  const { base, genScale = 1 } = n.upkeep ?? { base: 0 };
  const lv = techLevel(s, n.id);
  return [
    { label: '1段の維持費', op: 'base', value: base },
    { label: `取得済み × ${lv}`, op: 'mul', value: lv },
    { label: `第${s.gen}世代`, op: 'mul', value: genScale ** (s.gen - 1) },
  ];
}

export function setTechStop(s: TechState, id: string, stop: boolean) {
  s.techStop = (s.techStop ?? []).filter((x) => x !== id);
  s.techOff = (s.techOff ?? []).filter((x) => x !== id);
  if (!stop) return;
  s.techStop.push(id);
  if (s.techPaid) s.techPaid[id] = 0;
}

export function upkeepNodes(s: TechState): TechNode[] {
  return treeOf(s).nodes.filter(
    (n) => n.upkeep && techLevel(s, n.id) > 0 && !s.techStop?.includes(n.id),
  );
}

export function stat(s: TechState, statName: Stat, level?: (n: TechNode) => number): number {
  const tree = treeOf(s);
  let value = tree.base?.[statName] ?? STAT_BASE[statName];
  const muls: number[] = [];
  // 計算だけの経路では表示用のラベルや内訳を作らない。加算→乗算の順は内訳と同じ。
  for (const n of tree.nodes)
    for (const e of n.effects) {
      if (e.kind === 'unlock' || e.stat !== statName) continue;
      const lv = level ? level(n) : activeLevel(s, n);
      if (!lv) continue;
      if (e.kind === 'add') value += e.by * lv;
      else muls.push(e.by ** lv);
    }
  for (const mul of muls) value *= mul;
  return value;
}

export function statTerms(
  s: TechState,
  statName: Stat,
  level = (n: TechNode) => activeLevel(s, n),
): Term[] {
  const tree = treeOf(s);
  const adds: Term[] = [];
  const muls: Term[] = [];
  for (const n of tree.nodes)
    for (const e of n.effects) {
      if (e.kind === 'unlock' || e.stat !== statName) continue;
      const lv = level(n);
      if (!lv) continue;
      const label = n.max === 1 ? n.name : `${n.name} × ${lv}`;
      if (e.kind === 'add') adds.push({ label, op: 'add', value: e.by * lv });
      else muls.push({ label, op: 'mul', value: e.by ** lv });
    }
  return [
    { label: '基本', op: 'base', value: tree.base?.[statName] ?? STAT_BASE[statName] },
    ...adds,
    ...muls,
  ];
}

export function statFactors(s: TechState, statName: Stat, op: 'add' | 'mul'): Term[] {
  const [base, ...mods] = statTerms(s, statName);
  if (mods.some((m) => m.op !== op))
    return [{ label: 'テクノロジー', op, value: stat(s, statName) }];
  return base.value === (op === 'mul' ? 1 : 0) ? mods : [{ ...base, op }, ...mods];
}

export function runState(s: TechState, n: TechNode): 'stop' | 'off' | 'wait' | 'on' {
  if (s.techStop?.includes(n.id)) return 'stop';
  if (s.techOff?.includes(n.id)) return 'off';
  if (n.upkeep && !s.techPaid?.[n.id]) return 'wait'; // 次の step で払えるか決まる
  return 'on';
}

export function idleNodes(s: TechState, statName: Stat): TechNode[] {
  return treeOf(s).nodes.filter(
    (n) =>
      techLevel(s, n.id) > 0 &&
      runState(s, n) !== 'on' &&
      n.effects.some((e) => e.kind !== 'unlock' && e.stat === statName),
  );
}

export function condMet(s: TechState, c: Cond): boolean {
  if (c.kind === 'milestone') return s.milestones.includes(c.id);
  if (c.kind === 'asc') return s.gen - 1 >= c.n;
  return techLevel(s, c.id) >= (c.level ?? 1);
}

export function available(s: TechState, n: TechNode): boolean {
  return techLevel(s, n.id) < (n.max ?? Infinity) && n.requires.every((c) => condMet(s, c));
}

export function obtainable(s: TechState, type: BType): boolean {
  const nodes = treeOf(s).nodes;
  const reachable = (n: TechNode): boolean =>
    n.via === 'research' &&
    n.requires.every(
      (c) =>
        condMet(s, c) ||
        (c.kind === 'node' &&
          (c.level ?? 1) === 1 &&
          nodes.some((m) => m.id === c.id && reachable(m))),
    );
  return (
    s.unlocked.includes(type) ||
    nodes.some(
      (n) =>
        n.effects.some((e) => e.kind === 'unlock' && e.type === type) &&
        techLevel(s, n.id) < (n.max ?? Infinity) &&
        reachable(n),
    )
  );
}

export function researchCost(s: TechState, n: TechNode, ahead = 0): number {
  return n.cost ? evalTerms(researchTerms(s, n, ahead)) : 0;
}

export function researchTerms(s: TechState, n: TechNode, ahead = 0): Term[] {
  if (!n.cost) return [];
  const { base, growth, rho = 1, genScale = 1, genFrom = 1 } = n.cost;
  const rise = (label: string, k: number): Term =>
    growth === 'linear'
      ? { label, op: 'add', value: base * k }
      : { label, op: 'mul', value: rho ** k };
  const lv = techLevel(s, n.id);
  return [
    { label: '基本の値段', op: 'base', value: base },
    rise(`取得済み × ${lv}`, lv),
    rise(`先にキューにある × ${ahead}`, ahead),
    { label: `第${s.gen}世代`, op: 'mul', value: genScale ** (s.gen - genFrom) },
  ];
}

export function applyUnlocks(s: TechState, n: TechNode) {
  for (const e of n.effects)
    if (e.kind === 'unlock' && !s.unlocked.includes(e.type)) s.unlocked.push(e.type);
}

export function gainTech(s: TechState, n: TechNode) {
  s.tech ??= {};
  s.tech[n.id] = (s.tech[n.id] ?? 0) + 1;
  applyUnlocks(s, n);
}

export function grantAuto(s: TechState): TechNode[] {
  const got = treeOf(s).nodes.filter((n) => n.via === 'auto' && available(s, n));
  for (const n of got) gainTech(s, n);
  return got;
}

export function expireGenTech(s: TechState) {
  const tree = treeOf(s);
  for (const n of tree.nodes) if (n.scope === 'gen' && s.tech) delete s.tech[n.id];
  s.unlocked = [...tree.start];
  for (const n of tree.nodes) if (techLevel(s, n.id)) applyUnlocks(s, n);
  s.techPaid = {};
  s.techOff = [];
}
