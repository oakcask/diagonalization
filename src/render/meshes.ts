import * as THREE from 'three';
import { type BType, DEFS } from '../core/defs';
import type { MiniItem } from '../core/sim';

export const AMBER = 0xffb347;
export const CYAN = 0x3ddcff;

const matCache = new Map<string, THREE.MeshStandardMaterial>();
export function mat(
  color: number,
  emissive = 0,
  ei = 0.6,
  opts: Partial<THREE.MeshStandardMaterialParameters> = {},
): THREE.MeshStandardMaterial {
  const k = `${color}:${emissive}:${ei}:${JSON.stringify(opts)}`;
  let m = matCache.get(k);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      emissive,
      emissiveIntensity: ei,
      roughness: 0.55,
      metalness: 0.25,
      ...opts,
    });
    matCache.set(k, m);
  }
  return m;
}

// ひっくり返したピラミッドの浮遊岩
export function rockGeometry(half: number, depth: number, seed = 1): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(half * Math.SQRT2, depth, 4, 10, false);
  g.rotateY(Math.PI / 4);
  g.rotateX(Math.PI);
  g.translate(0, -depth / 2 - 0.02, 0);
  const pos = g.attributes.position as THREE.BufferAttribute;
  let a = seed * 9301 + 49297;
  const rnd = () => {
    a = (a * 9301 + 49297) % 233280;
    return a / 233280;
  };
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y > -0.1) continue; // 上面は平らに
    const t = -y / depth;
    const j = 0.9 * (1 - t * 0.5);
    pos.setX(i, pos.getX(i) + (rnd() - 0.5) * j);
    pos.setZ(i, pos.getZ(i) + (rnd() - 0.5) * j);
    pos.setY(i, y + (rnd() - 0.5) * 0.6);
  }
  g.computeVertexNormals();
  return g;
}

function box(w: number, h: number, d: number, m: THREE.Material, y = h / 2): THREE.Mesh {
  const me = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  me.position.y = y;
  me.castShadow = true;
  return me;
}

function cyl(
  rt: number,
  rb: number,
  h: number,
  m: THREE.Material,
  seg = 20,
  y = h / 2,
): THREE.Mesh {
  const me = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  me.position.y = y;
  me.castShadow = true;
  return me;
}

function cross(size: number, m: THREE.Material, y: number): THREE.Group {
  const g = new THREE.Group();
  const a = box(size, 0.08, size * 0.18, m, y);
  a.rotation.y = Math.PI / 4;
  const b = box(size, 0.08, size * 0.18, m, y);
  b.rotation.y = -Math.PI / 4;
  g.add(a, b);
  return g;
}

export interface BuildingVisual {
  group: THREE.Group;
  spin?: THREE.Object3D;
  spinAxis?: 'y' | 'z';
  flicker?: THREE.MeshStandardMaterial;
  // 発光の揺らぎ：base を中心に amp だけ、speed（ラジアン/秒）で揺れる
  pulse?: { base: number; amp: number; speed: number };
}

