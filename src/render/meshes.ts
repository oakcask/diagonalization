import * as THREE from 'three';
import { type BType, DEFS, footprint, type PortKind, pose, type Size } from '../core/defs';
import { type Hex, hexToXY } from '../core/hex';
import type { Bottle } from '../core/sim';
import { cellsOf } from '../core/wiring';
import { boundsOf, centroid, HEX_CORNER_RADIUS, rockGeometry, topGeometry } from './island';

export const AMBER = 0xffb347;
export const CYAN = 0x3ddcff;
export const GLASS = 0xbfe8ff;
export const DOCKED = 0x6be07a;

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
  pulse?: { base: number; amp: number; speed: number };
  idleGlow?: number;
  setDocked?: (t: number) => void;
}

function plate(
  size: Size,
  mirror: boolean,
  h: number,
  m: THREE.Material,
  r = HEX_CORNER_RADIUS * 0.9,
): THREE.Group {
  const g = new THREE.Group();
  const cells = footprint(size, pose(0, mirror));
  const [ox, oz] = centroid(cells);
  for (const c of cells) {
    const [x, z] = hexToXY(c);
    const p = cyl(r, r, h, m, 6);
    p.position.x = x - ox;
    p.position.z = z - oz;
    g.add(p);
  }
  if (size === 3) {
    const p = cyl(HEX_CORNER_RADIUS * 0.6, HEX_CORNER_RADIUS * 0.6, h, m, 6);
    p.rotation.y = Math.PI / 6;
    g.add(p);
  }
  return g;
}

function pedestal(s: number): THREE.Group {
  const g = new THREE.Group();
  const stone = mat(0x3a4252, 0, 0);
  g.add(
    cyl(s * 0.5, s * 0.56, s * 0.1, stone, 32),
    cyl(s * 0.2, s * 0.36, s * 0.32, stone, 32, s * 0.24),
    cyl(s * 0.42, s * 0.24, s * 0.12, stone, 32, s * 0.44),
  );
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(s * 0.42, s * 0.03, 8, 40),
    mat(0x10241a, DOCKED, 1.2),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = s * 0.5;
  g.add(ring);
  return g;
}

