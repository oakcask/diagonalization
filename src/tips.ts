// 入れ子にできるツールチップ。層 0 は HUD の要素かマップのマス、層 1 から先はひとつ上の層の中の用語の説明。
// HUD と用語のツールチップにはポインタを移せる。移している間は中身を固定し、その中の用語に乗せると次の層を開く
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

// 元からツールチップへ移る途中で、ほかのものの上を通ってもしばらくは閉じない
const HOLD_MS = 400;

// 元とツールチップの間を結ぶ通路。横へ外れたときまで保持しないよう、端の高さを補間する
function between(a: DOMRect, b: DOMRect, x: number, y: number): boolean {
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

// 描き直しで要素が作り直されても、同じ場所にある同じ種類のものは同じ元とみなす
const overlap = (a: DOMRect, b: DOMRect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const same = (a: TipSource, b: TipSource) =>
  a.key === b.key && (a.key === 'map' || overlap(a.anchor, b.anchor));

export class TipStack {
  layers: Layer[] = [];
  constructor(private base: HTMLElement) {}

  // ポインタの下にあるツールチップの層（なければ -1）
  layerAt(target: Element | null, x: number, y: number): number {
    for (let i = this.layers.length - 1; i >= 0; i--)
      if (this.layers[i].nest && this.layers[i].el.contains(target)) return i;
    // 子へ渡る隙間でも親の中にいる扱いにして、祖先ごと閉じないようにする
    for (let i = this.layers.length - 1; i > 0; i--) {
      const l = this.layers[i];
      if (l.nest && between(l.anchor, l.el.getBoundingClientRect(), x, y)) return i - 1;
    }
    return -1;
  }

  // 層 i の中の用語から開く次の層。開いたときのポインタ（横位置 px）のすぐ下に、親に重ねて出す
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
      // 用語の行を隠さないよう、その下（入らなければ上）に置く
      pos: (_w, h) => {
        const below = anchor.bottom + 4 + h <= window.innerHeight - 8;
        return [px - 12, below ? anchor.bottom + 4 : anchor.top - 4 - h];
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
      // 用語の説明は開いたときの位置に留め、用語の上でポインタが動いてもついてこない
      Object.assign(cur, src, { seen: now, pos: level > 0 ? cur.pos : src.pos });
      this.show(cur);
      return;
    }
    if (
      cur?.nest &&
      (!src || now - cur.seen < HOLD_MS) &&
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
    if (el !== this.base) {
      // 深い層ほど上に描く（DOM の順と z-index の両方で）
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
