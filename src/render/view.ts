import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { cmp } from '../core/big';
import {
  type BType,
  DEFS,
  footprint,
  NAMED,
  orientPort,
  type PipeKind,
  type Pose,
  type Size,
} from '../core/defs';
import { proseText } from '../core/expr';
import { portsOf } from '../core/graph';
import { type Hex, hexAdd, hexKey, hexToXY, parseHex, turn, xyToHex } from '../core/hex';
import {
  absolutePorts,
  type Bottle,
  type Building,
  cellsOf,
  type Derived,
  type DockSpot,
  type GameState,
  mindex,
  portFront,
} from '../core/sim';
import { hasCell, type Terrain } from '../core/terrain';
import { requireValue } from '../required';
import { BANG_CHARGE_SECONDS, BigBang } from './bang';
import { ScaledBloomPass } from './bloom';
import { type FlowEffects, flowDensity, flowMaterial, flowStyleOf, ribbonGeometry } from './flowfx';
import {
  boundsOf,
  centroid,
  fillGeometry,
  gridGeometry,
  HEX_CORNER_RADIUS,
  outlineGeometry,
  rockGeometry,
  topGeometry,
} from './island';
import { Jet } from './jet';
import {
  AMBER,
  CYAN,
  createBuildingVisual,
  DOCKED,
  GLASS,
  glassBottle,
  mat,
  miniDiorama,
  portMarker,
} from './meshes';
import { chasePhase, layerStart, stageAt, worldPhase } from './phase';
import { applyQualityToScene, QUALITY_LEVELS, type RenderQuality } from './quality';
import { cloudTexture, diskTexture, glowTexture, labelTexture } from './textures';
import { Vortex } from './vortex';
import { WorldView } from './world';

const CELESTIAL_HEIGHT = 7.8;
const HOLE_MIN_Y = 2.5;
const HOLE_TOP_MARGIN_PX = 135;
const HOLE_SCALE = 0.22;
const HEMISPHERE_LIGHT_INTENSITY = 0.9;
const SUN = 1.6;
const ROCK = 0x3a3048;
const HOLE_DIM = 0.38;
const COLLAPSED_CELESTIAL_HEIGHT = 0.4;
const SHELF_BOTTLE_RADIUS = 1.1;
const ISLAND_LAYOUT_RADIUS = 11;
export const cellCenter = (h: Hex) => {
  const [x, z] = hexToXY(h);
  return new THREE.Vector3(x, 0, z);
};
const centerOf = (b: Pick<Building, 'q' | 'r' | 'size' | 'rot' | 'mirror'>) => {
  const [x, z] = centroid(cellsOf(b));
  return new THREE.Vector3(x, 0, z);
};
const DOCK_COLOR = { open: GLASS, hit: DOCKED, blocked: 0xff4455 };

const dirVec = (d: number, length: number) =>
  new THREE.Vector3(Math.cos((d * Math.PI) / 3) * length, 0, Math.sin((d * Math.PI) / 3) * length);

interface BuildingVisualState {
  key: string;
  group: THREE.Group;
  spin?: THREE.Object3D;
  spinAxis?: 'y' | 'z';
  flicker?: THREE.MeshStandardMaterial;
  pulse?: { base: number; amp: number; speed: number };
  idleGlow?: number;
  ports: { mesh: THREE.Mesh; id: string }[];
  status: THREE.Mesh;
  bar: THREE.Mesh;
  barBg: THREE.Mesh;
  meshes: THREE.Mesh[];
  built: boolean | null;
  setDocked?: (t: number) => void;
  docked?: boolean;
  dockT?: number;
}

interface FlowPath {
  points: THREE.Vector3[];
  length: number;
  cumulativeDistances: number[];
  kind: 'm' | 'r';
  node: number;
  port: number;
  ribbon?: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
}

interface Figure {
  g: THREE.Group;
  body: THREE.Group;
  mat: THREE.MeshStandardMaterial;
  padMat: THREE.MeshBasicMaterial;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  at: THREE.Vector3;
  y: number;
  buildingVisual: BuildingVisualState | undefined;
  state: 0 | 1 | 2;
  starvationProgress: number;
  born: number;
  jolt: number;
  gone: number | null;
  fell: boolean;
  seed: number;
}

const FIG_BODY_H = 0.34;
const FIG_HEAD_R = 0.1;
const FIG_BODY = new THREE.ConeGeometry(0.13, FIG_BODY_H, 14);
const FIG_HEAD = new THREE.SphereGeometry(FIG_HEAD_R, 14, 10);
const FIG_PAD = new THREE.CircleGeometry(0.2, 24);
const FIG_RING = new THREE.RingGeometry(0.19, 0.24, 32);
const FIG_COLOR = [0xffc35a, 0xff4050, 0xb070ff] as const;
const FIG_FINAL_STARVATION_COLOR = 0x5a5070;
const STARVATION_DISPLAY_THRESHOLD = 0.5;
const FIG_ARRIVAL_SECONDS = 0.7;
const FIG_DEPARTURE_SECONDS = 0.6;
const FIG_DROP_HEIGHT = 1.2;
const easeIn = (x: number) => x * x;

interface Animation {
  t: number;
  durationSeconds: number;
  advance: (t: number, dt: number) => void;
  done?: () => void;
}

const blueprintMat = new THREE.MeshBasicMaterial({
  color: 0x66aaff,
  transparent: true,
  opacity: 0.28,
  wireframe: false,
  depthWrite: false,
});

const ASCENSION_BANG_SECONDS = 3.4;

const barWidth = (size: Size) => (size === 1 ? 0.8 : 1.5);

export class GameView {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  bloom: ScaledBloomPass;
  readonly bloomAllowed = !(import.meta.env.DEV && import.meta.env.VITE_E2E === '1');
  quality: RenderQuality = QUALITY_LEVELS[0];
  private qualityRefreshMs = 0;
  rockRoot = new THREE.Group();
  buildingsG = new THREE.Group();
  pipesG = new THREE.Group();
  portsG = new THREE.Group();
  islandG = new THREE.Group();
  terrain: Terrain | null = null;
  bounds = { x: 0, z: 0, r: 9 };
  ghost = new THREE.Group();
  ghostKey = '';
  docksG = new THREE.Group();
  docksKey = '';
  dockMats: { m: THREE.MeshBasicMaterial; base: number }[] = [];
  dockPreview: number | null = null;
  linksG = new THREE.Group();
  linksKey = '';
  selRing: THREE.Mesh;
  selKey = '';
  portRing: THREE.Mesh;
  hoverBox: THREE.Mesh;
  buildingVisualsById = new Map<number, BuildingVisualState>();
  pipeSig = '';
  flows: FlowPath[] = [];
  flowMesh: THREE.InstancedMesh;
  flowPhase = 0;
  flowEffects: FlowEffects = 'rich';

  setQuality(level: number) {
    const quality = QUALITY_LEVELS[level];
    if (!quality || quality === this.quality) return;
    this.quality = quality;
    this.setFlowEffects(quality.flowEffects);
    const pixelRatio = this.pixelRatio();
    this.renderer.setPixelRatio(pixelRatio);
    this.composer.setPixelRatio(pixelRatio);
    this.bloom.setScale(quality.bloomScale);
    this.bloom.enabled = this.bloomAllowed && quality.bloomScale > 0;
    this.resize();
    applyQualityToScene(this.scene, quality);
  }

  private pixelRatio() {
    return Math.min(this.quality.pixelRatioCap, window.devicePixelRatio);
  }

  private refreshQuality(dt: number) {
    if (this.quality === QUALITY_LEVELS[0]) return;
    this.qualityRefreshMs += dt * 1000;
    if (this.qualityRefreshMs < 1000) return;
    this.qualityRefreshMs = 0;
    applyQualityToScene(this.scene, this.quality);
  }

