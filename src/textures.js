import * as THREE from '../libs/three.module.js';

const texCache = new Map();

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, ctx: c.getContext('2d') };
}

function finalizeTex(canvas, repeatX = 1, repeatY = 1) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

// Subtle seeded pseudo-random for deterministic rich textures
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Historic Warsaw kamienica wall with multi-pane windows, sills, lintels & plaster grain
export function getKamienicaMaterial(hexWall, opts = {}) {
  const seed = opts.seed ?? hexWall;
  const repeatX = opts.repeatX ?? 1;
  const repeatY = opts.repeatY ?? 1;
  const key = `kam_${hexWall}_${repeatX}_${repeatY}_${opts.cols ?? 5}_${opts.rows ?? 4}`;
  if (texCache.has(key)) return texCache.get(key);

  const cols = opts.cols ?? 5;
  const rows = opts.rows ?? 4;
  const w = 256;
  const h = 256;
  const { c, ctx } = makeCanvas(w, h);
  const rand = mulberry32(seed);

  const baseColor = '#' + hexWall.toString(16).padStart(6, '0');
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, w, h);

  // Subtle plaster grain & vertical shading variation
  for (let i = 0; i < 650; i++) {
    const gx = rand() * w;
    const gy = rand() * h;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(40,30,20,0.05)';
    ctx.fillRect(gx, gy, 2 + rand() * 5, 2 + rand() * 5);
  }

  // Horizontal decorative plaster belt courses between floors
  const cellW = w / cols;
  const cellH = h / rows;
  for (let r = 0; r < rows; r++) {
    const y0 = r * cellH;
    ctx.fillStyle = 'rgba(255, 250, 240, 0.22)';
    ctx.fillRect(0, y0, w, 4);
    ctx.fillStyle = 'rgba(45, 35, 25, 0.16)';
    ctx.fillRect(0, y0 + 4, w, 2);

    // Subtle pilaster stripes between windows
    for (let col = 0; col < cols; col++) {
      const x0 = col * cellW;
      ctx.fillStyle = 'rgba(255, 250, 240, 0.1)';
      ctx.fillRect(x0 + 2, y0 + 6, 4, cellH - 8);

      // Window recess frame
      const ww = cellW * 0.52;
      const wh = cellH * 0.62;
      const wx = x0 + (cellW - ww) / 2;
      const wy = y0 + cellH * 0.2;

      // Pediment / lintel above window
      ctx.fillStyle = 'rgba(255, 250, 240, 0.55)';
      ctx.fillRect(wx - 4, wy - 6, ww + 8, 5);
      ctx.fillStyle = 'rgba(45, 35, 25, 0.22)';
      ctx.fillRect(wx - 3, wy - 1, ww + 6, 2);

      // Window outer white trim
      ctx.fillStyle = '#f2ede3';
      ctx.fillRect(wx - 2, wy, ww + 4, wh + 2);

      // Glass interior (mix of sky reflection & warm lit rooms)
      const lit = rand() < 0.22;
      if (lit) {
        const g = ctx.createLinearGradient(wx, wy, wx, wy + wh);
        g.addColorStop(0, '#ffe8b3');
        g.addColorStop(1, '#d8a35c');
        ctx.fillStyle = g;
      } else {
        const g = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
        g.addColorStop(0, '#466173');
        g.addColorStop(0.45, '#2b404f');
        g.addColorStop(1, '#1d2b36');
        ctx.fillStyle = g;
      }
      ctx.fillRect(wx + 1, wy + 2, ww - 2, wh - 2);

      // Subtle sky sheen diagonal reflection
      if (!lit) {
        ctx.fillStyle = 'rgba(170, 220, 255, 0.16)';
        ctx.beginPath();
        ctx.moveTo(wx + 2, wy + wh * 0.55);
        ctx.lineTo(wx + ww * 0.72, wy + 2);
        ctx.lineTo(wx + ww - 2, wy + 2);
        ctx.lineTo(wx + ww * 0.18, wy + wh - 2);
        ctx.closePath();
        ctx.fill();
      }

      // Classic white cross mullions (divided Warsaw sash windows!)
      ctx.fillStyle = '#f2ede3';
      ctx.fillRect(wx + ww / 2 - 1, wy + 1, 2, wh);
      ctx.fillRect(wx + 1, wy + wh * 0.36, ww - 2, 2);

      // Stone sill
      ctx.fillStyle = 'rgba(235, 228, 215, 0.9)';
      ctx.fillRect(wx - 4, wy + wh + 1, ww + 8, 4);
      ctx.fillStyle = 'rgba(30, 25, 20, 0.25)';
      ctx.fillRect(wx - 3, wy + wh + 5, ww + 6, 3);
    }
  }

  const mat = new THREE.MeshStandardMaterial({
    map: finalizeTex(c, repeatX, repeatY),
    roughness: 0.82,
    metalness: 0.04,
  });
  texCache.set(key, mat);
  return mat;
}

