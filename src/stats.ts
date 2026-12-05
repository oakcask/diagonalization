// 設備の状態の行と、その値がどう決まったかの内訳。詳細パネルとマップのツールチップが使う
import { type Big, cmp, fmt, isPlain, log10, num, pow10, ZERO } from './core/big';
import { type BType, DEFS, GENS, genRange, MAX_GEN, namedById, type PortDef } from './core/defs';
import { portsOf } from './core/graph';
import { describeLaw, lowestCoord, OMEGA } from './core/law';
import {
  deviants,
  employed,
  feedRate,
  type Labor,
  laborTerms,
  POP,
  POP_BUFF,
  poolSize,
  popCost,
  popOf,
  slotCount,
} from './core/pop';
import {
  BALANCE,
  type Building,
  baseSupplyTerms,
  bottleAtDock,
  buildTerms,
  burnTime,
  type Derived,
  type GameState,
  GEN_FLOOR_INPUT,
  GEN_RATED_SPAN,
  GEN_START_UTIL,
  type GrowthPart,
  genEfficiency,
  generatorTerms,
  genFloorUtil,
  genInputAt,
  genRatedInput,
  genUtilization,
  growthParts,
  isTurning,
  iterRateTerms,
  mindex,
  plainPhi,
  readLimit,
  speedTerms,
  stalledUpstream,
  upkeepOf,
  upkeepTerms,
  upstream,
  wellRate,
} from './core/sim';
import {
  idleNodes,
  researchCost,
  researchTerms,
  runState,
  statTerms,
  type TechNode,
  type Stat as TechStat,
  techLevel,
  techUpkeep,
  techUpkeepTerms,
  upkeepNodes,
} from './core/tech';
import { evalTerms, type Term } from './core/terms';
import { guideNote } from './guide';
import { antimatter, esc, fmtCost, fmtPct, ICON, row, short, sig, withIcon } from './html';

export interface Stat {
  label: string;
  value: string;
  lines: string[]; // 内訳
  port?: number;
}

type Tone = 'good' | 'bad' | '';

function line(k: string, v: string, tone: Tone = ''): string {
  return `<div class="tr sub ${tone}"><span>${k}</span><b>${v}</b></div>`;
}
const note = (text: string) => `<div class="tr sub note">${esc(text)}</div>`;
const bad = (text: string) => `<span class="bad">${text}</span>`;

// 内訳の行。値を変えない項は省く。cost なら大きくするほうを悪い色にする
export function termLines(
  terms: Term[],
  opt: { cost?: boolean; pct?: boolean; fmt?: (x: number) => string } = {},
): string[] {
  const num = (t: Term) =>
    t.pct || (opt.pct && t.op !== 'mul') ? fmtPct(t.value) : (opt.fmt ?? sig)(t.value);
  const tone = (up: boolean): Tone => (up === !opt.cost ? 'good' : 'bad');
  return terms.flatMap((t, i) => {
    if (t.op === 'base') return [line(esc(t.label), num(t))];
    if (t.op === 'cap') {
      const hit = evalTerms(terms.slice(0, i)) > t.value;
      return [line(esc(t.label), `${num(t)}${hit ? ' で頭打ち' : ''}`, hit ? 'bad' : '')];
    }
    if (t.op === 'add') {
      if (!t.value) return [];
      return [line(esc(t.label), `${t.value > 0 ? '+' : ''}${num(t)}`, tone(t.value > 0))];
    }
    if (t.diff && t.value !== 1) {
      const d = evalTerms(terms.slice(0, i)) * (t.value - 1);
      const sign = d < 0 ? '−' : '+';
      const v = `${sign}${Math.abs(d).toFixed(1)}（${sign}${Math.round(Math.abs(t.value - 1) * 100)}%）`;
      return [line(esc(t.label), v, tone(t.value > 1))];
    }
    if (t.value === 1) return t.pct ? [line(esc(t.label), `×${num(t)}`)] : [];
    return [line(esc(t.label), `×${num(t)}`, tone(t.value > 1))];
  });
}

// 1行だけの内訳は値と同じなので出さない
const unlessTrivial = (lines: string[]) => (lines.length > 1 ? lines : []);

// 取得済みなのに効いていないテクノロジー
function idleLines(s: GameState, st: TechStat): string[] {
  return idleNodes(s, st).map((n) => {
    const r = runState(s, n);
    const why = { wait: '支払い待ち', off: '反物質不足で停止中', stop: '手動で停止中', on: '' }[r];
    return line(esc(n.name), why, 'bad');
  });
}

const signed = (x: number) => `${x < 0 ? '' : '+'}${sig(x)}`;

const UNITS: [number, string][] = [
  [365.25 * 86400, '年'],
  [86400, '日'],
  [3600, '時間'],
  [60, '分'],
  [1, '秒'],
];
// 秒数を、読みやすい単位の長さにする
export function duration(sec: number): string {
  const [u, name] = UNITS.find(([u]) => sec >= u) ?? [1, '秒'];
  const x = sec / u;
  const n = x < 10 ? String(Number(x.toFixed(1))) : x < 1e4 ? String(Math.round(x)) : sig(x);
  return `${n}${name}`;
}

// 毎秒 d ずつ進む量を、1 進むのにかかる時間で表す（遅すぎて毎秒の値が読みにくいとき）
const every = (d: number, step: string) => `${duration(1 / Math.abs(d))}ごとに ${step}`;
// 毎秒の値がこれより小さければ、1 進むのにかかる時間で表す
const SLOW = 0.1;
const slow = (d: number) => d !== 0 && Math.abs(d) < SLOW;
// 毎秒 10^d 倍。1 との差が見えないほど小さければ、10 倍になる時間で表す
const slowFactor = (d: number) => d !== 0 && Math.abs(10 ** d - 1) < 1e-3;

