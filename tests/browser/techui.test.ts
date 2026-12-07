import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { lotteryOf, type Venue } from '../../src/core/lottery';
import {
  cancelResearch,
  derive,
  newGame,
  promoteResearch,
  queueResearch,
} from '../../src/core/sim';
import { setTechStop } from '../../src/core/tech';
import { DEFAULT_TREE } from '../../src/core/trees';
import { requireValue } from '../../src/required';
import { TechPanel } from '../../src/techui';
import type {} from './commands';
import '../../src/style.css';

let host: HTMLDivElement;
let panel: TechPanel;
let s: ReturnType<typeof newGame>;
const cancel = vi.fn((i: number) => cancelResearch(s, i));
const promote = vi.fn((i: number) => promoteResearch(s, i));
const queue = vi.fn((id: string) => queueResearch(s, id));
const stop = vi.fn((id: string, off: boolean) => setTechStop(s, id, off));
const share = vi.fn((v: number) => {
  s.researchShare = v;
});
const hype = vi.fn((v: number) => {
  lotteryOf(s).hype = v;
});
const query = (selector: string) => requireValue(host.querySelector<HTMLElement>(selector));
const element = (selector: string) => page.elementLocator(query(selector));
const update = () => act(() => panel.update(s, { ...derive(s), surplus: 10 }));

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  s = newGame(3, DEFAULT_TREE);
  host = document.createElement('div');
  host.id = 'tech';
  document.body.append(host);
  panel = new TechPanel({ queue, cancel, promote, setStop: stop, setShare: share, setHype: hype });
  panel.open = true;
  await update();
});

afterEach(async () => {
  await act(() => panel.dispose());
  host.remove();
  vi.unstubAllGlobals();
});

test('研究を追加し、同じ状態オブジェクトの進捗・配分・停止を反映する', async () => {
  await element('[data-tech="queue"][data-id="unlock-bigx"]').click();
  expect(queue).toHaveBeenCalledWith('unlock-bigx');
  await update();
  const research = requireValue(s.research?.[0]);
  research.progress = research.cost / 2;
  await update();
  await expect.element(element('.tech-head')).toMatchTextContent(/50%/);
  expect(query('[data-bar="0"]').style.width).toBe('50%');
  expect(query('[data-prog="0"]').textContent).not.toContain('[object Object]');
  query('input').focus();
  await userEvent.keyboard('{ArrowRight}');
  await update();
  expect(share).toHaveBeenCalled();
  expect(query('.tech-share b').textContent).toBe(`${Math.round((s.researchShare ?? 0.5) * 100)}%`);
  s.tech = { ...s.tech, digits: 1 };
  await update();
  await element('[data-tech="stop"][data-id="digits"]').click();
  expect(stop).toHaveBeenCalledWith('digits', true);
  await update();
  await expect.element(element('[data-card="digits"]')).toMatchTextContent(/手動で停止中/);
  const head = query('.tech-head');
  await element('.tech-head').click();
  await update();
  expect(query('.tech-head')).toBe(head);
  await expect.element(element('.tech-body')).not.toBeVisible();
  panel.toggle();
  await update();
  await expect.element(element('.tech-body')).toBeVisible();
});

test('押下中に研究が完了しても、選んだ行のキャンセルが届く', async () => {
  s.research = ['unlock-bigx', 'unlock-merge', 'teeth'].map((id) => ({
    id,
    cost: 100,
    progress: 0,
  }));
  await update();
  const target = element('[data-tech="cancel"][data-id="1"]');
  const row = query('.tq:nth-child(2)');
  const y = row.getBoundingClientRect().y;
  await target.hover();
  await commands.mouseDown();
  try {
    s.research.shift();
    await update();
    expect(row.getBoundingClientRect().y).toBe(y);
    expect(query('.tq:nth-child(2)')).toBe(row);
  } finally {
    await commands.mouseUp();
  }
  expect(cancel).toHaveBeenCalledExactlyOnceWith(0);
  expect(s.research.map((r) => r.id)).toEqual(['teeth']);
  await update();
  expect(host.querySelectorAll('.tq')).toHaveLength(1);
});

