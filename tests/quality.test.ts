import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  applyQualityToScene,
  LOWEST_QUALITY,
  particleBudget,
  QUALITY_LEVELS,
  reducedGeometry,
} from '../src/render/quality';

const triangles = (g: THREE.BufferGeometry) => (g.index?.count ?? 0) / 3;
const HIGH = QUALITY_LEVELS[0];
const LOW = QUALITY_LEVELS[LOWEST_QUALITY];

describe('QUALITY_LEVELS', () => {
  it('never gets more expensive as the level goes down', () => {
    for (let i = 1; i < QUALITY_LEVELS.length; i++) {
      const [better, worse] = [QUALITY_LEVELS[i - 1], QUALITY_LEVELS[i]];
      expect(worse.pixelRatioCap).toBeLessThanOrEqual(better.pixelRatioCap);
      expect(worse.bloomScale).toBeLessThanOrEqual(better.bloomScale);
      expect(worse.particleShare).toBeLessThanOrEqual(better.particleShare);
      expect(worse.reducedDetail || !better.reducedDetail).toBe(true);
    }
  });

  it('starts with everything at full quality', () => {
    expect(HIGH).toMatchObject({
      bloomScale: 1,
      particleShare: 1,
      reducedDetail: false,
      flowEffects: 'rich',
    });
  });
});

describe('particleBudget', () => {
  it('keeps at least one particle of a non-empty system', () => {
    expect(particleBudget(3, 0.01)).toBe(1);
  });

  it('never exceeds the particles that exist', () => {
    expect(particleBudget(100, 1)).toBe(100);
  });
});

describe('reducedGeometry', () => {
  it('halves the polygons of a finely divided sphere', () => {
    const sphere = new THREE.SphereGeometry(2, 96, 64);
    const reduced = reducedGeometry(sphere);
    expect(reduced).toBeInstanceOf(THREE.SphereGeometry);
    expect(triangles(reduced as THREE.BufferGeometry)).toBeLessThanOrEqual(triangles(sphere) / 3);
    expect((reduced as THREE.SphereGeometry).parameters.radius).toBe(2);
  });

  it('leaves coarse geometry alone', () => {
    expect(reducedGeometry(new THREE.SphereGeometry(1, 8, 6))).toBeNull();
    expect(reducedGeometry(new THREE.BoxGeometry())).toBeNull();
  });

  it('leaves geometry alone once it has been moved after construction', () => {
    const shifted = new THREE.CylinderGeometry(1, 0.45, 1, 32, 24, true).translate(0, 0.5, 0);
    expect(reducedGeometry(shifted)).toBeNull();
  });

  it('leaves geometry alone once it carries extra attributes', () => {
    const sphere = new THREE.SphereGeometry(1, 32, 16);
    sphere.setAttribute(
      'fall',
      new THREE.BufferAttribute(new Float32Array(sphere.attributes.position.count), 1),
    );
    expect(reducedGeometry(sphere)).toBeNull();
  });

  it('reuses the reduced geometry for meshes that share one', () => {
    const shared = new THREE.TorusGeometry(3, 0.25, 12, 64);
    expect(reducedGeometry(shared)).toBe(reducedGeometry(shared));
  });
});

describe('applyQualityToScene', () => {
  function scene() {
    const root = new THREE.Group();
    const planet = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32));
    const dust = new THREE.Points(
      new THREE.BufferGeometry().setAttribute(
        'position',
        new THREE.BufferAttribute(new Float32Array(1000 * 3), 3),
      ),
    );
    root.add(planet, dust);
    return { root, planet, dust, fullPlanet: planet.geometry };
  }

  it('thins particles and swaps in coarse geometry at the lowest level', () => {
    const { root, planet, dust, fullPlanet } = scene();
    applyQualityToScene(root, LOW);
    expect(dust.geometry.drawRange.count).toBe(particleBudget(1000, LOW.particleShare));
    expect(planet.geometry).not.toBe(fullPlanet);
  });

  it('restores everything when quality comes back', () => {
    const { root, planet, dust, fullPlanet } = scene();
    applyQualityToScene(root, LOW);
    applyQualityToScene(root, HIGH);
    expect(dust.geometry.drawRange.count).toBe(1000);
    expect(planet.geometry).toBe(fullPlanet);
  });
});
