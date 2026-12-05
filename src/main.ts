import { requireValue } from './required';
import './style.css';
import { BuildPanel } from './buildui';
import { DEFS, pose } from './core/defs';
import { type Hex, hexKey, hexLine, turn } from './core/hex';
import {
  ascend,
  type BottleSnap,
  type Building,
  canAscend,
  cancelResearch,
  canMove,
  canPlace,
  canSubBottle,
  chooseBreakthrough,
  type Derived,
  type DockSpot,
  derive,
  emptyDock,
  flipBuilding,
  type GameEvent,
  type GameState,
  gateRot,
  linkLoose,
  makeBottle,
  moveBuilding,
  newGame,
  occupancy,
  peekSnap,
  peekState,
  place,
  placePath,
  placingDocks,
  promoteBuild,
  promoteResearch,
  queueResearch,
  remove,
  rotateBuilding,
  snapshotOf,
  step,
} from './core/sim';
import { moveStroke, type Stroke } from './core/stroke';
import { setTechStop, treeOf } from './core/tech';
import { hasCell } from './core/terrain';
import { DEFAULT_TREE, TREE_LABELS, TREES } from './core/trees';
import { guideOn, setGuide } from './guide';
import { finishLoading, prepare } from './loading';
import { ascendLine, collapseLine, LogPanel, layerLine, rebottleLine, stageLine } from './log';
import { bottleThumb } from './render/thumb';
import { cellCenter, GameView } from './render/view';
import { TechPanel } from './techui';
import {
  ascendHtml,
  choiceHtml,
  type MapTip,
  PALETTE_ORDER,
  type PeekId,
  placeTipHtml,
  resultHtml,
  SPEEDS,
  type Tool,
  titleHtml,
  tooltipHtml,
  UI,
} from './ui';

const SAVE_KEY = 'diagonalization-save-v2';
const TICK = 0.1;

let s: GameState;
let d: Derived;
let tool: Tool = { kind: 'select' };
let placePose = pose();
let selected: number | null = null;
let paused = false;
let speed = 1;
let busy = true; // タイトル・演出中はシミュレーションを止める
let acc = 0;
let hover: Hex | null = null;
let dragging = false;
let dragFrom: Hex | null = null; // ドラッグで最後に通ったマス
let dragMoved = false;
let stroke: Stroke | null = null; // パイプのドラッグ
let lastSave = 0;
let ended = false;
// 瓶の中を覗いている間の、凍った状態。シミュレーションは止まり、編集はできない
let peek: { id: PeekId; s: GameState; d: Derived; zoom: number } | null = null;
let finalSnap: BottleSnap | null = null; // 終わった時点の世界（墓標・到達から覗く）
let resultShown = false; // クリアの結果を出したあと（そこから瓶を覗ける）

const view = await prepare(
  '世界を組み立てています…',
  () => new GameView(requireValue(document.getElementById('view'))),
);
const ui = new UI({
  setTool,
  togglePause: () => setPaused(!paused),
  setSpeed: (n) => {
    speed = n;
    setPaused(false);
  },
  rotateSelected,
  flipSelected,
  toggleStop,
  startMove,
  removeSelected,
  setRatio: (v) => {
    const b = editSel();
    if (b) b.ratio = v;
  },
  askAscend,
  askSubBottle,
  toggleGuide: () => setGuide(!guideOn()),
  togglePanorama: () => view.setPanorama(view.zoomTarget < 0.5),
  peek: enterPeek,
  unpeek: leavePeek,
});

const log = new LogPanel(requireValue(document.getElementById('log')));

const techPanel = new TechPanel({
  queue: (id) => queueResearch(s, id),
  cancel: (i) => cancelResearch(s, i),
  promote: (i) => promoteResearch(s, i),
  setStop: (id, stop) => setTechStop(s, id, stop),
  setShare: (v) => {
    s.researchShare = v;
  },
});

const buildPanel = new BuildPanel({
  promote: (id) => promoteBuild(s, id),
  select: (id) => {
    leavePeek();
    setTool({ kind: 'select' });
    selected = id;
  },
});