// 設備の見た目（中心が原点、footprint は size×size）
export function buildingVisual(type: BType, size: number, mini?: THREE.Object3D): BuildingVisual {
  const g = new THREE.Group();
  const c = DEFS[type].color;
  const s = size * 0.86;
  const res: BuildingVisual = { group: g };
  switch (type) {
    case 'well': {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.34, 0.06, 8, 32),
        mat(0x2a1850, 0x9a7cff, 1.4),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.08;
      const hole = cyl(0.3, 0.3, 0.05, mat(0x000000, 0x000000, 0), 24, 0.04);
      g.add(ring, hole);
      res.spin = ring;
      res.spinAxis = 'z';
      break;
    }
    case 'gate': {
      g.add(cyl(0.3, 0.42, 1.6, mat(0x5a4a3a, 0, 0)));
      const top = new THREE.Mesh(
        new THREE.TorusGeometry(0.3, 0.06, 8, 24),
        mat(0x3a2a1a, AMBER, 2).clone(),
      );
      top.rotation.x = Math.PI / 2;
      top.position.y = 1.6;
      g.add(top);
      res.flicker = top.material as THREE.MeshStandardMaterial;
      break;
    }
    case 'merge':
      g.add(cyl(0.32, 0.38, 0.35, mat(c, c, 0.15)));
      g.add(cyl(0.12, 0.12, 0.2, mat(0x222222, AMBER, 1.2), 12, 0.42));
      break;
    case 'bigx':
    case 'smallx':
      g.add(box(s, 0.45, s, mat(0x4a2a1a, c, 0.15)));
      g.add(cross(s * 0.8, mat(0x220a00, c, 1.6), 0.5));
      break;
    case 'splitter': {
      g.add(cyl(0.34, 0.38, 0.3, mat(0x5a5030, 0, 0), 6));
      const fin = box(0.08, 0.3, 0.6, mat(0x2a2010, c, 1.2), 0.45);
      g.add(fin);
      res.spin = fin;
      res.spinAxis = 'y';
      break;
    }
    case 'generator': {
      g.add(box(s, 0.35, s, mat(0x1e3a22, 0, 0)));
      // 発光は台ごとに別のマテリアル（共有すると台ごとの揺らぎが打ち消し合ってちらつく）
      const coil = new THREE.Mesh(
        new THREE.TorusKnotGeometry(0.35, 0.09, 64, 8),
        mat(0x103010, c, 0.7).clone(),
      );
      coil.position.y = 0.8;
      g.add(coil);
      res.spin = coil;
      res.spinAxis = 'y';
      res.flicker = coil.material as THREE.MeshStandardMaterial;
      res.pulse = { base: 0.7, amp: 0.12, speed: 1.3 };
      break;
    }
    case 'iterator':
    case 'diag': {
      g.add(cyl(s * 0.5, s * 0.55, 0.3, mat(0x152030, 0, 0), 32));
      const vortex = new THREE.Group();
      const m = mat(0x05101a, c, 1.6);
      for (let i = 0; i < 3; i++) {
        const r = new THREE.Mesh(
          new THREE.TorusGeometry(0.25 + i * 0.18, 0.04, 6, 32, Math.PI * 1.4),
          m,
        );
        r.rotation.x = Math.PI / 2;
        r.rotation.z = i * 2.1;
        r.position.y = 0.45 + i * 0.12;
        vortex.add(r);
      }
      if (type === 'diag') {
        const o = new THREE.Mesh(new THREE.OctahedronGeometry(0.28), mat(0x200020, c, 2));
        o.position.y = 1.1;
        vortex.add(o);
      }
      if (mini) {
        mini.position.y = 0.95;
        mini.scale.setScalar(0.45);
        g.add(mini);
      }
      g.add(vortex);
      res.spin = vortex;
      res.spinAxis = 'y';
      break;
    }
    case 'bottle': {
      g.add(cyl(s * 0.35, s * 0.42, 0.15, mat(0x30383f, 0, 0), 24));
      const glass = new THREE.Mesh(
        new THREE.SphereGeometry(s * 0.46, 32, 16),
        new THREE.MeshPhysicalMaterial({
          color: 0xcfefff,
          roughness: 0.05,
          transmission: 0.0,
          transparent: true,
          opacity: 0.22,
          emissive: 0x335577,
          emissiveIntensity: 0.4,
          depthWrite: false,
        }),
      );
      glass.position.y = s * 0.55;
      g.add(glass);
      const cork = cyl(s * 0.1, s * 0.12, 0.16, mat(0x8a6a40, 0, 0), 12, s * 1.02);
      g.add(cork);
      if (mini) {
        mini.position.y = s * 0.5;
        mini.scale.setScalar(s * 0.55);
        g.add(mini);
        res.spin = mini;
        res.spinAxis = 'y';
      }
      break;
    }
    case 'burner': {
      g.add(cyl(0.3, 0.38, 0.4, mat(0x301018, 0, 0), 8));
      const f = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 8), mat(0x400010, c, 2.2).clone());
      f.position.y = 0.65;
      g.add(f);
      res.flicker = f.material as THREE.MeshStandardMaterial;
      break;
    }
    case 'accel': {
      g.add(box(s, 0.2, s, mat(0x103030, 0, 0)));
      const hg = new THREE.Group();
      const m = mat(0x003030, c, 1.5);
      const a = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.6, 16), m);
      a.position.y = 0.9;
      a.rotation.x = Math.PI;
      const b = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.6, 16), m);
      b.position.y = 0.5;
      hg.add(a, b);
      g.add(hg);
      res.spin = hg;
      res.spinAxis = 'y';
      break;
    }
    case 'digitcopy':
    case 'fullcopy': {
      g.add(box(s, 0.4, s, mat(0x203028, 0, 0)));
      const m = mat(0x102018, c, 1.4);
      const p1 = new THREE.Mesh(new THREE.TetrahedronGeometry(0.3), m);
      p1.position.set(-0.3, 0.75, 0);
      const p2 = new THREE.Mesh(new THREE.TetrahedronGeometry(0.3), m);
      p2.position.set(0.3, 0.75, 0);
      const grp = new THREE.Group();
      grp.add(p1, p2);
      g.add(grp);
      res.spin = grp;
      res.spinAxis = 'y';
      break;
    }
  }
  return res;
}

