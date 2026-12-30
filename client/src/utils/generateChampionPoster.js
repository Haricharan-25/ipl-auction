/**
 * Pure browser-native HTML5 Canvas Championship Poster renderer (1080x1350 portrait).
 * Ideal for WhatsApp & Instagram sharing — zero external APIs or paid assets.
 */

function loadCorsImage(url) {
  return new Promise((resolve) => {
    if (!url || typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 3500);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawTrophyGraphic(ctx, cx, cy, scale = 1) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // Soft gold aura
  const aura = ctx.createRadialGradient(0, -10, 8, 0, -10, 95);
  aura.addColorStop(0, 'rgba(251, 191, 36, 0.45)');
  aura.addColorStop(1, 'rgba(251, 191, 36, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, -10, 95, 0, Math.PI * 2);
  ctx.fill();

  const gold = ctx.createLinearGradient(-40, -60, 40, 60);
  gold.addColorStop(0, '#fef08a');
  gold.addColorStop(0.45, '#f59e0b');
  gold.addColorStop(0.75, '#b45309');
  gold.addColorStop(1, '#fde047');

  // Handles
  ctx.strokeStyle = gold;
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-32, -38);
  ctx.bezierCurveTo(-66, -38, -64, 6, -24, 12);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(32, -38);
  ctx.bezierCurveTo(66, -38, 64, 6, 24, 12);
  ctx.stroke();

  // Cup bowl
  ctx.fillStyle = gold;
  ctx.beginPath();
  ctx.moveTo(-36, -52);
  ctx.lineTo(36, -52);
  ctx.bezierCurveTo(36, 2, 18, 22, 0, 26);
  ctx.bezierCurveTo(-18, 22, -36, 2, -36, -52);
  ctx.closePath();
  ctx.fill();

  // Cup lip highlight
  ctx.fillStyle = '#fef9c3';
  drawRoundedRect(ctx, -40, -58, 80, 10, 5);
  ctx.fill();

  // Stem & Base
  ctx.fillStyle = gold;
  ctx.fillRect(-7, 24, 14, 22);
  drawRoundedRect(ctx, -28, 44, 56, 12, 4);
  ctx.fill();
  ctx.fillStyle = '#1e293b';
  drawRoundedRect(ctx, -36, 56, 72, 18, 5);
  ctx.fill();
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Center star
  ctx.fillStyle = '#fef9c3';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('★', 0, -18);

  ctx.restore();
}

export async function renderChampionPosterBlob(summary) {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  const champ = summary?.champion || {};
  const primary = champ.primaryColor || '#F59E0B';
  const secondary = champ.secondaryColor || '#0F172A';
  const seasonNum = summary?.seasonNumber || 1;
  const potf = summary?.awards?.playerOfFinal || null;

  // 1. Rich diagonal gradient background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#020617');
  bg.addColorStop(0.32, secondary);
  bg.addColorStop(0.7, '#090d1e');
  bg.addColorStop(1, '#020617');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Team color radial wash
  const wash = ctx.createRadialGradient(W / 2, 340, 40, W / 2, 340, 620);
  wash.addColorStop(0, `${primary}44`);
  wash.addColorStop(0.6, `${primary}14`);
  wash.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, W, H);

  // 2. Subtle stadium floodlight cones from top corners
  for (const lx of [120, W - 120]) {
    const cone = ctx.createLinearGradient(lx, 0, W / 2, 680);
    cone.addColorStop(0, 'rgba(255,255,255,0.16)');
    cone.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(lx - 26, 0);
    ctx.lineTo(lx + 26, 0);
    ctx.lineTo(W / 2 + 240, 680);
    ctx.lineTo(W / 2 - 240, 680);
    ctx.closePath();
    ctx.fill();
  }

  // Gold sparkle dust
  ctx.fillStyle = 'rgba(253, 224, 71, 0.65)';
  for (let i = 0; i < 42; i++) {
    const sx = (i * 197 + 83) % W;
    const sy = (i * 131 + 47) % 620;
    const sr = (i % 3) + 1.2;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Outer gold border frame
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, 28, 28, W - 56, H - 56, 36);
  ctx.stroke();

  // 3. Top Pill: SEASON X CHAMPIONS
  ctx.fillStyle = 'rgba(245, 158, 11, 0.2)';
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 2.5;
  drawRoundedRect(ctx, W / 2 - 220, 74, 440, 52, 26);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fde047';
  ctx.font = '800 24px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`★  SEASON ${seasonNum} CHAMPIONS  ★`, W / 2, 100);

  // 4. Golden Trophy Graphic
  drawTrophyGraphic(ctx, W / 2, 240, 1.3);

  // 5. Champion Logo Circle (CORS-safe image or fallback badge)
  const logoCx = W / 2;
  const logoCy = 445;
  const logoR = 76;
  const logoUrl = champ.logoUrl || (champ.logo?.type === 'upload' ? champ.logo.value : null);
  const logoImg = await loadCorsImage(logoUrl);

  ctx.save();
  ctx.beginPath();
  ctx.arc(logoCx, logoCy, logoR + 6, 0, Math.PI * 2);
  ctx.fillStyle = '#020617';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = primary;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(logoCx, logoCy, logoR, 0, Math.PI * 2);
  ctx.clip();
  if (logoImg) {
    ctx.drawImage(logoImg, logoCx - logoR, logoCy - logoR, logoR * 2, logoR * 2);
  } else {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(logoCx - logoR, logoCy - logoR, logoR * 2, logoR * 2);
    ctx.fillStyle = primary;
    ctx.font = '800 52px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label =
      champ.logo?.type === 'emoji' && champ.logo?.value
        ? champ.logo.value
        : champ.shortCode || String(champ.name || 'CH').slice(0, 3).toUpperCase();
    ctx.fillText(label, logoCx, logoCy + 4);
  }
  ctx.restore();

  // 6. Team Name & Motto
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 66px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const nameText = String(champ.name || 'CHAMPIONS').toUpperCase();
  ctx.fillText(nameText.length > 22 ? nameText.slice(0, 22) : nameText, W / 2, 578);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = 'italic 500 24px system-ui, -apple-system, sans-serif';
  ctx.fillText(`“${champ.motto || 'Built at the Auction. Crowned on the Field.'}”`, W / 2, 626);

  // 7. Final Result Banner
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.strokeStyle = `${primary}aa`;
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 74, 668, W - 148, 108, 22);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#34d399';
  ctx.font = '800 30px system-ui, -apple-system, sans-serif';
  ctx.fillText(champ.finalMargin || 'GRAND FINAL WINNERS', W / 2, 706);

  if (champ.finalScoreline) {
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 19px ui-monospace, SFMono-Regular, monospace';
    const sc = champ.finalScoreline;
    ctx.fillText(sc.length > 68 ? sc.slice(0, 68) + '…' : sc, W / 2, 746);
  }

  // 8. Captain & Player of the Final Callout Cards
  const cardW = (W - 172) / 2;
  const drawCallout = (x, label, title, sub, accent) => {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, x, 804, cardW, 104, 20);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.font = '800 17px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(label, x + 24, 836);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 26px system-ui, sans-serif';
    ctx.fillText(String(title || '—').slice(0, 22), x + 24, 868);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 16px system-ui, sans-serif';
    ctx.fillText(String(sub || '').slice(0, 32), x + 24, 892);
  };

  drawCallout(74, 'WINNING CAPTAIN (C)', champ.captainName || 'Skipper', champ.name || '', '#fbbf24');
  drawCallout(
    74 + cardW + 24,
    'PLAYER OF THE FINAL',
    potf?.name || 'Match Hero',
    potf?.statsText ? String(potf.statsText).slice(0, 30) : 'Final MVP',
    '#38bdf8'
  );

  // 9. Winning Playing XI Grid
  ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.3)';
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, 74, 932, W - 148, 322, 24);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fbbf24';
  ctx.font = '800 18px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('WINNING PLAYING XI', W / 2, 966);

  const xi = Array.isArray(champ.playingXI) ? champ.playingXI.slice(0, 11) : [];
  ctx.textAlign = 'left';
  xi.forEach((p, idx) => {
    const col = idx < 6 ? 0 : 1;
    const row = idx < 6 ? idx : idx - 6;
    const px = col === 0 ? 114 : W / 2 + 24;
    const py = 1006 + row * 38;
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 18px ui-monospace, monospace';
    ctx.fillText(`${String(idx + 1).padStart(2, '0')}.`, px, py);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 21px system-ui, sans-serif';
    const label = `${p.name}${p.isCaptain ? ' (C)' : ''}`;
    ctx.fillText(label.slice(0, 24), px + 42, py);
  });

  // 10. Footer Brand Watermark
  ctx.fillStyle = 'rgba(148, 163, 184, 0.75)';
  ctx.font = '700 17px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('IPL AUCTION & CRICKET LEAGUE  •  OFFICIAL CHAMPION POSTER', W / 2, 1292);

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png', 0.96);
  });
}

export async function downloadChampionPoster(summary) {
  const blob = await renderChampionPosterBlob(summary);
  if (!blob) return false;
  const safeName = String(summary?.champion?.shortCode || summary?.champion?.name || 'champions')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-');
  const fileName = `season-${summary?.seasonNumber || 1}-${safeName}-champions.png`;

  // Mobile native share (WhatsApp / Instagram) when supported
  if (typeof navigator !== 'undefined' && navigator.canShare) {
    try {
      const file = new File([blob], fileName, { type: 'image/png' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `Season ${summary?.seasonNumber || 1} Champions!`,
          text: `${summary?.champion?.name} are crowned Champions!`,
          files: [file]
        });
        return true;
      }
    } catch (err) {
      if (err?.name === 'AbortError') return false;
      // Fall back silently to direct download
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