const params = new URLSearchParams(location.search);
// ?tree= で始めるツリー（タイトルでも選べる）
let treeId = TREES.some((t) => t.id === params.get('tree'))
  ? (params.get('tree') as string)
  : DEFAULT_TREE.id;
const pickTree = (id: string) => TREES.find((t) => t.id === id) ?? DEFAULT_TREE;
const startUrl = (seed: number) =>
  `${location.pathname}?seed=${seed}&autostart=1&tree=${encodeURIComponent(treeId)}`;

view.stageChanged = (stage, layer, newLayer) => {
  if (newLayer) {
    ui.banner('宇宙がひと粒になった', `― 第${layer + 1}層宇宙へ ―`);
    log.push('world', layerLine(layer));
  } else log.push('world', stageLine(stage, layer));
};

// 表示している状態（覗いている間は瓶の中）
const shown = () => peek?.s ?? s;

function sel(): Building | null {
  return selected != null ? (shown().buildings.find((b) => b.id === selected) ?? null) : null;
}

// 編集できる選択中の設備（覗いている間は無い）
function editSel(): Building | null {
  return peek ? null : sel();
}

// 終わったあと（クリア・崩壊）は、結果のダイアログから覗ける
const peekable = () => s.status === 'play' || resultShown;

function enterPeek(id: PeekId) {
  if (busy || !peekable()) return;
  const b = s.bottles.find((x) => x.id === id);
  const fs = id === 'final' ? finalSnap && peekSnap(s, finalSnap) : b ? peekState(s, b) : null;
  if (!fs) {
    ui.toast('この瓶には中身の記録がありません', true);
    return;
  }
  peek = { id, s: fs, d: derive(fs), zoom: view.zoomTarget };
  if (s.status === 'collapsed') view.thawCollapse(); // 呑まれた岩と光を、覗く間だけ戻す
  // クリア後は空の高みから眺めているので、中を見やすい近さに戻す
  if (s.status !== 'play') view.zoomTarget = 0;
  ui.peeking = id;
  view.frozen = true;
  selected = null;
  tool = { kind: 'select' };
}

// back：クリア後なら結果のダイアログに戻る（別の瓶に乗り換えるときは戻らない）
function leavePeek(back = true) {
  if (!peek) return;
  if (s.status !== 'play') view.zoomTarget = peek.zoom;
  peek = null;
  ui.peeking = null;
  view.frozen = false;
  selected = null;
  if (back && s.status !== 'play') {
    view.refreezeCollapse();
    showResult();
  }
}

function setTool(t: Tool) {
  if (peek) return;
  tool = t;
  if (t.kind !== 'select') selected = null;
}

function setPaused(p: boolean) {
  paused = p;
  view.setPaused(p);
}

// 止めている間は、止めたまま段階だけ変える
function stepSpeed(by: number) {
  const i = SPEEDS.indexOf(speed) + by;
  speed = SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, i))];
}

function rotateSelected() {
  if (peek) return;
  const b = sel();
  if (tool.kind === 'build') placePose = { ...placePose, rot: turn(placePose.rot, 1) };
  else if (b && b.type !== 'well' && !rotateBuilding(s, b))
    ui.toast('ふさがっていて回せません', true);
}

function flipSelected() {
  if (peek) return;
  const b = sel();
  if (tool.kind === 'build') placePose = { ...placePose, mirror: !placePose.mirror };
  else if (b) flipBuilding(s, b);
}

function toggleStop() {
  const b = editSel();
  if (b && !DEFS[b.type].fixed) {
    b.manualStop = !b.manualStop;
    if (b.manualStop) b.autoStop = false;
  }
}

function startMove() {
  const b = editSel();
  if (b && DEFS[b.type].rimOnly) tool = { kind: 'move', id: b.id };
}

function removeSelected() {
  const b = editSel();
  if (b && !DEFS[b.type].fixed) {
    remove(s, b);
    selected = null;
  }
}

// ---- 保存 ----
function save() {
  if (ended) return;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(s));
  } catch {
    /* 保存できなくても遊べる */
  }
}

function loadSave(): GameState | null {
  try {
    const t = localStorage.getItem(SAVE_KEY);
    if (!t) return null;
    const g = JSON.parse(t) as GameState;
    treeOf(g); // 知らないツリーのセーブは読めない
    return g.version === 3 && g.status === 'play' ? g : null;
  } catch {
    return null;
  }
}

