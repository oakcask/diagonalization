import { requireValue } from '../required';
import { type Big, hyper, norm, num, pow10 } from './big';
import type { Prose } from './expr';
import { type Hex, type HexDir, mirrorHex, rotateHex, turn } from './hex';

export type BType =
  | 'well'
  | 'gate'
  | 'merge'
  | 'bigx'
  | 'smallx'
  | 'splitter'
  | 'generator'
  | 'iterator'
  | 'bottle'
  | 'burner'
  | 'accel'
  | 'digitcopy'
  | 'diag'
  | 'lab'
  | 'kiosk';

export type PipeKind = 'm' | 'r';
export type PortKind = PipeKind | 'b';
export const DIR_NAME = ['東', '南東', '南西', '西', '北西', '北東'];

export type Size = 1 | 3;
const CELLS: Record<Size, Hex[]> = {
  1: [{ q: 0, r: 0 }],
  3: [
    { q: 0, r: 0 },
    { q: 1, r: 0 },
    { q: 0, r: 1 },
  ],
};

export interface Pose {
  rot: number;
  mirror: boolean;
}

export const pose = (rot = 0, mirror = false): Pose => ({ rot, mirror });

function orient(h: Hex, { rot, mirror }: Pose): Hex {
  return rotateHex(mirror ? mirrorHex(h) : h, rot);
}

export function footprint(size: Size, p: Pose): Hex[] {
  return CELLS[size].map((h) => orient(h, p));
}

export interface BuildingLike extends Hex, Pose {
  type: BType;
  size: Size;
}

export interface PortDef extends Hex {
  dir: HexDir;
  io: 'in' | 'out';
  kind: PortKind;
}

export interface BDef {
  name: string;
  en: string;
  size: Size;
  build: number;
  upkeep: number;
  desc: string;
  ports: PortDef[];
  color: number;
  fixed?: boolean;
  rimOnly?: boolean;
  generates?: boolean;
  maxCount?: number;
}

const port = (q: number, r: number, dir: HexDir, io: 'in' | 'out', kind: PortKind): PortDef => ({
  q,
  r,
  dir,
  io,
  kind,
});
const inW = () => port(0, 0, 3, 'in', 'm');
const outE = (q = 0) => port(q, 0, 0, 'out', 'm');
const dock = () => port(0, 0, 5, 'in', 'b');