// 10^d。1 にごく近ければ、1 との差が見える桁まで出す
function factor(d: number): string {
  const x = Math.abs(10 ** d - 1);
  if (x === 0 || x >= 0.01) return fmt(pow10(num(d)));
  return (10 ** d).toFixed(Math.min(12, 1 - Math.floor(Math.log10(x))));
}

// 値 at が φ_2 で d だけ動く間に、増える（減る）桁数。累乗としてはっきり見える動きなら null
function digitGain(at: Big, d: number): Big | null {
  const y = plainPhi(2, at);
  const x = Math.abs(Math.expm1(d * Math.LN10));
  if (y === null || x === 0 || x >= 0.01) return null;
  return pow10(num(y + Math.log10(x)));
}

// 座標 φ_j で毎秒 d ずつ伸びるときの表記。at は今の値。
// 1 にごく近い累乗（^1.000000001 など）は変化が読み取れないので、今の値に対する倍率で表す。
// 毎秒の変化がごく小さければ、ひと区切り進むのにかかる時間で表す（「3日ごとに +1」）
export function rateLabel(j: number, d: number, at: Big): string {
  const sign = d < 0 ? '−' : '+';
  if (j === 0) {
    if (slow(d)) return every(d, `${sign}1`);
    return `${sign}${fmt(num(Math.abs(d)))} /秒`;
  }
  const times = d < 0 ? '÷' : '×';
  if (j === 1) return slowFactor(d) ? every(d, `${times}10`) : `×${factor(d)} /秒`;
  if (j === 2) {
    const gain = digitGain(at, d);
    if (!gain) return slowFactor(d) ? every(d, `^${d < 0 ? '0.1' : '10'}`) : `^${factor(d)} /秒`;
    if (isPlain(gain) && slowFactor(gain.h)) return every(gain.h, `${times}10`);
    const n = isPlain(gain) ? factor(gain.h) : fmt(pow10(gain));
    return `${times}${n} /秒`;
  }
  const unit =
    j === 3
      ? (x: string) => `塔 ${x}段`
      : j >= OMEGA
        ? (x: string) => `矢印の入れ子 ${x}重`
        : (x: string) => {
            const arrows = j - 1;
            return `10${arrows <= 4 ? '↑'.repeat(arrows) : `↑^${arrows}`} 高さ ${x}`;
          };
  return slow(d) ? every(d, unit(`${sign}1`)) : `${unit(signed(d))} /秒`;
}

// 口の呼び名。向き（入力・出力）ごとに 1, 2 と番号を振り、1つしかなければ番号なし
export function portLabel(ports: PortDef[], pi: number): string {
  const p = ports[pi];
  if (p.kind === 'b') return 'ドック';
  const same = ports.filter((q) => q.io === p.io && q.kind !== 'b');
  const io = p.io === 'in' ? '入力' : '出力';
  return same.length > 1 ? `${io} ${same.indexOf(p) + 1}` : io;
}
// マップの三角と同じ形・色の印
export const portMark = (p: PortDef) => `<span class="pm ${p.io} ${p.kind}"></span>`;

// 対消滅炉の稼働率（定格までの割合）と効率（入力のうち定格に届くまでに使われる割合）
export function generatorRates(gen: number, v: Big): [string, string][] {
  const u = genUtilization(gen, v);
  const e = genEfficiency(gen, v);
  // 級が足りずに生成が 0 のときは、効率に意味がない
  return [
    ['稼働率', fmtPct(u)],
    ['効率', u <= 0 ? '―' : e < 1e-4 ? '0.01% 未満' : fmtPct(e)],
  ];
}

// 素通しになっている理由
function stopReason(b: Building): string {
  if (!b.built) return '建設中';
  if (b.manualStop) return '手動停止';
  if (b.autoStop) return '反物質不足';
  return 'ドックの瓶が使えない';
}

// ドックの状態
function dockText(s: GameState, d: Derived, b: Building): string {
  const k = d.docks.get(b.id);
  const bt = k && s.bottles.find((x) => x.id === k.bottle.bottleId);
  if (bt) {
    const note = k.live ? '' : !b.built || !k.bottle.built ? '（建設中）' : '（瓶を停止中）';
    return `瓶 #${bt.id} ${esc(describeLaw(bt.law))}${note}`;
  }
  return bad(bottleAtDock(s, b) ? '瓶は別のリアクターが使用中' : '瓶がない（素通し）');
}

// 瓶を使っているリアクター
function dockedBy(s: GameState, d: Derived, b: Building): string | null {
  for (const [id, k] of d.docks)
    if (k.live && k.bottle.id === b.id) {
      const r = s.buildings.find((x) => x.id === id);
      return r ? DEFS[r.type].name : null;
    }
  return null;
}

function stateStat(s: GameState, d: Derived, b: Building): Stat {
  const through = portsOf(b.type, b.size).some((p) => p.io === 'out' && p.kind === 'm');
  const pass = through ? '・素通し' : '';
  const st = (value: string, lines: string[] = []) => ({ label: '状態', value, lines });
  if (!b.built)
    return st(`建設中 ${withIcon('a', `${b.progress.toFixed(0)} / ${b.cost.toFixed(0)}`)}`);
  if (b.manualStop) return st(`手動停止${pass}`);
  if (!b.autoStop && dockedBy(s, d, b))
    return st('<span class="part">リアクターの部品</span>', [
      line('発電', 'なし', 'bad'),
      line('入出力の口', '閉鎖', 'bad'),
    ]);
  if (!b.autoStop) return st('<span class="good">稼働中</span>');
  return st(bad(`自動停止（反物質不足${pass}）`), [
    line('今の供給', antimatter(d.supply)),
    line('再開に要る供給', antimatter((d.demand + upkeepOf(s, b, d.docks)) / 0.98), 'bad'),
  ]);
}

