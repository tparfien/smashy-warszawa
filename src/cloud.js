// Zero-bundler Supabase REST + Auth client for Smashy Warszawa (Web + iOS Capacitor)
// Uses ONLY the public publishable key (`apikey` header) — never a secret/service_role key.
import { loadNativeSave, saveNativeValue, isNativeIOS } from './native.js?v=13';

export const SUPABASE_URL = 'https://kgezfvvjexkdeenlzwci.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_-ggg6DRlooWu0JNQQAf68w_2vXEaBi4';

const SESSION_KEY = 'smashy_warszawa_sb_session_v1';
const VALID_CITIES = new Set(['warszawa', 'krakow', 'wroclaw', 'bydgoszcz', 'torun', 'gdansk']);

function getPlatform() {
  if (isNativeIOS()) return 'ios';
  const standalone =
    (typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)')?.matches) ||
    (typeof navigator !== 'undefined' && navigator.standalone === true);
  return standalone ? 'pwa' : 'web';
}

function translateAuthError(rawMsg) {
  const msg = String(rawMsg || '').toLowerCase();
  if (msg.includes('invalid login credentials')) return 'Nieprawidłowy e-mail lub hasło.';
  if (msg.includes('already registered') || msg.includes('already exists')) return 'To konto już istnieje — użyj przycisku ZALOGUJ.';
  if (msg.includes('email not confirmed')) return 'Potwierdź adres e-mail (sprawdź skrzynkę pocztową).';
  if (msg.includes('password should be at least')) return 'Hasło musi mieć co najmniej 6 znaków.';
  if (msg.includes('invalid email') || msg.includes('unable to validate email')) return 'Podaj poprawny adres e-mail.';
  if (msg.includes('rate limit') || msg.includes('too many')) return 'Za dużo prób — odczekaj chwilę.';
  if (msg.includes('failed to fetch') || msg.includes('network')) return 'Brak połączenia z internetem.';
  return rawMsg || 'Błąd połączenia z serwerem.';
}

export function mergeCityStates(localCity, remoteCity) {
  const a = localCity || {};
  const b = remoteCity || {};
  const collapsedKeys = Array.from(
    new Set([
      ...(Array.isArray(a.collapsedKeys) ? a.collapsedKeys : []),
      ...(Array.isArray(b.collapsedKeys) ? b.collapsedKeys : []),
    ])
  );
  const unlocked = Array.from(
    new Set([
      'maluch',
      ...(Array.isArray(a.unlocked) ? a.unlocked : []),
      ...(Array.isArray(b.unlocked) ? b.unlocked : []),
    ])
  );
  const upgrades = { ...(b.upgrades || {}) };
  for (const [vid, uA] of Object.entries(a.upgrades || {})) {
    const uB = upgrades[vid] || {};
    upgrades[vid] = {
      engine: Math.max(Number(uA?.engine) || 0, Number(uB?.engine) || 0),
      armor: Math.max(Number(uA?.armor) || 0, Number(uB?.armor) || 0),
      turbo: Math.max(Number(uA?.turbo) || 0, Number(uB?.turbo) || 0),
    };
  }
  const completed = !!(a.completed || b.completed);
  const mainDestroyed = !!(a.mainDestroyed || b.mainDestroyed);
  const coins = Math.max(Number(a.coins) || 0, Number(b.coins) || 0);
  const selectedVehicleId = unlocked.includes(a.selectedVehicleId)
    ? a.selectedVehicleId
    : unlocked.includes(b.selectedVehicleId)
      ? b.selectedVehicleId
      : 'maluch';

  return {
    collapsedKeys,
    mainDestroyed,
    completed,
    coins,
    unlocked,
    selectedVehicleId,
    upgrades,
  };
}

