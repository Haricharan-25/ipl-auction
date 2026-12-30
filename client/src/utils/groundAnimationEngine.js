/**
 * Phase 5 Optimized 60fps 2D Cricket Ground Animation Engine.
 * - Offscreen static stadium layer (drawn ONCE per resize/pitch/color change)
 * - Zero `shadowBlur` inside hot loop (concentric glows & translucent shadows only)
 * - Demand-driven idle-sleep support (`isGroundAnimating`)
 * - Unhurried 4-stage broadcast animation (~3.20s @ 1x) + 600ms inter-ball breather
 * - Locked 1.0x speed while queue <= 2; mild 1.25x nudge only if queue >= 4; flush > 8
 * - Pace seam streak, spin drift/turn dust ring, true parabolic SIX, smart throw-back,
 *   120ms damped micro-shake, last-ball ghost arc, crisp outcome stamp.
 */

export const STAGE_RUNUP_END = 0.90;   // Stage 1: Bowler Run-Up (0 -> 900ms)
export const STAGE_PITCH_END = 1.55;   // Stage 2: Ball Delivery & Bounce (900 -> 1550ms)
export const STAGE_SWING_END = 1.62;   // Bat contact impact moment (1550 -> 1620ms)
export const STAGE_FLIGHT_END = 2.65;  // Stage 3: Shot, Running & Fielder Return (1550 -> 2650ms)
export const STAGE_TOTAL = 3.20;       // Stage 4: Calm Settle & Smooth Reset (2650 -> 3200ms)
export const INTER_BALL_BREATHER_1X = 0.60; // 600ms calm breather between balls at 1x
export const INTER_BALL_BREATHER_2X = 0.30; // 300ms breather at 2x

