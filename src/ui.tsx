import { type CSSProperties, Fragment, type ReactNode } from 'react';
import { type Big, cmp, isPlain, num, strength, toNumber } from './core/big';
import {
  BREAKTHROUGHS,
  type BType,
  DEFS,
  GENS,
  MAX_GEN,
  NAMED,
  type Named,
  namedById,
} from './core/defs';
import type { Prose } from './core/expr';
import { proseText } from './core/expr';
import { canFlip, portsOf } from './core/graph';
import { type Hex, hexKey } from './core/hex';
import { describeLaw, lawClass, lowestCoord, phi } from './core/law';
import { measurePace, type Pace, PaceMeter, waitFor } from './core/pace';
import { birthPoolCapacity, deviants, distractedWorkers, employed, popOf } from './core/pop';
import {
  type Bottle,
  type Building,
  bestBottleLevel,
  canAscend,
  canSubBottle,
  costOf,
  currentTarget,
  type Derived,
  type DockSpot,
  type GameState,
  occupancy,
  pipeFlow,
  placedCut,
  plainPhi,
  turningGrows,
  wellRate,
} from './core/sim';
import { available, expireGenTech, obtainable, techLevel, treeOf } from './core/tech';
import { fmtWait, type Wait } from './core/wait';
import { glossaryContent } from './glossary';
import { guideNote, guideOn, guideStep, toolKeys } from './guide';
import {
  antimatter,
  fmtPct,
  ICON,
  row,
  textOf,
  tipAttr,
  tipContent,
  tipText,
  withIcon,
} from './html';
import { fmtMath, math, proseNodes, strengthMath } from './math';
import { Mounts } from './react-ui';
import { requireValue } from './required';
import {
  buildCostLines,
  facilityStats,
  generatorLines,
  matterTip,
  PrizeList,
  powerTip,
  rateLabel,
  statTip,
} from './stats';
import { type TipSource, TipStack } from './tips';

export type Tool =
  | { kind: 'select' }
  | { kind: 'build'; type: BType; bottleId: number | null }
  | { kind: 'pipe'; pipe: 'm' | 'r' }
  | { kind: 'remove' }
  | { kind: 'move'; id: number };

export interface MapTip {
  content: ReactNode;
  place: boolean;
}

export const SPEEDS = [1, 2, 4];

export type PeekId = number | 'final';

export interface UIHandlers {
  setTool(t: Tool): void;
  togglePause(): void;
  setSpeed(n: number): void;
  rotateSelected(): void;
  flipSelected(): void;
  toggleStop(): void;
  startMove(): void;
  removeSelected(): void;
  setRatio(v: number): void;
  askAscend(): void;
  askSubBottle(): void;
  toggleGuide(): void;
  togglePanorama(): void;
  peek(id: PeekId): void;
  unpeek(): void;
}

const $ = (id: string) => requireValue(document.getElementById(id));
const tipKey = (label: string, ...keys: string[]) =>
  tipAttr(
    <>
      {label}
      {keys.map((k) => (
        <>
          {' '}
          <kbd>{k}</kbd>
        </>
      ))}
    </>,
  );
const tipDef = (name: string, en: string, desc: Prose, extra: ReactNode = null) =>
  tipAttr(
    <>
      <div className="tn">{name}</div>
      {en ? <div className="te">{en}</div> : ''}
      <div className="td">{proseNodes(desc)}</div>
      {extra}
    </>,
  );
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

export const PALETTE_ORDER: BType[] = [
  'lab',
  'kiosk',
  'merge',
  'bigx',
  'smallx',
  'splitter',
  'generator',
  'iterator',
  'burner',
  'accel',
  'diag',
  'digitcopy',
];

export interface Progress {
  ratio: number;
  unit: string;
  cur: string;
  goal: string;
}

function fmtNum(x: number): string {
  if (Math.abs(x) >= 1e6) return x.toExponential(2).replace('e+', 'e');
  if (Math.abs(x) >= 100) return Math.floor(x).toLocaleString('en-US');
  return x.toFixed(2);
}

const GOOGOL = namedById('googol').value;

export function progressInfo(cur: Big, target: Big): Progress {
  const val = (j: number, x: Big) => {
    const y = phi(j, x);
    return isPlain(y) ? y.h : Infinity;
  };
  const mk = (unit: string, v: number, t: number, show: (x: number) => string): Progress => {
    const ratio = Math.max(0, Math.min(1, v / t));
    return {
      ratio: Number.isFinite(ratio) ? ratio : v === Infinity ? 1 : 0,
      unit,
      cur: Number.isFinite(v) ? show(v) : '—',
      goal: show(t),
    };
  };
  if (target.n > 1) return mk('矢印の入れ子', cur.n, target.n, (x) => `${Math.floor(x)}重`);
  if (target.n === 1) {
    const arrows = (x: Big): Big => (x.n >= 1 ? { ...x, n: x.n - 1 } : num(x.k));
    const p = progressInfo(arrows(cur), arrows(target));
    return { ...p, unit: `矢印数の${p.unit}` };
  }
  if (target.k === 0)
    return mk('値', isPlain(cur) ? Math.max(0, cur.h) : Infinity, target.h, (x) => fmtNum(x));
  if (target.k === 1) return mk('桁数', Math.max(0, val(1, cur)), target.h, (x) => fmtNum(x));
  if (target.k === 2 && target.h < 4.5) {
    if (isPlain(phi(2, target)))
      return mk('桁数の桁数', Math.max(0, val(2, cur)), val(2, target), (x) => fmtNum(x));
    const log3 = (x: Big) => val(1, phi(2, x));
    return mk('桁数の桁数の桁数', Math.max(0, log3(cur)), log3(target), (x) => fmtNum(x));
  }
  const k = target.k;
  const label = k === 2 ? '塔の高さ（10↑↑）' : `高さ（10${k <= 4 ? '↑'.repeat(k) : `↑^${k}`}）`;
  return mk(label, Math.max(0, val(k + 1, cur)), target.h, (x) => x.toFixed(2));
}

