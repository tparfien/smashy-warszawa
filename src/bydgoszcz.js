import * as THREE from '../libs/three.module.js';
import {
  WORLD,
  BYDGOSZCZ_ROADS_NS,
  BYDGOSZCZ_ROADS_EW,
  BYDGOSZCZ_ROUNDABOUTS,
  BYDGOSZCZ_RIVER,
  COLORS,
} from './constants.js?v=13';
import { addBox, stdMat, createSignTexture, createPropMesh } from './models.js?v=13';
import {
  getKamienicaMaterial,
  getGlassTowerMaterial,
  getRotundaGlassMaterial,
  getShopArcadeMaterial,
  getPlazaTileMaterial,
  getAsphaltMaterial,
  getWaterMaterial,
} from './textures.js?v=13';

export class BydgoszczWorld {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.colliders = [];
    this.circleColliders = [];
    this.props = [];
    this.waterMeshes = [];
    this.workBeacons = [];
    this.zoneGates = [];
    this.fountainDrops = [];

    this.buildGroundAndRoads();
    this.buildBrdaAndWyspaMlynska();
    this.buildRoundabouts();
    this.buildSpichrzeAndWalker();
    this.buildOperaNova();
    this.buildBazylika();
    this.buildPocztaGlowna();
    this.buildHotelSavoy();
    this.buildNordicHaven();
    this.buildStaryRynekAndKatedra();
    this.buildParkAndPotop();
    this.buildKamienice();
    this.buildBiedronka();
    this.buildPerimeterAndBackdrop();
    this.buildZoneGates();
    this.buildStreetProps();
  }

  dispose() {
    this.scene.remove(this.root);
  }

  addAABB(cx, cz, w, d, kind = 'building') {
    this.colliders.push({
      minX: cx - w / 2,
      maxX: cx + w / 2,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
      kind,
    });
  }

  addCircleCollider(x, z, r, kind = 'roundabout') {
    this.circleColliders.push({ x, z, r, kind });
  }

  buildGroundAndRoads() {
    // North bank & South bank around horizontal Brda river
    const bankMat = getPlazaTileMaterial(COLORS.sidewalk, 28, 22);
    const northD = BYDGOSZCZ_RIVER.minZ - (-240);
    const north = new THREE.Mesh(new THREE.BoxGeometry(500, 1, northD), bankMat);
    north.position.set(0, -0.5, -240 + northD / 2);
    north.receiveShadow = true;
    this.root.add(north);

    const southD = 260 - BYDGOSZCZ_RIVER.maxZ;
    const south = new THREE.Mesh(new THREE.BoxGeometry(500, 1, southD), bankMat);
    south.position.set(0, -0.5, BYDGOSZCZ_RIVER.maxZ + southD / 2);
    south.receiveShadow = true;
    this.root.add(south);

    // Strictly separated Y layers (zero z-fighting anywhere!)
    const nsMat = getAsphaltMaterial(1, 14);
    const ewMat = getAsphaltMaterial(14, 1);
    const markMat = stdMat(COLORS.laneMark, { roughness: 0.7 });
    const railMat = stdMat(COLORS.tramTrack, { roughness: 0.4, metalness: 0.6 });

    for (const r of BYDGOSZCZ_ROADS_NS) {
      const len = r.maxZ - r.minZ;
      const cz = (r.minZ + r.maxZ) / 2;
      const road = new THREE.Mesh(new THREE.BoxGeometry(r.width, 0.08, len), nsMat);
      road.position.set(r.x, 0.04, cz); // top = 0.08
      road.receiveShadow = true;
      this.root.add(road);

      if (r.tram) {
        addBox(this.root, 7.2, 0.08, len, r.x, 0.14, cz, 0x52565b, { castShadow: false }); // top = 0.18
        for (const off of [-2.3, -1.0, 1.0, 2.3]) {
          addBox(this.root, 0.16, 0.06, len, r.x + off, 0.18, cz, railMat, { castShadow: false }); // top = 0.21
        }
      } else {
        for (let z = r.minZ + 6; z < r.maxZ - 6; z += 10) {
          // Skip dashed lines inside intersections & crosswalks!
          const inIntersection = BYDGOSZCZ_ROADS_EW.some((ew) => Math.abs(z - ew.z) < ew.width * 0.95);
          if (inIntersection) continue;
          addBox(this.root, 0.34, 0.04, 4.4, r.x, 0.15, z, markMat, { castShadow: false }); // top = 0.17
        }
      }
    }

    for (const r of BYDGOSZCZ_ROADS_EW) {
      const len = r.maxX - r.minX;
      const cx = (r.minX + r.maxX) / 2;
      const road = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, r.width), ewMat);
      road.position.set(cx, 0.08, r.z); // top = 0.12 (cleanly +0.04 above N-S road!)
      road.receiveShadow = true;
      this.root.add(road);

      if (r.tram) {
        addBox(this.root, len, 0.08, 7.2, cx, 0.144, r.z, 0x52565b, { castShadow: false }); // top = 0.184
        for (const off of [-2.3, -1.0, 1.0, 2.3]) {
          addBox(this.root, len, 0.06, 0.16, cx, 0.182, r.z + off, railMat, { castShadow: false }); // top = 0.212
        }
      } else {
        for (let x = r.minX + 6; x < r.maxX - 6; x += 10) {
          const inIntersection = BYDGOSZCZ_ROADS_NS.some((ns) => Math.abs(x - ns.x) < ns.width * 0.95);
          if (inIntersection) continue;
          addBox(this.root, 4.4, 0.04, 0.34, x, 0.15, r.z, markMat, { castShadow: false }); // top = 0.17
        }
      }
    }

    // Zebra crosswalks cleanly above road asphalt (top = 0.175)
    for (const ns of BYDGOSZCZ_ROADS_NS) {
      for (const ew of BYDGOSZCZ_ROADS_EW) {
        if (ns.x === 74 && ew.z === 14) continue;
        for (let sx = -ns.width / 2 + 2; sx <= ns.width / 2 - 2; sx += 2.6) {
          addBox(this.root, 1.15, 0.04, 2.6, ns.x + sx, 0.155, ew.z + ew.width * 0.72, markMat, { castShadow: false });
          addBox(this.root, 1.15, 0.04, 2.6, ns.x + sx, 0.155, ew.z - ew.width * 0.72, markMat, { castShadow: false });
        }
      }
    }
  }

  buildBrdaAndWyspaMlynska() {
    const r = BYDGOSZCZ_RIVER;
    const riverD = r.maxZ - r.minZ;
    const riverCZ = (r.minZ + r.maxZ) / 2;

    // Sparkling Brda river running East–West right through the heart of Bydgoszcz!
    const waterMat = getWaterMaterial(0x1f76a8, 12, 1.5, false);
    this.waterTex = waterMat.map;
    const water = new THREE.Mesh(new THREE.PlaneGeometry(520, riverD + 4), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, -1.25, riverCZ);
    water.receiveShadow = true;
    this.root.add(water);

    const foamMat = stdMat(0xdff4ff, { roughness: 0.6, transparent: true, opacity: 0.42 });
    addBox(this.root, 520, 0.04, 1.3, 0, -1.21, r.minZ + 0.8, foamMat, { castShadow: false });
    addBox(this.root, 520, 0.04, 1.3, 0, -1.21, r.maxZ - 0.8, foamMat, { castShadow: false });

    // Concrete embankments along both banks
    addBox(this.root, 500, 0.55, 5, 0, -0.2, r.minZ - 2.5, 0xd4cbb8, { castShadow: false });
    addBox(this.root, 500, 0.55, 5, 0, -0.2, r.maxZ + 2.5, 0xd4cbb8, { castShadow: false });

    // 3 drivable bridges across Brda (strictly separated above E-W road top 0.12)
    for (const br of r.bridges) {
      addBox(this.root, br.width + 2, 1.3, riverD + 4, br.x, -0.62, riverCZ, 0xb8a992);
      addBox(this.root, br.width - 1, 0.08, riverD + 4, br.x, 0.10, riverCZ, COLORS.asphalt, { castShadow: false }); // top = 0.14
      for (const side of [-1, 1]) {
        const rx = br.x + side * (br.width / 2 + 0.6);
        addBox(this.root, 1.1, 1.35, riverD + 4, rx, 0.68, riverCZ, 0xd8cab2);
        this.addAABB(rx, riverCZ, 1.5, riverD + 2, 'bridge_rail');
      }
    }

    // Iconic Wyspa Młyńska! Lush green island inside the Brda with Młyny Rothera & Biały Spichrz!
    const isl = r.island;
    const iw = isl.maxX - isl.minX;
    const id = isl.maxZ - isl.minZ;
    const icx = (isl.minX + isl.maxX) / 2;
    const icz = (isl.minZ + isl.maxZ) / 2;

    addBox(this.root, iw + 1.8, 0.85, id + 1.8, icx, -0.4, icz, 0xb8aa94, { castShadow: false });
    addBox(this.root, iw, 0.3, id, icx, 0.08, icz, COLORS.grass, { castShadow: false });
    // Also check enemy pullback — add subtle white shoreline foam hugging Wyspa Młyńska & crisp quay coping!
    const copingMat = stdMat(0xb8afa0, { roughness: 0.9 });
    addBox(this.root, 500, 0.42, 0.85, 0, 0.14, r.minZ - 0.35, copingMat, { castShadow: false });
    addBox(this.root, 500, 0.42, 0.85, 0, 0.14, r.maxZ + 0.35, copingMat, { castShadow: false });

    // Wooden promenade deck facing the Brda & gravel park path
    addBox(this.root, iw - 2, 0.34, 4.2, icx, 0.1, isl.maxZ - 2.6, 0x9e7144, { castShadow: false });
    addBox(this.root, 3.8, 0.34, id - 3, icx + 12, 0.1, icz, COLORS.parkPath, { castShadow: false });
    // Foam edge around Wyspa Młyńska canals
    const islFoam = stdMat(0xdff4ff, { roughness: 0.6, transparent: true, opacity: 0.42 });
    addBox(this.root, iw + 3.0, 0.04, 1.0, icx, -1.2, isl.minZ - 1.1, islFoam, { castShadow: false });
    addBox(this.root, iw + 3.0, 0.04, 1.0, icx, -1.2, isl.maxZ + 1.1, islFoam, { castShadow: false });
    addBox(this.root, 1.0, 0.04, id + 2.2, isl.minX - 1.1, -1.2, icz, islFoam, { castShadow: false });
    addBox(this.root, 1.0, 0.04, id + 2.2, isl.maxX + 1.1, -1.2, icz, islFoam, { castShadow: false });

    // Twin red-brick industrial Młyny Rothera with glazed white link atrium & stepped gables!
    const millTex = (() => {
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#a24632';
      ctx.fillRect(0, 0, 128, 128);
      for (let y = 0; y < 128; y += 16) {
        ctx.fillStyle = 'rgba(60,20,10,0.22)';
        ctx.fillRect(0, y, 128, 1);
      }
      for (let r = 0; r < 3; r++) {
        for (let col = 0; col < 4; col++) {
          ctx.fillStyle = '#e8dfd0';
          ctx.fillRect(col * 32 + 7, r * 40 + 10, 18, 26);
          ctx.fillStyle = r === 2 && col % 2 === 0 ? '#ffd88a' : '#263845';
          ctx.fillRect(col * 32 + 9, r * 40 + 12, 14, 22);
        }
      }
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 });
    })();

    // Main brick mill hall
    addBox(this.root, 12.5, 10.5, 10.5, icx - 5.5, 5.25, icz - 3, millTex);
    addBox(this.root, 13.2, 1.3, 11.2, icx - 5.5, 10.9, icz - 3, 0x3b4048);
    addBox(this.root, 11.0, 2.0, 7.6, icx - 5.5, 12.4, icz - 3, 0x454a52);
    // Secondary brick grain wing
    addBox(this.root, 8.0, 8.2, 9.0, icx + 6.5, 4.1, icz - 3.5, millTex);
    addBox(this.root, 8.6, 1.2, 9.6, icx + 6.5, 8.6, icz - 3.5, 0x3b4048);
    // Iconic sleek white-glass modern link atrium between the two mills
    addBox(this.root, 4.5, 6.2, 7.2, icx + 1.2, 3.1, icz - 3, 0x8cc6db, { roughness: 0.2, metalness: 0.4 });
    addBox(this.root, 5.2, 0.7, 8.0, icx + 1.2, 6.5, icz - 3, 0xf2f2f2);
    // White Spichrz (Biały Spichrz) on west terrace edge
    addBox(this.root, 5.5, 6.0, 8.5, icx - 13.5, 3.0, icz + 5.5, 0xf0e9dc);
    addBox(this.root, 6.0, 1.2, 9.0, icx - 13.5, 6.4, icz + 5.5, 0x9b3e2d);
    // Sign
    const mrTex = createSignTexture('MŁYNY ROTHERA', '#3a2218', '#ffe4b5', {
      width: 256, height: 48, font: '900 28px system-ui, sans-serif',
    });
    addBox(this.root, 10.5, 1.7, 0.35, icx - 5.5, 8.4, icz + 2.5, new THREE.MeshBasicMaterial({ map: mrTex }), { castShadow: false });
    // Tiny moored colorful kayaks / pleasure boats on the Brda beside Wyspa Młyńska!
    for (const [bx, bz, col] of [[icx + 4, isl.maxZ + 2.2, 0xe74c3c], [icx + 9, isl.maxZ + 2.4, 0xf1c40f], [icx - 8, isl.minZ - 2.1, 0x2ecc71]]) {
      addBox(this.root, 3.4, 0.45, 1.15, bx, -1.05, bz, col, { castShadow: false });
      addBox(this.root, 2.0, 0.4, 0.9, bx, -0.7, bz, 0xf4f4f4, { castShadow: false });
    }
    this.addAABB(icx - 1, icz - 2.5, 27, 13, 'building');
  }

  buildRoundabouts() {
    for (const rb of BYDGOSZCZ_ROUNDABOUTS) {
      const roadRing = new THREE.Mesh(
        new THREE.CylinderGeometry(rb.outerRadius, rb.outerRadius, 0.08, 32),
        stdMat(COLORS.asphalt, { roughness: 0.88 })
      );
      roadRing.position.set(rb.x, 0.10, rb.z); // top = 0.14
      roadRing.receiveShadow = true;
      this.root.add(roadRing);

      const curb = new THREE.Mesh(
        new THREE.CylinderGeometry(rb.innerRadius, rb.innerRadius + 0.3, 0.08, 24),
        stdMat(COLORS.curb)
      );
      curb.position.set(rb.x, 0.112, rb.z); // top = 0.152
      this.root.add(curb);

      const grass = new THREE.Mesh(
        new THREE.CylinderGeometry(rb.innerRadius - 0.8, rb.innerRadius - 0.8, 0.08, 24),
        stdMat(COLORS.grass)
      );
      grass.position.set(rb.x, 0.124, rb.z); // top = 0.164
      this.root.add(grass);

      if (rb.id === 'wolnosci') {
        // Plac Wolności monument obelisk (solid collider matches obelisk base only!)
        addBox(this.root, 3.6, 2.2, 3.6, rb.x, 1.1, rb.z, 0xcabca4);
        addBox(this.root, 1.4, 9.5, 1.4, rb.x, 6.2, rb.z, 0x3b4048);
        this.addCircleCollider(rb.x, rb.z, 2.4, 'roundabout');
      } else {
        // Rondo Jagiellonów flush tram crossing with strict Y separation (no z-fighting!)
        const railMat = stdMat(COLORS.tramTrack, { roughness: 0.4, metalness: 0.65 });
        const crossLen = rb.outerRadius * 2;
        addBox(this.root, 7.2, 0.08, crossLen, rb.x, 0.146, rb.z, 0x52565b, { castShadow: false }); // N-S top = 0.186
        addBox(this.root, crossLen, 0.08, 7.2, rb.x, 0.156, rb.z, 0x52565b, { castShadow: false }); // E-W top = 0.196
        for (const off of [-2.3, -1.0, 1.0, 2.3]) {
          addBox(this.root, 0.16, 0.04, crossLen, rb.x + off, 0.194, rb.z, railMat, { castShadow: false }); // N-S top = 0.214
          addBox(this.root, crossLen, 0.04, 0.16, rb.x, 0.200, rb.z + off, railMat, { castShadow: false }); // E-W top = 0.220
        }
        // No solid center collider: players can drive/jump straight across Rondo Jagiellonów!
      }
    }
  }

  buildSpichrzeAndWalker() {
    // ICONIC BYDGOSZCZ SPICHRZE (ul. Grodzka 7-11) — true pitched triangular gable roofs facing the Brda!
    const sx = 32;
    const sz = 43;
    const g = new THREE.Group();
    g.position.set(sx, 0, sz);

    // Wooden riverside promenade deck, brick quay wall & harbor bollards
    addBox(g, 42, 0.45, 5.2, 0, 0.14, 7.8, 0x9b6d41, { castShadow: false });
    addBox(g, 42, 0.52, 1.0, 0, 0.26, 10.3, 0xd4cbb8, { castShadow: false });
    for (let bx = -18; bx <= 18; bx += 6) {
      addBox(g, 0.34, 0.85, 0.34, bx, 0.65, 10.2, 0x262b30, { castShadow: false });
    }
    // Warm vintage promenade lamps
    for (const lx of [-15, 0, 15]) {
      addBox(g, 0.22, 3.6, 0.22, lx, 1.8, 9.6, 0x2b3036, { castShadow: false });
      addBox(g, 0.55, 0.55, 0.55, lx, 3.7, 9.6, stdMat(0xffe7a3, { emissive: 0xffc14d, emissiveIntensity: 0.9 }), { castShadow: false });
    }

    // Crisp terracotta roof tile procedural texture
    const tileTex = (() => {
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#a6412f';
      ctx.fillRect(0, 0, 128, 128);
      for (let y = 0; y < 128; y += 12) {
        ctx.fillStyle = (y / 12) % 2 === 0 ? 'rgba(65,18,10,0.22)' : 'rgba(255,190,150,0.08)';
        ctx.fillRect(0, y, 128, 6);
        for (let x = ((y / 12) % 2) * 8; x < 128; x += 16) {
          ctx.fillStyle = 'rgba(55,15,8,0.18)';
          ctx.fillRect(x, y, 2, 12);
        }
      }
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      return new THREE.MeshStandardMaterial({ map: t, roughness: 0.78 });
    })();

    // Detailed mur pruski timber-framed wall texture with brick infill base & shutters
    const makeTimberTex = (bgHex, brickBase = false) => {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 256;
      const ctx = c.getContext('2d');
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, 256, 256);

      if (brickBase) {
        ctx.fillStyle = '#9c4c3a';
        ctx.fillRect(0, 188, 256, 68);
        for (let y = 188; y < 256; y += 8) {
          ctx.fillStyle = 'rgba(50,15,10,0.24)';
          ctx.fillRect(0, y, 256, 1);
        }
      }

      // Dark oak vertical & horizontal beams
      ctx.strokeStyle = '#331f12';
      ctx.lineWidth = 8;
      for (let x = 0; x <= 256; x += 64) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke();
      }
      for (let y = 0; y <= 256; y += 64) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke();
      }
      // Classic diagonal bracing in corner & mid bays
      ctx.lineWidth = 5;
      for (const [bx, by] of [[0, 0], [192, 0], [0, 128], [192, 128]]) {
        ctx.beginPath(); ctx.moveTo(bx, by + 64); ctx.lineTo(bx + 64, by); ctx.stroke();
      }
      for (const [bx, by] of [[64, 64], [128, 64]]) {
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + 64, by + 64); ctx.stroke();
      }

      // Neat vertical columns of dark wooden granary shutters
      for (const wy of [16, 80, 144]) {
        for (const wx of [18, 82, 146, 210]) {
          ctx.fillStyle = '#231911';
          ctx.fillRect(wx, wy, 28, 34);
          ctx.fillStyle = '#4e331f';
          ctx.fillRect(wx + 2, wy + 2, 11, 30);
          ctx.fillRect(wx + 15, wy + 2, 11, 30);
        }
      }

      // Ground-floor heavy oak arched warehouse double doors
      ctx.fillStyle = '#4a2e1a';
      ctx.fillRect(96, 200, 64, 56);
      ctx.strokeStyle = '#23160d';
      ctx.lineWidth = 4;
      ctx.strokeRect(96, 200, 64, 56);
      ctx.beginPath(); ctx.moveTo(128, 200); ctx.lineTo(128, 256); ctx.stroke();

      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 });
    };

    // Helper: create a TRUE steep triangular gable prism (ridge along Z, gables facing Brda +Z & Grodzka -Z!)
    const addGable = (ox, w, wallH, roofH, d, wallMat, hasHoist) => {
      // Main timber-framed body
      addBox(g, w, wallH, d, ox, wallH / 2, 0, wallMat);
      // Granite foundation plinth
      addBox(g, w + 0.3, 1.0, d + 0.3, ox, 0.5, 0, 0x8a7e6e, { castShadow: false });

      // Triangular timber-framed gable wall extruded along Z
      const gableShape = new THREE.Shape();
      gableShape.moveTo(-w / 2, 0);
      gableShape.lineTo(w / 2, 0);
      gableShape.lineTo(0, roofH);
      gableShape.closePath();

      const gableGeo = new THREE.ExtrudeGeometry(gableShape, {
        depth: d,
        bevelEnabled: false,
      });
      gableGeo.translate(0, 0, -d / 2);
      const gableMesh = new THREE.Mesh(gableGeo, wallMat);
      gableMesh.position.set(ox, wallH, 0);
      gableMesh.castShadow = true;
      gableMesh.receiveShadow = true;
      g.add(gableMesh);

      // Steep pitched red terracotta roof slabs left & right (exact overhang!)
      const halfW = w / 2 + 0.45;
      const slopeLen = Math.hypot(halfW, roofH) + 0.25;
      const angle = Math.atan2(roofH, halfW);
      for (const side of [-1, 1]) {
        const slope = new THREE.Mesh(
          new THREE.BoxGeometry(slopeLen, 0.42, d + 1.15),
          tileTex
        );
        slope.position.set(
          ox + side * (halfW / 2),
          wallH + roofH / 2 + 0.08,
          0
        );
        slope.rotation.z = -side * angle;
        slope.castShadow = true;
        slope.receiveShadow = true;
        g.add(slope);

        // Exposed dark-walnut bargeboards edging front & back gable slopes
        for (const zf of [-(d / 2 + 0.56), d / 2 + 0.56]) {
          const barge = new THREE.Mesh(
            new THREE.BoxGeometry(slopeLen + 0.15, 0.55, 0.22),
            stdMat(0x2d1b10)
          );
          barge.position.set(ox + side * (halfW / 2), wallH + roofH / 2 + 0.08, zf);
          barge.rotation.z = -side * angle;
          g.add(barge);
        }
      }
      // Roof ridge cap
      addBox(g, 0.5, 0.45, d + 1.25, ox, wallH + roofH + 0.25, 0, 0x6b261b, { castShadow: false });
      // Tiny dark attic hatch facing the Brda
      addBox(g, 1.35, 1.7, 0.28, ox, wallH + roofH * 0.42, d / 2 + 0.1, 0x261a11, { castShadow: false });
      // Iconic wooden sack-hoist beam projecting out of gable peak!
      if (hasHoist) {
        addBox(g, 0.36, 0.36, 2.3, ox, wallH + roofH * 0.72, d / 2 + 1.0, 0x2d1b10, { castShadow: false });
        addBox(g, 0.14, 1.6, 0.14, ox, wallH + roofH * 0.72 - 0.85, d / 2 + 2.0, 0x222222, { castShadow: false });
      }
    };

    // Iconic pure 3-granary Bydgoszcz logo silhouette (Grodzka 7, 9, 11)!
    const granaries = [
      { ox: -10.6, w: 9.8, wallH: 9.0, roofH: 7.0, d: 13.0, bg: '#f2e8d5', brick: true, hoist: true },
      { ox: 0.0, w: 10.8, wallH: 7.4, roofH: 7.2, d: 13.6, bg: '#ead9bc', brick: false, hoist: true },
      { ox: 10.6, w: 9.8, wallH: 9.6, roofH: 7.4, d: 13.0, bg: '#f0e2c9', brick: true, hoist: true },
    ];
    for (const sp of granaries) {
      addGable(sp.ox, sp.w, sp.wallH, sp.roofH, sp.d, makeTimberTex(sp.bg, sp.brick), sp.hoist);
    }

    // Small tasteful brick chimney on center granary
    addBox(g, 1.1, 2.8, 1.1, -3.2, 13.8, -2.5, 0x8f4132, { castShadow: false });

    // Clean plaque mounted on the riverside quay apron (leaves the iconic 3 gables unobstructed!)
    const spTex = createSignTexture('SPICHRZE NAD BRDĄ', '#3b2618', '#ffd88a', {
      width: 320, height: 50, border: '#d4b483', borderWidth: 4, font: '900 28px system-ui, sans-serif',
    });
    addBox(g, 10.5, 1.5, 0.3, 0, 1.35, 9.85, new THREE.MeshBasicMaterial({ map: spTex }), { castShadow: false });

    this.root.add(g);
    this.addAABB(sx, sz, 32, 14, 'building');

    // "Przechodzący przez rzekę" iconic balancing sculpture over the Brda!
    addBox(this.root, 0.35, 11.5, 0.35, 21, 5.75, 54, 0x22262b, { castShadow: false });
    addBox(this.root, 0.35, 11.5, 0.35, 21, 5.75, 96, 0x22262b, { castShadow: false });
    addBox(this.root, 0.22, 0.22, 42, 21, 10.6, 75, 0x1e2226, { castShadow: false });
    const fig = new THREE.Group();
    fig.position.set(21, 11.9, 75);
    fig.rotation.z = 0.14;
    addBox(fig, 0.72, 2.3, 0.72, 0, 0.4, 0, 0x1f2124, { castShadow: false });
    addBox(fig, 0.62, 0.62, 0.62, 0, 1.9, 0, 0x1f2124, { castShadow: false });
    addBox(fig, 5.6, 0.16, 0.16, 0, 0.9, 0, 0x111214, { castShadow: false });
    addBox(fig, 0.38, 0.22, 0.7, 0.1, -0.95, 0.2, 0xf2c94c, { castShadow: false });
    this.root.add(fig);
  }

  buildOperaNova() {
    // ICONIC OPERA NOVA — 3 gleaming interlocking white-glass rotundas with cantilevered ribbons & river amphitheater!
    const ox = -96;
    const oz = 38;
    const g = new THREE.Group();
    g.position.set(ox, 0, oz);

    // Wide pale-granite lakeside amphitheater podium sloping toward the Brda
    addBox(g, 32, 0.8, 28, 1, 0.4, 3, 0xe6e2d8, { castShadow: false });
    addBox(g, 24, 0.6, 6, 1, 0.3, 17, 0xd8d3c7, { castShadow: false });

    const drums = [
      [-9.5, 3.8, 8.6, 9.8],
      [1.8, -4.5, 10.8, 12.6],
      [11.2, 4.8, 8.2, 9.0],
    ];
    for (const [dx, dz, r, h] of drums) {
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r, h, 28),
        getRotundaGlassMaterial()
      );
      body.position.set(dx, h / 2 + 0.6, dz);
      body.castShadow = true;
      g.add(body);

      // Iconic gleaming white cantilevered horizontal balcony ribbons wrapping each drum!
      for (const frac of [0.34, 0.68]) {
        const ring = new THREE.Mesh(
          new THREE.CylinderGeometry(r + 0.72, r + 0.72, 0.78, 28),
          stdMat(0xf4f7f9, { roughness: 0.4 })
        );
        ring.position.set(dx, h * frac + 0.6, dz);
        g.add(ring);
      }

      // Roof crown ring + glass skylight lantern
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(r + 0.85, r + 0.85, 1.4, 28),
        stdMat(0xf7f9fa, { roughness: 0.4 })
      );
      cap.position.set(dx, h + 1.0, dz);
      cap.castShadow = true;
      g.add(cap);

      const skylight = new THREE.Mesh(
        new THREE.CylinderGeometry(r * 0.56, r * 0.64, 0.9, 16),
        stdMat(0x88d4ec, { emissive: 0x3b8ea5, emissiveIntensity: 0.3, roughness: 0.15 })
      );
      skylight.position.set(dx, h + 1.9, dz);
      g.add(skylight);
    }

    // Warm golden foyer entrance glow facing the Brda
    addBox(g, 11, 3.8, 0.6, 1.5, 2.5, 11.8, stdMat(0xffe09c, { emissive: 0xffb74d, emissiveIntensity: 0.55 }), { castShadow: false });

    const opTex = createSignTexture('OPERA NOVA', '#1c3040', '#ffffff', {
      width: 256, height: 50, font: '900 32px system-ui, sans-serif',
    });
    addBox(g, 12, 2.1, 0.4, 1.8, 14.5, 5.8, new THREE.MeshBasicMaterial({ map: opTex }), { castShadow: false });

    this.root.add(g);
    this.addCircleCollider(ox, oz, 16.0, 'rotunda');
  }

  buildBazylika() {
    // ICONIC BAZYLIKA ŚW. WINCENTEGO À PAULO — neoclassical white temple + huge green copper Pantheon dome!
    const bx = 110;
    const bz = -36;
    const g = new THREE.Group();
    g.position.set(bx, 0, bz);

    // Wide stepped limestone base
    addBox(g, 34, 2.2, 34, 0, 1.1, 0, 0xd8d0c2);
    // Cylindrical white rotunda drum
    const drum = new THREE.Mesh(
      new THREE.CylinderGeometry(14.5, 15, 11.5, 24),
      stdMat(0xebe6dc, { roughness: 0.72 })
    );
    drum.position.y = 7.8;
    drum.castShadow = true;
    g.add(drum);

    // Massive iconic green patina copper dome!
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(14.8, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.52),
      stdMat(0x3f8b75, { roughness: 0.45, metalness: 0.25 })
    );
    dome.position.y = 13.2;
    dome.scale.set(1, 0.78, 1);
    dome.castShadow = true;
    g.add(dome);

    // Golden lantern & cross on top
    addBox(g, 2.8, 3.2, 2.8, 0, 26.2, 0, 0xebe6dc, { castShadow: false });
    addBox(g, 0.5, 3.2, 0.5, 0, 29.2, 0, 0xffd026, { castShadow: false });

    // Grand neoclassical columned portico facing west toward al. Ossolińskich / Centrum!
    addBox(g, 8.5, 10.5, 16, -15.5, 6.2, 0, 0xf2ede3);
    addBox(g, 9.2, 2.2, 17, -15.5, 12.2, 0, 0xdcd3c4);
    for (let pz = -6; pz <= 6; pz += 3) {
      addBox(g, 1.2, 9.8, 1.2, -19.2, 5.8, pz, 0xf7f4ec);
    }

    const bzTex = createSignTexture('BAZYLIKA', '#224a3f', '#f8f2e4', {
      width: 256,
      height: 48,
      font: '900 32px system-ui, sans-serif',
    });
    addBox(g, 0.4, 2.0, 12, -20.2, 12.3, 0, new THREE.MeshBasicMaterial({ map: bzTex }), { castShadow: false });

    this.root.add(g);
    this.addAABB(bx - 2, bz, 36, 31, 'pkin');
  }

  buildPocztaGlowna() {
    // ICONIC POCZTA GŁÓWNA (ul. Jagiellońska overlooking the Brda!) — neo-Gothic red brick & green clock turret!
    const px = 110;
    const pz = 42;
    const g = new THREE.Group();
    g.position.set(px, 0, pz);

    const brickTex = (() => {
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#92352c';
      ctx.fillRect(0, 0, 128, 128);
      for (let y = 0; y < 128; y += 16) {
        ctx.fillStyle = 'rgba(50,15,10,0.25)';
        ctx.fillRect(0, y, 128, 1);
      }
      // Stone horizontal Gothic belt bands
      ctx.fillStyle = '#e5dccb';
      ctx.fillRect(0, 42, 128, 5);
      ctx.fillRect(0, 88, 128, 5);
      // Tall pointed neo-Gothic windows
      for (let col = 0; col < 4; col++) {
        const wx = col * 32 + 7;
        for (const wy of [10, 52]) {
          ctx.fillStyle = '#ece3d2';
          ctx.fillRect(wx - 2, wy - 2, 18, 28);
          ctx.fillStyle = col === 1 && wy === 52 ? '#ffe49c' : '#263845';
          ctx.fillRect(wx, wy, 14, 24);
        }
      }
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshStandardMaterial({ map: t, roughness: 0.82 });
    })();

    // Main red-brick wing & flanking courtyard gable
    addBox(g, 32, 10.6, 15, 0, 5.3, 0, brickTex);
    addBox(g, 33, 1.8, 16, 0, 11.4, 0, 0x3b4149);
    addBox(g, 30, 2.2, 11, 0, 13.0, 0, 0x31363d);
    // Decorative stepped stone gable peak facing north (Jagiellońska)
    addBox(g, 9.5, 4.2, 1.4, 0, 12.6, -7.8, 0xe8dfd0);
    addBox(g, 5.5, 2.6, 1.4, 0, 15.2, -7.8, 0x92352c);
    // Iconic neo-Gothic green-copper corner clock turret!
    addBox(g, 5.6, 14.5, 5.6, -14.5, 7.25, -4.5, brickTex);
    addBox(g, 6.2, 1.0, 6.2, -14.5, 14.8, -4.5, 0xe8dfd0, { castShadow: false });
    addBox(g, 4.2, 3.6, 4.2, -14.5, 17.0, -4.5, 0x3f8b75);
    addBox(g, 2.2, 3.6, 2.2, -14.5, 20.2, -4.5, 0x347562);
    // Polish Post yellow-blue sign!
    const pgTex = createSignTexture('POCZTA GŁÓWNA', '#0f4c9c', '#ffd026', {
      width: 320, height: 56, border: '#ffd026', borderWidth: 6, font: '900 30px system-ui, sans-serif',
    });
    const pgMat = new THREE.MeshBasicMaterial({ map: pgTex });
    addBox(g, 14, 2.2, 0.4, 0, 7.8, -7.8, pgMat, { castShadow: false });
    addBox(g, 14, 2.2, 0.4, 0, 7.8, 7.8, pgMat, { castShadow: false });

    this.root.add(g);
    this.addAABB(px, pz, 34, 16, 'building');
  }

  buildHotelSavoy() {
    // ICONIC HOTEL SAVOY (ul. Jagiellońska / Gdańska corner!) — warm sandstone Art Nouveau + dark copper cupola!
    const hx = 36;
    const hz = -36;
    const g = new THREE.Group();
    g.position.set(hx, 0, hz);

    const savoyMat = getKamienicaMaterial(0xcfc5b2, { seed: 1912, repeatX: 2, repeatY: 2, rows: 3 });
    addBox(g, 30, 14.2, 28, 0, 7.1, 0, savoyMat);
    // Grand dark-stone ground floor arcade & warm restaurant windows
    addBox(g, 30.8, 4.6, 28.8, 0, 2.3, 0, getShopArcadeMaterial(0x3a3734, 2), { castShadow: false });
    // Champagne cornice & steep mansard slate roof
    addBox(g, 31.6, 1.2, 29.6, 0, 14.5, 0, 0xe8dfd0, { castShadow: false });
    addBox(g, 30.6, 2.2, 28.6, 0, 16.0, 0, 0x3b444d);
    addBox(g, 27.6, 1.8, 25.6, 0, 17.6, 0, 0x313a42);

    // Signature curved corner cupola turret facing Jagiellońska / Gdańska!
    const turret = new THREE.Mesh(
      new THREE.CylinderGeometry(4.4, 4.6, 15.2, 16),
      stdMat(0xdcd3c0, { roughness: 0.7 })
    );
    turret.position.set(-13.8, 7.6, 12.8);
    turret.castShadow = true;
    g.add(turret);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(4.8, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
      stdMat(0x3b6e64, { roughness: 0.4, metalness: 0.35 })
    );
    dome.position.set(-13.8, 15.2, 12.8);
    g.add(dome);
    addBox(g, 0.45, 3.6, 0.45, -13.8, 21.6, 12.8, 0xffd026, { castShadow: false });

    // Ornate glowing rooftop neon-gold HOTEL SAVOY sign
    const svTex = createSignTexture('HOTEL SAVOY', '#1d2228', '#ffd86b', {
      width: 320, height: 60, border: '#ffd86b', borderWidth: 6, font: '900 34px system-ui, sans-serif',
    });
    const svMat = new THREE.MeshBasicMaterial({ map: svTex });
    addBox(g, 15, 2.8, 0.45, 0, 18.8, 14.3, svMat, { castShadow: false });
    addBox(g, 0.45, 2.8, 15, -15.3, 18.8, 0, svMat, { castShadow: false });

    this.root.add(g);
    this.addAABB(hx, hz, 31, 29, 'building');
  }

  buildNordicHaven() {
    // ICONIC NORDIC HAVEN — Bydgoszcz's flagship modern luxury stepped glass tower overlooking the Brda & Opera Nova!
    const nx = -112;
    const nz = 148;
    const g = new THREE.Group();
    g.position.set(nx, 0, nz);

    const glassMat = getGlassTowerMaterial(0x5d89a3, 2, 3);
    // Wide modern podium
    addBox(g, 28, 4.6, 26, 0, 2.3, 0, getShopArcadeMaterial(0x2d3b46, 2));
    // Lower main glass slab
    addBox(g, 24, 11.5, 20, 0, 10.3, -1, glassMat);
    // Upper stepped luxury tower section (distinctive Nordic Haven asymmetric silhouette!)
    addBox(g, 15, 9.5, 16, 4.5, 20.8, -2, glassMat);

    // Signature crisp white cantilevered balcony ribbons wrapping every floor!
    for (let y = 7.2; y <= 15.2; y += 3.0) {
      addBox(g, 25.4, 0.55, 21.4, 0, y, -1, 0xf2f5f7, { castShadow: false });
    }
    for (let y = 18.2; y <= 24.4; y += 3.0) {
      addBox(g, 16.4, 0.55, 17.4, 4.5, y, -2, 0xf2f5f7, { castShadow: false });
    }
    // Glowing amber top penthouse accent strip
    addBox(g, 15.6, 1.0, 16.6, 4.5, 25.8, -2, stdMat(0xffe19c, { emissive: 0xffb74d, emissiveIntensity: 0.45 }), { castShadow: false });

    const nhTex = createSignTexture('NORDIC HAVEN', '#102a3c', '#ffffff', {
      width: 320, height: 56, border: '#8fe8ff', borderWidth: 6, font: '900 32px system-ui, sans-serif',
    });
    const nhMat = new THREE.MeshBasicMaterial({ map: nhTex });
    addBox(g, 13.5, 2.4, 0.45, 4.5, 26.8, -10.3, nhMat, { castShadow: false });
    addBox(g, 13.5, 2.4, 0.45, 4.5, 26.8, 6.3, nhMat, { castShadow: false });

    this.root.add(g);
    this.addAABB(nx, nz, 28, 26, 'skyscraper');
  }

  buildStaryRynekAndKatedra() {
    // Open cobblestone Stary Rynek square cleanly below N-S/E-W road layers (top = 0.04)
    const rynek = new THREE.Mesh(
      new THREE.BoxGeometry(62, 0.08, 44),
      getPlazaTileMaterial(0xd5ccba, 12, 8)
    );
    rynek.position.set(0, 0.0, 126);
    rynek.receiveShadow = true;
    this.root.add(rynek);
    // Decorative compass border stripes
    addBox(this.root, 56, 0.03, 1.1, 0, 0.04, 145, 0xbab09f, { castShadow: false });
    addBox(this.root, 1.1, 0.03, 38, 27, 0.04, 126, 0xbab09f, { castShadow: false });

    // Katedra Bydgoska (Gothic red brick church just south of the Brda!)
    const kx = -32;
    const kz = 104;
    const kMat = stdMat(0x9e3f30, { roughness: 0.85 });
    addBox(this.root, 20, 10.5, 13, kx, 5.25, kz, kMat);
    // Gothic brick buttresses along nave
    for (let ox = -8; ox <= 8; ox += 4) {
      addBox(this.root, 1.1, 9.2, 14.4, kx + ox, 4.6, kz, 0x873225, { castShadow: false });
    }
    // Stained glass rose window accent on east gable facing Mostowa
    const rose = new THREE.Mesh(
      new THREE.CircleGeometry(2.3, 16),
      stdMat(0xffe08a, { emissive: 0xffa726, emissiveIntensity: 0.35 })
    );
    rose.position.set(kx + 10.15, 6.8, kz);
    rose.rotation.y = Math.PI / 2;
    this.root.add(rose);
    // Steep slate roof & clock bell tower with green copper spire
    addBox(this.root, 20.6, 2.6, 13.6, kx, 11.7, kz, 0x454a52);
    addBox(this.root, 19.2, 1.8, 8.6, kx, 13.8, kz, 0x383e45);
    addBox(this.root, 6.2, 16.5, 6.2, kx - 10, 8.25, kz, kMat);
    addBox(this.root, 4.4, 4.8, 4.4, kx - 10, 18.8, kz, 0x3b8a72);
    addBox(this.root, 2.2, 3.6, 2.2, kx - 10, 22.8, kz, 0x317560);
    this.addAABB(kx - 1, kz, 24, 14, 'building');

    // Ratusz (Baroque former Jesuit College on west edge of Stary Rynek)
    addBox(this.root, 19, 10.2, 14.5, -34, 5.1, 148, getKamienicaMaterial(0xead8be, { seed: 55, repeatX: 2, repeatY: 1, rows: 2 }));
    addBox(this.root, 19.6, 3.8, 15.0, -34, 1.9, 148, getShopArcadeMaterial(0x524b41, 2), { castShadow: false });
    addBox(this.root, 19.6, 1.8, 15.2, -34, 11.0, 148, 0x8d4132);
    // Double-tiered Baroque clock spire tower
    addBox(this.root, 5.0, 14.8, 5.0, -34, 12.2, 148, 0xead8be);
    addBox(this.root, 3.6, 2.6, 3.6, -34, 20.4, 148, 0x3b7a68);
    addBox(this.root, 1.8, 2.8, 1.8, -34, 23.0, 148, 0x316657);
    this.addAABB(-34, 148, 20, 15.5, 'building');

    // Pomnik Walki i Męczeństwa on Stary Rynek with stepped granite base & red flowerbed
    addBox(this.root, 6.2, 0.7, 6.2, 22, 0.35, 142, 0xb8afa0);
    addBox(this.root, 4.4, 0.9, 4.4, 22, 1.1, 142, 0x9c9488);
    addBox(this.root, 3.0, 6.4, 1.8, 22, 4.6, 142, 0x2a2926);
    addBox(this.root, 1.8, 5.0, 2.2, 23.0, 4.2, 142, 0x353330);
    addBox(this.root, 5.4, 0.35, 1.2, 22, 0.9, 145, 0xd42b2b, { castShadow: false });
    this.addCircleCollider(22, 142, 3.3, 'fountain');
  }

  buildParkAndPotop() {
    // Park Kazimierza Wielkiego & iconic Fontanna Potop!
    const cx = -34;
    const cz = -30;
    const lawn = new THREE.Mesh(
      new THREE.BoxGeometry(42, 0.25, 42),
      stdMat(COLORS.grass, { roughness: 0.95 })
    );
    lawn.position.set(cx, 0.1, cz);
    lawn.receiveShadow = true;
    this.root.add(lawn);

    addBox(this.root, 42, 0.28, 6.0, cx, 0.12, cz, COLORS.parkPath, { castShadow: false });
    addBox(this.root, 6.0, 0.28, 42, cx, 0.12, cz, COLORS.parkPath, { castShadow: false });

    const rim = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 6.0, 0.9, 18), stdMat(0xd5cec2));
    rim.position.set(cx, 0.45, cz);
    this.root.add(rim);
    const pool = new THREE.Mesh(new THREE.CylinderGeometry(4.8, 4.8, 0.96, 18), stdMat(COLORS.waterLight, { roughness: 0.2 }));
    pool.position.set(cx, 0.48, cz);
    this.root.add(pool);
    // Dramatic dark bronze Potop sculpture centerpiece
    addBox(this.root, 2.4, 3.2, 2.4, cx, 2.1, cz, 0x3b352c);

    for (let i = 0; i < 6; i++) {
      const drop = new THREE.Mesh(
        new THREE.BoxGeometry(0.6, 0.6, 0.6),
        stdMat(0xe6f7ff, { transparent: true, opacity: 0.85 })
      );
      drop.position.set(cx, 1.5, cz);
      this.root.add(drop);
      this.fountainDrops.push({ mesh: drop, phase: i * 1.05, cx, cz });
    }
    this.addCircleCollider(cx, cz, 5.8, 'fountain');
  }

  buildKamienice() {
    const wallPalette = [0xebd8bc, 0xd8a88e, 0xf0deb2, 0xcfd6cf, 0xdba99b, 0xe2cfb4];
    const roofPalette = [0x8c4a3e, 0x5c666d, 0x7d4c3e, 0x4f5a61];
    const shops = [
      { text: 'CUKIERNIA SOWA', bg: '#4a2511', fg: '#f8d289' },
      { text: 'ŻABKA', bg: '#007a33', fg: '#ffffff', border: '#9be000', awning: 0x008a3a },
      { text: 'KAWIARNIA', bg: '#3e2723', fg: '#f8d7a0' },
      { text: 'BAR MLECZNY', bg: '#2874a6', fg: '#f9e79f' },
      { text: 'PIEROGARNIA', bg: '#a93226', fg: '#fce7b2' },
      { text: 'ANTYKWARIAT', bg: '#6e2c00', fg: '#fbeee6' },
      { text: 'APTEKA', bg: '#1e8449', fg: '#ffffff' },
    ];

    const blocks = [
      // (36, -36) reserved for iconic Hotel Savoy!
      { x: 36, z: -86, w: 32, d: 28, h: 11.0, shopIdx: 1 },
      { x: -34, z: -86, w: 32, d: 28, h: 10.5, shopIdx: 2 },
      { x: -112, z: -36, w: 32, d: 34, h: 12.0, shopIdx: 1 },
      { x: -112, z: -86, w: 32, d: 28, h: 10.8, shopIdx: 3 },
      { x: 110, z: -86, w: 32, d: 28, h: 11.2, shopIdx: 6 },
      // Iconic charming ul. Długa kamienice row!
      { x: 36, z: 148, w: 32, d: 26, h: 10.8, shopIdx: 0 },
      { x: 36, z: 104, w: 28, d: 14, h: 9.8, shopIdx: 4 },
      { x: -112, z: 104, w: 28, d: 14, h: 9.6, shopIdx: 5 },
      // (-112, 148) reserved for iconic Nordic Haven!
      { x: -112, z: -152, w: 32, d: 26, h: 11.0, shopIdx: 2 },
      { x: 36, z: -152, w: 32, d: 26, h: 11.5, shopIdx: 1 },
      { x: 110, z: -152, w: 32, d: 26, h: 10.8, shopIdx: 6 },
    ];

    blocks.forEach((b, idx) => {
      const g = new THREE.Group();
      g.position.set(b.x, 0, b.z);
      const kamMat = getKamienicaMaterial(wallPalette[idx % wallPalette.length], {
        seed: idx * 71 + 31,
        repeatX: 2,
        repeatY: 1,
        rows: 2,
      });
      addBox(g, b.w, b.h, b.d, 0, b.h / 2, 0, kamMat);
      addBox(g, b.w + 1.0, 1.0, b.d + 1.0, 0, b.h + 0.4, 0, 0xe8dfd0, { castShadow: false });
      addBox(g, b.w + 0.7, 1.4, b.d + 0.7, 0, b.h + 1.4, 0, roofPalette[idx % roofPalette.length]);
      addBox(g, b.w * 0.8, 2.2, b.d * 0.8, 0, b.h + 2.8, 0, roofPalette[idx % roofPalette.length]);
      addBox(g, b.w + 0.3, 4.6, b.d + 0.3, 0, 2.3, 0, getShopArcadeMaterial(0x3b3d42, 2), { castShadow: false });
      // Dormers, brick chimneys & wrought-iron balconies with red pelargonie!
      for (const ox of [-b.w * 0.25, b.w * 0.25]) {
        addBox(g, 2.2, 1.5, 2.0, ox, b.h + 2.5, b.d * 0.32, 0xece3d4, { castShadow: false });
        addBox(g, 4.4, 0.28, 1.3, ox, 7.2, b.d / 2 + 0.6, 0xd8d0c2, { castShadow: false });
        addBox(g, 4.4, 0.8, 0.16, ox, 7.65, b.d / 2 + 1.2, 0x363a40, { castShadow: false });
        addBox(g, 2.0, 0.32, 0.36, ox, 8.0, b.d / 2 + 1.18, 0xd4403f, { castShadow: false });
      }
      addBox(g, 1.4, 2.8, 1.4, -b.w * 0.18, b.h + 4.4, -b.d * 0.12, 0x9b4f3f, { castShadow: false });

      const shop = shops[b.shopIdx % shops.length];
      const tex = createSignTexture(shop.text, shop.bg, shop.fg, {
        width: 256,
        height: 56,
        border: shop.border,
        borderWidth: shop.border ? 6 : 0,
        font: '900 28px system-ui, sans-serif',
      });
      const signMat = new THREE.MeshBasicMaterial({ map: tex });
      addBox(g, 11.5, 2.0, 0.35, 0, 5.0, b.d / 2 + 0.25, signMat, { castShadow: false });
      addBox(g, 11.8, 0.35, 1.8, 0, 3.7, b.d / 2 + 0.95, shop.awning || shop.bg, { castShadow: false });
      this.root.add(g);
      this.addAABB(b.x, b.z, b.w + 0.6, b.d + 0.6, 'building');
    });
  }

  buildBiedronka() {
    const bx = 110;
    const bz = 148;
    const g = new THREE.Group();
    g.position.set(bx, 0, bz);

    addBox(g, 36, 0.08, 34, 0, 0.03, 0, getAsphaltMaterial(2, 2), { castShadow: false });
    addBox(g, 28, 7.2, 20, 0, 3.6, -4, 0xffd400);
    addBox(g, 29, 1.8, 21, 0, 7.5, -4, 0xe01b24);
    const bTex = createSignTexture('Biedronka', '#ffd400', '#e01b24', {
      width: 320,
      height: 72,
      border: '#e01b24',
      borderWidth: 8,
      font: '900 42px system-ui, sans-serif',
    });
    const bMat = new THREE.MeshBasicMaterial({ map: bTex });
    addBox(g, 18, 3.8, 0.45, 0, 5.8, 6.2, bMat, { castShadow: false });
    addBox(g, 18, 3.8, 0.45, 0, 5.8, -14.2, bMat, { castShadow: false });
    this.root.add(g);
    this.addAABB(bx, bz - 4, 29, 21, 'biedronka');
  }

  buildRoadworksGate(cx, cz, width, rotY = 0, label = 'ROBOTY DROGOWE') {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    g.rotation.y = rotY;
    const segW = 4.0;
    const count = Math.max(2, Math.round(width / segW));
    const startX = -((count - 1) * segW) / 2;
    for (let i = 0; i < count; i++) {
      const x = startX + i * segW;
      addBox(g, 0.25, 1.15, 0.65, x - 1.4, 0.58, 0, 0x2c3238);
      addBox(g, 0.25, 1.15, 0.65, x + 1.4, 0.58, 0, 0x2c3238);
      addBox(g, 3.8, 0.42, 0.26, x, 1.25, 0, i % 2 === 0 ? 0xf5f5f5 : 0xd42b2b);
      addBox(g, 3.8, 0.42, 0.26, x, 0.72, 0, i % 2 === 0 ? 0xd42b2b : 0xf5f5f5);
      if (i % 2 === 0) {
        const lampMat = new THREE.MeshBasicMaterial({ color: 0xffa500 });
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), lampMat);
        lamp.position.set(x, 1.72, 0);
        g.add(lamp);
        this.workBeacons.push({ mat: lampMat, phase: i * 1.1 + cx * 0.05 });
      }
    }
    const signTex = createSignTexture(label, '#ffd026', '#141a24', {
      width: 320,
      height: 64,
      border: '#d42b2b',
      borderWidth: 8,
      font: '900 28px system-ui, sans-serif',
    });
    addBox(g, 6.0, 1.3, 0.22, 0, 2.75, -0.8, new THREE.MeshBasicMaterial({ map: signTex }), { castShadow: false });
    this.root.add(g);
    return g;
  }

  buildPerimeterAndBackdrop() {
    this.addAABB(0, -162, 420, 3, 'perimeter');
    this.addAABB(0, 210, 420, 3, 'perimeter');
    this.addAABB(-200, 24, 3, 380, 'perimeter');
    this.addAABB(172, 24, 3, 380, 'perimeter');

    for (const r of BYDGOSZCZ_ROADS_NS) {
      this.buildRoadworksGate(r.x, -160, r.width + 2, 0, 'ROBOTY DROGOWE');
      this.buildRoadworksGate(r.x, 208, r.width + 2, Math.PI, 'OBJAZD');
    }
    for (const r of BYDGOSZCZ_ROADS_EW) {
      this.buildRoadworksGate(-198, r.z, r.width + 2, Math.PI / 2, 'ROBOTY DROGOWE');
      this.buildRoadworksGate(170, r.z, r.width + 2, -Math.PI / 2, 'OBJAZD');
    }
  }

  buildZoneGates() {
    const defs = [
      // Zone 2: Bazylika & Biedronka (east of Bernardyńska X=88)
      { zone: 2, cx: 88, cz: -120, width: 20, rotY: -Math.PI / 2, label: 'ETAP 2 • BAZYLIKA' },
      { zone: 2, cx: 88, cz: 14, width: 28, rotY: -Math.PI / 2, label: 'ETAP 2 • BAZYLIKA' },
      { zone: 2, cx: 88, cz: 118, width: 20, rotY: -Math.PI / 2, label: 'ETAP 2 • BIEDRONKA' },
      { zone: 2, cx: 88, cz: 180, width: 22, rotY: -Math.PI / 2, label: 'ETAP 2' },
      // Zone 3: West (Kruszwicka X=-102)
      { zone: 3, cx: -102, cz: -120, width: 20, rotY: Math.PI / 2, label: 'ETAP 3 • ZACHÓD' },
      { zone: 3, cx: -102, cz: 14, width: 28, rotY: Math.PI / 2, label: 'ETAP 3 • ZACHÓD' },
      { zone: 3, cx: -102, cz: 118, width: 20, rotY: Math.PI / 2, label: 'ETAP 3 • ZACHÓD' },
      { zone: 3, cx: -102, cz: 180, width: 22, rotY: Math.PI / 2, label: 'ETAP 3' },
      // Zone 4: North (Kamienna Z=-86) & South (Wały Z=148)
      { zone: 4, cx: 0, cz: -86, width: 24, rotY: 0, label: 'ETAP 4 • KAMIENNA' },
      { zone: 4, cx: -66, cz: -86, width: 22, rotY: 0, label: 'ETAP 4' },
      { zone: 4, cx: 74, cz: -86, width: 24, rotY: 0, label: 'ETAP 4' },
      { zone: 4, cx: 0, cz: 148, width: 24, rotY: Math.PI, label: 'ETAP 4 • WAŁY' },
      { zone: 4, cx: -66, cz: 148, width: 22, rotY: Math.PI, label: 'ETAP 4' },
      { zone: 4, cx: 74, cz: 148, width: 24, rotY: Math.PI, label: 'ETAP 4' },
    ];

    for (const d of defs) {
      const group = this.buildRoadworksGate(d.cx, d.cz, d.width, d.rotY, d.label);
      const isNS = Math.abs(Math.sin(d.rotY)) > 0.5;
      const collider = {
        minX: d.cx - (isNS ? 1.6 : d.width / 2),
        maxX: d.cx + (isNS ? 1.6 : d.width / 2),
        minZ: d.cz - (isNS ? d.width / 2 : 1.6),
        maxZ: d.cz + (isNS ? d.width / 2 : 1.6),
        kind: 'zone_gate',
        active: true,
      };
      this.colliders.push(collider);
      this.zoneGates.push({ zone: d.zone, cx: d.cx, cz: d.cz, group, collider, open: false, anim: 0 });
    }
  }

  setUnlockedZone(zoneId) {
    for (const zg of this.zoneGates) {
      if (zg.zone <= zoneId && !zg.open) {
        zg.open = true;
        zg.collider.active = false;
      }
    }
  }

  resetZoneGates() {
    for (const zg of this.zoneGates) {
      zg.open = false;
      zg.anim = 0;
      zg.collider.active = true;
      zg.group.visible = true;
      zg.group.position.y = 0;
    }
  }

  spawnProp(kind, x, z, rotY = 0, radius = 0.7) {
    const mesh = createPropMesh(kind);
    mesh.position.set(x, 0, z);
    mesh.rotation.y = rotY;
    this.root.add(mesh);
    this.props.push({
      mesh, x, z, origX: x, origZ: z, origRotY: rotY, r: radius,
      alive: true, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, kind, life: 0,
    });
  }

  buildStreetProps() {
    for (let x = -140; x <= 140; x += 26) {
      if (Math.abs(x) < 16 || Math.abs(x - 74) < 28 || Math.abs(x + 66) < 14) continue;
      this.spawnProp('lamp', x, 28, Math.PI / 2, 0.45);
      this.spawnProp('lamp', x, 0, -Math.PI / 2, 0.45);
    }
    // Trees in Park Kazimierza Wielkiego & along Brda embankment
    for (const [tx, tz] of [[-48, -42], [-20, -42], [-48, -18], [-20, -18], [-42, 74], [-22, 78], [16, 102], [44, 102]]) {
      this.spawnProp('tree', tx, tz, Math.random() * 6, 1.0);
    }
    // Classic Bydgoszcz blue-red street-name signs + Stary Rynek cafe umbrellas!
    for (const [ux, uz] of [[14, 134], [-14, 134], [18, 108]]) {
      this.spawnProp('umbrella', ux, uz, 0, 0.9);
    }
    for (const pl of [
      { text: 'ul. Gdańska', x: 13, z: -16, rot: 0 },
      { text: 'ul. Jagiellońska', x: 32, z: 29, rot: Math.PI / 2 },
      { text: 'ul. Długa', x: -50, z: 129, rot: Math.PI / 2 },
      { text: 'Stary Rynek', x: 16, z: 108, rot: 0 },
    ]) {
      const tex = createSignTexture(pl.text, '#12468f', '#ffffff', {
        width: 256, height: 48, border: '#d42b2b', borderWidth: 6, font: 'bold 26px system-ui, sans-serif',
      });
      const sign = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.88, 0.16), new THREE.MeshBasicMaterial({ map: tex }));
      sign.position.set(pl.x, 4.3, pl.z);
      sign.rotation.y = pl.rot;
      this.root.add(sign);
      addBox(this.root, 0.18, 4.1, 0.18, pl.x, 2.05, pl.z, 0x2c3238, { castShadow: false });
    }
  }

  resetProps() {
    for (const p of this.props) {
      p.alive = true;
      p.x = p.origX; p.z = p.origZ;
      p.vx = p.vy = p.vz = p.rx = p.ry = p.rz = p.life = 0;
      p.mesh.visible = true;
      p.mesh.position.set(p.origX, 0, p.origZ);
      p.mesh.rotation.set(0, p.origRotY, 0);
    }
  }

  update(dt, time) {
    if (this.waterTex) {
      this.waterTex.offset.x -= dt * 0.085;
      this.waterTex.offset.y = Math.sin(time * 0.6) * 0.018;
    }
    for (const d of this.fountainDrops) {
      const t = (time * 1.9 + d.phase) % 1;
      const a = d.phase * 2.1;
      d.mesh.position.set(d.cx + Math.cos(a) * t * 3.0, 1.0 + Math.sin(t * Math.PI) * 3.8, d.cz + Math.sin(a) * t * 3.0);
    }
    for (const wb of this.workBeacons) {
      wb.mat.color.setHex(Math.sin(time * 5.2 + wb.phase) > 0.1 ? 0xffbb00 : 0x553300);
    }
    for (const zg of this.zoneGates) {
      if (zg.open && zg.anim < 1) {
        zg.anim = Math.min(1, zg.anim + dt * 1.45);
        zg.group.position.y = -zg.anim * 4.2;
        if (zg.anim >= 1) zg.group.visible = false;
      }
    }
    for (const p of this.props) {
      if (!p.alive && p.life > 0) {
        p.life -= dt;
        p.vy -= 30 * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        p.mesh.rotation.x += p.rx * dt;
        p.mesh.rotation.y += p.ry * dt;
        p.mesh.rotation.z += p.rz * dt;
        if (p.mesh.position.y < 0.2) {
          p.mesh.position.y = 0.2;
          p.vy = -p.vy * 0.35;
          p.vx *= 0.72; p.vz *= 0.72;
        }
        if (p.life <= 0) p.mesh.visible = false;
      }
    }
  }
}