export const DEFS: Record<BType, BDef> = {
  well: {
    name: '特異点',
    en: 'Singularity',
    size: 1,
    build: 0,
    upkeep: 0,
    desc: '虚無の穴から物質が湧く。6方向に口があり、累計 x を、つないだ口に等分して出力する。',
    ports: [0, 1, 2, 3, 4, 5].map((d) => port(0, 0, d as HexDir, 'out', 'm')),
    color: 0x9a7cff,
    fixed: true,
  },
  gate: {
    name: '具現化装置',
    en: 'Materializer',
    size: 1,
    build: 0,
    upkeep: 0,
    desc: '世界への出口。届いた物質の級に応じて、対消滅炉と同じだけ反物質を生む（定格あり）。物質は消費せず世界へ出す。',
    ports: [inW()],
    color: 0xffb347,
    fixed: true,
    rimOnly: true,
    generates: true,
  },
  merge: {
    name: '収束ノード',
    en: 'Convergence Node',
    size: 1,
    build: 8,
    upkeep: 0.5,
    desc: '2本の物質を足して1本にする。',
    ports: [inW(), port(0, 0, 2, 'in', 'm'), outE()],
    color: 0xc9a46b,
  },
  bigx: {
    name: '倍積エンジン',
    en: 'Multiply Engine',
    size: 3,
    build: 20,
    upkeep: 1.5,
    desc: '流れに等級の倍率を掛ける。安いが場所を取る。',
    ports: [inW(), outE(1)],
    color: 0xff7a3d,
  },
  smallx: {
    name: 'コンパクト倍積機',
    en: 'Compact Multiplier',
    size: 1,
    build: 45,
    upkeep: 2.5,
    desc: '流れに等級の倍率を掛ける。場所を取らないが高い。',
    ports: [inW(), outE()],
    color: 0xff5a2a,
  },
  splitter: {
    name: '発散プリズム',
    en: 'Divergence Prism',
    size: 1,
    build: 8,
    upkeep: 0.5,
    desc: '量を r と 1−r に分ける（出力 1 へ r、出力 2 へ 1−r）。',
    ports: [inW(), outE(), port(0, 0, 1, 'out', 'm')],
    color: 0xd8c27a,
  },
  generator: {
    name: '対消滅炉',
    en: 'Annihilation Reactor',
    size: 3,
    build: 30,
    upkeep: 1,
    desc: '物質を流し込むと、その級に応じて反物質を生む（定格あり）。物質は消費される。',
    ports: [inW()],
    color: 0x6be07a,
    generates: true,
  },
  iterator: {
    name: '再帰的リアクター',
    en: 'Recursive Reactor',
    size: 3,
    build: 50,
    upkeep: 3,
    desc: 'ドックに接した瓶を「回数」だけ繰り返し適用する。入力 2（カウント）を配線しなければ時間で回る。',
    ports: [inW(), outE(1), port(0, 1, 2, 'in', 'r'), dock()],
    color: 0x52b6ff,
  },
  bottle: {
    name: '封印宇宙',
    en: 'Sealed Cosmos',
    size: 1,
    build: 0,
    upkeep: 0,
    desc: '前の世代の工場を1つの関数として使う。物質が流れ込んでいるあいだ、定格で反物質を生む。リアクターのドックに接すると、その1台の部品になり、発電せず、入出力の口も閉じる。',
    ports: [inW(), outE()],
    color: 0xbfe8ff,
    generates: true,
  },
  burner: {
    name: '物質デジタイザー',
    en: 'Matter Digitizer',
    size: 1,
    build: 35,
    upkeep: 2,
    desc: '物質を数値に変換し、その桁数をカウントにする（変換した物質は世界に届かない）。',
    ports: [inW(), port(0, 0, 0, 'out', 'r')],
    color: 0xff3d6e,
  },
  accel: {
    name: '時間圧縮機',
    en: 'Temporal Compressor',
    size: 3,
    build: 120,
    upkeep: 5,
    desc: 'カウントを入れると、時間で回る再帰的リアクターが速くなる（上限あり）。',
    ports: [port(0, 0, 3, 'in', 'r')],
    color: 0x3dffe0,
  },
  digitcopy: {
    name: '階数的複製器',
    en: 'Order Replicator',
    size: 3,
    build: 160,
    upkeep: 6,
    desc: '物質を消費せずに、桁数だけをカウントとしてコピーする（出力 2 へカウント）。',
    ports: [inW(), outE(1), port(0, 1, 1, 'out', 'r')],
    color: 0x8affc1,
  },
  diag: {
    name: '対角化超越炉',
    en: 'Transcendence Diagonalizer',
    size: 3,
    build: 240,
    upkeep: 9,
    desc: 'ドックに接した瓶の増え方をカウントの数だけ段上げして1回適用する。対角化そのものの対角化。',
    ports: [inW(), outE(1), port(0, 1, 2, 'in', 'r'), dock()],
    color: 0xff66ff,
  },
  lab: {
    name: '研究所',
    en: 'Laboratory',
    size: 3,
    build: 30,
    upkeep: 1,
    desc: '研究なしで建てられる。研究所がないと研究は進まない。労働者が入ったスロットの数だけ、くじの成果の査読者が増える。',
    ports: [],
    color: 0xa8b8ff,
    maxCount: 1,
  },
  kiosk: {
    name: 'くじ売り場',
    en: 'Lottery Kiosk',
    size: 1,
    build: 15,
    upkeep: 0.5,
    desc: '研究助成くじを Pop に売る無人の売り場。建っていないと、くじは売れない。広告の強さの上限は「射幸心の研究」の段で決まる。',
    ports: [],
    color: 0xffd45a,
    maxCount: 1,
  },
};

