import * as THREE from '../libs/three.module.js';
import {
  WORLD,
  ROADS_NS,
  ROADS_EW,
  ROUNDABOUTS,
  BRIDGE,
  COLORS,
  VEHICLES,
  WANTED_THRESHOLDS,
  UPGRADE_COSTS,
  UPGRADE_META,
  STREET_ZONES,
  CITY_CONFIGS,
  BYDGOSZCZ_RIVER,
} from './constants.js';
import { SoundEngine } from './audio.js';
import {
  createPlayerVehicleMesh,
  createPoliceCarMesh,
  createSwatVanMesh,
  createTankMesh,
  createHelicopterMesh,
  createCivilianCarMesh,
  createWarsawBusMesh,
  createWarsawTramMesh,
  createPickupMesh,
  stdMat,
} from './models.js';
import { WarsawWorld } from './world.js';
import { BydgoszczWorld } from './bydgoszcz.js';
import {
  haptic,
  getSafePixelRatio,
  initNativeShell,
  loadNativeSave,
  saveNativeValue,
} from './native.js';

const SAVE_KEY = 'smashy_warszawa_save_v1';

export class SmashyWarszawaGame {
  constructor() {
    this.container = document.getElementById('game-container');
    this.minimapCanvas = document.getElementById('minimap');
    this.minimapCtx = this.minimapCanvas.getContext('2d');
    this.bigMapCanvas = document.getElementById('big-map');
    this.bigMapCtx = this.bigMapCanvas.getContext('2d');

    this.sound = new SoundEngine();

    // Detect touch-capable mobile/tablet reliably (avoid false positives on desktop trackpads!)
    this.isTouchDevice = window.matchMedia('(pointer: coarse)').matches ||
      (window.innerWidth <= 820 && ('ontouchstart' in window || navigator.maxTouchPoints > 0));
    if (this.isTouchDevice) document.body.classList.add('is-touch');

    // Persistence
    this.save = this.loadSave();
    this.selectedVehicleId = this.save.selectedVehicleId || 'maluch';
    this.cityId = this.save.cityId === 'bydgoszcz' ? 'bydgoszcz' : 'warszawa';
    this.city = CITY_CONFIGS[this.cityId];

    // Touch mode: 'simple' (original Smashy Road: auto-gas + full L/R halves!) | 'pedals'
    this.touchMode = this.save.touchMode === 'pedals' ? 'pedals' : 'simple';
    this.applyTouchMode();

    // Game state: 'menu' | 'playing' | 'paused' | 'map' | 'gameover'
    this.state = 'menu';
    this.autoGas = this.isTouchDevice && this.touchMode === 'simple';
    this.keys = new Set();
    this.touchInput = { left: false, right: false, gas: false, brake: false, drift: false };
    this.simplePointers = new Map(); // pointerId -> 'left' | 'right'

    // Runtime stats
    this.time = 0;
    this.runTime = 0;
    this.score = 0;
    this.runCoins = 0;
    this.wreckedEnemies = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.wantedStars = 1;
    this.wantedHeat = 0; // decoupled from x8 score combos for natural chase pacing!
    this.unlockedZone = 1;
    this.bustedProgress = 0; // 0..1
    this.gameOverReason = '';
    this.shakeAmount = 0;
    this.hitstopTimer = 0;
    this.occludedTime = 0;
    this.droneHoldTimer = 0;
    this.droneCamAmount = 0;
    this.floatingEvents = [];
    this.bannerTimer = 0;

    // Entities
    this.player = null;
    this.enemies = [];
    this.civilianCars = [];
    this.trams = [];
    this.pickups = [];
    this.particles = [];
    this.skidMarks = [];
    this.shells = [];
    this.roadblockProps = [];
    this.heli = null;

    this.skidGeo = new THREE.PlaneGeometry(0.45, 1.35);
    this.skidMat = new THREE.MeshBasicMaterial({
      color: 0x181b1f,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.scorchGeo = new THREE.CircleGeometry(3.4, 12);
    this.scorchMat = new THREE.MeshBasicMaterial({
      color: 0x161414,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.particleGeo = new THREE.BoxGeometry(1, 1, 1);

    this.initScene();
    this.world = this.cityId === 'bydgoszcz' ? new BydgoszczWorld(this.scene) : new WarsawWorld(this.scene);
    this.initTrams();
    this.initCivilianTraffic();
    this.initPlayer(this.selectedVehicleId);
    this.initPickups();
    this.bindEvents();
    this.applyCityBranding();
    this.renderGarageUI();
    this.updateHUD();

    // Native iOS lifecycle (auto-pause on app switch / phone call) & UserDefaults sync
    initNativeShell({
      onBackground: () => {
        if (this.state === 'playing') {
          this.state = 'paused';
          this.updateOverlays();
        }
        this.sound.updateContinuous(0.016, { active: false });
      },
      onResume: () => {
        this.lastFrame = performance.now();
      },
    });
    this.hydrateNativeSave();

    this.lastFrame = performance.now();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  loadSave() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          bestScore: parsed.bestScore || 0,
          totalCoins: parsed.totalCoins || 0,
          unlocked: Array.isArray(parsed.unlocked) ? parsed.unlocked : ['maluch', 'polonez', 'taxi', 'busik'],
          selectedVehicleId: parsed.selectedVehicleId || 'maluch',
          cityId: parsed.cityId === 'bydgoszcz' ? 'bydgoszcz' : 'warszawa',
          touchMode: parsed.touchMode === 'pedals' ? 'pedals' : 'simple',
          upgrades: parsed.upgrades && typeof parsed.upgrades === 'object' ? parsed.upgrades : {},
        };
      }
    } catch {
      // ignore storage errors
    }
    return {
      bestScore: 0,
      totalCoins: 0,
      unlocked: ['maluch', 'polonez', 'taxi', 'busik'],
      selectedVehicleId: 'maluch',
      upgrades: {},
    };
  }

  getUpgrades(id) {
    if (!this.save.upgrades[id]) {
      this.save.upgrades[id] = { engine: 0, armor: 0, turbo: 0 };
    }
    return this.save.upgrades[id];
  }

  getEffectiveSpec(base) {
    const up = this.getUpgrades(base.id);
    const engMul = 1 + up.engine * 0.065;
    const armMul = 1 + up.armor * 0.14;
    return {
      ...base,
      maxSpeed: base.maxSpeed * engMul,
      accel: base.accel * (1 + up.engine * 0.075),
      hp: Math.round(base.hp * armMul),
      ramPower: base.ramPower * (1 + up.armor * 0.12),
      turboRechargeMul: 1 + up.turbo * 0.16,
      turboDuration: 2.6 + up.turbo * 0.35,
    };
  }

  persistSave() {
    const json = JSON.stringify(this.save);
    try {
      localStorage.setItem(SAVE_KEY, json);
    } catch {
      // ignore
    }
    saveNativeValue(SAVE_KEY, json);
  }

  async hydrateNativeSave() {
    const raw = await loadNativeSave(SAVE_KEY);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      if ((parsed.bestScore || 0) > this.save.bestScore || (parsed.totalCoins || 0) > this.save.totalCoins) {
        this.save = {
          bestScore: Math.max(this.save.bestScore, parsed.bestScore || 0),
          totalCoins: Math.max(this.save.totalCoins, parsed.totalCoins || 0),
          unlocked: Array.from(new Set([...this.save.unlocked, ...(Array.isArray(parsed.unlocked) ? parsed.unlocked : [])])),
          selectedVehicleId: parsed.selectedVehicleId || this.save.selectedVehicleId,
          cityId: parsed.cityId === 'bydgoszcz' ? 'bydgoszcz' : this.save.cityId,
          upgrades: { ...(parsed.upgrades || {}), ...(this.save.upgrades || {}) },
        };
        this.renderGarageUI();
        this.updateHUD();
      }
    } catch {
      // ignore
    }
  }

  initScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(COLORS.sky);
    this.scene.fog = new THREE.Fog(COLORS.fog, 140, 390);

    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(44, w / h, 2.0, 560);
    this.camera.position.set(0, 62, 130);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(getSafePixelRatio());
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    // Warm sunlit Warsaw afternoon lighting
    const hemi = new THREE.HemisphereLight(0xdff2ff, 0x7c7468, 0.92);
    this.scene.add(hemi);