function clearSave() {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    /* 無視 */
  }
}

// ---- 開始 ----
function start(state: GameState) {
  leavePeek(false);
  s = state;
  log.attach(s);
  treeId = treeOf(s).id;
  d = derive(s);
  ended = false;
  selected = null;
  tool = { kind: 'select' };
  view.collapsed = false;
  view.cleared = false;
  view.resetWorld();
  busy = false;
  ui.closeModal();
  setPaused(false);
  if (!s.unlocked.length) techPanel.open = true; // まず施設を研究する
  if (s.pendingChoice) showChoice();
}

function showTitle() {
  busy = true;
  const seed = Number(params.get('seed')) || Math.floor(Math.random() * 99999) + 1;
  const saved = loadSave();
  const trees = TREES.map((t) => ({ id: t.id, label: TREE_LABELS[t.id] ?? t.id }));
  const note = saved ? `第${saved.gen}世代 ・ ${TREE_LABELS[treeOf(saved).id]}` : null;
  ui.modal(titleHtml(note, seed, trees, treeId), (act) => {
    if (act === 'new') {
      const v = Number((document.getElementById('seed') as HTMLInputElement).value) || seed;
      treeId = (document.getElementById('tree') as HTMLSelectElement).value;
      restart(v);
    } else if (act === 'continue' && saved) start(saved);
  });
  requireValue(document.getElementById('guide')).addEventListener('change', (e) =>
    setGuide((e.target as HTMLInputElement).checked),
  );
}

function restart(seed: number) {
  if (s && s.status !== 'play') {
    location.href = startUrl(seed);
    return;
  }
  start(newGame(seed, pickTree(treeId)));
}

function showChoice() {
  busy = true;
  ui.modal(choiceHtml(s), (act, el) => {
    if (act === 'pick') {
      chooseBreakthrough(s, requireValue(el.dataset.id));
      ui.closeModal();
      busy = false;
      save();
    }
  });
}

function askAscend() {
  if (peek || !canAscend(s)) return;
  openBottleDialog(false);
}

function askSubBottle() {
  if (peek || !canSubBottle(s)) return;
  openBottleDialog(true);
}

function openBottleDialog(sub: boolean) {
  busy = true;
  const preview = makeBottle(s, sub);
  ui.modal(ascendHtml(s, preview, sub), (act) => {
    if (act === 'cancel') {
      ui.closeModal();
      busy = false;
    } else if (act === 'ok') {
      ui.closeModal();
      selected = null;
      tool = { kind: 'select' };
      const events: GameEvent[] = [];
      const slot = s.bottles.length;
      view.playAscend(slot, () => {
        busy = false;
        if (s.pendingChoice) showChoice();
      });
      ascend(s, sub, events);
      if (!s.unlocked.length) techPanel.open = true;
      d = derive(s);
      handleEvents(events);
      save();
    }
  });
}

function handleEvents(evs: GameEvent[]) {
  for (const e of evs) {
    if (e.kind === 'milestone') {
      ui.banner(e.text, e.sub);
      log.push('milestone', `${e.text}（${e.sub}）に到達`);
    } else if (e.kind === 'target') log.push('milestone', `${e.text} ― ${e.sub}`);
    else if (e.kind === 'ascend') {
      ui.banner(e.text, e.sub);
      log.push('ascend', ascendLine(s.gen, e.bottle ?? 0));
    } else if (e.kind === 'rebottle') {
      ui.banner(e.text, e.sub);
      log.push('ascend', rebottleLine(s.gen, e.bottle ?? 0));
    } else if (e.kind === 'collapse') {
      ended = true;
      finalSnap = snapshotOf(s); // 崩壊の演出の前の、燃え尽きた時点の世界
      clearSave();
      ui.banner(e.text, e.sub);
      log.push('warn', collapseLine());
      selected = null;
      setTool({ kind: 'select' });
      view.playCollapse(s);
      setTimeout(() => showResult(), 6000);
    } else if (e.kind === 'clear') {
      ended = true;
      finalSnap = snapshotOf(s);
      clearSave();
      ui.banner('グラハム数を超えた', 'CLEAR');
      log.push('milestone', 'グラハム数を超えた。対角線の先へ');
      view.playClear();
      setTimeout(() => showResult(), 5000);
    } else if (e.kind === 'warn') log.push('warn', e.text);
    else if (e.kind === 'built') log.push('built', e.text);
    else log.push('info', e.text);
  }
}