export function orientPort(p: PortDef, at: Pose): Hex & { dir: HexDir } {
  return { ...orient(p, at), dir: turn(at.mirror ? -p.dir : p.dir, at.rot) };
}

export interface Named {
  id: string;
  name: string;
  value: Big;
  note: Prose;
}

const tower = (h: number) => hyper(2, num(h));

export const GOOGOL = pow10(num(100));
export const GOOGOLPLEX = pow10(GOOGOL);
export const G1 = norm(0, 4, 2.4);
export const G2: Big = { n: 1, k: 4, h: 2.4 };
export const GRAHAM: Big = { n: 63, k: 4, h: 2.4 };
export const TREE3: Big = { n: 1e15, k: 0, h: 1e9 };

export const NAMED: Named[] = [
  { id: 'hyaku', name: '百', value: num(100), note: '$10²$' },
  { id: 'man', name: '万', value: num(1e4), note: '$10⁴$' },
  { id: 'oku', name: '億', value: num(1e8), note: '$10⁸$' },
  { id: 'cho', name: '兆', value: norm(0, 1, 12), note: '$10¹²$' },
  { id: 'kei', name: '京', value: norm(0, 1, 16), note: '$10¹⁶$' },
  { id: 'goku', name: '極', value: norm(0, 1, 48), note: '$10⁴⁸$' },
  { id: 'muryo', name: '無量大数', value: norm(0, 1, 68), note: '$10⁶⁸$' },
  { id: 'universe', name: '観測可能な宇宙の原子数', value: norm(0, 1, 80), note: '$≈10⁸⁰$' },
  { id: 'googol', name: 'グーゴル', value: GOOGOL, note: '$10¹⁰⁰$' },
  { id: 'centillion', name: 'センティリオン', value: norm(0, 1, 303), note: '$10³⁰³$' },
  { id: 'millillion', name: 'ミリリオン', value: norm(0, 1, 3003), note: '$10³⁰⁰³$' },
  { id: 'micrillion', name: 'マイクリリオン', value: norm(0, 1, 3000003), note: '$10³⁰⁰⁰⁰⁰³$' },
  {
    id: 'mersenne',
    name: '最大の既知素数',
    value: norm(0, 1, 136279841 * Math.log10(2)),
    note: '$2¹³⁶²⁷⁹⁸⁴¹−1$',
  },
  {
    id: 'fukasetsu',
    name: '不可説不可説転',
    value: pow10(pow10(num(Math.log10(7) + 122 * Math.log10(2)))),
    note: '$10^(7×2¹²²)$',
  },
  {
    id: 'mm127',
    name: 'MM₁₂₇',
    value: pow10(pow10(num(Math.log10(Math.log10(2)) + 127 * Math.log10(2)))),
    note: '$2^(2¹²⁷−1)−1$',
  },
  { id: 'googolplex', name: 'グーゴルプレックス', value: GOOGOLPLEX, note: '$10^10^100$' },
  {
    id: 'skewes',
    name: 'スキューズ数',
    value: pow10(pow10(pow10(num(34)))),
    note: '$10^10^10^34$',
  },
  {
    id: 'googolplexplex',
    name: 'グーゴルプレックスプレックス',
    value: pow10(GOOGOLPLEX),
    note: '$10^10^10^100$',
  },
  {
    id: 'skewes2',
    name: '第二スキューズ数',
    value: pow10(pow10(pow10(num(964)))),
    note: '$10^10^10^964$',
  },
  { id: 'tet10', name: '10↑↑10', value: tower(10), note: '10 の 10 段の塔' },
  { id: 'tet100', name: '10↑↑100', value: tower(100), note: 'テトレーション' },
  { id: 'pent10', name: '10↑↑↑10', value: hyper(3, num(10)), note: 'ペンテーション' },
  { id: 'g1', name: 'g₁ = 3↑↑↑↑3', value: G1, note: 'グラハム数の第1段' },
  { id: 'hex10', name: '10↑↑↑↑10', value: hyper(4, num(10)), note: 'ヘキセーション' },
  { id: 'arrow50', name: '10↑⁵⁰10', value: hyper(50, num(10)), note: '矢印50本' },
  {
    id: 'arrowgoogol',
    name: 'グーゴル本の矢印',
    value: { n: 1, k: 1, h: 100 },
    note: '$10↑^(10¹⁰⁰)10$',
  },
  { id: 'g2', name: 'g₂', value: G2, note: '矢印が $g₁$ 本' },
  { id: 'g10', name: 'g₁₀', value: { n: 9, k: 4, h: 2.4 }, note: '矢印の入れ子 10 段' },
  { id: 'graham', name: 'グラハム数 g₆₄', value: GRAHAM, note: 'クリア' },
  { id: 'tree3', name: 'TREE(3)', value: TREE3, note: '届かない星' },
];