test('重複研究の並べ替え、スクロール保持、破棄後の再マウント', async () => {
  s.research = Array.from({ length: 20 }, (_, i) => ({
    id: i % 2 ? 'teeth' : 'digits',
    cost: 100,
    progress: 0,
  }));
  await update();
  const list = query('.tq-rows');
  list.scrollTop = 80;
  const top = list.scrollTop;
  expect(top).toBeGreaterThan(0);
  s.research[0].progress = 25;
  await update();
  expect(list.scrollTop).toBe(top);
  await element('[data-tech="promote"][data-id="1"]').click();
  expect(promote).toHaveBeenCalledWith(1);
  const afterClick = list.scrollTop;
  await update();
  expect(s.research[0].id).toBe('teeth');
  expect(query('.tq-rows')).toBe(list);
  expect(list.scrollTop).toBe(afterClick);
  await act(() => panel.dispose());
  expect(host.childElementCount).toBe(0);
  panel = new TechPanel({ queue, cancel, promote, setStop: stop, setShare: share, setHype: hype });
  panel.open = true;
  await update();
  expect(host.querySelectorAll('.tq')).toHaveLength(20);
});

test('研究助成くじ：売り場、広告の強さとその上限、排出率、査読待ち、当たった成果を示す', async () => {
  const at = (venue: Venue) =>
    act(() => panel.update(s, { ...derive(s), surplus: 10, lab: true, venue }));
  await at({ kiosk: false, labWorkers: 0 });
  await expect.element(element('[data-lottery="hype"]')).toHaveTextContent('販売停止');
  await expect.element(element('.lottery-hype')).toMatchTextContent(/^広告の強さ/);
  await expect.element(element('.lottery')).toMatchTextContent(/くじ売り場が建っていない/);
  const open: Venue = { kiosk: true, labWorkers: 2 };
  await at(open);
  await expect
    .element(element('.lottery'))
    .toMatchTextContent(/射幸心の研究」を進めないと広告を出せない/);
  expect((query('.lottery input') as HTMLInputElement).disabled).toBe(true);
  s.tech = { ...s.tech, hype: 5 };
  await at(open);
  expect(query('[data-lottery="cap"]').textContent).toMatch(/上限 50%/);
  query('.lottery input').focus();
  await userEvent.keyboard('{ArrowRight}');
  expect(hype).toHaveBeenCalledWith(0.1);
  await at(open);
  await expect.element(element('.lottery')).toMatchTextContent(/余裕資金で買っている/);
  lotteryOf(s).hype = 0.8;
  await at(open);
  await expect.element(element('[data-lottery="hype"]')).toHaveTextContent('50%');
  await expect.element(element('.lottery')).toMatchTextContent(/Pop は食費に手を付けている/);
  expect(query('[data-lottery="odds"]').dataset.tip).toMatch(/1 \/ グラハム数/);
  expect(query('[data-lottery="price"]').textContent).toMatch(/^次の抽選まであと \d+ クレジット$/);
  expect(query('[data-lottery="price"]').dataset.tip).toMatch(/1 回の値段.*−100%/);
  expect(host.querySelector('.lottery [data-lottery="pity"]')).toBeNull();
  lotteryOf(s).dry = 100;
  lotteryOf(s).review = ['lot-revelation', 'lot-rumor', 'lot-slowburn', 'lot-teeth'].map(
    (id, ticket) => ({ ticket, id, left: 30, total: 60 }),
  );
  s.tech = { ...s.tech, 'lot-diagonal': 1 };
  await at(open);
  expect(host.querySelector('.lottery [data-lottery="belief"]')).toBeNull();
  expect(query('[data-lottery="reviewers"]').textContent).toBe('査読者 3 人');
  expect(query('[data-review="0"]').textContent).toMatch(/↑↑↑ 倍積の啓示.*あと 30 秒/);
  expect(host.querySelector('.lottery [data-term]')).toBeNull();
  expect(query('[data-review="0"] .rarity').dataset.tip).toBe('レア度 3（排出率 2%、永続）');
  expect(query('[data-review="1"] .rarity').dataset.tip).toBe(
    'レア度 2（排出率 18%、この世代かぎり）',
  );
  expect(['0', '1', '3'].map((i) => query(`[data-review="${i}"] .rarity`).dataset.rarity)).toEqual([
    '3',
    '2',
    '1',
  ]);
  expect(query('[data-prize="lot-diagonal"] .rarity').dataset.rarity).toBe('diagonal');
  expect(query('[data-review="2"]').textContent).toMatch(/あと 30 秒/);
  expect(query('[data-review="3"]').textContent).toMatch(/順番待ち/);
  await expect
    .element(element('[data-prize="lot-diagonal"]'))
    .toMatchTextContent(/少なくとも 1 か所は違う/);
});

test('研究所がないと研究が進まないことを示す', async () => {
  await act(() => panel.update(s, { ...derive(s), surplus: 10, lab: false }));
  await expect.element(element('[data-tech-note="lab"]')).toMatchTextContent(/研究所がない/);
});
