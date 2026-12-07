import { describe, expect, it } from 'vitest';
import { cmp, hyper, num, toNumber } from '../src/core/big';
import { footprint, G2, GOOGOL, GOOGOLPLEX, GRAHAM, orientPort, pose } from '../src/core/defs';
import { canFlip, portsOf } from '../src/core/graph';
import { HEX_DIRS, type Hex, hexKey, mirrorHex, neighbor, parseHex, turn } from '../src/core/hex';
import {
  ascend,
  type Building,
  buildQueue,
  burnTime,
  canMove,
  canPlace,
  cellsOf,
  costOf,
  derive,
  docksOf,
  emptyDock,
  flipBuilding,
  type GameEvent,
  type GameState,
  linkLoose,
  makeBottle,
  moveBuilding,
  newGame,
  pipeFlow,
  place,
  placedCut,
  placePath,
  placePipe,
  placingDocks,
  promoteBuild,
  remove,
  rotateBuilding,
  startResearch,
  step,
  upkeepOf,
} from '../src/core/sim';
import { hasCell, rimOf } from '../src/core/terrain';
import { DEFAULT_TREE } from '../src/core/trees';
import { requireValue } from '../src/required';
import { fixLayout } from './bot';
import { builtLab } from './lab';

const at = (q: number, r = 0): Hex => ({ q, r });
const row = (a: number, b: number, r = 0) =>
  Array.from({ length: b - a + 1 }, (_, i) => at(a + i, r));

function game(): GameState {
  const s = newGame(1);
  fixLayout(s);
  s.unlocked = ['bigx', 'smallx', 'splitter', 'generator', 'merge', 'burner', 'iterator'];
  return s;
}

function built(s: GameState) {
  for (const b of s.buildings) b.built = true;
  return derive(s);
}

const put = (s: GameState, t: Building['type'], h: Hex, rot = 0, mirror = false): Building => {
  const b = place(s, t, h, pose(rot, mirror));
  if (!b) throw new Error(`${t} ${hexKey(h)}: ${canPlace(s, t, h, pose(rot, mirror), null)}`);
  return b;
};

function links(s: GameState): string[] {
  const d = built(s);
  const type = (i: number) => d.graph.nodes[i].type;
  return d.graph.edges.map((e) => `${type(e.from)}.${e.fromPort}>${type(e.to)}.${e.toPort}`).sort();
}

