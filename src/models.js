import * as THREE from '../libs/three.module.js';
import { COLORS } from './constants.js?v=12';

// Shared geometry & material cache helpers
const matCache = new Map();
export function stdMat(color, opts = {}) {
  const key = `${color}_${opts.roughness ?? 0.72}_${opts.metalness ?? 0.08}_${opts.emissive ?? 0}_${opts.emissiveIntensity ?? 0}_${opts.transparent ? opts.opacity ?? 1 : 'op'}`;
  if (matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.72,
    metalness: opts.metalness ?? 0.08,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    transparent: !!opts.transparent,
    opacity: opts.opacity ?? 1,
    flatShading: true,
  });
  matCache.set(key, m);
  return m;
}

export function addBox(parent, w, h, d, x, y, z, color, opts = {}) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    typeof color === 'object' && color.isMaterial ? color : stdMat(color, opts)
  );
  mesh.position.set(x, y, z);
  mesh.castShadow = opts.castShadow !== false;
  mesh.receiveShadow = opts.receiveShadow !== false;
  parent.add(mesh);
  return mesh;
}

export function createSignTexture(text, bg = '#1b4f9c', fg = '#ffffff', opts = {}) {
  const canvas = document.createElement('canvas');
  const w = opts.width || 256;
  const h = opts.height || 64;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  if (opts.border) {
    ctx.strokeStyle = opts.border;
    ctx.lineWidth = opts.borderWidth || 6;
    ctx.strokeRect(3, 3, w - 6, h - 6);
  }

  ctx.fillStyle = fg;
  ctx.font = opts.font || `900 ${Math.floor(h * 0.56)}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function addWheelSet(group, halfW, frontZ, rearZ, radius = 0.42, width = 0.34) {
  const wheelMat = stdMat(0x1f2328, { roughness: 0.9 });
  const rimMat = stdMat(0xd5dbe0, { roughness: 0.35, metalness: 0.5 });
  const positions = [
    [-halfW, radius, frontZ],
    [halfW, radius, frontZ],
    [-halfW, radius, rearZ],
    [halfW, radius, rearZ],
  ];
  const wheels = [];
  for (const [x, y, z] of positions) {
    const w = new THREE.Group();
    w.position.set(x, y, z);
    const tire = new THREE.Mesh(new THREE.BoxGeometry(width, radius * 2, radius * 2), wheelMat);
    tire.castShadow = true;
    w.add(tire);
    const rim = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.04, radius * 1.05, radius * 1.05),
      rimMat
    );
    w.add(rim);
    group.add(w);
    wheels.push(w);
  }
  return wheels;
}

function addLights(body, w, frontZ, rearZ, y) {
  const hlMat = stdMat(0xfffbe6, { emissive: 0xfff3b0, emissiveIntensity: 0.85, roughness: 0.2 });
  const tlMat = stdMat(0xff2e2e, { emissive: 0xd92626, emissiveIntensity: 0.7, roughness: 0.2 });
  addBox(body, 0.36, 0.22, 0.1, -w * 0.33, y, frontZ, hlMat, { castShadow: false });
  addBox(body, 0.36, 0.22, 0.1, w * 0.33, y, frontZ, hlMat, { castShadow: false });
  addBox(body, 0.38, 0.2, 0.1, -w * 0.33, y, rearZ, tlMat, { castShadow: false });
  addBox(body, 0.38, 0.2, 0.1, w * 0.33, y, rearZ, tlMat, { castShadow: false });
}

// Local +Z = forward!
export function createPlayerVehicleMesh(spec) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const glassColor = 0x263849;
  const bumperColor = 0x2c3238;

  if (spec.id === 'maluch') {
    addBox(body, 1.95, 0.68, 3.65, 0, 0.72, 0, spec.color);
    // Boxy cabin
    addBox(body, 1.72, 0.66, 2.05, 0, 1.36, -0.25, spec.color);
    // Windshield & side windows
    addBox(body, 1.56, 0.44, 0.12, 0, 1.34, 0.76, glassColor);
    addBox(body, 1.56, 0.42, 0.12, 0, 1.34, -1.26, glassColor);
    addBox(body, 1.76, 0.4, 1.65, 0, 1.34, -0.25, glassColor);
    // Classic white roof rack
    addBox(body, 1.5, 0.08, 1.35, 0, 1.74, -0.25, spec.accent);
    // Chrome bumpers
    addBox(body, 2.02, 0.18, 0.18, 0, 0.46, 1.86, 0xd8dde3);
    addBox(body, 2.02, 0.18, 0.18, 0, 0.46, -1.86, 0xd8dde3);
    // Rear engine vents
    addBox(body, 1.1, 0.18, 0.1, 0, 0.85, -1.84, bumperColor);
    addLights(body, 1.95, 1.84, -1.84, 0.76);
    addWheelSet(root, 0.96, 1.08, -1.08, 0.36, 0.28);
  } else if (spec.id === 'polonez') {
    addBox(body, 2.1, 0.66, 4.45, 0, 0.74, 0, spec.color);
    // Sloped classic liftback cabin
    addBox(body, 1.86, 0.6, 2.25, 0, 1.34, -0.2, spec.color);
    addBox(body, 1.9, 0.38, 1.85, 0, 1.33, -0.2, glassColor);
    addBox(body, 1.7, 0.4, 0.14, 0, 1.33, 0.91, glassColor);
    addBox(body, 1.7, 0.36, 0.14, 0, 1.32, -1.32, glassColor);
    // Black side trim + louvers
    addBox(body, 2.14, 0.12, 4.1, 0, 0.68, 0, spec.accent);
    addBox(body, 2.14, 0.22, 0.22, 0, 0.48, 2.26, bumperColor);
    addBox(body, 2.14, 0.22, 0.22, 0, 0.48, -2.26, bumperColor);
    // Front black grille
    addBox(body, 1.2, 0.24, 0.1, 0, 0.78, 2.24, bumperColor);
    addLights(body, 2.1, 2.25, -2.25, 0.78);
    addWheelSet(root, 1.04, 1.38, -1.35, 0.4, 0.32);
  } else if (spec.id === 'taxi') {
    addBox(body, 2.1, 0.68, 4.5, 0, 0.75, 0, spec.color);
    addBox(body, 1.88, 0.62, 2.25, 0, 1.37, -0.15, spec.color);
    addBox(body, 1.92, 0.38, 1.88, 0, 1.36, -0.15, glassColor);
    addBox(body, 1.72, 0.42, 0.14, 0, 1.36, 0.96, glassColor);
    addBox(body, 1.72, 0.38, 0.14, 0, 1.36, -1.27, glassColor);
    // Warsaw red-yellow band / checkerboard strip
    for (let i = -3; i <= 3; i++) {
      const c = i % 2 === 0 ? 0x1e2024 : 0xd42b2b;
      addBox(body, 2.15, 0.16, 0.32, 0, 0.74, i * 0.36, c, { castShadow: false });
    }
    // Glowing TAXI sign on roof
    const taxiTex = createSignTexture('TAXI', '#ffe066', '#111111', {
      width: 128,
      height: 48,
      border: '#222222',
      font: '900 30px system-ui, sans-serif',
    });
    const taxiMat = new THREE.MeshStandardMaterial({
      map: taxiTex,
      emissive: 0xffd54f,
      emissiveIntensity: 0.45,
      roughness: 0.3,
    });
    addBox(body, 0.9, 0.3, 0.38, 0, 1.82, 0.05, taxiMat, { castShadow: false });
    addBox(body, 2.14, 0.2, 0.2, 0, 0.48, 2.28, bumperColor);
    addBox(body, 2.14, 0.2, 0.2, 0, 0.48, -2.28, bumperColor);
    addLights(body, 2.1, 2.27, -2.27, 0.78);
    addWheelSet(root, 1.04, 1.4, -1.35, 0.4, 0.32);
  } else if (spec.id === 'busik') {
    // Sturdy boxy Polish delivery van
    addBox(body, 2.38, 1.55, 5.2, 0, 1.28, -0.1, spec.color);
    // Front cab nose
    addBox(body, 2.34, 0.78, 0.65, 0, 0.9, 2.52, spec.color);
    // Red stripe down the sides
    addBox(body, 2.43, 0.26, 5.24, 0, 1.02, -0.1, spec.accent, { castShadow: false });
    // Windshield & side cab windows
    addBox(body, 2.1, 0.66, 0.14, 0, 1.58, 2.5, glassColor);
    addBox(body, 2.42, 0.56, 1.15, 0, 1.58, 1.72, glassColor);
    // Roof rack / air unit
    addBox(body, 1.45, 0.22, 1.2, 0, 2.16, -0.4, 0xbec5cc);
    addBox(body, 2.44, 0.26, 0.24, 0, 0.5, 2.84, bumperColor);
    addBox(body, 2.44, 0.26, 0.24, 0, 0.5, -2.72, bumperColor);
    addLights(body, 2.34, 2.85, -2.72, 0.85);
    addWheelSet(root, 1.18, 1.65, -1.65, 0.46, 0.36);
  } else if (spec.id === 'syrena') {
    addBox(body, 2.06, 0.62, 4.35, 0, 0.7, 0, spec.color);
    addBox(body, 1.76, 0.56, 1.95, 0, 1.26, -0.15, spec.accent);
    addBox(body, 1.8, 0.34, 1.55, 0, 1.25, -0.15, glassColor);
    addBox(body, 1.6, 0.38, 0.12, 0, 1.25, 0.82, glassColor);
    addBox(body, 1.6, 0.34, 0.12, 0, 1.25, -1.12, glassColor);
    // Racing stripe
    addBox(body, 0.38, 0.65, 4.38, 0, 0.72, 0, spec.accent, { castShadow: false });
    // Rear turbo spoiler
    addBox(body, 2.04, 0.1, 0.38, 0, 1.22, -2.02, 0x22262c);
    addBox(body, 0.12, 0.24, 0.24, -0.68, 1.06, -2.02, 0x22262c);
    addBox(body, 0.12, 0.24, 0.24, 0.68, 1.06, -2.02, 0x22262c);
    addLights(body, 2.06, 2.19, -2.19, 0.72);
    addWheelSet(root, 1.02, 1.32, -1.32, 0.4, 0.34);
  } else if (spec.id === 'gt') {
    // Warszawianka GT supercar
    addBox(body, 2.28, 0.48, 4.65, 0, 0.62, 0, spec.color);
    // Low sleek canopy
    addBox(body, 1.82, 0.44, 1.95, 0, 1.04, -0.12, spec.accent);
    addBox(body, 1.86, 0.3, 1.55, 0, 1.04, -0.12, glassColor);
    addBox(body, 1.66, 0.32, 0.14, 0, 1.04, 0.86, glassColor);
    // Aggressive front splitter & rear wing
    addBox(body, 2.34, 0.12, 0.46, 0, 0.36, 2.26, spec.accent);
    addBox(body, 2.26, 0.1, 0.48, 0, 1.18, -2.14, spec.accent);
    addBox(body, 0.12, 0.34, 0.26, -0.78, 0.98, -2.14, spec.accent);
    addBox(body, 0.12, 0.34, 0.26, 0.78, 0.98, -2.14, spec.accent);
    // Hood stripe
    addBox(body, 0.45, 0.51, 2.0, 0, 0.63, 1.32, spec.accent, { castShadow: false });
    addLights(body, 2.26, 2.34, -2.34, 0.62);
    addWheelSet(root, 1.14, 1.44, -1.42, 0.42, 0.38);
  }

  if (spec.id === 'swat') {
    body.clear();
    // Playable armored black Polish AT / Dzik van!
    addBox(body, 2.65, 1.7, 5.5, 0, 1.38, 0, 0x23272d);
    addBox(body, 2.7, 0.24, 5.55, 0, 1.0, 0, 0x1e7dff, { castShadow: false });
    addBox(body, 2.2, 0.42, 0.16, 0, 1.76, 2.74, 0x142230);
    addBox(body, 2.7, 0.36, 1.3, 0, 1.76, 1.5, 0x142230);
    addBox(body, 2.78, 0.56, 0.4, 0, 0.68, 2.95, 0x15171a);
    addBox(body, 1.1, 0.2, 1.1, 0, 2.32, -0.35, 0x343a42);
    addBox(body, 0.72, 0.24, 0.38, -0.5, 2.36, 1.8, stdMat(0x1e7dff, { emissive: 0x1e7dff, emissiveIntensity: 1.5 }), { castShadow: false });
    addBox(body, 0.72, 0.24, 0.38, 0.5, 2.36, 1.8, stdMat(0xff2222, { emissive: 0xff1111, emissiveIntensity: 1.5 }), { castShadow: false });
    addLights(body, 2.6, 2.78, -2.78, 0.92);
    addWheelSet(root, 1.32, 1.75, -1.75, 0.52, 0.44);
  } else if (spec.id === 'tank') {
    body.clear();
    // Playable Polish Czołg Rudy 102!
    addBox(body, 0.78, 0.98, 5.8, -1.45, 0.5, 0, 0x222622);
    addBox(body, 0.78, 0.98, 5.8, 1.45, 0.5, 0, 0x222622);
    addBox(body, 2.65, 0.88, 5.2, 0, 0.95, 0, 0x4a5b3c);
    addBox(body, 2.3, 0.3, 0.9, 0, 1.15, 2.6, 0x3b4a2f);
    // Iconic "102" side hull emblem
    const numTex = createSignTexture('102', '#4a5b3c', '#ffffff', {
      width: 128,
      height: 56,
      border: '#d42b2b',
      borderWidth: 6,
      font: '900 38px system-ui, sans-serif',
    });
    const numMat = new THREE.MeshBasicMaterial({ map: numTex });
    addBox(body, 0.08, 0.58, 1.4, 1.34, 1.0, 0.1, numMat, { castShadow: false });
    addBox(body, 0.08, 0.58, 1.4, -1.34, 1.0, 0.1, numMat, { castShadow: false });
    // Turret & long cannon barrel pointing +Z
    const turret = new THREE.Group();
    turret.position.set(0, 1.65, -0.25);
    addBox(turret, 2.15, 0.86, 2.75, 0, 0.2, 0, 0x566946);
    addBox(turret, 0.65, 0.26, 0.65, -0.42, 0.75, -0.25, 0x3f4e34);
    addBox(turret, 0.36, 0.36, 4.3, 0, 0.22, 2.95, 0x3b4a2f);
    addBox(turret, 0.52, 0.52, 0.55, 0, 0.22, 5.05, 0x2c3624);
    body.add(turret);
    return { root, body, turret };
  } else if (spec.id === 'plane') {
    body.clear();
    // Playable Polish red-white aerobatic airplane (Iskra)!
    // Sleek fuselage pointing +Z
    addBox(body, 1.25, 1.15, 5.8, 0, 0.9, -0.2, 0xf6f6f6);
    addBox(body, 1.3, 0.36, 5.85, 0, 0.72, -0.2, 0xd42b2b, { castShadow: false });
    // Nose cowling & cockpit canopy
    addBox(body, 1.1, 1.0, 0.9, 0, 0.9, 2.85, 0xd42b2b);
    addBox(body, 0.95, 0.68, 1.85, 0, 1.62, 0.35, 0x264b68);
    // Main wings
    addBox(body, 7.6, 0.24, 1.75, 0, 0.92, 0.45, 0xf4f4f4);
    addBox(body, 1.35, 0.28, 1.8, -3.1, 0.92, 0.45, 0xd42b2b, { castShadow: false });
    addBox(body, 1.35, 0.28, 1.8, 3.1, 0.92, 0.45, 0xd42b2b, { castShadow: false });
    // Tail stabilizers & Polish checkered fin
    addBox(body, 3.2, 0.2, 0.95, 0, 1.0, -2.85, 0xd42b2b);
    const finTex = createSignTexture('PL', '#d42b2b', '#ffffff', {
      width: 64,
      height: 64,
      border: '#ffffff',
      borderWidth: 8,
      font: '900 30px system-ui, sans-serif',
    });
    addBox(body, 0.22, 1.65, 1.25, 0, 1.85, -2.75, new THREE.MeshBasicMaterial({ map: finTex }));
    // Spinning nose propeller
    const prop = new THREE.Group();
    prop.position.set(0, 0.9, 3.38);
    addBox(prop, 2.9, 0.24, 0.14, 0, 0, 0, 0x22262b, { castShadow: false });
    addBox(prop, 0.24, 2.9, 0.14, 0, 0, 0, 0x22262b, { castShadow: false });
    body.add(prop);
    // Wingtip nav lights
    addBox(body, 0.3, 0.24, 0.3, -3.85, 0.98, 0.45, stdMat(0xff2e2e, { emissive: 0xff2e2e, emissiveIntensity: 1.5 }), { castShadow: false });
    addBox(body, 0.3, 0.24, 0.3, 3.85, 0.98, 0.45, stdMat(0x2ecc71, { emissive: 0x2ecc71, emissiveIntensity: 1.5 }), { castShadow: false });
    // Soft ground shadow marker directly underneath plane for crisp depth perception!
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(2.8, 16),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0, -13.8, 0);
    root.add(shadow);
    return { root, body, prop, shadow };
  }

  return { root, body };
}

export function createPoliceCarMesh() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Silver Polish Policja sedan
  addBox(body, 2.12, 0.66, 4.5, 0, 0.74, 0, COLORS.policeSilver);
  // Blue stripe + hood/trunk accent
  addBox(body, 2.16, 0.22, 4.54, 0, 0.68, 0, COLORS.policeBlue, { castShadow: false });
  addBox(body, 1.98, 0.06, 1.45, 0, 1.08, 1.42, COLORS.policeBlue, { castShadow: false });
  // Cabin
  addBox(body, 1.88, 0.6, 2.22, 0, 1.35, -0.14, COLORS.policeSilver);
  addBox(body, 1.92, 0.38, 1.85, 0, 1.34, -0.14, 0x203040);
  addBox(body, 1.72, 0.4, 0.14, 0, 1.34, 0.96, 0x203040);
  addBox(body, 1.72, 0.36, 0.14, 0, 1.34, -1.25, 0x203040);

  // Bullbar
  addBox(body, 1.6, 0.36, 0.18, 0, 0.62, 2.36, 0x1e2228);

  // Flashing lightbar (blue / white / red)
  const redMat = new THREE.MeshStandardMaterial({
    color: 0xff2222,
    emissive: 0xff1111,
    emissiveIntensity: 1.6,
    roughness: 0.2,
  });
  const blueMat = new THREE.MeshStandardMaterial({
    color: 0x1e7dff,
    emissive: 0x1e7dff,
    emissiveIntensity: 1.6,
    roughness: 0.2,
  });
  const lightLeft = addBox(body, 0.62, 0.22, 0.36, -0.4, 1.78, -0.02, blueMat, { castShadow: false });
  const lightRight = addBox(body, 0.62, 0.22, 0.36, 0.4, 1.78, -0.02, redMat, { castShadow: false });
  addBox(body, 0.22, 0.22, 0.36, 0, 1.78, -0.02, 0xf2f2f2, { castShadow: false });

  addLights(body, 2.12, 2.27, -2.27, 0.78);
  addWheelSet(root, 1.05, 1.38, -1.36, 0.4, 0.33);

  return { root, body, lightLeft, lightRight, redMat, blueMat };
}

export function createSwatVanMesh() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Armored black SWAT van (Dzik / AT)
  addBox(body, 2.65, 1.7, 5.5, 0, 1.38, 0, COLORS.swatBlack);
  addBox(body, 2.7, 0.22, 5.55, 0, 1.0, 0, 0x3b424c, { castShadow: false });
  // Armored slits
  addBox(body, 2.2, 0.42, 0.16, 0, 1.76, 2.74, 0x142230);
  addBox(body, 2.7, 0.36, 1.3, 0, 1.76, 1.5, 0x142230);
  // Heavy ramming plow
  addBox(body, 2.78, 0.56, 0.4, 0, 0.68, 2.95, 0x15171a);
  // Roof hatch & lights
  addBox(body, 1.1, 0.2, 1.1, 0, 2.32, -0.35, 0x343a42);
  const blueMat = new THREE.MeshStandardMaterial({
    color: 0x1e7dff,
    emissive: 0x1e7dff,
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });
  const redMat = new THREE.MeshStandardMaterial({
    color: 0xff2222,
    emissive: 0xff1111,
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });
  const lightLeft = addBox(body, 0.72, 0.24, 0.38, -0.5, 2.36, 1.8, blueMat, { castShadow: false });
  const lightRight = addBox(body, 0.72, 0.24, 0.38, 0.5, 2.36, 1.8, redMat, { castShadow: false });
  addLights(body, 2.6, 2.78, -2.78, 0.92);
  addWheelSet(root, 1.32, 1.75, -1.75, 0.52, 0.44);

  return { root, body, lightLeft, lightRight, redMat, blueMat };
}

export function createTankMesh() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Heavy treads
  addBox(body, 0.76, 0.98, 5.8, -1.45, 0.5, 0, 0x222622);
  addBox(body, 0.76, 0.98, 5.8, 1.45, 0.5, 0, 0x222622);
  // Hull
  addBox(body, 2.65, 0.88, 5.2, 0, 0.95, 0, COLORS.armyGreen);
  addBox(body, 2.3, 0.3, 0.9, 0, 1.15, 2.6, 0x3b4a2f);

  // Rotating turret
  const turret = new THREE.Group();
  turret.position.set(0, 1.65, -0.25);
  addBox(turret, 2.15, 0.86, 2.75, 0, 0.2, 0, 0x566946);
  addBox(turret, 0.65, 0.26, 0.65, -0.42, 0.75, -0.25, 0x3f4e34);
  // Gun barrel pointing forward (+Z)
  addBox(turret, 0.34, 0.34, 4.1, 0, 0.22, 2.85, 0x3b4a2f);
  addBox(turret, 0.48, 0.48, 0.52, 0, 0.22, 4.85, 0x2c3624);
  body.add(turret);

  return { root, body, turret };
}

export function createHelicopterMesh() {
  const root = new THREE.Group();

  // Fuselage (blue & silver Polish Police)
  addBox(root, 2.4, 2.0, 4.8, 0, 0, 0, COLORS.policeBlue);
  addBox(root, 2.44, 0.5, 4.84, 0, -0.15, 0, COLORS.policeSilver, { castShadow: false });
  // Cockpit glass
  addBox(root, 2.15, 1.15, 1.5, 0, 0.2, 2.15, 0x263f54);
  // Tail boom
  addBox(root, 0.75, 0.78, 5.2, 0, 0.3, -4.4, COLORS.policeBlue);
  addBox(root, 0.28, 1.85, 1.2, 0, 0.9, -6.7, COLORS.policeSilver);
  // Skids
  addBox(root, 0.22, 0.22, 5.0, -1.45, -1.5, 0.1, 0x2b3036);
  addBox(root, 0.22, 0.22, 5.0, 1.45, -1.5, 0.1, 0x2b3036);
  addBox(root, 0.2, 0.9, 0.2, -1.15, -1.1, 1.2, 0x2b3036);
  addBox(root, 0.2, 0.9, 0.2, 1.15, -1.1, 1.2, 0x2b3036);
  addBox(root, 0.2, 0.9, 0.2, -1.15, -1.1, -1.1, 0x2b3036);
  addBox(root, 0.2, 0.9, 0.2, 1.15, -1.1, -1.1, 0x2b3036);

  // Main rotor
  const rotor = new THREE.Group();
  rotor.position.set(0, 1.45, 0);
  addBox(rotor, 11.8, 0.12, 0.45, 0, 0, 0, 0x1e2226, { castShadow: false });
  addBox(rotor, 0.45, 0.12, 11.8, 0, 0, 0, 0x1e2226, { castShadow: false });
  root.add(rotor);

  // Tail rotor
  const tailRotor = new THREE.Group();
  tailRotor.position.set(0.32, 1.0, -6.75);
  addBox(tailRotor, 0.08, 2.5, 0.22, 0, 0, 0, 0x1e2226, { castShadow: false });
  root.add(tailRotor);

  // Translucent searchlight cone
  const coneGeo = new THREE.ConeGeometry(8.5, 36, 16, 1, true);
  coneGeo.translate(0, -18, 0);
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xfff5b5,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const cone = new THREE.Mesh(coneGeo, coneMat);
  cone.position.set(0, -0.9, 2.1);
  root.add(cone);

  return { root, rotor, tailRotor, cone };
}

const CIV_COLORS = [0xe74c3c, 0x3498db, 0xf1c40f, 0x2ecc71, 0xecf0f1, 0x9b59b6, 0x1abc9c, 0xe67e22, 0x5f6a78, 0xc0392b];
export function createCivilianCarMesh(seed = 0) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const color = CIV_COLORS[Math.abs(Math.floor(seed)) % CIV_COLORS.length];
  const isHatch = seed % 3 === 0;
  const len = isHatch ? 3.85 : 4.35;

  addBox(body, 2.02, 0.64, len, 0, 0.72, 0, color);
  addBox(body, 1.8, 0.58, isHatch ? 2.15 : 2.05, 0, 1.32, isHatch ? -0.35 : -0.1, color);
  addBox(body, 1.84, 0.36, isHatch ? 1.8 : 1.7, 0, 1.31, isHatch ? -0.35 : -0.1, 0x243442);
  addBox(body, 1.64, 0.38, 0.12, 0, 1.31, isHatch ? 0.73 : 0.92, 0x243442);
  addLights(body, 2.02, len / 2 + 0.02, -len / 2 - 0.02, 0.76);
  addWheelSet(root, 1.0, len * 0.3, -len * 0.3, 0.38, 0.3);

  return { root, body, length: len, width: 2.05 };
}

export function createWarsawBusMesh() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Iconic Warsaw ZTM yellow & red bus
  addBox(body, 2.7, 1.15, 11.4, 0, 1.05, 0, COLORS.tramRed);
  addBox(body, 2.72, 1.35, 11.42, 0, 2.28, 0, COLORS.tramYellow);
  addBox(body, 2.76, 0.85, 10.6, 0, 2.25, 0.15, 0x203140, { castShadow: false });
  addBox(body, 2.74, 0.28, 11.44, 0, 3.05, 0, COLORS.tramYellow);
  // Roof AC pods
  addBox(body, 1.8, 0.35, 2.4, 0, 3.35, 2.0, 0xd8dde0);
  addBox(body, 1.8, 0.35, 2.4, 0, 3.35, -2.1, 0xd8dde0);
  // LED route display
  const destTex = createSignTexture('175 LOTNISKO', '#141414', '#ffb800', {
    width: 256,
    height: 48,
    font: 'bold 28px monospace',
  });
  const destMat = new THREE.MeshBasicMaterial({ map: destTex });
  addBox(body, 1.8, 0.34, 0.12, 0, 2.9, 5.72, destMat, { castShadow: false });

  addLights(body, 2.65, 5.72, -5.72, 0.82);
  addWheelSet(root, 1.36, 3.4, -3.2, 0.52, 0.4);
  return { root, body, length: 11.4, width: 2.7 };
}

export function createWarsawTramMesh(bodyColor = COLORS.tramYellow, stripeColor = COLORS.tramRed) {
  const root = new THREE.Group();
  const sections = [-6.8, 0, 6.8];
  for (const sz of sections) {
    addBox(root, 2.55, 1.05, 6.2, 0, 1.05, sz, stripeColor);
    addBox(root, 2.58, 1.6, 6.22, 0, 2.35, sz, bodyColor);
    addBox(root, 2.62, 0.92, 5.4, 0, 2.32, sz, 0x1e2e3d, { castShadow: false });
    addBox(root, 2.6, 0.35, 6.22, 0, 3.25, sz, bodyColor);
    // Dark accordion connector
    if (sz < 6) {
      addBox(root, 2.25, 2.45, 0.95, 0, 1.9, sz + 3.4, 0x2c3036, { castShadow: false });
    }
  }
  // Pantograph
  addBox(root, 0.16, 1.4, 0.16, -0.4, 4.05, 0, 0x3f454c, { castShadow: false });
  addBox(root, 0.16, 1.4, 0.16, 0.4, 4.05, 0, 0x3f454c, { castShadow: false });
  addBox(root, 1.5, 0.12, 0.25, 0, 4.75, 0, 0x3f454c, { castShadow: false });

  // Headlights / taillights
  addLights(root, 2.4, 9.92, -9.92, 0.95);
  return root;
}

// Smashable street props
export function createPropMesh(kind) {
  const g = new THREE.Group();
  if (kind === 'lamp') {
    addBox(g, 0.32, 0.45, 0.32, 0, 0.22, 0, 0x3a3f46);
    addBox(g, 0.18, 6.6, 0.18, 0, 3.6, 0, 0x454d55);
    addBox(g, 1.5, 0.16, 0.22, 0.65, 6.85, 0, 0x454d55);
    addBox(g, 0.65, 0.22, 0.4, 1.25, 6.72, 0, 0xfff5c0, { emissive: 0xffe484, emissiveIntensity: 0.7, castShadow: false });
  } else if (kind === 'traffic_light') {
    addBox(g, 0.26, 5.2, 0.26, 0, 2.6, 0, 0x343a40);
    addBox(g, 0.56, 1.45, 0.46, 0, 4.65, 0, 0x22262b);
    addBox(g, 0.28, 0.28, 0.1, 0, 5.08, 0.24, 0xff2e2e, { emissive: 0xff2e2e, emissiveIntensity: 0.9, castShadow: false });
    addBox(g, 0.28, 0.28, 0.1, 0, 4.65, 0.24, 0xf1c40f, { emissive: 0xf1c40f, emissiveIntensity: 0.5, castShadow: false });
    addBox(g, 0.28, 0.28, 0.1, 0, 4.22, 0.24, 0x2ecc71, { emissive: 0x2ecc71, emissiveIntensity: 0.9, castShadow: false });
  } else if (kind === 'bench') {
    addBox(g, 2.6, 0.16, 0.85, 0, 0.58, 0, 0x9b6438);
    addBox(g, 2.6, 0.55, 0.14, 0, 0.98, -0.34, 0x87542d);
    addBox(g, 0.18, 0.56, 0.76, -1.08, 0.28, 0, 0x2e3236);
    addBox(g, 0.18, 0.56, 0.76, 1.08, 0.28, 0, 0x2e3236);
  } else if (kind === 'bin') {
    addBox(g, 0.72, 1.05, 0.72, 0, 0.52, 0, 0x2f6f4e);
    addBox(g, 0.8, 0.14, 0.8, 0, 1.08, 0, 0x222629);
  } else if (kind === 'bollard') {
    addBox(g, 0.26, 1.05, 0.26, 0, 0.52, 0, 0x2a2e33);
    addBox(g, 0.28, 0.18, 0.28, 0, 0.86, 0, 0xf5c400, { castShadow: false });
  } else if (kind === 'cone') {
    addBox(g, 0.64, 0.12, 0.64, 0, 0.06, 0, 0xe85a1a);
    addBox(g, 0.44, 0.36, 0.44, 0, 0.3, 0, 0xf26722);
    addBox(g, 0.34, 0.18, 0.34, 0, 0.56, 0, 0xf8f9fa);
    addBox(g, 0.22, 0.26, 0.22, 0, 0.78, 0, 0xf26722);
  } else if (kind === 'barrier') {
    addBox(g, 3.6, 0.95, 0.55, 0, 0.55, 0, 0xf4f4f4);
    addBox(g, 0.85, 0.98, 0.58, -1.0, 0.55, 0, 0xd42b2b, { castShadow: false });
    addBox(g, 0.85, 0.98, 0.58, 1.0, 0.55, 0, 0xd42b2b, { castShadow: false });
    addBox(g, 0.22, 0.35, 0.6, -1.45, 0.18, 0, 0x2c3035);
    addBox(g, 0.22, 0.35, 0.6, 1.45, 0.18, 0, 0x2c3035);
    // Amber roadworks warning lamp mounted on top!
    addBox(g, 0.34, 0.34, 0.34, 0, 1.2, 0, 0xffaa00, { emissive: 0xff8800, emissiveIntensity: 1.0, castShadow: false });
  } else if (kind === 'bus_stop') {
    // Warsaw yellow-red ZTM bus shelter
    addBox(g, 4.6, 0.18, 1.9, 0, 2.85, 0, 0xd42b2b);
    addBox(g, 4.64, 0.12, 1.94, 0, 2.72, 0, 0xf5c400);
    addBox(g, 4.4, 2.6, 0.12, 0, 1.35, -0.82, 0x99d1e6, { transparent: true, opacity: 0.6 });
    addBox(g, 0.18, 2.65, 0.18, -2.15, 1.32, 0.72, 0x3b4048);
    addBox(g, 0.18, 2.65, 0.18, 2.15, 1.32, 0.72, 0x3b4048);
    addBox(g, 2.8, 0.16, 0.65, 0, 0.52, -0.35, 0x9b6438);
  } else if (kind === 'kiosk') {
    // Classic green Polish Ruch-style kiosk
    addBox(g, 3.2, 2.65, 2.4, 0, 1.32, 0, 0x1e6b45);
    addBox(g, 3.5, 0.28, 2.7, 0, 2.76, 0, 0x144d31);
    addBox(g, 2.4, 1.15, 0.12, 0, 1.55, 1.2, 0xa8dcf0, { castShadow: false });
    addBox(g, 2.8, 0.22, 0.55, 0, 0.98, 1.42, 0xf5c400);
  } else if (kind === 'tree') {
    addBox(g, 0.72, 2.6, 0.72, 0, 1.3, 0, 0x704a2b);
    addBox(g, 3.2, 2.2, 3.2, 0, 3.5, 0, 0x439137);
    addBox(g, 2.4, 1.7, 2.4, 0, 5.1, 0, 0x5ab348);
    addBox(g, 1.4, 0.9, 1.4, 0.2, 6.2, -0.1, 0x6ec959);
  } else if (kind === 'hydrant') {
    addBox(g, 0.45, 0.95, 0.45, 0, 0.48, 0, 0xd42b2b);
    addBox(g, 0.68, 0.22, 0.26, 0, 0.72, 0, 0xc0392b);
    addBox(g, 0.52, 0.14, 0.52, 0, 0.98, 0, 0xf5c400);
  } else if (kind === 'metro_sign') {
    addBox(g, 0.28, 4.4, 0.28, 0, 2.2, 0, 0x262b30);
    const mTex = createSignTexture('M', '#0d47a1', '#ffffff', {
      width: 128,
      height: 128,
      border: '#f5c400',
      borderWidth: 12,
      font: '900 84px system-ui, sans-serif',
    });
    const mMat = new THREE.MeshStandardMaterial({ map: mTex, emissive: 0x1565c0, emissiveIntensity: 0.35 });
    addBox(g, 1.45, 1.45, 0.28, 0, 4.95, 0, mMat);
  } else if (kind === 'umbrella') {
    addBox(g, 0.16, 2.5, 0.16, 0, 1.25, 0, 0x5a4636);
    addBox(g, 2.6, 0.36, 2.6, 0, 2.6, 0, Math.random() > 0.5 ? 0xd42b2b : 0xf4f2e8);
    addBox(g, 1.4, 0.22, 1.4, 0, 2.86, 0, 0xf5c400);
    addBox(g, 1.2, 0.16, 1.2, 0, 0.82, 0, 0xd8c3a5);
  }
  return g;
}

// Floating glowing pickups
export function createPickupMesh(kind) {
  const g = new THREE.Group();
  if (kind === 'coin') {
    const coinMat = stdMat(COLORS.coinGold, {
      emissive: 0xffb300,
      emissiveIntensity: 0.55,
      metalness: 0.65,
      roughness: 0.25,
    });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.26, 8), coinMat);
    disc.rotation.x = Math.PI / 2;
    disc.position.y = 1.3;
    disc.castShadow = true;
    g.add(disc);
  } else if (kind === 'repair') {
    const greenMat = stdMat(COLORS.wrenchGreen, {
      emissive: 0x2ecc71,
      emissiveIntensity: 0.6,
      roughness: 0.3,
    });
    addBox(g, 1.75, 0.55, 0.45, 0, 1.45, 0, greenMat, { castShadow: false });
    addBox(g, 0.55, 1.75, 0.45, 0, 1.45, 0, greenMat, { castShadow: false });
  } else if (kind === 'turbo') {
    const orangeMat = stdMat(COLORS.turboOrange, {
      emissive: 0xff5500,
      emissiveIntensity: 0.75,
      roughness: 0.25,
    });
    const top = addBox(g, 0.62, 1.05, 0.38, 0.18, 1.9, 0, orangeMat, { castShadow: false });
    top.rotation.z = -0.35;
    const bot = addBox(g, 0.62, 1.05, 0.38, -0.18, 1.15, 0, orangeMat, { castShadow: false });
    bot.rotation.z = -0.35;
  }
  return g;
}
