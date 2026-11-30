// ブラウザの中で動かす。地形をまっすぐな帯に差し替え、特異点と具現化装置を両端に置く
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

// 建設をすべて終わらせる
export function finish() {
  const s = window.game.s;
  for (const b of s.buildings) {
    b.built = true;
    b.progress = b.cost;
  }
  for (const p of Object.values(s.pipes)) p.built = true;
}
