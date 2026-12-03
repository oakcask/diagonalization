// 可変のゲーム状態から、DOM UI 専用の値を取り出して React に渡す。
import { type CSSProperties, memo } from 'react';
import { createRoot } from 'react-dom/client';
import styles from './buildui.module.css';
import { DEFS } from './core/defs';
import { buildQueue, type Derived, type GameState } from './core/sim';
import { fmtCost, withIcon } from './html';
import { queueEta } from './ui';

export interface BuildHandlers {
  promote(id: number): void;
  select(id: number): void;
}

interface BuildRowProps {
  id: number;
  name: string;
  percent: number;
  width: number;
  costTip: string;
  selected: boolean;
  first: boolean;
  handlers: BuildHandlers;
}

const BuildRow = memo(function BuildRow(props: BuildRowProps) {
  const { id, name, percent, width, costTip, selected, first, handlers } = props;
  return (
    <div className={styles.row}>
      <button
        type="button"
        className={styles.name}
        aria-pressed={selected}
        data-build="select"
        data-id={id}
        data-tip="選んでマップで示す"
        onClick={(e) => {
          e.currentTarget.blur();
          handlers.select(id);
        }}
      >
        {name}
      </button>
      <span className={styles.progress} data-prog={id} data-tip={costTip}>
        {percent}%
      </span>
      <button
        type="button"
        className={styles.promote}
        data-build="promote"
        data-id={id}
        data-tip="最優先にする"
        disabled={first}
        onClick={(e) => {
          e.currentTarget.blur();
          handlers.promote(id);
        }}
      >
        ⤒
      </button>
      <div className={styles.gauge}>
        <div data-bar={id} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
});

interface BuildPanelProps {
  open: boolean;
  rows: BuildRowProps[];
  displayedRows: BuildRowProps[];
  eta: string;
  etaTip?: string;
  toggle(): void;
}

function BuildPanelView({ open, rows, displayedRows, eta, etaTip, toggle }: BuildPanelProps) {
  const cur = rows[0];
  const percent = cur?.percent ?? 0;
  const head = `${open ? '▾' : '▸'} 建設${
    cur ? `　${cur.name} ${percent}%${rows.length > 1 ? ` ほか ${rows.length - 1}` : ''}` : ''
  }`;
  return (
    <>
      <button
        type="button"
        className={`${styles.head} ${cur ? '' : styles.idle}`}
        style={{ '--p': `${percent}%` } as CSSProperties}
        aria-expanded={open}
        data-tip="建設キューの開閉（B）"
        onClick={(e) => {
          toggle();
          e.currentTarget.blur();
        }}
      >
        {head}
      </button>
      <div className={styles.queue} hidden={!open}>
        <h3>
          建設キュー
          <span data-eta data-tip={etaTip}>
            {eta}
          </span>
        </h3>
        <div className={styles.rows}>
          {displayedRows.length ? (
            displayedRows.map((row) => <BuildRow key={row.id} {...row} />)
          ) : (
            <span className={styles.empty}>（空き）</span>
          )}
        </div>
      </div>
    </>
  );
}

export class BuildPanel {
  open = true;
  private root;
  private pressed = false;
  private events = new AbortController();
  private displayedRows: BuildRowProps[] = [];

  constructor(private handlers: BuildHandlers) {
    const host = document.getElementById('build');
    if (!host) throw new Error('建設パネルの要素がありません');
    host.classList.add(styles.root);
    this.root = createRoot(host);
    host.addEventListener(
      'pointerdown',
      () => {
        this.pressed = true;
      },
      { signal: this.events.signal },
    );
    for (const event of ['pointerup', 'pointercancel']) {
      window.addEventListener(
        event,
        () => {
          this.pressed = false;
        },
        { signal: this.events.signal },
      );
    }
  }

  dispose() {
    this.events.abort();
    this.root.unmount();
  }

  toggle = () => {
    this.open = !this.open;
  };

  update(s: GameState, d: Derived, selected: number | null) {
    const q = buildQueue(s);
    // Building や GameState の参照を React 側に持ち込まない。
    const rows = q.map(
      (b, i): BuildRowProps => ({
        id: b.id,
        name: b.type === 'bottle' ? `${DEFS.bottle.name} 瓶 #${b.bottleId}` : DEFS[b.type].name,
        percent: Math.floor((b.progress / b.cost) * 100),
        width: (b.progress / b.cost) * 100,
        costTip: `建設費 ${withIcon('a', fmtCost(b.cost))}`,
        selected: b.id === selected,
        first: i === 0,
        handlers: this.handlers,
      }),
    );
    // DOM の同一性だけでは、先頭の完成によるボタンの移動は防げない。
    // 押下中は並びを固定し、既存の行の進捗だけ更新する。
    if (this.pressed) {
      const live = new Map(rows.map((row) => [row.id, row]));
      this.displayedRows = this.displayedRows.map((row) => {
        const current = live.get(row.id);
        return current ? { ...row, percent: current.percent, width: current.width } : row;
      });
    } else {
      this.displayedRows = rows;
    }
    const rate = d.surplus * (s.research?.length ? 1 - (s.researchShare ?? 0.5) : 1);
    const rest = q.reduce((a, b) => a + b.cost - b.progress, 0) - s.refundPool;
    const done = q.length && rate > 0 ? queueEta(rest / rate) : null;
    const eta = !q.length
      ? ''
      : done
        ? done.text
        : d.surplus > 0
          ? '余剰はすべて研究へ'
          : '余剰がない';
    this.root.render(
      <BuildPanelView
        open={this.open}
        rows={rows}
        displayedRows={this.displayedRows}
        eta={eta}
        etaTip={done?.tip}
        toggle={this.toggle}
      />,
    );
  }
}
