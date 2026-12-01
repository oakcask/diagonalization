// パイプのドラッグ。ポインタの通った跡を、手ぶれで曲がらないようにマスの列へ直す。
// 真下のマスをそのまま拾うと、左右の列では少しの上下のぶれで隣の列の角を踏み、ジグザグになる
import { HEX_DIRS, type Hex, type HexDir, hexDist, hexKey, hexLine, hexToXY, xyToHex } from './hex';

export type Point = readonly [number, number]; // hexToXY と同じ平面座標

export interface Stroke {
  at: Hex; // 最後に通ったマス
  dir: HexDir | null; // そこへ入った向き
  point: Point; // 最後のポインタの位置
}

// 曲がって入るには、マスの中心からこの距離まで近づく（隣の列と接する大きさ。角は拾わない）
const CAPTURE = Math.sqrt(3) / 4;
// まっすぐ進んでいる間は、列の中心線からこの距離までのずれを無視する（列の間隔は 0.866）
const KEEP = 0.6;
// まっすぐ次のマスへ入るのに要る、マスの中心からの距離（境目は 0.5）
const ADVANCE = 0.6;
// これより粗い動きは、間を補う
const SAMPLE = 0.1;

// ポインタを to まで動かし、新しく通ったマスを順に返す
export function moveStroke(st: Stroke, to: Point): Hex[] {
  const [x0, y0] = st.point;
  const n = Math.max(1, Math.ceil(Math.hypot(to[0] - x0, to[1] - y0) / SAMPLE));
  const out: Hex[] = [];
  for (let i = 1; i <= n; i++) {
    const p: Point = [x0 + ((to[0] - x0) * i) / n, y0 + ((to[1] - y0) * i) / n];
    const target = nextCell(st, p);
    if (!target) continue;
    const cells = hexLine(st.at, target).slice(1);
    for (const h of cells) {
      st.dir = dirBetween(st.at, h);
      st.at = h;
    }
    out.push(...cells);
  }
  st.point = to;
  return out;
}

function nextCell({ at, dir }: Stroke, p: Point): Hex | null {
  const [cx, cy] = hexToXY(at);
  if (dir !== null) {
    const [ux, uy] = hexToXY(HEX_DIRS[dir]);
    const along = (p[0] - cx) * ux + (p[1] - cy) * uy;
    const off = Math.abs((p[1] - cy) * ux - (p[0] - cx) * uy);
    if (along > 0 && off < KEEP) {
      // ほかの向きのほうが近い（30° を超える）うちは、曲がるつもりかもしれないので待つ
      if (along < ADVANCE || off * Math.sqrt(3) > along) return null;
      const n = Math.floor(along + 1 - ADVANCE);
      return { q: at.q + HEX_DIRS[dir].q * n, r: at.r + HEX_DIRS[dir].r * n };
    }
  }
  const h = xyToHex(p[0], p[1]);
  const [hx, hy] = hexToXY(h);
  if (hexDist(at, h) === 0 || Math.hypot(p[0] - hx, p[1] - hy) > CAPTURE) return null;
  return h;
}

function dirBetween(a: Hex, b: Hex): HexDir {
  return HEX_DIRS.findIndex((h) => hexKey(h) === hexKey({ q: b.q - a.q, r: b.r - a.r })) as HexDir;
}