  setFlowEffects(effects: FlowEffects) {
    if (effects === this.flowEffects) return;
    this.flowEffects = effects;
    this.pipeSig = '';
  }
  jetTime = 0;
  holeY = CELESTIAL_HEIGHT;
  hole = new THREE.Group();
  holeType = -1;
  jet = new Jet();
  jetDots: THREE.InstancedMesh;
  holeNear = 1;
  jetPower = 1;
  holeDrop = 0;
  chimney: THREE.Points;
  chimneyState: { p: THREE.Vector3; v: THREE.Vector3; life: number; seed: number; hue: number }[] =
    [];
  gatePos = new THREE.Vector3();
  gateActive = 0;
  clouds: THREE.Mesh[] = [];
  worldRoot = new THREE.Group();
  world = new WorldView();
  private bang = new BigBang();
  private worldHeld = false;
  worldTarget = 0;
  worldShown = 0;
  worldOverride: number | null = null;
  stageKey = -1;
  layer = 0;
  stars: THREE.Points;
  constellations: { g: THREE.Group; id: string; index: number; mats: THREE.Material[] }[] = [];
  shelf = new THREE.Group();
  shelfCount = -1;
  shelfLock = false;
  frozen = false;
  workersG = new THREE.Group();
  figures = new Map<string, Figure>();
  leaving: Figure[] = [];
  workersMode = false;
  popCount = 0;
  rotIdx = 0;
  az = 0;
  zoom = 0;
  zoomTarget = 0;
  animations: Animation[] = [];
  collapsed = false;
  cleared = false;
  orbit = 0;
  lights: { hemi: THREE.HemisphereLight; sun: THREE.DirectionalLight };
  collapseAnim: Animation | null = null;
  collapsedLook: {
    hemi: number;
    sun: number;
    exposure: number;
    background: THREE.Color;
    rock: THREE.Color;
    hole: number;
    drop: number;
    jet: number;
  } | null = null;
  rockMat = new THREE.MeshStandardMaterial({
    color: ROCK,
    roughness: 0.95,
    flatShading: true,
  });
  private islandTop!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private islandGrid!: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  time = 0;
  stageChanged: ((stage: number, layer: number, newLayer: boolean) => void) | null = null;

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    container.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 2000);
    this.scene.background = new THREE.Color(0x07040f);

    const hemi = new THREE.HemisphereLight(0x9a8cff, 0x201020, HEMISPHERE_LIGHT_INTENSITY);
    const sun = new THREE.DirectionalLight(0xfff0dd, SUN);
    sun.position.set(-12, 20, 10);
    this.scene.add(hemi, sun);
    this.lights = { hemi, sun };

    this.rockRoot.add(
      this.islandG,
      this.buildingsG,
      this.pipesG,
      this.portsG,
      this.ghost,
      this.docksG,
      this.linksG,
      this.workersG,
    );
    this.scene.add(this.rockRoot);

    this.selRing = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }),
    );
    this.selRing.position.y = 0.03;
    this.selRing.visible = false;
    this.rockRoot.add(this.selRing);
    this.portRing = new THREE.Mesh(
      new THREE.RingGeometry(0.22, 0.32, 24),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthTest: false }),
    );
    this.portRing.rotation.x = -Math.PI / 2;
    this.portRing.renderOrder = 12;
    this.portRing.visible = false;
    this.rockRoot.add(this.portRing);
    this.hoverBox = new THREE.Mesh(
      fillGeometry([{ q: 0, r: 0 }]),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
      }),
    );
    this.hoverBox.position.y = 0.01;
    this.hoverBox.visible = false;
    this.rockRoot.add(this.hoverBox);

    this.flowMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      3000,
    );
    this.flowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.flowMesh.setColorAt(0, new THREE.Color());
    this.flowMesh.count = 0;
    this.flowMesh.frustumCulled = false;
    this.rockRoot.add(this.flowMesh);

    this.hole.scale.setScalar(HOLE_SCALE);
    this.scene.add(this.hole, this.jet.group);
    this.jetDots = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.035, 8, 6),
      new THREE.MeshBasicMaterial({
        color: 0xd0b8ff,
        transparent: true,
        opacity: 0.5,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      14,
    );
    this.jetDots.frustumCulled = false;
    this.scene.add(this.jetDots);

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
    this.worldRoot.add(this.world.group, this.bang.group);
    this.scene.add(this.worldRoot);
    const wl = new THREE.PointLight(0xffeedd, 400, 120);
    wl.position.set(0, -20, 0);
    this.scene.add(wl);

    this.stars = this.makeStars();
    this.scene.add(this.stars);
    this.makeConstellations();
    this.scene.add(this.shelf);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new ScaledBloomPass(new THREE.Vector2(256, 256), 0.75, 0.5, 0.82);
    this.bloom.enabled = this.bloomAllowed;
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  async warmUp(s: GameState, d: Derived) {
    this.sync(s, d, null);
    const samples = this.samples();
    const { renderer, bloom } = this;
    const quads = new THREE.Group();
    const plane = new THREE.PlaneGeometry();
    if (bloom.enabled)
      for (const m of [
        bloom.materialHighPassFilter,
        ...bloom.separableBlurMaterials,
        bloom.compositeMaterial,
        bloom.blendMaterial,
      ])
        quads.add(new THREE.Mesh(plane, m));
    renderer.setRenderTarget(this.composer.readBuffer);
    const jobs = [
      renderer.compileAsync(quads, this.camera),
      renderer.compileAsync(samples, this.camera, this.scene),
    ];
    for (const p of [8, 0]) {
      this.world.update(p, 0, 0, true);
      jobs.push(renderer.compileAsync(this.scene, this.camera));
    }
    renderer.setRenderTarget(null);
    await Promise.all(jobs);
    this.frame(0, true);
  }

  private samples(): THREE.Group {
    const g = new THREE.Group();
    const geo = new THREE.BoxGeometry();
    for (const type of Object.keys(DEFS) as BType[])
      g.add(createBuildingVisual(type, DEFS[type].size, false).group);
    g.add(
      glassBottle(1),
      portMarker('in', 'm'),
      miniDiorama({ land: [{ q: 0, r: 0 }], mini: [], pipes: [] }),
      new THREE.Mesh(geo, blueprintMat),
      new THREE.Mesh(geo, mat(0x201810, AMBER, 0.7, { transparent: true, opacity: 0.85 })),
    );
    const ribbon = ribbonGeometry([new THREE.Vector3(), new THREE.Vector3(1, 0, 0)], [0, 1]);
    for (const style of ['stream', 'plasma'] as const)
      g.add(new THREE.Mesh(ribbon, flowMaterial(style, new THREE.Color(AMBER))));
    return g;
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
    NAMED.forEach((namedNumber, index) => {
      if (index < 2) return;
      const g = new THREE.Group();
      const special = namedNumber.id === 'graham' || namedNumber.id === 'tree3';
      const color = special ? (namedNumber.id === 'graham' ? 0xffd27a : 0x9affc8) : 0xcfd8ff;
      const points: THREE.Vector3[] = [];
      let a = index * 7919;
      const r = () => {
        a = (a * 16807) % 2147483647;
        return a / 2147483647;
      };
      const n = 4 + (index % 4) + (special ? 3 : 0);
      for (let i = 0; i < n; i++)
        points.push(new THREE.Vector3((r() - 0.5) * 40, (r() - 0.5) * 26, 0));
      const mats: THREE.Material[] = [];
      for (const p of points) {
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
        points.flatMap((p, i) => (i ? [points[i - 1], p] : [])),
      );
      const lm = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.35 });
      mats.push(lm);
      g.add(new THREE.LineSegments(lg, lm));
      const { tex } = labelTexture(
        namedNumber.name,
        proseText(namedNumber.note),
        special ? '#ffd27a' : '#e8e0ff',
      );
      const labelMaterial = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
      });
      mats.push(labelMaterial);
      const label = new THREE.Sprite(labelMaterial);
      label.scale.set(44, 11, 1);
      label.position.set(0, -20, 0);
      g.add(label);
      const azi = index * 2.399963 + 0.6;
      const el = 0.12 + ((index * 3) % 7) * 0.07;
      const dist = special ? 520 : 380;
      g.position.set(
        Math.sin(azi) * Math.cos(el) * dist,
        Math.sin(el) * dist - 40,
        Math.cos(azi) * Math.cos(el) * dist,
      );
      g.lookAt(0, -10, 0);
      g.userData.base = g.position.clone();
      this.constellations.push({ g, id: namedNumber.id, index, mats });
      this.scene.add(g);
    });
  }

  makeHole(type: number) {
    this.hole.clear();
    const palette = [
      ['rgba(255,170,80,0.9)', 'rgba(255,60,20,0.5)', 0x000000, 0xff9a50],
      ['rgba(200,230,255,0.9)', 'rgba(80,120,255,0.5)', 0xffffff, 0x8ab4ff],
      ['rgba(220,120,255,0.9)', 'rgba(90,40,200,0.5)', 0x100020, 0xb070ff],
      ['rgba(120,255,240,0.9)', 'rgba(20,120,200,0.5)', 0xaaffff, 0x60e0e8],
    ][type] as [string, string, number, number];
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(2.2, 32, 16),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(palette[2]).multiplyScalar(HOLE_DIM),
      }),
    );
    const disk = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 14),
      new THREE.MeshBasicMaterial({
        map: diskTexture(palette[0], palette[1]),
        transparent: true,
        opacity: HOLE_DIM,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    disk.rotation.x = -Math.PI / 2;
    disk.name = 'disk';
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture(palette[0].replace('0.9', '0.8')),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        opacity: HOLE_DIM * 0.7,
      }),
    );
    halo.scale.setScalar(type === 1 || type === 3 ? 12 : 8);
    this.hole.add(halo, disk, core);
    if (type === 2) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(3, 0.25, 12, 64),
        mat(0x200040, 0xc070ff, 2 * HOLE_DIM),
      );
      ring.name = 'disk2';
      this.hole.add(ring);
    }
    this.jet.setColor(palette[3]);
    (this.jetDots.material as THREE.MeshBasicMaterial).color.setHex(palette[3]);
  }

  rebuildIsland(t: Terrain) {
    this.terrain = t;
    const cells = Object.keys(t.cells).map(parseHex);
    this.bounds = boundsOf(cells);
    this.islandG.clear();
    this.islandTop = new THREE.Mesh(
      topGeometry(cells),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
    );
    this.islandGrid = new THREE.LineSegments(
      gridGeometry(cells),
      new THREE.LineBasicMaterial({ color: 0xaa96ff, transparent: true, opacity: 0.2 }),
    );
    this.islandGrid.position.y = 0.004;
    const rock = new THREE.Mesh(rockGeometry(cells), this.rockMat);
    this.islandG.add(rock, this.islandTop, this.islandGrid);
  }

  sync(s: GameState, d: Derived, selected: number | null, hotPort: string | null = null) {
    if (s.wellType !== this.holeType) {
      this.holeType = s.wellType;
      this.makeHole(s.wellType);
    }
    if (this.collapsed) return;
    const gate = s.buildings.find((b) => b.type === 'gate');
    if (gate) this.gatePos.copy(cellCenter(gate)).setY(1.7);
    this.gateActive = cmp(d.gate, { n: 0, k: 0, h: 0.5 }) > 0 ? 1 : 0;

    if (s.terrain !== this.terrain) this.rebuildIsland(s.terrain);

    this.portRing.visible = false;
    const byNode = new Map<number, number>();
    d.nodeIds.forEach((id, i) => {
      byNode.set(id, i);
    });
    const parts = new Set([...d.docks.values()].filter((k) => k.live).map((k) => k.bottle.id));
    this.syncLinks(s, d);
    const alive = new Set<number>();
    for (const b of s.buildings) {
      alive.add(b.id);
      const k = `${b.type}:${hexKey(b)}:${b.rot}:${b.mirror}:${b.size}:${b.bottleId}`;
      let v = this.buildingVisualsById.get(b.id);
      if (!v || v.key !== k) {
        if (v) this.disposeBuildingVisual(v);
        v = this.makeBuildingVisual(s, b, k);
        this.buildingVisualsById.set(b.id, v);
      }
      if (v.built !== b.built) {
        v.built = b.built;
        for (const m of v.meshes) m.material = b.built ? m.userData.orig : blueprintMat;
      }
      v.bar.visible = v.barBg.visible = !b.built;
      if (!b.built) {
        const p = b.cost > 0 ? b.progress / b.cost : 1;
        v.bar.scale.x = Math.max(0.001, p);
        v.bar.position.x = (-(1 - p) * barWidth(b.size)) / 2;
      }
      const st = v.status.material as THREE.MeshBasicMaterial;
      const part = parts.has(b.id);
      v.docked = part;
      v.status.visible = b.autoStop || b.manualStop;
      st.color.setHex(b.autoStop ? 0xff3040 : 0x888888);
      st.opacity = b.autoStop ? 0.5 + 0.5 * Math.sin(this.time * 8) : 0.7;
      for (const p of v.ports) {
        const on = d.connected.get(p.id);
        const hot = p.id === hotPort;
        const call = !hot && !on && b.type === 'gate';
        const wave = Math.sin(this.time * (call ? 4 : 10));
        (p.mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = hot
          ? 3 + wave
          : call
            ? 2.2 + wave
            : on
              ? 1.6
              : 0.25;
        (p.mesh.material as THREE.MeshStandardMaterial).opacity = hot || on || call ? 1 : 0.6;
        p.mesh.scale.setScalar(hot ? 2 + 0.3 * wave : call ? 1.6 + 0.2 * wave : 1);
        p.mesh.visible = hot || !d.closed.has(p.id);
        p.mesh.position.y = hot || call ? 0.3 : 0.12;
        if (hot) {
          const ring = this.portRing;
          ring.visible = true;
          ring.position.copy(p.mesh.position).setY(0.04);
          ring.scale.setScalar(1.4 + 0.25 * Math.sin(this.time * 10));
        }
      }
      v.group.userData.active =
        b.built &&
        !b.autoStop &&
        !b.manualStop &&
        !part &&
        (b.type !== 'gate' || d.breakdown.gate > 0);
      v.group.userData.rate =
        b.type === 'iterator' &&
        byNode.has(b.id) &&
        !d.graph.nodes[requireValue(byNode.get(b.id))].hasCountInput
          ? d.speed
          : 1;
    }
    for (const [id, v] of this.buildingVisualsById) {
      if (!alive.has(id)) {
        this.disposeBuildingVisual(v);
        this.buildingVisualsById.delete(id);
      }
    }
    const sel = selected != null ? s.buildings.find((b) => b.id === selected) : null;
    this.selRing.visible = !!sel;
    if (sel) {
      const k = `${hexKey(sel)}:${sel.size}:${sel.rot}:${sel.mirror}`;
      if (k !== this.selKey) {
        this.selKey = k;
        this.selRing.geometry.dispose();
        this.selRing.geometry = outlineGeometry(cellsOf(sel), 0.08);
      }
    }

    const psig =
      Object.values(s.pipes)
        .map(
          (p) =>
            `${hexKey(p)},${p.kind},${d.badNets.has(hexKey(p)) ? 1 : 0},${d.pipeEnds.get(hexKey(p))?.join('')}`,
        )
        .join(';') +
      '|' +
      s.buildings.map((b) => `${b.id}:${hexKey(b)}:${b.rot}:${b.mirror}:${b.built}`).join(';') +
      '|' +
      [...d.closed].join();
    if (psig !== this.pipeSig) {
      this.pipeSig = psig;
      this.rebuildPipes(s, d);
    }
    this.updateFlowValues(d);

    this.syncWorkers(s, d);
    if (this.frozen) return;

    this.worldTarget = worldPhase(d.matter);
    if (this.stageKey < 0) this.worldShown = this.worldTarget;

    const gi = mindex(d.matter);
    const targetId =
      s.gen <= 7
        ? ['oku', 'centillion', 'micrillion', 'googolplex', 'tet100', 'arrowgoogol', 'graham'][
            s.gen - 1
          ]
        : 'graham';
    for (const c of this.constellations) {
      const namedNumber = NAMED[c.index];
      const diff = mindex(namedNumber.value) - gi;
      let scale = 0.8;
      let op = 0.5;
      let dist = 1;
      if (namedNumber.id === 'tree3') {
        op = 0.45;
        scale = 1;
      } else if (diff <= 0) {
        op = 0.18;
        scale = 0.55;
        dist = 1.25;
      } else if (namedNumber.id === targetId) {
        const near = Math.max(0, 1 - diff / 6);
        scale = 1.1 + near * 1.4;
        op = 0.7 + near * 0.3;
        dist = 1 - near * 0.35;
      } else if (namedNumber.id === 'graham') {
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

    if (!this.shelfLock && s.bottles.length !== this.shelfCount) this.rebuildShelf(s.bottles);
  }

  makeBuildingVisual(s: GameState, b: Building, k: string): BuildingVisualState {
    let mini: THREE.Object3D | undefined;
    const bt = b.bottleId != null ? s.bottles.find((x) => x.id === b.bottleId) : undefined;
    if (bt) mini = miniDiorama(bt);
    const buildingVisual = createBuildingVisual(b.type, b.size, b.mirror, mini);
    const g = buildingVisual.group;
    g.position.copy(centerOf(b));
    g.rotation.y = -b.rot * (Math.PI / 3);
    const meshes: THREE.Mesh[] = [];
    g.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.userData.orig = m.material;
        meshes.push(m);
      }
    });
    const base = footprint(b.size, { rot: 0, mirror: b.mirror });
    const status = new THREE.Mesh(
      outlineGeometry(base, 0.1, centroid(base)),
      new THREE.MeshBasicMaterial({ color: 0xff3040, transparent: true }),
    );
    status.position.y = 0.04;
    g.add(status);
    const barBg = new THREE.Mesh(
      new THREE.PlaneGeometry(barWidth(b.size), 0.1),
      new THREE.MeshBasicMaterial({ color: 0x222244, depthTest: false, transparent: true }),
    );
    const bar = new THREE.Mesh(
      new THREE.PlaneGeometry(barWidth(b.size), 0.1),
      new THREE.MeshBasicMaterial({ color: 0x88ccff, depthTest: false, transparent: true }),
    );
    const barG = new THREE.Group();
    barG.add(barBg, bar);
    barG.position.y = 1.4;
    barG.rotation.y = b.rot * (Math.PI / 3);
    barBg.renderOrder = 10;
    bar.renderOrder = 11;
    bar.position.z = 0.001;
    g.add(barG);
    barG.userData.billboard = true;
    this.buildingsG.add(g);
    const ports: BuildingVisualState['ports'] = [];
    portsOf(b.type, b.size).forEach((p, portIndex) => {
      const r = orientPort(p, b);
      const m = portMarker(p.io, p.kind);
      (m.material as THREE.MeshStandardMaterial).transparent = true;
      m.position
        .copy(cellCenter(hexAdd(b, r)))
        .add(dirVec(r.dir, 0.42))
        .setY(0.12);
      m.rotation.y = -r.dir * (Math.PI / 3) + (p.io === 'in' ? Math.PI : 0);
      this.portsG.add(m);
      ports.push({ mesh: m, id: `${b.id}:${portIndex}` });
    });
    return {
      key: k,
      group: g,
      spin: buildingVisual.spin,
      spinAxis: buildingVisual.spinAxis,
      flicker: buildingVisual.flicker,
      pulse: buildingVisual.pulse,
      idleGlow: buildingVisual.idleGlow,
      setDocked: buildingVisual.setDocked,
      ports,
      status,
      bar,
      barBg,
      meshes,
      built: null,
    };
  }

  disposeBuildingVisual(v: BuildingVisualState) {
    this.buildingsG.remove(v.group);
    for (const p of v.ports) {
      this.portsG.remove(p.mesh);
    }
  }

  rebuildPipes(s: GameState, d: Derived) {
    this.pipesG.clear();
    const geoC = new THREE.CylinderGeometry(0.16, 0.16, 0.2, 6);
    const geoArm = new THREE.BoxGeometry(0.5, 0.14, 0.16);
    const shut = new Map<string, boolean>();
    for (const b of s.buildings)
      for (const p of absolutePorts(b)) {
        const cut = d.closed.get(`${b.id}:${p.portIndex}`);
        if (cut != null) shut.set(`${hexKey(portFront(p))}:${turn(p.dir, 3)}:${p.kind}`, cut);
      }
    for (const p of Object.values(s.pipes)) {
      const bad = d.badNets.has(hexKey(p));
      const color = bad ? 0xff2030 : p.kind === 'm' ? AMBER : CYAN;
      const glowing = bad ? 1.5 : flowStyleOf(this.flowEffects, p.kind) === 'beads' ? 0.7 : 0.18;
      const m = mat(0x201810, color, glowing, { transparent: true, opacity: 0.85 });
      const c = cellCenter(p).setY(0.12);
      const ends = d.pipeEnds.get(hexKey(p)) ?? [];
      const cut = ends.some((dd) => shut.get(`${hexKey(p)}:${dd}:${p.kind}`));
      const center = new THREE.Mesh(geoC, cut ? mat(0x201010, 0xff2030, 1.5) : m);
      center.position.copy(c);
      if (cut) center.scale.set(1.3, 1.3, 1.3);
      this.pipesG.add(center);
      for (const dd of ends) {
        if (shut.has(`${hexKey(p)}:${dd}:${p.kind}`)) continue;
        const arm = new THREE.Mesh(geoArm, m);
        arm.position.copy(c).add(dirVec(dd, 0.25));
        arm.rotation.y = -dd * (Math.PI / 3);
        this.pipesG.add(arm);
      }
    }
    this.computeFlows(s, d);
  }

  computeFlows(s: GameState, d: Derived) {
    this.flows = [];
    const byId = new Map(s.buildings.map((b) => [b.id, b]));
    for (const e of d.graph.edges) {
      const a = byId.get(d.nodeIds[e.from]);
      const b = byId.get(d.nodeIds[e.to]);
      if (!a || !b) continue;
      const pa = absolutePorts(a)[e.fromPort];
      const pb = absolutePorts(b)[e.toPort];
      const points = [
        cellCenter(pa.at).add(dirVec(pa.dir, 0.42)),
        ...(d.routes.get(`${e.to}:${e.toPort}`) ?? []).map(cellCenter),
        cellCenter(pb.at).add(dirVec(pb.dir, 0.42)),
      ];
      for (const p of points) p.y = 0.14;
      const cumulativeDistances = [0];
      for (let i = 1; i < points.length; i++)
        cumulativeDistances.push(cumulativeDistances[i - 1] + points[i].distanceTo(points[i - 1]));
      const kind = portsOf(a.type, a.size)[e.fromPort].kind as PipeKind;
      const style = flowStyleOf(this.flowEffects, kind);
      const ribbon =
        style === 'beads'
          ? undefined
          : new THREE.Mesh(
              ribbonGeometry(points, cumulativeDistances),
              flowMaterial(style, new THREE.Color(kind === 'm' ? AMBER : CYAN)),
            );
      if (ribbon) {
        ribbon.renderOrder = 5;
        this.pipesG.add(ribbon);
      }
      this.flows.push({
        ribbon,
        points,
        cumulativeDistances,
        length: cumulativeDistances[cumulativeDistances.length - 1],
        kind,
        node: e.from,
        port: e.fromPort,
      });
    }
  }

  flowValues: number[] = [];
  updateFlowValues(d: Derived) {
    this.flowValues = this.flows.map((f) => {
      const v = d.values.outputs[f.node]?.[f.port];
      if (!v) return -2;
      if (v.n === 0 && v.k === 0 && v.h <= 0) return -2;
      return mindex(v);
    });
  }

  syncWorkers(s: GameState, d: Derived) {
    const mode = this.frozen;
    const quiet = mode !== this.workersMode;
    if (quiet) {
      for (const f of [...this.figures.values(), ...this.leaving]) this.dropFigure(f);
      this.figures.clear();
      this.leaving = [];
      this.workersMode = mode;
    }
    const count = s.pop?.count ?? 0;
    const starved = count < this.popCount;
    this.popCount = count;
    const seen = new Set<string>();
    for (const w of d.workers) {
      const id = `${w.cellKey}#${w.slotIndex}`;
      seen.add(id);
      const state = w.isDeviant
        ? w.starvationProgress >= STARVATION_DISPLAY_THRESHOLD
          ? 2
          : 1
        : 0;
      let f = this.figures.get(id);
      const v = this.buildingVisualsById.get(w.buildingId);
      if (!f) {
        f = this.makeFigure(w.cellKey, w.slotIndex, quiet);
        f.buildingVisual = v;
        f.y = f.g.position.y = this.surfaceY(f.at, v);
        f.state = state;
        this.figures.set(id, f);
      } else if (v !== f.buildingVisual) {
        f.buildingVisual = v;
        f.y = this.surfaceY(f.at, v);
      }
      if (f.state !== state) f.jolt = 0;
      f.state = state;
      f.starvationProgress = w.starvationProgress;
    }
    for (const [id, f] of this.figures) {
      if (seen.has(id)) continue;
      this.figures.delete(id);
      f.gone = 0;
      f.fell = starved && f.state > 0;
      this.leaving.push(f);
    }
  }

  makeFigure(key: string, i: number, quiet: boolean): Figure {
    const h = parseHex(key);
    const at = cellCenter(h);
    if (i > 0) at.add(dirVec(i * 2, 0.22));
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: FIG_COLOR[0],
      emissive: FIG_COLOR[0],
      emissiveIntensity: 0.6,
      roughness: 0.5,
      transparent: true,
    });
    const body = new THREE.Group();
    const torso = new THREE.Mesh(FIG_BODY, mat);
    torso.position.y = FIG_BODY_H / 2;
    const head = new THREE.Mesh(FIG_HEAD, mat);
    head.position.y = FIG_BODY_H + FIG_HEAD_R * 0.8;
    body.add(torso, head);
    body.userData.head = head;
    const padMat = new THREE.MeshBasicMaterial({
      color: FIG_COLOR[0],
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const pad = new THREE.Mesh(FIG_PAD, padMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.012;
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(FIG_RING, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    g.add(body, pad, ring);
    g.position.copy(at);
    this.workersG.add(g);
    return {
      g,
      body,
      mat,
      padMat,
      ring,
      ringMat,
      at,
      y: 0,
      buildingVisual: undefined,
      state: 0,
      starvationProgress: 0,
      born: quiet ? 1 : 0,
      jolt: 1,
      gone: null,
      fell: false,
      seed: (h.q * 7.3 + h.r * 3.1 + i) % (Math.PI * 2),
    };
  }

  dropFigure(f: Figure) {
    this.workersG.remove(f.g);
    f.mat.dispose();
    f.padMat.dispose();
    f.ringMat.dispose();
  }

  surfaceY(at: THREE.Vector3, v: BuildingVisualState | undefined): number {
    if (!v) return 0;
    this.rockRoot.updateMatrixWorld(true);
    const from = this.workersG.localToWorld(at.clone().setY(30));
    const ray = new THREE.Raycaster(from, new THREE.Vector3(0, -1, 0));
    const skip = new Set<THREE.Object3D>([v.status, v.bar, v.barBg]);
    const shown = (o: THREE.Object3D | null): boolean => !o || (o.visible && shown(o.parent));
    const targets = v.meshes.filter((m) => !skip.has(m) && shown(m));
    const hit = ray.intersectObjects(targets, false)[0];
    return hit ? Math.max(0, this.workersG.worldToLocal(hit.point).y) : 0;
  }

  updateFigures(dt: number) {
    const col = new THREE.Color();
    for (const f of this.figures.values()) {
      const t = this.time + f.seed;
      if (f.born < 1) f.born = Math.min(1, f.born + dt / FIG_ARRIVAL_SECONDS);
      const b = f.born;
      const drop = b < 0.55 ? 1 - easeIn(b / 0.55) : 0;
      const squash = b >= 0.55 ? Math.sin(((b - 0.55) / 0.45) * Math.PI) * 0.35 * (1 - b) * 2 : 0;
      const ripple = b < 0.55 ? 0 : (b - 0.55) / 0.45;
      if (f.jolt < 1) f.jolt = Math.min(1, f.jolt + dt / 0.5);
      const jolt = f.jolt < 1 ? Math.sin(f.jolt * Math.PI * 6) * (1 - f.jolt) : 0;
      const h = f.starvationProgress;
      const target = FIG_COLOR[f.state];
      col.setHex(target);
      if (f.state === 2) col.lerp(new THREE.Color(FIG_FINAL_STARVATION_COLOR), h);
      f.mat.color.lerp(col, Math.min(1, dt * 8));
      f.mat.emissive.copy(f.mat.color);
      f.padMat.color.copy(f.mat.color);
      const body = f.body;
      const head = body.userData.head as THREE.Mesh;
      body.rotation.set(0, 0, 0);
      body.position.set(0, 0, 0);
      head.position.set(0, FIG_BODY_H + FIG_HEAD_R * 0.8, 0);
      let scale = 1;
      if (f.state === 0) {
        body.position.y = Math.abs(Math.sin(t * 3)) * 0.04;
        f.mat.emissiveIntensity = 0.55;
        f.padMat.opacity = 0.5;
      } else if (f.state === 1) {
        head.position.x = Math.sin(t * 9) * 0.035;
        body.rotation.z = Math.sin(t * 4.5) * 0.1;
        f.mat.emissiveIntensity = 0.7 + 0.3 * Math.sin(t * 6);
        f.padMat.opacity = 0.6;
      } else {
        body.rotation.z = 0.25 + 0.35 * h;
        head.position.y -= FIG_HEAD_R * (0.4 + 0.6 * h);
        head.position.x = FIG_HEAD_R * 0.5;
        scale = 1 - 0.15 * h;
        const beat = 0.5 + 0.5 * Math.sin(t * (3 + 9 * h));
        f.mat.emissiveIntensity = 0.2 + 0.8 * beat;
        f.padMat.opacity = 0.3 + 0.4 * beat;
      }
      body.rotation.z += jolt * 0.35;
      f.mat.emissiveIntensity += (f.jolt < 1 ? 1.5 * (1 - f.jolt) : 0) + (b < 1 ? 1 - b : 0);
      const crouch = f.state === 2 ? 1 - 0.2 * h : 1;
      body.scale.set(scale * (1 + squash), scale * crouch * (1 - squash), scale * (1 + squash));
      body.position.y += drop * FIG_DROP_HEIGHT;
      f.mat.opacity = Math.min(1, b * 3);
      f.g.position.y += (f.y - f.g.position.y) * Math.min(1, dt * 10);
      f.ring.visible = ripple > 0 && ripple < 1;
      f.ring.scale.setScalar(0.4 + ripple * 2.2);
      f.ringMat.color.copy(f.mat.color);
      f.ringMat.opacity = (1 - ripple) * 0.9;
    }
    this.leaving = this.leaving.filter((f) => {
      f.gone = (f.gone ?? 0) + dt / FIG_DEPARTURE_SECONDS;
      const k = Math.min(1, f.gone);
      if (f.fell) {
        f.body.rotation.z = 0.6 + easeIn(k) * (Math.PI / 2 - 0.6);
        f.body.position.y = -k * 0.1;
      } else {
        f.body.position.y = easeIn(k) * FIG_DROP_HEIGHT;
        f.body.scale.setScalar(1 - 0.5 * k);
      }
      f.mat.opacity = 1 - k;
      f.padMat.opacity = 0.5 * (1 - k);
      f.ring.visible = false;
      if (k < 1) return true;
      this.dropFigure(f);
      return false;
    });
  }

  rebuildShelf(bottles: Bottle[]) {
    this.shelfCount = bottles.length;
    this.shelf.clear();
    bottles.forEach((b, i) => {
      const g = glassBottle(SHELF_BOTTLE_RADIUS);
      const mini = miniDiorama(b);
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
      g.position.copy(this.shelfPos(i));
      this.shelf.add(g);
    });
  }

  shelfPos(i: number): THREE.Vector3 {
    const p = this.shelfSlot(i);
    p.y += Math.sin(this.time * 0.8 + i) * 0.25;
    return p;
  }

  shelfSlot(i: number): THREE.Vector3 {
    const a = -0.6 + i * 0.42;
    return new THREE.Vector3(
      Math.cos(a) * (ISLAND_LAYOUT_RADIUS + 7),
      -3 - (i % 2) * 1.2,
      Math.sin(a) * (ISLAND_LAYOUT_RADIUS + 7),
    );
  }

  syncLinks(s: GameState, d: Derived) {
    const links = s.buildings.flatMap((b) => {
      const k = d.docks.get(b.id);
      const p = k && absolutePorts(b).find((x) => x.kind === 'b');
      return k && p ? [{ p, live: k.live }] : [];
    });
    const key = links.map(({ p, live }) => `${hexKey(p.at)}:${p.dir}:${live}`).join(';');
    if (key === this.linksKey) return;
    this.linksKey = key;
    for (const o of this.linksG.children) (o as THREE.Mesh).geometry.dispose();
    this.linksG.clear();
    for (const { p, live } of links) {
      const m = new THREE.Mesh(
        new THREE.TorusGeometry(0.38, 0.035, 8, 24, Math.PI),
        mat(0x10241a, DOCKED, live ? 1.2 : 0.2),
      );
      m.position.copy(cellCenter(p.at)).add(dirVec(p.dir, 0.5)).setY(0.15);
      m.rotation.y = -p.dir * (Math.PI / 3);
      this.linksG.add(m);
    }
  }

  setDocks(spots: DockSpot[]) {
    this.dockPreview = spots.find((x) => x.bottle)?.bottle?.id ?? null;
    const key = spots
      .map(
        (x) =>
          `${hexKey(x.port.at)}:${x.port.dir}:${x.state}:${x.bottle && `${hexKey(x.bottle)}:${x.bottle.rot}:${x.bottle.mirror}`}`,
      )
      .join(';');
    if (key !== this.docksKey) {
      this.docksKey = key;
      for (const o of this.docksG.children) (o as THREE.Mesh).geometry.dispose();
      for (const { m } of this.dockMats) m.dispose();
      this.docksG.clear();
      this.dockMats = [];
      for (const x of spots) {
        const cells = x.bottle ? cellsOf(x.bottle) : [x.cell];
        const add = (geo: THREE.BufferGeometry, base: number) => {
          const m = new THREE.MeshBasicMaterial({
            color: DOCK_COLOR[x.state],
            transparent: true,
            depthTest: false,
            depthWrite: false,
          });
          const mesh = new THREE.Mesh(geo, m);
          mesh.renderOrder = 8;
          mesh.position.y = 0.05;
          this.docksG.add(mesh);
          this.dockMats.push({ m, base });
          return mesh;
        };
        add(fillGeometry(cells), 0.3);
        add(outlineGeometry(cells, 0.1), 0.9);
        const bar = add(new THREE.PlaneGeometry(0.7, 0.2).rotateX(-Math.PI / 2), 0.9);
        bar.position.copy(cellCenter(x.port.at)).add(dirVec(x.port.dir, 0.4)).setY(0.05);
        bar.rotation.y = -x.port.dir * (Math.PI / 3);
      }
    }
    const wave = 0.8 + 0.2 * Math.sin(this.time * 5);
    for (const { m, base } of this.dockMats) m.opacity = base * wave;
  }

  setGhost(
    s: GameState,
    type: BType | 'pipe-m' | 'pipe-r' | 'remove' | null,
    at: Hex | null,
    pose: Pose,
    valid: boolean,
    bottleId: number | null,
  ) {
    if (type == null || !at) {
      this.ghost.visible = false;
      this.hoverBox.visible = !!at;
      if (at) this.hoverBox.position.copy(cellCenter(at)).setY(0.01);
      return;
    }
    this.hoverBox.visible = false;
    this.ghost.visible = true;
    const size: Size =
      type === 'bottle'
        ? (s.bottles.find((b) => b.id === bottleId)?.size ?? 1)
        : type.startsWith('pipe') || type === 'remove'
          ? 1
          : DEFS[type as BType].size;
    const docked = type === 'bottle' && this.dockPreview === -1;
    const k = `${type}:${pose.rot}:${pose.mirror}:${size}:${bottleId}:${valid}:${docked}`;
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
          new THREE.CylinderGeometry(HEX_CORNER_RADIUS, HEX_CORNER_RADIUS, 0.6, 6),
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
        const buildingVisual = createBuildingVisual(type as BType, size, pose.mirror);
        buildingVisual.setDocked?.(docked ? 1 : 0);
        buildingVisual.group.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = gm;
        });
        buildingVisual.group.rotation.y = -pose.rot * (Math.PI / 3);
        const [cx, cz] = centroid(footprint(size, pose));
        buildingVisual.group.position.set(cx, 0, cz);
        const area = new THREE.Mesh(fillGeometry(footprint(size, pose)), gm);
        area.position.y = 0.02;
        this.ghost.add(area);
        this.ghost.add(buildingVisual.group);
        (docked ? [] : portsOf(type as BType, size)).forEach((p) => {
          const r = orientPort(p, pose);
          const m = portMarker(p.io, p.kind);
          m.position.copy(cellCenter(r)).add(dirVec(r.dir, 0.42)).setY(0.12);
          m.rotation.y = -r.dir * (Math.PI / 3) + (p.io === 'in' ? Math.PI : 0);
          this.ghost.add(m);
        });
      }
    }
    this.ghost.position.copy(cellCenter(at));
  }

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
    const r = this.bounds.r;
    const halfW = r + 3.2;
    const halfH = r * Math.sin(THREE.MathUtils.degToRad(58)) + 2;
    return Math.max(halfW / (t * this.camera.aspect), halfH / t);
  }

  updateCamera(dt: number) {
    this.zoom += (this.zoomTarget - this.zoom) * Math.min(1, dt * 4);
    const targetAz = this.rotIdx * (Math.PI / 3);
    this.az += (targetAz - this.az) * Math.min(1, dt * 8);
    const z = this.zoom * this.zoom * (3 - 2 * this.zoom);
    const el = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(58, 20, z));
    const dist = THREE.MathUtils.lerp(this.buildDistance(), 78, z);
    const target = new THREE.Vector3(
      THREE.MathUtils.lerp(this.bounds.x - 1.6, 0, z),
      THREE.MathUtils.lerp(0, -21, z),
      THREE.MathUtils.lerp(this.bounds.z + 0.8, 0, z),
    );
    const az = this.az + this.orbit;
    this.camera.position.set(
      target.x + Math.sin(az) * Math.cos(el) * dist,
      target.y + Math.sin(el) * dist,
      target.z + Math.cos(az) * Math.cos(el) * dist,
    );
    this.camera.lookAt(target);
  }

  visibleHoleY(): number {
    if (this.zoom > 0.5) return CELESTIAL_HEIGHT;
    const limit = 1 - (2 * HOLE_TOP_MARGIN_PX) / Math.max(1, this.container.clientHeight);
    this.camera.updateMatrixWorld();
    let y = CELESTIAL_HEIGHT;
    while (y > HOLE_MIN_Y && new THREE.Vector3(0, y, 0).project(this.camera).y > limit) y -= 0.1;
    return y;
  }

  rayAt(clientX: number, clientY: number): THREE.Raycaster {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    return ray;
  }

  pickShelf(clientX: number, clientY: number): number | null {
    if (this.shelfLock) return null;
    const hit = this.rayAt(clientX, clientY).intersectObjects(this.shelf.children, true)[0];
    if (!hit) return null;
    let o: THREE.Object3D | null = hit.object;
    while (o && o.parent !== this.shelf) o = o.parent;
    return o ? this.shelf.children.indexOf(o) : null;
  }

  pickPoint(clientX: number, clientY: number): [number, number] | null {
    const ray = this.rayAt(clientX, clientY);
    const p = new THREE.Vector3();
    if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p)) return null;
    return [p.x, p.z];
  }

  pick(clientX: number, clientY: number): Hex | null {
    const p = this.pickPoint(clientX, clientY);
    if (!p) return null;
    const h = xyToHex(p[0], p[1]);
    return this.terrain && hasCell(this.terrain, h) ? h : null;
  }

  frame(dt: number, paused: boolean) {
    this.time += dt;
    this.refreshQuality(dt);
    const simDt = paused ? 0 : dt;
    for (const a of [...this.animations]) {
      a.t += dt;
      a.advance(Math.min(1, a.t / a.durationSeconds), dt);
      if (a.t >= a.durationSeconds) {
        this.animations.splice(this.animations.indexOf(a), 1);
        a.done?.();
      }
    }
    if (this.cleared && !this.frozen) this.orbit += dt * 0.05;
    this.updateCamera(dt);
    this.updateFigures(dt);
    for (const [id, v] of this.buildingVisualsById) {
      if (v.setDocked) {
        const to = v.docked || id === this.dockPreview ? 1 : 0;
        v.dockT = v.dockT == null ? to : v.dockT + (to - v.dockT) * Math.min(1, dt * 6);
        v.setDocked(v.dockT);
      }
      const act = v.group.userData.active;
      if (v.spin && act) {
        const r = simDt * (v.spinAxis === 'y' ? 1.5 : 2) * (v.group.userData.rate ?? 1);
        if (v.spinAxis === 'y') v.spin.rotation.y += r;
        else v.spin.rotation.z += r;
      }
      if (v.flicker && act && !paused) {
        const pulse = v.pulse ?? { base: 1.6, amp: 0.5, speed: 13 };
        v.flicker.emissiveIntensity =
          pulse.base + Math.sin(this.time * pulse.speed + v.group.position.x) * pulse.amp;
      } else if (v.flicker && v.idleGlow != null && !act) v.flicker.emissiveIntensity = v.idleGlow;
      v.group.children.forEach((c) => {
        if (c.userData.billboard) c.rotation.y = this.az + this.orbit + v.group.rotation.y * -1;
      });
    }
    if (!paused) this.flowPhase += dt * 0.6;
    const o = new THREE.Object3D();
    let n = 0;
    const col = new THREE.Color();
    this.flows.forEach((f, fi) => {
      const mi = this.flowValues[fi] ?? -2;
      if (f.ribbon) {
        f.ribbon.visible = mi >= -1.5 && f.length > 0;
        const u = f.ribbon.material.uniforms;
        u.uTime.value = this.flowPhase / 0.6;
        u.uPower.value = Math.min(1, Math.max(0, mi) / 20);
        u.uDensity.value = flowDensity(mi);
        if (f.kind === 'm')
          u.uColor.value.setHSL(
            0.09 - Math.min(0.2, Math.max(0, mi) * 0.012),
            1,
            0.55 + Math.min(0.2, Math.max(0, mi) * 0.01),
          );
        return;
      }
      if (mi < -1.5 || f.length <= 0) return;
      const count = Math.max(2, Math.ceil(f.length * 2.2));
      const size = 0.06 + Math.min(0.08, Math.max(0, mi) * 0.004);
      if (f.kind === 'm')
        col.setHSL(
          0.09 - Math.min(0.2, Math.max(0, mi) * 0.012),
          1,
          0.6 + Math.min(0.3, Math.max(0, mi) * 0.012),
        );
      else col.setHex(CYAN);
      for (let i = 0; i < count && n < 3000; i++) {
        const u = (((this.flowPhase / Math.max(1, f.length)) * 2 + i / count) % 1) * f.length;
        let j = 1;
        while (j < f.cumulativeDistances.length - 1 && f.cumulativeDistances[j] < u) j++;
        const seg = f.cumulativeDistances[j] - f.cumulativeDistances[j - 1];
        const t = seg > 0 ? (u - f.cumulativeDistances[j - 1]) / seg : 0;
        o.position.lerpVectors(f.points[j - 1], f.points[j], t);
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
    const disk = this.hole.getObjectByName('disk');
    if (disk && !paused) disk.rotation.z += dt * 0.6;
    const d2 = this.hole.getObjectByName('disk2');
    if (d2 && !paused) d2.rotation.x += dt * 0.8;
    const near = this.holeNear * this.holeNear * (3 - 2 * this.holeNear);
    this.holeY += (this.visibleHoleY() - this.holeY) * Math.min(1, dt * 6);
    this.hole.position.y = THREE.MathUtils.lerp(
      this.holeY + (1 - near) * 30,
      COLLAPSED_CELESTIAL_HEIGHT,
      this.holeDrop,
    );
    if (!paused) this.jetTime += dt;
    this.jet.update(this.jetTime, 0.8 * near ** 3 * this.jetPower, this.holeY);
    this.jetDots.visible = near > 0.9 && this.jetPower > 0.9;
    for (let i = 0; i < this.jetDots.count; i++) {
      const u = (this.jetTime * 0.55 + i / this.jetDots.count) % 1;
      const a = i * 2.4;
      const w = 0.04 + u * 0.14;
      o.position.set(Math.cos(a) * w, this.holeY * (1 - u ** 1.3), Math.sin(a) * w);
      o.scale.set(0.6, 1.6 + u * 1.6, 0.6);
      o.rotation.set(0, 0, 0);
      o.updateMatrix();
      this.jetDots.setMatrixAt(i, o.matrix);
    }
    this.jetDots.instanceMatrix.needsUpdate = true;
    this.updateChimney(simDt);
    this.clouds.forEach((c, i) => {
      if (!paused) c.rotation.z += dt * 0.004 * (i % 2 ? 1 : -1) * (1 + i * 0.3);
    });
    this.updateWorld(dt, paused);
    this.shelf.children.forEach((g, i) => {
      g.rotation.y += dt * 0.3;
      g.position.copy(this.shelfPos(i));
    });
    this.hole.children.forEach((c) => {
      if ((c as THREE.Sprite).isSprite)
        c.scale.setScalar(8 + Math.sin(this.time * 1.5) * 0.6 + (this.holeType % 2 ? 4 : 0));
    });
    this.composer.render();
  }

  private updateWorld(dt: number, paused: boolean) {
    if (this.worldOverride !== null) this.worldShown = this.worldOverride;
    else if (!this.worldHeld && !this.bang.charging) {
      const next = chasePhase(this.worldShown, this.worldTarget, dt);
      const edge = layerStart(next);
      if (edge > this.worldShown) {
        this.worldShown = edge - 1e-6;
        this.bang.start(false, () => {
          this.worldShown = edge;
        });
      } else this.worldShown = next;
    }
    this.bang.update(dt, this.world.group);
    const st = stageAt(this.worldShown);
    if (st.s !== this.stageKey) {
      if (this.stageKey >= 0 && st.s > this.stageKey)
        this.stageChanged?.(st.stage, st.layer, st.layer > this.layer);
      if (st.layer !== this.layer)
        this.scene.background = new THREE.Color(0x07040f).offsetHSL(st.layer * 0.18, 0.1, 0);
      this.stageKey = st.s;
      this.layer = st.layer;
    }
    this.world.update(st.local, st.layer * 0.18, dt, paused);
  }

  resetWorld() {
    this.bang.stop();
    this.worldHeld = false;
    this.stageKey = -1;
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
      const t = p.life * 2 + p.seed;
      p.v.x += Math.sin(t * 1.7) * 1.2 * dt;
      p.v.z += Math.cos(t * 1.3) * 1.2 * dt;
      p.p.addScaledVector(p.v, dt);
      const onRock =
        p.p.y < 0.05 &&
        p.p.y > -1 &&
        !!this.terrain &&
        hasCell(this.terrain, xyToHex(p.p.x, p.p.z));
      if (onRock || p.p.y < -44) p.life = -1;
      pos.setXYZ(i, p.p.x, p.p.y, p.p.z);
      c.setHSL((hue + p.hue + 1) % 1, 0.9, 0.55 + Math.min(0.2, p.life * 0.05));
      colA.setXYZ(i, c.r, c.g, c.b);
    });
    pos.needsUpdate = true;
    colA.needsUpdate = true;
  }

  playAscend(slotIndex: number, done: () => void) {
    const old = this.rockRoot;
    const newRoot = new THREE.Group();
    this.buildingsG = new THREE.Group();
    this.pipesG = new THREE.Group();
    this.portsG = new THREE.Group();
    this.islandG = new THREE.Group();
    this.linksG = new THREE.Group();
    this.linksKey = '';
    old.remove(
      this.ghost,
      this.docksG,
      this.workersG,
      this.selRing,
      this.portRing,
      this.hoverBox,
      this.flowMesh,
    );
    newRoot.add(
      this.islandG,
      this.buildingsG,
      this.pipesG,
      this.portsG,
      this.ghost,
      this.docksG,
      this.linksG,
      this.workersG,
      this.selRing,
      this.portRing,
      this.hoverBox,
      this.flowMesh,
    );
    this.buildingVisualsById.clear();
    this.pipeSig = '';
    this.terrain = null;
    this.flows = [];
    this.rockRoot = newRoot;
    newRoot.position.y = -70;
    this.scene.add(newRoot);
    this.shelfLock = true;
    const glass = glassBottle(this.bounds.r + 3);
    glass.position.set(this.bounds.x, -3, this.bounds.z);
    glass.scale.setScalar(0.001);
    const start = glass.position.clone();
    const body = new THREE.Group();
    body.position.copy(start).negate();
    const anim = new THREE.Group();
    anim.position.copy(start);
    this.scene.remove(old);
    body.add(old, glass);
    anim.add(body);
    this.scene.add(anim);
    const endScale = SHELF_BOTTLE_RADIUS / (this.bounds.r + 3);
    const cork = requireValue(glass.getObjectByName('cork'));
    const corkY = cork.position.y;
    this.zoomTarget = 1;
    this.bang.cancel();
    this.worldHeld = true;
    let banged = false;
    this.animations.push({
      t: 0,
      durationSeconds: 6.5,
      advance: (t) => {
        const T = t * 6.5;
        this.holeNear = T < 5.4 ? Math.max(0, 1 - T) : Math.min(1, T - 5.4);
        if (T > 1 && T < 2.4) glass.scale.setScalar(Math.max(0.001, (T - 1) / 1.4));
        if (T >= 2.4) glass.scale.setScalar(1);
        cork.position.y = T < 2.4 ? corkY + 6 : T < 3 ? corkY + 6 * (1 - (T - 2.4) / 0.6) : corkY;
        if (T > 3.2) {
          const u = Math.min(1, (T - 3.2) / 1.5);
          const e = u * u * (3 - 2 * u);
          anim.scale.setScalar(THREE.MathUtils.lerp(1, endScale, e));
          anim.position.lerpVectors(start, this.shelfPos(slotIndex), e);
          anim.rotation.y = e * Math.PI * 2;
        }
        if (T > 4.4) {
          const u = Math.min(1, (T - 4.4) / 1.6);
          const e = 1 - (1 - u) ** 3;
          newRoot.position.y = -70 * (1 - e);
        }
        if (T > 5.6) this.zoomTarget = 0;
        if (T >= ASCENSION_BANG_SECONDS - BANG_CHARGE_SECONDS && !banged) {
          banged = true;
          this.bang.start(true, () => {
            this.worldHeld = false;
            this.worldShown = this.worldTarget;
            this.stageKey = -1;
          });
        }
      },
      done: () => {
        this.scene.remove(anim);
        newRoot.position.y = 0;
        this.holeNear = 1;
        this.shelfLock = false;
        this.shelfCount = -1;
        this.zoomTarget = 0;
        done();
      },
    });
  }

  playCollapse(s: GameState) {
    this.collapsed = true;
    this.bang.cancel();
    this.worldTarget = Math.min(this.worldTarget, this.worldShown);
    const worldFloor = layerStart(this.worldShown);
    this.zoomTarget = 0.2;
    const { rockMat } = this;
    const base = this.rockRoot.position.clone();
    const grid = this.islandGrid.material;
    const cells = Object.keys(s.terrain.cells).map(parseHex);
    this.islandG.clear();
    this.islandG.add(this.islandGrid);
    const vortex = new Vortex(
      cells,
      s.buildings.map(cellsOf),
      this.islandG,
      rockMat,
      this.islandTop.material,
    );
    const { buildingsG, pipesG, portsG, linksG } = this;
    for (const g of [buildingsG, pipesG, portsG, linksG]) vortex.carry([...g.children]);
    for (const o of [this.ghost, this.docksG, this.selRing, this.portRing, this.hoverBox])
      o.visible = false;
    for (const v of this.buildingVisualsById.values()) v.status.visible = false;
    this.buildingVisualsById.clear();
    this.flows = [];
    this.terrain = null;
    const gate = s.buildings.find((b) => b.type === 'gate');
    const gateGoes = gate ? vortex.startTime(gate) : 0;
    const end = vortex.end;
    const { hemi, sun } = this.lights;
    const hemi0 = hemi.intensity;
    const sun0 = sun.intensity;
    const exposure0 = this.renderer.toneMappingExposure;
    this.collapseAnim = {
      t: 0,
      durationSeconds: 7,
      advance: (t, dt) => {
        const T = t * 7;
        this.jetPower = 1 - THREE.MathUtils.smoothstep(T, 0.3, 1.2);
        this.holeDrop = THREE.MathUtils.smoothstep(T, 1, end - 0.4);
        this.hole.scale.setScalar(
          Math.max(1e-3, HOLE_SCALE * (1 - THREE.MathUtils.smoothstep(T, end - 0.4, end + 0.3))),
        );
        const shake = T < 2 ? 0.25 * (1 - T / 2) : 0;
        this.rockRoot.position.set(
          base.x + (Math.random() - 0.5) * shake,
          base.y,
          base.z + (Math.random() - 0.5) * shake,
        );
        grid.color.lerp(new THREE.Color(0xff5a3c), Math.min(1, dt * 4));
        grid.opacity = T < 1 ? 0.2 + 0.7 * T : Math.max(0, 0.9 - (T - 1) * 3);
        if (T >= gateGoes) this.gateActive = 0;
        vortex.update(
          T,
          dt,
          THREE.MathUtils.lerp(this.holeY, COLLAPSED_CELESTIAL_HEIGHT, this.holeDrop) -
            this.rockRoot.position.y,
        );
        rockMat.color.lerp(new THREE.Color(0x0a0608), dt * 0.25);
        const dark = THREE.MathUtils.smoothstep(T, end - 1.8, end + 0.2);
        hemi.intensity = hemi0 * (1 - dark);
        sun.intensity = sun0 * (1 - dark);
        this.renderer.toneMappingExposure = exposure0 * (1 - 0.97 * dark);
        this.worldTarget = Math.max(worldFloor, this.worldTarget - dt * 1.5);
        this.scene.background = (this.scene.background as THREE.Color)
          .clone()
          .lerp(new THREE.Color(0x000000), dt);
      },
    };
    this.animations.push(this.collapseAnim);
  }

  thawCollapse() {
    if (!this.collapsed || this.collapsedLook) return;
    const a = this.collapseAnim;
    if (a && this.animations.includes(a)) {
      a.advance(1, 0);
      this.animations.splice(this.animations.indexOf(a), 1);
    }
    this.collapseAnim = null;
    const { hemi, sun } = this.lights;
    this.collapsedLook = {
      hemi: hemi.intensity,
      sun: sun.intensity,
      exposure: this.renderer.toneMappingExposure,
      background: (this.scene.background as THREE.Color).clone(),
      rock: this.rockMat.color.clone(),
      hole: this.hole.scale.x,
      drop: this.holeDrop,
      jet: this.jetPower,
    };
    hemi.intensity = HEMISPHERE_LIGHT_INTENSITY;
    sun.intensity = SUN;
    this.renderer.toneMappingExposure = 1;
    this.scene.background = new THREE.Color(0x07040f).offsetHSL(this.layer * 0.18, 0.1, 0);
    this.rockMat.color.setHex(ROCK);
    this.hole.scale.setScalar(HOLE_SCALE);
    this.holeDrop = 0;
    this.jetPower = 1;
    this.clearRock();
    for (const o of [this.ghost, this.docksG, this.hoverBox]) o.visible = true;
    this.collapsed = false;
  }

  refreezeCollapse() {
    const c = this.collapsedLook;
    if (!c) return;
    this.collapsedLook = null;
    const { hemi, sun } = this.lights;
    hemi.intensity = c.hemi;
    sun.intensity = c.sun;
    this.renderer.toneMappingExposure = c.exposure;
    this.scene.background = c.background;
    this.rockMat.color.copy(c.rock);
    this.hole.scale.setScalar(c.hole);
    this.holeDrop = c.drop;
    this.jetPower = c.jet;
    this.clearRock();
    for (const o of [this.ghost, this.docksG, this.selRing, this.portRing, this.hoverBox])
      o.visible = false;
    this.collapsed = true;
  }

  clearRock() {
    this.islandG.clear();
    this.terrain = null;
    for (const v of this.buildingVisualsById.values()) this.disposeBuildingVisual(v);
    this.buildingVisualsById.clear();
    this.pipesG.clear();
    this.pipeSig = '';
    this.flows = [];
    this.linksG.clear();
    this.linksKey = '';
    for (const f of [...this.figures.values(), ...this.leaving]) this.dropFigure(f);
    this.figures.clear();
    this.leaving = [];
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
