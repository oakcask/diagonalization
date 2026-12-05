import { describe, expect, it } from 'vitest';
import { pose } from '../src/core/defs';
import { popOf, popStep } from '../src/core/pop';
import {
  buildTopology,
  derive,
  makeBottle,
  newGame,
  place,
  placePath,
  remove,
} from '../src/core/sim';
import { requireValue } from '../src/required';
import { fixLayout } from './bot';

function game() {
  const s = newGame(1);
  fixLayout(s);
  s.unlocked = ['bigx', 'splitter', 'bottle', 'iterator'];
  placePath(
    s,
    Array.from({ length: 16 }, (_, q) => ({ q, r: 0 })),
    'm',
  );
  return s;
}

describe('配線の再利用', () => {
  it('パイプや設備を直接編集しても、新しい状態からの計算と一致する', () => {
    const s = game();
    const check = () => expect(derive(s)).toEqual(derive(structuredClone(s)));
    check();
    s.pipes['4,0'].ends = [1, 4];
    check();
    s.pipes['4,0'].kind = 'r';
    check();
    remove(s, { q: 4, r: 0 });
    check();
    const b = requireValue(place(s, 'splitter', { q: 4, r: 0 }, pose()));
    check();
    b.built = true;
    b.ratio = 0.75;
    check();
    b.rot = 1;
    check();
    b.mirror = true;
    check();
    b.q = 5;
    b.r = 2;
    check();
    s.buildings = structuredClone(s.buildings);
    check();
  });

  it('配線を再利用しても、稼働状態・反復回数・労働者は更新する', () => {
    const s = game();
    const b = requireValue(place(s, 'bigx', { q: 4, r: 2 }, pose()));
    b.built = true;
    const before = buildTopology(s);
    b.autoStop = true;
    b.count = 42;
    popOf(s).count = 3;
    popStep(s, 100, 1, false);
    const after = buildTopology(s);
    expect(after.graph.edges).toBe(before.graph.edges);
    expect(after.graph.nodes.at(-1)).toMatchObject({ active: false, count: 42, boost: 1.6 });
    expect(before.graph.nodes.at(-1)).toMatchObject({ active: true, count: 0 });
    expect(after).toEqual(buildTopology(structuredClone(s)));
  });

  it('ドックの瓶の建設完了と手動停止を反映する', () => {
    const s = game();
    s.bottles.push({ ...makeBottle(s, false), id: 1, size: 1 });
    const b = requireValue(place(s, 'iterator', { q: 5, r: 2 }, pose()));
    const bottle = requireValue(place(s, 'bottle', { q: 6, r: 1 }, pose(4), 1));
    for (const [built, stop] of [
      [false, false],
      [true, false],
      [true, true],
      [true, false],
    ]) {
      b.built = true;
      bottle.built = built;
      bottle.manualStop = stop;
      const t = buildTopology(s);
      expect(t.docks.get(b.id)?.live).toBe(built && !stop);
      expect(t).toEqual(buildTopology(structuredClone(s)));
    }
  });
});
