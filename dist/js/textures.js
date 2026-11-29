// Procedural texture factory — no external assets, everything generated at boot.
import * as THREE from 'three';
import { rng } from '../shared/combat.js';

const cache = new Map();

function makeCanvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function toTexture(canvas, { repeat = [1, 1], srgb = true, aniso = 8, wrap = true } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

function noiseCanvas(size, base, variance, rand = Math.random, { blur = false } = {}) {
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const b = typeof base === 'string' ? hexRgb(base) : base;
  for (let i = 0; i < size * size; i++) {
    const n = (rand() - 0.5) * variance;
    img.data[i * 4] = clamp255(b.r + n);
    img.data[i * 4 + 1] = clamp255(b.g + n);
    img.data[i * 4 + 2] = clamp255(b.b + n);
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  if (blur) {
    ctx.globalAlpha = 0.5;
    ctx.filter = 'blur(1px)';
    ctx.drawImage(c, 0, 0);
    ctx.filter = 'none';
    ctx.globalAlpha = 1;
  }
  return c;
}

function hexRgb(hex) {
  const h = hex.replace('#', '');
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
}

const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

function shadeColor(hex, factor) {
  const c = hexRgb(hex);
  return `rgb(${clamp255(c.r * factor)},${clamp255(c.g * factor)},${clamp255(c.b * factor)})`;
}

function heightToNormal(heightCanvas, strength = 2.4) {
  const size = heightCanvas.width;
  const hctx = heightCanvas.getContext('2d');
  const src = hctx.getImageData(0, 0, size, size).data;
  const out = makeCanvas(size);
  const octx = out.getContext('2d');
  const img = octx.createImageData(size, size);
  const at = (x, y) => {
    const xx = (x + size) % size;
    const yy = (y + size) % size;
    return src[(yy * size + xx) * 4] / 255;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      let nx = -dx, ny = -dy, nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      const i = (y * size + x) * 4;
      img.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
      img.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      img.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      img.data[i + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}

function addGrime(ctx, size, rand, amount = 40) {
  for (let i = 0; i < amount; i++) {
    const x = rand() * size, y = rand() * size;
    const r = 8 + rand() * size * 0.12;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const dark = rand() < 0.65;
    g.addColorStop(0, dark ? `rgba(10,12,10,${0.05 + rand() * 0.18})` : `rgba(200,200,190,${0.02 + rand() * 0.05})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // scratches
  ctx.strokeStyle = 'rgba(220,225,220,0.055)';
  for (let i = 0; i < 26; i++) {
    ctx.lineWidth = 0.5 + rand();
    ctx.beginPath();
    const x = rand() * size, y = rand() * size;
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rand() - 0.5) * size * 0.18, y + (rand() - 0.5) * size * 0.18);
    ctx.stroke();
  }
}

function addCracks(ctx, size, rand, count = 10) {
  ctx.strokeStyle = 'rgba(12,14,16,0.55)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < count; i++) {
    let x = rand() * size, y = rand() * size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    const segs = 3 + Math.floor(rand() * 6);
    for (let s = 0; s < segs; s++) {
      x += (rand() - 0.5) * size * 0.09;
      y += (rand() - 0.5) * size * 0.09;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

// ---------------------------------------------------------------------------
// Ground / walls
// ---------------------------------------------------------------------------
function concreteFloor() {
  const size = 1024;
  const rand = rng(9182);
  const c = noiseCanvas(size, '#5c6065', 26);
  const ctx = c.getContext('2d');
  addGrime(ctx, size, rand, 70);
  addCracks(ctx, size, rand, 22);
  // slab seams every 256 px
  for (let i = 0; i <= size; i += 256) {
    ctx.fillStyle = 'rgba(0,0,0,0.24)';
    ctx.fillRect(i - 2, 0, 4, size);
    ctx.fillRect(0, i - 2, size, 4);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(i + 2, 0, 1, size);
    ctx.fillRect(0, i + 2, size, 1);
  }
  // painted lane wear
  ctx.fillStyle = 'rgba(200,160,40,0.05)';
  ctx.fillRect(size * 0.42, 0, size * 0.16, size);
  const height = noiseCanvas(512, '#808080', 70, rng(9182), { blur: true });
  const hctx = height.getContext('2d');
  addCracks(hctx, 512, rng(9182), 18);
  return {
    map: toTexture(c, { repeat: [9, 9] }),
    normal: toTexture(heightToNormal(height, 1.4), { repeat: [9, 9], srgb: false }),
    rough: toTexture(noiseCanvas(256, '#b4b4b4', 70, rng(5511)), { repeat: [5, 5], srgb: false }),
    metalness: 0.04,
    roughness: 0.92,
    normalScale: 0.55,
  };
}

function concreteWall() {
  const size = 512;
  const rand = rng(3311);
  const c = noiseCanvas(size, '#4c5157', 22);
  const ctx = c.getContext('2d');
  addGrime(ctx, size, rand, 26);
  addCracks(ctx, size, rand, 7);
  // formwork tie holes
  for (let y = 96; y < size; y += 128) {
    for (let x = 96; x < size; x += 128) {
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fill();
    }
  }
  return {
    map: toTexture(c, { repeat: [1, 1] }),
    rough: toTexture(noiseCanvas(256, '#a8a8a8', 60, rng(881)), { srgb: false }),
    metalness: 0.05,
    roughness: 0.95,
  };
}

function metalPanel(base = '#2b3440', accent = '#3a4654') {
  const size = 512;
  const rand = rng(1177);
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  // panels
  const pw = 256, ph = 128;
  for (let y = 0; y < size; y += ph) {
    for (let x = 0; x < size; x += pw) {
      const shade = 0.9 + rand() * 0.18;
      ctx.fillStyle = shadeColor(x % (pw * 2) === 0 ? accent : base, shade);
      ctx.fillRect(x + 2, y + 2, pw - 4, ph - 4);
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 1, y + 1, pw - 2, ph - 2);
      // rivets
      ctx.fillStyle = 'rgba(190,200,210,0.18)';
      for (let rx = x + 14; rx < x + pw; rx += 28) {
        for (let ry = y + 12; ry < y + ph; ry += 50) {
          ctx.beginPath();
          ctx.arc(rx, ry, 1.7, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
  addGrime(ctx, size, rand, 40);
  // streak drips
  for (let i = 0; i < 22; i++) {
    const x = rand() * size;
    const g = ctx.createLinearGradient(x, 0, x, size);
    g.addColorStop(0, 'rgba(10,12,14,0)');
    g.addColorStop(0.5, `rgba(10,12,14,${0.12 + rand() * 0.16})`);
    g.addColorStop(1, 'rgba(10,12,14,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 2 + rand() * 7, size);
  }
  return {
    map: toTexture(c, { repeat: [1, 1] }),
    rough: toTexture(noiseCanvas(256, '#8a8a8a', 50, rng(444)), { srgb: false }),
    metalness: 0.55,
    roughness: 0.62,
  };
}

function containerTex(hex, seed) {
  const w = 1024, h = 512;
  const rand = rng(seed);
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = hex;
  ctx.fillRect(0, 0, w, h);
  // corrugation
  for (let x = 0; x < w; x += 20) {
    const g = ctx.createLinearGradient(x, 0, x + 20, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.30)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.10)');
    g.addColorStop(0.7, 'rgba(0,0,0,0.06)');
    g.addColorStop(1, 'rgba(0,0,0,0.30)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 20, h);
  }
  // door frame & handles (right third)
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 6;
  ctx.strokeRect(w * 0.62, 24, w * 0.34, h - 48);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(w * 0.79, 24); ctx.lineTo(w * 0.79, h - 24);
  ctx.stroke();
  ctx.fillStyle = 'rgba(20,20,20,0.6)';
  for (let i = 0; i < 4; i++) ctx.fillRect(w * 0.83, 120 + i * 70, 26, 10);
  // stencil text
  ctx.save();
  ctx.fillStyle = 'rgba(235,235,225,0.55)';
  ctx.font = 'bold 46px monospace';
  ctx.fillText('IRONVEIL', 60, 110);
  ctx.font = 'bold 26px monospace';
  ctx.fillStyle = 'rgba(235,235,225,0.35)';
  ctx.fillText('LOGISTICS  /  UNIT ' + (seed % 90 + 10), 60, 150);
  ctx.fillText('MAX GROSS 30,480 KG', 60, 186);
  ctx.restore();
  // rust + wear
  for (let i = 0; i < 70; i++) {
    const x = rand() * w, y = h * (0.4 + rand() * 0.6);
    const r = 5 + rand() * 45;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(96,54,26,${0.05 + rand() * 0.24})`);
    g.addColorStop(1, 'rgba(96,54,26,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(0, h - 26, w, 26);
  ctx.fillRect(0, 0, w, 16);
  return {
    map: toTexture(c, { repeat: [1, 1] }),
    rough: toTexture(noiseCanvas(256, '#9a9a9a', 60, rng(seed + 1)), { srgb: false }),
    metalness: 0.42,
    roughness: 0.72,
  };
}

function crateTex() {
  const size = 512;
  const rand = rng(7722);
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#6b5638';
  ctx.fillRect(0, 0, size, size);
  // planks
  for (let y = 0; y < size; y += 64) {
    ctx.fillStyle = `rgba(${90 + rand() * 30},${72 + rand() * 24},${44 + rand() * 18},1)`;
    ctx.fillRect(0, y + 1, size, 62);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, y, size, 64);
    // grain
    ctx.strokeStyle = 'rgba(30,20,10,0.18)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.moveTo(0, y + 8 + i * 11 + rand() * 3);
      for (let x = 0; x < size; x += 32) ctx.lineTo(x, y + 8 + i * 11 + Math.sin(x * 0.02 + i) * 3);
      ctx.stroke();
    }
  }
  // metal braces
  ctx.strokeStyle = '#38404a';
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, size - 22, size - 22);
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 24, size - 48, size - 48);
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = 'rgba(28,32,38,0.8)';
  ctx.fillRect(-size * 0.72, -11, size * 1.44, 22);
  ctx.restore();
  ctx.fillStyle = 'rgba(230,230,220,0.45)';
  ctx.font = 'bold 34px monospace';
  ctx.fillText('SUPPLY', 150, 140);
  ctx.font = 'bold 22px monospace';
  ctx.fillText('CLASSIFIED', 150, 172);
  addGrime(ctx, size, rand, 26);
  return {
    map: toTexture(c, { repeat: [1, 1] }),
    rough: toTexture(noiseCanvas(256, '#b0b0b0', 50, rng(992)), { srgb: false }),
    metalness: 0.12,
    roughness: 0.85,
  };
}

function metalFloor() {
  const size = 512;
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#3a4149';
  ctx.fillRect(0, 0, size, size);
  // diamond plate
  for (let y = 0; y < size; y += 32) {
    for (let x = 0; x < size; x += 64) {
      ctx.save();
      ctx.translate(x + 32, y + 16);
      ctx.rotate(0.6);
      ctx.fillStyle = 'rgba(200,210,220,0.16)';
      ctx.fillRect(-11, -4, 22, 8);
      ctx.restore();
      ctx.save();
      ctx.translate(x + 16, y + 32);
      ctx.rotate(-0.6);
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(-9, -4, 18, 8);
      ctx.restore();
    }
  }
  // seams
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 4;
  for (let i = 0; i <= size; i += 128) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke();
  }
  addGrime(ctx, size, rng(6161), 22);
  return {
    map: toTexture(c, { repeat: [1, 1] }),
    rough: toTexture(noiseCanvas(256, '#787878', 60, rng(717)), { srgb: false }),
    metalness: 0.62,
    roughness: 0.55,
  };
}

function barrierTex() {
  const size = 512;
  const c = noiseCanvas(size, '#7c7f7c', 18);
  const ctx = c.getContext('2d');
  addGrime(ctx, size, rng(2211), 30);
  // hazard stripe
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, size * 0.62, size, size * 0.2);
  ctx.clip();
  for (let i = -size; i < size * 2; i += 64) {
    ctx.fillStyle = 'rgba(214,150,20,0.85)';
    ctx.beginPath();
    ctx.moveTo(i, size * 0.82);
    ctx.lineTo(i + 34, size * 0.82);
    ctx.lineTo(i + 34 + 80, size * 0.62);
    ctx.lineTo(i + 80, size * 0.62);
    ctx.fill();
  }
  ctx.restore();
  addCracks(ctx, size, rng(2212), 6);
  return {
    map: toTexture(c, { repeat: [1, 1] }),
    rough: toTexture(noiseCanvas(256, '#b0b0b0', 45, rng(2213)), { srgb: false }),
    metalness: 0.03,
    roughness: 0.92,
  };
}

