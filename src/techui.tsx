import { type CSSProperties, Fragment, type ReactNode } from 'react';
import { DEFS, NAMED } from './core/defs';
import {
  effectiveHype,
  hasLottery,
  hypeCap,
  LOTTERY,
  lotteryOf,
  prizes,
  reviewers,
  savingsOnlyHype,
  ticketPrice,
} from './core/lottery';
import {
  canPromoteResearch,
  canQueueResearch,
  type Derived,
  type GameState,
  researchRuns,
} from './core/sim';
import {
  available,
  type Cond,
  condMet,
  nodeById,
  researchCost,
  runState,
  type TechNode,
  techLevel,
  techUpkeep,
  treeOf,
} from './core/tech';
import { effectLines } from './effects';
import { fmtCost, short, tipAttr, tipText, withIcon } from './html';
import { Mounts } from './react-ui';
import { requireValue } from './required';
import { lotteryValueTip, oddsTip, RarityMark, researchTip, techUpkeepTip } from './stats';
import { queueEta } from './ui';

export interface TechHandlers {
  queue(id: string): void;
  cancel(index: number): void;
  promote(index: number): void;
  setStop(id: string, stop: boolean): void;
  setShare(v: number): void;
  setHype(v: number): void;
}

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
          {!researchRuns(s, d) && (
            <div className="tech-note bad" data-tech-note="lab">
              {DEFS.lab.name}がないので研究が進まない（研究なしで建てられる）
            </div>
          )}
          {this.lottery(s, d)}
          <div className="tech-list">{this.cards}</div>
        </div>
        <div className={`tech-queue${this.open ? '' : ' hidden'}`}>
          <h3>
            研究キュー
            <span data-eta {...tipText(eta?.tip ?? '')}>
              {!q.length
                ? ''
                : !researchRuns(s, d)
                  ? `${DEFS.lab.name}がない`
                  : eta
                    ? eta.text
                    : '余剰がない'}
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

  private lottery(s: GameState, d: Derived) {
    if (!hasLottery(s)) return null;
    const l = lotteryOf(s);
    const cap = Math.round(hypeCap(s) * 100);
    const live = effectiveHype(s, d.venue);
    const hype = Math.round(Math.min(l.hype, hypeCap(s)) * 100);
    const price = ticketPrice(s);
    const won = prizes(s).filter((n) => techLevel(s, n.id) > 0);
    const greedy = live > savingsOnlyHype() + 1e-9;
    const mood = !d.venue.kiosk
      ? `${DEFS.kiosk.name}が建っていないので、くじは売れない`
      : cap === 0
        ? '「射幸心の研究」を進めないと広告を出せない'
        : live === 0
          ? 'Pop は貯金に手を付けていない'
          : greedy
            ? 'Pop は食費に手を付けている'
            : 'Pop は余裕資金で買っている';
    return (
      <section className="lottery">
        <h3>
          研究助成くじ
          <span data-lottery="odds" {...tipAttr(oddsTip())}>
            胴元：あなた
          </span>
        </h3>
        <label className="lottery-hype">
          広告の強さ <b data-lottery="hype">{live ? `${hype}%` : '販売停止'}</b>
          <span className="dim" data-lottery="cap">
            （上限 {cap}%）
          </span>
          <input
            type="range"
            min="0"
            max={Math.max(cap, 10)}
            step="10"
            value={hype}
            disabled={cap === 0}
            onChange={(e) => this.handlers.setHype(Number(e.currentTarget.value) / 100)}
            onPointerUp={(e) => e.currentTarget.blur()}
            onKeyUp={(e) => e.currentTarget.blur()}
          />
        </label>
        <div className={`tech-note${greedy || !d.venue.kiosk ? ' bad' : ''}`}>{mood}</div>
        <div className="tr" data-lottery="price" {...tipAttr(lotteryValueTip(s, d))}>
          <span>次の抽選まで</span>
          <b className="m">あと {fmtCost(Math.max(0, price - l.fund))} クレジット</b>
        </div>
        <div className="gauge">
          <div className="prog" style={{ width: `${Math.min(100, (l.fund / price) * 100)}%` }} />
        </div>
        <h3>
          査読待ち
          <span
            data-lottery="reviewers"
            {...tipText(
              `外部の査読者 ${LOTTERY.baseReviewers} 人に、${DEFS.lab.name}で働く労働者の数だけ加わる`,
            )}
          >
            査読者 {reviewers(d.venue)} 人
          </span>
        </h3>
        {l.review.length ? (
          l.review.map((p, i) => {
            const n = nodeById(s, p.id);
            return (
              <div key={p.ticket} className="lr" data-review={i}>
                <span>
                  {n ? (
                    <>
                      <RarityMark n={n} /> {n.name}
                    </>
                  ) : (
                    p.id
                  )}
                </span>
                <span className="m">
                  {i < reviewers(d.venue) ? `あと ${Math.ceil(p.left)} 秒` : '順番待ち'}
                </span>
                <div className="gauge">
                  <div className="prog" style={{ width: `${(1 - p.left / p.total) * 100}%` }} />
                </div>
              </div>
            );
          })
        ) : (
          <span className="dim">（なし）</span>
        )}
        {won.length > 0 && (
          <>
            <h3>当たった成果</h3>
            {won.map((n) => (
              <div key={n.id} className="tc" data-prize={n.id}>
                <div className="th">
                  <b>
                    <RarityMark n={n} /> {n.name}
                  </b>
                  <span className="badge">Lv{techLevel(s, n.id)}</span>
                  <span className="tag">{n.scope === 'permanent' ? '永続' : 'この世代'}</span>
                </div>
                {n.effects.length ? (
                  effectLines(s, n).map((text) => (
                    <div key={text} className="tl">
                      {text}
                    </div>
                  ))
                ) : (
                  <div className="tl">これまでのどの成果とも、少なくとも 1 か所は違う</div>
                )}
              </div>
            ))}
          </>
        )}
      </section>
    );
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
