import * as THREE from '../libs/three.module.js';
import { COLORS } from './constants.js?v=11';
import { addBox, stdMat, createSignTexture, createPropMesh } from './models.js?v=11';
import {
  getKamienicaMaterial,
  getGlassTowerMaterial,
  getPlazaTileMaterial,
  getAsphaltMaterial,
  getWaterMaterial,
} from './textures.js?v=11';

// Modular 3D Polish City World builder for Kraków, Wrocław, Toruń, and Gdańsk
// Follows the exact same strict Y-layer stack as Warszawa & Bydgoszcz (zero z-fighting!)
export class PolishCityWorld {
  constructor(scene, cityCfg) {
    this.parentScene = scene;
    this.cfg = cityCfg;
    this.cityId = cityCfg.id;
    this.root = new THREE.Group();
    this.parentScene.add(this.root);

    this.colliders = [];
    this.circleColliders = [];
    this.props = [];
    this.waterMeshes = [];
    this.workBeacons = [];
    this.zoneGates = [];
    this.fountainDrops = [];

    this.buildGroundAndRoads();
    this.buildRiverAndBridges();
    this.buildRoundabouts();
    this.buildParkAndPlaza();
    this.buildCityLandmarks();
    this.buildKamieniceBlocks();
    this.buildBiedronka();
    this.buildPerimeter();
    this.buildZoneGates();
    this.buildStreetProps();
  }

  dispose() {
    this.parentScene.remove(this.root);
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
    const rv = this.cfg.river;
    const sidewalkMat = getPlazaTileMaterial(0xd2cbc0, 18, 14);
    const asphaltMat = getAsphaltMaterial();
    const markMat = stdMat(COLORS.laneMark, { roughness: 0.72 });
    const railMat = stdMat(COLORS.tramTrack, { roughness: 0.4, metalness: 0.62 });

    // North & south ground banks split cleanly at the horizontal river channel
    const northD = rv.minZ - (-210);
    const north = new THREE.Mesh(new THREE.PlaneGeometry(460, northD), sidewalkMat);
    north.rotation.x = -Math.PI / 2;
    north.position.set(0, 0, -210 + northD / 2);
    north.receiveShadow = true;
    this.root.add(north);

    const southD = 240 - rv.maxZ;
    const south = new THREE.Mesh(new THREE.PlaneGeometry(460, southD), sidewalkMat);
    south.rotation.x = -Math.PI / 2;
    south.position.set(0, 0, rv.maxZ + southD / 2);
    south.receiveShadow = true;
    this.root.add(south);

    // N-S roads (top = 0.08)
    for (const r of this.cfg.roadsNS) {
      const len = r.maxZ - r.minZ;
      const cz = (r.minZ + r.maxZ) / 2;
      const road = new THREE.Mesh(new THREE.BoxGeometry(r.width, 0.08, len), asphaltMat);
      road.position.set(r.x, 0.04, cz);
      road.receiveShadow = true;
      this.root.add(road);

      if (r.tram) {
        addBox(this.root, 7.2, 0.08, len, r.x, 0.14, cz, 0x52565b, { castShadow: false }); // top = 0.18
        for (const off of [-2.3, -1.0, 1.0, 2.3]) {
          addBox(this.root, 0.16, 0.06, len, r.x + off, 0.18, cz, railMat, { castShadow: false }); // top = 0.21
        }
      }
      // Dashed lines skipping intersections & river
      for (let z = r.minZ + 6; z < r.maxZ - 6; z += 11) {
        if (z > rv.minZ - 3 && z < rv.maxZ + 3) continue;
        if (this.cfg.roadsEW.some((ew) => Math.abs(z - ew.z) < ew.width * 0.72 + 2)) continue;
        if (this.cfg.roundabouts.some((rb) => Math.hypot(r.x - rb.x, z - rb.z) < rb.outerRadius + 2)) continue;
        if (r.tram) {
          addBox(this.root, 0.34, 0.04, 4.4, r.x - 6.8, 0.15, z, markMat, { castShadow: false });
          addBox(this.root, 0.34, 0.04, 4.4, r.x + 6.8, 0.15, z, markMat, { castShadow: false });
        } else {
          addBox(this.root, 0.34, 0.04, 4.4, r.x, 0.15, z, markMat, { castShadow: false });
        }
      }
    }

    // E-W roads (top = 0.12 — cleanly above N-S roads 0.08!)
    for (const r of this.cfg.roadsEW) {
      const len = r.maxX - r.minX;
      const cx = (r.minX + r.maxX) / 2;
      const road = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, r.width), asphaltMat);
      road.position.set(cx, 0.08, r.z);
      road.receiveShadow = true;
      this.root.add(road);