// a から b までの隔たり（b のほうが大きい）。値が大きいほど上の段で比べる
export function gapText(a: Big, b: Big): string {
  for (let j = 1; j <= OMEGA; j++) {
    const ya = plainPhi(j, a);
    const yb = plainPhi(j, b);
    if (ya === null || yb === null) continue;
    const x = yb - ya;
    // 桁の差が大きすぎるときは、桁数どうし（累乗）で比べる
    if (j === 1 && x >= 100) continue;
    if (j === 2 && cmp(a, num(10)) <= 0) continue; // 桁数の比にならない
    if (j === 1) return `×${fmt(pow10(num(x)))}`;
    if (j === 2) return `^${fmt(pow10(num(x)))}`;
    if (j === 3) return `塔 +${sig(x)}段`;
    if (j >= OMEGA) return `矢印の入れ子 +${sig(x)}重`;
    const arrows = j - 1;
    return `10${arrows <= 4 ? '↑'.repeat(arrows) : `↑^${arrows}`} 高さ +${sig(x)}`;
  }
  return '比べられないほど大きい差';
}

const MARKS = [0.25, 0.5, 0.75, 1];

// 稼働率の段階ごとの要求値と生成。u は今の稼働率（まだ建てていなければ null）
function markLines(at: (u: number) => Big, rated: number, u: number | null): string[] {
  const unit = (x: Big) => withIcon('m', esc(fmt(x)));
  const reached = (m: number) => u !== null && u >= m - 1e-9;
  return [
    line('0% まで', `${unit(at(0))} 以下`),
    ...MARKS.map((m) =>
      line(
        `${reached(m) ? '✓ ' : ''}${fmtPct(m)}（${withIcon('a', (rated * m).toFixed(1))}）`,
        `${unit(at(m))} 以上`,
        reached(m) ? 'good' : '',
      ),
    ),
  ];
}

// 今の値が、次の段階と 100% にどれだけ足りないか
function shortLines(at: (u: number) => Big, v: Big, u: number): string[] {
  if (u >= 1) return [];
  if (isPlain(v) && v.h <= 0) return [line('足りない量', '物質が流れていない', 'bad')];
  const next = MARKS.find((m) => u < m - 1e-9) ?? 1;
  const to = (m: number) => line(`${fmtPct(m)} まであと`, esc(gapText(v, at(m))), 'bad');
  const start = u <= 0 ? [line('動き出すまであと', esc(gapText(v, at(0))), 'bad')] : [];
  return [...start, to(next), ...(next < 1 ? [to(1)] : [])];
}

const targetName = (gen: number) => namedById(GENS[gen - 1].target).name;

// 対消滅炉の要求値がどう決まるか、次の世代でどうなるか
function genScaleLines(gen: number): string[] {
  const span = fmtPct(GEN_RATED_SPAN);
  const start = fmtPct(GEN_START_UTIL);
  const prev =
    gen <= 1
      ? ''
      : `${fmtPct(genFloorUtil(gen))} は ${fmt(GEN_FLOOR_INPUT)}。${start} は前の目標「${targetName(gen - 1)}」。`;
  const lines = [
    note(
      `0% は ${fmt(genInputAt(gen, 0))}。${prev}100% は、そこから今の目標「${targetName(gen)}」までの ${span} の級`,
    ),
    note('間は値そのものではなく、桁数や塔の高さなどの級で測る'),
  ];
  if (gen < MAX_GEN)
    lines.push(
      line(`次の世代の ${start}`, withIcon('m', esc(fmt(genInputAt(gen + 1, GEN_START_UTIL))))),
      line('次の世代の 100%', withIcon('m', esc(fmt(genInputAt(gen + 1, 1))))),
    );
  return lines;
}

function powerStats(s: GameState, d: Derived, b: Building, ni: number): Stat[] {
  const isGate = b.type === 'gate';
  const gp = isGate ? d.breakdown.gate : d.genPower.get(b.id);
  // 瓶は物質が流れ込んでいないと発電しない（ドックに挿した瓶は部品なので出さない）
  if (gp == null && b.type === 'bottle' && b.built && !b.manualStop && ni >= 0) {
    const docked = [...d.docks.values()].some((k) => k.live && k.bottle.id === b.id);
    if (!docked)
      return [
        {
          label: '反物質生成',
          value: antimatter(0),
          lines: [
            line('入力', '物質が流れ込んでいない', 'bad'),
            note('物質が流れているあいだだけ発電する'),
          ],
        },
      ];
  }
  if (gp == null) return [];
  const out: Stat = { label: '反物質生成', value: antimatter(gp), lines: [] };
  if (isGate || b.type === 'generator') {
    // 具現化装置は、届いた物質で対消滅炉と同じだけ生む（物質は消費しない）
    const v = isGate ? d.gate : d.values.ins[ni][0];
    const rated = genRatedInput(s.gen);
    const u = genUtilization(s.gen, v);
    const at = (x: number) => genInputAt(s.gen, x);
    const full = evalTerms(generatorTerms(s, 1));
    out.lines = termLines([
      ...generatorTerms(s, u),
      ...laborTerms(s, b.type, d.labor.get(b.id), u),
    ]);
    if (u < 1) out.lines.push(line('稼働率 100% なら', antimatter(full)));
    const [util, eff] = generatorRates(s.gen, v);
    const over = cmp(v, rated) > 0;
    const utilStat: Stat = {
      label: util[0],
      value: util[1],
      lines: [
        ...(isGate && !d.linked ? [line('特異点との配線', 'つながっていない', 'bad')] : []),
        line(
          isGate ? '届いている物質' : '今の入力',
          withIcon('m', esc(fmt(v))),
          u < 1 ? 'bad' : 'good',
        ),
        ...shortLines(at, v, u),
        ...markLines(at, full, u),
        ...genScaleLines(s.gen),
        ...(isGate ? [note('対消滅炉と同じ。届いた物質は消費せず、世界へ出る')] : []),
      ],
    };
    if (isGate) return [out, utilStat];
    return [
      out,
      utilStat,
      {
        label: eff[0],
        value: eff[1],
        lines: over
          ? [
              line('定格に達する入力', withIcon('m', esc(fmt(rated)))),
              line('今の入力は定格の', esc(gapText(rated, v)), 'bad'),
              note('超えた分は捨てられる。発散プリズムで分けると、ほかに回せる'),
            ]
          : [],
      },
    ];
  }
  // 瓶の生成は、詰めたときの工場で決まる
  const power = s.bottles.find((x) => x.id === b.bottleId)?.power ?? 0;
  out.lines = termLines([
    { label: '詰めたときの工場の生成', op: 'base', value: power / BALANCE.bottlePower },
    { label: '瓶', op: 'mul', value: BALANCE.bottlePower, pct: true },
    ...laborTerms(s, b.type, d.labor.get(b.id)),
  ]);
  return [out];
}

