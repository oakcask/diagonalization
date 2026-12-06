import { type CSSProperties, Fragment, type ReactNode } from 'react';
import { DEFS, NAMED } from './core/defs';
import { canPromoteResearch, canQueueResearch, type Derived, type GameState } from './core/sim';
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
import { fmtCost, short, tipAttr, tipText, withIcon } from './html';
import { Mounts } from './react-ui';
import { requireValue } from './required';
import { researchTip, techUpkeepTip } from './stats';
import { queueEta } from './ui';

export interface TechHandlers {
  queue(id: string): void;
  cancel(index: number): void;
  promote(index: number): void;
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
  stop: (
    <>
      <span className={'dim'}>{'手動で停止中'}</span>
    </>
  ),
  off: (
    <>
      <span className={'bad'}>{'反物質不足で停止中'}</span>
    </>
  ),
  wait: (
    <>
      <span className={'dim'}>{'支払い待ち'}</span>
    </>
  ),
  on: (
    <>
      <span className={'good'}>{'効いている'}</span>
    </>
  ),
};

export class TechPanel {
  open = false;
  private host = requireValue(document.getElementById('tech'));
  private mounts = new Mounts();
  private events = new AbortController();
  private pressed = false;
  private state: GameState | null = null;
  private displayedQueue: NonNullable<GameState['research']> = [];
  private cards: ReactNode = null;
  private keys = new WeakMap<object, number>();
  private nextKey = 0;

  constructor(private handlers: TechHandlers) {
    this.host.addEventListener(
      'pointerdown',
      () => {
        this.pressed = true;
      },
      { signal: this.events.signal },
    );
    for (const event of ['pointerup', 'pointercancel'])
      window.addEventListener(
        event,
        () => {
          this.pressed = false;
        },
        { signal: this.events.signal },
      );
  }

  dispose() {
    this.events.abort();
    this.mounts.dispose();
  }

  toggle = () => {
    this.open = !this.open;
  };

  private queueAction(
    entry: NonNullable<GameState['research']>[number],
    action: 'promote' | 'cancel',
  ) {
    const index = this.state?.research?.indexOf(entry) ?? -1;
    if (index >= 0) this.handlers[action](index);
  }