// ---------------------------------------------------------------------------
// Sprites / fx
// ---------------------------------------------------------------------------
function radial(size, stops) {
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [p, col] of stops) g.addColorStop(p, col);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

function muzzleFlashTex() {
  const size = 256;
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  ctx.translate(size / 2, size / 2);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, size / 2);
  g.addColorStop(0, 'rgba(255,255,235,1)');
  g.addColorStop(0.18, 'rgba(255,220,150,0.95)');
  g.addColorStop(0.45, 'rgba(255,150,50,0.4)');
  g.addColorStop(1, 'rgba(255,90,20,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, size / 2, 0, Math.PI * 2); ctx.fill();
  // spikes
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 7; i++) {
    ctx.save();
    ctx.rotate((i / 7) * Math.PI * 2 + 0.3);
    const grd = ctx.createLinearGradient(0, 0, size / 2, 0);
    grd.addColorStop(0, 'rgba(255,240,200,0.9)');
    grd.addColorStop(1, 'rgba(255,150,40,0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(size / 2 * (0.7 + Math.random() * 0.5), 0);
    ctx.lineTo(0, 6);
    ctx.fill();
    ctx.restore();
  }
  return toTexture(c, { wrap: false });
}

function smokeTex() {
  const size = 256;
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const x = size / 2 + (Math.random() - 0.5) * size * 0.42;
    const y = size / 2 + (Math.random() - 0.5) * size * 0.42;
    const r = size * (0.08 + Math.random() * 0.2);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255,255,255,${0.06 + Math.random() * 0.08})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  return toTexture(c, { wrap: false });
}

