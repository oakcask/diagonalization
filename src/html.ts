import { requireValue } from './required';
// HUD の HTML 片と数の書式
export const esc = (s: string) =>
  s.replace(/[&<>]/g, (c) => requireValue({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
// HTML のツールチップを付ける属性。中身は表示する HTML そのもの（UI.tooltip が読む）
export const tipAttr = (html: string) =>
  `data-tip="${html.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
export const tipText = (text: string) => tipAttr(esc(text));
// 資源の印：反物質 ◈・物質 ◉・カウント ▣
export const ICON = {
  a: '<i class="res a">◈</i>',
  m: '<i class="res m">◉</i>',
  r: '<i class="res r">▣</i>',
};
export const withIcon = (k: keyof typeof ICON, v: string) => `${ICON[k]} ${v}`;
export const antimatter = (x: number) => withIcon('a', `${x.toFixed(1)} /秒`);

export function row(k: string, v: string) {
  return `<div class="tr"><span>${k}</span><b>${v}</b></div>`;
}

export function fmtPct(r: number): string {
  const p = r * 100;
  return p < 1 ? `${p.toFixed(2)}%` : p < 10 ? `${p.toFixed(1)}%` : `${Math.floor(p)}%`;
}

// 100万までは桁を略さない
export const short = (x: number) =>
  x >= 1e6 ? x.toExponential(2).replace('e+', 'e') : String(Number(x.toFixed(2)));

// 値段は切り上げる（計算の端数では繰り上げない）
export const fmtCost = (x: number) => short(Math.ceil(x - 1e-6));

export function sig(x: number): string {
  if (Math.abs(x) >= 1e4 || (Math.abs(x) < 0.01 && x !== 0))
    return x.toExponential(2).replace('e+', 'e');
  return x.toFixed(2).replace(/\.?0+$/, '');
}
