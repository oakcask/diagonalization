// DOM の HUD：上部バー、建設パレット、詳細、ヒント、通知、ダイアログ
import { type Big, cmp, fmt, isPlain, mulNum, num, strength, toNumber } from './core/big';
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
import { canFlip, portsOf } from './core/graph';
import { type Hex, hexKey } from './core/hex';
import { describeLaw, lawClass, lowestCoord, OMEGA, phi } from './core/law';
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
} from './core/sim';
import { available, expireGenTech, obtainable, techLevel, treeOf } from './core/tech';
import { fmtWait, type Wait } from './core/wait';
import { antimatter, esc, fmtPct, ICON, row, tipAttr, tipText, withIcon } from './html';
import {
  buildCostLines,
  facilityStats,
  generatorLines,
  matterTip,
  powerTip,
  rateLabel,
  statTip,
} from './stats';

export type Tool =
  | { kind: 'select' }
  | { kind: 'build'; type: BType; bottleId: number | null }
  | { kind: 'pipe'; pipe: 'm' | 'r' }
  | { kind: 'remove' }
  | { kind: 'move'; id: number };

export interface MapTip {
  html: string;
  place: boolean; // 設備の配置中の操作説明
}

// 時間の速さの段階
export const SPEEDS = [1, 2, 4];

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
  showHelp(): void;
  togglePanorama(): void;
}

const $ = (id: string) => document.getElementById(id)!;
const tipKey = (label: string, ...keys: string[]) =>
  tipAttr(`${esc(label)}${keys.map((k) => ` <kbd>${esc(k)}</kbd>`).join('')}`);
const tipDef = (name: string, en: string, desc: string, extra = '') =>
  tipAttr(
    `<div class="tn">${esc(name)}</div>${en ? `<div class="te">${esc(en)}</div>` : ''}<div class="td">${esc(desc)}</div>${extra}`,
  );
const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');

