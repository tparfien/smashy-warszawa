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
  CITY_ORDER,
  BYDGOSZCZ_RIVER,
} from './constants.js?v=13';
import { SoundEngine } from './audio.js?v=13';
import {
  getKamienicaMaterial,
  getGlassTowerMaterial,
  getAsphaltMaterial,
  getPlazaTileMaterial,
} from './textures.js?v=13';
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
} from './models.js?v=13';
import { WarsawWorld } from './world.js?v=13';
import { BydgoszczWorld } from './bydgoszcz.js?v=13';
import { PolishCityWorld } from './cities_pl.js?v=13';
import {
  haptic,
  getSafePixelRatio,
  initNativeShell,
  loadNativeSave,
  saveNativeValue,
  isNativeIOS,
  GC_ACHIEVEMENTS,
  gcAuthenticate,
  gcSubmitScore,
  gcShowLeaderboard,
  gcUnlockAchievement,
} from './native.js?v=13';
import { cloud, mergeSaves } from './cloud.js?v=13';

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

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
    this.selectedVehicleId = this.save.unlocked.includes(this.save.selectedVehicleId)
      ? this.save.selectedVehicleId
      : 'maluch';
    this.cityId = CITY_CONFIGS[this.save.cityId] ? this.save.cityId : 'warszawa';
    if (!this.save.freeMode && !this.save.unlockedCities.includes(this.cityId)) {
      this.cityId = 'warszawa';
    }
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
    this.shockwaves = [];
    this.crashDebris = [];
    this.roadblockProps = [];
    this.destructibles = [];
    this.streetRubble = [];
    this.rubbleHitCooldown = 0;
    this.salonCooldown = 0;
    this.unlockToastTimer = 0;
    this.toastedVehicles = new Set(this.save.unlocked);
    this.exitOpen = false;
    this.objectivesGroup = null;
    this.salonBeacon = null;
    this.exitBeacon = null;
    this.landmarkBeacon = null;
    this.gpsArrow = null;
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
    this.shockRingGeo = new THREE.RingGeometry(0.65, 1.0, 20);
    this.debrisPanelGeo = new THREE.BoxGeometry(0.95, 0.14, 0.65);
    this.debrisWheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 8);
    this.debrisWheelMat = stdMat(0x1f2226, { roughness: 0.95 });

    this.initScene();
    this.rubbleGroup = new THREE.Group();
    this.scene.add(this.rubbleGroup);
    this.sidewalkGroup = new THREE.Group();
    this.scene.add(this.sidewalkGroup);
    this.horizonGroup = new THREE.Group();
    this.scene.add(this.horizonGroup);
    this.world = this.createCityWorld(this.cityId);
    this.attachDestructibleBuildings(true);
    this.populateSidewalkDetails();
    this.buildCityHorizonBackdrop();
    this.buildCityObjectives3D();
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
    this.lbFilterCity = 'all';
    this.cloudLbRows = null;
    this.cloudLbStatus = 'idle';
    this.cloudSyncTimer = null;
    this.initCloudAndGameCenter();

    this.lastFrame = performance.now();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  loadSave() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const unlocked = Array.isArray(parsed.unlocked) ? parsed.unlocked : ['maluch'];
        if (!unlocked.includes('maluch')) unlocked.unshift('maluch');
        const unlockedCities = Array.isArray(parsed.unlockedCities) ? parsed.unlockedCities : ['warszawa'];
        if (!unlockedCities.includes('warszawa')) unlockedCities.unshift('warszawa');
        return {
          bestScore: parsed.bestScore || 0,
          totalCoins: parsed.totalCoins || 0,
          unlocked,
          unlockedCities,
          freeMode: !!parsed.freeMode,
          cities: parsed.cities && typeof parsed.cities === 'object' ? parsed.cities : {},
          selectedVehicleId: parsed.selectedVehicleId || 'maluch',
          cityId: CITY_CONFIGS[parsed.cityId] ? parsed.cityId : 'warszawa',
          touchMode: parsed.touchMode === 'pedals' ? 'pedals' : 'simple',
          upgrades: parsed.upgrades && typeof parsed.upgrades === 'object' ? parsed.upgrades : {},
          profile: parsed.profile && typeof parsed.profile === 'object'
            ? { nick: String(parsed.profile.nick || 'Kierowca').slice(0, 16), avatar: parsed.profile.avatar || '🏎️' }
            : { nick: 'Kierowca', avatar: '🏎️' },
          leaderboard: Array.isArray(parsed.leaderboard) ? parsed.leaderboard.slice(0, 8) : [],
        };
      }
    } catch {
      // ignore storage errors
    }
    return {
      bestScore: 0,
      totalCoins: 0,
      unlocked: ['maluch'],
      unlockedCities: ['warszawa'],
      freeMode: false,
      cities: {},
      selectedVehicleId: 'maluch',
      cityId: 'warszawa',
      touchMode: 'simple',
      upgrades: {},
      profile: { nick: 'Kierowca', avatar: '🏎️' },
      leaderboard: [],
    };
  }

  getCitySave(cityId = this.cityId) {
    if (!this.save.cities[cityId]) {
      this.save.cities[cityId] = {
        collapsedKeys: [],
        mainDestroyed: false,
        completed: false,
        coins: 0,
        unlocked: ['maluch'],
        selectedVehicleId: 'maluch',
        upgrades: {},
      };
    }
    return this.save.cities[cityId];
  }

  saveCurrentCityGarage() {
    const cs = this.getCitySave(this.cityId);
    cs.coins = Math.max(0, this.save.totalCoins);
    cs.unlocked = Array.isArray(this.save.unlocked) ? [...this.save.unlocked] : ['maluch'];
    cs.selectedVehicleId = this.selectedVehicleId || 'maluch';
    cs.upgrades = JSON.parse(JSON.stringify(this.save.upgrades || {}));
  }

  loadCityGarage(cityId) {
    const cs = this.getCitySave(cityId);
    this.save.totalCoins = typeof cs.coins === 'number' ? cs.coins : 0;
    this.runCoins = 0;
    this.save.unlocked = Array.isArray(cs.unlocked) && cs.unlocked.length > 0 ? [...cs.unlocked] : ['maluch'];
    if (!this.save.unlocked.includes('maluch')) this.save.unlocked.unshift('maluch');
    this.selectedVehicleId = this.save.unlocked.includes(cs.selectedVehicleId) ? cs.selectedVehicleId : 'maluch';
    this.save.selectedVehicleId = this.selectedVehicleId;
    this.save.upgrades = cs.upgrades && typeof cs.upgrades === 'object' ? JSON.parse(JSON.stringify(cs.upgrades)) : {};
    this.toastedVehicles = new Set(this.save.unlocked);
  }

  createCityWorld(cityId) {
    if (cityId === 'warszawa') return new WarsawWorld(this.scene);
    if (cityId === 'bydgoszcz') return new BydgoszczWorld(this.scene);
    return new PolishCityWorld(this.scene, CITY_CONFIGS[cityId]);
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

  persistSave(skipCloud = false) {
    if (this.cityId && this.save.cities) {
      this.saveCurrentCityGarage();
    }
    const json = JSON.stringify(this.save);
    try {
      localStorage.setItem(SAVE_KEY, json);
    } catch {
      // ignore
    }
    saveNativeValue(SAVE_KEY, json);
    if (!skipCloud) this.scheduleCloudPush();
  }

  async hydrateNativeSave() {
    const raw = await loadNativeSave(SAVE_KEY);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      this.save = mergeSaves(this.save, parsed);
      this.loadCityGarageIntoActive();
      this.applyCityBranding();
      this.renderGarageUI();
      this.updateHUD();
    } catch {
      // ignore
    }
  }

  scheduleCloudPush() {
    if (!cloud.isSignedIn()) return;
    if (this.cloudSyncTimer) clearTimeout(this.cloudSyncTimer);
    this.cloudSyncTimer = setTimeout(() => {
      this.cloudSyncTimer = null;
      if (cloud.isSignedIn()) {
        cloud.pushSave(this.save).catch(() => {});
      }
    }, 1800);
  }

  async initCloudAndGameCenter() {
    await cloud.hydrateNativeSession();
    if (cloud.isSignedIn()) {
      const valid = await cloud.ensureValidToken();
      if (valid) {
        this.syncWithCloud({ silent: true }).catch(() => {});
      }
    }
    if (isNativeIOS()) {
      gcAuthenticate().then((res) => {
        if (res.authenticated && this.save.bestScore > 0) {
          gcSubmitScore(this.save.bestScore).catch(() => {});
        }
        this.renderCloudStatus();
      }).catch(() => {});
    }
    this.renderCloudStatus();
  }

  async syncWithCloud({ silent = false } = {}) {
    if (!cloud.isSignedIn()) return false;
    if (!silent) this.setCloudMessage('Synchronizuję z chmurą...', '');
    const pulled = await cloud.pullSave();
    if (pulled.ok && pulled.save) {
      this.save = mergeSaves(this.save, pulled.save);
      this.loadCityGarageIntoActive();
      this.persistSave(true);
      this.applyCityBranding();
      this.renderGarageUI();
      this.updateHUD();
    }
    const [profRes, pushRes] = await Promise.all([
      cloud.syncProfile(this.save.profile?.nick || 'Kierowca', this.save.profile?.avatar || '🏎️'),
      cloud.pushSave(this.save),
    ]);
    const ok = !!(profRes.ok || pushRes.ok);
    if (!silent) {
      this.setCloudMessage(
        ok ? '✓ Zsynchronizowano z Supabase!' : 'Nie udało się zsynchronizować — spróbuj ponownie.',
        ok ? 'ok' : 'err'
      );
    }
    this.renderCloudStatus();
    if (document.getElementById('profile-overlay') && !document.getElementById('profile-overlay').classList.contains('hidden')) {
      this.renderProfileModal();
      this.refreshGlobalLeaderboard();
    }
    return ok;
  }

  setCloudMessage(text, kind = '') {
    const el = document.getElementById('cloud-msg');
    if (!el) return;
    el.textContent = text;
    el.className = `cloud-msg${kind ? ` ${kind}` : ''}`;
  }

  renderCloudStatus() {
    const badge = document.getElementById('cloud-status-badge');
    const form = document.getElementById('cloud-auth-form');
    const syncBtn = document.getElementById('btn-cloud-sync');
    const logoutBtn = document.getElementById('btn-cloud-logout');
    const gcBtn = document.getElementById('btn-gc-leaderboard');

    const signedIn = cloud.isSignedIn();
    const user = cloud.getUser();
    if (badge) {
      if (signedIn) {
        badge.className = 'cloud-badge online';
        badge.textContent = `🟢 ${user?.email || 'Online'}`;
      } else {
        badge.className = 'cloud-badge';
        badge.textContent = '🟡 Tryb lokalny';
      }
    }
    form?.classList.toggle('hidden', signedIn);
    syncBtn?.classList.toggle('hidden', !signedIn);
    logoutBtn?.classList.toggle('hidden', !signedIn);
    gcBtn?.classList.toggle('hidden', !isNativeIOS());
  }

  initScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(COLORS.sky);
    this.scene.fog = new THREE.Fog(COLORS.fog, 150, 420);

    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(44, w / h, 2.0, 680);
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
      hopY: 0,
      hopVy: 0,
      impactRoll: 0,
      impactRollVel: 0,
      impactPitch: 0,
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
    const diffEl = document.getElementById('city-diff-chip');
    if (diffEl) diffEl.textContent = c.difficulty ? `Poziom ${c.difficulty.level}/6` : 'Poziom 1/6';
    const doneCount = CITY_ORDER.filter((id) => this.save.cities[id]?.completed).length;
    const campEl = document.getElementById('menu-campaign-count');
    if (campEl) campEl.textContent = `${doneCount}/${CITY_ORDER.length}`;
    const bestEl = document.getElementById('menu-best');
    if (bestEl) bestEl.textContent = Math.floor(this.save.bestScore || 0).toLocaleString('pl-PL');
    const nickEl = document.getElementById('menu-nick');
    if (nickEl) nickEl.textContent = this.save.profile?.nick || 'Kierowca';
    const avEl = document.getElementById('menu-avatar');
    if (avEl) avEl.textContent = this.save.profile?.avatar || '🏎️';
    const garLbl = document.getElementById('garage-header-label');
    if (garLbl) garLbl.textContent = `Kolekcja (${this.save.unlocked.length}/${VEHICLES.length}) • Nowe auta kupujesz w Salonie na mapie`;
    const subEl = document.getElementById('city-subtitle');
    if (subEl) subEl.textContent = c.subtitle;
    const mmLabel = document.getElementById('minimap-city-label');
    if (mmLabel) mmLabel.textContent = c.minimapTitle;
    const mapTitle = document.getElementById('map-modal-title');
    if (mapTitle) mapTitle.textContent = c.mapTitle;
    document.querySelectorAll('[data-city]').forEach((btn) => {
      const cid = btn.dataset.city;
      const locked = !this.save.freeMode && !this.save.unlockedCities.includes(cid);
      const done = !!this.save.cities[cid]?.completed;
      btn.classList.toggle('active', cid === this.cityId);
      btn.classList.toggle('locked', locked);
      btn.classList.toggle('done', done && cid !== this.cityId);
      const base = btn.dataset.baseLabel || btn.textContent.replace(/^[🔒✓]\s*/, '');
      btn.dataset.baseLabel = base;
      btn.textContent = done ? `✓ ${base}` : locked ? `🔒 ${base}` : base;
    });
    const freeBtn = document.getElementById('btn-freemode');
    if (freeBtn) {
      freeBtn.textContent = this.save.freeMode ? 'Tryb swobodny: WŁ' : 'Tryb swobodny: WYŁ';
      freeBtn.classList.toggle('active', !!this.save.freeMode);
    }
    const playBtn = document.getElementById('btn-play');
    if (playBtn) {
      const st = this.getCityStats();
      playBtn.textContent = st.destroyed > 0 && !st.completed
        ? `KONTYNUUJ (${c.label} ${st.pct}%)`
        : 'GRAJ';
    }
  }

  switchCity(cityId) {
    if (!CITY_CONFIGS[cityId]) return;
    if (!this.save.freeMode && !this.save.unlockedCities.includes(cityId)) {
      this.sound.playImpact(0.35);
      return;
    }
    if (this.cityId === cityId && this.world) return;
    // Save outgoing city's garage & load incoming city's own garage (fresh Maluch 126p + 0 zł in new cities!)
    this.saveCurrentCityGarage();
    this.cityId = cityId;
    this.city = CITY_CONFIGS[cityId];
    this.save.cityId = cityId;
    this.loadCityGarage(cityId);
    this.persistSave();

    // Cleanly tear down old city world & trams and rebuild new city!
    this.clearCrashFX();
    this.resetBuildings(false);
    if (this.world && this.world.dispose) this.world.dispose();
    this.world = this.createCityWorld(cityId);
    this.attachDestructibleBuildings(true);
    this.populateSidewalkDetails();
    this.buildCityHorizonBackdrop();
    this.buildCityObjectives3D();

    for (const tr of this.trams) this.scene.remove(tr.mesh);
    this.trams = [];
    this.initTrams();
    this.initCivilianTraffic();
    this.initPickups();
    this.initPlayer(this.selectedVehicleId);
    this.applyCityBranding();
    this.renderGarageUI();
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
      let bodyColor = isBus ? 0xf2c21a : 0xd6d2ca;
      built.body?.traverse((obj) => {
        if (obj.isMesh && obj.material?.color && bodyColor === (isBus ? 0xf2c21a : 0xd6d2ca)) {
          bodyColor = obj.material.color.getHex();
        }
      });
      const car = {
        mesh: built.root,
        body: built.body,
        bodyColor,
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
        y: 0,
        vy: 0,
        roll: 0,
        rollVel: 0,
        pitch: 0,
        pitchVel: 0,
        spinVel: 0,
        knockedTimer: 0,
        nearMissCooldown: 0,
        hitEnemyCooldown: 0,
        skidTimer: 0,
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
    const spdMul = this.city.difficulty?.speedMult ?? 1.0;
    if (type === 'police') {
      built = createPoliceCarMesh();
      maxHp = 65;
      maxSpeed = (32 + this.wantedStars * 1.6) * spdMul;
      mass = 1.25;
      r = 1.38;
    } else if (type === 'swat') {
      built = createSwatVanMesh();
      maxHp = 135;
      maxSpeed = (29 + this.wantedStars * 1.2) * spdMul;
      mass = 2.6;
      r = 1.72;
    } else {
      // Tank
      built = createTankMesh();
      maxHp = 400;
      maxSpeed = 16 * Math.min(1.2, spdMul);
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
      y: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      angle,
      roll: 0,
      rollVel: 0,
      pitch: 0,
      pitchVel: 0,
      spinVel: 0,
      bounceCount: 0,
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
      skidTimer: 0,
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
    this.clearCrashFX();

    this.world.resetProps();
    this.world.resetZoneGates();
    this.resetBuildings(true); // restore saved checkpoint rubble!
    this.buildCityObjectives3D();
    this.salonCooldown = 1.5;
    this.unlockToastTimer = 0;
    document.getElementById('unlock-toast')?.classList.remove('show');
    this.roadblockProps = [];
    this.initPlayer(this.selectedVehicleId);
    this.initCivilianTraffic();
    this.initPickups();

    // Spawn initial Police cars scaled to city difficulty!
    const initCount = this.city.difficulty?.startPolice ?? 2;
    const spots = this.cityId === 'bydgoszcz'
      ? [[0, 146], [46, 118], [-48, 118], [74, 142]]
      : this.cityId === 'warszawa'
        ? [[0, 134], [-48, 128], [48, 128], [0, 165]]
        : [[0, 148], [-46, 112], [46, 112], [0, 168]];
    for (let i = 0; i < Math.min(initCount, spots.length); i++) {
      this.spawnEnemy('police', spots[i][0], spots[i][1]);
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
    this.recordLeaderboardEntry(finalScore, this.cityId, this.runTime);
    this.persistSave();
    // Submit score to Apple Game Center & Supabase Cloud (non-blocking)
    gcSubmitScore(Math.max(finalScore, this.save.bestScore)).catch(() => {});
    if (cloud.isSignedIn()) {
      cloud.submitScore({
        nick: this.save.profile?.nick || 'Kierowca',
        avatar: this.save.profile?.avatar || '🏎️',
        cityId: this.cityId,
        score: finalScore,
        timeSec: this.runTime,
      }).catch(() => {});
      cloud.pushSave(this.save).catch(() => {});
    }

    document.getElementById('go-title').textContent = reason;
    document.getElementById('go-score').textContent = finalScore.toLocaleString('pl-PL');
    document.getElementById('go-best').textContent = this.save.bestScore.toLocaleString('pl-PL') + (isNewBest ? ' NOWY!' : '');
    document.getElementById('go-time').textContent = this.formatTime(this.runTime);
    document.getElementById('go-wrecked').textContent = String(this.wreckedEnemies);
    document.getElementById('go-coins').textContent = `+${totalEarned} zł (${this.runCoins} + bonus ${scoreBonus})`;

    this.updateOverlays();
    this.renderGarageUI();
    this.applyCityBranding();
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
    document.getElementById('salon-overlay')?.classList.toggle('hidden', this.state !== 'salon');
    document.getElementById('victory-overlay')?.classList.toggle('hidden', this.state !== 'victory');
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
      const thumb = v.image ? `<img class="veh-thumb" src="${v.image}" alt="${v.name}" />` : '';
      card.innerHTML = `
        ${thumb}
        <span class="veh-info">
          <strong>${v.name}</strong>
          <small>${unlocked ? v.subtitle : `Salon Aut: ${v.cost} zł`}</small>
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
        } else {
          // Vehicles are purchased ONLY at the physical SALON AUT on the map!
          this.sound.playImpact(0.35);
          this.showBanner(`🚗 Kup ${v.name} w Salonie Aut na mapie (${v.cost} zł)!`, '#38bdf8');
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
      } else if ((code === 'KeyF' || code === 'KeyE') && this.state === 'playing' && this.player) {
        if (this.player.isTank) this.firePlayerCannon();
        else if (this.player.isPlane) this.dropPlayerBomb();
      } else if (code === 'Space' && this.state === 'playing' && this.player && this.player.isPlane) {
        this.dropPlayerBomb();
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

    // Campaign free-mode toggle, reset city progress, Salon & Victory buttons
    document.getElementById('btn-freemode')?.addEventListener('click', () => {
      this.save.freeMode = !this.save.freeMode;
      this.persistSave();
      this.applyCityBranding();
      this.sound.playCoin();
    });
    document.getElementById('btn-reset-city')?.addEventListener('click', () => {
      this.resetCurrentCityProgress();
      this.sound.playImpact(0.4);
    });
    document.getElementById('btn-close-salon')?.addEventListener('click', () => this.closeSalon());
    document.getElementById('btn-next-city')?.addEventListener('click', () => {
      const nxt = this.city.nextCity;
      if (nxt && CITY_CONFIGS[nxt]) {
        this.switchCity(nxt);
        this.startGame();
      } else {
        this.openGarage();
      }
    });
    document.getElementById('btn-vic-menu')?.addEventListener('click', () => this.openGarage());
    // Player Profile & Local Ranking modal bindings
    document.getElementById('btn-open-profile')?.addEventListener('click', () => this.openProfileModal());
    document.getElementById('btn-open-ranking')?.addEventListener('click', () => this.openProfileModal());
    document.getElementById('btn-close-profile')?.addEventListener('click', () => this.closeProfileModal());
    document.getElementById('profile-overlay')?.addEventListener('click', (ev) => {
      if (ev.target?.id === 'profile-overlay') this.closeProfileModal();
    });
    document.getElementById('btn-save-profile')?.addEventListener('click', () => {
      const inp = document.getElementById('profile-nick-input');
      const val = (inp?.value || '').trim().slice(0, 16) || 'Kierowca';
      this.save.profile = { ...(this.save.profile || { avatar: '🏎️' }), nick: val };
      this.persistSave();
      if (cloud.isSignedIn()) {
        cloud.syncProfile(val, this.save.profile.avatar).catch(() => {});
      }
      this.applyCityBranding();
      this.renderProfileModal();
      this.sound.playCoin();
    });
    document.getElementById('btn-cloud-login')?.addEventListener('click', async () => {
      const email = document.getElementById('cloud-email')?.value || '';
      const pass = document.getElementById('cloud-password')?.value || '';
      this.setCloudMessage('Logowanie...', '');
      const res = await cloud.signIn(email, pass);
      if (!res.ok) {
        this.setCloudMessage(res.error || 'Błąd logowania.', 'err');
        return;
      }
      const pwEl = document.getElementById('cloud-password');
      if (pwEl) pwEl.value = '';
      this.setCloudMessage('Zalogowano! Synchronizuję postęp...', 'ok');
      await this.syncWithCloud({ silent: false });
      this.sound.playPowerup('turbo');
    });
    document.getElementById('btn-cloud-signup')?.addEventListener('click', async () => {
      const email = document.getElementById('cloud-email')?.value || '';
      const pass = document.getElementById('cloud-password')?.value || '';
      this.setCloudMessage('Tworzenie konta...', '');
      const res = await cloud.signUp(email, pass);
      if (!res.ok) {
        this.setCloudMessage(res.error || 'Błąd rejestracji.', 'err');
        return;
      }
      if (res.needsConfirm) {
        this.setCloudMessage(res.message || 'Sprawdź e-mail, aby potwierdzić konto.', 'ok');
      } else {
        const pwEl = document.getElementById('cloud-password');
        if (pwEl) pwEl.value = '';
        this.setCloudMessage('Konto utworzone i zalogowane! Zapisuję postęp...', 'ok');
        await this.syncWithCloud({ silent: false });
        this.sound.playPowerup('turbo');
      }
    });
    document.getElementById('btn-cloud-sync')?.addEventListener('click', () => {
      this.syncWithCloud({ silent: false });
    });
    document.getElementById('btn-cloud-logout')?.addEventListener('click', async () => {
      await cloud.signOut();
      this.setCloudMessage('Wylogowano. Gramy dalej w trybie lokalnym.', '');
      this.renderCloudStatus();
      this.refreshGlobalLeaderboard();
    });
    document.getElementById('btn-gc-leaderboard')?.addEventListener('click', () => {
      gcShowLeaderboard().catch(() => {});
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
        else if (this.player && this.player.isPlane) this.dropPlayerBomb();
        else this.activateTurbo();
      });
      const clr = () => simpleTurbo.classList.remove('pressed');
      simpleTurbo.addEventListener('pointerup', clr);
      simpleTurbo.addEventListener('pointercancel', clr);
    }

    // Expandable map click/tap bindings (pauses game!)
    const minimapBtn = document.getElementById('minimap-btn');
    if (minimapBtn) {
      minimapBtn.addEventListener('pointerdown', (ev) => {
        ev.stopPropagation();
      });
      minimapBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.sound.unlock();
        if (this.state === 'playing' || this.state === 'map') this.toggleMap();
      });
      minimapBtn.addEventListener('keydown', (ev) => {
        if ((ev.key === 'Enter' || ev.key === ' ') && (this.state === 'playing' || this.state === 'map')) {
          ev.preventDefault();
          this.toggleMap();
        }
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
        else if (this.player && this.player.isPlane) this.dropPlayerBomb();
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

  dropPlayerBomb() {
    const p = this.player;
    if (!p || !p.isPlane || p.cannonCooldown > 0) return;
    p.cannonCooldown = 0.85;
    const tx = p.x + Math.sin(p.angle) * 10;
    const tz = p.z + Math.cos(p.angle) * 10;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(5.5, 6.8, 24),
      new THREE.MeshBasicMaterial({ color: 0xff3b30, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(tx, 0.27, tz);
    this.scene.add(ring);

    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.6, 0.9, 2.2, 8),
      stdMat(0x23272e, { emissive: 0xff6b1a, emissiveIntensity: 0.8 })
    );
    mesh.position.set(p.x, p.y - 1.0, p.z);
    this.scene.add(mesh);

    this.shells.push({
      mesh,
      ring,
      sx: p.x,
      sy: p.y - 1.0,
      sz: p.z,
      tx,
      tz,
      friendly: true,
      isBomb: true,
      t: 0,
      dur: 0.58,
    });
    haptic('medium');
    this.sound.playImpact(0.45);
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

    if (this.state !== 'paused' && this.state !== 'map' && this.state !== 'salon' && this.state !== 'victory') {
      this.world.update(dt, this.time);
      this.updateBuildings(dt);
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
    this.wantedHeat += dt * (this.city.difficulty?.heatMult ?? 1.0); // scaled by city difficulty!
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
    this.updateCityObjectives(dt);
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
      if (target >= 5) {
        gcUnlockAchievement(GC_ACHIEVEMENTS.wanted5).catch(() => {});
      }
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
    if (this.city.isGenericPl && this.city.river) {
      const r = this.city.river;
      if (z > r.minZ + 1.5 && z < r.maxZ - 1.5) {
        const onBridge = r.bridges.some((br) => Math.abs(x - br.x) < br.width / 2 - 0.5);
        return !onBridge;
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
      if (c.active === false) continue;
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

    // Check street rubble slowdown & crunch from collapsed buildings
    if (this.rubbleHitCooldown > 0) this.rubbleHitCooldown -= dt;
    if (!p.isPlane && this.streetRubble.length > 0) {
      for (const rb of this.streetRubble) {
        if (Math.hypot(p.x - rb.x, p.z - rb.z) < p.r + rb.r) {
          const drag = p.isTank ? 0.985 : p.spec.mass >= 1.8 ? 0.955 : 0.915;
          p.vx *= Math.pow(drag, dt * 60);
          p.vz *= Math.pow(drag, dt * 60);
          const spd = Math.hypot(p.vx, p.vz);
          if (spd > 6 && this.rubbleHitCooldown <= 0) {
            this.rubbleHitCooldown = 0.28;
            this.spawnParticles(p.x, 0.5, p.z, 0x9b948a, 3, 7, 0.25, 0.35);
            this.shakeAmount = Math.max(this.shakeAmount, Math.min(0.45, spd / 55));
            this.sound.playImpact(0.22);
          }
          break;
        }
      }
    }

    // Natural curb-jump feel when cutting straight across a roundabout island!
    if (!p.isPlane && this.city.roundabouts) {
      let onIsland = false;
      for (const rb of this.city.roundabouts) {
        const dCenter = Math.hypot(p.x - rb.x, p.z - rb.z);
        if (dCenter < rb.innerRadius) {
          onIsland = true;
          const spd = Math.hypot(p.vx, p.vz);
          if (!p.onRoundaboutIsland && spd > 10) {
            p.hopVy = Math.max(p.hopVy, Math.min(8.5, 2.8 + spd * 0.16));
            p.impactPitch -= 0.12;
            p.impactRollVel += (Math.random() - 0.5) * 3.0;
            this.spawnParticles(p.x, 0.35, p.z, 0x5ca641, 6, 8, 0.28, 0.38);
            this.shakeAmount = Math.max(this.shakeAmount, Math.min(0.45, spd / 50));
          }
          break;
        }
      }
      p.onRoundaboutIsland = onIsland;
    }

    // Check river drowning (Wisła in Warszawa, Brda outside bridges & Wyspa Młyńska in Bydgoszcz!)
    if (this.isPointInRiver(p.x, p.z)) {
      this.triggerGameOver('ZATOPIONY!');
      return;
    }

    // Visual update + chassis hop, roll & pitch punch from impacts
    if (!p.isPlane) {
      if (p.hopY > 0 || p.hopVy !== 0) {
        p.hopVy -= 34 * dt;
        p.hopY += p.hopVy * dt;
        if (p.hopY <= 0) {
          p.hopY = 0;
          if (p.hopVy < -6) {
            this.spawnSmoke(p.x, 0.35, p.z, 0xc8c2b8, 0.7, 0.35);
            p.hopVy = -p.hopVy * 0.25;
          } else {
            p.hopVy = 0;
          }
        }
      }
      // Spring-damper body rock on crash
      p.impactRollVel += (-p.impactRoll * 65 - p.impactRollVel * 9.5) * dt;
      p.impactRoll += p.impactRollVel * dt;
      p.impactPitch *= Math.exp(-9 * dt);
    }

    p.mesh.position.set(p.x, p.y + (p.isPlane ? 0 : p.hopY), p.z);
    p.mesh.rotation.y = p.angle;
    p.steerVisual += (steerInput * 0.11 * speedFactor - p.steerVisual) * Math.min(1, dt * 10);
    p.body.rotation.z = -p.steerVisual + (p.isPlane ? 0 : p.impactRoll);
    p.body.rotation.x = (gas ? -0.045 : down ? 0.055 : 0) + (p.isPlane ? 0 : p.impactPitch);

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
          if (box._dest && !box._dest.collapsed && !box._dest.collapsing) {
            const dmg = this.computeBuildingCollisionDamage(ent, -vn);
            if (dmg > 0) this.damageBuilding(box._dest, dmg, closestX, closestZ, false);
          }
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
      if (cc.active === false) continue;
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
          if (cc._dest && !cc._dest.collapsed && !cc._dest.collapsing) {
            const dmg = this.computeBuildingCollisionDamage(ent, -vn);
            if (dmg > 0) this.damageBuilding(cc._dest, dmg, cc.x + nx * cc.r, cc.z + nz * cc.r, false);
          }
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
        // Dramatic airborne flip, bounce & skid for wrecked police/SWAT/tank!
        e.x += e.vx * dt;
        e.z += e.vz * dt;
        const air = e.y > 0.02;
        e.vx *= Math.exp(-(air ? 0.55 : 3.4) * dt);
        e.vz *= Math.exp(-(air ? 0.55 : 3.4) * dt);
        e.vy -= 30 * dt;
        e.y += e.vy * dt;
        e.angle += e.spinVel * dt;
        e.roll += e.rollVel * dt;
        e.pitch += e.pitchVel * dt;
        const restY = Math.min(0.95, 0.55 * Math.abs(Math.sin(e.roll)) + 0.35 * Math.abs(Math.sin(e.pitch)));
        if (e.y <= restY) {
          e.y = restY;
          if (e.vy < -5.5 && e.bounceCount < 2) {
            e.bounceCount++;
            e.vy = -e.vy * 0.38;
            e.rollVel *= 0.58;
            e.pitchVel *= 0.58;
            e.spinVel *= 0.62;
            this.spawnParticles(e.x, 0.4, e.z, 0xffe066, 8, 12, 0.32, 0.32);
            this.spawnSmoke(e.x, 0.55, e.z, 0x9b948a, 1.15, 0.65);
            this.addSkidMark(e.x, e.z, e.angle);
          } else {
            e.vy = 0;
            e.rollVel *= Math.exp(-6 * dt);
            e.pitchVel *= Math.exp(-6 * dt);
            e.spinVel *= Math.exp(-5 * dt);
          }
        }
        e.mesh.position.set(e.x, e.y, e.z);
        e.mesh.rotation.order = 'YXZ';
        e.mesh.rotation.set(e.pitch, e.angle, e.roll);

        if (Math.random() < 0.35) {
          this.spawnSmoke(e.x + (Math.random() - 0.5) * 1.6, e.y + 1.1, e.z + (Math.random() - 0.5) * 1.6, Math.random() > 0.2 ? 0x262422 : 0xff6b1a, 0.95, 0.85);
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

      // Stay firmly on solid land away from river edge (unless on a bridge!)
      if (this.cityId === 'warszawa' && e.x > WORLD.RIVER_START_X - 4.2 && Math.abs(e.z - BRIDGE.z) > BRIDGE.width / 2 - 2) {
        e.x = WORLD.RIVER_START_X - 4.2;
        if (e.vx > 0) e.vx = -e.vx * 0.3;
        e.angle += 1.4 * dt;
      } else if (this.cityId === 'bydgoszcz' && this.isPointInRiver(e.x, e.z)) {
        const midZ = (BYDGOSZCZ_RIVER.minZ + BYDGOSZCZ_RIVER.maxZ) / 2;
        e.z = e.z < midZ ? BYDGOSZCZ_RIVER.minZ - 4.2 : BYDGOSZCZ_RIVER.maxZ + 4.2;
        e.vz = 0;
        e.angle += 1.4 * dt;
      } else if (this.city.isGenericPl && this.city.river && this.isPointInRiver(e.x, e.z)) {
        const rv = this.city.river;
        const midZ = (rv.minZ + rv.maxZ) / 2;
        e.z = e.z < midZ ? rv.minZ - 4.2 : rv.maxZ + 4.2;
        e.vz = 0;
        e.angle += 1.4 * dt;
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

      // Enemy-vs-enemy separation + sparks when police cars slam each other!
      for (let j = i - 1; j >= 0; j--) {
        const o = this.enemies[j];
        if (!o.alive) continue;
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
          const relSpd = Math.hypot(e.vx - o.vx, e.vz - o.vz);
          if (relSpd > 9) {
            e.vx += nx * 5.5;
            e.vz += nz * 5.5;
            o.vx -= nx * 5.5;
            o.vz -= nz * 5.5;
            e.rollVel += (Math.random() - 0.5) * 3.5;
            o.rollVel += (Math.random() - 0.5) * 3.5;
            this.spawnCrashFX((e.x + o.x) / 2, 1.0, (e.z + o.z) / 2, Math.min(0.75, relSpd / 28), o.type === 'swat' ? 0x2c3645 : 0x2b6cb0, o.type === 'police');
            this.sound.playImpact(Math.min(0.65, relSpd / 35));
          }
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
        const impulse = Math.max(12, relSpd * 0.92);

        const pMass = p.spec.mass * (p.turboActive > 0 ? 2.5 : 1);
        const totalMass = pMass + e.mass;
        p.vx += nx * impulse * (e.mass / totalMass);
        p.vz += nz * impulse * (e.mass / totalMass);
        e.vx -= nx * impulse * (pMass / totalMass) * 1.25;
        e.vz -= nz * impulse * (pMass / totalMass) * 1.25;

        // Spectacular visual crunch: sparks, flying body panels, shockwave, jolt & tilt!
        const impactPower = Math.min(1.8, Math.max(0.45, (relSpd / 24) * (p.turboActive > 0 ? 1.45 : 1)));
        const hitX = (p.x + e.x) / 2;
        const hitZ = (p.z + e.z) / 2;
        const accentColor = e.type === 'tank' ? 0x5c6f3e : e.type === 'swat' ? 0x2c3645 : 0x2b6cb0;
        this.spawnCrashFX(hitX, 1.05, hitZ, impactPower, accentColor, e.type === 'police');
        this.addSkidMark(e.x, e.z, e.angle);

        // Suspension jolt & hop on both vehicles
        if (relSpd > 10) {
          const hopBoost = Math.min(6.5, (relSpd / 32) * 5.2);
          if (p.hopY <= 0.05) p.hopVy = Math.max(p.hopVy, hopBoost * (e.mass / totalMass) * 1.2);
          p.impactRollVel += (nx * Math.cos(p.angle) - nz * Math.sin(p.angle)) * Math.min(5.5, relSpd * 0.16);
          p.impactPitch += (nx * Math.sin(p.angle) + nz * Math.cos(p.angle)) * 0.14;
          if (e.y <= 0.08 && e.type !== 'tank') {
            e.vy = Math.max(e.vy, hopBoost * (pMass / totalMass) * 1.45);
          }
          e.rollVel += (Math.random() > 0.5 ? 1 : -1) * Math.min(5.0, impactPower * 3.8);
          e.spinVel += (Math.random() - 0.5) * Math.min(4.2, impactPower * 3.0);
        }
        if (relSpd > 24 || p.isTank || p.turboActive > 0) {
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.028);
        }

        this.sound.playImpact(Math.min(1.25, relSpd / 28));
        haptic(relSpd > 24 ? 'heavy' : 'medium');
        this.shakeAmount = Math.max(this.shakeAmount, Math.min(1.35, relSpd / 24));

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

      // Smooth alive hop & wobble decay
      if (e.alive) {
        if (e.y > 0 || e.vy !== 0) {
          e.vy -= 34 * dt;
          e.y += e.vy * dt;
          if (e.y <= 0) { e.y = 0; e.vy = 0; }
        }
        e.roll *= Math.exp(-9 * dt);
        e.roll += e.rollVel * dt;
        e.rollVel *= Math.exp(-8 * dt);
        e.angle += e.spinVel * dt;
        e.spinVel *= Math.exp(-7 * dt);
        e.mesh.position.set(e.x, e.y, e.z);
        e.mesh.rotation.order = 'YXZ';
        e.mesh.rotation.set(0, e.angle, Math.max(-0.4, Math.min(0.4, e.roll)));
      }
    }
  }

  wreckEnemy(e) {
    e.alive = false;
    e.wreckTimer = 8.0;
    this.wreckedEnemies++;
    this.hitstopTimer = Math.max(this.hitstopTimer, 0.048);
    this.shakeAmount = Math.max(this.shakeAmount, 1.55);
    this.sound.playExplosion();
    haptic('heavy');
    this.addScore(e.type === 'tank' ? 800 : e.type === 'swat' ? 400 : 250, true);
    this.wantedHeat += e.type === 'tank' ? 20 : e.type === 'swat' ? 12 : 7;
    this.player.turbo = Math.min(100, this.player.turbo + 22);
    this.runCoins += e.type === 'tank' ? 20 : e.type === 'swat' ? 8 : 5;

    // Launch wreck upward into a cinematic barrel roll / spin!
    const launchBoost = e.type === 'tank' ? 8.5 : e.type === 'swat' ? 11.5 : 15.0;
    e.vy = launchBoost + Math.random() * 3.5;
    e.vx += (Math.random() - 0.5) * 8;
    e.vz += (Math.random() - 0.5) * 8;
    e.rollVel = (Math.random() > 0.5 ? 1 : -1) * (e.type === 'tank' ? 3.2 : 7.5);
    e.pitchVel = (Math.random() - 0.5) * (e.type === 'tank' ? 2.6 : 5.5);
    e.spinVel = (Math.random() > 0.5 ? 1 : -1) * (e.type === 'tank' ? 2.8 : 6.2);
    e.bounceCount = 0;

    // Shockwave ring + fireball + flying car panels/wheels/lightbar!
    const accent = e.type === 'tank' ? 0x5c6f3e : e.type === 'swat' ? 0x2c3645 : 0x2b6cb0;
    this.spawnCrashFX(e.x, 1.2, e.z, e.type === 'tank' ? 2.1 : 1.65, accent, e.type === 'police');
    this.spawnParticles(e.x, 1.4, e.z, 0xff6b1a, 20, 20, 0.85, 0.8);
    this.spawnParticles(e.x, 1.6, e.z, 0xffd026, 14, 18, 0.65, 0.62);
    this.spawnParticles(e.x, 1.0, e.z, 0x222222, 12, 14, 0.85, 0.95);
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
      if (s.isBomb) {
        s.mesh.position.set(
          s.sx + (s.tx - s.sx) * clamped,
          s.sy * (1 - clamped * clamped),
          s.sz + (s.tz - s.sz) * clamped
        );
        s.mesh.rotation.x = clamped * 1.4;
      } else {
        s.mesh.position.set(
          s.sx + (s.tx - s.sx) * clamped,
          2.2 + Math.sin(clamped * Math.PI) * (s.friendly ? 4 : 18),
          s.sz + (s.tz - s.sz) * clamped
        );
      }
      s.ring.material.opacity = 0.45 + 0.45 * Math.sin(this.time * 24);
      s.ring.scale.setScalar(1.15 - clamped * 0.25);

      if (s.t >= 1) {
        // BOOM! Aerial bomb delivers massive blast for final landmarks!
        const blastR = s.isBomb ? 19.5 : 13.5;
        const baseDmg = s.isBomb ? 180 : 95;
        this.sound.playExplosion();
        this.shakeAmount = Math.max(this.shakeAmount, s.isBomb ? 1.85 : 1.35);
        this.spawnCrashFX(s.tx, 1.4, s.tz, s.isBomb ? 2.1 : 1.35, 0xff6b1a, false);
        this.spawnParticles(s.tx, 1.2, s.tz, 0xff6b1a, s.isBomb ? 30 : 20, s.isBomb ? 24 : 20, s.isBomb ? 1.05 : 0.85, 0.85);
        this.spawnParticles(s.tx, 1.6, s.tz, 0xffe066, s.isBomb ? 18 : 12, 18, 0.72, 0.62);
        this.addScorchMark(s.tx, s.tz);

        // Tank cannon salvo & Iskra aerial bombs damage buildings!
        for (const dest of this.destructibles) {
          if (dest.collapsed || dest.collapsing) continue;
          const distEdge = dest.isCircle
            ? Math.hypot(s.tx - dest.cx, s.tz - dest.cz) - dest.radius
            : Math.hypot(
                Math.max(0, Math.abs(s.tx - dest.cx) - dest.w / 2),
                Math.max(0, Math.abs(s.tz - dest.cz) - dest.d / 2)
              );
          if (distEdge <= blastR) {
            const falloff = distEdge <= 7 ? 1 : Math.max(0.6, 1 - (distEdge - 7) / (blastR + 4));
            this.damageBuilding(dest, baseDmg * falloff, s.tx, s.tz, true);
          }
        }

        if (s.friendly) {
          // Friendly cannon/bomb blast wrecks police cars & smashes props!
          for (const e of this.enemies) {
            if (!e.alive) continue;
            if (Math.hypot(e.x - s.tx, e.z - s.tz) < (s.isBomb ? 14.5 : 9.5)) {
              e.hp -= s.isBomb ? 260 : 160;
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
        this.player.vx = nx * 26;
        this.player.vz = nz * 26;
        this.player.hopVy = Math.max(this.player.hopVy, 6.2);
        this.player.impactRollVel += (nx > 0 ? -1 : 1) * 5.8;
        this.player.impactPitch += 0.16;
        if (this.player.invuln <= 0 && this.player.turboActive <= 0) {
          this.player.hp -= 12;
          this.player.invuln = 0.45;
        }
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.04);
        this.sound.playImpact(1.15);
        haptic('heavy');
        this.shakeAmount = Math.max(this.shakeAmount, 1.25);
        this.spawnCrashFX(cx, 1.2, cz, 1.45, 0xffd026, false);
        this.spawnParticles(cx, 1.4, cz, 0x8fe8ff, 12, 18, 0.36, 0.45);
        this.addSkidMark(this.player.x, this.player.z, this.player.angle);
      }
    }
  }

  updateCivilianTraffic(dt) {
    for (const c of this.civilianCars) {
      if (c.nearMissCooldown > 0) c.nearMissCooldown -= dt;
      if (c.hitEnemyCooldown > 0) c.hitEnemyCooldown -= dt;

      if (c.knockedTimer > 0) {
        c.knockedTimer -= dt;
        c.x += c.vx * dt;
        c.z += c.vz * dt;
        const airborne = c.y > 0.04;
        c.vx *= Math.exp(-(airborne ? 0.85 : 3.2) * dt);
        c.vz *= Math.exp(-(airborne ? 0.85 : 3.2) * dt);
        c.vy -= 30 * dt;
        c.y += c.vy * dt;
        c.angle += c.spinVel * dt;
        c.roll += c.rollVel * dt;
        c.pitch += c.pitchVel * dt;

        // Bounce off asphalt with spark & dust burst!
        if (c.y <= 0) {
          c.y = 0;
          if (c.vy < -5.0) {
            c.vy = -c.vy * 0.42;
            c.rollVel *= 0.62;
            c.pitchVel *= 0.62;
            this.spawnParticles(c.x, 0.35, c.z, 0xffe066, 6, 10, 0.28, 0.28);
            this.spawnSmoke(c.x, 0.45, c.z, 0xc8c0b4, 0.9, 0.5);
          } else {
            c.vy = 0;
            c.roll *= Math.exp(-6 * dt);
            c.pitch *= Math.exp(-6 * dt);
            c.rollVel *= Math.exp(-7 * dt);
            c.pitchVel *= Math.exp(-7 * dt);
          }
        }
        c.skidTimer -= dt;
        if (!airborne && Math.hypot(c.vx, c.vz) > 8 && c.skidTimer <= 0) {
          c.skidTimer = 0.09;
          this.addSkidMark(c.x, c.z, c.angle);
        }

        // Chain collision: launched civilian car slams into nearby police!
        if (c.hitEnemyCooldown <= 0 && Math.hypot(c.vx, c.vz) > 10) {
          for (const e of this.enemies) {
            if (!e.alive) continue;
            if (Math.hypot(e.x - c.x, e.z - c.z) < e.r + c.r + 0.4) {
              c.hitEnemyCooldown = 0.4;
              e.vx += c.vx * 0.55;
              e.vz += c.vz * 0.55;
              e.hp -= 40;
              e.rollVel += (Math.random() > 0.5 ? 1 : -1) * 4.5;
              this.spawnCrashFX((e.x + c.x) / 2, 1.0, (e.z + c.z) / 2, 1.1, c.bodyColor, e.type === 'police');
              this.sound.playImpact(0.8);
              if (e.hp <= 0) this.wreckEnemy(e);
              break;
            }
          }
        }

        if (c.knockedTimer <= 0) {
          c.y = 0;
          c.vy = 0;
          c.roll = 0;
          c.pitch = 0;
          c.rollVel = 0;
          c.pitchVel = 0;
          c.spinVel = 0;
        }
        c.mesh.position.set(c.x, c.y, c.z);
        c.mesh.rotation.order = 'YXZ';
        c.mesh.rotation.set(c.pitch, c.angle, c.roll);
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
      c.mesh.rotation.order = 'XYZ';
      c.mesh.rotation.set(0, c.angle, 0);

      // Player interactions: near miss bonus OR spectacular ramming! (planes soar safely over traffic!)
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
          const hitSpd = Math.max(16, Math.abs(p.speed));
          const boostMult = (p.turboActive > 0 ? 1.55 : 1) * (p.isTank ? 1.65 : p.spec.mass >= 2.0 ? 1.25 : 1.0);
          c.vx = -nx * hitSpd * 0.92 * boostMult;
          c.vz = -nz * hitSpd * 0.92 * boostMult;
          c.vy = (c.isBus ? 4.8 : 9.2) * Math.min(1.55, boostMult * (hitSpd / 28));
          c.rollVel = (Math.random() > 0.5 ? 1 : -1) * (c.isBus ? 2.4 : 7.2) * Math.min(1.5, boostMult);
          c.pitchVel = (Math.random() - 0.5) * (c.isBus ? 2.0 : 5.2);
          c.spinVel = (Math.random() > 0.5 ? 1 : -1) * (c.isBus ? 3.0 : 6.4);
          c.knockedTimer = c.isBus ? 1.6 : 1.95;
          p.vx *= p.isTank ? 0.96 : p.turboActive > 0 ? 0.94 : 0.84;
          p.vz *= p.isTank ? 0.96 : p.turboActive > 0 ? 0.94 : 0.84;
          if (!p.isTank && p.hopY <= 0.05) {
            p.hopVy = Math.max(p.hopVy, c.isBus ? 4.8 : 2.8);
            p.impactRollVel += (Math.random() > 0.5 ? 1 : -1) * (c.isBus ? 4.2 : 2.6);
          }
          if (p.turboActive <= 0 && p.invuln <= 0) {
            p.hp -= c.isBus ? 8 : 3.5;
            p.invuln = 0.2;
          }
          if (hitSpd > 26 || p.turboActive > 0 || p.isTank) {
            this.hitstopTimer = Math.max(this.hitstopTimer, 0.025);
          }
          this.sound.playImpact(Math.min(1.15, (c.isBus ? 0.95 : 0.65) * Math.min(1.3, hitSpd / 28)));
          haptic(c.isBus || hitSpd > 26 ? 'heavy' : 'medium');
          this.shakeAmount = Math.max(this.shakeAmount, Math.min(1.05, (c.isBus ? 0.85 : 0.58) * Math.min(1.3, hitSpd / 28)));
          this.spawnCrashFX((p.x + c.x) / 2, 1.0, (p.z + c.z) / 2, Math.min(1.45, (c.isBus ? 1.2 : 0.85) * boostMult), c.bodyColor, false);
          this.addSkidMark(c.x, c.z, c.angle);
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

    // Expanding impact shockwaves & tumbling car debris parts
    this.updateCrashFX(dt);
  }

  spawnCrashFX(x, y, z, power = 1.0, accentColor = 0xc8ccd0, withLightbar = false) {
    const pwr = Math.max(0.4, Math.min(2.2, power));

    // 1. Expanding shockwave flash ring right on the asphalt
    if (this.shockwaves.length > 14) {
      const old = this.shockwaves.shift();
      this.scene.remove(old.mesh);
    }
    const ringMat = new THREE.MeshBasicMaterial({
      color: pwr >= 1.3 ? 0xff9f1a : 0xffe680,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(this.shockRingGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.26, z);
    ring.scale.setScalar(0.9);
    this.scene.add(ring);
    this.shockwaves.push({
      mesh: ring,
      life: 0.28,
      maxLife: 0.28,
      endScale: 3.4 + pwr * 3.8,
    });

    // 2. Bright sparks + shattered glass shards + radiator steam
    const sparkCount = Math.round(6 + pwr * 7);
    this.spawnParticles(x, y, z, 0xffe066, sparkCount, 14 + pwr * 6, 0.28, 0.32);
    this.spawnParticles(x, y + 0.15, z, 0xff6b1a, Math.round(sparkCount * 0.6), 12 + pwr * 5, 0.32, 0.36);
    if (pwr >= 0.7) {
      this.spawnParticles(x, y + 0.3, z, 0xbdefff, Math.round(4 + pwr * 3), 11 + pwr * 4, 0.24, 0.42);
      this.spawnSmoke(x, y + 0.35, z, 0xe8e4dc, 0.85 + pwr * 0.45, 0.58);
    }

    // 3. Tumbling painted car body panels, wheels & police lightbar shards!
    const partCount = Math.min(8, Math.round(2 + pwr * 2.8));
    const panelMat = stdMat(accentColor ?? 0xd0d4d8, { roughness: 0.55, metalness: 0.25 });
    for (let i = 0; i < partCount; i++) {
      if (this.crashDebris.length > 48) {
        const old = this.crashDebris.shift();
        this.scene.remove(old.mesh);
      }
      let mesh;
      if (withLightbar && i === 0) {
        const lightColor = Math.random() > 0.5 ? 0xff2e2e : 0x2f80ff;
        mesh = new THREE.Mesh(
          this.debrisPanelGeo,
          stdMat(lightColor, { emissive: lightColor, emissiveIntensity: 0.9 })
        );
        mesh.scale.set(0.55, 0.9, 0.45);
      } else if (i === 1 && pwr >= 0.95) {
        mesh = new THREE.Mesh(this.debrisWheelGeo, this.debrisWheelMat);
      } else {
        mesh = new THREE.Mesh(this.debrisPanelGeo, i % 3 === 2 ? this.debrisWheelMat : panelMat);
        const s = 0.55 + Math.random() * 0.65;
        mesh.scale.set(s, 1, s);
      }
      mesh.position.set(x + (Math.random() - 0.5) * 0.9, y + 0.2, z + (Math.random() - 0.5) * 0.9);
      mesh.castShadow = true;
      this.scene.add(mesh);

      const ang = Math.random() * Math.PI * 2;
      const spd = 8 + Math.random() * (10 + pwr * 6);
      this.crashDebris.push({
        mesh,
        vx: Math.cos(ang) * spd,
        vy: 7 + Math.random() * (6 + pwr * 5),
        vz: Math.sin(ang) * spd,
        rx: (Math.random() - 0.5) * 14,
        ry: (Math.random() - 0.5) * 12,
        rz: (Math.random() - 0.5) * 14,
        life: 1.55 + Math.random() * 0.6,
        maxLife: 2.15,
      });
    }
  }

  updateCrashFX(dt) {
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life -= dt;
      if (sw.life <= 0) {
        this.scene.remove(sw.mesh);
        this.shockwaves.splice(i, 1);
        continue;
      }
      const prog = 1 - sw.life / sw.maxLife;
      const s = 0.9 + prog * sw.endScale;
      sw.mesh.scale.setScalar(s);
      sw.mesh.material.opacity = (1 - prog) * 0.85;
    }

    for (let i = this.crashDebris.length - 1; i >= 0; i--) {
      const d = this.crashDebris[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        this.crashDebris.splice(i, 1);
        continue;
      }
      d.vy -= 32 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      d.mesh.rotation.x += d.rx * dt;
      d.mesh.rotation.y += d.ry * dt;
      d.mesh.rotation.z += d.rz * dt;
      if (d.mesh.position.y < 0.16) {
        d.mesh.position.y = 0.16;
        d.vy = Math.abs(d.vy) > 2.5 ? -d.vy * 0.42 : 0;
        d.vx *= 0.68;
        d.vz *= 0.68;
        d.rx *= 0.55;
        d.ry *= 0.55;
        d.rz *= 0.55;
      }
      if (d.life < 0.35) {
        d.mesh.scale.multiplyScalar(0.92);
      }
    }
  }

  clearCrashFX() {
    for (const sw of this.shockwaves) this.scene.remove(sw.mesh);
    this.shockwaves = [];
    for (const d of this.crashDebris) this.scene.remove(d.mesh);
    this.crashDebris = [];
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
      if (box.active === false) continue;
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
      if (cc.active === false) continue;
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
    // Taxi gives +25% bonus gold feel when earning runCoins? Show total available wallet in HUD!
    document.getElementById('hud-coins').textContent = `${this.save.totalCoins + this.runCoins} zł`;

    const comboEl = document.getElementById('hud-combo');
    comboEl.textContent = `x${this.combo}`;
    comboEl.classList.toggle('active', this.combo > 1);

    // Update mobile turbo/cannon/bomb button labels & ready glow dynamically
    const touchTurboEl = document.getElementById('touch-turbo');
    const simpleTurboEl = document.getElementById('simple-turbo');
    const turboReady = this.player.isTank || this.player.isPlane ? this.player.cannonCooldown <= 0 : this.player.turbo >= 25;
    const turboText = this.player.isPlane ? '💣 BOMBA' : this.player.isTank ? '💥 STRZAŁ' : '⚡ TURBO';
    if (touchTurboEl) touchTurboEl.textContent = turboText;
    if (simpleTurboEl) {
      simpleTurboEl.textContent = turboText;
      simpleTurboEl.classList.toggle('ready', turboReady);
    }
    // Update city destruction progress bar
    const st = this.getCityStats();
    const progLbl = document.getElementById('city-progress-label');
    const progFill = document.getElementById('city-progress-fill');
    if (progLbl && progFill) {
      if (this.exitOpen) {
        progLbl.textContent = `🏁 WYJAZD OTWARTY: ${this.city.exitGate.label}`;
        progFill.style.width = '100%';
      } else if (st.regularDone && !st.mainDestroyed) {
        progLbl.textContent = `💣 CEL: ${this.city.mainLandmarkName}!`;
        progFill.style.width = `${Math.min(96, st.pct)}%`;
      } else {
        progLbl.textContent = `ZBURZ: ${st.destroyed}/${st.required} • ${st.mainDestroyed ? '✓' : '★'} ${this.city.mainLandmarkName}`;
        progFill.style.width = `${st.pct}%`;
      }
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
    const isGen = !!this.city.isGenericPl;

    // Map bounds
    const mb = this.city.mapBounds || (isBdg
      ? { minX: -206, maxX: 180, minZ: -168, maxZ: 216 }
      : { minX: -228, maxX: 285, minZ: -182, maxZ: 228 });
    const { minX, maxX, minZ, maxZ } = mb;
    const toX = (x) => ((x - minX) / (maxX - minX)) * w;
    const toY = (z) => ((z - minZ) / (maxZ - minZ)) * h;
    const scale = detailed ? 2.4 : 1;

    // Background
    ctx.fillStyle = detailed ? 'rgba(24, 30, 38, 0.98)' : 'rgba(28, 34, 42, 0.86)';
    ctx.fillRect(0, 0, w, h);

    // Rivers & Parks
    if (isGen && this.city.river) {
      ctx.fillStyle = '#267fb8';
      ctx.fillRect(0, toY(this.city.river.minZ), w, toY(this.city.river.maxZ) - toY(this.city.river.minZ));
      if (this.city.parkRect) {
        const pk = this.city.parkRect;
        ctx.fillStyle = '#4e9640';
        ctx.fillRect(toX(pk.minX), toY(pk.minZ), toX(pk.maxX) - toX(pk.minX), toY(pk.maxZ) - toY(pk.minZ));
      }
      if (this.city.plazaRect) {
        const pl = this.city.plazaRect;
        ctx.fillStyle = '#d5ccba';
        ctx.fillRect(toX(pl.minX), toY(pl.minZ), toX(pl.maxX) - toX(pl.minX), toY(pl.maxZ) - toY(pl.minZ));
      }
    } else if (isBdg) {
      ctx.fillStyle = '#2e8bc0';
      ctx.fillRect(0, toY(BYDGOSZCZ_RIVER.minZ), w, toY(BYDGOSZCZ_RIVER.maxZ) - toY(BYDGOSZCZ_RIVER.minZ));
      ctx.fillStyle = '#4e9640';
      const isl = BYDGOSZCZ_RIVER.island;
      ctx.fillRect(toX(isl.minX), toY(isl.minZ), toX(isl.maxX) - toX(isl.minX), toY(isl.maxZ) - toY(isl.minZ));
      ctx.fillRect(toX(-55), toY(-51), toX(-13) - toX(-55), toY(-9) - toY(-51));
    } else {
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

      if (isGen && Array.isArray(this.city.labels)) {
        for (const lb of this.city.labels) drawLabel(lb.text, lb.x, lb.z, lb.color || '#ffffff');
      } else if (isBdg) {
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

    // Collapsed buildings & spilled street rubble markers
    for (const dest of this.destructibles) {
      if (!dest.collapsed && !dest.collapsing) continue;
      ctx.fillStyle = '#57524c';
      ctx.strokeStyle = '#ff9800';
      ctx.lineWidth = detailed ? 1.8 : 1;
      if (dest.isCircle) {
        ctx.beginPath();
        ctx.arc(toX(dest.cx), toY(dest.cz), Math.max(3, (dest.radius / (maxX - minX)) * w), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        const rx = toX(dest.cx - dest.w / 2);
        const ry = toY(dest.cz - dest.d / 2);
        const rw = Math.max(4, toX(dest.cx + dest.w / 2) - rx);
        const rh = Math.max(4, toY(dest.cz + dest.d / 2) - ry);
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeRect(rx, ry, rw, rh);
      }
    }

    // Salon Aut marker (pulsing cyan dot)
    if (this.city.salon) {
      const sl = this.city.salon;
      const sx = toX(sl.x);
      const sy = toY(sl.z);
      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = detailed ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.arc(sx, sy, (detailed ? 9 : 4.5), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (detailed) {
        ctx.font = '900 11px system-ui, sans-serif';
        ctx.fillStyle = '#38bdf8';
        ctx.textAlign = 'center';
        ctx.fillText('SALON AUT', sx, sy - 14);
      }
    }

    // Main Landmark Star (gold/red pulsing marker if still standing!)
    const mainDest = this.destructibles.find((d) => d.isMainLandmark && !d.collapsed && !d.collapsing);
    if (mainDest) {
      const lx = toX(mainDest.cx);
      const ly = toY(mainDest.cz);
      ctx.fillStyle = '#ffd026';
      ctx.strokeStyle = '#ff3b30';
      ctx.lineWidth = detailed ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.arc(lx, ly, detailed ? 8.5 : 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (detailed) {
        ctx.font = '900 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillText(`★ ${this.city.mainLandmarkName}`, lx + 1, ly - 20);
        ctx.fillStyle = '#ffd026';
        ctx.fillText(`★ ${this.city.mainLandmarkName}`, lx, ly - 21);
      }
    }

    // Highway Exit Gate marker (bright pulsing green when unlocked!)
    if (this.city.exitGate) {
      const ex = this.city.exitGate;
      const gx = toX(ex.x);
      const gy = toY(ex.z);
      ctx.fillStyle = this.exitOpen ? '#2ecc71' : '#64748b';
      ctx.strokeStyle = this.exitOpen ? '#ffffff' : '#1e293b';
      ctx.lineWidth = detailed ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.arc(gx, gy, detailed ? (this.exitOpen ? 10 : 7) : 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (detailed) {
        ctx.font = '900 11px system-ui, sans-serif';
        ctx.fillStyle = this.exitOpen ? '#6ee7b7' : '#cbd5e1';
        ctx.textAlign = gx > w - 70 ? 'right' : 'center';
        ctx.fillText(ex.label, gx > w - 70 ? gx - 4 : gx, gy - 14);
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

  // ==================== DESTRUCTIBLE BUILDINGS & STREET RUBBLE ====================

  attachDestructibleBuildings(restoreCheckpoint = false) {
    this.clearRubbleMeshes();
    this.destructibles = [];
    this.streetRubble = [];

    const hpMul = this.city.difficulty?.hpMult ?? 1.0;
    const hpTable = {
      building: Math.round(110 * hpMul),
      biedronka: Math.round(105 * hpMul),
      rotunda: Math.round(150 * hpMul),
      mdm: Math.round(155 * hpMul),
      dworzec: Math.round(155 * hpMul),
      zlote_tarasy: Math.round(165 * hpMul),
      novotel: Math.round(205 * hpMul),
      skyscraper: Math.round(205 * hpMul),
      pkin: Math.round(280 * hpMul),
    };

    const wGroup = this.world.root || this.world.scene;
    if (!wGroup) return;

    const excludeSet = new Set();
    if (this.world.zoneGates) {
      for (const zg of this.world.zoneGates) {
        if (zg.group) excludeSet.add(zg.group);
      }
    }
    if (this.world.props) {
      for (const pr of this.world.props) {
        if (pr.mesh) excludeSet.add(pr.mesh);
      }
    }

    // Precompute bounding boxes of candidate top-level building objects
    wGroup.updateMatrixWorld(true);
    const candidates = [];
    const tmpBox = new THREE.Box3();
    const tmpSize = new THREE.Vector3();
    const tmpCenter = new THREE.Vector3();

    for (const child of wGroup.children) {
      if (excludeSet.has(child)) continue;
      if (child === this.rubbleGroup) continue;
      if (!child.visible) continue;
      tmpBox.setFromObject(child);
      if (tmpBox.isEmpty()) continue;
      tmpBox.getSize(tmpSize);
      tmpBox.getCenter(tmpCenter);
      // Skip flat ground/roads/plazas/water and giant perimeter/forest containers
      if (tmpSize.y < 3.2) continue;
      if (tmpSize.x > 120 || tmpSize.z > 120) continue;
      if (child.isMesh && (tmpSize.x > 55 || tmpSize.z > 55)) continue;
      candidates.push({
        obj: child,
        isGroup: child.isGroup || child.children.length > 0,
        cx: tmpCenter.x,
        cz: tmpCenter.z,
        h: tmpSize.y,
        claimed: false,
      });
    }

    const bindEntries = [];
    for (const box of this.world.colliders) {
      const maxHp = hpTable[box.kind];
      if (!maxHp) continue;
      box.active = true;
      box.collapsed = false;
      bindEntries.push({
        collider: box,
        isCircle: false,
        cx: (box.minX + box.maxX) / 2,
        cz: (box.minZ + box.maxZ) / 2,
        w: box.maxX - box.minX,
        d: box.maxZ - box.minZ,
        radius: 0,
        maxHp,
      });
    }
    for (const cc of this.world.circleColliders) {
      const maxHp = hpTable[cc.kind];
      if (!maxHp) continue;
      cc.active = true;
      cc.collapsed = false;
      bindEntries.push({
        collider: cc,
        isCircle: true,
        cx: cc.x,
        cz: cc.z,
        w: cc.r * 2,
        d: cc.r * 2,
        radius: cc.r,
        maxHp,
      });
    }

    for (const entry of bindEntries) {
      const matched = [];
      let maxH = 8;
      // First pass: groups whose center is inside the footprint (+3.5 pad)
      for (const cand of candidates) {
        if (cand.claimed) continue;
        const inside = entry.isCircle
          ? Math.hypot(cand.cx - entry.cx, cand.cz - entry.cz) <= entry.radius + 3.5
          : cand.cx >= entry.collider.minX - 3.5 &&
            cand.cx <= entry.collider.maxX + 3.5 &&
            cand.cz >= entry.collider.minZ - 3.5 &&
            cand.cz <= entry.collider.maxZ + 3.5;
        if (inside && cand.isGroup) {
          cand.claimed = true;
          matched.push(cand.obj);
          if (cand.h > maxH) maxH = cand.h;
        }
      }
      // Second pass: if no group matched (e.g., Katedra/Ratusz/Młyny built straight on root), grab loose meshes inside bounds
      if (matched.length === 0) {
        for (const cand of candidates) {
          if (cand.claimed) continue;
          const inside = entry.isCircle
            ? Math.hypot(cand.cx - entry.cx, cand.cz - entry.cz) <= entry.radius + 2.0
            : cand.cx >= entry.collider.minX - 2.0 &&
              cand.cx <= entry.collider.maxX + 2.0 &&
              cand.cz >= entry.collider.minZ - 2.0 &&
              cand.cz <= entry.collider.maxZ + 2.0;
          if (inside) {
            cand.claimed = true;
            matched.push(cand.obj);
            if (cand.h > maxH) maxH = cand.h;
          }
        }
      }

      if (matched.length === 0) continue;

      const origStates = matched.map((obj) => ({
        obj,
        x: obj.position.x,
        y: obj.position.y,
        z: obj.position.z,
        rx: obj.rotation.x,
        ry: obj.rotation.y,
        rz: obj.rotation.z,
        visible: obj.visible,
      }));

      const key = `${entry.collider.kind}_${Math.round(entry.cx)}_${Math.round(entry.cz)}`;
      const isMainLandmark = entry.collider.kind === (this.city.mainLandmarkKind || 'pkin');
      const dest = {
        key,
        isMainLandmark,
        collider: entry.collider,
        isCircle: entry.isCircle,
        cx: entry.cx,
        cz: entry.cz,
        w: entry.w,
        d: entry.d,
        radius: entry.radius,
        height: maxH,
        origStates,
        hp: entry.maxHp,
        maxHp: entry.maxHp,
        stage: 0,
        collapsing: false,
        collapsed: false,
        collapseAnim: 0,
        hitCooldown: 0,
        shakeTimer: 0,
        smokeTimer: 0,
        tiltDirX: 1,
        tiltDirZ: 0,
        crackGroup: null,
      };
      entry.collider._dest = dest;
      this.destructibles.push(dest);
    }

    if (restoreCheckpoint) {
      const saved = this.getCitySave();
      const set = new Set(saved.collapsedKeys || []);
      for (const dest of this.destructibles) {
        if (set.has(dest.key)) {
          this.instantCollapseQuiet(dest);
        }
      }
    }
    this.exitOpen = this.isCityExitReady();
  }

  clearRubbleMeshes() {
    if (!this.rubbleGroup) return;
    while (this.rubbleGroup.children.length > 0) {
      const ch = this.rubbleGroup.children.pop();
      this.rubbleGroup.remove(ch);
    }
  }

  resetBuildings(restoreCheckpoint = false) {
    this.clearRubbleMeshes();
    this.streetRubble = [];
    this.rubbleHitCooldown = 0;

    const savedSet = restoreCheckpoint ? new Set(this.getCitySave().collapsedKeys || []) : null;

    for (const dest of this.destructibles) {
      dest.hp = dest.maxHp;
      dest.stage = 0;
      dest.collapsing = false;
      dest.collapsed = false;
      dest.collapseAnim = 0;
      dest.hitCooldown = 0;
      dest.shakeTimer = 0;
      dest.smokeTimer = 0;
      dest.collider.active = true;
      dest.collider.collapsed = false;
      if (dest.crackGroup) {
        this.rubbleGroup.remove(dest.crackGroup);
        dest.crackGroup = null;
      }
      for (const s of dest.origStates) {
        s.obj.position.set(s.x, s.y, s.z);
        s.obj.rotation.set(s.rx, s.ry, s.rz);
        s.obj.visible = s.visible;
      }
      if (savedSet && savedSet.has(dest.key)) {
        this.instantCollapseQuiet(dest);
      }
    }
    this.exitOpen = this.isCityExitReady();
  }

  computeBuildingCollisionDamage(ent, impactSpeed) {
    const isTank = !!(ent.isTank || ent.type === 'tank');
    const mass = ent.spec?.mass ?? ent.mass ?? 1;
    if (isTank) {
      if (impactSpeed < 3.5) return 0;
      return Math.min(80, 56 + Math.max(0, impactSpeed - 6) * 0.9);
    }
    if (mass >= 1.8) {
      if (impactSpeed < 6.5) return 0;
      return Math.min(44, 26 + Math.max(0, impactSpeed - 8) * 0.52);
    }
    if (impactSpeed < 8.5) return 0;
    return Math.min(20, 10 + Math.max(0, impactSpeed - 9) * 0.28);
  }

  damageBuilding(dest, amount, hitX, hitZ, bypassCooldown = false) {
    if (!dest || dest.collapsed || dest.collapsing || amount <= 0) return;
    if (!bypassCooldown && dest.hitCooldown > 0) return;
    dest.hitCooldown = bypassCooldown ? 0.05 : 0.24;

    dest.hp -= amount;
    dest.shakeTimer = Math.max(dest.shakeTimer, bypassCooldown ? 0.36 : 0.2);

    // Push lean direction away from impact
    const lx = dest.cx - hitX;
    const lz = dest.cz - hitZ;
    const lLen = Math.hypot(lx, lz) || 1;
    dest.tiltDirX = lx / lLen;
    dest.tiltDirZ = lz / lLen;

    // Debris particles scaled to hit strength
    const count = amount >= 75 ? 18 : amount >= 45 ? 12 : amount >= 22 ? 8 : 5;
    const speed = amount >= 75 ? 18 : amount >= 45 ? 14 : 10;
    this.spawnParticles(hitX, 3.0 + Math.random() * 2.5, hitZ, 0xcbc2b3, count, speed, 0.45, 0.65);
    this.spawnParticles(hitX, 2.2, hitZ, 0x9c4c3a, Math.ceil(count * 0.45), speed * 0.85, 0.38, 0.55);
    this.spawnSmoke(hitX, 2.4, hitZ, 0xd8d2c7, amount >= 45 ? 1.5 : 0.9, 0.75);

    if (amount >= 45) {
      this.shakeAmount = Math.max(this.shakeAmount, 0.9);
      haptic('heavy');
    } else if (amount >= 20) {
      this.shakeAmount = Math.max(this.shakeAmount, 0.45);
      haptic('medium');
    }

    const hpRatio = dest.hp / dest.maxHp;
    if (dest.hp <= 0) {
      this.collapseBuilding(dest);
      return;
    }

    if (dest.stage < 1 && hpRatio < 0.75) {
      dest.stage = 1;
      this.spawnCrackDecals(dest, 1);
      this.spawnSmoke(dest.cx, 4.0, dest.cz, 0xbab4aa, 1.8, 1.0);
    }
    if (dest.stage < 2 && hpRatio < 0.4) {
      dest.stage = 2;
      this.spawnCrackDecals(dest, 2);
      this.spawnParticles(dest.cx, Math.min(10, dest.height * 0.5), dest.cz, 0x8e867c, 12, 12, 0.5, 0.8);
      this.showBanner('⚠️ BUDYNEK PĘKA!', '#ff9800');
    }
  }

  spawnCrackDecals(dest, stage) {
    if (!dest.crackGroup) {
      dest.crackGroup = new THREE.Group();
      this.rubbleGroup.add(dest.crackGroup);
    }
    const darkMat = stdMat(0x23201e, { roughness: 1 });
    const brickMat = stdMat(0x8e4b39, { roughness: 0.95 });
    const num = stage === 1 ? 5 : 8;
    const hw = dest.isCircle ? dest.radius : dest.w / 2;
    const hd = dest.isCircle ? dest.radius : dest.d / 2;

    for (let i = 0; i < num; i++) {
      const side = i % 4;
      let px = dest.cx;
      let pz = dest.cz;
      let sx = 1.6;
      let sz = 0.25;
      if (side === 0) { px = dest.cx + (Math.random() - 0.5) * hw * 1.4; pz = dest.cz + hd + 0.16; }
      else if (side === 1) { px = dest.cx + (Math.random() - 0.5) * hw * 1.4; pz = dest.cz - hd - 0.16; }
      else if (side === 2) { px = dest.cx + hw + 0.16; pz = dest.cz + (Math.random() - 0.5) * hd * 1.4; sx = 0.25; sz = 1.6; }
      else { px = dest.cx - hw - 0.16; pz = dest.cz + (Math.random() - 0.5) * hd * 1.4; sx = 0.25; sz = 1.6; }

      const h = 1.6 + Math.random() * (stage === 2 ? 3.8 : 2.2);
      const y = 1.2 + Math.random() * Math.min(8, Math.max(3, dest.height * 0.55));
      const m = new THREE.Mesh(this.particleGeo, Math.random() > 0.35 ? darkMat : brickMat);
      m.position.set(px, y, pz);
      m.scale.set(sx * (0.7 + Math.random() * 0.9), h, sz * (0.7 + Math.random() * 0.9));
      m.rotation.z = (Math.random() - 0.5) * 0.55;
      dest.crackGroup.add(m);
    }
  }

  collapseBuilding(dest) {
    dest.collapsing = true;
    dest.stage = 3;
    dest.collapseAnim = 0;
    dest.collider.active = false;
    dest.collider.collapsed = true;

    if (dest.crackGroup) {
      this.rubbleGroup.remove(dest.crackGroup);
      dest.crackGroup = null;
    }

    // Massive collapse feedback
    this.sound.playExplosion();
    haptic('heavy');
    this.shakeAmount = Math.max(this.shakeAmount, 1.65);
    this.hitstopTimer = Math.max(this.hitstopTimer, 0.045);

    this.spawnParticles(dest.cx, 5.0, dest.cz, 0x9b9286, 26, 20, 0.85, 1.0);
    this.spawnParticles(dest.cx, 4.0, dest.cz, 0xa8553d, 16, 17, 0.72, 0.85);
    this.spawnParticles(dest.cx, 2.2, dest.cz, 0xff7b1a, 10, 14, 0.6, 0.6);
    for (let i = 0; i < 8; i++) {
      this.spawnSmoke(
        dest.cx + (Math.random() - 0.5) * dest.w * 0.8,
        2.5 + Math.random() * 4.5,
        dest.cz + (Math.random() - 0.5) * dest.d * 0.8,
        i % 2 === 0 ? 0xd2cbc0 : 0x6f6a64,
        2.2 + Math.random() * 1.4,
        1.45
      );
    }

    // Spawn rubble mound on footprint + spill debris onto part of the adjacent street!
    this.spawnRubblePile(dest);

    // Rewards & wanted heat + save checkpoint!
    this.addScore(dest.isMainLandmark ? 1200 : 350, true);
    this.runCoins += dest.isMainLandmark ? 45 : 12;
    this.wantedHeat += dest.isMainLandmark ? 18 : 10;

    const cs = this.getCitySave();
    if (!cs.collapsedKeys.includes(dest.key)) cs.collapsedKeys.push(dest.key);
    if (dest.isMainLandmark) {
      cs.mainDestroyed = true;
      if (this.cityId === 'warszawa') {
        gcUnlockAchievement(GC_ACHIEVEMENTS.pkinDestroyed).catch(() => {});
      }
    }
    this.persistSave();

    const wasOpen = this.exitOpen;
    this.exitOpen = this.isCityExitReady();
    if (this.exitOpen && !wasOpen) {
      this.sound.playPowerup('turbo');
      this.showBanner(`🏁 WYJAZD OTWARTY! ${this.city.exitGate.label}`, '#2ecc71');
    } else if (dest.isMainLandmark) {
      this.showBanner(`★ ${this.city.mainLandmarkName} ZBURZONY! +1200`, '#ffd026');
    } else {
      const st = this.getCityStats();
      if (st.regularDone && !st.mainDestroyed) {
        this.showBanner(`💣 CEL FINAŁOWY: ${this.city.mainLandmarkName}!`, '#ff3b30');
      } else {
        this.showBanner('🏚 BUDYNEK ZAWALONY! +350', '#ff7b1a');
      }
    }
  }

  getRubbleDustTexture() {
    if (this.rubbleDustTex) return this.rubbleDustTex;
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.5);
    g.addColorStop(0, 'rgba(130, 122, 112, 0.92)');
    g.addColorStop(0.55, 'rgba(122, 115, 106, 0.68)');
    g.addColorStop(0.85, 'rgba(116, 110, 102, 0.25)');
    g.addColorStop(1, 'rgba(116, 110, 102, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    // Gravel & brick speckles
    for (let i = 0; i < 240; i++) {
      const a = Math.random() * Math.PI * 2;
      const rad = Math.sqrt(Math.random()) * size * 0.44;
      const x = size / 2 + Math.cos(a) * rad;
      const y = size / 2 + Math.sin(a) * rad;
      const s = 1 + Math.random() * 2.6;
      const colors = ['rgba(165,156,144,0.85)', 'rgba(155,78,58,0.75)', 'rgba(72,68,64,0.8)'];
      ctx.fillStyle = colors[i % colors.length];
      ctx.fillRect(x, y, s, s);
    }
    const tex = new THREE.CanvasTexture(canvas);
    this.rubbleDustTex = tex;
    return tex;
  }

  spawnRubblePile(dest) {
    const pile = new THREE.Group();
    const concreteMat = stdMat(0x9a958d, { roughness: 0.98 });
    const darkMat = stdMat(0x5d5954, { roughness: 1.0 });
    const brickMat = stdMat(0x9e4e3a, { roughness: 0.95 });
    const rebarMat = stdMat(0x3a3d42, { roughness: 0.7, metalness: 0.4 });
    const mats = [concreteMat, darkMat, brickMat];
    const dustTex = this.getRubbleDustTexture();

    // Soft feathered gravel/dust base covering footprint (blends naturally into sidewalk)
    const baseDust = new THREE.Mesh(
      new THREE.PlaneGeometry(dest.w * 1.28, dest.d * 1.28),
      new THREE.MeshBasicMaterial({
        map: dustTex,
        transparent: true,
        depthWrite: false,
      })
    );
    baseDust.rotation.x = -Math.PI / 2;
    baseDust.position.set(dest.cx, 0.232, dest.cz);
    pile.add(baseDust);

    // Core jagged rubble mound in building footprint
    const count = Math.min(38, Math.max(18, Math.round((dest.w * dest.d) / 24)));
    for (let i = 0; i < count; i++) {
      const rx = (Math.random() - 0.5) * dest.w * 0.98;
      const rz = (Math.random() - 0.5) * dest.d * 0.98;
      const centerFactor = 1 - Math.min(1, Math.hypot(rx / (dest.w * 0.58), rz / (dest.d * 0.58)));
      const sx = 1.4 + Math.random() * 3.6;
      const sz = 1.4 + Math.random() * 3.6;
      const sy = 0.65 + centerFactor * 2.8 + Math.random() * 1.15;
      const block = new THREE.Mesh(this.particleGeo, mats[i % mats.length]);
      block.position.set(dest.cx + rx, sy * 0.44, dest.cz + rz);
      block.scale.set(sx, sy, sz);
      block.rotation.set(
        (Math.random() - 0.5) * 0.75,
        Math.random() * Math.PI,
        (Math.random() - 0.5) * 0.75
      );
      block.castShadow = true;
      block.receiveShadow = true;
      pile.add(block);
    }

    // Broken dark beams sticking out of ruins
    for (let i = 0; i < 4; i++) {
      const beam = new THREE.Mesh(this.particleGeo, rebarMat);
      beam.position.set(
        dest.cx + (Math.random() - 0.5) * dest.w * 0.55,
        1.8 + Math.random() * 1.4,
        dest.cz + (Math.random() - 0.5) * dest.d * 0.55
      );
      beam.scale.set(0.35, 3.8 + Math.random() * 2.5, 0.35);
      beam.rotation.set((Math.random() - 0.5) * 1.1, Math.random() * Math.PI, (Math.random() - 0.5) * 1.1);
      pile.add(beam);
    }

    // Spill rubble onto adjacent street edge(s) — leaves driving path passable!
    const spillTargets = [];
    let bestNS = null;
    let bestNSDist = 999;
    for (const r of this.city.roadsNS) {
      if (dest.cz < r.minZ - 6 || dest.cz > r.maxZ + 6) continue;
      const dEdge = Math.abs(r.x - dest.cx) - dest.w / 2;
      if (dEdge > -2 && dEdge < bestNSDist) { bestNSDist = dEdge; bestNS = r; }
    }
    if (bestNS && bestNSDist < 28) {
      const dirX = bestNS.x >= dest.cx ? 1 : -1;
      spillTargets.push({
        x: bestNS.x - dirX * 5.2,
        z: dest.cz,
        bridgeX: (dest.cx + dirX * (dest.w / 2) + (bestNS.x - dirX * 5.2)) / 2,
        bridgeZ: dest.cz,
        spanX: 8.5,
        spanZ: Math.min(20, dest.d * 0.9),
      });
    }

    let bestEW = null;
    let bestEWDist = 999;
    for (const r of this.city.roadsEW) {
      if (dest.cx < r.minX - 6 || dest.cx > r.maxX + 6) continue;
      const dEdge = Math.abs(r.z - dest.cz) - dest.d / 2;
      if (dEdge > -2 && dEdge < bestEWDist) { bestEWDist = dEdge; bestEW = r; }
    }
    if (bestEW && bestEWDist < 28) {
      const dirZ = bestEW.z >= dest.cz ? 1 : -1;
      spillTargets.push({
        x: dest.cx,
        z: bestEW.z - dirZ * 5.2,
        bridgeX: dest.cx,
        bridgeZ: (dest.cz + dirZ * (dest.d / 2) + (bestEW.z - dirZ * 5.2)) / 2,
        spanX: Math.min(20, dest.w * 0.9),
        spanZ: 8.5,
      });
    }

    // Fallback spill toward player-facing side if far from named avenues
    if (spillTargets.length === 0) {
      spillTargets.push({
        x: dest.cx,
        z: dest.cz + dest.d / 2 + 5.5,
        bridgeX: dest.cx,
        bridgeZ: dest.cz + dest.d / 2 + 2.5,
        spanX: Math.min(16, dest.w * 0.75),
        spanZ: 6.5,
      });
    }

    for (const st of spillTargets) {
      // Feathered dust fan connecting the collapsed facade onto the road lane
      const dustPatch = new THREE.Mesh(
        new THREE.PlaneGeometry(st.spanX * 2.1, st.spanZ * 1.45),
        new THREE.MeshBasicMaterial({
          map: dustTex,
          transparent: true,
          depthWrite: false,
        })
      );
      dustPatch.rotation.x = -Math.PI / 2;
      dustPatch.position.set(st.bridgeX, 0.236, st.bridgeZ);
      pile.add(dustPatch);

      // Register soft slowing zone for street rubble
      this.streetRubble.push({ x: st.x, z: st.z, r: Math.min(8.5, Math.max(st.spanX, st.spanZ) * 0.45) });

      // Scattered chunks of concrete & brick spilling from curb across half the street lane
      const nChunks = 20;
      for (let i = 0; i < nChunks; i++) {
        const useBridge = i < 7;
        const baseX = useBridge ? st.bridgeX : st.x;
        const baseZ = useBridge ? st.bridgeZ : st.z;
        const cx = baseX + (Math.random() - 0.5) * st.spanX * (useBridge ? 0.9 : 1.05);
        const cz = baseZ + (Math.random() - 0.5) * st.spanZ * (useBridge ? 0.9 : 1.05);
        const chunk = new THREE.Mesh(this.particleGeo, mats[i % mats.length]);
        const s = 0.5 + Math.random() * 1.25;
        chunk.position.set(cx, 0.24 + s * 0.28, cz);
        chunk.scale.set(s * (0.8 + Math.random() * 0.95), s * 0.55, s * (0.8 + Math.random() * 0.85));
        chunk.rotation.set(Math.random() * 0.65, Math.random() * Math.PI, Math.random() * 0.65);
        chunk.castShadow = true;
        chunk.receiveShadow = true;
        pile.add(chunk);
      }
    }

    this.rubbleGroup.add(pile);
  }

  updateBuildings(dt) {
    for (const dest of this.destructibles) {
      if (dest.hitCooldown > 0) dest.hitCooldown -= dt;

      if (dest.collapsed) continue;

      if (dest.collapsing) {
        dest.collapseAnim = Math.min(1, dest.collapseAnim + dt * 0.95);
        const t = dest.collapseAnim;
        const ease = t * t;
        const sink = ease * Math.min(34, dest.height + 6);
        const tilt = ease * 0.26;
        const jx = (1 - t) * (Math.random() - 0.5) * 0.85;
        const jz = (1 - t) * (Math.random() - 0.5) * 0.85;

        for (const s of dest.origStates) {
          s.obj.position.set(s.x + jx, s.y - sink, s.z + jz);
          s.obj.rotation.set(
            s.rx + dest.tiltDirZ * tilt,
            s.ry,
            s.rz - dest.tiltDirX * tilt
          );
        }

        if (Math.random() < 0.65) {
          this.spawnSmoke(
            dest.cx + (Math.random() - 0.5) * dest.w * 0.85,
            1.6 + Math.random() * 2.5,
            dest.cz + (Math.random() - 0.5) * dest.d * 0.85,
            0xc8c0b4,
            1.8 + Math.random() * 1.4,
            0.95
          );
        }

        if (t >= 1) {
          dest.collapsing = false;
          dest.collapsed = true;
          for (const s of dest.origStates) {
            s.obj.visible = false;
          }
        }
        continue;
      }

      // Continuous smoke & falling brick chips for badly damaged buildings
      if (dest.stage === 2) {
        dest.smokeTimer -= dt;
        if (dest.smokeTimer <= 0) {
          dest.smokeTimer = 0.24;
          this.spawnSmoke(
            dest.cx + (Math.random() - 0.5) * dest.w * 0.6,
            Math.min(12, dest.height * 0.6),
            dest.cz + (Math.random() - 0.5) * dest.d * 0.6,
            Math.random() > 0.35 ? 0x4b4744 : 0x7c766e,
            1.3,
            1.0
          );
        }
      }

      // Progressive tilt + sink + hit wobble
      let jx = 0;
      let jz = 0;
      if (dest.shakeTimer > 0) {
        dest.shakeTimer -= dt;
        const amp = Math.min(0.45, dest.shakeTimer * 1.8);
        jx = (Math.random() - 0.5) * amp;
        jz = (Math.random() - 0.5) * amp;
      }

      const stageSink = dest.stage === 2 ? 0.95 : dest.stage === 1 ? 0.25 : 0;
      const stageTilt = dest.stage === 2 ? 0.055 : dest.stage === 1 ? 0.022 : 0;

      for (const s of dest.origStates) {
        s.obj.position.set(s.x + jx, s.y - stageSink, s.z + jz);
        s.obj.rotation.set(
          s.rx + dest.tiltDirZ * stageTilt,
          s.ry,
          s.rz - dest.tiltDirX * stageTilt
        );
      }
    }
  }

  // ==================== CAMPAIGN: SALON AUT, CHECKPOINTS, GPS & EXIT GATE ====================

  instantCollapseQuiet(dest) {
    dest.collapsing = false;
    dest.collapsed = true;
    dest.stage = 3;
    dest.hp = 0;
    dest.collider.active = false;
    dest.collider.collapsed = true;
    for (const s of dest.origStates) s.obj.visible = false;
    this.spawnRubblePile(dest);
  }

  getCityStats() {
    const total = this.destructibles.length || 1;
    const regularList = this.destructibles.filter((d) => !d.isMainLandmark);
    const destroyedTotal = this.destructibles.filter((d) => d.collapsed || d.collapsing).length;
    const destroyedReg = regularList.filter((d) => d.collapsed || d.collapsing).length;
    const main = this.destructibles.find((d) => d.isMainLandmark);
    const mainDestroyed = main ? (main.collapsed || main.collapsing) : true;
    const required = Math.max(1, Math.ceil(regularList.length * (this.city.destroyRatio || 0.72)));
    const regularDone = destroyedReg >= required;
    const pct = Math.min(100, Math.round(((destroyedReg + (mainDestroyed ? 2 : 0)) / (required + 2)) * 100));
    return {
      total,
      destroyed: destroyedTotal,
      destroyedReg,
      required,
      regularDone,
      mainDestroyed,
      completed: !!this.getCitySave().completed,
      pct,
    };
  }

  isCityExitReady() {
    const st = this.getCityStats();
    return st.regularDone && st.mainDestroyed;
  }

  resetCurrentCityProgress() {
    this.save.cities[this.cityId] = {
      collapsedKeys: [],
      mainDestroyed: false,
      completed: false,
      coins: 0,
      unlocked: ['maluch'],
      selectedVehicleId: 'maluch',
      upgrades: {},
    };
    this.loadCityGarage(this.cityId);
    this.persistSave();
    this.resetBuildings(false);
    this.initPlayer(this.selectedVehicleId);
    this.exitOpen = false;
    this.applyCityBranding();
    this.renderGarageUI();
    this.updateHUD();
  }

  populateSidewalkDetails() {
    if (!this.sidewalkGroup) return;
    while (this.sidewalkGroup.children.length > 0) {
      this.sidewalkGroup.remove(this.sidewalkGroup.children.pop());
    }

    const curbMat = stdMat(0xc8c1b4, { roughness: 0.9 });
    const grassMat = stdMat(0x568c44, { roughness: 0.95 });
    const bushMats = [
      stdMat(0x3f7b34, { roughness: 0.92 }),
      stdMat(0x4f943f, { roughness: 0.92 }),
    ];
    const flowerMats = [
      stdMat(0xffd026, { roughness: 0.8 }),
      stdMat(0xe84a5f, { roughness: 0.8 }),
      stdMat(0xffffff, { roughness: 0.8 }),
    ];

    const isClearOfRoadsAndWater = (x, z, pad = 2.0) => {
      if (this.isPointInRiver(x, z)) return false;
      for (const r of this.city.roadsNS) {
        if (z > r.minZ - pad && z < r.maxZ + pad && Math.abs(x - r.x) < r.width / 2 + pad) return false;
      }
      for (const r of this.city.roadsEW) {
        if (x > r.minX - pad && x < r.maxX + pad && Math.abs(z - r.z) < r.width / 2 + pad) return false;
      }
      for (const rb of this.city.roundabouts || []) {
        if (Math.hypot(x - rb.x, z - rb.z) < rb.outerRadius + pad) return false;
      }
      if (this.city.salon && Math.hypot(x - this.city.salon.x, z - this.city.salon.z) < this.city.salon.r + 3.5) {
        return false;
      }
      return true;
    };

    const isPropSpotFree = (x, z, minDist = 4.2) => {
      if (!isClearOfRoadsAndWater(x, z, 2.2)) return false;
      if (this.pointInBuilding(x, z, 1.8)) return false;
      for (const pr of this.world.props || []) {
        if (Math.hypot(pr.x - x, pr.z - z) < minDist) return false;
      }
      return true;
    };

    // Place rich sidewalk grass strips, planters with flowers, leafy trees, benches & lamps around buildings!
    let planterCount = 0;
    let treeCount = 0;
    const seedPick = (n) => Math.abs(Math.sin(n * 12.9898) * 43758.5453) % 1;

    for (let bi = 0; bi < this.destructibles.length; bi++) {
      const dest = this.destructibles[bi];
      const hw = (dest.isCircle ? dest.radius : dest.w / 2);
      const hd = (dest.isCircle ? dest.radius : dest.d / 2);

      // 4 apron anchor spots hugging the building perimeter
      const aprons = [
        { x: dest.cx, z: dest.cz + hd + 3.6, w: Math.min(12, dest.w * 0.55), d: 3.1, rot: 0, side: 'S' },
        { x: dest.cx, z: dest.cz - hd - 3.6, w: Math.min(12, dest.w * 0.55), d: 3.1, rot: Math.PI, side: 'N' },
        { x: dest.cx + hw + 3.6, z: dest.cz, w: 3.1, d: Math.min(12, dest.d * 0.55), rot: Math.PI / 2, side: 'E' },
        { x: dest.cx - hw - 3.6, z: dest.cz, w: 3.1, d: Math.min(12, dest.d * 0.55), rot: -Math.PI / 2, side: 'W' },
      ];

      for (let ai = 0; ai < aprons.length; ai++) {
        const ap = aprons[ai];
        const rnd = seedPick(bi * 7 + ai * 3 + 1);
        if (!isClearOfRoadsAndWater(ap.x, ap.z, 2.0)) continue;
        if (this.pointInBuilding(ap.x, ap.z, 0.2)) continue;

        // Low lush grass lawn bed with stone curb rim (sits cleanly at y = 0.08..0.16, never z-fights!)
        if (planterCount < 65 && rnd < 0.72) {
          planterCount++;
          const curb = new THREE.Mesh(new THREE.BoxGeometry(ap.w + 0.55, 0.14, ap.d + 0.55), curbMat);
          curb.position.set(ap.x, 0.07, ap.z);
          curb.receiveShadow = true;
          this.sidewalkGroup.add(curb);

          const lawn = new THREE.Mesh(new THREE.BoxGeometry(ap.w, 0.18, ap.d), grassMat);
          lawn.position.set(ap.x, 0.09, ap.z);
          lawn.receiveShadow = true;
          this.sidewalkGroup.add(lawn);

          // Tiny hedges & colorful flower tufts inside planter bed
          const tufts = Math.max(2, Math.round(Math.max(ap.w, ap.d) / 3.8));
          for (let t = 0; t < tufts; t++) {
            const frac = tufts === 1 ? 0 : t / (tufts - 1) - 0.5;
            const tx = ap.x + (ap.w > ap.d ? frac * (ap.w - 1.4) : 0);
            const tz = ap.z + (ap.d >= ap.w ? frac * (ap.d - 1.4) : 0);
            const bush = new THREE.Mesh(
              new THREE.BoxGeometry(1.05, 0.72, 1.05),
              bushMats[(t + bi) % bushMats.length]
            );
            bush.position.set(tx, 0.52, tz);
            bush.castShadow = true;
            this.sidewalkGroup.add(bush);
            if ((t + ai) % 2 === 0) {
              const fl = new THREE.Mesh(
                new THREE.BoxGeometry(0.45, 0.25, 0.45),
                flowerMats[(t + bi + ai) % flowerMats.length]
              );
              fl.position.set(tx + (Math.random() - 0.5) * 0.4, 0.94, tz + (Math.random() - 0.5) * 0.4);
              this.sidewalkGroup.add(fl);
            }
          }
        }
      }

      // Corner smashable street-life props (trees, wooden benches, lamps, trash bins)
      const corners = [
        [dest.cx - hw - 3.6, dest.cz - hd - 3.6],
        [dest.cx + hw + 3.6, dest.cz - hd - 3.6],
        [dest.cx - hw - 3.6, dest.cz + hd + 3.6],
        [dest.cx + hw + 3.6, dest.cz + hd + 3.6],
      ];
      for (let ci = 0; ci < corners.length; ci++) {
        const [cx, cz] = corners[ci];
        if (!isPropSpotFree(cx, cz, 4.6)) continue;
        const pick = (bi + ci) % 4;
        if (pick === 0 && treeCount < 48) {
          treeCount++;
          this.world.spawnProp('tree', cx, cz, seedPick(bi + ci) * Math.PI * 2, 1.0);
        } else if (pick === 1) {
          this.world.spawnProp('bench', cx, cz, ci < 2 ? 0 : Math.PI, 0.85);
        } else if (pick === 2) {
          this.world.spawnProp('lamp', cx, cz, 0, 0.45);
        } else if (treeCount < 48) {
          this.world.spawnProp('bin', cx, cz, 0, 0.4);
        }
      }
    }
  }

  buildCityHorizonBackdrop() {
    if (!this.horizonGroup) return;
    while (this.horizonGroup.children.length > 0) {
      this.horizonGroup.remove(this.horizonGroup.children.pop());
    }

    // Derive exact playable border box directly from actual perimeter colliders!
    let bMinX = null, bMaxX = null, bMinZ = null, bMaxZ = null;
    for (const c of this.world.colliders) {
      if (c.kind !== 'perimeter') continue;
      const w = c.maxX - c.minX;
      const d = c.maxZ - c.minZ;
      if (w > d) {
        const z = (c.minZ + c.maxZ) / 2;
        if (bMinZ === null || z < bMinZ) bMinZ = z;
        if (bMaxZ === null || z > bMaxZ) bMaxZ = z;
      } else {
        const x = (c.minX + c.maxX) / 2;
        if (bMinX === null || x < bMinX) bMinX = x;
        if (bMaxX === null || x > bMaxX) bMaxX = x;
      }
    }
    const mb = this.city.mapBounds || { minX: -200, maxX: 200, minZ: -170, maxZ: 200 };
    if (bMinX === null) bMinX = mb.minX + 6;
    if (bMaxX === null) bMaxX = mb.maxX - 6;
    if (bMinZ === null) bMinZ = mb.minZ + 6;
    if (bMaxZ === null) bMaxZ = mb.maxZ - 6;

    const ext = 340;
    const suburbGreenMat = stdMat(0x5c8048, { roughness: 0.96 });
    const apronMat = getPlazaTileMaterial(0xc8c1b4, 16, 4);
    const roadExtMat = getAsphaltMaterial();
    const markMat = stdMat(COLORS.laneMark, { roughness: 0.72 });
    const curbWallMat = stdMat(0xc9c2b5, { roughness: 0.9 });
    const hedgeMat = stdMat(0x3a6e32, { roughness: 0.94 });
    const hedgeTopMat = stdMat(0x4b873e, { roughness: 0.94 });
    const treeTopMats = [stdMat(0x3f7834, { roughness: 0.9 }), stdMat(0x529340, { roughness: 0.9 })];
    const trunkMat = stdMat(0x6b4b32, { roughness: 0.95 });

    // REAL textured Polish facades for inner border ring (looks awesome from player chase cam!)
    const nearKamMats = [
      getKamienicaMaterial(0xe0d2b8, { repeatX: 1, repeatY: 1 }),
      getKamienicaMaterial(0xd6a088, { repeatX: 1, repeatY: 1 }),
      getKamienicaMaterial(0xcbd2c6, { repeatX: 1, repeatY: 1 }),
      getKamienicaMaterial(0xd9b892, { repeatX: 1, repeatY: 1 }),
    ];
    const nearTowerMats = [
      getGlassTowerMaterial(0x5584a3, 1, 2),
      getGlassTowerMaterial(0x4a707c, 1, 2),
    ];
    const farBldgMats = [
      stdMat(0xbcc2c9, { roughness: 0.85 }),
      stdMat(0xc8bfb2, { roughness: 0.88 }),
      stdMat(0x9cb1c2, { roughness: 0.8 }),
      stdMat(0xc9a896, { roughness: 0.88 }),
    ];
    const pitchedRoofMat = stdMat(0x7c4333, { roughness: 0.9 });
    const flatRoofMat = stdMat(0x5f6770, { roughness: 0.9 });

    // 4 wide lush outer suburban terrain skirts (muted green parklands, never bare grey slabs!)
    const skirts = [
      { x: (bMinX + bMaxX) / 2, z: bMinZ - ext / 2 - 1, w: (bMaxX - bMinX) + ext * 2, d: ext },
      { x: (bMinX + bMaxX) / 2, z: bMaxZ + ext / 2 + 1, w: (bMaxX - bMinX) + ext * 2, d: ext },
      { x: bMinX - ext / 2 - 1, z: (bMinZ + bMaxZ) / 2, w: ext, d: bMaxZ - bMinZ + 4 },
      { x: bMaxX + ext / 2 + 1, z: (bMinZ + bMaxZ) / 2, w: ext, d: bMaxZ - bMinZ + 4 },
    ];
    for (const s of skirts) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.d), suburbGreenMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(s.x, -0.05, s.z);
      this.horizonGroup.add(m);
    }

    const inRiverSpanZ = (z) => {
      if (this.cityId === 'bydgoszcz') return z > BYDGOSZCZ_RIVER.minZ - 3 && z < BYDGOSZCZ_RIVER.maxZ + 3;
      if (this.city.isGenericPl && this.city.river) return z > this.city.river.minZ - 3 && z < this.city.river.maxZ + 3;
      return false;
    };
    const inRiverSpanX = (x) => {
      if (this.cityId === 'warszawa') return x > WORLD.RIVER_START_X - 3 && x < WORLD.RIVER_END_X + 3;
      return false;
    };

    // Extend EVERY main avenue smoothly at exact road height with matching dashed lane lines & paver shoulders!
    const roadOutLen = 210;
    const addOutRoadNS = (r, dir) => {
      const cz = (dir < 0 ? bMinZ : bMaxZ) + dir * (roadOutLen / 2);
      const shoulder = new THREE.Mesh(new THREE.BoxGeometry(r.width + 8, 0.04, roadOutLen), apronMat);
      shoulder.position.set(r.x, -0.01, cz);
      this.horizonGroup.add(shoulder);
      const road = new THREE.Mesh(new THREE.BoxGeometry(r.width, 0.08, roadOutLen), roadExtMat);
      road.position.set(r.x, 0.04, cz);
      this.horizonGroup.add(road);
      for (let off = 10; off < roadOutLen - 10; off += 13) {
        const dash = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.04, 4.6), markMat);
        dash.position.set(r.x, 0.095, (dir < 0 ? bMinZ : bMaxZ) + dir * off);
        this.horizonGroup.add(dash);
      }
    };
    const addOutRoadEW = (r, dir) => {
      if (this.cityId === 'warszawa' && dir > 0 && Math.abs(r.z - BRIDGE.z) > BRIDGE.width) return;
      const cx = (dir < 0 ? bMinX : bMaxX) + dir * (roadOutLen / 2);
      const shoulder = new THREE.Mesh(new THREE.BoxGeometry(roadOutLen, 0.04, r.width + 8), apronMat);
      shoulder.position.set(cx, -0.01, r.z);
      this.horizonGroup.add(shoulder);
      const road = new THREE.Mesh(new THREE.BoxGeometry(roadOutLen, 0.08, r.width), roadExtMat);
      road.position.set(cx, 0.08, r.z);
      this.horizonGroup.add(road);
      for (let off = 10; off < roadOutLen - 10; off += 13) {
        const dash = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.04, 0.35), markMat);
        dash.position.set((dir < 0 ? bMinX : bMaxX) + dir * off, 0.135, r.z);
        this.horizonGroup.add(dash);
      }
    };
    for (const r of this.city.roadsNS) {
      addOutRoadNS(r, -1);
      addOutRoadNS(r, 1);
    }
    for (const r of this.city.roadsEW) {
      addOutRoadEW(r, -1);
      addOutRoadEW(r, 1);
    }

    // Helper: split any border line into CONTINUOUS solid wall/hedge segments skipping ONLY roads & rivers!
    const buildContinuousSegments = (start, end, blockers) => {
      const sorted = blockers.filter(([a, b]) => b > start && a < end).sort((x, y) => x[0] - y[0]);
      const segs = [];
      let cur = start;
      for (const [a, b] of sorted) {
        if (a > cur + 2) segs.push([cur, Math.min(a, end)]);
        cur = Math.max(cur, b);
      }
      if (end > cur + 2) segs.push([cur, end]);
      return segs;
    };

    const nsGaps = this.city.roadsNS.map((r) => [r.x - r.width / 2 - 1.2, r.x + r.width / 2 + 1.2]);
    if (this.cityId === 'warszawa') nsGaps.push([WORLD.RIVER_START_X - 2, WORLD.RIVER_END_X + 2]);
    const ewGaps = this.city.roadsEW.map((r) => [r.z - r.width / 2 - 1.2, r.z + r.width / 2 + 1.2]);
    if (this.cityId === 'bydgoszcz') ewGaps.push([BYDGOSZCZ_RIVER.minZ - 2, BYDGOSZCZ_RIVER.maxZ + 2]);
    else if (this.city.isGenericPl && this.city.river) ewGaps.push([this.city.river.minZ - 2, this.city.river.maxZ + 2]);

    const addContinuousWallH = (segs, z) => {
      for (const [x1, x2] of segs) {
        const len = x2 - x1;
        const cx = (x1 + x2) / 2;
        const base = new THREE.Mesh(new THREE.BoxGeometry(len, 0.9, 1.8), curbWallMat);
        base.position.set(cx, 0.45, z);
        this.horizonGroup.add(base);
        const hedge = new THREE.Mesh(new THREE.BoxGeometry(len, 1.55, 2.2), hedgeMat);
        hedge.position.set(cx, 1.55, z);
        this.horizonGroup.add(hedge);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(len, 0.35, 1.7), hedgeTopMat);
        cap.position.set(cx, 2.45, z);
        this.horizonGroup.add(cap);
      }
    };
    const addContinuousWallV = (segs, x) => {
      for (const [z1, z2] of segs) {
        const len = z2 - z1;
        const cz = (z1 + z2) / 2;
        const base = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.9, len), curbWallMat);
        base.position.set(x, 0.45, cz);
        this.horizonGroup.add(base);
        const hedge = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.55, len), hedgeMat);
        hedge.position.set(x, 1.55, cz);
        this.horizonGroup.add(hedge);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.35, len), hedgeTopMat);
        cap.position.set(x, 2.45, cz);
        this.horizonGroup.add(cap);
      }
    };

    const hSegs = buildContinuousSegments(bMinX, bMaxX, nsGaps);
    const vSegs = buildContinuousSegments(bMinZ, bMaxZ, ewGaps);
    addContinuousWallH(hSegs, bMinZ - 1.2);
    addContinuousWallH(hSegs, bMaxZ + 1.2);
    addContinuousWallV(vSegs, bMinX - 1.2);
    // In Warszawa east side is the river bank — only hedge outside Most Poniatowskiego if open land!
    if (this.cityId !== 'warszawa') addContinuousWallV(vSegs, bMaxX + 1.2);

    const seed = (n) => Math.abs(Math.sin((n + this.cityId.length * 17) * 91.345) * 43758.5453) % 1;
    const addTree = (x, z, sc) => {
      const tr = new THREE.Mesh(new THREE.BoxGeometry(0.9 * sc, 3.0 * sc, 0.9 * sc), trunkMat);
      tr.position.set(x, 1.5 * sc, z);
      this.horizonGroup.add(tr);
      const cr = new THREE.Mesh(new THREE.BoxGeometry(4.2 * sc, 4.6 * sc, 4.2 * sc), treeTopMats[Math.floor(seed(x + z) * 2)]);
      cr.position.set(x, 4.7 * sc, z);
      this.horizonGroup.add(cr);
    };
    const addNearBuilding = (x, z, idx) => {
      const isTower = seed(idx * 5 + 3) > 0.72;
      const w = isTower ? 18 + seed(idx * 3) * 12 : 20 + seed(idx * 3) * 14;
      const d = isTower ? 18 + seed(idx * 3 + 1) * 10 : 16 + seed(idx * 3 + 1) * 10;
      const h = isTower ? 22 + seed(idx * 7) * 24 : 11 + seed(idx * 7) * 9;
      const mat = isTower
        ? nearTowerMats[idx % nearTowerMats.length]
        : nearKamMats[idx % nearKamMats.length];
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      b.position.set(x, h / 2 - 0.1, z);
      this.horizonGroup.add(b);
      const roof = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.8, isTower ? 1.5 : 2.2, d + 0.8),
        isTower ? flatRoofMat : pitchedRoofMat
      );
      roof.position.set(x, h + (isTower ? 0.7 : 1.0), z);
      this.horizonGroup.add(roof);
    };
    const addFarSilhouette = (x, z, idx) => {
      const w = 18 + seed(idx * 3 + 1) * 22;
      const d = 18 + seed(idx * 3 + 2) * 18;
      const tall = seed(idx * 5 + 3) > 0.65;
      const h = tall ? 28 + seed(idx * 7) * 28 : 12 + seed(idx * 7) * 14;
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), farBldgMats[idx % farBldgMats.length]);
      m.position.set(x, h / 2 - 0.1, z);
      this.horizonGroup.add(m);
    };

    const nearNS = (x) => this.city.roadsNS.some((r) => Math.abs(x - r.x) < r.width * 0.72 + 12);
    const nearEW = (z) => this.city.roadsEW.some((r) => Math.abs(z - r.z) < r.width * 0.72 + 12);

    let idx = 1;
    // Trees & textured near buildings + distant skyline along North & South borders
    for (let x = bMinX + 8; x <= bMaxX - 8; x += 28) {
      if (inRiverSpanX(x) || nearNS(x)) continue;
      addTree(x - 7, bMinZ - 8, 1.05 + seed(idx) * 0.45);
      addTree(x + 8, bMinZ - 10, 0.95 + seed(idx + 5) * 0.4);
      addTree(x - 7, bMaxZ + 8, 1.05 + seed(idx + 2) * 0.45);
      addTree(x + 8, bMaxZ + 10, 0.95 + seed(idx + 7) * 0.4);
      addNearBuilding(x, bMinZ - 32, idx++);
      addNearBuilding(x, bMaxZ + 32, idx++);
      addFarSilhouette(x + 8, bMinZ - 88 - seed(idx) * 32, idx++);
      addFarSilhouette(x - 8, bMaxZ + 88 + seed(idx + 1) * 32, idx++);
    }
    // Along West & East borders
    for (let z = bMinZ + 8; z <= bMaxZ - 8; z += 28) {
      if (inRiverSpanZ(z) || nearEW(z)) continue;
      addTree(bMinX - 8, z - 7, 1.05 + seed(idx) * 0.45);
      addTree(bMinX - 10, z + 8, 0.95 + seed(idx + 4) * 0.4);
      addNearBuilding(bMinX - 32, z, idx++);
      addFarSilhouette(bMinX - 88 - seed(idx) * 32, z + 8, idx++);
      if (this.cityId !== 'warszawa') {
        addTree(bMaxX + 8, z - 7, 1.05 + seed(idx + 2) * 0.45);
        addTree(bMaxX + 10, z + 8, 0.95 + seed(idx + 6) * 0.4);
        addNearBuilding(bMaxX + 32, z, idx++);
        addFarSilhouette(bMaxX + 88 + seed(idx + 2) * 32, z - 8, idx++);
      }
    }
  }

  buildCityObjectives3D() {
    if (this.objectivesGroup) this.scene.remove(this.objectivesGroup);
    this.objectivesGroup = new THREE.Group();
    this.scene.add(this.objectivesGroup);

    // 1. SALON AUT drive-in glowing pad + rooftop diamond beacon
    const sl = this.city.salon;
    if (sl) {
      const pad = new THREE.Mesh(
        new THREE.RingGeometry(sl.r - 1.6, sl.r + 0.6, 28),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.88, depthWrite: false })
      );
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(sl.x, 0.245, sl.z);
      this.objectivesGroup.add(pad);

      const inner = new THREE.Mesh(
        new THREE.CircleGeometry(sl.r - 1.6, 28),
        new THREE.MeshBasicMaterial({ color: 0x0c4a6e, transparent: true, opacity: 0.35, depthWrite: false })
      );
      inner.rotation.x = -Math.PI / 2;
      inner.position.set(sl.x, 0.24, sl.z);
      this.objectivesGroup.add(inner);

      const beacon = new THREE.Mesh(
        new THREE.OctahedronGeometry(2.2, 0),
        stdMat(0x38bdf8, { emissive: 0x0ea5e9, emissiveIntensity: 1.4 })
      );
      beacon.position.set(sl.x, 7.5, sl.z);
      this.objectivesGroup.add(beacon);
      this.salonBeacon = beacon;
    }

    // 2. EXIT GATE arch to next Polish city
    const ex = this.city.exitGate;
    if (ex) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(ex.r - 2.2, ex.r + 0.8, 28),
        new THREE.MeshBasicMaterial({ color: 0x2ecc71, side: THREE.DoubleSide, transparent: true, opacity: 0.8, depthWrite: false })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(ex.x, 0.248, ex.z);
      this.objectivesGroup.add(ring);

      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(1.4, 2.2, 48, 10, 1, true),
        new THREE.MeshBasicMaterial({ color: 0x2ecc71, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false })
      );
      pillar.position.set(ex.x, 24, ex.z);
      this.objectivesGroup.add(pillar);
      this.exitBeacon = { ring, pillar };
    }

    // 3. Main Landmark vertical targeting beam (lights up when final goal!)
    const mainDest = this.destructibles.find((d) => d.isMainLandmark);
    if (mainDest) {
      const lBeam = new THREE.Mesh(
        new THREE.CylinderGeometry(3.2, 4.8, 76, 12, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false })
      );
      lBeam.position.set(mainDest.cx, 38, mainDest.cz);
      lBeam.visible = false;
      this.objectivesGroup.add(lBeam);
      this.landmarkBeacon = lBeam;
    }

    // 4. Subtle, sleek floating GPS chevron around the player vehicle
    const arrowGeo = new THREE.ConeGeometry(0.58, 1.38, 3);
    arrowGeo.rotateX(Math.PI / 2);
    arrowGeo.scale(1.0, 0.32, 1.0);
    const arrowMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    this.gpsArrow = new THREE.Mesh(arrowGeo, arrowMat);
    this.gpsArrow.visible = false;
    this.objectivesGroup.add(this.gpsArrow);
  }

  getNextAffordableVehicle() {
    const budget = this.save.totalCoins + this.runCoins;
    for (const v of VEHICLES) {
      if (!this.save.unlocked.includes(v.id) && budget >= v.cost) return v;
    }
    return null;
  }

  checkAffordableVehicleToast() {
    const v = this.getNextAffordableVehicle();
    if (!v || this.toastedVehicles.has(v.id)) return;
    this.toastedVehicles.add(v.id);
    this.showUnlockToast(v);
  }

  showUnlockToast(v) {
    const el = document.getElementById('unlock-toast');
    if (!el) return;
    const img = document.getElementById('unlock-toast-img');
    const name = document.getElementById('unlock-toast-name');
    const sub = document.getElementById('unlock-toast-sub');
    if (img && v.image) img.src = v.image;
    if (name) name.textContent = `${v.name} (${v.cost} zł)`;
    if (sub) sub.textContent = `Podjedź do SALONU AUT →`;
    el.classList.add('show');
    this.unlockToastTimer = 6.5;
    this.sound.playPowerup('turbo');
    haptic('success');
  }

  updateCityObjectives(dt) {
    if (this.salonCooldown > 0) this.salonCooldown -= dt;
    if (this.unlockToastTimer > 0) {
      this.unlockToastTimer -= dt;
      if (this.unlockToastTimer <= 0) {
        document.getElementById('unlock-toast')?.classList.remove('show');
      }
    }

    this.checkAffordableVehicleToast();

    if (this.salonBeacon) {
      this.salonBeacon.rotation.y += dt * 2.2;
      this.salonBeacon.position.y = 7.2 + Math.sin(this.time * 3.5) * 0.9;
    }

    const st = this.getCityStats();
    if (this.exitBeacon) {
      this.exitBeacon.ring.visible = this.exitOpen;
      this.exitBeacon.pillar.visible = this.exitOpen;
      if (this.exitOpen) {
        this.exitBeacon.pillar.material.opacity = 0.2 + 0.16 * Math.sin(this.time * 5);
      }
    }
    if (this.landmarkBeacon) {
      const showMain = st.regularDone && !st.mainDestroyed;
      this.landmarkBeacon.visible = showMain;
      if (showMain) {
        this.landmarkBeacon.material.opacity = 0.22 + 0.15 * Math.sin(this.time * 6);
      }
    }

    const p = this.player;
    if (!p) return;

    // 1. Check driving into SALON AUT pad!
    const sl = this.city.salon;
    if (sl && this.salonCooldown <= 0 && !p.isPlane) {
      if (Math.hypot(p.x - sl.x, p.z - sl.z) < sl.r) {
        this.openSalon();
        return;
      }
    } else if (sl && p.isPlane && this.salonCooldown <= 0 && Math.hypot(p.x - sl.x, p.z - sl.z) < sl.r && this.getNextAffordableVehicle()) {
      this.openSalon();
      return;
    }

    // 2. Check driving/flying into EXIT GATE when unlocked!
    const ex = this.city.exitGate;
    if (ex && this.exitOpen) {
      if (Math.hypot(p.x - ex.x, p.z - ex.z) < ex.r + (p.isPlane ? 9 : 2)) {
        this.triggerCityVictory();
        return;
      }
    }

    // 3. Update 3D floating GPS arrow pointing to current priority objective
    if (this.gpsArrow) {
      let target = null;
      let col = 0x38bdf8;
      if (this.exitOpen && ex) {
        target = ex;
        col = 0x2ecc71;
      } else if (st.regularDone && !st.mainDestroyed) {
        const md = this.destructibles.find((d) => d.isMainLandmark && !d.collapsed);
        if (md) { target = { x: md.cx, z: md.cz }; col = 0xff3b30; }
      } else if (this.getNextAffordableVehicle() && sl) {
        target = sl;
        col = 0x38bdf8;
      }
      if (target) {
        const dist = Math.hypot(target.x - p.x, target.z - p.z);
        this.gpsArrow.visible = dist > 14;
        if (this.gpsArrow.visible) {
          const ang = Math.atan2(target.x - p.x, target.z - p.z);
          this.gpsArrow.position.set(
            p.x + Math.sin(ang) * 5.2,
            (p.isPlane ? p.y - 1.2 : 1.75) + Math.sin(this.time * 4) * 0.14,
            p.z + Math.cos(ang) * 5.2
          );
          this.gpsArrow.rotation.y = ang;
          this.gpsArrow.material.color.setHex(col);
          this.gpsArrow.material.opacity = this.exitOpen ? 0.68 : 0.48;
        }
      } else {
        this.gpsArrow.visible = false;
      }
    }
  }

  openSalon() {
    this.state = 'salon';
    this.save.totalCoins += this.runCoins;
    this.runCoins = 0;
    this.persistSave();
    this.updateOverlays();
    this.renderSalonUI();
    haptic('light');
  }

  closeSalon() {
    this.salonCooldown = 5.0;
    this.state = 'playing';
    this.updateOverlays();
    // Free pit-stop repair + protective shockwave pushing police away!
    if (this.player) {
      this.player.hp = this.player.maxHp;
      this.spawnCrashFX(this.player.x, 1.0, this.player.z, 1.35, 0x38bdf8, false);
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const dx = e.x - this.player.x;
        const dz = e.z - this.player.z;
        const d = Math.hypot(dx, dz);
        if (d < 22 && d > 0.1) {
          e.vx += (dx / d) * 32;
          e.vz += (dz / d) * 32;
        }
      }
    }
    this.showBanner('🔧 PEŁNA NAPRAWA + GOTOWY DO AKCJI!', '#38bdf8');
  }

  renderSalonUI() {
    const grid = document.getElementById('salon-grid');
    const wallet = document.getElementById('salon-coins');
    if (wallet) wallet.textContent = `${this.save.totalCoins} zł`;
    if (!grid) return;
    grid.innerHTML = '';

    for (const v of VEHICLES) {
      const owned = this.save.unlocked.includes(v.id);
      const active = this.selectedVehicleId === v.id;
      const canBuy = !owned && this.save.totalCoins >= v.cost;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `salon-item${active ? ' active' : owned ? ' owned' : canBuy ? ' affordable' : ' locked'}`;
      btn.innerHTML = `
        <img src="${v.image}" alt="${v.name}" />
        <strong>${v.name}</strong>
        <small>${v.subtitle}</small>
        <span class="salon-price">${active ? '✓ WYBRANY' : owned ? 'WYMIEŃ' : `${v.cost} zł`}</span>
      `;
      btn.addEventListener('click', () => {
        this.sound.unlock();
        if (owned || canBuy) {
          if (canBuy) {
            this.save.totalCoins -= v.cost;
            this.save.unlocked.push(v.id);
            this.toastedVehicles.add(v.id);
            if (v.id === 'tank') {
              gcUnlockAchievement(GC_ACHIEVEMENTS.tankOwned).catch(() => {});
            }
          }
          this.selectedVehicleId = v.id;
          this.save.selectedVehicleId = v.id;
          this.persistSave();
          const sl = this.city.salon;
          this.initPlayer(v.id);
          if (sl) {
            this.player.x = sl.x;
            this.player.z = sl.z;
            this.player.mesh.position.set(sl.x, this.player.y, sl.z);
          }
          this.sound.playPowerup('turbo');
          haptic('success');
          this.renderSalonUI();
          this.renderGarageUI();
        } else {
          this.sound.playImpact(0.35);
        }
      });
      grid.appendChild(btn);
    }

    // Upgrades inside Salon too
    const upBar = document.getElementById('salon-upgrade-bar');
    if (upBar) {
      upBar.innerHTML = '';
      const selSpec = this.getVehicleSpec(this.selectedVehicleId);
      const up = this.getUpgrades(selSpec.id);
      for (const meta of UPGRADE_META) {
        const lvl = up[meta.key] || 0;
        const maxed = lvl >= UPGRADE_COSTS.length;
        const cost = maxed ? 0 : UPGRADE_COSTS[lvl];
        const canBuy = !maxed && this.save.totalCoins >= cost;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `up-btn${maxed ? ' maxed' : ''}${canBuy ? ' affordable' : ''}`;
        b.innerHTML = `
          <span class="up-title">${meta.icon} ${meta.label} <small>Lv.${lvl}/${UPGRADE_COSTS.length}</small></span>
          <span class="up-pips">${UPGRADE_COSTS.map((_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</span>
          <strong class="up-cost">${maxed ? 'MAX' : `${cost} zł`}</strong>
        `;
        b.addEventListener('click', () => {
          if (maxed || this.save.totalCoins < cost) return;
          this.save.totalCoins -= cost;
          up[meta.key] = lvl + 1;
          this.persistSave();
          const sl = this.city.salon;
          this.initPlayer(selSpec.id);
          if (sl) {
            this.player.x = sl.x;
            this.player.z = sl.z;
            this.player.mesh.position.set(sl.x, this.player.y, sl.z);
          }
          this.sound.playPowerup('turbo');
          this.renderSalonUI();
        });
        upBar.appendChild(b);
      }
    }
  }

  triggerCityVictory() {
    if (this.state === 'victory') return;
    this.state = 'victory';
    const cs = this.getCitySave();
    cs.completed = true;
    const bonus = 250;
    this.save.totalCoins += this.runCoins + bonus;
    this.runCoins = 0;
    this.saveCurrentCityGarage();

    const nextId = this.city.nextCity;
    if (nextId && CITY_CONFIGS[nextId]) {
      if (!this.save.unlockedCities.includes(nextId)) {
        this.save.unlockedCities.push(nextId);
      }
      // Always start a newly conquered next city fresh: Maluch 126p + 0 zł!
      if (!this.save.cities[nextId]?.completed) {
        this.save.cities[nextId] = {
          collapsedKeys: [],
          mainDestroyed: false,
          completed: false,
          coins: 0,
          unlocked: ['maluch'],
          selectedVehicleId: 'maluch',
          upgrades: {},
        };
      }
    }
    this.recordLeaderboardEntry(Math.floor(this.score), this.cityId, this.runTime);
    this.persistSave();
    // Submit score & achievements to Apple Game Center and Supabase Cloud
    const vicScore = Math.floor(this.score);
    if (vicScore > this.save.bestScore) this.save.bestScore = vicScore;
    gcSubmitScore(this.save.bestScore).catch(() => {});
    if (!nextId) {
      gcUnlockAchievement(GC_ACHIEVEMENTS.allCitiesDone).catch(() => {});
    }
    if (cloud.isSignedIn()) {
      cloud.submitScore({
        nick: this.save.profile?.nick || 'Kierowca',
        avatar: this.save.profile?.avatar || '🏎️',
        cityId: this.cityId,
        score: vicScore,
        timeSec: this.runTime,
      }).catch(() => {});
      cloud.pushSave(this.save).catch(() => {});
    }

    const st = this.getCityStats();
    document.getElementById('vic-title').textContent = nextId
      ? `${this.city.label} ZBURZONA!`
      : '🏆 CAŁA POLSKA ZBURZONA!';
    document.getElementById('vic-destroyed').textContent = `${st.destroyed}/${st.total}`;
    document.getElementById('vic-bonus').textContent = nextId
      ? `Nowy start: Maluch • 0 zł`
      : `+${bonus} zł`;
    document.getElementById('vic-time').textContent = this.formatTime(this.runTime);
    document.getElementById('vic-score').textContent = Math.floor(this.score).toLocaleString('pl-PL');
    const nextBtn = document.getElementById('btn-next-city');
    if (nextBtn) {
      nextBtn.textContent = nextId && CITY_CONFIGS[nextId]
        ? `JEDŹ DO: ${CITY_CONFIGS[nextId].label} →`
        : 'WRÓĆ DO MENU';
    }

    this.sound.playPowerup('turbo');
    haptic('success');
    this.updateOverlays();
    this.renderGarageUI();
    this.applyCityBranding();
  }

  recordLeaderboardEntry(score, cityId, timeSec) {
    if (!score || score < 50) return;
    if (!Array.isArray(this.save.leaderboard)) this.save.leaderboard = [];
    this.save.leaderboard.push({
      nick: this.save.profile?.nick || 'Kierowca',
      avatar: this.save.profile?.avatar || '🏎️',
      score: Math.floor(score),
      cityId,
      cityLabel: CITY_CONFIGS[cityId]?.label || cityId.toUpperCase(),
      timeSec: Math.round(timeSec || 0),
    });
    this.save.leaderboard.sort((a, b) => b.score - a.score);
    this.save.leaderboard = this.save.leaderboard.slice(0, 8);
  }

  openProfileModal() {
    this.sound.unlock();
    document.getElementById('profile-overlay')?.classList.remove('hidden');
    this.renderCloudStatus();
    this.renderProfileModal();
    this.refreshGlobalLeaderboard();
  }

  closeProfileModal() {
    document.getElementById('profile-overlay')?.classList.add('hidden');
  }

  async refreshGlobalLeaderboard() {
    this.cloudLbStatus = 'loading';
    this.renderLeaderboardRows();
    const res = await cloud.fetchLeaderboard(this.lbFilterCity || 'all', 15);
    if (res.ok) {
      this.cloudLbRows = res.rows;
      this.cloudLbStatus = 'online';
    } else {
      this.cloudLbRows = null;
      this.cloudLbStatus = 'offline';
    }
    this.renderLeaderboardRows();
  }

  renderLeaderboardRows() {
    const lbl = document.getElementById('lb-section-lbl');
    const lbList = document.getElementById('lb-list');
    if (!lbList) return;
    lbList.innerHTML = '';

    const tabsWrap = document.getElementById('lb-tabs');
    if (tabsWrap) {
      tabsWrap.innerHTML = '';
      const tabDefs = [{ id: 'all', label: 'Wszystkie' }, ...CITY_ORDER.map((cid) => ({ id: cid, label: CITY_CONFIGS[cid].label }))];
      for (const td of tabDefs) {
        const tb = document.createElement('button');
        tb.type = 'button';
        tb.className = `lb-tab${this.lbFilterCity === td.id ? ' active' : ''}`;
        tb.textContent = td.label;
        tb.addEventListener('click', () => {
          this.lbFilterCity = td.id;
          this.refreshGlobalLeaderboard();
        });
        tabsWrap.appendChild(tb);
      }
    }

    const myUid = cloud.getUser()?.id || null;
    const onlineRows = Array.isArray(this.cloudLbRows) ? this.cloudLbRows : [];
    if (this.cloudLbStatus === 'loading') {
      if (lbl) lbl.textContent = 'Ranking globalny — ładowanie...';
      lbList.innerHTML = '<div class="lb-row"><span class="lb-rank">…</span><span>Pobieranie wyników z Supabase...</span><span></span><span></span></div>';
      return;
    }

    if (this.cloudLbStatus === 'online' && onlineRows.length > 0) {
      if (lbl) lbl.textContent = 'Ranking globalny online (Top 15)';
      onlineRows.forEach((r, idx) => {
        const isMe = !!(myUid && r.user_id === myUid);
        const cityLbl = CITY_CONFIGS[r.city_id]?.label || String(r.city_id || '').toUpperCase();
        const platIcon = r.platform === 'ios' ? '📱' : r.platform === 'pwa' ? '📲' : '🌐';
        const row = document.createElement('div');
        row.className = `lb-row${isMe ? ' me' : ''}`;
        row.innerHTML = `
          <span class="lb-rank">${idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : idx + 1}</span>
          <span>${escapeHtml(r.avatar || '🏎️')} ${escapeHtml(r.nick || 'Kierowca')}<span class="lb-plat">${platIcon}</span></span>
          <span class="lb-city">${escapeHtml(cityLbl)} • ${this.formatTime(r.time_sec || 0)}</span>
          <span class="lb-score">${Number(r.score || 0).toLocaleString('pl-PL')} pkt</span>
        `;
        lbList.appendChild(row);
      });
      return;
    }

    // Fallback: local runs when offline or before anyone posts online
    if (lbl) {
      lbl.textContent = this.cloudLbStatus === 'online'
        ? 'Ranking globalny (brak wyników online — lokalne Top 8)'
        : 'Najlepsze przejazdy (offline — lokalne Top 8)';
    }
    const localAll = Array.isArray(this.save.leaderboard) ? this.save.leaderboard : [];
    const rows = this.lbFilterCity && this.lbFilterCity !== 'all'
      ? localAll.filter((r) => r.cityId === this.lbFilterCity)
      : localAll;
    if (rows.length === 0) {
      lbList.innerHTML = '<div class="lb-row"><span class="lb-rank">—</span><span>Rozegraj rundę, aby dodać pierwszy wynik!</span><span></span><span></span></div>';
    } else {
      rows.forEach((r, idx) => {
        const row = document.createElement('div');
        row.className = 'lb-row me';
        row.innerHTML = `
          <span class="lb-rank">${idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : idx + 1}</span>
          <span>${escapeHtml(r.avatar || '🏎️')} ${escapeHtml(r.nick || 'Kierowca')}</span>
          <span class="lb-city">${escapeHtml(r.cityLabel || '')} • ${this.formatTime(r.timeSec || 0)}</span>
          <span class="lb-score">${Number(r.score || 0).toLocaleString('pl-PL')} pkt</span>
        `;
        lbList.appendChild(row);
      });
    }
  }

  renderProfileModal() {
    this.renderCloudStatus();
    const inp = document.getElementById('profile-nick-input');
    if (inp) inp.value = this.save.profile?.nick || 'Kierowca';

    const avPicker = document.getElementById('avatar-picker');
    if (avPicker) {
      avPicker.innerHTML = '';
      const avatars = ['🏎️', '🚕', '🚓', '🚚', '✈️', '👑'];
      for (const av of avatars) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `av-btn${this.save.profile?.avatar === av ? ' active' : ''}`;
        b.textContent = av;
        b.addEventListener('click', () => {
          this.save.profile = { ...(this.save.profile || { nick: 'Kierowca' }), avatar: av };
          this.persistSave();
          if (cloud.isSignedIn()) {
            cloud.syncProfile(this.save.profile.nick, av).catch(() => {});
          }
          this.applyCityBranding();
          this.renderProfileModal();
          this.sound.playCoin();
        });
        avPicker.appendChild(b);
      }
    }

    const cmGrid = document.getElementById('campaign-mini-grid');
    if (cmGrid) {
      cmGrid.innerHTML = '';
      for (const cid of CITY_ORDER) {
        const c = CITY_CONFIGS[cid];
        const cs = this.save.cities[cid];
        const done = !!cs?.completed;
        const cnt = cs?.collapsedKeys?.length || 0;
        const cell = document.createElement('div');
        cell.className = `cm-cell${done ? ' done' : ''}`;
        cell.innerHTML = `<strong>${done ? '✓ ' : ''}${escapeHtml(c.label)}</strong><small>${done ? 'Ukończone!' : cnt > 0 ? `Zburzone: ${cnt}` : this.save.unlockedCities.includes(cid) ? 'W trakcie' : '🔒'}</small>`;
        cmGrid.appendChild(cell);
      }
    }

    this.renderLeaderboardRows();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__smashyGame = new SmashyWarszawaGame();
});
