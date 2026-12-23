let sharedCtx = null;

function acquireContext() {
  if (typeof window === 'undefined') return null;
  try {
    if (!sharedCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      sharedCtx = new AudioCtx();
    }
    if (sharedCtx.state === 'suspended') {
      sharedCtx.resume().catch(() => {});
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

/**
 * Schedules all 5-second TV-broadcast Third Umpire DRS SFX cues, clock-synced to `elapsedMs`.
 * Skips any cue where `waitMs < -40` so refreshes never replay past sounds.
 * Returns a `cleanup()` function that cancels all pending timers and stops active nodes.
 */
export function scheduleDrsSfx({
  reviewType = 'LBW',
  spikeDetected = false,
  finalVerdict = 'OUT',
  onFieldDecision = 'OUT',
  elapsedMs = 0,
  isMuted = false
} = {}) {
  if (isMuted) return () => {};

  const timers = [];
  const activeNodes = [];
  let cleaned = false;

  const trackNode = (node) => {
    activeNodes.push(node);
    return node;
  };

  const stopAll = () => {
    cleaned = true;
    for (const id of timers) clearTimeout(id);
    timers.length = 0;
    for (const node of activeNodes) {
      try {
        if (typeof node.stop === 'function') node.stop();
      } catch {
        // node may already have stopped
      }
      try {
        if (typeof node.disconnect === 'function') node.disconnect();
      } catch {
        // ignore
      }
    }
    activeNodes.length = 0;
  };

  const scheduleCue = (cueMs, fn) => {
    const waitMs = cueMs - elapsedMs;
    if (waitMs < -40) return;
    const tid = setTimeout(() => {
      if (cleaned) return;
      const ctx = acquireContext();
      if (!ctx) return;
      try {
        fn(ctx);
      } catch {
        // ignore audio scheduling errors (autoplay policy, etc.)
      }
    }, Math.max(0, waitMs));
    timers.push(tid);
  };

  // 0ms: Low broadcast riser hum (sine/triangle sweep 110Hz -> 220Hz, 450ms, gain 0.06)
  scheduleCue(0, (ctx) => {
    const now = ctx.currentTime;
    const osc = trackNode(ctx.createOscillator());
    const gain = trackNode(ctx.createGain());
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.45);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.06, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.46);
  });

  if (reviewType === 'LBW') {
    // 950ms: Soft leather pitch-bounce thud (140Hz -> 55Hz, 90ms)
    scheduleCue(950, (ctx) => {
      const now = ctx.currentTime;
      const osc = trackNode(ctx.createOscillator());
      const filter = trackNode(ctx.createBiquadFilter());
      const gain = trackNode(ctx.createGain());
      osc.type = 'sine';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(55, now + 0.09);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(260, now);
      gain.gain.setValueAtTime(0.24, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.1);
    });

    // 1200ms, 1900ms, 3100ms: Crisp telemetry lock-in beeps (880Hz, 1046Hz, 1318Hz, 80ms)
    [
      { at: 1200, freq: 880 },
      { at: 1900, freq: 1046 },
      { at: 3100, freq: 1318 }
    ].forEach(({ at, freq }) => {
      scheduleCue(at, (ctx) => {
        const now = ctx.currentTime;
        const osc = trackNode(ctx.createOscillator());
        const gain = trackNode(ctx.createGain());
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.09, now + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.085);
      });
    });
  } else {
    // CAUGHT_BEHIND: 1950ms sharp woody bat-edge click (only if spikeDetected)
    if (spikeDetected) {
      scheduleCue(1950, (ctx) => {
        const now = ctx.currentTime;
        const samples = Math.floor(ctx.sampleRate * 0.035);
        const buf = ctx.createBuffer(1, samples, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < samples; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (samples * 0.28));
        }
        const src = trackNode(ctx.createBufferSource());
        src.buffer = buf;
        const filter = trackNode(ctx.createBiquadFilter());
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(2200, now);
        filter.Q.setValueAtTime(2.2, now);
        const gain = trackNode(ctx.createGain());
        gain.gain.setValueAtTime(0.32, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.036);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        src.start(now);

        const ping = trackNode(ctx.createOscillator());
        const pingGain = trackNode(ctx.createGain());
        ping.type = 'square';
        ping.frequency.setValueAtTime(2200, now);
        ping.frequency.exponentialRampToValueAtTime(900, now + 0.032);
        pingGain.gain.setValueAtTime(0.11, now);
        pingGain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
        ping.connect(pingGain);
        pingGain.connect(ctx.destination);
        ping.start(now);
        ping.stop(now + 0.04);
      });
    }

    // 2400ms: Telemetry status chime (1175Hz if spike, 784Hz if flat)
    scheduleCue(2400, (ctx) => {
      const now = ctx.currentTime;
      const osc = trackNode(ctx.createOscillator());
      const gain = trackNode(ctx.createGain());
      osc.type = 'sine';
      osc.frequency.setValueAtTime(spikeDetected ? 1175 : 784, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.1, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.15);
    });
  }

  // 3800ms: Giant Screen verdict horn (layered 146Hz + 220Hz brass chord, 550ms) + crowd swell (700ms)
  scheduleCue(3800, (ctx) => {
    const now = ctx.currentTime;
    const isNotOut = finalVerdict === 'NOT_OUT';
    const freqs = isNotOut ? [220, 293.66] : [146, 220];

    freqs.forEach((f) => {
      const osc = trackNode(ctx.createOscillator());
      const filter = trackNode(ctx.createBiquadFilter());
      const gain = trackNode(ctx.createGain());
      osc.type = isNotOut ? 'triangle' : 'sawtooth';
      osc.frequency.setValueAtTime(f, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(isNotOut ? 920 : 620, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.085, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.57);
    });

    // Brief filtered noise crowd swell (700ms)
    const dur = 0.7;
    const samples = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, samples, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < samples; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noise = trackNode(ctx.createBufferSource());
    noise.buffer = buf;
    const nFilter = trackNode(ctx.createBiquadFilter());
    nFilter.type = 'bandpass';
    nFilter.frequency.setValueAtTime(onFieldDecision !== finalVerdict ? 950 : 620, now);
    nFilter.Q.setValueAtTime(0.7, now);
    const nGain = trackNode(ctx.createGain());
    nGain.gain.setValueAtTime(0.001, now);
    nGain.gain.linearRampToValueAtTime(0.11, now + 0.14);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    noise.connect(nFilter);
    nFilter.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);
  });

  return stopAll;
}

// Keep thin compatibility object in case anything imports `drsAudio`
export const drsAudio = { scheduleDrsSfx };