function showResult() {
  busy = true;
  resultShown = true;
  const thumbs = new Map(s.bottles.map((b) => [b.id, bottleThumb(b)]));
  ui.modal(resultHtml(s, thumbs, peekable(), !!finalSnap), (act, el) => {
    if (act === 'again') location.href = startUrl(Math.floor(Math.random() * 99999) + 1);
    if (act === 'same') location.href = startUrl(s.seed);
    if (act === 'peek') {
      ui.closeModal();
      busy = false;
      const id = el.dataset.id;
      enterPeek(id === 'final' ? 'final' : Number(id));
      if (!peek) showResult();
    }
  });
}

// ---- 入力 ----
const canvas = view.renderer.domElement;

function applyTool(at: Hex, first: boolean) {
  if (peek) {
    if (first) selected = occupancy(peek.s).get(hexKey(at))?.b?.id ?? null;
    return;
  }
  if (s.status !== 'play') return;
  if (tool.kind === 'build' && first) {
    const err = canPlace(s, tool.type, at, placePose, tool.bottleId);
    if (err) ui.toast(err, true);
    else place(s, tool.type, at, placePose, tool.bottleId);
  } else if (tool.kind === 'pipe') {
    if (first) placePath(s, [at], tool.pipe);
    else if (dragFrom) placePath(s, [dragFrom, at], tool.pipe);
  } else if (tool.kind === 'move' && first) {
    const b = s.buildings.find((o) => o.id === (tool as { id: number }).id);
    if (!b) return setTool({ kind: 'select' });
    const err = canMove(s, b, at);
    if (err) ui.toast(err, true);
    else {
      moveBuilding(s, b, at);
      tool = { kind: 'select' };
      selected = b.id;
    }
  } else if (tool.kind === 'remove') {
    remove(s, at);
  } else if (tool.kind === 'select' && first) {
    const o = occupancy(s).get(hexKey(at));
    selected = o?.b ? o.b.id : null;
  }
}

function dragPipe(x: number, y: number) {
  const p = view.pickPoint(x, y);
  if (!p || !dragFrom) return;
  stroke ??= { at: dragFrom, dir: null, point: p };
  for (const h of moveStroke(stroke, p)) {
    // マップの外へは出ない。戻ってきたら、出る前のマスから続ける
    if (!hasCell(s.terrain, h)) {
      stroke = { at: dragFrom, dir: null, point: p };
      break;
    }
    dragMoved = true;
    applyTool(h, false);
    dragFrom = h;
  }
}

