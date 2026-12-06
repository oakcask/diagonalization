import { describe, expect, it } from 'vitest';
import {
  HEX_DIRS,
  hexDisc,
  hexDist,
  hexKey,
  hexLine,
  hexToXY,
  mirrorHex,
  neighbor,
  rotateHex,
  turn,
  xyToHex,
} from '../src/core/hex';

const ORIGIN = { q: 0, r: 0 };

describe('hex', () => {
  it('uses pointy-top axial coordinates with east on +x and south on +y', () => {
    expect(hexToXY({ q: 1, r: 0 })).toEqual([1, 0]);
    expect(hexToXY({ q: 0, r: 1 })).toEqual([0.5, Math.sqrt(3) / 2]);
  });

  it('chooses the same side of exact cell boundaries in either traversal direction', () => {
    for (const end of hexDisc(5)) {
      const forward = hexLine(ORIGIN, end);
      const backward = hexLine(end, ORIGIN).reverse();
      expect(forward).toEqual(backward);
    }
  });

  it('東西の軸で裏返すと方向dが-dになり、2回で元に戻る', () => {
    for (let d = 0; d < 6; d++) expect(mirrorHex(HEX_DIRS[d])).toEqual(HEX_DIRS[turn(-d, 0)]);
    for (const h of hexDisc(4)) expect(mirrorHex(mirrorHex(h))).toEqual(h);
  });

  it('直線は両端を含み、隣り合うマスを最短距離でたどる', () => {
    const start = { q: 2, r: -1 };
    for (const end of hexDisc(4)) {
      const line = hexLine(start, end);
      expect(line[0]).toEqual(start);
      expect(line.at(-1)).toEqual(end);
      expect(line).toHaveLength(hexDist(start, end) + 1);
      for (let i = 1; i < line.length; i++) expect(hexDist(line[i - 1], line[i])).toBe(1);
    }
    expect(hexLine(start, start)).toEqual([start]);
  });

  it('turns directions and cells the same way', () => {
    for (let d = 0; d < 6; d++)
      for (let n = -6; n <= 6; n++) expect(rotateHex(HEX_DIRS[d], n)).toEqual(HEX_DIRS[turn(d, n)]);
    for (const h of hexDisc(4)) {
      expect(rotateHex(h, 6)).toEqual(h);
      expect(hexDist(rotateHex(h, 1), ORIGIN)).toBe(hexDist(h, ORIGIN));
    }
  });

  it('puts neighbors one unit away, clockwise from east', () => {
    HEX_DIRS.forEach((h, d) => {
      const [x, y] = hexToXY(h);
      expect(x).toBeCloseTo(Math.cos((d * Math.PI) / 3));
      expect(y).toBeCloseTo(Math.sin((d * Math.PI) / 3));
      expect(neighbor(neighbor({ q: 2, r: -1 }, d), d + 3)).toEqual({ q: 2, r: -1 });
    });
  });

  it('finds the cell under a point', () => {
    for (const h of hexDisc(5)) {
      const [x, y] = hexToXY(h);
      for (let a = 0; a < 12; a++) {
        const p = xyToHex(x + 0.49 * Math.cos(a / 2), y + 0.49 * Math.sin(a / 2));
        expect(hexKey(p)).toBe(hexKey(h));
      }
    }
  });

  it('counts cells in a disc', () => {
    for (let n = 0; n < 6; n++) expect(hexDisc(n)).toHaveLength(3 * n * n + 3 * n + 1);
  });
});