export const PALETTE_ORDER: BType[] = [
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
  'fullcopy',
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

// 目標の大きさに合わせて、時間に対してほぼ一定の速さで伸びる座標で進捗を測る
//   普通の数 → 値そのもの、10^n → 桁数、10^10^n → 桁数の桁数、10^10^10^n → その桁数、塔 → 塔の高さ、10↑^K 10 → 矢印の本数 K を同じように、
//   矢印の入れ子 → 段数
export function progressInfo(cur: Big, target: Big): Progress {
  const val = (j: number, x: Big) => {
    const y = phi(j, x);
    return isPlain(y) ? y.h : Infinity;
  };
  const mk = (unit: string, v: number, t: number, show: (x: number) => string): Progress => {
    const ratio = Math.max(0, Math.min(1, v / t));
    return {
      ratio: isFinite(ratio) ? ratio : v === Infinity ? 1 : 0,
      unit,
      cur: isFinite(v) ? show(v) : '—',
      goal: show(t),
    };
  };
  if (target.n > 1) return mk('矢印の入れ子', cur.n, target.n, (x) => `${Math.floor(x)}重`);
  if (target.n === 1) {
    // 矢印の本数どうしを比べる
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
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// まだ超えていない最初の名前のある数
function nextMilestone(s: GameState) {
  return NAMED.find((n) => !s.milestones.includes(n.id)) ?? NAMED[NAMED.length - 1];
}

// 進捗バーが追いつく時定数（秒）。この3倍ほどでほぼ追いつく
const GOAL_CHASE = 0.25;

export class UI {
  paletteSig = '';
  tools = $('palette').querySelector<HTMLElement>('.pal-body')!;
  inspSig = '';
  hintSig = '';
  hintMin = false;
  actionsSig = '';
  htmlOf = new Map<HTMLElement, string>();
  info: HTMLElement;
  goalEl: HTMLElement;
  msEl: HTMLElement;
  msOpen = false;
  msHtml = '';
  constructor(h: UIHandlers) {
    this.info = document.createElement('div');
    this.info.style.display = 'contents';
    this.info.innerHTML = `
      <div class="slot" data-slot="left"></div>
      <div class="tb goal">
        <div class="slot" data-slot="goal"></div>
        <div class="gauge goal-bar"><div class="lost"></div><div class="prog"></div><div class="light"></div><div class="peak"></div></div>
        <div class="slot" data-slot="num"></div>
      </div>
      <div class="tb state">
        <div class="slot" data-slot="clock"></div>
        <div class="slot" data-slot="controls"></div>
      </div>`;
    this.goalEl = this.info.querySelector<HTMLElement>('.goal-bar')!;
    $('topbar').append(this.info);
    this.tools.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest('[data-tool]') as HTMLElement | null;
      if (!el || el.classList.contains('locked')) return;
      const t = el.dataset.tool!;
      if (t === 'select') h.setTool({ kind: 'select' });
      else if (t === 'remove') h.setTool({ kind: 'remove' });
      else if (t === 'pipe-m') h.setTool({ kind: 'pipe', pipe: 'm' });
      else if (t === 'pipe-r') h.setTool({ kind: 'pipe', pipe: 'r' });
      else if (t.startsWith('bottle:'))
        h.setTool({ kind: 'build', type: 'bottle', bottleId: Number(t.slice(7)) });
      else h.setTool({ kind: 'build', type: t as BType, bottleId: null });
    });
    $('topbar').addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!el) return;
      const a = el.dataset.act!;
      if (a === 'pause') h.togglePause();
      else if (a.startsWith('speed')) h.setSpeed(Number(a.slice(5)));
      else if (a === 'help') h.showHelp();
      else if (a === 'pano') h.togglePanorama();
    });
    // 上部バーは毎フレーム描き直されるので、押した瞬間に開閉する
    $('topbar').addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('[data-act="milestones"]')) this.msOpen = !this.msOpen;
    });
    this.msEl = document.createElement('div');
    this.msEl.id = 'milestones';
    this.msEl.className = 'hidden';
    $('app').append(this.msEl);
    document.addEventListener('pointerdown', (e) => {
      const t = e.target as HTMLElement;
      if (this.msOpen && !this.msEl.contains(t) && !t.closest('[data-act="milestones"]'))
        this.msOpen = false;
    });
    $('inspector').addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!el) return;
      const a = el.dataset.act!;
      if (a === 'rot') h.rotateSelected();
      else if (a === 'flip') h.flipSelected();
      else if (a === 'move') h.startMove();
      else if (a === 'stop') h.toggleStop();
      else if (a === 'remove') h.removeSelected();
    });
    $('inspector').addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.id === 'ratio') h.setRatio(Number(t.value) / 100);
    });
    $('actions').addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!el) return;
      if (el.dataset.act === 'ascend') h.askAscend();
      if (el.dataset.act === 'sub') h.askSubBottle();
    });
    // HUD 上のポインタ。ボタンを押している間（ドラッグ中）とタッチではツールチップを出さない
    window.addEventListener('pointermove', (e) => {
      this.pointer =
        e.buttons === 0 && e.pointerType !== 'touch' ? { x: e.clientX, y: e.clientY } : null;
    });
    document.documentElement.addEventListener('pointerleave', () => (this.pointer = null));
    $('hint').addEventListener('click', () => {
      this.hintMin = !this.hintMin;
      $('hint').classList.toggle('min', this.hintMin);
    });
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
    this.hint(s);
  }

  topbar(s: GameState, d: Derived, paused: boolean, speed: number) {
    const sup = d.supply;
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
    // 回路を何度も評価するので、指しているときだけ作る
    const p = this.pointer;
    const onMatter = p && document.elementFromPoint(p.x, p.y)?.closest('.tb.matter');
    const matter = onMatter ? matterTip(s, d, growth, this.rate?.j ?? null) : '';
    const queue = s.buildings.filter((b) => !b.built).length;
    this.fill(
      'left',
      `
      <div class="tb power" ${tipAttr(tip)}>
        <div class="lab">${ICON.a} 反物質 供給 / 維持 / 余剰</div>
        <div class="gauge"><div class="dem" style="width:${(Math.min(dem, sup) / full) * 100}%"></div>${dem > sup ? `<div class="over" style="left:${(sup / full) * 100}%;width:${((dem - sup) / full) * 100}%"></div>` : ''}</div>
        <div class="val">${sup.toFixed(1)} / ${dem.toFixed(1)} / <span style="color:${d.surplus > 0 ? 'var(--green)' : 'var(--red)'}">${(sup - dem).toFixed(1)}</span>${queue ? ` <span class="warn">建設待ち ${queue}</span>` : ''}</div>
        ${d.warnProjected ? `<div class="warn">⚠ 建設中のものが完成すると不足（見込み ${d.projectedDemand.toFixed(1)}）</div>` : ''}
      </div>
      <div class="tb matter${burn ? ' burn' : ''}" ${tipAttr(matter)}>
        <div class="lab">${ICON.m} 具現化された物質 <span class="badge">${esc(growth.label)}</span></div>
        <div class="val">${esc(fmt(d.matter))}</div>
        <div class="lab">${burn ?? `${d.linked ? '' : '<span class="warn">途絶 ― 具現化装置が止まっています</span> ・ '}最大 ${esc(fmt(s.maxValue))}`}</div>
      </div>
`,
    );
    this.fill(
      'goal',
      `
        <div class="lab goal-head"><span class="${s.targetReached ? 'ok' : ''}" ${tipText(s.gen === MAX_GEN ? 'クリア条件' : 'アセンション（瓶詰め）の条件')}>第${s.gen}世代 / ${MAX_GEN} ・ ${s.gen === MAX_GEN ? 'クリア' : '瓶詰め'}：${esc(tgt.name)} ${tgtProg}</span><button class="ms-open ${this.msOpen ? 'on' : ''}" data-act="milestones">一覧 ${this.msOpen ? '▴' : '▾'}</button></div>
        <div class="val"><span class="dim">次 ▸</span> ${esc(next.name)} <span class="badge">${esc(next.note)}</span></div>
`,
    );
    this.goalBar(s, next.id, pg.ratio, progressInfo(s.genMax, next.value).ratio, paused);
    this.fill(
      'num',
      `
        <div class="lab prog-num"><span class="now">${pg.unit} <b>${esc(pg.cur)}</b> / ${esc(pg.goal)}（${fmtPct(pg.ratio)}）</span>${eta}</div>`,
    );
    this.fill(
      'clock',
      `<div class="clock"><span class="lab">経過</span><span class="val">${fmtTime(s.time)}</span></div>`,
    );
    // 毎秒変わる経過時間と分けておく。一緒に描き直すと、押している途中のボタンが消える
    this.fill(
      'controls',
      `<div class="controls">
        <button data-act="pause" class="${paused ? 'on' : ''}" ${tipKey(paused ? '再開' : '一時停止', 'Space')}>${paused ? '▶ 再開' : '⏸ 停止'}</button>
        ${SPEEDS.map((n) => `<button data-act="speed${n}" class="${speed === n ? (paused ? 'kept' : 'on') : ''}" ${tipKey('時間の速さ', '-', '+')}>×${n}</button>`).join('')}
        <button data-act="pano" ${tipKey('全景', 'Tab', 'ホイール')}>全景</button>
        <button data-act="help" ${tipKey('ヘルプ', 'H')}>？</button>
      </div>`,
    );
  }

  // 変わったときだけ描き直す
  setHtml(el: HTMLElement, html: string) {
    if (this.htmlOf.get(el) === html) return;
    this.htmlOf.set(el, html);
    el.innerHTML = html;
  }

  fill(slot: string, html: string) {
    this.setHtml(this.info.querySelector<HTMLElement>(`[data-slot="${slot}"]`)!, html);
  }

  // 次の目標への進捗。描き直すとアニメーションが頭に戻るので、要素は使い回す。
  // 巻き戻って減った分は、最大に到達した位置まで残像で見せる
  goalBar(s: GameState, goal: string, ratio: number, peak: number, paused: boolean) {
    const el = this.goalEl;
    const at = this.chaseGoal(s, goal, ratio);
    const state = this.rewinding ? 'back' : this.stuck ? 'stall' : this.rate ? 'up' : '';
    const fell = peak - ratio > 0.003;
    const cls = [
      'gauge',
      'goal-bar',
      state,
      fell && 'fell',
      (paused || s.status !== 'play') && 'still',
    ];
    const name = cls.filter(Boolean).join(' ');
    if (el.className !== name) el.className = name;
    el.style.setProperty('--at', `${at * 100}%`);
    el.style.setProperty('--peak', `${peak * 100}%`);
  }

  // バーの表示位置。効率が急に変わっても飛ばず、実時間で速やかに追いつく。
  // 目標が次に移ったら 0 から伸ばし直し、世代や世界が変わったら飛ばす
  goalShown: { s: GameState; gen: number; goal: string; at: number; t: number } | null = null;
  chaseGoal(s: GameState, goal: string, ratio: number): number {
    const t = performance.now() / 1000;
    const last = this.goalShown;
    let at = ratio;
    if (last && last.s === s && last.gen === s.gen) {
      const from = last.goal === goal ? last.at : 0;
      at = ratio + (from - ratio) * Math.exp(-(t - last.t) / GOAL_CHASE);
    }
    this.goalShown = { s, gen: s.gen, goal, at, t };
    return at;
  }

  // 物質の増え方。グーゴルまではそのまま毎秒の増分、その先は時間に対してほぼ一定の速さで伸びる座標で測る
  matterSamples: { t: number; v: Big }[] = [];
  rate: { j: number; d: number } | null = null; // 今の増え方（座標 φ_j で毎秒 d）
  stuck = false; // 増えていない
  rewinding = false; // 減っている
  matterKey = '';
  growth(s: GameState, d: Derived): { label: string; title: string } {
    const k = `${s.gen}:${s.bottles.length}`;
    if (k !== this.matterKey) {
      this.matterKey = k;
      this.matterSamples = [];
    }
    const sm = this.matterSamples;
    const last = sm[sm.length - 1];
    if (!last || s.time - last.t >= 0.5) sm.push({ t: s.time, v: d.matter });
    else if (s.time < last.t) sm.length = 0;
    // 増減の向きが変わったら、変わる前の分は捨てる
    const [x, y, z] = sm.slice(-3);
    if (z && cmp(z.v, y.v) * cmp(y.v, x.v) < 0) sm.splice(0, sm.length - 2);
    while (sm.length > 3 && s.time - sm[0].t > 6) sm.shift();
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
        label: rateLabel(j, (at(end.v) - at(first.v)) / (end.t - first.t)),
        title: '反物質の不足で燃える量が、増える量を上回っています',
      };
    }
    if (!d.linked)
      return { label: '停止', title: '配線がつながっていないので、具現化装置が止まっています' };
    const a = sm[0];
    const b = sm[Math.floor(sm.length / 2)];
    const c = sm[sm.length - 1];
    if (!a || c.t - a.t < 2 || b === a || b === c)
      return { label: strength(d.matter), title: '値の大きさから見た急成長階層での目安' };
    this.stuck = cmp(c.v, a.v) <= 0;
    if (this.stuck)
      return {
        label: '停滞',
        title: '流量が伸びていないか、世界にある量に比べて小さすぎます',
      };
    if (cmp(c.v, GOOGOL) < 0) {
      const rate = (toNumber(c.v) - toNumber(a.v)) / (c.t - a.t);
      this.rate = { j: 0, d: rate };
      return {
        label: rateLabel(0, rate),
        title: `毎秒の増分（値の大きさの目安 ${strength(d.matter)}）`,
      };
    }
    for (let j = 1; j <= OMEGA; j++) {
      const ya = plainPhi(j, a.v);
      const yb = plainPhi(j, b.v);
      const yc = plainPhi(j, c.v);
      if (ya === null || yb === null || yc === null) continue;
      const d1 = (yb - ya) / (b.t - a.t);
      const d2 = (yc - yb) / (c.t - b.t);
      // 加速しているなら、もっと上の座標で一定の速さになっている
      if (j < OMEGA && d2 > d1 * 1.05 + 1e-9) continue;
      const rate = (yc - ya) / (c.t - a.t);
      this.rate = { j, d: rate };
      const cls = lawClass({ kind: 'shift', j, d: rate });
      return {
        label: rateLabel(j, rate),
        title: `増え方：${cls}級（値の大きさの目安 ${strength(d.matter)}）`,
      };
    }
    return { label: strength(d.matter), title: '値の大きさから見た急成長階層での目安' };
  }

  // 次の目標までの見込み。一覧と同じ見積もりと単位で表す（growth の後に呼ぶ）
  eta(d: Derived, next: Named): string {
    const f = next.id === 'tree3' ? null : this.waitText(d.matter, next.value);
    if (!f)
      return this.stuck
        ? `<span class="wait">・ ${this.rewinding ? '遠ざかっている' : '停滞'}</span>`
        : '';
    const tip = f.years
      ? tipText(f.text === f.years ? f.text : `${f.text}（${f.years}）`)
      : `${tipText(f.text)} data-tip-clipped`;
    return `<span class="wait" ${tip}>・ 見込み ${esc(f.text)}</span>`;
  }

  // 名前のある数の一覧。今の増え方のまま待つとどれだけかかるかで、先の数の遠さを見せる
  milestones(s: GameState, d: Derived) {
    this.msEl.classList.toggle('hidden', !this.msOpen);
    if (!this.msOpen) {
      this.msHtml = '';
      return;
    }
    const goal = this.info.querySelector('.tb.goal');
    if (goal) {
      const r = goal.getBoundingClientRect();
      // 右端からはみ出さないようにする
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
      let tip = '';
      if (reached) wait = '到達';
      else if (n.id === 'tree3') wait = '―';
      else {
        const f: Wait = this.waitText(d.matter, n.value) ?? { text: '―' };
        wait = f.text;
        // 年以外の単位なら、行どうしを比べられるよう年数をいつでも見せる
        if (f.years) tip = tipText(f.years);
      }
      const cls = [
        reached ? 'reached' : '',
        n === next ? 'next' : '',
        g === s.gen ? 'cur' : '',
      ].join(' ');
      return `<div class="ms-row ${cls}"><span class="ic">${reached ? '✓' : n === next ? '▸' : '・'}</span><span class="nm">${esc(n.name)} <span class="note">${esc(n.note)}</span>${tag ? ` <span class="tag">${tag}</span>` : ''}</span><span class="wait" ${tip || `${tipText(wait)} data-tip-clipped`}>${esc(wait)}</span></div>`;
    }).join('');
    const head = this.rate
      ? '今の増え方のまま待った場合の見込み'
      : this.rewinding
        ? '宇宙が巻き戻っています'
        : d.linked
          ? '増え方を測っています…'
          : '具現化装置が止まっています';
    const html = `<div class="ms-head">マイルストーン<span>${head}</span></div><div class="ms-list">${rows}</div>`;
    if (html === this.msHtml) return;
    this.msHtml = html;
    const list = this.msEl.querySelector('.ms-list');
    const top = list ? list.scrollTop : 0;
    this.msEl.innerHTML = html;
    const nl = this.msEl.querySelector('.ms-list');
    if (nl) nl.scrollTop = top;
  }

  // 今の増え方（座標 φ_j で一定の速さ）のまま target に届くまでの秒数
  waitFor(cur: Big, target: Big): Big | null {
    const r = this.rate;
    if (!r || r.d <= 1e-12) return null;
    const yt = phi(r.j, target);
    const yc = phi(r.j, cur);
    if (isPlain(yt) && isPlain(yc)) return num(Math.max(0, yt.h - yc.h) / r.d);
    return mulNum(yt, 1 / r.d);
  }

  waitText(cur: Big, target: Big): Wait | null {
    const w = this.waitFor(cur, target);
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
      s.buildings.map((b) => b.type + b.bottleId).join(),
      s.unlocked,
      items.map((t) => costOf(s, t, null)), // 並列建造などで変わる
      s.bottles.map((b) => costOf(s, 'bottle', b.id)),
      items.includes('generator') && generatorLines(s), // 世代と炉心の強化で変わる
    ]);
    if (sig === this.paletteSig) return;
    this.paletteSig = sig;
    let hk = 1;
    const tools = items
      .map((t) => {
        const def = DEFS[t];
        const { build, upkeep } = costOf(s, t, null);
        const up = Number(upkeep.toFixed(1));
        const k = hk <= 9 ? String(hk++) : '';
        const sel = toolKey === `${t}:null` ? 'sel' : '';
        const extra = t === 'iterator' || t === 'diag' ? ' +瓶' : '';
        return `<button class="tool ${sel}" data-tool="${t}" ${tipDef(def.name, def.en, def.desc, buildCostLines(s, t, null) + (t === 'generator' ? generatorLines(s) : ''))}><span class="sw" style="background:${hex(def.color)}"></span><span class="nm">${def.name} <small style="color:var(--dim)">${def.size}マス</small></span><span class="key">${k}</span><span class="cost">建設 ${withIcon('a', build.toFixed(0))} ・ 維持 ${withIcon('a', String(up))}${extra}</span></button>`;
      })
      .join('');
    const hasRot = s.unlocked.includes('burner');
    const pipes = `
      <button class="tool ${toolKey === 'pipe-m' ? 'sel' : ''}" data-tool="pipe-m" ${tipDef('物質パイプ', 'MATTER CONDUIT', '物質を運ぶ管。ドラッグした順につながり、隣に並べただけではつながらない。枝分かれはしない。')}><span class="sw" style="background:var(--amber)"></span><span class="nm">${withIcon('m', '物質パイプ')}</span><span class="key">P</span><span class="cost">無料・すぐ完成</span></button>
      <button class="tool ${toolKey === 'pipe-r' ? 'sel' : ''} ${hasRot ? '' : 'locked'}" data-tool="pipe-r" ${tipDef('カウントパイプ', 'COUNT CONDUIT', 'カウント（再帰的リアクター・対角化炉が何回適用するか）を運ぶ管。')}><span class="sw" style="background:var(--cyan)"></span><span class="nm">${withIcon('r', 'カウントパイプ')}</span><span class="key">O</span><span class="cost">${hasRot ? '無料・すぐ完成' : '物質デジタイザーの解放後に使える'}</span></button>
      <button class="tool ${toolKey === 'remove' ? 'sel' : ''}" data-tool="remove" ${tipDef('撤去', '', '撤去すると建設費の半分が返ってくる（パイプは無料なので返却なし）')}><span class="sw" style="background:var(--red)"></span><span class="nm">撤去</span><span class="key">X</span><span class="cost">半額返却</span></button>
      <button class="tool ${toolKey === 'select' ? 'sel' : ''}" data-tool="select"><span class="sw" style="background:#fff"></span><span class="nm">選択</span><span class="key">Esc</span><span class="cost">設備をクリックして詳細</span></button>`;
    const bottles = s.unlocked.includes('bottle')
      ? s.bottles
          .map((b) => {
            const { build } = costOf(s, 'bottle', b.id);
            const sel = toolKey === `bottle:${b.id}` ? 'sel' : '';
            return `<button class="tool bottle ${sel}" data-tool="bottle:${b.id}" ${tipDef(`瓶 #${b.id}`, lawClass(b.law), describeLaw(b.law), buildCostLines(s, 'bottle', b.id))}><span class="sw" style="background:#bfe8ff;border-radius:50%"></span><span class="nm">瓶 #${b.id} <small style="color:var(--dim)">${b.sub ? '詰め直し' : `第${b.gen}世代`} ${b.size}マス</small></span><span class="key"></span><span class="cost">${esc(lawClass(b.law))}：${esc(describeLaw(b.law))}<br>建設 ${withIcon('a', build.toFixed(0))} ・ 維持 ${withIcon('a', b.upkeep.toFixed(1))}<br>反物質生成 ${withIcon('a', b.power.toFixed(1))}</span></button>`;
          })
          .join('') || '<div style="color:var(--dim);padding:4px">まだ瓶はありません</div>'
      : `<div style="color:var(--dim);padding:4px 6px;font-size:11px">${s.bottles.length ? `「${DEFS.bottle.name}」を研究すると、瓶を置けます` : '1回目のアセンションで、この世代の工場が瓶になります'}</div>`;
    this.tools.innerHTML = `<h3>設備</h3>${tools || '<div style="color:var(--dim);padding:4px 6px;font-size:11px">研究パネル（T）で研究すると、建てられるようになります</div>'}<h3>配線・操作</h3>${pipes}<h3>封印宇宙（棚）</h3>${bottles}`;
  }

  // 画面のコンパス。heading は北が画面の上から時計回りに何ラジアン回っているか
  compassDeg = NaN;
  compass(heading: number) {
    const deg = (heading * 180) / Math.PI;
    if (Math.abs(deg - this.compassDeg) < 0.05) return;
    this.compassDeg = deg;
    const rose = document.querySelector('#compass svg') as SVGElement;
    rose.style.transform = `rotate(${deg}deg)`;
  }

  pointer: { x: number; y: number } | null = null;
  // ポインタが乗っている data-tip 付きの要素。上部バーは描き直されるので毎回探し直す
  tipTarget(): HTMLElement | null {
    if (!this.pointer) return null;
    const el =
      document
        .elementFromPoint(this.pointer.x, this.pointer.y)
        ?.closest<HTMLElement>('[data-tip]') ?? null;
    // 省略表示の全文を出すものは、実際に省略されているときだけ
    if (el && el.dataset.tipClipped != null && el.scrollWidth <= el.clientWidth) return null;
    return el;
  }

  // 詳細パネルでポインタが乗っている口の行（ports の添字）。マップの三角を強調するのに使う
  hoveredPort(): number | null {
    if (!this.pointer) return null;
    const el = document
      .elementFromPoint(this.pointer.x, this.pointer.y)
      ?.closest<HTMLElement>('#inspector [data-port]');
    return el ? Number(el.dataset.port) : null;
  }

  tipHtml = '';
  // ポインタが乗っているもの（HUD の要素かマップのマス）のツールチップ
  tooltip(map: MapTip | null, mx: number, my: number) {
    const el = $('tooltip');
    const target = this.tipTarget();
    const html = target ? target.dataset.tip! : (map?.html ?? '');
    if (!html) {
      el.classList.add('hidden');
      this.tipHtml = '';
      return;
    }
    if (html !== this.tipHtml) {
      this.tipHtml = html;
      el.innerHTML = html;
    }
    el.classList.remove('hidden');
    el.classList.toggle('hud', !!target);
    const place = !target && !!map?.place;
    el.classList.toggle('place', place);
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    // 配置中は、ゴーストと口を隠さないように離す
    const [right, left, down] = place ? [64, 64, 44] : [18, 14, 16];
    let x = mx + right + w > window.innerWidth ? mx - left - w : mx + right;
    let y = Math.min(window.innerHeight - h - 8, my + down);
    if (target) {
      // HUD では要素を隠さないように、パレットと研究は右、詳細は左、ほかは枠の下（入らなければ上）に置く
      const side = target.closest('#palette, #tech')?.getBoundingClientRect();
      const insp = target.closest('#inspector')?.getBoundingClientRect();
      const r = target.getBoundingClientRect();
      const box = (target.closest('.tb') ?? target).getBoundingClientRect();
      x = side ? side.right + 8 : insp ? insp.left - 8 - w : r.left;
      y =
        side || insp
          ? r.top
          : box.bottom + 6 + h > window.innerHeight - 8
            ? box.top - 6 - h
            : box.bottom + 6;
      x = Math.max(8, Math.min(window.innerWidth - w - 8, x));
      y = Math.max(8, Math.min(window.innerHeight - h - 8, y));
    }
    el.style.transform = `translate(${x}px, ${y}px)`;
  }

  inspector(s: GameState, d: Derived, b: Building | null) {
    const el = $('inspector');
    if (!b) {
      el.classList.add('hidden');
      this.inspSig = '';
      return;
    }
    el.classList.remove('hidden');
    const def = DEFS[b.type];
    const sig = `${b.id}:${b.type}:${b.bottleId}:${s.bottles.length}`;
    const bt = b.bottleId != null ? s.bottles.find((x) => x.id === b.bottleId) : null;
    if (sig !== this.inspSig) {
      this.inspSig = sig;
      const controls: string[] = [];
      if (b.type === 'splitter')
        controls.push(
          `<div class="row"><span class="k">分配比 r（出力 1 へ）</span><span class="v" id="ratiov"></span></div><input id="ratio" type="range" min="5" max="95" step="5" value="${Math.round(b.ratio * 100)}">`,
        );
      const fixed = def.fixed;
      el.innerHTML = `<div class="en">${esc(def.en)}</div><h2>${def.name}${bt ? ` <small style="color:var(--dim)">瓶 #${bt.id}</small>` : ''}</h2>
        <div class="desc">${esc(def.desc)}${b.type === 'diag' ? '<br>カウント m を入れると、瓶の増え方を m 段持ち上げる。m が巨大なら矢印の本数そのものが巨大数になる（f_ω）。' : ''}</div>
        <div id="insp-dyn"></div>
        ${controls.join('')}
        <div class="btns">
          ${b.type === 'well' ? '' : '<button class="btn" data-act="rot">回転 (R)</button>'}
          ${canFlip(b.type, b.size) ? '<button class="btn" data-act="flip">反転 (V)</button>' : ''}
          ${fixed ? (DEFS[b.type].rimOnly ? '<button class="btn" data-act="move">移動 (M)</button>' : '') : `<button class="btn" data-act="stop" id="stopbtn">停止 (F)</button><button class="btn danger" data-act="remove">撤去 (Del)</button>`}
        </div>`;
    }
    const hot = this.hoveredPort();
    const rows = facilityStats(s, d, b).map((st) => {
      const port = st.port != null ? `data-port="${st.port}"` : '';
      const cls = `${port ? ' port' : ''}${port && hot === st.port ? ' hot' : ''}${st.lines.length ? ' has-tip' : ''}`;
      const tip = st.lines.length ? tipAttr(statTip(st)) : '';
      return `<div class="row${cls}" ${port} ${tip}><span class="k">${st.label}</span><span class="v">${st.value}</span></div>`;
    });
    $('insp-dyn').innerHTML = rows.join('');
    const rv = document.getElementById('ratiov');
    if (rv) rv.textContent = `${Math.round(b.ratio * 100)}% / ${Math.round((1 - b.ratio) * 100)}%`;
    const sb = document.getElementById('stopbtn');
    if (sb) sb.textContent = b.manualStop ? '再開 (F)' : '停止 (F)';
  }

  actions(s: GameState) {
    const can = canAscend(s);
    const sig = `${can}:${canSubBottle(s)}:${s.gen}:${s.status}`;
    if (sig === this.actionsSig) return;
    this.actionsSig = sig;
    const last = s.gen >= MAX_GEN;
    $('actions').innerHTML = `
      ${last ? '' : `<button class="ascend ${can ? 'ready' : ''}" data-act="ascend" ${can ? '' : 'disabled'}>${can ? '✦ アセンション（瓶詰め）' : `大目標「${esc(currentTarget(s).name)}」で瓶詰め可能`}</button>`}
      <button class="btn small" data-act="sub" ${canSubBottle(s) ? '' : 'disabled'} ${tipText('世代を進めずに、今の工場を瓶に詰め直す（マップはリセットされる）')}>詰め直し（世代はそのまま）</button>`;
  }

  hint(s: GameState) {
    const sig = `${s.gen}`;
    if (sig === this.hintSig) return;
    this.hintSig = sig;
    $('hint').innerHTML =
      `<div><b>第${s.gen}世代</b> ― ${esc(GENS[s.gen - 1].hint)}</div><div class="body keys">クリックで配置 ・ R 向きを回す ・ V 裏返す ・ ドラッグでパイプ ・ 右クリック/Esc で取消 ・ Q/E 視点を回す ・ Space 一時停止 ・ ホイール 全景（この欄をクリックで折りたたみ）</div>`;
  }

  toast(text: string, warn = false) {
    const t = document.createElement('div');
    t.className = 'toast' + (warn ? ' warn' : '');
    t.textContent = text;
    $('toasts').appendChild(t);
    setTimeout(() => t.remove(), 4000);
  }

  banner(title: string, sub = '') {
    const b = $('banner');
    b.innerHTML = `<div class="b"><div class="t">${esc(title)}</div><div class="s">${esc(sub)}</div></div>`;
  }

  modal(html: string, onClick?: (act: string, el: HTMLElement) => void) {
    const m = $('modal');
    m.innerHTML = `<div class="card">${html}</div>`;
    m.classList.remove('hidden');
    m.onclick = (e) => {
      const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (el && onClick) onClick(el.dataset.act!, el);
    };
  }

  closeModal() {
    $('modal').classList.add('hidden');
    $('modal').innerHTML = '';
  }

  get modalOpen() {
    return !$('modal').classList.contains('hidden');
  }
}

// 設備の配置中に、ポインタのそばに出す操作の説明
export function placeTipHtml(
  s: GameState,
  d: Derived,
  tool: Extract<Tool, { kind: 'build' }>,
  spots: DockSpot[],
): string {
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
  return (
    keys.map(([k, label]) => `<kbd>${k}</kbd><span>${label}</span>`).join('') +
    dockNotes(s, d, tool.type, spots)
      .map(([cls, text]) => `<span class="dock ${cls}">${text}</span>`)
      .join('')
  );
}

const CUT_NOTE: [string, string] = ['bad', 'この瓶を通る流れが切れる'];

// 置くとドックがどうなるか
function dockNotes(s: GameState, d: Derived, type: BType, spots: DockSpot[]): [string, string][] {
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
  const bottle = hit.bottle!;
  const power = d.genPower.get(bottle.id);
  return [
    ['hit', `瓶 #${bottle.bottleId} がドックにつながる`],
    [
      'warn',
      `瓶 #${bottle.bottleId} は部品になる：発電${power ? `（${antimatter(power)}）` : ''}が止まり、入出力の口が閉じる`,
    ],
    ...(cut ? [CUT_NOTE] : []),
  ];
}