let mouse = { x: 0, y: 0 };
canvas.addEventListener('pointermove', (e) => {
  mouse = { x: e.clientX, y: e.clientY };
  hover = view.pick(e.clientX, e.clientY);
  if (!dragging || !dragFrom || busy) return;
  if (tool.kind === 'pipe') {
    dragPipe(e.clientX, e.clientY);
    return;
  }
  if (!hover) return;
  // 速く動かしてマスを飛び越えても、間を埋める
  for (const h of hexLine(dragFrom, hover).slice(1)) {
    dragMoved = true;
    applyTool(h, false);
    dragFrom = h;
  }
});
canvas.addEventListener('pointerdown', (e) => {
  if (busy) return;
  if (e.button === 2) {
    if (tool.kind !== 'select') setTool({ kind: 'select' });
    else selected = null;
    return;
  }
  if (e.button !== 0) return;
  const shelf = view.pickShelf(e.clientX, e.clientY);
  if (shelf != null && s.bottles[shelf]) {
    const id = s.bottles[shelf].id;
    if (peek?.id === id) leavePeek();
    else {
      leavePeek(false);
      enterPeek(id);
    }
    return;
  }
  const c = view.pick(e.clientX, e.clientY);
  if (!c) {
    if (tool.kind === 'select') selected = null;
    return;
  }
  dragging = tool.kind === 'pipe' || tool.kind === 'remove';
  dragFrom = c;
  dragMoved = false;
  const point = view.pickPoint(e.clientX, e.clientY);
  stroke = tool.kind === 'pipe' && point ? { at: c, dir: null, point } : null;
  applyTool(c, true);
});
window.addEventListener('pointerup', () => {
  if (dragging && !dragMoved && dragFrom && tool.kind === 'pipe') linkLoose(s, dragFrom);
  dragging = false;
  stroke = null;
});
requireValue(document.getElementById('compass')).addEventListener('click', (e) => {
  const r = (e.target as HTMLElement).closest('[data-rot]') as HTMLElement | null;
  view.rotateView(r ? Number(r.dataset.rot) : 1);
});
canvas.addEventListener('pointerleave', () => (hover = null));
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    view.zoomBy(e.deltaY * 0.0012);
  },
  { passive: false },
);

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  if (ui.modalOpen) {
    if (e.key === 'Escape' && document.querySelector('[data-act="close"]'))
      (document.querySelector('[data-act="close"]') as HTMLElement).click();
    if (e.key === 'Escape' && document.querySelector('[data-act="cancel"]'))
      (document.querySelector('[data-act="cancel"]') as HTMLElement).click();
    return;
  }
  if (!s) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && /^[-+=;]$/.test(k)) return; // ブラウザの拡大・縮小
  if (peek) {
    // 覗いている間は、視点の操作と選択の解除・戻るだけ
    if (k === 'escape') {
      if (selected != null) selected = null;
      else leavePeek();
    } else if (k === 'q') view.rotateView(-1);
    else if (k === 'e') view.rotateView(1);
    else if (k === 'tab') {
      e.preventDefault();
      view.setPanorama(view.zoomTarget < 0.5);
    }
    return;
  }
  if (e.code === 'Space') {
    e.preventDefault();
    setPaused(!paused);
  } else if (k === 'q') view.rotateView(-1);
  else if (k === 'e') view.rotateView(1);
  else if (k === 'r') rotateSelected();
  else if (k === 'v') flipSelected();
  else if (k === 'escape') {
    if (tool.kind !== 'select') setTool({ kind: 'select' });
    else selected = null;
  } else if (k === 'x') setTool({ kind: 'remove' });
  else if (k === 'delete' || k === 'backspace') removeSelected();
  else if (k === 'p') setTool({ kind: 'pipe', pipe: 'm' });
  else if (k === 'o' && s.unlocked.includes('burner')) setTool({ kind: 'pipe', pipe: 'r' });
  else if (k === 'f') toggleStop();
  else if (k === 'm') startMove();
  else if (k === 'h') setGuide(!guideOn());
  else if (k === 't') techPanel.toggle();
  else if (k === 'b') buildPanel.toggle();
  else if (k === 'tab') {
    e.preventDefault();
    view.setPanorama(view.zoomTarget < 0.5);
  } else if (k === '+' || k === '=' || k === ';')
    stepSpeed(1); // Shift なしの + キー（US 配列は =、JIS 配列は ;）
  else if (k === '-') stepSpeed(-1);
  else if (/^[1-9]$/.test(k)) {
    const items = PALETTE_ORDER.filter((t) => s.unlocked.includes(t));
    const t = items[Number(k) - 1];
    if (t) setTool({ kind: 'build', type: t, bottleId: null });
  }
});

// マップに出すツールチップ。設備の配置中は操作の説明、パイプ・移動とドラッグ中は出さない
function mapTip(spots: DockSpot[]): MapTip | null {
  if (!hover || busy || dragging) return null;
  if (peek) return { html: tooltipHtml(peek.s, peek.d, hover), place: false };
  if (tool.kind === 'build')
    return s.status === 'play' ? { html: placeTipHtml(s, d, tool, spots), place: true } : null;
  if (tool.kind === 'select' || tool.kind === 'remove')
    return { html: tooltipHtml(s, d, hover), place: false };
  return null;
}

// 強調するドック。瓶やリアクターを置こうとしているときと、空のリアクターを選んでいるときに出す
function dockSpots(): DockSpot[] {
  if (peek || busy || s.status !== 'play') return [];
  if (tool.kind === 'build') return placingDocks(s, tool.type, hover, placePose, tool.bottleId);
  const b = sel();
  const spot = tool.kind === 'select' && b ? emptyDock(s, b) : null;
  return spot ? [spot] : [];
}