      if (r.tram) {
        addBox(this.root, len, 0.08, 7.2, cx, 0.144, r.z, 0x52565b, { castShadow: false }); // top = 0.184
        for (const off of [-2.3, -1.0, 1.0, 2.3]) {
          addBox(this.root, len, 0.06, 0.16, cx, 0.182, r.z + off, railMat, { castShadow: false }); // top = 0.212
        }
      }
      for (let x = r.minX + 6; x < r.maxX - 6; x += 11) {
        if (this.cfg.roadsNS.some((ns) => Math.abs(x - ns.x) < ns.width * 0.72 + 2)) continue;
        if (this.cfg.roundabouts.some((rb) => Math.hypot(x - rb.x, r.z - rb.z) < rb.outerRadius + 2)) continue;
        if (r.tram) {
          addBox(this.root, 4.4, 0.04, 0.34, x, 0.15, r.z - 6.8, markMat, { castShadow: false });
          addBox(this.root, 4.4, 0.04, 0.34, x, 0.15, r.z + 6.8, markMat, { castShadow: false });
        } else {
          addBox(this.root, 4.4, 0.04, 0.34, x, 0.15, r.z, markMat, { castShadow: false });
        }
      }
    }
  }

  buildRiverAndBridges() {
    const rv = this.cfg.river;
    const riverD = rv.maxZ - rv.minZ;
    const riverCZ = (rv.minZ + rv.maxZ) / 2;
    const waterColor = this.cfg.riverColor || 0x1d70a6;
    const waterMat = getWaterMaterial(waterColor, 11, 1.5, false);
    this.waterTex = waterMat.map;
    const water = new THREE.Mesh(new THREE.PlaneGeometry(460, riverD + 6), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, -1.55, riverCZ);
    water.receiveShadow = true;
    this.root.add(water);
    this.waterMeshes.push(water);

    const foamMat = stdMat(0xdff4ff, { roughness: 0.6, transparent: true, opacity: 0.42 });
    addBox(this.root, 460, 0.04, 1.4, 0, -1.51, rv.minZ + 1.4, foamMat, { castShadow: false });
    addBox(this.root, 460, 0.04, 1.4, 0, -1.51, rv.maxZ - 1.4, foamMat, { castShadow: false });

    // Quay walls + selective safety guardrails (Kraków protects west riverfront; harder cities stay open!)
    addBox(this.root, 460, 2.2, 2.2, 0, -0.7, rv.minZ, 0x9b9284, { castShadow: false });
    addBox(this.root, 460, 2.2, 2.2, 0, -0.7, rv.maxZ, 0x9b9284, { castShadow: false });
    if (this.cfg.riverGuardrails === 'partial') {
      const guardedSpans = [
        [-130, -75],
        [-52, -12],
      ];
      for (const [x1, x2] of guardedSpans) {
        const w = x2 - x1;
        const cx = (x1 + x2) / 2;
        for (const qz of [rv.minZ - 0.5, rv.maxZ + 0.5]) {
          addBox(this.root, w, 1.3, 0.9, cx, 0.65, qz, 0xd0c9bc);
          addBox(this.root, w, 0.25, 1.05, cx, 1.38, qz, 0x454c56);
          this.addAABB(cx, qz, w, 1.4, 'bridge_rail');
        }
      }
    }

    // Bridges with stone parapets
    const asphaltMat = getAsphaltMaterial();
    for (let bi = 0; bi < rv.bridges.length; bi++) {
      const br = rv.bridges[bi];
      const deck = new THREE.Mesh(new THREE.BoxGeometry(br.width, 0.55, riverD + 4), asphaltMat);
      deck.position.set(br.x, -0.14, riverCZ); // top = 0.135
      deck.receiveShadow = true;
      this.root.add(deck);

      for (const side of [-1, 1]) {
        const rx = br.x + side * (br.width / 2 + 0.6);
        addBox(this.root, 1.2, 1.35, riverD + 3, rx, 0.62, riverCZ, 0xbab1a1);
        this.addAABB(rx, riverCZ, 1.5, riverD + 2, 'bridge_rail');
      }

      // Signature Most Grunwaldzki suspension pylons on Wrocław's east bridge (x = 70, index 3)!
      if (this.cityId === 'wroclaw' && bi === 3) {
        for (const pz of [rv.minZ + 4, rv.maxZ - 4]) {
          addBox(this.root, 2.2, 16, 2.6, br.x - br.width / 2 - 0.8, 8.0, pz, 0x9e8c70);
          addBox(this.root, 2.2, 16, 2.6, br.x + br.width / 2 + 0.8, 8.0, pz, 0x9e8c70);
          addBox(this.root, br.width + 4.2, 2.8, 2.6, br.x, 14.2, pz, 0x8d7a60);
        }
      }
      // Classic lamp posts on Gdańsk/Kraków/Toruń center bridge (x = 0, index 2)
      if (bi === 2) {
        for (const zOff of [-10, 10]) {
          for (const side of [-1, 1]) {
            addBox(this.root, 0.3, 4.2, 0.3, br.x + side * (br.width / 2 + 0.6), 3.1, riverCZ + zOff, 0x2c323a);
            addBox(this.root, 0.7, 0.5, 0.7, br.x + side * (br.width / 2 + 0.6), 5.3, riverCZ + zOff, 0xffeaa7, { emissive: 0xffd026, emissiveIntensity: 0.75 });
          }
        }
      }
    }
  }

  buildRoundabouts() {
    const railMat = stdMat(COLORS.tramTrack, { roughness: 0.4, metalness: 0.65 });
    for (const rb of this.cfg.roundabouts) {
      const roadRing = new THREE.Mesh(
        new THREE.CylinderGeometry(rb.outerRadius, rb.outerRadius, 0.08, 30),
        stdMat(COLORS.asphalt, { roughness: 0.88 })
      );
      roadRing.position.set(rb.x, 0.10, rb.z); // top = 0.140
      roadRing.receiveShadow = true;
      this.root.add(roadRing);

      const curb = new THREE.Mesh(
        new THREE.CylinderGeometry(rb.innerRadius, rb.innerRadius + 0.35, 0.08, 24),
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

      if (rb.id === 'east_rb') {
        // Strict Y-separated tram crossing (ZERO flicker, no solid center wall!)
        const crossLen = rb.outerRadius * 2;
        addBox(this.root, 7.2, 0.08, crossLen, rb.x, 0.148, rb.z, 0x52565b, { castShadow: false }); // N-S top = 0.188
        addBox(this.root, crossLen, 0.08, 7.2, rb.x, 0.158, rb.z, 0x52565b, { castShadow: false }); // E-W top = 0.198
        addBox(this.root, 7.4, 0.04, 7.4, rb.x, 0.182, rb.z, 0x4b4f55, { castShadow: false }); // center top = 0.202
        for (const off of [-2.3, -1.0, 1.0, 2.3]) {
          addBox(this.root, 0.16, 0.04, crossLen, rb.x + off, 0.194, rb.z, railMat, { castShadow: false }); // top = 0.214
          addBox(this.root, crossLen, 0.04, 0.16, rb.x, 0.200, rb.z + off, railMat, { castShadow: false }); // top = 0.220
        }
      } else {
        // Decorative small city monument obelisk (jumpable grass ring around it!)
        addBox(this.root, 2.6, 1.8, 2.6, rb.x, 0.9, rb.z, 0xc9bca6);
        addBox(this.root, 1.1, 6.8, 1.1, rb.x, 4.9, rb.z, 0x3b424d);
        this.addCircleCollider(rb.x, rb.z, 1.9, 'roundabout');
      }
    }
  }

  buildParkAndPlaza() {
    if (this.cfg.parkRect) {
      const p = this.cfg.parkRect;
      const w = p.maxX - p.minX;
      const d = p.maxZ - p.minZ;
      const cx = (p.minX + p.maxX) / 2;
      const cz = (p.minZ + p.maxZ) / 2;
      const lawn = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), stdMat(COLORS.grass, { roughness: 0.96 }));
      lawn.position.set(cx, 0.02, cz); // top = 0.06
      lawn.receiveShadow = true;
      this.root.add(lawn);
      // Small fountain in the center of the park
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.5, 0.85, 16), stdMat(0xd5cec2));
      rim.position.set(cx, 0.44, cz);
      this.root.add(rim);
      const pool = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.5, 0.9, 16), stdMat(0x46b5e8, { roughness: 0.15 }));
      pool.position.set(cx, 0.46, cz);
      this.root.add(pool);
      this.addCircleCollider(cx, cz, 4.4, 'fountain');
    }

    if (this.cfg.plazaRect) {
      const p = this.cfg.plazaRect;
      const w = p.maxX - p.minX;
      const d = p.maxZ - p.minZ;
      const cx = (p.minX + p.maxX) / 2;
      const cz = (p.minZ + p.maxZ) / 2;
      const plaza = new THREE.Mesh(new THREE.BoxGeometry(w, 0.04, d), getPlazaTileMaterial(0xd8d0c2, 6, 6));
      plaza.position.set(cx, 0.02, cz); // top = 0.04
      plaza.receiveShadow = true;
      this.root.add(plaza);
    }
  }

  addSignBoard(parent, text, bg, fg, w, h, x, y, z, rotY = 0) {
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: createSignTexture(text, bg, fg), side: THREE.DoubleSide })
    );
    sign.position.set(x, y, z);
    sign.rotation.y = rotY;
    parent.add(sign);
  }

  buildCityLandmarks() {
    if (this.cityId === 'krakow') this.buildKrakowLandmarks();
    else if (this.cityId === 'wroclaw') this.buildWroclawLandmarks();
    else if (this.cityId === 'torun') this.buildTorunLandmarks();
    else if (this.cityId === 'gdansk') this.buildGdanskLandmarks();
  }

  buildKrakowLandmarks() {
    // 1. MAIN LANDMARK: Zamek Wawelski (kind: 'pkin' so campaign tracks it!)
    {
      const g = new THREE.Group();
      const x = -32; const z = 136;
      addBox(g, 28, 10, 22, x, 5, z, 0xd9cbb4);
      addBox(g, 30, 1.4, 24, x, 10.6, z, 0x9b3e2d); // terracotta eaves
      addBox(g, 20, 4.5, 14, x, 13.0, z, 0xb04832);
      // Green copper Renaissance tower & dome (Wieża Zygmuntowska)
      addBox(g, 7.5, 22, 7.5, x - 9.5, 11, z - 6, 0x9e3b2e);
      addBox(g, 8.2, 2.2, 8.2, x - 9.5, 22.8, z - 6, 0x4b937b);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(3.5, 14, 10), stdMat(0x4b937b, { roughness: 0.4, metalness: 0.3 }));
      dome.position.set(x - 9.5, 25.0, z - 6);
      g.add(dome);
      addBox(g, 0.5, 6.0, 0.5, x - 9.5, 29.0, z - 6, 0xffd026);
      // Second bastion tower
      addBox(g, 6.5, 18, 6.5, x + 10.5, 9, z + 6, 0xd3c4ab);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(5.0, 6.5, 8), stdMat(0x9b3e2d));
      cap.position.set(x + 10.5, 21.0, z + 6);
      g.add(cap);
      this.addSignBoard(g, 'WAWEL', '#8b1e24', '#ffd026', 10.5, 2.1, x, 9.2, z + 11.2);
      this.root.add(g);
      this.addAABB(x, z, 29, 23, 'pkin');
    }
    // 2. Sukiennice (Rynek Główny)
    {
      const g = new THREE.Group();
      const x = -28; const z = -12;
      addBox(g, 26, 7.5, 12, x, 3.75, z, 0xe8d9be);
      addBox(g, 27, 2.2, 13, x, 8.6, z, 0xd9c5a0);
      addBox(g, 25, 1.8, 9, x, 10.5, z, 0x9b4430);
      for (let i = -9; i <= 9; i += 4.5) {
        addBox(g, 2.4, 3.4, 0.4, x + i, 1.8, z + 6.1, 0x2f2924);
      }
      this.addSignBoard(g, 'SUKIENNICE', '#6c3222', '#fff0cc', 11.5, 2.0, x, 7.4, z + 6.2);
      this.root.add(g);
      this.addAABB(x, z, 27, 13, 'mdm');
    }
    // 3. Kościół Mariacki (iconic asymmetric twin Gothic brick towers!)
    {
      const g = new THREE.Group();
      const x = 35; const z = -12;
      addBox(g, 22, 12, 14, x, 6, z, 0xa84331);
      addBox(g, 22.8, 2.5, 10, x, 13.0, z, 0x3b4d4a);
      // Higher north tower with golden crown!
      addBox(g, 6.2, 26, 6.2, x - 6.8, 13, z + 4.8, 0x9e3b2b);
      const spire1 = new THREE.Mesh(new THREE.ConeGeometry(4.0, 9.5, 6), stdMat(0x2d4a44));
      spire1.position.set(x - 6.8, 30.2, z + 4.8);
      g.add(spire1);
      const crown = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.35, 6, 12), stdMat(0xffd026, { emissive: 0xffb300, emissiveIntensity: 0.45 }));
      crown.rotation.x = Math.PI / 2;
      crown.position.set(x - 6.8, 28.0, z + 4.8);
      g.add(crown);
      // Shorter south tower with domed cap
      addBox(g, 5.8, 21, 5.8, x + 6.8, 10.5, z + 4.8, 0x9e3b2b);
      const spire2 = new THREE.Mesh(new THREE.SphereGeometry(3.2, 10, 8), stdMat(0x4b937b));
      spire2.position.set(x + 6.8, 22.0, z + 4.8);
      g.add(spire2);
      this.root.add(g);
      this.addAABB(x, z, 23, 16, 'skyscraper');
    }
    // 4. Barbakan (circular brick moat fortress)
    {
      const g = new THREE.Group();
      const x = -32; const z = -82;
      const body = new THREE.Mesh(new THREE.CylinderGeometry(11.5, 12.2, 8.5, 16), stdMat(0x9e3d2d));
      body.position.set(x, 4.25, z);
      g.add(body);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(12.2, 4.5, 16), stdMat(0x7c3326));
      roof.position.set(x, 10.6, z);
      g.add(roof);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const t = new THREE.Mesh(new THREE.ConeGeometry(2.0, 4.2, 8), stdMat(0x3e625b));
        t.position.set(x + Math.cos(a) * 10.2, 10.4, z + Math.sin(a) * 10.2);
        g.add(t);
      }
      this.root.add(g);
      this.addAABB(x, z, 23, 23, 'building');
    }
  }

  buildWroclawLandmarks() {
    // 1. MAIN LANDMARK: Sky Tower (curved silver-blue skyscraper!)
    {
      const g = new THREE.Group();
      const x = -32; const z = 136;
      const glassMat = getGlassTowerMaterial(0x5d9fc4, 1, 2);
      addBox(g, 24, 10, 20, x, 5, z, 0x7a8b99);
      addBox(g, 16, 22, 14, x - 2, 16, z, glassMat);
      addBox(g, 11, 32, 11, x + 2, 26, z, glassMat);
      addBox(g, 9.5, 6, 9.5, x + 2, 45, z, 0xe8eff4);
      this.addSignBoard(g, 'SKY TOWER', '#0f2744', '#8fe8ff', 11.5, 2.2, x, 9.5, z + 10.2);
      this.root.add(g);
      this.addAABB(x, z, 25, 21, 'pkin');
    }
    // 2. Ratusz Wrocławski (iconic Gothic brick stepped gables + clock tower)
    {
      const g = new THREE.Group();
      const x = -28; const z = -12;
      addBox(g, 24, 9.5, 13, x, 4.75, z, 0xcf8c66);
      addBox(g, 25, 3.2, 11, x, 11.0, z, 0x9e3d2d);
      addBox(g, 6.2, 22, 6.2, x - 8, 11, z, 0xa84331);
      const spire = new THREE.Mesh(new THREE.ConeGeometry(4.0, 9.0, 4), stdMat(0x3f7b6d));
      spire.rotation.y = Math.PI / 4;
      spire.position.set(x - 8, 26.2, z);
      g.add(spire);
      this.addSignBoard(g, 'RATUSZ', '#6a1f1b', '#ffd026', 8.5, 2.0, x + 2, 8.8, z + 6.7);
      this.root.add(g);
      this.addAABB(x, z, 25, 14, 'mdm');
    }
    // 3. Ostrów Tumski Cathedral (twin Gothic brick spires!)
    {
      const g = new THREE.Group();
      const x = 35; const z = -12;
      addBox(g, 22, 11, 14, x, 5.5, z, 0xa64231);
      for (const tx of [x - 7, x + 7]) {
        addBox(g, 5.6, 22, 5.6, tx, 11, z + 4.2, 0x993828);
        const sp = new THREE.Mesh(new THREE.ConeGeometry(3.8, 9.5, 6), stdMat(0x3d7d6e));
        sp.position.set(tx, 26.6, z + 4.2);
        g.add(sp);
      }
      this.root.add(g);
      this.addAABB(x, z, 23, 15, 'skyscraper');
    }
    // 4. Hala Stulecia (iconic ribbed concrete dome!)
    {
      const g = new THREE.Group();
      const x = 105; const z = -80;
      const base = new THREE.Mesh(new THREE.CylinderGeometry(14, 15, 5.5, 20), stdMat(0xd6cfc2));
      base.position.set(x, 2.75, z);
      g.add(base);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(12.8, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), stdMat(0xbdb4a4));
      dome.position.set(x, 5.5, z);
      g.add(dome);
      const lantern = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.2, 3.2, 12), stdMat(0x88b8cc));
      lantern.position.set(x, 18.2, z);
      g.add(lantern);
      this.root.add(g);
      this.addAABB(x, z, 28, 28, 'novotel');
    }
  }

  buildTorunLandmarks() {
    // 1. MAIN LANDMARK: Ratusz Staromiejski (huge square Gothic brick town hall + tall clock tower!)
    {
      const g = new THREE.Group();
      const x = -32; const z = 136;
      addBox(g, 26, 11, 20, x, 5.5, z, 0x9e3d2d);
      addBox(g, 16, 4.5, 10, x, 13.0, z, 0x7a2f24);
      addBox(g, 7.6, 28, 7.6, x + 7.5, 14, z + 5.2, 0x8f3326);
      addBox(g, 8.8, 2.2, 8.8, x + 7.5, 28.8, z + 5.2, 0x3b6e61);
      addBox(g, 4.8, 4.8, 0.3, x + 7.5, 24.5, z + 9.2, 0xfaf6e8); // clock face
      this.addSignBoard(g, 'TORUŃ RATUSZ', '#4d1b15', '#ffd026', 12.5, 2.1, x - 3, 9.5, z + 10.2);
      this.root.add(g);
      this.addAABB(x, z, 27, 21, 'pkin');
    }
    // 2. Krzywa Wieża (visibly tilted medieval brick tower!)
    {
      const g = new THREE.Group();
      const x = 35; const z = -12;
      const tower = new THREE.Group();
      tower.position.set(x, 0, z);
      tower.rotation.z = -0.14; // unmistakable iconic lean!
      addBox(tower, 8.0, 21, 8.0, 0, 10.5, 0, 0xa84331);
      addBox(tower, 8.6, 2.2, 8.6, 0, 21.8, 0, 0x753226);
      g.add(tower);
      this.addSignBoard(g, 'KRZYWA WIEŻA', '#5d1c15', '#ffe8b3', 10.5, 2.0, x, 5.2, z + 6.5);
      this.root.add(g);
      this.addAABB(x, z, 11, 11, 'building');
    }
    // 3. Brama Mostowa / Kamienica Kopernika
    {
      const g = new THREE.Group();
      const x = -28; const z = -12;
      addBox(g, 20, 10, 14, x, 5, z, 0x993a2b);
      addBox(g, 21, 2.8, 12, x, 11.4, z, 0x6b2c22);
      this.addSignBoard(g, 'PIERNIKI', '#4c2614', '#ffd026', 9.5, 2.0, x, 4.4, z + 7.2);
      this.root.add(g);
      this.addAABB(x, z, 21, 15, 'mdm');
    }
    // 4. Zamek Krzyżacki
    {
      const g = new THREE.Group();
      const x = 105; const z = -80;
      addBox(g, 24, 9, 20, x, 4.5, z, 0x8f3f2f);
      addBox(g, 7.2, 19, 7.2, x - 8, 9.5, z - 6, 0x7f3224);
      addBox(g, 6.2, 14, 6.2, x + 8, 7, z + 6, 0x8f3f2f);
      this.root.add(g);
      this.addAABB(x, z, 25, 21, 'skyscraper');
    }
  }

  buildGdanskLandmarks() {
    // 1. MAIN LANDMARK: Żuraw nad Motławą (two brick towers + dark overhanging timber crane!)
    {
      const g = new THREE.Group();
      const x = -32; const z = 136;
      addBox(g, 8.5, 18, 12, x - 8.5, 9, z, 0x9c3f2e);
      addBox(g, 8.5, 18, 12, x + 8.5, 9, z, 0x9c3f2e);
      // Iconic dark overhanging wooden crane house in the middle!
      addBox(g, 11, 15, 15, x, 12.5, z - 2.0, 0x3b2a20);
      addBox(g, 11.5, 4.0, 17.5, x, 21.0, z - 2.5, 0x2a1f18);
      // Conical brick roofs on flanking towers
      for (const tx of [x - 8.5, x + 8.5]) {
        const cap = new THREE.Mesh(new THREE.ConeGeometry(6.8, 7.5, 4), stdMat(0x7c3123));
        cap.rotation.y = Math.PI / 4;
        cap.position.set(tx, 21.8, z);
        g.add(cap);
      }
      this.addSignBoard(g, 'ŻURAW', '#2a1f18', '#ffd026', 9.0, 2.0, x, 12.5, z + 5.7);
      this.root.add(g);
      this.addAABB(x, z, 27, 17, 'pkin');
    }
    // 2. Bazylika Mariacka (massive Gothic red-brick cathedral + huge flat-topped tower)
    {
      const g = new THREE.Group();
      const x = 35; const z = -12;
      addBox(g, 26, 13, 16, x, 6.5, z, 0x9e3b2b);
      addBox(g, 26.5, 3.0, 13, x, 14.5, z, 0x6f2d22);
      addBox(g, 9.5, 29, 9.5, x - 9, 14.5, z, 0x8f3223);
      addBox(g, 10.2, 2.0, 10.2, x - 9, 29.8, z, 0x3c4d49);
      this.root.add(g);
      this.addAABB(x, z, 27, 17, 'skyscraper');
    }
    // 3. Europejskie Centrum Solidarności (ECS — warm rusty-orange tilted Corten-steel hull!)
    {
      const g = new THREE.Group();
      const x = 105; const z = -80;
      const hull = addBox(g, 26, 14, 16, x, 7, z, 0xb8582c);
      hull.rotation.z = 0.08;
      addBox(g, 24, 1.8, 12, x, 14.4, z, 0x8c4221);
      this.addSignBoard(g, 'ECS', '#2d1c14', '#ffd026', 7.5, 2.2, x, 7.5, z + 8.3);
      this.root.add(g);
      this.addAABB(x, z, 27, 17, 'novotel');
    }
    // 4. Złota Brama & Dwór Artusa
    {
      const g = new THREE.Group();
      const x = -28; const z = -12;
      addBox(g, 20, 11, 10, x, 5.5, z, 0xe8ddc8);
      addBox(g, 21, 1.2, 10.6, x, 11.4, z, 0xd4a93b);
      for (const sx of [-7, -2.5, 2.5, 7]) {
        addBox(g, 1.2, 2.4, 1.2, x + sx, 13.0, z, 0xf2c94c);
      }
      this.addSignBoard(g, 'DŁUGI TARG', '#1b2b44', '#ffd026', 11.0, 2.0, x, 8.8, z + 5.2);
      this.root.add(g);
      this.addAABB(x, z, 21, 11, 'mdm');
    }
  }

  buildKamieniceBlocks() {
    const palettes = {
      krakow: [0xe8d9be, 0xd68c72, 0xc9b18a, 0xdbe6d5, 0xc45e49],
      wroclaw: [0xf2c17d, 0xe07b67, 0x7cb8cc, 0xd5e3a8, 0xe8d6c0],
      torun: [0xa64431, 0xe6d4b8, 0xd99b66, 0xb85942, 0xcfbda4],
      gdansk: [0xc4523b, 0x7faec4, 0xf0d69c, 0x8cc2a3, 0xe0a28d],
    };
    const signsByCity = {
      krakow: ['OBWARZANKI', 'ŻABKA', 'PIEROGARNIA', 'KAWIARNIA'],
      wroclaw: ['ŻABKA', 'PIWNICA', 'KRASNALE', 'PIEKARNIA'],
      torun: ['PIERNIKI', 'ŻABKA', 'ANTYKWARIAT', 'KAWIARNIA'],
      gdansk: ['BURSZTYN', 'ŻABKA', 'PIEROGARNIA', 'KAWIARNIA'],
    };
    const cols = palettes[this.cityId] || palettes.krakow;
    const signs = signsByCity[this.cityId] || signsByCity.krakow;

    const blocks = [
      { x: 35, z: -80, w: 20, d: 15, h: 12 },
      { x: -102, z: -80, w: 20, d: 15, h: 13 },
      { x: 35, z: 136, w: 20, d: 15, h: 11 },
      { x: -102, z: 136, w: 20, d: 15, h: 12 },
      { x: -102, z: -145, w: 22, d: 14, h: 13 },
      { x: 35, z: -145, w: 22, d: 14, h: 11 },
      { x: 105, z: -145, w: 20, d: 14, h: 12 },
    ];

    blocks.forEach((b, i) => {
      const g = new THREE.Group();
      const baseCol = cols[i % cols.length];
      addBox(g, b.w, b.h, b.d, b.x, b.h / 2, b.z, getKamienicaMaterial(baseCol, { repeatX: 1, repeatY: 1 }));
      addBox(g, b.w + 0.8, 1.4, b.d + 0.8, b.x, b.h + 0.7, b.z, 0x8a3829);
      const sg = signs[i % signs.length];
      const bg = sg === 'ŻABKA' ? '#0a6c34' : '#24292e';
      const fg = sg === 'ŻABKA' ? '#a5f041' : '#ffd026';
      this.addSignBoard(g, sg, bg, fg, 9.0, 1.8, b.x, 3.8, b.z + b.d / 2 + 0.16);
      this.root.add(g);
      this.addAABB(b.x, b.z, b.w + 0.6, b.d + 0.6, 'building');
    });
  }

  buildBiedronka() {
    const bx = 105;
    const bz = 136;
    const g = new THREE.Group();
    addBox(g, 24, 6.2, 16, bx, 3.1, bz, 0xf2c900);
    addBox(g, 24.8, 1.4, 16.8, bx, 6.7, bz, 0xd42b2b);
    this.addSignBoard(g, 'BIEDRONKA', '#e01b24', '#ffd400', 12.5, 2.2, bx, 4.9, bz + 8.18);
    this.addSignBoard(g, 'BIEDRONKA', '#e01b24', '#ffd400', 12.5, 2.2, bx, 4.9, bz - 8.18, Math.PI);
    this.root.add(g);
    this.addAABB(bx, bz, 25, 17, 'biedronka');
  }

  buildPerimeter() {
    this.addAABB(0, -162, 390, 3, 'perimeter');
    this.addAABB(0, 192, 390, 3, 'perimeter');
    this.addAABB(-182, 16, 3, 360, 'perimeter');
    this.addAABB(182, 16, 3, 360, 'perimeter');

    // Real roadworks barricades at every outer road exit so borders look authentic from player's view!
    for (const r of this.cfg.roadsNS) {
      this.buildRoadworksGate(r.x, -160, r.width + 2, 0, 'ROBOTY DROGOWE');
      this.buildRoadworksGate(r.x, 190, r.width + 2, Math.PI, 'OBJAZD');
    }
    for (const r of this.cfg.roadsEW) {
      this.buildRoadworksGate(-180, r.z, r.width + 2, Math.PI / 2, 'ROBOTY DROGOWE');
      this.buildRoadworksGate(180, r.z, r.width + 2, -Math.PI / 2, 'OBJAZD');
    }
  }

  buildRoadworksGate(cx, cz, width, rotY = 0, label = 'ROBOTY DROGOWE') {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    g.rotation.y = rotY;
    const count = Math.max(2, Math.round(width / 5.2));
    for (let i = 0; i < count; i++) {
      const x = -width / 2 + 2.6 + (i * (width - 5.2)) / Math.max(1, count - 1);
      addBox(g, 3.8, 0.42, 0.26, x, 1.25, 0, i % 2 === 0 ? 0xf5f5f5 : 0xd42b2b);
      addBox(g, 3.8, 0.42, 0.26, x, 0.72, 0, i % 2 === 0 ? 0xd42b2b : 0xf5f5f5);
      addBox(g, 0.2, 1.4, 0.2, x - 1.5, 0.7, 0, 0x3b4048);
      addBox(g, 0.2, 1.4, 0.2, x + 1.5, 0.7, 0, 0x3b4048);
      const beaconMat = stdMat(0xff9f1a, { emissive: 0xff7b00, emissiveIntensity: 1.5 });
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 0.45), beaconMat);
      b.position.set(x, 1.72, 0);
      g.add(b);
      this.workBeacons.push(beaconMat);
    }
    this.addSignBoard(g, label, '#1a202c', '#ffd026', 8.5, 1.7, 0, 2.55, 0);
    this.root.add(g);
    return g;
  }

  buildZoneGates() {
    const specs = [
      { zone: 2, cx: 96, cz: 16, w: 22, rot: Math.PI / 2 },
      { zone: 2, cx: 96, cz: 112, w: 18, rot: Math.PI / 2 },
      { zone: 3, cx: -96, cz: 16, w: 22, rot: Math.PI / 2 },
      { zone: 3, cx: -96, cz: 112, w: 18, rot: Math.PI / 2 },
      { zone: 4, cx: 0, cz: -84, w: 20, rot: 0 },
      { zone: 4, cx: 0, cz: 146, w: 20, rot: 0 },
    ];
    for (const s of specs) {
      const group = this.buildRoadworksGate(s.cx, s.cz, s.w, s.rot, 'WKRÓTCE OTWARTE');
      const isNS = s.rot !== 0;
      const collider = {
        minX: s.cx - (isNS ? 1.5 : s.w / 2),
        maxX: s.cx + (isNS ? 1.5 : s.w / 2),
        minZ: s.cz - (isNS ? s.w / 2 : 1.5),
        maxZ: s.cz + (isNS ? s.w / 2 : 1.5),
        kind: 'zone_gate',
        active: true,
      };
      this.colliders.push(collider);
      this.zoneGates.push({ ...s, group, collider, open: false, anim: 0 });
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
      zg.group.position.y = 0;
      zg.group.visible = true;
    }
  }

  spawnProp(kind, x, z, rotY = 0, r = 0.9) {
    const mesh = createPropMesh(kind);
    mesh.position.set(x, 0, z);
    mesh.rotation.y = rotY;
    this.root.add(mesh);
    this.props.push({
      mesh, kind, x, z, origX: x, origZ: z, origRotY: rotY, r,
      alive: true, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, life: 0,
    });
  }

  buildStreetProps() {
    const spots = [
      [-14, 100], [14, 100], [-14, 42], [14, 42],
      [-52, 2], [52, 2], [-52, 30], [52, 30],
      [-14, -32], [14, -32], [56, 128], [-56, 128],
    ];
    spots.forEach(([x, z], i) => {
      this.spawnProp(i % 3 === 0 ? 'tree' : i % 3 === 1 ? 'lamp' : 'bench', x, z, 0, i % 3 === 0 ? 1.1 : 0.7);
    });
  }

  resetProps() {
    for (const p of this.props) {
      p.alive = true;
      p.life = 0;
      p.x = p.origX;
      p.z = p.origZ;
      p.vx = p.vy = p.vz = 0;
      p.rx = p.ry = p.rz = 0;
      p.mesh.position.set(p.origX, 0, p.origZ);
      p.mesh.rotation.set(0, p.origRotY, 0);
      p.mesh.visible = true;
    }
  }

  update(dt, time) {
    // Animate flowing river current
    if (this.waterTex) {
      this.waterTex.offset.x -= dt * 0.085;
      this.waterTex.offset.y = Math.sin(time * 0.6) * 0.018;
    }
    // Pulse roadworks beacons
    const pulse = 0.8 + 0.9 * Math.sin(time * 8);
    for (const m of this.workBeacons) m.emissiveIntensity = pulse;
    // Sink newly opened zone gates smoothly underground
    for (const zg of this.zoneGates) {
      if (zg.open && zg.anim < 1) {
        zg.anim = Math.min(1, zg.anim + dt * 1.5);
        zg.group.position.y = -zg.anim * 4.5;
        if (zg.anim >= 1) zg.group.visible = false;
      }
    }
    // Animate smashed props flying
    for (const p of this.props) {
      if (p.alive || p.life <= 0) continue;
      p.life -= dt;
      p.vy -= 26 * dt;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.mesh.position.x = p.x;
      p.mesh.position.y = Math.max(0, p.mesh.position.y + p.vy * dt);
      p.mesh.position.z = p.z;
      if (p.mesh.position.y <= 0 && p.vy < 0) p.vy = -p.vy * 0.35;
      p.mesh.rotation.x += p.rx * dt;
      p.mesh.rotation.y += p.ry * dt;
      p.mesh.rotation.z += p.rz * dt;
      if (p.life <= 0) p.mesh.visible = false;
    }
  }
}