export const FIELD_PRESET_COORDS = {
  ATTACKING_SLIPS: [
    [0.24, 0.34], [0.31, 0.38], [0.16, 0.28], [0.46, 0.02], [0.34, -0.34],
    [-0.36, 0.04], [-0.24, -0.32], [0.0, -0.52], [0.42, -0.48]
  ],
  BALANCED_RING: [
    [0.28, 0.26], [0.46, -0.02], [0.34, -0.34], [0.08, -0.52], [-0.22, -0.38],
    [-0.38, -0.02], [-0.24, 0.30], [0.02, -0.86], [0.80, -0.18]
  ],
  BOUNDARY_PROTECTION: [
    [0.36, 0.14], [-0.32, 0.14], [0.0, -0.92], [0.76, -0.54], [-0.76, -0.54],
    [0.86, 0.12], [-0.86, 0.12], [0.56, 0.68], [-0.56, 0.68]
  ]
};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function easeInOutQuad(t) {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

function easeOutCubic(t) {
  const c = clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}

export function normalizeDelivery(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw.outcome || {};
  const t = raw.telemetry || {};

  const isWicket = Boolean(o.isWicket ?? raw.isWicket ?? raw.outcome === 'W');
  const runs = isWicket
    ? 0
    : Math.max(0, Number(o.runs ?? o.batRuns ?? raw.runs ?? raw.runsAdded ?? 0) || 0);
  const extraType = o.extraType || raw.extraType || null;
  const isSix = !isWicket && Boolean(o.isBoundarySix ?? runs === 6);
  const isFour = !isWicket && Boolean(o.isBoundaryFour ?? runs === 4);
  const wicketType = isWicket
    ? String(o.wicketType || raw.wicketType || 'CAUGHT').toUpperCase()
    : null;

  const angleDeg = Number.isFinite(Number(t.shotAngleDeg ?? raw.shotAngle))
    ? Number(t.shotAngleDeg ?? raw.shotAngle)
    : isFour || isSix
    ? 40
    : 120;

  let distNorm = Number(t.shotDistanceNorm ?? raw.shotDistance);
  if (!Number.isFinite(distNorm)) {
    distNorm = isWicket
      ? wicketType === 'BOWLED' || wicketType === 'LBW' ? 0.06 : 0.62
      : isSix ? 1.12 : isFour ? 1.0 : runs === 3 ? 0.82 : runs === 2 ? 0.65 : runs === 1 ? 0.44 : 0.18;
  }
  distNorm = clamp(distNorm, 0.05, 1.16);

  const pitchX = clamp(Number(t.ballPitchCoord?.x ?? 0) || 0, -0.5, 0.5);
  const pitchY = clamp(Number(t.ballPitchCoord?.y ?? 0.65) || 0.65, 0.2, 0.96);

  const trajectoryArc =
    t.trajectoryArc ||
    (isWicket
      ? wicketType === 'BOWLED' || wicketType === 'LBW' ? 'STUMPS' : 'CATCH'
      : isSix ? 'HIGH_LOFT' : 'GROUND');

  const speedKph = Number(t.speedKph) || 136;
  const deliverySeq = Number(raw.deliverySeq ?? raw.snapshot?.deliverySeq ?? 0) || 0;
  const key =
    deliverySeq > 0
      ? `seq_${deliverySeq}`
      : raw.deliveryId ||
        `${raw.innings ?? 1}_${raw.over ?? 1}_${raw.ballInOver ?? 1}_${raw.snapshot?.totalRuns ?? 0}_${raw.snapshot?.wickets ?? 0}`;

  return {
    key,
    deliverySeq,
    raw,
    runs,
    extraType,
    isWicket,
    isSix,
    isFour,
    wicketType,
    angleDeg,
    distNorm,
    pitchX,
    pitchY,
    trajectoryArc,
    fieldPreset: t.fieldPreset || raw.tactics?.fieldPreset || 'BALANCED_RING',
    speedKph,
    isSpin: speedKph < 105 || String(t.deliveryType || '').includes('BREAK'),
    battingHand: raw.snapshot?.striker?.battingHand || 'RHB',
    shotType: t.shotType || (isSix ? 'SLOG' : isFour ? 'DRIVE' : 'ROTATE'),
    headline:
      raw.headline ||
      (isWicket ? 'WICKET!' : isSix ? 'MAXIMUM SIX!' : isFour ? 'FOUR!' : `${runs} run${runs === 1 ? '' : 's'}`)
  };
}

export function createGroundState() {
  const initialField = FIELD_PRESET_COORDS.BALANCED_RING.map(([x, y]) => ({ x, y, tx: x, ty: y }));
  return {
    active: null,
    queue: [],
    lastQueuedSeq: 0,
    seenKeys: new Set(),
    fielders: initialField,
    trail: new Array(16).fill(null),
    trailHead: 0,
    trailCount: 0,
    stumpParticles: [],
    dustPulse: 0,
    dustX: 0,
    dustY: 0,
    ropePulse: 0,
    ropePulseX: 0,
    ropePulseY: 0,
    ropePulseColor: '#fbbf24',
    catchFlash: 0,
    catchX: 0,
    catchY: 0,
    shakeTime: 0,
    flashText: '',
    flashColor: '#ffffff',
    flashAlpha: 0,
    breatherRemaining: 0,
    bowlerPosFrac: 0, // 0 = bowling mark, 1 = popping crease (smooth glide reset!)
    ghostArc: null, // { targetX, targetY, color }
    activePreset: 'BALANCED_RING',
    swappedEnds: false
  };
}

export function setFieldPresetTargets(state, preset) {
  const coords = FIELD_PRESET_COORDS[preset] || FIELD_PRESET_COORDS.BALANCED_RING;
  state.activePreset = preset;
  for (let i = 0; i < state.fielders.length; i++) {
    const [tx, ty] = coords[i % coords.length];
    state.fielders[i].tx = tx;
    state.fielders[i].ty = ty;
  }
}

export function enqueueNormalizedDelivery(state, raw) {
  const norm = normalizeDelivery(raw);
  if (!norm) return false;
  // Strictly deduplicate by monotonic `deliverySeq` when present (never drops wides/no-balls!)
  if (norm.deliverySeq > 0) {
    if (norm.deliverySeq <= state.lastQueuedSeq) return false;
    state.lastQueuedSeq = norm.deliverySeq;
  } else {
    if (state.seenKeys.has(norm.key)) return false;
    state.seenKeys.add(norm.key);
    if (state.seenKeys.size > 300) {
      const first = state.seenKeys.values().next().value;
      state.seenKeys.delete(first);
    }
  }
  state.queue.push(norm);
  return true;
}

export function flushGroundQueue(state, onBallReveal = null) {
  let latest = null;
  if (state.active) {
    latest = state.active.norm.raw;
    state.active = null;
  }
  while (state.queue.length > 0) {
    const item = state.queue.shift();
    latest = item.raw;
  }
  resetTrail(state);
  state.breatherRemaining = 0;
  if (latest && onBallReveal) onBallReveal(latest, { fastForward: true });
  return latest;
}

/**
 * Returns true strictly while work remains — allows idle-sleeping rAF at 0% CPU!
 */
export function isGroundAnimating(state) {
  if (!state) return false;
  if (state.active || state.queue.length > 0 || state.breatherRemaining > 0.001) return true;
  if (state.bowlerPosFrac > 0.003) return true;
  if (
    state.stumpParticles.length > 0 ||
    state.ropePulse > 0.01 ||
    state.catchFlash > 0.01 ||
    state.dustPulse > 0.01 ||
    state.flashAlpha > 0.01 ||
    state.shakeTime > 0.001
  ) {
    return true;
  }
  for (let i = 0; i < state.fielders.length; i++) {
    const f = state.fielders[i];
    if (Math.abs(f.tx - f.x) > 0.003 || Math.abs(f.ty - f.y) > 0.003) return true;
  }
  return false;
}

function resetTrail(state) {
  state.trailHead = 0;
  state.trailCount = 0;
}

function pushTrail(state, x, y, scale) {
  const slot = state.trail[state.trailHead] || { x: 0, y: 0, scale: 1 };
  slot.x = x;
  slot.y = y;
  slot.scale = scale;
  state.trail[state.trailHead] = slot;
  state.trailHead = (state.trailHead + 1) % state.trail.length;
  if (state.trailCount < state.trail.length) state.trailCount += 1;
}

function startNextFromQueue(state, onDeliveryImpact = null) {
  if (state.active || state.queue.length === 0 || state.breatherRemaining > 0.001) return;

  // Never drop balls during normal play — ONLY flush/snap if queue seriously backs up (> 8 balls)!
  while (state.queue.length > 8) {
    const skipped = state.queue.shift();
    if (onDeliveryImpact) onDeliveryImpact(skipped.raw, { fastForward: true });
    if (skipped.runs % 2 === 1) state.swappedEnds = !state.swappedEnds;
  }

  const norm = state.queue.shift();
  setFieldPresetTargets(state, norm.fieldPreset);

  const rad = ((norm.angleDeg - 90) * Math.PI) / 180;
  const targetX = Math.cos(rad) * norm.distNorm;
  const targetY = Math.sin(rad) * norm.distNorm;

  let catcherIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < state.fielders.length; i++) {
    const f = state.fielders[i];
    const d = Math.hypot(f.tx - targetX, f.ty - targetY);
    if (d < bestDist) {
      bestDist = d;
      catcherIdx = i;
    }
  }

  resetTrail(state);
  state.stumpParticles.length = 0;
  state.catchFlash = 0;
  state.dustPulse = 0;
  state.ghostArc = null; // Clear previous ghost arc as new bowler begins run-up!
  state.active = {
    norm,
    elapsed: 0,
    impactFired: false,
    dustFired: false,
    targetX,
    targetY,
    rad,
    catcherIdx
  };
}

