import { describe, expect, it } from 'vitest';
import { mulNum, num, ZERO } from '../src/core/big';
import { GENS, namedById } from '../src/core/defs';
import { genEfficiency, genRatedInput, genUtilization } from '../src/core/sim';
import { generatorRates } from '../src/stats';

describe('対消滅炉の稼働率と効率', () => {
  it('genRatedInput でちょうど定格に達する', () => {
    for (let g = 1; g <= GENS.length; g++) {
      expect(genUtilization(g, genRatedInput(g))).toBeCloseTo(1, 4);
      expect(genEfficiency(g, genRatedInput(g))).toBe(1);
    }
  });
  it('定格を超えて流し込むほど効率が下がる', () => {
    const rated = genRatedInput(1);
    expect(genUtilization(1, mulNum(rated, 0.5))).toBeLessThan(1);
    expect(genEfficiency(1, mulNum(rated, 0.5))).toBe(1);
    expect(genEfficiency(1, mulNum(rated, 4))).toBeCloseTo(0.25);
    expect(genEfficiency(2, mulNum(genRatedInput(2), 4))).toBeCloseTo(0.25);
    for (let g = 1; g <= GENS.length; g++) {
      const e = genEfficiency(g, namedById('graham').value);
      expect(e).toBe(0);
    }
  });
  it('表示', () => {
    const rated = genRatedInput(1);
    expect(generatorRates(1, ZERO)).toEqual([
      ['稼働率', '0.00%'],
      ['効率', '―'],
    ]);
    expect(generatorRates(1, num(100))[1]).toEqual(['効率', '100%']);
    expect(generatorRates(1, mulNum(rated, 8))).toEqual([
      ['稼働率', '100%'],
      ['効率', '12%'],
    ]);
    expect(generatorRates(1, num(1e9))[1]).toEqual(['効率', '0.01% 未満']);
  });
});
