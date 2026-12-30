/**
 * Unified 1280x720 Single-Canvas IPL Stage Cup Lift Animation Engine.
 * Every stage surface, player, trophy, sparkler fountain, firework, and confetti particle
 * shares the exact same virtual coordinate space — impossible for any player to float or
 * spawn near the top of the screen.
 */

export const STAGE_W = 1280;
export const STAGE_H = 720;
export const STAGE_FLOOR_Y = 565;
export const CAPTAIN_FLOOR_Y = 538;

export const TEAMMATE_SLOTS = [
  { x: 245, num: '18', skin: '#c68642', hair: '#1e1b18', hasCap: false, stance: 1.0, phase: 0.0 },
  { x: 355, num: '77', skin: '#e0ac69', hair: '#2a2118', hasCap: true,  stance: 1.08, phase: 0.9 },
  { x: 465, num: '63', skin: '#8d5524', hair: '#111111', hasCap: false, stance: 0.96, phase: 1.7 },
  { x: 815, num: '33', skin: '#a56b46', hair: '#171717', hasCap: true,  stance: 1.04, phase: 0.45 },
  { x: 925, num: '93', skin: '#c68642', hair: '#1b1a19', hasCap: false, stance: 0.98, phase: 1.3 },
  { x: 1035, num: '19', skin: '#f1c27d', hair: '#3b2f2f', hasCap: true,  stance: 1.06, phase: 2.15 }
];

export const FOUNTAIN_XS = [210, 390, 515, 765, 890, 1070];

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = clamp(t, 0, 1);
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

/**
 * Pure strict floor-clamped coordinate guard:
 * No cricketer's feet may ever leave [510, 570] (except small 0..24px grounded celebration hops).
 */
export function clampFeetY(y) {
  return clamp(y, 510, 570);
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

/**
 * Draws a crisp golden IPL-style Championship Trophy centered horizontally at `cx`,
 * with bottom of base resting at `baseY`.
 */
function drawTrophy(ctx, cx, baseY, scale = 1, shimmerT = 0, showHalo = false) {
  ctx.save();
  ctx.translate(cx, baseY);
  ctx.scale(scale, scale);

  if (showHalo) {
    const halo = ctx.createRadialGradient(0, -48, 8, 0, -48, 92);
    halo.addColorStop(0, 'rgba(254, 240, 138, 0.55)');
    halo.addColorStop(0.55, 'rgba(245, 158, 11, 0.18)');
    halo.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, -48, 92, 0, Math.PI * 2);
    ctx.fill();
  }

  const gold = ctx.createLinearGradient(-32, -88, 32, 0);
  gold.addColorStop(0, '#fef08a');
  gold.addColorStop(0.45, '#f59e0b');
  gold.addColorStop(0.78, '#b45309');
  gold.addColorStop(1, '#fde047');

  // Side handles
  ctx.strokeStyle = gold;
  ctx.lineWidth = 5.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-22, -72);
  ctx.bezierCurveTo(-48, -72, -46, -40, -16, -34);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(22, -72);
  ctx.bezierCurveTo(48, -72, 46, -40, 16, -34);
  ctx.stroke();

  // Base pedestal
  ctx.fillStyle = '#0f172a';
  drawRoundedRect(ctx, -24, -14, 48, 14, 3);
  ctx.fill();
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Neck & Collar
  ctx.fillStyle = gold;
  drawRoundedRect(ctx, -18, -22, 36, 9, 3);
  ctx.fill();
  ctx.fillRect(-5.5, -36, 11, 16);

  // Main Cup Bowl
  ctx.fillStyle = gold;
  ctx.beginPath();
  ctx.moveTo(-26, -82);
  ctx.lineTo(26, -82);
  ctx.bezierCurveTo(26, -44, 14, -34, 0, -32);
  ctx.bezierCurveTo(-14, -34, -26, -44, -26, -82);
  ctx.closePath();
  ctx.fill();

  // Lip rim
  ctx.fillStyle = '#fef9c3';
  drawRoundedRect(ctx, -29, -87, 58, 7, 3.5);
  ctx.fill();

  // Star emblem
  ctx.fillStyle = '#fffbeb';
  ctx.font = 'bold 17px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('★', 0, -58);

  // Diagonal glare shimmer once lifted
  if (showHalo) {
    const gx = ((shimmerT * 90) % 120) - 60;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-26, -82);
    ctx.lineTo(26, -82);
    ctx.bezierCurveTo(26, -44, 14, -34, 0, -32);
    ctx.bezierCurveTo(-14, -34, -26, -44, -26, -82);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.beginPath();
    ctx.moveTo(gx - 8, -90);
    ctx.lineTo(gx + 6, -90);
    ctx.lineTo(gx - 12, -26);
    ctx.lineTo(gx - 26, -26);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}

