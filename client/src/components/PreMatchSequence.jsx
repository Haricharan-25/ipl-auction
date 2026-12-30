import React, { useEffect, useState, useMemo } from 'react';
import { Coins, CloudRain, Sparkles, Clock, Lock, CheckCircle2, MapPin, Globe } from 'lucide-react';
import {
  PITCH_META,
  BOWLING_TYPE_META,
  MAX_OVERSEAS_XI,
  ROLE_META,
  autoPickOptimalBattingOrder,
  autoPickOptimalBowlingPlan,
  pickDefaultCaptainId,
  pickDefaultImpactPlayerId
} from '../utils/formatters';

function useSyncedCountdown(phaseEndsAt, totalSeconds = 10, clockOffset = 0) {
  const [remMs, setRemMs] = useState(() =>
    phaseEndsAt ? Math.max(0, phaseEndsAt - (Date.now() + clockOffset)) : totalSeconds * 1000
  );

  useEffect(() => {
    if (!phaseEndsAt) {
      setRemMs(0);
      return;
    }
    const tick = () => {
      setRemMs(Math.max(0, phaseEndsAt - (Date.now() + clockOffset)));
    };
    tick();
    const id = setInterval(tick, 100);
    return () => clearInterval(id);
  }, [phaseEndsAt, clockOffset]);

  const secs = Math.max(0, Math.ceil(remMs / 1000));
  const pct = Math.max(0, Math.min(100, (remMs / (totalSeconds * 1000)) * 100));
  return { secs, pct };
}

function DewPill({ dewFactor = 'NONE' }) {
  if (dewFactor === 'HEAVY') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-extrabold uppercase px-3 py-1 rounded-full bg-sky-500/20 border border-sky-400/70 text-sky-200">
        💧 Heavy Dew (2nd Inn)
      </span>
    );
  }
  if (dewFactor === 'MODERATE') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-extrabold uppercase px-3 py-1 rounded-full bg-cyan-500/20 border border-cyan-400/60 text-cyan-200">
        💧 Moderate Dew (2nd Inn)
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-extrabold uppercase px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-200">
      ☀️ Dew: None
    </span>
  );
}

function getPitchTypeLabel(pitchType) {
  if (pitchType === 'FLAT' || pitchType === 'BATTING') return 'Flat / Batting';
  if (pitchType === 'PACE') return 'Pace & Bounce';
  if (pitchType === 'SPIN') return 'Spin Turner';
  return 'Balanced T20';
}