// Monumental MDM (Plac Konstytucji / Marszałkowska) limestone facade
export function getMDMMaterial(repeatX = 1, repeatY = 1) {
  const key = `mdm_${repeatX}_${repeatY}`;
  if (texCache.has(key)) return texCache.get(key);

  const w = 256;
  const h = 256;
  const { c, ctx } = makeCanvas(w, h);
  const rand = mulberry32(4242);

  ctx.fillStyle = '#dfd0b5';
  ctx.fillRect(0, 0, w, h);

  // Limestone ashlar block courses
  for (let y = 0; y < h; y += 16) {
    ctx.fillStyle = 'rgba(90, 75, 55, 0.12)';
    ctx.fillRect(0, y, w, 1);
    const off = (y / 16) % 2 === 0 ? 0 : 16;
    for (let x = off; x < w; x += 32) {
      ctx.fillRect(x, y, 1, 16);
    }
  }

  const cols = 4;
  const rows = 4;
  const cw = w / cols;
  const ch = h / rows;

  for (let col = 0; col < cols; col++) {
    // Tall monumental stone pilaster ribs
    ctx.fillStyle = '#eee3cd';
    ctx.fillRect(col * cw, 0, 8, h);
    ctx.fillStyle = 'rgba(70, 58, 42, 0.18)';
    ctx.fillRect(col * cw + 8, 0, 2, h);

    for (let r = 0; r < rows; r++) {
      const wx = col * cw + 18;
      const wy = r * ch + 12;
      const ww = cw - 28;
      const wh = ch - 24;

      // Dark stone frame + subtle relief panel under window
      ctx.fillStyle = '#cbb99a';
      ctx.fillRect(wx - 2, wy + wh + 3, ww + 4, 9);
      ctx.fillStyle = '#f2eadb';
      ctx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);

      const lit = rand() < 0.2;
      ctx.fillStyle = lit ? '#f6d899' : '#314452';
      ctx.fillRect(wx, wy, ww, wh);
      if (!lit) {
        ctx.fillStyle = 'rgba(180,220,245,0.14)';
        ctx.fillRect(wx + 2, wy + 2, ww * 0.4, wh - 4);
      }

      // 3-pane mullions
      ctx.fillStyle = '#f2eadb';
      ctx.fillRect(wx + ww / 2 - 1, wy, 2, wh);
      ctx.fillRect(wx, wy + wh * 0.38, ww, 2);
    }
  }

  const mat = new THREE.MeshStandardMaterial({
    map: finalizeTex(c, repeatX, repeatY),
    roughness: 0.78,
    metalness: 0.05,
  });
  texCache.set(key, mat);
  return mat;
}

