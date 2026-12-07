import * as THREE from 'three';
import type { PipeKind } from '../core/defs';

export type FlowEffects = 'rich' | 'light';
export type FlowStyle = 'beads' | 'stream' | 'plasma';

const STYLES_BY_EFFECTS: Record<FlowEffects, Record<PipeKind, FlowStyle>> = {
  rich: { m: 'stream', r: 'plasma' },
  light: { m: 'beads', r: 'beads' },
};

export function flowStyleOf(effects: FlowEffects, kind: PipeKind): FlowStyle {
  return STYLES_BY_EFFECTS[effects][kind];
}

export const FLOW_DENSITY_FULL_MINDEX = 29;

export function flowDensity(mindex: number) {
  return Math.min(1, Math.max(0, (mindex + 1) / (FLOW_DENSITY_FULL_MINDEX + 1)));
}

const RIBBON_HALF_WIDTH = 0.2;
const RIBBON_HEIGHT = 0.25;

const vertexShader = /* glsl */ `
attribute float along;
attribute float across;
varying float vAlong;
varying float vAcross;
void main() {
  vAlong = along;
  vAcross = across;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const common = /* glsl */ `
uniform float uTime;
uniform float uPower;
uniform float uDensity;
uniform vec3 uColor;
varying float vAlong;
varying float vAcross;
float hash(float n) { return fract(sin(n) * 43758.5453); }
float noise(float x) {
  float i = floor(x);
  float f = fract(x);
  return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f));
}
float glow(float d, float sharp) { return exp(-d * d * sharp); }
`;

const bodies: Record<Exclude<FlowStyle, 'beads'>, string> = {
  plasma: /* glsl */ `
    float x = vAcross;
    float t = uTime * (7.0 + 4.0 * uPower);
    float strands = mix(1.0, 4.0, uDensity);
    float arcs = 0.0;
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float weight = clamp(strands - fi, 0.0, 1.0);
      float phase = fi * 1.5708 + hash(fi * 4.3) * 0.8;
      float freq = 6.0 + hash(fi * 2.9) * 2.5;
      float amp = 0.3 + hash(fi * 6.1) * 0.2;
      float jitter = (noise(vAlong * 9.0 + uTime * 25.0 + fi * 13.0) - 0.5) * 0.35;
      float y = amp * sin(vAlong * freq - t + phase) + jitter;
      arcs += glow(x - y, 160.0) * weight;
    }
    float sparkCell = floor(vAlong * 12.0 - uTime * 40.0);
    float sparkY = (hash(sparkCell * 3.7) - 0.5) * 0.8;
    float spark = step(mix(0.985, 0.85, uDensity), hash(sparkCell)) * glow(x - sparkY, 20.0);
    float core = glow(x, 30.0) * (0.25 + 0.2 * uDensity);
    float flick = 0.7 + 0.3 * noise(uTime * 40.0);
    vec3 c = uColor * (arcs + core) * 1.3 * flick + vec3(1.0) * (arcs * 0.35 + spark);
    gl_FragColor = vec4(c, 1.0);
  `,
  stream: /* glsl */ `
    float x = vAcross;
    vec3 c = uColor * (glow(x, 8.0) * 0.15 + glow(x, 120.0) * 0.4);
    for (int i = 0; i < 4; i++) {
      float layer = float(i);
      float speed = 2.0 + layer * 1.1 + 2.0 * uPower;
      float cell = 0.16 + layer * 0.05;
      float s = (vAlong - uTime * speed) / cell;
      float id = floor(s);
      float f = fract(s);
      float present = step(1.0 - mix(0.12, 0.95, uDensity), hash(id * 1.31 + layer * 17.0));
      float y = (hash(id * 2.17 + layer * 31.0) - 0.5) * 1.3;
      float along = (f - 0.5) * cell / 0.06;
      float d2 = along * along * 1.2 + (x - y) * (x - y) * 60.0;
      float dot = exp(-d2 * 3.0) * present;
      c += mix(uColor, vec3(1.0), 0.5) * dot * 1.8;
    }
    gl_FragColor = vec4(c, 1.0);
  `,
};

export function flowMaterial(style: Exclude<FlowStyle, 'beads'>, color: THREE.Color) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPower: { value: 0 },
      uDensity: { value: 0 },
      uColor: { value: color.clone() },
    },
    vertexShader,
    fragmentShader: `${common}\nvoid main() {${bodies[style]}}`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

export function ribbonGeometry(points: THREE.Vector3[], cumulativeDistances: number[]) {
  const positions: number[] = [];
  const along: number[] = [];
  const across: number[] = [];
  const index: number[] = [];
  const dirOf = (i: number) =>
    new THREE.Vector3()
      .subVectors(points[i + 1], points[i])
      .setY(0)
      .normalize();
  points.forEach((p, i) => {
    const incoming = i > 0 ? dirOf(i - 1) : dirOf(i);
    const outgoing = i < points.length - 1 ? dirOf(i) : dirOf(i - 1);
    const tangent = incoming.clone().add(outgoing).normalize();
    const side = new THREE.Vector3(-tangent.z, 0, tangent.x);
    const miter = 1 / Math.max(0.5, side.dot(new THREE.Vector3(-incoming.z, 0, incoming.x)));
    for (const s of [-1, 1]) {
      const v = p.clone().addScaledVector(side, s * RIBBON_HALF_WIDTH * miter);
      positions.push(v.x, RIBBON_HEIGHT, v.z);
      along.push(cumulativeDistances[i]);
      across.push(s);
    }
    if (i > 0) {
      const a = (i - 1) * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
  g.setAttribute('across', new THREE.Float32BufferAttribute(across, 1));
  g.setIndex(index);
  return g;
}
