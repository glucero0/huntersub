// Procedural WebAudio sound effects engine for Submarine Periscope Combat

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.ambientStarted = false;
    this.muted = false;
    this.engineGain = null;
    this.engineFilter = null;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.7;
    this.masterGain.connect(this.ctx.destination);

    this.startAmbient();
  }

  createNoiseBuffer(duration = 2.0) {
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  startAmbient() {
    if (!this.ctx || this.ambientStarted) return;
    this.ambientStarted = true;

    // Deep submarine hull & ocean rumble
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(4.0);
    noise.loop = true;

    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 110;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.16;

    noise.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);
    noise.start();

    // Periodic subtle sonar ping in background
    this.nextAmbientPing = this.ctx.currentTime + 6;
  }

  updateSubMovement(speedRatio) {
    if (!this.ctx || !this.engineGain || !this.engineFilter) return;
    const now = this.ctx.currentTime;
    const absSpd = Math.min(1, Math.abs(speedRatio));
    this.engineGain.gain.setTargetAtTime(0.14 + absSpd * 0.2, now, 0.15);
    this.engineFilter.frequency.setTargetAtTime(95 + absSpd * 170, now, 0.15);
  }

  playSonarPing() {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1480, now);
    osc.frequency.exponentialRampToValueAtTime(1440, now + 0.85);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.9);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.95);
  }

  playScopeZoom(stepIdx = 0) {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const baseFreq = stepIdx === 0 ? 520 : 640 + stepIdx * 130;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(
      stepIdx === 0 ? 390 : baseFreq * 1.14,
      now + 0.075
    );

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  playBallastDive(isDiving = true) {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    if (isDiving) {
      // Classic submarine dive alarm two-tone pulse + ballast flood vent rush
      for (let pulse = 0; pulse < 2; pulse++) {
        const t0 = now + pulse * 0.34;
        const horn = this.ctx.createOscillator();
        const hornGain = this.ctx.createGain();
        horn.type = 'sawtooth';
        horn.frequency.setValueAtTime(440, t0);
        horn.frequency.linearRampToValueAtTime(590, t0 + 0.14);
        horn.frequency.linearRampToValueAtTime(390, t0 + 0.28);

        const hornFilter = this.ctx.createBiquadFilter();
        hornFilter.type = 'bandpass';
        hornFilter.frequency.value = 620;
        hornFilter.Q.value = 2.2;

        hornGain.gain.setValueAtTime(0.001, t0);
        hornGain.gain.linearRampToValueAtTime(0.16, t0 + 0.03);
        hornGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.29);

        horn.connect(hornFilter);
        hornFilter.connect(hornGain);
        hornGain.connect(this.masterGain);
        horn.start(t0);
        horn.stop(t0 + 0.3);
      }
    }

    // Ballast water flood (diving) or high-pressure air blow (surfacing to periscope depth)
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(1.7);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isDiving ? 420 : 950, now);
    filter.frequency.exponentialRampToValueAtTime(isDiving ? 160 : 380, now + 1.5);
    filter.Q.value = 1.2;

    const airGain = this.ctx.createGain();
    airGain.gain.setValueAtTime(0.005, now);
    airGain.gain.linearRampToValueAtTime(0.28, now + 0.15);
    airGain.gain.exponentialRampToValueAtTime(0.001, now + 1.6);

    noise.connect(filter);
    filter.connect(airGain);
    airGain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 1.65);
  }

  playTorpedoLaunch() {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    // Pneumatic mechanical thump
    const osc = this.ctx.createOscillator();
    const thumpGain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.32);

    thumpGain.gain.setValueAtTime(0.55, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    osc.connect(thumpGain);
    thumpGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.36);

    // Compressed air water impulse hiss/whoosh
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(1.2);

    const bandpass = this.ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.setValueAtTime(650, now);
    bandpass.frequency.exponentialRampToValueAtTime(220, now + 0.9);
    bandpass.Q.value = 1.4;

    const airGain = this.ctx.createGain();
    airGain.gain.setValueAtTime(0.01, now);
    airGain.gain.linearRampToValueAtTime(0.42, now + 0.06);
    airGain.gain.exponentialRampToValueAtTime(0.001, now + 1.0);

    noise.connect(bandpass);
    bandpass.connect(airGain);
    airGain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 1.05);

    // High-speed torpedo screw spin-up
    const propOsc = this.ctx.createOscillator();
    const propGain = this.ctx.createGain();
    propOsc.type = 'sawtooth';
    propOsc.frequency.setValueAtTime(190, now + 0.08);
    propOsc.frequency.linearRampToValueAtTime(420, now + 0.5);
    propOsc.frequency.exponentialRampToValueAtTime(280, now + 1.3);

    const propFilter = this.ctx.createBiquadFilter();
    propFilter.type = 'lowpass';
    propFilter.frequency.value = 600;

    propGain.gain.setValueAtTime(0.001, now + 0.08);
    propGain.gain.linearRampToValueAtTime(0.08, now + 0.25);
    propGain.gain.exponentialRampToValueAtTime(0.001, now + 1.35);

    propOsc.connect(propFilter);
    propFilter.connect(propGain);
    propGain.connect(this.masterGain);
    propOsc.start(now + 0.08);
    propOsc.stop(now + 1.4);
  }

  playEmptyTube() {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.setValueAtTime(120, now + 0.07);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  playExplosion(distance = 300, isSinkingBlast = false) {
    this.init();
    if (!this.ctx || this.muted) return;

    // Slight acoustic travel feel while keeping game responsive
    const delay = Math.min(0.35, distance / 2400);
    const now = this.ctx.currentTime + delay;
    const atten = Math.max(0.18, Math.min(1.0, 420 / Math.max(120, distance)));
    const scale = isSinkingBlast ? 1.25 : 1.0;

    // Sub-bass shockwave boom
    const subOsc = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(85 * scale, now);
    subOsc.frequency.exponentialRampToValueAtTime(22, now + 1.3 * scale);

    subGain.gain.setValueAtTime(0.75 * atten, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 1.4 * scale);

    subOsc.connect(subGain);
    subGain.connect(this.masterGain);
    subOsc.start(now);
    subOsc.stop(now + 1.45 * scale);

    // Broadband detonation & water column roar
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(2.8);

    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(1400 * atten + 350, now);
    lowpass.frequency.exponentialRampToValueAtTime(140, now + 2.3 * scale);

    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(0.01, now);
    noiseGain.gain.linearRampToValueAtTime(0.7 * atten, now + 0.03);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 2.5 * scale);

    noise.connect(lowpass);
    lowpass.connect(noiseGain);
    noiseGain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 2.6 * scale);
  }

  playCatastrophicExplosion(distance = 400) {
    this.init();
    if (!this.ctx || this.muted) return;

    const delay = Math.min(0.45, distance / 2200);
    const now = this.ctx.currentTime + delay;
    const atten = Math.max(0.28, Math.min(1.0, 680 / Math.max(140, distance)));

    // Massive seismic sub-bass shockwave (two detuned low oscillators)
    for (const [freqStart, freqEnd, dur] of [
      [98, 16, 3.4],
      [62, 14, 3.8],
    ]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqStart, now);
      osc.frequency.exponentialRampToValueAtTime(freqEnd, now + dur);

      gain.gain.setValueAtTime(0.01, now);
      gain.gain.linearRampToValueAtTime(0.85 * atten, now + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + dur + 0.05);
    }

    // Crushing mid-range fuel-air blast punch
    const punchOsc = this.ctx.createOscillator();
    const punchGain = this.ctx.createGain();
    punchOsc.type = 'sawtooth';
    punchOsc.frequency.setValueAtTime(145, now);
    punchOsc.frequency.exponentialRampToValueAtTime(24, now + 1.8);

    const punchFilter = this.ctx.createBiquadFilter();
    punchFilter.type = 'lowpass';
    punchFilter.frequency.setValueAtTime(420, now);
    punchFilter.frequency.exponentialRampToValueAtTime(65, now + 1.8);

    punchGain.gain.setValueAtTime(0.65 * atten, now);
    punchGain.gain.exponentialRampToValueAtTime(0.001, now + 1.85);
    punchOsc.connect(punchFilter);
    punchFilter.connect(punchGain);
    punchGain.connect(this.masterGain);
    punchOsc.start(now);
    punchOsc.stop(now + 1.9);

    // Long rolling roaring fireball & tearing steel thunder (4.8 seconds)
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(5.0);

    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(2400 * atten + 500, now);
    lowpass.frequency.exponentialRampToValueAtTime(95, now + 4.6);

    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(0.01, now);
    noiseGain.gain.linearRampToValueAtTime(0.95 * atten, now + 0.04);
    noiseGain.gain.setValueAtTime(0.82 * atten, now + 0.45);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 4.8);

    noise.connect(lowpass);
    lowpass.connect(noiseGain);
    noiseGain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 4.9);
  }

  playSinkingGroan(distance = 400) {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const atten = Math.max(0.15, Math.min(0.8, 380 / Math.max(120, distance)));

    // Metallic hull groan
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc1.type = 'sawtooth';
    osc2.type = 'sawtooth';
    osc1.frequency.setValueAtTime(68, now);
    osc1.frequency.linearRampToValueAtTime(44, now + 2.2);
    osc2.frequency.setValueAtTime(71.5, now);
    osc2.frequency.linearRampToValueAtTime(41, now + 2.2);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(190, now);
    filter.Q.value = 4.5;

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24 * atten, now + 0.4);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 2.4);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 2.5);
    osc2.stop(now + 2.5);
  }

  // Hostile destroyer active ASDIC / sonar ping echoing against submarine hull
  playHostileAsdicPing(distance = 600) {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const atten = Math.max(0.06, Math.min(0.85, 380 / Math.max(80, distance)));

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(2150, now);
    osc.frequency.exponentialRampToValueAtTime(2090, now + 0.42);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22 * atten, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.48);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.5);
  }

  // Underwater depth-charge detonation & metallic submarine pressure-hull rattle
  playDepthChargeBlast(distance = 90, hitSub = false) {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const atten = Math.max(0.25, Math.min(1.0, 160 / Math.max(25, distance)));

    // Deep underwater pressure shockwave
    const subOsc = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(115, now);
    subOsc.frequency.exponentialRampToValueAtTime(24, now + 1.15);

    subGain.gain.setValueAtTime(0.9 * atten, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
    subOsc.connect(subGain);
    subGain.connect(this.masterGain);
    subOsc.start(now);
    subOsc.stop(now + 1.25);

    // Muffled water-hammer roar
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(2.0);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(hitSub ? 1900 : 950, now);
    filter.frequency.exponentialRampToValueAtTime(110, now + 1.7);

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.01, now);
    nGain.gain.linearRampToValueAtTime(0.85 * atten, now + 0.02);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 1.85);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 1.9);

    if (hitSub) {
      // Metallic hull creak / rivet clang when sub takes direct damage
      const clang = this.ctx.createOscillator();
      const clangGain = this.ctx.createGain();
      clang.type = 'triangle';
      clang.frequency.setValueAtTime(420, now + 0.03);
      clang.frequency.exponentialRampToValueAtTime(135, now + 0.45);
      clangGain.gain.setValueAtTime(0.32, now + 0.03);
      clangGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
      clang.connect(clangGain);
      clangGain.connect(this.masterGain);
      clang.start(now + 0.03);
      clang.stop(now + 0.5);
    }
  }

  // Destroyer naval shell splash / impact
  playShellSplash(distance = 120, hitSub = false) {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const atten = Math.max(0.2, Math.min(1.0, 220 / Math.max(40, distance)));

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(1.2);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(hitSub ? 980 : 620, now);
    filter.frequency.exponentialRampToValueAtTime(190, now + 0.95);
    filter.Q.value = 0.9;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.6 * atten, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.05);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 1.1);
  }

  // Heavy steel-on-steel hull collision crunch, structural thud & screech
  playHullCollision(severity = 0.6) {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const sev = Math.max(0.25, Math.min(1.0, severity));

    // 1. Deep structural hull impact thud
    const thud = this.ctx.createOscillator();
    const thudGain = this.ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(98 + sev * 30, now);
    thud.frequency.exponentialRampToValueAtTime(26, now + 0.65);
    thudGain.gain.setValueAtTime(0.75 * sev, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    thud.connect(thudGain);
    thudGain.connect(this.masterGain);
    thud.start(now);
    thud.stop(now + 0.75);

    // 2. Crushing steel & turbulent water-surge burst
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(1.4);
    const nFilter = this.ctx.createBiquadFilter();
    nFilter.type = 'bandpass';
    nFilter.frequency.setValueAtTime(780 + sev * 520, now);
    nFilter.frequency.exponentialRampToValueAtTime(140, now + 1.1);
    nFilter.Q.value = 1.1;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.01, now);
    nGain.gain.linearRampToValueAtTime(0.72 * sev, now + 0.025);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
    noise.connect(nFilter);
    nFilter.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 1.25);

    // 3. Tortured metallic hull plate screech / groan
    for (const [fStart, fEnd] of [
      [315, 142],
      [468, 198],
    ]) {
      const osc = this.ctx.createOscillator();
      const mFilter = this.ctx.createBiquadFilter();
      const mGain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(fStart, now + 0.015);
      osc.frequency.exponentialRampToValueAtTime(fEnd, now + 0.85);

      mFilter.type = 'bandpass';
      mFilter.frequency.setValueAtTime(420, now + 0.015);
      mFilter.Q.value = 3.8;

      mGain.gain.setValueAtTime(0.001, now);
      mGain.gain.linearRampToValueAtTime(0.18 * sev, now + 0.06);
      mGain.gain.exponentialRampToValueAtTime(0.001, now + 0.9);

      osc.connect(mFilter);
      mFilter.connect(mGain);
      mGain.connect(this.masterGain);
      osc.start(now + 0.015);
      osc.stop(now + 0.95);
    }
  }

  // Tactical two-tone radar bearing alert when local area is cleared and distant targets remain
  playRadarBearingAlert() {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    for (const [offset, freq] of [
      [0, 880],
      [0.16, 1175],
    ]) {
      const t0 = now + offset;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);

      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.14, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.14);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.15);
    }
  }

  // Naval sonar chime chord on scenario victory
  playVictoryFanfare() {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    const notes = [
      [0.0, 523.25, 0.45],
      [0.14, 659.25, 0.45],
      [0.28, 783.99, 0.5],
      [0.44, 1046.5, 1.1],
    ];
    for (const [offset, freq, dur] of notes) {
      const t0 = now + offset;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t0);

      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.18, t0 + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    }
  }
}