function sparkTex() {
  const c = radial(128, [
    [0, 'rgba(255,255,255,1)'],
    [0.25, 'rgba(255,235,190,0.9)'],
    [0.6, 'rgba(255,170,80,0.25)'],
    [1, 'rgba(255,120,40,0)'],
  ]);
  return toTexture(c, { wrap: false });
}

function glowTex(color = '120,220,255') {
  const c = radial(128, [
    [0, `rgba(${color},1)`],
    [0.3, `rgba(${color},0.55)`],
    [1, `rgba(${color},0)`],
  ]);
  return toTexture(c, { wrap: false });
}

function tracerTex() {
  const w = 256, h = 32;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, 'rgba(255,240,210,0)');
  g.addColorStop(0.65, 'rgba(255,230,180,0.55)');
  g.addColorStop(0.92, 'rgba(255,255,240,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, h * 0.32, w, h * 0.36);
  ctx.globalAlpha = 0.5;
  ctx.filter = 'blur(2px)';
  ctx.drawImage(c, 0, 0);
  return toTexture(c, { wrap: false });
}

function holeTex() {
  const size = 128;
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size * 0.5);
  g.addColorStop(0, 'rgba(6,6,6,0.98)');
  g.addColorStop(0.22, 'rgba(10,10,10,0.9)');
  g.addColorStop(0.35, 'rgba(40,40,40,0.55)');
  g.addColorStop(0.55, 'rgba(20,20,20,0.15)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); ctx.fill();
  // cracks
  ctx.strokeStyle = 'rgba(8,8,8,0.5)';
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    const a = Math.random() * Math.PI * 2;
    let x = size / 2 + Math.cos(a) * 8, y = size / 2 + Math.sin(a) * 8;
    ctx.moveTo(x, y);
    for (let s = 0; s < 4; s++) {
      x += Math.cos(a + (Math.random() - 0.5)) * 9;
      y += Math.sin(a + (Math.random() - 0.5)) * 9;
      ctx.lineTo(x, y);
    }
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }
  return toTexture(c, { wrap: false });
}

