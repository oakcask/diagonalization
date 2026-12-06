// 数値の出典は docs/astronomical-data.md
import * as THREE from 'three';

export interface Planet {
  name: string;
  semiMajorAxisAu: number;
  eccentricity: number;
  inclinationDeg: number;
  meanLongitudeDeg: number;
  perihelionLongitudeDeg: number;
  ascendingNodeLongitudeDeg: number;
  radiusEarths: number;
  color: number;
}

// 出典: NASA JPL, Approximate Positions of the Planets（1800〜2050 年の表）
export const PLANETS: Planet[] = [
  [
    '水星',
    0.38709927,
    0.20563593,
    7.00497902,
    252.2503235,
    77.45779628,
    48.33076593,
    0.383,
    0xa89888,
  ],
  [
    '金星',
    0.72333566,
    0.00677672,
    3.39467605,
    181.9790995,
    131.60246718,
    76.67984255,
    0.949,
    0xe8cf98,
  ],
  ['地球', 1.00000261, 0.01671123, 0, 100.46457166, 102.93768193, 0, 1, 0x3a6ab0],
  [
    '火星',
    1.52371034,
    0.0933941,
    1.84969142,
    -4.55343205,
    -23.94362959,
    49.55953891,
    0.532,
    0xc8603a,
  ],
  [
    '木星',
    5.202887,
    0.04838624,
    1.30439695,
    34.39644051,
    14.72847983,
    100.47390909,
    11.21,
    0xd8b08a,
  ],
  [
    '土星',
    9.53667594,
    0.05386179,
    2.48599187,
    49.95424423,
    92.59887831,
    113.66242448,
    9.45,
    0xe6d09a,
  ],
  [
    '天王星',
    19.18916464,
    0.04725744,
    0.77263783,
    313.23810451,
    170.9542763,
    74.01692503,
    4.01,
    0x9adbe0,
  ],
  [
    '海王星',
    30.06992276,
    0.00859048,
    1.77004347,
    -55.12002969,
    44.96476227,
    131.78422574,
    3.88,
    0x4a70e0,
  ],
].map(
  ([
    name,
    semiMajorAxisAu,
    eccentricity,
    inclinationDeg,
    meanLongitudeDeg,
    perihelionLongitudeDeg,
    ascendingNodeLongitudeDeg,
    radiusEarths,
    color,
  ]) => ({
    name,
    semiMajorAxisAu,
    eccentricity,
    inclinationDeg,
    meanLongitudeDeg,
    perihelionLongitudeDeg,
    ascendingNodeLongitudeDeg,
    radiusEarths,
    color,
  }),
) as Planet[];

export const EARTH = 2;
const EARTH_OBLIQUITY_J2000_DEG = 23.4393;

const RAD = Math.PI / 180;

export function solveKepler(M: number, e: number): number {
  const m = M % (Math.PI * 2);
  let E = m + e * Math.sin(m);
  for (let k = 0; k < 5; k++) E -= (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
  return E;
}

export function orbitPoint(p: Planet, E: number, out = new THREE.Vector3()): THREE.Vector3 {
  const x = p.semiMajorAxisAu * (Math.cos(E) - p.eccentricity);
  const y = p.semiMajorAxisAu * Math.sqrt(1 - p.eccentricity * p.eccentricity) * Math.sin(E);
  const w = (p.perihelionLongitudeDeg - p.ascendingNodeLongitudeDeg) * RAD;
  const n = p.ascendingNodeLongitudeDeg * RAD;
  const u = x * Math.cos(w) - y * Math.sin(w);
  const v = x * Math.sin(w) + y * Math.cos(w);
  const vi = v * Math.cos(p.inclinationDeg * RAD);
  return out.set(
    u * Math.cos(n) - vi * Math.sin(n),
    v * Math.sin(p.inclinationDeg * RAD),
    -(u * Math.sin(n) + vi * Math.cos(n)),
  );
}

export function planetAt(p: Planet, turn: number, out?: THREE.Vector3): THREE.Vector3 {
  const M =
    (p.meanLongitudeDeg - p.perihelionLongitudeDeg) * RAD +
    turn * (PLANETS[EARTH].semiMajorAxisAu / p.semiMajorAxisAu) ** 1.5;
  return orbitPoint(p, solveKepler(M, p.eccentricity), out);
}

export function earthAxis(): THREE.Vector3 {
  return new THREE.Vector3(
    0,
    Math.cos(EARTH_OBLIQUITY_J2000_DEG * RAD),
    -Math.sin(EARTH_OBLIQUITY_J2000_DEG * RAD),
  );
}

function galactic(l: number, b: number, sunAngle: number): THREE.Vector3 {
  const a = sunAngle + Math.PI - l * RAD;
  const c = Math.cos(b * RAD);
  return new THREE.Vector3(c * Math.cos(a), Math.sin(b * RAD), c * Math.sin(a));
}

export function eclipticInGalaxy(sunAngle: number): THREE.Quaternion {
  const eclipticNorthPole = galactic(96.384, 29.811, sunAngle);
  const vernalEquinox = galactic(96.337, -60.189, sunAngle);
  const z = new THREE.Vector3().crossVectors(vernalEquinox, eclipticNorthPole).normalize();
  const x = new THREE.Vector3().crossVectors(eclipticNorthPole, z);
  return new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(x, eclipticNorthPole, z),
  );
}
