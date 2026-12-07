import * as THREE from 'three';
import type { PipeKind } from '../core/defs';

export type FlowEffects = 'rich' | 'simple';
type FlowStyle = 'beads' | 'stream' | 'wave';

export function flowStyleOf(effects: FlowEffects, kind: PipeKind): FlowStyle {
  return effects === 'simple' ? 'beads' : kind === 'm' ? 'stream' : 'wave';
}

export function flowDensity(magnitude: number): number {
  return 2 + Math.min(6, Math.max(0, magnitude) * 0.3);
}

export function ribbonGeometry(
  points: THREE.Vector3[],
  cumulativeDistances: number[],
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const tangent = new THREE.Vector3();
  const across = new THREE.Vector3();
  for (let i = 0; i < points.length; i++) {
    tangent.subVectors(points[Math.min(i + 1, points.length - 1)], points[Math.max(0, i - 1)]);
    across.set(-tangent.z, 0, tangent.x).normalize().multiplyScalar(0.14);
    for (const side of [-1, 1]) {
      positions.push(
        points[i].x + across.x * side,
        points[i].y + 0.06,
        points[i].z + across.z * side,
      );
      uvs.push(cumulativeDistances[i], (side + 1) / 2);
    }
    if (i > 0) {
      const n = i * 2;
      indices.push(n - 2, n - 1, n, n - 1, n + 1, n);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

export function flowMaterial(style: Exclude<FlowStyle, 'beads'>, color: THREE.Color) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPower: { value: 0 },
      uDensity: { value: flowDensity(0) },
      uColor: { value: color.clone() },
      uWave: { value: style === 'wave' ? 1 : 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uPower;
      uniform float uDensity;
      uniform vec3 uColor;
      uniform float uWave;
      varying vec2 vUv;
      void main() {
        float phase = (vUv.x - uTime * 1.2) * uDensity;
        float pulse = pow(0.5 + 0.5 * cos(phase * 6.2831853), 4.0);
        float center = 0.5 + uWave * 0.22 * sin(phase * 6.2831853);
        float edge = 1.0 - smoothstep(0.05, 0.5, abs(vUv.y - center));
        float alpha = edge * (0.2 + 0.8 * pulse);
        gl_FragColor = vec4(uColor * (1.0 + uPower), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}
