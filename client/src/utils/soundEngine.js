class SoundEngine {
  constructor() {
    this.ctx = null;
    try {
      this.muted = localStorage.getItem('ipl_auction_muted') === 'true';
    } catch {
      this.muted = false;
    }

    if (typeof window !== 'undefined') {
      const unlock = () => {
        if (!this.ctx) {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (AudioCtx) this.ctx = new AudioCtx();
        }
        if (this.ctx && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('keydown', unlock);
      };
      window.addEventListener('pointerdown', unlock, { passive: true });
      window.addEventListener('keydown', unlock, { passive: true });
    }
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  isMuted() {
    return this.muted;
  }

  setMuted(val) {
    this.muted = Boolean(val);
    try {
      localStorage.setItem('ipl_auction_muted', String(this.muted));
    } catch {
      // ignore storage errors
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  playBidChime() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = 'triangle';
    osc2.type = 'sine';
    osc1.frequency.setValueAtTime(660, now);
    osc1.frequency.exponentialRampToValueAtTime(880, now + 0.08);
    osc2.frequency.setValueAtTime(990, now + 0.04);
    osc2.frequency.exponentialRampToValueAtTime(1320, now + 0.14);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now + 0.04);
    osc1.stop(now + 0.25);
    osc2.stop(now + 0.25);
  }

  playTick(isUrgent = false, speed = 1) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const pitchBoost = (Math.max(1, speed) - 1) * 95;
    const pulseDur = speed >= 3 ? 0.055 : 0.08;

    const emitPulse = (startOffset, freqStart, freqEnd, volume) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqStart + pitchBoost, now + startOffset);
      osc.frequency.exponentialRampToValueAtTime(freqEnd + pitchBoost, now + startOffset + 0.045);

      gain.gain.setValueAtTime(volume, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + pulseDur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + pulseDur + 0.01);
    };

    if (isUrgent) {
      // Sharper, higher-pitched double-tick in final 3 seconds; tighter gap at 2x/3x
      const gap = speed >= 3 ? 0.085 : speed === 2 ? 0.11 : 0.14;
      emitPulse(0, 1180, 760, 0.14);
      emitPulse(gap, 1340, 880, 0.12);
    } else {
      // Subtle single clock tick
      emitPulse(0, 760, 480, 0.055);
    }
  }

  playGavelSlam() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Heavy wood gavel thud
    const thudOsc = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thudOsc.type = 'triangle';
    thudOsc.frequency.setValueAtTime(155, now);
    thudOsc.frequency.exponentialRampToValueAtTime(42, now + 0.18);
    thudGain.gain.setValueAtTime(0.45, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    thudOsc.connect(thudGain);
    thudGain.connect(ctx.destination);
    thudOsc.start(now);
    thudOsc.stop(now + 0.25);

    // 2. Short impact click noise
    const bufferSize = ctx.sampleRate * 0.06;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.25));
    }
    const noise = ctx.createBufferSource();
    const noiseFilter = ctx.createBiquadFilter();
    const noiseGain = ctx.createGain();
    noise.buffer = noiseBuffer;
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.setValueAtTime(900, now);
    noiseGain.gain.setValueAtTime(0.28, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now);

    // 3. Celebratory chord chime
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq, now + 0.08 + idx * 0.04);
      g.gain.setValueAtTime(0.001, now + 0.08 + idx * 0.04);
      g.gain.linearRampToValueAtTime(0.08, now + 0.11 + idx * 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(now + 0.08 + idx * 0.04);
      o.stop(now + 0.58);
    });
  }

  playSoldGavel() {
    return this.playGavelSlam();
  }

  playUnsoldBuzzer() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.28);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(550, now);

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.34);
  }

  playUnsoldTone() {
    return this.playUnsoldBuzzer();
  }

  playReactionPop() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(860, now + 0.08);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.075, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  playBoundaryRoar(isSix = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Crisp percussive bat-crack transient
    const crackOsc = ctx.createOscillator();
    const crackGain = ctx.createGain();
    crackOsc.type = 'triangle';
    crackOsc.frequency.setValueAtTime(isSix ? 520 : 440, now);
    crackOsc.frequency.exponentialRampToValueAtTime(140, now + 0.06);
    crackGain.gain.setValueAtTime(isSix ? 0.34 : 0.25, now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    crackOsc.connect(crackGain);
    crackGain.connect(ctx.destination);
    crackOsc.start(now);
    crackOsc.stop(now + 0.08);

    // 2. Filtered white-noise stadium crowd roar swell
    const duration = isSix ? 1.05 : 0.7;
    const sampleCount = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isSix ? 720 : 620, now + 0.03);
    filter.frequency.exponentialRampToValueAtTime(isSix ? 1280 : 980, now + duration * 0.4);
    filter.frequency.exponentialRampToValueAtTime(480, now + duration);
    filter.Q.setValueAtTime(0.85, now);

    const roarGain = ctx.createGain();
    roarGain.gain.setValueAtTime(0.001, now + 0.02);
    roarGain.gain.linearRampToValueAtTime(isSix ? 0.22 : 0.13, now + 0.16);
    roarGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(roarGain);
    roarGain.connect(ctx.destination);
    noise.start(now + 0.02);
    noise.stop(now + duration + 0.02);
  }

  playWicketHorn() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Dramatic brassy dual-sawtooth IPL horn blast
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(1750, now + 0.14);
    filter.frequency.exponentialRampToValueAtTime(620, now + 0.72);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.001, now);
    masterGain.gain.linearRampToValueAtTime(0.16, now + 0.06);
    masterGain.gain.setValueAtTime(0.14, now + 0.35);
    masterGain.gain.exponentialRampToValueAtTime(0.001, now + 0.78);

    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    [196, 198.5, 293.66].forEach((freq) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      osc.connect(filter);
      osc.start(now);
      osc.stop(now + 0.8);
    });
  }

  playHeartbeat() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const pulse = (offset, peakGain, startFreq) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(startFreq, now + offset);
      osc.frequency.exponentialRampToValueAtTime(36, now + offset + 0.16);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(peakGain, now + offset + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.2);
    };

    // Classic lub-dub double thump
    pulse(0, 0.24, 72);
    pulse(0.22, 0.16, 62);
  }

  playSuperOverSiren() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(260, now);
    osc1.frequency.exponentialRampToValueAtTime(780, now + 0.55);
    osc1.frequency.exponentialRampToValueAtTime(1040, now + 1.0);

    osc2.frequency.setValueAtTime(390, now);
    osc2.frequency.exponentialRampToValueAtTime(1170, now + 0.55);
    osc2.frequency.exponentialRampToValueAtTime(1560, now + 1.0);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2100, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.08);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 1.1);
    osc2.stop(now + 1.1);
  }

  playDrsTension() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc.type = 'triangle';
    osc2.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.9);
    osc2.frequency.setValueAtTime(210, now);
    osc2.frequency.exponentialRampToValueAtTime(510, now + 0.9);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(600, now);
    filter.frequency.exponentialRampToValueAtTime(1600, now + 0.9);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.15);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.0);

    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc2.start(now);
    osc.stop(now + 1.02);
    osc2.stop(now + 1.02);
  }

  playDrsVerdict(isOut = true) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (isOut) {
      // Dramatic sharp low buzzer / sting for OUT
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.42);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(920, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.16, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.5);
    } else {
      // Bright emerald rising chime for NOT OUT overturn
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        const t = now + idx * 0.06;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.1, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.38);
      });
    }
  }

  playCoinFlip() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Metallic coin ring + flick ticks
    [0, 0.14, 0.28, 0.42].forEach((offset, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1950 + i * 160, now + offset);
      osc.frequency.exponentialRampToValueAtTime(1400 + i * 100, now + offset + 0.11);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(0.09, now + offset + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.13);
    });

    // Final bright landing ping
    const ping = ctx.createOscillator();
    const pg = ctx.createGain();
    ping.type = 'triangle';
    ping.frequency.setValueAtTime(2400, now + 0.65);
    ping.frequency.exponentialRampToValueAtTime(1600, now + 1.05);
    pg.gain.setValueAtTime(0.001, now + 0.65);
    pg.gain.linearRampToValueAtTime(0.12, now + 0.67);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 1.1);
    ping.connect(pg);
    pg.connect(ctx.destination);
    ping.start(now + 0.65);
    ping.stop(now + 1.12);
  }

  playSignatureTrigger(personality = 'COOL') {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const presets = {
      AGGRESSIVE: [392, 523.25, 659.25], // Energetic rising triad
      COOL: [523.25, 659.25, 987.77], // Crisp glassy ice shimmer
      CALCULATED: [440, 554.37, 659.25] // Clean tactical chime
    };
    const freqs = presets[personality] || presets.COOL;
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = personality === 'AGGRESSIVE' ? 'triangle' : 'sine';
      const t = now + idx * 0.055;
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.09, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  /**
   * Triumphant Championship fanfare + stadium crowd cheer swell (zero external audio files).
   */
  playChampionshipFanfare() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Stadium crowd cheer (bandpass-filtered noise swell)
    const cheerLen = Math.floor(ctx.sampleRate * 2.6);
    const buf = ctx.createBuffer(1, cheerLen, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < cheerLen; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.45;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(950, now);
    bp.Q.setValueAtTime(0.75, now);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.11, now + 0.35);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 2.55);
    noise.connect(bp);
    bp.connect(ng);
    ng.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 2.6);

    // 2. Heroic brass-like triad fanfare (C5 - E5 - G5 - C6)
    const notes = [
      { f: 523.25, t: 0.0, d: 0.24 },
      { f: 659.25, t: 0.16, d: 0.24 },
      { f: 783.99, t: 0.32, d: 0.26 },
      { f: 1046.5, t: 0.50, d: 1.05 },
      { f: 783.99, t: 0.50, d: 1.05 },
      { f: 659.25, t: 0.50, d: 1.05 }
    ];
    notes.forEach(({ f, t, d }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + t);
      gain.gain.setValueAtTime(0.001, now + t);
      gain.gain.linearRampToValueAtTime(0.095, now + t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + t + d);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + t);
      osc.stop(now + t + d + 0.03);
    });
  }
}

export const soundEngine = new SoundEngine();
