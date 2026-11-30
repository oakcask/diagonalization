// 世界の終わりと始まり：世界が1点に縮んで光を溜め、弾けて消える
import * as THREE from 'three';
import { glowTexture } from './textures';

const N = 2600;
export const BANG_CHARGE = 1.1; // 縮んで光を溜める時間（秒）
export const BANG_FADE = 3; // 弾けてから消えきるまでの時間（秒）
const CENTER_Y = 4; // 世界の群の中での中心の高さ（遠景の銀河や宇宙の中心と同じ）

function clamp01(x: number) {
  return Math.max(0, Math.min(1, x));
}

function ease(x: number) {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
}

// 外側の縁だけが光る輪
function ringTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grd.addColorStop(0.82, 'rgba(255,255,255,0)');
  grd.addColorStop(0.95, 'rgba(255,255,255,1)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 世界の群の大きさ。t は弾けた瞬間を 0 とする秒
export function bangWorldScale(t: number): number {
  if (t < 0) return Math.max(0.001, (1 - ease(1 + t / BANG_CHARGE)) ** 2);
  // 弾けたあとは、次の世界の粒子が飛び散って広がる
  return Math.max(0.001, 1 - (1 - clamp01((t - 0.3) / (BANG_FADE - 0.3))) ** 3);
}

export class BigBang {
  group = new THREE.Group();
  private core: THREE.Sprite;
  private flash: THREE.Sprite;
  private ring: THREE.Sprite;
  private sparks: THREE.Points;
  private dirs = new Float32Array(N * 3); // 向き × 速さ
  private color = new THREE.Color();
  private t: number | null = null; // 弾けた瞬間を 0 とする秒。演出していなければ null
  private rewind = false; // 取りやめて、縮みかけた世界を元に戻している
  private onBurst: (() => void) | null = null;

  constructor() {
    const glow = glowTexture();
    const sprite = (map: THREE.Texture) => {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      this.group.add(s);
      return s;
    };
    this.core = sprite(glow);
    this.ring = sprite(ringTexture());
    this.flash = sprite(glow);
    this.flash.renderOrder = 20;
    const v = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      v.randomDirection().multiplyScalar(0.15 + Math.random() ** 0.7 * 0.85);
      this.dirs.set([v.x, v.y, v.z], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.dirs, 3));
    this.sparks = new THREE.Points(
      g,
      new THREE.PointsMaterial({
        size: 1,
        map: glow,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.sparks.frustumCulled = false;
    this.group.add(this.sparks);
    this.group.position.y = CENTER_Y;
    this.group.visible = false;
  }

  // 縮んで光を溜めているところか
  get charging(): boolean {
    return this.t !== null && this.t < 0 && !this.rewind;
  }

  // over なら閃光を手前のもの（岩や瓶）にもかぶせる
  start(over: boolean, onBurst: () => void) {
    this.t = -BANG_CHARGE;
    this.rewind = false;
    this.onBurst = onBurst;
    this.flash.material.depthTest = !over;
  }

  // まだ弾けていなければ取りやめ、世界を元の大きさに戻していく
  cancel() {
    if (this.charging) this.rewind = true;
  }

  // 演出をすぐに消す
  stop() {
    this.t = null;
  }

  // world は一緒に縮む世界の群
  update(dt: number, world: THREE.Object3D) {
    if (this.t !== null) {
      const before = this.t;
      this.t += this.rewind ? -dt : dt;
      if (before < 0 && this.t >= 0) this.onBurst?.();
      if (this.t < -BANG_CHARGE || this.t >= BANG_FADE) this.t = null;
    }
    const t = this.t;
    this.group.visible = t !== null;
    const sc = t === null ? 1 : bangWorldScale(t);
    world.scale.setScalar(sc);
    world.position.set(0, CENTER_Y * (1 - sc), 0);
    if (t === null) return;

    const cm = this.core.material;
    const rm = this.ring.material;
    const fm = this.flash.material;
    const sm = this.sparks.material as THREE.PointsMaterial;
    if (t < 0) {
      // まわりの光が1点に吸い込まれていく
      const u = 1 + t / BANG_CHARGE;
      const shake = u * u * 0.5;
      world.position.x += (Math.random() - 0.5) * shake * sc;
      world.position.z += (Math.random() - 0.5) * shake * sc;
      this.core.scale.setScalar(2 + u ** 3 * 14);
      cm.color.setHex(0xffe6b0);
      cm.opacity = u ** 1.5;
      this.sparks.scale.setScalar(0.1 + 46 * (1 - ease(u)));
      sm.color.setHex(0xbfd0ff);
      sm.size = 0.5;
      sm.opacity = 0.7 * ease(u * 2) * (1 - clamp01((u - 0.9) / 0.1) * 0.5);
      rm.opacity = 0;
      fm.opacity = 0;
      return;
    }
    const u = t / BANG_FADE;
    const out = 1 - Math.exp(-t * 1.6); // 速く飛び出して、だんだん遅くなる
    // 閃光は1度だけ。すばやく広がって、ゆっくり引く
    fm.opacity = ease(t / 0.06) * Math.exp(-t * 4.5);
    fm.color.setHex(0xffd2a0).multiplyScalar(1 + 2 * Math.exp(-t * 6)); // 白く飛んでから暖色に冷める
    this.flash.scale.setScalar(120 + 160 * out);
    cm.color.setHex(0xffd9a0).lerp(this.color.setHex(0xff6a3c), ease(t / 1.6));
    cm.opacity = Math.exp(-t * 2.2) * (1 - ease(u));
    this.core.scale.setScalar(24 + 50 * out);
    rm.color.setHex(0xfff0d8).lerp(this.color.setHex(0xff8a5c), ease(t / 0.9));
    rm.opacity = 0.8 * (1 - ease(t / 1.2));
    this.ring.scale.setScalar(2 + 170 * out);
    // 白熱から冷えて、橙、紫へ
    sm.color.setHex(0xffffff).lerp(this.color.setHex(0xffa04a), ease(t / 0.9));
    sm.color.lerp(this.color.setHex(0x7a5cff), ease((t - 0.8) / 1.6));
    sm.size = 1.5 - 0.8 * u;
    sm.opacity = 1 - ease(u);
    this.sparks.scale.setScalar(0.1 + 78 * out);
  }
}
