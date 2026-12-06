import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  EARTH,
  earthAxis,
  eclipticInGalaxy,
  orbitPoint,
  PLANETS,
  planetAt,
  solveKepler,
} from '../src/render/solar';

describe('太陽系の軌道', () => {
  it('ケプラー方程式を解く', () => {
    for (const p of PLANETS)
      for (let M = -7; M < 7; M += 0.3) {
        const E = solveKepler(M, p.eccentricity);
        expect(E - p.eccentricity * Math.sin(E)).toBeCloseTo(M % (Math.PI * 2), 10);
      }
  });

  it('近日点と遠日点の距離が離心率に合う', () => {
    for (const p of PLANETS) {
      expect(orbitPoint(p, 0).length()).toBeCloseTo(p.semiMajorAxisAu * (1 - p.eccentricity), 8);
      expect(orbitPoint(p, Math.PI).length()).toBeCloseTo(
        p.semiMajorAxisAu * (1 + p.eccentricity),
        8,
      );
    }
  });

  it('公転周期は長半径の 3/2 乗に比例し、北から見て反時計回りに回る', () => {
    for (const p of PLANETS) {
      const period = Math.PI * 2 * (p.semiMajorAxisAu / PLANETS[EARTH].semiMajorAxisAu) ** 1.5;
      const at = planetAt(p, 0);
      expect(planetAt(p, period).distanceTo(at)).toBeLessThan(1e-6);
      expect(at.cross(planetAt(p, period / 100)).y).toBeGreaterThan(0);
    }
  });

  it('J2000.0 の地球は黄経 100 度あたり、太陽から 0.983 au にある', () => {
    const p = planetAt(PLANETS[EARTH], 0);
    expect(p.length()).toBeCloseTo(0.9833, 3);
    expect((Math.atan2(-p.z, p.x) * 180) / Math.PI).toBeCloseTo(100.4, 0);
    expect(Math.abs(p.y)).toBeLessThan(1e-9);
  });

  it('黄道面は銀河面から約 60 度傾き、北極は太陽系の進む向きに寄る', () => {
    for (const a of [-1.05, 0, 2]) {
      const q = eclipticInGalaxy(a);
      const north = new Vector3(0, 1, 0).applyQuaternion(q);
      expect((Math.acos(north.y) * 180) / Math.PI).toBeCloseTo(60.19, 1);
      expect(north.dot(new Vector3(-Math.sin(a), 0, Math.cos(a)))).toBeGreaterThan(0.85);
      const lon = (266.84 * Math.PI) / 180;
      const lat = (-5.54 * Math.PI) / 180;
      const core = new Vector3(
        Math.cos(lat) * Math.cos(lon),
        Math.sin(lat),
        -Math.cos(lat) * Math.sin(lon),
      ).applyQuaternion(q);
      expect(core.distanceTo(new Vector3(-Math.cos(a), 0, -Math.sin(a)))).toBeLessThan(0.01);
    }
  });

  it('地球の自転軸は黄道の北極から 23.44 度傾き、銀経 122.93 度・銀緯 27.13 度を向く', () => {
    const axis = earthAxis();
    expect((Math.acos(axis.y) * 180) / Math.PI).toBeCloseTo(23.44, 2);
    const a = Math.PI - (122.93 * Math.PI) / 180;
    const b = (27.13 * Math.PI) / 180;
    const want = new Vector3(Math.cos(b) * Math.cos(a), Math.sin(b), Math.cos(b) * Math.sin(a));
    expect(axis.applyQuaternion(eclipticInGalaxy(0)).distanceTo(want)).toBeLessThan(0.002);
  });
});
