import * as THREE from '../libs/three.module.js';
import { WORLD, ROADS_NS, ROADS_EW, ROUNDABOUTS, BRIDGE, COLORS } from './constants.js?v=7';
import { addBox, stdMat, createSignTexture, createPropMesh } from './models.js?v=7';
import {
  getKamienicaMaterial,
  getMDMMaterial,
  getPKiNMaterial,
  getGlassTowerMaterial,
  getRotundaGlassMaterial,
  getNovotelMaterial,
  getShopArcadeMaterial,
  getPlazaTileMaterial,
  getAsphaltMaterial,
} from './textures.js?v=7';

export class WarsawWorld {
  constructor(scene) {
    this.parentScene = scene;
    this.scene = new THREE.Group();
    this.parentScene.add(this.scene);
    this.colliders = []; // Static AABB: { minX, maxX, minZ, maxZ, kind }
    this.circleColliders = []; // Static Circle: { x, z, r, kind }
    this.props = []; // Smashable props: { mesh, x, z, r, alive, vx, vy, vz, rx, ry, rz, kind, life }
    this.waterMeshes = [];
    this.beaconMesh = null;
    this.workBeacons = [];
    this.zoneGates = []; // Dynamic unlockable street roadworks gates!
    this.fountainDrops = [];

    this.buildGroundAndRoads();
    this.buildRiverAndBridge();
    this.buildRoundabouts();
    this.buildPKiN();
    this.buildRotunda();
    this.buildPatelnia();
    this.buildDworzecCentralny();
    this.buildZloteTarasy();
    this.buildNovotel();
    this.buildParkSwietokrzyski();
    this.buildWolaSkyscrapers();
    this.buildKamieniceDistricts();
    this.buildBiedronka();
    this.buildMDMSouth();
    this.buildPerimeterAndBackdrop();
    this.buildZoneGates();
    this.buildStreetProps();
  }

  dispose() {
    this.parentScene.remove(this.scene);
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
    // Base city sidewalk/ground slab (west of river) with subtle Warsaw stone paving tiles
    const groundW = WORLD.RIVER_START_X - (-320);
    const groundD = 620;
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(groundW, 1, groundD),
      getPlazaTileMaterial(COLORS.sidewalk, 28, 32)
    );
    base.position.set(-320 + groundW / 2, -0.5, 15);
    base.receiveShadow = true;
    this.scene.add(base);

    // East bank across Wisła (Praga green shore backdrop!)
    const eastW = 140;
    const eastBank = new THREE.Mesh(
      new THREE.BoxGeometry(eastW, 1.2, groundD),
      stdMat(COLORS.grass, { roughness: 0.95 })
    );
    eastBank.position.set(WORLD.RIVER_END_X + eastW / 2, -0.4, 15);
    eastBank.receiveShadow = true;
    this.scene.add(eastBank);

    // Distant Praga backdrop buildings with real kamienica window textures
    const pragaColors = [0xd4b59a, 0xc8a48c, 0xb8b2a6, 0x8ea3b0, 0xd8c3aa];
    for (let z = -190; z <= 220; z += 36) {
      if (Math.abs(z - BRIDGE.z) < 28) continue;
      const h = 9 + ((Math.abs(z * 13) % 10));
      addBox(
        this.scene,
        20,
        h,
        22,
        WORLD.RIVER_END_X + 34 + (Math.abs(z * 7) % 18),
        h / 2,
        z,
        getKamienicaMaterial(pragaColors[Math.abs(z) % pragaColors.length], { repeatX: 1, repeatY: 1, seed: Math.abs(z) }),
        { castShadow: false }
      );
    }

    // Plac Defilad grand open granite slab plaza (top = 0.04)
    const plaza = new THREE.Mesh(
      new THREE.BoxGeometry(48, 0.08, 92),
      getPlazaTileMaterial(COLORS.plaza, 8, 16)
    );
    plaza.position.set(-36, 0.0, 2);
    plaza.receiveShadow = true;
    this.scene.add(plaza);

    // Decorative plaza granite stripes (top = 0.055)
    for (let z = -34; z <= 42; z += 12) {
      addBox(this.scene, 44, 0.03, 1.1, -36, 0.04, z, COLORS.plazaAccent, { castShadow: false });
    }

    // North-South Asphalt Roads — strictly separated Y layers (zero z-fighting!)
    const roadMat = getAsphaltMaterial(1, 14);
    const markMat = stdMat(COLORS.laneMark, { roughness: 0.7 });
    const railMat = stdMat(COLORS.tramTrack, { roughness: 0.4, metalness: 0.6 });

    for (const r of ROADS_NS) {
      const len = r.maxZ - r.minZ;
      const cz = (r.minZ + r.maxZ) / 2;
      const road = new THREE.Mesh(new THREE.BoxGeometry(r.width, 0.08, len), roadMat);
      road.position.set(r.x, 0.04, cz); // top = 0.08
      road.receiveShadow = true;
      this.scene.add(road);

      // Dashed lane dividers
      if (r.tram) {
        // Tramway central bed + 2 pairs of steel rails
        addBox(this.scene, 7.6, 0.08, len, r.x, 0.14, cz, 0x52565b, { castShadow: false }); // top = 0.18
        for (const offset of [-2.4, -1.0, 1.0, 2.4]) {
          addBox(this.scene, 0.16, 0.06, len, r.x + offset, 0.18, cz, railMat, { castShadow: false }); // top = 0.21
        }
        // Dashed lines on outer lanes (skip intersections & roundabouts)
        for (let z = r.minZ + 6; z < r.maxZ - 6; z += 10) {
          if (Math.hypot(0, z - 60) < 34) continue;
          if (ROADS_EW.some((ew) => Math.abs(z - ew.z) < ew.width * 0.95)) continue;
          addBox(this.scene, 0.35, 0.04, 4.5, r.x - 8.8, 0.15, z, markMat, { castShadow: false }); // top = 0.17
          addBox(this.scene, 0.35, 0.04, 4.5, r.x + 8.8, 0.15, z, markMat, { castShadow: false });
        }
      } else {
        for (let z = r.minZ + 6; z < r.maxZ - 6; z += 10) {
          if (ROADS_EW.some((ew) => Math.abs(z - ew.z) < ew.width * 0.95)) continue;
          addBox(this.scene, 0.35, 0.04, 4.5, r.x, 0.15, z, markMat, { castShadow: false });
        }
      }
    }

