import * as THREE from 'three';
import { glowTexture } from './textures';

const N = 2600;
export const BANG_CHARGE_SECONDS = 1.1;
export const BANG_FADE_SECONDS = 3;
const CENTER_Y = 4;

function clamp01(x: number) {
  return Math.max(0, Math.min(1, x));
}

function ease(x: number) {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
}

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

export function bangWorldScale(t: number): number {
  if (t < 0) return Math.max(0.001, (1 - ease(1 + t / BANG_CHARGE_SECONDS)) ** 2);
  return Math.max(0.001, 1 - (1 - clamp01((t - 0.3) / (BANG_FADE_SECONDS - 0.3))) ** 3);
}

export class BigBang {
  group = new THREE.Group();
  private core: THREE.Sprite;
  private flash: THREE.Sprite;
  private ring: THREE.Sprite;
  private sparks: THREE.Points;
  private velocities = new Float32Array(N * 3);
  private color = new THREE.Color();
  private secondsSinceBurst: number | null = null;
  private restoringWorld = false;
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
      this.velocities.set([v.x, v.y, v.z], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.velocities, 3));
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

  get charging(): boolean {
    return this.secondsSinceBurst !== null && this.secondsSinceBurst < 0 && !this.restoringWorld;
  }

  start(over: boolean, onBurst: () => void) {
    this.secondsSinceBurst = -BANG_CHARGE_SECONDS;
    this.restoringWorld = false;
    this.onBurst = onBurst;
    this.flash.material.depthTest = !over;
  }

  cancel() {
    if (this.charging) this.restoringWorld = true;
  }

  stop() {
    this.secondsSinceBurst = null;
  }

  update(dt: number, world: THREE.Object3D) {
    if (this.secondsSinceBurst !== null) {
      const before = this.secondsSinceBurst;
      this.secondsSinceBurst += this.restoringWorld ? -dt : dt;
      if (before < 0 && this.secondsSinceBurst >= 0) this.onBurst?.();
      if (
        this.secondsSinceBurst < -BANG_CHARGE_SECONDS ||
        this.secondsSinceBurst >= BANG_FADE_SECONDS
      )
        this.secondsSinceBurst = null;
    }
    const t = this.secondsSinceBurst;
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
      const u = 1 + t / BANG_CHARGE_SECONDS;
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
    const u = t / BANG_FADE_SECONDS;
    const out = 1 - Math.exp(-t * 1.6);
    fm.opacity = ease(t / 0.06) * Math.exp(-t * 4.5);
    fm.color.setHex(0xffd2a0).multiplyScalar(1 + 2 * Math.exp(-t * 6));
    this.flash.scale.setScalar(120 + 160 * out);
    cm.color.setHex(0xffd9a0).lerp(this.color.setHex(0xff6a3c), ease(t / 1.6));
    cm.opacity = Math.exp(-t * 2.2) * (1 - ease(u));
    this.core.scale.setScalar(24 + 50 * out);
    rm.color.setHex(0xfff0d8).lerp(this.color.setHex(0xff8a5c), ease(t / 0.9));
    rm.opacity = 0.8 * (1 - ease(t / 1.2));
    this.ring.scale.setScalar(2 + 170 * out);
    sm.color.setHex(0xffffff).lerp(this.color.setHex(0xffa04a), ease(t / 0.9));
    sm.color.lerp(this.color.setHex(0x7a5cff), ease((t - 0.8) / 1.6));
    sm.size = 1.5 - 0.8 * u;
    sm.opacity = 1 - ease(u);
    this.sparks.scale.setScalar(0.1 + 78 * out);
  }
}
