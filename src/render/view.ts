import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { type Big, cmp } from '../core/big';
import { type BType, DEFS, DX, DY, NAMED, rotatePort } from '../core/defs';
import { portsOf } from '../core/graph';
import {
  absPorts,
  type Bottle,
  type Building,
  type Derived,
  type GameState,
  key,
  MAP,
  mindex,
} from '../core/sim';
import {
  AMBER,
  buildingVisual,
  CYAN,
  glassBottle,
  mat,
  miniDiorama,
  portMarker,
  rockGeometry,
} from './meshes';
import { cloudTexture, diskTexture, glowTexture, groundTexture, labelTexture } from './textures';
import { STAGE_NAMES, WorldView } from './world';

const HALF = MAP / 2;
export const cellCenter = (x: number, y: number, s = 1) =>
  new THREE.Vector3(x - HALF + s / 2, 0, y - HALF + s / 2);

interface BVis {
  key: string;
  group: THREE.Group;
  spin?: THREE.Object3D;
  spinAxis?: 'y' | 'z';
  flicker?: THREE.MeshStandardMaterial;
  pulse?: { base: number; amp: number; speed: number };
  ports: { mesh: THREE.Mesh; id: string }[];
  status: THREE.Mesh;
  bar: THREE.Mesh;
  barBg: THREE.Mesh;
  meshes: THREE.Mesh[];
  built: boolean | null;
}

interface FlowPath {
  pts: THREE.Vector3[];
  len: number;
  cum: number[];
  kind: 'm' | 'r';
  node: number;
  port: number;
}

interface Anim {
  t: number;
  dur: number;
  fn: (t: number, dt: number) => void;
  done?: () => void;
}

const blueprintMat = new THREE.MeshBasicMaterial({
  color: 0x66aaff,
  transparent: true,
  opacity: 0.28,
  wireframe: false,
  depthWrite: false,
});
const blueprintWire = new THREE.MeshBasicMaterial({
  color: 0x88ccff,
  transparent: true,
  opacity: 0.5,
  wireframe: true,
});

// 下の世界の進み具合。pf は連続値（12 で宇宙が1つ育ちきり、次の層へ）
export function stageOf(v: Big): { layer: number; stage: number; s: number; local: number } {
  const pf = Math.max(0, (mindex(v) + 1) * 1.5);
  const s = Math.floor(pf);
  const layer = Math.floor(pf / 12);
  return { layer, stage: s % 12, s, local: pf - layer * 12 };
}