function upkeepStat(s: GameState, d: Derived, b: Building): Stat {
  const terms = upkeepTerms(s, b, d.docks);
  const lines =
    b.type === 'bottle'
      ? termLines(
          [
            {
              label: '詰めたときの工場の維持費',
              op: 'base',
              value: b.upkeep / BALANCE.bottleUpkeep,
            },
            { label: '瓶', op: 'mul', value: BALANCE.bottleUpkeep, pct: true },
            ...terms.slice(1),
          ],
          { cost: true },
        )
      : termLines(terms, { cost: true });
  return { label: '維持費', value: antimatter(evalTerms(terms)), lines: unlessTrivial(lines) };
}

function readLimitStat(s: GameState, out: Big): Stat | null {
  const limit = readLimit(s);
  if (!limit) return null;
  const klass = statTerms(s, 'readClass');
  const full = cmp(out, limit) >= 0;
  return {
    label: '読み取りの上限',
    value: `${withIcon('r', esc(fmt(limit)))}${full ? ` ${bad('達している')}` : ''}`,
    lines: [
      line('読める級', sig(evalTerms(klass))),
      ...unlessTrivial(termLines(klass)),
      ...idleLines(s, 'readClass'),
      note('上限は 10 ↑^級 高さ（級 1 は 10 の「高さ」乗）'),
      line('高さ', sig(evalTerms(statTerms(s, 'readDigits')))),
      ...unlessTrivial(termLines(statTerms(s, 'readDigits'))),
      ...idleLines(s, 'readDigits'),
    ],
  };
}

// 設備ごとの働き（倍率・回数など）
function workStats(s: GameState, d: Derived, b: Building, ni: number): Stat[] {
  const stats: Stat[] = [];
  const add = (label: string, value: string, lines: string[] = []) =>
    stats.push({ label, value, lines });
  const nd = d.graph.nodes[ni];
  const ins = d.values.ins[ni];
  const outs = d.values.outs[ni];
  const bt = nd.bottleId != null ? s.bottles.find((q) => q.id === nd.bottleId) : null;
  if (b.type === 'well')
    add('湧き出し', withIcon('m', `+${d.linked ? wellRate(s) : 0} /秒`), [
      line(`第${s.gen}世代`, String(wellRate(s))),
      ...(d.linked ? [] : [line('具現化装置まで配線が途切れている', '×0', 'bad')]),
    ]);
  if (b.type === 'bigx' || b.type === 'smallx') {
    const terms = [...statTerms(s, 'xfactor'), ...laborTerms(s, b.type, d.labor.get(b.id))];
    add(
      '倍率',
      nd.active ? `×${sig(evalTerms(terms))}` : bad('×1'),
      nd.active ? unlessTrivial(termLines(terms)) : [line('停止中', '素通し', 'bad')],
    );
  }
  if (bt && b.type === 'bottle') add('増え方', esc(describeLaw(bt.law)));
  const user = dockedBy(s, d, b);
  if (user) add('ドック', `${user}が使用中`);
  if (b.type === 'splitter' && !nd.active) add('分配比', bad('出力 1 へ 100%（素通し）'));
  else if (b.type === 'splitter')
    add(
      '分配比',
      `出力 1 ${Math.round(b.ratio * 100)}% / 出力 2 ${Math.round((1 - b.ratio) * 100)}%`,
    );
  if (b.type === 'iterator' && nd.rotWired)
    add('回数', `入力 2 ${withIcon('r', esc(fmt(ins[2])))}`);
  else if (b.type === 'iterator') {
    add('回数（時間）', withIcon('r', b.count.toFixed(1)));
    const rate = [...iterRateTerms(s, d.speed), ...laborTerms(s, b.type, d.labor.get(b.id))];
    const turning = nd.active && nd.bottleId != null;
    add('回る速さ', withIcon('r', `+${turning ? sig(evalTerms(rate)) : 0} /秒`), [
      ...unlessTrivial(termLines(rate)),
      ...idleLines(s, 'iterRate'),
      ...(turning ? [] : [line(stopReason(b), '×0', 'bad')]),
    ]);
  }
  if (b.type === 'diag')
    add('段上げ m', nd.rotWired ? withIcon('r', esc(fmt(ins[2]))) : '未接続（瓶を1回だけ適用）');
  if (nd.cap != null && nd.active && bt) {
    const hit = mindex(outs[1]) >= nd.cap - 1e-6;
    const [lo, hi] = genRange(s.gen);
    add('出力の上限', hit ? bad('達している') : '余裕あり', [
      ...termLines(statTerms(s, 'readCap'), { pct: true }),
      line('0% の値', withIcon('m', esc(fmt(lo)))),
      line('100% の値', withIcon('m', esc(fmt(hi)))),
      note('カウントで回した出力は、世代の範囲のこの割合まで'),
    ]);
  }
  if (b.type === 'burner' || b.type === 'digitcopy') {
    const st = readLimitStat(s, outs[b.type === 'burner' ? 1 : 2]);
    if (st) stats.push(st);
  }
  if (b.type === 'accel') {
    const mine = d.accelAdd.get(b.id) ?? 0;
    const labor = laborTerms(s, b.type, d.labor.get(b.id));
    add('速さへの上乗せ', nd.active ? `+${sig(mine)}` : bad('+0'), [
      line('カウント', withIcon('r', esc(fmt(ins[0])))),
      note('log₁₀(1 + カウント)'),
      ...(labor.length
        ? termLines([
            { label: 'log₁₀(1 + カウント)', op: 'base', value: mine / labor[0].value },
            ...labor,
          ])
        : []),
    ]);
    const terms = speedTerms(s, d.accelAdd);
    const caps = statTerms(s, 'accelCap');
    add('時間の速さ', `×${sig(d.speed)}`, [
      ...termLines(terms),
      ...(caps.length > 1 ? [line('上限の内訳', ''), ...termLines(caps)] : []),
    ]);
  }
  return stats;
}