/**
 * STRICT BOTTOM-UP CRICKETER RENDERER.
 * Every player's shoes touch `(feetX, feetY)` directly, drawing strictly UPWARD:
 *   - Shoes:      feetY
 *   - Legs:       feetY -> feetY - 62
 *   - Torso:      feetY - 62 -> feetY - 124
 *   - Head/Cap:   centered at feetY - 144
 * Throws/clamps away any impossible top-of-screen coordinate.
 */
export function drawCricketer(ctx, feetX, groundY, pose = {}) {
  const {
    jumpOffset = 0,
    scale = 1,
    primaryColor = '#F59E0B',
    secondaryColor = '#1E293B',
    skin = '#c68642',
    hair = '#1e1b18',
    hasCap = false,
    jerseyNumber = '7',
    isCaptain = false,
    armRaise = 0, // 0 = chest/relaxed, 1 = raised straight overhead
    lean = 0,     // subtle horizontal anticipation sway (-0.1..+0.1 rad)
    stance = 1.0,
    holdTrophy = false
  } = pose;

  const safeGroundY = clampFeetY(groundY);
  const safeHop = clamp(jumpOffset, 0, 24);
  const feetY = safeGroundY - safeHop;

  // 1. Soft dark grounded contact shadow ellipse on the ACTUAL stage floor (`safeGroundY`)
  const shadowScale = 1 - (safeHop / 24) * 0.25;
  ctx.save();
  ctx.fillStyle = `rgba(0, 0, 0, ${(0.45 * shadowScale).toFixed(2)})`;
  ctx.beginPath();
  ctx.ellipse(feetX, safeGroundY + 2, 26 * scale * shadowScale, 7.5 * scale * shadowScale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 2. Transform anchored at the player's shoes `(feetX, feetY)`, drawing strictly UPWARD (-y)
  ctx.save();
  ctx.translate(feetX, feetY);
  ctx.scale(scale, scale);
  if (lean !== 0) ctx.rotate(lean);

  const legSpread = 10 * stance;

  // Legs (feetY -> feetY - 62)
  ctx.fillStyle = secondaryColor;
  drawRoundedRect(ctx, -legSpread - 9, -62, 16, 56, 6);
  ctx.fill();
  drawRoundedRect(ctx, legSpread - 7, -62, 16, 56, 6);
  ctx.fill();

  // Subtle side trouser piping
  ctx.fillStyle = primaryColor;
  ctx.fillRect(-legSpread - 9, -56, 3, 44);
  ctx.fillRect(legSpread + 6, -56, 3, 44);

  // Shoes firmly touching y = 0 (`feetY`)
  ctx.fillStyle = '#f8fafc';
  drawRoundedRect(ctx, -legSpread - 12, -9, 21, 9, 4);
  ctx.fill();
  drawRoundedRect(ctx, legSpread - 8, -9, 21, 9, 4);
  ctx.fill();
  ctx.fillStyle = primaryColor;
  ctx.fillRect(-legSpread - 12, -3, 21, 3);
  ctx.fillRect(legSpread - 8, -3, 21, 3);

  // Arms (hinged at shoulder `y = -114`)
  const drawArm = (side) => {
    const sx = side * 22;
    const sy = -114;
    ctx.save();
    ctx.translate(sx, sy);

    let targetAngle;
    if (holdTrophy) {
      // Beat 1: both arms inward holding trophy at chest -> Beat 2/3: extended straight overhead!
      const chestAngle = side * -1.1; // inward toward center chest
      const liftAngle = side * -0.18; // nearly straight up holding cup handles!
      targetAngle = chestAngle + (liftAngle - chestAngle) * armRaise;
      ctx.rotate(targetAngle);
      // Sleeve
      ctx.fillStyle = secondaryColor;
      drawRoundedRect(ctx, -7, -6, 14, 22, 6);
      ctx.fill();
      // Forearm extending up/down depending on lift
      const armLen = holdTrophy ? 48 + armRaise * 10 : 46;
      ctx.fillStyle = skin;
      drawRoundedRect(ctx, -6, -armLen, 12, armLen, 5);
      ctx.fill();
      if (isCaptain && side === -1) {
        // Gold captain armband
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(-6.5, -24, 13, 6);
      }
      ctx.restore();
      return;
    }

    // Teammates: relaxed arms at sides -> raised high V celebration overhead!
    const restAngle = side * 0.22;
    const cheerAngle = side * -2.65;
    targetAngle = restAngle + (cheerAngle - restAngle) * armRaise;
    ctx.rotate(targetAngle);

    ctx.fillStyle = secondaryColor;
    drawRoundedRect(ctx, -7, -4, 14, 22, 6);
    ctx.fill();
    ctx.fillStyle = skin;
    drawRoundedRect(ctx, -5.5, 14, 11, 30, 5);
    ctx.fill();
    ctx.restore();
  };

  drawArm(-1);
  drawArm(1);

  // Torso / Jersey (feetY - 62 -> feetY - 124)
  const jerseyGrad = ctx.createLinearGradient(-24, -124, 24, -62);
  jerseyGrad.addColorStop(0, primaryColor);
  jerseyGrad.addColorStop(1, primaryColor);
  ctx.fillStyle = jerseyGrad;
  drawRoundedRect(ctx, -23, -124, 46, 62, 11);
  ctx.fill();

  // Secondary shoulder yoke & collar accent
  ctx.fillStyle = secondaryColor;
  drawRoundedRect(ctx, -23, -124, 46, 15, 8);
  ctx.fill();
  ctx.fillStyle = '#fde047';
  drawRoundedRect(ctx, -9, -124, 18, 6, 3);
  ctx.fill();

  // Subtle gold stripe for captain
  if (isCaptain) {
    ctx.strokeStyle = 'rgba(251,191,36,0.85)';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, -23, -124, 46, 62, 11);
    ctx.stroke();
  }

  // Jersey Number
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = '800 18px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(jerseyNumber), 0, -90);

  // Neck
  ctx.fillStyle = skin;
  ctx.fillRect(-6, -132, 12, 10);

  // Head centered at feetY - 144
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(0, -144, 16, 0, Math.PI * 2);
  ctx.fill();

  // Hair or Team Cap
  if (hasCap) {
    ctx.fillStyle = secondaryColor;
    ctx.beginPath();
    ctx.arc(0, -146, 16.5, Math.PI, 0, false);
    ctx.fill();
    ctx.fillStyle = primaryColor;
    drawRoundedRect(ctx, -18, -148, 36, 5, 2.5);
    ctx.fill();
  } else {
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.arc(0, -147, 16, Math.PI * 0.95, Math.PI * 0.05, false);
    ctx.fill();
  }

  // Eyes & celebratory smile
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(-5.5, -143, 1.8, 0, Math.PI * 2);
  ctx.arc(5.5, -143, 1.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#7c2d12';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, -140, 4.5, 0.2, Math.PI - 0.2);
  ctx.stroke();

  ctx.restore();
}

/**
 * Main controller creating a single unified 1280x720 animated IPL Stage Cup Lift canvas.
 */
export function createStageWinnerEngine(canvas, summary = {}) {
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  let running = true;
  let rafId = null;
  let startTime = performance.now();
  let lastFrame = startTime;
  let peakFired = false;
  let fountainsActive = false;

  let activeSummary = summary || {};
  let logoImg = null;

  const fireworks = [];
  const confetti = [];
  const sparks = [];
  const floatingEmojis = [];

  const loadLogo = (s) => {
    logoImg = null;
    const url =
      s?.champion?.logoUrl ||
      (s?.champion?.logo?.type === 'upload' ? s.champion.logo.value : null);
    if (!url || typeof Image === 'undefined') return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (running) logoImg = img;
    };
    img.src = url;
  };
  loadLogo(activeSummary);

  const getColors = () => ({
    primary: activeSummary?.champion?.primaryColor || '#F59E0B',
    secondary: activeSummary?.champion?.secondaryColor || '#1E293B'
  });

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const parent = canvas.parentElement;
    const cw = parent?.clientWidth || window.innerWidth;
    const ch = parent?.clientHeight || window.innerHeight;
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    canvas.style.width = `${cw}px`;
    canvas.style.height = `${ch}px`;
  };
  resize();
  window.addEventListener('resize', resize);

  // Fireworks strictly in the upper stadium sky (y = 80..260)
  const spawnSkyFirework = (xNorm = null) => {
    const { primary, secondary } = getColors();
    const palette = [primary, secondary, '#fde047', '#fbbf24', '#ffffff'];
    const cx = xNorm !== null ? 160 + xNorm * 960 : 180 + Math.random() * 920;
    const cy = 80 + Math.random() * 180;
    const col = palette[Math.floor(Math.random() * palette.length)];
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2 + (Math.random() - 0.5) * 0.12;
      const sp = 95 + Math.random() * 155;
      fireworks.push({
        x: cx,
        y: cy,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: col,
        r: 2.2 + Math.random() * 2.2,
        life: 1,
        decay: 0.72 + Math.random() * 0.4
      });
    }
  };

  // Metallic confetti falling smoothly across the 1280x720 frame
  const spawnConfettiBatch = (count = 55) => {
    const { primary, secondary } = getColors();
    const palette = [primary, secondary, '#fbbf24', '#fde047', '#f8fafc'];
    for (let i = 0; i < count; i++) {
      if (confetti.length >= 200) break;
      confetti.push({
        x: Math.random() * STAGE_W,
        y: -20 - Math.random() * 140,
        vx: (Math.random() - 0.5) * 65,
        vy: 85 + Math.random() * 95,
        w: 7 + Math.random() * 7,
        h: 4 + Math.random() * 4,
        color: palette[Math.floor(Math.random() * palette.length)],
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 7,
        sway: Math.random() * Math.PI * 2
      });
    }
  };

  const spawnFountainSparks = (dt) => {
    const countPerSecond = 26;
    for (const fx of FOUNTAIN_XS) {
      if (Math.random() < countPerSecond * dt) {
        sparks.push({
          x: fx + (Math.random() - 0.5) * 10,
          y: STAGE_FLOOR_Y - 2,
          vx: (Math.random() - 0.5) * 58,
          vy: -(240 + Math.random() * 170),
          color: Math.random() < 0.35 ? '#fef9c3' : '#fbbf24',
          life: 1,
          decay: 1.0 + Math.random() * 0.65,
          r: 2 + Math.random() * 2.2
        });
      }
    }
  };

  const renderVirtualStage = (elapsed, dt) => {
    const { primary, secondary } = getColors();
    const champ = activeSummary?.champion || {};
    const seasonNum = activeSummary?.seasonNumber || 1;

    // 1. Stadium night sky backdrop
    const sky = ctx.createLinearGradient(0, 0, 0, STAGE_H);
    sky.addColorStop(0, '#020617');
    sky.addColorStop(0.55, '#0b1124');
    sky.addColorStop(1, '#020617');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);

    // Subtle crowd bokeh tier glow behind stage
    const crowdGlow = ctx.createRadialGradient(STAGE_W / 2, 430, 40, STAGE_W / 2, 430, 580);
    crowdGlow.addColorStop(0, `${primary}36`);
    crowdGlow.addColorStop(0.6, `${secondary}22`);
    crowdGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = crowdGlow;
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);

    // Curved stadium bowl silhouette
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.beginPath();
    ctx.ellipse(STAGE_W / 2, 540, 740, 175, 0, Math.PI, 0, false);
    ctx.fill();

    // Soft stadium crowd lights
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    for (let i = 0; i < 48; i++) {
      const a = Math.PI + (i / 47) * Math.PI;
      const rx = STAGE_W / 2 + Math.cos(a) * (500 + (i % 3) * 42);
      const ry = 468 + Math.sin(a) * (95 + (i % 2) * 18);
      ctx.beginPath();
      ctx.arc(rx, ry, (i % 3) + 1.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Twin Sweeping Floodlights (Beat 1 sweeps inward onto center stage)
    const sweepP = clamp(elapsed / 1.5, 0, 1);
    const beamTargetX = (dir) => dir * (1 - sweepP) * 170;
    for (const dir of [-1, 1]) {
      const lx = dir === -1 ? 150 : STAGE_W - 150;
      const grad = ctx.createLinearGradient(lx, 0, STAGE_W / 2 + beamTargetX(dir), STAGE_FLOOR_Y);
      grad.addColorStop(0, 'rgba(253, 224, 71, 0.25)');
      grad.addColorStop(0.7, 'rgba(253, 224, 71, 0.06)');
      grad.addColorStop(1, 'rgba(253, 224, 71, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(lx - 20, 0);
      ctx.lineTo(lx + 20, 0);
      ctx.lineTo(STAGE_W / 2 + beamTargetX(dir) + 190, STAGE_FLOOR_Y + 40);
      ctx.lineTo(STAGE_W / 2 + beamTargetX(dir) - 190, STAGE_FLOOR_Y + 40);
      ctx.closePath();
      ctx.fill();
    }

    // 3. Upper-Sky Fireworks (strictly y = 80..260 spawn zone!)
    for (let i = fireworks.length - 1; i >= 0; i--) {
      const p = fireworks[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 45 * dt;
      p.vx *= 0.985;
      p.life -= p.decay * dt;
      if (p.life <= 0) {
        fireworks.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = clamp(p.life, 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 4. Title Banner cleanly anchored in TOP 140px sky zone (never overlaps trophy or players!)
    ctx.save();
    ctx.fillStyle = 'rgba(245, 158, 11, 0.20)';
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, STAGE_W / 2 - 175, 22, 350, 32, 16);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fde047';
    ctx.font = '800 15px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`★  SEASON ${seasonNum} CHAMPIONS  ★`, STAGE_W / 2, 38);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 44px system-ui, -apple-system, sans-serif';
    ctx.fillText(String(champ.name || 'CHAMPIONS').toUpperCase().slice(0, 26), STAGE_W / 2, 86);

    ctx.fillStyle = '#34d399';
    ctx.font = '700 18px system-ui, -apple-system, sans-serif';
    ctx.fillText(String(champ.finalMargin || 'Grand Final Winners'), STAGE_W / 2, 122);
    ctx.restore();

    // 5. 6 Golden Pyro Sparkler Fountains behind players (y = 565)
    if (elapsed >= 1.6) {
      if (!fountainsActive) {
        fountainsActive = true;
        spawnSkyFirework(0.2);
        spawnSkyFirework(0.8);
        spawnSkyFirework(0.5);
        spawnConfettiBatch(95);
      }
      spawnFountainSparks(dt);
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 280 * dt;
      p.life -= p.decay * dt;
      if (p.life <= 0) {
        sparks.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = clamp(p.life, 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 6. MAIN STAGE FLOOR (`STAGE_FLOOR_Y = 565`, x = 140..1140)
    // Stage top surface
    const deckGrad = ctx.createLinearGradient(0, STAGE_FLOOR_Y - 18, 0, STAGE_FLOOR_Y + 8);
    deckGrad.addColorStop(0, '#1e293b');
    deckGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = deckGrad;
    ctx.beginPath();
    ctx.moveTo(185, STAGE_FLOOR_Y - 18);
    ctx.lineTo(1095, STAGE_FLOOR_Y - 18);
    ctx.lineTo(1140, STAGE_FLOOR_Y + 4);
    ctx.lineTo(140, STAGE_FLOOR_Y + 4);
    ctx.closePath();
    ctx.fill();

    // Subtle reflective sheen on stage floor
    ctx.fillStyle = `${primary}24`;
    ctx.fillRect(195, STAGE_FLOOR_Y - 4, 890, 6);

    // Stage front fascia board (`"CHAMPIONS"`)
    const fascia = ctx.createLinearGradient(140, STAGE_FLOOR_Y + 4, 140, 646);
    fascia.addColorStop(0, '#0f172a');
    fascia.addColorStop(1, '#020617');
    ctx.fillStyle = fascia;
    drawRoundedRect(ctx, 140, STAGE_FLOOR_Y + 4, 1000, 72, 10);
    ctx.fill();

    // Front glowing LED strip in `winner.primaryColor`
    ctx.fillStyle = primary;
    ctx.fillRect(148, STAGE_FLOOR_Y + 4, 984, 7);
    ctx.fillStyle = `${primary}55`;
    ctx.fillRect(148, STAGE_FLOOR_Y + 11, 984, 10);

    // Fascia lettering
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.font = '900 28px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('★  C H A M P I O N S  ★', STAGE_W / 2, STAGE_FLOOR_Y + 46);

    // Fountain nozzles sitting on stage edge
    for (const fx of FOUNTAIN_XS) {
      ctx.fillStyle = '#334155';
      ctx.fillRect(fx - 5, STAGE_FLOOR_Y - 6, 10, 8);
    }

    // 7. RAISED CAPTAIN CENTER PEDESTAL (`CAPTAIN_FLOOR_Y = 538`, x = 540..740)
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.moveTo(552, CAPTAIN_FLOOR_Y - 10);
    ctx.lineTo(728, CAPTAIN_FLOOR_Y - 10);
    ctx.lineTo(740, CAPTAIN_FLOOR_Y + 4);
    ctx.lineTo(540, CAPTAIN_FLOOR_Y + 4);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(540, CAPTAIN_FLOOR_Y + 4, 200, STAGE_FLOOR_Y - CAPTAIN_FLOOR_Y + 2);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3;
    ctx.strokeRect(540, CAPTAIN_FLOOR_Y + 4, 200, STAGE_FLOOR_Y - CAPTAIN_FLOOR_Y + 2);

    // Winning Franchise Logo / Crest badge centered on pedestal front face
    const logoCx = STAGE_W / 2;
    const logoCy = CAPTAIN_FLOOR_Y + 18;
    ctx.save();
    ctx.beginPath();
    ctx.arc(logoCx, logoCy, 13, 0, Math.PI * 2);
    ctx.fillStyle = '#020617';
    ctx.fill();
    ctx.strokeStyle = primary;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.clip();
    if (logoImg) {
      ctx.drawImage(logoImg, logoCx - 12, logoCy - 12, 24, 24);
    } else {
      ctx.fillStyle = '#fde047';
      ctx.font = '800 9px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label =
        champ.logo?.type === 'emoji' && champ.logo?.value
          ? champ.logo.value
          : String(champ.shortCode || 'CH').slice(0, 3).toUpperCase();
      ctx.fillText(label, logoCx, logoCy + 0.5);
    }
    ctx.restore();

    // 8. Choreography parameters
    const isBeat1 = elapsed < 1.5;
    const liftT = isBeat1 ? 0 : clamp((elapsed - 1.5) / 0.8, 0, 1);
    const armRaiseCap = isBeat1 ? 0 : clamp(easeOutBack(liftT), 0, 1.08);
    const isBeat3 = elapsed >= 2.3;

    // 9. ALL 6 TEAMMATES (locked strictly to `STAGE_FLOOR_Y = 565`, hop 0..24px max!)
    for (const tm of TEAMMATE_SLOTS) {
      const leanDir = tm.x < STAGE_W / 2 ? 0.045 : -0.045;
      const lean = isBeat1 ? leanDir : 0;
      const armRaise = isBeat1 ? 0.08 : clamp((elapsed - 1.7) / 0.55, 0, 1);
      const hop = isBeat3
        ? Math.min(24, Math.abs(Math.sin((elapsed - 2.3) * 4.2 + tm.phase)) * 22)
        : 0;

      drawCricketer(ctx, tm.x, STAGE_FLOOR_Y, {
        jumpOffset: hop,
        scale: 0.98,
        primaryColor: primary,
        secondaryColor: secondary,
        skin: tm.skin,
        hair: tm.hair,
        hasCap: tm.hasCap,
        jerseyNumber: tm.num,
        armRaise,
        lean,
        stance: tm.stance
      });
    }

    // 10. CAPTAIN (Center Stage, `x = 640`, `CAPTAIN_FLOOR_Y = 538`, scale = 1.08)
    const capSway = isBeat3 ? Math.sin((elapsed - 2.3) * 1.9) * 0.025 : 0;
    drawCricketer(ctx, 640, CAPTAIN_FLOOR_Y, {
      jumpOffset: 0,
      scale: 1.08,
      primaryColor: primary,
      secondaryColor: secondary,
      skin: '#c68642',
      hair: '#141414',
      hasCap: false,
      jerseyNumber: 'C',
      isCaptain: true,
      armRaise: armRaiseCap,
      lean: capSway,
      stance: 1.05,
      holdTrophy: true
    });

    // 11. Golden IPL Trophy (chest height -> smoothly lifted overhead above Captain's hands!)
    const trophyChestY = CAPTAIN_FLOOR_Y - 102;
    const trophyHighY = CAPTAIN_FLOOR_Y - 196;
    const trophyBaseY = trophyChestY + (trophyHighY - trophyChestY) * armRaiseCap;
    const trophyX = 640 + Math.sin(capSway) * 180;
    drawTrophy(ctx, trophyX, trophyBaseY, 1.05, elapsed, elapsed >= 1.65);

    // 12. Falling Metallic Confetti
    if (elapsed >= 1.6 && confetti.length < 150 && Math.random() < 0.25) {
      spawnConfettiBatch(12);
    }
    for (let i = confetti.length - 1; i >= 0; i--) {
      const c = confetti[i];
      c.sway += dt * 3.1;
      c.x += (c.vx + Math.sin(c.sway) * 28) * dt;
      c.y += c.vy * dt;
      c.rot += c.vRot * dt;
      if (c.y > STAGE_H + 30) {
        confetti.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.fillStyle = c.color;
      ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
      ctx.restore();
    }

    // 13. Floating Live Reaction Emojis
    for (let i = floatingEmojis.length - 1; i >= 0; i--) {
      const e = floatingEmojis[i];
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.life -= e.decay * dt;
      if (e.life <= 0) {
        floatingEmojis.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = clamp(e.life, 0, 1);
      ctx.font = `${Math.round(e.size)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(e.emoji, e.x, e.y);
      ctx.restore();
    }
  };

  let onPeakCb = null;
  const tick = (now) => {
    if (!running) return;
    const elapsed = (now - startTime) / 1000;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
    lastFrame = now;

    if (!peakFired && elapsed >= 1.6) {
      peakFired = true;
      onPeakCb?.();
    }

    // Letterbox/contain transform mapping virtual 1280x720 cleanly to any viewport!
    const cw = canvas.width;
    const ch = canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#020617';
    ctx.fillRect(0, 0, cw, ch);

    const scale = Math.min(cw / STAGE_W, ch / STAGE_H);
    const ox = (cw - STAGE_W * scale) / 2;
    const oy = (ch - STAGE_H * scale) / 2;
    ctx.setTransform(scale, 0, 0, scale, ox, oy);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, STAGE_W, STAGE_H);
    ctx.clip();
    renderVirtualStage(elapsed, dt);
    ctx.restore();

    rafId = window.requestAnimationFrame(tick);
  };

  rafId = window.requestAnimationFrame(tick);

  return {
    setOnPeak(cb) {
      onPeakCb = cb;
    },
    replay() {
      startTime = performance.now();
      peakFired = false;
      fountainsActive = false;
      fireworks.length = 0;
      confetti.length = 0;
      sparks.length = 0;
    },
    updateSummary(nextSummary) {
      activeSummary = nextSummary || activeSummary;
      loadLogo(activeSummary);
    },
    triggerReaction(emoji) {
      floatingEmojis.push({
        emoji,
        x: 240 + Math.random() * 800,
        y: STAGE_FLOOR_Y - 20,
        vx: (Math.random() - 0.5) * 40,
        vy: -(120 + Math.random() * 75),
        size: 32 + Math.random() * 14,
        life: 1,
        decay: 0.45
      });
      spawnSkyFirework();
      spawnConfettiBatch(20);
    },
    triggerSkyBurst() {
      spawnSkyFirework(0.25);
      spawnSkyFirework(0.75);
      spawnConfettiBatch(45);
    },
    destroy() {
      running = false;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    }
  };
}
