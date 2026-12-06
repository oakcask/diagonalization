import { describe, expect, it } from 'vitest';
import { HEX_DIRS, type Hex, hexAdd, hexKey, hexToXY } from '../src/core/hex';
import { moveStroke, type Point, type Stroke } from '../src/core/stroke';

const ORIGIN = { q: 0, r: 0 };

function drag(points: Point[], step = 0.05): string[] {
  const st: Stroke = { at: ORIGIN, dir: null, point: points[0] };
  const out: Hex[] = [];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 1; k <= n; k++)
      out.push(...moveStroke(st, [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]));
  }
  return out.map(hexKey);
}

const row = (d: number, n: number) =>
  Array.from({ length: n }, (_, i) =>
    hexKey({ q: HEX_DIRS[d].q * (i + 1) || 0, r: HEX_DIRS[d].r * (i + 1) || 0 }),
  );

const pointAlongDirection = (d: number, along: number, off: number): Point => {
  const [x, y] = hexToXY(HEX_DIRS[d]);
  return [x * along - y * off, y * along + x * off];
};

describe('stroke', () => {
  it('stays straight when the press is off-center', () => {
    for (let d = 0; d < 6; d++)
      for (let off = -0.4; off <= 0.4; off += 0.05)
        for (const step of [0.03, 0.4, 20])
          expect(
            drag([pointAlongDirection(d, 0, off), pointAlongDirection(d, 8, off)], step),
          ).toEqual(row(d, 8));
  });

  it('ignores wobble and drift once moving straight', () => {
    for (let d = 0; d < 6; d++)
      for (const a of [0.2, 0.4, 0.55]) {
        const pts: Point[] = [pointAlongDirection(d, 0, 0), pointAlongDirection(d, 1, 0)];
        for (let i = 2; i < 10; i++) pts.push(pointAlongDirection(d, i, i % 2 ? a : -a));
        pts.push(pointAlongDirection(d, 10, 0));
        expect(drag(pts)).toEqual(row(d, 10));
        expect(drag([pointAlongDirection(d, 0, 0), pointAlongDirection(d, 10, a)])).toEqual(
          row(d, 10),
        );
      }
  });

  it('follows deliberate turns from center to center', () => {
    for (let d = 0; d < 6; d++)
      for (let t = 0; t < 6; t++)
        for (const lead of [1, 2]) {
          const cells: Hex[] = [ORIGIN];
          for (const e of [...Array(lead).fill(d), (d + t) % 6, (d + t) % 6, d])
            cells.push(hexAdd(cells[cells.length - 1], HEX_DIRS[e]));
          expect(drag(cells.map(hexToXY))).toEqual(cells.slice(1).map(hexKey));
        }
  });

  it('does not leave the cell on a click with a small shake', () => {
    expect(drag([pointAlongDirection(0, 0.4, 0), pointAlongDirection(0, 0.55, 0.05)])).toEqual([]);
  });

  it('visits adjacent cells at any angle', () => {
    for (let i = 0; i < 360; i++) {
      const a = (i * Math.PI) / 180;
      const keys = drag(
        [
          [0, 0],
          [12 * Math.cos(a), 12 * Math.sin(a)],
        ],
        i % 2 ? 0.05 : 3,
      );
      let prev: Hex = ORIGIN;
      for (const k of keys) {
        const [q, r] = k.split(',').map(Number);
        expect(HEX_DIRS.some((h) => hexKey(hexAdd(prev, h)) === k)).toBe(true);
        prev = { q, r };
      }
      const [x, y] = hexToXY(prev);
      expect(Math.hypot(x - 12 * Math.cos(a), y - 12 * Math.sin(a))).toBeLessThan(1.1);
    }
  });
});
