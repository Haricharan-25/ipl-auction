import React, { useEffect, useState } from 'react';
import { ShieldAlert, Check, X } from 'lucide-react';
import { TeamLogo } from './TeamCrests';
import { PlayerAvatar } from './PlayerAvatar';
import { formatLakhs } from '../utils/formatters';

export function RtmOverlay({ rtmDecision, myTeamId, myFranchiseId, clockOffset = 0, onDecision }) {
  const [remainingMs, setRemainingMs] = useState(12000);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!rtmDecision?.rtmEndsAt) return undefined;
    setSubmitting(false);

    const update = () => {
      const serverNow = Date.now() + clockOffset;
      setRemainingMs(Math.max(0, rtmDecision.rtmEndsAt - serverNow));
    };
    update();
    const id = setInterval(update, 100);
    return () => clearInterval(id);
  }, [rtmDecision?.rtmEndsAt, rtmDecision?.player?.id, clockOffset]);

  if (!rtmDecision) return null;

  const isEligible =
    (myTeamId && myTeamId === rtmDecision.eligibleTeamId) ||
    (myFranchiseId && myFranchiseId === rtmDecision.eligibleFranchiseId);
  const secondsLeft = Math.ceil(remainingMs / 1000);
  const pct = Math.max(0, Math.min(100, (remainingMs / 12000) * 100));

  const handleAction = (action) => {
    if (submitting || !onDecision) return;
    setSubmitting(true);
    onDecision(action);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-gradient-to-b from-purple-950/90 via-slate-900 to-slate-950 border-2 border-purple-400/80 rounded-3xl p-6 shadow-[0_0_60px_rgba(168,85,247,0.35)] space-y-5">
        <div className="flex items-center justify-between">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-purple-500/20 border border-purple-400/50 text-purple-200 text-xs font-bold uppercase tracking-widest">
            <ShieldAlert className="w-4 h-4" />
            Right to Match (RTM)
          </div>
          <span className="font-mono text-2xl font-bold text-amber-300 tabular-nums">
            {secondsLeft}s
          </span>
        </div>

        {/* 12s progress bar */}
        <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-purple-400 via-amber-400 to-rose-400 transition-all duration-100"
            style={{ width: `${pct}%` }}
          />
        </div>

        {/* Player + Winning Bid */}
        <div className="flex items-center gap-4 bg-slate-950/70 border border-slate-800 rounded-2xl p-4">
          <PlayerAvatar player={rtmDecision.player} size="lg" />
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-2xl font-bold uppercase text-white truncate">
              {rtmDecision.player?.name}
            </h3>
            <p className="text-xs text-slate-400">
              Winning bid by{' '}
              <span className="font-bold" style={{ color: rtmDecision.highestBidderColor || '#F59E0B' }}>
                {rtmDecision.highestBidderName}
              </span>
            </p>
            <div className="font-mono text-2xl font-bold text-emerald-400 mt-1">
              {formatLakhs(rtmDecision.highestBid)}
            </div>
          </div>
        </div>

        {/* Eligible Former Franchise */}
        <div className="flex items-center justify-between gap-3 bg-slate-950/60 border border-purple-500/40 rounded-2xl p-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <TeamLogo
              logo={rtmDecision.eligibleFranchiseLogo}
              color={rtmDecision.eligibleFranchiseColor || '#A855F7'}
              size="md"
            />
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-purple-300">
                Former Franchise
              </div>
              <div className="font-bold text-sm text-white truncate">
                {rtmDecision.eligibleFranchiseName}
              </div>
            </div>
          </div>
          <span className="shrink-0 text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-purple-500/20 border border-purple-400/50 text-purple-200">
            RTM: {rtmDecision.rtmRemaining}
          </span>
        </div>

        {isEligible ? (
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={submitting || remainingMs <= 0}
              onClick={() => handleAction('MATCH')}
              className="py-3 px-4 rounded-xl bg-gradient-to-r from-purple-500 to-fuchsia-500 hover:from-purple-400 hover:to-fuchsia-400 text-white font-display text-base font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-lg active:scale-95 transition disabled:opacity-50"
            >
              <Check className="w-5 h-5" />
              Use RTM — {formatLakhs(rtmDecision.highestBid)}
            </button>
            <button
              type="button"
              disabled={submitting || remainingMs <= 0}
              onClick={() => handleAction('DECLINE')}
              className="py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 font-display text-base font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 active:scale-95 transition disabled:opacity-50"
            >
              <X className="w-5 h-5" />
              Decline
            </button>
          </div>
        ) : (
          <div className="text-center py-2.5 text-sm font-semibold text-purple-200 bg-purple-950/50 border border-purple-500/30 rounded-xl animate-pulse">
            Waiting on {rtmDecision.eligibleFranchiseName}…
          </div>
        )}
      </div>
    </div>
  );
}