describe('map', () => {
  it('fixes the singularity at the center and starts the gate on the rim', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = newGame(seed);
      for (; ; ascend(s)) {
        const [well, gate] = s.buildings;
        expect([well.q, well.r]).toEqual([0, 0]);
        expect(rimOf(s.terrain).map(hexKey)).toContain(hexKey(gate));
        expect(hasCell(s.terrain, neighbor(gate, turn(gate.rot, 3)))).toBe(true);
        if (s.gen === 7) break;
      }
    }
  });

  it('changes the terrain on ascension but not when re-bottling', () => {
    const s = newGame(3);
    const first = s.terrain;
    ascend(s, true);
    expect(s.terrain).toEqual(first);
    ascend(s);
    expect(s.terrain).not.toEqual(first);
  });

  it('builds only on land', () => {
    const s = newGame(1);
    s.unlocked = ['bigx'];
    for (const k in s.terrain.cells)
      for (let rot = 0; rot < 6; rot++) {
        const cells = cellsOf({ ...parseHex(k), size: 3, ...pose(rot) });
        if (!cells.every((h) => hasCell(s.terrain, h)))
          expect(canPlace(s, 'bigx', parseHex(k), pose(rot), null)).not.toBeNull();
      }
    expect(placePipe(s, at(40), 'm')).toBe(false);
  });

  it('replaces pipes under a new building', () => {
    const s = game();
    placePath(s, row(3, 8), 'm');
    placePipe(s, at(4, 1), 'm');
    put(s, 'bigx', at(4));
    expect(Object.keys(s.pipes).sort()).toEqual(['3,0', '6,0', '7,0', '8,0']);
    expect(s.pipes['3,0'].ends).toEqual([]);
    expect(place(s, 'smallx', at(4, 1), pose())).toBeNull();
  });

  it('rotates around the anchor, skipping blocked directions', () => {
    const s = game();
    const b = put(s, 'bigx', at(5, 1));
    put(s, 'smallx', at(4, 2));
    expect(rotateBuilding(s, b)).toBe(true);
    expect(b.rot).toBe(3);
    expect([b.q, b.r]).toEqual([5, 1]);
  });

  describe('mirroring', () => {
    it('is an involution that reverses every direction', () => {
      HEX_DIRS.forEach((h, d) => {
        expect(mirrorHex(h)).toEqual(HEX_DIRS[turn(-d, 0)]);
        expect(mirrorHex(mirrorHex(h))).toEqual(h);
      });
    });

    it('keeps the main inlet and outlet in place', () => {
      for (const type of ['merge', 'bigx', 'splitter', 'iterator', 'digitcopy', 'diag'] as const)
        for (let rot = 0; rot < 6; rot++) {
          const ports = portsOf(type, 3);
          for (const portIndex of [0, ports.findIndex((p) => p.io === 'out')])
            expect(orientPort(ports[portIndex], pose(rot, true))).toEqual(
              orientPort(ports[portIndex], pose(rot)),
            );
        }
    });

    it('connects the flow and the side branch in every pose', () => {
      for (let rot = 0; rot < 6; rot++)
        for (const mirror of [false, true]) {
          const s = game();
          const p = put(s, 'splitter', at(8, 1), rot, mirror);
          const side = turn(rot + (mirror ? -1 : 1), 0);
          put(s, 'smallx', neighbor(p, turn(rot, 0)), rot);
          put(s, 'burner', neighbor(p, side), side);
          expect(links(s)).toEqual(['splitter.1>smallx.0', 'splitter.2>burner.0']);
        }
    });

    it('flips without moving the flow when the other side is free', () => {
      const s = game();
      const b = put(s, 'bigx', at(5, 1));
      expect(flipBuilding(s, b)).toBe(true);
      expect(b).toMatchObject({ q: 5, r: 1, rot: 0, mirror: true });
    });

    it('flips on the same cells when the other side is blocked', () => {
      const s = game();
      const b = put(s, 'bigx', at(5, 1));
      put(s, 'smallx', at(6, 0));
      const keys = () => cellsOf(b).map(hexKey).sort();
      const before = keys();
      expect(flipBuilding(s, b)).toBe(true);
      expect(b).toMatchObject({ rot: 1, mirror: true });
      expect(keys()).toEqual(before);
      put(s, 'smallx', at(4, 2));
      expect(flipBuilding(s, b)).toBe(true);
      expect(b.mirror).toBe(false);
      expect(cellsOf(b).every((h) => hasCell(s.terrain, h))).toBe(true);
    });

    it('covers the same cells one step apart', () => {
      for (let rot = 0; rot < 6; rot++) {
        const keys = (p: ReturnType<typeof pose>) => footprint(3, p).map(hexKey).sort();
        expect(keys(pose(turn(rot, 1), true))).toEqual(keys(pose(rot)));
      }
    });

    it('is offered only where it changes the shape', () => {
      for (const t of ['well', 'gate', 'smallx', 'burner', 'bottle'] as const)
        expect(canFlip(t, 1)).toBe(false);
      for (const t of ['merge', 'splitter'] as const) expect(canFlip(t, 1)).toBe(true);
      for (const t of ['bigx', 'generator', 'accel', 'bottle'] as const)
        expect(canFlip(t, 3)).toBe(true);
    });
  });

  it('moves only the gate, and only along the rim', () => {
    const s = newGame(1);
    const [well, gate] = s.buildings;
    const rim = rimOf(s.terrain);
    expect(moveBuilding(s, well, rim[0])).toBe(false);
    expect(canMove(s, gate, at(2))).toBe('岩の縁にしか置けません');
    expect(canMove(s, gate, at(40))).toBe('マップの外です');
    for (const h of rim) {
      placePipe(s, h, 'm');
      expect(moveBuilding(s, gate, h)).toBe(true);
      expect(s.pipes[hexKey(h)]).toBeUndefined();
      expect(hasCell(s.terrain, neighbor(gate, turn(gate.rot, 3)))).toBe(true);
    }
  });
});