// ---- ループ ----
let last = performance.now();
function loop(now: number) {
  const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
  last = now;
  if (s) {
    const running = !peek && !busy && !paused && s.status === 'play';
    if (running) {
      acc += dt * speed;
      let n = 0;
      while (acc >= TICK && n < 8) {
        const evs: GameEvent[] = [];
        d = step(s, TICK, evs);
        handleEvents(evs);
        acc -= TICK;
        n++;
      }
    } else {
      d = derive(s);
    }
    if (selected != null && !sel()) selected = null;
    const vs = shown();
    const vd = peek?.d ?? d;
    const hp = selected != null ? ui.hoveredPort() : null;
    view.sync(vs, vd, selected, hp != null ? `${selected}:${hp}` : null);
    const spots = dockSpots();
    view.setDocks(spots);
    // ゴースト
    if (hover && !busy && !peek && s.status === 'play') {
      if (tool.kind === 'build')
        view.setGhost(
          s,
          tool.type,
          hover,
          placePose,
          !canPlace(s, tool.type, hover, placePose, tool.bottleId),
          tool.bottleId,
        );
      else if (tool.kind === 'pipe') {
        // ドラッグ中は、ポインタの真下でなく敷いた先端に出す
        const tip = dragging && dragFrom ? dragFrom : hover;
        const o = occupancy(s).get(hexKey(tip));
        const ok = !o || (dragging && o.p?.kind === tool.pipe);
        view.setGhost(s, tool.pipe === 'm' ? 'pipe-m' : 'pipe-r', tip, pose(), ok, null);
      } else if (tool.kind === 'remove') view.setGhost(s, 'remove', hover, pose(), true, null);
      else if (tool.kind === 'move') {
        const mb = s.buildings.find((o) => o.id === (tool as { id: number }).id);
        if (mb)
          view.setGhost(s, mb.type, hover, pose(gateRot(s, hover)), !canMove(s, mb, hover), null);
      } else view.setGhost(s, null, hover, pose(), true, null);
    } else view.setGhost(vs, null, peek ? hover : null, pose(), true, null);
    ui.update(vs, vd, tool, sel(), paused || busy || !!peek, speed);
    techPanel.update(s, d);
    buildPanel.update(s, d, selected);
    ui.compass(view.heading);
    ui.tooltip(mapTip(spots), mouse.x, mouse.y);
    if (now - lastSave > 5000 && s.status === 'play') {
      lastSave = now;
      save();
    }
  }
  view.frame(dt, paused || busy || !!peek || !s || s.status !== 'play');
  requestAnimationFrame(loop);
}

// タイトルの背景用の空の世界。準備が済むまで s に入れず、キー操作も受け付けない
const blank = newGame(1);
await prepare('シェーダーを準備しています…', () => view.warmUp(blank, derive(blank)));
s = blank;
d = derive(s);
if (params.get('autostart')) start(newGame(Number(params.get('seed')) || 1, pickTree(treeId)));
else showTitle();
requestAnimationFrame(loop);
finishLoading();

// デバッグ・ブラウザテスト用（開発時のみ）
if (import.meta.env.DEV)
  (window as unknown as { game: unknown }).game = {
    get s() {
      return s;
    },
    get d() {
      return d;
    },
    view,
    events: (evs: GameEvent[]) => handleEvents(evs),
    place: (t: string, q: number, r: number, rot = 0, b: number | null = null, mirror = false) =>
      place(s, t as never, { q, r }, pose(rot, mirror), b),
    path: (cells: [number, number][], k: 'm' | 'r' = 'm') =>
      placePath(
        s,
        cells.map(([q, r]) => ({ q, r })),
        k,
      ),
    screen(q: number, r: number) {
      const v = cellCenter({ q, r }).project(view.camera);
      const rect = view.renderer.domElement.getBoundingClientRect();
      return {
        x: rect.left + ((v.x + 1) / 2) * rect.width,
        y: rect.top + ((1 - v.y) / 2) * rect.height,
      };
    },
  };