export function fmtTime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const ss = s.toString().padStart(2, '0');
  return h > 0 ? `${h}:${m.toString().padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export function queueEta(sec: number): { text: string; tip?: string } {
  const f = fmtWait(num(Math.max(0, sec)));
  return {
    text: `すべて終わるまで ${proseText(f.text)}`,
    tip: f.years && proseText(f.years),
  };
}

function nextMilestone(s: GameState) {
  return NAMED.find((n) => !s.milestones.includes(n.id)) ?? NAMED[NAMED.length - 1];
}

const GOAL_CHASE_TIME_CONSTANT_SECONDS = 0.25;

function hudSource(target: HTMLElement): TipSource | null {
  const term = target.dataset.term;
  const content = term ? glossaryContent(term) : tipContent(target);
  if (!content) return null;
  const r = target.getBoundingClientRect();
  return {
    key: term ? `term:${term}` : 'tip',
    content,
    anchor: r,
    allowsNestedTerms: true,
    positionForSize: (w, h) => {
      const side = target.closest('#palette, #tech')?.getBoundingClientRect();
      const insp = target.closest('#inspector')?.getBoundingClientRect();
      const box = (target.closest('.tb') ?? target).getBoundingClientRect();
      const x = side ? side.right + 8 : insp ? insp.left - 8 - w : r.left;
      const y =
        side || insp
          ? r.top
          : box.bottom + 6 + h > window.innerHeight - 8
            ? box.top - 6 - h
            : box.bottom + 6;
      return [x, y];
    },
  };
}

function mapSource(map: MapTip, mx: number, my: number): TipSource | null {
  if (!map.content) return null;
  return {
    key: 'map',
    content: map.content,
    anchor: new DOMRect(mx, my, 0, 0),
    allowsNestedTerms: false,
    className: map.place ? 'place' : undefined,
    positionForSize: (w, h) => {
      const [right, left, down] = map.place ? [64, 64, 44] : [18, 14, 16];
      const x = mx + right + w > window.innerWidth ? mx - left - w : mx + right;
      return [x, Math.min(window.innerHeight - h - 8, my + down)];
    },
  };
}

export class UI {
  paletteSig = '';
  peeking: PeekId | null = null;
  peekSig = '';
  tools = requireValue($('palette').querySelector<HTMLElement>('.pal-body'));
  hintMin = false;
  actionsSig = '';
  mounts = new Mounts();
  info: HTMLElement;
  msEl: HTMLElement;
  msOpen = false;

  private events = new AbortController();

  constructor(h: UIHandlers) {
    this.info = $('topbar');
    this.listen(this.tools, 'click', (e) => {
      const el = (e.target as HTMLElement).closest('[data-tool]') as HTMLElement | null;
      if (!el || el.classList.contains('locked')) return;
      const t = requireValue(el.dataset.tool);
      if (t === 'select') h.setTool({ kind: 'select' });
      else if (t === 'remove') h.setTool({ kind: 'remove' });
      else if (t === 'pipe-m') h.setTool({ kind: 'pipe', pipe: 'm' });
      else if (t === 'pipe-r') h.setTool({ kind: 'pipe', pipe: 'r' });
      else if (t.startsWith('bottle:'))
        h.setTool({ kind: 'build', type: 'bottle', bottleId: Number(t.slice(7)) });
      else h.setTool({ kind: 'build', type: t as BType, bottleId: null });
    });
    this.listen($('topbar'), 'click', (e) => {
      const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!el) return;
      const a = requireValue(el.dataset.act);
      if (a === 'pause') h.togglePause();
      else if (a.startsWith('speed')) h.setSpeed(Number(a.slice(5)));
      else if (a === 'guide') h.toggleGuide();
      else if (a === 'pano') h.togglePanorama();
    });
    this.listen($('topbar'), 'pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('[data-act="milestones"]')) this.msOpen = !this.msOpen;
    });
    this.msEl = document.createElement('div');
    this.msEl.id = 'milestones';
    this.msEl.className = 'hidden';
    $('app').append(this.msEl);
    this.listen(document, 'pointerdown', (e) => {
      const t = e.target as HTMLElement;
      if (this.msOpen && !this.msEl.contains(t) && !t.closest('[data-act="milestones"]'))
        this.msOpen = false;
    });
    this.listen($('inspector'), 'click', (e) => {
      const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!el) return;
      const a = requireValue(el.dataset.act);
      if (a === 'rot') h.rotateSelected();
      else if (a === 'flip') h.flipSelected();
      else if (a === 'move') h.startMove();
      else if (a === 'stop') h.toggleStop();
      else if (a === 'remove') h.removeSelected();
      else if (a === 'peek' && el.dataset.id) h.peek(Number(el.dataset.id));
    });
    this.listen(document, 'click', (e) => {
      const pk = (e.target as HTMLElement).closest('.tooltip [data-peek]') as HTMLElement | null;
      if (!pk) return;
      this.tips.close(0);
      h.peek(Number(pk.dataset.peek));
    });
    this.listen($('peekbar'), 'click', (e) => {
      if ((e.target as HTMLElement).closest('[data-act="unpeek"]')) h.unpeek();
    });
    this.listen($('inspector'), 'input', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.id === 'ratio') h.setRatio(Number(t.value) / 100);
    });
    this.listen($('actions'), 'click', (e) => {
      const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!el) return;
      if (el.dataset.act === 'ascend') h.askAscend();
      if (el.dataset.act === 'sub') h.askSubBottle();
    });
    this.listen(window, 'pointermove', (e) => {
      this.pointer =
        e.buttons === 0 && e.pointerType !== 'touch' ? { x: e.clientX, y: e.clientY } : null;
    });
    this.listen(document.documentElement, 'pointerleave', () => (this.pointer = null));
    this.listen($('hint'), 'click', () => {
      this.hintMin = !this.hintMin;
      $('hint').classList.toggle('min', this.hintMin);
    });
  }

  private listen<K extends keyof GlobalEventHandlersEventMap>(
    target: EventTarget,
    type: K,
    listener: (event: GlobalEventHandlersEventMap[K]) => void,
  ) {
    target.addEventListener(type, listener as EventListener, { signal: this.events.signal });
  }

  dispose() {
    this.events.abort();
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.tips.close(0);
    $('modal').onclick = null;
    this.mounts.dispose();
    this.msEl.remove();
  }

  update(
    s: GameState,
    d: Derived,
    tool: Tool,
    selected: Building | null,
    paused: boolean,
    speed: number,
  ) {
    this.topbar(s, d, paused, speed);
    this.milestones(s, d);
    this.palette(s, tool);
    this.inspector(s, d, selected);
    this.actions(s);
    this.hint(s, d, tool, selected);
    this.peekBar(s, d);
  }

  peekBar(s: GameState, d: Derived) {
    const el = $('peekbar');
    const final = this.peeking === 'final';
    const b = this.peeking != null ? s.bottles.find((x) => x.id === this.peeking) : null;
    const on = final || !!b;
    document.body.classList.toggle('peeking', on);
    el.classList.toggle('hidden', !on);
    if (!on) {
      this.peekSig = '';
      return;
    }
    const sig = `${this.peeking}`;
    if (sig === this.peekSig) return;
    this.peekSig = sig;
    const p = popOf(s);
    let workingCount = 0;
    let deviantCount = 0;
    for (const l of d.labor.values()) {
      workingCount += l.workingCount;
      deviantCount += l.deviantCount;
    }
    const sites = d.labor.size;
    const pop = p.count ? (
      <>
        {'Pop '}
        {p.count}
        {' 人 ・ 働く '}
        {workingCount}
        {' 人（'}
        {sites}
        {' 台）'}
        {deviantCount ? (
          <>
            {' ・ '}
            <span className="warn">
              {'異端 '}
              {deviantCount}
            </span>
          </>
        ) : (
          ''
        )}
        {' ・ 暇 '}
        {p.count - workingCount - deviantCount}
      </>
    ) : (
      'Pop はいない'
    );
    const cleared = s.status === 'cleared';
    const head = b ? (
      <>
        瓶 #{b.id}
        {' の中 '}
        <small>
          {b.sub ? '詰め直し' : `第${b.gen}世代`}
          ・詰めた時点
        </small>
      </>
    ) : (
      <>
        {cleared ? '到達' : '墓標'}{' '}
        <small>
          第{s.gen}
          世代・
          {cleared ? 'グラハム数を超えた時点' : '燃え尽きた時点'}
        </small>
      </>
    );
    const law = b ? (
      <>
        {` ・ ${lawClass(b.law)}：`}
        {proseNodes(describeLaw(b.law))}
      </>
    ) : (
      ''
    );
    this.mounts.render(
      el,
      <>
        <div className="pk-t">{head}</div>
        <div className="pk-s">
          {pop}
          {law}
        </div>
        <div className="pk-s pk-note">
          設備をクリックすると詳細。中の瓶には潜れない（棚から覗く）
        </div>
        <button type="button" className="btn" data-act="unpeek">
          戻る (Esc)
        </button>
      </>,
    );
  }

  topbar(s: GameState, d: Derived, paused: boolean, speed: number) {
    const sup = d.supply + d.popTax;
    const dem = d.need;
    const full = Math.max(sup, dem, d.projectedDemand, 1);
    const tgt = currentTarget(s);
    const next = nextMilestone(s);
    const pg = progressInfo(d.matter, next.value);
    const tgtProg = s.targetReached ? '✓ 到達' : fmtPct(progressInfo(d.matter, tgt.value).ratio);
    const growth = this.growth(s, d);
    const burn = burnText(s, d);
    const eta = this.eta(d, next);
    const tip = powerTip(s, d);
    const p = this.pointer;
    const onMatter = p && document.elementFromPoint(p.x, p.y)?.closest('.tb.matter');
    const matter = onMatter ? matterTip(s, d, growth, this.rate?.j ?? null) : '';
    this.fill(
      'left',
      <>
        <div className="tb power" {...tipAttr(tip)}>
          <div className="lab">
            {ICON.a}
            {' 反物質 供給 / 維持 / 余剰'}
          </div>

          <div className="gauge">
            <div className="dem" style={{ width: `${(Math.min(dem, sup) / full) * 100}%` }}></div>
            {dem > sup ? (
              <div
                className="over"
                style={{
                  left: `${(sup / full) * 100}%`,
                  width: `${((dem - sup) / full) * 100}%`,
                }}
              ></div>
            ) : (
              ''
            )}
          </div>

          <div className="val">
            {sup.toFixed(1)}
            {' / '}
            {dem.toFixed(1)}
            {' / '}
            <span style={{ color: d.surplus > 0 ? 'var(--green)' : 'var(--red)' }}>
              {(sup - dem).toFixed(1)}
            </span>
          </div>

          {d.warnProjected ? (
            <div className="warn">
              {'⚠ 建設中のものが完成すると不足（見込み '}
              {d.projectedDemand.toFixed(1)}）
            </div>
          ) : (
            ''
          )}

          {popBar(s)}
        </div>

        <div className={`tb matter${burn ? ' burn' : ''}`} {...tipAttr(matter)}>
          <div className="lab">
            {ICON.m}
            {' 具現化された物質 '}
            <span className="badge">{growth.label}</span>
          </div>

          <div className="val">{fmtMath(d.matter)}</div>

          <div className="lab">
            {burn ?? (
              <>
                {d.linked ? (
                  ''
                ) : (
                  <>
                    <span className="warn">途絶 ― 具現化装置が止まっています</span>
                    {' ・ '}
                  </>
                )}
                {'最大 '}
                {fmtMath(s.maxValue)}
              </>
            )}
          </div>
        </div>
      </>,
    );
    this.fill(
      'goal',
      <>
        <div className="lab goal-head">
          <span
            className={s.targetReached ? 'ok' : ''}
            {...tipAttr([
              s.gen === MAX_GEN ? 'クリア条件' : 'アセンション（瓶詰め）の条件',
              guideNote(
                `具現化装置に届く物質を大きくして、世代の大目標を目指す。届いたらアセンションで工場を瓶に詰め、次の世代の部品にする。第${MAX_GEN}世代でグラハム数を超えればクリア。`,
              ),
            ])}
          >
            第{s.gen}
            {'世代 / '}
            {MAX_GEN}
            {' ・ '}
            {s.gen === MAX_GEN ? 'クリア' : '瓶詰め'}：{tgt.name} {tgtProg}
          </span>
          <button
            type="button"
            className={`ms-open ${this.msOpen ? 'on' : ''}`}
            data-act="milestones"
          >
            {'一覧 '}
            {this.msOpen ? '▴' : '▾'}
          </button>
        </div>

        <div className="val">
          <span className="dim">次 ▸</span> {next.name}{' '}
          <span className="badge">{proseNodes(next.note)}</span>
        </div>
      </>,
    );
    this.goalBar(s, next.id, pg.ratio, progressInfo(s.genMax, next.value).ratio, paused);
    this.fill(
      'num',
      <div className="lab prog-num">
        <span className="now">
          {pg.unit} <b>{pg.cur}</b>
          {' / '}
          {pg.goal}（{fmtPct(pg.ratio)}）
        </span>
        {eta}
      </div>,
    );
    this.fill(
      'clock',
      <div className="clock">
        <span className="lab">経過</span>
        <span className="val">{fmtTime(s.time)}</span>
      </div>,
    );
    this.fill(
      'controls',
      <div className="controls">
        <button
          type="button"
          data-act="pause"
          className={paused ? 'on' : ''}
          {...tipKey(paused ? '再開' : '一時停止', 'Space')}
        >
          {paused ? '▶ 再開' : '⏸ 停止'}
        </button>

        {SPEEDS.map((n) => (
          <>
            <button
              type="button"
              data-act={`speed${n}`}
              className={speed === n ? (paused ? 'kept' : 'on') : ''}
              {...tipKey('時間の速さ', '-', '+')}
            >
              ×{n}
            </button>
          </>
        ))}

        <button type="button" data-act="pano" {...tipKey('全景', 'Tab', 'ホイール')}>
          全景
        </button>

        <button
          type="button"
          data-act="guide"
          className={guideOn() ? 'on' : ''}
          {...tipKey(guideOn() ? 'ガイドを隠す' : 'ガイドを表示', 'H')}
        >
          ガイド
        </button>
      </div>,
    );
    const slots = this.topbarSlots;
    this.mounts.render(
      this.info,
      <>
        <div className="slot" data-slot="left">
          {slots.left}
        </div>
        <div className="tb goal">
          <div className="slot" data-slot="goal">
            {slots.goal}
          </div>
          {this.goalMeter}
          <div className="slot" data-slot="num">
            {slots.num}
          </div>
        </div>
        <div className="tb state">
          <div className="slot" data-slot="clock">
            {slots.clock}
          </div>
          <div className="slot" data-slot="controls">
            {slots.controls}
          </div>
        </div>
      </>,
    );
  }

  setContent(el: HTMLElement, content: ReactNode) {
    this.mounts.render(el, content);
  }

  private topbarSlots: Record<string, ReactNode> = {};
  private goalMeter: ReactNode = null;

  private fill(slot: string, content: ReactNode) {
    this.topbarSlots[slot] = content;
  }

  private goalBar(s: GameState, goal: string, ratio: number, peak: number, paused: boolean) {
    const at = this.chaseGoal(s, goal, ratio);
    const state = this.rewinding ? 'back' : this.stuck ? 'stall' : this.rate ? 'up' : '';
    const fell = peak - ratio > 0.003;
    const name = [
      'gauge',
      'goal-bar',
      state,
      fell && 'fell',
      (paused || s.status !== 'play') && 'still',
    ]
      .filter(Boolean)
      .join(' ');
    this.goalMeter = (
      <div
        className={name}
        style={{ '--at': `${at * 100}%`, '--peak': `${peak * 100}%` } as CSSProperties}
      >
        <div className="lost" />
        <div className="prog" />
        <div className="light" />
        <div className="peak" />
      </div>
    );
  }

  goalShown: { s: GameState; gen: number; goal: string; at: number; t: number } | null = null;
  chaseGoal(s: GameState, goal: string, ratio: number): number {
    const t = performance.now() / 1000;
    const last = this.goalShown;
    let at = ratio;
    if (last && last.s === s && last.gen === s.gen) {
      const from = last.goal === goal ? last.at : 0;
      at = ratio + (from - ratio) * Math.exp(-(t - last.t) / GOAL_CHASE_TIME_CONSTANT_SECONDS);
    }
    this.goalShown = { s, gen: s.gen, goal, at, t };
    return at;
  }

  meter = new PaceMeter();
  rate: Pace | null = null;
  stuck = false;
  rewinding = false;
  growth(s: GameState, d: Derived): { label: ReactNode; title: Prose } {
    this.meter.record(s, d);
    const sm = this.meter.samples;
    this.rate = null;
    this.stuck = !d.linked;
    const first = sm[0];
    const end = sm[sm.length - 1];
    this.rewinding = d.shortage > 0 && first && end.t > first.t && cmp(end.v, first.v) < 0;
    if (this.rewinding) {
      this.stuck = true;
      const j = cmp(first.v, GOOGOL) < 0 ? 0 : lowestCoord(first.v, 1);
      const at = (v: Big) => (j === 0 ? toNumber(v) : (plainPhi(j, v) ?? 0));
      return {
        label: proseNodes(rateLabel(j, (at(end.v) - at(first.v)) / (end.t - first.t), end.v)),
        title: '反物質の不足で燃える量が、増える量を上回っています',
      };
    }
    if (!d.linked)
      return { label: '停止', title: '配線がつながっていないので、具現化装置が止まっています' };
    const span = this.meter.span();
    if (!span)
      return { label: strengthMath(d.matter), title: '値の大きさから見た急成長階層での目安' };
    const [a, , c] = span;
    this.stuck = cmp(c.v, a.v) <= 0;
    if (this.stuck)
      return {
        label: '停滞',
        title: '流量が伸びていないか、世界にある量に比べて小さすぎます',
      };
    if (cmp(c.v, GOOGOL) < 0) {
      const rate = (toNumber(c.v) - toNumber(a.v)) / (c.t - a.t);
      this.rate = { j: 0, d: rate, a: rate };
      return {
        label: proseNodes(rateLabel(0, rate, c.v)),
        title: `毎秒の増分（値の大きさの目安 $${strength(d.matter)}$）`,
      };
    }
    const clock = s.wellCount / wellRate(s) - (s.time - c.t);
    this.rate = measurePace(span, clock, turningGrows(s, d));
    if (this.rate) {
      const { j, d: rate } = this.rate;
      const growthClass = lawClass({ kind: 'shift', j, d: rate });
      return {
        label: proseNodes(rateLabel(j, rate, c.v)),
        title: `増え方：${growthClass}級（値の大きさの目安 $${strength(d.matter)}$）`,
      };
    }
    return { label: strengthMath(d.matter), title: '値の大きさから見た急成長階層での目安' };
  }

  eta(d: Derived, next: Named): ReactNode {
    const f = next.id === 'tree3' ? null : this.waitText(d.matter, next.value);
    if (!f)
      return this.stuck ? (
        <span className="wait">
          {'・ '}
          {this.rewinding ? '遠ざかっている' : '停滞'}
        </span>
      ) : (
        ''
      );
    const tip = f.years
      ? tipText(proseNodes(f.text === f.years ? f.text : `${f.text}（${f.years}）`))
      : { ...tipText(proseNodes(f.text)), 'data-tip-clipped': '' };
    return (
      <span className="wait" {...tip}>
        {'・ 見込み '}
        {proseNodes(f.text)}
      </span>
    );
  }

  milestones(s: GameState, d: Derived) {
    this.msEl.classList.toggle('hidden', !this.msOpen);
    if (!this.msOpen) {
      return;
    }
    const goal = this.info.querySelector('.tb.goal');
    if (goal) {
      const r = goal.getBoundingClientRect();
      const left = Math.min(r.left, window.innerWidth - this.msEl.offsetWidth - 10);
      this.msEl.style.left = `${Math.max(10, left)}px`;
      this.msEl.style.top = `${r.bottom + 6}px`;
    }
    const next = nextMilestone(s);
    const rows = NAMED.map((n) => {
      const g = GENS.findIndex((x) => x.target === n.id) + 1;
      const reached = s.milestones.includes(n.id);
      const tag = n.id === 'tree3' ? '届かない星' : g ? `第${g}世代の大目標` : '';
      let wait = '';
      let tip: ReturnType<typeof tipText> | undefined;
      if (reached) wait = '到達';
      else if (n.id === 'tree3') wait = '―';
      else {
        const f: Wait = this.waitText(d.matter, n.value) ?? { text: '―' };
        wait = f.text;
        if (f.years) tip = tipText(proseNodes(f.years));
      }
      const classNames = [
        reached ? 'reached' : '',
        n === next ? 'next' : '',
        g === s.gen ? 'cur' : '',
      ].join(' ');
      return (
        <div key={n.id} className={`ms-row ${classNames}`}>
          <span className="ic">{reached ? '✓' : n === next ? '▸' : '・'}</span>
          <span className="nm">
            {n.name} <span className="note">{proseNodes(n.note)}</span>
            {tag ? (
              <>
                {' '}
                <span className="tag">{tag}</span>
              </>
            ) : (
              ''
            )}
          </span>
          <span
            className="wait"
            {...(tip ?? { ...tipText(proseNodes(wait)), 'data-tip-clipped': '' })}
          >
            {proseNodes(wait)}
          </span>
        </div>
      );
    });
    const head = this.rate
      ? '今の増え方のまま待った場合の見込み'
      : this.rewinding
        ? '宇宙が巻き戻っています'
        : d.linked
          ? '増え方を測っています…'
          : '具現化装置が止まっています';
    const content = (
      <>
        <div className="ms-head">
          マイルストーン
          <span>{head}</span>
        </div>
        <div className="ms-list">{rows}</div>
      </>
    );

    const list = this.msEl.querySelector('.ms-list');
    const top = list ? list.scrollTop : 0;
    this.mounts.render(this.msEl, content);
    const nl = this.msEl.querySelector('.ms-list');
    if (nl) nl.scrollTop = top;
  }

  waitText(cur: Big, target: Big): Wait | null {
    const w = this.rate && waitFor(this.rate, cur, target);
    return w ? fmtWait(w) : null;
  }

  palette(s: GameState, tool: Tool) {
    const toolKey =
      tool.kind === 'build'
        ? `${tool.type}:${tool.bottleId}`
        : tool.kind === 'pipe'
          ? `pipe-${tool.pipe}`
          : tool.kind;
    const items = PALETTE_ORDER.filter((t) => s.unlocked.includes(t));
    const sig = JSON.stringify([
      toolKey,
      items,
      s.bottles.length,
      s.bottles.map((b) => !!b.snap).join(),
      s.buildings.map((b) => b.type + b.bottleId).join(),
      s.unlocked,
      items.map((t) => costOf(s, t, null)),
      s.bottles.map((b) => costOf(s, 'bottle', b.id)),
      items.includes('generator') && textOf(generatorLines(s)),
      guideOn(),
    ]);
    if (sig === this.paletteSig) return;
    this.paletteSig = sig;
    let hk = 1;
    const tools = items.map((t) => {
      const def = DEFS[t];
      const { build, upkeep } = costOf(s, t, null);
      const up = Number(upkeep.toFixed(1));
      const k = hk <= 9 ? String(hk++) : '';
      const sel = toolKey === `${t}:null` ? 'sel' : '';
      const extra = t === 'iterator' || t === 'diag' ? ' +瓶' : '';
      return (
        <button
          type="button"
          key={t}
          className={`tool ${sel}`}
          data-tool={t}
          {...tipDef(def.name, def.en, def.desc, [
            buildCostLines(s, t, null),
            t === 'generator' ? generatorLines(s) : null,
          ])}
        >
          <span className="sw" style={{ background: hex(def.color) }}></span>
          <span className="nm">
            {def.name}{' '}
            <small style={{ color: 'var(--dim)' }}>
              {def.size}
              マス
            </small>
          </span>
          <span className="key">{k}</span>
          <span className="cost">
            {'建設 '}
            {withIcon('a', build.toFixed(0))}
            {' ・ 維持 '}
            {withIcon('a', String(up))}
            {extra}
          </span>
        </button>
      );
    });
    const hasRot = s.unlocked.includes('burner');
    const pipes = (
      <>
        <button
          type="button"
          className={`tool ${toolKey === 'pipe-m' ? 'sel' : ''}`}
          data-tool="pipe-m"
          {...tipDef(
            '物質パイプ',
            'MATTER CONDUIT',
            '物質を運ぶ管。ドラッグした順につながり、隣に並べただけではつながらない。枝分かれはしない。',
          )}
        >
          <span className="sw" style={{ background: 'var(--amber)' }}></span>
          <span className="nm">{withIcon('m', '物質パイプ')}</span>
          <span className="key">P</span>
          <span className="cost">無料・すぐ完成</span>
        </button>

        <button
          type="button"
          className={`tool ${toolKey === 'pipe-r' ? 'sel' : ''} ${hasRot ? '' : 'locked'}`}
          data-tool="pipe-r"
          {...tipDef(
            'カウントパイプ',
            'COUNT CONDUIT',
            'カウント（再帰的リアクター・対角化炉が何回適用するか）を運ぶ管。',
          )}
        >
          <span className="sw" style={{ background: 'var(--cyan)' }}></span>
          <span className="nm">{withIcon('r', 'カウントパイプ')}</span>
          <span className="key">O</span>
          <span className="cost">
            {hasRot ? '無料・すぐ完成' : '物質デジタイザーの解放後に使える'}
          </span>
        </button>

        <button
          type="button"
          className={`tool ${toolKey === 'remove' ? 'sel' : ''}`}
          data-tool="remove"
          {...tipDef(
            '撤去',
            '',
            '撤去すると建設費の半分が返ってくる（パイプは無料なので返却なし）',
          )}
        >
          <span className="sw" style={{ background: 'var(--red)' }}></span>
          <span className="nm">撤去</span>
          <span className="key">X</span>
          <span className="cost">半額返却</span>
        </button>

        <button
          type="button"
          className={`tool ${toolKey === 'select' ? 'sel' : ''}`}
          data-tool="select"
        >
          <span className="sw" style={{ background: '#fff' }}></span>
          <span className="nm">選択</span>
          <span className="key">Esc</span>
          <span className="cost">設備をクリックして詳細</span>
        </button>
      </>
    );
    const canPut = s.unlocked.includes('bottle');
    const bottleList = s.bottles.map((b) => {
      const { build } = costOf(s, 'bottle', b.id);
      const sel = toolKey === `bottle:${b.id}` ? 'sel' : '';
      const peek = b.snap ? (
        <div key={b.id} className="tip-act">
          <button type="button" className="btn small" data-peek={b.id}>
            中を覗く
          </button>
          <span>詰めた時点の工場と労働者の配置</span>
        </div>
      ) : (
        ''
      );
      const extra = canPut
        ? [
            buildCostLines(s, 'bottle', b.id),
            guideNote(
              '再帰的リアクターのドックに接して置くと、何度も適用できる。1つの瓶が動かせるのは1台だけで、挿した瓶は発電しない。置くほど次の瓶の建設費は上がる。',
            ),
          ]
        : '';
      const cost = canPut ? (
        <>
          <br />
          {'建設 '}
          {withIcon('a', build.toFixed(0))}
          {' ・ 維持 '}
          {withIcon('a', b.upkeep.toFixed(1))}
          <br />
          {'反物質生成 '}
          {withIcon('a', b.power.toFixed(1))}
        </>
      ) : (
        ''
      );
      return (
        <button
          type="button"
          key={b.id}
          className={`tool bottle ${sel} ${canPut ? '' : 'locked'}`}
          data-tool={`bottle:${b.id}`}
          {...tipDef(`瓶 #${b.id}`, lawClass(b.law), describeLaw(b.law), [extra, peek])}
        >
          <span className="sw" style={{ background: '#bfe8ff', borderRadius: '50%' }}></span>
          <span className="nm">
            瓶 #{b.id}{' '}
            <small style={{ color: 'var(--dim)' }}>
              {b.sub ? '詰め直し' : `第${b.gen}世代`} {b.size}
              マス
            </small>
          </span>
          <span className="key"></span>
          <span className="cost">
            {lawClass(b.law)}：{proseNodes(describeLaw(b.law))}
            {cost}
          </span>
        </button>
      );
    });
    const shelfNote = (text: string) => (
      <>
        <div style={{ color: 'var(--dim)', padding: '4px 6px', fontSize: '11px' }}>{text}</div>
      </>
    );
    const bottles = !s.bottles.length
      ? shelfNote(
          canPut ? 'まだ瓶はありません' : '1回目のアセンションで、この世代の工場が瓶になります',
        )
      : canPut
        ? bottleList
        : [shelfNote(`「${DEFS.bottle.name}」を研究すると、瓶を置けます`), bottleList];
    this.mounts.render(
      this.tools,
      <>
        <h3>設備</h3>
        {tools.length ? (
          tools
        ) : (
          <div style={{ color: 'var(--dim)', padding: '4px 6px', fontSize: '11px' }}>
            研究パネル（T）で研究すると、建てられるようになります
          </div>
        )}
        <h3>配線・操作</h3>
        {pipes}
        <h3>封印宇宙（棚）</h3>
        {bottles}
      </>,
    );
  }

  compassDeg = NaN;
  compass(heading: number) {
    const deg = (heading * 180) / Math.PI;
    if (Math.abs(deg - this.compassDeg) < 0.05) return;
    this.compassDeg = deg;
    const rose = document.querySelector('#compass svg') as SVGElement;
    rose.style.transform = `rotate(${deg}deg)`;
  }

  pointer: { x: number; y: number } | null = null;
  tips = new TipStack($('tooltip'));
  tipTarget(under: Element | null): HTMLElement | null {
    const el = under?.closest<HTMLElement>('[data-tip], [data-term]') ?? null;
    if (el && el.dataset.tipClipped != null && el.scrollWidth <= el.clientWidth) return null;
    return el;
  }

  hoveredPort(): number | null {
    if (!this.pointer) return null;
    const el = document
      .elementFromPoint(this.pointer.x, this.pointer.y)
      ?.closest<HTMLElement>('#inspector [data-port]');
    return el ? Number(el.dataset.port) : null;
  }

  tooltip(map: MapTip | null, mx: number, my: number) {
    const p = this.pointer;
    const now = performance.now();
    if (!p) {
      if (map) this.tips.update(0, mapSource(map, mx, my), mx, my, now);
      else this.tips.close(0);
      return;
    }
    const under = document.elementFromPoint(p.x, p.y);
    const level = this.tips.layerAt(under, p.x, p.y);
    if (level >= 0) {
      const term = under?.closest<HTMLElement>('[data-term]');
      const src = term ? this.tips.termSource(level, term, p.x) : null;
      this.tips.update(level + 1, src, p.x, p.y, now);
      return;
    }
    const target = this.tipTarget(under);
    const src = target ? hudSource(target) : map ? mapSource(map, mx, my) : null;
    this.tips.update(0, src, p.x, p.y, now);
  }

  inspector(s: GameState, d: Derived, b: Building | null) {
    const el = $('inspector');
    el.classList.toggle('hidden', !b);
    if (!b) {
      this.mounts.render(el, null);
      return;
    }
    const def = DEFS[b.type];
    const bt = b.bottleId != null ? s.bottles.find((x) => x.id === b.bottleId) : null;
    const hot = this.hoveredPort();
    this.mounts.render(
      el,
      <>
        <div className="en">{def.en}</div>
        <h2>
          {def.name}
          {bt && <small style={{ color: 'var(--dim)' }}> 瓶 #{bt.id}</small>}
        </h2>
        <div className="desc">
          {def.desc}
          {b.type === 'diag' && (
            <>
              <br />
              カウント {math('m')} を入れると、瓶の増え方を {math('m')} 段持ち上げる。
              {math('m')} が巨大なら矢印の本数そのものが巨大数になる（{math('f_ω')}）。
            </>
          )}
        </div>
        <div id="insp-dyn">
          {facilityStats(s, d, b).map((st) => (
            <div
              key={st.port != null ? `port:${st.port}` : textOf(st.label)}
              className={`row${st.port != null ? ' port' : ''}${st.port != null && hot === st.port ? ' hot' : ''}${st.lines.length ? ' has-tip' : ''}`}
              data-port={st.port}
              {...(st.lines.length ? tipAttr(statTip(st)) : {})}
            >
              <span className="k">{st.label}</span>
              <span className="v">{st.value}</span>
            </div>
          ))}
        </div>
        {b.type === 'kiosk' && b.built && <PrizeList s={s} />}
        {b.type === 'splitter' && (
          <>
            <div className="row">
              <span className="k">分配比 r（出力 1 へ）</span>
              <span className="v" id="ratiov">
                {Math.round(b.ratio * 100)}% / {Math.round((1 - b.ratio) * 100)}%
              </span>
            </div>
            <input
              key={b.id}
              id="ratio"
              type="range"
              min="5"
              max="95"
              step="5"
              defaultValue={Math.round(b.ratio * 100)}
            />
          </>
        )}
        {bt?.snap && this.peeking == null && (
          <div className="btns">
            <button type="button" className="btn" data-act="peek" data-id={bt.id}>
              瓶の中を覗く
            </button>
          </div>
        )}
        <div className="btns edit">
          {b.type !== 'well' && (
            <button type="button" className="btn" data-act="rot">
              回転 (R)
            </button>
          )}
          {canFlip(b.type, b.size) && (
            <button type="button" className="btn" data-act="flip">
              反転 (V)
            </button>
          )}
          {def.fixed ? (
            def.rimOnly && (
              <button type="button" className="btn" data-act="move">
                移動 (M)
              </button>
            )
          ) : (
            <>
              <button type="button" className="btn" data-act="stop" id="stopbtn">
                {b.manualStop ? '再開 (F)' : '停止 (F)'}
              </button>
              <button type="button" className="btn danger" data-act="remove">
                撤去 (Del)
              </button>
            </>
          )}
        </div>
      </>,
    );
  }

  actions(s: GameState) {
    const can = canAscend(s);
    const sig = `${can}:${canSubBottle(s)}:${s.gen}:${s.status}:${guideOn()}`;
    if (sig === this.actionsSig) return;
    this.actionsSig = sig;
    const last = s.gen >= MAX_GEN;
    this.mounts.render(
      $('actions'),
      <>
        {last ? (
          ''
        ) : (
          <button
            type="button"
            className={`ascend ${can ? 'ready' : ''}`}
            data-act="ascend"
            disabled={!can}
            {...(guideOn()
              ? tipAttr(
                  <>
                    <div className="tn">アセンション</div>
                    {guideNote(
                      '今の岩と工場をまるごと1つの瓶に詰めて、次の世代へ進む。マップは空に戻る。瓶の増え方は工場の配線で決まる。時間で回る再帰的リアクターがあれば、その回数も瓶に閉じ込められるので、詰める前に待つほど強くなる。',
                    )}
                  </>,
                )
              : {})}
          >
            {can ? '✦ アセンション（瓶詰め）' : `大目標「${currentTarget(s).name}」で瓶詰め可能`}
          </button>
        )}

        <button
          type="button"
          className="btn small"
          data-act="sub"
          disabled={!canSubBottle(s)}
          {...tipAttr([
            '世代を進めずに、今の工場を瓶に詰め直す（マップはリセットされる）',
            guideNote('行き詰まったときの立て直しに使う。'),
          ])}
        >
          詰め直し（世代はそのまま）
        </button>
      </>,
    );
  }

  hint(s: GameState, d: Derived, tool: Tool, selected: Building | null) {
    const el = $('hint');
    const step = guideOn() && !this.modalOpen ? guideStep(s, d) : null;
    el.classList.toggle('hidden', !step);
    if (!step) return;
    el.classList.toggle('warn', !!step.warn);
    const def = selected ? DEFS[selected.type] : null;
    const keys = toolKeys(
      tool.kind,
      selected && def ? { type: selected.type, fixed: !!def.fixed, rimOnly: !!def.rimOnly } : null,
    );
    this.setContent(
      el,
      <>
        <div className="head">
          <b>{step.title}</b>
          <span className="dim">{this.hintMin ? '▸' : '▾'}</span>
        </div>
        <div className="body">{step.body}</div>
        <div className="body keys">{keys}</div>
      </>,
    );
  }

  private notifications: { id: number; text: string; warn: boolean }[] = [];
  private nextNotification = 0;
  private timers = new Set<ReturnType<typeof setTimeout>>();

  toast(text: string, warn = false) {
    const id = this.nextNotification++;
    this.notifications.push({ id, text, warn });
    this.renderNotifications();
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      this.notifications = this.notifications.filter((item) => item.id !== id);
      this.renderNotifications();
    }, 4000);
    this.timers.add(timer);
  }

  private renderNotifications() {
    this.mounts.render(
      $('toasts'),
      this.notifications.map((item) => (
        <div key={item.id} className={`toast${item.warn ? ' warn' : ''}`}>
          {item.text}
        </div>
      )),
      { terms: false },
    );
  }

  bannerId = 0;
  banner(title: string, sub: Prose = '') {
    const b = $('banner');
    this.mounts.render(
      b,
      <div key={++this.bannerId} className="b">
        <div className="t">{title}</div>
        <div className="s">{proseNodes(sub)}</div>
      </div>,
      { terms: false },
    );
  }

  modal(content: ReactNode, onClick?: (act: string, el: HTMLElement) => void) {
    const m = $('modal');
    this.mounts.render(m, <div className="card">{content}</div>);
    m.classList.remove('hidden');
    m.onclick = (e) => {
      const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (el && onClick) onClick(requireValue(el.dataset.act), el);
    };
  }

  closeModal() {
    $('modal').onclick = null;
    $('modal').classList.add('hidden');
    this.mounts.render($('modal'), '');
  }

  get modalOpen() {
    return !$('modal').classList.contains('hidden');
  }
}