describe('materialized matter', () => {
  const setup = () => {
    const s = game();
    placePath(s, row(0, 3), 'm');
    const x = put(s, 'bigx', at(4));
    const last = cellsOf(x).reduce((a, h) => (h.r === 0 ? Math.max(a, h.q) : a), 0);
    placePath(s, row(last, 15), 'm');
    built(s);
    s.wellCount = 100;
    step(s, 0);
    return { s, x };
  };

  it('keeps growing by the growth of the flow after a facility is stopped', () => {
    const { s, x } = setup();
    const peak = s.matter.h;
    x.manualStop = true;
    const before = derive(s).gate.h;
    expect(before).toBeLessThan(peak);
    for (let i = 0; i < 10; i++) step(s, 0.1);
    expect(s.matter.h - peak).toBeCloseTo(derive(s).gate.h - before);
    expect(s.matter.h).toBeGreaterThan(peak);
  });

  it('does not count jumps made by switching facilities', () => {
    const { s, x } = setup();
    const peak = s.matter.h;
    for (let i = 0; i < 20; i++) {
      x.manualStop = !x.manualStop;
      step(s, 0);
    }
    expect(s.matter.h).toBe(peak);
  });

  it('stays while the flow is cut', () => {
    const { s } = setup();
    const peak = s.matter.h;
    remove(s, at(2));
    for (let i = 0; i < 10; i++) step(s, 0.1);
    expect(s.matter.h).toBe(peak);
  });
});

