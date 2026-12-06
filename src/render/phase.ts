import type { Big } from '../core/big';
import { mindex } from '../core/sim';

const STAGES_PER_LAYER = 16;
const MILESTONES_PER_LAYER = 8;

const MAX_GROWTH_STAGES_PER_SECOND = 0.5;
const CHASE_GAIN_PER_SECOND = 1.2;

export function worldPhase(v: Big): number {
  return Math.max(0, ((mindex(v) + 1) * STAGES_PER_LAYER) / MILESTONES_PER_LAYER);
}

export function stageAt(phase: number): { layer: number; stage: number; s: number; local: number } {
  const s = Math.floor(phase);
  const layer = Math.floor(phase / STAGES_PER_LAYER);
  return { layer, stage: s % STAGES_PER_LAYER, s, local: phase - layer * STAGES_PER_LAYER };
}

export function chasePhase(shown: number, target: number, dt: number): number {
  const diff = target - shown;
  if (Math.abs(diff) < 1e-3) return target;
  const move = diff * Math.min(1, CHASE_GAIN_PER_SECOND * dt);
  return shown + Math.min(MAX_GROWTH_STAGES_PER_SECOND * dt, move);
}

export function layerStart(phase: number): number {
  return Math.floor(phase / STAGES_PER_LAYER) * STAGES_PER_LAYER;
}