  update(s: GameState, d: Derived) {
    this.state = s;
    const nodes = treeOf(s).nodes.filter((n) => n.via === 'research');
    this.host.classList.toggle('hidden', !nodes.length);
    if (!nodes.length) {
      this.mounts.render(this.host, null);
      return;
    }
    const q = s.research ?? [];
    if (!this.pressed) this.displayedQueue = [...q];
    const cur = q[0];
    const pct = cur ? Math.floor((cur.progress / cur.cost) * 100) : 0;
    const headText = `${this.open ? '▾' : '▸'} 研究${cur ? `　${nodeById(s, cur.id)?.name} ${pct}%${q.length > 1 ? ` ほか ${q.length - 1}` : ''}` : ''}`;
    const share = Math.round((s.researchShare ?? 0.5) * 100);
    const shown = (n: TechNode) => techLevel(s, n.id) > 0 || available(s, n);
    const auto = treeOf(s).nodes.filter((n) => n.via === 'auto' && !techLevel(s, n.id));
    const locked = [...nodes.filter((n) => !shown(n)), ...auto];
    if (!this.pressed)
      this.cards = (
        <>
          <h3>テクノロジー</h3>
          {nodes.filter(shown).map((n) => (
            <Fragment key={n.id}>{this.card(s, n)}</Fragment>
          ))}
          {locked.length > 0 && (
            <>
              <h3>まだ取れない</h3>
              {locked.map((n) => (
                <div key={n.id} className="tc locked">
                  <b>{nodeName(n)}</b>
                  <span className="dim">
                    要：
                    {n.requires
                      .filter((c) => !condMet(s, c))
                      .map((c) => condText(s, c))
                      .join('、')}
                  </span>
                </div>
              ))}
            </>
          )}
        </>
      );
    const building = s.buildings.some((b) => !b.built);
    const rate = d.surplus * (building ? (s.researchShare ?? 0.5) : 1);
    const rest = q.reduce((a, r) => a + r.cost - r.progress, 0);
    const eta = q.length && rate > 0 ? queueEta(rest / rate) : null;
    const body = this.host.querySelector('.tech-body');
    const hovered = this.host.querySelector<HTMLElement>('[data-card]:hover');
    const cardId = hovered?.dataset.card;
    const before = hovered?.getBoundingClientRect().top;
    this.mounts.render(
      this.host,
      <>
        <button
          className={`tech-head${cur ? '' : ' idle'}`}
          type="button"
          aria-expanded={this.open}
          style={{ '--p': `${pct}%` } as CSSProperties}
          {...tipText('研究パネルの開閉（T）')}
          onClick={(e) => {
            this.toggle();
            e.currentTarget.blur();
          }}
        >
          {headText}
        </button>
        <div className={`tech-body${this.open ? '' : ' hidden'}`}>
          <label className="tech-share">
            余剰のうち研究に回す {withIcon('a', '反物質')} <b>{share}%</b>
            <input
              type="range"
              min="0"
              max="100"
              step="10"
              value={share}
              onChange={(e) => this.handlers.setShare(Number(e.currentTarget.value) / 100)}
              onPointerUp={(e) => e.currentTarget.blur()}
              onKeyUp={(e) => e.currentTarget.blur()}
            />
          </label>
          <div className="tech-note">建設待ちがなければ、余剰はすべて研究に回ります</div>
          <div className="tech-list">{this.cards}</div>
        </div>
        <div className={`tech-queue${this.open ? '' : ' hidden'}`}>
          <h3>
            研究キュー
            <span data-eta {...tipText(eta?.tip ?? '')}>
              {!q.length ? '' : eta ? eta.text : '余剰がない'}
            </span>
          </h3>
          <div className="tq-rows">
            {this.displayedQueue.length ? (
              this.displayedQueue.map((r, i, displayed) => {
                let key = this.keys.get(r);
                if (key == null) {
                  key = this.nextKey++;
                  this.keys.set(r, key);
                }
                const n = nodeById(s, r.id);
                const ahead = displayed.slice(0, i).filter((a) => a.id === r.id).length;
                return (
                  <div key={key} className="tq">
                    <span>{n?.name ?? r.id}</span>
                    <span
                      className="m"
                      data-prog={i}
                      {...tipAttr(n ? researchTip(s, n, nodeName(n), ahead) : null)}
                    >
                      {short(Math.floor(r.progress))} / {fmtCost(r.cost)}
                    </span>
                    <button
                      type="button"
                      data-tech="promote"
                      data-id={i}
                      {...tipText('最優先にする')}
                      disabled={q.indexOf(r) < 0 || !canPromoteResearch(s, q.indexOf(r))}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        this.queueAction(r, 'promote');
                      }}
                    >
                      ⤒
                    </button>
                    <button
                      type="button"
                      data-tech="cancel"
                      data-id={i}
                      {...tipText('キューから外す（進みは失われる）')}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        this.queueAction(r, 'cancel');
                      }}
                    >
                      ×
                    </button>
                    <div className="gauge">
                      <div
                        className="prog"
                        data-bar={i}
                        style={{ width: `${(r.progress / r.cost) * 100}%` }}
                      />
                    </div>
                  </div>
                );
              })
            ) : (
              <span className="dim">（空き）</span>
            )}
          </div>
        </div>
      </>,
    );
    const after = cardId
      ? this.host.querySelector(`[data-card="${cardId}"]`)?.getBoundingClientRect().top
      : undefined;
    if (body && before != null && after != null) body.scrollTop += after - before;
  }

  private card(s: GameState, n: TechNode) {
    const lv = techLevel(s, n.id);
    const ahead = (s.research ?? []).filter((r) => r.id === n.id).length;
    const full = lv + ahead >= (n.max ?? Infinity);
    const run = runState(s, n);
    const toggle = lv > 0 && (n.upkeep || n.toggle);
    const unit = n.upkeep ? techUpkeep({ ...s, tech: { [n.id]: 1 }, breakthroughs: [] }, n) : 0;
    return (
      <div className="tc" data-card={n.id}>
        <div className="th">
          <b>{nodeName(n)}</b>
          {n.max !== 1 && (
            <span className="badge">
              Lv{lv}
              {n.max ? `/${n.max}` : ''}
            </span>
          )}
          <span className="tag">{n.scope === 'permanent' ? '永続' : 'この世代'}</span>
          <button
            type="button"
            data-tech="queue"
            data-id={n.id}
            {...tipAttr(full ? null : researchTip(s, n, nodeName(n), ahead))}
            disabled={!canQueueResearch(s, n.id)}
            onClick={(e) => {
              e.currentTarget.blur();
              this.handlers.queue(n.id);
            }}
          >
            {full ? (
              ahead ? (
                '研究中'
              ) : (
                '取得済み'
              )
            ) : (
              <>研究 {withIcon('a', fmtCost(researchCost(s, n, ahead)))}</>
            )}
          </button>
        </div>
        {effectLines(s, n).map((text) => (
          <div key={text} className="tl">
            {text}
          </div>
        ))}
        {!!n.upkeep && (
          <div className="tl" {...tipAttr(lv ? techUpkeepTip(s, n) : null)}>
            維持費 {withIcon('a', `${techUpkeep(s, n).toFixed(1)} /秒`)}
            {!full && <span className="dim">（1段 +{unit.toFixed(1)}）</span>}
          </div>
        )}
        {!!toggle && (
          <div className="tr">
            <span>{RUN_TEXT[run]}</span>
            <button
              type="button"
              data-tech={run === 'stop' ? 'start' : 'stop'}
              data-id={n.id}
              onClick={(e) => {
                e.currentTarget.blur();
                this.handlers.setStop(n.id, run !== 'stop');
              }}
            >
              {run === 'stop' ? '動かす' : '止める'}
            </button>
          </div>
        )}
      </div>
    );
  }
}
