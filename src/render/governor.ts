export const SLOW_FRAME_MS = 1000 / 45;
export const FAST_FRAME_MS = 1000 / 55;
export const WINDOW_MS = 2000;
export const SETTLE_MS = 1000;
export const MIN_WINDOW_FRAMES = 10;
export const FIRST_RETRY_MS = 10_000;
export const MAX_RETRY_MS = 300_000;
export const TRIAL_MS = 6000;

export class QualityGovernor {
  level = 0;
  retryMs = FIRST_RETRY_MS;
  pinned: number | null = null;
  private settleMs = SETTLE_MS;
  private windowMs = 0;
  private windowFrames: number[] = [];
  private loweredMs = 0;
  private trialMs: number | null = null;

  constructor(readonly lowest: number) {}

  pin(level: number | null) {
    this.pinned = level == null ? null : Math.max(0, Math.min(this.lowest, level));
    if (this.pinned != null) this.level = this.pinned;
    this.trialMs = null;
    this.retryMs = FIRST_RETRY_MS;
    this.switchTo(this.level);
  }

  observe(frameMs: number): number {
    if (this.pinned != null) return this.level;
    if (this.settleMs > 0) {
      this.settleMs -= frameMs;
      return this.level;
    }
    if (this.level > 0) this.loweredMs += frameMs;
    if (this.trialMs != null) this.trialMs += frameMs;
    this.windowMs += frameMs;
    this.windowFrames.push(frameMs);
    if (this.windowMs < WINDOW_MS || this.windowFrames.length < MIN_WINDOW_FRAMES)
      return this.level;
    const typicalMs = median(this.windowFrames);
    this.resetWindow();
    if (typicalMs > SLOW_FRAME_MS) this.lower();
    else if (this.trialMs != null && this.trialMs >= TRIAL_MS) this.keepTrial();
    else if (this.level > 0 && this.loweredMs >= this.retryMs && typicalMs < FAST_FRAME_MS)
      this.raise();
    return this.level;
  }

  private lower() {
    if (this.trialMs != null) this.retryMs = Math.min(MAX_RETRY_MS, this.retryMs * 2);
    this.trialMs = null;
    if (this.level < this.lowest) this.switchTo(this.level + 1);
  }

  private keepTrial() {
    this.trialMs = null;
    this.retryMs = FIRST_RETRY_MS;
  }

  private raise() {
    this.trialMs = 0;
    this.switchTo(this.level - 1);
  }

  private switchTo(level: number) {
    this.level = level;
    this.loweredMs = 0;
    this.settleMs = SETTLE_MS;
  }

  private resetWindow() {
    this.windowMs = 0;
    this.windowFrames = [];
  }
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
