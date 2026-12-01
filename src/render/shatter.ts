// 崩壊：浮遊岩がマスごとに割れ、上に載ったものごと縁から順に落ちていく
import * as THREE from 'three';
import { type Hex, hexKey, xyToHex } from '../core/hex';
import { centroid, rockChunks, topGeometry } from './island';

const CRACK = 1; // 割れ目が光ってから、縁が落ち始めるまで（秒）
const SPREAD = 2.2; // 縁から特異点まで、崩れが届くのにかかる時間（秒）
const GRAVITY = 8;

interface Piece {
  group: THREE.Group;
  home: THREE.Vector3;
  at: number; // 落ち始める時刻（秒）
  vel: THREE.Vector3;
  spin: THREE.Vector3;
}

const rand = (x: number) => (Math.random() - 0.5) * 2 * x;

export class Shatter {
  private pieces: Piece[];
  private pieceOf = new Map<string, Piece>();

  // footprints は設備の占めるマス。同じ設備の下のマスは割れずに一緒に落ちる
  constructor(
    cells: Hex[],
    footprints: Hex[][],
    root: THREE.Object3D,
    rockMat: THREE.Material,
    topMat: THREE.Material,
  ) {
    const taken = new Set(footprints.flat().map(hexKey));
    const groups = [...footprints, ...cells.filter((h) => !taken.has(hexKey(h))).map((h) => [h])];
    const rocks = rockChunks(cells, groups);
    const far = Math.max(...cells.map((h) => Math.hypot(...centroid([h]))));
    this.pieces = groups.map((g, i) => {
      const [x, z] = centroid(g);
      const home = new THREE.Vector3(x, -0.5, z);
      const group = new THREE.Group();
      group.position.copy(home);
      for (const m of [new THREE.Mesh(rocks[i], rockMat), new THREE.Mesh(topGeometry(g), topMat)]) {
        m.position.copy(home).negate();
        group.add(m);
      }
      root.add(group);
      const r = Math.hypot(x, z);
      const out = r > 0 ? (0.6 + Math.random() * 0.8) / r : 0;
      const piece: Piece = {
        group,
        home,
        at: CRACK + SPREAD * (1 - r / Math.max(1, far)) + Math.random() * 0.35,
        vel: new THREE.Vector3(x * out + rand(0.4), Math.random() * 0.5, z * out + rand(0.4)),
        spin: new THREE.Vector3(rand(1.4), rand(0.6), rand(1.4)),
      };
      for (const h of g) this.pieceOf.set(hexKey(h), piece);
      return piece;
    });
  }

  // 岩に載っているものを、足元のかけらに固定する
  carry(parts: THREE.Object3D[]) {
    for (const o of parts)
      this.pieceOf.get(hexKey(xyToHex(o.position.x, o.position.z)))?.group.attach(o);
  }

  // マスが落ち始める時刻
  fallTime(h: Hex): number {
    return this.pieceOf.get(hexKey(h))?.at ?? 0;
  }

  update(T: number, dt: number) {
    for (const p of this.pieces) {
      if (T < p.at) {
        // 落ちる前に、少しずつ大きく震える
        const a = 0.05 * Math.max(0, 1 - (p.at - T) / 0.6);
        p.group.position.copy(p.home).add(new THREE.Vector3(rand(a), rand(a), rand(a)));
        continue;
      }
      p.vel.y -= GRAVITY * dt;
      p.group.position.addScaledVector(p.vel, dt);
      p.group.rotation.x += p.spin.x * dt;
      p.group.rotation.y += p.spin.y * dt;
      p.group.rotation.z += p.spin.z * dt;
    }
  }
}
