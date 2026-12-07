import * as THREE from 'three';
import type { FlowEffects } from './flowfx';

export interface RenderQuality {
  name: string;
  pixelRatioCap: number;
  bloomScale: number;
  particleShare: number;
  reducedDetail: boolean;
  flowEffects: FlowEffects;
}

export const QUALITY_LEVELS: readonly RenderQuality[] = [
  {
    name: 'high',
    pixelRatioCap: 2,
    bloomScale: 1,
    particleShare: 1,
    reducedDetail: false,
    flowEffects: 'rich',
  },
  {
    name: 'balanced',
    pixelRatioCap: 1.5,
    bloomScale: 0.5,
    particleShare: 0.7,
    reducedDetail: false,
    flowEffects: 'rich',
  },
  {
    name: 'low',
    pixelRatioCap: 1,
    bloomScale: 0.5,
    particleShare: 0.4,
    reducedDetail: true,
    flowEffects: 'light',
  },
  {
    name: 'minimal',
    pixelRatioCap: 0.75,
    bloomScale: 0,
    particleShare: 0.25,
    reducedDetail: true,
    flowEffects: 'light',
  },
];

export const LOWEST_QUALITY = QUALITY_LEVELS.length - 1;

export function particleBudget(total: number, share: number) {
  return Math.min(total, Math.ceil(total * share));
}

export const DETAILED_SEGMENTS = 24;

const reducedGeometries = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry | null>();

export function reducedGeometry(geometry: THREE.BufferGeometry): THREE.BufferGeometry | null {
  const cached = reducedGeometries.get(geometry);
  if (cached !== undefined) return cached;
  const reduced = buildReducedGeometry(geometry);
  reducedGeometries.set(geometry, reduced);
  return reduced;
}

const divide = (segments: number, factor: number, floor: number) =>
  factor === 1 ? segments : Math.max(floor, Math.round(segments * factor));

function rebuild(geometry: THREE.BufferGeometry, factor: number): THREE.BufferGeometry | null {
  if (geometry instanceof THREE.SphereGeometry) {
    const p = geometry.parameters;
    if (p.widthSegments < DETAILED_SEGMENTS) return null;
    return new THREE.SphereGeometry(
      p.radius,
      divide(p.widthSegments, factor, 12),
      divide(p.heightSegments, factor, 8),
      p.phiStart,
      p.phiLength,
      p.thetaStart,
      p.thetaLength,
    );
  }
  if (geometry instanceof THREE.TorusGeometry) {
    const p = geometry.parameters;
    if (p.tubularSegments < DETAILED_SEGMENTS) return null;
    return new THREE.TorusGeometry(
      p.radius,
      p.tube,
      divide(p.radialSegments, factor, 4),
      divide(p.tubularSegments, factor, 12),
      p.arc,
    );
  }
  if (geometry instanceof THREE.CylinderGeometry) {
    const p = geometry.parameters;
    if (p.radialSegments < DETAILED_SEGMENTS) return null;
    return new THREE.CylinderGeometry(
      p.radiusTop,
      p.radiusBottom,
      p.height,
      divide(p.radialSegments, factor, 12),
      divide(p.heightSegments, factor, 1),
      p.openEnded,
      p.thetaStart,
      p.thetaLength,
    );
  }
  if (geometry instanceof THREE.RingGeometry) {
    const p = geometry.parameters;
    if (p.thetaSegments < DETAILED_SEGMENTS) return null;
    return new THREE.RingGeometry(
      p.innerRadius,
      p.outerRadius,
      divide(p.thetaSegments, factor, 12),
      p.phiSegments,
      p.thetaStart,
      p.thetaLength,
    );
  }
  return null;
}

function sameAttributes(a: THREE.BufferGeometry, b: THREE.BufferGeometry) {
  const names = Object.keys(a.attributes);
  if (names.length !== Object.keys(b.attributes).length) return false;
  return names.every((name) => {
    const x = a.getAttribute(name)?.array;
    const y = b.getAttribute(name)?.array;
    return !!x && !!y && x.length === y.length && x.every((v, i) => v === y[i]);
  });
}

function buildReducedGeometry(geometry: THREE.BufferGeometry): THREE.BufferGeometry | null {
  const twin = rebuild(geometry, 1);
  if (!twin) return null;
  const untouched = sameAttributes(twin, geometry);
  twin.dispose();
  return untouched ? rebuild(geometry, 0.5) : null;
}

export function applyQualityToScene(root: THREE.Object3D, quality: RenderQuality) {
  root.traverse((o) => {
    if (o instanceof THREE.Points) {
      const total = o.geometry.getAttribute('position')?.count ?? 0;
      o.geometry.setDrawRange(0, particleBudget(total, quality.particleShare));
    } else if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh)) {
      const full: THREE.BufferGeometry = o.userData.fullGeometry ?? o.geometry;
      const wanted = quality.reducedDetail ? (reducedGeometry(full) ?? full) : full;
      if (wanted === o.geometry) return;
      o.userData.fullGeometry = full;
      o.geometry = wanted;
    }
  });
}
