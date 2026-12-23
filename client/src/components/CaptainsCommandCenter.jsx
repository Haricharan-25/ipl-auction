import React, { useMemo, useState, useEffect } from 'react';
import { Radar, ShieldCheck, Timer, Zap, CheckCircle2, Clock, Users } from 'lucide-react';
import { PersonalityBadge } from './PersonalityBadge';
import { BOWLING_TYPE_META } from '../utils/formatters';
import { rankNextBowlers } from '../utils/matchupRanker';

const TAG_TONE_CLASSES = {
  emerald: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200',
  amber: 'bg-amber-500/20 border-amber-400/50 text-amber-200',
  cyan: 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200',
  sky: 'bg-sky-500/20 border-sky-400/50 text-sky-200',
  orange: 'bg-orange-500/20 border-orange-400/50 text-orange-200',
  rose: 'bg-rose-500/20 border-rose-400/50 text-rose-200'
};

export function CaptainsCommandCenter({
  match,
  myTeamId,
  clockOffset = 0,
  revealedBalls = [],
  myQueuedNextBowlerId = null,
  myQueuedNextBatterId = null,
  onQueueNextBowler,
  onSelectNextBowler,
  onQueueNextBatter,
  onCallStrategicTimeout,
  onTriggerLiveImpactSub
}) {
  const [impactOpen, setImpactOpen] = useState(false);
  const [subOutId, setSubOutId] = useState('');
  const [overrideSec, setOverrideSec] = useState(5);

  const isBowlerPick = match?.status === 'BOWLER_PICK';
  const isFinished = match?.status === 'FINISHED';
  const isBowlingCaptain = Boolean(myTeamId && myTeamId === match?.bowlingTeam?.id && !isFinished);
  const isBattingCaptain = Boolean(myTeamId && myTeamId === match?.battingTeam?.id && !isFinished);
  const isPlayingCaptain = isBowlingCaptain || isBattingCaptain;

  const pickEndsAt = match?.bowlerOverrideEndsAt || match?.bowlerPickEndsAt;
  useEffect(() => {
    if (!isBowlerPick || !pickEndsAt) return;
    const tick = () => {
      const rem = Math.max(0, Math.ceil((pickEndsAt - (Date.now() + clockOffset)) / 1000));
      setOverrideSec(rem);
    };
    tick();
    const id = setInterval(tick, 180);
    return () => clearInterval(id);
  }, [isBowlerPick, pickEndsAt, clockOffset]);

  const currentOverBowlerId = match?.lastOver?.bowlerId || null;
  const nextOverNumber = Math.min(20, Math.floor((match?.balls || 0) / 6) + 1);
  const bowlingCaptainPers =
    match?.bowlingTeam?.id === match?.teamA?.id
      ? match?.teamA?.captainPersonality
      : match?.teamB?.captainPersonality;

  const rankedRadar = useMemo(() => {
    const bowlers = match?.bowlingAttackSummary || [];
    return rankNextBowlers({
      bowlers,
      currentBowlerId: currentOverBowlerId,
      striker: match?.striker || null,
      nextOverNumber,
      venue: { venueId: match?.venueId, pitchType: match?.pitchType },
      inningsNumber: match?.currentInnings || 1,
      captainPersonality: bowlingCaptainPers || 'COOL',
      dewFactor: match?.dewFactor || 'NONE',
      ballChanged: Boolean(match?.ballChanged)
    });
  }, [
    match?.bowlingAttackSummary,
    currentOverBowlerId,
    match?.striker?.id,
    match?.striker?.personality,
    nextOverNumber,
    match?.venueId,
    match?.pitchType,
    match?.currentInnings,
    bowlingCaptainPers,
    match?.dewFactor,
    match?.ballChanged
  ]);

  if (!match) return null;

  const myTimeoutRemaining = isBattingCaptain
    ? match.timeoutsRemaining?.batting ?? 0
    : isBowlingCaptain
    ? match.timeoutsRemaining?.bowling ?? 0
    : 0;
  const myTimeoutQueued = Boolean(myTeamId && match.pendingTimeoutTeamId === myTeamId);
  const myImpState = myTeamId ? match.impactSubState?.[myTeamId] : null;
  const canUseImpact = Boolean(isPlayingCaptain && myImpState && !myImpState.used && myImpState.player);

  const dugoutBatters = match.dugoutBatters || [];
  const subOutCandidates = isBowlingCaptain
    ? (match.bowlingAttackSummary || []).filter((p) => p.id !== myTeamId)
    : dugoutBatters;

  return (
    <div className="bg-slate-900/95 border border-cyan-500/35 rounded-3xl p-4 space-y-3 shadow-xl">
      {/* Header + Role Indicator */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Radar className="w-4 h-4 text-cyan-400 shrink-0" />
          <span className="text-xs font-black uppercase tracking-wider text-white">
            Captain&apos;s Command Center
          </span>
        </div>
        <span
          className={`text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-lg border ${
            isBowlingCaptain
              ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
              : isBattingCaptain
              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
              : 'bg-slate-800 border-slate-700 text-slate-300'
          }`}
        >
          {isBowlingCaptain ? 'Bowling Captain' : isBattingCaptain ? 'Batting Captain' : 'Tactical View'}
        </span>
      </div>

      {/* 1-Line Ball Outcome Strip */}
      <div className="flex items-center gap-1.5 bg-slate-950/85 border border-slate-800 rounded-xl px-2.5 py-2 overflow-x-auto">
        <span className="text-[10px] font-bold uppercase text-slate-400 shrink-0 mr-1">
          Ov {match.lastOver?.overNo ?? nextOverNumber}:
        </span>
        {revealedBalls.length === 0 ? (
          <span className="text-[10px] text-slate-500 italic">Waiting for next delivery…</span>
        ) : (
          revealedBalls.map((b, i) => {
            const val = typeof b === 'string' ? b : b.outcome;
            const cls =
              val === 'W'
                ? 'bg-rose-500/30 border-rose-400 text-rose-200'
                : val === '6'
                ? 'bg-amber-400/25 border-amber-400 text-amber-200'
                : val === '4'
                ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                : 'bg-slate-800 border-slate-700 text-slate-200';
            return (
              <span
                key={i}
                className={`w-6 h-6 rounded-md border font-mono text-[11px] font-extrabold flex items-center justify-center shrink-0 ${cls}`}
              >
                {val}
              </span>
            );
          })
        )}
      </div>

      {/* Ball-6 Wicket Override Warning Bar */}
      {isBowlingCaptain && isBowlerPick && match.bowlerOverrideEndsAt && (
        <div className="rounded-xl bg-amber-500/20 border border-amber-400/70 px-3 py-2 flex items-center justify-between gap-2 text-xs font-extrabold text-amber-200 animate-pulse">
          <span>Wicket on Ball 6 — Confirm or Switch Bowler</span>
          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
            <Clock className="w-3.5 h-3.5" /> {overrideSec}s
          </span>
        </div>
      )}

      {/* ROLE A: BOWLING CAPTAIN -> Personality-Ranked Next Bowler Radar */}
      {isBowlingCaptain && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
            <span>Next Bowler Radar • Ov {nextOverNumber} ({rankedRadar.nextOverPhase})</span>
            {myQueuedNextBowlerId && (
              <span className="text-emerald-300 font-extrabold">🔒 Private Pre-Queue Active</span>
            )}
          </div>

          <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
            {rankedRadar.eligible.map((b) => {
              const isQueued = myQueuedNextBowlerId === b.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() =>
                    isBowlerPick
                      ? onSelectNextBowler?.(b.id)
                      : onQueueNextBowler?.(b.id)
                  }
                  className={`w-full flex items-center justify-between gap-2 p-2 rounded-xl border text-left transition active:scale-[0.98] ${
                    isQueued
                      ? 'bg-emerald-500/20 border-emerald-400 shadow-[0_0_10px_rgba(16,185,129,0.22)]'
                      : b.countersStriker
                      ? 'bg-emerald-950/40 border-emerald-500/40 hover:border-emerald-300'
                      : 'bg-slate-950/80 border-slate-800 hover:border-cyan-400/60'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1 flex-wrap">
                      <span className="text-xs font-bold text-white truncate">{b.name}</span>
                      <PersonalityBadge personality={b.personality} compact showTooltip={false} />
                      {b.bowlingType && BOWLING_TYPE_META[b.bowlingType] && (
                        <span className={`text-[9px] px-1 rounded border font-bold ${BOWLING_TYPE_META[b.bowlingType].badgeClass}`}>
                          {BOWLING_TYPE_META[b.bowlingType].label}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1 mt-1">
                      <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                        {b.oversBowled}/4 ov
                      </span>
                      {b.tags.slice(0, 2).map((tg, i) => (
                        <span
                          key={i}
                          className={`text-[9px] font-extrabold px-1.5 py-0.2 rounded border ${TAG_TONE_CLASSES[tg.tone] || TAG_TONE_CLASSES.sky}`}
                        >
                          {tg.label}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    {isQueued ? (
                      <span className="inline-flex items-center gap-0.5 text-[9px] font-black px-1.5 py-0.5 rounded bg-emerald-400 text-slate-950">
                        <CheckCircle2 className="w-2.5 h-2.5" />
                        {isBowlerPick ? 'CONFIRM' : `OV ${nextOverNumber}`}
                      </span>
                    ) : (
                      <span className="font-mono text-xs font-extrabold text-amber-300">
                        {b.score}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}

            {rankedRadar.unavailable.length > 0 && (
              <div className="pt-1 border-t border-slate-800/80 space-y-1">
                {rankedRadar.unavailable.map((b) => (
                  <div
                    key={b.id}
                    className="flex items-center justify-between px-2.5 py-1 rounded-lg bg-slate-950/50 border border-slate-800/60 text-[10px] text-slate-500"
                  >
                    <span className="truncate">{b.name}</span>
                    <span className="font-mono font-bold shrink-0">{b.unavailableReason}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ROLE B: BATTING CAPTAIN -> Next Batter Queue + Opponent Overs Left */}
      {isBattingCaptain && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <span>Next Batter Queue (Private)</span>
              {myQueuedNextBatterId && (
                <span className="text-emerald-300 font-extrabold">🔒 NEXT IN Pinned</span>
              )}
            </div>
            {dugoutBatters.length === 0 ? (
              <div className="text-[11px] text-slate-500">All batters deployed.</div>
            ) : (
              <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
                {dugoutBatters.map((bat) => {
                  const isPinned = myQueuedNextBatterId === bat.id;
                  return (
                    <button
                      key={bat.id}
                      type="button"
                      onClick={() => onQueueNextBatter?.(bat.id)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-left transition ${
                        isPinned
                          ? 'bg-emerald-500/20 border-emerald-400 text-white'
                          : 'bg-slate-950/80 border-slate-800 hover:border-emerald-400/50 text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-bold truncate">{bat.name}</span>
                        <span className="text-[9px] font-bold text-slate-400">{bat.battingHand}</span>
                        <PersonalityBadge personality={bat.personality} compact showTooltip={false} />
                      </div>
                      <span className={`text-[9px] font-black shrink-0 ${isPinned ? 'text-emerald-300' : 'text-slate-400'}`}>
                        {isPinned ? 'NEXT IN ✓' : `BAT ${bat.battingRating}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-1 pt-2 border-t border-slate-800/80">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
              <Users className="w-3 h-3" /> Opponent Overs Left
            </div>
            <div className="grid grid-cols-2 gap-1.5 max-h-28 overflow-y-auto pr-1">
              {(match.bowlingAttackSummary || [])
                .filter((b) => b.oversBowled > 0 || b.role === 'BOWL' || b.role === 'AR')
                .slice(0, 8)
                .map((b) => (
                  <div
                    key={b.id}
                    className="flex items-center justify-between gap-1 px-2 py-1 rounded-lg bg-slate-950/75 border border-slate-800 text-[10px] tabular-nums"
                  >
                    <span className="truncate text-slate-200 font-semibold">{b.name}</span>
                    <span className={`font-mono font-bold shrink-0 ${b.oversLeft === 0 ? 'text-slate-600' : 'text-sky-300'}`}>
                      {b.oversLeft}L
                    </span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Spectator Compact Overview */}
      {!isPlayingCaptain && (
        <div className="space-y-1.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
            <ShieldCheck className="w-3 h-3" /> Bowling Attack Overs Left
          </div>
          <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto pr-1">
            {(match.bowlingAttackSummary || [])
              .filter((b) => b.oversBowled > 0 || b.role === 'BOWL' || b.role === 'AR')
              .slice(0, 8)
              .map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between gap-1 px-2 py-1 rounded-lg bg-slate-950/75 border border-slate-800 text-[10px] tabular-nums"
                >
                  <span className="truncate text-slate-200 font-semibold">{b.name}</span>
                  <span className={`font-mono font-bold shrink-0 ${b.oversLeft === 0 ? 'text-slate-600' : 'text-sky-300'}`}>
                    {b.oversLeft}/4
                  </span>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Pinned Tactical Controls Footer: Strategic Timeout & Live Impact Sub */}
      {isPlayingCaptain && !isFinished && (
        <div className="pt-2 border-t border-slate-800/80 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={myTimeoutRemaining <= 0 || myTimeoutQueued}
              onClick={() => onCallStrategicTimeout?.()}
              className={`min-h-[38px] inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl border text-[10px] font-extrabold uppercase tracking-wider transition active:scale-95 disabled:opacity-40 ${
                myTimeoutQueued
                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                  : 'bg-cyan-500/15 hover:bg-cyan-500/25 border-cyan-400/60 text-cyan-100'
              }`}
            >
              <Timer className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {myTimeoutQueued ? 'Timeout Queued' : `Timeout (${myTimeoutRemaining})`}
              </span>
            </button>

            <button
              type="button"
              disabled={!canUseImpact}
              onClick={() => setImpactOpen((v) => !v)}
              className="min-h-[38px] inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl border text-[10px] font-extrabold uppercase tracking-wider bg-purple-500/15 hover:bg-purple-500/25 border-purple-400/60 text-purple-200 transition active:scale-95 disabled:opacity-40"
            >
              <Zap className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {myImpState?.used ? 'IMP Used' : 'Impact Sub'}
              </span>
            </button>
          </div>

          {impactOpen && canUseImpact && (
            <div className="rounded-xl bg-slate-950 border border-purple-400/50 p-2.5 space-y-2">
              <div className="text-[10px] font-bold text-purple-200">
                Sub IN: <strong className="text-white">{myImpState.player.name}</strong> ({myImpState.player.role})
              </div>
              <div className="flex gap-1.5">
                <select
                  value={subOutId}
                  onChange={(e) => setSubOutId(e.target.value)}
                  className="flex-1 min-w-0 text-[11px] bg-slate-900 border border-slate-700 text-slate-200 rounded-lg px-2 py-1.5"
                >
                  <option value="">Auto-pick player OUT</option>
                  {subOutCandidates.map((p) => (
                    <option key={p.id} value={p.id}>
                      OUT: {p.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    onTriggerLiveImpactSub?.(myImpState.player.id, subOutId || null);
                    setImpactOpen(false);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-purple-500 hover:bg-purple-400 text-white text-[10px] font-extrabold uppercase shrink-0"
                >
                  Activate
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
