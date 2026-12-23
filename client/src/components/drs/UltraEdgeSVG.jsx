import React, { useEffect, useState } from 'react';

/**
 * Split-Screen High-Speed Camera + 32-pt UltraEdge Oscilloscope (`viewBox="0 0 800 450"`).
 * Uses `seekDelay(startMs)` and rAF frame counter locked to server `revealStartTs`.
 */
export function UltraEdgeSVG({ drsData, elapsedMs = 0, revealStartTs = null }) {
  const [frameNo, setFrameNo] = useState(() =>
    Math.min(30, Math.max(1, Math.floor((elapsedMs / 3500) * 30) + 1))
  );

  useEffect(() => {
    const baseStart = revealStartTs ?? Date.now() - elapsedMs;
    let rafId = 0;
    const loop = () => {
      const nowElapsed = Math.max(0, Date.now() - baseStart);
      const f = Math.min(30, Math.max(1, Math.floor((nowElapsed / 3500) * 30) + 1));
      setFrameNo(f);
      if (nowElapsed < 4000) {
        rafId = requestAnimationFrame(loop);
      }
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [revealStartTs, elapsedMs]);

  const seekDelay = (startMs) => ({ animationDelay: `${startMs - elapsedMs}ms` });

  const ultra = drsData?.ultraEdge || {
    spikeDetected: Boolean(drsData?.ultraEdgeSpike),
    waveform: drsData?.waveform || []
  };
  const spikeDetected = Boolean(ultra.spikeDetected);

  // Build waveform polyline spanning x="24..776" centered at y="368"
  const rawWave =
    Array.isArray(ultra.waveform) && ultra.waveform.length >= 16
      ? ultra.waveform
      : Array.from({ length: 32 }, (_, i) =>
          spikeDetected && i >= 16 && i <= 21
            ? [46, -42, 34, -22, 11, -5][i - 16]
            : Math.round(Math.sin(i * 1.4) * 2)
        );
  const maxAbs = Math.max(1, ...rawWave.map((v) => Math.abs(Number(v) || 0)));
  const ampScale = spikeDetected ? 48 / maxAbs : Math.min(3, 6 / maxAbs);
  const pts = rawWave
    .map((v, i) => {
      const x = Math.round(24 + (i / (rawWave.length - 1)) * 752);
      const y = Math.round(368 - (Number(v) || 0) * ampScale);
      return `${x},${y}`;
    })
    .join(' ');

  return (
    <svg
      viewBox="0 0 800 450"
      className="w-full h-full block"
      role="img"
      aria-label="UltraEdge High-Speed Bat Pass and Oscilloscope"
    >
      <defs>
        <filter id="ueBlurGlow" x="-10%" y="-30%" width="120%" height="160%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
        <linearGradient id="ueBatWood" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#B08959" />
          <stop offset="50%" stopColor="#E6C999" />
          <stop offset="100%" stopColor="#9E774B" />
        </linearGradient>
        <radialGradient id="ueBallGrad" cx="35%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#FB7185" />
          <stop offset="70%" stopColor="#DC2626" />
          <stop offset="100%" stopColor="#7F1D1D" />
        </radialGradient>
      </defs>

      {/* Backdrop */}
      <rect x="0" y="0" width="800" height="450" fill="#070B14" />

      {/* 1. Top High-Speed Viewport (y: 44..274) */}
      <g id="ultra-viewport">
        <rect x="0" y="44" width="800" height="230" fill="#0A0F1A" />
        {/* Corner camera reticles */}
        <g stroke="rgba(56,189,248,0.55)" strokeWidth="2" fill="none">
          <path d="M 24 80 L 24 62 L 42 62" />
          <path d="M 776 80 L 776 62 L 758 62" />
          <path d="M 24 238 L 24 256 L 42 256" />
          <path d="M 776 238 L 776 256 L 758 256" />
        </g>

        {/* 1000 FPS pill */}
        <rect x="34" y="68" width="154" height="24" rx="5" fill="rgba(15,23,42,0.9)" stroke="rgba(56,189,248,0.55)" />
        <text x="111" y="84" textAnchor="middle" fill="#7DD3FC" fontSize="10.5" fontWeight="800" fontFamily="monospace">
          1000 FPS · HIGH SPEED
        </text>

        {/* Centered Angled Cricket Bat (rotate(8 400 165)) */}
        <g transform="rotate(8 400 165)">
          {/* Handle */}
          <rect x="394" y="72" width="12" height="54" rx="3" fill="#1E293B" stroke="#64748B" strokeWidth="1.2" />
          {/* Blade */}
          <rect x="380" y="122" width="40" height="130" rx="6" fill="url(#ueBatWood)" stroke="#78350F" strokeWidth="1.5" />
          {/* Highlighted Outer Edge */}
          <rect x="415" y="124" width="5" height="126" rx="2" fill="#FEF3C7" opacity="0.78" />
        </g>

        {/* Animated Red Leather Ball crossing bat edge at x=400 (t=1950ms) */}
        <g className="drs-ultra-ball" style={seekDelay(600)}>
          <circle cx="150" cy="195" r="14" fill="url(#ueBallGrad)" stroke="#FDA4AF" strokeWidth="1.2" />
          <path d="M 140 189 Q 150 195 160 201" fill="none" stroke="#FFFFFF" strokeWidth="1.4" strokeDasharray="3 2" />
        </g>

        {/* Contact Spark Flash if spikeDetected */}
        {spikeDetected && (
          <g className="drs-edge-spark" style={seekDelay(1920)}>
            <circle cx="400" cy="195" r="18" fill="rgba(56,189,248,0.28)" stroke="#FFFFFF" strokeWidth="2" />
            <path
              d="M 400 172 L 404 191 L 422 195 L 404 199 L 400 218 L 396 199 L 378 195 L 396 191 Z"
              fill="#67E8F9"
            />
          </g>
        )}
      </g>

      {/* 2. Center Sync Divider Bar (y=274, height=24) */}
      <g id="ultra-divider">
        <rect x="0" y="274" width="800" height="24" fill="#0F172A" stroke="rgba(56,189,248,0.35)" strokeWidth="1" />
        <text x="24" y="290" fill="#4ADE80" fontSize="10.5" fontWeight="800" fontFamily="monospace">
          AUDIO SYNC: LOCKED
        </text>
        <text x="400" y="290" textAnchor="middle" fill="#FDE68A" fontSize="11" fontWeight="800" fontFamily="monospace">
          FRAME: {String(frameNo).padStart(2, '0')} / 30
        </text>
        <text x="776" y="290" textAnchor="end" fill="#94A3B8" fontSize="10.5" fontWeight="800" fontFamily="monospace">
          MIC: STUMP CH-01
        </text>
      </g>

      {/* 3. Bottom Oscilloscope Monitor (x=24, y=306, width=752, height=124) */}
      <g id="ultra-oscilloscope">
        <rect x="24" y="306" width="752" height="124" rx="8" fill="#040B07" stroke="rgba(74,222,128,0.45)" strokeWidth="1.5" />

        {/* Subtle grid */}
        {[337, 368, 399].map((gy) => (
          <line
            key={gy}
            x1="24"
            y1={gy}
            x2="776"
            y2={gy}
            stroke={gy === 368 ? 'rgba(74,222,128,0.3)' : 'rgba(74,222,128,0.12)'}
            strokeWidth={gy === 368 ? 1.3 : 1}
          />
        ))}
        {[148, 274, 400, 526, 652].map((gx) => (
          <line key={gx} x1={gx} y1="306" x2={gx} y2="430" stroke="rgba(74,222,128,0.12)" strokeWidth="1" />
        ))}

        {/* Clipped Double Waveform */}
        <g className="ultra-waveform-group" style={seekDelay(600)}>
          <polyline
            points={pts}
            fill="none"
            stroke="#22C55E"
            strokeWidth="6"
            strokeLinejoin="round"
            strokeLinecap="round"
            opacity="0.35"
            filter="url(#ueBlurGlow)"
          />
          <polyline
            points={pts}
            fill="none"
            stroke="#86EFAC"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </g>

        {/* Synced Vertical Red Playhead */}
        <line
          x1="24"
          y1="306"
          x2="24"
          y2="430"
          stroke="#EF4444"
          strokeWidth="2.2"
          className="drs-ultra-playhead"
          style={seekDelay(600)}
        />

        {/* Callout Stamp at 2400ms */}
        {spikeDetected ? (
          <g className="drs-stamp-pop" style={seekDelay(2400)}>
            <rect
              x="375"
              y="314"
              width="60"
              height="108"
              rx="4"
              fill="rgba(239,68,68,0.1)"
              stroke="#EF4444"
              strokeWidth="1.5"
              strokeDasharray="4 3"
            />
            <rect x="442" y="316" width="166" height="22" rx="4" fill="#7F1D1D" stroke="#F59E0B" strokeWidth="1.2" />
            <text x="525" y="331" textAnchor="middle" fill="#FEF08A" fontSize="10" fontWeight="900">
              ▲ SPIKE AT BAT PASS
            </text>
          </g>
        ) : (
          <g className="drs-stamp-pop" style={seekDelay(2400)}>
            <rect x="255" y="316" width="290" height="24" rx="5" fill="#065F46" stroke="#22C55E" strokeWidth="1.4" />
            <text x="400" y="332" textAnchor="middle" fill="#A7F3D0" fontSize="10.5" fontWeight="900" letterSpacing="0.8">
              NO SPIKE DETECTED — FLAT LINE
            </text>
          </g>
        )}
      </g>
    </svg>
  );
}
