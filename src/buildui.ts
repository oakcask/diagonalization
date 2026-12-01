// 建設キュー：設備のサイドバーの下段に出す
import { DEFS } from './core/defs';
import { type Building, buildQueue, type Derived, type GameState } from './core/sim';
import { esc, fmtCost, tipAttr, tipText, withIcon } from './html';
import { fmtTime } from './ui';

export interface BuildHandlers {
  promote(id: number): void;
  select(id: number): void;
}

const buildName = (b: Building) =>
  b.type === 'bottle' ? `${DEFS.bottle.name} 瓶 #${b.bottleId}` : DEFS[b.type].name;

export class BuildPanel {
  open = true;
  sig = '';
  pressed = false;
  root = document.getElementById('build')!;
  head: HTMLElement;
  list: HTMLElement;

  constructor(h: BuildHandlers) {
    this.root.innerHTML = `<button class="tech-head" type="button" ${tipText('建設キューの開閉（B）')}></button>
      <div class="tech-queue"><h3>建設キュー<span data-eta></span></h3><div class="tq-rows"></div></div>`;
    this.head = this.root.querySelector('.tech-head')!;
    this.list = this.root.querySelector('.tq-rows')!;
    this.head.addEventListener('click', () => {
      this.toggle();
      this.head.blur();
    });
    this.root.addEventListener('pointerdown', () => {
      this.pressed = true;
    });
    for (const t of ['pointerup', 'pointercancel'])
      window.addEventListener(t, () => {
        this.pressed = false;
      });
    this.list.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-build]');
      if (!el) return;
      el.blur();
      const id = Number(el.dataset.id);
      if (el.dataset.build === 'promote') h.promote(id);
      else h.select(id);
    });
  }

  toggle() {
    this.open = !this.open;
  }

  update(s: GameState, d: Derived, selected: number | null) {
    const q = buildQueue(s);
    const cur = q[0];
    const pct = cur ? Math.floor((cur.progress / cur.cost) * 100) : 0;
    const headText = `${this.open ? '▾' : '▸'} 建設${
      cur ? `　${buildName(cur)} ${pct}%${q.length > 1 ? ` ほか ${q.length - 1}` : ''}` : ''
    }`;
    if (this.head.textContent !== headText) this.head.textContent = headText;
    this.head.classList.toggle('idle', !cur);
    this.head.style.setProperty('--p', `${pct}%`);
    this.root.querySelector('.tech-queue')!.classList.toggle('hidden', !this.open);
    if (!this.open) return;
    this.render(q, selected);
    this.live(s, d, q);
  }

  // キューが変わったときだけ描き直す。押している間に要素が入れ替わるとクリックが抜けるので、離すまで待つ
  render(q: Building[], selected: number | null) {
    const sig = JSON.stringify([q.map((b) => [b.id, b.cost]), selected]);
    if (sig === this.sig || this.pressed) return;
    this.sig = sig;
    const top = this.list.scrollTop;
    this.list.innerHTML =
      q
        .map(
          (b, i) =>
            `<div class="tq"><button type="button" class="tq-name ${b.id === selected ? 'sel' : ''}" data-build="select" data-id="${b.id}" ${tipText('選んでマップで示す')}>${esc(buildName(b))}</button><span class="m" data-prog="${b.id}" ${tipAttr(`建設費 ${withIcon('a', fmtCost(b.cost))}`)}></span><button type="button" data-build="promote" data-id="${b.id}" ${tipText('最優先にする')} ${i ? '' : 'disabled'}>⤒</button><div class="gauge"><div class="prog" data-bar="${b.id}"></div></div></div>`,
        )
        .join('') || '<span class="dim">（空き）</span>';
    this.list.scrollTop = top;
  }

  live(s: GameState, d: Derived, q: Building[]) {
    for (const b of q) {
      const prog = this.list.querySelector(`[data-prog="${b.id}"]`);
      if (prog) prog.textContent = `${Math.floor((b.progress / b.cost) * 100)}%`;
      const bar = this.list.querySelector<HTMLElement>(`[data-bar="${b.id}"]`);
      if (bar) bar.style.width = `${(b.progress / b.cost) * 100}%`;
    }
    const rate = d.surplus * (s.research?.length ? 1 - (s.researchShare ?? 0.5) : 1);
    const rest = q.reduce((a, b) => a + b.cost - b.progress, 0) - s.refundPool;
    this.root.querySelector('[data-eta]')!.textContent = !q.length
      ? ''
      : rate > 0
        ? `すべて終わるまで約 ${fmtTime(Math.max(0, rest) / rate)}`
        : d.surplus > 0
          ? '余剰はすべて研究へ'
          : '余剰がない';
  }
}