// Pałac Kultury i Nauki carved sandstone & arched Art Deco windows
export function getPKiNMaterial(repeatX = 1, repeatY = 1) {
  const key = `pkin_${repeatX}_${repeatY}`;
  if (texCache.has(key)) return texCache.get(key);

  const w = 256;
  const h = 256;
  const { c, ctx } = makeCanvas(w, h);
  const rand = mulberry32(1955);

  ctx.fillStyle = '#ded2be';
  ctx.fillRect(0, 0, w, h);

  // Subtle carved limestone grain
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,252,245,0.08)' : 'rgba(90,78,62,0.07)';
    ctx.fillRect(rand() * w, rand() * h, 4 + rand() * 8, 2 + rand() * 4);
  }

  const cols = 6;
  const rows = 6;
  const cw = w / cols;
  const ch = h / rows;

  for (let col = 0; col < cols; col++) {
    // Vertical stone flutes
    ctx.fillStyle = '#eee4d2';
    ctx.fillRect(col * cw, 0, 10, h);
    ctx.fillStyle = 'rgba(100,88,70,0.25)';
    ctx.fillRect(col * cw + 10, 0, 2, h);

    for (let r = 0; r < rows; r++) {
      const wx = col * cw + 16;
      const wy = r * ch + 9;
      const ww = cw - 22;
      const wh = ch - 16;

      // Deep recessed window bay
      ctx.fillStyle = '#4e4c46';
      ctx.fillRect(wx, wy, ww, wh);
      // Warm interior flicker
      ctx.fillStyle = rand() < 0.25 ? '#ffd88a' : '#2f3439';
      ctx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
      // Horizontal limestone spandrel
      ctx.fillStyle = '#cfc1aa';
      ctx.fillRect(wx - 2, wy + wh, ww + 4, 6);
    }
  }

  const mat = new THREE.MeshStandardMaterial({
    map: finalizeTex(c, repeatX, repeatY),
    roughness: 0.72,
    metalness: 0.06,
  });
  texCache.set(key, mat);
  return mat;
}

// Reflective modern Warsaw glass skyscraper curtain wall
export function getGlassTowerMaterial(hexTint = 0x4b7e9c, repeatX = 1, repeatY = 2) {
  const key = `glass_${hexTint}_${repeatX}_${repeatY}`;
  if (texCache.has(key)) return texCache.get(key);

  const w = 256;
  const h = 256;
  const { c, ctx } = makeCanvas(w, h);
  const rand = mulberry32(hexTint);

  const base = new THREE.Color(hexTint);
  ctx.fillStyle = `#${base.getHexString()}`;
  ctx.fillRect(0, 0, w, h);

  const cols = 8;
  const rows = 10;
  const cw = w / cols;
  const ch = h / rows;

  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const v = rand();
      if (v < 0.16) ctx.fillStyle = 'rgba(255, 240, 195, 0.42)';
      else if (v < 0.45) ctx.fillStyle = 'rgba(180, 232, 255, 0.26)';
      else if (v < 0.75) ctx.fillStyle = 'rgba(15, 35, 52, 0.3)';
      else ctx.fillStyle = 'rgba(65, 115, 145, 0.2)';
      ctx.fillRect(col * cw + 2, r * ch + 2, cw - 4, ch - 4);
    }
    // Horizontal slab spandrel band
    ctx.fillStyle = 'rgba(16, 28, 38, 0.55)';
    ctx.fillRect(0, r * ch, w, 4);
    ctx.fillStyle = 'rgba(210, 238, 255, 0.22)';
    ctx.fillRect(0, r * ch + 4, w, 1.5);
  }

  // Vertical curtain wall mullions
  ctx.fillStyle = 'rgba(18, 32, 44, 0.42)';
  for (let col = 0; col < cols; col++) {
    ctx.fillRect(col * cw, 0, 2, h);
  }

  // Crisp diagonal sky reflection sheen across whole tower panel
  const sheen = ctx.createLinearGradient(0, 0, w, h);
  sheen.addColorStop(0, 'rgba(255,255,255,0.16)');
  sheen.addColorStop(0.35, 'rgba(255,255,255,0.02)');
  sheen.addColorStop(0.55, 'rgba(255,255,255,0.14)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.08)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  const mat = new THREE.MeshStandardMaterial({
    map: finalizeTex(c, repeatX, repeatY),
    roughness: 0.22,
    metalness: 0.48,
  });
  texCache.set(key, mat);
  return mat;
}