function spawnShatteredStumps(state) {
  state.stumpParticles = [
    { x: -0.02, y: 0.16, vx: -0.20, vy: 0.36, angle: -0.1, vAngle: -6.2, w: 3, h: 15, color: '#f5deb3', life: 1 },
    { x: 0.0, y: 0.16, vx: 0.02, vy: 0.44, angle: 0.05, vAngle: 8.5, w: 3, h: 15, color: '#fde68a', life: 1 },
    { x: 0.02, y: 0.16, vx: 0.22, vy: 0.33, angle: 0.15, vAngle: 5.4, w: 3, h: 15, color: '#f5deb3', life: 1 },
    { x: -0.015, y: 0.14, vx: -0.28, vy: 0.54, angle: 0.2, vAngle: -14, w: 8, h: 2.5, color: '#fbbf24', life: 1 },
    { x: 0.015, y: 0.14, vx: 0.30, vy: 0.50, angle: -0.2, vAngle: 12, w: 8, h: 2.5, color: '#fbbf24', life: 1 }
  ];
}

export function stepGroundState(state, dtRaw, speedMultiplier = 1, onDeliveryImpact = null) {
  const dt = Math.min(Math.max(dtRaw, 0), 0.05);

  if (state.breatherRemaining > 0) {
    state.breatherRemaining = Math.max(0, state.breatherRemaining - dt);
  }
  startNextFromQueue(state, onDeliveryImpact);

  // Smooth fielder movement / sprint to intercept & calm glide reset in Stage 4
  const inFlight = state.active && state.active.elapsed >= STAGE_SWING_END && state.active.elapsed < STAGE_FLIGHT_END;
  for (let i = 0; i < state.fielders.length; i++) {
    const f = state.fielders[i];
    let gx = f.tx;
    let gy = f.ty;
    if (
      inFlight &&
      i === state.active.catcherIdx &&
      !state.active.norm.isSix
    ) {
      const n = state.active.norm;
      if (n.trajectoryArc === 'CATCH' || n.runs >= 1 || n.wicketType === 'RUN_OUT') {
        gx = clamp(state.active.targetX, -0.94, 0.94);
        gy = clamp(state.active.targetY, -0.94, 0.94);
      }
    }
    const rate = inFlight && i === state.active.catcherIdx ? 6.0 : 3.2;
    f.x += (gx - f.x) * Math.min(1, dt * rate);
    f.y += (gy - f.y) * Math.min(1, dt * rate);
    if (Math.abs(gx - f.x) < 0.002) f.x = gx;
    if (Math.abs(gy - f.y) < 0.002) f.y = gy;
  }

  state.ropePulse = Math.max(0, state.ropePulse - dt * 1.1);
  state.catchFlash = Math.max(0, state.catchFlash - dt * 1.3);
  state.dustPulse = Math.max(0, state.dustPulse - dt * 1.8);
  state.flashAlpha = Math.max(0, state.flashAlpha - dt * 0.72);
  state.shakeTime = Math.max(0, state.shakeTime - dt);

  for (let i = state.stumpParticles.length - 1; i >= 0; i--) {
    const p = state.stumpParticles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 0.22 * dt;
    p.angle += p.vAngle * dt;
    p.life -= dt * 0.85;
    if (p.life <= 0) state.stumpParticles.splice(i, 1);
  }

  if (!state.active) {
    // Smoothly glide bowler back to starting mark during calm breather / idle
    state.bowlerPosFrac += (0 - state.bowlerPosFrac) * Math.min(1, dt * 3.8);
    if (state.bowlerPosFrac < 0.003) state.bowlerPosFrac = 0;
    return;
  }

  // Calm playback: locked strictly at 1.0x when queue <= 2; mild 1.25x nudge only if queue >= 4
  const queueBoost = state.queue.length >= 4 ? 1.25 : 1.0;
  const effSpeed = Math.max(1, Number(speedMultiplier) || 1) * queueBoost;
  state.active.elapsed += dt * effSpeed;

  const { norm, elapsed } = state.active;

  // Bowler position smoothly tracks run-up (Stage 1) and glides back during Stage 4 settle
  if (elapsed < STAGE_RUNUP_END) {
    state.bowlerPosFrac = easeInOutQuad(elapsed / STAGE_RUNUP_END);
  } else if (elapsed >= STAGE_FLIGHT_END) {
    const settleP = clamp((elapsed - STAGE_FLIGHT_END) / (STAGE_TOTAL - STAGE_FLIGHT_END), 0, 1);
    state.bowlerPosFrac = 1 - easeInOutQuad(settleP);
  } else {
    state.bowlerPosFrac = 1;
  }

  // Spin pitch dust ring at bounce point
  if (!state.active.dustFired && norm.isSpin && elapsed >= STAGE_RUNUP_END + 0.36) {
    state.active.dustFired = true;
    state.dustPulse = 1;
    state.dustX = norm.pitchX;
    state.dustY = norm.pitchY;
  }

  // Bat contact impact event (strictly once per delivery!)
  if (!state.active.impactFired && elapsed >= STAGE_SWING_END) {
    state.active.impactFired = true;
    if (onDeliveryImpact) onDeliveryImpact(norm.raw, { fastForward: false });

    const hitsStumps = norm.isWicket && (norm.wicketType === 'BOWLED' || norm.wicketType === 'RUN_OUT');
    if (hitsStumps) spawnShatteredStumps(state);

    if (norm.isSix || hitsStumps) {
      state.shakeTime = 0.12; // subtle 120ms micro-shake
    }

    if (norm.isWicket) {
      state.flashText = norm.wicketType === 'BOWLED' ? 'BOWLED!' : norm.wicketType === 'LBW' ? 'LBW!' : 'WICKET!';
      state.flashColor = '#ef4444';
      state.flashAlpha = 1;
    } else if (norm.isSix) {
      state.flashText = 'SIX!';
      state.flashColor = '#fbbf24';
      state.flashAlpha = 1;
    } else if (norm.isFour) {
      state.flashText = 'FOUR!';
      state.flashColor = '#38bdf8';
      state.flashAlpha = 1;
    } else if (norm.extraType === 'WIDE' || norm.extraType === 'NO_BALL') {
      state.flashText = norm.extraType.replace('_', ' ');
      state.flashColor = '#a78bfa';
      state.flashAlpha = 1;
    }
  }

  // Boundary crossing ripple / catch flash during ball arrival
  if (elapsed >= STAGE_FLIGHT_END - 0.14) {
    if ((norm.isSix || norm.isFour) && state.ropePulse < 0.2) {
      state.ropePulse = 1;
      state.ropePulseX = Math.cos(state.active.rad);
      state.ropePulseY = Math.sin(state.active.rad);
      state.ropePulseColor = norm.isSix ? '#fbbf24' : '#38bdf8';
    } else if (norm.isWicket && norm.trajectoryArc === 'CATCH' && state.catchFlash < 0.2) {
      state.catchFlash = 1;
      state.catchX = state.active.targetX;
      state.catchY = state.active.targetY;
    }
  }

  if (elapsed >= STAGE_TOTAL) {
    if (norm.runs >= 1 || norm.isWicket) {
      state.ghostArc = {
        targetX: clamp(state.active.targetX, -1.04, 1.04),
        targetY: clamp(state.active.targetY, -1.04, 1.04),
        color: norm.isWicket ? '#ef4444' : norm.isSix ? '#fbbf24' : norm.isFour ? '#38bdf8' : '#e2e8f0'
      };
    }
    if (norm.runs % 2 === 1) state.swappedEnds = !state.swappedEnds;
    resetTrail(state);
    state.active = null;
    // Calm inter-ball breather before next queued delivery begins run-up!
    const spd = Number(speedMultiplier) || 1;
    state.breatherRemaining = spd >= 4 ? 0 : spd >= 2 ? INTER_BALL_BREATHER_2X : INTER_BALL_BREATHER_1X;
  }
}

