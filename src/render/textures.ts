import * as THREE from 'three';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

export function glowTexture(
  inner = 'rgba(255,255,255,1)',
  outer = 'rgba(255,255,255,0)',
): THREE.Texture {
  const [c, g] = canvas(64, 64);
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, inner);
  grd.addColorStop(0.25, inner.replace(/[\d.]+\)$/, '0.6)'));
  grd.addColorStop(1, outer);
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function cloudTexture(seed: number): THREE.Texture {
  const [c, g] = canvas(512, 512);
  let a = seed;
  const r = () => {
    a = (a * 16807) % 2147483647;
    return a / 2147483647;
  };
  for (let i = 0; i < 140; i++) {
    const x = r() * 512;
    const y = r() * 512;
    const rad = 30 + r() * 90;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    const al = 0.05 + r() * 0.12;
    grd.addColorStop(0, `rgba(255,255,255,${al})`);
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(x, y, rad, 0, Math.PI * 2);
    g.fill();
  }
  // 縁を透明に
  const mask = g.createRadialGradient(256, 256, 120, 256, 256, 256);
  mask.addColorStop(0, 'rgba(0,0,0,1)');
  mask.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = mask;
  g.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function diskTexture(c1: string, c2: string): THREE.Texture {
  const [c, g] = canvas(256, 256);
  const grd = g.createRadialGradient(128, 128, 30, 128, 128, 128);
  grd.addColorStop(0, 'rgba(0,0,0,0)');
  grd.addColorStop(0.3, c1);
  grd.addColorStop(0.6, c2);
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  // 渦の筋
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 40; i++) {
    const a0 = (i / 40) * Math.PI * 2;
    g.strokeStyle = 'rgba(255,255,255,0.05)';
    g.lineWidth = 2;
    g.beginPath();
    for (let k = 0; k < 30; k++) {
      const rr = 40 + k * 3;
      const a = a0 + k * 0.08;
      const x = 128 + Math.cos(a) * rr;
      const y = 128 + Math.sin(a) * rr;
      if (k === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function labelTexture(
  text: string,
  sub: string,
  color = '#ffe9b0',
): { tex: THREE.Texture; aspect: number } {
  const [c, g] = canvas(512, 128);
  g.font = 'bold 44px "Noto Sans JP", "Hiragino Sans", sans-serif';
  g.textAlign = 'center';
  g.fillStyle = color;
  g.shadowColor = color;
  g.shadowBlur = 12;
  g.fillText(text, 256, 60);
  g.font = '28px "Noto Sans JP", sans-serif';
  g.shadowBlur = 0;
  g.fillStyle = 'rgba(220,220,255,0.8)';
  g.fillText(sub, 256, 104);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return { tex: t, aspect: 4 };
}

export function groundTexture(): THREE.Texture {
  const [c, g] = canvas(512, 512);
  g.fillStyle = '#2a2433';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 30 + Math.random() * 40;
    g.fillStyle = `rgba(${v + 20},${v + 10},${v + 40},0.35)`;
    g.fillRect(x, y, 2, 2);
  }
  g.strokeStyle = 'rgba(170,150,255,0.18)';
  g.lineWidth = 2;
  for (let i = 0; i <= 16; i++) {
    const p = (i / 16) * 512;
    g.beginPath();
    g.moveTo(p, 0);
    g.lineTo(p, 512);
    g.stroke();
    g.beginPath();
    g.moveTo(0, p);
    g.lineTo(512, p);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