    // East-West Asphalt Roads (top = 0.12 — cleanly +0.04 above N-S road!)
    const ewRoadMat = getAsphaltMaterial(14, 1);
    for (const r of ROADS_EW) {
      const len = r.maxX - r.minX;
      const cx = (r.minX + r.maxX) / 2;
      const road = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, r.width), ewRoadMat);
      road.position.set(cx, 0.08, r.z); // top = 0.12
      road.receiveShadow = true;
      this.scene.add(road);

      if (r.tram) {
        addBox(this.scene, Math.min(len, 415), 0.08, 7.6, -12, 0.144, r.z, 0x52565b, { castShadow: false }); // top = 0.184
        for (const offset of [-2.4, -1.0, 1.0, 2.4]) {
          addBox(this.scene, Math.min(len, 415), 0.06, 0.16, -12, 0.182, r.z + offset, railMat, { castShadow: false }); // top = 0.212
        }
        for (let x = r.minX + 6; x < r.maxX - 6; x += 10) {
          if (Math.hypot(x - 0, 0) < 34 || Math.hypot(x - 135, 0) < 28) continue;
          if (ROADS_NS.some((ns) => Math.abs(x - ns.x) < ns.width * 0.95)) continue;
          addBox(this.scene, 4.5, 0.04, 0.35, x, 0.15, r.z - 8.8, markMat, { castShadow: false });
          addBox(this.scene, 4.5, 0.04, 0.35, x, 0.15, r.z + 8.8, markMat, { castShadow: false });
        }
      } else {
        for (let x = r.minX + 6; x < r.maxX - 6; x += 10) {
          if (ROADS_NS.some((ns) => Math.abs(x - ns.x) < ns.width * 0.95)) continue;
          addBox(this.scene, 4.5, 0.04, 0.35, x, 0.15, r.z, markMat, { castShadow: false });
        }
      }
    }

    // Zebra crosswalks cleanly above road asphalt (top = 0.175)
    for (const ns of ROADS_NS) {
      for (const ew of ROADS_EW) {
        if ((ns.x === 0 && ew.z === 60) || (ns.x === 135 && ew.z === 60)) continue;
        const stripeOffsets = [-ew.width / 2 + 2.2, ew.width / 2 - 2.2];
        for (const so of stripeOffsets) {
          for (let sx = -ns.width / 2 + 2; sx <= ns.width / 2 - 2; sx += 2.6) {
            addBox(this.scene, 1.2, 0.04, 3.0, ns.x + sx, 0.155, ew.z + so * 1.45, markMat, { castShadow: false });
          }
        }
      }
    }
  }

  buildRiverAndBridge() {
    const riverW = WORLD.RIVER_END_X - WORLD.RIVER_START_X;
    const riverCX = (WORLD.RIVER_START_X + WORLD.RIVER_END_X) / 2;

    // Riverbed water surface
    const waterMat = new THREE.MeshStandardMaterial({
      color: COLORS.water,
      roughness: 0.28,
      metalness: 0.2,
      flatShading: true,
    });
    const water = new THREE.Mesh(new THREE.BoxGeometry(riverW + 4, 0.6, 620), waterMat);
    water.position.set(riverCX, -1.65, 15);
    water.receiveShadow = true;
    this.scene.add(water);

    // Animated light ripple strips
    const rippleMat = stdMat(COLORS.waterLight, { roughness: 0.25, transparent: true, opacity: 0.55 });
    for (let i = 0; i < 18; i++) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(2.2 + (i % 3) * 1.4, 0.1, 16 + (i % 4) * 8), rippleMat);
      strip.position.set(
        WORLD.RIVER_START_X + 8 + ((i * 19) % (riverW - 14)),
        -1.32,
        -220 + ((i * 37) % 460)
      );
      this.scene.add(strip);
      this.waterMeshes.push(strip);
    }

    // Bulwary Wiślane stepped concrete quay + FULL safety guardrails along West bank (safe beginner city!)
    addBox(this.scene, 10, 0.55, 620, WORLD.RIVER_START_X - 5, -0.25, 15, 0xd4cbb8, { castShadow: false });
    const bridgeNorthEnd = BRIDGE.z - BRIDGE.width / 2 - 2;
    const bridgeSouthStart = BRIDGE.z + BRIDGE.width / 2 + 2;
    // North quay wall & steel rail
    const nLen = bridgeNorthEnd - (-210);
    const nCZ = -210 + nLen / 2;
    addBox(this.scene, 1.3, 1.45, nLen, WORLD.RIVER_START_X - 0.8, 0.72, nCZ, 0xd2cab9);
    addBox(this.scene, 1.5, 0.28, nLen, WORLD.RIVER_START_X - 0.8, 1.52, nCZ, 0x3f4752);
    this.addAABB(WORLD.RIVER_START_X - 0.8, nCZ, 1.9, nLen, 'bridge_rail');
    // South quay wall & steel rail
    const sLen = 250 - bridgeSouthStart;
    const sCZ = bridgeSouthStart + sLen / 2;
    addBox(this.scene, 1.3, 1.45, sLen, WORLD.RIVER_START_X - 0.8, 0.72, sCZ, 0xd2cab9);
    addBox(this.scene, 1.5, 0.28, sLen, WORLD.RIVER_START_X - 0.8, 1.52, sCZ, 0x3f4752);
    this.addAABB(WORLD.RIVER_START_X - 0.8, sCZ, 1.9, sLen, 'bridge_rail');
    // Sandy riverside beach strips (Plaża nad Wisłą feel)
    addBox(this.scene, 6, 0.4, 65, WORLD.RIVER_START_X - 1.5, -1.1, -20, COLORS.sand, { castShadow: false });
    addBox(this.scene, 6, 0.4, 60, WORLD.RIVER_START_X - 1.5, -1.1, 160, COLORS.sand, { castShadow: false });

    // Most Poniatowskiego bridge crossing the Wisła at Z = 60 (strictly separated above E-W road top 0.12)
    const bLen = BRIDGE.maxX - BRIDGE.minX + 10;
    const bCX = (BRIDGE.minX + BRIDGE.maxX) / 2;
    addBox(this.scene, bLen, 1.4, BRIDGE.width + 2, bCX, -0.68, BRIDGE.z, 0xb8a992);
    addBox(this.scene, bLen, 0.08, BRIDGE.width - 2, bCX, 0.10, BRIDGE.z, COLORS.asphalt, { castShadow: false }); // top = 0.14

    // Bridge iconic stone railings + viaduct turrets
    for (const side of [-1, 1]) {
      const rz = BRIDGE.z + side * (BRIDGE.width / 2 + 0.6);
      addBox(this.scene, bLen, 1.4, 1.2, bCX, 0.72, rz, 0xd8cab2);
      // Iconic neo-Renaissance bridge towers on West bank
      addBox(this.scene, 4.4, 18, 4.4, WORLD.RIVER_START_X + 2, 9, rz + side * 1.4, 0xd7c7ad);
      addBox(this.scene, 5.2, 2.2, 5.2, WORLD.RIVER_START_X + 2, 18.6, rz + side * 1.4, 0x8d8272);
      addBox(this.scene, 3.0, 4.5, 3.0, WORLD.RIVER_START_X + 2, 21.8, rz + side * 1.4, 0x5d7a74);
      // East bank matching towers
      addBox(this.scene, 4.4, 18, 4.4, WORLD.RIVER_END_X - 2, 9, rz + side * 1.4, 0xd7c7ad);
      addBox(this.scene, 5.2, 2.2, 5.2, WORLD.RIVER_END_X - 2, 18.6, rz + side * 1.4, 0x8d8272);
      addBox(this.scene, 3.0, 4.5, 3.0, WORLD.RIVER_END_X - 2, 21.8, rz + side * 1.4, 0x5d7a74);

      // Bridge guard collider so cars stay safely on bridge
      this.addAABB(bCX, rz, bLen, 1.6, 'bridge_rail');
    }

    // Bridge piers in river
    for (const px of [232, 256]) {
      addBox(this.scene, 4.8, 3.5, BRIDGE.width + 6, px, -2.0, BRIDGE.z, 0x9b8e7b, { castShadow: false });
    }
  }

  buildRoundabouts() {
    for (const rb of ROUNDABOUTS) {
      // Wide circular asphalt ring (top = 0.14 — cleanly above E-W road 0.12)
      const roadRing = new THREE.Mesh(
        new THREE.CylinderGeometry(rb.outerRadius, rb.outerRadius, 0.08, 32),
        stdMat(COLORS.asphalt, { roughness: 0.88 })
      );
      roadRing.position.set(rb.x, 0.10, rb.z);
      roadRing.receiveShadow = true;
      this.scene.add(roadRing);

      // Dashed white circle lane line (top = 0.174 — cleanly above asphalt 0.140)
      const midR = (rb.outerRadius + rb.innerRadius) / 2;
      const segs = 20;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const m = new THREE.Mesh(
          new THREE.BoxGeometry(0.35, 0.04, 3.2),
          stdMat(COLORS.laneMark, { roughness: 0.7 })
        );
        m.position.set(rb.x + Math.sin(a) * midR, 0.154, rb.z + Math.cos(a) * midR);
        m.rotation.y = a + Math.PI / 2;
        this.scene.add(m);
      }

      // Inner curb island (flat & sleek so cars can jump straight across!)
      const isDmow = rb.id === 'dmowskiego';
      const curb = new THREE.Mesh(
        new THREE.CylinderGeometry(rb.innerRadius, rb.innerRadius + 0.4, isDmow ? 0.08 : 0.42, 24),
        stdMat(COLORS.curb, { roughness: 0.85 })
      );
      curb.position.set(rb.x, isDmow ? 0.112 : 0.21, rb.z); // dmow top = 0.152
      curb.receiveShadow = true;
      this.scene.add(curb);

      const grass = new THREE.Mesh(
        new THREE.CylinderGeometry(rb.innerRadius - 0.9, rb.innerRadius - 0.9, isDmow ? 0.08 : 0.46, 24),
        stdMat(COLORS.grass, { roughness: 0.9 })
      );
      grass.position.set(rb.x, isDmow ? 0.124 : 0.23, rb.z); // dmow top = 0.164
      grass.receiveShadow = true;
      this.scene.add(grass);

      if (isDmow) {
        // Rondo Dmowskiego red quadrant border strictly BELOW tramway crossing (ZERO z-fighting!)
        const flowers = new THREE.Mesh(
          new THREE.CylinderGeometry(7.2, 7.2, 0.08, 24),
          stdMat(0xd42b2b, { roughness: 0.8 })
        );
        flowers.position.set(rb.x, 0.136, rb.z); // top = 0.176
        this.scene.add(flowers);

        // Continuous flush tram bed & gleaming steel rails with strict Y separation (no flicker!)
        const railMat = stdMat(COLORS.tramTrack, { roughness: 0.4, metalness: 0.65 });
        const crossLen = rb.outerRadius * 2;
        addBox(this.scene, 7.6, 0.08, crossLen, rb.x, 0.156, rb.z, 0x52565b, { castShadow: false }); // N-S top = 0.196
        addBox(this.scene, crossLen, 0.08, 7.6, rb.x, 0.164, rb.z, 0x52565b, { castShadow: false }); // E-W top = 0.204
        // Crisp solid square tram crossing plate right over the center (top = 0.208)
        addBox(this.scene, 7.8, 0.04, 7.8, rb.x, 0.188, rb.z, 0x4b4f55, { castShadow: false });
        for (const off of [-2.4, -1.0, 1.0, 2.4]) {
          addBox(this.scene, 0.18, 0.04, crossLen, rb.x + off, 0.196, rb.z, railMat, { castShadow: false }); // N-S top = 0.216
          addBox(this.scene, crossLen, 0.04, 0.18, rb.x, 0.202, rb.z + off, railMat, { castShadow: false }); // E-W top = 0.222
        }
        // No solid center collider: players can naturally cut/jump straight across Rondo Dmowskiego!
      } else if (rb.id === 'de_gaulle') {
        // ICONIC WARSAW PALMA ON RONDO DE GAULLE'A!
        const palmGroup = new THREE.Group();
        palmGroup.position.set(rb.x, 0.65, rb.z);
        // Slightly curved trunk built from stacked voxel segments
        const trunkColors = [0x8b6240, 0x7a5435, 0x8b6240];
        for (let i = 0; i < 11; i++) {
          const bend = Math.pow(i / 10, 1.8) * 2.1;
          const w = 1.65 - i * 0.06;
          addBox(palmGroup, w, 1.45, w, bend, i * 1.32 + 0.7, -bend * 0.3, trunkColors[i % 3]);
        }
        // Lush fanning palm fronds
        const topX = 2.1;
        const topY = 15.2;
        const topZ = -0.63;
        for (let f = 0; f < 10; f++) {
          const angle = (f / 10) * Math.PI * 2;
          const frond = new THREE.Group();
          frond.position.set(topX, topY, topZ);
          frond.rotation.y = angle;
          addBox(frond, 1.35, 0.4, 4.4, 0, 0.6, 2.2, 0x3b8c32);
          addBox(frond, 1.15, 0.36, 3.8, 0, -0.35, 5.4, 0x4ea641);
          addBox(frond, 0.85, 0.3, 2.6, 0, -1.5, 7.6, 0x5dbb4e);
          palmGroup.add(frond);
        }
        this.scene.add(palmGroup);
        // Only the palm trunk itself is solid — players can jump/cut across the grassy island!
        this.addCircleCollider(rb.x + 0.3, rb.z, 2.1, 'palm');
      }
    }
  }

  buildPKiN() {
    // Pałac Kultury i Nauki — centered on Plac Defilad!
    const g = new THREE.Group();
    const px = -36;
    const pz = -6;
    g.position.set(px, 0, pz);

    const pkinMatMain = getPKiNMaterial(2, 2);
    const pkinMatShaft = getPKiNMaterial(1, 2);

    // Wide stepped podium base with granite balustrade trim
    addBox(g, 37.6, 1.4, 37.6, 0, 0.7, 0, COLORS.pkinDark);
    addBox(g, 36, 4.0, 36, 0, 2.8, 0, COLORS.pkinStone);
    addBox(g, 34, 8.8, 34, 0, 9.0, 0, pkinMatMain);
    addBox(g, 35.2, 1.1, 35.2, 0, 13.6, 0, COLORS.pkinLight);

    // Corner wing pavilions (signature cross-plan silhouette!)
    const wings = [
      [-14, -14], [14, -14], [-14, 14], [14, 14],
    ];
    for (const [wx, wz] of wings) {
      addBox(g, 9.5, 21, 9.5, wx, 10.5, wz, pkinMatShaft);
      addBox(g, 10.6, 1.4, 10.6, wx, 21.4, wz, COLORS.pkinLight);
      // Corner rooftop stone pinnacles
      for (const [ox, oz] of [[-4.2, -4.2], [4.2, -4.2], [-4.2, 4.2], [4.2, 4.2]]) {
        addBox(g, 1.1, 2.2, 1.1, wx + ox, 23.1, wz + oz, COLORS.pkinLight, { castShadow: false });
      }
      addBox(g, 6.2, 5.5, 6.2, wx, 24.4, wz, COLORS.pkinDark);
      addBox(g, 3.2, 3.5, 3.2, wx, 28.5, wz, COLORS.pkinLight);
      addBox(g, 0.8, 4.5, 0.8, wx, 32, wz, COLORS.pkinTrim);
    }

    // Grand colonnaded entrance porticoes (east facing Marszałkowska & south facing Jerozolimskie)
    for (const side of ['east', 'south']) {
      if (side === 'east') {
        addBox(g, 5.2, 12.2, 16, 18.4, 6.1, 0, COLORS.pkinLight);
        addBox(g, 5.6, 1.6, 17, 18.4, 12.6, 0, COLORS.pkinDark);
        for (let cz = -6; cz <= 6; cz += 4) {
          addBox(g, 1.3, 10.2, 1.3, 20.6, 5.1, cz, 0xeee4d2);
        }
        // Warm glowing grand doorway recess
        addBox(g, 0.6, 6.5, 11.5, 19.6, 3.4, 0, stdMat(0xffd27d, { emissive: 0xffb347, emissiveIntensity: 0.45 }), { castShadow: false });
      } else {
        addBox(g, 16, 12.2, 5.2, 0, 6.1, 18.4, COLORS.pkinLight);
        addBox(g, 17, 1.6, 5.6, 0, 12.6, 18.4, COLORS.pkinDark);
        for (let cx = -6; cx <= 6; cx += 4) {
          addBox(g, 1.3, 10.2, 1.3, cx, 5.1, 20.6, 0xeee4d2);
        }
        addBox(g, 11.5, 6.5, 0.6, 0, 3.4, 19.6, stdMat(0xffd27d, { emissive: 0xffb347, emissiveIntensity: 0.45 }), { castShadow: false });
      }
    }

    // Mid-level body with textured limestone bays & vertical pilasters
    addBox(g, 24, 24, 24, 0, 24, 0, pkinMatMain);
    for (let i = -10; i <= 10; i += 5) {
      addBox(g, 1.15, 24.4, 24.9, i, 24, 0, COLORS.pkinLight, { castShadow: false });
      addBox(g, 24.9, 24.4, 1.15, 0, 24, i, COLORS.pkinLight, { castShadow: false });
    }
    // Ornate terrace balustrade
    addBox(g, 25.4, 1.8, 25.4, 0, 36.2, 0, COLORS.pkinLight);

    // Upper tower shaft
    addBox(g, 16.5, 22, 16.5, 0, 47, 0, pkinMatShaft);
    for (let i = -6.5; i <= 6.5; i += 6.5) {
      addBox(g, 1.0, 22.4, 17.2, i, 47, 0, COLORS.pkinLight, { castShadow: false });
      addBox(g, 17.2, 22.4, 1.0, 0, 47, i, COLORS.pkinLight, { castShadow: false });
    }
    // Tiered crown with attic crenellations
    addBox(g, 17.8, 1.7, 17.8, 0, 58.6, 0, COLORS.pkinDark);
    for (let c = -7.5; c <= 7.5; c += 3) {
      addBox(g, 1.2, 2.2, 1.2, c, 60.4, 8.2, COLORS.pkinLight, { castShadow: false });
      addBox(g, 1.2, 2.2, 1.2, c, 60.4, -8.2, COLORS.pkinLight, { castShadow: false });
      addBox(g, 1.2, 2.2, 1.2, 8.2, 60.4, c, COLORS.pkinLight, { castShadow: false });
      addBox(g, 1.2, 2.2, 1.2, -8.2, 60.4, c, COLORS.pkinLight, { castShadow: false });
    }

    addBox(g, 13, 9, 13, 0, 62.5, 0, COLORS.pkinLight);

    // ICONIC 4-SIDED MILLENNIUM CLOCK!
    const clockTex = (() => {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff9df';
      ctx.beginPath();
      ctx.arc(64, 64, 58, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#3c352c';
      ctx.lineWidth = 8;
      ctx.stroke();
      // Hands showing ~13:10
      ctx.strokeStyle = '#1f1b16';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(64, 64);
      ctx.lineTo(86, 78);
      ctx.stroke();
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(64, 64);
      ctx.lineTo(88, 36);
      ctx.stroke();
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })();
    const clockMat = new THREE.MeshStandardMaterial({
      map: clockTex,
      emissive: 0xffe8a0,
      emissiveIntensity: 0.45,
      roughness: 0.3,
    });
    const clockOffsets = [
      [0, 63, 6.65, 0],
      [0, 63, -6.65, Math.PI],
      [6.65, 63, 0, Math.PI / 2],
      [-6.65, 63, 0, -Math.PI / 2],
    ];
    for (const [cx, cy, cz, ry] of clockOffsets) {
      const face = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 5.2), clockMat);
      face.position.set(cx, cy, cz);
      face.rotation.y = ry;
      face.scale.y = 1 / 0.52; // keep clock faces perfectly circular after tower height scaling!
      g.add(face);
    }

    // Upper tapered lantern & spire
    addBox(g, 9.2, 8.5, 9.2, 0, 71.2, 0, COLORS.pkinStone);
    addBox(g, 5.6, 8.5, 5.6, 0, 79.5, 0, COLORS.pkinLight);
    addBox(g, 2.8, 7.5, 2.8, 0, 87.2, 0, COLORS.pkinDark);
    addBox(g, 0.9, 13, 0.9, 0, 96.5, 0, 0x8e8372);

    // Blinking red aviation beacon at very top!
    this.beaconMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 2.5, 1.4),
      new THREE.MeshBasicMaterial({ color: 0xff2222 })
    );
    this.beaconMesh.position.set(0, 103.5, 0);
    g.add(this.beaconMesh);

    // Smashy-Road-friendly proportion: keeps PKiN tall & unmistakable without obscuring gameplay!
    g.scale.set(1, 0.52, 1);

    this.scene.add(g);

    // Collider sized tightly to main base so players can drift right around the plaza!
    this.addAABB(px, pz, 37, 37, 'pkin');
  }

  buildRotunda() {
    // Iconic Rotunda PKO on NE corner of Rondo Dmowskiego!
    const rx = 36;
    const rz = 30;
    const g = new THREE.Group();
    g.position.set(rx, 0, rz);

    // White elevated base
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(11.6, 12, 1.6, 24),
      stdMat(0xebeef0, { roughness: 0.7 })
    );
    base.position.y = 0.8;
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);

    // Cylindrical glass pavilion wall with geometric curtain-wall texture
    const glass = new THREE.Mesh(
      new THREE.CylinderGeometry(10.6, 10.6, 5.4, 24),
      getRotundaGlassMaterial()
    );
    glass.position.y = 4.2;
    glass.castShadow = true;
    g.add(glass);

    // Dark vertical glass ribs
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const rib = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 5.6, 0.55),
        stdMat(0x2a363b)
      );
      rib.position.set(Math.sin(a) * 10.75, 4.2, Math.cos(a) * 10.75);
      rib.rotation.y = a;
      g.add(rib);
    }

    // Iconic corrugated dark-teal/silver crown roof
    const crown = new THREE.Mesh(
      new THREE.CylinderGeometry(11.4, 11.4, 1.8, 24),
      stdMat(COLORS.rotundaRoof, { roughness: 0.45, metalness: 0.4 })
    );
    crown.position.y = 7.7;
    crown.castShadow = true;
    g.add(crown);

    // Sawtooth crown rim fins
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const fin = new THREE.Mesh(
        new THREE.BoxGeometry(0.85, 2.1, 0.45),
        stdMat(0x889ea1)
      );
      fin.position.set(Math.sin(a) * 11.55, 7.8, Math.cos(a) * 11.55);
      fin.rotation.y = a;
      g.add(fin);
    }

    // PKO sign band
    const pkoTex = createSignTexture('ROTUNDA PKO', '#1f3640', '#ffffff', {
      width: 256,
      height: 52,
      font: '900 30px system-ui, sans-serif',
    });
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(10.5, 2.0, 0.4),
      new THREE.MeshBasicMaterial({ map: pkoTex })
    );
    sign.position.set(-7.6, 9.2, 7.6);
    sign.rotation.y = -Math.PI / 4;
    g.add(sign);

    this.scene.add(g);
    this.addCircleCollider(rx, rz, 12.0, 'rotunda');
  }

  buildPatelnia() {
    // Sunken plaza "Patelnia" / Metro Centrum on NW side of Rondo Dmowskiego
    const px = -24;
    const pz = 34;
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(7.2, 7.5, 0.65, 20),
      stdMat(0xc5bdb0)
    );
    rim.position.set(px, 0.32, pz);
    this.scene.add(rim);

    const pit = new THREE.Mesh(
      new THREE.CylinderGeometry(5.6, 5.6, 0.72, 20),
      stdMat(0x7c7974)
    );
    pit.position.set(px, 0.34, pz);
    this.scene.add(pit);

    // Classic red/white metro stair cover arch
    addBox(this.scene, 4.2, 2.4, 2.8, px, 1.3, pz - 4.2, 0xd42b2b);
    this.addCircleCollider(px, pz, 6.2, 'patelnia');
  }

  buildDworzecCentralny() {
    // Dworzec Centralny (west of Emilii Plater, north of Al. Jerozolimskie)
    const dx = -89;
    const dz = 25;
    const g = new THREE.Group();
    g.position.set(dx, 0, dz);

    // Glass hall body with glowing modern curtain-wall texture
    addBox(g, 28, 6.8, 32, 0, 3.4, 0, getGlassTowerMaterial(0x5288a3, 2, 1));
    // Warm entrance canopy apron facing Al. Jerozolimskie
    addBox(g, 20, 0.7, 3.6, 0, 3.4, 17.5, 0x3b3835);
    addBox(g, 14, 3.2, 0.4, 0, 1.6, 16.2, stdMat(0xffe19c, { emissive: 0xffb74d, emissiveIntensity: 0.35 }), { castShadow: false });
    // Structural dark vertical fins
    for (let z = -14; z <= 14; z += 5.6) {
      addBox(g, 29, 7.0, 0.85, 0, 3.5, z, 0x3b3835);
    }
    // Iconic wide flat cantilevered dark overhanging roof + skylight ribs!
    addBox(g, 33, 1.8, 37, 0, 7.5, 0, 0x3c3a37);
    addBox(g, 33.4, 0.5, 37.4, 0, 8.6, 0, 0x7a7670);
    for (let x = -11; x <= 11; x += 5.5) {
      addBox(g, 1.4, 0.7, 32, x, 9.0, 0, 0x89c4d8, { castShadow: false });
    }

    // Glowing DWORZEC CENTRALNY roof signs
    const dwTex = createSignTexture('DWORZEC CENTRALNY', '#1c242b', '#ffe066', {
      width: 512,
      height: 72,
      font: '900 40px system-ui, sans-serif',
    });
    const dwMat = new THREE.MeshBasicMaterial({ map: dwTex });
    addBox(g, 22, 2.6, 0.5, 0, 10.0, 17.6, dwMat, { castShadow: false });
    addBox(g, 0.5, 2.6, 22, 15.8, 10.0, 0, dwMat, { castShadow: false });

    this.scene.add(g);
    this.addAABB(dx, dz, 31, 35, 'dworzec');
  }

  buildZloteTarasy() {
    // Złote Tarasy wavy glass bubble canopy!
    const zx = -89;
    const zz = -20;
    const g = new THREE.Group();
    g.position.set(zx, 0, zz);

    // Solid base mall block with glowing arcade storefronts
    addBox(g, 28, 6.8, 32, 0, 3.4, 0, getGlassTowerMaterial(0x6e8594, 2, 1));
    addBox(g, 28.4, 3.6, 32.4, 0, 1.8, 0, getShopArcadeMaterial(0x3a4a57, 2), { castShadow: false });

    // Iconic undulating wavy glass dome bubbles with silver geodesic rib grid
    const domeMat = getGlassTowerMaterial(0x7dd3eb, 2, 1);
    const domes = [
      [-6, 9.2, -7, 7.5],
      [6, 10.2, -5, 8.2],
      [-5, 9.8, 7, 7.8],
      [6, 9.0, 8, 6.8],
      [0, 11.4, 0, 8.8],
    ];
    for (const [bx, by, bz, r] of domes) {
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(r, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
        domeMat
      );
      dome.position.set(bx, by - 4.4, bz);
      dome.scale.set(1, 0.52, 1);
      dome.castShadow = true;
      g.add(dome);
      const wire = new THREE.Mesh(
        new THREE.SphereGeometry(r + 0.14, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55),
        new THREE.MeshBasicMaterial({ color: 0xe6eff5, wireframe: true, transparent: true, opacity: 0.45 })
      );
      wire.position.set(bx, by - 4.4, bz);
      wire.scale.set(1, 0.52, 1);
      g.add(wire);
    }

    // Golden Złote Tarasy accent sign
    const ztTex = createSignTexture('ZŁOTE TARASY', '#263238', '#ffd54f', {
      width: 384,
      height: 64,
      font: '900 38px system-ui, sans-serif',
    });
    const ztMat = new THREE.MeshBasicMaterial({ map: ztTex });
    addBox(g, 16, 2.3, 0.45, 0, 7.2, 16.4, ztMat, { castShadow: false });

    this.scene.add(g);
    this.addAABB(zx, zz, 29, 33, 'zlote_tarasy');
  }

  buildNovotel() {
    // Iconic Novotel Warszawa Centrum tall slim striped tower (SE of Rondo Dmowskiego)
    const nx = 36;
    const nz = 98;
    const g = new THREE.Group();
    g.position.set(nx, 0, nz);

    // Podium with illuminated hotel lobby arcade (lowered for crisp Smashy-Road visibility!)
    addBox(g, 24, 3.6, 20, 0, 1.8, 0, getShopArcadeMaterial(0x2d484d, 2));
    // Slender horizontal-striped slab with crisp teal/white texture
    addBox(g, 16.5, 14.5, 28, 0, 10.8, 0, getNovotelMaterial());
    // Side concrete structural fins
    addBox(g, 17.2, 15.0, 1.4, 0, 10.9, -14.0, 0xd8e0e3, { castShadow: false });
    addBox(g, 17.2, 15.0, 1.4, 0, 10.9, 14.0, 0xd8e0e3, { castShadow: false });
    // Roof mechanical box + glowing NOVOTEL signs on both north & south faces
    addBox(g, 10, 2.6, 18, 0, 19.3, 0, 0xcad3d8);
    const nvTex = createSignTexture('NOVOTEL', '#0b3556', '#ffffff', {
      width: 256,
      height: 56,
      font: '900 38px system-ui, sans-serif',
    });
    const nvMat = new THREE.MeshBasicMaterial({ map: nvTex });
    addBox(g, 12, 2.4, 0.5, 0, 19.3, -14.3, nvMat, { castShadow: false });
    addBox(g, 12, 2.4, 0.5, 0, 19.3, 14.3, nvMat, { castShadow: false });

    this.scene.add(g);
    this.addAABB(nx, nz, 24, 28, 'novotel');
  }

  buildParkSwietokrzyski() {
    // Park Świętokrzyski (just north of PKiN, south of Świętokrzyska)
    const cx = -36;
    const cz = -62;
    const w = 44;
    const d = 34;

    const lawn = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.25, d),
      stdMat(COLORS.grass, { roughness: 0.95 })
    );
    lawn.position.set(cx, 0.1, cz);
    lawn.receiveShadow = true;
    this.scene.add(lawn);

    // Cross gravel paths (wide enough to cut right through during chases!)
    addBox(this.scene, w, 0.28, 6.5, cx, 0.12, cz, COLORS.parkPath, { castShadow: false });
    addBox(this.scene, 6.5, 0.28, d, cx, 0.12, cz, COLORS.parkPath, { castShadow: false });

    // Central park fountain
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(5.2, 5.5, 0.9, 16),
      stdMat(0xd5cec2)
    );
    rim.position.set(cx, 0.45, cz);
    this.scene.add(rim);

    const water = new THREE.Mesh(
      new THREE.CylinderGeometry(4.4, 4.4, 0.95, 16),
      stdMat(COLORS.waterLight, { roughness: 0.2 })
    );
    water.position.set(cx, 0.48, cz);
    this.scene.add(water);

    // Animated fountain jet cubes
    for (let i = 0; i < 6; i++) {
      const drop = new THREE.Mesh(
        new THREE.BoxGeometry(0.65, 0.65, 0.65),
        stdMat(0xe6f7ff, { transparent: true, opacity: 0.85 })
      );
      drop.position.set(cx, 1.2 + i * 0.5, cz);
      this.scene.add(drop);
      this.fountainDrops.push({ mesh: drop, phase: i * 1.05, cx, cz });
    }

    this.addCircleCollider(cx, cz, 5.3, 'fountain');
  }

  buildWolaSkyscrapers() {
    // Sleek glass skyline between Al. Jana Pawła II (-115) and Towarowa (-178) — scaled for clear gameplay sightlines!
    const towers = [
      // Varso-inspired spire tower
      { x: -146, z: 22, w: 24, d: 24, h: 30, color: 0x4f7d99, spire: 12, style: 'stepped' },
      // InterContinental-inspired slotted tower
      { x: -146, z: -26, w: 26, d: 22, h: 24, color: 0x6f98ab, style: 'slot' },
      // Warsaw Financial Center / Rondo ONZ glass box
      { x: -146, z: -64, w: 24, d: 22, h: 21, color: 0x3b6078, style: 'box' },
      // Modern angular tower north of Świętokrzyska
      { x: -146, z: -124, w: 26, d: 26, h: 23, color: 0x5c8aa3, style: 'stepped' },
      // South Wola glass towers
      { x: -146, z: 102, w: 24, d: 26, h: 19, color: 0x668ca1, style: 'box' },
      { x: -146, z: 172, w: 26, d: 22, h: 17, color: 0x7b96a8, style: 'box' },
      // Far west towers (Towarowa edge backdrop)
      { x: -206, z: -10, w: 24, d: 34, h: 20, color: 0x547285, style: 'box' },
      { x: -206, z: 102, w: 24, d: 32, h: 18, color: 0x7e8f9c, style: 'stepped' },
      { x: -206, z: -124, w: 24, d: 30, h: 17, color: 0x687e8c, style: 'box' },
    ];

    for (const t of towers) {
      const g = new THREE.Group();
      g.position.set(t.x, 0, t.z);

      const wallMat = getGlassTowerMaterial(t.color, 1, Math.max(2, Math.round(t.h / 24)));
      const wallMatAlt = getGlassTowerMaterial(0x7ca7bd, 1, Math.max(2, Math.round(t.h / 24)));

      if (t.style === 'slot') {
        addBox(g, t.w, t.h, t.d * 0.38, 0, t.h / 2, -t.d * 0.3, wallMat);
        addBox(g, t.w, t.h * 0.92, t.d * 0.38, 0, t.h * 0.46, t.d * 0.3, wallMatAlt);
        // Dramatic structural stilts at bottom
        addBox(g, 3.2, 10, t.d * 0.9, -t.w * 0.32, 5, 0, 0xcdd4d9);
        addBox(g, 3.2, 10, t.d * 0.9, t.w * 0.32, 5, 0, 0xcdd4d9);
        addBox(g, t.w, 8, t.d * 0.32, 0, t.h - 4, 0, 0x3b4d57);
        // Subtle cyan crown accent bar
        addBox(g, t.w + 0.3, 0.8, t.d + 0.3, 0, t.h + 0.2, 0, stdMat(0x80e5ff, { emissive: 0x33c9ff, emissiveIntensity: 0.6 }), { castShadow: false });
      } else {
        addBox(g, t.w, t.h, t.d, 0, t.h / 2, 0, wallMat);
        // Lobby glass podium
        addBox(g, t.w + 1.4, 5.2, t.d + 1.4, 0, 2.6, 0, getShopArcadeMaterial(0x2a3b47, 2), { castShadow: false });
        // Corner vertical structural fins for crisp architectural silhouette
        for (const [fx, fz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          addBox(g, 1.3, t.h, 1.3, fx * (t.w / 2 - 0.1), t.h / 2, fz * (t.d / 2 - 0.1), 0xdce4e8, { castShadow: false });
        }
        if (t.style === 'stepped') {
          addBox(g, t.w * 0.72, 6, t.d * 0.72, 0, t.h + 3, 0, wallMatAlt);
          addBox(g, t.w * 0.74, 0.7, t.d * 0.74, 0, t.h + 6.1, 0, stdMat(0x8fe8ff, { emissive: 0x4cc9f0, emissiveIntensity: 0.55 }), { castShadow: false });
        } else {
          // Rooftop AC penthouse unit
          addBox(g, t.w * 0.45, 2.4, t.d * 0.45, 0, t.h + 1.2, 0, 0x8d9aa3, { castShadow: false });
        }
        if (t.spire) {
          addBox(g, 1.0, t.spire, 1.0, 0, t.h + 6 + t.spire / 2, 0, 0xd8e0e6, { castShadow: false });
          addBox(g, 1.3, 1.3, 1.3, 0, t.h + 6 + t.spire, 0, stdMat(0xff3333, { emissive: 0xff2222, emissiveIntensity: 1.4 }), { castShadow: false });
        }
      }

      this.scene.add(g);
      this.addAABB(t.x, t.z, t.w + 1, t.d + 1, 'skyscraper');
    }
  }

  buildKamieniceDistricts() {
    // Authentic pastel & ochre Warsaw tenement blocks with playful Polish shop signs!
    const wallPalette = [0xe8d6ba, 0xd9a78b, 0xebd9a7, 0xd9c2a3, 0xcfd4d6, 0xdba89a, 0xe2ceb0];
    const roofPalette = [0x8c4a3e, 0x5c666d, 0x7d4c3e, 0x4f5a61];
    const shops = [
      { text: 'ŻABECZKA', bg: '#0c7c3b', fg: '#ffd400' },
      { text: 'ŻABKA', bg: '#007a33', fg: '#ffffff', border: '#9be000', awning: 0x008a3a },
      { text: 'KEBAB KING', bg: '#c0392b', fg: '#ffffff' },
      { text: 'KAWIARNIA', bg: '#3e2723', fg: '#f8d7a0' },
      { text: 'KANTOR', bg: '#154360', fg: '#f1c40f' },
      { text: 'APTEKA', bg: '#1e8449', fg: '#ffffff' },
      { text: 'BAR MLECZNY', bg: '#2874a6', fg: '#f9e79f' },
      { text: 'KSIĘGARNIA', bg: '#6e2c00', fg: '#fbeee6' },
    ];

    const blocks = [
      // Marszałkowska - Krucza (east of Marszałkowska, north of Rotunda)
      { x: 38, z: -26, w: 34, d: 34, h: 11, shopIdx: 0 },
      { x: 38, z: -66, w: 34, d: 28, h: 12.5, shopIdx: 1 },
      { x: 38, z: -125, w: 34, d: 34, h: 13.5, shopIdx: 2 },
      // Krucza - Nowy Świat
      { x: 105, z: 22, w: 32, d: 36, h: 10.5, shopIdx: 3 },
      { x: 105, z: -28, w: 32, d: 34, h: 9.8, shopIdx: 4 },
      { x: 105, z: -68, w: 32, d: 26, h: 11.5, shopIdx: 5 },
      { x: 105, z: -125, w: 32, d: 32, h: 12, shopIdx: 6 },
      // (105, 102) reserved for standalone BIEDRONKA supermarket!
      { x: 105, z: 172, w: 32, d: 32, h: 10, shopIdx: 0 },
      // Nowy Świat - Bulwary Wiślane
      { x: 165, z: 14, w: 28, d: 34, h: 9.5, shopIdx: 1 },
      { x: 165, z: -34, w: 28, d: 34, h: 10.5, shopIdx: 3 },
      { x: 165, z: -124, w: 28, d: 34, h: 10, shopIdx: 2 },
      { x: 165, z: 104, w: 28, d: 34, h: 10.2, shopIdx: 4 },
      { x: 165, z: 172, w: 28, d: 30, h: 9.2, shopIdx: 5 },
      // North of Świętokrzyska (central & west)
      { x: -36, z: -125, w: 38, d: 32, h: 13.5, shopIdx: 6 },
      { x: -89, z: -125, w: 28, d: 32, h: 12, shopIdx: 7 },
      { x: -89, z: -62, w: 28, d: 26, h: 11.2, shopIdx: 1 },
      // South-west between Emilii Plater & JP2
      { x: -89, z: 102, w: 28, d: 36, h: 11, shopIdx: 2 },
      { x: -89, z: 172, w: 28, d: 32, h: 10.2, shopIdx: 0 },
    ];

    blocks.forEach((b, idx) => {
      const g = new THREE.Group();
      g.position.set(b.x, 0, b.z);

      const wallColor = wallPalette[idx % wallPalette.length];
      const roofColor = roofPalette[idx % roofPalette.length];

      // Main kamienica massing with rich multi-pane Warsaw window texture
      const kamMat = getKamienicaMaterial(wallColor, {
        seed: idx * 97 + 13,
        repeatX: Math.max(1, Math.round(b.w / 18)),
        repeatY: 1,
        rows: 2,
      });
      addBox(g, b.w, b.h, b.d, 0, b.h / 2, 0, kamMat);

      // Stone cornice belt + steep mansard roof cap
      addBox(g, b.w + 1.1, 1.1, b.d + 1.1, 0, b.h + 0.4, 0, 0xe8dfd0, { castShadow: false });
      addBox(g, b.w + 0.8, 1.4, b.d + 0.8, 0, b.h + 1.4, 0, roofColor);
      addBox(g, b.w * 0.82, 2.5, b.d * 0.82, 0, b.h + 3.0, 0, roofColor);

      // Dormer windows (lukarny) & brick chimneys on kamienica roof!
      for (let ox = -b.w * 0.28; ox <= b.w * 0.28; ox += b.w * 0.28) {
        addBox(g, 2.2, 1.6, 2.2, ox, b.h + 2.8, b.d * 0.36, 0xece3d4, { castShadow: false });
        addBox(g, 1.2, 1.0, 0.25, ox, b.h + 2.75, b.d * 0.36 + 1.12, 0x2c4252, { castShadow: false });
      }
      addBox(g, 1.6, 3.2, 1.6, -b.w * 0.22, b.h + 5.1, -b.d * 0.14, 0x9b4f3f, { castShadow: false });
      addBox(g, 1.4, 2.6, 1.4, b.w * 0.24, b.h + 4.8, b.d * 0.1, 0x8f483a, { castShadow: false });

      // Protruding Warsaw balconies with flower boxes (pelargonie!)
      const balconyY = b.h > 11.5 ? [7.4] : [7.0];
      for (const by of balconyY) {
        for (const bx of [-b.w * 0.24, b.w * 0.24]) {
          addBox(g, 4.6, 0.3, 1.35, bx, by, b.d / 2 + 0.65, 0xd8d0c2, { castShadow: false });
          addBox(g, 4.6, 0.85, 0.18, bx, by + 0.5, b.d / 2 + 1.28, 0x363a40, { castShadow: false });
          addBox(g, 2.2, 0.35, 0.4, bx, by + 0.92, b.d / 2 + 1.26, 0xd4403f, { castShadow: false });
        }
      }

      // Ground-floor glowing shopfront arcade band
      addBox(g, b.w + 0.3, 4.8, b.d + 0.3, 0, 2.4, 0, getShopArcadeMaterial(0x3a3d42, 2), { castShadow: false });

      // Vivid Polish storefront sign + colorful awning (markiza) on street-facing sides
      const shop = shops[b.shopIdx % shops.length];
      const tex = createSignTexture(shop.text, shop.bg, shop.fg, {
        width: 256,
        height: 56,
        border: shop.border,
        borderWidth: shop.border ? 6 : 0,
        font: '900 32px system-ui, sans-serif',
      });
      const signMat = new THREE.MeshBasicMaterial({ map: tex });
      const awningColor = shop.awning || shop.bg;
      addBox(g, 11.5, 2.1, 0.35, 0, 5.2, b.d / 2 + 0.28, signMat, { castShadow: false });
      addBox(g, 11.8, 0.35, 1.9, 0, 3.85, b.d / 2 + 1.0, awningColor, { castShadow: false });
      addBox(g, 0.35, 2.1, 11.5, b.w / 2 + 0.28, 5.2, 0, signMat, { castShadow: false });
      addBox(g, 1.9, 0.35, 11.8, b.w / 2 + 1.0, 3.85, 0, awningColor, { castShadow: false });

      this.scene.add(g);
      this.addAABB(b.x, b.z, b.w + 0.6, b.d + 0.6, 'building');
    });
  }

  buildBiedronka() {
    // Iconic standalone Biedronka supermarket (between Krucza & Nowy Świat, right south of Al. Jerozolimskie & Palma!)
    const bx = 105;
    const bz = 102;
    const g = new THREE.Group();
    g.position.set(bx, 0, bz);

    // Drivable customer parking lot apron with painted white spaces
    addBox(g, 38, 0.08, 42, 0, 0.03, 0, getAsphaltMaterial(2, 2), { castShadow: false });
    for (let px = -12; px <= 12; px += 6) {
      addBox(g, 0.3, 0.1, 6.2, px, 0.04, 13.5, 0xf2f2f2, { castShadow: false });
    }
    // Small shopping cart shelter on the west edge of the parking lot
    addBox(g, 3.2, 2.2, 6.4, -14.5, 1.1, 13.5, 0xe01b24, { castShadow: false });
    addBox(g, 3.0, 1.8, 6.0, -14.5, 1.0, 13.5, 0xd8e2e8, { transparent: true, opacity: 0.5, castShadow: false });
    // Red parked shopping carts detail
    addBox(g, 1.0, 0.9, 1.2, -14.5, 0.55, 12.2, 0xbec5cc, { castShadow: false });
    addBox(g, 1.0, 0.9, 1.2, -14.5, 0.55, 14.0, 0xbec5cc, { castShadow: false });

    // Main yellow Biedronka hall (low Smashy-Road friendly height!)
    addBox(g, 28, 7.2, 20, 0, 3.6, -5.5, 0xffd400);
    // Iconic red roof fascia band
    addBox(g, 29.0, 1.9, 21.0, 0, 7.6, -5.5, 0xe01b24);
    addBox(g, 27.6, 0.5, 19.6, 0, 8.7, -5.5, 0xb8141c, { castShadow: false });
    // Rooftop ventilation units
    addBox(g, 3.8, 1.4, 2.8, -6, 9.4, -7, 0xd2d8de, { castShadow: false });
    addBox(g, 3.2, 1.2, 2.6, 7, 9.3, -4, 0xc3cbd2, { castShadow: false });

    // Glass sliding entrance facing south parking & north facade glow
    addBox(g, 10.5, 3.8, 0.4, 0, 1.9, 4.6, 0x2c4252, { castShadow: false });
    addBox(g, 12.5, 0.45, 2.8, 0, 4.0, 5.8, 0xe01b24, { castShadow: false });
    addBox(g, 0.4, 3.4, 8.5, 14.1, 1.7, -5.5, 0x2c4252, { castShadow: false });

    // Custom Biedronka sign canvas with red-black ladybug dots!
    const makeBiedronkaTex = () => {
      const c = document.createElement('canvas');
      c.width = 384;
      c.height = 84;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffd400';
      ctx.fillRect(0, 0, 384, 84);
      ctx.strokeStyle = '#e01b24';
      ctx.lineWidth = 8;
      ctx.strokeRect(4, 4, 376, 76);

      // Cute stylized ladybug icon on the left
      ctx.fillStyle = '#e01b24';
      ctx.beginPath();
      ctx.arc(44, 44, 23, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#181818';
      ctx.beginPath();
      ctx.arc(44, 24, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(42, 28, 4, 38);
      ctx.beginPath(); ctx.arc(34, 40, 4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(54, 40, 4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(36, 54, 3.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(52, 54, 3.5, 0, Math.PI * 2); ctx.fill();

      ctx.fillStyle = '#e01b24';
      ctx.font = '900 44px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Biedronka', 226, 44);

      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };
    const bMat = new THREE.MeshBasicMaterial({ map: makeBiedronkaTex() });
    // Sign visible from South (parking), North (Al. Jerozolimskie / Palma!), and East (Nowy Świat)!
    addBox(g, 19, 4.1, 0.45, 0, 6.2, 5.2, bMat, { castShadow: false });
    addBox(g, 19, 4.1, 0.45, 0, 6.2, -16.1, bMat, { castShadow: false });
    addBox(g, 0.45, 3.8, 16, 14.55, 6.2, -5.5, bMat, { castShadow: false });
    addBox(g, 0.45, 3.8, 16, -14.55, 6.2, -5.5, bMat, { castShadow: false });

    // Tall yellow-red pole pylon sign facing Al. Jerozolimskie corner!
    addBox(g, 0.65, 11, 0.65, 15.5, 5.5, 16.5, 0x3b4048);
    addBox(g, 6.8, 2.2, 0.7, 15.5, 10.6, 16.5, bMat, { castShadow: false });

    this.scene.add(g);
    // Keep collider tight to building hall so players can drift right across Biedronka's parking lot!
    this.addAABB(bx, bz - 5.5, 29, 21, 'biedronka');
  }

  buildMDMSouth() {
    // Marszałkowska Dzielnica Mieszkaniowa (south of Rondo Dmowskiego!)
    const mdmMat = getMDMMaterial(2, 1);
    const blocks = [
      { x: -36, z: 102, w: 36, d: 36, h: 12.2 },
      { x: -36, z: 172, w: 36, d: 32, h: 11.4 },
      { x: 38, z: 172, w: 34, d: 32, h: 11.4 },
    ];
    for (const b of blocks) {
      const g = new THREE.Group();
      g.position.set(b.x, 0, b.z);
      addBox(g, b.w, b.h, b.d, 0, b.h / 2, 0, mdmMat);
      // Classic MDM heavy cornice + attic balustrade parapet
      addBox(g, b.w + 1.8, 2.0, b.d + 1.8, 0, b.h + 1.0, 0, 0xcab89d);
      addBox(g, b.w + 0.6, 1.8, b.d + 0.6, 0, b.h + 2.6, 0, 0xe8dfd0, { castShadow: false });
      // Ground-floor illuminated arcade base with monumental stone pillars
      addBox(g, b.w + 0.4, 6.2, b.d + 0.4, 0, 3.1, 0, getShopArcadeMaterial(0x524b41, 3), { castShadow: false });
      for (let px = -b.w / 2 + 2; px <= b.w / 2 - 2; px += 6) {
        addBox(g, 1.4, 6.6, 1.4, px, 3.3, b.d / 2 + 0.7, 0xded2bc);
        addBox(g, 1.4, 6.6, 1.4, px, 3.3, -b.d / 2 - 0.7, 0xded2bc);
      }
      this.scene.add(g);
      this.addAABB(b.x, b.z, b.w + 0.8, b.d + 0.8, 'mdm');
    }

    // Classic Warsaw street-name signs (blue & red Warsaw Municipal Signage System!)
    const plaques = [
      { text: 'ul. Marszałkowska', x: -16.5, z: 95, rot: 0 },
      { text: 'Al. Jerozolimskie', x: -24, z: 76.5, rot: Math.PI / 2 },
      { text: 'ul. Nowy Świat', x: 123, z: 28, rot: 0 },
      { text: 'ul. Świętokrzyska', x: -18, z: -79, rot: Math.PI / 2 },
    ];
    for (const pl of plaques) {
      const tex = createSignTexture(pl.text, '#12468f', '#ffffff', {
        width: 256,
        height: 48,
        border: '#d42b2b',
        borderWidth: 6,
        font: 'bold 26px system-ui, sans-serif',
      });
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(4.8, 0.9, 0.16),
        new THREE.MeshBasicMaterial({ map: tex })
      );
      sign.position.set(pl.x, 4.4, pl.z);
      sign.rotation.y = pl.rot;
      this.scene.add(sign);
      addBox(this.scene, 0.18, 4.2, 0.18, pl.x, 2.1, pl.z, 0x2c3238, { castShadow: false });
    }
  }

  buildRoadworksGate(cx, cz, width, rotY = 0, label = 'ROBOTY DROGOWE', withExcavator = false) {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    g.rotation.y = rotY;

    // Red-and-white striped U-20 barrier planks spanning the closed street!
    const segW = 4.0;
    const count = Math.max(2, Math.round(width / segW));
    const startX = -((count - 1) * segW) / 2;
    for (let i = 0; i < count; i++) {
      const x = startX + i * segW;
      // Legs
      addBox(g, 0.25, 1.15, 0.65, x - 1.4, 0.58, 0, 0x2c3238);
      addBox(g, 0.25, 1.15, 0.65, x + 1.4, 0.58, 0, 0x2c3238);
      // Striped boards
      addBox(g, 3.8, 0.42, 0.26, x, 1.25, 0, i % 2 === 0 ? 0xf5f5f5 : 0xd42b2b);
      addBox(g, 3.8, 0.42, 0.26, x, 0.72, 0, i % 2 === 0 ? 0xd42b2b : 0xf5f5f5);
      // Flashing amber warning lamp on every other barricade post
      if (i % 2 === 0) {
        const lampMat = new THREE.MeshBasicMaterial({ color: 0xffa500 });
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), lampMat);
        lamp.position.set(x, 1.72, 0);
        g.add(lamp);
        this.workBeacons.push({ mat: lampMat, phase: i * 1.1 + cx * 0.05 });
      }
      // Traffic cone sitting in front of barrier
      const coneX = x + (i % 2 === 0 ? 0.8 : -0.8);
      addBox(g, 0.7, 0.14, 0.7, coneX, 0.07, 1.5, 0xe85a1a, { castShadow: false });
      addBox(g, 0.46, 0.4, 0.46, coneX, 0.34, 1.5, 0xf26722, { castShadow: false });
      addBox(g, 0.34, 0.2, 0.34, coneX, 0.62, 1.5, 0xffffff, { castShadow: false });
      addBox(g, 0.2, 0.28, 0.2, coneX, 0.84, 1.5, 0xf26722, { castShadow: false });
    }

    // Yellow warning sign board: ROBOTY DROGOWE / OBJAZD
    const signTex = createSignTexture(label, '#ffd026', '#141a24', {
      width: 320,
      height: 64,
      border: '#d42b2b',
      borderWidth: 8,
      font: '900 30px system-ui, sans-serif',
    });
    const signMat = new THREE.MeshBasicMaterial({ map: signTex });
    addBox(g, 0.22, 3.2, 0.22, -width * 0.26, 1.6, -1.0, 0x3b4048);
    addBox(g, 0.22, 3.2, 0.22, width * 0.26, 1.6, -1.0, 0x3b4048);
    addBox(g, 6.2, 1.35, 0.22, 0, 2.85, -1.0, signMat, { castShadow: false });

    // Optional voxel sand/gravel mound & mini yellow roadworks excavator behind closed major avenues!
    if (withExcavator) {
      // Gravel/sand mound
      addBox(g, 6.5, 1.6, 4.5, -4.5, 0.8, -5.2, 0xc2b291, { castShadow: false });
      addBox(g, 4.2, 1.2, 3.0, -4.5, 2.0, -5.2, 0xd4c5a3, { castShadow: false });
      // Mini yellow excavator
      const ex = new THREE.Group();
      ex.position.set(4.0, 0, -5.8);
      ex.rotation.y = -0.35;
      addBox(ex, 2.6, 0.8, 3.8, 0, 0.4, 0, 0x222629);
      addBox(ex, 2.4, 1.3, 2.8, 0, 1.35, -0.3, 0xf5b800);
      addBox(ex, 1.5, 1.4, 1.5, -0.3, 2.45, -0.1, 0x2c3e50);
      addBox(ex, 0.45, 2.8, 0.45, 0.5, 2.5, 1.6, 0xf5b800);
      addBox(ex, 0.4, 0.45, 2.2, 0.5, 3.6, 2.5, 0xf5b800);
      addBox(ex, 0.9, 0.8, 0.9, 0.5, 2.8, 3.6, 0x343a40);
      g.add(ex);
    }

    this.scene.add(g);
    return g;
  }

  buildZoneGates() {
    // Dynamic roadworks gates separating districts — open smoothly as player progresses!
    const defs = [
      // Zone 2 (20s / 350 pkt): Nowy Świat, Palma & Biedronka!
      { zone: 2, cx: 86, cz: -92, width: 22, rotY: -Math.PI / 2, label: 'ETAP 2 • WKRÓTCE' },
      { zone: 2, cx: 86, cz: 60, width: 30, rotY: -Math.PI / 2, label: 'ETAP 2 • BIEDRONKA' },
      { zone: 2, cx: 86, cz: 140, width: 22, rotY: -Math.PI / 2, label: 'ETAP 2 • WKRÓTCE' },

      // Zone 3 (45s / 950 pkt): Wola & Wieżowce (Al. Jana Pawła II)
      { zone: 3, cx: -100, cz: -92, width: 22, rotY: Math.PI / 2, label: 'ETAP 3 • WOLA' },
      { zone: 3, cx: -100, cz: 60, width: 30, rotY: Math.PI / 2, label: 'ETAP 3 • WOLA' },
      { zone: 3, cx: -100, cz: 140, width: 22, rotY: Math.PI / 2, label: 'ETAP 3 • WOLA' },

      // Zone 4 (75s / 1800 pkt): Bulwary Wiślane & Most Poniatowskiego!
      { zone: 4, cx: 152, cz: -92, width: 22, rotY: -Math.PI / 2, label: 'ETAP 4 • WISŁA' },
      { zone: 4, cx: 152, cz: 60, width: 30, rotY: -Math.PI / 2, label: 'ETAP 4 • MOST' },
      { zone: 4, cx: 152, cz: 140, width: 22, rotY: -Math.PI / 2, label: 'ETAP 4 • WISŁA' },

      // Zone 5 (105s / 3000 pkt): Grzybowska (North) & Trasa Łazienkowska (South)
      { zone: 5, cx: 0, cz: -104, width: 30, rotY: 0, label: 'ETAP 5 • GRZYBOWSKA' },
      { zone: 5, cx: -66, cz: -104, width: 18, rotY: 0, label: 'ETAP 5' },
      { zone: 5, cx: 74, cz: -104, width: 18, rotY: 0, label: 'ETAP 5' },
      { zone: 5, cx: 135, cz: -104, width: 22, rotY: 0, label: 'ETAP 5' },
      { zone: 5, cx: -115, cz: -104, width: 26, rotY: 0, label: 'ETAP 5' },
      { zone: 5, cx: 0, cz: 154, width: 30, rotY: Math.PI, label: 'ETAP 5 • ŁAZIENKOWSKA' },
      { zone: 5, cx: -66, cz: 154, width: 18, rotY: Math.PI, label: 'ETAP 5' },
      { zone: 5, cx: 74, cz: 154, width: 18, rotY: Math.PI, label: 'ETAP 5' },
      { zone: 5, cx: 135, cz: 154, width: 22, rotY: Math.PI, label: 'ETAP 5' },
      { zone: 5, cx: -115, cz: 154, width: 26, rotY: Math.PI, label: 'ETAP 5' },
    ];

    for (const d of defs) {
      const group = this.buildRoadworksGate(d.cx, d.cz, d.width, d.rotY, d.label, false);
      const isNS = Math.abs(Math.sin(d.rotY)) > 0.5;
      const cw = isNS ? 3.2 : d.width;
      const cd = isNS ? d.width : 3.2;
      const collider = {
        minX: d.cx - cw / 2,
        maxX: d.cx + cw / 2,
        minZ: d.cz - cd / 2,
        maxZ: d.cz + cd / 2,
        kind: 'zone_gate',
        active: true,
      };
      this.colliders.push(collider);
      this.zoneGates.push({
        zone: d.zone,
        cx: d.cx,
        cz: d.cz,
        group,
        collider,
        open: false,
        anim: 0,
      });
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

  buildPerimeterAndBackdrop() {
    // Invisible boundary colliders at closed city exits + natural Warsaw roadworks barricades 🚧!
    this.addAABB(5, -176, 420, 3, 'perimeter');
    this.addAABB(5, 222, 420, 3, 'perimeter');
    this.addAABB(-222, 23, 3, 400, 'perimeter');
    this.addAABB(280, 60, 3, 30, 'perimeter');

    // Close every North-South road exit with realistic roadworks!
    for (const r of ROADS_NS) {
      const major = r.id === 'marszalkowska' || r.id === 'jp2' || r.id === 'nowy_swiat';
      this.buildRoadworksGate(r.x, -174.2, r.width + 2, 0, major ? 'ROBOTY DROGOWE' : 'OBJAZD', major);
      this.buildRoadworksGate(r.x, 220.2, r.width + 2, Math.PI, major ? 'ROBOTY DROGOWE' : 'OBJAZD', major);
    }

    // Close every East-West road exit on the West edge + East side of Most Poniatowskiego!
    for (const r of ROADS_EW) {
      const major = r.id === 'jerozolimskie' || r.id === 'swietokrzyska';
      this.buildRoadworksGate(-219.5, r.z, r.width + 2, Math.PI / 2, major ? 'ROBOTY DROGOWE' : 'OBJAZD', major);
    }
    this.buildRoadworksGate(278.5, BRIDGE.z, BRIDGE.width, -Math.PI / 2, 'REMONT MOSTU', true);

    // Natural low hedges & sidewalk trees along perimeter between closed streets
    for (let x = -205; x <= 195; x += 28) {
      const nearNS = ROADS_NS.some((r) => Math.abs(x - r.x) < r.width * 0.72);
      if (!nearNS) {
        addBox(this.scene, 14, 1.4, 2.2, x, 0.7, -176.5, 0x3b7a36, { castShadow: false });
        addBox(this.scene, 14, 1.4, 2.2, x, 0.7, 222.5, 0x3b7a36, { castShadow: false });
      }
      const nTree = createPropMesh('tree');
      nTree.position.set(x, 0, -186);
      this.scene.add(nTree);
      const sTree = createPropMesh('tree');
      sTree.position.set(x, 0, 232);
      this.scene.add(sTree);
    }
    for (let z = -155; z <= 200; z += 30) {
      const nearEW = ROADS_EW.some((r) => Math.abs(z - r.z) < r.width * 0.72);
      if (!nearEW) {
        addBox(this.scene, 2.2, 1.4, 14, -222.5, 0.7, z, 0x3b7a36, { castShadow: false });
      }
    }
  }

  spawnProp(kind, x, z, rotY = 0, radius = 0.7) {
    const mesh = createPropMesh(kind);
    mesh.position.set(x, 0, z);
    mesh.rotation.y = rotY;
    this.scene.add(mesh);
    this.props.push({
      mesh,
      x,
      z,
      origX: x,
      origZ: z,
      origRotY: rotY,
      r: radius,
      alive: true,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      kind,
      life: 0,
    });
  }

  buildStreetProps() {
    // Marszałkowska street lamps & ZTM bus stops
    for (let z = -140; z <= 185; z += 26) {
      if (Math.abs(z - 60) < 36) continue;
      this.spawnProp('lamp', -15.5, z, 0, 0.45);
      this.spawnProp('lamp', 15.5, z, Math.PI, 0.45);
      if (z % 52 === 0) {
        this.spawnProp('bus_stop', -16.8, z + 10, Math.PI / 2, 1.4);
      }
    }

    // Aleje Jerozolimskie lamps, kiosks & bins
    for (let x = -160; x <= 185; x += 28) {
      if (Math.abs(x) < 36 || Math.abs(x - 135) < 30) continue;
      this.spawnProp('lamp', x, 44.5, -Math.PI / 2, 0.45);
      this.spawnProp('lamp', x, 75.5, Math.PI / 2, 0.45);
      if (Math.abs(x) === 56 || Math.abs(x) === 84) {
        this.spawnProp('kiosk', x + 5, 42.5, 0, 1.3);
      }
      this.spawnProp('bin', x + 7, 76.2, 0, 0.45);
    }

    // Plac Defilad around PKiN: benches, lamps, trees, metro 'M' totems!
    this.spawnProp('metro_sign', -16.5, 41, 0, 0.65);
    this.spawnProp('metro_sign', 17.5, 36, 0, 0.65);
    this.spawnProp('metro_sign', -71, 41, 0, 0.65);
    for (const bx of [-52, -20]) {
      for (let bz = -30; bz <= 28; bz += 18) {
        this.spawnProp('bench', bx, bz, Math.PI / 2, 0.9);
        this.spawnProp('bin', bx, bz + 3.2, 0, 0.4);
      }
    }

    // Trees lining Park Świętokrzyski
    for (let x = -54; x <= -18; x += 9) {
      this.spawnProp('tree', x, -75, Math.random() * 6, 1.0);
      this.spawnProp('tree', x, -48, Math.random() * 6, 1.0);
    }
    this.spawnProp('tree', -50, -62, 0, 1.0);
    this.spawnProp('tree', -22, -62, 0, 1.0);
    this.spawnProp('bench', -43, -55, 0.5, 0.9);
    this.spawnProp('bench', -29, -69, -2.5, 0.9);

    // Cafe umbrellas along Nowy Świat!
    for (let z = -60; z <= 150; z += 22) {
      if (Math.abs(z - 60) < 30) continue;
      this.spawnProp('umbrella', 123, z, 0, 0.9);
      this.spawnProp('umbrella', 147, z + 6, 0, 0.9);
    }

    // Traffic lights at key intersections
    const tls = [
      [-115, -92], [-115, 60], [-115, 140],
      [0, -92], [0, 140],
      [74, 60], [74, -92],
      [194, 60], [194, 140],
    ];
    for (const [ix, iz] of tls) {
      this.spawnProp('traffic_light', ix + 13, iz + 13, Math.PI, 0.45);
      this.spawnProp('traffic_light', ix - 13, iz - 13, 0, 0.45);
    }

    // Hydrants & bollards along Bulwary Wiślane riverside edge
    for (let z = -150; z <= 190; z += 14) {
      if (Math.abs(z - BRIDGE.z) < 16) continue;
      this.spawnProp('bollard', WORLD.RIVER_START_X - 7, z, 0, 0.4);
      if (z % 28 === 0) {
        this.spawnProp('tree', WORLD.RIVER_START_X - 9, z + 7, 0, 1.0);
      }
    }
    this.spawnProp('hydrant', 16, 44, 0, 0.4);
    this.spawnProp('hydrant', -16, 76, 0, 0.4);
    this.spawnProp('hydrant', 62, 44, 0, 0.4);
  }

  resetProps() {
    for (const p of this.props) {
      p.alive = true;
      p.x = p.origX;
      p.z = p.origZ;
      p.vx = p.vy = p.vz = 0;
      p.rx = p.ry = p.rz = 0;
      p.life = 0;
      p.mesh.visible = true;
      p.mesh.position.set(p.origX, 0, p.origZ);
      p.mesh.rotation.set(0, p.origRotY, 0);
    }
  }

  update(dt, time) {
    // Animate Wisła water ripples
    for (const strip of this.waterMeshes) {
      strip.position.z += dt * 4.5;
      if (strip.position.z > 240) strip.position.z = -220;
    }

    // Blink PKiN spire aviation beacon
    if (this.beaconMesh) {
      this.beaconMesh.visible = Math.sin(time * 4.5) > 0;
    }

    // Pulse orange roadworks warning beacons
    for (const wb of this.workBeacons) {
      const on = Math.sin(time * 5.2 + wb.phase) > 0.1;
      wb.mat.color.setHex(on ? 0xffbb00 : 0x553300);
    }

    // Smoothly lower/open unlocked district roadworks gates
    for (const zg of this.zoneGates) {
      if (zg.open && zg.anim < 1) {
        zg.anim = Math.min(1, zg.anim + dt * 1.45);
        zg.group.position.y = -zg.anim * 4.2;
        if (zg.anim >= 1) zg.group.visible = false;
      }
    }

    // Animate Park Świętokrzyski fountain droplets
    for (const d of this.fountainDrops) {
      const t = (time * 1.9 + d.phase) % 1;
      const a = d.phase * 2.1;
      d.mesh.position.set(
        d.cx + Math.cos(a) * t * 2.8,
        0.95 + Math.sin(t * Math.PI) * 3.8,
        d.cz + Math.sin(a) * t * 2.8
      );
    }

    // Animate flying smashed props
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
          p.vx *= 0.72;
          p.vz *= 0.72;
        }
        if (p.life <= 0) {
          p.mesh.visible = false;
        }
      }
    }
  }
}