// 出力の計算式
function outputLines(s: GameState, d: Derived, b: Building, ni: number, pi: number): string[] {
  const nd = d.graph.nodes[ni];
  const ins = d.values.ins[ni];
  const m = (v: Big) => withIcon('m', esc(fmt(v)));
  const r = (v: Big) => withIcon('r', esc(fmt(v)));
  if (b.type === 'well') {
    const used = d.graph.edges.filter((e) => e.from === ni).length;
    return used > 1
      ? [line('累計', m({ ...ZERO, h: s.wellCount })), line('口で等分', `÷${used}`)]
      : [];
  }
  if (d.graph.cyclic[ni]) return [line('閉路の中にあるため流れない', '', 'bad')];
  if (!nd.active) return pi === 1 ? [line('素通し', m(ins[0]), 'bad')] : [];
  const law = s.bottles.find((q) => q.id === nd.bottleId)?.law;
  switch (b.type) {
    case 'merge':
      return [line('入力 1', m(ins[0])), line('入力 2', `+ ${m(ins[1])}`)];
    case 'bigx':
    case 'smallx':
      return [
        line('入力', m(ins[0])),
        line('倍率', `×${sig(evalTerms(statTerms(s, 'xfactor')) * (nd.boost ?? 1))}`, 'good'),
      ];
    case 'splitter':
      return [
        line('入力', m(ins[0])),
        line('分配比', `×${Math.round((pi === 1 ? b.ratio : 1 - b.ratio) * 100)}%`, 'bad'),
      ];
    case 'iterator':
    case 'diag':
    case 'bottle': {
      if (!law) return [line('瓶がない', '素通し', 'bad')];
      const lines = [line('入力 x', m(ins[0])), line('f = 瓶の増え方', esc(describeLaw(law)))];
      if (b.type === 'iterator') {
        const n = nd.rotWired ? r(ins[2]) : withIcon('r', nd.count.toFixed(1));
        lines.push(line('fⁿ(x) の n', n));
      } else if (b.type === 'diag' && nd.rotWired) lines.push(line('f を段上げする m', r(ins[2])));
      else lines.push(line('f(x)', '1回適用'));
      return lines;
    }
    case 'burner':
    case 'digitcopy': {
      if (portsOf(b.type, b.size)[pi].kind === 'm') return [line('入力のまま', m(ins[0]))];
      const limit = readLimit(s);
      const hit = limit && cmp(d.values.outs[ni][pi], limit) >= 0;
      return [
        line('log₁₀ 入力', m(ins[0])),
        ...(hit ? [line('読み取りの上限', `${r(limit)} で頭打ち`, 'bad')] : []),
      ];
    }
    default:
      return [];
  }
}

function stalledLines(stalled: Building[]): string[] {
  return [...new Set(stalled.map((x) => `${x.type}:${stopReason(x)}`))].map((k) => {
    const same = stalled.filter((x) => `${x.type}:${stopReason(x)}` === k);
    const x = same[0];
    return line(`${DEFS[x.type].name} × ${same.length}`, stopReason(x), 'bad');
  });
}

// 設備で働く Pop と、そのバフ
// 設備で働く Pop。バフそのものは、効く値（倍率・反物質生成など）の内訳に1行として入る
function laborStat(s: GameState, d: Derived, b: Building): Stat | null {
  if (DEFS[b.type].fixed || !b.built) return null;
  const l: Labor = d.labor.get(b.id) ?? { work: 0, dev: 0 };
  const slots = b.size * POP.slotsPerCell;
  const value = `${l.work + l.dev} / ${slots} 人${l.dev ? ` ${bad(`異端者 ${l.dev}`)}` : ''}`;
  const lines = [line('働いている', `${l.work} 人`)];
  if (l.dev) lines.push(line('異端者（労働を拒否）', `${l.dev} 人`, 'bad'));
  const k = POP_BUFF[b.type];
  if (!k) lines.push(note('この設備には、まだ労働者のバフがない'));
  else
    lines.push(
      line(
        '1人あたり',
        b.type === 'generator' || b.type === 'bottle'
          ? `+${(k * popCost(s)).toFixed(2)} /秒（稼働率 100%）`
          : `×${(1 + k).toFixed(2)}`,
      ),
    );
  if (l.dev)
    lines.push(
      note(`異端者はバフを生まず、1人あたり ${fmtPct(POP.deviantPenalty)} 分のマイナスになる`),
    );
  return { label: '労働者', value, lines };
}