export function PreMatchSequence({
  match,
  myTeamId,
  myTeam = null,
  clockOffset = 0,
  onSubmitTossCall,
  onSubmitTossDecision,
  onLockPostTossXI
}) {
  const stage = match?.status;
  const isVenueReport =
    stage === 'VENUE_PITCH_REPORT' ||
    stage === 'PITCH_REPORT' ||
    (match?.phase === 'PRE_MATCH_XI' && !stage);
  const isPostTossLock = stage === 'POST_TOSS_XI_LOCK' || match?.phase === 'POST_TOSS_LOCK';
  const isPreMatch =
    isVenueReport ||
    stage === 'TOSS' ||
    stage === 'TOSS_CALL' ||
    stage === 'TOSS_FLIP' ||
    stage === 'TOSS_DECISION' ||
    isPostTossLock ||
    match?.phase === 'TOSS';

  const duration = stage === 'TOSS_FLIP' ? 2.5 : isPostTossLock ? 40 : 10;
  const endTs = isPostTossLock ? match?.xiLockEndsAt || match?.phaseEndsAt : match?.phaseEndsAt;
  const { secs, pct } = useSyncedCountdown(endTs, duration, clockOffset);

  const squad = myTeam?.squad || [];
  const [xiIds, setXiIds] = useState([]);
  const [bowlingPlan, setBowlingPlan] = useState([]);
  const [captainId, setCaptainId] = useState(null);
  const [impactId, setImpactId] = useState(null);

  useEffect(() => {
    if (!isPostTossLock || !myTeam) return;
    const init =
      myTeam.battingOrder?.length === 11
        ? [...myTeam.battingOrder]
        : myTeam.playingXI?.length === 11
        ? [...myTeam.playingXI]
        : autoPickOptimalBattingOrder(squad);
    setXiIds(init);
    const sMap = new Map(squad.map((p) => [p.id, p]));
    const xiPlayers = init.map((id) => sMap.get(id)).filter(Boolean);
    const initPlan =
      Array.isArray(myTeam.bowlingPlan) && myTeam.bowlingPlan.length === 20 && myTeam.bowlingPlan.every((id) => init.includes(id))
        ? [...myTeam.bowlingPlan]
        : autoPickOptimalBowlingPlan(xiPlayers);
    setBowlingPlan(initPlan);
    setCaptainId(
      myTeam.captainId && init.includes(myTeam.captainId)
        ? myTeam.captainId
        : pickDefaultCaptainId(xiPlayers)
    );
    setImpactId(
      myTeam.impactPlayerId && !init.includes(myTeam.impactPlayerId)
        ? myTeam.impactPlayerId
        : pickDefaultImpactPlayerId(squad, init)
    );
  }, [isPostTossLock, match?.fixtureId, myTeamId]);

  const squadMap = useMemo(() => new Map(squad.map((p) => [p.id, p])), [squad]);

  if (!match || !isPreMatch) return null;

  const pitchInfo = PITCH_META[match.pitchType] || PITCH_META.BALANCED;
  const venueName = match.venueName || pitchInfo.label;
  const venueShort = match.venueShortName || venueName;
  const venueNotes = match.venueNotes || pitchInfo.sub || '';
  const venuePar = match.pitchPar || pitchInfo.par;
  const dewFactor = match.dewFactor || 'NONE';
  const callerTeam = match.tossCallerId === match.teamA?.id ? match.teamA : match.teamB;
  const winnerTeam = match.toss?.winnerId === match.teamA?.id ? match.teamA : match.teamB;
  const isCaller = myTeamId && myTeamId === match.tossCallerId;
  const isWinner = myTeamId && myTeamId === match.toss?.winnerId;
  const isPlayingTeam =
    myTeamId && (myTeamId === match.teamA?.id || myTeamId === match.teamB?.id);
  const myRoleLabel = isPlayingTeam
    ? match.toss?.battingFirstId === myTeamId
      ? 'You are Batting First'
      : 'You are Bowling First'
    : `${winnerTeam?.name} chose to ${String(match.toss?.decision || 'BAT').toLowerCase()} first`;
  const dewShort =
    dewFactor === 'HEAVY' ? 'Heavy Dew' : dewFactor === 'MODERATE' ? 'Moderate Dew' : 'No Dew';
  const alreadyLocked = Boolean(
    myTeamId &&
      (match.postTossLocked?.[myTeamId] === true || (match.xiLockedTeamIds || []).includes(myTeamId))
  );

  const xiSet = new Set(xiIds);
  const osCount = xiIds.filter((id) => squadMap.get(id)?.isOverseas).length;
  const squadHasWk = squad.some((p) => p.role === 'WK');
  const wkCount = xiIds.filter((id) => squadMap.get(id)?.role === 'WK').length;
  const canLock =
    xiIds.length === 11 &&
    osCount <= MAX_OVERSEAS_XI &&
    (!squadHasWk || wkCount >= 1) &&
    Boolean(captainId && xiSet.has(captainId));

  const togglePlayer = (player) => {
    if (alreadyLocked) return;
    if (xiSet.has(player.id)) {
      const next = xiIds.filter((id) => id !== player.id);
      setXiIds(next);
      if (captainId === player.id) {
        setCaptainId(next[0] || null);
      }
      return;
    }
    if (xiIds.length >= 11) return;
    if (player.isOverseas && osCount >= MAX_OVERSEAS_XI) return;
    const next = [...xiIds, player.id];
    setXiIds(next);
    if (!captainId || !next.includes(captainId)) setCaptainId(player.id);
    if (impactId === player.id) setImpactId(null);
    if (player.isOverseas && osCount + 1 >= MAX_OVERSEAS_XI && squadMap.get(impactId)?.isOverseas) {
      setImpactId(null);
    }
  };

  const handleLockXI = () => {
    if (!canLock || alreadyLocked) return;
    const xiPlayers = xiIds.map((id) => squadMap.get(id)).filter(Boolean);
    const hasValidEditedPlan =
      Array.isArray(bowlingPlan) &&
      bowlingPlan.length === 20 &&
      bowlingPlan.every((id) => xiIds.includes(id));
    const finalPlan = hasValidEditedPlan ? [...bowlingPlan] : autoPickOptimalBowlingPlan(xiPlayers);
    onLockPostTossXI?.({
      playingXI: xiIds,
      battingOrder: xiIds,
      bowlingPlan: finalPlan,
      captainId,
      impactPlayerId: impactId || null
    });
  };

  return (
    <div className="rounded-3xl border border-amber-400/50 bg-gradient-to-br from-slate-900 via-slate-950 to-indigo-950/60 p-4 sm:p-6 shadow-2xl space-y-4 text-center">
      {/* Stage header + Countdown */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold uppercase tracking-widest">
        <span className="inline-flex items-center gap-1.5 text-amber-300">
          {isVenueReport ? (
            <>
              <MapPin className="w-4 h-4" /> Venue &amp; Pitch Report
            </>
          ) : isPostTossLock ? (
            <>
              <Lock className="w-4 h-4" /> Post-Toss Playing XI Lock
            </>
          ) : (
            <>
              <Coins className="w-4 h-4" /> Official Coin Toss
            </>
          )}
        </span>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white font-mono tabular-nums">
          <Clock className="w-3.5 h-3.5 text-amber-400" />
          {secs}s
        </span>
      </div>

      {/* Live Countdown Bar */}
      <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-amber-400 via-orange-400 to-rose-400 transition-all duration-150"
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* Stage 1: VENUE_PITCH_REPORT */}
      {isVenueReport && (
        <div className="space-y-4 py-2">
          <div className="space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-widest text-indigo-300 flex items-center justify-center gap-1.5">
              <MapPin className="w-3.5 h-3.5" /> {venueName}
            </div>
            <h3 className="font-display text-2xl sm:text-3xl font-extrabold uppercase text-white">
              {match.teamA?.name} <span className="text-amber-400">vs</span> {match.teamB?.name}
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-2xl mx-auto">
            <div className="bg-slate-900/90 border border-slate-700 rounded-2xl p-3.5">
              <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                Pitch Surface
              </div>
              <div className="text-sm sm:text-base font-extrabold text-amber-300 mt-1">
                {getPitchTypeLabel(match.pitchType)}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">{venueNotes}</div>
            </div>
            <div className="bg-slate-900/90 border border-slate-700 rounded-2xl p-3.5 flex flex-col items-center justify-center">
              <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1.5 flex items-center gap-1">
                <CloudRain className="w-3.5 h-3.5 text-sky-400" /> Dew Forecast
              </div>
              <DewPill dewFactor={dewFactor} />
            </div>
            <div className="bg-slate-900/90 border border-slate-700 rounded-2xl p-3.5">
              <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                Expected Par Score
              </div>
              <div className="text-xl font-mono font-extrabold text-emerald-300 mt-1 tabular-nums">
                {venuePar}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">1st Innings T20</div>
            </div>
          </div>
          <p className="text-xs text-slate-400">
            Coin toss call begins automatically when timer hits zero…
          </p>
        </div>
      )}

      {/* Stage 2: TOSS_CALL */}
      {stage === 'TOSS_CALL' && (
        <div className="space-y-4 py-2">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg border bg-indigo-500/20 border-indigo-400/40 text-indigo-200">
              📍 {venueShort} · {getPitchTypeLabel(match.pitchType)}
            </span>
            <DewPill dewFactor={dewFactor} />
          </div>
          {isCaller ? (
            <>
              <h3 className="font-display text-2xl sm:text-3xl font-extrabold uppercase text-white">
                Your Call at the Toss!
              </h3>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => onSubmitTossCall?.('HEADS')}
                  className="min-w-[140px] min-h-[48px] px-6 py-3 rounded-2xl bg-gradient-to-r from-amber-400 to-yellow-300 hover:from-amber-300 hover:to-yellow-200 text-slate-950 font-display text-xl font-extrabold uppercase tracking-wider shadow-lg active:scale-95 transition"
                >
                  Call Heads
                </button>
                <button
                  type="button"
                  onClick={() => onSubmitTossCall?.('TAILS')}
                  className="min-w-[140px] min-h-[48px] px-6 py-3 rounded-2xl bg-gradient-to-r from-indigo-400 to-sky-300 hover:from-indigo-300 hover:to-sky-200 text-slate-950 font-display text-xl font-extrabold uppercase tracking-wider shadow-lg active:scale-95 transition"
                >
                  Call Tails
                </button>
              </div>
              <p className="text-[11px] text-slate-400">Auto-calls Heads if timer expires.</p>
            </>
          ) : (
            <div className="py-3 space-y-1">
              <h3 className="font-display text-xl sm:text-2xl font-extrabold text-white">
                Waiting for <span className="text-amber-300">{callerTeam?.name}</span> to call the toss…
              </h3>
              <p className="text-xs text-slate-400">Auto-calls Heads when the clock expires.</p>
            </div>
          )}
        </div>
      )}

      {/* Stage 2b: Generic/Legacy TOSS result banner */}
      {stage === 'TOSS' && (
        <div className="space-y-3 py-3">
          <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-widest text-amber-300">
            <Coins className="w-4 h-4" /> Official Toss Result
          </div>
          <h3 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
            {match.toss?.bannerText || `${winnerTeam?.name || 'Toss Winner'} won the toss`}
          </h3>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg border bg-indigo-500/20 border-indigo-400/40 text-indigo-200">
              📍 {venueShort} · {getPitchTypeLabel(match.pitchType)} ({venuePar})
            </span>
            <DewPill dewFactor={dewFactor} />
          </div>
        </div>
      )}

      {/* Stage 3: TOSS_FLIP */}
      {stage === 'TOSS_FLIP' && (
        <div className="space-y-4 py-3 flex flex-col items-center">
          <div className="text-xs font-bold uppercase tracking-widest text-slate-300">
            {callerTeam?.name} called <strong className="text-amber-300">{match.tossCall}</strong>!
          </div>
          <div className="coin-stage py-2">
            <div
              key={`${match.fixtureId}-${match.tossOutcome}`}
              className={`coin-3d ${
                match.tossOutcome === 'TAILS' ? 'animate-coin-tails' : 'animate-coin-heads'
              }`}
            >
              <div className="coin-face coin-heads">
                <span className="font-display text-2xl font-extrabold leading-none">H</span>
                <span className="text-[9px] font-bold uppercase tracking-widest">Heads</span>
              </div>
              <div className="coin-face coin-tails">
                <span className="font-display text-2xl font-extrabold leading-none">T</span>
                <span className="text-[9px] font-bold uppercase tracking-widest">Tails</span>
              </div>
            </div>
          </div>
          <div className="font-display text-xl sm:text-2xl font-extrabold uppercase text-emerald-300">
            {match.tossOutcome}! {winnerTeam?.name} won the toss!
          </div>
        </div>
      )}

      {/* Stage 4: TOSS_DECISION */}
      {stage === 'TOSS_DECISION' && (
        <div className="space-y-4 py-2">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg border bg-indigo-500/20 border-indigo-400/40 text-indigo-200">
              📍 {venueShort} · {getPitchTypeLabel(match.pitchType)} ({venuePar})
            </span>
            <DewPill dewFactor={dewFactor} />
          </div>
          {isWinner ? (
            <>
              <h3 className="font-display text-2xl sm:text-3xl font-extrabold uppercase text-white">
                You Won the Toss! Choose First Innings
              </h3>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => onSubmitTossDecision?.('BAT')}
                  className="min-w-[145px] min-h-[48px] px-6 py-3 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-400 hover:from-amber-400 hover:to-orange-300 text-slate-950 font-display text-xl font-extrabold uppercase tracking-wider shadow-lg active:scale-95 transition"
                >
                  Bat First
                </button>
                <button
                  type="button"
                  onClick={() => onSubmitTossDecision?.('BOWL')}
                  className="min-w-[145px] min-h-[48px] px-6 py-3 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-slate-950 font-display text-xl font-extrabold uppercase tracking-wider shadow-lg active:scale-95 transition"
                >
                  Bowl First
                </button>
              </div>
              <p className="text-[11px] text-slate-400">
                Auto-selects {dewFactor === 'HEAVY' ? 'Bowl First (Heavy Dew)' : 'Bat First'} if timer expires.
              </p>
            </>
          ) : (
            <div className="py-3 space-y-1">
              <h3 className="font-display text-xl sm:text-2xl font-extrabold text-white">
                <span className="text-amber-300">{winnerTeam?.name}</span> won the toss — deciding to bat or bowl…
              </h3>
              <p className="text-xs text-slate-400">Post-toss Playing XI confirmation starts right after.</p>
            </div>
          )}
        </div>
      )}

      {/* Stage 5: POST_TOSS_XI_LOCK (45s authoritative timer) */}
      {isPostTossLock && (
        <div className="space-y-3 text-left">
          <div className="rounded-2xl bg-indigo-500/15 border border-indigo-400/50 px-3.5 py-2.5 text-center text-xs sm:text-sm font-extrabold text-amber-200">
            {venueShort} · {getPitchTypeLabel(match.pitchType)} · {dewShort} ·{' '}
            <span className="text-white">{myRoleLabel}</span>
          </div>

          {/* Live Both-Team Lock Status Badges */}
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-bold">
            {[match.teamA, match.teamB].filter(Boolean).map((tm) => {
              const tLocked = Boolean(
                match.postTossLocked?.[tm.id] || (match.xiLockedTeamIds || []).includes(tm.id)
              );
              return (
                <span
                  key={tm.id}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border ${
                    tLocked
                      ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                      : 'bg-amber-500/15 border-amber-400/50 text-amber-200'
                  }`}
                >
                  <span>{tm.name}:</span>
                  <span>{tLocked ? 'Locked ✓' : 'Editing…'}</span>
                </span>
              );
            })}
          </div>

          {!isPlayingTeam ? (
            <div className="text-center py-4 text-sm text-slate-300 font-semibold">
              Both captains are finalizing their Playing XI &amp; Impact Sub ({secs}s)…
            </div>
          ) : alreadyLocked ? (
            <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/50 p-4 text-center space-y-1">
              <div className="inline-flex items-center gap-1.5 text-sm font-extrabold text-emerald-300">
                <CheckCircle2 className="w-4 h-4" /> Your Playing XI is Locked!
              </div>
              <div className="text-xs text-slate-300">
                Waiting for opponent to lock in (auto-starts in {secs}s)…
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap gap-2 font-bold tabular-nums">
                  <span className={`px-2 py-0.5 rounded-lg border ${xiIds.length === 11 ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200' : 'bg-rose-500/20 border-rose-400/50 text-rose-200'}`}>
                    XI: {xiIds.length}/11
                  </span>
                  <span className={`px-2 py-0.5 rounded-lg border ${osCount <= MAX_OVERSEAS_XI ? 'bg-sky-500/20 border-sky-400/50 text-sky-200' : 'bg-rose-500/20 border-rose-400/50 text-rose-200'}`}>
                    OS: {osCount}/{MAX_OVERSEAS_XI}
                  </span>
                  <span className={`px-2 py-0.5 rounded-lg border ${!squadHasWk || wkCount >= 1 ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200' : 'bg-rose-500/20 border-rose-400/50 text-rose-200'}`}>
                    WK: {wkCount}
                  </span>
                </div>
                <span className="text-[11px] text-slate-400">
                  Swap in extra Pace/Spin for {venueShort}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
                {[...squad]
                  .sort((a, b) => Number(xiSet.has(b.id)) - Number(xiSet.has(a.id)) || (b.ratings?.overall || 0) - (a.ratings?.overall || 0))
                  .map((p) => {
                    const selected = xiSet.has(p.id);
                    const isCap = selected && captainId === p.id;
                    const isImp = !selected && impactId === p.id;
                    const impBlocked = !selected && p.isOverseas && osCount >= MAX_OVERSEAS_XI;
                    const disabled = !selected && (xiIds.length >= 11 || (p.isOverseas && osCount >= MAX_OVERSEAS_XI));
                    return (
                      <div
                        key={p.id}
                        onClick={() => !disabled && togglePlayer(p)}
                        className={`flex items-center justify-between gap-2 p-2 rounded-xl border text-xs transition ${
                          selected
                            ? 'bg-emerald-500/15 border-emerald-400/70 cursor-pointer'
                            : isImp
                            ? 'bg-purple-500/15 border-purple-400/70 cursor-pointer'
                            : disabled
                            ? 'bg-slate-950/50 border-slate-800 opacity-55'
                            : 'bg-slate-950/80 border-slate-700 hover:border-slate-500 cursor-pointer'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1 font-bold text-white truncate">
                            <span className="truncate">{p.name}</span>
                            {p.isOverseas && <Globe className="w-3 h-3 text-sky-400 shrink-0" />}
                          </div>
                          <div className="flex items-center gap-1 mt-0.5 text-[10px] text-slate-300 flex-wrap">
                            <span className={`px-1 py-0.2 rounded border font-bold ${ROLE_META[p.role]?.badgeClass}`}>
                              {p.role}
                            </span>
                            {p.bowlingType && BOWLING_TYPE_META[p.bowlingType] && (
                              <span className={`px-1 py-0.2 rounded border font-bold ${BOWLING_TYPE_META[p.bowlingType].badgeClass}`}>
                                {BOWLING_TYPE_META[p.bowlingType].label}
                              </span>
                            )}
                            <span className="font-mono text-amber-300">OVR {p.ratings?.overall}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {selected ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setCaptainId(p.id);
                              }}
                              className={`w-7 h-7 rounded-lg text-[10px] font-extrabold border ${
                                isCap ? 'bg-amber-400 text-slate-950 border-amber-200' : 'bg-slate-900 text-amber-300 border-slate-700'
                              }`}
                            >
                              C
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={impBlocked}
                              onClick={(e) => {
                                e.stopPropagation();
                                setImpactId(isImp ? null : p.id);
                              }}
                              className={`px-1.5 h-7 rounded-lg text-[9px] font-extrabold border disabled:opacity-35 ${
                                isImp ? 'bg-purple-500 text-white border-purple-200' : 'bg-slate-900 text-purple-300 border-slate-700'
                              }`}
                            >
                              IMP
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-950/70 border border-slate-800 rounded-xl p-2.5">
                <label className="flex items-center gap-2 text-slate-300 font-semibold">
                  <span className="text-[10px] uppercase text-amber-300 font-bold">#1 Opener:</span>
                  <select
                    value={xiIds[0] || ''}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setXiIds((cur) => {
                        const idx = cur.indexOf(nextId);
                        if (idx <= 0) return cur;
                        const copy = [...cur];
                        [copy[0], copy[idx]] = [copy[idx], copy[0]];
                        return copy;
                      });
                    }}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white"
                  >
                    {xiIds.map((id) => (
                      <option key={id} value={id}>{squadMap.get(id)?.name || id}</option>
                    ))}
                  </select>
                </label>

                <label className="flex items-center gap-2 text-slate-300 font-semibold">
                  <span className="text-[10px] uppercase text-sky-300 font-bold">Over 1 Bowler:</span>
                  <select
                    value={bowlingPlan[0] || ''}
                    onChange={(e) => {
                      const nextB = e.target.value;
                      setBowlingPlan((cur) => {
                        if (cur.length !== 20) return cur;
                        const copy = [...cur];
                        const swapIdx = copy.findIndex((id, i) => i > 0 && id === nextB && copy[1] !== nextB);
                        if (swapIdx >= 1) {
                          copy[swapIdx] = copy[0];
                        }
                        copy[0] = nextB;
                        return copy;
                      });
                    }}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white"
                  >
                    {xiIds
                      .filter((id) => {
                        const p = squadMap.get(id);
                        return p && (p.role === 'BOWL' || p.role === 'AR' || (p.ratings?.bowling || 0) >= 50);
                      })
                      .map((id) => (
                        <option key={id} value={id}>{squadMap.get(id)?.name || id}</option>
                      ))}
                  </select>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={!canLock}
                  onClick={handleLockXI}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-5 py-2.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-slate-950 font-extrabold text-xs uppercase tracking-wider shadow-lg disabled:opacity-40 active:scale-95 transition"
                >
                  <Lock className="w-4 h-4" />
                  Lock XI &amp; Start Match
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
