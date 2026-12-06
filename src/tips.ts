import { glossaryHtml } from './glossary';

export interface TipSource {
  key: string; // 種類。元の位置と合わせて、同じものを指しているか見分ける
  html: string; // 用語は囲み済み
  anchor: DOMRect; // 開いた元
  allowsNestedTerms: boolean;
  className?: string;
  positionForSize: (w: number, h: number) => [number, number];
}

interface Layer extends TipSource {
  element: HTMLElement;
  renderedHtml: string;
  lastHoveredAtMs: number;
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
      if (this.layers[i].allowsNestedTerms && this.layers[i].element.contains(target)) return i;
    for (let i = this.layers.length - 1; i > 0; i--) {
      const layer = this.layers[i];
      if (
        layer.allowsNestedTerms &&
        isInTooltipCorridor(layer.anchor, layer.element.getBoundingClientRect(), x, y)
      )
        return i - 1;
    }
    return -1;
  }

  termSource(i: number, term: HTMLElement, pointerX: number): TipSource | null {
    if (!this.layers[i].element.contains(term)) return null;
    const id = term.dataset.term;
    const html = id ? glossaryHtml(id) : '';
    if (!html) return null;
    const anchor = term.getBoundingClientRect();
    return {
      key: `term:${id}`,
      html,
      anchor,
      allowsNestedTerms: true,
      positionForSize: (_w, h) => {
        const below = anchor.bottom + 4 + h <= window.innerHeight - 8;
        return [pointerX - 12, below ? anchor.bottom + 4 : anchor.top - 4 - h];
      },
    };
  }

  update(level: number, source: TipSource | null, x: number, y: number, nowMs: number) {
    for (let i = 0; i < Math.min(level, this.layers.length); i++)
      this.layers[i].lastHoveredAtMs = nowMs;
    const currentLayer = this.layers[level];
    if (source && currentLayer && isSameSource(source, currentLayer)) {
      this.close(level + 1);
      Object.assign(currentLayer, source, {
        lastHoveredAtMs: nowMs,
        positionForSize: level > 0 ? currentLayer.positionForSize : source.positionForSize,
      });
      this.show(currentLayer);
      return;
    }
    if (
      currentLayer?.allowsNestedTerms &&
      (!source || nowMs - currentLayer.lastHoveredAtMs < TOOLTIP_TRANSIT_GRACE_MS) &&
      isInTooltipCorridor(currentLayer.anchor, currentLayer.element.getBoundingClientRect(), x, y)
    )
      return;
    this.close(level);
    if (source) this.open(source, nowMs);
  }

  close(from: number) {
    for (const layer of this.layers.splice(from)) {
      if (layer.element === this.base) {
        layer.element.classList.add('hidden');
        layer.element.innerHTML = '';
      } else layer.element.remove();
    }
  }

  private open(source: TipSource, nowMs: number) {
    const element =
      this.layers.length === 0
        ? this.base
        : Object.assign(document.createElement('div'), { className: 'tooltip hud sub' });
    if (element !== this.base) {
      this.layers[this.layers.length - 1].element.after(element);
      element.style.zIndex = String(8 + this.layers.length);
    }
    const layer: Layer = { ...source, element, renderedHtml: '', lastHoveredAtMs: nowMs };
    this.layers.push(layer);
    this.show(layer);
  }

  private show(layer: Layer) {
    const element = layer.element;
    if (layer.renderedHtml !== layer.html) {
      layer.renderedHtml = layer.html;
      element.innerHTML = layer.html;
    }
    element.classList.remove('hidden');
    element.classList.toggle('hud', layer.allowsNestedTerms);
    element.classList.toggle('place', layer.className === 'place');
    const [x, y] = layer.positionForSize(element.offsetWidth, element.offsetHeight);
    const cx = Math.max(8, Math.min(window.innerWidth - element.offsetWidth - 8, x));
    const cy = Math.max(8, Math.min(window.innerHeight - element.offsetHeight - 8, y));
    element.style.transform = `translate(${cx}px, ${cy}px)`;
  }
}