export function facilityStats(s: GameState, d: Derived, b: Building): Stat[] {
  const ni = d.nodeIds.indexOf(b.id);
  const stats = [stateStat(s, d, b)];
  if (!DEFS[b.type].fixed) stats.push(upkeepStat(s, d, b));
  const ls = laborStat(s, d, b);
  if (ls) stats.push(ls);
  if (ni < 0) return stats;
  stats.push(...powerStats(s, d, b, ni), ...workStats(s, d, b, ni));
  const stalled = stalledUpstream(s, d, b.id);
  if (stalled.length)
    stats.push({
      label: '上流の素通し',
      value: bad(`${stalled.length}台`),
      lines: stalledLines(stalled),
    });
  const ports = portsOf(b.type, b.size);
  ports.forEach((p, pi) => {
    if (p.kind === 'b') {
      const value = dockText(s, d, b);
      stats.push({ label: `${portMark(p)}${portLabel(ports, pi)}`, value, lines: [], port: pi });
      return;
    }
    const v = p.io === 'in' ? d.values.ins[ni][pi] : d.values.outs[ni][pi];
    const conn = d.connected.get(`${b.id}:${pi}`);
    const cut = d.closed.get(`${b.id}:${pi}`);
    stats.push({
      label: `${portMark(p)}${portLabel(ports, pi)}（${p.kind === 'm' ? '物質' : 'カウント'}）`,
      value: conn
        ? withIcon(p.kind, esc(fmt(v)))
        : cut
          ? bad('閉鎖（流れが切れている）')
          : `<span class="dim">${cut == null ? '未接続' : '閉鎖'}</span>`,
      lines: p.io === 'out' && conn ? outputLines(s, d, b, ni, pi) : [],
      port: pi,
    });
  });
  return stats;
}

// 内訳つきのツールチップ（詳細パネルの行に付ける）
export function statTip(st: Stat): string {
  return `<div class="tn">${st.label}</div>${row('今の値', st.value)}${st.lines.join('')}`;
}

// 建設パレット：次の1台の建設費の内訳
export function buildCostLines(s: GameState, type: BType, bottleId: number | null): string {
  const terms = buildTerms(s, type, bottleId);
  const lines = unlessTrivial(termLines(terms, { cost: true }));
  return lines.length
    ? row('建設費', withIcon('a', evalTerms(terms).toFixed(1))) + lines.join('')
    : '';
}

// 建設パレット：対消滅炉の要求値
export function generatorLines(s: GameState): string {
  const full = evalTerms(generatorTerms(s, 1));
  return [
    row(`第${s.gen}世代の定格`, antimatter(full)),
    ...markLines((u) => genInputAt(s.gen, u), full, null),
    ...genScaleLines(s.gen),
  ].join('');
}

// 研究パネル：値段の内訳と、このあとの値段。ahead は先にキューに並ぶ同じ研究の数
export function researchTip(s: GameState, n: TechNode, name: string, ahead: number): string {
  const lv = techLevel(s, n.id) + ahead;
  const price = (x: number) => withIcon('a', fmtCost(x));
  const cost = researchCost(s, n, ahead);
  const rows = [
    `<div class="tn">${esc(name)}${n.max === 1 ? '' : ` Lv${lv + 1}`}</div>`,
    row('研究の値段', price(cost)),
    ...unlessTrivial(termLines(researchTerms(s, n, ahead), { cost: true, fmt: short })),
  ];
  if (lv + 1 < (n.max ?? Infinity))
    rows.push(row(`次の段（Lv${lv + 2}）`, price(researchCost(s, n, ahead + 1))));
  // 世代が変わると値上がりする。この世代だけの研究は1段目に戻る
  const genScale = n.cost?.genScale ?? 1;
  if (genScale !== 1 && s.gen < MAX_GEN && n.scope === 'gen') {
    const next = { ...s, gen: s.gen + 1, tech: {}, breakthroughs: [] };
    rows.push(
      row(`次の世代${n.max === 1 ? '' : '（Lv1 から）'}`, price(researchCost(next, n))),
      note(`世代ごとに ×${short(genScale)}`),
    );
  }
  return rows.join('');
}

// 研究パネル：維持費の内訳
export function techUpkeepTip(s: GameState, n: TechNode): string {
  return `<div class="tn">維持費</div>${termLines(techUpkeepTerms(s, n), { cost: true }).join('')}`;
}

// 上部バー：供給と維持費の内訳
export function powerTip(s: GameState, d: Derived): string {
  const bd = d.breakdown;
  const u = genUtilization(s.gen, d.gate);
  const gens = [...d.genPower.keys()].filter(
    (id) => s.buildings.find((b) => b.id === id)?.type === 'generator',
  );
  const genFull = evalTerms(generatorTerms(s, 1)) * gens.length;
  const bottles = d.genPower.size - gens.length;
  const supply = [
    row('基本供給', bd.base.toFixed(1)),
    ...unlessTrivial(termLines(baseSupplyTerms(s))),
    row(`マイルストーン × ${s.milestones.length}`, `+${bd.milestones.toFixed(1)}`),
    row('具現化装置', `+${bd.gate.toFixed(1)}`),
    ...termLines(generatorTerms(s, u)),
  ];
  if (gens.length)
    supply.push(
      row(`対消滅炉 × ${gens.length}`, `+${bd.generators.toFixed(1)}`),
      line('平均の稼働率', fmtPct(bd.generators / genFull), bd.generators < genFull ? 'bad' : ''),
    );
  if (bottles) supply.push(row(`封印宇宙 × ${bottles}`, `+${bd.bottles.toFixed(1)}`));
  if (d.popTax > 0)
    supply.push(
      row('税収（Pop の購入）', `+${d.popTax.toFixed(1)}`),
      note('維持費には使えず、建設と研究に回る'),
    );
  const demand: string[] = [];
  let stopped = 0;
  const byType = new Map<BType, { n: number; u: number }>();
  for (const b of s.buildings) {
    if (b.autoStop) stopped++;
    if (!b.built || b.manualStop || b.autoStop || DEFS[b.type].fixed) continue;
    const e = byType.get(b.type) ?? { n: 0, u: 0 };
    byType.set(b.type, { n: e.n + 1, u: e.u + upkeepOf(s, b, d.docks) });
  }
  for (const [t, e] of byType) demand.push(row(`${DEFS[t].name} × ${e.n}`, e.u.toFixed(1)));
  for (const n of upkeepNodes(s))
    if (!s.techOff?.includes(n.id)) demand.push(row(esc(n.name), techUpkeep(s, n).toFixed(1)));
  const off = upkeepNodes(s).filter((n) => s.techOff?.includes(n.id));
  for (const n of off) demand.push(line(esc(n.name), '反物質不足で停止中', 'bad'));
  if (stopped)
    demand.push(
      row(`自動停止中の設備 × ${stopped}`, bad((d.need - d.demand).toFixed(1))),
      line('不足している間', '建設と研究が止まる', 'bad'),
    );
  return `<div class="tn">${ICON.a} 供給 ${(d.supply + d.popTax).toFixed(1)} /秒</div>${supply.join('')}<div class="tn">${ICON.a} 維持費 ${d.need.toFixed(1)} /秒</div>${demand.join('') || row('なし', '')}${popLines(s, d).join('')}${guideNote('反物質は毎秒の予算で、貯められない。稼働中の設備が維持費を食い、余った分で建設と研究が進む。維持費が供給を超えると、新しい設備から自動で止まり、物質が燃え始める。')}`;
}

