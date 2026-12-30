import React, { useEffect, useState } from 'react';
import { ShieldAlert, Radio } from 'lucide-react';

function StatusBar({ label, value, visible = true }) {
  if (!visible) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-2.5 py-2 text-center opacity-50">
        <div className="text-[9px] font-bold uppercase tracking-widest text-slate-500">{label}</div>
        <div className="text-[11px] font-extrabold uppercase tracking-wide mt-0.5 text-slate-500">
          ---
        </div>
      </div>
    );
  }
  const isNotOut = value === 'MISSING' || value === 'OUTSIDE_OFF' || value === 'OUTSIDE_LEG';
  const isUmpiresCall = value === 'UMPIRES_CALL';
  const bg = isNotOut
    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
    : isUmpiresCall
    ? 'bg-amber-500/20 border-amber-400 text-amber-300'
    : 'bg-rose-500/25 border-rose-400 text-rose-200';

  const display = String(value || '')
    .replace(/_/g, ' ')
    .replace('UMPIRES CALL', "UMPIRE'S CALL");

  return (
    <div className={`rounded-xl border px-2.5 py-2 text-center transition-all duration-300 ${bg}`}>
      <div className="text-[9px] font-bold uppercase tracking-widest opacity-80">{label}</div>
      <div className="text-[11px] font-extrabold uppercase tracking-wide mt-0.5">{display}</div>
    </div>
  );
}

/**
 * 5-Second (5000ms) Synchronized Third Umpire Broadcast Overlay
 * - 0.0s–1.5s: THIRD UMPIRE CHECKING...
 * - 1.5s–3.8s: LBW Ball-Tracking SVG (PITCHING -> IMPACT -> WICKETS) or 24-pt UltraEdge waveform SVG
 * - 3.8s–5.0s: Giant Screen Verdict Flash (OUT / NOT OUT / UMPIRE'S CALL)
 */