// Rotunda PKO silver-teal geometric glass grid
export function getRotundaGlassMaterial() {
  const key = 'rotunda_glass';
  if (texCache.has(key)) return texCache.get(key);

  const { c, ctx } = makeCanvas(256, 128);
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, '#9dd6e8');
  g.addColorStop(0.5, '#5f9eb5');
  g.addColorStop(1, '#2c5364');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 128);

  // Subtle horizontal & vertical steel mullions
  ctx.fillStyle = 'rgba(25, 42, 50, 0.6)';
  for (let x = 0; x < 256; x += 16) ctx.fillRect(x, 0, 2, 128);
  for (let y = 0; y < 128; y += 32) ctx.fillRect(0, y, 256, 3);

  // Warm lobby glow near bottom
  ctx.fillStyle = 'rgba(255, 224, 150, 0.22)';
  ctx.fillRect(0, 88, 256, 36);

  const mat = new THREE.MeshStandardMaterial({
    map: finalizeTex(c, 3, 1),
    roughness: 0.18,
    metalness: 0.45,
  });
  texCache.set(key, mat);
  return mat;
}

// Novotel Warsaw Centrum teal & white striped slab facade
export function getNovotelMaterial() {
  const key = 'novotel_facade';
  if (texCache.has(key)) return texCache.get(key);

  const { c, ctx } = makeCanvas(256, 256);
  const rand = mulberry32(909);
  const rows = 8;
  const rh = 256 / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rh;
    // Crisp white concrete ribbon
    ctx.fillStyle = '#edf1f3';
    ctx.fillRect(0, y, 256, rh * 0.48);
    // Vertical concrete joints
    ctx.fillStyle = 'rgba(100,115,125,0.22)';
    for (let x = 0; x < 256; x += 32) ctx.fillRect(x, y, 2, rh * 0.48);

    // Teal ribbon window band
    ctx.fillStyle = '#2d636b';
    ctx.fillRect(0, y + rh * 0.48, 256, rh * 0.52);
    for (let x = 0; x < 256; x += 16) {
      if (rand() < 0.24) {
        ctx.fillStyle = 'rgba(255, 232, 165, 0.48)';
        ctx.fillRect(x + 2, y + rh * 0.52, 12, rh * 0.42);
      } else {
        ctx.fillStyle = 'rgba(140, 215, 225, 0.2)';
        ctx.fillRect(x + 2, y + rh * 0.52, 12, rh * 0.42);
      }
      ctx.fillStyle = 'rgba(15, 35, 38, 0.5)';
      ctx.fillRect(x, y + rh * 0.48, 2, rh * 0.52);
    }
  }

  const mat = new THREE.MeshStandardMaterial({
    map: finalizeTex(c, 2, 2),
    roughness: 0.42,
    metalness: 0.28,
  });
  texCache.set(key, mat);
  return mat;
}