export function placeTipContent(
  s: GameState,
  d: Derived,
  tool: Extract<Tool, { kind: 'build' }>,
  spots: DockSpot[],
): ReactNode {
  const size =
    tool.type === 'bottle'
      ? (s.bottles.find((b) => b.id === tool.bottleId)?.size ?? 1)
      : DEFS[tool.type].size;
  const keys = [
    ['左クリック', '配置'],
    ['R', '回転'],
  ];
  if (canFlip(tool.type, size)) keys.push(['V', '反転']);
  keys.push(['右クリック / Esc', '取消']);
  return [
    keys.map(([k, label]) => (
      <Fragment key={k}>
        <kbd>{k}</kbd>
        <span>{label}</span>
      </Fragment>
    )),
    dockNotes(s, d, tool.type, spots).map(([classNames, text]) => (
      <span key={classNames} className={`dock ${classNames}`}>
        {text}
      </span>
    )),
  ];
}

const CUT_NOTE: [string, string] = ['bad', 'この瓶を通る流れが切れる'];

function dockNotes(
  s: GameState,
  d: Derived,
  type: BType,
  spots: DockSpot[],
): [string, ReactNode][] {
  const hit = spots.find((x) => x.state === 'hit');
  if (!hit)
    return spots.length === 0
      ? []
      : type === 'bottle'
        ? [['', '光っているマスに重ねるとドックにつながる']]
        : spots[0].state === 'blocked'
          ? [['warn', 'ドックの向かいが塞がっていて、瓶をつなげない']]
          : [['', 'ドックに瓶がないと素通しになる。光っているマスに瓶を置く']];
  const cut = placedCut(s, hit);
  if (type === 'bottle')
    return [
      ['hit', `${DEFS[hit.reactor.type].name}のドックにつながる`],
      ['warn', 'この瓶は部品になる：発電せず、入出力の口が閉じる'],
      ...(cut ? [CUT_NOTE] : []),
    ];
  const bottle = requireValue(hit.bottle);
  const power = d.genPower.get(bottle.id);
  return [
    ['hit', `瓶 #${bottle.bottleId} がドックにつながる`],
    [
      'warn',
      <>
        瓶 #{bottle.bottleId}
        {' は部品になる：発電'}
        {power ? <>（{antimatter(power)}）</> : ''}
        が止まり、入出力の口が閉じる
      </>,
    ],
    ...(cut ? [CUT_NOTE] : []),
  ];
}

