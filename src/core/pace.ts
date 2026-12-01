// 物質の増え方の測定と、そのまま待った場合の見積もり
import { type Big, cmp, isPlain, mulNum, num, pow10 } from './big';
import { OMEGA, phi } from './law';
import { type Derived, type GameState, iterRate, plainPhi, readLimit, xfactor } from './sim';
import { stat } from './tech';

export interface Sample {
  t: number;
  v: Big;
}

// 座標 φ_j での増え方
export interface Pace {
  j: number;
  d: number; // 測った間の平均の速さ（毎秒）
  a: number; // 一定の速さの成分（毎秒）
  // 減速する成分 k·ln(τ)。τ は特異点の湧き出しと同じ時計の秒数で、毎秒 1 進む（φ_1 なら τ^k に比例する増え方）
  log?: { k: number; tau: number };
}

const WINDOW = 6; // 測る長さ（秒）
const MIN_SPAN = 2;

// 流量を決める回路の形。時間で進む値（回転数や特異点の累計）は含まない
function circuitKey(s: GameState, d: Derived): string {
  return JSON.stringify([
    s.gen,
    s.bottles.length,
    xfactor(s),
    readLimit(s),
    stat(s, 'readCap'),
    iterRate(s),
    d.graph.nodes.map((n, i) => [d.nodeIds[i], n.active, n.ratio, n.bottleId, n.rotWired]),
    d.graph.edges,
  ]);
}

// 物質の標本。回路が変わって跳ねた分は時間での伸びではないので、変わるたびに測り直す
export class PaceMeter {
  samples: Sample[] = [];
  private seen = new Map<string, number>();
  private era = '';

  record(s: GameState, d: Derived) {
    const sm = this.samples;
    const era = `${s.gen}:${s.bottles.length}`;
    const last = sm[sm.length - 1];
    if (era !== this.era || (last && s.time < last.t)) {
      this.era = era;
      this.seen.clear();
      sm.length = 0;
    }
    // 反物質不足で停止と再開をくり返す間も測れるよう、少し前と同じ回路に戻っただけなら続ける
    const key = circuitKey(s, d);
    if (!this.seen.has(key)) sm.length = 0;
    this.seen.set(key, s.time);
    for (const [k, t] of this.seen) if (s.time - t > WINDOW) this.seen.delete(k);
    const end = sm[sm.length - 1];
    if (!end || s.time - end.t >= 0.5) sm.push({ t: s.time, v: d.matter });
    // 増減の向きが変わったら、変わる前の分は捨てる
    const [x, y, z] = sm.slice(-3);
    if (z && cmp(z.v, y.v) * cmp(y.v, x.v) < 0) sm.splice(0, sm.length - 2);
    while (sm.length > 3 && s.time - sm[0].t > WINDOW) sm.shift();
  }

  // 測るのに足りる長さの標本の、最初・中ほど・最後
  span(): [Sample, Sample, Sample] | null {
    const sm = this.samples;
    const a = sm[0];
    const b = sm[Math.floor(sm.length / 2)];
    const c = sm[sm.length - 1];
    if (!a || c.t - a.t < MIN_SPAN || b === a || b === c) return null;
    return [a, b, c];
  }
}

// 1/τ の、最後の h 秒での平均
const meanInv = (tau: number, h: number) => Math.log(tau / (tau - h)) / h;

// 区間の速さ r1、r2 を a + k/τ に当てはめる。clock は c の時点での τ。
// turning でなければ、伸びるのは特異点の分だけなので a = 0 と分かっている
function slowing(
  j: number,
  [a, b, c]: [Sample, Sample, Sample],
  r1: number,
  r2: number,
  noise: number,
  clock: number,
  turning: boolean,
): Pick<Pace, 'a' | 'log'> | null {
  const h = c.t - b.t;
  // φ_3 から上は区間ごとの補間なので、滑らかな減速として測れない
  if (j > 2 || clock <= c.t - a.t) return null;
  const l2 = meanInv(clock, h);
  if (!turning) return r2 > 0 ? { a: 0, log: { k: r2 / l2, tau: clock } } : null;
  if (r2 >= r1) return null;
  const l1 = Math.log((clock - h) / (clock - (c.t - a.t))) / (b.t - a.t);
  // 減速が丸め誤差に埋もれるなら、一定の速さとみなす
  const blur = (8 * noise * l2) / (h * (l1 - l2));
  if (blur > 0.003 * r2) return null;
  const k = (r1 - r2) / (l1 - l2);
  const rest = r2 - k * l2;
  const part = rest / r2;
  if (part >= 0.01) return { a: rest, log: { k, tau: clock } };
  // 時計よりずっと急な減速は、回路の頭打ちなどの折れ目。新しいほうの速さを採る
  if (part < -1) return { a: r2 };
  const tau = clock / (1 - part);
  return { a: 0, log: { k: r2 / meanInv(tau, h), tau } };
}

// グーゴルから先の増え方。測れる座標がなければ null
// clock は最後の標本の時点での、特異点の時計の秒数。turning は、時間で回るリアクターが流量を伸ばしているか
export function measurePace(
  span: [Sample, Sample, Sample],
  clock: number,
  turning: boolean,
): Pace | null {
  const [a, b, c] = span;
  for (let j = 1; j <= OMEGA; j++) {
    // 値が届いていない高い座標では、どんな増え方も潰れて一定に見える
    if (c.v.n === 0 && j > c.v.k + 2 && (j < OMEGA || c.v.k < 4)) continue;
    const ya = plainPhi(j, a.v);
    const yb = plainPhi(j, b.v);
    const yc = plainPhi(j, c.v);
    if (ya === null || yb === null || yc === null) continue;
    const noise = 4 * Number.EPSILON * Math.max(1, Math.abs(yc));
    if (yc - ya <= 8 * noise) continue;
    const r1 = (yb - ya) / (b.t - a.t);
    const r2 = (yc - yb) / (c.t - b.t);
    // 加速しているなら、もっと上の座標で一定の速さになっている
    if (j < OMEGA && r2 > r1 * 1.05 + noise / (c.t - b.t)) continue;
    const d = (yc - ya) / (c.t - a.t);
    return { j, d, ...(slowing(j, span, r1, r2, noise, clock, turning) ?? { a: d }) };
  }
  return null;
}

// このままの増え方で cur から target に届くまでの秒数
export function waitFor(p: Pace, cur: Big, target: Big): Big | null {
  const yt = phi(p.j, target);
  const yc = phi(p.j, cur);
  const { a, log } = p;
  if (a <= 0 && !log) return null;
  if (!isPlain(yt) || !isPlain(yc)) {
    if (a > 0) return mulNum(yt, 1 / a);
    return log ? pow10(mulNum(yt, Math.LOG10E / log.k)) : null;
  }
  const gap = Math.max(0, yt.h - yc.h);
  if (!log) return num(gap / a);
  if (a <= 0) {
    const x = gap / log.k;
    return x < 600
      ? num(log.tau * Math.expm1(x))
      : pow10(num(Math.log10(log.tau) + x * Math.LOG10E));
  }
  // a·w + k·ln(1 + w/τ) = gap
  let lo = 0;
  let hi = gap / a;
  for (let i = 0; i < 100; i++) {
    const w = (lo + hi) / 2;
    if (a * w + log.k * Math.log1p(w / log.tau) < gap) lo = w;
    else hi = w;
  }
  return num(hi);
}
