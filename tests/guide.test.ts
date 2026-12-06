import { afterEach, expect, it, vi } from 'vitest';
import { markup } from './react-markup';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('defaults to showing the guide when storage is unavailable and keeps changes in memory', async () => {
  vi.stubGlobal('localStorage', {
    getItem: () => {
      throw new Error('Storage unavailable');
    },
    setItem: () => {
      throw new Error('Storage unavailable');
    },
  });
  const guide = await import('../src/guide');
  expect(guide.guideOn()).toBe(true);
  guide.setGuide(false);
  expect(guide.guideOn()).toBe(false);
  expect(guide.guideNote('hint')).toBe('');
  guide.setGuide(true);
  expect(guide.guideOn()).toBe(true);
  expect(markup(guide.guideNote('<hint>'))).toContain('&lt;hint&gt;');
});

it('loads and saves the guide preference when storage is available', async () => {
  const getItem = vi.fn(() => 'off');
  const setItem = vi.fn();
  vi.stubGlobal('localStorage', { getItem, setItem });
  const guide = await import('../src/guide');
  expect(getItem).toHaveBeenCalledWith('diagonalization-guide');
  expect(guide.guideOn()).toBe(false);
  guide.setGuide(true);
  expect(setItem).toHaveBeenLastCalledWith('diagonalization-guide', 'on');
  guide.setGuide(false);
  expect(setItem).toHaveBeenLastCalledWith('diagonalization-guide', 'off');
});
