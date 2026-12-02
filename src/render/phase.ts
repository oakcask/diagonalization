// 下の世界の進み具合（pf）。連続値で、16 で宇宙が1つ育ちきり、次の層へ移る。
import type { Big } from '../core/big';
import { mindex } from '../core/sim';

const STAGES = 16; // 1つの層の段階の数（STAGE_NAMES の数）
const SPAN = 8; // 1つの層が育ちきるまでの、物質の名前つきの桁（mindex）の幅

// 表示の追いつき方。近づくと減速する
const RISE = 0.5; // 育つ速さの上限（段階 / 秒）：1段階に2秒ほどかけて見せる
const GAIN = 1.2;

export function worldPhase(v: Big): number {
  return Math.max(0, ((mindex(v) + 1) * STAGES) / SPAN);
}

export function stageAt(pf: number): { layer: number; stage: number; s: number; local: number } {
  const s = Math.floor(pf);
  const layer = Math.floor(pf / STAGES);
  return { layer, stage: s % STAGES, s, local: pf - layer * STAGES };
}

// 表示している進み具合を、目標に向かって dt 秒ぶん近づける。途中の段階は飛ばさない
export function chasePhase(shown: number, target: number, dt: number): number {
  const diff = target - shown;
  if (Math.abs(diff) < 1e-3) return target;
  const move = diff * Math.min(1, GAIN * dt);
  return shown + Math.min(RISE * dt, move);
}

// 今の層の始まり
export function layerStart(pf: number): number {
  return Math.floor(pf / STAGES) * STAGES;
}
