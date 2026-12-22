import React, { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';

function StatusBar({ label, value }) {
  const isNotOut = value === 'MISSING' || value === 'OUTSIDE_OFF';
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

export function DrsOverlay({ drsState }) {
  const [stage, setStage] = useState('TRACKING'); // 'TRACKING' | 'VERDICT'

  useEffect(() => {
    if (!drsState?.drs) return;
    setStage('TRACKING');
    const delay = Math.max(450, Math.round((drsState.durationMs || 3000) * 0.55));
    const timer = setTimeout(() => setStage('VERDICT'), delay);
    return () => clearTimeout(timer);
  }, [drsState?.drs?.id, drsState?.durationMs]);

  if (!drsState?.drs) return null;
  const drs = drsState.drs;
  const isLbw = drs.reviewType === 'LBW';
  const isNotOut = drs.verdict === 'NOT_OUT';
  const isUmpiresCall = drs.verdict === 'UMPIRES_CALL';

  const verdictStyle = isNotOut
    ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200 shadow-[0_0_32px_rgba(16,185,129,0.45)]'
    : isUmpiresCall
    ? 'bg-amber-500/25 border-amber-400 text-amber-200 shadow-[0_0_32px_rgba(245,158,11,0.4)]'
    : 'bg-rose-500/30 border-rose-400 text-rose-100 shadow-[0_0_32px_rgba(244,63,94,0.45)]';

  const verdictText = isNotOut
    ? 'NOT OUT'
    : isUmpiresCall
    ? "UMPIRE'S CALL — OUT"
    : 'OUT';

  const pathEndY = drs.wickets === 'MISSING' ? 20 : drs.wickets === 'UMPIRES_CALL' ? 52 : 66;
  const pathEndX = drs.wickets === 'MISSING' ? 286 : drs.wickets === 'UMPIRES_CALL' ? 255 : 244;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-[2px]"
      role="status"
      aria-live="assertive"
    >
      <div className="w-full max-w-md rounded-3xl border border-cyan-400/70 bg-slate-950/95 shadow-[0_0_50px_rgba(6,182,212,0.3)] p-4 sm:p-5 space-y-3.5 animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-500/20 border border-cyan-400/60 text-cyan-300 text-[10px] font-extrabold uppercase tracking-widest animate-pulse">
              <ShieldAlert className="w-3.5 h-3.5" />
              DRS Review
            </span>
            <span className="text-[11px] font-bold uppercase text-slate-300">
              {isLbw ? 'Ball Tracking (LBW)' : 'UltraEdge (Caught Behind)'}
            </span>
          </div>
          <span className="text-[11px] font-mono font-bold text-slate-400 tabular-nums">
            {drs.overBall}
          </span>
        </div>

        {/* Player Matchup */}
        <div className="flex items-center justify-between text-xs bg-slate-900/90 border border-slate-800 rounded-xl px-3 py-2">
          <div>
            <div className="text-[10px] text-slate-400 uppercase font-bold">Batter</div>
            <div className="font-bold text-white">{drs.batterName}</div>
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
              <svg viewBox="0 0 320 110" className="w-full h-24">
                {/* Pitch surface */}
                <rect x="0" y="88" width="320" height="22" fill="#0f172a" />
                <line x1="0" y1="88" x2="320" y2="88" stroke="#334155" strokeWidth="1.5" />
                {/* Stumps & Bails */}
                <g stroke="#cbd5e1" strokeWidth="3.5" strokeLinecap="round">
                  <line x1="238" y1="88" x2="238" y2="34" />
                  <line x1="248" y1="88" x2="248" y2="34" />
                  <line x1="258" y1="88" x2="258" y2="34" />
                </g>
                <g stroke="#f59e0b" strokeWidth="3" strokeLinecap="round">
                  <line x1="236" y1="32" x2="247" y2="32" />
                  <line x1="249" y1="32" x2="260" y2="32" />
                </g>
                {/* Ball tracking arc */}
                <path
                  d={`M 18 46 Q 112 88, 152 72 T ${pathEndX} ${pathEndY}`}
                  fill="none"
                  stroke={isNotOut ? '#10b981' : isUmpiresCall ? '#f59e0b' : '#f43f5e'}
                  strokeWidth="4"
                  strokeDasharray="360"
                  strokeDashoffset="0"
                >
                  <animate
                    attributeName="stroke-dashoffset"
                    from="360"
                    to="0"
                    dur="0.85s"
                    fill="freeze"
                  />
                </path>
                {/* Pitching bounce point */}
                <circle cx="116" cy="80" r="5" fill="#38bdf8" opacity="0.95" />
                {/* Ball end point */}
                <circle
                  cx={pathEndX}
                  cy={pathEndY}
                  r="6"
                  fill={isNotOut ? '#10b981' : isUmpiresCall ? '#f59e0b' : '#f43f5e'}
                />
              </svg>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <StatusBar label="Pitching" value={drs.pitching} />
              <StatusBar label="Impact" value={drs.impact} />
              <StatusBar label="Wickets" value={drs.wickets} />
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-3 space-y-2">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-widest text-slate-400">
              <span>UltraEdge Audio</span>
              <span className={drs.ultraEdgeSpike ? 'text-rose-300' : 'text-emerald-300'}>
                {drs.ultraEdgeSpike ? 'SPIKE DETECTED' : 'FLATLINE — NO EDGE'}
              </span>
            </div>
            <svg viewBox="0 0 320 84" className="w-full h-20">
              <line x1="0" y1="42" x2="320" y2="42" stroke="#1e293b" strokeWidth="1" />
              <polyline
                fill="none"
                stroke={drs.ultraEdgeSpike ? '#f43f5e' : '#34d399'}
                strokeWidth="3"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={
                  drs.ultraEdgeSpike
                    ? '0,42 35,41 65,43 100,42 128,42 142,36 150,12 158,72 166,18 174,62 184,39 210,42 250,41 290,43 320,42'
                    : '0,42 40,41 80,43 120,42 155,40 165,44 195,42 240,41 280,43 320,42'
                }
                strokeDasharray="460"
                strokeDashoffset="0"
              >
                <animate
                  attributeName="stroke-dashoffset"
                  from="460"
                  to="0"
                  dur="0.8s"
                  fill="freeze"
                />
              </polyline>
              {/* Contact marker */}
              <line x1="158" y1="8" x2="158" y2="76" stroke="#22d3ee" strokeWidth="1.5" strokeDasharray="3 3" opacity="0.7" />
            </svg>
          </div>
        )}

        {/* Verdict Stamp */}
        <div
          className={`rounded-2xl border-2 py-2.5 px-4 text-center transition-all duration-300 ${
            stage === 'VERDICT'
              ? `${verdictStyle} scale-100 opacity-100`
              : 'bg-slate-900 border-slate-700 text-slate-400 scale-95 opacity-85'
          }`}
        >
          <div className="font-display text-2xl sm:text-3xl font-extrabold uppercase tracking-wider">
            {stage === 'VERDICT' ? verdictText : 'ANALYSING…'}
          </div>
          {stage === 'VERDICT' && (
            <div className="text-[11px] font-semibold mt-0.5 opacity-90">
              {isNotOut
                ? 'Wicket overturned • Review retained'
                : isUmpiresCall
                ? 'Marginal call • Review retained'
                : 'Review lost'}{' '}
              • {drs.battingTeamName} reviews left: {drs.reviewsRemaining}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