describe('antimatter shortage', () => {
  const setup = (matter = 0) => {
    const s = game();
    placePath(s, row(0, 15), 'm');
    s.wellCount = matter;
    step(s, 0);
    const x = put(s, 'bigx', at(4, 2));
    built(s);
    const supply = derive(s).supply;
    return { s, x, short: (r: number) => (x.upkeep = supply / (1 - r)) };
  };
  const run = (s: GameState, t: number, events: GameEvent[] = []) => {
    for (let i = 0; i < t * 10; i++) step(s, 0.1, events);
  };

  it('slows the growth of matter', () => {
    const { s, short } = setup(10);
    short(0.5);
    run(s, 2);
    expect(s.matter.h).toBeGreaterThan(11.5);
    expect(s.matter.h).toBeLessThan(11.9);
    const lost = derive(s).gate.h - s.matter.h;
    short(0);
    run(s, 2);
    expect(derive(s).gate.h - s.matter.h).toBeCloseTo(lost);
  });

  it('rewinds, then collapses when no matter is left', () => {
    const { s, short } = setup(6000);
    short(0.5);
    const events: GameEvent[] = [];
    run(s, 60, events);
    expect(s.status).toBe('play');
    expect(s.matter.h).toBeGreaterThan(2900);
    expect(s.matter.h).toBeLessThan(3200);
    expect(s.milestones).toContain('hyaku');
    run(s, 65, events);
    expect(s.status).toBe('collapsed');
    expect(s.matter.h).toBe(0);
    expect(events.filter((e) => e.kind === 'collapse')).toHaveLength(1);
  });

  it('does not bring burned matter back by switching facilities or wiring', () => {
    const { s, short } = setup(6000);
    short(0.5);
    run(s, 10);
    const m = s.matter.h;
    short(0);
    for (let i = 0; i < 10; i++) {
      remove(s, at(5));
      step(s, 0);
      placePath(s, row(4, 6), 'm');
      step(s, 0);
    }
    expect(s.matter.h).toBeCloseTo(m);
  });

  it('counts the flow exceeding its peak', () => {
    const { s, short } = setup(6000);
    short(0.5);
    run(s, 10);
    const m = s.matter.h;
    short(0);
    s.wellCount += 1000;
    step(s, 0);
    expect(s.matter.h).toBeCloseTo(m + 1000);
  });

  it('reaches milestones after new output overtakes a previously burned amount', () => {
    const { s, short } = setup(6000);
    short(0.5);
    run(s, 10);
    const lost = s.wellCount - toNumber(s.matter);
    short(0);
    s.wellCount = 1e12;
    step(s, 0);
    expect(toNumber(s.matter)).toBeCloseTo(1e12 - lost, 2);
    expect(s.milestones).not.toContain('cho');
    s.wellCount += 1e6;
    step(s, 0);
    expect(s.milestones).toContain('cho');
  });

  it('does not collapse while nothing has been released', () => {
    const { s, short } = setup();
    remove(s, at(5));
    short(0.9);
    run(s, 10);
    expect(s.status).toBe('play');
  });

  it('stops building and research before matter burns', () => {
    const s = newGame(1, DEFAULT_TREE);
    s.unlocked.push('bigx', 'merge');
    const spot = (type: 'bigx' | 'merge') => {
      for (const k in s.terrain.cells) {
        const b = place(s, type, parseHex(k), pose());
        if (b) return b;
      }
      throw new Error('no room');
    };
    const used = spot('bigx');
    used.built = true;
    const item = spot('merge');
    builtLab(s);
    startResearch(s, 'slowburn');
    used.upkeep = derive(s).supply / 2;
    step(s, 0.1);
    const halfway = [item.progress, s.research?.[0].progress ?? 0];
    expect(Math.min(...halfway)).toBeGreaterThan(0);
    used.upkeep += derive(s).supply - derive(s).demand;
    step(s, 0.1);
    expect(derive(s).shortage).toBe(0);
    expect([item.progress, s.research?.[0].progress]).toEqual(halfway);
    used.upkeep *= 2;
    run(s, 2);
    expect(used.autoStop).toBe(true);
    expect(derive(s).surplus).toBe(0);
    expect(derive(s).shortage).toBeGreaterThan(0);
    expect([item.progress, s.research?.[0].progress]).toEqual(halfway);
    used.manualStop = true;
    used.autoStop = false;
    run(s, 1);
    expect(item.progress).toBeGreaterThan(halfway[0]);
  });

  it('is slowed by research', () => {
    const s = newGame(1, DEFAULT_TREE);
    expect(burnTime(s)).toBe(60);
    builtLab(s);
    expect(startResearch(s, 'slowburn')).toBe(true);
    run(s, 6);
    expect(burnTime(s)).toBe(70);
  });

  it('burns out in the same time at any class', () => {
    for (const v of [num(1e6), GOOGOL, GOOGOLPLEX, hyper(3, num(10)), G2, GRAHAM]) {
      const { s, x } = setup();
      remove(s, at(5));
      if (v !== GRAHAM) s.matter = v;
      else s.matter = { ...GRAHAM, n: 62 };
      step(s, 0);
      x.upkeep = derive(s).supply * 2;
      let last = s.matter;
      let t = 0;
      for (; s.status === 'play' && t < 200; t += 0.1) {
        step(s, 0.1);
        expect(cmp(s.matter, last)).toBeLessThanOrEqual(0);
        last = s.matter;
      }
      expect(t).toBeGreaterThan(115);
      expect(t).toBeLessThan(125);
    }
  });
});