export function namedById(id: string): Named {
  return requireValue(NAMED.find((x) => x.id === id));
}

export interface GenDef {
  target: string;
  hint: string;
}

export const GENS: GenDef[] = [
  {
    target: 'oku',
    hint: '特異点から倍積エンジンを通して具現化装置へ。倍積エンジンを直列に並べるほど倍率が上がる。対消滅炉で反物質を補おう。',
  },
  {
    target: 'centillion',
    hint: '再帰的リアクターを特異点と具現化装置の間に置き、ドックに瓶 #1 を接して置こう。1つの瓶が動かせるのは1台だけ。カウント口をつながなければ時間で回る。',
  },
  {
    target: 'micrillion',
    hint: '物質デジタイザーで物質の桁数をカウントに変え、再帰的リアクターのカウント口へ。発散プリズムで流れを分けると、自分の大きさで自分を回す「対角化」ができる。この仕組みを瓶に入れておくと、次の世代で一段上の増え方になる。',
  },
  {
    target: 'googolplex',
    hint: '累乗の瓶を時間で回すと二重指数になる。デジタイザーで回す再帰的リアクターも瓶に詰めておこう。時間圧縮機で時間の再帰的リアクターを速くできる。',
  },
  {
    target: 'tet100',
    hint: '指数の瓶を時間で回すと、指数の塔が伸びていく（テトレーション）。次に備えて、デジタイザーで回す部分も残しておこう。',
  },
  {
    target: 'arrowgoogol',
    hint: '対角化超越炉：瓶の増え方をカウントの数だけ段上げする。巨大な値をデジタイズしたカウントを入れれば、矢印の本数そのものが巨大数になる。',
  },
  {
    target: 'graham',
    hint: '矢印の対角化を詰めた瓶を、再帰的リアクターで回そう。1回ごとに矢印の入れ子が1段深くなる。64段でグラハム数。',
  },
];

export const MAX_GEN = GENS.length;

export function genRange(gen: number): [Big, Big] {
  const lo = gen <= 1 ? num(10) : namedById(GENS[gen - 2].target).value;
  const hi = namedById(GENS[gen - 1].target).value;
  return [lo, hi];
}

export interface Breakthrough {
  id: string;
  name: string;
  desc: string;
  requires?: string;
}

export const BREAKTHROUGHS: Breakthrough[] = [
  {
    id: 'digitcopy',
    name: '階数的複製器',
    desc: '物質を消費せずにカウントを生成する設備を解放する。',
  },
  {
    id: 'xgrade',
    name: '倍積エンジンの等級',
    desc: '倍積エンジンの倍率が ×10 から ×100 になる（重ねて取ると更に上がる）。',
  },
  { id: 'power', name: '反物質の泉', desc: '反物質の基本供給が +12 /秒 増える。' },
  { id: 'accelcap', name: '時間加速の上限', desc: '時間圧縮機の上限が +3 倍される。' },
  {
    id: 'iterspeed',
    name: '速い再帰',
    desc: '時間で回る再帰的リアクターの基本の速さが 0.5/秒 から +0.5/秒。',
  },
];

export const UNLOCKS_BY_ASC: Record<number, BType[]> = {
  1: ['iterator', 'bottle'],
  2: ['burner'],
  3: ['accel'],
  5: ['diag'],
};
