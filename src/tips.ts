// 入れ子にできるツールチップ。層 0 は HUD の要素かマップのマス、層 1 から先はひとつ上の層の中の用語の説明。
// HUD と用語のツールチップにはポインタを移せる。移している間は中身を固定し、その中の用語に乗せると次の層を開く
import { glossaryHtml, termify } from './glossary';

export interface TipSource {
  key: string; // 種類。元の位置と合わせて、同じものを指しているか見分ける
  html: string;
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

// 元からツールチップへ移る途中で、ほかのものの上を通ってもしばらくは閉じない
const HOLD_MS = 400;

// 元とツールチップを両方含む長方形。この中にいる間は移る途中とみなす
function between(a: DOMRect, b: DOMRect, x: number, y: number): boolean {
  return (
    x >= Math.min(a.left, b.left) &&
    x <= Math.max(a.right, b.right) &&
    y >= Math.min(a.top, b.top) &&
    y <= Math.max(a.bottom, b.bottom)
  );
}

// 描き直しで要素が作り直されても、同じ場所にある同じ種類のものは同じ元とみなす
const overlap = (a: DOMRect, b: DOMRect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const same = (a: TipSource, b: TipSource) =>
  a.key === b.key && (a.key === 'map' || overlap(a.anchor, b.anchor));

export class TipStack {
  layers: Layer[] = [];
  constructor(private base: HTMLElement) {}

  // ポインタの下にあるツールチップの層（なければ -1）
  layerAt(target: Element | null): number {
    for (let i = this.layers.length - 1; i >= 0; i--)
      if (this.layers[i].nest && this.layers[i].el.contains(target)) return i;
    return -1;
  }

  // 層 i の中の用語から開く次の層
  termSource(i: number, term: HTMLElement): TipSource | null {
    const id = term.dataset.term;
    const html = id ? glossaryHtml(id) : '';
    if (!html) return null;
    const parent = this.layers[i].el;
    const anchor = term.getBoundingClientRect();
    return {
      key: `term:${id}`,
      html,
      anchor,
      nest: true,
      // 親の横に、用語の高さで並べる。入らなければ用語の下か上
      pos: (w, h) => {
        const p = parent.getBoundingClientRect();
        const y = Math.min(window.innerHeight - h - 8, anchor.top - 8);
        if (p.right + 6 + w <= window.innerWidth - 8) return [p.right + 6, y];
        if (p.left - 6 - w >= 8) return [p.left - 6 - w, y];
        const below = anchor.bottom + 4 + h <= window.innerHeight - 8;
        return [anchor.left, below ? anchor.bottom + 4 : anchor.top - 4 - h];
      },
    };
  }

  // 毎フレーム呼ぶ。src は層 level に開くべきもの（ポインタが元の上にあるとき）
  update(level: number, src: TipSource | null, x: number, y: number, now: number) {
    for (let i = 0; i < Math.min(level, this.layers.length); i++) this.layers[i].seen = now;
    const cur = this.layers[level];
    if (src && cur && same(src, cur)) {
      // 同じ元の上：中身を新しくして、その先の層は閉じる
      this.close(level + 1);
      Object.assign(cur, src, { seen: now });
      this.show(cur);
      return;
    }
    if (
      cur?.nest &&
      now - cur.seen < HOLD_MS &&
      between(cur.anchor, cur.el.getBoundingClientRect(), x, y)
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
    if (el !== this.base) this.base.after(el);
    const layer: Layer = { ...src, el, shown: '', seen: now };
    this.layers.push(layer);
    this.show(layer);
  }

  private show(l: Layer) {
    const el = l.el;
    if (l.shown !== l.html) {
      l.shown = l.html;
      el.innerHTML = l.nest ? termify(l.html) : l.html;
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