describe('wiring', () => {
  it('connects along the path and reports the route in order', () => {
    const s = game();
    expect(placePath(s, row(0, 15), 'm')).toBe(15);
    expect(links(s)).toEqual(['well.0>gate.0']);
    const d = derive(s);
    expect(d.routes.get('1:0')?.map(hexKey)).toEqual(row(1, 14).map(hexKey));
    remove(s, at(7));
    expect(derive(s).linked).toBe(false);
  });

  it('builds pipes at once, for free, without joining the build queue', () => {
    const s = game();
    const b = put(s, 'bigx', at(4, 2));
    placePath(s, row(0, 15), 'm');
    expect(derive(s).linked).toBe(true);
    expect(b.built).toBe(false);
    remove(s, at(7));
    expect(s.refundPool).toBe(0);
    const bare = game();
    const c = put(bare, 'bigx', at(4, 2));
    step(s, 0.1);
    step(bare, 0.1);
    expect(b.progress).toBeGreaterThan(0);
    expect(b.progress).toBe(c.progress);
  });

  it('builds the promoted facility first, keeping the placement order otherwise', () => {
    const s = game();
    const [a, b, c] = [2, 6, 10].map((q) => put(s, 'bigx', at(q, 2)));
    const orders = [a, b, c].map((x) => x.order);
    const ids = () => buildQueue(s).map((x) => x.id);
    expect(ids()).toEqual([a.id, b.id, c.id]);
    step(s, 0.1);
    const kept = a.progress;
    expect(promoteBuild(s, a.id)).toBe(false);
    expect(promoteBuild(s, b.id)).toBe(true);
    expect(promoteBuild(s, c.id)).toBe(true);
    expect(ids()).toEqual([c.id, b.id, a.id]);
    expect([a, b, c].map((x) => x.order)).toEqual(orders);
    step(s, 0.1);
    expect(c.progress).toBeGreaterThan(0);
    expect(a.progress).toBe(kept);
    c.built = true;
    expect(promoteBuild(s, c.id)).toBe(false);
  });

  it('keeps parallel pipes apart', () => {
    const s = game();
    placePath(s, row(0, 15), 'm');
    placePath(s, row(1, 13, 1), 'm');
    placePath(s, row(1, 13, -1), 'm');
    expect(links(s)).toEqual(['well.0>gate.0']);
    expect(derive(s).badNets.size).toBe(0);
  });

  it('attaches loose ends to ports placed later, and reconnects after removal', () => {
    const s = game();
    placePath(s, row(1, 4), 'm');
    const b = put(s, 'smallx', at(5));
    placePath(s, row(6, 14), 'm');
    expect(links(s)).toEqual(['smallx.1>gate.0', 'well.0>smallx.0']);
    remove(s, b);
    expect(links(s)).toEqual([]);
    put(s, 'smallx', at(5));
    expect(links(s)).toEqual(['smallx.1>gate.0', 'well.0>smallx.0']);
  });

  it('does not join separate pipes until they are linked', () => {
    const s = game();
    placePath(s, row(1, 6), 'm');
    placePath(s, row(8, 14), 'm');
    placePipe(s, at(7), 'm');
    expect(links(s)).toEqual([]);
    linkLoose(s, at(7));
    expect(links(s)).toEqual(['well.0>gate.0']);
  });

  it('never gives a pipe more than two ends', () => {
    const s = game();
    placePath(s, row(1, 14), 'm');
    placePath(s, [at(5), at(5, 1), at(5, 2)], 'm');
    expect(s.pipes['5,0'].ends).toHaveLength(2);
    expect(s.pipes['5,1'].ends).toHaveLength(1);
    expect(links(s)).toEqual(['well.0>gate.0']);
  });

  it('marks a path between two outlets as bad', () => {
    const s = game();
    put(s, 'smallx', at(1, 2));
    put(s, 'smallx', at(5, 2), 3);
    placePath(s, row(1, 5, 2), 'm');
    expect(links(s)).toEqual([]);
    expect(built(s).badNets.size).toBe(3);
  });

  it('does not attach an outlet to another outlet by itself', () => {
    const s = game();
    put(s, 'smallx', at(1, 2));
    put(s, 'smallx', at(5, 2), 3);
    placePath(s, row(2, 4, 2), 'm');
    expect(built(s).badNets.size).toBe(0);
  });

  it('survives closed loops', () => {
    const s = game();
    const ring = [at(5, 1), at(6, 1), at(6, 2), at(5, 3), at(4, 3), at(4, 2), at(5, 1)];
    expect(placePath(s, ring, 'm')).toBe(6);
    expect(new Set(derive(s).netOf.values()).size).toBe(1);
  });

  it('works the same in every rotation', () => {
    for (let rot = 0; rot < 6; rot++) {
      const s = newGame(1);
      s.unlocked = ['splitter', 'bigx', 'smallx'];
      const p1 = neighbor(at(0), rot);
      put(s, 'splitter', p1, rot);
      const p2 = neighbor(p1, rot);
      s.terrain.cells[hexKey(p2)] = { terrain: 'plain' };
      put(s, 'smallx', p2, rot);
      expect(links(s)).toEqual(['splitter.1>smallx.0', `well.${rot}>splitter.0`]);
    }
  });

  it('shares the matter between the connected sides of the singularity', () => {
    const s = game();
    s.wellCount = 100;
    put(s, 'smallx', at(1));
    put(s, 'smallx', at(0, 1), 1);
    const d = built(s);
    expect(d.values.outputs[0].map((v) => v.h)).toEqual([50, 50, 0, 0, 0, 0]);
    remove(s, at(0, 1));
    expect(derive(s).values.outputs[0][0].h).toBe(100);
    expect(rotateBuilding(s, s.buildings[0])).toBe(false);
  });

  it('wires the diagonal unit with a single count pipe', () => {
    const s = game();
    put(s, 'splitter', at(1));
    put(s, 'burner', at(1, 1), 1);
    put(s, 'iterator', at(2));
    placePipe(s, at(1, 2), 'r');
    expect(links(s)).toEqual([
      'burner.1>iterator.2',
      'splitter.1>iterator.0',
      'splitter.2>burner.0',
      'well.0>splitter.0',
    ]);
  });

  it('splits and converges again', () => {
    const s = game();
    put(s, 'splitter', at(1));
    put(s, 'smallx', at(2));
    put(s, 'merge', at(3));
    placePath(s, [at(1), at(1, 1), at(2, 1), at(3)], 'm');
    expect(links(s)).toContain('splitter.2>merge.1');
  });

  describe('docking', () => {
    const bottle = (s: GameState, h: Hex, id = 1) => {
      const b = place(s, 'bottle', h, pose(4), id);
      if (!b) throw new Error(`bottle: ${canPlace(s, 'bottle', h, pose(4), id)}`);
      return b;
    };
    function withBottle() {
      const s = game();
      put(s, 'bigx', at(1));
      placePath(s, row(2, 15), 'm');
      built(s);
      ascend(s);
      fixLayout(s);
      s.unlocked = ['bigx', 'smallx', 'iterator', 'bottle', 'generator'];
      return s;
    }

    it('drives a reactor only while a bottle touches its dock', () => {
      const s = withBottle();
      const r = put(s, 'iterator', at(1));
      placePath(s, row(2, 15), 'm');
      built(s);
      step(s, 1);
      expect(r.count).toBe(0);
      const b = bottle(s, at(2, -1));
      expect(docksOf(s).get(r.id)).toMatchObject({ bottle: { id: b.id }, live: false });
      built(s);
      const d = step(s, 4);
      expect(r.count).toBeGreaterThan(0);
      expect(d.graph.nodes[d.nodeIds.indexOf(r.id)].bottleId).toBe(1);
      expect(d.connected.get(`${r.id}:3`)).toBe(true);
    });

    it('powers a bottle only while matter flows in', () => {
      const s = withBottle();
      s.bottles[0].size = 1;
      s.bottles[0].power = 7;
      s.wellCount = 5;
      const b = requireValue(place(s, 'bottle', at(2), pose(), 1));
      expect(built(s).breakdown.bottles).toBe(0);
      placePath(s, row(1, 1), 'm');
      expect(built(s).breakdown.bottles).toBe(7);
      s.wellCount = 0;
      expect(built(s).breakdown.bottles).toBe(0);
      s.wellCount = 5;
      b.manualStop = true;
      expect(built(s).breakdown.bottles).toBe(0);
    });

    it('turns a docked bottle into a part: no power, upkeep paid once', () => {
      const s = withBottle();
      s.bottles[0].size = 1;
      placePath(s, row(1, 1), 'm');
      const b = requireValue(place(s, 'bottle', at(2), pose(), 1));
      placePath(s, row(3, 15), 'm');
      s.wellCount = 5;
      s.bottles[0].power = 7;
      b.upkeep = 3;
      expect(built(s).breakdown.bottles).toBe(7);
      const before = built(s).demand;
      const r = put(s, 'iterator', at(1, 1));
      expect(derive(s).projectedDemand).toBeCloseTo(before + r.upkeep + 7);
      const d = built(s);
      expect(d.breakdown.bottles).toBe(0);
      expect(upkeepOf(s, b)).toBe(0);
      expect(d.demand).toBeCloseTo(before + r.upkeep);
      b.manualStop = true;
      expect(docksOf(s).get(r.id)?.live).toBe(false);
    });

    it('closes the ports of a docked bottle', () => {
      const s = withBottle();
      s.bottles[0].size = 1;
      placePath(s, row(1, 1), 'm');
      const b = requireValue(place(s, 'bottle', at(2), pose(), 1));
      placePath(s, row(3, 15), 'm');
      built(s);
      expect(derive(s).linked).toBe(true);
      expect(derive(s).closed.size).toBe(0);
      const pos = at(1, 1);
      const [spot] = placingDocks(s, 'iterator', pos, pose(), null);
      expect(spot).toMatchObject({ state: 'hit', bottle: { id: b.id } });
      expect(placedCut(s, spot)).toBe(true);
      const r = put(s, 'iterator', pos);
      expect(derive(s).linked).toBe(true);
      r.progress = r.cost;
      const events: GameEvent[] = [];
      step(s, 0.1, events);
      const d = derive(s);
      expect(r.built).toBe(true);
      expect(events.some((e) => e.text.includes('口が閉じた'))).toBe(true);
      expect(d.linked).toBe(false);
      expect([...d.closed]).toEqual([
        [`${b.id}:0`, true],
        [`${b.id}:1`, true],
      ]);
      expect(d.connected.get(`${b.id}:0`)).toBeFalsy();
      remove(s, r);
      expect(derive(s).linked).toBe(true);
    });

    it('reports a cut only on pipes joined to a closed port', () => {
      const s = withBottle();
      s.bottles[0].size = 1;
      const b = requireValue(place(s, 'bottle', at(3, -1), pose(), 1));
      put(s, 'iterator', at(2));
      placePath(
        s,
        [...row(1, 1), at(1, -1), at(2, -2), at(3, -2), at(4, -2), at(4, -1), at(4)],
        'm',
      );
      put(s, 'smallx', at(5));
      placePath(s, [at(4), at(5)], 'm');
      placePath(s, row(6, 15), 'm');
      const d = built(s);
      expect(d.docks.size).toBe(1);
      expect([...d.closed]).toEqual([
        [`${b.id}:0`, false],
        [`${b.id}:1`, false],
      ]);
      expect(d.linked).toBe(true);
      expect(pipeFlow(s, d, at(4, -1))).toMatchObject({ cut: false });
      expect(pipeFlow(s, d, at(4, -1)).flow).not.toBeNull();
    });

    it('lets one bottle drive only the reactor placed first', () => {
      const s = withBottle();
      const r1 = put(s, 'iterator', at(1, 2));
      const b = bottle(s, at(2, 1));
      const r2 = put(s, 'iterator', at(4, -1), 3);
      built(s);
      expect([...docksOf(s)].map(([id, k]) => [id, k.bottle.id])).toEqual([[r1.id, b.id]]);
      remove(s, r1);
      expect(docksOf(s).get(r2.id)?.bottle).toBe(b);
    });

    it('works with a dock in every rotation', () => {
      for (let i = 0; i < 12; i++) {
        const [rot, mirror] = [i % 6, i >= 6];
        const s = withBottle();
        const r = put(s, 'iterator', at(6, 1), rot, mirror);
        const front = neighbor(at(6, 1), turn((mirror ? 1 : 5) + rot, 0));
        const turns = [0, 1, 2, 3, 4, 5].filter((t) => !canPlace(s, 'bottle', front, pose(t), 1));
        expect(turns.length).toBeGreaterThan(0);
        place(s, 'bottle', front, pose(turns[0]), 1);
        built(s);
        expect(docksOf(s).get(r.id)?.live).toBe(true);
      }
    });

    it('shows where a bottle would dock', () => {
      const s = withBottle();
      const spots = (h: Hex | null) =>
        placingDocks(s, 'bottle', h, pose(4), 1).map((x) => [x.reactor.id, x.state]);
      expect(spots(null)).toEqual([]);
      const r = put(s, 'iterator', at(1));
      expect(emptyDock(s, r)).toMatchObject({ cell: at(2, -1), state: 'open' });
      expect(spots(null)).toEqual([[r.id, 'open']]);
      expect(spots(at(8))).toEqual([[r.id, 'open']]);
      expect(spots(at(2, -1))).toEqual([[r.id, 'hit']]);
      expect(s.buildings).not.toContainEqual(expect.objectContaining({ type: 'bottle' }));
      bottle(s, at(2, -1));
      expect(emptyDock(s, r)).toBeNull();
      expect(spots(at(8))).toEqual([]);
    });

    it('hides blocked docks from bottles but shows them on reactors', () => {
      const s = withBottle();
      const r = put(s, 'iterator', at(1));
      put(s, 'smallx', at(2, -1));
      expect(emptyDock(s, r)?.state).toBe('blocked');
      expect(placingDocks(s, 'bottle', at(8), pose(), 1)).toEqual([]);
    });

    it('previews the dock of the reactor being placed', () => {
      const s = withBottle();
      const spot = (h: Hex, rot = 0) => placingDocks(s, 'iterator', h, pose(rot), null)[0];
      expect(spot(at(1))).toMatchObject({ cell: at(2, -1), state: 'open' });
      const b = bottle(s, at(2, -1));
      expect(spot(at(1))).toMatchObject({ state: 'hit', bottle: { id: b.id } });
      expect(placingDocks(s, 'smallx', at(1), pose(), null)).toEqual([]);
    });

    it('does not preview a bottle that another reactor uses', () => {
      const s = withBottle();
      const spot = () => placingDocks(s, 'iterator', at(4, -1), pose(3), null)[0];
      const b = bottle(s, at(2, 1));
      expect(spot()).toMatchObject({ state: 'hit', bottle: { id: b.id } });
      put(s, 'iterator', at(1, 2));
      expect(spot()).toMatchObject({ state: 'blocked', bottle: null });
    });

    it('doubles the price for every bottle placed, whichever it is', () => {
      const s = withBottle();
      const { build } = costOf(s, 'bottle', 1);
      s.bottles.push({ ...s.bottles[0], id: 2 });
      bottle(s, at(5, -1), 2);
      expect(costOf(s, 'bottle', 1).build).toBeCloseTo(build * 2);
    });
  });

  it('keeps the circuit in the bottle', () => {
    const s = game();
    put(s, 'bigx', at(1));
    placePath(s, row(2, 15), 'm');
    built(s);
    const b = makeBottle(s, true);
    expect(b.law).toMatchObject({ kind: 'shift' });
    expect(b.area).toBe(2 + 3 + 12);
    expect(b.pipes.every((p) => p.ends.length === 2)).toBe(true);
  });

  it.each([false, true])(
    'preserves flow through unfinished buildings when bottling (sub=%s)',
    (sub) => {
      const s = game();
      s.wellCount = 1000;
      put(s, 'bigx', at(1));
      placePath(s, row(3, 15), 'm');
      built(s);
      const expected = makeBottle(s, sub).law;
      const unfinished = put(s, 'bigx', at(3));
      expect(unfinished.built).toBe(false);
      const before = derive(s);
      expect(cmp(before.values.gate, num(0))).toBeGreaterThan(0);

      const bottle = ascend(s, sub);

      expect(bottle.law).toEqual(expected);
      expect(bottle.graph.nodes).toContainEqual(
        expect.objectContaining({ type: 'bigx', active: false }),
      );
    },
  );
});
