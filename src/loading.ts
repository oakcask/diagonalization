import { requireValue } from './required';

const LOADING_FADE_OUT_MS = 600;

const loadingScreen = requireValue(document.getElementById('loading'));

const waitForLabelPaint = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 0));
  });

export async function prepare<T>(label: string, work: () => T | Promise<T>): Promise<T> {
  const loadingLabel = requireValue(loadingScreen.querySelector('.label'));
  loadingLabel.textContent = label;
  await waitForLabelPaint();
  try {
    return await work();
  } catch (e) {
    loadingScreen.classList.add('failed');
    loadingLabel.textContent = '起動できませんでした。WebGL 2 が使えるブラウザで開き直してください';
    throw e;
  }
}

export function finishLoading() {
  loadingScreen.classList.add('done');
  setTimeout(() => loadingScreen.remove(), LOADING_FADE_OUT_MS);
}