export function createBuildingVisual(
  type: BType,
  size: Size,
  mirror: boolean,
  mini?: THREE.Object3D,
): BuildingVisual {
  const g = new THREE.Group();
  const c = DEFS[type].color;
  const s = size === 1 ? 0.8 : 1.35;
  const visual: BuildingVisual = { group: g };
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
      visual.spin = ring;
      visual.spinAxis = 'z';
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
      visual.flicker = top.material as THREE.MeshStandardMaterial;
      visual.idleGlow = 0.4;
      break;
    }
    case 'merge':
      g.add(cyl(0.32, 0.38, 0.35, mat(c, c, 0.15)));
      g.add(cyl(0.12, 0.12, 0.2, mat(0x222222, AMBER, 1.2), 12, 0.42));
      break;
    case 'bigx':
    case 'smallx':
      g.add(plate(size, mirror, 0.45, mat(0x4a2a1a, c, 0.15)));
      g.add(cross(s * 0.8, mat(0x220a00, c, 1.6), 0.5));
      break;
    case 'splitter': {
      g.add(cyl(0.34, 0.38, 0.3, mat(0x5a5030, 0, 0), 6));
      const fin = box(0.08, 0.3, 0.6, mat(0x2a2010, c, 1.2), 0.45);
      g.add(fin);
      visual.spin = fin;
      visual.spinAxis = 'y';
      break;
    }
    case 'generator': {
      g.add(plate(size, mirror, 0.35, mat(0x1e3a22, 0, 0)));
      const coil = new THREE.Mesh(
        new THREE.TorusKnotGeometry(0.35, 0.09, 64, 8),
        mat(0x103010, c, 0.7).clone(),
      );
      coil.position.y = 0.8;
      g.add(coil);
      visual.spin = coil;
      visual.spinAxis = 'y';
      visual.flicker = coil.material as THREE.MeshStandardMaterial;
      visual.pulse = { base: 0.7, amp: 0.12, speed: 1.3 };
      break;
    }
    case 'iterator':
    case 'diag': {
      g.add(plate(size, mirror, 0.3, mat(0x152030, 0, 0)));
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
      visual.spin = vortex;
      visual.spinAxis = 'y';
      break;
    }
    case 'bottle': {
      const base = plate(size, mirror, 0.15, mat(0x30383f, 0, 0));
      const stand = pedestal(s);
      const upper = new THREE.Group();
      g.add(base, stand, upper);
      visual.setDocked = (t) => {
        base.visible = t < 0.99;
        base.scale.set(1 - 0.5 * t, Math.max(0.01, 1 - t), 1 - 0.5 * t);
        stand.visible = t > 0.01;
        stand.scale.y = Math.max(0.01, t);
        upper.position.y = s * 0.42 * t;
      };
      visual.setDocked(0);
      const glass = glassShell(new THREE.SphereGeometry(s * 0.46, 32, 16));
      glass.position.y = s * 0.55;
      upper.add(glass);
      const cork = cyl(s * 0.1, s * 0.12, 0.16, mat(0x8a6a40, 0, 0), 12, s * 1.02);
      upper.add(cork);
      if (mini) {
        mini.position.y = s * 0.5;
        mini.scale.setScalar(s * 0.55);
        upper.add(mini);
        visual.spin = mini;
        visual.spinAxis = 'y';
      }
      break;
    }
    case 'burner': {
      g.add(cyl(0.3, 0.38, 0.4, mat(0x301018, 0, 0), 8));
      const f = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 8), mat(0x400010, c, 2.2).clone());
      f.position.y = 0.65;
      g.add(f);
      visual.flicker = f.material as THREE.MeshStandardMaterial;
      break;
    }
    case 'accel': {
      g.add(plate(size, mirror, 0.2, mat(0x103030, 0, 0)));
      const hg = new THREE.Group();
      const m = mat(0x003030, c, 1.5);
      const a = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.6, 16), m);
      a.position.y = 0.9;
      a.rotation.x = Math.PI;
      const b = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.6, 16), m);
      b.position.y = 0.5;
      hg.add(a, b);
      g.add(hg);
      visual.spin = hg;
      visual.spinAxis = 'y';
      break;
    }
    case 'lab': {
      g.add(plate(size, mirror, 0.3, mat(0x242a40, 0, 0)));
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.5, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
        mat(0x2a3050, c, 0.35),
      );
      dome.position.y = 0.3;
      dome.castShadow = true;
      const slit = box(0.1, 0.36, 0.52, mat(0x05060a, c, 1.6), 0.6);
      const antenna = cyl(0.03, 0.03, 0.5, mat(0x5a6080, 0, 0), 8, 1.0);
      const tip = new THREE.Mesh(
        new THREE.SphereGeometry(0.07, 12, 8),
        mat(0x101020, c, 2).clone(),
      );
      tip.position.y = 1.28;
      const head = new THREE.Group();
      head.add(dome, slit, antenna, tip);
      g.add(head);
      visual.spin = head;
      visual.spinAxis = 'y';
      visual.flicker = tip.material as THREE.MeshStandardMaterial;
      visual.pulse = { base: 2, amp: 0.8, speed: 0.7 };
      break;
    }
    case 'kiosk': {
      g.add(box(0.5, 0.4, 0.4, mat(0x4a3a20, 0, 0)));
      const awning = new THREE.Mesh(
        new THREE.ConeGeometry(0.42, 0.22, 4),
        mat(0x5a1020, 0xff3d6e, 0.6),
      );
      awning.position.y = 0.52;
      awning.rotation.y = Math.PI / 4;
      awning.castShadow = true;
      const sign = box(0.36, 0.12, 0.04, mat(0x302000, c, 1.8).clone(), 0.72);
      const drum = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.12, 0.14, 8),
        mat(0x302810, c, 0.9),
      );
      const holder = new THREE.Group();
      holder.rotation.z = Math.PI / 2;
      holder.position.y = 0.86;
      holder.add(drum);
      g.add(awning, sign, holder);
      visual.spin = drum;
      visual.spinAxis = 'y';
      visual.flicker = sign.material as THREE.MeshStandardMaterial;
      visual.pulse = { base: 1.8, amp: 0.6, speed: 3.1 };
      break;
    }
    case 'digitcopy': {
      g.add(plate(size, mirror, 0.4, mat(0x203028, 0, 0)));
      const m = mat(0x102018, c, 1.4);
      const p1 = new THREE.Mesh(new THREE.TetrahedronGeometry(0.3), m);
      p1.position.set(-0.3, 0.75, 0);
      const p2 = new THREE.Mesh(new THREE.TetrahedronGeometry(0.3), m);
      p2.position.set(0.3, 0.75, 0);
      const group = new THREE.Group();
      group.add(p1, p2);
      g.add(group);
      visual.spin = group;
      visual.spinAxis = 'y';
      break;
    }
  }
  return visual;
}

export function portMarker(io: 'in' | 'out', kind: PortKind): THREE.Mesh {
  const geo = new THREE.ConeGeometry(0.13, 0.26, 3);
  geo.rotateZ(-Math.PI / 2);
  const color = kind === 'm' ? AMBER : kind === 'r' ? CYAN : GLASS;
  const m = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.2 }),
  );
  m.userData.io = io;
  return m;
}

const landGeo = new WeakMap<Hex[], { rock: THREE.BufferGeometry; top: THREE.BufferGeometry }>();

