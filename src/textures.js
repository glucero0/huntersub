import * as THREE from 'three';

const cache = new Map();

export function createHullTexture(baseColor = '#4a5560', options = {}) {
  const key = `hull_${baseColor}_${JSON.stringify(options)}`;
  if (cache.has(key)) return cache.get(key);

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // Base hull paint
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, 512, 256);

  // Subtle horizontal & vertical steel plate seams
  const rows = options.rows || 6;
  const cols = options.cols || 8;
  const rowH = 256 / rows;
  const colW = 512 / cols;

  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    // Slight tonal variation per strake
    ctx.fillStyle = r % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.035)';
    ctx.fillRect(0, y, 512, rowH);

    // Seam line
    ctx.strokeStyle = 'rgba(15,20,25,0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y + 1.5);
    ctx.lineTo(512, y + 1.5);
    ctx.stroke();

    const offset = (r % 2) * (colW * 0.5);
    for (let c = 0; c <= cols; c++) {
      const x = (c * colW + offset) % 512;
      ctx.strokeStyle = 'rgba(15,20,25,0.28)';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + rowH);
      ctx.stroke();

      // Rivets along plate edges
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      for (let rx = 6; rx < colW - 4; rx += 12) {
        ctx.fillRect((x + rx) % 512, y + 3, 1.5, 1.5);
      }
    }
  }

  // Portholes row on upper hull
  if (options.portholes !== false) {
    const py = 54;
    for (let x = 22; x < 500; x += 32) {
      ctx.fillStyle = '#101822';
      ctx.beginPath();
      ctx.arc(x, py, 4.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(210,220,230,0.45)';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // Subtle warm interior or sky glint
      ctx.fillStyle = (x / 32) % 3 === 0 ? 'rgba(255,215,140,0.45)' : 'rgba(135,185,225,0.35)';
      ctx.beginPath();
      ctx.arc(x - 0.8, py - 0.8, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Salt & rust weathering streaks from deck & scuppers
  for (let i = 0; i < 28; i++) {
    const sx = (i * 47 + 13) % 512;
    const sy = (i * 29) % 140;
    const len = 35 + (i % 5) * 18;
    const grad = ctx.createLinearGradient(sx, sy, sx, sy + len);
    grad.addColorStop(0, i % 3 === 0 ? 'rgba(110,58,32,0.25)' : 'rgba(20,25,30,0.18)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(sx - 1.5, sy, 3, len);
  }

  // Lower waterline boot-topping & anti-fouling red band if requested
  if (options.waterline !== false) {
    // Black boot-top stripe
    ctx.fillStyle = '#181c20';
    ctx.fillRect(0, 188, 512, 20);
    // Oxide red anti-fouling lower hull
    ctx.fillStyle = '#6d261f';
    ctx.fillRect(0, 208, 512, 48);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  cache.set(key, tex);
  return tex;
}

export function createSuperstructureTexture(baseColor = '#d8dde2', windowRows = 2) {
  const key = `super_${baseColor}_${windowRows}`;
  if (cache.has(key)) return cache.get(key);

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, 256, 128);

  // Subtle vertical ribs/bulkhead lines
  for (let x = 0; x < 256; x += 32) {
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.fillRect(x, 0, 2, 128);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(x + 2, 0, 1, 128);
  }

  // Bridge/cabin windows
  const stepY = 128 / (windowRows + 1);
  for (let r = 1; r <= windowRows; r++) {
    const wy = r * stepY - 8;
    for (let x = 10; x < 246; x += 24) {
      // Frame
      ctx.fillStyle = '#252e38';
      ctx.fillRect(x - 1, wy - 1, 16, 14);
      // Glass
      const grad = ctx.createLinearGradient(x, wy, x, wy + 12);
      grad.addColorStop(0, '#1e354d');
      grad.addColorStop(0.5, '#3b6284');
      grad.addColorStop(1, '#182635');
      ctx.fillStyle = grad;
      ctx.fillRect(x, wy, 14, 12);
      // Glint
      ctx.fillStyle = 'rgba(255,245,210,0.28)';
      ctx.fillRect(x + 2, wy + 2, 4, 3);
    }
  }

  // Watertight door
  ctx.fillStyle = '#505a64';
  ctx.fillRect(116, 78, 20, 44);
  ctx.strokeStyle = '#222830';
  ctx.lineWidth = 2;
  ctx.strokeRect(116, 78, 20, 44);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  cache.set(key, tex);
  return tex;
}

export function createDeckTexture(style = 'wood') {
  const key = `deck_${style}`;
  if (cache.has(key)) return cache.get(key);

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  if (style === 'wood') {
    ctx.fillStyle = '#8b6f4e';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 8) {
      ctx.fillStyle = (y / 8) % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
      ctx.fillRect(0, y, 256, 7);
      ctx.fillStyle = 'rgba(30,20,10,0.35)';
      ctx.fillRect(0, y + 7, 256, 1);
    }
  } else {
    // Non-skid naval steel deck
    ctx.fillStyle = style === 'tanker' ? '#36423c' : '#3d4650';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) {
      const x = (i * 73) % 256;
      const y = (i * 137) % 256;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(x, y, 3, 3);
    }
    ctx.strokeStyle = 'rgba(20,25,30,0.3)';
    ctx.lineWidth = 2;
    for (let y = 0; y < 256; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  cache.set(key, tex);
  return tex;
}

export function createHullNumberTexture(text = '412') {
  const key = `num_${text}`;
  if (cache.has(key)) return cache.get(key);

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 128);

  ctx.font = 'bold 74px "Impact", "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Black naval drop shadow
  ctx.fillStyle = 'rgba(10, 14, 18, 0.85)';
  ctx.fillText(text, 132, 68);

  // Crisp white painted hull digits
  ctx.fillStyle = '#eef3f7';
  ctx.fillText(text, 128, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function createSoftParticleTexture(type = 'smoke') {
  const key = `particle_${type}`;
  if (cache.has(key)) return cache.get(key);

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  if (type === 'ring') {
    const grad = ctx.createRadialGradient(64, 64, 28, 64, 64, 62);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.55, 'rgba(235,248,255,0.85)');
    grad.addColorStop(0.85, 'rgba(210,238,255,0.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  } else if (type === 'fire') {
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, 'rgba(255,255,230,1)');
    grad.addColorStop(0.28, 'rgba(255,195,55,0.92)');
    grad.addColorStop(0.62, 'rgba(245,82,15,0.55)');
    grad.addColorStop(1, 'rgba(120,15,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  } else if (type === 'scorch') {
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    grad.addColorStop(0, 'rgba(5,5,5,0.98)');
    grad.addColorStop(0.35, 'rgba(18,12,10,0.92)');
    grad.addColorStop(0.68, 'rgba(42,26,18,0.55)');
    grad.addColorStop(1, 'rgba(30,20,15,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  } else {
    // Cloud/smoke/foam puff with organic multi-lobe softness
    const lobes = [
      [64, 64, 56, 0.7],
      [48, 56, 40, 0.45],
      [80, 60, 42, 0.45],
      [60, 78, 38, 0.4],
    ];
    for (const [cx, cy, r, alpha] of lobes) {
      const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, r);
      grad.addColorStop(0, `rgba(255,255,255,${alpha})`);
      grad.addColorStop(0.5, `rgba(255,255,255,${alpha * 0.55})`);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}