export function mergeSaves(localSave, remoteSave) {
  const a = localSave || {};
  const b = remoteSave || {};
  const unlockedCities = Array.from(
    new Set([
      'warszawa',
      ...(Array.isArray(a.unlockedCities) ? a.unlockedCities : []),
      ...(Array.isArray(b.unlockedCities) ? b.unlockedCities : []),
    ])
  ).filter((cid) => VALID_CITIES.has(cid));

  const cities = {};
  for (const cid of VALID_CITIES) {
    cities[cid] = mergeCityStates(a.cities?.[cid], b.cities?.[cid]);
  }

  const unlocked = Array.from(
    new Set([
      'maluch',
      ...(Array.isArray(a.unlocked) ? a.unlocked : []),
      ...(Array.isArray(b.unlocked) ? b.unlocked : []),
    ])
  );

  // Merge local leaderboard entries (dedupe by score+cityId+timeSec)
  const lbRaw = [
    ...(Array.isArray(a.leaderboard) ? a.leaderboard : []),
    ...(Array.isArray(b.leaderboard) ? b.leaderboard : []),
  ];
  const seen = new Set();
  const leaderboard = [];
  for (const item of lbRaw) {
    if (!item || !Number.isFinite(Number(item.score))) continue;
    const key = `${item.cityId || ''}|${Math.floor(item.score)}|${Math.round(item.timeSec || 0)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    leaderboard.push(item);
  }
  leaderboard.sort((x, y) => Number(y.score) - Number(x.score));

  const profileA = a.profile || {};
  const profileB = b.profile || {};
  const profile = {
    nick: (profileA.nick && profileA.nick !== 'Kierowca' ? profileA.nick : profileB.nick || profileA.nick || 'Kierowca').slice(0, 16),
    avatar: profileA.avatar || profileB.avatar || '🏎️',
  };

  return {
    ...b,
    ...a,
    bestScore: Math.max(Number(a.bestScore) || 0, Number(b.bestScore) || 0),
    totalCoins: Math.max(Number(a.totalCoins) || 0, Number(b.totalCoins) || 0),
    unlocked,
    unlockedCities,
    cityId: VALID_CITIES.has(a.cityId) ? a.cityId : VALID_CITIES.has(b.cityId) ? b.cityId : 'warszawa',
    cities,
    profile,
    leaderboard: leaderboard.slice(0, 8),
  };
}

class CloudClient {
  constructor() {
    this.session = null;
    this.loadLocalSession();
  }

  loadLocalSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.access_token && parsed?.user?.id) {
          this.session = parsed;
        }
      }
    } catch {
      // ignore
    }
  }

  async hydrateNativeSession() {
    const raw = await loadNativeSave(SESSION_KEY);
    if (!raw) return this.session;
    try {
      const parsed = JSON.parse(raw);
      if (parsed?.access_token && parsed?.user?.id) {
        this.session = parsed;
        try {
          localStorage.setItem(SESSION_KEY, raw);
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
    return this.session;
  }

  persistSession(session) {
    this.session = session || null;
    const raw = session ? JSON.stringify(session) : '';
    try {
      if (session) localStorage.setItem(SESSION_KEY, raw);
      else localStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }
    saveNativeValue(SESSION_KEY, raw);
  }

  isSignedIn() {
    return !!(this.session?.access_token && this.session?.user?.id);
  }

  getUser() {
    return this.session?.user || null;
  }

  getHeaders(extra = {}, includeAuth = true) {
    const headers = {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      'Content-Type': 'application/json',
      ...extra,
    };
    // Modern sb_publishable_ keys go ONLY in `apikey`. Send `Authorization` only for real user JWTs.
    if (includeAuth && this.session?.access_token) {
      headers.Authorization = `Bearer ${this.session.access_token}`;
    }
    return headers;
  }

  async ensureValidToken() {
    if (!this.session) return false;
    const expiresAt = Number(this.session.expires_at) || 0;
    const nowSec = Math.floor(Date.now() / 1000);
    if (expiresAt > nowSec + 45) return true;
    if (!this.session.refresh_token) return false;

    try {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: this.getHeaders({}, false),
        body: JSON.stringify({ refresh_token: this.session.refresh_token }),
      });
      if (!res.ok) {
        if (res.status === 400 || res.status === 401) {
          this.persistSession(null);
        }
        return false;
      }
      const data = await res.json();
      if (data?.access_token && data?.user?.id) {
        this.persistSession(data);
        return true;
      }
    } catch {
      // offline — keep existing session
    }
    return false;
  }

  async signUp(email, password) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !password) {
      return { ok: false, error: 'Wpisz e-mail i hasło.' };
    }
    try {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
        method: 'POST',
        headers: this.getHeaders({}, false),
        body: JSON.stringify({ email: cleanEmail, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: translateAuthError(data.msg || data.error_description || data.message || data.error) };
      }
      if (data.access_token && data.user?.id) {
        this.persistSession(data);
        return { ok: true, user: data.user, needsConfirm: false };
      }
      // If email confirmation is required by project settings
      return {
        ok: true,
        user: data.user || null,
        needsConfirm: true,
        message: 'Konto utworzone! Sprawdź skrzynkę e-mail i potwierdź rejestrację.',
      };
    } catch (err) {
      return { ok: false, error: translateAuthError(err?.message) };
    }
  }

  async signIn(email, password) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !password) {
      return { ok: false, error: 'Wpisz e-mail i hasło.' };
    }
    try {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: this.getHeaders({}, false),
        body: JSON.stringify({ email: cleanEmail, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: translateAuthError(data.msg || data.error_description || data.message || data.error) };
      }
      if (data.access_token && data.user?.id) {
        this.persistSession(data);
        return { ok: true, user: data.user };
      }
      return { ok: false, error: 'Nie udało się zalogować.' };
    } catch (err) {
      return { ok: false, error: translateAuthError(err?.message) };
    }
  }

  async signOut() {
    if (this.session?.access_token) {
      try {
        await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
          method: 'POST',
          headers: this.getHeaders(),
        });
      } catch {
        // ignore offline logout
      }
    }
    this.persistSession(null);
    return { ok: true };
  }

  async syncProfile(nick, avatar) {
    if (!this.isSignedIn()) return { ok: false };
    const valid = await this.ensureValidToken();
    if (!valid) return { ok: false };

    const safeNick = String(nick || 'Kierowca').trim().slice(0, 16) || 'Kierowca';
    const safeAvatar = String(avatar || '🏎️').slice(0, 8);
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?on_conflict=user_id`, {
        method: 'POST',
        headers: this.getHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify({
          user_id: this.session.user.id,
          nick: safeNick,
          avatar: safeAvatar,
        }),
      });
      return { ok: res.ok };
    } catch {
      return { ok: false };
    }
  }

  async pushSave(saveObj) {
    if (!this.isSignedIn() || !saveObj) return { ok: false };
    const valid = await this.ensureValidToken();
    if (!valid) return { ok: false };

    const completedCount = Object.values(saveObj.cities || {}).filter((c) => c?.completed).length;
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/game_saves?on_conflict=user_id`, {
        method: 'POST',
        headers: this.getHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify({
          user_id: this.session.user.id,
          save_json: saveObj,
          best_score: Math.max(0, Math.min(5000000, Math.floor(Number(saveObj.bestScore) || 0))),
          cities_completed: Math.max(0, Math.min(6, completedCount)),
        }),
      });
      return { ok: res.ok };
    } catch {
      return { ok: false };
    }
  }

  async pullSave() {
    if (!this.isSignedIn()) return { ok: false, save: null };
    const valid = await this.ensureValidToken();
    if (!valid) return { ok: false, save: null };

    try {
      const uid = encodeURIComponent(this.session.user.id);
      const res = await fetch(`${SUPABASE_URL}/rest/v1/game_saves?user_id=eq.${uid}&select=save_json,best_score,cities_completed,updated_at`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      if (!res.ok) return { ok: false, save: null };
      const rows = await res.json();
      const row = Array.isArray(rows) ? rows[0] : null;
      return { ok: true, save: row?.save_json || null, updatedAt: row?.updated_at || null };
    } catch {
      return { ok: false, save: null };
    }
  }

  async submitScore({ nick, avatar, cityId, score, timeSec }) {
    if (!this.isSignedIn()) return { ok: false, skipped: true };
    const safeScore = Math.floor(Number(score) || 0);
    if (safeScore < 50 || !VALID_CITIES.has(cityId)) return { ok: false, skipped: true };
    const valid = await this.ensureValidToken();
    if (!valid) return { ok: false };

    const safeNick = String(nick || 'Kierowca').trim().slice(0, 16) || 'Kierowca';
    const safeAvatar = String(avatar || '🏎️').slice(0, 8);
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/leaderboard`, {
        method: 'POST',
        headers: this.getHeaders({ Prefer: 'return=minimal' }),
        body: JSON.stringify({
          user_id: this.session.user.id,
          nick: safeNick,
          avatar: safeAvatar,
          city_id: cityId,
          score: Math.min(5000000, safeScore),
          time_sec: Math.max(0, Math.min(86400, Math.round(Number(timeSec) || 0))),
          platform: getPlatform(),
        }),
      });
      return { ok: res.ok };
    } catch {
      return { ok: false };
    }
  }

  async fetchLeaderboard(cityId = 'all', limit = 15) {
    try {
      const parts = [
        'select=id,user_id,nick,avatar,city_id,score,time_sec,platform,created_at',
        'order=score.desc,created_at.asc',
        `limit=${Math.max(1, Math.min(50, limit))}`,
      ];
      if (cityId && cityId !== 'all' && VALID_CITIES.has(cityId)) {
        parts.push(`city_id=eq.${encodeURIComponent(cityId)}`);
      }
      const res = await fetch(`${SUPABASE_URL}/rest/v1/leaderboard?${parts.join('&')}`, {
        method: 'GET',
        // Public leaderboard read works for both anonymous and signed-in users
        headers: this.getHeaders({}, this.isSignedIn()),
      });
      if (!res.ok) return { ok: false, rows: [] };
      const rows = await res.json();
      return { ok: true, rows: Array.isArray(rows) ? rows : [] };
    } catch {
      return { ok: false, rows: [] };
    }
  }
}

export const cloud = new CloudClient();
