// 崩壊：天体（特異点）が原点へ降りてくる。浮遊岩はマスごとに剥がれ、上に載ったものごと渦を巻いて天体へ吸い込まれる
import * as THREE from 'three';
import { type Hex, hexKey, xyToHex } from '../core/hex';
import { centroid, rockChunks, topGeometry } from './island';
import { diskTexture } from './textures';

const CRACK = 1; // 割れ目が光ってから、内側が剥がれ始めるまで（秒）
const SPREAD = 1.6; // 天体の真下から縁まで、剥がれが届くのにかかる時間（秒）

interface Piece {
  group: THREE.Group;
  home: THREE.Vector3;
  r0: number;
  a0: number;
  a: number; // 今の向き（原点から見た角度）
  at: number; // 剥がれ始める時刻（秒）
  dur: number; // 剥がれてから消えるまで（秒）
  spin: THREE.Vector3;
}

const rand = (x: number) => (Math.random() - 0.5) * 2 * x;

export class Vortex {
  private pieces: Piece[];
  private pieceOf = new Map<string, Piece>();
  private swirl: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; // 天体のまわりに開く光の渦
  private far: number;
  readonly end: number; // すべてが吸い込まれ終わる時刻

  // footprints は設備の占めるマス。同じ設備の下のマスは割れずに一緒に吸い込まれる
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
    const far = Math.max(1, ...cells.map((h) => Math.hypot(...centroid([h]))));
    this.far = far;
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
      const r0 = Math.hypot(x, z);
      const a0 = Math.atan2(z, x);
      const k = r0 / far;
      const piece: Piece = {
        group,
        home,
        r0,
        a0,
        a: a0,
        at: CRACK + SPREAD * k + Math.random() * 0.2,
        dur: 1.2 + 1.2 * k + Math.random() * 0.2,
        spin: new THREE.Vector3(rand(2.5), 0, rand(2.5)),
      };
      for (const h of g) this.pieceOf.set(hexKey(h), piece);
      return piece;
    });
    this.end = Math.max(CRACK + 1, ...this.pieces.map((p) => p.at + p.dur));
    this.swirl = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.MeshBasicMaterial({
        map: diskTexture('rgba(210,180,255,0.9)', 'rgba(90,40,200,0.55)'),
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.swirl.rotation.x = -Math.PI / 2;
    this.swirl.scale.setScalar(1e-3);
    root.add(this.swirl);
  }

  // 岩に載っているものを、足元のかけらに固定する
  carry(parts: THREE.Object3D[]) {
    for (const o of parts)
      this.pieceOf.get(hexKey(xyToHex(o.position.x, o.position.z)))?.group.attach(o);
  }

  // マスが剥がれ始める時刻
  startTime(h: Hex): number {
    return this.pieceOf.get(hexKey(h))?.at ?? 0;
  }

  // top は今の天体の高さ（root から見て）。天体は原点の真上にあり、降りてくる
  update(T: number, dt: number, top: number) {
    // 光の渦：天体のまわりに開いて広がり、速さを増しながら回り、最後は一点に縮んで消える
    const { end } = this;
    const open = THREE.MathUtils.smoothstep(T, CRACK, CRACK + 1.5);
    const close = THREE.MathUtils.smoothstep(T, end - 1.2, end);
    const sw = this.swirl;
    sw.position.y = top;
    sw.rotation.z -= dt * (1 + 5 * open + 6 * close);
    sw.scale.setScalar(Math.max(1e-3, this.far * (0.1 + 0.5 * open) * (1 - close)));
    sw.material.opacity = open * (1 - close ** 3);
    sw.visible = T < end;
    for (const p of this.pieces) {
      const g = p.group;
      if (T < p.at) {
        // 剥がれる前に、少しずつ大きく震える
        const s = 0.05 * Math.max(0, 1 - (p.at - T) / 0.6);
        g.position.copy(p.home).add(new THREE.Vector3(rand(s), rand(s), rand(s)));
        continue;
      }
      const u = Math.min(1, (T - p.at) / p.dur);
      if (u >= 1) {
        g.visible = false;
        continue;
      }
      // 先に浮き上がり、天体に近づくにつれて渦の芯へ寄る（漏斗のように）。寄るほど速く回る
      const r = p.r0 * (1 - u ** 1.8);
      const ramp = Math.min(1, (T - p.at) / 0.4);
      p.a += dt * ramp * (0.6 + 1.6 / (r + 0.3));
      g.position.set(
        Math.cos(p.a) * r,
        THREE.MathUtils.lerp(p.home.y, top, u ** 1.3),
        Math.sin(p.a) * r,
      );
      // 公転に合わせて向きを変え、転がりながら縮んで消える
      g.rotation.set(p.spin.x * u, p.a0 - p.a, p.spin.z * u);
      g.scale.setScalar(Math.max(1e-3, (1 - u) ** 0.7));
    }
  }
}