export function tooltipContent(s: GameState, d: Derived, cell: Hex): ReactNode {
  const o = occupancy(s).get(hexKey(cell));
  if (!o) return '';
  if (o.p) {
    const p = o.p;
    const rows: ReactNode[] = [];
    if (d.badNets.has(hexKey(cell)))
      rows.push(
        row(
          '状態',
          <span style={{ color: 'var(--red)' }}>違反（出口どうし・入口どうしをつないでいる）</span>,
        ),
      );
    else {
      const { flow, cut } = pipeFlow(s, d, cell);
      rows.push(
        row(
          '流れ',
          cut ? (
            <span className="bad">瓶の閉じた口で切れている</span>
          ) : flow ? (
            withIcon(p.kind, fmtMath(flow))
          ) : (
            <span style={{ color: 'var(--dim)' }}>なし</span>
          ),
        ),
      );
    }
    return (
      <>
        <div className="tn">
          {ICON[p.kind]} {p.kind === 'm' ? '物質パイプ' : 'カウントパイプ'}
        </div>
        <div className="te">
          {p.kind === 'm' ? 'MATTER' : 'COUNT'}
          {' CONDUIT'}
        </div>
        {rows}
      </>
    );
  }
  const b = requireValue(o.b);
  const def = DEFS[b.type];
  const ports = portsOf(b.type, b.size);
  const shown = facilityStats(s, d, b).filter(
    ({ port }) =>
      port == null ||
      ports[port].kind === 'b' ||
      d.closed.get(`${b.id}:${port}`) ||
      (d.connected.get(`${b.id}:${port}`) &&
        (ports[port].io === 'out' || ports.every((q) => q.io === 'in'))),
  );
  const rows = shown.map((facilityStat) => (
    <>
      {row(facilityStat.label, facilityStat.value)}
      {facilityStat.lines}
    </>
  ));
  return (
    <>
      <div className="tn">{def.name}</div>
      <div className="te">{def.en}</div>
      {rows}
    </>
  );
}