// Textured Warsaw ground-floor shop arcade with subtle glowing windows
export function getShopArcadeMaterial(hexAccent = 0x3b3d42, repeatX = 1) {
  const key = `arcade_${hexAccent}_${repeatX}`;
  if (texCache.has(key)) return texCache.get(key);

  const { c, ctx } = makeCanvas(256, 64);
  ctx.fillStyle = '#' + hexAccent.toString(16).padStart(6, '0');
  ctx.fillRect(0, 0, 256, 64);

  // Stone piers + warm lit shop display windows
  for (let x = 0; x < 256; x += 64) {
    ctx.fillStyle = '#d5cab8';
    ctx.fillRect(x, 0, 10, 64);
    const g = ctx.createLinearGradient(x + 12, 12, x + 12, 58);
    g.addColorStop(0, '#ffe8b8');
    g.addColorStop(0.55, '#6a97ad');
    g.addColorStop(1, '#263845');
    ctx.fillStyle = g;
    ctx.fillRect(x + 12, 14, 50, 44);
    // Door / frame dividers
    ctx.fillStyle = '#2c3035';
    ctx.fillRect(x + 36, 14, 2, 44);
    ctx.fillRect(x + 10, 12, 54, 3);
  }

  const mat = new THREE.MeshStandardMaterial({
    map: finalizeTex(c, repeatX, 1),
    roughness: 0.55,
    metalness: 0.15,
  });
  texCache.set(key, mat);
  return mat;
}

// Smooth, natural sunlit urban stone/concrete sidewalk & plaza texture (no harsh square grid!)
export function getPlazaTileMaterial(hexBase = 0xd8d1c2, repeatX = 6, repeatY = 12) {
  const safeRX = Number.isFinite(repeatX) && repeatX > 0 && repeatX <= 80 ? repeatX : 10;
  const safeRY = Number.isFinite(repeatY) && repeatY > 0 && repeatY <= 80 ? repeatY : 10;
  const key = `plaza_v2_${hexBase}_${safeRX}_${safeRY}`;
  if (texCache.has(key)) return texCache.get(key);

  const { c, ctx } = makeCanvas(256, 256);
  const rand = mulberry32(hexBase);
  ctx.fillStyle = '#' + hexBase.toString(16).padStart(6, '0');
  ctx.fillRect(0, 0, 256, 256);

  // Soft organic tonal variation clouds (breaks up flatness without checkerboard look)
  for (let i = 0; i < 48; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 18 + rand() * 34;
    const light = rand() > 0.5;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, light ? 'rgba(255,252,245,0.08)' : 'rgba(65,58,50,0.07)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Fine mineral granite speckle
  for (let i = 0; i < 1100; i++) {
    const v = rand();
    ctx.fillStyle = v > 0.55 ? 'rgba(255,255,255,0.055)' : 'rgba(55,50,42,0.055)';
    ctx.fillRect(rand() * 256, rand() * 256, 2, 2);
  }

  // Ultra-subtle paving seams (barely perceptible, never chunky dark squares)
  ctx.strokeStyle = 'rgba(85,78,68,0.055)';
  ctx.lineWidth = 1;
  for (let y = 0; y < 256; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(256, y + 0.5);
    ctx.stroke();
  }
  for (let y = 0; y < 256; y += 64) {
    const off = (y / 64) % 2 === 0 ? 0 : 32;
    for (let x = off; x < 256; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, y);
      ctx.lineTo(x + 0.5, y + 64);
      ctx.stroke();
    }
  }

  const mat = new THREE.MeshStandardMaterial({
    map: finalizeTex(c, safeRX, safeRY),
    roughness: 0.94,
    metalness: 0.01,
  });
  texCache.set(key, mat);
  return mat;
}

// Subtle asphalt grain texture so roads feel crisp & grounded
export function getAsphaltMaterial(repeatX = 1, repeatY = 1) {
  const key = `asphalt_${repeatX}_${repeatY}`;
  if (texCache.has(key)) return texCache.get(key);

  const { c, ctx } = makeCanvas(128, 128);
  const rand = mulberry32(777);
  ctx.fillStyle = '#383d45';
  ctx.fillRect(0, 0, 128, 128);

  for (let i = 0; i < 1200; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.065)';
    ctx.fillRect(rand() * 128, rand() * 128, 2, 2);
  }

  const mat = new THREE.MeshStandardMaterial({
    map: finalizeTex(c, repeatX, repeatY),
    roughness: 0.9,
    metalness: 0.04,
  });
  texCache.set(key, mat);
  return mat;
}
