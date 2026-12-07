import { DEFS } from './core/defs';
import type { GameState } from './core/sim';
import { activeLevel, type Stat, stat, type TechNode, techLevel } from './core/tech';
import { short } from './html';

const times = (x: number) => `×${short(x)}`;
const CLASS_NAMES = ['', '桁', '塔（10↑↑）', '矢印3本（10↑↑↑）'];

const STATS: Record<Stat, [string, (x: number) => string]> = {
  xfactor: ['倍積エンジンの倍率', times],
  iterRate: ['時間で回る速さ', (x) => `${short(x)}/秒`],
  iterStart: ['建てたときの回数', short],
  iterUpkeep: ['再帰的リアクター自体の維持費', times],
  accelCap: ['時間圧縮機の上限', times],
  baseSupply: ['基本供給への上乗せ', (x) => `+${short(x)}`],
  burnTime: ['物質が燃え尽きるまでの基本時間', (x) => `${short(x)}秒`],
  ratedGenerator: ['対消滅炉・具現化装置の定格', times],
  copyGrowth: ['2台目以降の建設費', (x) => `1台ごとに ×${short(1 + x)}`],
  readCap: [
    'カウントで回した出力の上限',
    (x) => (x >= 1 - 1e-9 ? 'なし' : `世代の範囲の ${Math.round(x * 100)}%`),
  ],
  readClass: ['デジタイザーが読める級', (x) => CLASS_NAMES[x] ?? `級 ${x}`],
  readDigits: ['デジタイザーが読める高さ', short],
  costGen: ['世代ごとの建設費', times],
  researchPrice: ['研究の値段', times],
  buildPrice: ['施設の建設費', times],
  hypeCap: ['広告の強さの上限', (x) => `${Math.round(x * 100)}%`],
};

export function effectLines(s: GameState, n: TechNode): string[] {
  const lv = techLevel(s, n.id);
  const full = lv >= (n.max ?? Infinity);
  return n.effects.map((e) => {
    if (e.kind === 'unlock') return `${DEFS[e.type].name}を建てられる`;
    const [label, f] = STATS[e.stat];
    const at = (x: number) => f(stat(s, e.stat, (m) => (m.id === n.id ? x : activeLevel(s, m))));
    return `${label} ${at(lv)}${full ? '' : ` → ${at(lv + 1)}`}`;
  });
}