function popBar(s: GameState): ReactNode {
  const p = popOf(s);
  const deviantCount = deviants(p);
  const hungry = p.count - Math.min(p.fed, p.count);
  const employedCount = employed(p);
  const parts: ReactNode[] = [
    `Pop ${p.count}`,
    `働く ${employedCount - deviantCount}`,
    `暇 ${p.count - employedCount}`,
  ];
  const distracted = distractedWorkers(p);
  if (deviantCount - distracted)
    parts.push(
      <span className="warn">
        {'異端 '}
        {deviantCount - distracted}
      </span>,
    );
  if (distracted)
    parts.push(
      <span className="warn">
        {'上の空 '}
        {distracted}
      </span>,
    );
  if (hungry)
    parts.push(
      <span className="warn">
        {'飢え '}
        {hungry}
      </span>,
    );
  parts.push(`次 ${fmtPct(p.pool / birthPoolCapacity(s))}`);
  return (
    <div className="lab pop">
      {parts.map((node, i) => (
        <Fragment key={textOf(node)}>
          {i > 0 ? ' ・ ' : ''}
          {node}
        </Fragment>
      ))}
    </div>
  );
}

function burnText(s: GameState, d: Derived): ReactNode {
  if (s.status === 'collapsed') return <b className="left">燃え尽きた</b>;
  if (d.shortage <= 0 || !s.ebb) return null;
  const cut = d.linked ? '' : ' ・ 途絶';
  const { y, net } = s.ebb;
  if (net >= 0)
    return (
      <>
        <b className="left">燃焼中</b>
        {' 増える速さが落ちています'}
        {cut}
      </>
    );
  const sec = y / -net;
  const left = sec < 600 ? `約 ${Math.ceil(sec)} 秒` : fmtWait(num(sec)).text;
  return (
    <>
      {'燃え尽きるまで '}
      <b className="left">{proseNodes(left)}</b>
      {cut}
    </>
  );
}

