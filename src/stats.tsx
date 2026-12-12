import { Fragment, type ReactNode } from 'react';
import { type Big, cmp, fmt, isPlain, log10, num, pow10, ZERO } from './core/big';
import { type BType, DEFS, GENS, genRange, MAX_GEN, namedById, type PortDef } from './core/defs';
import type { Prose } from './core/expr';
import { portsOf } from './core/graph';
import { describeLaw, lowestCoord, OMEGA } from './core/law';
import {
  belief,
  betPerSecond,
  creditValueTerms,
  foodValueTerms,
  GRAHAM_GOSPEL,
  LOTTERY,
  lotteryOf,
  prizeOdds,
  prizes,
  pullsUntilDiagonal,
  RARITY_MARK,
  RARITY_NAME,
  type RarityTier,
  rarityMark,
  rarityScope,
  rarityTier,
  rarityTip,
  ticketPrice,
} from './core/lottery';
import {
  birthPoolCapacity,
  birthPoolDepositPerSecond,
  deviants,
  distractedWorkers,
  employed,
  hasWorkerSlots,
  type Labor,
  laborTerms,
  POP,
  POP_BUFF,
  popConsumptionPerSecond,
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
import { DIAGONAL_FIND } from './core/trees';
import { effectLines } from './effects';
import { guideNote } from './guide';
import {
  antimatter,
  fmtCost,
  fmtPct,
  ICON,
  row,
  short,
  sig,
  textOf,
  tipAttr,
  tipText,
  withIcon,
} from './html';
import { fmtMath, proseNodes } from './math';

export interface Stat {
  label: ReactNode;
  value: ReactNode;
  lines: ReactNode[];
  port?: number;
}

type Tone = 'good' | 'bad' | '';

function line(k: ReactNode, v: ReactNode, tone: Tone = ''): ReactNode {
  return (
    <div className={`tr sub ${tone}`}>
      <span>{k}</span>
      <b>{v}</b>
    </div>
  );
}
const note = (text: Prose) => (
  <>
    <div className="tr sub note">{proseNodes(text)}</div>
  </>
);
const bad = (text: string) => (
  <>
    <span className="bad">{text}</span>
  </>
);

export function termLines(
  terms: Term[],
  options: { cost?: boolean; pct?: boolean; fmt?: (x: number) => string } = {},
): ReactNode[] {
  const num = (t: Term) =>
    t.pct || (options.pct && t.op !== 'mul') ? fmtPct(t.value) : (options.fmt ?? sig)(t.value);
  const tone = (up: boolean): Tone => (up === !options.cost ? 'good' : 'bad');
  return terms.flatMap((t, i) => {
    if (t.op === 'base') return [line(t.label, num(t))];
    if (t.op === 'cap') {
      const hit = evalTerms(terms.slice(0, i)) > t.value;
      return [line(t.label, `${num(t)}${hit ? ' で頭打ち' : ''}`, hit ? 'bad' : '')];
    }
    if (t.op === 'add') {
      if (!t.value) return [];
      return [line(t.label, `${t.value > 0 ? '+' : ''}${num(t)}`, tone(t.value > 0))];
    }
    if (t.diff && t.value !== 1) {
      const d = evalTerms(terms.slice(0, i)) * (t.value - 1);
      const sign = d < 0 ? '−' : '+';
      const v = `${sign}${Math.abs(d).toFixed(1)}（${sign}${Math.round(Math.abs(t.value - 1) * 100)}%）`;
      return [line(t.label, v, tone(t.value > 1))];
    }
    if (t.value === 1) return t.pct ? [line(t.label, `×${num(t)}`)] : [];
    return [line(t.label, `×${num(t)}`, tone(t.value > 1))];
  });
}

const omitSingleLineBreakdown = (lines: ReactNode[]) => (lines.length > 1 ? lines : []);

function idleLines(s: GameState, statName: TechStat): ReactNode[] {
  return idleNodes(s, statName).map((n) => {
    const r = runState(s, n);
    const why = { wait: '支払い待ち', off: '反物質不足で停止中', stop: '手動で停止中', on: '' }[r];
    return line(n.name, why, 'bad');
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
export function duration(sec: number): string {
  const [u, name] = UNITS.find(([u]) => sec >= u) ?? [1, '秒'];
  const x = sec / u;
  const n = x < 10 ? String(Number(x.toFixed(1))) : x < 1e4 ? String(Math.round(x)) : sig(x);
  return `${n}${name}`;
}

const formatInterval = (d: number, step: string) => `${duration(1 / Math.abs(d))}ごとに ${step}`;
const MIN_READABLE_RATE_PER_SECOND = 0.1;
const isSlowRate = (d: number) => d !== 0 && Math.abs(d) < MIN_READABLE_RATE_PER_SECOND;
const slowFactor = (d: number) => d !== 0 && Math.abs(10 ** d - 1) < 1e-3;

function formatPowerOfTenFactor(d: number): string {
  const x = Math.abs(10 ** d - 1);
  if (x === 0 || x >= 0.01) return fmt(pow10(num(d)));
  return (10 ** d).toFixed(Math.min(12, 1 - Math.floor(Math.log10(x))));
}

function digitGainForSmallPowerChange(at: Big, d: number): Big | null {
  const y = plainPhi(2, at);
  const x = Math.abs(Math.expm1(d * Math.LN10));
  if (y === null || x === 0 || x >= 0.01) return null;
  return pow10(num(y + Math.log10(x)));
}

export function rateLabel(j: number, d: number, at: Big): Prose {
  const sign = d < 0 ? '−' : '+';
  if (j === 0) {
    if (isSlowRate(d)) return formatInterval(d, `${sign}1`);
    return `$${sign}${fmt(num(Math.abs(d)))}$ /秒`;
  }
  const times = d < 0 ? '÷' : '×';
  if (j === 1)
    return slowFactor(d) ? formatInterval(d, `${times}10`) : `$×${formatPowerOfTenFactor(d)}$ /秒`;
  if (j === 2) {
    const gain = digitGainForSmallPowerChange(at, d);
    if (!gain)
      return slowFactor(d)
        ? formatInterval(d, `^${d < 0 ? '0.1' : '10'}`)
        : `$^${formatPowerOfTenFactor(d)}$ /秒`;
    if (isPlain(gain) && slowFactor(gain.h)) return formatInterval(gain.h, `${times}10`);
    const n = isPlain(gain) ? formatPowerOfTenFactor(gain.h) : fmt(pow10(gain));
    return `$${times}${n}$ /秒`;
  }
  const unit =
    j === 3
      ? (x: string) => `塔 ${x}段`
      : j >= OMEGA
        ? (x: string) => `矢印の入れ子 ${x}重`
        : (x: string) => {
            const arrows = j - 1;
            return `$10${arrows <= 4 ? '↑'.repeat(arrows) : `↑^${arrows}`}$ 高さ ${x}`;
          };
  return isSlowRate(d) ? formatInterval(d, unit(`${sign}1`)) : `${unit(signed(d))} /秒`;
}

export function portLabel(ports: PortDef[], portIndex: number): string {
  const p = ports[portIndex];
  if (p.kind === 'b') return 'ドック';
  const same = ports.filter((q) => q.io === p.io && q.kind !== 'b');
  const io = p.io === 'in' ? '入力' : '出力';
  return same.length > 1 ? `${io} ${same.indexOf(p) + 1}` : io;
}
export const portMark = (p: PortDef) => (
  <>
    <span className={`pm ${p.io} ${p.kind}`}></span>
  </>
);

export function generatorRates(gen: number, v: Big): [string, string][] {
  const u = genUtilization(gen, v);
  const e = genEfficiency(gen, v);
  return [
    ['稼働率', fmtPct(u)],
    ['効率', u <= 0 ? '―' : e < 1e-4 ? '0.01% 未満' : fmtPct(e)],
  ];
}

function stopReason(b: Building): string {
  if (!b.built) return '建設中';
  if (b.manualStop) return '手動停止';
  if (b.autoStop) return '反物質不足';
  return 'ドックの瓶が使えない';
}

function dockText(s: GameState, d: Derived, b: Building): ReactNode {
  const k = d.docks.get(b.id);
  const bottle = k && s.bottles.find((x) => x.id === k.bottle.bottleId);
  if (bottle) {
    const note = k.live ? '' : !b.built || !k.bottle.built ? '（建設中）' : '（瓶を停止中）';
    return proseNodes(`瓶 #${bottle.id} ${describeLaw(bottle.law)}${note}`);
  }
  return bad(bottleAtDock(s, b) ? '瓶は別のリアクターが使用中' : '瓶がない（素通し）');
}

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
  const statusStat = (value: ReactNode, lines: ReactNode[] = []) => ({
    label: '状態',
    value,
    lines,
  });
  if (!b.built)
    return statusStat(
      <>
        {'建設中 '}
        {withIcon('a', `${b.progress.toFixed(0)} / ${b.cost.toFixed(0)}`)}
      </>,
    );
  if (b.manualStop) return statusStat(`手動停止${pass}`);
  if (!b.autoStop && dockedBy(s, d, b))
    return statusStat(<span className="part">リアクターの部品</span>, [
      line('発電', 'なし', 'bad'),
      line('入出力の口', '閉鎖', 'bad'),
    ]);
  if (!b.autoStop) return statusStat(<span className="good">稼働中</span>);
  return statusStat(bad(`自動停止（反物質不足${pass}）`), [
    line('今の供給', antimatter(d.supply)),
    line('再開に要る供給', antimatter((d.demand + upkeepOf(s, b, d.docks)) / 0.98), 'bad'),
  ]);
}

export function gapText(a: Big, b: Big): Prose {
  for (let j = 1; j <= OMEGA; j++) {
    const ya = plainPhi(j, a);
    const yb = plainPhi(j, b);
    if (ya === null || yb === null) continue;
    const x = yb - ya;
    if (j === 1 && x >= 100) continue;
    if (j === 2 && cmp(a, num(10)) <= 0) continue;
    if (j === 1) return `$×${fmt(pow10(num(x)))}$`;
    if (j === 2) return `$^${fmt(pow10(num(x)))}$`;
    if (j === 3) return `塔 +${sig(x)}段`;
    if (j >= OMEGA) return `矢印の入れ子 +${sig(x)}重`;
    const arrows = j - 1;
    return `$10${arrows <= 4 ? '↑'.repeat(arrows) : `↑^${arrows}`}$ 高さ +${sig(x)}`;
  }
  return '比べられないほど大きい差';
}

const MARKS = [0.25, 0.5, 0.75, 1];

function markLines(at: (u: number) => Big, rated: number, u: number | null): ReactNode[] {
  const unit = (x: Big) => withIcon('m', fmtMath(x));
  const reached = (m: number) => u !== null && u >= m - 1e-9;
  return [
    line(
      '0% まで',
      <>
        {unit(at(0))}
        {' 以下'}
      </>,
    ),
    ...MARKS.map((m) =>
      line(
        <>
          {reached(m) ? '✓ ' : ''}
          {fmtPct(m)}（{withIcon('a', (rated * m).toFixed(1))}）
        </>,
        <>
          {unit(at(m))}
          {' 以上'}
        </>,
        reached(m) ? 'good' : '',
      ),
    ),
  ];
}

function shortLines(at: (u: number) => Big, v: Big, u: number): ReactNode[] {
  if (u >= 1) return [];
  if (isPlain(v) && v.h <= 0) return [line('足りない量', '物質が流れていない', 'bad')];
  const next = MARKS.find((m) => u < m - 1e-9) ?? 1;
  const to = (m: number) => line(`${fmtPct(m)} まであと`, proseNodes(gapText(v, at(m))), 'bad');
  const start = u <= 0 ? [line('動き出すまであと', proseNodes(gapText(v, at(0))), 'bad')] : [];
  return [...start, to(next), ...(next < 1 ? [to(1)] : [])];
}

const targetName = (gen: number) => namedById(GENS[gen - 1].target).name;

function genScaleLines(gen: number): ReactNode[] {
  const span = fmtPct(GEN_RATED_SPAN);
  const start = fmtPct(GEN_START_UTIL);
  const prev =
    gen <= 1
      ? ''
      : `${fmtPct(genFloorUtil(gen))} は $${fmt(GEN_FLOOR_INPUT)}$。${start} は前の目標「${targetName(gen - 1)}」。`;
  const lines: ReactNode[] = [
    note(
      `0% は $${fmt(genInputAt(gen, 0))}$。${prev}100% は、そこから今の目標「${targetName(gen)}」までの ${span} の級`,
    ),
    note('間は値そのものではなく、桁数や塔の高さなどの級で測る'),
  ];
  if (gen < MAX_GEN)
    lines.push(
      line(`次の世代の ${start}`, withIcon('m', fmtMath(genInputAt(gen + 1, GEN_START_UTIL)))),
      line('次の世代の 100%', withIcon('m', fmtMath(genInputAt(gen + 1, 1)))),
    );
  return lines;
}

function powerStats(s: GameState, d: Derived, b: Building, nodeIndex: number): Stat[] {
  const isGate = b.type === 'gate';
  const generatedPower = isGate ? d.breakdown.gate : d.genPower.get(b.id);
  if (generatedPower == null && b.type === 'bottle' && b.built && !b.manualStop && nodeIndex >= 0) {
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
  if (generatedPower == null) return [];
  const out: Stat = { label: '反物質生成', value: antimatter(generatedPower), lines: [] };
  if (isGate || b.type === 'generator') {
    const v = isGate ? d.gate : d.values.inputs[nodeIndex][0];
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
    const utilizationStat: Stat = {
      label: util[0],
      value: util[1],
      lines: [
        ...(isGate && !d.linked ? [line('特異点との配線', 'つながっていない', 'bad')] : []),
        line(
          isGate ? '届いている物質' : '今の入力',
          withIcon('m', fmtMath(v)),
          u < 1 ? 'bad' : 'good',
        ),
        ...shortLines(at, v, u),
        ...markLines(at, full, u),
        ...genScaleLines(s.gen),
        ...(isGate ? [note('対消滅炉と同じ。届いた物質は消費せず、世界へ出る')] : []),
      ],
    };
    if (isGate) return [out, utilizationStat];
    return [
      out,
      utilizationStat,
      {
        label: eff[0],
        value: eff[1],
        lines: over
          ? [
              line('定格に達する入力', withIcon('m', fmtMath(rated))),
              line('今の入力は定格の', proseNodes(gapText(rated, v)), 'bad'),
              note('超えた分は捨てられる。発散プリズムで分けると、ほかに回せる'),
            ]
          : [],
      },
    ];
  }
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
  return {
    label: '維持費',
    value: antimatter(evalTerms(terms)),
    lines: omitSingleLineBreakdown(lines),
  };
}

function readLimitStat(s: GameState, out: Big): Stat | null {
  const limit = readLimit(s);
  if (!limit) return null;
  const klass = statTerms(s, 'readClass');
  const full = cmp(out, limit) >= 0;
  return {
    label: '読み取りの上限',
    value: (
      <>
        {withIcon('r', fmtMath(limit))}
        {full ? <> {bad('達している')}</> : ''}
      </>
    ),
    lines: [
      line('読める級', sig(evalTerms(klass))),
      ...omitSingleLineBreakdown(termLines(klass)),
      ...idleLines(s, 'readClass'),
      note('上限は $10↑^級 高さ$（級 1 は 10 の「高さ」乗）'),
      line('高さ', sig(evalTerms(statTerms(s, 'readDigits')))),
      ...omitSingleLineBreakdown(termLines(statTerms(s, 'readDigits'))),
      ...idleLines(s, 'readDigits'),
    ],
  };
}

function workStats(s: GameState, d: Derived, b: Building, nodeIndex: number): Stat[] {
  const stats: Stat[] = [];
  const add = (label: string, value: ReactNode, lines: ReactNode[] = []) =>
    stats.push({ label, value, lines });
  const node = d.graph.nodes[nodeIndex];
  const inputs = d.values.inputs[nodeIndex];
  const outputs = d.values.outputs[nodeIndex];
  const bottle = node.bottleId != null ? s.bottles.find((q) => q.id === node.bottleId) : null;
  if (b.type === 'well')
    add('湧き出し', withIcon('m', `+${d.linked ? wellRate(s) : 0} /秒`), [
      line(`第${s.gen}世代`, String(wellRate(s))),
      ...(d.linked ? [] : [line('具現化装置まで配線が途切れている', '×0', 'bad')]),
    ]);
  if (b.type === 'bigx' || b.type === 'smallx') {
    const terms = [...statTerms(s, 'xfactor'), ...laborTerms(s, b.type, d.labor.get(b.id))];
    add(
      '倍率',
      node.active ? `×${sig(evalTerms(terms))}` : bad('×1'),
      node.active ? omitSingleLineBreakdown(termLines(terms)) : [line('停止中', '素通し', 'bad')],
    );
  }
  if (bottle && b.type === 'bottle') add('増え方', describeLaw(bottle.law));
  const user = dockedBy(s, d, b);
  if (user) add('ドック', `${user}が使用中`);
  if (b.type === 'splitter' && !node.active) add('分配比', bad('出力 1 へ 100%（素通し）'));
  else if (b.type === 'splitter')
    add(
      '分配比',
      `出力 1 ${Math.round(b.ratio * 100)}% / 出力 2 ${Math.round((1 - b.ratio) * 100)}%`,
    );
  if (b.type === 'iterator' && node.hasCountInput)
    add(
      '回数',
      <>
        {'入力 2 '}
        {withIcon('r', fmtMath(inputs[2]))}
      </>,
    );
  else if (b.type === 'iterator') {
    add('回数（時間）', withIcon('r', b.count.toFixed(1)));
    const rate = [...iterRateTerms(s, d.speed), ...laborTerms(s, b.type, d.labor.get(b.id))];
    const turning = node.active && node.bottleId != null;
    add('回る速さ', withIcon('r', `+${turning ? sig(evalTerms(rate)) : 0} /秒`), [
      ...omitSingleLineBreakdown(termLines(rate)),
      ...idleLines(s, 'iterRate'),
      ...(turning ? [] : [line(stopReason(b), '×0', 'bad')]),
    ]);
  }
  if (b.type === 'diag')
    add(
      '段上げ m',
      node.hasCountInput ? withIcon('r', fmtMath(inputs[2])) : '未接続（瓶を1回だけ適用）',
    );
  if (node.cap != null && node.active && bottle) {
    const hit = mindex(outputs[1]) >= node.cap - 1e-6;
    const [lo, hi] = genRange(s.gen);
    add('出力の上限', hit ? bad('達している') : '余裕あり', [
      ...termLines(statTerms(s, 'readCap'), { pct: true }),
      line('0% の値', withIcon('m', fmtMath(lo))),
      line('100% の値', withIcon('m', fmtMath(hi))),
      note('カウントで回した出力は、世代の範囲のこの割合まで'),
    ]);
  }
  if (b.type === 'burner' || b.type === 'digitcopy') {
    const facilityStat = readLimitStat(s, outputs[b.type === 'burner' ? 1 : 2]);
    if (facilityStat) stats.push(facilityStat);
  }
  if (b.type === 'accel') {
    const mine = d.accelAdd.get(b.id) ?? 0;
    const labor = laborTerms(s, b.type, d.labor.get(b.id));
    add('速さへの上乗せ', node.active ? `+${sig(mine)}` : bad('+0'), [
      line('カウント', withIcon('r', fmtMath(inputs[0]))),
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

function outputLines(
  s: GameState,
  d: Derived,
  b: Building,
  nodeIndex: number,
  portIndex: number,
): ReactNode[] {
  const node = d.graph.nodes[nodeIndex];
  const inputs = d.values.inputs[nodeIndex];
  const m = (v: Big) => withIcon('m', fmtMath(v));
  const r = (v: Big) => withIcon('r', fmtMath(v));
  if (b.type === 'well') {
    const used = d.graph.edges.filter((e) => e.from === nodeIndex).length;
    return used > 1
      ? [line('累計', m({ ...ZERO, h: s.wellCount })), line('口で等分', `÷${used}`)]
      : [];
  }
  if (d.graph.cyclic[nodeIndex]) return [line('閉路の中にあるため流れない', '', 'bad')];
  if (!node.active) return portIndex === 1 ? [line('素通し', m(inputs[0]), 'bad')] : [];
  const law = s.bottles.find((q) => q.id === node.bottleId)?.law;
  switch (b.type) {
    case 'merge':
      return [
        line('入力 1', m(inputs[0])),
        line(
          '入力 2',
          <>
            {'+ '}
            {m(inputs[1])}
          </>,
        ),
      ];
    case 'bigx':
    case 'smallx':
      return [
        line('入力', m(inputs[0])),
        line('倍率', `×${sig(evalTerms(statTerms(s, 'xfactor')) * (node.boost ?? 1))}`, 'good'),
      ];
    case 'splitter':
      return [
        line('入力', m(inputs[0])),
        line('分配比', `×${Math.round((portIndex === 1 ? b.ratio : 1 - b.ratio) * 100)}%`, 'bad'),
      ];
    case 'iterator':
    case 'diag':
    case 'bottle': {
      if (!law) return [line('瓶がない', '素通し', 'bad')];
      const lines: ReactNode[] = [
        line('入力 x', m(inputs[0])),
        line('f = 瓶の増え方', describeLaw(law)),
      ];
      if (b.type === 'iterator') {
        const n = node.hasCountInput ? r(inputs[2]) : withIcon('r', node.count.toFixed(1));
        lines.push(line('fⁿ(x) の n', n));
      } else if (b.type === 'diag' && node.hasCountInput)
        lines.push(line('f を段上げする m', r(inputs[2])));
      else lines.push(line('f(x)', '1回適用'));
      return lines;
    }
    case 'burner':
    case 'digitcopy': {
      if (portsOf(b.type, b.size)[portIndex].kind === 'm')
        return [line('入力のまま', m(inputs[0]))];
      const limit = readLimit(s);
      const hit = limit && cmp(d.values.outputs[nodeIndex][portIndex], limit) >= 0;
      return [
        line('log₁₀ 入力', m(inputs[0])),
        ...(hit
          ? [
              line(
                '読み取りの上限',
                <>
                  {r(limit)}
                  {' で頭打ち'}
                </>,
                'bad',
              ),
            ]
          : []),
      ];
    }
    default:
      return [];
  }
}

function stalledLines(stalled: Building[]): ReactNode[] {
  return [...new Set(stalled.map((x) => `${x.type}:${stopReason(x)}`))].map((k) => {
    const same = stalled.filter((x) => `${x.type}:${stopReason(x)}` === k);
    const x = same[0];
    return line(`${DEFS[x.type].name} × ${same.length}`, stopReason(x), 'bad');
  });
}

function laborStat(s: GameState, d: Derived, b: Building): Stat | null {
  if (DEFS[b.type].fixed || !b.built || !hasWorkerSlots(b.type)) return null;
  const l: Labor = d.labor.get(b.id) ?? { workingCount: 0, deviantCount: 0 };
  const slots = b.size * POP.slotsPerCell;
  const value = (
    <>
      {l.workingCount + l.deviantCount}
      {' / '}
      {slots}
      {' 人'}
      {l.deviantCount ? <> {bad(`異端者 ${l.deviantCount}`)}</> : ''}
    </>
  );
  const lines: ReactNode[] = [line('働いている', `${l.workingCount} 人`)];
  if (l.deviantCount) lines.push(line('異端者（労働を拒否）', `${l.deviantCount} 人`, 'bad'));
  const k = POP_BUFF[b.type];
  if (b.type === 'lab')
    lines.push(
      line('1人あたり', 'くじの成果の査読者 +1'),
      note('研究所には、バフのある設備が埋まったあとの手の空いた労働者が入る'),
    );
  else if (!k) lines.push(note('この設備には、まだ労働者のバフがない'));
  else
    lines.push(
      line(
        '1人あたり',
        b.type === 'generator' || b.type === 'bottle'
          ? `+${(k * popConsumptionPerSecond(s)).toFixed(2)} /秒（稼働率 100%）`
          : `×${(1 + k).toFixed(2)}`,
      ),
    );
  if (l.deviantCount)
    lines.push(
      note(`異端者はバフを生まず、1人あたり ${fmtPct(POP.deviantPenalty)} 分のマイナスになる`),
    );
  return { label: '労働者', value, lines };
}

const RARITY_ORDER: RarityTier[] = [3, 2, 1, 'diagonal'];

function prizeTip(s: GameState, n: TechNode): ReactNode {
  const diagonal = n.id === DIAGONAL_FIND;
  const effects = effectLines(s, n);
  return (
    <>
      <div className="tn">{n.name}</div>
      {line(
        diagonal ? '対角線天井でだけ出る' : rarityTip(n),
        n.scope === 'permanent' ? '永続' : 'この世代',
      )}
      {effects.length
        ? effects.map((text) => <Fragment key={text}>{note(text)}</Fragment>)
        : note('効果はない。これまでのどれとも違うことだけは保証されている')}
      {!diagonal && prizeOdds(s, n) === 0 && note('今は条件を満たしていないので出ない')}
    </>
  );
}

export function PrizeList({ s }: { s: GameState }) {
  const listed = prizes(s).sort(
    (a, b) => RARITY_ORDER.indexOf(rarityTier(a)) - RARITY_ORDER.indexOf(rarityTier(b)),
  );
  return (
    <details className="prize-list">
      <summary>当たりの一覧（{listed.length + 1} 種）</summary>
      <div
        className="row prize"
        data-prize-row="gospel"
        {...tipText('表示義務のため掲載しています')}
      >
        <span className="k">
          {tierMark('gospel', GRAHAM_GOSPEL.mark)} {GRAHAM_GOSPEL.name}
        </span>
        <span className="v">{GRAHAM_GOSPEL.odds}</span>
      </div>
      {listed.map((n) => {
        const odds = prizeOdds(s, n);
        const lv = techLevel(s, n.id);
        return (
          <div key={n.id} className="row prize" data-prize-row={n.id} {...tipAttr(prizeTip(s, n))}>
            <span className="k">
              <RarityMark n={n} /> {n.name}
              {lv > 0 && <span className="badge">Lv{lv}</span>}
            </span>
            <span className="v">
              {n.id === DIAGONAL_FIND ? '天井のみ' : odds > 0 ? fmtPct(odds) : '対象外'}
            </span>
          </div>
        );
      })}
    </details>
  );
}

function kioskStats(s: GameState): Stat[] {
  const l = lotteryOf(s);
  return [
    {
      label: '対角線天井まで',
      value: <span data-lottery="pity">あと {pullsUntilDiagonal(l)} 回</span>,
      lines: [
        line('通算の販売', `${l.pulls} 回`),
        note(
          `通算 ${LOTTERY.pityEvery} 回ごとに、これまでに出たどれとも違う成果が出ます（対角線天井）`,
        ),
      ],
    },
    {
      label: 'Pop の確信「そろそろ出る」',
      value: <span data-lottery="belief">{Math.round(belief(l) * 100)}%</span>,
      lines: [
        line(`${RARITY_NAME[3]} が出ていない連続`, `${l.dry} 回`),
        note('各回の抽選は独立です。'),
      ],
    },
  ];
}

export function facilityStats(s: GameState, d: Derived, b: Building): Stat[] {
  const nodeIndex = d.nodeIds.indexOf(b.id);
  const stats = [stateStat(s, d, b)];
  if (!DEFS[b.type].fixed) stats.push(upkeepStat(s, d, b));
  const ls = laborStat(s, d, b);
  if (ls) stats.push(ls);
  if (b.type === 'kiosk' && b.built) stats.push(...kioskStats(s));
  if (nodeIndex < 0) return stats;
  stats.push(...powerStats(s, d, b, nodeIndex), ...workStats(s, d, b, nodeIndex));
  const stalled = stalledUpstream(s, d, b.id);
  if (stalled.length)
    stats.push({
      label: '上流の素通し',
      value: bad(`${stalled.length}台`),
      lines: stalledLines(stalled),
    });
  const ports = portsOf(b.type, b.size);
  ports.forEach((p, portIndex) => {
    if (p.kind === 'b') {
      const value = dockText(s, d, b);
      stats.push({
        label: (
          <>
            {portMark(p)}
            {portLabel(ports, portIndex)}
          </>
        ),
        value,
        lines: [],
        port: portIndex,
      });
      return;
    }
    const v =
      p.io === 'in'
        ? d.values.inputs[nodeIndex][portIndex]
        : d.values.outputs[nodeIndex][portIndex];
    const isConnected = d.connected.get(`${b.id}:${portIndex}`);
    const cut = d.closed.get(`${b.id}:${portIndex}`);
    stats.push({
      label: (
        <>
          {portMark(p)}
          {portLabel(ports, portIndex)}（{p.kind === 'm' ? '物質' : 'カウント'}）
        </>
      ),
      value: isConnected ? (
        withIcon(p.kind, fmtMath(v))
      ) : cut ? (
        bad('閉鎖（流れが切れている）')
      ) : (
        <span className="dim">{cut == null ? '未接続' : '閉鎖'}</span>
      ),
      lines: p.io === 'out' && isConnected ? outputLines(s, d, b, nodeIndex, portIndex) : [],
      port: portIndex,
    });
  });
  return stats;
}

export function statTip(facilityStat: Stat): ReactNode {
  return (
    <>
      <div className="tn">{facilityStat.label}</div>
      {row('今の値', facilityStat.value)}
      {facilityStat.lines}
    </>
  );
}

export function buildCostLines(s: GameState, type: BType, bottleId: number | null): ReactNode {
  const terms = buildTerms(s, type, bottleId);
  const lines = omitSingleLineBreakdown(termLines(terms, { cost: true }));
  return lines.length ? (
    <>
      {row('建設費', withIcon('a', evalTerms(terms).toFixed(1)))}
      {lines}
    </>
  ) : (
    ''
  );
}

export function generatorLines(s: GameState): ReactNode {
  const full = evalTerms(generatorTerms(s, 1));
  return [
    row(`第${s.gen}世代の定格`, antimatter(full)),
    ...markLines((u) => genInputAt(s.gen, u), full, null),
    ...genScaleLines(s.gen),
  ];
}

export function researchTip(s: GameState, n: TechNode, name: string, ahead: number): ReactNode {
  const lv = techLevel(s, n.id) + ahead;
  const price = (x: number) => withIcon('a', fmtCost(x));
  const cost = researchCost(s, n, ahead);
  const rows: ReactNode[] = [
    <div key="heading" className="tn">
      {name}
      {n.max === 1 ? '' : ` Lv${lv + 1}`}
    </div>,
    row('研究の値段', price(cost)),
    ...omitSingleLineBreakdown(termLines(researchTerms(s, n, ahead), { cost: true, fmt: short })),
  ];
  if (lv + 1 < (n.max ?? Infinity))
    rows.push(row(`次の段（Lv${lv + 2}）`, price(researchCost(s, n, ahead + 1))));
  const genScale = n.cost?.genScale ?? 1;
  if (genScale !== 1 && s.gen < MAX_GEN && n.scope === 'gen') {
    const next = { ...s, gen: s.gen + 1, tech: {}, breakthroughs: [] };
    rows.push(
      row(`次の世代${n.max === 1 ? '' : '（Lv1 から）'}`, price(researchCost(next, n))),
      note(`世代ごとに ×${short(genScale)}`),
    );
  }
  return rows;
}

export function techUpkeepTip(s: GameState, n: TechNode): ReactNode {
  return (
    <>
      <div className="tn">維持費</div>
      {termLines(techUpkeepTerms(s, n), { cost: true })}
    </>
  );
}

export function powerTip(s: GameState, d: Derived): ReactNode {
  const powerBreakdown = d.breakdown;
  const u = genUtilization(s.gen, d.gate);
  const gens = [...d.genPower.keys()].filter(
    (id) => s.buildings.find((b) => b.id === id)?.type === 'generator',
  );
  const genFull = evalTerms(generatorTerms(s, 1)) * gens.length;
  const bottles = d.genPower.size - gens.length;
  const supply = [
    row('基本供給', powerBreakdown.base.toFixed(1)),
    ...omitSingleLineBreakdown(termLines(baseSupplyTerms(s))),
    row(`マイルストーン × ${s.milestones.length}`, `+${powerBreakdown.milestones.toFixed(1)}`),
    row('具現化装置', `+${powerBreakdown.gate.toFixed(1)}`),
    ...termLines(generatorTerms(s, u)),
  ];
  if (gens.length)
    supply.push(
      row(`対消滅炉 × ${gens.length}`, `+${powerBreakdown.generators.toFixed(1)}`),
      line(
        '平均の稼働率',
        fmtPct(powerBreakdown.generators / genFull),
        powerBreakdown.generators < genFull ? 'bad' : '',
      ),
    );
  if (bottles) supply.push(row(`封印宇宙 × ${bottles}`, `+${powerBreakdown.bottles.toFixed(1)}`));
  const demand: ReactNode[] = [];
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
    if (!s.techOff?.includes(n.id)) demand.push(row(n.name, techUpkeep(s, n).toFixed(1)));
  const off = upkeepNodes(s).filter((n) => s.techOff?.includes(n.id));
  for (const n of off) demand.push(line(n.name, '反物質不足で停止中', 'bad'));
  if (stopped)
    demand.push(
      row(`自動停止中の設備 × ${stopped}`, bad((d.need - d.demand).toFixed(1))),
      line('不足している間', '建設と研究が止まる', 'bad'),
    );
  return (
    <>
      <div className="tn">
        {ICON.a}
        {' 供給 '}
        {d.supply.toFixed(1)}
        {' /秒'}
      </div>
      {supply}
      <div className="tn">
        {ICON.a}
        {' 維持費 '}
        {d.need.toFixed(1)}
        {' /秒'}
      </div>
      {demand.length ? demand : row('なし', '')}
      {popLines(s, d)}
      {guideNote(
        '反物質は毎秒の予算で、貯められない。稼働中の設備が維持費を食い、余った分で建設と研究が進む。維持費が供給を超えると、新しい設備から自動で止まり、物質が燃え始める。',
      )}
    </>
  );
}

export function popLines(s: GameState, d: Derived): ReactNode[] {
  const p = popOf(s);
  const employedCount = employed(p);
  const deviantCount = deviants(p);
  const hungry = p.count - Math.min(p.fed, p.count);
  const rows: ReactNode[] = [
    <div key="heading" className="tn">
      {ICON.a}
      {' Pop の消費 '}
      {(d.popDemand - d.popTax).toFixed(1)}
      {' /秒'}
    </div>,
    line('Pop あたり消費', `${popConsumptionPerSecond(s).toFixed(2)} /秒`),
    line('税収', `−${d.popTax.toFixed(1)} /秒`, d.popTax > 0 ? 'good' : ''),
    ...(d.popTax > 0 ? [note('維持費には使えず、建設と研究に回る')] : []),
    line('働いている', `${employedCount - deviantCount} 人（スロット ${slotCount(s)}）`),
    line('無職', `${p.count - employedCount} 人`),
    line('クレジット', p.credits.toFixed(1)),
  ];
  const distracted = distractedWorkers(p);
  if (deviantCount - distracted)
    rows.push(line('異端者（労働を拒否）', `${deviantCount - distracted} 人`, 'bad'));
  if (distracted)
    rows.push(
      line('上の空（食費までくじに回した）', `${distracted} 人`, 'bad'),
      note('上の空の Pop は異端者と同じく設備の足を引く。賃金は出る'),
    );
  if (hungry)
    rows.push(
      line('反物質を受け取れていない', `${hungry} 人`, 'bad'),
      line(
        '最初の1人が飢えるまで',
        `${short(Math.max(0, POP.starvationSeconds - (p.hungry[0] ?? 0)))} 秒`,
        'bad',
      ),
    );
  rows.push(
    line(
      '食糧プール',
      `${p.pool.toFixed(1)} / ${birthPoolCapacity(s).toFixed(1)}（+${d.linked && !hungry ? birthPoolDepositPerSecond(s).toFixed(1) : '0'} /秒）`,
      d.linked && !hungry ? '' : 'bad',
    ),
  );
  return rows;
}

function flowEffect(s: GameState, d: Derived, b: Building): ReactNode {
  const nodeIndex = d.nodeIds.indexOf(b.id);
  const node = d.graph.nodes[nodeIndex];
  const inputs = d.values.inputs[nodeIndex];
  if (!node.active || d.graph.cyclic[nodeIndex]) return null;
  const law = s.bottles.find((x) => x.id === node.bottleId)?.law;
  const f = law ? describeLaw(law) : '';
  switch (b.type) {
    case 'bigx':
    case 'smallx':
      return `×${sig(evalTerms(statTerms(s, 'xfactor')) * (node.boost ?? 1))}`;
    case 'splitter':
      return `${Math.round(b.ratio * 100)}% / ${Math.round((1 - b.ratio) * 100)}%`;
    case 'merge':
      return '2本を足す';
    case 'iterator':
      if (!law) return null;
      return (
        <>
          {f}
          {' を '}
          {withIcon('r', node.hasCountInput ? fmtMath(inputs[2]) : node.count.toFixed(1))}
          {' 回'}
        </>
      );
    case 'diag':
      if (!law) return null;
      return node.hasCountInput ? (
        <>
          {f}
          {' を '}
          {withIcon('r', fmtMath(inputs[2]))}
          {' 段上げ'}
        </>
      ) : (
        f
      );
    case 'bottle':
      return f || null;
    case 'burner':
      return (
        <>
          {'カウント '}
          {withIcon('r', fmtMath(d.values.outputs[nodeIndex][1]))}
        </>
      );
    case 'digitcopy':
      return (
        <>
          {'カウント '}
          {withIcon('r', fmtMath(d.values.outputs[nodeIndex][2]))}
        </>
      );
    default:
      return null;
  }
}

const GOOGOL = namedById('googol').value;

export function matterTip(
  s: GameState,
  d: Derived,
  growth: { label: ReactNode; title: Prose },
  j: number | null,
): ReactNode {
  const rows: ReactNode[] = [
    <div key="heading" className="tn">
      {ICON.m}
      {' 具現化された物質'}
    </div>,
    row('世界にある量', withIcon('m', fmtMath(d.matter))),
    row('生成速度（直近6秒）', growth.label),
    note(growth.title),
  ];
  const gate = s.buildings.find((b) => b.type === 'gate');
  const well = s.buildings.find((b) => b.type === 'well');
  if (!gate || !well) return rows;
  const up = upstream(s, d, gate.id);
  if (!d.linked) rows.push(line('特異点から具現化装置までの配線', '途切れている', 'bad'));
  else {
    if (cmp(d.gate, d.matter) < 0)
      rows.push(line('今の流量', withIcon('m', fmtMath(d.gate)), 'bad'));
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
  const used = d.graph.edges.filter((e) => d.nodeIds[e.from] === well.id).length;
  rows.push(
    <div className="tn">速さを決めているもの</div>,
    row('特異点の湧き出し', withIcon('m', `+${d.linked ? wellRate(s) : 0} /秒`)),
    line(`第${s.gen}世代`, `${wellRate(s)} /秒`),
    line('今の累計', withIcon('m', fmtMath(num(s.wellCount)))),
  );
  if (!d.linked) rows.push(line('配線が途切れている', '×0', 'bad'));
  if (used > 1) rows.push(line('口で等分', `÷${used}`, 'bad'));
  const groups = new Map<string, { b: Building; n: number; effect: ReactNode }>();
  for (const b of up) {
    const effect = flowEffect(s, d, b);
    if (effect === null) continue;
    const k = `${b.type}:${textOf(effect)}`;
    groups.set(k, { b, n: (groups.get(k)?.n ?? 0) + 1, effect });
  }
  for (const { b, n, effect } of groups.values())
    rows.push(
      row(
        <>
          {DEFS[b.type].name}
          {n > 1 ? (
            <>
              {' × '}
              {n}
            </>
          ) : (
            ''
          )}
        </>,
        effect,
      ),
    );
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
      ...omitSingleLineBreakdown(termLines(rate)),
      ...idleLines(s, 'iterRate'),
    );
    if (up.some((b) => b.type === 'iterator' && laborTerms(s, b.type, d.labor.get(b.id)).length))
      rows.push(note('労働者のいるリアクターは、さらに速く回る（設備ごとの詳細を参照）'));
  }
  if (types.has('burner') || types.has('digitcopy')) {
    const limit = readLimit(s);
    if (limit) {
      const over = up.some((b) => {
        const portIndex = b.type === 'burner' ? 1 : b.type === 'digitcopy' ? 2 : -1;
        return (
          portIndex >= 0 && cmp(d.values.outputs[d.nodeIds.indexOf(b.id)][portIndex], limit) >= 0
        );
      });
      rows.push(
        row(
          '読み取りの上限',
          <>
            {withIcon('r', fmtMath(limit))}
            {over ? <> {bad('達している')}</> : ''}
          </>,
        ),
        ...idleLines(s, 'readClass'),
        ...idleLines(s, 'readDigits'),
      );
    }
  }
  const capped = up.filter((b) => {
    const node = nodeOf(b);
    const out = d.values.outputs[d.nodeIds.indexOf(b.id)][1];
    return (
      node.active && node.bottleId != null && node.cap != null && mindex(out) >= node.cap - 1e-6
    );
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
  return rows;
}

function growthRows(s: GameState, d: Derived, j: number | null): ReactNode[] {
  const coord = j ?? (cmp(d.gate, GOOGOL) < 0 ? 0 : lowestCoord(d.gate, 1));
  const g = growthParts(s, d, coord);
  if (!g) return [];
  const rows: ReactNode[] = [
    row('流量の伸び（今後1秒）', proseNodes(rateLabel(coord, g.total, d.gate))),
  ];
  const gain = coord === 2 ? digitGainForSmallPowerChange(d.gate, g.total) : null;
  if (gain)
    rows.push(
      line(
        '桁数の伸び',
        proseNodes(`$${g.total < 0 ? '−' : '+'}${fmt(gain)}$ 桁（全 $${fmt(log10(d.gate))}$ 桁）`),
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
        p.tiny ? '測れないほど小さい' : proseNodes(`${rateLabel(coord, p.d, d.gate)}${share(p.d)}`),
        tone(p.d),
      ),
    );
  const rest = g.total - sum;
  if (g.parts.length > 1 && Math.abs(rest) > Math.abs(g.total) * 0.01)
    rows.push(
      line(
        '同時に進む分',
        proseNodes(`${rateLabel(coord, rest, d.gate)}${share(rest)}`),
        tone(rest),
      ),
    );
  return rows;
}

export function lotteryValueTip(s: GameState, d: Derived): ReactNode {
  const bet = betPerSecond(s, d.venue);
  const l = lotteryOf(s);
  return [
    row('1 回の値段', `${fmtCost(ticketPrice(s))} クレジット`),
    line('この世代に引いた回数', `${l.pullsThisGen} 回`),
    note(`引くたびに ×${LOTTERY.priceGrowth} ずつ値上がりし、世代が変わると戻る`),
    line('貯まった購入資金', `${fmtCost(l.fund)} クレジット`),
    <div key="heading" className="tn">
      クレジット 1 の行き先
    </div>,
    ...termLines(creditValueTerms(), { fmt: short }),
    row('反物質として戻る', withIcon('a', short(evalTerms(creditValueTerms())))),
    ...termLines(foodValueTerms(), { fmt: short }),
    row('食費なら戻る', withIcon('a', short(evalTerms(foodValueTerms())))),
    line('Pop にとっての期待値', '−100%', 'bad'),
    note('当たった成果はすべて工場のものになる'),
    row('いまの売上', `${short(bet)} クレジット/秒`),
    row('胴元の取り分', antimatter(bet * LOTTERY.houseCut)),
  ];
}

const tierMark = (tier: RarityTier, text: string) => (
  <em className="rarity" data-rarity={tier} data-verbatim="">
    {text}
  </em>
);

export function RarityMark({ n }: { n: TechNode }) {
  return (
    <em className="rarity" data-rarity={rarityTier(n)} data-verbatim="" {...tipText(rarityTip(n))}>
      {rarityMark(n)}
    </em>
  );
}

export function oddsTip(): ReactNode {
  return [
    <div key="heading" className="tn">
      排出率
    </div>,
    ...([3, 2, 1] as const).map((k) => (
      <Fragment key={k}>
        {line(
          <>
            {tierMark(k, RARITY_MARK[k])} {RARITY_NAME[k]}（{rarityScope(k)}）
          </>,
          fmtPct(LOTTERY.odds[k]),
        )}
      </Fragment>
    )),
    line(
      <>
        {tierMark('gospel', GRAHAM_GOSPEL.mark)} {GRAHAM_GOSPEL.name}
      </>,
      GRAHAM_GOSPEL.odds,
    ),
    note('最後の 1 行は表示義務のため掲載しています'),
    note(
      `通算 ${LOTTERY.pityEvery} 回ごとに、これまでに出たどれとも違う成果が出ます（対角線天井）`,
    ),
  ];
}