// Pop の消費と食糧プール（維持費を払った残りから、建設と研究より先に差し引く）
export function popLines(s: GameState, d: Derived): string[] {
  const p = popOf(s);
  const work = employed(p);
  const dev = deviants(p);
  const hungry = p.count - Math.min(p.fed, p.count);
  const rows = [
    `<div class="tn">Pop ${p.count} 人 ・ 消費 ${d.popDemand.toFixed(1)} /秒</div>`,
    ...(d.popTax > 0
      ? [
          line('うち税収で戻る', `−${d.popTax.toFixed(1)} /秒`, 'good'),
          line('正味の消費', `${(d.popDemand - d.popTax).toFixed(1)} /秒`),
        ]
      : []),
    line('働いている', `${work - dev} 人（スロット ${slotCount(s)}）`),
    line('暇', `${p.count - work} 人`),
  ];
  if (dev) rows.push(line('異端者（労働を拒否）', `${dev} 人`, 'bad'));
  if (hungry)
    rows.push(
      line('反物質を受け取れていない', `${hungry} 人`, 'bad'),
      line('最初の1人が飢えるまで', `${short(Math.max(0, POP.T - (p.hungry[0] ?? 0)))} 秒`, 'bad'),
    );
  rows.push(
    line('クレジット', p.credits.toFixed(1)),
    line(
      '食糧プール',
      `${p.pool.toFixed(1)} / ${poolSize(s).toFixed(1)}（+${d.linked && !hungry ? feedRate(s).toFixed(1) : '0'} /秒）`,
      d.linked && !hungry ? '' : 'bad',
    ),
  );
  return rows;
}

// 物質の流れを変える設備1台の働き（流れる順に並べる）
function flowEffect(s: GameState, d: Derived, b: Building): string | null {
  const ni = d.nodeIds.indexOf(b.id);
  const nd = d.graph.nodes[ni];
  const ins = d.values.ins[ni];
  if (!nd.active || d.graph.cyclic[ni]) return null;
  const law = s.bottles.find((x) => x.id === nd.bottleId)?.law;
  const f = law ? esc(describeLaw(law)) : '';
  switch (b.type) {
    case 'bigx':
    case 'smallx':
      return `×${sig(evalTerms(statTerms(s, 'xfactor')) * (nd.boost ?? 1))}`;
    case 'splitter':
      return `${Math.round(b.ratio * 100)}% / ${Math.round((1 - b.ratio) * 100)}%`;
    case 'merge':
      return '2本を足す';
    case 'iterator':
      if (!law) return null;
      return `${f} を ${withIcon('r', nd.rotWired ? esc(fmt(ins[2])) : nd.count.toFixed(1))} 回`;
    case 'diag':
      if (!law) return null;
      return nd.rotWired ? `${f} を ${withIcon('r', esc(fmt(ins[2])))} 段上げ` : f;
    case 'bottle':
      return f || null;
    case 'burner':
      return `カウント ${withIcon('r', esc(fmt(d.values.outs[ni][1])))}`;
    case 'digitcopy':
      return `カウント ${withIcon('r', esc(fmt(d.values.outs[ni][2])))}`;
    default:
      return null;
  }
}

const GOOGOL = namedById('googol').value;