export function titleContent(saveNote: string | null, seed: number): ReactNode {
  return (
    <>
      <h1>
        DIAGONALIZATION
        <small>Beyond Graham</small>
      </h1>

      <p>
        虚無に開いた特異点から、毎秒ひと粒の物質が湧く。世界の外側に浮かぶ岩の上に工場を建て、物質を増幅して煙突から下の世界へ撒こう。
        <br />
        {'\n  世代の大目標に届いたら、工場ごと'}
        <b>瓶に詰めて</b>
        （アセンション）次の世代の部品にする。瓶を回し、数え上げ、対角化して、増え方の段を一つずつ駆け上がる。
      </p>

      <p>
        <b>グラハム数</b>
        を超えればクリア。反物質が不足すると世界の物質が燃え、宇宙は巻き戻る。
        <b>物質が尽きると</b>
        世界は崩壊する。
      </p>

      <div className="btns">
        <button type="button" className="btn primary" data-act="new">
          新しく始める
        </button>

        {saveNote != null ? (
          <button type="button" className="btn" data-act="continue" {...tipText(saveNote)}>
            続きから
          </button>
        ) : (
          ''
        )}

        <label
          style={{ alignSelf: 'center', color: 'var(--dim)' }}
          {...tipText(
            '次にやることと操作を画面の下に示し、ツールチップに仕組みの解説を添える（H で切り替え）',
          )}
        >
          <input type="checkbox" id="guide" defaultChecked={guideOn()} />
          {' ガイド'}
        </label>

        <span style={{ alignSelf: 'center', color: 'var(--dim)' }}>
          {'条件（シード） '}
          <input className="seed" id="seed" defaultValue={seed} />
        </span>
      </div>
    </>
  );
}