export function tooltipHtml(s: GameState, d: Derived, cell: Hex): string {
  const o = occupancy(s).get(hexKey(cell));
  if (!o) return '';
  if (o.p) {
    const p = o.p;
    const rows: string[] = [];
    if (d.badNets.has(hexKey(cell)))
      rows.push(
        row(
          '状態',
          '<span style="color:var(--red)">違反（出口どうし・入口どうしをつないでいる）</span>',
        ),
      );
    else {
      const { flow, cut } = pipeFlow(s, d, cell);
      rows.push(
        row(
          '流れ',
          cut
            ? '<span class="bad">瓶の閉じた口で切れている</span>'
            : flow
              ? withIcon(p.kind, esc(fmt(flow)))
              : '<span style="color:var(--dim)">なし</span>',
        ),
      );
    }
    return `<div class="tn">${ICON[p.kind]} ${p.kind === 'm' ? '物質パイプ' : 'カウントパイプ'}</div><div class="te">${p.kind === 'm' ? 'MATTER' : 'COUNT'} CONDUIT</div>${rows.join('')}`;
  }
  const b = o.b!;
  const def = DEFS[b.type];
  const ports = portsOf(b.type, b.size);
  // 口は出力とドックだけ（出力がなければ入力）
  const shown = facilityStats(s, d, b).filter(
    ({ port }) =>
      port == null ||
      ports[port].kind === 'b' ||
      d.closed.get(`${b.id}:${port}`) ||
      (d.connected.get(`${b.id}:${port}`) &&
        (ports[port].io === 'out' || ports.every((q) => q.io === 'in'))),
  );
  const rows = shown.map((st) => row(st.label, st.value) + st.lines.join(''));
  return `<div class="tn">${def.name}</div><div class="te">${esc(def.en)}</div>${rows.join('')}`;
}

