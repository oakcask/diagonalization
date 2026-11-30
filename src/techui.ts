// 研究パネル：研究の列、割り当て、取れるテクノロジーと維持費の状態
import { DEFS, NAMED } from './core/defs';
import { canQueueResearch, type Derived, type GameState } from './core/sim';
import {
  activeLevel,
  available,
  type Cond,
  condMet,
  nodeById,
  researchCost,
  runState,
  type Stat,
  stat,
  type TechNode,
  techLevel,
  techUpkeep,
  treeOf,
} from './core/tech';
import { esc, fmtCost, short, tipAttr, tipText, withIcon } from './html';
import { researchTip, techUpkeepTip } from './stats';
import { fmtTime } from './ui';

export interface TechHandlers {
  queue(id: string): void;
  cancel(index: number): void;
  setStop(id: string, stop: boolean): void;
  setShare(v: number): void;
}

const times = (x: number) => `×${short(x)}`;
const CLASS_NAMES = ['', '桁', '塔（10↑↑）', '矢印3本（10↑↑↑）'];

const STATS: Record<Stat, [string, (x: number) => string]> = {
  xfactor: ['倍積エンジンの倍率', times],
  iterRate: ['時間で回る速さ', (x) => `${short(x)}/秒`],
  iterStart: ['建てたときの回数', short],
  iterUpkeep: ['再帰的リアクター自体の維持費', times],
  accelCap: ['時間圧縮機の上限', times],
  baseSupply: ['基本供給への上乗せ', (x) => `+${short(x)}`],
  graceMax: ['崩壊までの猶予', (x) => `${short(x)}秒`],
  ratedGate: ['具現化装置の定格', times],
  ratedGenerator: ['対消滅炉の定格', times],
  copyGrowth: ['2台目以降の建設費', (x) => `1台ごとに ×${short(1 + x)}`],
  readCap: [
    'カウントで回した出力の上限',
    (x) => (x >= 1 - 1e-9 ? 'なし' : `世代の範囲の ${Math.round(x * 100)}%`),
  ],
  readClass: ['デジタイザーが読める級', (x) => CLASS_NAMES[x] ?? `級 ${x}`],
  readDigits: ['デジタイザーのカウントの上限', (x) => short(10 ** x)],
  costGen: ['世代ごとの建設費', times],
};

function nodeName(n: TechNode): string {
  const e = n.effects[0];
  return e?.kind === 'unlock' ? DEFS[e.type].name : n.name;
}

function condText(s: GameState, c: Cond): string {
  if (c.kind === 'asc') return `アセンション ${c.n} 回`;
  if (c.kind === 'milestone')
    return `「${NAMED.find((m) => m.id === c.id)?.name ?? c.id}」を超える`;
  const n = nodeById(s, c.id);
  return `${n ? nodeName(n) : c.id}${(c.level ?? 1) > 1 ? ` Lv${c.level}` : ''}`;
}

// 次の段での係数の変化。止めているものも、効いている場合の値で見せる
function effectLines(s: GameState, n: TechNode): string[] {
  const lv = techLevel(s, n.id);
  const full = lv >= (n.max ?? Infinity);
  return n.effects.map((e) => {
    if (e.kind === 'unlock') return `${DEFS[e.type].name}を建てられる`;
    const [label, f] = STATS[e.stat];
    const at = (x: number) => f(stat(s, e.stat, (m) => (m.id === n.id ? x : activeLevel(s, m))));
    return `${label} ${at(lv)}${full ? '' : ` → ${at(lv + 1)}`}`;
  });
}

const RUN_TEXT = {
  stop: '<span class="dim">手動で停止中</span>',
  off: '<span class="bad">反物質不足で停止中</span>',
  warm: '<span class="warm">起動中</span>',
  on: '<span class="good">効いている</span>',
};

// 列の i 番目の値段の内訳
function queueTip(s: GameState, q: { id: string }[], i: number): string {
  const n = nodeById(s, q[i].id);
  if (!n) return '';
  const ahead = q.slice(0, i).filter((r) => r.id === n.id).length;
  return tipAttr(researchTip(s, n, nodeName(n), ahead));
}

export class TechPanel {
  open = false;
  sig = '';
  root = document.getElementById('tech')!;
  head: HTMLElement;
  body: HTMLElement;
  list: HTMLElement;
  queue: HTMLElement;
  pressed = false;
  share: HTMLInputElement;
  shareV: HTMLElement;

