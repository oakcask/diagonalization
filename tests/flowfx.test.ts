import { describe, expect, it } from 'vitest';
import { FLOW_DENSITY_FULL_MINDEX, flowDensity, flowStyleOf } from '../src/render/flowfx';

describe('flowDensity', () => {
  it('is sparsest for the smallest flow', () => {
    expect(flowDensity(-1)).toBe(0);
  });

  it('grows with mindex', () => {
    expect(flowDensity(5)).toBeLessThan(flowDensity(15));
  });

  it('saturates at the largest named value', () => {
    expect(flowDensity(FLOW_DENSITY_FULL_MINDEX)).toBe(1);
    expect(flowDensity(FLOW_DENSITY_FULL_MINDEX + 10)).toBe(1);
  });
});

describe('flowStyleOf', () => {
  it('draws matter as a particle stream and counts as plasma when effects are rich', () => {
    expect(flowStyleOf('rich', 'm')).toBe('stream');
    expect(flowStyleOf('rich', 'r')).toBe('plasma');
  });

  it('falls back to beads for every pipe when effects are light', () => {
    expect(flowStyleOf('light', 'm')).toBe('beads');
    expect(flowStyleOf('light', 'r')).toBe('beads');
  });
});