function nextFacilities(s: GameState, via: 'auto' | 'research'): string[] {
  const next = { ...s, gen: s.gen + 1, tech: { ...s.tech } };
  expireGenTech(next);
  return treeOf(s)
    .nodes.filter(
      (n) =>
        n.via === via &&
        available(next, n) &&
        n.requires.some((c) => c.kind === 'asc' && c.n === s.gen),
    )
    .flatMap((n) => n.effects.flatMap((e) => (e.kind === 'unlock' ? [DEFS[e.type].name] : [])));
}

function nextUnlocks(s: GameState): string {
  const tree = treeOf(s);
  const asc = s.gen;
  const names = nextFacilities(s, 'auto');
  const pick =
    asc >= tree.choiceFromAsc &&
    tree.nodes.some((n) => n.via === 'choice' && techLevel(s, n.id) < (n.max ?? Infinity));
  if (pick) names.push('ブレークスルーを1つ選択');
  return names.join('・');
}

export function ascendContent(s: GameState, preview: Bottle, sub: boolean): ReactNode {
  const best = bestBottleLevel(s);
  const lvl = preview.law.kind === 'shift' ? preview.law.j : -1;
  const weak = obtainable(s, 'burner') && s.bottles.length > 0 && lvl <= best;
  const next = sub ? null : s.gen < MAX_GEN ? namedById(GENS[s.gen].target) : null;
  const unlock = sub ? '' : nextUnlocks(s);
  const research = sub ? '' : nextFacilities(s, 'research').join('・');
  return (
    <>
      <h2>{sub ? '詰め直し' : 'アセンション ― 瓶詰め'}</h2>

      <p>
        今の岩と工場が、まるごと1つの瓶に圧縮されます。マップは空に戻り、特異点の累計もリセットされます。
        {sub ? (
          <>
            <br />
            <b>世代は進みません。</b>
          </>
        ) : (
          ''
        )}
      </p>

      {!sub && treeOf(s).nodes.some((n) => n.via === 'research' && n.scope === 'gen') ? (
        <p>
          「永続」でない研究は失われます。
          <b>施設は次の世代で研究し直します。</b>
        </p>
      ) : (
        ''
      )}

      <table>
        <tbody>
          <tr>
            <th>この瓶の増え方</th>
            <td className="m">
              {lawClass(preview.law)}：{proseNodes(describeLaw(preview.law))}
            </td>
          </tr>

          <tr>
            <th>大きさ</th>
            <td className="m">
              {preview.size}
              {'マス（中の面積 '}
              {preview.area}
              {' マス）'}
            </td>
          </tr>

          <tr>
            <th>建設費 / 維持費</th>
            <td className="m">
              {withIcon('a', preview.build.toFixed(0))}
              {' / '}
              {antimatter(preview.upkeep)}
            </td>
          </tr>

          <tr>
            <th>反物質生成（定格）</th>
            <td className="m">{antimatter(preview.power)}</td>
          </tr>

          {next ? (
            <tr>
              <th>次の大目標</th>
              <td>
                {next.name}（{proseNodes(next.note)}）
              </td>
            </tr>
          ) : (
            ''
          )}

          {unlock ? (
            <tr>
              <th>ブレークスルー</th>
              <td>{unlock}</td>
            </tr>
          ) : (
            ''
          )}

          {research ? (
            <tr>
              <th>研究できるようになる</th>
              <td>{research}</td>
            </tr>
          ) : (
            ''
          )}
        </tbody>
      </table>

      {weak ? (
        <div className="alert">
          ⚠
          この瓶の増え方は、すでに持っている瓶より上の段ではありません。次の世代の目標に届かない可能性があります。デジタイザーで自分を回す再帰的リアクター（対角化）を工場に入れてから詰めると、増え方が一段上がります。
        </div>
      ) : (
        ''
      )}

      {!sub && preview.law.kind === 'shift' ? (
        <p style={{ fontSize: '12px', color: 'var(--dim)' }}>
          時間で回る再帰的リアクターの回数は瓶に閉じ込められます。待つほど強い瓶になります。
        </p>
      ) : (
        ''
      )}

      <div className="btns">
        <button type="button" className="btn primary" data-act="ok">
          {sub ? '詰め直す' : '瓶に詰める'}
        </button>
        <button type="button" className="btn" data-act="cancel">
          まだ待つ
        </button>
      </div>
    </>
  );
}

