import { describe, expect, it } from 'vitest';
import { fmtCost, short } from '../src/html';

describe('short', () => {
  it('百万未満は桁を省略せず、百万から指数表記にする', () => {
    expect(short(999_999)).toBe('999999');
    expect(short(1_000_000)).toBe('1.00e6');
  });
});

describe('fmtCost', () => {
  it('値段の端数を切り上げる', () => {
    expect(fmtCost(12.01)).toBe('13');
    expect(fmtCost(12)).toBe('12');
    expect(fmtCost(0)).toBe('0');
  });

  it('整数付近の浮動小数点誤差で値段を繰り上げない', () => {
    expect(fmtCost(0.1 + 0.2 + 0.7)).toBe('1');
    expect(fmtCost(12 + 1e-7)).toBe('12');
    expect(fmtCost(12 + 1e-5)).toBe('13');
  });
});
