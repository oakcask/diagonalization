import { glossaryHtml } from './glossary';

export interface TipSource {
  key: string; // 種類。元の位置と合わせて、同じものを指しているか見分ける
  html: string; // 用語は囲み済み
  anchor: DOMRect; // 開いた元
  nest: boolean; // ポインタを移して中の用語をたどれる
  cls?: string; // ツールチップに足す class
  pos: (w: number, h: number) => [number, number];
}

interface Layer extends TipSource {
  el: HTMLElement;
  shown: string;
  seen: number; // 最後にポインタが元か中にあった時刻
}

const TOOLTIP_TRANSIT_GRACE_MS = 400;

// 元とツールチップの間を結ぶ通路。横へ外れたときまで保持しないよう、端の高さを補間する
function isInTooltipCorridor(a: DOMRect, b: DOMRect, x: number, y: number): boolean {
  const inside = (r: DOMRect) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  if (inside(a) || inside(b)) return true;
  if (a.right < b.left || b.right < a.left) {
    const [left, right] = a.right < b.left ? [a, b] : [b, a];
    const t = (x - left.right) / (right.left - left.right);
    return (
      t >= 0 &&
      t <= 1 &&
      y >= left.top + (right.top - left.top) * t &&
      y <= left.bottom + (right.bottom - left.bottom) * t
    );
  }
  if (a.bottom < b.top || b.bottom < a.top) {
    const [top, bottom] = a.bottom < b.top ? [a, b] : [b, a];
    const t = (y - top.bottom) / (bottom.top - top.bottom);
    return (
      t >= 0 &&
      t <= 1 &&
      x >= top.left + (bottom.left - top.left) * t &&
      x <= top.right + (bottom.right - top.right) * t
    );
  }
  return false;
}

const anchorsOverlap = (a: DOMRect, b: DOMRect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const isSameSource = (a: TipSource, b: TipSource) =>
  a.key === b.key && (a.key === 'map' || anchorsOverlap(a.anchor, b.anchor));

export class TipStack {
  layers: Layer[] = [];
  constructor(private base: HTMLElement) {}

  layerAt(target: Element | null, x: number, y: number): number {
    for (let i = this.layers.length - 1; i >= 0; i--)
      if (this.layers[i].nest && this.layers[i].el.contains(target)) return i;
    for (let i = this.layers.length - 1; i > 0; i--) {
      const l = this.layers[i];
      if (l.nest && isInTooltipCorridor(l.anchor, l.el.getBoundingClientRect(), x, y)) return i - 1;
    }
    return -1;
  }

  termSource(i: number, term: HTMLElement, px: number): TipSource | null {
    if (!this.layers[i].el.contains(term)) return null;
    const id = term.dataset.term;
    const html = id ? glossaryHtml(id) : '';
    if (!html) return null;
    const anchor = term.getBoundingClientRect();
    return {
      key: `term:${id}`,
      html,
      anchor,
      nest: true,
      pos: (_w, h) => {
        const below = anchor.bottom + 4 + h <= window.innerHeight - 8;
        return [px - 12, below ? anchor.bottom + 4 : anchor.top - 4 - h];
      },
    };
  }

  update(level: number, src: TipSource | null, x: number, y: number, now: number) {
    for (let i = 0; i < Math.min(level, this.layers.length); i++) this.layers[i].seen = now;
    const cur = this.layers[level];
    if (src && cur && isSameSource(src, cur)) {
      this.close(level + 1);
      Object.assign(cur, src, { seen: now, pos: level > 0 ? cur.pos : src.pos });
      this.show(cur);
      return;
    }
    if (
      cur?.nest &&
      (!src || now - cur.seen < TOOLTIP_TRANSIT_GRACE_MS) &&
      isInTooltipCorridor(cur.anchor, cur.el.getBoundingClientRect(), x, y)
    )
      return;
    this.close(level);
    if (src) this.open(src, now);
  }

  close(from: number) {
    for (const l of this.layers.splice(from)) {
      if (l.el === this.base) {
        l.el.classList.add('hidden');
        l.el.innerHTML = '';
      } else l.el.remove();
    }
  }

  private open(src: TipSource, now: number) {
    const el =
      this.layers.length === 0
        ? this.base
        : Object.assign(document.createElement('div'), { className: 'tooltip hud sub' });
    if (el !== this.base) {
      this.layers[this.layers.length - 1].el.after(el);
      el.style.zIndex = String(8 + this.layers.length);
    }
    const layer: Layer = { ...src, el, shown: '', seen: now };
    this.layers.push(layer);
    this.show(layer);
  }

  private show(l: Layer) {
    const el = l.el;
    if (l.shown !== l.html) {
      l.shown = l.html;
      el.innerHTML = l.html;
    }
    el.classList.remove('hidden');
    el.classList.toggle('hud', l.nest);
    el.classList.toggle('place', l.cls === 'place');
    const [x, y] = l.pos(el.offsetWidth, el.offsetHeight);
    const cx = Math.max(8, Math.min(window.innerWidth - el.offsetWidth - 8, x));
    const cy = Math.max(8, Math.min(window.innerHeight - el.offsetHeight - 8, y));
    el.style.transform = `translate(${cx}px, ${cy}px)`;
  }
}