export class GameView {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  rockRoot = new THREE.Group();
  buildingsG = new THREE.Group();
  pipesG = new THREE.Group();
  portsG = new THREE.Group();
  obstaclesG = new THREE.Group();
  ghost = new THREE.Group();
  ghostKey = '';
  selRing: THREE.Mesh;
  portRing: THREE.Mesh;
  hoverBox: THREE.Mesh;
  vis = new Map<number, BVis>();
  pipeSig = '';
  obstacleSig = '';
  flows: FlowPath[] = [];
  flowMesh: THREE.InstancedMesh;
  flowPhase = 0;
  hole = new THREE.Group();
  holeType = -1;
  probe: THREE.Mesh | null = null;
  probeCurve: THREE.CatmullRomCurve3 | null = null;
  probeDots: THREE.InstancedMesh;
  wellKey = '';
  chimney: THREE.Points;
  chimneyState: { p: THREE.Vector3; v: THREE.Vector3; life: number; seed: number; hue: number }[] =
    [];
  gatePos = new THREE.Vector3();
  gateActive = 0;
  clouds: THREE.Mesh[] = [];
  worldRoot = new THREE.Group();
  world = new WorldView();
  worldTarget = 0;
  worldOverride: number | null = null; // 開発・確認用
  stageKey = -1;
  layer = 0;
  stars: THREE.Points;
  constellations: { g: THREE.Group; id: string; idx: number; mats: THREE.Material[] }[] = [];
  shelf = new THREE.Group();
  shelfCount = -1;
  shelfLock = false;
  rotIdx = 0;
  az = 0;
  zoom = 0;
  zoomTarget = 0;
  anims: Anim[] = [];
  collapsed = false;
  cleared = false;
  orbit = 0;
  lights: { hemi: THREE.HemisphereLight; sun: THREE.DirectionalLight };
  rockMesh: THREE.Mesh;
  time = 0;
  stageChanged: ((name: string, layer: number, newLayer: boolean) => void) | null = null;

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    container.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 2000);
    this.scene.background = new THREE.Color(0x07040f);

    const hemi = new THREE.HemisphereLight(0x9a8cff, 0x201020, 0.9);
    const sun = new THREE.DirectionalLight(0xfff0dd, 1.6);
    sun.position.set(-12, 20, 10);
    this.scene.add(hemi, sun);
    this.lights = { hemi, sun };

    // 浮遊岩
    this.rockMesh = new THREE.Mesh(
      rockGeometry(HALF + 0.3, 16, 7),
      new THREE.MeshStandardMaterial({ color: 0x3a3048, roughness: 0.95, flatShading: true }),
    );
    const top = new THREE.Mesh(
      new THREE.PlaneGeometry(MAP, MAP),
      new THREE.MeshStandardMaterial({ map: groundTexture(), roughness: 0.9 }),
    );
    top.rotation.x = -Math.PI / 2;
    top.position.y = 0.001;
    top.name = 'top';
    this.rockRoot.add(
      this.rockMesh,
      top,
      this.buildingsG,
      this.pipesG,
      this.portsG,
      this.obstaclesG,
      this.ghost,
    );
    this.scene.add(this.rockRoot);

    this.selRing = new THREE.Mesh(
      new THREE.RingGeometry(0.5, 0.58, 4, 1),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }),
    );
    this.selRing.rotation.x = -Math.PI / 2;
    this.selRing.rotation.z = Math.PI / 4;
    this.selRing.visible = false;
    this.rockRoot.add(this.selRing);
    // 詳細パネルで指している口の足元の輪
    this.portRing = new THREE.Mesh(
      new THREE.RingGeometry(0.22, 0.32, 24),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthTest: false }),
    );
    this.portRing.rotation.x = -Math.PI / 2;
    this.portRing.renderOrder = 12;
    this.portRing.visible = false;
    this.rockRoot.add(this.portRing);
    this.hoverBox = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
      }),
    );
    this.hoverBox.rotation.x = -Math.PI / 2;
    this.hoverBox.position.y = 0.01;
    this.hoverBox.visible = false;
    this.rockRoot.add(this.hoverBox);

    // 流れる粒
    this.flowMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      3000,
    );
    this.flowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.flowMesh.count = 0;
    this.flowMesh.frustumCulled = false;
    this.rockRoot.add(this.flowMesh);

    // 井戸の穴とプローブ
    this.scene.add(this.hole);
    this.probeDots = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.12, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xd0b8ff }),
      24,
    );
    this.probeDots.frustumCulled = false;
    this.scene.add(this.probeDots);

    // 煙突の粒
    const N = 700;
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    cg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    this.chimney = new THREE.Points(
      cg,
      new THREE.PointsMaterial({
        size: 0.45,
        map: glowTexture(),
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.chimney.frustumCulled = false;
    for (let i = 0; i < N; i++)
      this.chimneyState.push({
        p: new THREE.Vector3(0, -999, 0),
        v: new THREE.Vector3(),
        life: -1,
        seed: 0,
        hue: 0,
      });
    this.scene.add(this.chimney);

    // 雲海
    for (let i = 0; i < 6; i++) {
      const c = new THREE.Mesh(
        new THREE.PlaneGeometry(110 + i * 18, 110 + i * 18),
        new THREE.MeshBasicMaterial({
          map: cloudTexture(11 + i * 7),
          transparent: true,
          opacity: 0.32,
          depthWrite: false,
          color: 0x7a68b8,
        }),
      );
      c.rotation.x = -Math.PI / 2;
      c.position.y = -20 - i * 1.3;
      this.clouds.push(c);
      this.scene.add(c);
    }
    this.worldRoot.position.y = -40;
    this.worldRoot.add(this.world.group);
    this.scene.add(this.worldRoot);
    const wl = new THREE.PointLight(0xffeedd, 400, 120);
    wl.position.set(0, -20, 0);
    this.scene.add(wl);

    // 星空と星座
    this.stars = this.makeStars();
    this.scene.add(this.stars);
    this.makeConstellations();
    this.scene.add(this.shelf);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.75, 0.5, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  makeStars(): THREE.Points {
    const n = 4000;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
        .normalize()
        .multiplyScalar(600 + Math.random() * 200);
      pos.set([v.x, v.y, v.z], i * 3);
      const c = new THREE.Color().setHSL(0.6 + Math.random() * 0.3, 0.4, 0.5 + Math.random() * 0.5);
      col.set([c.r, c.g, c.b], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return new THREE.Points(
      g,
      new THREE.PointsMaterial({
        size: 2.2,
        map: glowTexture(),
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
      }),
    );
  }

  makeConstellations() {
    const glow = glowTexture();
    NAMED.forEach((nm, idx) => {
      if (idx < 2) return;
      const g = new THREE.Group();
      const special = nm.id === 'graham' || nm.id === 'tree3';
      const color = special ? (nm.id === 'graham' ? 0xffd27a : 0x9affc8) : 0xcfd8ff;
      const pts: THREE.Vector3[] = [];
      let a = idx * 7919;
      const r = () => {
        a = (a * 16807) % 2147483647;
        return a / 2147483647;
      };
      const n = 4 + (idx % 4) + (special ? 3 : 0);
      for (let i = 0; i < n; i++)
        pts.push(new THREE.Vector3((r() - 0.5) * 40, (r() - 0.5) * 26, 0));
      const mats: THREE.Material[] = [];
      for (const p of pts) {
        const m = new THREE.SpriteMaterial({
          map: glow,
          color,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        mats.push(m);
        const s = new THREE.Sprite(m);
        s.position.copy(p);
        s.scale.setScalar(5 + r() * 4);
        g.add(s);
      }
      const lg = new THREE.BufferGeometry().setFromPoints(
        pts.flatMap((p, i) => (i ? [pts[i - 1], p] : [])),
      );
      const lm = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.35 });
      mats.push(lm);
      g.add(new THREE.LineSegments(lg, lm));
      const { tex } = labelTexture(nm.name, nm.note, special ? '#ffd27a' : '#e8e0ff');
      const lmat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
      mats.push(lmat);
      const label = new THREE.Sprite(lmat);
      label.scale.set(44, 11, 1);
      label.position.set(0, -20, 0);
      g.add(label);
      const azi = idx * 2.399963 + 0.6;
      const el = 0.12 + ((idx * 3) % 7) * 0.07;
      const dist = special ? 520 : 380;
      g.position.set(
        Math.sin(azi) * Math.cos(el) * dist,
        Math.sin(el) * dist - 40,
        Math.cos(azi) * Math.cos(el) * dist,
      );
      g.lookAt(0, -10, 0);
      g.userData.base = g.position.clone();
      this.constellations.push({ g, id: nm.id, idx, mats });
      this.scene.add(g);
    });
  }

  // ---- 井戸の穴 ----
  makeHole(type: number) {
    this.hole.clear();
    const palette = [
      ['rgba(255,170,80,0.9)', 'rgba(255,60,20,0.5)', 0x000000],
      ['rgba(200,230,255,0.9)', 'rgba(80,120,255,0.5)', 0xffffff],
      ['rgba(220,120,255,0.9)', 'rgba(90,40,200,0.5)', 0x100020],
      ['rgba(120,255,240,0.9)', 'rgba(20,120,200,0.5)', 0xaaffff],
    ][type] as [string, string, number];
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(2.2, 32, 16),
      new THREE.MeshBasicMaterial({ color: palette[2] }),
    );
    const disk = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 14),
      new THREE.MeshBasicMaterial({
        map: diskTexture(palette[0], palette[1]),
        transparent: true,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    disk.rotation.x = -Math.PI / 2 + 0.35;
    disk.name = 'disk';
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture(palette[0].replace('0.9', '0.8')),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      }),
    );
    halo.scale.setScalar(type === 1 || type === 3 ? 12 : 8);
    this.hole.add(halo, disk, core);
    if (type === 2) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(3, 0.25, 12, 64),
        mat(0x200040, 0xc070ff, 2),
      );
      ring.name = 'disk2';
      this.hole.add(ring);
    }
    this.hole.position.set(-HALF - 9, 9, -HALF - 6);
  }

  updateProbe(well: Building) {
    const k = `${well.x},${well.y}`;
    if (k === this.wellKey) return;
    this.wellKey = k;
    if (this.probe) {
      this.scene.remove(this.probe);
      this.probe.geometry.dispose();
    }
    const end = cellCenter(well.x, well.y).add(new THREE.Vector3(0, 0.2, 0));
    const start = this.hole.position.clone();
    const mid = start
      .clone()
      .lerp(end, 0.5)
      .add(new THREE.Vector3(0, 4, 0));
    this.probeCurve = new THREE.CatmullRomCurve3([
      start,
      mid,
      end.clone().add(new THREE.Vector3(0, 1.6, 0)),
      end,
    ]);
    this.probe = new THREE.Mesh(
      new THREE.TubeGeometry(this.probeCurve, 64, 0.1, 8, false),
      mat(0x201040, 0x9a7cff, 1.2, { transparent: true, opacity: 0.8 }),
    );
    this.scene.add(this.probe);
  }

  // ---- 同期 ----
  sync(s: GameState, d: Derived, selected: number | null, hotPort: string | null = null) {
    if (s.wellType !== this.holeType) {
      this.holeType = s.wellType;
      this.makeHole(s.wellType);
    }
    if (this.collapsed) return;
    const well = s.buildings.find((b) => b.type === 'well');
    if (well) this.updateProbe(well);
    const gate = s.buildings.find((b) => b.type === 'gate');
    if (gate) this.gatePos.copy(cellCenter(gate.x, gate.y)).setY(1.7);
    this.gateActive = cmp(d.gate, { n: 0, k: 0, h: 0.5 }) > 0 ? 1 : 0;

    // 障害物
    const osig = s.obstacles.join(';');
    if (osig !== this.obstacleSig) {
      this.obstacleSig = osig;
      this.obstaclesG.clear();
      for (const k of s.obstacles) {
        const [x, y] = k.split(',').map(Number);
        const m = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.5, 0),
          mat(0x4a4058, 0, 0, { flatShading: true }),
        );
        m.position.copy(cellCenter(x, y)).setY(0.3);
        m.rotation.set(x, y, x * y);
        this.obstaclesG.add(m);
      }
    }

    // 設備
    this.portRing.visible = false;
    const byNode = new Map<number, number>();
    d.nodeIds.forEach((id, i) => {
      byNode.set(id, i);
    });
    const alive = new Set<number>();
    for (const b of s.buildings) {
      alive.add(b.id);
      const k = `${b.type}:${b.x}:${b.y}:${b.rot}:${b.size}:${b.bottleId}`;
      let v = this.vis.get(b.id);
      if (!v || v.key !== k) {
        if (v) this.disposeVis(v);
        v = this.makeVis(s, b, k);
        this.vis.set(b.id, v);
      }
      if (v.built !== b.built) {
        v.built = b.built;
        for (const m of v.meshes) m.material = b.built ? m.userData.orig : blueprintMat;
      }
      v.bar.visible = v.barBg.visible = !b.built;
      if (!b.built) {
        const p = b.cost > 0 ? b.progress / b.cost : 1;
        v.bar.scale.x = Math.max(0.001, p);
        v.bar.position.x = -(1 - p) * 0.4 * b.size;
      }
      const st = v.status.material as THREE.MeshBasicMaterial;
      v.status.visible = b.autoStop || b.manualStop;
      st.color.setHex(b.autoStop ? 0xff3040 : 0x888888);
      st.opacity = b.autoStop ? 0.5 + 0.5 * Math.sin(this.time * 8) : 0.7;
      for (const p of v.ports) {
        const on = d.connected.get(p.id);
        // 詳細パネルで行を指している口は、大きく脈打たせて目立たせる
        const hot = p.id === hotPort;
        (p.mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = hot
          ? 3 + Math.sin(this.time * 10)
          : on
            ? 1.6
            : 0.25;
        (p.mesh.material as THREE.MeshStandardMaterial).opacity = hot || on ? 1 : 0.6;
        p.mesh.scale.setScalar(hot ? 2 + 0.3 * Math.sin(this.time * 10) : 1);
        p.mesh.position.y = hot ? 0.3 : 0.12;
        if (hot) {
          const ring = this.portRing;
          ring.visible = true;
          ring.position.copy(p.mesh.position).setY(0.04);
          ring.scale.setScalar(1.4 + 0.25 * Math.sin(this.time * 10));
        }
      }
      v.group.userData.active = b.built && !b.autoStop && !b.manualStop;
      v.group.userData.rate =
        b.type === 'iterator' && byNode.has(b.id) && !d.graph.nodes[byNode.get(b.id)!].rotWired
          ? d.speed
          : 1;
    }
    for (const [id, v] of this.vis) {
      if (!alive.has(id)) {
        this.disposeVis(v);
        this.vis.delete(id);
      }
    }
    const sel = selected != null ? s.buildings.find((b) => b.id === selected) : null;
    this.selRing.visible = !!sel;
    if (sel) {
      this.selRing.position.copy(cellCenter(sel.x, sel.y, sel.size)).setY(0.03);
      this.selRing.scale.setScalar(sel.size * 1.35);
    }

    // パイプ
    const psig =
      Object.values(s.pipes)
        .map(
          (p) =>
            `${p.x},${p.y},${p.kind},${p.built ? 1 : 0},${d.badNets.has(key(p.x, p.y)) ? 1 : 0}`,
        )
        .join(';') +
      '|' +
      s.buildings.map((b) => `${b.id}:${b.x}:${b.y}:${b.rot}:${b.built}`).join(';');
    if (psig !== this.pipeSig) {
      this.pipeSig = psig;
      this.rebuildPipes(s, d);
    }
    this.updateFlowValues(d);

    // 下の世界
    const st = stageOf(d.matter);
    this.worldTarget = this.worldOverride ?? st.local;
    if (st.s !== this.stageKey) {
      const newLayer = st.layer > this.layer && this.stageKey >= 0;
      if (this.stageKey >= 0 && st.s > this.stageKey)
        this.stageChanged?.(STAGE_NAMES[st.stage], st.layer, newLayer);
      if (st.layer !== this.layer)
        this.scene.background = new THREE.Color(0x07040f).offsetHSL(st.layer * 0.18, 0.1, 0);
      this.stageKey = st.s;
      this.layer = st.layer;
    }

    // 星座
    const gi = mindex(d.matter);
    const targetId =
      s.gen <= 7
        ? ['oku', 'centillion', 'micrillion', 'googolplex', 'tet100', 'arrowgoogol', 'graham'][
            s.gen - 1
          ]
        : 'graham';
    for (const c of this.constellations) {
      const nm = NAMED[c.idx];
      const diff = mindex(nm.value) - gi;
      let scale = 0.8;
      let op = 0.5;
      let dist = 1;
      if (nm.id === 'tree3') {
        op = 0.45;
        scale = 1;
      } else if (diff <= 0) {
        op = 0.18;
        scale = 0.55;
        dist = 1.25;
      } else if (nm.id === targetId) {
        const near = Math.max(0, 1 - diff / 6);
        scale = 1.1 + near * 1.4;
        op = 0.7 + near * 0.3;
        dist = 1 - near * 0.35;
      } else if (nm.id === 'graham') {
        op = 0.6;
        scale = 1.1;
      } else {
        op = Math.max(0.12, 0.6 - diff * 0.06);
        scale = Math.max(0.5, 0.9 - diff * 0.03);
        dist = 1 + Math.min(0.3, diff * 0.02);
      }
      const base = c.g.userData.base as THREE.Vector3;
      c.g.position.lerp(base.clone().multiplyScalar(dist), 0.05);
      c.g.scale.lerp(new THREE.Vector3(scale, scale, scale), 0.05);
      for (const m of c.mats)
        (m as THREE.SpriteMaterial).opacity += (op - (m as THREE.SpriteMaterial).opacity) * 0.05;
    }

    // 棚
    if (!this.shelfLock && s.bottles.length !== this.shelfCount) this.rebuildShelf(s.bottles);
  }

  makeVis(s: GameState, b: Building, k: string): BVis {
    let mini: THREE.Object3D | undefined;
    const bt = b.bottleId != null ? s.bottles.find((x) => x.id === b.bottleId) : undefined;
    if (bt && (b.type === 'bottle' || b.type === 'iterator' || b.type === 'diag'))
      mini = miniDiorama(bt.mini, bt.pipes);
    const bv = buildingVisual(b.type, b.size, mini);
    const g = bv.group;
    g.position.copy(cellCenter(b.x, b.y, b.size));
    g.rotation.y = -b.rot * (Math.PI / 2);
    const meshes: THREE.Mesh[] = [];
    g.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.userData.orig = m.material;
        meshes.push(m);
      }
    });
    const status = new THREE.Mesh(
      new THREE.RingGeometry(0.42 * b.size, 0.5 * b.size, 4),
      new THREE.MeshBasicMaterial({ color: 0xff3040, transparent: true }),
    );
    status.rotation.x = -Math.PI / 2;
    status.rotation.z = Math.PI / 4;
    status.position.y = 0.04;
    status.scale.setScalar(Math.SQRT2);
    g.add(status);
    const barBg = new THREE.Mesh(
      new THREE.PlaneGeometry(0.8 * b.size, 0.1),
      new THREE.MeshBasicMaterial({ color: 0x222244, depthTest: false, transparent: true }),
    );
    const bar = new THREE.Mesh(
      new THREE.PlaneGeometry(0.8 * b.size, 0.1),
      new THREE.MeshBasicMaterial({ color: 0x88ccff, depthTest: false, transparent: true }),
    );
    const barG = new THREE.Group();
    barG.add(barBg, bar);
    barG.position.y = 1.4;
    barG.rotation.y = b.rot * (Math.PI / 2);
    barBg.renderOrder = 10;
    bar.renderOrder = 11;
    bar.position.z = 0.001;
    g.add(barG);
    barG.userData.billboard = true;
    this.buildingsG.add(g);
    // 口
    const ports: { mesh: THREE.Mesh; id: string }[] = [];
    portsOf(b.type, b.size).forEach((p, pi) => {
      const r = rotatePort(p, b.size, b.rot);
      const m = portMarker(p.io, p.kind);
      (m.material as THREE.MeshStandardMaterial).transparent = true;
      const c = cellCenter(b.x + r.lx, b.y + r.ly);
      m.position.set(c.x + DX[r.dir] * 0.42, 0.12, c.z + DY[r.dir] * 0.42);
      m.rotation.y = -r.dir * (Math.PI / 2) + (p.io === 'in' ? Math.PI : 0);
      this.portsG.add(m);
      ports.push({ mesh: m, id: `${b.id}:${pi}` });
    });
    return {
      key: k,
      group: g,
      spin: bv.spin,
      spinAxis: bv.spinAxis,
      flicker: bv.flicker,
      pulse: bv.pulse,
      ports,
      status,
      bar,
      barBg,
      meshes,
      built: null,
    };
  }

  disposeVis(v: BVis) {
    this.buildingsG.remove(v.group);
    for (const p of v.ports) this.portsG.remove(p.mesh);
  }

  rebuildPipes(s: GameState, d: Derived) {
    this.pipesG.clear();
    const portAt = new Map<string, { dir: number; kind: string }[]>();
    for (const b of s.buildings) {
      for (const ap of absPorts(b)) {
        const k = key(ap.x + DX[ap.dir], ap.y + DY[ap.dir]);
        if (!portAt.has(k)) portAt.set(k, []);
        portAt.get(k)!.push({ dir: (ap.dir + 2) % 4, kind: ap.kind });
      }
    }
    const geoC = new THREE.BoxGeometry(0.26, 0.2, 0.26);
    const geoArm = new THREE.BoxGeometry(0.5, 0.14, 0.16);
    for (const p of Object.values(s.pipes)) {
      const bad = d.badNets.has(key(p.x, p.y));
      const color = bad ? 0xff2030 : p.kind === 'm' ? AMBER : CYAN;
      const m = p.built
        ? mat(0x201810, color, bad ? 1.5 : 0.7, { transparent: true, opacity: 0.85 })
        : blueprintMat;
      const c = cellCenter(p.x, p.y).setY(0.12);
      const center = new THREE.Mesh(geoC, m);
      center.position.copy(c);
      this.pipesG.add(center);
      const dirs: number[] = [];
      for (let dd = 0; dd < 4; dd++) {
        const nb = s.pipes[key(p.x + DX[dd], p.y + DY[dd])];
        if (nb && nb.kind === p.kind) dirs.push(dd);
      }
      for (const pa of portAt.get(key(p.x, p.y)) ?? []) if (pa.kind === p.kind) dirs.push(pa.dir);
      for (const dd of new Set(dirs)) {
        const arm = new THREE.Mesh(geoArm, m);
        arm.position.set(c.x + DX[dd] * 0.25, 0.12, c.z + DY[dd] * 0.25);
        arm.rotation.y = dd % 2 ? Math.PI / 2 : 0;
        this.pipesG.add(arm);
      }
      if (!p.built) {
        const w = new THREE.Mesh(geoC, blueprintWire);
        w.position.copy(c);
        this.pipesG.add(w);
      }
    }
    this.computeFlows(s, d);
  }

  computeFlows(s: GameState, d: Derived) {
    this.flows = [];
    const idxOf = new Map<number, number>();
    d.nodeIds.forEach((id, i) => {
      idxOf.set(id, i);
    });
    const byId = new Map(s.buildings.map((b) => [b.id, b]));
    for (const e of d.graph.edges) {
      const a = byId.get(d.nodeIds[e.from]);
      const b = byId.get(d.nodeIds[e.to]);
      if (!a || !b) continue;
      const pa = absPorts(a)[e.fromPort];
      const pb = absPorts(b)[e.toPort];
      const start = cellCenter(pa.x, pa.y).add(
        new THREE.Vector3(DX[pa.dir] * 0.42, 0.14, DY[pa.dir] * 0.42),
      );
      const end = cellCenter(pb.x, pb.y).add(
        new THREE.Vector3(DX[pb.dir] * 0.42, 0.14, DY[pb.dir] * 0.42),
      );
      const sx = pa.x + DX[pa.dir];
      const sy = pa.y + DY[pa.dir];
      const tx = pb.x + DX[pb.dir];
      const ty = pb.y + DY[pb.dir];
      const pts: THREE.Vector3[] = [start];
      if (s.pipes[key(sx, sy)]) {
        // パイプ網の中を最短経路でたどる
        const prev = new Map<string, string | null>();
        const q: [number, number][] = [[sx, sy]];
        prev.set(key(sx, sy), null);
        const kind = s.pipes[key(sx, sy)].kind;
        while (q.length) {
          const [x, y] = q.shift()!;
          if (x === tx && y === ty) break;
          for (let dd = 0; dd < 4; dd++) {
            const nk = key(x + DX[dd], y + DY[dd]);
            const np = s.pipes[nk];
            if (np && np.built && np.kind === kind && !prev.has(nk)) {
              prev.set(nk, key(x, y));
              q.push([x + DX[dd], y + DY[dd]]);
            }
          }
        }
        const path: string[] = [];
        let cur: string | null | undefined = key(tx, ty);
        if (!prev.has(cur)) continue;
        while (cur) {
          path.unshift(cur);
          cur = prev.get(cur);
        }
        for (const k of path) {
          const [x, y] = k.split(',').map(Number);
          pts.push(cellCenter(x, y).setY(0.14));
        }
      }
      pts.push(end);
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
      const kind = portsOf(a.type, a.size)[e.fromPort].kind;
      this.flows.push({ pts, cum, len: cum[cum.length - 1], kind, node: e.from, port: e.fromPort });
    }
  }

  flowVals: number[] = [];
  updateFlowValues(d: Derived) {
    this.flowVals = this.flows.map((f) => {
      const v = d.values.outs[f.node]?.[f.port];
      if (!v) return -2;
      if (v.n === 0 && v.k === 0 && v.h <= 0) return -2;
      return mindex(v);
    });
  }

  rebuildShelf(bottles: Bottle[]) {
    this.shelfCount = bottles.length;
    this.shelf.clear();
    bottles.forEach((b, i) => {
      const g = glassBottle(1.1);
      const mini = miniDiorama(b.mini, b.pipes);
      mini.scale.setScalar(1.3);
      mini.position.y = -0.1;
      g.add(mini);
      g.userData.mini = mini;
      const { tex } = labelTexture(`#${b.id}`, b.sub ? '詰め直し' : `第${b.gen}世代`);
      const lab = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }),
      );
      lab.scale.set(4, 1, 1);
      lab.position.y = -1.7;
      g.add(lab);
      g.position.copy(this.shelfSlot(i));
      this.shelf.add(g);
    });
  }

  shelfSlot(i: number): THREE.Vector3 {
    const a = -0.6 + i * 0.42;
    return new THREE.Vector3(
      Math.cos(a) * (HALF + 7),
      -3 - (i % 2) * 1.2,
      Math.sin(a) * (HALF + 7),
    );
  }

  // ---- ゴースト ----
  setGhost(
    s: GameState,
    type: BType | 'pipe-m' | 'pipe-r' | 'remove' | null,
    x: number,
    y: number,
    rot: number,
    valid: boolean,
    bottleId: number | null,
  ) {
    if (type == null || x < 0) {
      this.ghost.visible = false;
      this.hoverBox.visible = x >= 0 && type == null;
      if (x >= 0) this.hoverBox.position.copy(cellCenter(x, y)).setY(0.01);
      return;
    }
    this.hoverBox.visible = false;
    this.ghost.visible = true;
    const size =
      type === 'bottle'
        ? (s.bottles.find((b) => b.id === bottleId)?.size ?? 1)
        : type.startsWith('pipe') || type === 'remove'
          ? 1
          : DEFS[type as BType].size;
    const k = `${type}:${rot}:${size}:${bottleId}:${valid}`;
    if (k !== this.ghostKey) {
      this.ghostKey = k;
      this.ghost.clear();
      const tint = valid ? 0x88ccff : 0xff4455;
      const gm = new THREE.MeshBasicMaterial({
        color: tint,
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
      });
      if (type === 'remove') {
        const m = new THREE.Mesh(
          new THREE.BoxGeometry(1, 0.6, 1),
          new THREE.MeshBasicMaterial({
            color: 0xff3040,
            transparent: true,
            opacity: 0.35,
            depthWrite: false,
          }),
        );
        m.position.y = 0.3;
        this.ghost.add(m);
      } else if (type === 'pipe-m' || type === 'pipe-r') {
        const m = new THREE.Mesh(
          new THREE.BoxGeometry(0.4, 0.2, 0.4),
          new THREE.MeshBasicMaterial({
            color: valid ? (type === 'pipe-m' ? AMBER : CYAN) : 0xff4455,
            transparent: true,
            opacity: 0.6,
          }),
        );
        m.position.y = 0.12;
        this.ghost.add(m);
      } else {
        const bv = buildingVisual(type as BType, size);
        bv.group.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = gm;
        });
        bv.group.rotation.y = -rot * (Math.PI / 2);
        bv.group.position.set(size / 2 - 0.5, 0, size / 2 - 0.5);
        this.ghost.add(bv.group);
        portsOf(type as BType, size as 1 | 2).forEach((p) => {
          const r = rotatePort(p, size, rot);
          const m = portMarker(p.io, p.kind);
          m.position.set(r.lx + DX[r.dir] * 0.42, 0.12, r.ly + DY[r.dir] * 0.42);
          m.rotation.y = -r.dir * (Math.PI / 2) + (p.io === 'in' ? Math.PI : 0);
          this.ghost.add(m);
        });
      }
    }
    this.ghost.position.copy(cellCenter(x, y));
  }

  // ---- カメラ ----
  // 画面の上方向に対する北の向き（ラジアン、時計回り）
  get heading(): number {
    return this.az + this.orbit;
  }

  rotateView(dir: number) {
    this.rotIdx += dir;
  }

  zoomBy(delta: number) {
    this.zoomTarget = Math.max(0, Math.min(1, this.zoomTarget + delta));
  }

  setPanorama(on: boolean) {
    this.zoomTarget = on ? 1 : 0;
  }

  buildDistance(): number {
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const t = Math.tan(fov / 2);
    const halfW = HALF + 3.2; // 左のパレット分の余白
    const halfH = (MAP * Math.sin(THREE.MathUtils.degToRad(58))) / 2 + 2.5;
    return Math.max(halfW / (t * this.camera.aspect), halfH / t) * 1.08;
  }

  updateCamera(dt: number) {
    this.zoom += (this.zoomTarget - this.zoom) * Math.min(1, dt * 4);
    const targetAz = this.rotIdx * (Math.PI / 2);
    this.az += (targetAz - this.az) * Math.min(1, dt * 8);
    const z = this.zoom * this.zoom * (3 - 2 * this.zoom);
    const el = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(58, 20, z));
    const dist = THREE.MathUtils.lerp(this.buildDistance(), 78, z);
    const target = new THREE.Vector3(
      THREE.MathUtils.lerp(-1.6, 0, z),
      THREE.MathUtils.lerp(0, -21, z),
      THREE.MathUtils.lerp(0.8, 0, z),
    );
    const az = this.az + this.orbit;
    this.camera.position.set(
      target.x + Math.sin(az) * Math.cos(el) * dist,
      target.y + Math.sin(el) * dist,
      target.z + Math.cos(az) * Math.cos(el) * dist,
    );
    this.camera.lookAt(target);
  }

  pick(clientX: number, clientY: number): { x: number; y: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const p = new THREE.Vector3();
    if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p)) return null;
    const x = Math.floor(p.x + HALF);
    const y = Math.floor(p.z + HALF);
    if (x < 0 || y < 0 || x >= MAP || y >= MAP) return null;
    return { x, y };
  }

  // ---- 毎フレーム ----
  frame(dt: number, paused: boolean) {
    this.time += dt;
    const simDt = paused ? 0 : dt;
    for (const a of [...this.anims]) {
      a.t += dt;
      a.fn(Math.min(1, a.t / a.dur), dt);
      if (a.t >= a.dur) {
        this.anims.splice(this.anims.indexOf(a), 1);
        a.done?.();
      }
    }
    if (this.cleared) this.orbit += dt * 0.05;
    this.updateCamera(dt);
    // 設備の動き
    for (const v of this.vis.values()) {
      const act = v.group.userData.active;
      if (v.spin && act) {
        const r = simDt * (v.spinAxis === 'y' ? 1.5 : 2) * (v.group.userData.rate ?? 1);
        if (v.spinAxis === 'y') v.spin.rotation.y += r;
        else v.spin.rotation.z += r;
      }
      if (v.flicker && act && !paused) {
        const pl = v.pulse ?? { base: 1.6, amp: 0.5, speed: 13 };
        v.flicker.emissiveIntensity =
          pl.base + Math.sin(this.time * pl.speed + v.group.position.x) * pl.amp;
      }
      v.group.children.forEach((c) => {
        if (c.userData.billboard) c.rotation.y = this.az + this.orbit + v.group.rotation.y * -1;
      });
    }
    // 流れる粒
    if (!paused) this.flowPhase += dt * 0.6;
    const o = new THREE.Object3D();
    let n = 0;
    const col = new THREE.Color();
    this.flows.forEach((f, fi) => {
      const mi = this.flowVals[fi] ?? -2;
      if (mi < -1.5 || f.len <= 0) return;
      const count = Math.max(2, Math.ceil(f.len * 2.2));
      const size = 0.06 + Math.min(0.08, Math.max(0, mi) * 0.004);
      if (f.kind === 'm')
        col.setHSL(
          0.09 - Math.min(0.2, Math.max(0, mi) * 0.012),
          1,
          0.6 + Math.min(0.3, Math.max(0, mi) * 0.012),
        );
      else col.setHex(CYAN);
      for (let i = 0; i < count && n < 3000; i++) {
        const u = (((this.flowPhase / Math.max(1, f.len)) * 2 + i / count) % 1) * f.len;
        let j = 1;
        while (j < f.cum.length - 1 && f.cum[j] < u) j++;
        const seg = f.cum[j] - f.cum[j - 1];
        const t = seg > 0 ? (u - f.cum[j - 1]) / seg : 0;
        o.position.lerpVectors(f.pts[j - 1], f.pts[j], t);
        o.position.y += 0.06;
        o.scale.setScalar(size);
        o.updateMatrix();
        this.flowMesh.setMatrixAt(n, o.matrix);
        this.flowMesh.setColorAt(n, col);
        n++;
      }
    });
    this.flowMesh.count = n;
    this.flowMesh.instanceMatrix.needsUpdate = true;
    if (this.flowMesh.instanceColor) this.flowMesh.instanceColor.needsUpdate = true;
    // 井戸
    const disk = this.hole.getObjectByName('disk');
    if (disk && !paused) disk.rotation.z += dt * 0.6;
    const d2 = this.hole.getObjectByName('disk2');
    if (d2 && !paused) d2.rotation.x += dt * 0.8;
    if (this.probeCurve) {
      for (let i = 0; i < 24; i++) {
        const u = (this.flowPhase * 0.15 + i / 24) % 1;
        o.position.copy(this.probeCurve.getPoint(u));
        o.scale.setScalar(1);
        o.updateMatrix();
        this.probeDots.setMatrixAt(i, o.matrix);
      }
      this.probeDots.instanceMatrix.needsUpdate = true;
    }
    // 煙突
    this.updateChimney(simDt);
    // 雲
    this.clouds.forEach((c, i) => {
      if (!paused) c.rotation.z += dt * 0.004 * (i % 2 ? 1 : -1) * (1 + i * 0.3);
    });
    // 世界
    this.world.update(this.worldTarget, this.layer * 0.18, dt, paused);
    this.shelf.children.forEach((g, i) => {
      g.rotation.y += dt * 0.3;
      g.position.y = this.shelfSlot(i).y + Math.sin(this.time * 0.8 + i) * 0.25;
    });
    this.hole.children.forEach((c) => {
      if ((c as THREE.Sprite).isSprite)
        c.scale.setScalar(8 + Math.sin(this.time * 1.5) * 0.6 + (this.holeType % 2 ? 4 : 0));
    });
    this.composer.render();
  }

  updateChimney(dt: number) {
    const pos = this.chimney.geometry.attributes.position as THREE.BufferAttribute;
    const colA = this.chimney.geometry.attributes.color as THREE.BufferAttribute;
    const st = Math.max(0, this.stageKey);
    const hue = (0.08 + st * 0.045) % 1;
    const c = new THREE.Color();
    let spawn = this.gateActive && dt > 0 ? Math.ceil(dt * 70) : 0;
    this.chimneyState.forEach((p, i) => {
      if (p.life < 0) {
        if (spawn > 0) {
          spawn--;
          p.life = 0;
          p.p.copy(this.gatePos);
          // 全方位にランダムに噴き出す（水平の速さ・上向きの速さともにばらつかせる）
          const a = Math.random() * Math.PI * 2;
          const sp = 0.6 + Math.random() ** 0.6 * 3.4;
          p.v.set(Math.cos(a) * sp, 1.5 + Math.random() * 4.5, Math.sin(a) * sp);
          p.seed = Math.random() * 100;
          p.hue = (Math.random() - 0.5) * 0.08;
        } else {
          pos.setXYZ(i, 0, -9999, 0);
          return;
        }
      }
      p.life += dt;
      p.v.y -= 2.5 * dt;
      // ゆらぎ
      const t = p.life * 2 + p.seed;
      p.v.x += Math.sin(t * 1.7) * 1.2 * dt;
      p.v.z += Math.cos(t * 1.3) * 1.2 * dt;
      p.p.addScaledVector(p.v, dt);
      // 岩の上に落ちたものは消え、外に出たものは下の世界へ落ちていく
      const onRock = Math.abs(p.p.x) < HALF && Math.abs(p.p.z) < HALF && p.p.y < 0.05;
      if (onRock || p.p.y < -44) p.life = -1;
      pos.setXYZ(i, p.p.x, p.p.y, p.p.z);
      c.setHSL((hue + p.hue + 1) % 1, 0.9, 0.55 + Math.min(0.2, p.life * 0.05));
      colA.setXYZ(i, c.r, c.g, c.b);
    });
    pos.needsUpdate = true;
    colA.needsUpdate = true;
  }

  // ---- 演出 ----
  playAscend(slotIndex: number, done: () => void) {
    const old = this.rockRoot;
    // 古い岩をそのまま演出用にする
    const newRoot = new THREE.Group();
    const top = old.getObjectByName('top')!.clone();
    const rock = this.rockMesh.clone();
    this.buildingsG = new THREE.Group();
    this.pipesG = new THREE.Group();
    this.portsG = new THREE.Group();
    this.obstaclesG = new THREE.Group();
    old.remove(this.ghost, this.selRing, this.portRing, this.hoverBox, this.flowMesh);
    newRoot.add(
      rock,
      top,
      this.buildingsG,
      this.pipesG,
      this.portsG,
      this.obstaclesG,
      this.ghost,
      this.selRing,
      this.portRing,
      this.hoverBox,
      this.flowMesh,
    );
    this.rockMesh = rock;
    this.vis.clear();
    this.pipeSig = '';
    this.obstacleSig = '';
    this.flows = [];
    this.rockRoot = newRoot;
    newRoot.position.y = -70;
    this.scene.add(newRoot);
    this.shelfLock = true;
    const glass = glassBottle(14);
    glass.position.set(0, -3, 0);
    glass.scale.setScalar(0.001);
    const anim = new THREE.Group();
    this.scene.remove(old);
    anim.add(old, glass);
    this.scene.add(anim);
    const cork = glass.getObjectByName('cork')!;
    const corkY = cork.position.y;
    this.zoomTarget = 1;
    const slot = this.shelfSlot(slotIndex);
    this.anims.push({
      t: 0,
      dur: 6.5,
      fn: (t) => {
        const T = t * 6.5;
        if (T > 1 && T < 2.4) glass.scale.setScalar(Math.max(0.001, (T - 1) / 1.4));
        if (T >= 2.4) glass.scale.setScalar(1);
        cork.position.y = T < 2.4 ? corkY + 6 : T < 3 ? corkY + 6 * (1 - (T - 2.4) / 0.6) : corkY;
        if (T > 3.2) {
          const u = Math.min(1, (T - 3.2) / 1.5);
          const e = u * u * (3 - 2 * u);
          anim.scale.setScalar(1 - e * 0.94);
          anim.position.lerpVectors(new THREE.Vector3(), slot, e);
          anim.rotation.y = e * 3;
        }
        if (T > 4.4) {
          const u = Math.min(1, (T - 4.4) / 1.6);
          const e = 1 - (1 - u) ** 3;
          newRoot.position.y = -70 * (1 - e);
        }
        if (T > 5.6) this.zoomTarget = 0;
      },
      done: () => {
        this.scene.remove(anim);
        newRoot.position.y = 0;
        this.shelfLock = false;
        this.shelfCount = -1;
        this.zoomTarget = 0;
        done();
      },
    });
  }

  playCollapse() {
    this.collapsed = true;
    this.zoomTarget = 0.6;
    const parts = [...this.buildingsG.children, ...this.pipesG.children, ...this.portsG.children];
    const vel = parts.map(
      () =>
        new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 2, (Math.random() - 0.5) * 3),
    );
    const spin = parts.map(
      () => new THREE.Vector3(Math.random() * 3, Math.random() * 3, Math.random() * 3),
    );
    const rockMat = this.rockMesh.material as THREE.MeshStandardMaterial;
    const base = this.rockRoot.position.clone();
    this.anims.push({
      t: 0,
      dur: 7,
      fn: (t, dt) => {
        const T = t * 7;
        const shake = T < 2 ? 0.25 * (1 - T / 2) : 0;
        this.rockRoot.position.set(
          base.x + (Math.random() - 0.5) * shake,
          base.y - Math.max(0, T - 1.5) * Math.max(0, T - 1.5) * 1.2,
          base.z + (Math.random() - 0.5) * shake,
        );
        if (T > 0.8) {
          parts.forEach((p, i) => {
            vel[i].y -= 9.8 * dt;
            p.position.addScaledVector(vel[i], dt);
            p.rotation.x += spin[i].x * dt;
            p.rotation.z += spin[i].z * dt;
          });
        }
        rockMat.color.lerp(new THREE.Color(0x0a0608), dt * 0.6);
        this.lights.hemi.intensity = 0.9 * (1 - t * 0.7);
        this.worldTarget = Math.max(0, this.worldTarget - dt * 1.5); // 世界が風化して崩れていく
        this.scene.background = (this.scene.background as THREE.Color)
          .clone()
          .lerp(new THREE.Color(0x000000), dt);
      },
    });
  }

  playClear() {
    this.cleared = true;
    this.zoomTarget = 1;
    this.bloom.strength = 1.1;
  }

  setPaused(p: boolean) {
    this.renderer.domElement.classList.toggle('paused', p);
  }
}