    this.sun = new THREE.DirectionalLight(0xfff4dd, 1.35);
    this.sun.position.set(85, 135, 95);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 20;
    this.sun.shadow.camera.far = 420;
    const sc = 115;
    this.sun.shadow.camera.left = -sc;
    this.sun.shadow.camera.right = sc;
    this.sun.shadow.camera.top = sc;
    this.sun.shadow.camera.bottom = -sc;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
  }

  getVehicleSpec(id) {
    return VEHICLES.find((v) => v.id === id) || VEHICLES[0];
  }

  initPlayer(vehicleId) {
    if (this.player && this.player.mesh) {
      this.scene.remove(this.player.mesh);
    }
    const baseSpec = this.getVehicleSpec(vehicleId);
    const spec = this.getEffectiveSpec(baseSpec);
    const built = createPlayerVehicleMesh(baseSpec);
    this.scene.add(built.root);

    const isPlane = !!spec.isPlane;
    const startY = isPlane ? 14 : 0;

    this.player = {
      spec,
      baseSpec,
      mesh: built.root,
      body: built.body,
      prop: built.prop || null,
      turret: built.turret || null,
      isTank: !!spec.isTank,
      isPlane,
      cannonCooldown: 0,
      x: this.city.spawn.x,
      z: this.city.spawn.z,
      y: startY,
      angle: this.city.spawn.angle,
      vx: 0,
      vz: 0,
      speed: isPlane ? spec.maxSpeed * 0.65 : 0,
      hp: spec.hp,
      maxHp: spec.hp,
      turbo: 55, // start with half turbo ready for instant fun!
      turboActive: 0,
      drifting: false,
      steerVisual: 0,
      r: isPlane ? 2.2 : spec.width * 0.56,
      hitFlash: 0,
      smokeTimer: 0,
      skidTimer: 0,
      invuln: 0,
    };
    this.player.mesh.position.set(this.player.x, startY, this.player.z);
    this.player.mesh.rotation.y = this.player.angle;
  }

  applyTouchMode() {
    document.body.classList.toggle('touch-mode-simple', this.touchMode === 'simple');
    document.body.classList.toggle('touch-mode-pedals', this.touchMode === 'pedals');
    const modeBtn = document.getElementById('btn-touchmode');
    if (modeBtn) {
      modeBtn.textContent = this.touchMode === 'simple' ? 'PROSTE' : 'PEDAŁY';
      modeBtn.classList.toggle('active', this.touchMode === 'simple');
    }
    const autoGasBtn = document.getElementById('btn-autogas');
    if (autoGasBtn) {
      autoGasBtn.textContent = this.autoGas ? 'AUTO-GAZ: WŁ' : 'AUTO-GAZ: WYŁ';
      autoGasBtn.classList.toggle('active', this.autoGas);
    }
  }

  toggleTouchMode() {
    this.touchMode = this.touchMode === 'simple' ? 'pedals' : 'simple';
    this.save.touchMode = this.touchMode;
    this.persistSave();
    this.autoGas = this.touchMode === 'simple';
    this.simplePointers.clear();
    this.touchInput.left = this.touchInput.right = this.touchInput.gas = this.touchInput.brake = this.touchInput.drift = false;
    document.getElementById('steer-zone-left')?.classList.remove('pressed');
    document.getElementById('steer-zone-right')?.classList.remove('pressed');
    document.getElementById('both-brake-hint')?.classList.remove('braking');
    this.applyTouchMode();
    this.sound.playCoin();
  }

  applyCityBranding() {
    const c = this.city;
    const titleEl = document.getElementById('game-title');
    if (titleEl) titleEl.innerHTML = `SMASHY <span>${c.label}</span>`;
    const badgeEl = document.getElementById('city-badge-text');
    if (badgeEl) badgeEl.textContent = c.badge;
    const subEl = document.getElementById('city-subtitle');
    if (subEl) subEl.textContent = c.subtitle;
    const mmLabel = document.getElementById('minimap-city-label');
    if (mmLabel) mmLabel.textContent = c.minimapTitle;
    const mapTitle = document.getElementById('map-modal-title');
    if (mapTitle) mapTitle.textContent = c.mapTitle;
    document.querySelectorAll('[data-city]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.city === this.cityId);
    });
  }

  switchCity(cityId) {
    if (cityId !== 'warszawa' && cityId !== 'bydgoszcz') return;
    if (this.cityId === cityId && this.world) return;
    this.cityId = cityId;
    this.city = CITY_CONFIGS[cityId];
    this.save.cityId = cityId;
    this.persistSave();

    // Cleanly tear down old city world & trams and rebuild new city!
    if (this.world && this.world.dispose) this.world.dispose();
    this.world = cityId === 'bydgoszcz' ? new BydgoszczWorld(this.scene) : new WarsawWorld(this.scene);

    for (const tr of this.trams) this.scene.remove(tr.mesh);
    this.trams = [];
    this.initTrams();
    this.initCivilianTraffic();
    this.initPickups();
    this.initPlayer(this.selectedVehicleId);
    this.applyCityBranding();
    this.sound.playCoin();
  }

  initTrams() {
    const cfg = this.city;
    for (const s of cfg.tramSpecs) {
      const mesh = createWarsawTramMesh(cfg.tramColors.body, cfg.tramColors.stripe);
      if (s.axis === 'z') {
        mesh.position.set(s.lane, 0, s.pos);
        mesh.rotation.y = s.dir > 0 ? 0 : Math.PI;
      } else {
        mesh.position.set(s.pos, 0, s.lane);
        mesh.rotation.y = s.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      }
      this.scene.add(mesh);
      this.trams.push({ ...s, mesh, len: 20, w: 2.7 });
    }
  }

  initCivilianTraffic() {
    // Clear existing
    for (const c of this.civilianCars) {
      this.scene.remove(c.mesh);
    }
    this.civilianCars = [];

    const total = 18;
    for (let i = 0; i < total; i++) {
      const isBus = i < 3;
      const isNS = i % 2 === 0;
      const roadList = isNS ? this.city.roadsNS : this.city.roadsEW;
      const road = roadList[i % roadList.length];
      const dir = i % 4 < 2 ? 1 : -1;
      const laneOffset = road.tram ? 8.2 : 4.2;

      const built = isBus ? createWarsawBusMesh() : createCivilianCarMesh(i * 3 + 1);
      const car = {
        mesh: built.root,
        body: built.body,
        isBus,
        axis: isNS ? 'z' : 'x',
        road,
        dir,
        laneOffset,
        x: isNS ? road.x + (dir > 0 ? -laneOffset : laneOffset) : -150 + (i * 41) % 300,
        z: isNS ? -140 + (i * 47) % 310 : road.z + (dir > 0 ? laneOffset : -laneOffset),
        angle: isNS ? (dir > 0 ? 0 : Math.PI) : (dir > 0 ? Math.PI / 2 : -Math.PI / 2),
        speed: isBus ? 14 : 18 + (i % 5) * 2.5,
        baseSpeed: isBus ? 14 : 18 + (i % 5) * 2.5,
        r: isBus ? 2.4 : 1.35,
        halfLen: built.length / 2,
        vx: 0,
        vz: 0,
        knockedTimer: 0,
        nearMissCooldown: 0,
      };
      // Avoid spawning right on top of player or roundabouts
      if (Math.hypot(car.x - this.city.spawn.x, car.z - this.city.spawn.z) < 28) {
        car.z = -50;
      }
      car.mesh.position.set(car.x, 0, car.z);
      car.mesh.rotation.y = car.angle;
      this.scene.add(car.mesh);
      this.civilianCars.push(car);
    }
  }

  initPickups() {
    for (const p of this.pickups) {
      this.scene.remove(p.mesh);
    }
    this.pickups = [];

    // Coin lines along iconic spots per city!
    const coinPoints = this.cityId === 'bydgoszcz'
      ? [
        // Stary Rynek -> Mostowa -> Spichrze!
        [0, 102], [0, 92], [0, 78], [0, 62], [0, 44], [0, 28],
        // Jagiellońska / Focha avenue
        [-50, 14], [-30, 14], [25, 14], [45, 14], [95, 14], [120, 14],
        // Around Rondo Jagiellonów & Plac Wolności
        [74 + 17, 14], [74 - 17, 14], [74, 14 + 17], [74, 14 - 17],
        [15, -48], [-15, -48], [0, -64],
        // Across bridges & Bazylika / Biedronka
        [-66, 75], [74, 75], [74, 118], [96, 118], [145, -36],
        // Park Kazimierza Wielkiego & ul. Gdańska
        [-34, -8], [-6, -30], [0, -82], [0, 150],
      ]
      : [
        // Straight north approaching Rondo Dmowskiego
        [0, 92], [0, 86], [0, 80],
        // Circle around Rondo Dmowskiego!
        ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
          const a = (i / 8) * Math.PI * 2;
          return [Math.sin(a) * 24, 60 + Math.cos(a) * 24];
        }),
        // Circle around Rondo de Gaulle'a (Palma)
        ...[0, 1, 2, 3, 4, 5].map((i) => {
          const a = (i / 6) * Math.PI * 2;
          return [135 + Math.sin(a) * 19, 60 + Math.cos(a) * 19];
        }),
        // Plac Defilad loop around PKiN
        [-14, 10], [-14, -2], [-14, -14], [-14, -26],
        [-58, -26], [-58, -14], [-58, -2], [-58, 10],
        // Marszałkowska north
        [0, -25], [0, -35], [0, -45], [0, -55],
        // Al. Jerozolimskie west & bridge east
        [-50, 60], [-82, 60], [-115, 60], [65, 60], [88, 60], [235, 60], [250, 60],
        // Park Świętokrzyski & Nowy Świat
        [-36, -48], [-36, -76], [135, 10], [135, -10], [135, 110],
        // South MDM
        [0, 155], [0, 175], [74, 140], [-115, 140],
      ];

    for (const [x, z] of coinPoints) {
      this.spawnPickup('coin', x, z);
    }

    // Repair wrenches
    const repairs = this.cityId === 'bydgoszcz'
      ? [[-66, 14], [74, -40], [145, 50], [-12, 118], [36, 118], [-158, 14]]
      : [[-56, 26], [74, 15], [135, -55], [-115, -35], [38, 140], [-115, 110], [194, -40]];
    for (const [x, z] of repairs) {
      this.spawnPickup('repair', x, z);
    }

    // Turbo bolts
    const turbos = this.cityId === 'bydgoszcz'
      ? [[0, -102], [74, 140], [-158, -50], [145, -110]]
      : [[0, -92], [194, 110], [-66, -120], [74, 195], [-178, 60], [135, 140]];
    for (const [x, z] of turbos) {
      this.spawnPickup('turbo', x, z);
    }
  }

  spawnPickup(kind, x, z) {
    const mesh = createPickupMesh(kind);
    mesh.position.set(x, 0, z);
    this.scene.add(mesh);
    this.pickups.push({
      kind,
      x,
      z,
      mesh,
      active: true,
      respawnTimer: 0,
      phase: Math.random() * Math.PI * 2,
    });
  }

  spawnEnemy(type, x, z) {
    let built;
    let maxHp, maxSpeed, mass, r;
    if (type === 'police') {
      built = createPoliceCarMesh();
      maxHp = 65;
      maxSpeed = 32 + this.wantedStars * 1.6;
      mass = 1.25;
      r = 1.38;
    } else if (type === 'swat') {
      built = createSwatVanMesh();
      maxHp = 135;
      maxSpeed = 29 + this.wantedStars * 1.2;
      mass = 2.6;
      r = 1.72;
    } else {
      // Tank
      built = createTankMesh();
      maxHp = 400;
      maxSpeed = 16;
      mass = 12;
      r = 2.6;
    }
    const angle = Math.atan2(this.player.x - x, this.player.z - z);
    built.root.position.set(x, 0, z);
    built.root.rotation.y = angle;
    this.scene.add(built.root);

    this.enemies.push({
      type,
      mesh: built.root,
      body: built.body,
      turret: built.turret || null,
      redMat: built.redMat || null,
      blueMat: built.blueMat || null,
      x,
      z,
      vx: 0,
      vz: 0,
      angle,
      speed: 0,
      maxSpeed,
      hp: maxHp,
      maxHp,
      mass,
      r,
      alive: true,
      wreckTimer: 0,
      flashPhase: Math.random() * 10,
      fireCooldown: 3.5,
      hitCooldown: 0,
      smokeTimer: 0,
    });
  }

  ensureHelicopter() {
    if (this.heli) return;
    const built = createHelicopterMesh();
    built.root.position.set(this.player.x - 90, 34, this.player.z - 90);
    this.scene.add(built.root);
    this.heli = {
      ...built,
      x: this.player.x - 90,
      y: 34,
      z: this.player.z - 90,
      orbitAngle: 0,
    };
  }

  spawnRoadblock() {
    // Pick a road segment ahead of player
    if (this.roadblockProps.length >= 12) return;
    const candidates = [
      { x: 0, z: -42, rot: 0 },
      { x: 0, z: 162, rot: 0 },
      { x: 64, z: 60, rot: Math.PI / 2 },
      { x: -115, z: 12, rot: 0 },
      { x: 135, z: -28, rot: 0 },
      { x: 135, z: 108, rot: 0 },
    ];
    const spot = candidates[Math.floor(Math.random() * candidates.length)];
    if (Math.hypot(spot.x - this.player.x, spot.z - this.player.z) < 42) return;

    for (const off of [-5.2, 0, 5.2]) {
      const bx = spot.rot === 0 ? spot.x + off : spot.x;
      const bz = spot.rot === 0 ? spot.z : spot.z + off;
      this.world.spawnProp('barrier', bx, bz, spot.rot, 1.3);
      this.roadblockProps.push(this.world.props[this.world.props.length - 1]);
      this.world.spawnProp('cone', bx + (off > 0 ? 1.5 : -1.5), bz + 2.4, 0, 0.55);
      this.roadblockProps.push(this.world.props[this.world.props.length - 1]);
    }
  }

  spawnParticles(x, y, z, color, count = 8, speed = 12, size = 0.45, life = 0.55) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 180) {
        const old = this.particles.shift();
        this.scene.remove(old.mesh);
      }
      const mesh = new THREE.Mesh(this.particleGeo, stdMat(color, { roughness: 0.9 }));
      mesh.position.set(x, y, z);
      const s = size * (0.65 + Math.random() * 0.75);
      mesh.scale.set(s, s, s);
      this.scene.add(mesh);
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.35 + Math.random() * 0.85);
      this.particles.push({
        mesh,
        vx: Math.cos(a) * sp,
        vy: 3.5 + Math.random() * (speed * 0.75),
        vz: Math.sin(a) * sp,
        life,
        maxLife: life,
        gravity: 22,
        grow: false,
      });
    }
  }

  spawnSmoke(x, y, z, color = 0xe8ecee, size = 0.65, life = 0.55) {
    if (this.particles.length > 190) {
      const old = this.particles.shift();
      this.scene.remove(old.mesh);
    }
    const mesh = new THREE.Mesh(
      this.particleGeo,
      stdMat(color, { roughness: 1, transparent: true, opacity: 0.7 })
    );
    mesh.position.set(x, y, z);
    mesh.scale.set(size, size, size);
    this.scene.add(mesh);
    this.particles.push({
      mesh,
      vx: (Math.random() - 0.5) * 2.5,
      vy: 3.2 + Math.random() * 2.2,
      vz: (Math.random() - 0.5) * 2.5,
      life,
      maxLife: life,
      gravity: -2.5,
      grow: true,
    });
  }

  addSkidMark(x, z, angle) {
    const m = new THREE.Mesh(this.skidGeo, this.skidMat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = -angle;
    m.position.set(x, 0.225, z);
    this.scene.add(m);
    this.skidMarks.push(m);
    if (this.skidMarks.length > 170) {
      const old = this.skidMarks.shift();
      this.scene.remove(old);
    }
  }

  addScorchMark(x, z) {
    const m = new THREE.Mesh(this.scorchGeo, this.scorchMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.23, z);
    this.scene.add(m);
    this.skidMarks.push(m);
    if (this.skidMarks.length > 180) {
      const old = this.skidMarks.shift();
      this.scene.remove(old);
    }
  }

  showBanner(text, color = '#ffd026') {
    const el = document.getElementById('event-banner');
    if (!el) return;
    el.textContent = text;
    el.style.color = color;
    el.classList.add('show');
    this.bannerTimer = 2.0;
  }

  addScore(points, bumpCombo = false) {
    const gained = Math.round(points * this.combo);
    this.score += gained;
    if (bumpCombo) {
      this.combo = Math.min(8, this.combo + 1);
      this.comboTimer = 4.2;
    } else if (this.comboTimer > 0) {
      this.comboTimer = Math.max(this.comboTimer, 2.2);
    }
  }

  startGame() {
    this.sound.unlock();
    this.state = 'playing';
    this.runTime = 0;
    this.score = 0;
    this.runCoins = 0;
    this.wreckedEnemies = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.wantedStars = 1;
    this.wantedHeat = 0;
    this.unlockedZone = 1;
    this.bustedProgress = 0;
    this.gameOverReason = '';
    this.shakeAmount = 0;
    this.occludedTime = 0;
    this.droneHoldTimer = 0;
    this.droneCamAmount = 0;

    // Clear enemies, heli, shells, skids
    for (const e of this.enemies) this.scene.remove(e.mesh);
    this.enemies = [];
    if (this.heli) {
      this.scene.remove(this.heli.root);
      this.heli = null;
    }
    for (const s of this.shells) {
      this.scene.remove(s.mesh);
      this.scene.remove(s.ring);
    }
    this.shells = [];
    for (const m of this.skidMarks) this.scene.remove(m);
    this.skidMarks = [];

    this.world.resetProps();
    this.world.resetZoneGates();
    this.roadblockProps = [];
    this.initPlayer(this.selectedVehicleId);
    this.initCivilianTraffic();
    this.initPickups();

    // Spawn 2 initial Polish Police cars inside Zone 1 behind the player!
    if (this.cityId === 'bydgoszcz') {
      this.spawnEnemy('police', 0, 146);
      this.spawnEnemy('police', 46, 118);
    } else {
      this.spawnEnemy('police', 0, 134);
      this.spawnEnemy('police', -48, 128);
    }

    this.showBanner('★ POŚCIG ROZPOCZĘTY!', '#ffd026');
    this.updateOverlays();
    this.updateHUD();
  }

  triggerGameOver(reason) {
    if (this.state === 'gameover') return;
    this.state = 'gameover';
    this.gameOverReason = reason;
    this.bustedProgress = 0;

    if (reason === 'ROZBITY!') {
      this.sound.playExplosion();
      haptic('heavy');
      this.spawnParticles(this.player.x, 1.5, this.player.z, 0xff6b1a, 26, 22, 0.85, 0.9);
      this.spawnParticles(this.player.x, 1.2, this.player.z, 0x222222, 16, 15, 0.9, 1.0);
      this.addScorchMark(this.player.x, this.player.z);
    } else if (reason === 'ZATOPIONY!') {
      this.sound.playSplash();
      haptic('warning');
      this.spawnParticles(this.player.x, 0.2, this.player.z, 0x7fd4ff, 28, 18, 0.8, 0.85);
      this.spawnParticles(this.player.x, 0.6, this.player.z, 0xffffff, 16, 14, 0.7, 0.75);
    } else {
      haptic('warning');
    }

    // Save best & coins (with fair score bonus payout so players can upgrade & unlock Tank/Plane!)
    const finalScore = Math.floor(this.score);
    const scoreBonus = Math.min(250, Math.floor(finalScore / 35));
    const totalEarned = this.runCoins + scoreBonus;
    const isNewBest = finalScore > this.save.bestScore;
    if (isNewBest) this.save.bestScore = finalScore;
    this.save.totalCoins += totalEarned;
    this.persistSave();

    document.getElementById('go-title').textContent = reason;
    document.getElementById('go-score').textContent = finalScore.toLocaleString('pl-PL');
    document.getElementById('go-best').textContent = this.save.bestScore.toLocaleString('pl-PL') + (isNewBest ? ' NOWY!' : '');
    document.getElementById('go-time').textContent = this.formatTime(this.runTime);
    document.getElementById('go-wrecked').textContent = String(this.wreckedEnemies);
    document.getElementById('go-coins').textContent = `+${totalEarned} zł (${this.runCoins} + bonus ${scoreBonus})`;

    this.updateOverlays();
    this.renderGarageUI();
  }

  formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  toggleMap() {
    if (this.state === 'playing') {
      this.state = 'map';
      this.updateOverlays();
      this.drawMapTo(this.bigMapCtx, this.bigMapCanvas.width, this.bigMapCanvas.height, true);
    } else if (this.state === 'map') {
      this.state = 'playing';
      this.updateOverlays();
    }
  }

  togglePause() {
    if (this.state === 'map') {
      this.state = 'playing';
      this.updateOverlays();
      return;
    }
    if (this.state === 'playing') {
      this.state = 'paused';
      this.updateOverlays();
    } else if (this.state === 'paused') {
      this.state = 'playing';
      this.updateOverlays();
    }
  }

  openGarage() {
    this.state = 'menu';
    this.updateOverlays();
    this.renderGarageUI();
  }

  updateOverlays() {
    if (this.state !== 'playing' && this.simplePointers && (this.simplePointers.size > 0 || this.simpleBrakeHeld)) {
      this.simplePointers.clear();
      this.simpleBrakeHeld = false;
      this.touchInput.left = this.touchInput.right = this.touchInput.brake = this.touchInput.drift = false;
      document.getElementById('steer-zone-left')?.classList.remove('pressed');
      document.getElementById('steer-zone-right')?.classList.remove('pressed');
      document.getElementById('simple-brake')?.classList.remove('pressed');
      document.getElementById('both-brake-hint')?.classList.remove('braking');
    }
    document.getElementById('menu-overlay').classList.toggle('hidden', this.state !== 'menu');
    document.getElementById('hud').classList.toggle('hidden', this.state === 'menu');
    document.getElementById('pause-overlay').classList.toggle('hidden', this.state !== 'paused');
    document.getElementById('map-overlay').classList.toggle('hidden', this.state !== 'map');
    document.getElementById('gameover-overlay').classList.toggle('hidden', this.state !== 'gameover');
  }

  renderGarageUI() {
    const list = document.getElementById('vehicle-list');
    if (!list) return;
    list.innerHTML = '';
    const walletEl = document.getElementById('menu-coins');
    if (walletEl) walletEl.textContent = `${this.save.totalCoins} zł`;

    for (const v of VEHICLES) {
      const unlocked = this.save.unlocked.includes(v.id);
      const selected = this.selectedVehicleId === v.id;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `veh-card${selected ? ' selected' : ''}${!unlocked ? ' locked' : ''}`;
      const swatch = '#' + v.color.toString(16).padStart(6, '0');
      card.innerHTML = `
        <span class="veh-swatch" style="background:${swatch}"></span>
        <span class="veh-info">
          <strong>${v.name}</strong>
          <small>${unlocked ? v.subtitle : `Odblokuj: ${v.cost} zł`}</small>
        </span>
        <span class="veh-badge">${unlocked ? (selected ? '✓' : 'WYBIERZ') : `${v.cost} zł`}</span>
      `;
      card.addEventListener('click', () => {
        this.sound.unlock();
        if (unlocked) {
          this.selectedVehicleId = v.id;
          this.save.selectedVehicleId = v.id;
          this.persistSave();
          this.initPlayer(v.id);
          this.sound.playCoin();
        } else if (this.save.totalCoins >= v.cost) {
          this.save.totalCoins -= v.cost;
          this.save.unlocked.push(v.id);
          this.selectedVehicleId = v.id;
          this.save.selectedVehicleId = v.id;
          this.persistSave();
          this.initPlayer(v.id);
          this.sound.playPowerup('turbo');
        } else {
          this.sound.playImpact(0.35);
        }
        this.renderGarageUI();
      });
      list.appendChild(card);
    }

    // Render per-vehicle upgrade buttons for selected unlocked vehicle
    const upBar = document.getElementById('upgrade-bar');
    if (!upBar) return;
    upBar.innerHTML = '';
    const selSpec = this.getVehicleSpec(this.selectedVehicleId);
    const up = this.getUpgrades(selSpec.id);
    for (const meta of UPGRADE_META) {
      const lvl = up[meta.key] || 0;
      const maxed = lvl >= UPGRADE_COSTS.length;
      const cost = maxed ? 0 : UPGRADE_COSTS[lvl];
      const canBuy = !maxed && this.save.totalCoins >= cost;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `up-btn${maxed ? ' maxed' : ''}${canBuy ? ' affordable' : ''}`;
      btn.innerHTML = `
        <span class="up-title">${meta.icon} ${meta.label} <small>Lv.${lvl}/${UPGRADE_COSTS.length}</small></span>
        <span class="up-pips">${UPGRADE_COSTS.map((_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</span>
        <strong class="up-cost">${maxed ? 'MAX' : `${cost} zł`}</strong>
      `;
      btn.addEventListener('click', () => {
        this.sound.unlock();
        if (maxed) return;
        if (this.save.totalCoins >= cost) {
          this.save.totalCoins -= cost;
          up[meta.key] = lvl + 1;
          this.persistSave();
          this.initPlayer(selSpec.id);
          this.sound.playPowerup('turbo');
          this.renderGarageUI();
        } else {
          this.sound.playImpact(0.35);
        }
      });
      upBar.appendChild(btn);
    }
  }

  bindEvents() {
    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    });

    window.addEventListener('keydown', (e) => {
      const code = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        e.preventDefault();
      }
      this.keys.add(code);

      if (this.state === 'menu' && (code === 'Enter' || code === 'Space')) {
        this.startGame();
      } else if (this.state === 'gameover' && (code === 'Enter' || code === 'KeyR' || code === 'Space')) {
        this.startGame();
      } else if (code === 'KeyP' || code === 'Escape') {
        this.togglePause();
      } else if (code === 'KeyM' && (this.state === 'playing' || this.state === 'map')) {
        this.toggleMap();
      } else if (code === 'KeyN') {
        this.updateMuteBtn(this.sound.toggleMute());
      } else if ((code === 'ShiftLeft' || code === 'ShiftRight') && this.state === 'playing') {
        this.activateTurbo();
      } else if ((code === 'KeyF' || code === 'KeyE') && this.state === 'playing' && this.player && this.player.isTank) {
        this.firePlayerCannon();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    // City switcher pills (Warszawa / Bydgoszcz)
    document.querySelectorAll('[data-city]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sound.unlock();
        this.switchCity(btn.dataset.city);
      });
    });

    // Buttons
    document.getElementById('btn-play').addEventListener('click', () => this.startGame());
    document.getElementById('btn-retry').addEventListener('click', () => this.startGame());
    document.getElementById('btn-garage').addEventListener('click', () => this.openGarage());
    document.getElementById('btn-resume').addEventListener('click', () => this.togglePause());
    document.getElementById('btn-pause-restart').addEventListener('click', () => this.startGame());
    document.getElementById('btn-pause-menu').addEventListener('click', () => this.openGarage());
    document.getElementById('btn-pause').addEventListener('click', () => this.togglePause());

    const muteBtn = document.getElementById('btn-mute');
    muteBtn.addEventListener('click', () => {
      this.sound.unlock();
      this.updateMuteBtn(this.sound.toggleMute());
    });

    const touchModeBtn = document.getElementById('btn-touchmode');
    if (touchModeBtn) {
      touchModeBtn.addEventListener('click', () => {
        this.sound.unlock();
        this.toggleTouchMode();
      });
    }

    const autoGasBtn = document.getElementById('btn-autogas');
    autoGasBtn.addEventListener('click', () => {
      this.autoGas = !this.autoGas;
      autoGasBtn.textContent = this.autoGas ? 'AUTO-GAZ: WŁ' : 'AUTO-GAZ: WYŁ';
      autoGasBtn.classList.toggle('active', this.autoGas);
    });
    this.applyTouchMode();

    // ORIGINAL SMASHY-ROAD STYLE: full-screen Left/Right steering zones + both thumbs = brake!
    const zoneL = document.getElementById('steer-zone-left');
    const zoneR = document.getElementById('steer-zone-right');
    const brakeHint = document.getElementById('both-brake-hint');
    const syncSimpleZones = () => {
      let hasL = false;
      let hasR = false;
      for (const side of this.simplePointers.values()) {
        if (side === 'left') hasL = true;
        else if (side === 'right') hasR = true;
      }
      const both = hasL && hasR;
      this.touchInput.left = hasL && !both;
      this.touchInput.right = hasR && !both;
      this.touchInput.brake = both || !!this.simpleBrakeHeld;
      zoneL?.classList.toggle('pressed', hasL);
      zoneR?.classList.toggle('pressed', hasR);
      brakeHint?.classList.toggle('braking', this.touchInput.brake);
    };
    const bindZone = (el, side) => {
      if (!el) return;
      el.addEventListener('pointerdown', (ev) => {
        if (this.state !== 'playing') return;
        ev.preventDefault();
        this.sound.unlock();
        el.setPointerCapture?.(ev.pointerId);
        this.simplePointers.set(ev.pointerId, side);
        syncSimpleZones();
      });
      const release = (ev) => {
        if (this.simplePointers.delete(ev.pointerId)) syncSimpleZones();
      };
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
    };
    bindZone(zoneL, 'left');
    bindZone(zoneR, 'right');

    const simpleBrake = document.getElementById('simple-brake');
    if (simpleBrake) {
      const setB = (v) => (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.sound.unlock();
        if (v) simpleBrake.setPointerCapture?.(ev.pointerId);
        this.simpleBrakeHeld = v;
        this.touchInput.brake = v || (this.simplePointers.size > 0 && Array.from(this.simplePointers.values()).includes('left') && Array.from(this.simplePointers.values()).includes('right'));
        simpleBrake.classList.toggle('pressed', v);
        brakeHint?.classList.toggle('braking', this.touchInput.brake);
      };
      simpleBrake.addEventListener('pointerdown', setB(true));
      simpleBrake.addEventListener('pointerup', setB(false));
      simpleBrake.addEventListener('pointercancel', setB(false));
    }

    const simpleDrift = document.getElementById('simple-drift');
    if (simpleDrift) {
      const setD = (v) => (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.sound.unlock();
        if (v) simpleDrift.setPointerCapture?.(ev.pointerId);
        this.touchInput.drift = v;
        simpleDrift.classList.toggle('pressed', v);
      };
      simpleDrift.addEventListener('pointerdown', setD(true));
      simpleDrift.addEventListener('pointerup', setD(false));
      simpleDrift.addEventListener('pointercancel', setD(false));
    }

    const simpleTurbo = document.getElementById('simple-turbo');
    if (simpleTurbo) {
      simpleTurbo.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.sound.unlock();
        simpleTurbo.classList.add('pressed');
        if (this.player && this.player.isTank) this.firePlayerCannon();
        else this.activateTurbo();
      });
      const clr = () => simpleTurbo.classList.remove('pressed');
      simpleTurbo.addEventListener('pointerup', clr);
      simpleTurbo.addEventListener('pointercancel', clr);
    }

    // Expandable map click bindings (pauses game!)
    const minimapBtn = document.getElementById('minimap-btn');
    if (minimapBtn) {
      minimapBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.sound.unlock();
        if (this.state === 'playing' || this.state === 'map') this.toggleMap();
      });
    }
    const closeMapBtn = document.getElementById('btn-close-map');
    if (closeMapBtn) closeMapBtn.addEventListener('click', () => this.toggleMap());
    const bigMapEl = document.getElementById('big-map');
    if (bigMapEl) bigMapEl.addEventListener('click', () => this.toggleMap());
    const mapOverlay = document.getElementById('map-overlay');
    if (mapOverlay) {
      mapOverlay.addEventListener('click', (ev) => {
        if (ev.target === mapOverlay) this.toggleMap();
      });
    }

    // Touch controls with slide-to-steer thumb pad & safe multi-touch capture!
    const steerPad = document.getElementById('touch-steer-pad');
    const leftBtn = document.getElementById('touch-left');
    const rightBtn = document.getElementById('touch-right');
    if (steerPad && leftBtn && rightBtn) {
      const updateSteerFromX = (clientX) => {
        const rect = steerPad.getBoundingClientRect();
        const mid = rect.left + rect.width / 2;
        const dead = rect.width * 0.05;
        const isL = clientX < mid - dead;
        const isR = clientX > mid + dead;
        this.touchInput.left = isL;
        this.touchInput.right = isR;
        leftBtn.classList.toggle('pressed', isL);
        rightBtn.classList.toggle('pressed', isR);
      };
      const clearSteer = () => {
        this.touchInput.left = false;
        this.touchInput.right = false;
        leftBtn.classList.remove('pressed');
        rightBtn.classList.remove('pressed');
      };
      steerPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        this.sound.unlock();
        steerPad.setPointerCapture?.(ev.pointerId);
        updateSteerFromX(ev.clientX);
      });
      steerPad.addEventListener('pointermove', (ev) => {
        if (ev.buttons === 0 && ev.pointerType === 'mouse') return;
        if (!steerPad.hasPointerCapture?.(ev.pointerId) && ev.pointerType !== 'touch') return;
        ev.preventDefault();
        updateSteerFromX(ev.clientX);
      });
      steerPad.addEventListener('pointerup', clearSteer);
      steerPad.addEventListener('pointercancel', clearSteer);
    }

    const bindHold = (id, key) => {
      const el = document.getElementById(id);
      if (!el) return;
      const set = (v) => (ev) => {
        ev.preventDefault();
        this.sound.unlock();
        if (v) el.setPointerCapture?.(ev.pointerId);
        this.touchInput[key] = v;
        el.classList.toggle('pressed', v);
      };
      el.addEventListener('pointerdown', set(true));
      el.addEventListener('pointerup', set(false));
      el.addEventListener('pointercancel', set(false));
    };
    bindHold('touch-gas', 'gas');
    bindHold('touch-brake', 'brake');
    bindHold('touch-drift', 'drift');

    const touchTurbo = document.getElementById('touch-turbo');
    if (touchTurbo) {
      touchTurbo.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        this.sound.unlock();
        touchTurbo.classList.add('pressed');
        if (this.player && this.player.isTank) this.firePlayerCannon();
        else this.activateTurbo();
      });
      const clearT = () => touchTurbo.classList.remove('pressed');
      touchTurbo.addEventListener('pointerup', clearT);
      touchTurbo.addEventListener('pointercancel', clearT);
    }
  }

  firePlayerCannon() {
    const p = this.player;
    if (!p || !p.isTank || p.cannonCooldown > 0) return;
    p.cannonCooldown = 1.05;
    const tx = p.x + Math.sin(p.angle) * 34;
    const tz = p.z + Math.cos(p.angle) * 34;
    this.fireTankShell(p.x + Math.sin(p.angle) * 4.5, p.z + Math.cos(p.angle) * 4.5, tx, tz, true);
    this.sound.playExplosion();
    haptic('heavy');
    this.shakeAmount = Math.max(this.shakeAmount, 0.7);
  }

  updateMuteBtn(muted) {
    document.getElementById('btn-mute').textContent = muted ? '🔇' : '🔊';
  }

  activateTurbo() {
    if (!this.player || this.player.turbo < 25 || this.player.turboActive > 0) return;
    this.player.turboActive = this.player.spec.turboDuration || 2.6;
    this.player.turbo = Math.max(0, this.player.turbo - 45);
    this.sound.playPowerup('turbo');
    haptic('success');
    this.showBanner('TURBO!', '#ff6b1a');
  }

  loop(now) {
    requestAnimationFrame(this.loop);
    const rawDt = (now - this.lastFrame) / 1000;
    this.lastFrame = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.time += dt;

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (this.state !== 'paused' && this.state !== 'map') {
      this.world.update(dt, this.time);
      this.updateTrams(dt);
      this.updateCivilianTraffic(dt);
      this.updateParticles(dt);

      if (this.state === 'playing') {
        this.updatePlaying(dt);
      } else {
        this.sound.updateContinuous(dt, { active: false });
      }
    } else {
      this.sound.updateContinuous(dt, { active: false });
    }

    this.updateCamera(dt);
    this.renderer.render(this.scene, this.camera);
    if (this.state === 'playing' || this.state === 'gameover') {
      this.drawMinimap();
    } else if (this.state === 'map') {
      this.drawMapTo(this.bigMapCtx, this.bigMapCanvas.width, this.bigMapCanvas.height, true);
    }
  }

  updatePlaying(dt) {
    this.runTime += dt;
    this.wantedHeat += dt; // steady +1 heat/sec independent of score combo!
    this.addScore(dt * 12, false);

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 1;
    }
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) {
        document.getElementById('event-banner').classList.remove('show');
      }
    }

    this.updateStreetZones();
    this.updateWantedLevel();
    this.updatePlayer(dt);
    this.updateEnemies(dt);
    this.updateHelicopter(dt);
    this.updateShells(dt);
    this.updatePickups(dt);
    this.checkBusted(dt);
    this.updateHUD();

    // Continuous audio
    let closestPol = 999;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - this.player.x, e.z - this.player.z);
      if (d < closestPol) closestPol = d;
    }
    const heliDist = this.heli
      ? Math.hypot(this.heli.x - this.player.x, this.heli.z - this.player.z)
      : 999;

    this.sound.updateContinuous(dt, {
      active: true,
      speedRatio: Math.abs(this.player.speed) / this.player.spec.maxSpeed,
      drifting: this.player.drifting && Math.abs(this.player.speed) > 12,
      turbo: this.player.turboActive > 0,
      closestPoliceDist: closestPol,
      heliDist,
    });
  }

  updateStreetZones() {
    const zones = this.city.zones;
    if (this.unlockedZone >= zones.length) return;
    const next = zones[this.unlockedZone];
    if (this.runTime >= next.minTime || this.score >= next.minScore) {
      this.unlockedZone = next.id;
      this.world.setUnlockedZone(next.id);
      this.sound.playPowerup('turbo');
      haptic('success');
      this.showBanner(`🚧 OTWARTO: ${next.name}`, '#2ecc71');
      // Dust puff celebration on each newly opened gate
      for (const zg of this.world.zoneGates) {
        if (zg.zone === next.id) {
          this.spawnParticles(zg.cx, 1.5, zg.cz, 0xffd026, 8, 10, 0.45, 0.6);
        }
      }
      // Small cash bonus for expanding the chase district!
      this.runCoins += 15;
    }
  }

  updateWantedLevel() {
    let target = 1;
    for (const t of WANTED_THRESHOLDS) {
      if (this.wantedHeat >= t.minHeat) target = t.stars;
    }
    if (target > this.wantedStars) {
      this.wantedStars = target;
      const cfg = WANTED_THRESHOLDS[target - 1];
      this.sound.playWantedUp();
      this.showBanner(`★ ${target} — ${cfg.label}!`, target >= 4 ? '#ff3b30' : '#ffd026');
      if (cfg.roadblocks) this.spawnRoadblock();
    }

    const cfg = WANTED_THRESHOLDS[this.wantedStars - 1];
    const alivePolice = this.enemies.filter((e) => e.alive && e.type === 'police').length;
    const aliveSwat = this.enemies.filter((e) => e.alive && e.type === 'swat').length;
    const aliveTanks = this.enemies.filter((e) => e.alive && e.type === 'tank').length;

    if (alivePolice < cfg.maxPolice && Math.random() < 0.03) {
      const sp = this.findEnemySpawnPoint();
      if (sp) this.spawnEnemy('police', sp.x, sp.z);
    }
    if (aliveSwat < cfg.maxSwat && Math.random() < 0.02) {
      const sp = this.findEnemySpawnPoint();
      if (sp) this.spawnEnemy('swat', sp.x, sp.z);
    }
    if (cfg.tank && aliveTanks < 1 && Math.random() < 0.015) {
      const sp = this.findEnemySpawnPoint();
      if (sp) this.spawnEnemy('tank', sp.x, sp.z);
    }
    if (cfg.heli && !this.heli) {
      this.ensureHelicopter();
    }
    if (cfg.roadblocks && Math.random() < 0.0025) {
      this.spawnRoadblock();
    }
  }

  findEnemySpawnPoint() {
    // Spawn on a road avenue inside currently unlocked city districts!
    const zones = this.city.zones;
    const b = zones[Math.max(0, this.unlockedZone - 1)].bounds;
    for (let tries = 0; tries < 12; tries++) {
      const isNS = Math.random() > 0.5;
      let x, z;
      if (isNS) {
        const road = this.city.roadsNS[Math.floor(Math.random() * this.city.roadsNS.length)];
        x = road.x;
        z = this.player.z + (Math.random() > 0.5 ? 1 : -1) * (58 + Math.random() * 42);
      } else {
        const road = this.city.roadsEW[Math.floor(Math.random() * this.city.roadsEW.length)];
        z = road.z;
        x = this.player.x + (Math.random() > 0.5 ? 1 : -1) * (58 + Math.random() * 42);
      }
      if (x < b.minX + 6 || x > b.maxX - 6 || z < b.minZ + 6 || z > b.maxZ - 6) continue;
      if (this.isPointInRiver(x, z)) continue;
      if (Math.hypot(x - this.player.x, z - this.player.z) < 52) continue;
      if (this.pointInBuilding(x, z, 3.0)) continue;
      return { x, z };
    }
    return null;
  }

  isPointInRiver(x, z) {
    if (this.cityId === 'bydgoszcz') {
      const r = BYDGOSZCZ_RIVER;
      if (z > r.minZ + 1.5 && z < r.maxZ - 1.5) {
        const onBridge = r.bridges.some((br) => Math.abs(x - br.x) < br.width / 2 - 0.5);
        const onIsland = x > r.island.minX && x < r.island.maxX && z > r.island.minZ && z < r.island.maxZ;
        return !onBridge && !onIsland;
      }
      return false;
    }
    if (x > WORLD.RIVER_START_X + 1.5 && x < WORLD.RIVER_END_X - 1.5) {
      return Math.abs(z - BRIDGE.z) >= BRIDGE.width / 2 - 0.5;
    }
    return false;
  }

  pointInBuilding(x, z, pad = 1.5) {
    for (const c of this.world.colliders) {
      if (c.active === false) continue;
      if (x > c.minX - pad && x < c.maxX + pad && z > c.minZ - pad && z < c.maxZ + pad) return true;
    }
    for (const c of this.world.circleColliders) {
      if (Math.hypot(x - c.x, z - c.z) < c.r + pad) return true;
    }
    return false;
  }

  updatePlayer(dt) {
    const p = this.player;
    const spec = p.spec;

    const up = this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touchInput.gas;
    const down = this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.touchInput.brake;
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touchInput.left;
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touchInput.right;
    const driftKey = this.keys.has('Space') || this.touchInput.drift;

    const gas = up || (this.autoGas && !down);

    if (p.cannonCooldown > 0) p.cannonCooldown -= dt;
    if (p.turboActive > 0) p.turboActive = Math.max(0, p.turboActive - dt);
    else p.turbo = Math.min(100, p.turbo + dt * 4.2 * (spec.turboRechargeMul || 1));

    if (p.invuln > 0) p.invuln -= dt;

    // Spin airplane propeller & fly gracefully over buildings, traffic, trams and Wisła!
    if (p.isPlane) {
      if (p.prop) p.prop.rotation.z += dt * 42;
      const desiredSpd = up ? spec.maxSpeed * (p.turboActive > 0 ? 1.32 : 1) : down ? spec.maxSpeed * 0.45 : spec.maxSpeed * 0.78;
      p.speed += (desiredSpd - p.speed) * Math.min(1, dt * 4.2);
      const steerInput = (left ? 1 : 0) - (right ? 1 : 0);
      p.angle += steerInput * spec.turnRate * dt;
      p.vx = Math.sin(p.angle) * p.speed;
      p.vz = Math.cos(p.angle) * p.speed;
      p.x = Math.max(-218, Math.min(274, p.x + p.vx * dt));
      p.z = Math.max(-172, Math.min(218, p.z + p.vz * dt));
      p.y = 14 + Math.sin(this.time * 2.2) * 0.65;
      p.drifting = false;
      p.mesh.position.set(p.x, p.y, p.z);
      p.mesh.rotation.y = p.angle;
      p.steerVisual += (steerInput * 0.42 - p.steerVisual) * Math.min(1, dt * 8);
      p.body.rotation.z = -p.steerVisual;
      p.body.rotation.x = up ? -0.06 : down ? 0.06 : 0;
      if (p.turboActive > 0 && Math.random() < 0.75) {
        this.spawnSmoke(p.x - Math.sin(p.angle) * 3.4, p.y + 0.5, p.z - Math.cos(p.angle) * 3.4, 0xff9f1a, 0.7, 0.35);
      }
      if (p.hp <= 0) this.triggerGameOver('ROZBITY!');
      return;
    }

    const fx = Math.sin(p.angle);
    const fz = Math.cos(p.angle);
    const rx = Math.cos(p.angle);
    const rz = -Math.sin(p.angle);

    // Decompose into forward & lateral velocity
    let fwdVel = p.vx * fx + p.vz * fz;
    let latVel = p.vx * rx + p.vz * rz;

    const maxSpd = spec.maxSpeed * (p.turboActive > 0 ? 1.42 : 1);
    const accel = spec.accel * (p.turboActive > 0 ? 1.7 : 1);

    if (gas) {
      fwdVel += accel * dt;
    } else if (down) {
      if (fwdVel > 4) fwdVel -= spec.brake * dt;
      else fwdVel -= accel * 0.95 * dt;
    } else {
      // Natural rolling friction
      fwdVel *= Math.exp(-1.5 * dt);
    }

    if (driftKey) {
      fwdVel *= Math.exp(-0.9 * dt);
    }

    // Clamp forward & reverse speed
    fwdVel = Math.max(-spec.maxSpeed * 0.45, Math.min(maxSpd, fwdVel));

    // Steering responsiveness (slightly smoother in mobile simple mode so taps carve clean arcs!)
    const steerInput = (left ? 1 : 0) - (right ? 1 : 0);
    const speedFactor = Math.min(1, Math.abs(fwdVel) / 10);
    const revSign = fwdVel >= -0.5 ? 1 : -1;
    const turnBoost = driftKey ? 1.28 : 1;
    const mobileEase = this.isTouchDevice && this.touchMode === 'simple' ? 0.82 : 1;
    p.angle += steerInput * spec.turnRate * turnBoost * mobileEase * speedFactor * revSign * dt;

    // Lateral grip (drift when Space held or hard high-speed turn!)
    const isSliding = driftKey || Math.abs(latVel) > 10.5;
    const lateralGrip = driftKey ? spec.driftGrip : spec.grip;
    latVel *= Math.exp(-lateralGrip * dt);

    // Reconstruct world velocity along new facing
    const nfx = Math.sin(p.angle);
    const nfz = Math.cos(p.angle);
    const nrx = Math.cos(p.angle);
    const nrz = -Math.sin(p.angle);
    p.vx = nfx * fwdVel + nrx * latVel;
    p.vz = nfz * fwdVel + nrz * latVel;
    p.speed = fwdVel;

    p.drifting = isSliding && Math.abs(fwdVel) > 11 && (Math.abs(steerInput) > 0 || Math.abs(latVel) > 6);

    // Drift bonus points & turbo charge!
    if (p.drifting) {
      this.addScore(dt * 28, false);
      p.turbo = Math.min(100, p.turbo + dt * 11);
      p.skidTimer -= dt;
      if (p.skidTimer <= 0) {
        p.skidTimer = 0.04;
        const backX = p.x - nfx * (spec.length * 0.34);
        const backZ = p.z - nfz * (spec.length * 0.34);
        this.addSkidMark(backX + nrx * (spec.width * 0.38), backZ + nrz * (spec.width * 0.38), p.angle);
        this.addSkidMark(backX - nrx * (spec.width * 0.38), backZ - nrz * (spec.width * 0.38), p.angle);
        this.spawnSmoke(backX + (Math.random() - 0.5) * 1.4, 0.3, backZ + (Math.random() - 0.5) * 1.4, 0xeef2f5, 0.65, 0.5);
      }
    }

    // Turbo flame exhaust
    if (p.turboActive > 0 && Math.random() < 0.7) {
      const bx = p.x - nfx * (spec.length * 0.52);
      const bz = p.z - nfz * (spec.length * 0.52);
      this.spawnSmoke(bx, 0.55, bz, Math.random() > 0.4 ? 0xff7b1a : 0xffe066, 0.7, 0.25);
    }

    // Damage smoke/fire
    const hpRatio = p.hp / p.maxHp;
    if (hpRatio < 0.55) {
      p.smokeTimer -= dt;
      if (p.smokeTimer <= 0) {
        p.smokeTimer = hpRatio < 0.28 ? 0.08 : 0.16;
        const hx = p.x + nfx * (spec.length * 0.3);
        const hz = p.z + nfz * (spec.length * 0.3);
        const col = hpRatio < 0.28 ? (Math.random() > 0.5 ? 0xff5722 : 0x222222) : 0x6e7378;
        this.spawnSmoke(hx, 1.3, hz, col, hpRatio < 0.28 ? 0.85 : 0.6, 0.6);
      }
    }

    // Integrate position
    p.x += p.vx * dt;
    p.z += p.vz * dt;

    // Resolve static building/roundabout collisions with smooth sliding
    this.resolveStaticCollisions(p, true);

    // Check smashable street props!
    for (const prop of this.world.props) {
      if (!prop.alive) continue;
      const dx = prop.x - p.x;
      const dz = prop.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist < p.r + prop.r) {
        this.smashProp(prop, p.vx, p.vz);
        p.vx *= 0.96;
        p.vz *= 0.96;
        this.addScore(prop.kind === 'bus_stop' || prop.kind === 'kiosk' ? 45 : 20, true);
        this.wantedHeat += prop.kind === 'bus_stop' || prop.kind === 'kiosk' ? 0.8 : 0.25;
        this.sound.playPropSmash();
        haptic('light');
        this.shakeAmount = Math.max(this.shakeAmount, 0.35);
      }
    }

    // Check river drowning (Wisła in Warszawa, Brda outside bridges & Wyspa Młyńska in Bydgoszcz!)
    if (this.isPointInRiver(p.x, p.z)) {
      this.triggerGameOver('ZATOPIONY!');
      return;
    }

    // Visual update + chassis body roll & pitch
    p.mesh.position.set(p.x, p.y, p.z);
    p.mesh.rotation.y = p.angle;
    p.steerVisual += (steerInput * 0.11 * speedFactor - p.steerVisual) * Math.min(1, dt * 10);
    p.body.rotation.z = -p.steerVisual;
    p.body.rotation.x = gas ? -0.045 : down ? 0.055 : 0;

    if (p.hp <= 0) {
      this.triggerGameOver('ROZBITY!');
    }
  }

  smashProp(prop, impactVx, impactVz) {
    prop.alive = false;
    prop.life = 2.4;
    const sp = Math.hypot(impactVx, impactVz);
    const boost = Math.max(12, sp * 0.9);
    const nx = sp > 1 ? impactVx / sp : Math.random() - 0.5;
    const nz = sp > 1 ? impactVz / sp : Math.random() - 0.5;
    prop.vx = nx * boost + (Math.random() - 0.5) * 9;
    prop.vz = nz * boost + (Math.random() - 0.5) * 9;
    prop.vy = 9 + Math.random() * 8;
    prop.rx = (Math.random() - 0.5) * 14;
    prop.ry = (Math.random() - 0.5) * 12;
    prop.rz = (Math.random() - 0.5) * 14;

    const particleColor = prop.kind === 'tree' ? 0x4ea641 : prop.kind === 'barrier' ? 0xd42b2b : 0xffd026;
    this.spawnParticles(prop.x, 1.4, prop.z, particleColor, 6, 11, 0.4, 0.45);
  }

  resolveStaticCollisions(ent, isPlayer = false) {
    let hitStrength = 0;

    // AABBs (skip deactivated roadworks gates!)
    for (const box of this.world.colliders) {
      if (box.active === false) continue;
      const closestX = Math.max(box.minX, Math.min(ent.x, box.maxX));
      const closestZ = Math.max(box.minZ, Math.min(ent.z, box.maxZ));
      const dx = ent.x - closestX;
      const dz = ent.z - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < ent.r * ent.r) {
        let nx = 0;
        let nz = 0;
        let overlap = 0;
        if (distSq > 0.0001) {
          const dist = Math.sqrt(distSq);
          nx = dx / dist;
          nz = dz / dist;
          overlap = ent.r - dist;
        } else {
          // Inside box — push to nearest edge
          const dLeft = Math.abs(ent.x - box.minX);
          const dRight = Math.abs(box.maxX - ent.x);
          const dTop = Math.abs(ent.z - box.minZ);
          const dBot = Math.abs(box.maxZ - ent.z);
          const minD = Math.min(dLeft, dRight, dTop, dBot);
          if (minD === dLeft) { nx = -1; overlap = dLeft + ent.r; }
          else if (minD === dRight) { nx = 1; overlap = dRight + ent.r; }
          else if (minD === dTop) { nz = -1; overlap = dTop + ent.r; }
          else { nz = 1; overlap = dBot + ent.r; }
        }
        ent.x += nx * overlap;
        ent.z += nz * overlap;
        const vn = ent.vx * nx + ent.vz * nz;
        if (vn < 0) {
          hitStrength = Math.max(hitStrength, -vn);
          // Smooth slide + slight bounce so players never stick!
          ent.vx -= 1.28 * vn * nx;
          ent.vz -= 1.28 * vn * nz;
          ent.vx *= 0.92;
          ent.vz *= 0.92;
        }
      }
    }

    // Circle colliders (roundabouts, Rotunda, Patelnia, Fountain)
    for (const cc of this.world.circleColliders) {
      const dx = ent.x - cc.x;
      const dz = ent.z - cc.z;
      const dist = Math.hypot(dx, dz);
      const minD = ent.r + cc.r;
      if (dist < minD) {
        const nx = dist > 0.001 ? dx / dist : 1;
        const nz = dist > 0.001 ? dz / dist : 0;
        ent.x += nx * (minD - dist);
        ent.z += nz * (minD - dist);
        const vn = ent.vx * nx + ent.vz * nz;
        if (vn < 0) {
          hitStrength = Math.max(hitStrength, -vn);
          ent.vx -= 1.25 * vn * nx;
          ent.vz -= 1.25 * vn * nz;
        }
      }
    }

    if (isPlayer && hitStrength > 15) {
      this.sound.playImpact(hitStrength / 42);
      this.shakeAmount = Math.max(this.shakeAmount, Math.min(1.0, hitStrength / 45));
      this.spawnParticles(ent.x, 0.9, ent.z, 0xffe066, 5, 10, 0.3, 0.3);
      if (ent.turboActive <= 0 && ent.invuln <= 0) {
        ent.hp -= (hitStrength - 12) * 0.22;
      }
    }
  }

  updateEnemies(dt) {
    const p = this.player;

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];

      if (!e.alive) {
        e.wreckTimer -= dt;
        if (Math.random() < 0.25) {
          this.spawnSmoke(e.x + (Math.random() - 0.5) * 1.4, 1.3, e.z + (Math.random() - 0.5) * 1.4, 0x2a2a2a, 0.9, 0.8);
        }
        if (e.wreckTimer <= 0) {
          this.scene.remove(e.mesh);
          this.enemies.splice(i, 1);
        }
        continue;
      }

      // Flash police lightbar
      e.flashPhase += dt * 11;
      if (e.hitCooldown > 0) e.hitCooldown -= dt;
      if (e.redMat && e.blueMat) {
        const flip = Math.sin(e.flashPhase) > 0;
        e.redMat.emissiveIntensity = flip ? 2.8 : 0.2;
        e.blueMat.emissiveIntensity = flip ? 0.2 : 2.8;
      }

      // Predictive pursuit target
      const distToP = Math.hypot(p.x - e.x, p.z - e.z);
      const lead = Math.min(0.65, distToP / 85);
      let tx = p.x + p.vx * lead;
      let tz = p.z + p.vz * lead;

      // Simple obstacle avoidance whisker steering
      const desiredAngle = Math.atan2(tx - e.x, tz - e.z);
      let steerAngle = desiredAngle;
      const probeDist = 11;
      const probeX = e.x + Math.sin(e.angle) * probeDist;
      const probeZ = e.z + Math.cos(e.angle) * probeDist;
      if (this.pointInBuilding(probeX, probeZ, 2.2)) {
        const leftClear = !this.pointInBuilding(
          e.x + Math.sin(e.angle + 0.7) * probeDist,
          e.z + Math.cos(e.angle + 0.7) * probeDist,
          2.0
        );
        const rightClear = !this.pointInBuilding(
          e.x + Math.sin(e.angle - 0.7) * probeDist,
          e.z + Math.cos(e.angle - 0.7) * probeDist,
          2.0
        );
        steerAngle = e.angle + (leftClear ? 0.95 : rightClear ? -0.95 : 1.4);
      }

      // Smooth turn toward target with realistic weight & cornering inertia
      let diff = steerAngle - e.angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const turnRate = e.type === 'tank' ? 1.1 : e.type === 'swat' ? 1.65 : 2.05;
      e.angle += Math.max(-turnRate * dt, Math.min(turnRate * dt, diff));

      const cornerSlow = Math.abs(diff) > 0.7 ? 0.78 : 1.0;
      const catchUp = distToP > 95 ? 1.08 : 1.0;
      const accel = e.type === 'tank' ? 11 : e.type === 'swat' ? 16 : 21;
      const targetSpd = e.maxSpeed * catchUp * cornerSlow;
      if (e.speed < targetSpd) e.speed = Math.min(targetSpd, e.speed + accel * dt);
      else e.speed = Math.max(targetSpd, e.speed - 20 * dt);

      const desiredVx = Math.sin(e.angle) * e.speed;
      const desiredVz = Math.cos(e.angle) * e.speed;
      const gripBlend = Math.min(1, dt * (e.type === 'tank' ? 5.5 : 3.6));
      e.vx += (desiredVx - e.vx) * gripBlend;
      e.vz += (desiredVz - e.vz) * gripBlend;
      e.x += e.vx * dt;
      e.z += e.vz * dt;

      // Stay out of river unless on a bridge
      if (this.cityId === 'warszawa' && e.x > WORLD.RIVER_START_X - 4 && Math.abs(e.z - BRIDGE.z) > BRIDGE.width / 2 - 2) {
        e.x = WORLD.RIVER_START_X - 4;
        e.angle += 1.2 * dt;
      } else if (this.cityId === 'bydgoszcz' && this.isPointInRiver(e.x, e.z)) {
        e.z = e.z < 75 ? BYDGOSZCZ_RIVER.minZ - 2 : BYDGOSZCZ_RIVER.maxZ + 2;
        e.angle += 1.2 * dt;
      }

      this.resolveStaticCollisions(e, false);

      // Smash props too!
      for (const prop of this.world.props) {
        if (!prop.alive) continue;
        if (Math.hypot(prop.x - e.x, prop.z - e.z) < e.r + prop.r) {
          this.smashProp(prop, e.vx, e.vz);
        }
      }

      // Tank turret aims & fires telegraphed artillery shell!
      if (e.type === 'tank' && e.turret) {
        const aimAngle = Math.atan2(p.x - e.x, p.z - e.z) - e.angle;
        e.turret.rotation.y = aimAngle;
        e.fireCooldown -= dt;
        if (e.fireCooldown <= 0 && distToP < 95) {
          e.fireCooldown = 4.6;
          this.fireTankShell(e.x, e.z, p.x + p.vx * 0.45, p.z + p.vz * 0.45);
        }
      }

      // Enemy-vs-enemy gentle separation
      for (let j = i - 1; j >= 0; j--) {
        const o = this.enemies[j];
        const dx = e.x - o.x;
        const dz = e.z - o.z;
        const dist = Math.hypot(dx, dz);
        const minD = e.r + o.r;
        if (dist > 0.01 && dist < minD) {
          const push = (minD - dist) * 0.5;
          const nx = dx / dist;
          const nz = dz / dist;
          e.x += nx * push;
          e.z += nz * push;
          o.x -= nx * push;
          o.z -= nz * push;
        }
      }

      // Enemy-vs-Player collision (skip ground collision when player flies Samolot Iskra!)
      const dx = p.x - e.x;
      const dz = p.z - e.z;
      const dist = Math.hypot(dx, dz);
      const minD = p.r + e.r;
      if (!p.isPlane && dist < minD) {
        const nx = dist > 0.001 ? dx / dist : 1;
        const nz = dist > 0.001 ? dz / dist : 0;
        const overlap = minD - dist;
        p.x += nx * overlap * 0.55;
        p.z += nz * overlap * 0.55;
        e.x -= nx * overlap * 0.45;
        e.z -= nz * overlap * 0.45;

        const rvx = p.vx - e.vx;
        const rvz = p.vz - e.vz;
        const relSpd = Math.hypot(rvx, rvz);
        const impulse = Math.max(10, relSpd * 0.85);

        const pMass = p.spec.mass * (p.turboActive > 0 ? 2.5 : 1);
        const totalMass = pMass + e.mass;
        p.vx += nx * impulse * (e.mass / totalMass);
        p.vz += nz * impulse * (e.mass / totalMass);
        e.vx -= nx * impulse * (pMass / totalMass) * 1.15;
        e.vz -= nz * impulse * (pMass / totalMass) * 1.15;

        this.sound.playImpact(relSpd / 32);
        haptic(relSpd > 26 ? 'heavy' : 'medium');
        this.shakeAmount = Math.max(this.shakeAmount, Math.min(1.1, relSpd / 30));
        this.spawnParticles((p.x + e.x) / 2, 1.0, (p.z + e.z) / 2, 0xffe066, 7, 13, 0.35, 0.35);

        // Ramming damage with cooldown so cars don't shred instantly in one frame!
        if (e.hitCooldown <= 0) {
          const pDmgToEnemy = relSpd * p.spec.ramPower * (p.turboActive > 0 ? 2.6 : 0.95);
          e.hp -= pDmgToEnemy;
          e.hitCooldown = 0.28;
        }
        const eDmgToPlayer = p.turboActive > 0 || this.runTime < 1.5
          ? 0
          : relSpd * (e.type === 'tank' ? 0.5 : e.type === 'swat' ? 0.26 : 0.14);
        if (p.invuln <= 0) {
          p.hp -= eDmgToPlayer;
          p.invuln = 0.35;
        }

        if (e.hp <= 0) {
          this.wreckEnemy(e);
        }
      }

      // Low-HP enemy smoke
      if (e.alive && e.hp < e.maxHp * 0.45) {
        e.smokeTimer -= dt;
        if (e.smokeTimer <= 0) {
          e.smokeTimer = 0.18;
          this.spawnSmoke(e.x, 1.4, e.z, 0x44484d, 0.7, 0.55);
        }
      }

      e.mesh.position.set(e.x, 0, e.z);
      e.mesh.rotation.y = e.angle;
    }
  }

  wreckEnemy(e) {
    e.alive = false;
    e.wreckTimer = 8.0;
    this.wreckedEnemies++;
    this.hitstopTimer = 0.04;
    this.shakeAmount = 1.4;
    this.sound.playExplosion();
    haptic('heavy');
    this.addScore(e.type === 'tank' ? 800 : e.type === 'swat' ? 400 : 250, true);
    this.wantedHeat += e.type === 'tank' ? 20 : e.type === 'swat' ? 12 : 7;
    this.player.turbo = Math.min(100, this.player.turbo + 22);
    this.runCoins += e.type === 'tank' ? 20 : e.type === 'swat' ? 8 : 5;

    this.spawnParticles(e.x, 1.4, e.z, 0xff6b1a, 18, 18, 0.8, 0.75);
    this.spawnParticles(e.x, 1.6, e.z, 0xffd026, 12, 16, 0.65, 0.6);
    this.spawnParticles(e.x, 1.0, e.z, 0x222222, 12, 12, 0.85, 0.9);
    this.addScorchMark(e.x, e.z);

    // Darken charred wreckage
    e.body.traverse((obj) => {
      if (obj.isMesh) {
        obj.material = stdMat(0x2c2b29, { roughness: 0.98 });
      }
    });
    if (e.type === 'tank') this.showBanner('CZOŁG ROZBITY! +800', '#ff6b1a');
  }

  fireTankShell(sx, sz, tx, tz, friendly = false) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(4.2, 5.2, 24),
      new THREE.MeshBasicMaterial({ color: friendly ? 0xffd026 : 0xff2e2e, side: THREE.DoubleSide, transparent: true, opacity: 0.75 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(tx, 0.26, tz);
    this.scene.add(ring);

    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 0.9, 0.9),
      stdMat(0xffaa00, { emissive: 0xff5500, emissiveIntensity: 1.5 })
    );
    mesh.position.set(sx, 2.2, sz);
    this.scene.add(mesh);

    this.shells.push({
      mesh,
      ring,
      sx,
      sz,
      tx,
      tz,
      friendly,
      t: 0,
      dur: friendly ? 0.55 : 1.35,
    });
  }

  updateShells(dt) {
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.t += dt / s.dur;
      const clamped = Math.min(1, s.t);
      s.mesh.position.set(
        s.sx + (s.tx - s.sx) * clamped,
        2.2 + Math.sin(clamped * Math.PI) * (s.friendly ? 4 : 18),
        s.sz + (s.tz - s.sz) * clamped
      );
      s.ring.material.opacity = 0.45 + 0.45 * Math.sin(this.time * 24);
      s.ring.scale.setScalar(1.15 - clamped * 0.25);

      if (s.t >= 1) {
        // BOOM!
        this.sound.playExplosion();
        this.shakeAmount = Math.max(this.shakeAmount, 1.35);
        this.spawnParticles(s.tx, 1.0, s.tz, 0xff6b1a, 20, 20, 0.85, 0.75);
        this.spawnParticles(s.tx, 1.5, s.tz, 0xffe066, 12, 16, 0.65, 0.55);
        this.addScorchMark(s.tx, s.tz);

        if (s.friendly) {
          // Friendly Rudy 102 cannon blast wrecks police cars & smashes props!
          for (const e of this.enemies) {
            if (!e.alive) continue;
            if (Math.hypot(e.x - s.tx, e.z - s.tz) < 9.5) {
              e.hp -= 160;
              if (e.hp <= 0) this.wreckEnemy(e);
            }
          }
          for (const prop of this.world.props) {
            if (prop.alive && Math.hypot(prop.x - s.tx, prop.z - s.tz) < 8.0) {
              this.smashProp(prop, (prop.x - s.tx) * 4, (prop.z - s.tz) * 4);
            }
          }
        } else {
          const d = Math.hypot(this.player.x - s.tx, this.player.z - s.tz);
          if (d < 6.8 && this.player.turboActive <= 0) {
            this.player.hp -= (this.player.isPlane ? 16 : 28) * (1 - d / 8.5);
            const nx = d > 0.1 ? (this.player.x - s.tx) / d : 1;
            const nz = d > 0.1 ? (this.player.z - s.tz) / d : 0;
            this.player.vx += nx * 24;
            this.player.vz += nz * 24;
          }
        }
        this.scene.remove(s.mesh);
        this.scene.remove(s.ring);
        this.shells.splice(i, 1);
      }
    }
  }

  updateHelicopter(dt) {
    if (!this.heli) return;
    this.heli.rotor.rotation.y += dt * 26;
    this.heli.tailRotor.rotation.x += dt * 32;
    this.heli.orbitAngle += dt * 0.65;

    const targetX = this.player.x + Math.cos(this.heli.orbitAngle) * 18;
    const targetZ = this.player.z + Math.sin(this.heli.orbitAngle) * 18;
    const dx = targetX - this.heli.x;
    const dz = targetZ - this.heli.z;
    this.heli.x += dx * Math.min(1, dt * 1.9);
    this.heli.z += dz * Math.min(1, dt * 1.9);
    this.heli.root.position.set(this.heli.x, this.heli.y + Math.sin(this.time * 2.5) * 1.2, this.heli.z);
    this.heli.root.rotation.y = Math.atan2(this.player.x - this.heli.x, this.player.z - this.heli.z);
  }

  updateTrams(dt) {
    for (const tr of this.trams) {
      if (tr.axis === 'z') {
        tr.pos += tr.dir * tr.speed * dt;
        if (tr.pos > 205) tr.pos = -165;
        if (tr.pos < -165) tr.pos = 205;
        tr.mesh.position.set(tr.lane, 0, tr.pos);
      } else {
        tr.pos += tr.dir * tr.speed * dt;
        if (tr.pos > 200) tr.pos = -190;
        if (tr.pos < -190) tr.pos = 200;
        tr.mesh.position.set(tr.pos, 0, tr.lane);
      }

      if (this.state !== 'playing' || !this.player || this.player.isPlane) continue;
      // Player collision with tram box
      const hw = tr.axis === 'z' ? 1.55 : tr.len / 2;
      const hd = tr.axis === 'z' ? tr.len / 2 : 1.55;
      const tx = tr.mesh.position.x;
      const tz = tr.mesh.position.z;
      const cx = Math.max(tx - hw, Math.min(this.player.x, tx + hw));
      const cz = Math.max(tz - hd, Math.min(this.player.z, tz + hd));
      const dx = this.player.x - cx;
      const dz = this.player.z - cz;
      const dist = Math.hypot(dx, dz);
      if (dist < this.player.r) {
        const nx = dist > 0.01 ? dx / dist : 1;
        const nz = dist > 0.01 ? dz / dist : 0;
        this.player.x += nx * (this.player.r - dist);
        this.player.z += nz * (this.player.r - dist);
        this.player.vx = nx * 24;
        this.player.vz = nz * 24;
        if (this.player.invuln <= 0 && this.player.turboActive <= 0) {
          this.player.hp -= 12;
          this.player.invuln = 0.45;
        }
        this.sound.playImpact(1.0);
        this.shakeAmount = Math.max(this.shakeAmount, 0.9);
        this.spawnParticles(cx, 1.1, cz, 0xffe066, 9, 14, 0.35, 0.4);
      }
    }
  }

  updateCivilianTraffic(dt) {
    for (const c of this.civilianCars) {
      if (c.nearMissCooldown > 0) c.nearMissCooldown -= dt;

      if (c.knockedTimer > 0) {
        c.knockedTimer -= dt;
        c.x += c.vx * dt;
        c.z += c.vz * dt;
        c.vx *= Math.exp(-3.2 * dt);
        c.vz *= Math.exp(-3.2 * dt);
        c.angle += dt * 2.5;
        c.mesh.position.set(c.x, 0, c.z);
        c.mesh.rotation.y = c.angle;
        continue;
      }

      if (c.axis === 'z') {
        c.z += c.dir * c.speed * dt;
        c.x = c.road.x + (c.dir > 0 ? -c.laneOffset : c.laneOffset);
        c.angle = c.dir > 0 ? 0 : Math.PI;
        if (c.z > c.road.maxZ - 8) c.z = c.road.minZ + 12;
        if (c.z < c.road.minZ + 8) c.z = c.road.maxZ - 12;
      } else {
        c.x += c.dir * c.speed * dt;
        c.z = c.road.z + (c.dir > 0 ? c.laneOffset : -c.laneOffset);
        c.angle = c.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
        if (c.x > c.road.maxX - 18) c.x = c.road.minX + 12;
        if (c.x < c.road.minX + 12) c.x = Math.min(200, c.road.maxX - 18);
      }

      // Gently curve around roundabouts & avoid central tram tracks on crossings!
      for (const rb of this.city.roundabouts) {
        const dx = c.x - rb.x;
        const dz = c.z - rb.z;
        const dist = Math.hypot(dx, dz);
        if (dist < rb.innerRadius + 4.5 && dist > 0.1) {
          c.x = rb.x + (dx / dist) * (rb.innerRadius + 4.5);
          c.z = rb.z + (dz / dist) * (rb.innerRadius + 4.5);
        }
      }

      c.mesh.position.set(c.x, 0, c.z);
      c.mesh.rotation.y = c.angle;

      // Player interactions: near miss bonus OR ramming! (planes soar safely over traffic!)
      if (this.state === 'playing' && this.player && !this.player.isPlane) {
        const p = this.player;
        const dx = p.x - c.x;
        const dz = p.z - c.z;
        const dist = Math.hypot(dx, dz);
        const minD = p.r + c.r;
        if (dist < minD) {
          const nx = dist > 0.01 ? dx / dist : 1;
          const nz = dist > 0.01 ? dz / dist : 0;
          p.x += nx * (minD - dist) * 0.6;
          p.z += nz * (minD - dist) * 0.6;
          c.vx = -nx * Math.max(16, Math.abs(p.speed) * 0.8);
          c.vz = -nz * Math.max(16, Math.abs(p.speed) * 0.8);
          c.knockedTimer = 1.4;
          p.vx *= 0.82;
          p.vz *= 0.82;
          if (p.turboActive <= 0 && p.invuln <= 0) {
            p.hp -= c.isBus ? 8 : 3.5;
            p.invuln = 0.2;
          }
          this.sound.playImpact(c.isBus ? 0.85 : 0.55);
          this.shakeAmount = Math.max(this.shakeAmount, 0.45);
          this.spawnParticles(c.x, 1.0, c.z, 0xffe066, 6, 10, 0.35, 0.35);
          this.addScore(35, true);
          this.wantedHeat += 0.6;
        } else if (dist < minD + 2.6 && Math.abs(p.speed) > 26 && c.nearMissCooldown <= 0) {
          c.nearMissCooldown = 1.8;
          this.addScore(40, false);
        }
      }
    }
  }

  updatePickups(dt) {
    const p = this.player;
    for (const pk of this.pickups) {
      if (!pk.active) {
        pk.respawnTimer -= dt;
        if (pk.respawnTimer <= 0) {
          pk.active = true;
          pk.mesh.visible = true;
        }
        continue;
      }

      pk.mesh.rotation.y += dt * 2.8;
      pk.mesh.position.y = Math.sin(this.time * 3.5 + pk.phase) * 0.35;

      const d = Math.hypot(p.x - pk.x, p.z - pk.z);
      if (d < p.r + (p.isPlane ? 3.8 : 2.2)) {
        pk.active = false;
        pk.mesh.visible = false;
        pk.respawnTimer = pk.kind === 'coin' ? 22 : 28;

        if (pk.kind === 'coin') {
          this.runCoins += 5;
          this.addScore(50, false);
          this.sound.playCoin();
          haptic('light');
          this.spawnParticles(pk.x, 1.4, pk.z, COLORS.coinGold, 6, 8, 0.3, 0.4);
        } else if (pk.kind === 'repair') {
          p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.45);
          this.sound.playPowerup('repair');
          haptic('success');
          this.spawnParticles(pk.x, 1.4, pk.z, COLORS.wrenchGreen, 10, 10, 0.4, 0.5);
          this.showBanner('NAPRAWA +45% HP!', '#2ecc71');
        } else if (pk.kind === 'turbo') {
          p.turbo = 100;
          this.activateTurbo();
          this.spawnParticles(pk.x, 1.4, pk.z, COLORS.turboOrange, 10, 12, 0.4, 0.45);
        }
      }
    }
  }

  checkBusted(dt) {
    if (this.runTime < 1.8 || (this.player && this.player.isPlane)) {
      this.bustedProgress = 0;
      return;
    }
    const p = this.player;
    const pinned =
      Math.hypot(p.vx, p.vz) < 7.2 &&
      this.enemies.some((e) => e.alive && Math.hypot(e.x - p.x, e.z - p.z) < (e.type === 'tank' ? 12 : 9.8));

    if (pinned) {
      this.bustedProgress = Math.min(1, this.bustedProgress + dt / 2.35);
      if (this.bustedProgress >= 1) {
        this.triggerGameOver('ARESZTOWANY!');
      }
    } else {
      this.bustedProgress = Math.max(0, this.bustedProgress - dt * 1.4);
    }
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.scene.remove(pt.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      pt.vy -= pt.gravity * dt;
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y += pt.vy * dt;
      pt.mesh.position.z += pt.vz * dt;
      if (pt.mesh.position.y < 0.15) {
        pt.mesh.position.y = 0.15;
        pt.vy = -pt.vy * 0.35;
      }
      const ratio = pt.life / pt.maxLife;
      if (pt.grow) {
        const s = pt.mesh.scale.x + dt * 1.5;
        pt.mesh.scale.set(s, s, s);
        pt.mesh.material.opacity = ratio * 0.65;
      } else {
        pt.mesh.scale.multiplyScalar(0.95);
      }
    }
  }

  isPlayerOccluded(px, pz, camX, camY, camZ) {
    // Fast slab ray-vs-AABB test from player car (y=1.4) to normal chase camera
    const py = 1.4;
    const dx = camX - px;
    const dy = camY - py;
    const dz = camZ - pz;

    const heights = {
      pkin: 46,
      novotel: 20.5,
      skyscraper: 24,
      building: 13,
      mdm: 14,
      dworzec: 9.2,
      zlote_tarasy: 9.8,
      biedronka: 9.2,
    };

    for (const box of this.world.colliders) {
      const h = heights[box.kind];
      if (!h) continue; // skip perimeter, bridge rails, etc.

      let tMin = 0.04;
      let tMax = 0.96;

      // X slab
      if (Math.abs(dx) < 1e-5) {
        if (px < box.minX || px > box.maxX) continue;
      } else {
        const t1 = (box.minX - px) / dx;
        const t2 = (box.maxX - px) / dx;
        tMin = Math.max(tMin, Math.min(t1, t2));
        tMax = Math.min(tMax, Math.max(t1, t2));
        if (tMin > tMax) continue;
      }

      // Z slab
      if (Math.abs(dz) < 1e-5) {
        if (pz < box.minZ || pz > box.maxZ) continue;
      } else {
        const t1 = (box.minZ - pz) / dz;
        const t2 = (box.maxZ - pz) / dz;
        tMin = Math.max(tMin, Math.min(t1, t2));
        tMax = Math.min(tMax, Math.max(t1, t2));
        if (tMin > tMax) continue;
      }

      // Check whether the ray passes below the building roof at entry
      const entryY = py + dy * tMin;
      if (entryY < h) return true;
    }

    // Check Rotunda PKO cylinder occlusion
    for (const cc of this.world.circleColliders) {
      if (cc.kind !== 'rotunda') continue;
      const segLenSq = dx * dx + dz * dz;
      if (segLenSq < 1e-5) continue;
      const t = Math.max(0.04, Math.min(0.96, ((cc.x - px) * dx + (cc.z - pz) * dz) / segLenSq));
      const nearX = px + dx * t;
      const nearZ = pz + dz * t;
      const nearY = py + dy * t;
      if (nearY < 8.6 && Math.hypot(nearX - cc.x, nearZ - cc.z) < cc.r) return true;
    }

    return false;
  }

  updateCamera(dt) {
    if (this.state === 'menu') {
      // Dramatic sunlit orbit framing active city's signature skyline!
      if (Math.abs(this.camera.fov - 44) > 0.05) {
        this.camera.fov = 44;
        this.camera.updateProjectionMatrix();
      }
      const a = this.time * 0.14 + 0.35;
      const cx = this.cityId === 'bydgoszcz' ? 6 : -2;
      const cz = this.cityId === 'bydgoszcz' ? 42 : 22;
      this.camera.position.set(cx + Math.sin(a) * 124, 68, cz + Math.cos(a) * 124);
      this.camera.lookAt(cx, 12, cz - 4);
      this.sun.position.set(cx + 85, 135, cz + 95);
      this.sun.target.position.set(cx, 0, cz);
      return;
    }

    const p = this.player;
    const speedRatio = Math.min(1, Math.abs(p.speed) / p.spec.maxSpeed);
    const lookAheadX = p.x + p.vx * 0.28;
    const lookAheadZ = p.z + p.vz * 0.28;

    const isPortrait = window.innerHeight > window.innerWidth;
    const zoomOut = speedRatio * 12 + (this.wantedStars - 1) * 2.0;
    const planeLift = p.isPlane ? 16 : 0;
    const portraitLift = isPortrait ? 10 : 0;
    const normCamX = lookAheadX + (isPortrait ? 10 : 18) + zoomOut * 0.38;
    const normCamY = this.state === 'gameover' ? 34 : 48 + planeLift + portraitLift + zoomOut * 0.58;
    const normCamZ = lookAheadZ + (isPortrait ? 34 : 29) + (p.isPlane ? 10 : 0) + zoomOut * 0.62;

    if (this.state === 'gameover') {
      const a = this.time * 0.45;
      this.camera.position.set(
        p.x + Math.sin(a) * 34,
        24,
        p.z + Math.cos(a) * 34
      );
      this.camera.lookAt(p.x, 1.5, p.z);
      return;
    }

    // Automatic Drone Camera: if player car stays hidden behind a building, smoothly lift overhead!
    if (this.state === 'playing' && !p.isPlane) {
      const occluded = this.isPlayerOccluded(p.x, p.z, normCamX, normCamY, normCamZ);
      if (occluded) {
        this.occludedTime += dt;
        if (this.occludedTime > 0.35) {
          this.droneHoldTimer = 1.1; // hold bird's-eye briefly after emerging clear
        }
      } else {
        this.occludedTime = Math.max(0, this.occludedTime - dt * 1.8);
        if (this.droneHoldTimer > 0) this.droneHoldTimer -= dt;
      }
      const targetDrone = this.droneHoldTimer > 0 ? 1 : 0;
      const droneLerp = targetDrone > this.droneCamAmount ? 4.2 : 2.6;
      this.droneCamAmount += (targetDrone - this.droneCamAmount) * Math.min(1, dt * droneLerp);
    }

    // Smoothly blend between 3/4 chase camera and overhead bird's-eye drone camera
    const d = this.droneCamAmount * this.droneCamAmount * (3 - 2 * this.droneCamAmount); // smoothstep
    const droneCamX = p.x + 3;
    const droneCamY = 88;
    const droneCamZ = p.z + 7;

    const desiredCamX = normCamX + (droneCamX - normCamX) * d;
    const desiredCamY = normCamY + (droneCamY - normCamY) * d;
    const desiredCamZ = normCamZ + (droneCamZ - normCamZ) * d;

    const smooth = Math.min(1, dt * 6.5);
    this.camera.position.x += (desiredCamX - this.camera.position.x) * smooth;
    this.camera.position.y += (desiredCamY - this.camera.position.y) * smooth;
    this.camera.position.z += (desiredCamZ - this.camera.position.z) * smooth;

    // Gentle FOV widen when lifting into drone view OR holding iPhone vertically (portrait)!
    const baseFov = window.innerHeight > window.innerWidth ? 54 : 44;
    const desiredFov = baseFov + d * 4;
    if (Math.abs(this.camera.fov - desiredFov) > 0.05) {
      this.camera.fov += (desiredFov - this.camera.fov) * Math.min(1, dt * 5);
      this.camera.updateProjectionMatrix();
    }

    // Micro screen shake on smash/crash
    let sx = 0;
    let sy = 0;
    if (this.shakeAmount > 0.02) {
      sx = (Math.random() - 0.5) * this.shakeAmount * 2.6;
      sy = (Math.random() - 0.5) * this.shakeAmount * 2.0;
      this.shakeAmount *= Math.exp(-8 * dt);
    } else {
      this.shakeAmount = 0;
    }

    const targetLookX = lookAheadX + (p.x - lookAheadX) * d;
    const targetLookZ = lookAheadZ + (p.z - lookAheadZ) * d;
    this.camera.lookAt(targetLookX + sx, 1.5 + sy, targetLookZ);

    // Move sun shadow frustum smoothly with player for razor-sharp shadows across entire Warsaw!
    this.sun.position.set(p.x + 85, 135, p.z + 95);
    this.sun.target.position.set(p.x, 0, p.z);
  }

  updateHUD() {
    document.getElementById('hud-score').textContent = Math.floor(this.score).toLocaleString('pl-PL');
    document.getElementById('hud-best').textContent = Math.max(this.save.bestScore, Math.floor(this.score)).toLocaleString('pl-PL');
    document.getElementById('hud-coins').textContent = `${this.runCoins} zł`;

    const comboEl = document.getElementById('hud-combo');
    comboEl.textContent = `x${this.combo}`;
    comboEl.classList.toggle('active', this.combo > 1);

    // Update mobile turbo/cannon button labels & ready glow dynamically
    const touchTurboEl = document.getElementById('touch-turbo');
    const simpleTurboEl = document.getElementById('simple-turbo');
    const turboReady = this.player.isTank ? this.player.cannonCooldown <= 0 : this.player.turbo >= 25;
    const turboText = this.player.isTank ? '💥 STRZAŁ' : '⚡ TURBO';
    if (touchTurboEl) touchTurboEl.textContent = turboText;
    if (simpleTurboEl) {
      simpleTurboEl.textContent = turboText;
      simpleTurboEl.classList.toggle('ready', turboReady);
    }
    const starEls = document.querySelectorAll('#hud-stars .star');
    starEls.forEach((el, idx) => {
      el.classList.toggle('lit', idx < this.wantedStars);
    });

    // HP & Turbo bars
    const hpPct = Math.max(0, Math.min(100, (this.player.hp / this.player.maxHp) * 100));
    const hpFill = document.getElementById('hp-fill');
    hpFill.style.width = `${hpPct}%`;
    hpFill.style.background = hpPct > 50 ? '#2ecc71' : hpPct > 25 ? '#f39c12' : '#e74c3c';

    const turboPct = this.player.turboActive > 0 ? 100 : this.player.turbo;
    const turboFill = document.getElementById('turbo-fill');
    turboFill.style.width = `${turboPct}%`;
    turboFill.classList.toggle('boosting', this.player.turboActive > 0);

    // Busted ring
    const bustedEl = document.getElementById('busted-warning');
    bustedEl.classList.toggle('hidden', this.bustedProgress <= 0.02);
    if (this.bustedProgress > 0.02) {
      document.getElementById('busted-fill').style.width = `${Math.round(this.bustedProgress * 100)}%`;
    }
  }

  drawMinimap() {
    this.drawMapTo(this.minimapCtx, this.minimapCanvas.width, this.minimapCanvas.height, false);
  }

  drawMapTo(ctx, w, h, detailed = false) {
    ctx.clearRect(0, 0, w, h);
    const isBdg = this.cityId === 'bydgoszcz';

    // Map bounds
    const minX = isBdg ? -206 : -228;
    const maxX = isBdg ? 180 : 285;
    const minZ = isBdg ? -168 : -182;
    const maxZ = isBdg ? 216 : 228;
    const toX = (x) => ((x - minX) / (maxX - minX)) * w;
    const toY = (z) => ((z - minZ) / (maxZ - minZ)) * h;
    const scale = detailed ? 2.4 : 1;

    // Background
    ctx.fillStyle = detailed ? 'rgba(24, 30, 38, 0.98)' : 'rgba(28, 34, 42, 0.86)';
    ctx.fillRect(0, 0, w, h);

    // Rivers & Parks
    if (isBdg) {
      // Brda river (horizontal) + Wyspa Młyńska + Park Kazimierza Wielkiego
      ctx.fillStyle = '#2e8bc0';
      ctx.fillRect(0, toY(BYDGOSZCZ_RIVER.minZ), w, toY(BYDGOSZCZ_RIVER.maxZ) - toY(BYDGOSZCZ_RIVER.minZ));
      ctx.fillStyle = '#4e9640';
      const isl = BYDGOSZCZ_RIVER.island;
      ctx.fillRect(toX(isl.minX), toY(isl.minZ), toX(isl.maxX) - toX(isl.minX), toY(isl.maxZ) - toY(isl.minZ));
      ctx.fillRect(toX(-55), toY(-51), toX(-13) - toX(-55), toY(-9) - toY(-51));
    } else {
      // Wisła river (vertical) + Park Świętokrzyski
      ctx.fillStyle = '#2e8bc0';
      ctx.fillRect(toX(WORLD.RIVER_START_X), 0, toX(WORLD.RIVER_END_X) - toX(WORLD.RIVER_START_X), h);
      ctx.fillStyle = '#4e9640';
      ctx.fillRect(toX(-58), toY(-79), toX(-14) - toX(-58), toY(-45) - toY(-79));
    }

    // Roads
    ctx.strokeStyle = '#6c7582';
    ctx.lineWidth = detailed ? 14 : 5;
    for (const r of this.city.roadsNS) {
      ctx.beginPath();
      ctx.moveTo(toX(r.x), toY(r.minZ));
      ctx.lineTo(toX(r.x), toY(r.maxZ));
      ctx.stroke();
    }
    for (const r of this.city.roadsEW) {
      ctx.beginPath();
      ctx.moveTo(toX(r.minX), toY(r.z));
      ctx.lineTo(toX(r.maxX), toY(r.z));
      ctx.stroke();
    }

    // Roadworks barrier indicators at closed outer exits
    ctx.fillStyle = '#d42b2b';
    for (const r of this.city.roadsNS) {
      ctx.fillRect(toX(r.x) - 4 * scale, toY(isBdg ? -160 : -174) - 1.5 * scale, 8 * scale, 3 * scale);
      ctx.fillRect(toX(r.x) - 4 * scale, toY(isBdg ? 208 : 220) - 1.5 * scale, 8 * scale, 3 * scale);
    }
    for (const r of this.city.roadsEW) {
      ctx.fillRect(toX(isBdg ? -198 : -219) - 1.5 * scale, toY(r.z) - 4 * scale, 3 * scale, 8 * scale);
      if (isBdg) ctx.fillRect(toX(170) - 1.5 * scale, toY(r.z) - 4 * scale, 3 * scale, 8 * scale);
    }
    if (!isBdg) ctx.fillRect(toX(278) - 1.5 * scale, toY(BRIDGE.z) - 4 * scale, 3 * scale, 8 * scale);

    // Shade still-locked district zones subtly + draw glowing amber bars on active closed zone gates!
    const zones = this.city.zones;
    const zBounds = zones[Math.max(0, this.unlockedZone - 1)].bounds;
    ctx.fillStyle = 'rgba(10, 14, 20, 0.44)';
    if (zBounds.maxX < maxX) ctx.fillRect(toX(zBounds.maxX), 0, w - toX(zBounds.maxX), h);
    if (zBounds.minX > minX) ctx.fillRect(0, 0, toX(zBounds.minX), h);
    if (zBounds.minZ > minZ) ctx.fillRect(toX(zBounds.minX), 0, toX(zBounds.maxX) - toX(zBounds.minX), toY(zBounds.minZ));
    if (zBounds.maxZ < maxZ) ctx.fillRect(toX(zBounds.minX), toY(zBounds.maxZ), toX(zBounds.maxX) - toX(zBounds.minX), h - toY(zBounds.maxZ));

    ctx.fillStyle = '#ffd026';
    for (const zg of this.world.zoneGates) {
      if (zg.open) continue;
      const isNS = zg.collider.maxZ - zg.collider.minZ > zg.collider.maxX - zg.collider.minX;
      if (isNS) ctx.fillRect(toX(zg.cx) - 2 * scale, toY(zg.cz) - 5 * scale, 4 * scale, 10 * scale);
      else ctx.fillRect(toX(zg.cx) - 5 * scale, toY(zg.cz) - 2 * scale, 10 * scale, 4 * scale);
    }

    // Key landmarks
    if (isBdg) {
      // Stary Rynek
      ctx.fillStyle = '#d5ccba';
      ctx.fillRect(toX(-24), toY(108), toX(24) - toX(-24), toY(142) - toY(108));
      // Spichrze
      ctx.fillStyle = '#9b3e2d';
      ctx.fillRect(toX(18), toY(36), toX(46) - toX(18), toY(50) - toY(36));
      // Bazylika green dome
      ctx.fillStyle = '#3f8b75';
      ctx.beginPath();
      ctx.arc(toX(110), toY(-36), 6 * scale, 0, Math.PI * 2);
      ctx.fill();
      // Opera Nova
      ctx.fillStyle = '#bdefff';
      ctx.beginPath();
      ctx.arc(toX(-96), toY(38), 6 * scale, 0, Math.PI * 2);
      ctx.fill();
      // Biedronka
      ctx.fillStyle = '#ffd400';
      ctx.strokeStyle = '#e01b24';
      ctx.lineWidth = detailed ? 2.5 : 1.5;
      ctx.fillRect(toX(96), toY(138), toX(124) - toX(96), toY(158) - toY(138));
      ctx.strokeRect(toX(96), toY(138), toX(124) - toX(96), toY(158) - toY(138));
    } else {
      ctx.fillStyle = '#e6dcc8';
      ctx.fillRect(toX(-52), toY(-22), toX(-20) - toX(-52), toY(10) - toY(-22));
      ctx.fillStyle = '#ffd400';
      ctx.strokeStyle = '#e01b24';
      ctx.lineWidth = detailed ? 2.5 : 1.5;
      const bx = toX(90);
      const by = toY(90);
      const bw = toX(120) - toX(90);
      const bh = toY(112) - toY(90);
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeRect(bx, by, bw, bh);
    }

    // Roundabouts
    for (const rb of this.city.roundabouts) {
      ctx.fillStyle = '#6c7582';
      ctx.beginPath();
      ctx.arc(toX(rb.x), toY(rb.z), 7 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rb.id === 'de_gaulle' ? '#4ea641' : '#d42b2b';
      ctx.beginPath();
      ctx.arc(toX(rb.x), toY(rb.z), 3 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Labels on expanded map!
    if (detailed) {
      ctx.font = 'bold 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const drawLabel = (txt, x, z, color = '#ffffff') => {
        ctx.fillStyle = 'rgba(0,0,0,0.68)';
        ctx.fillText(txt, toX(x) + 1, toY(z) + 1);
        ctx.fillStyle = color;
        ctx.fillText(txt, toX(x), toY(z));
      };

      if (isBdg) {
        drawLabel('Spichrze', 32, 47, '#ffe4b5');
        drawLabel('Opera Nova', -96, 52, '#bdefff');
        drawLabel('Wyspa Młyńska', -32, 75, '#eaffd0');
        drawLabel('Bazylika', 110, -54, '#d9ffea');
        drawLabel('Poczta Główna', 110, 42, '#ffd026');
        drawLabel('Hotel Savoy', 36, -36, '#ffe8b3');
        drawLabel('Nordic Haven', -112, 148, '#bdefff');
        drawLabel('Stary Rynek', 0, 134, '#2b241d');
        drawLabel('ul. Długa', -50, 118, '#fff7d6');
        drawLabel('Fontanna Potop', -34, -30, '#eaffd0');
        drawLabel('Rondo Jagiellonów', 74, -8, '#fff7d6');
        drawLabel('Plac Wolności', 0, -68, '#fff7d6');
        drawLabel('BIEDRONKA', 110, 166, '#ffd400');
        drawLabel('BRDA', -145, 75, '#dff4ff');
        drawLabel('ul. Gdańska', 0, -104, '#dce3ec');
        drawLabel('ul. Jagiellońska', -30, 0, '#dce3ec');
      } else {
        drawLabel('PKiN', -36, -6, '#2b241d');
        drawLabel('Park Świętokrzyski', -36, -62, '#eaffd0');
        drawLabel('Dworzec Centr.', -89, 25, '#ffe066');
        drawLabel('Złote Tarasy', -89, -20, '#8fe8ff');
        drawLabel('Rotunda', 36, 28, '#bdefff');
        drawLabel('Novotel', 36, 98, '#bfe8e8');
        drawLabel('BIEDRONKA', 105, 102, '#e01b24');
        drawLabel('Palma', 135, 42, '#b7f5a6');
        drawLabel('Rondo Dmowskiego', 0, 82, '#fff7d6');
        drawLabel('Al. Jerozolimskie', -145, 50, '#dce3ec');
        drawLabel('Marszałkowska', 0, -125, '#dce3ec');
        drawLabel('Świętokrzyska', 70, -104, '#dce3ec');
        drawLabel('WISŁA', 244, -40, '#dff4ff');
        drawLabel('Most Poniatowskiego', 214, 80, '#fff7d6');
      }

      if (this.unlockedZone < zones.length) {
        const nextZ = zones[this.unlockedZone];
        ctx.font = '900 13px system-ui, sans-serif';
        drawLabel(`Następne ulice (${nextZ.minTime}s / ${nextZ.minScore} pkt): ${nextZ.name}`, isBdg ? -12 : 28, isBdg ? -146 : -162, '#ffd026');
      } else {
        ctx.font = '900 13px system-ui, sans-serif';
        drawLabel(`CAŁE CENTRUM ${this.city.label} OTWARTE!`, isBdg ? -12 : 28, isBdg ? -146 : -162, '#2ecc71');
      }
    }

    // Pickups (repair green dots, turbo orange dots)
    for (const pk of this.pickups) {
      if (!pk.active || pk.kind === 'coin') continue;
      ctx.fillStyle = pk.kind === 'repair' ? '#2ecc71' : '#ff6b1a';
      const s = detailed ? 6 : 4;
      ctx.fillRect(toX(pk.x) - s / 2, toY(pk.z) - s / 2, s, s);
    }

    // Enemies (blinking red/blue police dots)
    const blink = Math.floor(this.time * 8) % 2 === 0;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      ctx.fillStyle = e.type === 'tank' ? '#8bc34a' : blink ? '#ff2e2e' : '#3399ff';
      const sz = (e.type === 'tank' ? 4.2 : 3.2) * (detailed ? 1.8 : 1);
      ctx.beginPath();
      ctx.arc(toX(e.x), toY(e.z), sz, 0, Math.PI * 2);
      ctx.fill();
    }

    // Helicopter ring
    if (this.heli) {
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = detailed ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.arc(toX(this.heli.x), toY(this.heli.z), 5.5 * (detailed ? 1.7 : 1), 0, Math.PI * 2);
      ctx.stroke();
    }

    // Player arrow
    const px = toX(this.player.x);
    const py = toY(this.player.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-this.player.angle + Math.PI);
    ctx.fillStyle = '#ffd026';
    ctx.strokeStyle = '#141a24';
    ctx.lineWidth = detailed ? 2 : 1;
    const ps = detailed ? 1.7 : 1;
    ctx.beginPath();
    ctx.moveTo(0, -6 * ps);
    ctx.lineTo(4.5 * ps, 5 * ps);
    ctx.lineTo(0, 2.5 * ps);
    ctx.lineTo(-4.5 * ps, 5 * ps);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__smashyGame = new SmashyWarszawaGame();
});
