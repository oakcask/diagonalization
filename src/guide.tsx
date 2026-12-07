import { Fragment, type ReactNode } from 'react';
import { DEFS, GENS, MAX_GEN } from './core/defs';
import {
  canAscend,
  currentTarget,
  type Derived,
  type GameState,
  needsLab,
  nothingResearched,
} from './core/sim';
import { textOf } from './html';

const KEY = 'diagonalization-guide';

function loadGuidePreferenceOrDefault(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

let on = loadGuidePreferenceOrDefault();

export function guideOn(): boolean {
  return on;
}

export function setGuide(v: boolean) {
  on = v;
  try {
    localStorage.setItem(KEY, v ? 'on' : 'off');
  } catch {
    return;
  }
}

export function guideNote(text: string): ReactNode {
  return on ? <div className="tg">{text}</div> : '';
}

export interface GuideStep {
  title: string;
  body: ReactNode;
  warn?: boolean;
}

const kbd = (k: string) => (
  <>
    <kbd>{k}</kbd>
  </>
);

export function guideStep(s: GameState, d: Derived): GuideStep | null {
  if (s.status !== 'play') return null;
  const placed = s.buildings.filter((b) => !DEFS[b.type].fixed);
  if (d.shortage > 0)
    return {
      title: '反物質が足りない',
      warn: true,
      body: (
        <>
          {
            '維持費が供給を超え、新しい設備から自動で止まっています。建設と研究も止まり、放出した物質が燃えて宇宙が巻き戻ります。物質が尽きると崩壊。選択して '
          }
          {kbd('F')}
          {
            ' で止めるか撤去して維持費を下げるか、対消滅炉で反物質を増やそう。到達したマイルストーンは巻き戻っても失われない。'
          }
        </>
      ),
    };
  if (
    needsLab(s) &&
    !s.buildings.some((b) => b.type === 'lab') &&
    (s.gen === 1 || (s.research ?? []).length)
  )
    return {
      title: `${DEFS.lab.name}を建てる`,
      body: (
        <>
          {DEFS.lab.name}がないと研究は進まない。研究なしで建てられるので、左のパレット（
          {kbd('1')}
          ）から選んで岩の上に置こう。配線はいらない。労働者が入ると、くじの成果の査読者も増える。
        </>
      ),
    };
  if (s.gen === 1 && nothingResearched(s))
    return (s.research ?? []).length
      ? {
          title: '研究を待つ',
          body: (
            <>
              余った反物質の一部（割合は研究パネルで変えられる）で研究が進みます。止めている間（
              {kbd('Space')}
              ）も設計はできる。
            </>
          ),
        }
      : {
          title: '施設を研究する',
          body: (
            <>
              研究パネル（
              {kbd('T')}
              ）で施設を選んで研究しよう。研究が済むと左のパレットから建てられる。
            </>
          ),
        };
  if (s.gen === 1 && !placed.length)
    return {
      title: '設備を置く',
      body: (
        <>
          左のパレットから設備を選び（
          {kbd('1')}〜{kbd('9')}
          ）、岩の上をクリックして置こう。設備の三角が口で、内向きが入口、外向きが出口。
          {kbd('R')}
          {' で回し、'}
          {kbd('V')}
          {' で裏返す。建設は余った反物質で進む。'}
        </>
      ),
    };
  if (s.gen === 1 && !d.linked)
    return {
      title: '配線する',
      body: (
        <>
          特異点から設備を通って具現化装置まで、物質をつなごう。口が向かい合えば直結、離れていれば物質パイプ（
          {kbd('P')}
          ）をドラッグして敷く。パイプは無料ですぐ使えるが、ドラッグした順にしかつながらない。出口どうし・入口どうしは赤くなる。
        </>
      ),
    };
  if (canAscend(s))
    return {
      title: s.gen === MAX_GEN ? 'クリア目前' : 'アセンションできる',
      body:
        s.gen === MAX_GEN ? (
          'グラハム数を超えれば、クリア。'
        ) : (
          <>
            大目標「
            {currentTarget(s).name}
            」に届いた。右下の
            <b>アセンション</b>
            で、工場をまるごと瓶に詰めて次の世代へ。瓶の増え方は工場の配線で決まる。
          </>
        ),
    };
  if (s.bottles.length && !s.buildings.some((b) => b.type === 'bottle')) {
    const about = `${DEFS.bottle.name}は前の世代の工場を詰めた瓶で、1つの関数として働く。${DEFS.iterator.name}のドックに接して置くと、その瓶を何度も適用できる。1つの瓶が動かせるのは1台だけで、挿した瓶は発電しない。`;
    const missing = (['bottle', 'iterator'] as const).filter((t) => !s.unlocked.includes(t));
    return missing.length
      ? {
          title: '瓶を使う準備',
          body: (
            <>
              {about}
              研究パネル（
              {kbd('T')}
              ）で
              {missing.map((t) => DEFS[t].name).join('と')}
              を研究しよう。
            </>
          ),
        }
      : {
          title: '瓶を使う',
          body: `${about}パレットの棚から瓶を選んで置こう。`,
        };
  }
  return { title: `第${s.gen}世代`, body: GENS[s.gen - 1].hint };
}

export function toolKeys(
  tool: 'select' | 'build' | 'pipe' | 'remove' | 'move',
  selected: { type: string; fixed: boolean; rimOnly: boolean } | null,
): ReactNode {
  const k = (key: string, what: string) => (
    <>
      {kbd(key)} {what}
    </>
  );
  const cancel = k('右クリック/Esc', '取消');
  if (tool === 'build')
    return [k('クリック', '配置'), k('R', '回す'), k('V', '裏返す'), cancel].map((node, i) => (
      <Fragment key={textOf(node)}>
        {i > 0 ? ' ・ ' : ''}
        {node}
      </Fragment>
    ));
  if (tool === 'pipe')
    return [
      k('ドラッグ', '敷く（通った順につながる）'),
      k('クリック', '端を向かいの口へ'),
      cancel,
    ].map((node, i) => (
      <Fragment key={textOf(node)}>
        {i > 0 ? ' ・ ' : ''}
        {node}
      </Fragment>
    ));
  if (tool === 'remove')
    return [k('クリック/ドラッグ', '撤去（建設費の半額が戻る）'), cancel].map((node, i) => (
      <Fragment key={textOf(node)}>
        {i > 0 ? ' ・ ' : ''}
        {node}
      </Fragment>
    ));
  if (tool === 'move')
    return [k('クリック', '縁のマスへ移動'), cancel].map((node, i) => (
      <Fragment key={textOf(node)}>
        {i > 0 ? ' ・ ' : ''}
        {node}
      </Fragment>
    ));
  if (selected) {
    const keys = [];
    if (selected.type !== 'well') keys.push(k('R', '回す'), k('V', '裏返す'));
    if (selected.rimOnly) keys.push(k('M', '移動'));
    if (!selected.fixed) keys.push(k('F', '停止・再開'), k('Del', '撤去'));
    keys.push(k('Esc', '選択解除'));
    return keys.map((node, i) => (
      <Fragment key={textOf(node)}>
        {i > 0 ? ' ・ ' : ''}
        {node}
      </Fragment>
    ));
  }
  return [
    k('Q/E', '視点を回す'),
    k('ホイール/Tab', '全景'),
    k('T', '研究'),
    k('B', '建設キュー'),
    k('Space', '一時停止'),
    k('-/+', '速さ'),
  ].map((node, i) => (
    <Fragment key={textOf(node)}>
      {i > 0 ? ' ・ ' : ''}
      {node}
    </Fragment>
  ));
}