export function choiceContent(s: GameState): ReactNode {
  const cs = (s.pendingChoice ?? []).map((id) =>
    requireValue(BREAKTHROUGHS.find((b) => b.id === id)),
  );
  return (
    <>
      <h2>ブレークスルー</h2>
      <p>
        第{s.gen}
        世代の始まりに、1つを選んでください。
      </p>

      <div className="choices">
        {cs.map((c) => (
          <>
            <button type="button" className="choice" data-act="pick" data-id={c.id}>
              <b>{c.name}</b>
              {c.desc}
            </button>
          </>
        ))}
      </div>
    </>
  );
}

export function resultContent(
  s: GameState,
  thumbs: Map<number, string>,
  peek: boolean,
  final: boolean,
): ReactNode {
  const cleared = s.status === 'cleared';
  const reached = NAMED.filter((n) => s.milestones.includes(n.id));
  const jars = s.bottles.map((b) => {
    const url = thumbs.get(b.id);
    const pic = url ? (
      <img key={b.id} className="pic" src={url} alt={`瓶 #${b.id}`} />
    ) : (
      <div key={b.id} className="orb"></div>
    );
    const label = (
      <>
        {pic}#{b.id} <small>{b.sub ? '詰め直し' : `第${b.gen}世代`}</small>
        <br />
        {lawClass(b.law)}
      </>
    );
    return peek && b.snap ? (
      <button
        type="button"
        key={b.id}
        className="jar open"
        data-act="peek"
        data-id={b.id}
        {...tipAttr('中を覗く')}
      >
        {label}
      </button>
    ) : (
      <div key={b.id} className="jar">
        {label}
      </div>
    );
  });
  const lastLabel = (
    <>
      <div className="orb"></div>
      {cleared ? '到達' : '墓標'}
      <br />
      {strengthMath(s.maxValue)}
    </>
  );
  const lastJar =
    peek && final ? (
      <button
        type="button"
        className="jar last open"
        data-act="peek"
        data-id="final"
        {...tipAttr(cleared ? 'グラハム数を超えた時点の世界を見る' : '燃え尽きた時点の世界を見る')}
      >
        {lastLabel}
      </button>
    ) : (
      <div className="jar last">{lastLabel}</div>
    );
  return (
    <>
      <h1>
        {cleared ? 'CLEAR' : '崩壊'}
        <small>
          {cleared ? 'グラハム数を超えた' : '物質が燃え尽き、宇宙は始まりまで巻き戻った'}
        </small>
      </h1>

      <p>到達した最大の数</p>

      <div className="big">{fmtMath(s.maxValue)}</div>

      <p>
        強さ：
        <span className="badge" style={{ fontSize: '14px' }}>
          {strengthMath(s.maxValue)}
        </span>
        {'　第'}
        {s.gen}
        {'世代で終了 ・ 瓶 '}
        {s.bottles.length}
        {' 個 ・ 経過 '}
        {fmtTime(s.time)}
      </p>

      <div className="monument">
        {jars}
        {lastJar}
      </div>

      <table>
        <tbody>
          <tr>
            <th>世代</th>
            <th>到達</th>
            <th>時間</th>
          </tr>
          {s.history.map((h) => (
            <>
              <tr>
                <td>
                  第{h.gen}
                  世代
                </td>
                <td className="m">{fmtMath(h.reached)}</td>
                <td className="m">{fmtTime(h.time)}</td>
              </tr>
            </>
          ))}
        </tbody>
      </table>

      <p style={{ fontSize: '12px', color: 'var(--dim)' }}>
        超えた名前のある数：
        {reached.map((n) => n.name).join('、') || 'なし'}
      </p>

      {cleared ? (
        <p style={{ fontSize: '12px', color: 'var(--dim)' }}>
          夜空の向こうには、まだ TREE(3) が光っている。
        </p>
      ) : (
        ''
      )}

      <div className="btns">
        <button type="button" className="btn primary" data-act="again">
          新しい条件で遊ぶ
        </button>
        <button type="button" className="btn" data-act="same">
          同じ条件でもう一度
        </button>
      </div>
    </>
  );
}

export { lawClass };
