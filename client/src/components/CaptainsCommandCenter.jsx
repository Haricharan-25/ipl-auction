import React, { useMemo, useState, useEffect } from 'react';
import { Radar, ShieldCheck, Timer, Zap, CheckCircle2, Clock, Users } from 'lucide-react';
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
  const [overrideOpen, setOverrideOpen] = useState(false);

  const isFinished = match?.status === 'FINISHED';
  const isBowlingCaptain = Boolean(myTeamId && myTeamId === match?.bowlingTeam?.id && !isFinished);
  const isBattingCaptain = Boolean(myTeamId && myTeamId === match?.battingTeam?.id && !isFinished);
  const isPlayingCaptain = isBowlingCaptain || isBattingCaptain;

  const currentOverBowlerId = match?.currentBowler?.id || match?.lastOver?.bowlerId || null;
  const legalBalls = Number.isFinite(match?.legalBallsTotal)
    ? match.legalBallsTotal
    : Number(match?.balls || 0);
  const completedOvers = Math.floor(legalBalls / 6);
  const ballsInOver = legalBalls % 6;
  const currentOverNumber = Math.min(20, Math.max(1, completedOvers + (ballsInOver > 0 ? 1 : 0) || 1));
  const nextOverNumber = Math.min(20, ballsInOver > 0 ? completedOvers + 2 : completedOvers + 1);
  const nextPlanInfo = match?.nextOverBowler || null;
  const nextPlanSource = nextPlanInfo?.source || 'PLANNED';
  const sourceLabel =
    nextPlanSource === 'OVERRIDE'
      ? 'Override'
      : nextPlanSource === 'AUTO'
      ? 'Auto'
      : 'Planned';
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
  const pendingImp = myImpState?.pendingImpactSub || null;
  const overseasBlocked = Boolean(
    myImpState?.player?.isOverseas && Number(myImpState?.startingOverseasCount ?? 0) >= 4
  );
  const canUseImpact = Boolean(
    isPlayingCaptain && myImpState && !myImpState.used && !pendingImp && myImpState.player
  );

  const dugoutBatters = match.dugoutBatters || [];
  const activeOverBowlerIdForSub = match?.currentBowler?.id || null;
  const subOutCandidates = isBowlingCaptain
    ? (match.bowlingAttackSummary || [])
        .filter((p) => p.impactStatus !== 'SUB_OUT')
        .map((p) => ({
          id: p.id,
          name: p.name,
          role: p.role,
          disabled: false,
          note:
            ballsInOver > 0 && p.id === activeOverBowlerIdForSub
              ? 'Bowling Current Over — Will Queue for Over End'
              : ''
        }))
    : (match.activeBattingRoster && match.activeBattingRoster.length > 0
        ? match.activeBattingRoster
        : dugoutBatters
      )
        .filter((p) => p.impactStatus !== 'SUB_OUT')
        .map((p) => ({
          id: p.id,
          name: p.name,
          role: p.role,
          disabled: Boolean(p.isAtCrease),
          note: p.isAtCrease
            ? 'At Crease — Cannot Sub'
            : p.isOut
            ? 'Dismissed'
            : 'Dugout'
        }));

  return (
    <div className="bg-slate-900/95 border border-cyan-500/35 rounded-3xl p-4 space-y-3 shadow-xl">
      {/* Header + Role Indicator */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Radar className="w-4 h-4 text-cyan-400 shrink-0" />
          <span className="text-xs font-black uppercase tracking-wider text-white">
            Captain&apos;s Actions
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

      {/* ROLE A: BOWLING CAPTAIN -> Unified Bowling Plan (Autopilot + Optional Change Next Over) */}
      {isBowlingCaptain && (
        <div className="space-y-2.5">
          <div className="rounded-2xl bg-slate-950/90 border border-slate-800 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-400 font-semibold truncate">
                Bowling Over <strong className="text-white">{currentOverNumber}</strong>:{' '}
                <strong className="text-sky-300">
                  {match.currentBowler?.name || 'TBD'}
                </strong>{' '}
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  ({match.currentBowler?.oversDisplay || '0.0'} ov)
                </span>
              </span>
              <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 shrink-0">
                Locked
              </span>
            </div>

            <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="min-w-0 truncate">
                <span className="text-slate-400 font-semibold">Next (Over {nextOverNumber}): </span>
                <strong className="text-white">
                  {nextPlanInfo?.name || rankedRadar.eligible[0]?.name || 'Auto-pick'}
                </strong>
                <span
                  className={`ml-1.5 text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded border ${
                    nextPlanSource === 'OVERRIDE'
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                      : nextPlanSource === 'AUTO'
                      ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                      : 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200'
                  }`}
                >
                  {sourceLabel}
                </span>
              </div>
              {nextOverNumber <= 20 && (
                <button
                  type="button"
                  onClick={() => setOverrideOpen((v) => !v)}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-cyan-500/50 text-[10px] font-extrabold uppercase tracking-wider text-cyan-200 shrink-0 active:scale-95 transition"
                >
                  {overrideOpen ? 'Close' : 'Change Next Over'}
                </button>
              )}
            </div>
          </div>

          {overrideOpen && (
            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1 rounded-2xl bg-slate-950/75 border border-cyan-500/35 p-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-300 px-1 pb-0.5">
                Pick Eligible Bowler for Over {nextOverNumber} ({rankedRadar.nextOverPhase})
              </div>
              {rankedRadar.eligible
                .filter((b) => b.impactStatus !== 'SUB_OUT')
                .map((b) => {
                const isNextSelected =
                  (myQueuedNextBowlerId || nextPlanInfo?.id) === b.id;
                const isPartTimer = b.role === 'BAT' || b.role === 'WK';
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      onQueueNextBowler?.(b.id);
                      setOverrideOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 p-2 rounded-xl border text-left transition active:scale-[0.98] ${
                      isNextSelected
                        ? 'bg-emerald-500/20 border-emerald-400'
                        : b.countersStriker
                        ? 'bg-emerald-950/40 border-emerald-500/40 hover:border-emerald-300'
                        : 'bg-slate-950/80 border-slate-800 hover:border-cyan-400/60'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1 flex-wrap">
                        <span className="text-xs font-bold text-white truncate">{b.name}</span>
                        {b.impactStatus === 'SUB_IN' && (
                          <span className="text-[8px] font-black uppercase px-1 rounded bg-emerald-500/25 border border-emerald-400/60 text-emerald-200">
                            SUB IN
                          </span>
                        )}
                        {b.bowlerFormState === 'UNDER_ATTACK' && (
                          <span className="text-[8px] font-black uppercase px-1 rounded bg-rose-500/20 border border-rose-400/60 text-rose-200">
                            Under Attack
                          </span>
                        )}
                        {b.bowlerFormState === 'HOT_HAND' && !isPartTimer && (
                          <span className="text-[8px] font-black uppercase px-1 rounded bg-orange-500/20 border border-orange-400/60 text-orange-200">
                            Hot Hand
                          </span>
                        )}
                        {b.bowlerFormState === 'PRESSURE' && !isPartTimer && (
                          <span className="text-[8px] font-black uppercase px-1 rounded bg-amber-500/20 border border-amber-400/60 text-amber-200">
                            Pressure
                          </span>
                        )}
                        {isPartTimer ? (
                          <span className="text-[9px] font-extrabold uppercase px-1.5 rounded border bg-rose-500/20 border-rose-400/60 text-rose-200">
                            PART-TIMER • HIGH RISK
                          </span>
                        ) : (
                          <span className="text-[9px] font-bold uppercase px-1 rounded border bg-sky-500/15 border-sky-400/40 text-sky-200">
                            {b.role}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1 mt-0.5">
                        <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                          {Math.max(0, 4 - (b.oversBowled || 0))} ov left ({b.oversDisplay || `${b.oversBowled || 0}.0`}/4.0)
                        </span>
                        {b.tags.slice(0, 1).map((tg, i) => (
                          <span
                            key={i}
                            className={`text-[9px] font-extrabold px-1.5 rounded border ${TAG_TONE_CLASSES[tg.tone] || TAG_TONE_CLASSES.sky}`}
                          >
                            {tg.label}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      {isNextSelected ? (
                        <span className="inline-flex items-center gap-0.5 text-[9px] font-black px-1.5 py-0.5 rounded bg-emerald-400 text-slate-950">
                          <CheckCircle2 className="w-2.5 h-2.5" />
                          OV {nextOverNumber}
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
                      className="flex items-center justify-between px-2.5 py-1 rounded-lg bg-slate-950/40 border border-slate-800/60 text-[10px] text-slate-500 opacity-65"
                    >
                      <span className="truncate">{b.name}</span>
                      <span className="font-mono font-bold shrink-0">{b.unavailableReason}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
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
              disabled={!canUseImpact && !pendingImp}
              onClick={() => setImpactOpen((v) => !v)}
              title={
                overseasBlocked
                  ? 'Max 4 overseas players: only Indian Impact Players allowed'
                  : undefined
              }
              className={`min-h-[38px] inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl border text-[10px] font-extrabold uppercase tracking-wider transition active:scale-95 disabled:opacity-40 ${
                pendingImp
                  ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                  : 'bg-purple-500/15 hover:bg-purple-500/25 border-purple-400/60 text-purple-200'
              }`}
            >
              <Zap className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {pendingImp
                  ? 'Sub Queued'
                  : myImpState?.used
                  ? 'IMP Used'
                  : 'Impact Sub'}
              </span>
            </button>
          </div>

          {pendingImp && (
            <div className="rounded-xl bg-amber-500/15 border border-amber-400/50 px-2.5 py-1.5 text-[10px] font-bold text-amber-200">
              Impact Sub queued: <strong className="text-white">{pendingImp.inPlayerName}</strong> for{' '}
              <strong className="text-white">{pendingImp.outPlayerName}</strong> after this over
            </div>
          )}

          {impactOpen && canUseImpact && (
            <div className="rounded-xl bg-slate-950 border border-purple-400/50 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[10px] font-bold text-purple-200">
                <span>
                  Sub IN: <strong className="text-white">{myImpState.player.name}</strong> ({myImpState.player.role}
                  {myImpState.player.isOverseas ? ' • OS' : ' • IND'})
                </span>
                {overseasBlocked && (
                  <span className="text-[9px] text-rose-300 font-extrabold">
                    4 OS Started — Blocked
                  </span>
                )}
              </div>
              {overseasBlocked && (
                <div className="text-[10px] rounded-lg bg-rose-500/15 border border-rose-400/40 text-rose-200 px-2 py-1">
                  Max 4 overseas players: only Indian Impact Players allowed.
                </div>
              )}
              <div className="flex gap-1.5">
                <select
                  value={subOutId}
                  onChange={(e) => setSubOutId(e.target.value)}
                  disabled={overseasBlocked}
                  className="flex-1 min-w-0 text-[11px] bg-slate-900 border border-slate-700 text-slate-200 rounded-lg px-2 py-1.5 disabled:opacity-45"
                >
                  <option value="">Auto-pick eligible player OUT</option>
                  {subOutCandidates.map((p) => (
                    <option key={p.id} value={p.id} disabled={p.disabled}>
                      OUT: {p.name} ({p.role}){p.note ? ` — ${p.note}` : ''}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={overseasBlocked}
                  title={
                    overseasBlocked
                      ? 'Max 4 overseas players: only Indian Impact Players allowed'
                      : undefined
                  }
                  onClick={() => {
                    onTriggerLiveImpactSub?.(myImpState.player.id, subOutId || null);
                    setImpactOpen(false);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-purple-500 hover:bg-purple-400 text-white text-[10px] font-extrabold uppercase shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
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