export function DrsOverlay({ drsState, clockOffset = 0 }) {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (!drsState?.drs) return;
    const total = Number(drsState.durationMs) || 5000;
    const endsAt = drsState.drsRevealEndsAt || drsState.drs?.drsRevealEndsAt || null;
    const startTs = endsAt ? endsAt - total : Date.now() + clockOffset;

    const tick = () => {
      const now = Date.now() + clockOffset;
      setElapsedMs(Math.max(0, Math.min(total, now - startTs)));
    };
    tick();
    const id = setInterval(tick, 60);
    return () => clearInterval(id);
  }, [drsState?.drs?.id, drsState?.durationMs, drsState?.drsRevealEndsAt, clockOffset]);

  if (!drsState?.drs) return null;
  const drs = drsState.drs;
  const total = Number(drsState.durationMs) || 5000;
  const scale = total / 5000;
  const isChecking = elapsedMs < 1500 * scale;
  const isVerdict = elapsedMs >= 3800 * scale;

  const showPitching = elapsedMs >= 1600 * scale;
  const showImpact = elapsedMs >= 2300 * scale;
  const showWickets = elapsedMs >= 3000 * scale;

  const isLbw = drs.reviewType === 'LBW';
  const ultraEdgeOnly = Boolean(drs.ultraEdgeOnly) || !isLbw;
  const skipBallTracking = Boolean(drs.skipBallTracking);
  const rawVerdict = drs.finalVerdict || drs.verdict || 'OUT';
  const verdict =
    (ultraEdgeOnly || skipBallTracking) && rawVerdict === 'UMPIRES_CALL'
      ? drs.ultraEdgeSpike && ultraEdgeOnly
        ? 'OUT'
        : 'NOT_OUT'
      : rawVerdict;
  const isNotOut = verdict === 'NOT_OUT';
  const isUmpiresCall = !ultraEdgeOnly && !skipBallTracking && verdict === 'UMPIRES_CALL';

  const verdictStyle = isNotOut
    ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200 shadow-[0_0_32px_rgba(16,185,129,0.5)]'
    : isUmpiresCall
    ? 'bg-amber-500/25 border-amber-400 text-amber-200 shadow-[0_0_32px_rgba(245,158,11,0.45)]'
    : 'bg-rose-500/30 border-rose-400 text-rose-100 shadow-[0_0_32px_rgba(244,63,94,0.5)]';

  const verdictText = isNotOut
    ? 'NOT OUT'
    : isUmpiresCall
    ? "UMPIRE'S CALL"
    : 'OUT';

  const traj = drs.trajectory || {
    startX: 18,
    startY: 44,
    bounceX: 116,
    bounceY: 82,
    impactX: 162,
    impactY: 66,
    endX: drs.wickets === 'MISSING' ? 290 : drs.wickets === 'UMPIRES_CALL' ? 255 : 244,
    endY: drs.wickets === 'MISSING' ? 20 : drs.wickets === 'UMPIRES_CALL' ? 50 : 66
  };

  // Build 24-point oscilloscope SVG polyline from server waveform (or fallback)
  const wave = Array.isArray(drs.waveform) && drs.waveform.length === 24
    ? drs.waveform
    : Array.from({ length: 24 }, (_, i) =>
        drs.ultraEdgeSpike && i >= 10 && i <= 13 ? (i === 11 ? 0.95 : -0.85) : Math.sin(i) * 0.06
      );
  const wavePts = wave
    .map((v, i) => {
      const x = Math.round((i / 23) * 320);
      const y = Math.round(42 - v * 32);
      return `${x},${y}`;
    })
    .join(' ');

  const retainText =
    drs.reviewOutcome === 'OVERTURNED'
      ? 'Decision Overturned • Review Retained'
      : drs.reviewOutcome === 'UMPIRES_CALL'
      ? `On-field call (${drs.onFieldDecision || 'OUT'}) stands • Review Retained`
      : isNotOut
      ? 'Not Out • Review Retained'
      : 'Decision Upheld • Review Lost';

  return (
    <div
      className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-[3px]"
      role="status"
      aria-live="assertive"
    >
      <div className="w-full max-w-md rounded-3xl border-2 border-cyan-400/80 bg-slate-950/95 shadow-[0_0_55px_rgba(6,182,212,0.35)] p-4 sm:p-5 space-y-3.5">
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-500/20 border border-cyan-400/60 text-cyan-300 text-[10px] font-extrabold uppercase tracking-widest animate-pulse">
              {isChecking ? <Radio className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
              {isChecking ? 'Third Umpire Checking…' : 'DRS Official Review'}
            </span>
            <span className="text-[11px] font-bold uppercase text-slate-300">
              {isLbw ? 'Ball Tracking (LBW)' : 'UltraEdge (Caught Behind)'}
            </span>
          </div>
          <span className="text-[11px] font-mono font-bold text-slate-400 tabular-nums">
            {drs.overBall}
          </span>
        </div>

        {/* Matchup */}
        <div className="flex items-center justify-between text-xs bg-slate-900/90 border border-slate-800 rounded-xl px-3 py-2">
          <div>
            <div className="text-[10px] text-slate-400 uppercase font-bold">Batter</div>
            <div className="font-bold text-white">{drs.batterName}</div>
          </div>
          <div className="text-center">
            <div className="text-[9px] text-amber-300 uppercase font-bold">On-Field</div>
            <div className="text-[11px] font-extrabold text-white">
              {(drs.onFieldDecision || 'OUT').replace('_', ' ')}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[10px] text-slate-400 uppercase font-bold">Bowler</div>
            <div className="font-bold text-cyan-300">{drs.bowlerName}</div>
          </div>
        </div>

        {/* Animated SVG Graphic */}
        {isLbw ? (
          <div className="space-y-2.5">
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-2 overflow-hidden">
              <svg viewBox="0 0 320 112" className="w-full h-28">
                {/* 3D-Perspective Pitch Strip */}
                <polygon points="10,92 310,92 276,74 44,74" fill="#1e293b" stroke="#475569" strokeWidth="1" />
                {/* Stumps & Bails */}
                <g stroke="#e2e8f0" strokeWidth="3.5" strokeLinecap="round">
                  <line x1="238" y1="88" x2="238" y2="30" />
                  <line x1="248" y1="88" x2="248" y2="30" />
                  <line x1="258" y1="88" x2="258" y2="30" />
                </g>
                <g stroke="#f59e0b" strokeWidth="3" strokeLinecap="round">
                  <line x1="236" y1="28" x2="247" y2="28" />
                  <line x1="249" y1="28" x2="260" y2="28" />
                </g>
                {/* Animated Trajectory Curve */}
                {!isChecking && (
                  <>
                    <path
                      d={`M ${traj.startX} ${traj.startY} Q ${traj.bounceX} ${traj.bounceY}, ${traj.impactX} ${traj.impactY} T ${traj.endX} ${traj.endY}`}
                      fill="none"
                      stroke={isNotOut ? '#10b981' : isUmpiresCall ? '#f59e0b' : '#f43f5e'}
                      strokeWidth="4"
                      strokeDasharray="360"
                      strokeDashoffset="0"
                    >
                      <animate attributeName="stroke-dashoffset" from="360" to="0" dur="1.4s" fill="freeze" />
                    </path>
                    <circle cx={traj.bounceX} cy={traj.bounceY - 3} r="5" fill="#38bdf8" />
                    {showImpact && <circle cx={traj.impactX} cy={traj.impactY} r="5" fill="#f59e0b" />}
                    {showWickets && (
                      <circle
                        cx={traj.endX}
                        cy={traj.endY}
                        r="6.5"
                        fill={isNotOut ? '#10b981' : isUmpiresCall ? '#f59e0b' : '#f43f5e'}
                      />
                    )}
                  </>
                )}
              </svg>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <StatusBar label="Pitching" value={drs.pitching} visible={showPitching} />
              <StatusBar label="Impact" value={drs.impact} visible={showImpact} />
              <StatusBar label="Wickets" value={drs.wickets} visible={showWickets} />
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-3 space-y-2">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-widest text-slate-400">
              <span>UltraEdge 24-pt Oscilloscope</span>
              <span className={isChecking ? 'text-cyan-300' : drs.ultraEdgeSpike ? 'text-rose-300' : 'text-emerald-300'}>
                {isChecking
                  ? 'SCRUBBING BAT FRAME…'
                  : drs.ultraEdgeSpike
                  ? 'SPIKE DETECTED'
                  : 'FLATLINE — NO EDGE'}
              </span>
            </div>
            <svg viewBox="0 0 320 84" className="w-full h-24">
              <line x1="0" y1="42" x2="320" y2="42" stroke="#1e293b" strokeWidth="1.2" />
              <rect x="148" y="6" width="24" height="72" rx="4" fill="rgba(34,211,238,0.08)" stroke="#22d3ee" strokeDasharray="3 3" strokeWidth="1" />
              <polyline
                fill="none"
                stroke={isChecking ? '#38bdf8' : drs.ultraEdgeSpike ? '#f43f5e' : '#34d399'}
                strokeWidth="3"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={wavePts}
                strokeDasharray="480"
                strokeDashoffset="0"
              >
                <animate attributeName="stroke-dashoffset" from="480" to="0" dur="1.6s" fill="freeze" />
              </polyline>
            </svg>
          </div>
        )}

        {/* Giant Screen Verdict Flash */}
        <div
          className={`rounded-2xl border-2 py-3 px-4 text-center transition-all duration-300 ${
            isVerdict
              ? `${verdictStyle} scale-100 opacity-100`
              : 'bg-slate-900 border-slate-700 text-slate-400 scale-95 opacity-90'
          }`}
        >
          <div className="font-display text-2xl sm:text-3xl font-extrabold uppercase tracking-wider">
            {isVerdict
              ? verdictText
              : isChecking
              ? 'THIRD UMPIRE CHECKING…'
              : 'DECISION PENDING…'}
          </div>
          {isVerdict && (
            <div className="text-[11px] font-semibold mt-0.5 opacity-95">
              {retainText} • Reviews left: {drs.reviewsRemaining ?? 0}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