// 口（ポート）の三角。dir は外向きの方向。
export function portMarker(io: 'in' | 'out', kind: 'm' | 'r'): THREE.Mesh {
  const geo = new THREE.ConeGeometry(0.13, 0.26, 3);
  geo.rotateZ(-Math.PI / 2); // +x 向き
  const color = kind === 'm' ? AMBER : CYAN;
  const m = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.2 }),
  );
  m.userData.io = io;
  return m;
}

// 瓶の中のミニチュア（前の世代の岩と工場）
export function miniDiorama(
  items: MiniItem[],
  pipes: { x: number; y: number; kind: string }[],
): THREE.Group {
  const g = new THREE.Group();
  const scale = 1 / 16;
  const rock = new THREE.Mesh(
    rockGeometry(0.5, 0.9, 3),
    mat(0x3a3048, 0, 0, { flatShading: true }),
  );
  g.add(rock);
  const top = new THREE.Mesh(new THREE.BoxGeometry(1, 0.02, 1), mat(0x2a2433, 0x2a2040, 0.3));
  g.add(top);
  for (const it of items) {
    const h = it.type === 'gate' ? 0.12 : 0.05;
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(it.size * scale * 0.9, h, it.size * scale * 0.9),
      mat(DEFS[it.type].color, DEFS[it.type].color, 0.9),
    );
    m.position.set((it.x + it.size / 2) * scale - 0.5, h / 2, (it.y + it.size / 2) * scale - 0.5);
    g.add(m);
  }
  for (const p of pipes) {
    const c = p.kind === 'm' ? AMBER : CYAN;
    const m = new THREE.Mesh(new THREE.BoxGeometry(scale * 0.5, 0.02, scale * 0.5), mat(c, c, 1));
    m.position.set((p.x + 0.5) * scale - 0.5, 0.02, (p.y + 0.5) * scale - 0.5);
    g.add(m);
  }
  return g;
}

export function glassBottle(radius: number): THREE.Group {
  const g = new THREE.Group();
  const glass = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 32, 16),
    new THREE.MeshPhysicalMaterial({
      color: 0xcfefff,
      roughness: 0.05,
      transparent: true,
      opacity: 0.18,
      emissive: 0x335577,
      emissiveIntensity: 0.35,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  g.add(glass);
  const neck = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.18, radius * 0.24, radius * 0.4, 16),
    glass.material,
  );
  neck.position.y = radius * 1.05;
  g.add(neck);
  const cork = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.17, radius * 0.15, radius * 0.25, 12),
    mat(0x8a6a40, 0, 0),
  );
  cork.position.y = radius * 1.3;
  cork.name = 'cork';
  g.add(cork);
  return g;
}
