import * as THREE from 'three';
import { type Hex, hexKey, xyToHex } from '../core/hex';
import { centroid, rockChunks, topGeometry } from './island';
import { diskTexture } from './textures';

const CRACK_GLOW_SECONDS = 1;
const DETACH_SPREAD_SECONDS = 1.6;

interface Piece {
  group: THREE.Group;
  home: THREE.Vector3;
  initialRadius: number;
  initialAngle: number;
  angleRadians: number;
  detachAtSeconds: number;
  durationSeconds: number;
  spin: THREE.Vector3;
}

const rand = (x: number) => (Math.random() - 0.5) * 2 * x;

export class Vortex {
  private pieces: Piece[];
  private pieceOf = new Map<string, Piece>();
  private swirl: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; // 天体のまわりに開く光の渦
  private far: number;
  readonly end: number; // すべてが吸い込まれ終わる時刻

  constructor(
    cells: Hex[],
    footprints: Hex[][],
    root: THREE.Object3D,
    rockMaterial: THREE.Material,
    topMaterial: THREE.Material,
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
      for (const m of [
        new THREE.Mesh(rocks[i], rockMaterial),
        new THREE.Mesh(topGeometry(g), topMaterial),
      ]) {
        m.position.copy(home).negate();
        group.add(m);
      }
      root.add(group);
      const initialRadius = Math.hypot(x, z);
      const initialAngle = Math.atan2(z, x);
      const k = initialRadius / far;
      const piece: Piece = {
        group,
        home,
        initialRadius,
        initialAngle,
        angleRadians: initialAngle,
        detachAtSeconds: CRACK_GLOW_SECONDS + DETACH_SPREAD_SECONDS * k + Math.random() * 0.2,
        durationSeconds: 1.2 + 1.2 * k + Math.random() * 0.2,
        spin: new THREE.Vector3(rand(2.5), 0, rand(2.5)),
      };
      for (const h of g) this.pieceOf.set(hexKey(h), piece);
      return piece;
    });
    this.end = Math.max(
      CRACK_GLOW_SECONDS + 1,
      ...this.pieces.map((p) => p.detachAtSeconds + p.durationSeconds),
    );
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

  carry(parts: THREE.Object3D[]) {
    for (const o of parts)
      this.pieceOf.get(hexKey(xyToHex(o.position.x, o.position.z)))?.group.attach(o);
  }

  startTime(h: Hex): number {
    return this.pieceOf.get(hexKey(h))?.detachAtSeconds ?? 0;
  }

  update(T: number, dt: number, top: number) {
    const { end } = this;
    const open = THREE.MathUtils.smoothstep(T, CRACK_GLOW_SECONDS, CRACK_GLOW_SECONDS + 1.5);
    const close = THREE.MathUtils.smoothstep(T, end - 1.2, end);
    const swirl = this.swirl;
    swirl.position.y = top;
    swirl.rotation.z -= dt * (1 + 5 * open + 6 * close);
    swirl.scale.setScalar(Math.max(1e-3, this.far * (0.1 + 0.5 * open) * (1 - close)));
    swirl.material.opacity = open * (1 - close ** 3);
    swirl.visible = T < end;
    for (const p of this.pieces) {
      const g = p.group;
      if (T < p.detachAtSeconds) {
        const s = 0.05 * Math.max(0, 1 - (p.detachAtSeconds - T) / 0.6);
        g.position.copy(p.home).add(new THREE.Vector3(rand(s), rand(s), rand(s)));
        continue;
      }
      const u = Math.min(1, (T - p.detachAtSeconds) / p.durationSeconds);
      if (u >= 1) {
        g.visible = false;
        continue;
      }
      const r = p.initialRadius * (1 - u ** 1.8);
      const ramp = Math.min(1, (T - p.detachAtSeconds) / 0.4);
      p.angleRadians += dt * ramp * (0.6 + 1.6 / (r + 0.3));
      g.position.set(
        Math.cos(p.angleRadians) * r,
        THREE.MathUtils.lerp(p.home.y, top, u ** 1.3),
        Math.sin(p.angleRadians) * r,
      );
      g.rotation.set(p.spin.x * u, p.initialAngle - p.angleRadians, p.spin.z * u);
      g.scale.setScalar(Math.max(1e-3, (1 - u) ** 0.7));
    }
  }
}
