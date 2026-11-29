// 雲海の下に降り積もって育つ世界。
// 段階ごとに作り替えるのではなく、1つの世界に要素が連続的に育ち、規模が大きくなるとカメラが引くように縮んでいく。
//   p（0〜12）: 0 粒子 → 1 塵 → 2 大地 → 3 岩 → 4 村 → 5 都市 → 6 山脈 → 7 大陸と海 → 8 惑星 → 9 恒星系 → 10 銀河 → 11 宇宙
import * as THREE from 'three';
import { glowTexture } from './textures';

export const STAGE_NAMES = [
  '粒子',
  '塵',
  '大地',
  '岩',
  '家と村',
  '都市',
  '山脈',
  '大陸',
  '惑星',
  '恒星系',
  '銀河',
  '宇宙',
];

const R = 80; // 惑星の半径（地表の頂点が原点）

let seedA = 1;
function rnd() {
  seedA = (seedA * 16807) % 2147483647;
  return seedA / 2147483647;
}

// a〜b の間で 0→1 になるなめらかな段差
function sm(p: number, a: number, b: number): number {
  const t = Math.max(0, Math.min(1, (p - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

const glow = glowTexture();

// 地表の点：原点のまわり (x, z) を、半径 R の球面の上に乗せる
function onSurface(x: number, z: number, lift = 0): { p: THREE.Vector3; n: THREE.Vector3 } {
  const n = new THREE.Vector3(x, R, z).normalize();
  return {
    p: n
      .clone()
      .multiplyScalar(R + lift)
      .add(new THREE.Vector3(0, -R, 0)),
    n,
  };
}

function planetTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#1d4a80';
  g.fillRect(0, 0, 1024, 512);
  seedA = 4242;
  for (let k = 0; k < 9; k++) {
    const cx = rnd() * 1024;
    const cy = 90 + rnd() * 330;
    const blobs = 30 + Math.floor(rnd() * 40);
    for (let i = 0; i < blobs; i++) {
      const x = cx + (rnd() - 0.5) * 260;
      const y = cy + (rnd() - 0.5) * 130;
      const r = 12 + rnd() * 40;
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      const green = 90 + rnd() * 50;
      grd.addColorStop(0, `rgba(${60 + rnd() * 40},${green},${40 + rnd() * 20},1)`);
      grd.addColorStop(1, `rgba(${70},${green - 20},${40},0)`);
      g.fillStyle = grd;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  }
  // 極の氷
  const ice = g.createLinearGradient(0, 0, 0, 512);
  ice.addColorStop(0, 'rgba(240,250,255,0.9)');
  ice.addColorStop(0.07, 'rgba(240,250,255,0)');
  ice.addColorStop(0.93, 'rgba(240,250,255,0)');
  ice.addColorStop(1, 'rgba(240,250,255,0.9)');
  g.fillStyle = ice;
  g.fillRect(0, 0, 1024, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Grower {
  mesh: THREE.InstancedMesh;
  items: { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3; t: number }[];
  a: number;
  b: number;
  mode: 'scale' | 'rise';
}

export class WorldView {
  group = new THREE.Group();
  private surface = new THREE.Group(); // 惑星と地表のもの
  private dust: THREE.Points;
  private dustMat: THREE.PointsMaterial;
  private planet: THREE.Mesh;
  private planetMat: THREE.MeshStandardMaterial;
  private sea: THREE.Mesh;
  private seaMat: THREE.MeshStandardMaterial;
  private atmo: THREE.Mesh;
  private moon: THREE.Mesh;
  private growers: Grower[] = [];
  private system = new THREE.Group(); // 恒星系
  private sunMat: THREE.SpriteMaterial;
  private orbitMats: THREE.Material[] = [];
  private galaxy: THREE.Points;
  private universe: THREE.Points;
  private hue = 0;
  p = 0; // 表示している進み具合（目標に向かってなめらかに追う）
  private spin = 0;

  constructor() {
    // 粒子と塵：降り積もって地表になる
    seedA = 11;
    const n = 2600;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const r = Math.sqrt(rnd()) * 42;
      const a = rnd() * Math.PI * 2;
      pos.set([Math.cos(a) * r, 0.5 + rnd() * 16, Math.sin(a) * r], i * 3);
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.dustMat = new THREE.PointsMaterial({
      size: 0.8,
      map: glow,
      color: 0xffd38a,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dust = new THREE.Points(dg, this.dustMat);

    // 惑星（最初は地表の一部だけが見える）
    this.planetMat = new THREE.MeshStandardMaterial({
      color: 0x5a4636,
      roughness: 0.95,
      transparent: true,
      opacity: 0,
    });
    this.planet = new THREE.Mesh(new THREE.SphereGeometry(R, 96, 64), this.planetMat);
    this.planet.position.y = -R;
    // 大陸と海の層：地表の上にフェードインする
    this.seaMat = new THREE.MeshStandardMaterial({
      map: planetTexture(),
      roughness: 0.6,
      metalness: 0.05,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.sea = new THREE.Mesh(new THREE.SphereGeometry(R + 0.08, 96, 64), this.seaMat);
    this.sea.position.y = -R;
    this.atmo = new THREE.Mesh(
      new THREE.SphereGeometry(R * 1.06, 64, 32),
      new THREE.MeshBasicMaterial({
        color: 0x88ccff,
        transparent: true,
        opacity: 0,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    );
    this.atmo.position.y = -R;
    this.moon = new THREE.Mesh(
      new THREE.SphereGeometry(R * 0.22, 32, 16),
      new THREE.MeshStandardMaterial({ color: 0xaaaaaa, transparent: true, opacity: 0 }),
    );
    this.moon.position.set(R * 2.2, -R * 0.6, R * 0.6);
    this.surface.add(this.planet, this.sea, this.atmo, this.moon, this.dust);

    // 地表に増えていくもの
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x8a7a66,
      roughness: 0.9,
      flatShading: true,
    });
    this.addGrower(new THREE.DodecahedronGeometry(0.6, 0), rockMat, 320, 1.9, 3.9, 'scale', () => {
      const r = 3 + Math.sqrt(rnd()) * 36;
      const a = rnd() * Math.PI * 2;
      const big = 0.4 + rnd() ** 2 * 3;
      return {
        x: Math.cos(a) * r,
        z: Math.sin(a) * r,
        s: new THREE.Vector3(big, big * (0.5 + rnd() * 0.6), big),
        lift: 0,
      };
    });
    const wall = new THREE.MeshStandardMaterial({
      color: 0xd8c8a8,
      emissive: 0xffaa55,
      emissiveIntensity: 0.25,
    });
    this.addGrower(new THREE.BoxGeometry(1, 0.8, 1), wall, 140, 3.9, 5, 'scale', () => {
      const r = 2 + Math.sqrt(rnd()) * 14;
      const a = rnd() * Math.PI * 2;
      return { x: Math.cos(a) * r, z: Math.sin(a) * r, s: new THREE.Vector3(1, 1, 1), lift: 0.4 };
    });
    const tower = new THREE.MeshStandardMaterial({
      color: 0x4a5060,
      emissive: 0xffd080,
      emissiveIntensity: 0.3,
      roughness: 0.6,
    });
    this.addGrower(new THREE.BoxGeometry(1, 1, 1), tower, 220, 4.9, 6, 'rise', (i) => {
      const gx = (i % 15) - 7;
      const gz = Math.floor(i / 15) - 7;
      const d = Math.hypot(gx, gz);
      const h = Math.max(0.6, 9 - d) * (0.4 + rnd());
      return { x: gx * 1.5 + 0.3, z: gz * 1.5 + 0.3, s: new THREE.Vector3(1.05, h, 1.05), lift: 0 };
    });
    const mount = new THREE.MeshStandardMaterial({ color: 0x6a6a70, flatShading: true });
    this.addGrower(new THREE.ConeGeometry(3, 6, 5), mount, 70, 5.9, 7, 'rise', () => {
      const r = 18 + rnd() * 26;
      const a = rnd() * Math.PI * 2;
      return {
        x: Math.cos(a) * r,
        z: Math.sin(a) * r,
        s: new THREE.Vector3(0.6 + rnd() * 0.8, 0.4 + rnd() * 0.9, 0.6 + rnd() * 0.8),
        lift: 0,
      };
    });

    // 恒星系：惑星は軌道の上にあり、引いていくと太陽が見えてくる
    this.sunMat = new THREE.SpriteMaterial({
      map: glow,
      color: 0xffcc66,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sun = new THREE.Sprite(this.sunMat);
    sun.scale.setScalar(R * 6);
    this.system.add(sun);
    seedA = 77;
    for (let i = 0; i < 6; i++) {
      const rr = R * (3 + i * 2.2);
      const m = new THREE.MeshBasicMaterial({ color: 0x9a90c0, transparent: true, opacity: 0 });
      this.orbitMats.push(m);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(rr, R * 0.02, 4, 160), m);
      ring.rotation.x = Math.PI / 2;
      this.system.add(ring);
      if (i !== 1) {
        const pm = new THREE.MeshStandardMaterial({
          color: new THREE.Color().setHSL(rnd(), 0.5, 0.55),
          transparent: true,
          opacity: 0,
        });
        this.orbitMats.push(pm);
        const pl = new THREE.Mesh(new THREE.SphereGeometry(R * (0.4 + rnd() * 0.9), 24, 16), pm);
        const a = rnd() * 6.28;
        pl.position.set(Math.cos(a) * rr, 0, Math.sin(a) * rr);
        this.system.add(pl);
      }
    }

    // 銀河と宇宙
    this.galaxy = this.makeGalaxy();
    this.universe = this.makeUniverse();
    this.group.add(this.surface, this.system, this.galaxy, this.universe);
    this.apply(0, 0);
  }

  private addGrower(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    n: number,
    a: number,
    b: number,
    mode: 'scale' | 'rise',
    f: (i: number) => { x: number; z: number; s: THREE.Vector3; lift: number },
  ) {
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.frustumCulled = false;
    const items: Grower['items'] = [];
    for (let i = 0; i < n; i++) {
      const it = f(i);
      const { p, n: nn } = onSurface(it.x, it.z, it.lift);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), nn);
      q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28));
      items.push({ p, q, s: it.s, t: rnd() });
    }
    // 内側から先に育つように、しきい値を距離順に並べ替える
    const order = items
      .map((it, i) => [it.p.x * it.p.x + it.p.z * it.p.z + Math.random() * 40, i])
      .sort((x, y) => x[0] - y[0]);
    order.forEach(([, i], k) => {
      items[i].t = k / n;
    });
    this.growers.push({ mesh, items, a, b, mode });
    this.surface.add(mesh);
  }

  private makeGalaxy(): THREE.Points {
    seedA = 99;
    const n = 7000;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const arm = i % 3;
      const t = rnd();
      const r = t * 40;
      const a = arm * ((Math.PI * 2) / 3) + t * 5 + (rnd() - 0.5) * 0.5;
      pos.set([Math.cos(a) * r, (rnd() - 0.5) * (3 - t * 2), Math.sin(a) * r], i * 3);
      c.setHSL(0.6 + rnd() * 0.15, 0.5, 0.55 + rnd() * 0.35);
      col.set([c.r, c.g, c.b], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return new THREE.Points(
      g,
      new THREE.PointsMaterial({
        size: 0.9,
        map: glow,
        vertexColors: true,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
  }

  private makeUniverse(): THREE.Points {
    seedA = 123;
    const n = 7000;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      // 泡の壁に沿って銀河が並ぶ
      const v = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
      const cell = Math.floor(rnd() * 14);
      const rr = 12 + cell * 2 + rnd() ** 3 * 6;
      pos.set([v.x * rr, v.y * rr * 0.7, v.z * rr], i * 3);
      c.setHSL(0.85 + rnd() * 0.2, 0.5, 0.55 + rnd() * 0.3);
      col.set([c.r, c.g, c.b], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return new THREE.Points(
      g,
      new THREE.PointsMaterial({
        size: 0.8,
        map: glow,
        vertexColors: true,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
  }

  // target: 0〜12 の進み具合。値が下がれば世界も逆にたどって崩れていく。
  update(target: number, hue: number, dt: number, paused: boolean) {
    // 層が変わったとき（宇宙がひと粒になった）は、はじめからやり直す
    if (Math.abs(target - this.p) > 6) this.p = target > this.p ? 0 : target;
    this.p += (target - this.p) * Math.min(1, dt * 1.2);
    if (!paused) this.spin += dt;
    this.apply(this.p, hue);
  }

  private apply(p: number, hue: number) {
    if (hue !== this.hue) {
      this.hue = hue;
      this.dustMat.color.setHex(0xffd38a).offsetHSL(hue, 0, 0);
    }
    // 粒子が降りて塵になり、塵が積もって大地になる
    const settle = sm(p, 0.6, 2.3);
    this.dust.scale.set(1, Math.max(0.03, 1 - settle), 1);
    this.dust.rotation.y = this.spin * 0.03;
    this.dustMat.opacity = (0.35 + sm(p, 0, 1) * 0.65) * (1 - sm(p, 2.2, 3.2));
    this.dustMat.size = 0.6 + sm(p, 0.5, 1.5) * 0.4;
    this.dust.visible = this.dustMat.opacity > 0.01;
    this.planetMat.opacity = sm(p, 1.2, 2.4);
    const opaque = this.planetMat.opacity > 0.999;
    if (this.planetMat.transparent === opaque) {
      this.planetMat.transparent = !opaque;
      this.planetMat.needsUpdate = true;
    }
    this.planet.visible = this.planetMat.opacity > 0.01;
    // 土の色 → 緑の大地 → 大陸と海
    const life = sm(p, 3, 5.5);
    this.planetMat.color
      .setRGB(0.35 - 0.1 * life, 0.27 + 0.13 * life, 0.21 - 0.02 * life)
      .offsetHSL(hue, 0, 0);
    this.seaMat.opacity = sm(p, 6.4, 7.6);
    this.sea.visible = this.seaMat.opacity > 0.01;
    // 地表に増えていくもの（引いて惑星になると見えなくなる）
    const o = new THREE.Object3D();
    const fade = 1 - sm(p, 6.9, 8.1);
    for (const g of this.growers) {
      const prog = sm(p, g.a, g.b) * fade;
      let n = 0;
      for (const it of g.items) {
        const k = Math.max(0, Math.min(1, (prog - it.t) * 6));
        if (k <= 0) continue;
        o.position.copy(it.p);
        o.quaternion.copy(it.q);
        if (g.mode === 'scale') o.scale.copy(it.s).multiplyScalar(k);
        else o.scale.set(it.s.x, it.s.y * k, it.s.z);
        if (g.mode === 'rise')
          o.position.add(
            new THREE.Vector3(
              0,
              it.s.y * k * (g.mesh.geometry.type === 'ConeGeometry' ? 3 : 0.5),
              0,
            ).applyQuaternion(it.q),
          );
        o.updateMatrix();
        g.mesh.setMatrixAt(n++, o.matrix);
      }
      g.mesh.count = n;
      g.mesh.instanceMatrix.needsUpdate = true;
      g.mesh.visible = n > 0;
    }
    // 引いていく：大陸 → 惑星 → 恒星系 → 銀河 → 宇宙
    // z は対数で表したカメラの引き具合。1 引くごとにおよそ 1/4 になる
    const z = sm(p, 7, 8.6) * 1.6 + sm(p, 8.6, 10) * 2.2 + sm(p, 10, 11) * 2.2 + sm(p, 11, 12) * 2;
    const scale = 0.25 ** z;
    // 惑星の中心が、引くほど画面の中央（原点の少し上）に来る
    const centerUp = sm(p, 7, 8.6);
    this.surface.scale.setScalar(scale);
    this.surface.position.y = R * scale * centerUp + 4 * centerUp;
    this.surface.rotation.y = this.spin * 0.02 * centerUp;
    (this.atmo.material as THREE.MeshBasicMaterial).opacity = sm(p, 7.6, 8.4) * 0.18;
    (this.moon.material as THREE.MeshStandardMaterial).opacity = sm(p, 7.8, 8.6);
    this.moon.visible = (this.moon.material as THREE.MeshStandardMaterial).opacity > 0.01;
    // 恒星系：惑星は内側から3番目の軌道の上
    const sys = sm(p, 8.6, 9.6);
    this.system.visible = sys > 0.01 && p < 11.2;
    const orbit = R * 7.4;
    this.system.scale.setScalar(scale);
    this.system.position.set(-orbit * scale, this.surface.position.y, 0);
    this.sunMat.opacity = sys * (1 - sm(p, 10.6, 11.2));
    for (const m of this.orbitMats)
      (m as THREE.MeshBasicMaterial).opacity = sys * 0.6 * (1 - sm(p, 10, 10.8));
    // 惑星も恒星系と一緒に小さくなり、太陽のまわりの一点になる
    this.surface.visible = scale * R > 0.15 || p < 9;
    // 銀河：恒星系がその腕の中の一点になる
    const gal = sm(p, 9.6, 10.6);
    const gm = this.galaxy.material as THREE.PointsMaterial;
    gm.opacity = gal * (1 - sm(p, 10.9, 11.7) * 0.85) * 0.9;
    this.galaxy.visible = gm.opacity > 0.01;
    this.galaxy.scale.setScalar(0.25 ** Math.max(0, z - 4.3) * 1.6);
    this.galaxy.position.y = 4;
    this.galaxy.rotation.y = this.spin * 0.04;
    // 宇宙：銀河の泡
    const uni = sm(p, 10.8, 11.8);
    const um = this.universe.material as THREE.PointsMaterial;
    um.opacity = uni * 0.85;
    this.universe.visible = uni > 0.01;
    this.universe.scale.setScalar(0.25 ** Math.max(0, z - 6) * 1.1);
    this.universe.position.y = 4;
    this.universe.rotation.y = this.spin * 0.03;
  }
}