export function getStadiumMetrics(width, height) {
  const cx = width * 0.5;
  const cy = height * 0.5;
  const baseRadius = Math.min(width, height) * 0.45;
  const isNarrow = width < height * 1.15;
  const rx = isNarrow ? baseRadius * 0.96 : Math.min(width * 0.45, baseRadius * 1.32);
  const ry = isNarrow ? baseRadius * 0.96 : baseRadius * 0.96;
  const pitchW = Math.max(18, rx * 0.11);
  const pitchH = Math.max(46, ry * 0.42);
  return { cx, cy, rx, ry, pitchW, pitchH };
}

/**
 * Renders ALL static stadium geometry ONCE onto an offscreen canvas.
 */
export function renderStaticStadiumLayer(ctx, width, height, dpr, { pitchType = 'BALANCED', accentColor = '#F59E0B' } = {}) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const { cx, cy, rx, ry, pitchW, pitchH } = getStadiumMetrics(width, height);

  // Dark broadcast backdrop
  ctx.fillStyle = '#020617';
  ctx.fillRect(0, 0, width, height);

  // Outer stadium apron
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx * 1.07, ry * 1.07, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#0f172a';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#334155';
  ctx.stroke();

  // Lush Outfield Turf
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  const grad = ctx.createRadialGradient(cx, cy, rx * 0.1, cx, cy, rx);
  grad.addColorStop(0, '#16a34a');
  grad.addColorStop(0.68, '#059669');
  grad.addColorStop(1, '#064e3b');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.clip();

  // Mowing stripes
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  const stripeW = rx * 0.18;
  for (let x = cx - rx; x < cx + rx; x += stripeW * 2) {
    ctx.fillRect(x, cy - ry, stripeW, ry * 2);
  }

  // Subtle franchise crest watermark ring inside turf
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx * 0.72, ry * 0.72, 0, 0, Math.PI * 2);
  ctx.strokeStyle = `${accentColor}1f`;
  ctx.lineWidth = 10;
  ctx.stroke();
  ctx.restore();

  // Boundary Rope
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx * 0.96, ry * 0.96, 0, 0, Math.PI * 2);
  ctx.lineWidth = 2.4;
  ctx.setLineDash([7, 5]);
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.82)';
  ctx.stroke();
  ctx.setLineDash([]);

  // 30-Yard Powerplay Circle
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx * 0.48, ry * 0.50, 0, 0, Math.PI * 2);
  ctx.lineWidth = 1.2;
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = 'rgba(255,255,255,0.34)';
  ctx.stroke();
  ctx.setLineDash([]);

  // 22-Yard Pitch Strip (tinted by pitchType)
  ctx.fillStyle =
    pitchType === 'FLAT'
      ? '#e7c99f'
      : pitchType === 'SPIN'
      ? '#c8a378'
      : pitchType === 'PACE'
      ? '#d3c2a5'
      : '#d6b384';
  ctx.strokeStyle = '#9a7549';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(cx - pitchW / 2, cy - pitchH / 2, pitchW, pitchH, 4);
  ctx.fill();
  ctx.stroke();

  // Popping & Bowling Creases
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx - pitchW / 2 - 2, cy - pitchH * 0.34);
  ctx.lineTo(cx + pitchW / 2 + 2, cy - pitchH * 0.34);
  ctx.moveTo(cx - pitchW / 2 - 2, cy + pitchH * 0.34);
  ctx.lineTo(cx + pitchW / 2 + 2, cy + pitchH * 0.34);
  ctx.stroke();
}

