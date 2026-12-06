import { HEX_DIRS, type Hex, type HexDir, hexDist, hexKey, hexLine, hexToXY, xyToHex } from './hex';

export type Point = readonly [number, number]; // hexToXY と同じ平面座標

export interface Stroke {
  at: Hex; // 最後に通ったマス
  dir: HexDir | null; // そこへ入った向き
  point: Point; // 最後のポインタの位置
}

const TURN_CAPTURE_RADIUS = Math.sqrt(3) / 4;
const STRAIGHT_MAX_LATERAL_DRIFT = 0.6;
const STRAIGHT_ADVANCE_DISTANCE = 0.6;
const MAX_SAMPLE_DISTANCE = 0.1;

export function moveStroke(stroke: Stroke, to: Point): Hex[] {
  const [x0, y0] = stroke.point;
  const n = Math.max(1, Math.ceil(Math.hypot(to[0] - x0, to[1] - y0) / MAX_SAMPLE_DISTANCE));
  const out: Hex[] = [];
  for (let i = 1; i <= n; i++) {
    const p: Point = [x0 + ((to[0] - x0) * i) / n, y0 + ((to[1] - y0) * i) / n];
    const target = nextCell(stroke, p);
    if (!target) continue;
    const cells = hexLine(stroke.at, target).slice(1);
    for (const h of cells) {
      stroke.dir = dirBetween(stroke.at, h);
      stroke.at = h;
    }
    out.push(...cells);
  }
  stroke.point = to;
  return out;
}

function nextCell({ at, dir }: Stroke, p: Point): Hex | null {
  const [cx, cy] = hexToXY(at);
  if (dir !== null) {
    const [ux, uy] = hexToXY(HEX_DIRS[dir]);
    const along = (p[0] - cx) * ux + (p[1] - cy) * uy;
    const off = Math.abs((p[1] - cy) * ux - (p[0] - cx) * uy);
    if (along > 0 && off < STRAIGHT_MAX_LATERAL_DRIFT) {
      // ほかの向きのほうが近い（30° を超える）うちは、曲がるつもりかもしれないので待つ
      if (along < STRAIGHT_ADVANCE_DISTANCE || off * Math.sqrt(3) > along) return null;
      const n = Math.floor(along + 1 - STRAIGHT_ADVANCE_DISTANCE);
      return { q: at.q + HEX_DIRS[dir].q * n, r: at.r + HEX_DIRS[dir].r * n };
    }
  }
  const h = xyToHex(p[0], p[1]);
  const [hx, hy] = hexToXY(h);
  if (hexDist(at, h) === 0 || Math.hypot(p[0] - hx, p[1] - hy) > TURN_CAPTURE_RADIUS) return null;
  return h;
}

function dirBetween(a: Hex, b: Hex): HexDir {
  return HEX_DIRS.findIndex((h) => hexKey(h) === hexKey({ q: b.q - a.q, r: b.r - a.r })) as HexDir;
}
