import { describe, expect, it } from 'vitest';
import { mulNum, num, toNumber, ZERO } from '../src/core/big';
import { GENS, namedById } from '../src/core/defs';
import {
  gateOutputAt,
  genEfficiency,
  genInputAt,
  genRatedInput,
  genUtilization,
  utilization,
} from '../src/core/sim';
import { gapText, generatorRates } from '../src/stats';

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
  it('genInputAt と gateOutputAt は稼働率の逆', () => {
    for (let g = 1; g <= GENS.length; g++)
      for (const u of [0.25, 0.5, 0.75, 1]) {
        // 第7世代には対応する値のない区間があり、その上の端になる。要求値なので下回ってはいけない
        const got = genUtilization(g, genInputAt(g, u));
        expect(got, `${g}:${u}`).toBeGreaterThan(u - 1e-3);
        expect(got, `${g}:${u}`).toBeLessThan(u + (g === 7 ? 0.02 : 1e-3));
        expect(utilization(g, gateOutputAt(g, u)), `gate ${g}:${u}`).toBeCloseTo(u, 3);
      }
    expect(genUtilization(1, genInputAt(1, 0))).toBe(0);
    expect(toNumber(genInputAt(1, 0.5))).toBeCloseTo(75, 0);
  });
  it('足りない量', () => {
    expect(gapText(num(100), num(800))).toBe('×8.00');
    expect(gapText(namedById('googol').value, namedById('centillion').value)).toMatch(/^\^3\.03/);
    // どの大きさの組でも、上の段で比べて表せる
    const vs = [num(0.5), ...GENS.map((g) => namedById(g.target).value)];
    for (let i = 0; i + 1 < vs.length; i++)
      expect(gapText(vs[i], vs[i + 1])).not.toMatch(/NaN|Infinity|undefined|-/);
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