/**
 * Hot per-frame dynamic renderer — ZERO `shadowBlur` and single `drawImage` static copy!
 */
export function drawGroundFrame(ctx, staticCanvas, state, width, height, dpr) {
  const { cx, cy, rx, ry, pitchW, pitchH } = getStadiumMetrics(width, height);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Subtle 120ms damped micro-shake (max 2.5px) on SIX / BOWLED / RUN_OUT
  let shakeX = 0;
  let shakeY = 0;
  if (state.shakeTime > 0.001) {
    const mag = (state.shakeTime / 0.12) * 2.5;
    shakeX = (Math.random() - 0.5) * 2 * mag;
    shakeY = (Math.random() - 0.5) * 2 * mag;
  }
  ctx.translate(shakeX, shakeY);

  if (staticCanvas) {
    ctx.drawImage(staticCanvas, 0, 0, width, height);
  } else {
    ctx.fillStyle = '#020617';
    ctx.fillRect(0, 0, width, height);
  }

  // Last-ball faint ghost trajectory arc (cleared automatically on next run-up)
  if (state.ghostArc && !state.active) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx, cy + pitchH * 0.34);
    ctx.lineTo(cx + state.ghostArc.targetX * rx * 0.96, cy + state.ghostArc.targetY * ry * 0.96);
    ctx.setLineDash([4, 5]);
    ctx.lineWidth = 1.6;
    ctx.globalAlpha = 0.24;
    ctx.strokeStyle = state.ghostArc.color;
    ctx.stroke();
    ctx.restore();
  }

  // Boundary rope impact ripple at exact crossing coordinate (FOUR / SIX)
  if (state.ropePulse > 0.01) {
    const bx = cx + state.ropePulseX * rx * 0.96;
    const by = cy + state.ropePulseY * ry * 0.96;
    ctx.save();
    ctx.beginPath();
    ctx.arc(bx, by, 6 + (1 - state.ropePulse) * 28, 0, Math.PI * 2);
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = state.ropePulseColor;
    ctx.globalAlpha = state.ropePulse;
    ctx.stroke();
    ctx.restore();
  }

  // Spin pitch dust ring
  if (state.dustPulse > 0.01) {
    const dx = cx + state.dustX * pitchW * 0.6;
    const dy = cy - pitchH * 0.34 + state.dustY * pitchH * 0.66;
    ctx.save();
    ctx.beginPath();
    ctx.arc(dx, dy, 4 + (1 - state.dustPulse) * 14, 0, Math.PI * 2);
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 1.8;
    ctx.globalAlpha = state.dustPulse * 0.7;
    ctx.stroke();
    ctx.restore();
  }

  // Stumps
  const stumpsBroken = state.stumpParticles.length > 0;
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(cx - 5, cy - pitchH * 0.42, 10, 3);
  if (!stumpsBroken) ctx.fillRect(cx - 5, cy + pitchH * 0.42 - 3, 10, 3);

  // Fielders (no shadowBlur — crisp ground contact ellipse!)
  for (let i = 0; i < state.fielders.length; i++) {
    const f = state.fielders[i];
    const fx = cx + f.x * rx * 0.96;
    const fy = cy + f.y * ry * 0.96;
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(fx, fy + 4, 4.5, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(fx, fy, 4.8, 0, Math.PI * 2);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = '#0f172a';
    ctx.stroke();
  }

  // Catch ring pulse
  if (state.catchFlash > 0.01) {
    const kx = cx + state.catchX * rx * 0.96;
    const ky = cy + state.catchY * ry * 0.96;
    ctx.save();
    ctx.beginPath();
    ctx.arc(kx, ky, 7 + (1 - state.catchFlash) * 20, 0, Math.PI * 2);
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2.8;
    ctx.globalAlpha = state.catchFlash;
    ctx.stroke();
    ctx.restore();
  }

  // Keeper
  const keeperY = cy + pitchH * 0.52;
  ctx.beginPath();
  ctx.arc(cx, keeperY, 5, 0, Math.PI * 2);
  ctx.fillStyle = '#0ea5e9';
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  let bowlerY = lerp(cy - pitchH * 0.88, cy - pitchH * 0.42, clamp(state.bowlerPosFrac || 0, 0, 1));
  let batterSwing = 0;
  let runProgress = 0;
  let ballPos = null;
  let showPitchDot = false;
  let armPulse = 0;

  if (state.active) {
    const { norm, elapsed, targetX, targetY } = state.active;
    const pitchScreenX = cx + norm.pitchX * pitchW * 0.6;
    const pitchScreenY = cy - pitchH * 0.34 + norm.pitchY * pitchH * 0.66;

    if (elapsed < STAGE_RUNUP_END) {
      const p = easeInOutQuad(elapsed / STAGE_RUNUP_END);
      armPulse = p > 0.82 ? 1 : 0;
      ballPos = { x: cx + 4, y: bowlerY, scale: 1, shadowOffset: 0 };
    } else if (elapsed < STAGE_PITCH_END) {
      const p = (elapsed - STAGE_RUNUP_END) / (STAGE_PITCH_END - STAGE_RUNUP_END);
      if (p < 0.68) {
        const t = p / 0.68;
        const spinDrift = norm.isSpin ? Math.sin(t * Math.PI) * 5 * (norm.pitchX >= 0 ? -1 : 1) : 0;
        ballPos = {
          x: lerp(cx + 3, pitchScreenX, t) + spinDrift,
          y: lerp(cy - pitchH * 0.40, pitchScreenY, t),
          scale: norm.isSpin ? 1 + Math.sin(t * Math.PI) * 0.32 : 1.05,
          shadowOffset: norm.isSpin ? Math.sin(t * Math.PI) * 6 : 2
        };
      } else {
        showPitchDot = true;
        const t = (p - 0.68) / 0.32;
        const turnKick = norm.isSpin ? (norm.pitchX >= 0 ? -4 : 4) * t : 0;
        ballPos = {
          x: lerp(pitchScreenX, cx, t) + turnKick,
          y: lerp(pitchScreenY, cy + pitchH * 0.34, t),
          scale: 1.06,
          shadowOffset: 1.5
        };
      }
    } else if (elapsed < STAGE_SWING_END) {
      showPitchDot = true;
      batterSwing = (elapsed - STAGE_PITCH_END) / (STAGE_SWING_END - STAGE_PITCH_END);
      ballPos = { x: cx, y: cy + pitchH * 0.34, scale: 1.15, shadowOffset: 1.5 };
    } else {
      showPitchDot = true;
      const p = clamp((elapsed - STAGE_SWING_END) / (STAGE_FLIGHT_END - STAGE_SWING_END), 0, 1);
      const endX = cx + targetX * rx * 0.96;
      const endY = cy + targetY * ry * 0.96;

      // Return throw back to keeper on singles/doubles/triples during final 28% of flight stage!
      if (!norm.isWicket && norm.runs >= 1 && norm.runs <= 3 && p > 0.72) {
        const retP = (p - 0.72) / 0.28;
        const bx = lerp(endX, cx, retP);
        const by = lerp(endY, cy + pitchH * 0.34, retP);
        ballPos = { x: bx, y: by, scale: 0.95, shadowOffset: 2 };
      } else {
        const fp = norm.runs >= 1 && norm.runs <= 3 ? Math.min(1, p / 0.72) : p;
        const easeP = easeOutCubic(fp);
        const bx = lerp(cx, endX, easeP);
        const by = lerp(cy + pitchH * 0.34, endY, easeP);

        let scale = 1.0;
        let shadowOffset = 0;
        if (norm.isSix) {
          const z = Math.sin(Math.PI * fp);
          scale = 1.0 + z * 1.3; // 1.0x -> 2.3x
          shadowOffset = z * 18;
        } else if (norm.trajectoryArc === 'CATCH' || norm.trajectoryArc === 'FLAT_AERIAL') {
          const z = Math.sin(Math.PI * fp);
          scale = 1.0 + z * 0.65;
          shadowOffset = z * 9;
        }
        ballPos = { x: bx, y: by, scale, shadowOffset };
      }

      if (!norm.isWicket && norm.runs >= 1 && norm.runs <= 3) {
        runProgress = Math.min(1, p * 1.25);
      }

      pushTrail(state, ballPos.x, ballPos.y, ballPos.scale);
    }

    if (showPitchDot) {
      ctx.beginPath();
      ctx.arc(pitchScreenX, pitchScreenY, 3, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fill();
    }
  }

  // Draw Bowler (with subtle release ring pulse)
  if (armPulse > 0) {
    ctx.beginPath();
    ctx.arc(cx, bowlerY, 9, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(cx, bowlerY, 5.2, 0, Math.PI * 2);
  ctx.fillStyle = '#fb7185';
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = '#0f172a';
  ctx.stroke();

  // Batters (sprint & cross ends on 1/2/3!)
  const sBaseY = cy + pitchH * 0.34;
  const nsBaseY = cy - pitchH * 0.34;
  const strikerY = runProgress > 0 ? lerp(sBaseY, nsBaseY, runProgress) : sBaseY;
  const nonStrikerY = runProgress > 0 ? lerp(nsBaseY, sBaseY, runProgress) : nsBaseY;

  // Bat swing matching shotAngleDeg & handedness
  const swingDir = state.active?.norm?.battingHand === 'LHB' ? -1 : 1;
  ctx.save();
  ctx.translate(cx, strikerY);
  ctx.rotate((-0.45 + batterSwing * 1.8) * swingDir);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(3 * swingDir, -10, 3, 12);
  ctx.restore();

  for (const [bx, by, col] of [
    [cx - 4, strikerY, '#fde047'],
    [cx + 6, nonStrikerY, '#facc15']
  ]) {
    ctx.beginPath();
    ctx.arc(bx, by, 4.8, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = '#0f172a';
    ctx.stroke();
  }

  // Shattered stump & bail particles
  for (let i = 0; i < state.stumpParticles.length; i++) {
    const p = state.stumpParticles[i];
    ctx.save();
    ctx.translate(cx + p.x * rx, cy + p.y * ry);
    ctx.rotate(p.angle);
    ctx.globalAlpha = clamp(p.life, 0, 1);
    ctx.fillStyle = p.color;
    ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
    ctx.restore();
  }

  // Pre-allocated ring buffer ball trail (NO shadowBlur!)
  if (state.trailCount > 0) {
    const len = state.trail.length;
    const baseColor = state.active?.norm.isSix
      ? '251, 191, 36'
      : state.active?.norm.isFour
      ? '56, 189, 248'
      : '255, 255, 255';
    for (let i = 0; i < state.trailCount; i++) {
      const idx = (state.trailHead - state.trailCount + i + len) % len;
      const tr = state.trail[idx];
      if (!tr) continue;
      const frac = (i + 1) / state.trailCount;
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, Math.max(1.8, 4.4 * frac * (tr.scale || 1) * 0.72), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${baseColor}, ${(frac * 0.55).toFixed(2)})`;
      ctx.fill();
    }
  }

  // Bright Cricket Ball + Concentric Glow Ring + Dark Grass Shadow
  if (ballPos) {
    if (ballPos.shadowOffset > 0.5) {
      ctx.beginPath();
      ctx.ellipse(
        ballPos.x + ballPos.shadowOffset * 0.65,
        ballPos.y + ballPos.shadowOffset,
        4.6,
        2.6,
        0,
        0,
        Math.PI * 2
      );
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.fill();
    }

    const r = 4.6 * ballPos.scale;
    // Lightweight concentric glow ring (replaces expensive shadowBlur!)
    ctx.beginPath();
    ctx.arc(ballPos.x, ballPos.y, r + 3.2, 0, Math.PI * 2);
    ctx.fillStyle = state.active?.norm.isSix
      ? 'rgba(251, 191, 36, 0.28)'
      : 'rgba(255, 255, 255, 0.22)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(ballPos.x, ballPos.y, r, 0, Math.PI * 2);
    ctx.fillStyle = '#fef9c3';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#0f172a';
    ctx.stroke();
  }

  // Compact Non-Blocking Outcome Stamp near top edge of oval (~700ms fade)
  if (state.flashAlpha > 0.04 && state.flashText) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, state.flashAlpha * 1.45);
    const pillW = Math.min(170, Math.max(96, state.flashText.length * 12 + 24));
    const pillH = 26;
    const py = Math.max(12, cy - ry * 0.88);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.88)';
    ctx.strokeStyle = state.flashColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cx - pillW / 2, py, pillW, pillH, 13);
    ctx.fill();
    ctx.stroke();

    ctx.font = '800 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = state.flashColor;
    ctx.fillText(state.flashText, cx, py + pillH / 2 + 0.5);
    ctx.restore();
  }
}