function bloodTex() {
  const size = 128;
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  for (let i = 0; i < 16; i++) {
    const x = size / 2 + (Math.random() - 0.5) * size * 0.5;
    const y = size / 2 + (Math.random() - 0.5) * size * 0.5;
    const r = 4 + Math.random() * 22;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(120,10,12,${0.25 + Math.random() * 0.5})`);
    g.addColorStop(1, 'rgba(80,4,6,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return toTexture(c, { wrap: false });
}

function ringTex() {
  const size = 256;
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 10, 0, Math.PI * 2);
  ctx.stroke();
  ctx.filter = 'blur(4px)';
  ctx.strokeStyle = 'rgba(120,230,255,0.7)';
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 14, 0, Math.PI * 2);
  ctx.stroke();
  return toTexture(c, { wrap: false });
}

// ---------------------------------------------------------------------------
// Env map & signage
// ---------------------------------------------------------------------------
export function buildEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const scene = new THREE.Scene();
  const bg = new THREE.Mesh(
    new THREE.SphereGeometry(30, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0x0a1018, side: THREE.BackSide }),
  );
  scene.add(bg);
  const panel = (w, h, color, x, y, z, rx, ry) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color }),
    );
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, 0);
    scene.add(m);
  };
  panel(24, 12, 0x496684, 0, 16, 0, Math.PI / 2, 0);       // sky
  panel(10, 5, 0xff7a2e, -20, 5, -12, 0, Math.PI / 2);     // warm bounce
  panel(10, 5, 0x1fb6dd, 20, 5, 10, 0, -Math.PI / 2);      // cool bounce
  panel(8, 3, 0x86a6c2, 0, 8, -22, 0, 0);
  panel(6, 14, 0x14202c, 0, 6, 22, 0, Math.PI);
  const rt = pmrem.fromScene(scene, 0.06);
  pmrem.dispose();
  scene.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) o.material.dispose();
  });
  return rt.texture;
}

export function signTexture(text, color = '#5ee7ff') {
  const w = 512, h = 256;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(6,10,14,0.92)';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 3;
  ctx.strokeRect(12, 12, w - 24, h - 24);
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;
  ctx.font = 'bold 74px monospace';
  ctx.textAlign = 'center';
  ctx.shadowColor = color;
  ctx.shadowBlur = 22;
  ctx.fillText(text, w / 2, h / 2 + 12);
  ctx.shadowBlur = 0;
  ctx.font = 'bold 22px monospace';
  ctx.globalAlpha = 0.6;
  ctx.fillStyle = '#e8f6ff';
  ctx.fillText('IRONVEIL // RESTRICTED AREA', w / 2, h - 44);
  return toTexture(c, { wrap: false });
}

export function nameplateTexture(name, color = '#7fe9ff') {
  const w = 512, h = 128;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(6,14,20,0.0)');
  g.addColorStop(0.35, 'rgba(6,14,20,0.55)');
  g.addColorStop(1, 'rgba(6,14,20,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.font = 'bold 44px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = color;
  ctx.shadowColor = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur = 8;
  ctx.fillText(name.slice(0, 12), w / 2, 62);
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(w * 0.2, 80, w * 0.6, 4);
  return toTexture(c, { wrap: false });
}

// ---------------------------------------------------------------------------
// Public API (lazy singletons)
// ---------------------------------------------------------------------------
function cached(key, fn) {
  if (!cache.has(key)) cache.set(key, fn());
  return cache.get(key);
}

export const TEX = {
  floor: () => cached('floor', concreteFloor),
  wall: () => cached('wall', concreteWall),
  panel: () => cached('panel', () => metalPanel('#2b3440', '#384553')),
  panelWarm: () => cached('panelWarm', () => metalPanel('#3a302a', '#4a3c32')),
  containerOrange: () => cached('contO', () => containerTex('#a34a22', 41)),
  containerTeal: () => cached('contT', () => containerTex('#1d5a63', 77)),
  containerRust: () => cached('contR', () => containerTex('#6d4a2c', 93)),
  crate: () => cached('crate', crateTex),
  metalFloor: () => cached('metalFloor', metalFloor),
  barrier: () => cached('barrier', barrierTex),
  flash: () => cached('flash', muzzleFlashTex),
  smoke: () => cached('smoke', smokeTex),
  spark: () => cached('spark', sparkTex),
  glow: (c) => cached('glow' + c, () => glowTex(c)),
  tracer: () => cached('tracer', tracerTex),
  hole: () => cached('hole', holeTex),
  blood: () => cached('blood', bloodTex),
  ring: () => cached('ring', ringTex),
};