// 物質が燃えている間の表示（燃えていなければ null）。増える量のほうが多ければ、燃え尽きることはない
function burnText(s: GameState, d: Derived): string | null {
  if (s.status === 'collapsed') return '<b class="left">燃え尽きた</b>';
  if (d.shortage <= 0 || !s.ebb) return null;
  const cut = d.linked ? '' : ' ・ 途絶';
  const { y, net } = s.ebb;
  if (net >= 0) return `<b class="left">燃焼中</b> 増える速さが落ちています${cut}`;
  const sec = y / -net;
  const left = sec < 600 ? `約 ${Math.ceil(sec)} 秒` : fmtWait(num(sec)).text;
  return `燃え尽きるまで <b class="left">${left}</b>${cut}`;
}

export function titleHtml(
  saveNote: string | null,
  seed: number,
  trees: { id: string; label: string }[],
  tree: string,
): string {
  return `<h1>DIAGONALIZATION<small>Beyond Graham</small></h1>
  <p>虚無に開いた特異点から、毎秒ひと粒の物質が湧く。世界の外側に浮かぶ岩の上に工場を建て、物質を増幅して煙突から下の世界へ撒こう。<br>
  世代の大目標に届いたら、工場ごと<b>瓶に詰めて</b>（アセンション）次の世代の部品にする。瓶を回し、数え上げ、対角化して、増え方の段を一つずつ駆け上がる。</p>
  <p><b>グラハム数</b>を超えればクリア。反物質が不足すると世界の物質が燃え、宇宙は巻き戻る。<b>物質が尽きると</b>世界は崩壊する。</p>
  <div class="btns">
    <button class="btn primary" data-act="new">新しく始める</button>
    ${saveNote != null ? `<button class="btn" data-act="continue" ${tipText(saveNote)}>続きから</button>` : ''}
    <button class="btn" data-act="help">遊び方</button>
    <span style="align-self:center;color:var(--dim)">条件（シード） <input class="seed" id="seed" value="${seed}"></span>
    <span style="align-self:center;color:var(--dim)">テクノロジー <select id="tree">${trees.map((t) => `<option value="${t.id}" ${t.id === tree ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select></span>
  </div>`;
}

export function helpHtml(): string {
  return `<h2>遊び方</h2>
  <div class="help-grid">
    <span>目的</span><span>具現化装置に届く物質を大きくする。世代の大目標に届いたらアセンションして、工場を瓶にする。第7世代でグラハム数を超えればクリア。</span>
    <span>${ICON.a} 反物質</span><span>毎秒の予算（貯められない）。稼働中の設備が維持費を食い、余った分（余剰）で建設が進む。具現化装置・対消滅炉・瓶が反物質を生む。具現化装置の生成は回路の増幅力で、対消滅炉の生成は流し込んだ物質の級で決まる。</span>
    <span>崩壊</span><span>維持費が供給を超えると、新しい設備から自動停止し、建設と研究も止まる（撤去で戻った分の建設は進む）。さらに、足りない割合と世界の級に応じて、放出した物質が燃える。燃える分だけ増え方が遅くなり、増える量を上回ると宇宙が巻き戻って、溜まった物質も減る。物質が尽きると崩壊。手動停止（F）や撤去で維持費を下げて立て直す。到達したマイルストーンと大目標は、巻き戻っても失われない。</span>
    <span>配線</span><span>設備の三角が口（内向き＝入口、外向き＝出口）。口が向かい合えば直結、離れていればパイプでつなぐ。パイプは無料で、建設を待たずにすぐ使える。パイプはドラッグした順につながり、隣に並べただけではつながらない。余った端は、向かいの口に自動でつながる。出口どうし・入口どうしをつなぐと赤くなる。物質（${ICON.m} 琥珀）とカウント（${ICON.r} シアン）は別のパイプ。</span>
    <span>コピー禁止</span><span>物質は複製できない。分けたいときは発散プリズム（量が分かれるだけ）。</span>
    <span>瓶</span><span>アセンションで工場全体が1つの関数（瓶）になる。再帰的リアクターのドックに接して置くと、何度も適用できる。1つの瓶が動かせるのは1台だけで、挿した瓶は発電しない。置くほど次の瓶の建設費は上がる。時間で回った回数は瓶に閉じ込められる。待つほど強い瓶になる。</span>
    <span>対角化</span><span>物質デジタイザーで物質の桁数をカウントに変え、再帰的リアクターのカウント口に入れる。自分の大きさで自分を回すと、増え方が一段上がる。その仕組みを瓶に詰めることが次の世代への鍵。</span>
    <span>研究</span><span>余った反物質の一部を研究に回す（割合は研究パネルで変える）。施設も改良も今の世代だけのもので、「永続」だけが次の世代に残る。デジタイザーが読めるカウントには上限があり、研究で桁、塔、矢印と広げる。瓶の中には上限がない。維持費のある研究は、払っている間だけ効く。不足すると施設より先に止まる。</span>
    <span>詰め直し</span><span>行き詰まったら、世代を進めずに今の工場を瓶に詰め直せる（マップはリセット）。</span>
  </div>
  <h2 style="margin-top:14px">操作</h2>
  <div class="help-grid">
    <kbd>左クリック</kbd><span>配置 / 選択（パイプ・撤去はドラッグ可）</span>
    <kbd>右クリック・Esc</kbd><span>ツールの取消・選択解除</span>
    <kbd>1〜9</kbd><span>設備を選ぶ</span>
    <kbd>P / O / X</kbd><span>物質パイプ / カウントパイプ / 撤去</span>
    <kbd>R</kbd><span>置く向き・選択中の設備を回す（無料）</span>
    <kbd>V</kbd><span>置く形・選択中の設備を左右に裏返す（無料）。主流の向きはそのままで、分岐する側が入れ替わる</span>
    <kbd>M</kbd><span>選択中の具現化装置を、岩の縁の別のマスへ移動（無料）</span>
    <kbd>F / Delete</kbd><span>選択中の設備を停止・再開 / 撤去</span>
    <kbd>Q / E</kbd><span>視点を 60° 回す</span>
    <kbd>ホイール・Tab</kbd><span>建築ビュー ↔ 全景</span>
    <kbd>T</kbd><span>研究パネルの開閉</span>
    <kbd>B</kbd><span>建設キューの開閉</span>
    <kbd>Space</kbd><span>一時停止（止めている間に設計できる）</span>
    <kbd>- / +</kbd><span>時間の速さを1段下げる / 上げる</span>
  </div>
  <div class="btns"><button class="btn primary" data-act="close">閉じる</button></div>`;
}

// 次のアセンションで得られる施設（auto）、研究できるようになる施設（research）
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

export function ascendHtml(s: GameState, preview: Bottle, sub: boolean): string {
  const best = bestBottleLevel(s);
  const lvl = preview.law.kind === 'shift' ? preview.law.j : -1;
  // デジタイザーが無いうちは再帰的リアクターに自分の大きさを入れられず段を上げる手段が無いので警告しない
  const weak = obtainable(s, 'burner') && s.bottles.length > 0 && lvl <= best;
  const next = sub ? null : s.gen < MAX_GEN ? namedById(GENS[s.gen].target) : null;
  const unlock = sub ? '' : nextUnlocks(s);
  const research = sub ? '' : nextFacilities(s, 'research').join('・');
  return `<h2>${sub ? '詰め直し' : 'アセンション ― 瓶詰め'}</h2>
  <p>今の岩と工場が、まるごと1つの瓶に圧縮されます。マップは空に戻り、特異点の累計もリセットされます。${sub ? '<br><b>世代は進みません。</b>' : ''}</p>
  ${!sub && treeOf(s).nodes.some((n) => n.via === 'research' && n.scope === 'gen') ? '<p>「永続」でない研究は失われます。<b>施設は次の世代で研究し直します。</b></p>' : ''}
  <table>
    <tr><th>この瓶の増え方</th><td class="m">${esc(lawClass(preview.law))}：${esc(describeLaw(preview.law))}</td></tr>
    <tr><th>大きさ</th><td class="m">${preview.size}マス（中の面積 ${preview.area} マス）</td></tr>
    <tr><th>建設費 / 維持費</th><td class="m">${withIcon('a', preview.build.toFixed(0))} / ${antimatter(preview.upkeep)}</td></tr>
    <tr><th>反物質生成（定格）</th><td class="m">${antimatter(preview.power)}</td></tr>
    ${next ? `<tr><th>次の大目標</th><td>${esc(next.name)}（${esc(next.note)}）</td></tr>` : ''}
    ${unlock ? `<tr><th>ブレークスルー</th><td>${unlock}</td></tr>` : ''}
    ${research ? `<tr><th>研究できるようになる</th><td>${research}</td></tr>` : ''}
  </table>
  ${weak ? `<div class="alert">⚠ この瓶の増え方は、すでに持っている瓶より上の段ではありません。次の世代の目標に届かない可能性があります。デジタイザーで自分を回す再帰的リアクター（対角化）を工場に入れてから詰めると、増え方が一段上がります。</div>` : ''}
  ${!sub && preview.law.kind === 'shift' ? '<p style="font-size:12px;color:var(--dim)">時間で回る再帰的リアクターの回数は瓶に閉じ込められます。待つほど強い瓶になります。</p>' : ''}
  <div class="btns"><button class="btn primary" data-act="ok">${sub ? '詰め直す' : '瓶に詰める'}</button><button class="btn" data-act="cancel">まだ待つ</button></div>`;
}

export function choiceHtml(s: GameState): string {
  const cs = (s.pendingChoice ?? []).map((id) => BREAKTHROUGHS.find((b) => b.id === id)!);
  return `<h2>ブレークスルー</h2><p>第${s.gen}世代の始まりに、1つを選んでください。</p>
  <div class="choices">${cs.map((c) => `<button class="choice" data-act="pick" data-id="${c.id}"><b>${esc(c.name)}</b>${esc(c.desc)}</button>`).join('')}</div>`;
}

export function resultHtml(s: GameState): string {
  const cleared = s.status === 'cleared';
  const reached = NAMED.filter((n) => s.milestones.includes(n.id));
  const jars = s.bottles
    .map((b) => `<div class="jar"><div class="orb"></div>#${b.id}<br>${esc(lawClass(b.law))}</div>`)
    .join('');
  return `<h1>${cleared ? 'CLEAR' : '崩壊'}<small>${cleared ? 'グラハム数を超えた' : '物質が燃え尽き、宇宙は始まりまで巻き戻った'}</small></h1>
  <p>到達した最大の数</p>
  <div class="big">${esc(fmt(s.maxValue))}</div>
  <p>強さ：<span class="badge" style="font-size:14px">${strength(s.maxValue)}</span>　第${s.gen}世代で終了 ・ 瓶 ${s.bottles.length} 個 ・ 経過 ${fmtTime(s.time)}</p>
  <div class="monument">${jars}<div class="jar last"><div class="orb"></div>${cleared ? '到達' : '墓標'}<br>${esc(strength(s.maxValue))}</div></div>
  <table><tr><th>世代</th><th>到達</th><th>時間</th></tr>${s.history.map((h) => `<tr><td>第${h.gen}世代</td><td class="m">${esc(fmt(h.reached))}</td><td class="m">${fmtTime(h.time)}</td></tr>`).join('')}</table>
  <p style="font-size:12px;color:var(--dim)">超えた名前のある数：${reached.map((n) => esc(n.name)).join('、') || 'なし'}</p>
  ${cleared ? '<p style="font-size:12px;color:var(--dim)">夜空の向こうには、まだ TREE(3) が光っている。</p>' : ''}
  <div class="btns"><button class="btn primary" data-act="again">新しい条件で遊ぶ</button><button class="btn" data-act="same">同じ条件でもう一度</button></div>`;
}

export { lawClass };
