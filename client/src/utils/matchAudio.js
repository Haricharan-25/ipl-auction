/**
 * Lightweight singleton Web Audio helper for live match impact SFX.
 * Reuses a single lazy-initialized AudioContext (never instantiates per ball).
 */

let sharedCtx = null;

function isMuted() {
  try {
    return localStorage.getItem('ipl_auction_muted') === 'true';
  } catch {
    return false;
  }
}

function getAudioContext() {
  if (typeof window === 'undefined' || isMuted()) return null;
  if (!sharedCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

if (typeof window !== 'undefined') {
  const resumeOnGesture = () => {
    if (sharedCtx && sharedCtx.state === 'suspended') {
      sharedCtx.resume().catch(() => {});
    } else if (!sharedCtx && !isMuted()) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        sharedCtx = new AudioCtx();
        if (sharedCtx.state === 'suspended') sharedCtx.resume().catch(() => {});
      }
    }
    window.removeEventListener('pointerdown', resumeOnGesture);
    window.removeEventListener('keydown', resumeOnGesture);
  };
  window.addEventListener('pointerdown', resumeOnGesture, { passive: true });
  window.addEventListener('keydown', resumeOnGesture, { passive: true });
}

/**
 * Crisp willow bat-crack with subtle ±6% pitch variation so consecutive balls feel natural.
 */
export function playBatCrack(intensity = 1) {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const pitchVar = 0.94 + Math.random() * 0.12; // ±6% natural variation
  const gainScale = Math.max(0.4, Math.min(1.3, intensity));

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(520 * pitchVar, now);
  osc.frequency.exponentialRampToValueAtTime(140 * pitchVar, now + 0.045);

  gain.gain.setValueAtTime(0.11 * gainScale, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.06);
}
