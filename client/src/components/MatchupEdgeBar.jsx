import React from 'react';

const BATTER_FORM_STYLES = {
  FRESH: {
    pill: 'bg-slate-800/80 border-slate-600/70 text-slate-300',
    dot: 'bg-slate-400',
    shortLabel: 'Fresh'
  },
  GETTING_IN: {
    pill: 'bg-sky-500/15 border-sky-400/45 text-sky-200',
    dot: 'bg-sky-400',
    shortLabel: 'In'
  },
  SETTLED: {
    pill: 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200',
    dot: 'bg-emerald-400',
    shortLabel: 'Settled'
  }
};

const BOWLER_FORM_STYLES = {
  STEADY: {
    pill: 'bg-slate-800/80 border-slate-600/70 text-slate-300',
    dot: 'bg-slate-400',
    shortLabel: 'Steady'
  },
  PRESSURE: {
    pill: 'bg-amber-500/20 border-amber-400/55 text-amber-200',
    dot: 'bg-amber-400',
    shortLabel: 'Pressure'
  },
  HOT_HAND: {
    pill: 'bg-orange-500/25 border-orange-400/70 text-orange-200',
    dot: 'bg-orange-400',
    shortLabel: 'Hot Hand'
  },
  UNDER_ATTACK: {
    pill: 'bg-rose-500/20 border-rose-400/65 text-rose-200',
    dot: 'bg-rose-400',
    shortLabel: 'Under Attack'
  }
};

/**
 * Compact mobile-first Live Matchup Edge Bar synced strictly to `displaySnapshot.matchupEdge`.
 * Zero vertical bloat at 390px width; gracefully hides when missing (legacy saved matches).
 */
export function MatchupEdgeBar({
  matchupEdge = null,
  striker = null,
  battingColor = '#10B981',
  bowlingColor = '#F43F5E'
}) {
  if (!matchupEdge || typeof matchupEdge !== 'object') return null;

  const bf = matchupEdge.batterForm || { state: 'FRESH', label: 'Fresh', ballsFaced: 0 };
  const bwf = matchupEdge.bowlerForm || { state: 'STEADY', label: 'Steady' };
  const bStyle = BATTER_FORM_STYLES[bf.state] || BATTER_FORM_STYLES.FRESH;
  const bwStyle = BOWLER_FORM_STYLES[bwf.state] || BOWLER_FORM_STYLES.STEADY;

  const delta = Math.max(-25, Math.min(25, Number(matchupEdge.deltaPct) || 0));
  const favored =
    matchupEdge.favored || (Math.abs(delta) <= 2 ? 'EVEN' : delta > 2 ? 'BATTER' : 'BOWLER');
  // Tug-of-war fill percentage per half (full fill at ±20%)
  const halfFillPct = Math.min(100, Math.round((Math.abs(delta) / 20) * 100));

  const strikerRuns = striker?.runs;
  const strikerBalls = bf.ballsFaced ?? striker?.balls ?? 0;
  const leftText =
    bf.state === 'SETTLED' && Number.isFinite(strikerRuns)
      ? `${bStyle.shortLabel} · ${strikerRuns}(${strikerBalls})`
      : `${bStyle.shortLabel} · ${strikerBalls}b`;

  const statusText =
    favored === 'EVEN'
      ? 'EVEN'
      : favored === 'BATTER'
      ? `BATTER +${Math.abs(delta)}%`
      : `BOWLER +${Math.abs(delta)}%`;

  const statusColor =
    favored === 'BATTER'
      ? 'text-emerald-300'
      : favored === 'BOWLER'
      ? 'text-rose-300'
      : 'text-slate-300';

  const factors = Array.isArray(matchupEdge.factors) ? matchupEdge.factors.slice(0, 2) : [];

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl px-3 py-2.5 space-y-2 transition-all duration-300">
      {/* Main single-row layout fitting 390px cleanly */}
      <div className="flex items-center justify-between gap-2">
        {/* Left Pill: Striker Form */}
        <span
          className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[10px] font-extrabold whitespace-nowrap shrink-0 tabular-nums transition-all duration-300 ${bStyle.pill}`}
        >
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${bStyle.dot}`} />
          {leftText}
        </span>

        {/* Center Tug-of-War Bar + Label */}
        <div className="flex-1 min-w-0 flex flex-col items-center gap-1 px-1">
          <div className={`text-[10px] font-black uppercase tracking-wider leading-none tabular-nums ${statusColor}`}>
            {statusText}
          </div>
          <div className="relative w-full h-2 rounded-full bg-slate-950 border border-slate-800 overflow-hidden flex">
            {/* Left Half (Batter Advantage) */}
            <div className="relative w-1/2 h-full flex justify-end">
              {favored === 'BATTER' && (
                <div
                  className="h-full rounded-l-full transition-all duration-300"
                  style={{ width: `${halfFillPct}%`, backgroundColor: battingColor || '#10B981' }}
                />
              )}
            </div>
            {/* Center Neutral Tick */}
            <div className="w-[2px] h-full bg-slate-500/80 shrink-0 z-10" />
            {/* Right Half (Bowler Advantage) */}
            <div className="relative w-1/2 h-full flex justify-start">
              {favored === 'BOWLER' && (
                <div
                  className="h-full rounded-r-full transition-all duration-300"
                  style={{ width: `${halfFillPct}%`, backgroundColor: bowlingColor || '#F43F5E' }}
                />
              )}
            </div>
          </div>
        </div>

        {/* Right Pill: Bowler Spell State */}
        <span
          className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[10px] font-extrabold whitespace-nowrap shrink-0 transition-all duration-300 ${bwStyle.pill}`}
        >
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${bwStyle.dot}`} />
          {bwStyle.shortLabel}
        </span>
      </div>

      {/* Compact sub-row of up to 2 real active factors */}
      {factors.length > 0 && (
        <div className="flex items-center justify-center gap-1.5 flex-wrap">
          {factors.map((f, idx) => (
            <span
              key={`${f.label}-${idx}`}
              className={`text-[9px] font-bold px-2 py-0.5 rounded-md border whitespace-nowrap ${
                f.side === 'BATTER'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200/90'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-200/90'
              }`}
            >
              {f.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
