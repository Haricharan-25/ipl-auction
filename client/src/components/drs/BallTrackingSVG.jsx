import React, { useEffect, useState } from 'react';

function verdictColor(val) {
  if (val === 'OUTSIDE_LEG' || val === 'OUTSIDE' || val === 'OUTSIDE_OFF' || val === 'MISSING') {
    return '#22C55E';
  }
  if (val === 'UMPIRES_CALL') return '#F59E0B';
  return '#EF4444';
}

function formatCode(val = '') {
  return String(val)
    .replace(/_/g, ' ')
    .replace('UMPIRES CALL', "UMPIRE'S CALL");
}

function TelemetryCard({ label, value, lockAtMs, elapsedMs }) {
  const [locked, setLocked] = useState(() => elapsedMs >= lockAtMs);

  useEffect(() => {
    if (elapsedMs >= lockAtMs) {
      setLocked(true);
      return;
    }
    setLocked(false);
    const tid = setTimeout(() => setLocked(true), Math.max(0, lockAtMs - elapsedMs));
    return () => clearTimeout(tid);
  }, [lockAtMs, elapsedMs, value]);

  const accent = locked ? verdictColor(value) : '#38BDF8';
  const seekDelay = { animationDelay: `${lockAtMs - elapsedMs}ms` };

  return (
    <div className="drs-telemetry-card mb-1.5 sm:mb-2">
      <div
        className="rounded-lg border px-2.5 py-1.5 sm:py-2 bg-slate-950/92 shadow-lg"
        style={{ borderColor: accent }}
      >
        <div className="text-[8px] sm:text-[9px] font-black uppercase tracking-widest text-slate-400 leading-none">
          {label}
        </div>
        {locked ? (
          <div
            className="drs-telemetry-front text-[10px] sm:text-[13px] font-black uppercase tracking-wide mt-0.5 leading-tight"
            style={{ color: accent, ...seekDelay }}
          >
            {formatCode(value)}
          </div>
        ) : (
          <div className="text-[10px] sm:text-[12px] font-bold uppercase tracking-wider text-sky-300 mt-0.5 leading-tight animate-pulse">
            CHECKING...
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * 6-Layer Hawk-Eye LBW Broadcast SVG (`viewBox="0 0 800 450"`) + Left Telemetry HUD Stack.
 */
export function BallTrackingSVG({ drsData, elapsedMs = 0 }) {
  const seekDelay = (startMs) => ({ animationDelay: `${startMs - elapsedMs}ms` });

  const lbw = drsData?.lbw || {
    pitching: drsData?.pitching || 'IN_LINE',
    impact: drsData?.impact || 'IN_LINE',
    wickets: drsData?.wickets || 'HITTING'
  };
  const speedKmh = Number(drsData?.speedKmh ?? 141.4).toFixed(1);
  const seamDeg = Number(drsData?.seamDeg ?? 0.8).toFixed(1);

  // Exact deterministic coordinates from spec
  const pitchX = lbw.pitching === 'OUTSIDE_LEG' ? 335 : lbw.pitching === 'OUTSIDE_OFF' ? 458 : 400;
  const pitchY = 265;
  const impactX = lbw.impact === 'UMPIRES_CALL' ? 362 : lbw.impact === 'OUTSIDE' ? 468 : 400;
  const impactY = 330;
  const stumpX = lbw.wickets === 'MISSING' ? 465 : lbw.wickets === 'UMPIRES_CALL' ? 360 : 398;
  const stumpY = lbw.wickets === 'MISSING' ? 255 : lbw.wickets === 'UMPIRES_CALL' ? 282 : 325;

  const actualD = `M 385 155 Q ${(385 + pitchX) / 2} 215 ${pitchX} ${pitchY} Q ${(pitchX + impactX) / 2} 298 ${impactX} ${impactY}`;
  const projectedD = `M ${impactX} ${impactY} Q ${(impactX + stumpX) / 2} ${(impactY + stumpY) / 2 - 14} ${stumpX} ${stumpY}`;
  const endColor =
    lbw.wickets === 'MISSING' ? '#22C55E' : lbw.wickets === 'UMPIRES_CALL' ? '#F59E0B' : '#EF4444';

  return (
    <div className="relative w-full h-full">
      <svg
        viewBox="0 0 800 450"
        className="w-full h-full block"
        role="img"
        aria-label="Hawk-Eye LBW Ball Tracking"
      >
        <defs>
          <linearGradient id="btSkyGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0B1220" />
            <stop offset="100%" stopColor="#132A1E" />
          </linearGradient>
          <linearGradient id="btClayGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#C2A67E" />
            <stop offset="100%" stopColor="#9E8159" />
          </linearGradient>
          <radialGradient id="btFloodL" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(224,242,254,0.34)" />
            <stop offset="100%" stopColor="rgba(224,242,254,0)" />
          </radialGradient>
          <radialGradient id="btFloodR" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(224,242,254,0.34)" />
            <stop offset="100%" stopColor="rgba(224,242,254,0)" />
          </radialGradient>
          <filter id="btTargetGlow" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="5" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Layer 1: Stadium & Outfield */}
        <g id="layer-stadium">
          <rect x="0" y="0" width="800" height="450" fill="url(#btSkyGrad)" />
          <circle cx="120" cy="40" r="140" fill="url(#btFloodL)" />
          <circle cx="680" cy="40" r="140" fill="url(#btFloodR)" />
          <path d="M 0 158 Q 400 128 800 158 L 800 450 L 0 450 Z" fill="#0F291E" />
          <line x1="0" y1="145" x2="800" y2="145" stroke="rgba(148,163,184,0.18)" strokeWidth="1.5" />
        </g>

        {/* Layer 2: Perspective Pitch */}
        <g id="layer-pitch">
          <polygon
            points="345,145 455,145 640,440 160,440"
            fill="url(#btClayGrad)"
            stroke="rgba(255,255,255,0.28)"
            strokeWidth="1.5"
          />
          <line x1="352" y1="160" x2="448" y2="160" stroke="rgba(255,255,255,0.72)" strokeWidth="2" />
          <line x1="210" y1="355" x2="590" y2="355" stroke="rgba(255,255,255,0.85)" strokeWidth="3" />
        </g>

        {/* Layer 3: Stump-to-Stump Mat */}
        <g id="layer-stump-mat">
          <polygon
            points="384,145 416,145 442,385 358,385"
            fill="rgba(56,189,248,0.22)"
            stroke="#38BDF8"
            strokeWidth="1.5"
            strokeDasharray="4 4"
          />
        </g>

        {/* Layer 4: 3D-Illusion Stumps & Bails */}
        <g id="layer-stumps">
          {/* Wireframe hitbox behind stumps */}
          <rect
            x="362"
            y="273"
            width="76"
            height="112"
            fill="rgba(56,189,248,0.06)"
            stroke="rgba(56,189,248,0.4)"
            strokeWidth="1.2"
            strokeDasharray="3 3"
          />
          {/* Ground drop-shadows */}
          {[368, 400, 432].map((sx) => (
            <ellipse key={sx} cx={sx} cy="385" rx="7" ry="2.5" fill="rgba(2,6,23,0.45)" />
          ))}
          {/* Three metallic poles */}
          {[364, 396, 428].map((sx) => (
            <rect key={sx} x={sx} y="275" width="8" height="110" rx="3" fill="#E2E8F0" stroke="#64748B" strokeWidth="1" />
          ))}
          {/* Two bails */}
          <rect x="366" y="271" width="30" height="4" rx="2" fill="#F59E0B" />
          <rect x="404" y="271" width="30" height="4" rx="2" fill="#F59E0B" />
        </g>

        {/* Layer 5: Deterministic Two-Stage Ball Path */}
        <g id="layer-ball-path">
          {/* Actual Path (600ms, 900ms) */}
          <path
            d={actualD}
            pathLength="100"
            fill="none"
            stroke="#EF4444"
            strokeWidth="6"
            strokeLinecap="round"
            className="drs-actual-path"
            style={seekDelay(600)}
          />
          <path
            d={actualD}
            pathLength="100"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2"
            strokeLinecap="round"
            className="drs-actual-path"
            style={seekDelay(600)}
          />

          {/* Bounce Ripple (950ms, 650ms) */}
          <circle
            cx={pitchX}
            cy={pitchY}
            r="4"
            fill="none"
            stroke="#38BDF8"
            className="drs-bounce-ripple"
            style={seekDelay(950)}
          />

          {/* Impact Ring (1500ms) */}
          <circle
            cx={impactX}
            cy={impactY}
            r="10"
            fill="rgba(245,158,11,0.3)"
            stroke="#FBBF24"
            strokeWidth="2.5"
            className="drs-impact-pulse"
            style={seekDelay(1500)}
          />

          {/* Projected Path (1700ms, 1400ms) */}
          <path
            d={projectedD}
            pathLength="100"
            fill="none"
            stroke="#F87171"
            strokeWidth="7"
            strokeDasharray="10 6"
            strokeLinecap="round"
            className="drs-projected-path"
            style={seekDelay(1700)}
          />

          {/* Glowing Final Target Disc (3050ms) */}
          <g className="drs-stamp-pop" style={seekDelay(3050)} filter="url(#btTargetGlow)">
            <circle cx={stumpX} cy={stumpY} r="11" fill={endColor} stroke="#FFFFFF" strokeWidth="2.5" />
          </g>
        </g>

        {/* Layer 6: Bottom-Right Speed & Seam Monospace Telemetry */}
        <g id="layer-speed-hud">
          <rect
            x="536"
            y="404"
            width="240"
            height="28"
            rx="6"
            fill="rgba(7,11,20,0.88)"
            stroke="rgba(56,189,248,0.45)"
            strokeWidth="1.2"
          />
          <text
            x="656"
            y="422"
            textAnchor="middle"
            fill="#E2E8F0"
            fontSize="11.5"
            fontWeight="800"
            fontFamily="monospace"
            letterSpacing="0.6"
          >
            SPEED: {speedKmh} KM/H · SEAM: {seamDeg}°
          </text>
        </g>
      </svg>

      {/* Left Telemetry HUD Stack (HTML overlay for crisp responsive 3D flip) */}
      <div className="drs-telemetry-stack">
        <TelemetryCard label="PITCHING" value={lbw.pitching} lockAtMs={1200} elapsedMs={elapsedMs} />
        <TelemetryCard label="IMPACT" value={lbw.impact} lockAtMs={1900} elapsedMs={elapsedMs} />
        <TelemetryCard label="WICKETS" value={lbw.wickets} lockAtMs={3100} elapsedMs={elapsedMs} />
      </div>
    </div>
  );
}
