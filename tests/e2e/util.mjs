export function strip() {
  const s = window.game.s;
  const gate = { q: 15, r: 0 };
  const cells = {};
  for (let r = -4; r <= 4; r++)
    for (let q = 0; q <= 15; q++) cells[`${q},${r}`] = { terrain: 'plain' };
  s.terrain = { shape: 'continent', cells, gate };
  for (const b of s.buildings) {
    if (b.type === 'well') Object.assign(b, { q: 0, r: 0, rot: 0 });
    if (b.type === 'gate') Object.assign(b, { ...gate, rot: 0 });
  }
}

export function finish() {
  const s = window.game.s;
  for (const b of s.buildings) {
    b.built = true;
    b.progress = b.cost;
  }
}

export async function waitForBuildingVisuals(page) {
  await page.waitForFunction(() => {
    const { s, view } = window.game;
    return (
      view.terrain === s.terrain &&
      s.buildings.every((building) => view.buildingVisualsById.has(building.id))
    );
  });
}

export async function waitForAscension(page) {
  await page.waitForFunction(() => {
    const { s, view } = window.game;
    return s.bottles.length === 1 && !view.shelfLock;
  });
}