export function miniDiorama({ land, mini, pipes }: Pick<Bottle, 'land' | 'mini' | 'pipes'>) {
  const g = new THREE.Group();
  if (!land.length) return g;
  let geo = landGeo.get(land);
  if (!geo) {
    geo = { rock: rockGeometry(land), top: topGeometry(land) };
    landGeo.set(land, geo);
  }
  const b = boundsOf(land);
  const inner = new THREE.Group();
  inner.position.set(-b.x, 0, -b.z);
  inner.add(
    new THREE.Mesh(geo.rock, mat(0x3a3048, 0, 0, { flatShading: true })),
    new THREE.Mesh(geo.top, mat(0x2a2433, 0x2a2040, 0.3)),
  );
  for (const it of mini) {
    const m = new THREE.Mesh(
      new THREE.CylinderGeometry(
        HEX_CORNER_RADIUS,
        HEX_CORNER_RADIUS,
        it.type === 'gate' ? 2 : 0.8,
        6,
      ),
      mat(DEFS[it.type].color, DEFS[it.type].color, 0.9),
    );
    for (const h of cellsOf(it)) {
      const [x, z] = hexToXY(h);
      const c = m.clone();
      c.position.set(x, 0.4, z);
      inner.add(c);
    }
  }
  for (const p of pipes) {
    const c = p.kind === 'm' ? AMBER : CYAN;
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.3, 0.6), mat(c, c, 1));
    const [x, z] = hexToXY(p);
    m.position.set(x, 0.2, z);
    inner.add(m);
  }
  g.add(inner);
  inner.scale.setScalar(0.55 / b.r);
  inner.position.multiplyScalar(0.55 / b.r);
  return g;
}

function createEquirectangularSpaceEnvironment(): THREE.DataTexture {
  const W = 256;
  const H = 128;
  const bg = new THREE.Color(0x0a0618);
  const panels = Object.values({
    sunWindow: {
      at: [-8, 8, 6],
      widthTangent: 0.234,
      heightTangent: 0.39,
      color: 0xfff0dd,
      intensity: 6,
    },
    oppositeRim: {
      at: [9, 2, 4],
      widthTangent: 0.149,
      heightTangent: 0.6,
      color: 0xbfe8ff,
      intensity: 3,
    },
    upperPurple: {
      at: [0, 12, -6],
      widthTangent: 0.75,
      heightTangent: 0.15,
      color: 0x9a8cff,
      intensity: 1.2,
    },
    lowerBounce: {
      at: [0, -10, 0],
      widthTangent: 1,
      heightTangent: 0.2,
      color: 0x301830,
      intensity: 1,
    },
  }).map((p) => {
    const z = new THREE.Vector3().fromArray(p.at).normalize();
    const up = Math.abs(z.y) > 0.99 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    const x = new THREE.Vector3().crossVectors(up, z).normalize();
    const y = new THREE.Vector3().crossVectors(z, x);
    return { ...p, x, y, z, col: new THREE.Color(p.color).multiplyScalar(p.intensity) };
  });
  const data = new Float32Array(W * H * 4);
  const d = new THREE.Vector3();
  for (let j = 0; j < H; j++) {
    const th = ((j + 0.5) / H - 0.5) * Math.PI;
    for (let i = 0; i < W; i++) {
      const ph = ((i + 0.5) / W - 0.5) * Math.PI * 2;
      d.set(Math.cos(th) * Math.cos(ph), Math.sin(th), Math.cos(th) * Math.sin(ph));
      const c = bg.clone();
      for (const p of panels) {
        const z = d.dot(p.z);
        if (z <= 0) continue;
        const u = Math.abs(d.dot(p.x) / z) / p.widthTangent;
        const v = Math.abs(d.dot(p.y) / z) / p.heightTangent;
        const k = THREE.MathUtils.smoothstep(1.1, 0.9, Math.max(u, v));
        if (k > 0) c.lerp(p.col, k);
      }
      data.set([c.r, c.g, c.b, 1], (j * W + i) * 4);
    }
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

let glassMats: { tint: THREE.Material; gloss: THREE.Material } | null = null;
function glassShell(geo: THREE.BufferGeometry): THREE.Group {
  glassMats ??= {
    tint: new THREE.MeshBasicMaterial({
      color: 0x6f93b8,
      transparent: true,
      opacity: 0.08,
      depthWrite: false,
    }),
    gloss: new THREE.MeshPhysicalMaterial({
      color: 0x000000,
      roughness: 0.03,
      metalness: 0,
      envMap: createEquirectangularSpaceEnvironment(),
      envMapIntensity: 2.2,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      iridescence: 0.5,
      iridescenceIOR: 1.3,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  };
  const g = new THREE.Group();
  const gloss = new THREE.Mesh(geo, glassMats.gloss);
  gloss.renderOrder = 2;
  g.add(new THREE.Mesh(geo, glassMats.tint), gloss);
  return g;
}

export function glassBottle(radius: number): THREE.Group {
  const g = new THREE.Group();
  g.add(glassShell(new THREE.SphereGeometry(radius, 32, 16)));
  const neck = glassShell(
    new THREE.CylinderGeometry(radius * 0.18, radius * 0.24, radius * 0.4, 16),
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
