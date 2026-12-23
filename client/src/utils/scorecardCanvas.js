const PERSONALITY_EMOJI = {
  AGGRESSIVE: '🔥',
  COOL: '❄️',
  CALCULATED: '🧠'
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function truncateText(ctx, text, maxW) {
  const s = String(text || '');
  if (ctx.measureText(s).width <= maxW) return s;
  let out = s;
  while (out.length > 3 && ctx.measureText(out + '…').width > maxW) {
    out = out.slice(0, -1);
  }
  return out + '…';
}

export function downloadScorecardPng(match) {
  if (!match || typeof document === 'undefined') return;

  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Stadium Broadcast Background Gradient
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0f172a');
  bg.addColorStop(0.5, '#090d1a');
  bg.addColorStop(1, '#020617');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle top glow bar
  const topGlow = ctx.createLinearGradient(0, 0, W, 0);
  topGlow.addColorStop(0, match.teamA?.color || '#f59e0b');
  topGlow.addColorStop(0.5, '#fbbf24');
  topGlow.addColorStop(1, match.teamB?.color || '#38bdf8');
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, W, 12);

  // Header Badge
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('IPL AUCTION LEAGUE • OFFICIAL MATCH SCORECARD', W / 2, 74);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 46px system-ui, -apple-system, sans-serif';
  ctx.fillText(truncateText(ctx, match.title || 'T20 Match Summary', 940), W / 2, 134);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 24px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    truncateText(ctx, `📍 ${match.venueName || match.pitchLabel || 'IPL Stadium'}`, 940),
    W / 2,
    176
  );

  // Toss summary
  if (match.toss?.bannerText) {
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 20px system-ui, -apple-system, sans-serif';
    ctx.fillText(truncateText(ctx, match.toss.bannerText, 920), W / 2, 212);
  }

  // Final Result Banner
  roundRect(ctx, 70, 240, W - 140, 84, 20);
  ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.65)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = '#6ee7b7';
  ctx.font = 'bold 30px system-ui, -apple-system, sans-serif';
  ctx.fillText(truncateText(ctx, match.resultText || 'MATCH COMPLETE', 890), W / 2, 293);

  // Draw Both Innings Cards
  const drawInningsCard = (inn, yStart) => {
    if (!inn) return;
    roundRect(ctx, 70, yStart, W - 140, 270, 24);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.fill();
    ctx.strokeStyle = inn.teamColor || '#334155';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 32px system-ui, -apple-system, sans-serif';
    ctx.fillText(truncateText(ctx, inn.teamName, 540), 106, yStart + 54);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 40px monospace';
    ctx.fillText(`${inn.runs}/${inn.wickets} (${inn.overs})`, W - 106, yStart + 56);

    // Divider
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(106, yStart + 76);
    ctx.lineTo(W - 106, yStart + 76);
    ctx.stroke();

    // Top 2 Batters (left column)
    ctx.textAlign = 'left';
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 18px system-ui, -apple-system, sans-serif';
    ctx.fillText('TOP BATTERS', 106, yStart + 112);

    const topBats = [...(inn.battingCard || [])]
      .sort((a, b) => b.runs - a.runs || a.balls - b.balls)
      .slice(0, 2);
    topBats.forEach((b, idx) => {
      const y = yStart + 154 + idx * 50;
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 23px system-ui, -apple-system, sans-serif';
      ctx.fillText(truncateText(ctx, b.name, 260), 106, y);
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 23px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${b.runs} (${b.balls})`, 510, y);
      ctx.textAlign = 'left';
    });

    // Top 2 Bowlers (right column)
    ctx.fillStyle = '#fb7185';
    ctx.font = 'bold 18px system-ui, -apple-system, sans-serif';
    ctx.fillText('TOP BOWLERS', 565, yStart + 112);

    const topBowls = [...(inn.bowlingCard || [])]
      .sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)
      .slice(0, 2);
    topBowls.forEach((bw, idx) => {
      const y = yStart + 154 + idx * 50;
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 23px system-ui, -apple-system, sans-serif';
      ctx.fillText(truncateText(ctx, bw.name, 250), 565, y);
      ctx.fillStyle = '#fda4af';
      ctx.font = 'bold 23px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${bw.wickets}/${bw.runsConceded} (${bw.overs})`, W - 106, y);
      ctx.textAlign = 'left';
    });
  };

  drawInningsCard(match.firstInnings, 360);
  drawInningsCard(match.secondInnings, 656);

  // Player of the Match Badge
  roundRect(ctx, 70, 956, W - 140, 108, 22);
  ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.6)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const pEmoji = PERSONALITY_EMOJI[match.mvpPlayer?.personality] || '🏆';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#fcd34d';
  ctx.font = 'bold 18px system-ui, -apple-system, sans-serif';
  ctx.fillText('PLAYER OF THE MATCH', 106, 996);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px system-ui, -apple-system, sans-serif';
  ctx.fillText(truncateText(ctx, `${pEmoji} ${match.mvp || 'TBD'}`, 860), 106, 1038);

  // Top 3 Turning Points Footer
  roundRect(ctx, 70, 1094, W - 140, 196, 22);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#a5b4fc';
  ctx.font = 'bold 18px system-ui, -apple-system, sans-serif';
  ctx.fillText('TOP TURNING POINTS', 106, 1132);

  const tps = (match.turningPoints || []).slice(0, 3);
  if (tps.length === 0) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 20px system-ui, -apple-system, sans-serif';
    ctx.fillText('Key moments generated live during T20 simulation.', 106, 1178);
  } else {
    tps.forEach((tp, idx) => {
      const y = 1174 + idx * 40;
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '600 20px system-ui, -apple-system, sans-serif';
      ctx.fillText(
        truncateText(ctx, `${idx + 1}. [${tp.overBall}] ${tp.title}`, 860),
        106,
        y
      );
    });
  }

  // Watermark
  ctx.textAlign = 'center';
  ctx.fillStyle = '#475569';
  ctx.font = '600 18px system-ui, -apple-system, sans-serif';
  ctx.fillText('Generated free client-side • IPL Mega Auction Web Game', W / 2, 1322);

  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  const safeName = (match.title || 'ipl-scorecard')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  link.download = `${safeName}.png`;
  link.href = dataUrl;
  link.click();
}
