import { describe, expect, it } from 'vitest';
import { type Big, hyper, mulNum, norm, num, pow10 } from '../src/core/big';
import { proseText } from '../src/core/expr';
import { fmtWait, type Wait } from '../src/core/wait';

const shown = (w: Wait) => ({
  text: proseText(w.text),
  ...(w.years ? { years: proseText(w.years) } : {}),
});
const years = (y: Big) => shown(fmtWait(mulNum(y, 365.25 * 86400)));
const e = (x: number) => pow10(num(x));

describe('fmtWait', () => {
  it('rolls over to the next unit below a year', () => {
    const t = (s: number) => shown(fmtWait(num(s))).text;
    expect(t(0)).toBe('約 1 秒');
    expect(t(59)).toBe('約 59 秒');
    expect(t(59.5)).toBe('約 1 分');
    expect(t(3569)).toBe('約 59 分');
    expect(t(3599)).toBe('約 1 時間');
    expect(t(5400)).toBe('約 1.5 時間');
    expect(t(86399)).toBe('約 1 日');
    expect(t(364 * 86400)).toBe('約 364 日');
    expect(t(364.9 * 86400)).toBe('約 1.00 年');
  });

  it('uses the largest unit not exceeding the wait', () => {
    expect(years(num(5000.5))).toEqual({ text: '約 5,000 年' });
    expect(years(num(5731)).text).toBe('¹⁴Cの半減期 ×1.00');
    expect(years(num(30000)).text).toBe('²³⁹Puの半減期 ×1.24');
    expect(years(num(4.5e8)).text).toBe('銀河年 ×2.00');
    expect(years(num(8.936e9))).toEqual({
      text: '²³⁸Uの半減期 ×2.00',
      years: '約 8,936,000,000 年',
    });
    expect(years(num(2e10)).text).toBe('太陽寿命 ×2.00');
    expect(years(e(13.5)).text).toBe('赤色矮星寿命 ×3.16');
    expect(years(norm(0, 1, Math.log10(4.02e20))).text).toBe('²⁰⁹Biの半減期 ×20.0');
    expect(years(norm(0, 1, Math.log10(4.4e24))).text).toBe('¹²⁸Teの半減期 ×2.00');
    expect(years(norm(0, 1, Math.log10(4.8e34))).text).toBe('陽子寿命 ×2.00');
    expect(years(e(99.9)).text).toMatch(/^陽子寿命 ×/);
    expect(years(e(102.5)).text).toBe('宇宙寿命 ×316');
    expect(years(e(1500)).text).toBe('宇宙寿命 ×1.00e1400');
  });

  it('drops the multiplier from the recurrence time on', () => {
    expect(years(pow10(e(119))).text).toBe('宇宙寿命 ×10^10^119');
    expect(years(pow10(e(121))).text).toBe('ポアンカレ回帰時間より長い');
    expect(years(pow10(e(121))).years).toBe('約 10^10^121 年');
    expect(years(hyper(2, num(5))).text).toBe('ポアンカレ回帰時間より長い');
    expect(years(hyper(2, num(9)))).toEqual({
      text: 'ポアンカレ回帰時間より長い',
      years: '約 10↑↑9.00 年',
    });
    expect(years(hyper(3, num(9)))).toEqual({
      text: 'ポアンカレ回帰時間より長い',
      years: '約 10↑↑↑9.00 年',
    });
    expect(years({ n: 5, k: 4, h: 3 }).text).toBe('ポアンカレ回帰時間より長い');
  });
});
