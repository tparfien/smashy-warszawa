// Zero-bundler native bridge for Capacitor iOS (graceful no-op on Web / GitHub Pages)

function getCap() {
  return typeof window !== 'undefined' ? window.Capacitor : null;
}

function getPlugin(name) {
  const cap = getCap();
  if (!cap || !cap.Plugins) return null;
  return cap.Plugins[name] || null;
}

export function isNative() {
  const cap = getCap();
  return !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
}

export function isNativeIOS() {
  const cap = getCap();
  return !!(isNative() && cap.getPlatform && cap.getPlatform() === 'ios');
}

export function getSafePixelRatio() {
  const raw = window.devicePixelRatio || 1;
  return Math.min(raw, isNativeIOS() ? 1.85 : 2);
}

// Haptic feedback via iOS Taptic Engine (Capacitor Haptics plugin)
let lastHapticAt = 0;
export function haptic(kind = 'light') {
  const Haptics = getPlugin('Haptics');
  if (!Haptics) return;

  const now = performance.now();
  // Rate-limit rapid bursts so driving over props feels crisp, not buzzy
  const minGap = kind === 'light' ? 75 : kind === 'medium' ? 110 : 140;
  if (now - lastHapticAt < minGap) return;
  lastHapticAt = now;

  try {
    if (kind === 'success') {
      Haptics.notification({ type: 'SUCCESS' }).catch(() => {});
    } else if (kind === 'warning') {
      Haptics.notification({ type: 'WARNING' }).catch(() => {});
    } else if (kind === 'heavy') {
      Haptics.impact({ style: 'HEAVY' }).catch(() => {});
    } else if (kind === 'medium') {
      Haptics.impact({ style: 'MEDIUM' }).catch(() => {});
    } else {
      Haptics.impact({ style: 'LIGHT' }).catch(() => {});
    }
  } catch {
    // ignore unsupported device errors
  }
}

// Persistent storage mirrored to native iOS UserDefaults (Preferences)
export async function loadNativeSave(key) {
  const Preferences = getPlugin('Preferences');
  if (!Preferences) return null;
  try {
    const res = await Preferences.get({ key });
    return res && typeof res.value === 'string' ? res.value : null;
  } catch {
    return null;
  }
}

export function saveNativeValue(key, valueStr) {
  const Preferences = getPlugin('Preferences');
  if (!Preferences) return;
  try {
    Preferences.set({ key, value: valueStr }).catch(() => {});
  } catch {
    // ignore
  }
}

// Initialize native iOS status bar & lifecycle listeners (auto-pause on Home / phone call)
export function initNativeShell({ onBackground, onResume } = {}) {
  const StatusBar = getPlugin('StatusBar');
  if (StatusBar && isNativeIOS()) {
    try {
      StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
      StatusBar.hide().catch(() => {});
    } catch {
      // ignore
    }
  }

  const App = getPlugin('App');
  if (App && isNative()) {
    try {
      App.addListener('appStateChange', (state) => {
        if (state && state.isActive === false) {
          onBackground?.();
        } else if (state && state.isActive === true) {
          onResume?.();
        }
      });
    } catch {
      // ignore
    }
  }

  // Fallback for Safari / Web / PWA tab switching
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) onBackground?.();
    else onResume?.();
  });
}

// =====================================================================
// Apple Game Center bridge (native iOS Capacitor plugin `GameCenter`)
// Graceful no-op on Web / PWA or before App Store Connect setup.
// =====================================================================
export const GC_LEADERBOARD_ID = 'pl.tparfien.smashywarszawa.best_score';
export const GC_ACHIEVEMENTS = {
  pkinDestroyed: 'pl.tparfien.smashywarszawa.pkin_destroyed',
  tankOwned: 'pl.tparfien.smashywarszawa.tank_owned',
  allCitiesDone: 'pl.tparfien.smashywarszawa.all_cities_done',
  wanted5: 'pl.tparfien.smashywarszawa.wanted_5',
};

let gcAuthenticated = false;

export function isGameCenterAvailable() {
  return !!(isNativeIOS() && getPlugin('GameCenter'));
}

export async function gcAuthenticate() {
  const GC = getPlugin('GameCenter');
  if (!GC || !isNativeIOS()) return { authenticated: false };
  try {
    const res = await GC.authenticate();
    gcAuthenticated = !!(res && res.authenticated);
    return { authenticated: gcAuthenticated, displayName: res?.displayName || null };
  } catch {
    gcAuthenticated = false;
    return { authenticated: false };
  }
}

export async function gcSubmitScore(score, leaderboardId = GC_LEADERBOARD_ID) {
  const GC = getPlugin('GameCenter');
  if (!GC || !isNativeIOS() || !gcAuthenticated) return false;
  const val = Math.max(0, Math.floor(Number(score) || 0));
  if (val <= 0) return false;
  try {
    await GC.submitScore({ leaderboardId, score: val });
    return true;
  } catch {
    return false;
  }
}

export async function gcShowLeaderboard(leaderboardId = GC_LEADERBOARD_ID) {
  const GC = getPlugin('GameCenter');
  if (!GC || !isNativeIOS()) return false;
  try {
    if (!gcAuthenticated) {
      const auth = await gcAuthenticate();
      if (!auth.authenticated) return false;
    }
    await GC.showLeaderboard({ leaderboardId });
    return true;
  } catch {
    return false;
  }
}

export async function gcUnlockAchievement(achievementId, percent = 100) {
  const GC = getPlugin('GameCenter');
  if (!GC || !isNativeIOS() || !gcAuthenticated || !achievementId) return false;
  try {
    await GC.reportAchievement({ achievementId, percent: Math.min(100, Math.max(0, percent)) });
    return true;
  } catch {
    return false;
  }
}
