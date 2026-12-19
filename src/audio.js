// Procedural Web Audio Synthesizer for Smashy Warszawa

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.initialized = false;

    this.engineOsc = null;
    this.engineOsc2 = null;
    this.engineGain = null;

    this.sirenOsc = null;
    this.sirenGain = null;
    this.sirenPhase = 0;

    this.driftNoise = null;
    this.driftFilter = null;
    this.driftGain = null;

    this.heliOsc = null;
    this.heliGain = null;
    this.heliPhase = 0;

    this.noiseBuffer = null;
    this.masterGain = null;
  }

  unlock() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.42;
      this.masterGain.connect(this.ctx.destination);

      // Shared white noise buffer
      const sr = this.ctx.sampleRate;
      this.noiseBuffer = this.ctx.createBuffer(1, sr * 2, sr);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Engine synth (sawtooth + sub triangle through lowpass)
      const engineFilter = this.ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 420;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;

      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 55;
      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc2.type = 'triangle';
      this.engineOsc2.frequency.value = 110;

      const osc2Gain = this.ctx.createGain();
      osc2Gain.gain.value = 0.45;
      this.engineOsc.connect(engineFilter);
      this.engineOsc2.connect(osc2Gain);
      osc2Gain.connect(engineFilter);
      engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);
      this.engineOsc.start();
      this.engineOsc2.start();

      // Drift screech loop
      this.driftNoise = this.ctx.createBufferSource();
      this.driftNoise.buffer = this.noiseBuffer;
      this.driftNoise.loop = true;
      this.driftFilter = this.ctx.createBiquadFilter();
      this.driftFilter.type = 'bandpass';
      this.driftFilter.frequency.value = 1450;
      this.driftFilter.Q.value = 4.5;
      this.driftGain = this.ctx.createGain();
      this.driftGain.gain.value = 0;
      this.driftNoise.connect(this.driftFilter);
      this.driftFilter.connect(this.driftGain);
      this.driftGain.connect(this.masterGain);
      this.driftNoise.start();

      // Polish two-tone police siren
      this.sirenOsc = this.ctx.createOscillator();
      this.sirenOsc.type = 'triangle';
      this.sirenOsc.frequency.value = 660;
      const sirenFilter = this.ctx.createBiquadFilter();
      sirenFilter.type = 'lowpass';
      sirenFilter.frequency.value = 1800;
      this.sirenGain = this.ctx.createGain();
      this.sirenGain.gain.value = 0;
      this.sirenOsc.connect(sirenFilter);
      sirenFilter.connect(this.sirenGain);
      this.sirenGain.connect(this.masterGain);
      this.sirenOsc.start();

      // Helicopter rotor chop
      this.heliOsc = this.ctx.createBufferSource();
      this.heliOsc.buffer = this.noiseBuffer;
      this.heliOsc.loop = true;
      const heliFilter = this.ctx.createBiquadFilter();
      heliFilter.type = 'lowpass';
      heliFilter.frequency.value = 190;
      this.heliGain = this.ctx.createGain();
      this.heliGain.gain.value = 0;
      this.heliOsc.connect(heliFilter);
      heliFilter.connect(this.heliGain);
      this.heliGain.connect(this.masterGain);
      this.heliOsc.start();

      this.initialized = true;
    } catch {
      // Ignore audio errors on restricted devices
    }
  }

  setMuted(m) {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : 0.42, this.ctx.currentTime, 0.04);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  updateContinuous(dt, { active, speedRatio, drifting, turbo, closestPoliceDist, heliDist }) {
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;

    if (!active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.driftGain.gain.setTargetAtTime(0, now, 0.06);
      this.sirenGain.gain.setTargetAtTime(0, now, 0.08);
      this.heliGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    // Engine pitch & volume
    const clampedSpeed = Math.min(1.35, Math.max(0, speedRatio));
    const baseFreq = 52 + clampedSpeed * 118 + (turbo ? 28 : 0);
    this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.98, now, 0.05);
    this.engineGain.gain.setTargetAtTime(0.06 + clampedSpeed * 0.09, now, 0.06);

    // Drift screech
    const driftVol = drifting ? Math.min(0.16, 0.05 + clampedSpeed * 0.1) : 0;
    this.driftGain.gain.setTargetAtTime(driftVol, now, 0.04);
    this.driftFilter.frequency.setTargetAtTime(1250 + clampedSpeed * 450, now, 0.05);

    // Police siren (classic Polish two-tone hi-lo)
    this.sirenPhase += dt;
    if (closestPoliceDist < 120) {
      const proximity = Math.max(0, 1 - closestPoliceDist / 120);
      const hi = Math.floor(this.sirenPhase * 2.1) % 2 === 0;
      const targetFreq = hi ? 780 : 585;
      this.sirenOsc.frequency.setTargetAtTime(targetFreq, now, 0.03);
      this.sirenGain.gain.setTargetAtTime(proximity * proximity * 0.09, now, 0.06);
    } else {
      this.sirenGain.gain.setTargetAtTime(0, now, 0.1);
    }

    // Helicopter chop
    this.heliPhase += dt * 11.5;
    if (heliDist < 140) {
      const prox = Math.max(0, 1 - heliDist / 140);
      const chop = 0.35 + 0.65 * Math.pow(Math.max(0, Math.sin(this.heliPhase * Math.PI * 2)), 2);
      this.heliGain.gain.setTargetAtTime(prox * 0.22 * chop, now, 0.02);
    } else {
      this.heliGain.gain.setTargetAtTime(0, now, 0.08);
    }
  }

  playImpact(strength = 0.6) {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const s = Math.min(1.5, Math.max(0.2, strength));

    // Low thud
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140 * (0.9 + Math.random() * 0.2), now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.14);
    g.gain.setValueAtTime(0.26 * s, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);

    // Metallic crunch noise burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 900 + Math.random() * 600;
    filter.Q.value = 1.2;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.18 * s, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    src.connect(filter);
    filter.connect(ng);
    ng.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.14);
  }

  playPropSmash() {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(220 + Math.random() * 120, now);
    osc.frequency.exponentialRampToValueAtTime(60, now + 0.09);
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playExplosion() {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    // Boom sub
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.45);
    g.gain.setValueAtTime(0.55, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.52);

    // Filtered roar
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1200, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.55);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.42, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    src.connect(filter);
    filter.connect(ng);
    ng.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.62);
  }

  playCoin() {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.setValueAtTime(1320, now + 0.055);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  playPowerup(kind = 'repair') {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = kind === 'turbo' ? [523, 659, 784, 1046] : [440, 554, 659];
    notes.forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = kind === 'turbo' ? 'sawtooth' : 'triangle';
      const t = now + i * 0.055;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.18);
    });
  }

  playWantedUp() {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    [330, 440, 554].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'square';
      const t = now + i * 0.09;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.08, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }

  playSplash() {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(700, now);
    filter.frequency.exponentialRampToValueAtTime(220, now + 0.5);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.35, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    src.connect(filter);
    filter.connect(ng);
    ng.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.58);
  }
}
