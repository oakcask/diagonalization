// 天体から噴き出すジェット
import * as THREE from 'three';

// 原点から +y へ、長さ 1・太さ 1 の筒。細く出て、先へ行くほど少し広がる
function column(tip: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(tip, 0.45, 1, 32, 24, true);
  g.translate(0, 0.5, 0);
  return g;
}

const vertexShader = `
  varying float along;
  varying vec3 n;
  varying vec3 toEye;
  varying float angle;
  void main() {
    along = position.y;
    angle = atan(position.z, position.x);
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    n = normalize(normalMatrix * normal);
    toEye = normalize(-p.xyz);
    gl_Position = projectionMatrix * p;
  }`;

// 筒の縁ほど薄く、根元から先へ節が流れる
const fragmentShader = `
  uniform float time;
  uniform float strength;
  uniform float fade;
  uniform vec3 color;
  varying float along;
  varying vec3 n;
  varying vec3 toEye;
  varying float angle;
  void main() {
    float body = pow(abs(dot(normalize(n), normalize(toEye))), 2.2);
    float knot = 0.5 + 0.5 * sin(along * 34.0 - time * 9.0 + sin(angle * 2.0 + along * 14.0) * 0.8);
    float fine = 0.5 + 0.5 * sin(along * 83.0 - time * 17.0 + angle * 3.0);
    float a = body * (0.45 + 0.4 * knot * knot + 0.15 * fine) * mix(1.0, 1.0 - along, fade);
    gl_FragColor = vec4(mix(color, vec3(1.0), 0.25 * body * knot) * a * strength, 1.0);
  }`;

export class Jet {
  group = new THREE.Group();
  private mats: THREE.ShaderMaterial[] = [];
  private main: THREE.Mesh[];

  // 下向きの本流は top から地面まで、上向きの反対側は短く消えていく
  constructor() {
    this.main = [this.add(1, 1, 0.16, 0, 1), this.add(1, 1, 0.6, 0.45, 0.32)];
    const back = this.add(1.8, 1.4, 0.26, 1, 0.5);
    back.rotation.x = 0;
  }

  private add(length: number, tip: number, width: number, fade: number, gain: number) {
    const m = new THREE.ShaderMaterial({
      uniforms: {
        time: { value: 0 },
        strength: { value: gain },
        fade: { value: fade },
        color: { value: new THREE.Color(0xffffff) },
      },
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
    });
    m.userData.gain = gain;
    this.mats.push(m);
    const mesh = new THREE.Mesh(column(tip), m);
    mesh.scale.set(width, length, width);
    mesh.rotation.x = Math.PI;
    this.group.add(mesh);
    return mesh;
  }

  setColor(c: number) {
    for (const m of this.mats) m.uniforms.color.value.setHex(c);
  }

  update(time: number, strength: number, top: number) {
    this.group.position.y = top;
    for (const m of this.main) m.scale.y = top;
    this.group.visible = strength > 0.01;
    for (const m of this.mats) {
      m.uniforms.time.value = time;
      m.uniforms.strength.value = m.userData.gain * strength;
    }
  }
}
