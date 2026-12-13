import { isValidElement, type ReactNode } from 'react';
import type { Formula } from './core/expr';
import { MathFormula } from './math';

export function textOf(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isValidElement<{ formula: Formula }>(node) && node.type === MathFormula)
    return node.props.formula.text;
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return String(node);
}

const tipContents = new WeakMap<HTMLElement, ReactNode>();

export function tipAttr(content: ReactNode) {
  return {
    'data-tip': textOf(content),
    ref: (element: HTMLElement | null) => {
      if (element) tipContents.set(element, content);
    },
  };
}
export const tipText = tipAttr;
export const tipContent = (element: HTMLElement): ReactNode =>
  tipContents.get(element) ?? element.dataset.tip ?? '';

export const ICON = {
  a: <i className="res a">◈</i>,
  m: <i className="res m">◉</i>,
  r: <i className="res r">▣</i>,
};
export const withIcon = (k: keyof typeof ICON, v: ReactNode) => (
  <>
    {ICON[k]} {v}
  </>
);
export const antimatter = (x: number) => withIcon('a', `${x.toFixed(1)} /秒`);

export function row(k: ReactNode, v: ReactNode) {
  return (
    <div className="tr">
      <span>{k}</span>
      <b>{v}</b>
    </div>
  );
}

export function fmtPct(r: number): string {
  const p = r * 100;
  return p < 1 ? `${p.toFixed(2)}%` : p < 10 ? `${p.toFixed(1)}%` : `${Math.floor(p)}%`;
}

export const short = (x: number) =>
  x >= 1e6 ? x.toExponential(2).replace('e+', 'e') : String(Number(x.toFixed(2)));

export const fmtCost = (x: number) => short(Math.ceil(x - 1e-6));

export function sig(x: number): string {
  if (Math.abs(x) >= 1e4 || (Math.abs(x) < 0.01 && x !== 0))
    return x.toExponential(2).replace('e+', 'e');
  return x.toFixed(2).replace(/\.?0+$/, '');
}
