import { describe, expect, it } from 'vitest';
import { FIRST_RETRY_MS, MAX_RETRY_MS, QualityGovernor, TRIAL_MS } from '../src/render/governor';

const LOWEST = 3;
const SMOOTH_MS = 1000 / 60;
const JANKY_MS = 1000 / 30;
const ONE_STEP_MS = 3000;

function run(governor: QualityGovernor, frameMs: number, forMs: number) {
  for (let elapsed = 0; elapsed < forMs; elapsed += frameMs) governor.observe(frameMs);
  return governor.level;
}

function loweredOnce() {
  const governor = new QualityGovernor(LOWEST);
  run(governor, JANKY_MS, ONE_STEP_MS + 500);
  return governor;
}

describe('QualityGovernor', () => {
  it('keeps the highest quality while frames are smooth', () => {
    expect(run(new QualityGovernor(LOWEST), SMOOTH_MS, 60_000)).toBe(0);
  });

  it('lowers quality one step when frames are slow', () => {
    expect(loweredOnce().level).toBe(1);
  });

  it('keeps lowering while frames stay slow, down to the lowest level', () => {
    expect(run(new QualityGovernor(LOWEST), JANKY_MS, 60_000)).toBe(LOWEST);
  });

  it('ignores a single hitch such as a shader compile', () => {
    const governor = new QualityGovernor(LOWEST);
    run(governor, SMOOTH_MS, 3000);
    governor.observe(200);
    expect(run(governor, SMOOTH_MS, 3000)).toBe(0);
  });

  it('ignores the stall of a hidden tab', () => {
    const governor = new QualityGovernor(LOWEST);
    run(governor, SMOOTH_MS, 3000);
    governor.observe(5000);
    expect(run(governor, SMOOTH_MS, 3000)).toBe(0);
  });

  it('lowers quality even when every frame takes far too long', () => {
    expect(run(new QualityGovernor(LOWEST), 500, 10_000)).toBeGreaterThan(0);
  });

  it('waits before raising quality again', () => {
    const governor = loweredOnce();
    expect(run(governor, SMOOTH_MS, FIRST_RETRY_MS - 3000)).toBe(1);
    expect(run(governor, SMOOTH_MS, 6000)).toBe(0);
  });

  it('raises quality one step at a time', () => {
    const governor = new QualityGovernor(LOWEST);
    run(governor, JANKY_MS, 60_000);
    expect(run(governor, SMOOTH_MS, FIRST_RETRY_MS + 3000)).toBe(LOWEST - 1);
  });

  it('waits twice as long after a failed trial', () => {
    const governor = loweredOnce();
    run(governor, SMOOTH_MS, FIRST_RETRY_MS + 2000);
    run(governor, JANKY_MS, 4000);
    expect(governor.level).toBe(1);
    expect(governor.retryMs).toBe(FIRST_RETRY_MS * 2);
  });

  it('caps the wait between trials', () => {
    const governor = loweredOnce();
    for (let i = 0; i < 20; i++) {
      run(governor, SMOOTH_MS, governor.retryMs + 4000);
      run(governor, JANKY_MS, 4000);
    }
    expect(governor.retryMs).toBe(MAX_RETRY_MS);
  });

  it('forgets past failures once a trial survives', () => {
    const governor = loweredOnce();
    run(governor, SMOOTH_MS, FIRST_RETRY_MS + 2000);
    run(governor, JANKY_MS, 4000);
    run(governor, SMOOTH_MS, governor.retryMs + 4000);
    expect(run(governor, SMOOTH_MS, TRIAL_MS + 2000)).toBe(0);
    expect(governor.retryMs).toBe(FIRST_RETRY_MS);
  });

  it('holds a pinned level regardless of frame times', () => {
    const governor = new QualityGovernor(LOWEST);
    governor.pin(2);
    expect(run(governor, JANKY_MS, 30_000)).toBe(2);
    expect(run(governor, SMOOTH_MS, 60_000)).toBe(2);
  });

  it('resumes adapting from the pinned level once unpinned', () => {
    const governor = new QualityGovernor(LOWEST);
    governor.pin(2);
    governor.pin(null);
    expect(run(governor, SMOOTH_MS, FIRST_RETRY_MS + 3000)).toBe(1);
  });
});