  constructor(h: TechHandlers) {
    this.root.innerHTML = `<button class="tech-head" type="button" ${tipText('研究パネルの開閉（T）')}></button>
      <div class="tech-body">
        <label class="tech-share">余剰のうち研究に回す <b></b><input type="range" min="0" max="100" step="10"></label>
        <div class="tech-note">建設待ちがなければ、余剰はすべて研究に回ります</div>
        <div class="tech-list"></div>
      </div>
      <div class="tech-queue"></div>`;
    const q = (sel: string) => this.root.querySelector(sel) as HTMLElement;
    this.head = q('.tech-head');
    this.body = q('.tech-body');
    this.list = q('.tech-list');
    this.queue = q('.tech-queue');
    this.share = q('input') as HTMLInputElement;
    this.shareV = q('.tech-share b');
    this.head.addEventListener('click', () => {
      this.toggle();
      this.head.blur();
    });
    this.share.addEventListener('input', () => h.setShare(Number(this.share.value) / 100));
    this.share.addEventListener('change', () => this.share.blur()); // キー操作を奪わない
    this.root.addEventListener('pointerdown', () => {
      this.pressed = true;
    });
    for (const t of ['pointerup', 'pointercancel'])
      window.addEventListener(t, () => {
        this.pressed = false;
      });
    this.root.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tech]');
      if (!el) return;
      el.blur();
      const id = el.dataset.id ?? '';
      if (el.dataset.tech === 'queue') h.queue(id);
      else if (el.dataset.tech === 'cancel') h.cancel(Number(id));
      else h.setStop(id, el.dataset.tech === 'stop');
    });
  }

  toggle() {
    this.open = !this.open;
  }

  update(s: GameState, d: Derived) {
    const nodes = treeOf(s).nodes.filter((n) => n.via === 'research');
    this.root.classList.toggle('hidden', !nodes.length);
    if (!nodes.length) return;
    this.body.classList.toggle('hidden', !this.open);
    this.queue.classList.toggle('hidden', !this.open);
    const q = s.research ?? [];
    const cur = q[0];
    const pct = cur ? Math.floor((cur.progress / cur.cost) * 100) : 0;
    const headText = `${this.open ? '▾' : '▸'} 研究　${
      cur
        ? `${nodeById(s, cur.id)?.name} ${pct}%${q.length > 1 ? ` ほか ${q.length - 1}` : ''}`
        : '何もしていない'
    }`;
    if (this.head.textContent !== headText) this.head.textContent = headText;
    this.head.classList.toggle('idle', !cur);
    this.head.style.setProperty('--p', `${pct}%`);
    if (!this.open) return;
    const share = Math.round((s.researchShare ?? 0.5) * 100);
    if (document.activeElement !== this.share) this.share.value = String(share);
    this.shareV.textContent = `${share}%`;
    this.render(s, nodes);
    this.live(s, d);
  }

  // 内容が変わったときだけ描き直す。押している間に要素が入れ替わるとクリックが抜けるので、離すまで待つ
  render(s: GameState, nodes: TechNode[]) {
    const sig = JSON.stringify([
      s.treeId,
      s.gen,
      s.tech,
      s.breakthroughs,
      s.milestones.length,
      s.research?.map((r) => [r.id, r.cost]),
      nodes.map((n) => runState(s, n)),
    ]);
    if (sig === this.sig || this.pressed) return;
    this.sig = sig;
    const rows = (s.research ?? [])
      .map(
        (r, i, q) =>
          `<div class="tq"><span>${esc(nodeById(s, r.id)?.name ?? r.id)}</span><span class="m" data-prog="${i}" ${queueTip(s, q, i)}></span><button type="button" data-tech="cancel" data-id="${i}" ${tipText('列から外す（進みは失われる）')}>×</button><div class="gauge"><div class="prog" data-bar="${i}"></div></div></div>`,
      )
      .join('');
    const shown = (n: TechNode) => techLevel(s, n.id) > 0 || available(s, n);
    const auto = treeOf(s).nodes.filter((n) => n.via === 'auto' && !techLevel(s, n.id));
    const locked = [...nodes.filter((n) => !shown(n)), ...auto];
    // 列の長さで一覧が動かないよう、列は高さを固定した別の欄に出す
    const rowsTop = this.queue.querySelector('.tq-rows')?.scrollTop ?? 0;
    this.queue.innerHTML = `<h3>研究の列<span data-eta></span></h3><div class="tq-rows">${rows || '<span class="dim">研究を選ぶと、ここに並びます</span>'}</div>`;
    this.queue.querySelector('.tq-rows')!.scrollTop = rowsTop;
    // カードが増減しても、ポインタの下のカードは動かさない
    const card = (id: string) => this.list.querySelector(`[data-card="${id}"]`);
    const hover = this.list.querySelector<HTMLElement>('[data-card]:hover')?.dataset.card;
    const before = hover ? card(hover)?.getBoundingClientRect().top : undefined;
    this.list.innerHTML = `
      <h3>テクノロジー</h3>${nodes
        .filter(shown)
        .map((n) => this.card(s, n))
        .join('')}
      ${
        locked.length
          ? `<h3>まだ取れない</h3>${locked
              .map(
                (n) =>
                  `<div class="tc locked"><b>${esc(nodeName(n))}</b><span class="dim">要：${n.requires
                    .filter((c) => !condMet(s, c))
                    .map((c) => esc(condText(s, c)))
                    .join('、')}</span></div>`,
              )
              .join('')}`
          : ''
      }`;
    const after = hover ? card(hover)?.getBoundingClientRect().top : undefined;
    if (before != null && after != null) this.body.scrollTop += after - before;
  }

  card(s: GameState, n: TechNode): string {
    const lv = techLevel(s, n.id);
    const ahead = (s.research ?? []).filter((r) => r.id === n.id).length;
    const full = lv + ahead >= (n.max ?? Infinity);
    const run = runState(s, n);
    const toggle = lv > 0 && (n.upkeep || n.toggle);
    const unit = n.upkeep ? techUpkeep({ ...s, tech: { [n.id]: 1 }, breakthroughs: [] }, n) : 0;
    const cost = n.upkeep
      ? `<div class="tl" ${lv ? tipAttr(techUpkeepTip(s, n)) : ''}>維持費 ${withIcon('a', `${techUpkeep(s, n).toFixed(1)} /秒`)}${full ? '' : ` <span class="dim">（1段 +${unit.toFixed(1)}）</span>`}${n.warmup ? ` ・ 起動 ${n.warmup}秒` : ''}</div>`
      : '';
    return `<div class="tc" data-card="${n.id}">
      <div class="th"><b>${esc(nodeName(n))}</b>${n.max === 1 ? '' : `<span class="badge">Lv${lv}${n.max ? `/${n.max}` : ''}</span>`}<span class="tag">${n.scope === 'permanent' ? '永続' : 'この世代'}</span>
        <button type="button" data-tech="queue" data-id="${n.id}" ${full ? '' : tipAttr(researchTip(s, n, nodeName(n), ahead))} ${canQueueResearch(s, n.id) ? '' : 'disabled'}>${full ? (ahead ? '研究中' : '取得済み') : `研究 ${withIcon('a', fmtCost(researchCost(s, n, ahead)))}`}</button></div>
      ${effectLines(s, n)
        .map((l) => `<div class="tl">${esc(l)}</div>`)
        .join('')}${cost}
      ${toggle ? `<div class="tr"><span>${RUN_TEXT[run]}<span class="m" data-charge="${n.id}"></span></span><button type="button" data-tech="${run === 'stop' ? 'start' : 'stop'}" data-id="${n.id}">${run === 'stop' ? '動かす' : '止める'}</button></div>${n.warmup ? `<div class="gauge"><div class="prog" data-warm="${n.id}"></div></div>` : ''}` : ''}
    </div>`;
  }

  live(s: GameState, d: Derived) {
    const q = s.research ?? [];
    const each = (sel: string, f: (el: HTMLElement) => void) => {
      for (const el of this.root.querySelectorAll<HTMLElement>(sel)) f(el);
    };
    each('[data-prog]', (el) => {
      const r = q[Number(el.dataset.prog)];
      if (r) el.textContent = `${short(Math.floor(r.progress))} / ${fmtCost(r.cost)}`;
    });
    each('[data-bar]', (el) => {
      const r = q[Number(el.dataset.bar)];
      if (r) el.style.width = `${(r.progress / r.cost) * 100}%`;
    });
    each('[data-eta]', (el) => {
      const building =
        s.buildings.some((b) => !b.built) || Object.values(s.pipes).some((p) => !p.built);
      const rate = d.surplus * (building ? (s.researchShare ?? 0.5) : 1);
      const rest = q.reduce((a, r) => a + r.cost - r.progress, 0);
      el.textContent = !q.length
        ? ''
        : rate > 0
          ? `すべて終わるまで約 ${fmtTime(rest / rate)}`
          : '余剰がない';
    });
    each('[data-charge]', (el) => {
      const n = nodeById(s, el.dataset.charge!);
      if (!n?.warmup) return;
      const c = s.techCharge?.[n.id] ?? 0;
      el.textContent = runState(s, n) === 'warm' ? ` ${Math.floor(c)} / ${n.warmup}秒` : '';
    });
    each('[data-warm]', (el) => {
      const n = nodeById(s, el.dataset.warm!);
      const c = n && runState(s, n) !== 'stop' ? (s.techCharge?.[n.id] ?? 0) : 0;
      el.style.width = `${Math.min(1, c / (n?.warmup ?? 1)) * 100}%`;
    });
  }
}
