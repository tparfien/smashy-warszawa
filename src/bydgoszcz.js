import * as THREE from '../libs/three.module.js';
import {
  WORLD,
  BYDGOSZCZ_ROADS_NS,
  BYDGOSZCZ_ROADS_EW,
  BYDGOSZCZ_ROUNDABOUTS,
  BYDGOSZCZ_RIVER,
  COLORS,
} from './constants.js';
import { addBox, stdMat, createSignTexture, createPropMesh } from './models.js';
import {
  getKamienicaMaterial,
  getGlassTowerMaterial,
  getRotundaGlassMaterial,
  getShopArcadeMaterial,
  getPlazaTileMaterial,
  getAsphaltMaterial,
} from './textures.js';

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
        addBox(this.root, len, 0.08, 7.2, cx, 0.14, r.z, 0x52565b, { castShadow: false }); // top = 0.18
        for (const off of [-2.3, -1.0, 1.0, 2.3]) {
          addBox(this.root, len, 0.06, 0.16, cx, 0.18, r.z + off, railMat, { castShadow: false }); // top = 0.21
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
    const water = new THREE.Mesh(
      new THREE.BoxGeometry(520, 0.6, riverD + 4),
      stdMat(COLORS.water, { roughness: 0.25, metalness: 0.2 })
    );
    water.position.set(0, -1.55, riverCZ);
    water.receiveShadow = true;
    this.root.add(water);

    const rippleMat = stdMat(COLORS.waterLight, { roughness: 0.25, transparent: true, opacity: 0.55 });
    for (let i = 0; i < 16; i++) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(16 + (i % 3) * 8, 0.1, 2.2), rippleMat);
      strip.position.set(-220 + ((i * 31) % 440), -1.22, r.minZ + 6 + ((i * 11) % (riverD - 12)));
      this.root.add(strip);
      this.waterMeshes.push(strip);
    }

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

    // Iconic Wyspa Młyńska! Lush green island inside the Brda with Młyny Rothera!
    const isl = r.island;
    const iw = isl.maxX - isl.minX;
    const id = isl.maxZ - isl.minZ;
    const icx = (isl.minX + isl.maxX) / 2;
    const icz = (isl.minZ + isl.maxZ) / 2;

    addBox(this.root, iw + 1.5, 0.85, id + 1.5, icx, -0.4, icz, 0xcabca4, { castShadow: false });
    addBox(this.root, iw, 0.3, id, icx, 0.08, icz, COLORS.grass, { castShadow: false });

    // Młyny Rothera (iconic red-brick twin grain mills!)
    const millMat = stdMat(0xa84c36, { roughness: 0.85 });
    addBox(this.root, 14, 9.5, 11, icx - 4, 4.75, icz - 2, millMat);
    addBox(this.root, 14.6, 1.4, 11.6, icx - 4, 9.8, icz - 2, 0x454a52);
    addBox(this.root, 12, 2.2, 8.5, icx - 4, 11.4, icz - 2, 0x454a52);
    // White terrace apron & side wing
    addBox(this.root, 9.5, 6.2, 9.5, icx + 8, 3.1, icz + 1, 0xdad0be);
    addBox(this.root, 10, 0.8, 10, icx + 8, 6.4, icz + 1, 0x8d8272);
    // Sign
    const mrTex = createSignTexture('MŁYNY ROTHERA', '#3a2218', '#ffe4b5', {
      width: 256,
      height: 48,
      font: '900 28px system-ui, sans-serif',
    });
    addBox(this.root, 10, 1.8, 0.35, icx - 4, 8.2, icz + 3.8, new THREE.MeshBasicMaterial({ map: mrTex }), { castShadow: false });
    this.addAABB(icx + 1, icz - 0.5, 25, 12, 'building');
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
      curb.position.set(rb.x, 0.12, rb.z); // top = 0.16
      this.root.add(curb);

      const grass = new THREE.Mesh(
        new THREE.CylinderGeometry(rb.innerRadius - 0.8, rb.innerRadius - 0.8, 0.08, 24),
        stdMat(COLORS.grass)
      );
      grass.position.set(rb.x, 0.135, rb.z); // top = 0.175
      this.root.add(grass);

      if (rb.id === 'wolnosci') {
        // Plac Wolności monument obelisk
        addBox(this.root, 3.6, 2.2, 3.6, rb.x, 1.1, rb.z, 0xcabca4);
        addBox(this.root, 1.4, 9.5, 1.4, rb.x, 6.2, rb.z, 0x3b4048);
        this.addCircleCollider(rb.x, rb.z, 4.8, 'roundabout');
      } else {
        // Rondo Jagiellonów flush tram crossing
        const railMat = stdMat(COLORS.tramTrack, { roughness: 0.4, metalness: 0.65 });
        const crossLen = rb.outerRadius * 2;
        addBox(this.root, 7.2, 0.08, crossLen, rb.x, 0.15, rb.z, 0x52565b, { castShadow: false }); // top = 0.19
        addBox(this.root, crossLen, 0.08, 7.2, rb.x, 0.15, rb.z, 0x52565b, { castShadow: false });
        for (const off of [-2.3, -1.0, 1.0, 2.3]) {
          addBox(this.root, 0.16, 0.06, crossLen, rb.x + off, 0.185, rb.z, railMat, { castShadow: false }); // top = 0.215
          addBox(this.root, crossLen, 0.06, 0.16, rb.x, 0.185, rb.z + off, railMat, { castShadow: false });
        }
        this.addCircleCollider(rb.x, rb.z, 4.8, 'roundabout');
      }
    }
  }

  buildSpichrzeAndWalker() {
    // ICONIC BYDGOSZCZ SPICHRZE (3 stepped half-timbered historic granaries overlooking Brda!)
    const sx = 32;
    const sz = 43;
    const g = new THREE.Group();
    g.position.set(sx, 0, sz);

    const makeTimberTex = (bgHex) => {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext('2d');
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, 128, 128);
      // Iconic mur pruski timber framing!
      ctx.strokeStyle = '#3b2618';
      ctx.lineWidth = 6;
      for (let x = 0; x <= 128; x += 32) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 128); ctx.stroke();
      }
      for (let y = 0; y <= 128; y += 32) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y); ctx.stroke();
      }
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(0, 32); ctx.lineTo(32, 0); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(96, 0); ctx.lineTo(128, 32); ctx.stroke();
      // Tiny dark shuttered granary windows
      ctx.fillStyle = '#251e18';
      ctx.fillRect(42, 42, 12, 14);
      ctx.fillRect(74, 42, 12, 14);
      ctx.fillRect(42, 74, 12, 14);
      ctx.fillRect(74, 74, 12, 14);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 });
    };

    const specs = [
      { ox: -11, h: 10.5, d: 11, bg: '#eadfc9' },
      { ox: 0, h: 12.2, d: 12.5, bg: '#e3d0ae' },
      { ox: 11, h: 9.8, d: 10.5, bg: '#ebd8b8' },
    ];
    for (const sp of specs) {
      addBox(g, 9.6, sp.h, sp.d, sp.ox, sp.h / 2, 0, makeTimberTex(sp.bg));
      // Steep red-tile Bydgoszcz granary roofs!
      addBox(g, 10.2, 1.8, sp.d + 0.8, sp.ox, sp.h + 0.9, 0, 0x9b3e2d);
      addBox(g, 9.6, 2.2, sp.d * 0.65, sp.ox, sp.h + 2.6, 0, 0x853324);
    }

    const spTex = createSignTexture('SPICHRZE', '#3b2618', '#ffd88a', {
      width: 256,
      height: 50,
      font: '900 32px system-ui, sans-serif',
    });
    addBox(g, 12, 1.8, 0.35, 0, 7.6, 6.6, new THREE.MeshBasicMaterial({ map: spTex }), { castShadow: false });

    this.root.add(g);
    this.addAABB(sx, sz, 32, 13, 'building');

    // "Przechodzący przez rzekę" balancing sculpture suspended over the Brda!
    addBox(this.root, 0.25, 0.25, 42, 21, 9.5, 75, 0x22262b, { castShadow: false });
    addBox(this.root, 0.8, 2.6, 0.8, 21, 10.8, 75, 0x22262b, { castShadow: false });
    addBox(this.root, 4.5, 0.2, 0.2, 21, 11.2, 75, 0x22262b, { castShadow: false }); // balancing pole!
  }

  buildOperaNova() {
    // ICONIC OPERA NOVA — 3 gleaming interlocking white-glass cylinders right on the Brda!
    const ox = -96;
    const oz = 38;
    const g = new THREE.Group();
    g.position.set(ox, 0, oz);

    const drums = [
      [-9, 4, 8.2, 9.5],
      [2, -5, 10.2, 12.0],
      [11, 5, 7.8, 8.8],
    ];
    for (const [dx, dz, r, h] of drums) {
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r, h, 24),
        getRotundaGlassMaterial()
      );
      body.position.set(dx, h / 2, dz);
      body.castShadow = true;
      g.add(body);

      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(r + 0.45, r + 0.45, 1.3, 24),
        stdMat(0xf4f7f9, { roughness: 0.45 })
      );
      cap.position.set(dx, h + 0.5, dz);
      cap.castShadow = true;
      g.add(cap);
    }

    const opTex = createSignTexture('OPERA NOVA', '#1c3040', '#ffffff', {
      width: 256,
      height: 50,
      font: '900 32px system-ui, sans-serif',
    });
    addBox(g, 11, 2.0, 0.4, 2, 13.8, 5.2, new THREE.MeshBasicMaterial({ map: opTex }), { castShadow: false });

    this.root.add(g);
    this.addCircleCollider(ox, oz, 15.5, 'rotunda');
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

  buildStaryRynekAndKatedra() {
    // Open cobblestone Stary Rynek square cleanly below N-S/E-W road layers (top = 0.04)
    const rynek = new THREE.Mesh(
      new THREE.BoxGeometry(58, 0.08, 42),
      getPlazaTileMaterial(0xd5ccba, 10, 8)
    );
    rynek.position.set(0, 0.0, 126);
    rynek.receiveShadow = true;
    this.root.add(rynek);

    // Katedra Bydgoska (Gothic red brick church just south of the Brda!)
    const kx = -32;
    const kz = 104;
    const kMat = stdMat(0x9e3f30, { roughness: 0.85 });
    addBox(this.root, 20, 10.5, 13, kx, 5.25, kz, kMat);
    addBox(this.root, 20.6, 2.8, 13.6, kx, 11.8, kz, 0x454a52);
    addBox(this.root, 6.2, 16.5, 6.2, kx - 10, 8.25, kz, kMat);
    addBox(this.root, 4.4, 5.0, 4.4, kx - 10, 18.8, kz, 0x3b8a72); // patina spire
    this.addAABB(kx - 1, kz, 24, 14, 'building');

    // Ratusz (Baroque cream town hall on west edge of Stary Rynek)
    addBox(this.root, 18, 9.8, 14, -34, 4.9, 148, 0xead8be);
    addBox(this.root, 18.6, 1.8, 14.6, -34, 10.6, 148, 0x8d4132);
    addBox(this.root, 4.5, 14, 4.5, -34, 12.2, 148, 0xead8be);
    this.addAABB(-34, 148, 19, 15, 'building');

    // Pomnik Walki i Męczeństwa on Stary Rynek
    addBox(this.root, 4.2, 1.2, 4.2, 22, 0.6, 142, 0xb8afa0);
    addBox(this.root, 2.2, 6.5, 1.6, 22, 4.2, 142, 0x2e2d2b);
    this.addCircleCollider(22, 142, 3.0, 'fountain');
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
      { text: 'APTEKA', bg: '#1e8449', fg: '#ffffff' },
      { text: 'KSIĘGARNIA', bg: '#6e2c00', fg: '#fbeee6' },
    ];

    const blocks = [
      { x: 36, z: -36, w: 32, d: 34, h: 11.5, shopIdx: 0 },
      { x: 36, z: -86, w: 32, d: 28, h: 11.0, shopIdx: 1 },
      { x: -34, z: -86, w: 32, d: 28, h: 10.5, shopIdx: 2 },
      { x: -112, z: -36, w: 32, d: 34, h: 12.0, shopIdx: 1 },
      { x: -112, z: -86, w: 32, d: 28, h: 10.8, shopIdx: 3 },
      { x: 110, z: -86, w: 32, d: 28, h: 11.2, shopIdx: 4 },
      { x: 36, z: 148, w: 32, d: 26, h: 10.5, shopIdx: 5 },
      { x: -112, z: 148, w: 32, d: 26, h: 11.0, shopIdx: 0 },
      { x: -112, z: -152, w: 32, d: 26, h: 11.0, shopIdx: 2 },
      { x: 36, z: -152, w: 32, d: 26, h: 11.5, shopIdx: 1 },
      { x: 110, z: -152, w: 32, d: 26, h: 10.8, shopIdx: 4 },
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
    // Classic Bydgoszcz blue-red street-name signs!
    for (const pl of [
      { text: 'ul. Gdańska', x: 13, z: -16, rot: 0 },
      { text: 'ul. Jagiellońska', x: 32, z: 29, rot: Math.PI / 2 },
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
    for (const strip of this.waterMeshes) {
      strip.position.x += dt * 4.2;
      if (strip.position.x > 220) strip.position.x = -220;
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
