import { requireValue } from './required';

// ロード画面。index.html に最初から出ていて、準備が済んだら消す
const el = requireValue(document.getElementById('loading'));

// ここまでの DOM の変更が画面に出るのを待つ
const painted = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 0));
  });

// 時間のかかる準備をする。メインスレッドを止めても、先に label が見えているようにする
export async function prepare<T>(label: string, work: () => T | Promise<T>): Promise<T> {
  const text = requireValue(el.querySelector('.label'));
  text.textContent = label;
  await painted();
  try {
    return await work();
  } catch (e) {
    el.classList.add('failed');
    text.textContent = '起動できませんでした。WebGL 2 が使えるブラウザで開き直してください';
    throw e;
  }
}

export function finishLoading() {
  el.classList.add('done');
  // フェードアウトが終わってから取り除く
  setTimeout(() => el.remove(), 600);
}