// 上部バー：物質の生成速度の内訳。j は今の増え方の座標（測れていなければ null）
export function matterTip(
  s: GameState,
  d: Derived,
  growth: { label: string; title: string },
  j: number | null,
): string {
  const rows = [
    `<div class="tn">${ICON.m} 具現化された物質</div>`,
    row('世界にある量', withIcon('m', esc(fmt(d.matter)))),
    row('生成速度（直近6秒）', esc(growth.label)),
    note(growth.title),
  ];
  const gate = s.buildings.find((b) => b.type === 'gate');
  const well = s.buildings.find((b) => b.type === 'well');
  if (!gate || !well) return rows.join('');
  const up = upstream(s, d, gate.id);
  if (!d.linked) rows.push(line('特異点から具現化装置までの配線', '途切れている', 'bad'));
  else {
    if (cmp(d.gate, d.matter) < 0)
      rows.push(line('今の流量', withIcon('m', esc(fmt(d.gate))), 'bad'));
    rows.push(...growthRows(s, d, j));
  }
  if (d.shortage > 0)
    rows.push(
      row('反物質の不足で燃える物質', bad(`不足 ${fmtPct(d.shortage)}`)),
      line(
        'このまま燃え尽きるまで（増える分を除く）',
        `${short(burnTime(s) / d.shortage)} 秒`,
        'bad',
      ),
      ...idleLines(s, 'burnTime'),
    );
  // 速さを決めているもの
  const used = d.graph.edges.filter((e) => d.nodeIds[e.from] === well.id).length;
  rows.push(
    `<div class="tn">速さを決めているもの</div>`,
    row('特異点の湧き出し', withIcon('m', `+${d.linked ? wellRate(s) : 0} /秒`)),
    line(`第${s.gen}世代`, `${wellRate(s)} /秒`),
    line('今の累計', withIcon('m', esc(fmt(num(s.wellCount))))),
  );
  if (!d.linked) rows.push(line('配線が途切れている', '×0', 'bad'));
  if (used > 1) rows.push(line('口で等分', `÷${used}`, 'bad'));
  // 同じ働きの設備はまとめる
  const groups = new Map<string, { b: Building; n: number; effect: string }>();
  for (const b of up) {
    const effect = flowEffect(s, d, b);
    if (effect === null) continue;
    const k = `${b.type}:${effect}`;
    groups.set(k, { b, n: (groups.get(k)?.n ?? 0) + 1, effect });
  }
  for (const { b, n, effect } of groups.values())
    rows.push(row(`${DEFS[b.type].name}${n > 1 ? ` × ${n}` : ''}`, effect));
  const types = new Set([...groups.values()].map((g) => g.b.type));
  const xf = types.has('bigx') || types.has('smallx') ? termLines(statTerms(s, 'xfactor')) : [];
  if (xf.length > 1)
    rows.push(row('倍積の倍率', `×${sig(evalTerms(statTerms(s, 'xfactor')))}`), ...xf);
  if (up.some((b) => d.graph.nodes[d.nodeIds.indexOf(b.id)]?.boost))
    rows.push(note('労働者のいる倍積は、そのぶん倍率が高い（上の各行に含む）'));
  const nodeOf = (b: Building) => d.graph.nodes[d.nodeIds.indexOf(b.id)];
  if (up.some((b) => isTurning(nodeOf(b)))) {
    const rate = iterRateTerms(s, d.speed);
    rows.push(
      row('リアクターの回る速さ', withIcon('r', `+${sig(evalTerms(rate))} /秒`)),
      ...unlessTrivial(termLines(rate)),
      ...idleLines(s, 'iterRate'),
    );
    if (up.some((b) => b.type === 'iterator' && laborTerms(s, b.type, d.labor.get(b.id)).length))
      rows.push(note('労働者のいるリアクターは、さらに速く回る（設備ごとの詳細を参照）'));
  }
  if (types.has('burner') || types.has('digitcopy')) {
    const limit = readLimit(s);
    if (limit) {
      const over = up.some((b) => {
        const pi = b.type === 'burner' ? 1 : b.type === 'digitcopy' ? 2 : -1;
        return pi >= 0 && cmp(d.values.outs[d.nodeIds.indexOf(b.id)][pi], limit) >= 0;
      });
      rows.push(
        row(
          '読み取りの上限',
          `${withIcon('r', esc(fmt(limit)))}${over ? ` ${bad('達している')}` : ''}`,
        ),
        ...idleLines(s, 'readClass'),
        ...idleLines(s, 'readDigits'),
      );
    }
  }
  const capped = up.filter((b) => {
    const nd = nodeOf(b);
    const out = d.values.outs[d.nodeIds.indexOf(b.id)][1];
    return nd.active && nd.bottleId != null && nd.cap != null && mindex(out) >= nd.cap - 1e-6;
  });
  if (capped.length)
    rows.push(line(`出力の上限に達したリアクター × ${capped.length}`, '頭打ち', 'bad'));
  const stalled = stalledUpstream(s, d, gate.id);
  if (stalled.length)
    rows.push(row('素通しの設備', bad(`${stalled.length}台`)), ...stalledLines(stalled));
  rows.push(
    guideNote(
      '物質は複製できない。分けたいときは発散プリズムで量を分ける。物質デジタイザーで桁数をカウントに変え、再帰的リアクターのカウント口に入れると、自分の大きさで自分を回せる（対角化）。',
    ),
  );
  return rows.join('');
}

// 流量の伸びを、特異点と時間で回るリアクターに分ける
function growthRows(s: GameState, d: Derived, j: number | null): string[] {
  const coord = j ?? (cmp(d.gate, GOOGOL) < 0 ? 0 : lowestCoord(d.gate, 1));
  const g = growthParts(s, d, coord);
  if (!g) return [];
  const rows = [row('流量の伸び（今後1秒）', rateLabel(coord, g.total, d.gate))];
  // 倍率は大きくても、流量の表示はほとんど動かない。全体の桁数と並べて見せる
  const gain = coord === 2 ? digitGain(d.gate, g.total) : null;
  if (gain)
    rows.push(
      line(
        '桁数の伸び',
        `${g.total < 0 ? '−' : '+'}${fmt(gain)} 桁（全 ${fmt(log10(d.gate))} 桁）`,
      ),
    );
  const sum = g.parts.reduce((a, p) => a + p.d, 0);
  const share = (x: number) =>
    g.total > 0 && x >= 0 && sum > 0 ? `（${fmtPct(x / Math.max(sum, g.total))}）` : '';
  const name = (p: GrowthPart) => {
    const b = s.buildings.find((x) => x.id === p.id);
    if (!b || b.type === 'well') return '特異点の湧き出し';
    const bottle = d.docks.get(b.id)?.bottle.bottleId;
    return `${DEFS[b.type].name}${bottle != null ? `（瓶 #${bottle}）` : ''}`;
  };
  const tone = (x: number): Tone => (x > 0 ? 'good' : x < 0 ? 'bad' : '');
  for (const p of [...g.parts].sort((a, b) => b.d - a.d))
    rows.push(
      line(
        name(p),
        p.tiny ? '測れないほど小さい' : `${rateLabel(coord, p.d, d.gate)}${share(p.d)}`,
        tone(p.d),
      ),
    );
  // 同時に進むことで、別々に進めた合計より増える（減る）分
  const rest = g.total - sum;
  if (g.parts.length > 1 && Math.abs(rest) > Math.abs(g.total) * 0.01)
    rows.push(line('同時に進む分', `${rateLabel(coord, rest, d.gate)}${share(rest)}`, tone(rest)));
  return rows;
}
