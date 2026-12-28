import * as THREE from 'three';

const PIP_COLORS: Record<number, string> = {
  0: '#ffffff',
  1: '#ffd94a', // kuning emas
  2: '#ff8e47', // oranye hangat
  3: '#5de2ee', // biru cyan
  4: '#d984ff', // ungu lavender
  5: '#94f261', // hijau limau
  6: '#a5f584', // mint cerah
};

const PIP_PATTERNS_V: Record<number, number[]> = {
  0: [],
  1: [5],
  2: [1, 9],
  3: [1, 5, 9],
  4: [1, 3, 7, 9],
  5: [1, 3, 5, 7, 9],
  6: [1, 3, 4, 6, 7, 9],
};

const PIP_PATTERNS_H: Record<number, number[]> = {
  0: [],
  1: [5],
  2: [3, 7],
  3: [3, 5, 7],
  4: [1, 3, 7, 9],
  5: [1, 3, 5, 7, 9],
  6: [1, 2, 3, 7, 8, 9],
};

function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawPipHalf(
  ctx: CanvasRenderingContext2D,
  value: number,
  ox: number,
  oy: number,
  halfW: number,
  halfH: number,
  orient: 'vertical' | 'horizontal'
) {
  const map = orient === 'horizontal' ? PIP_PATTERNS_H : PIP_PATTERNS_V;
  const active = map[value] || [];
  const color = PIP_COLORS[value] || '#fff';
  const padX = halfW * 0.22;
  const padY = halfH * 0.22;
  const stepX = (halfW - padX * 2) / 2;
  const stepY = (halfH - padY * 2) / 2;
  const r = Math.min(halfW, halfH) * 0.11;

  for (const pos of active) {
    const col = (pos - 1) % 3;
    const row = Math.floor((pos - 1) / 3);
    const px = ox + padX + col * stepX;
    const py = oy + padY + row * stepY;

    ctx.beginPath();
    ctx.arc(px, py, r * 1.25, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.22;
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(px - r * 0.28, py - r * 0.28, r * 0.28, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.fill();
  }
}

const faceCache = new Map<string, THREE.CanvasTexture>();
let cachedBackTex: THREE.CanvasTexture | null = null;
let cachedTableclothTex: THREE.CanvasTexture | null = null;
let cachedFloorTex: THREE.CanvasTexture | null = null;
let cachedSignTex: THREE.CanvasTexture | null = null;
let cachedArrowCyan: THREE.CanvasTexture | null = null;
let cachedArrowGold: THREE.CanvasTexture | null = null;

export function getDominoFaceTexture(a: number, b: number, orient: 'vertical' | 'horizontal' = 'vertical') {
  const key = `${a}-${b}-${orient}`;
  const hit = faceCache.get(key);
  if (hit) return hit;

  const w = orient === 'horizontal' ? 512 : 256;
  const h = orient === 'horizontal' ? 256 : 512;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#1b1633';
  ctx.fillRect(0, 0, w, h);

  roundedRect(ctx, 8, 8, w - 16, h - 16, 26);
  ctx.fillStyle = '#221c3e';
  ctx.fill();
  ctx.strokeStyle = 'rgba(245, 224, 182, 0.36)';
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.strokeStyle = '#f2deb6';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  if (orient === 'horizontal') {
    ctx.beginPath();
    ctx.moveTo(w / 2, 30);
    ctx.lineTo(w / 2, h - 30);
    ctx.stroke();
    drawPipHalf(ctx, a, 0, 0, w / 2, h, 'horizontal');
    drawPipHalf(ctx, b, w / 2, 0, w / 2, h, 'horizontal');
  } else {
    ctx.beginPath();
    ctx.moveTo(30, h / 2);
    ctx.lineTo(w - 30, h / 2);
    ctx.stroke();
    drawPipHalf(ctx, a, 0, 0, w, h / 2, 'vertical');
    drawPipHalf(ctx, b, 0, h / 2, w, h / 2, 'vertical');
  }

  const sheen = ctx.createLinearGradient(0, 0, w, h * 0.65);
  sheen.addColorStop(0, 'rgba(255,255,255,0.10)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  faceCache.set(key, tex);
  return tex;
}

export function getDominoBackTexture() {
  if (cachedBackTex) return cachedBackTex;
  const c = makeCanvas(256, 512);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1e1836';
  ctx.fillRect(0, 0, 256, 512);
  roundedRect(ctx, 12, 12, 232, 488, 24);
  ctx.fillStyle = '#251e44';
  ctx.fill();
  ctx.strokeStyle = 'rgba(244, 215, 168, 0.48)';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(204, 188, 255, 0.30)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(32, 256);
  ctx.lineTo(224, 256);
  ctx.stroke();
  ctx.fillStyle = 'rgba(220, 208, 255, 0.36)';
  for (const ry of [72, 136, 200, 312, 376, 440]) {
    for (const cx of [64, 128, 192]) {
      ctx.beginPath();
      ctx.arc(cx, ry, 9, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  cachedBackTex = tex;
  return tex;
}

export function getTableclothTexture() {
  if (cachedTableclothTex) return cachedTableclothTex;
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(256, 256, 24, 256, 256, 360);
  grad.addColorStop(0, '#2e8045');
  grad.addColorStop(1, '#1d5d30');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  const step = 64;
  for (let gy = 0; gy <= 8; gy += 1) {
    for (let gx = 0; gx <= 8; gx += 1) {
      const cx = gx * step;
      const cy = gy * step;
      for (let k = 0; k < 4; k += 1) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate((k * Math.PI) / 2 + Math.PI / 4);
        ctx.beginPath();
        ctx.ellipse(15, 0, 12, 5.4, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(182, 224, 148, 0.34)';
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = 'rgba(218, 245, 178, 0.44)';
        ctx.stroke();
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(225, 246, 176, 0.48)';
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  cachedTableclothTex = tex;
  return tex;
}

export function getCeramicFloorTexture() {
  if (cachedFloorTex) return cachedFloorTex;
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#c5cdd2';
  ctx.fillRect(0, 0, 256, 256);
  const tile = 128;
  for (let ty = 0; ty < 2; ty += 1) {
    for (let tx = 0; tx < 2; tx += 1) {
      const ox = tx * tile;
      const oy = ty * tile;
      ctx.fillStyle = '#d3dbe0';
      ctx.fillRect(ox + 2, oy + 2, tile - 4, tile - 4);
      ctx.strokeStyle = '#3d6385';
      ctx.lineWidth = 6;
      ctx.strokeRect(ox + 10, oy + 10, tile - 20, tile - 20);
      ctx.save();
      ctx.translate(ox + tile / 2, oy + tile / 2);
      ctx.rotate(Math.PI / 4);
      ctx.strokeStyle = '#537b9d';
      ctx.lineWidth = 4;
      ctx.strokeRect(-32, -32, 64, 64);
      ctx.restore();
      ctx.fillStyle = '#487093';
      for (let k = 0; k < 4; k += 1) {
        ctx.save();
        ctx.translate(ox + tile / 2, oy + tile / 2);
        ctx.rotate((k * Math.PI) / 2);
        ctx.beginPath();
        ctx.ellipse(15, 0, 12, 6.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = '#73828c';
      ctx.lineWidth = 2;
      ctx.strokeRect(ox, oy, tile, tile);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 9);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  cachedFloorTex = tex;
  return tex;
}

export function getRTSignTexture() {
  if (cachedSignTex) return cachedSignTex;
  const c = makeCanvas(384, 192);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1e523a';
  ctx.fillRect(0, 0, 384, 192);
  ctx.strokeStyle = '#eef5ee';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 364, 172);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 54px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('KETUA', 192, 68);
  ctx.font = 'bold 64px system-ui, sans-serif';
  ctx.fillText('RT 05', 192, 130);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedSignTex = tex;
  return tex;
}

export function getArrowTexture(kind: 'cyan' | 'gold' = 'cyan') {
  if (kind === 'cyan' && cachedArrowCyan) return cachedArrowCyan;
  if (kind === 'gold' && cachedArrowGold) return cachedArrowGold;
  const color = kind === 'gold' ? '#ffe066' : '#6bf6ff';
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 16;
  ctx.beginPath();
  ctx.moveTo(64, 14);
  ctx.lineTo(108, 66);
  ctx.lineTo(82, 66);
  ctx.lineTo(82, 112);
  ctx.lineTo(46, 112);
  ctx.lineTo(46, 66);
  ctx.lineTo(20, 66);
  ctx.closePath();
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (kind === 'gold') cachedArrowGold = tex;
  else cachedArrowCyan = tex;
  return tex;
}
