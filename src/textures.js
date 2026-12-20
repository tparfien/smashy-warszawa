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

// Realistic European stone/granite sidewalk pavers (kostka/płyty brukowe z subtelnym mchem i fugami)
export function getPlazaTileMaterial(hexBase = 0xd8d1c2, repeatX = 6, repeatY = 12) {
  const safeRX = Number.isFinite(repeatX) && repeatX > 0 && repeatX <= 80 ? repeatX : 12;
  const safeRY = Number.isFinite(repeatY) && repeatY > 0 && repeatY <= 80 ? repeatY : 12;
  const key = `plaza_v3_${hexBase}_${safeRX}_${safeRY}`;
  if (texCache.has(key)) return texCache.get(key);

  const size = 256;
  const { c, ctx } = makeCanvas(size, size);
  const rand = mulberry32(hexBase + 13);

  // Warm stone mortar base
  ctx.fillStyle = '#8b8378';
  ctx.fillRect(0, 0, size, size);

  const baseCol = new THREE.Color(hexBase);
  const br = Math.round(baseCol.r * 255);
  const bg = Math.round(baseCol.g * 255);
  const bb = Math.round(baseCol.b * 255);

  // Running-bond rectangular stone pavers with organic tonal variation & bevel highlights
  const rowH = 16;
  const colW = 32;
  for (let row = 0; row < size / rowH; row++) {
    const y = row * rowH;
    const xOff = (row % 2) * (colW / 2);
    for (let x = -colW; x < size + colW; x += colW) {
      const px = x + xOff;
      const shift = Math.round((rand() - 0.5) * 24);
      const warm = Math.round((rand() - 0.5) * 10);
      const r = Math.max(0, Math.min(255, br + shift + warm));
      const g = Math.max(0, Math.min(255, bg + shift));
      const b = Math.max(0, Math.min(255, bb + shift - warm));
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(px + 1, y + 1, colW - 2, rowH - 2);

      // Subtle sunlit top-left bevel + bottom-right shade
      ctx.fillStyle = 'rgba(255,252,244,0.16)';
      ctx.fillRect(px + 1, y + 1, colW - 2, 1.5);
      ctx.fillStyle = 'rgba(55,48,40,0.12)';
      ctx.fillRect(px + 1, y + rowH - 2.5, colW - 2, 1.5);

      // Occasional tiny moss tint inside mortar corner
      if (rand() < 0.08) {
        ctx.fillStyle = 'rgba(78,128,62,0.34)';
        ctx.fillRect(px + 1, y + 1, 3 + rand() * 5, 2);
      }
    }
  }

  // Fine mineral granite grain + subtle weathering clouds
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(50,45,38,0.07)';
    ctx.fillRect(rand() * size, rand() * size, 1.5, 1.5);
  }
  for (let i = 0; i < 20; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const rad = 14 + rand() * 28;
    const gr = ctx.createRadialGradient(cx, cy, 2, cx, cy, rad);
    gr.addColorStop(0, rand() > 0.5 ? 'rgba(255,250,240,0.09)' : 'rgba(70,64,54,0.09)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }

  const mat = new THREE.MeshStandardMaterial({
    map: finalizeTex(c, safeRX, safeRY),
    roughness: 0.92,
    metalness: 0.02,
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

// Seamless animated river water material with flowing wave crests, caustics & sunlight sparkles!
export function getWaterMaterial(hexBase = 0x1b6fa3, repeatX = 8, repeatY = 2, verticalFlow = false) {
  const key = `water_${hexBase}_${repeatX}_${repeatY}_${verticalFlow ? 'v' : 'h'}`;
  if (texCache.has(key)) return texCache.get(key);

  const size = 256;
  const { c, ctx } = makeCanvas(size, size);
  const rand = mulberry32(hexBase + 99);
  const base = new THREE.Color(hexBase);
  const r0 = Math.round(base.r * 255);
  const g0 = Math.round(base.g * 255);
  const b0 = Math.round(base.b * 255);

  ctx.fillStyle = `rgb(${r0},${g0},${b0})`;
  ctx.fillRect(0, 0, size, size);

  // Soft underwater current depth swirls
  for (let i = 0; i < 36; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const rad = 24 + rand() * 44;
    const lighter = rand() > 0.45;
    const gr = ctx.createRadialGradient(cx, cy, 4, cx, cy, rad);
    gr.addColorStop(0, lighter ? 'rgba(92, 198, 232, 0.24)' : 'rgba(10, 48, 78, 0.28)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }

  // Flowing undulating wave ribbons (seamless across canvas edges!)
  const drawWaveLayer = (alpha, lw, color, freq, amp) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.globalAlpha = alpha;
    for (let row = 0; row < 10; row++) {
      const yBase = (row / 10) * size + 10;
      const phase = rand() * Math.PI * 2;
      ctx.beginPath();
      for (let x = 0; x <= size; x += 8) {
        const y = yBase + Math.sin((x / size) * Math.PI * 2 * freq + phase) * amp;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  };

  drawWaveLayer(0.28, 8, '#0c3f66', 2, 7);
  drawWaveLayer(0.32, 5, '#59c4e8', 2, 6);
  drawWaveLayer(0.24, 2.5, '#d6f5ff', 3, 5);

  // Subtle sunlit glints & foam dashes
  for (let i = 0; i < 65; i++) {
    const sx = rand() * size;
    const sy = rand() * size;
    ctx.fillStyle = rand() > 0.3 ? 'rgba(235, 250, 255, 0.45)' : 'rgba(120, 218, 248, 0.38)';
    ctx.fillRect(sx, sy, 6 + rand() * 14, 1.5 + rand() * 1.5);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.repeat.set(repeatX, repeatY);
  if (verticalFlow) {
    tex.center.set(0.5, 0.5);
    tex.rotation = Math.PI / 2;
  }

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.22,
    metalness: 0.24,
  });
  texCache.set(key, mat);
  return mat;
}
