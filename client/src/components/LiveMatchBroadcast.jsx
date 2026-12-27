import React, { useState, useEffect } from 'react';
import {
  FastForward,
  SkipForward,
  Award,
  Trophy,
  ChevronDown,
  ChevronUp,
  ArrowLeft,
  Flame,
  Coins,
  Pause,
  Play,
  Sparkles,
  CheckCircle2,
  Clock,
  Timer,
  Download,
  RefreshCw,
  ShieldAlert
} from 'lucide-react';
import { TeamLogo } from './TeamCrests';
import { PlayerAvatar } from './PlayerAvatar';
import { PreMatchSequence } from './PreMatchSequence';
import { PersonalityBadge, PERSONALITY_META } from './PersonalityBadge';
import { WagonWheel } from './WagonWheel';
import { CaptainsCommandCenter } from './CaptainsCommandCenter';
import { TacticalControlsBar } from './TacticalControlsBar';
import { CricketGroundCanvas } from './CricketGroundCanvas';
import { downloadScorecardPng } from '../utils/scorecardCanvas';
import { normalizeMatchSnapshot, formatOversSafe } from '../utils/normalizeMatchSnapshot';
import { PITCH_META, BOWLING_TYPE_META, VENUE_OPTIONS } from '../utils/formatters';

function formatOversClean(raw) {
  return formatOversSafe(raw);
}

function BallPill({ ball, animate = false }) {
  const animClass = animate ? 'animate-ball-pop' : '';
  if (ball === 'W') {
    return (
      <span className={`w-9 h-9 rounded-xl border border-rose-400/70 bg-rose-500/30 text-rose-200 font-extrabold text-sm flex items-center justify-center shadow-sm ${animClass}`}>
        W
      </span>
    );
  }
  if (ball === '6') {
    return (
      <span className={`w-9 h-9 rounded-xl border border-amber-400/80 bg-amber-400/25 text-amber-300 font-extrabold text-sm flex items-center justify-center shadow-sm ${animClass}`}>
        6
      </span>
    );
  }
  if (ball === '4') {
    return (
      <span className={`w-9 h-9 rounded-xl border border-sky-400/70 bg-sky-500/25 text-sky-300 font-extrabold text-sm flex items-center justify-center shadow-sm ${animClass}`}>
        4
      </span>
    );
  }
  return (
    <span className={`w-9 h-9 rounded-xl border border-slate-700 bg-slate-800/90 text-slate-200 font-bold text-sm flex items-center justify-center ${animClass}`}>
      {ball}
    </span>
  );
}

function DrsDots({ count = 2 }) {
  return (
    <span
      className="inline-flex items-center gap-1 ml-1 shrink-0"
      title={`DRS reviews left: ${count}`}
    >
      {[0, 1].map((i) => (
        <span
          key={i}
          className={`w-2 h-2 rounded-full border ${
            i < count
              ? 'bg-cyan-400 border-cyan-200 shadow-[0_0_6px_rgba(34,211,238,0.65)]'
              : 'bg-slate-800 border-slate-600'
          }`}
        />
      ))}
    </span>
  );
}

export function LiveMatchBroadcast({
  match,
  myTeamId,
  myTeam = null,
  isHost,
  clockOffset = 0,
  liveReveal = null,
  nailBiterAlert = '',
  signatureBanner = null,
  myQueuedNextBowlerId = null,
  myQueuedNextBatterId = null,
  matchTactics = null,
  latestDelivery = null,
  deliveryBatch = null,
  plannedBowlerNotice = null,
  onSetMatchTactics,
  onCycleSpeed,
  onTogglePause,
  onEndMatch,
  onCloseMatch,
  onSelectNextBowler,
  onQueueNextBowler,
  onQueueNextBatter,
  onTriggerLiveImpactSub,
  onLockPostTossXI,
  onCallStrategicTimeout,
  onStrategicTimeoutReady,
  onSubmitDrsDecision,
  onRematchWithVenue,
  onSubmitTossCall,
  onSubmitTossDecision,
  onRequestBallChange
}) {
  const [showScorecard, setShowScorecard] = useState(true);
  const [activeCardInn, setActiveCardInn] = useState(match.currentInnings === 2 ? 2 : 1);
  const [mobileTab, setMobileTab] = useState('live'); // 'live' | 'scorecard'
  const [bottomTab, setBottomTab] = useState('wagon'); // 'wagon' | 'scorecard' | 'matchups'
  const [changeBowlerOpen, setChangeBowlerOpen] = useState(false);
  const [bowlerPickSec, setBowlerPickSec] = useState(8);
  const [timeoutSec, setTimeoutSec] = useState(15);
  const [drsPromptSec, setDrsPromptSec] = useState(5);
  const [rematchVenue, setRematchVenue] = useState('RANDOM');
  const [displaySnapshot, setDisplaySnapshot] = useState(null);
  const creaseSlotsRef = React.useRef({ key: '', slots: [null, null] });
  const groundCanvasRef = React.useRef(null);

  // Reset displaySnapshot cleanly when switching fixture or innings
  useEffect(() => {
    setDisplaySnapshot(null);
  }, [match?.fixtureId, match?.currentInnings]);

  // Flush queue silently & snap cleanly when Sim Over / End Match finishes the match
  useEffect(() => {
    if (match?.status === 'FINISHED' || match?.status === 'INNINGS_BREAK') {
      groundCanvasRef.current?.flush?.({ silent: true });
      setDisplaySnapshot(null);
    }
  }, [match?.status]);

  const handleBallReveal = React.useCallback((delivery, meta) => {
    if (meta?.fastForward) return;
    if (delivery?.snapshot) {
      setDisplaySnapshot(normalizeMatchSnapshot(delivery.snapshot));
    }
  }, []);

  useEffect(() => {
    if (match?.status !== 'DRS_PROMPT' || !match?.drsPromptEndsAt) return;
    const update = () => {
      const serverNow = Date.now() + clockOffset;
      setDrsPromptSec(Math.max(0, Math.ceil((match.drsPromptEndsAt - serverNow) / 1000)));
    };
    update();
    const tid = setInterval(update, 150);
    return () => clearInterval(tid);
  }, [match?.status, match?.drsPromptEndsAt, clockOffset]);

  useEffect(() => {
    if (match?.status !== 'BOWLER_PICK' || !match?.bowlerPickEndsAt) return;
    const update = () => {
      const serverNow = Date.now() + clockOffset;
      const rem = Math.max(0, Math.ceil((match.bowlerPickEndsAt - serverNow) / 1000));
      setBowlerPickSec(rem);
    };
    update();
    const tid = setInterval(update, 200);
    return () => clearInterval(tid);
  }, [match?.status, match?.bowlerPickEndsAt, clockOffset]);

  useEffect(() => {
    if (match?.status !== 'STRATEGIC_TIMEOUT' || !match?.timeoutEndsAt) return;
    const update = () => {
      const serverNow = Date.now() + clockOffset;
      const rem = Math.max(0, Math.ceil((match.timeoutEndsAt - serverNow) / 1000));
      setTimeoutSec(rem);
    };
    update();
    const tid = setInterval(update, 200);
    return () => clearInterval(tid);
  }, [match?.status, match?.timeoutEndsAt, clockOffset]);

  if (!match) return null;

  const pitchInfo = PITCH_META[match.pitchType] || PITCH_META.BALANCED;
  const activeReveal =
    liveReveal && liveReveal.fixtureId === match.fixtureId ? liveReveal : null;
  const snap = activeReveal?.latestSnap || null;
  const isFinished = match.status === 'FINISHED' && (!activeReveal || activeReveal.overDone);
  const isToss = match.status === 'TOSS';
  const isPaused = Boolean(match.isMatchPaused);

  const safeLiveSnap = normalizeMatchSnapshot(displaySnapshot || snap || match);
  const displayRuns = safeLiveSnap.totalRuns;
  const displayWickets = safeLiveSnap.wickets;
  const displayOvers = safeLiveSnap.oversText;
  const displayCrr = safeLiveSnap.crr;
  const displayRrr = safeLiveSnap.rrr;
  const displayRunsNeeded = snap ? snap.runsNeeded : match.runsNeeded;
  const displayBallsRemaining = snap ? snap.ballsRemaining : match.ballsRemaining;
  const displayWinProb = snap?.winProb || match.winProb;
  const displayStriker = safeLiveSnap.striker;
  const displayNonStriker = safeLiveSnap.nonStriker;
  const displayBowler = safeLiveSnap.bowler;
  const displayOverBalls =
    safeLiveSnap.currentOverBalls && safeLiveSnap.currentOverBalls.length > 0
      ? safeLiveSnap.currentOverBalls
      : revealedBalls;

  // Lock top/bottom batter rows across strike rotations — safely reset on innings change!
  const creaseKey = `${match.fixtureId || ''}_${match.currentInnings || 1}`;
  const liveBatterMap = new Map();
  if (displayStriker?.id) liveBatterMap.set(displayStriker.id, displayStriker);
  if (displayNonStriker?.id) liveBatterMap.set(displayNonStriker.id, displayNonStriker);

  if (creaseSlotsRef.current.key !== creaseKey) {
    const sId = displayStriker?.id || null;
    const nsId = displayNonStriker?.id || null;
    // Deterministic mid-innings refresh order if batting order present (null-safe!)
    const rawOrder = match.currentInnings === 2 ? match.secondInnings?.batting : match.firstInnings?.batting;
    const orderList = Array.isArray(rawOrder) ? rawOrder.filter(Boolean) : [];
    const sIdx = orderList.findIndex((b) => b?.id === sId);
    const nsIdx = orderList.findIndex((b) => b?.id === nsId);
    const ordered =
      sIdx >= 0 && nsIdx >= 0 && nsIdx < sIdx ? [nsId, sId] : [sId, nsId];
    creaseSlotsRef.current = { key: creaseKey, slots: ordered };
  } else {
    const [slot0, slot1] = creaseSlotsRef.current.slots;
    const activeIds = [displayStriker?.id, displayNonStriker?.id].filter(Boolean);
    const slot0Alive = slot0 && liveBatterMap.has(slot0);
    const slot1Alive = slot1 && liveBatterMap.has(slot1);
    const newcomers = activeIds.filter((id) => id !== slot0 && id !== slot1);

    let next0 = slot0Alive ? slot0 : null;
    let next1 = slot1Alive ? slot1 : null;
    for (const nid of newcomers) {
      if (!next0) next0 = nid;
      else if (!next1) next1 = nid;
    }
    creaseSlotsRef.current = { key: creaseKey, slots: [next0, next1] };
  }

  const stableCreaseRows = creaseSlotsRef.current.slots.map((id, slotIndex) => ({
    slotIndex,
    batter: id ? liveBatterMap.get(id) || null : null
  }));
  const displayIsLhbRhb = snap ? snap.isLhbRhbActive : match.isLhbRhbActive;
  const displayTeamDrs = snap?.teamDrsLeft || match.teamDrsLeft;

  const probA = displayWinProb?.[match.teamA.id] ?? 50;
  const probB = displayWinProb?.[match.teamB.id] ?? 50;

  const cardInnings =
    activeCardInn === 2 && match.secondInnings ? match.secondInnings : match.firstInnings;

  const isClutchOver = Boolean(match.lastOver?.events?.includes('CLUTCH_OVER'));
  const isBattingManager = Boolean(myTeamId && myTeamId === match.battingTeam?.id && !isFinished);
  const isBowlingManager = Boolean(myTeamId && myTeamId === match.bowlingTeam?.id && !isFinished);
  const isPlayingCaptain = isBattingManager || isBowlingManager;
  const myTimeoutRemaining = isBattingManager
    ? match.timeoutsRemaining?.batting ?? 0
    : isBowlingManager
    ? match.timeoutsRemaining?.bowling ?? 0
    : 0;
  const myTimeoutQueued = Boolean(myTeamId && match.pendingTimeoutTeamId === myTeamId);
  const isStrategicTimeout = match.status === 'STRATEGIC_TIMEOUT' && Boolean(match.timeout);
  const myTimeoutReady = Boolean(
    myTeamId && match.timeout?.readyTeamIds?.includes(myTeamId)
  );
  const isBowlerPick = match.status === 'BOWLER_PICK';
  const nextOverNum = Math.min(20, Math.floor((match.balls || 0) / 6) + 1);
  const matchupWinner = snap ? snap.matchupWinner : match.matchup?.winner;
  const matchupLabel = snap ? snap.matchupLabel : match.matchup?.label;
  const auraA = match.teamA?.captainAura || null;
  const auraB = match.teamB?.captainAura || null;
  const isPreMatchStage =
    match.status === 'VENUE_PITCH_REPORT' ||
    match.status === 'PITCH_REPORT' ||
    match.status === 'TOSS_CALL' ||
    match.status === 'TOSS_FLIP' ||
    match.status === 'TOSS_DECISION' ||
    match.status === 'POST_TOSS_XI_LOCK';
  const drsA = displayTeamDrs?.[match.teamA.id] ?? 2;
  const drsB = displayTeamDrs?.[match.teamB.id] ?? 2;
  const revealedBalls = activeReveal
    ? activeReveal.revealedBalls || []
    : (match.lastOver?.balls || []).map((o, i) => ({ outcome: o, ballLabel: String(i + 1) }));
  const overRunsSoFar = activeReveal
    ? revealedBalls.reduce((sum, b) => sum + (b.runsAdded || 0), 0)
    : match.lastOver?.runs || 0;
  const overWktsSoFar = activeReveal
    ? revealedBalls.filter((b) => b.isWicket).length
    : match.lastOver?.wickets || 0;
  const showDewConditionBadge = match.currentInnings === 2 && match.innings2Condition !== 'CLEAR';
  const showWetBallControl =
    isBowlingManager &&
    match.currentInnings === 2 &&
    match.innings2Condition === 'HEAVY_DEW' &&
    !match.ballChanged;

  const renderConditionPills = () => (
    <div className="flex flex-wrap items-center gap-1.5">
      {showDewConditionBadge && (
        <span
          className={`text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-lg border ${
            match.innings2Condition === 'HEAVY_DEW'
              ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
              : 'bg-amber-500/20 border-amber-400/60 text-amber-200'
          }`}
        >
          {match.innings2Condition === 'HEAVY_DEW' ? '💧 Heavy Dew' : '🏜️ Gripping Track'}
        </span>
      )}
      {match.ballChanged && (
        <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-lg border bg-emerald-500/20 border-emerald-400/60 text-emerald-200">
          🏐 Ball Changed
        </span>
      )}
      {showWetBallControl && (
        <button
          type="button"
          disabled={!match.ballChangeAvailable}
          onClick={() => onRequestBallChange?.()}
          title={
            match.ballChangeAvailable
              ? 'Swap the soaked ball to cut dew penalty in half (1-time)'
              : 'Unlocks after Over 10 in Innings 2'
          }
          className={`text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-lg border transition active:scale-95 ${
            match.ballChangeAvailable
              ? 'bg-cyan-500 hover:bg-cyan-400 border-cyan-300 text-slate-950 shadow-[0_0_12px_rgba(34,211,238,0.45)] cursor-pointer'
              : 'bg-slate-800/80 border-slate-700 text-slate-500 cursor-not-allowed'
          }`}
        >
          {match.ballChangeAvailable ? '🏐 Swap Wet Ball' : '🏐 Swap Ball (Ov 10+)'}
        </button>
      )}
    </div>
  );

  const renderLiveOverAndCrease = () => (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* 6-Ball Strip + Dynamic Ball-by-Ball Commentary */}
      <div className="lg:col-span-5 space-y-4">
        <div
          className={`rounded-3xl p-4 space-y-3 border transition-all duration-300 ${
            isClutchOver
              ? 'bg-gradient-to-br from-purple-950/70 via-slate-900 to-amber-950/40 border-amber-400/80 shadow-[0_0_28px_rgba(168,85,247,0.35),0_0_14px_rgba(245,158,11,0.28)]'
              : 'bg-slate-900/90 border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400 tabular-nums">
              {match.lastOver
                ? `Inn ${match.lastOver.inningsNo} • Over ${match.lastOver.overNo} (${overRunsSoFar}r, ${overWktsSoFar}w)`
                : 'Awaiting First Over'}
            </span>
            {isClutchOver ? (
              <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-gradient-to-r from-purple-500/30 to-amber-500/30 border border-amber-400/70 text-amber-200 shrink-0 animate-pulse">
                ⚡ Clutch Over
              </span>
            ) : (
              match.lastOver && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-300 shrink-0">
                  {match.lastOver.phase}
                </span>
              )
            )}
          </div>

          {match.lastOver?.clutchCallout && (
            <div className="text-xs font-extrabold text-amber-200 bg-purple-500/20 border border-amber-400/50 rounded-xl px-3 py-2">
              {match.lastOver.clutchCallout}
            </div>
          )}

          {match.lastOver ? (
            <>
              <div className="flex flex-wrap items-center gap-2 min-h-[38px]">
                {revealedBalls.map((ballObj, i) => (
                  <BallPill
                    key={`${activeReveal?.overKey || 'ov'}-${ballObj.ballLabel || i}`}
                    ball={typeof ballObj === 'string' ? ballObj : ballObj.outcome}
                    animate={Boolean(activeReveal && (match.speed || 1) < 4)}
                  />
                ))}
                {revealedBalls.length === 0 && (
                  <span className="text-[11px] text-slate-500 animate-pulse">
                    Bowler running in…
                  </span>
                )}
              </div>
            </>
          ) : (
            <div className="text-xs text-slate-500 py-4">
              Over commentary appears ball-by-ball here.
            </div>
          )}
        </div>

        {/* Role-Aware Captain's Command Center (replaces Live Commentary Panel) */}
        <CaptainsCommandCenter
          match={match}
          myTeamId={myTeamId}
          clockOffset={clockOffset}
          revealedBalls={revealedBalls}
          myQueuedNextBowlerId={myQueuedNextBowlerId}
          myQueuedNextBatterId={myQueuedNextBatterId}
          onQueueNextBowler={onQueueNextBowler}
          onSelectNextBowler={onSelectNextBowler}
          onQueueNextBatter={onQueueNextBatter}
          onCallStrategicTimeout={onCallStrategicTimeout}
          onTriggerLiveImpactSub={onTriggerLiveImpactSub}
        />
      </div>

      {/* Batters & Bowler Cards + Tactical Controls Bar */}
      <div className="lg:col-span-7 space-y-4">
        <TacticalControlsBar
          tactics={matchTactics || match?.tactics}
          latestDelivery={latestDelivery || match?.latestDelivery}
          isBattingCaptain={Boolean(myTeamId && myTeamId === match?.battingTeam?.id)}
          isBowlingCaptain={Boolean(myTeamId && myTeamId === match?.bowlingTeam?.id)}
          onSetTactics={onSetMatchTactics}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Crease Batters */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                At The Crease
              </span>
              {displayIsLhbRhb && (
                <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/60 shadow-[0_0_10px_rgba(245,158,11,0.2)]">
                  ⚡ LHB–RHB +5%
                </span>
              )}
            </div>
            {[
              { p: displayStriker, onStrike: true },
              { p: displayNonStriker, onStrike: false }
            ].map(({ p, onStrike }, idx) =>
              p ? (
                <div
                  key={`${p.id}-${idx}`}
                  className={`flex items-center justify-between gap-2.5 p-2 rounded-2xl border ${
                    onStrike
                      ? 'bg-amber-500/10 border-amber-500/40'
                      : 'bg-slate-950/80 border-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <PlayerAvatar player={p} size="sm" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1 text-xs font-bold text-white flex-wrap">
                        <span className="truncate">
                          {p.name}
                          {onStrike && <span className="text-amber-400 ml-1">*</span>}
                        </span>
                        {p.isCaptain && (
                          <span className="text-[9px] font-extrabold px-1 py-0.5 rounded bg-amber-400 text-slate-950 shrink-0">
                            (C)
                          </span>
                        )}
                        {p.isImpactPlayer && (
                          <span className="text-[9px] font-extrabold px-1 py-0.5 rounded bg-purple-500 text-white shrink-0">
                            (IMP)
                          </span>
                        )}
                        <span
                          className={`text-[9px] font-extrabold px-1 py-0.2 rounded border shrink-0 ${
                            p.battingHand === 'LHB'
                              ? 'bg-purple-500/20 text-purple-300 border-purple-400/40'
                              : 'bg-slate-800 text-slate-400 border-slate-700'
                          }`}
                        >
                          {p.battingHand || 'RHB'}
                        </span>
                        <PersonalityBadge personality={p.personality} compact />
                      </div>
                      <div className="text-[10px] text-slate-400 tabular-nums">
                        4s: {p.fours} • 6s: {p.sixes}
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="text-sm font-extrabold text-white">
                      {p.runs}
                      <span className="text-xs text-slate-400 font-normal">({p.balls})</span>
                    </div>
                  </div>
                </div>
              ) : null
            )}
          </div>

          {/* Current Bowler */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-4 flex flex-col justify-between gap-3">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Bowling Attack
            </div>
            {displayBowler ? (
              <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-950/90 border border-rose-500/30">
                <div className="flex items-center gap-3 min-w-0">
                  <PlayerAvatar player={displayBowler} size="md" />
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white flex items-center gap-1 flex-wrap">
                      <span className="truncate">{displayBowler.name}</span>
                      {displayBowler.isCaptain && (
                        <span className="text-[9px] font-extrabold px-1 py-0.5 rounded bg-amber-400 text-slate-950 shrink-0">
                          (C)
                        </span>
                      )}
                      {displayBowler.isImpactPlayer && (
                        <span className="text-[9px] font-extrabold px-1 py-0.5 rounded bg-purple-500 text-white shrink-0">
                          (IMP)
                        </span>
                      )}
                      <PersonalityBadge personality={displayBowler.personality} compact />
                    </div>
                    <div className="text-[11px] text-slate-400 tabular-nums">
                      Econ:{' '}
                      <strong className="font-mono text-slate-200">
                        {displayBowler.economy ?? 0}
                      </strong>
                    </div>
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0">
                  <div className="text-sm sm:text-base font-extrabold text-rose-300">
                    {displayBowler.oversDisplay || '0.0'}-
                    {displayBowler.maidens || 0}-
                    {displayBowler.runsConceded || 0}-
                    {displayBowler.wickets || 0}
                  </div>
                  <div className="text-[10px] text-slate-400">O-M-R-W</div>
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-500">Bowler assignment ready.</div>
            )}
            <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              Uses your exact #1–11 Batting Slots &amp; 20-Over Bowling Plan.
            </div>
          </div>
        </div>

        {/* Live Personality Matchup Indicator (replaces manual batting/bowling style controls) */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Live Matchup Triangle
            </span>
            <span className="text-[10px] font-bold text-amber-300">
              🔥 &gt; 🧠 &gt; ❄️ &gt; 🔥
            </span>
          </div>
          {displayStriker && displayBowler ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-950/85 border border-slate-800 px-3.5 py-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-white flex-wrap">
                <PersonalityBadge personality={displayStriker.personality} compact />
                <span className="truncate max-w-[120px]">{displayStriker.name}</span>
                <span className="text-slate-500 text-[10px] font-extrabold">VS</span>
                <PersonalityBadge personality={displayBowler.personality} compact />
                <span className="truncate max-w-[120px]">{displayBowler.name}</span>
              </div>
              <span
                className={`text-[11px] font-extrabold px-2.5 py-1 rounded-xl border ${
                  matchupWinner === 'BATTER'
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                    : matchupWinner === 'BOWLER'
                    ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                    : 'bg-slate-800/80 border-slate-700 text-slate-300'
                }`}
              >
                {matchupLabel ||
                  (matchupWinner === 'BATTER'
                    ? 'Batter Edge (+7%)'
                    : matchupWinner === 'BOWLER'
                    ? 'Bowler Edge (+7%)'
                    : 'Even Matchup')}
              </span>
            </div>
          ) : (
            <div className="text-xs text-slate-500">Matchup active once first ball begins.</div>
          )}
        </div>

        {/* 8-Second Between-Over Live Bowler Matchup Picker */}
        {isBowlerPick && (
          <div className="bg-gradient-to-br from-indigo-950/75 via-slate-900 to-slate-950 border-2 border-cyan-400/70 rounded-3xl p-4 space-y-3 shadow-[0_0_28px_rgba(34,211,238,0.22)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-cyan-300 shrink-0" />
                <span className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-cyan-200">
                  {isBowlingManager
                    ? `Choose Bowler for Over ${nextOverNum}`
                    : `Opponent Choosing Bowler for Over ${nextOverNum}`}
                </span>
              </div>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-xs font-extrabold px-2.5 py-1 rounded-lg bg-amber-500/25 border border-amber-400/60 text-amber-200">
                <Clock className="w-3.5 h-3.5" />
                {bowlerPickSec}s
              </span>
            </div>

            {/* Show current crease batters so bowling captain can counter */}
            {(displayStriker || displayNonStriker) && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-2">
                <span className="text-slate-400 font-bold uppercase text-[10px]">At Crease:</span>
                {displayStriker && (
                  <span className="inline-flex items-center gap-1 font-bold text-white">
                    {displayStriker.name}* ({displayStriker.battingHand || 'RHB'})
                    <PersonalityBadge personality={displayStriker.personality} compact />
                  </span>
                )}
                {displayNonStriker && (
                  <>
                    <span className="text-slate-600">•</span>
                    <span className="inline-flex items-center gap-1 text-slate-300 font-semibold">
                      {displayNonStriker.name} ({displayNonStriker.battingHand || 'RHB'})
                      <PersonalityBadge personality={displayNonStriker.personality} compact />
                    </span>
                  </>
                )}
              </div>
            )}

            {isBowlingManager ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-1">
                {(match.eligibleBowlers || []).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onSelectNextBowler?.(b.id)}
                    className={`flex items-center justify-between gap-2 p-2.5 rounded-2xl border text-left transition active:scale-95 ${
                      b.countersStriker
                        ? 'bg-emerald-500/15 border-emerald-400/65 hover:bg-emerald-500/25'
                        : 'bg-slate-950/85 border-slate-700/80 hover:border-cyan-400/60'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <PlayerAvatar player={b} size="sm" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1 flex-wrap">
                          <span className="text-xs font-extrabold text-white truncate">
                            {b.name}
                          </span>
                          <PersonalityBadge personality={b.personality} compact showTooltip={false} />
                        </div>
                        <div className="flex items-center gap-1 text-[10px] text-slate-400 mt-0.5 tabular-nums flex-wrap">
                          <span>{b.oversBowled}/4 ov</span>
                          {b.bowlingPhase && (
                            <span className="px-1 py-0.2 rounded bg-slate-800 text-slate-300 font-bold">
                              {b.bowlingPhase}
                            </span>
                          )}
                          {b.bowlingType && BOWLING_TYPE_META[b.bowlingType] && (
                            <span className={`px-1 py-0.2 rounded border font-bold ${BOWLING_TYPE_META[b.bowlingType].badgeClass}`}>
                              {BOWLING_TYPE_META[b.bowlingType].label}
                            </span>
                          )}
                          <span className="font-mono text-amber-300">OVR {b.bowlingRating}</span>
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 flex flex-col items-end gap-1">
                      {b.countersStriker && (
                        <span className="inline-flex items-center gap-0.5 text-[9px] font-extrabold px-1.5 py-0.5 rounded-md bg-emerald-500/25 border border-emerald-400/60 text-emerald-200 whitespace-nowrap">
                          <CheckCircle2 className="w-2.5 h-2.5" />
                          Counters Striker
                        </span>
                      )}
                      {b.isPlanned && (
                        <span className="text-[9px] font-bold text-slate-400">Planned</span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="text-xs text-slate-300 bg-slate-950/80 border border-slate-800 rounded-2xl px-4 py-3 text-center font-semibold">
                {match.bowlingTeam?.name} choosing bowler for Over {nextOverNum} ({bowlerPickSec}s)…
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  const renderScorecardTables = (alwaysOpen = false) =>
    cardInnings && (
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2 tabular-nums">
          <button
            type="button"
            onClick={() => setActiveCardInn(1)}
            className={`px-3 py-2 rounded-xl text-xs font-bold border active:scale-95 transition ${
              activeCardInn === 1
                ? 'bg-amber-500/20 border-amber-400 text-white'
                : 'bg-slate-950 border-slate-800 text-slate-400'
            }`}
          >
            {match.firstInnings.teamName}: {match.firstInnings.runs}/{match.firstInnings.wickets} (
            {match.firstInnings.overs})
          </button>
          {match.secondInnings && (
            <button
              type="button"
              onClick={() => setActiveCardInn(2)}
              className={`px-3 py-2 rounded-xl text-xs font-bold border active:scale-95 transition ${
                activeCardInn === 2
                  ? 'bg-amber-500/20 border-amber-400 text-white'
                  : 'bg-slate-950 border-slate-800 text-slate-400'
              }`}
            >
              {match.secondInnings.teamName}: {match.secondInnings.runs}/
              {match.secondInnings.wickets} ({match.secondInnings.overs})
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Batting Table */}
          <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-3 overflow-x-auto max-w-full">
            <div className="text-xs font-bold uppercase text-amber-400 mb-2">
              Batting — {cardInnings.teamName}
            </div>
            <table className="w-full text-xs text-left tabular-nums">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-1.5 pr-2">Batter</th>
                  <th className="py-1.5 text-right px-1.5">R</th>
                  <th className="py-1.5 text-right px-1.5">B</th>
                  <th className="py-1.5 text-right px-1.5">4s</th>
                  <th className="py-1.5 text-right px-1.5">6s</th>
                  <th className="py-1.5 text-right pl-1.5">SR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {(cardInnings.battingCard || []).map((b) => (
                  <tr key={b.id}>
                    <td className="py-1.5 pr-2 min-w-[120px]">
                      <div className="font-semibold text-white flex items-center gap-1 flex-wrap max-w-[175px]">
                        <span className="truncate">#{b.slot} {b.name}</span>
                        {b.isCaptain && (
                          <span className="text-[9px] font-extrabold px-1 rounded bg-amber-400 text-slate-950 shrink-0">
                            (C)
                          </span>
                        )}
                        {b.isImpactPlayer && (
                          <span className="text-[9px] font-extrabold px-1 rounded bg-purple-500 text-white shrink-0">
                            (IMP)
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500 truncate max-w-[150px]">
                        {b.dismissalText}
                      </div>
                    </td>
                    <td className="py-1.5 text-right px-1.5 font-mono font-bold text-white">
                      {b.runs}
                    </td>
                    <td className="py-1.5 text-right px-1.5 font-mono text-slate-400">{b.balls}</td>
                    <td className="py-1.5 text-right px-1.5 font-mono text-sky-300">{b.fours}</td>
                    <td className="py-1.5 text-right px-1.5 font-mono text-amber-300">{b.sixes}</td>
                    <td className="py-1.5 text-right pl-1.5 font-mono text-slate-300">
                      {b.strikeRate}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Bowling Table */}
          <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-3 overflow-x-auto max-w-full">
            <div className="text-xs font-bold uppercase text-rose-400 mb-2">
              Bowling — {cardInnings.bowlingTeamName}
            </div>
            <table className="w-full text-xs text-left tabular-nums">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-1.5 pr-2">Bowler</th>
                  <th className="py-1.5 text-right px-1.5">O</th>
                  <th className="py-1.5 text-right px-1.5">M</th>
                  <th className="py-1.5 text-right px-1.5">R</th>
                  <th className="py-1.5 text-right px-1.5">W</th>
                  <th className="py-1.5 text-right pl-1.5">Econ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {(cardInnings.bowlingCard || []).map((bw) => (
                  <tr key={bw.id}>
                    <td className="py-1.5 pr-2 font-semibold text-white">
                      <div className="flex items-center gap-1 flex-wrap max-w-[165px]">
                        <span className="truncate">{bw.name}</span>
                        {bw.isCaptain && (
                          <span className="text-[9px] font-extrabold px-1 rounded bg-amber-400 text-slate-950 shrink-0">
                            (C)
                          </span>
                        )}
                        {bw.isImpactPlayer && (
                          <span className="text-[9px] font-extrabold px-1 rounded bg-purple-500 text-white shrink-0">
                            (IMP)
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-1.5 text-right px-1.5 font-mono text-slate-300">
                      {bw.overs}
                    </td>
                    <td className="py-1.5 text-right px-1.5 font-mono text-slate-400">
                      {bw.maidens}
                    </td>
                    <td className="py-1.5 text-right px-1.5 font-mono text-slate-200">
                      {bw.runsConceded}
                    </td>
                    <td className="py-1.5 text-right px-1.5 font-mono font-bold text-rose-300">
                      {bw.wickets}
                    </td>
                    <td className="py-1.5 text-right pl-1.5 font-mono text-slate-300">
                      {bw.economy}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );

  return (
    <div className="space-y-4">
      {/* Broadcast Top Bar */}
      <div className="bg-slate-900/95 border border-slate-800 rounded-3xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-2xl">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-widest px-2.5 py-1 rounded-lg border ${
              isFinished
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : 'bg-rose-500/20 text-rose-300 border-rose-500/40 animate-pulse'
            }`}
          >
            {isFinished ? 'Match Complete' : isToss ? 'Live Toss' : 'Live T20'}
          </span>
          <h2 className="font-display text-lg sm:text-2xl font-extrabold uppercase text-white">
            {match.title}
          </h2>
          <span
            className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border ${pitchInfo.badgeClass}`}
          >
            📍 {match.venueName || pitchInfo.label} ({match.pitchPar || pitchInfo.par})
          </span>
        </div>

        {/* Captain Strategic Timeout + Host Pacing Controls */}
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {!isFinished &&
            isPlayingCaptain &&
            (match.status === 'LIVE' || match.status === 'BOWLER_PICK') &&
            myTimeoutRemaining > 0 && (
              <button
                type="button"
                disabled={myTimeoutQueued}
                onClick={() => onCallStrategicTimeout?.()}
                className={`flex-1 sm:flex-none min-h-[40px] flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-extrabold uppercase tracking-wider active:scale-95 transition ${
                  myTimeoutQueued
                    ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200 cursor-default'
                    : 'bg-cyan-500/20 hover:bg-cyan-500/30 border-cyan-400 text-cyan-100'
                }`}
              >
                <Timer className="w-3.5 h-3.5" />
                {myTimeoutQueued ? 'Timeout Queued' : 'Call Strategic Timeout'}
              </button>
            )}
          {!isFinished && isHost && (
            <>
              <button
                type="button"
                onClick={onTogglePause}
                className={`flex-1 sm:flex-none min-h-[40px] flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-extrabold uppercase tracking-wider active:scale-95 transition ${
                  isPaused
                    ? 'bg-emerald-500/25 hover:bg-emerald-500/35 border-emerald-400 text-emerald-200'
                    : 'bg-slate-800 hover:bg-slate-700 border-slate-600 text-slate-100'
                }`}
              >
                {isPaused ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5" />}
                {isPaused ? 'Resume' : 'Pause'}
              </button>
              <button
                type="button"
                onClick={onCycleSpeed}
                className={`flex-1 sm:flex-none min-h-[40px] flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-extrabold uppercase tracking-wider active:scale-95 transition tabular-nums ${
                  match.nailBiterTriggered && (match.speed || 1) === 1
                    ? 'bg-rose-500/25 hover:bg-rose-500/35 border-rose-400 text-rose-200 shadow-[0_0_12px_rgba(244,63,94,0.3)]'
                    : 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-400/50 text-amber-300'
                }`}
              >
                <FastForward className="w-3.5 h-3.5" />
                Speed: {match.speed || 1}x
              </button>
              <button
                type="button"
                onClick={onEndMatch}
                className="flex-1 sm:flex-none min-h-[40px] flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-extrabold uppercase tracking-wider active:scale-95 transition"
              >
                <SkipForward className="w-3.5 h-3.5" />
                End Match
              </button>
            </>
          )}
          {!isFinished && !isHost && (
            <div className="flex flex-wrap items-center gap-2">
              {isPaused && (
                <span className="text-xs font-extrabold px-3 py-1.5 rounded-xl bg-amber-500/20 border border-amber-400/60 text-amber-200 uppercase tracking-wider">
                  ⏸️ Match Paused
                </span>
              )}
              <span className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-slate-800 text-slate-300 border border-slate-700 tabular-nums">
                Live Speed: {match.speed || 1}x
              </span>
            </div>
          )}
          {isFinished && isHost && (
            <button
              type="button"
              onClick={onCloseMatch}
              className="w-full sm:w-auto min-h-[44px] flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold uppercase tracking-wider active:scale-95 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              Continue to Tournament Hub
            </button>
          )}
        </div>
      </div>

      {/* Nail-Biter Alert Banner */}
      {nailBiterAlert && (
        <div className="pointer-events-none rounded-2xl border-2 border-rose-400 bg-gradient-to-r from-rose-600/35 via-amber-500/30 to-rose-600/35 px-4 py-3 text-center shadow-[0_0_28px_rgba(244,63,94,0.45)] animate-pulse">
          <div className="font-display text-lg sm:text-2xl font-extrabold uppercase tracking-widest text-amber-200">
            {nailBiterAlert}
          </div>
          <div className="text-[11px] font-semibold text-rose-100">
            Auto-switched to 1x TV Broadcast Speed
          </div>
        </div>
      )}

      {/* 1.8s Live Signature Trigger Broadcast Toast */}
      {signatureBanner && (
        <div
          className={`pointer-events-none rounded-2xl border-2 px-4 py-2.5 text-center shadow-2xl transition-all ${
            signatureBanner.personality === 'AGGRESSIVE'
              ? signatureBanner.type === 'FRUSTRATED'
                ? 'bg-gradient-to-r from-rose-950/90 via-rose-900/90 to-slate-950 border-rose-400 shadow-[0_0_24px_rgba(244,63,94,0.45)]'
                : 'bg-gradient-to-r from-orange-600/40 via-amber-500/35 to-orange-600/40 border-orange-300 shadow-[0_0_24px_rgba(249,115,22,0.45)]'
              : signatureBanner.personality === 'COOL'
              ? 'bg-gradient-to-r from-cyan-600/35 via-sky-500/30 to-cyan-600/35 border-cyan-300 shadow-[0_0_24px_rgba(34,211,238,0.45)]'
              : 'bg-gradient-to-r from-indigo-600/40 via-purple-500/35 to-indigo-600/40 border-indigo-300 shadow-[0_0_24px_rgba(129,140,248,0.45)]'
          }`}
        >
          <div className="font-display text-base sm:text-xl font-extrabold uppercase tracking-wider text-white">
            {PERSONALITY_META[signatureBanner.personality]?.emoji || '⚡'}{' '}
            {signatureBanner.playerName}: {signatureBanner.label}
          </div>
          {signatureBanner.detail && (
            <div className="text-[11px] font-semibold text-slate-200">
              {signatureBanner.detail}
            </div>
          )}
        </div>
      )}

      {/* 5-Stage Server-Synced Pre-Match Venue Report, Toss & Post-Toss XI Lock */}
      {isPreMatchStage && (
        <PreMatchSequence
          match={match}
          myTeamId={myTeamId}
          myTeam={myTeam}
          clockOffset={clockOffset}
          onSubmitTossCall={onSubmitTossCall}
          onSubmitTossDecision={onSubmitTossDecision}
          onLockPostTossXI={onLockPostTossXI}
        />
      )}

      {/* 5-second Live DRS Review Prompt Banner */}
      {match.status === 'DRS_PROMPT' && match.pendingDrs && (
        <div className="rounded-3xl border-2 border-cyan-400 bg-gradient-to-br from-cyan-950/90 via-slate-900 to-indigo-950/90 p-4 sm:p-5 text-center space-y-3 shadow-[0_0_40px_rgba(34,211,238,0.3)] animate-pulse">
          <div className="flex items-center justify-center gap-2 text-xs font-extrabold uppercase tracking-widest text-cyan-300">
            <ShieldAlert className="w-4 h-4" />
            {match.pendingDrs.reviewType === 'LBW' ? 'Huge LBW Appeal!' : 'Edge Appeal Behind!'} •{' '}
            <span className="font-mono tabular-nums text-amber-300">{drsPromptSec}s</span>
          </div>
          <div className="font-display text-lg sm:text-2xl font-extrabold text-white">
            On-Field: <span className="text-amber-300">{(match.pendingDrs.onFieldDecision || '').replace('_', ' ')}</span> • {match.pendingDrs.batterName} vs {match.pendingDrs.bowlerName}
          </div>
          {myTeamId && myTeamId === match.pendingDrs.affectedTeamId ? (
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => onSubmitDrsDecision?.(true)}
                className="min-w-[160px] min-h-[46px] px-5 py-2.5 rounded-2xl bg-gradient-to-r from-cyan-400 to-sky-300 hover:from-cyan-300 hover:to-sky-200 text-slate-950 font-display text-lg font-extrabold uppercase tracking-wider shadow-lg active:scale-95 transition"
              >
                Signal &ldquo;T&rdquo; Review
              </button>
              <button
                type="button"
                onClick={() => onSubmitDrsDecision?.(false)}
                className="min-w-[140px] min-h-[46px] px-5 py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 font-bold text-xs uppercase tracking-wider active:scale-95 transition"
              >
                Accept Decision
              </button>
            </div>
          ) : (
            <div className="text-xs font-semibold text-slate-300">
              Waiting for {match.pendingDrs.affectedTeamName} captain to review ({drsPromptSec}s)…
            </div>
          )}
        </div>
      )}

      {/* Synced 15s Strategic Timeout Overlay */}
      {isStrategicTimeout && (
        <div className="rounded-3xl border-2 border-cyan-400 bg-gradient-to-br from-cyan-950/90 via-slate-900/95 to-indigo-950/90 p-5 sm:p-6 text-center space-y-3 shadow-[0_0_40px_rgba(34,211,238,0.28)]">
          <div className="flex items-center justify-center gap-2 text-xs font-extrabold uppercase tracking-widest text-cyan-300">
            <Timer className="w-4 h-4" /> Strategic Timeout • {timeoutSec}s Remaining
          </div>
          <div className="font-display text-2xl sm:text-3xl font-extrabold uppercase text-white">
            STRATEGIC TIMEOUT CALLED BY {match.timeout.teamName}
          </div>
          {match.timeout.clearedEffects?.length > 0 ? (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {match.timeout.clearedEffects.map((msg, i) => (
                <span
                  key={i}
                  className="text-xs font-bold px-3 py-1 rounded-xl bg-amber-500/20 border border-amber-400/50 text-amber-200"
                >
                  ⚡ {msg}
                </span>
              ))}
            </div>
          ) : (
            <div className="text-xs text-slate-300">
              Both captains regrouping for the next over (no active streaks to clear).
            </div>
          )}
          {isPlayingCaptain && (
            <button
              type="button"
              disabled={myTimeoutReady}
              onClick={() => onStrategicTimeoutReady?.()}
              className={`min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl text-xs font-extrabold uppercase tracking-wider active:scale-95 transition ${
                myTimeoutReady
                  ? 'bg-emerald-500/25 border border-emerald-400/60 text-emerald-200 cursor-default'
                  : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-lg'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              {myTimeoutReady ? 'Ready! Waiting for Opponent…' : 'Resume Ready'}
            </button>
          )}
        </div>
      )}

      {/* Pre-Match Toss Banner */}
      {isToss && match.toss && (
        <div className="bg-gradient-to-r from-amber-500/20 via-indigo-500/20 to-emerald-500/20 border border-amber-400/50 rounded-3xl p-5 sm:p-6 text-center space-y-2 shadow-xl animate-pulse">
          <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-widest text-amber-300">
            <Coins className="w-4 h-4" /> Pre-Match Toss Call
          </div>
          <div className="font-display text-xl sm:text-3xl font-extrabold text-white">
            {match.toss.bannerText}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <span
              className={`text-[11px] font-extrabold uppercase tracking-wider px-3 py-1 rounded-full border ${
                match.innings2Condition === 'HEAVY_DEW'
                  ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                  : match.innings2Condition === 'SPIN_DETERIORATION'
                  ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                  : 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
              }`}
            >
              Innings 2 Forecast:{' '}
              {match.innings2Condition === 'HEAVY_DEW'
                ? '💧 Heavy Dew Expected'
                : match.innings2Condition === 'SPIN_DETERIORATION'
                ? '🏜️ Spin Deterioration'
                : '☀️ Clear Conditions'}
            </span>
          </div>
          <div className="text-xs text-slate-300">First ball coming up shortly…</div>
        </div>
      )}

      {/* Super Over Intro Banner */}
      {match.status === 'SUPER_OVER_INTRO' && (
        <div className="bg-gradient-to-r from-purple-600/35 via-amber-500/30 to-rose-600/35 border-2 border-amber-300 rounded-3xl p-6 text-center space-y-2 shadow-[0_0_40px_rgba(245,158,11,0.35)] animate-pulse">
          <div className="font-display text-3xl sm:text-5xl font-extrabold uppercase tracking-widest text-amber-300">
            ⚡ SUPER OVER!
          </div>
          <div className="text-sm font-bold text-white">
            Match Tied! {match.superOver?.team1?.name} will bat first (1 over, max 2 wickets).
          </div>
        </div>
      )}

      {/* Super Over Shootout Card */}
      {match.superOver?.firstInnings && (
        <div className="bg-gradient-to-br from-purple-950/60 via-slate-900 to-amber-950/40 border border-amber-400/70 rounded-3xl p-4 sm:p-5 space-y-3 shadow-[0_0_30px_rgba(168,85,247,0.28)]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-lg font-extrabold uppercase tracking-wider text-amber-300">
              ⚡ Super Over Shootout
            </span>
            {match.superOver.resolvedBy === 'BOUNDARY_COUNT' && (
              <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-purple-500/25 border border-purple-400/50 text-purple-200">
                Boundary Count Tie-Break
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {[match.superOver.firstInnings, match.superOver.secondInnings]
              .filter(Boolean)
              .map((soInn, idx) => (
                <div
                  key={idx}
                  className="bg-slate-950/85 border border-slate-700/80 rounded-2xl p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] uppercase font-bold text-slate-400">
                        Super Over Inn {idx + 1} • vs {soInn.bowlerName}
                      </div>
                      <div className="text-sm font-bold text-white truncate">{soInn.teamName}</div>
                    </div>
                    <div className="font-mono tabular-nums text-xl font-extrabold text-amber-300 shrink-0">
                      {soInn.runs}/{soInn.wickets}{' '}
                      <span className="text-xs text-slate-400 font-normal">({soInn.overs})</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {soInn.balls.map((ball, bi) => (
                      <BallPill key={bi} ball={ball} />
                    ))}
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Unified Compact Broadcast Score Header (visible on ALL screens: mobile + desktop) */}
      <div className="block bg-slate-900/95 border border-slate-800 rounded-3xl p-3.5 sm:p-5 space-y-3 sm:space-y-4 shadow-xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <TeamLogo
              logo={match.battingTeam.logo}
              color={match.battingTeam.color}
              size="lg"
            />
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                {match.currentInnings === 1 ? '1st Innings Batting' : '2nd Innings Chasing'}
              </div>
              <div className="font-display text-2xl font-extrabold text-white">
                {match.battingTeam.name}
              </div>
              <div className="flex items-baseline gap-3 mt-0.5 tabular-nums">
                <span className="font-mono text-4xl font-extrabold text-amber-300">
                  {displayRuns}/{displayWickets}
                </span>
                <span className="font-mono text-lg font-bold text-slate-300">
                  ({displayOvers} ov)
                </span>
                {isPaused && (
                  <span className="text-[11px] font-extrabold uppercase tracking-widest px-2.5 py-0.5 rounded-lg bg-amber-500/20 border border-amber-400/60 text-amber-200">
                    ⏸️ Match Paused
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="bg-slate-950/85 border border-slate-800 rounded-2xl px-4 py-3 text-sm space-y-1 min-w-[240px] tabular-nums">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>
                CRR: <strong className="font-mono text-white">{displayCrr}</strong>
              </span>
              {displayRrr !== null && (
                <span>
                  RRR: <strong className="font-mono text-amber-300">{displayRrr}</strong>
                </span>
              )}
            </div>
            {match.target !== null ? (
              <div className="text-xs font-semibold text-slate-200">
                Target: <strong className="font-mono text-emerald-300">{match.target}</strong> •{' '}
                {isFinished ? (
                  <span className="text-emerald-400">{match.resultText}</span>
                ) : (
                  <span>
                    Need <strong className="text-amber-300">{displayRunsNeeded}</strong> off{' '}
                    <strong className="text-white">{displayBallsRemaining}</strong> balls
                  </span>
                )}
              </div>
            ) : (
              <div className="text-xs text-slate-400 flex items-center gap-2">
                <TeamLogo logo={match.bowlingTeam.logo} color={match.bowlingTeam.color} size="xs" />
                <span>
                  Bowling: <strong className="text-slate-200">{match.bowlingTeam.name}</strong>
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold tabular-nums">
            <span className="flex items-center gap-1.5" style={{ color: match.teamA.color }}>
              {match.teamA.name} <span className="font-mono">{probA}%</span>
              <DrsDots count={drsA} />
            </span>
            <span className="text-[10px] uppercase tracking-widest text-slate-400">
              Live Win Probability • DRS Dots
            </span>
            <span className="flex items-center gap-1.5" style={{ color: match.teamB.color }}>
              <DrsDots count={drsB} />
              <span className="font-mono">{probB}%</span> {match.teamB.name}
            </span>
          </div>
          <div className="h-3 w-full rounded-full overflow-hidden bg-slate-800 flex border border-slate-700">
            <div
              className="h-full transition-all duration-500"
              style={{ width: `${probA}%`, backgroundColor: match.teamA.color }}
            />
            <div
              className="h-full transition-all duration-500"
              style={{ width: `${probB}%`, backgroundColor: match.teamB.color }}
            />
          </div>
          {(auraA?.label || auraB?.label) && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80 text-[10px]">
              {auraA?.label && (
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border font-bold ${PERSONALITY_META[match.teamA.captainPersonality]?.badgeClass || 'bg-slate-800 border-slate-700 text-slate-300'}`}>
                  <span>(C)</span>
                  <span>{PERSONALITY_META[match.teamA.captainPersonality]?.emoji}</span>
                  <span>{auraA.effect ? `${auraA.label}: ${auraA.effect}` : auraA.label}</span>
                </span>
              )}
              {auraB?.label && (
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border font-bold ${PERSONALITY_META[match.teamB.captainPersonality]?.badgeClass || 'bg-slate-800 border-slate-700 text-slate-300'}`}>
                  <span>(C)</span>
                  <span>{PERSONALITY_META[match.teamB.captainPersonality]?.emoji}</span>
                  <span>{auraB.effect ? `${auraB.label}: ${auraB.effect}` : auraB.label}</span>
                </span>
              )}
            </div>
          )}

          {/* SINGLE Current Over Balls Strip inside Top Broadcast Header */}
          <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1 shrink-0">
                Over {match.lastOver?.overNo ?? Math.floor((match.balls || 0) / 6) + 1}:
              </span>
              {displayOverBalls.length === 0 ? (
                <span className="text-[10px] text-slate-500 italic">Waiting for ball 1…</span>
              ) : (
                displayOverBalls.map((b, idx) => (
                  <BallPill key={`${match.lastOver?.overNo || 0}-${idx}`} ball={typeof b === 'string' ? b : b.outcome} />
                ))
              )}
            </div>

            {plannedBowlerNotice && (
              <div className="inline-flex items-center gap-2 text-[11px] font-semibold bg-cyan-950/70 border border-cyan-400/50 text-cyan-200 px-3 py-1 rounded-full">
                <span>Next: <strong>{plannedBowlerNotice.bowlerName}</strong> (Planned)</span>
                {myTeamId === match.bowlingTeam?.id && (
                  <button
                    type="button"
                    onClick={() => setChangeBowlerOpen(true)}
                    className="text-amber-300 hover:underline font-bold"
                  >
                    [Change]
                  </button>
                )}
              </div>
            )}
          </div>
          {(showDewConditionBadge || match.ballChanged || showWetBallControl) && (
            <div className="pt-1 flex items-center justify-between gap-2">
              {renderConditionPills()}
            </div>
          )}
        </div>
      </div>

      {/* Finished Result + POTM Banner */}
      {match.impactSubs?.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {match.impactSubs.map((sub) => (
            <div
              key={sub.id}
              className="inline-flex items-center gap-2 text-[11px] font-bold px-3 py-1.5 rounded-xl bg-purple-500/20 border border-purple-400/50 text-purple-200"
            >
              <span>⚡ IMPACT ({sub.teamName}):</span>
              <span className="text-emerald-300">IN {sub.playerIn}</span>
              <span className="text-slate-400">•</span>
              <span className="text-rose-300">OUT {sub.playerOut}</span>
            </div>
          ))}
        </div>
      )}

      {isFinished && (
        <div className="space-y-4">
          <div className="bg-gradient-to-r from-emerald-500/20 via-slate-900 to-amber-500/20 border border-emerald-400/50 rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center text-emerald-300 shrink-0">
                <Trophy className="w-6 h-6" />
              </div>
              <div>
                <div className="text-[11px] font-bold uppercase tracking-widest text-emerald-300">
                  Final Result
                </div>
                <div className="font-display text-xl sm:text-2xl font-extrabold text-white">
                  {match.resultText}
                </div>
              </div>
            </div>

            {match.mvpPlayer && (
              <div className="flex items-center gap-3 bg-slate-950/90 border border-amber-500/40 rounded-2xl px-4 py-2.5">
                <PlayerAvatar player={match.mvpPlayer} size="md" />
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-widest text-amber-400 flex items-center gap-1">
                    <Award className="w-3.5 h-3.5" /> Player of the Match
                  </div>
                  <div className="text-sm font-extrabold text-white">{match.mvp}</div>
                </div>
              </div>
            )}
          </div>

          {/* Post-Match Actions: Download Scorecard PNG + Host Rematch With Same Squads */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/90 border border-slate-800 rounded-2xl p-3.5">
            <button
              type="button"
              onClick={() => downloadScorecardPng(match)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-extrabold uppercase tracking-wider active:scale-95 transition shadow"
            >
              <Download className="w-4 h-4" />
              Download Scorecard PNG
            </button>

            {isHost && onRematchWithVenue && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={rematchVenue}
                  onChange={(e) => setRematchVenue(e.target.value)}
                  className="text-xs font-bold bg-slate-950 border border-slate-700 text-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:border-amber-400"
                >
                  {VENUE_OPTIONS.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.shortName || v.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => onRematchWithVenue(rematchVenue)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold uppercase tracking-wider active:scale-95 transition shadow"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Rematch Same Squads
                </button>
              </div>
            )}
          </div>

          {/* Auto-Generated Top 4 Match Turning Points Timeline */}
          {match.turningPoints?.length > 0 && (
            <div className="bg-slate-900/90 border border-indigo-500/35 rounded-3xl p-4 space-y-3">
              <div className="text-xs font-extrabold uppercase tracking-widest text-indigo-300">
                ⚡ Match Turning Points
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {match.turningPoints.slice(0, 4).map((tp, idx) => (
                  <div
                    key={tp.id || idx}
                    className="flex items-start gap-2.5 rounded-2xl bg-slate-950/80 border border-slate-800 px-3 py-2.5"
                  >
                    <span className="shrink-0 w-7 h-7 rounded-lg bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 font-mono text-xs font-extrabold flex items-center justify-center">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-white">
                        <span className="font-mono text-amber-300 mr-1.5">[{tp.overBall}]</span>
                        {tp.title}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{tp.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Unified Responsive 2-Column Broadcast Layout (Mobile stack: Header -> Ground -> Crease -> Tactics -> Tabs) */}
      <div className="space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* LEFT (~65%): Hero 2D Animated Cricket Ground + 1-line delivery bar */}
          <div className="lg:col-span-8">
            <CricketGroundCanvas
              ref={groundCanvasRef}
              delivery={latestDelivery || match?.latestDelivery}
              deliveryBatch={deliveryBatch}
              fieldPreset={matchTactics?.fieldPreset || match?.tactics?.fieldPreset || 'BALANCED_RING'}
              venueName={match.venueName || match.venueShortName || 'IPL Stadium'}
              pitchType={match.pitchType || 'BALANCED'}
              accentColor={match.battingTeam?.color || '#F59E0B'}
              speedMultiplier={match?.speed || 1}
              onBallReveal={handleBallReveal}
            />
          </div>

          {/* RIGHT (~35%): Tight Combined Crease + Bowler Card + Role-Aware Tactics */}
          <div className="lg:col-span-4 space-y-3">
            {/* Compact Crease + Bowler Card */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <span>At The Crease</span>
                {displayIsLhbRhb && (
                  <span className="text-amber-300 font-extrabold">⚡ LHB–RHB +5%</span>
                )}
              </div>
              {stableCreaseRows
                .filter((row) => row.batter)
                .map(({ slotIndex, batter: bt }) => {
                  const isStriker = Boolean(displayStriker?.id && bt.id === displayStriker.id);
                  return (
                    <div
                      key={slotIndex}
                      className={`flex items-center justify-between gap-2 text-xs rounded-xl px-2.5 py-2 border transition-colors ${
                        isStriker
                          ? 'bg-slate-950/85 border-amber-400/60 shadow-[0_0_12px_rgba(245,158,11,0.12)]'
                          : 'bg-slate-950/50 border-slate-800/80'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">
                          {bt.name}
                          {isStriker && (
                            <span className="text-amber-300 font-extrabold ml-0.5">*</span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {bt.fours || 0}×4 • {bt.sixes || 0}×6 • SR{' '}
                          {bt.balls > 0 ? ((bt.runs * 100) / bt.balls).toFixed(0) : 0}
                        </div>
                      </div>
                      <div className="font-mono font-bold text-sm text-amber-300 shrink-0 tabular-nums">
                        {bt.runs ?? 0}
                        <span className="text-slate-400 text-xs font-normal">
                          ({bt.balls ?? 0})
                        </span>
                      </div>
                    </div>
                  );
                })}

              {displayBowler && (
                <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase text-sky-400">Bowler</div>
                    <div className="font-bold text-white truncate">{displayBowler.name}</div>
                  </div>
                  <div className="font-mono font-bold text-xs text-slate-200 shrink-0 tabular-nums">
                    {formatOversClean(displayBowler.oversDisplay || '0.0')} • {displayBowler.wickets || 0}/{displayBowler.runsConceded || 0}
                  </div>
                </div>
              )}
            </div>

            <TacticalControlsBar
              tactics={matchTactics || match?.tactics}
              isBattingCaptain={Boolean(myTeamId && myTeamId === match?.battingTeam?.id)}
              isBowlingCaptain={Boolean(myTeamId && myTeamId === match?.bowlingTeam?.id)}
              onSetTactics={onSetMatchTactics}
              onOpenChangeBowler={
                myTeamId === match?.bowlingTeam?.id ? () => setChangeBowlerOpen(true) : undefined
              }
            />

            {(myTeamId === match?.battingTeam?.id || myTeamId === match?.bowlingTeam?.id) && onCallStrategicTimeout && (
              <button
                type="button"
                onClick={onCallStrategicTimeout}
                className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-bold uppercase text-amber-200 transition"
              >
                Strategic Timeout
              </button>
            )}
          </div>
        </div>

        {/* Bottom Tabbed Drawer — ONLY ONE TAB RENDERS AT A TIME! */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-4 space-y-4">
          <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
            {[
              { id: 'wagon', label: 'Wagon Wheel' },
              { id: 'scorecard', label: 'Full Scorecard' },
              { id: 'matchups', label: 'Matchups & Log' }
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setBottomTab(t.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold uppercase tracking-wider transition ${
                  bottomTab === t.id
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-950/70 border border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {bottomTab === 'wagon' && (
            <div className="max-w-sm mx-auto">
              <WagonWheel
                shots={match.wagonShots || []}
                currentStrikerId={displayStriker?.id || null}
                title={`Wagon Wheel • Inn ${match.currentInnings}`}
              />
            </div>
          )}

          {bottomTab === 'scorecard' && renderScorecardTables(true)}

          {bottomTab === 'matchups' && (
            <CaptainsCommandCenter
              match={match}
              myTeamId={myTeamId}
              clockOffset={clockOffset}
              revealedBalls={revealedBalls}
              myQueuedNextBowlerId={myQueuedNextBowlerId}
              myQueuedNextBatterId={myQueuedNextBatterId}
              onQueueNextBowler={onQueueNextBowler}
              onSelectNextBowler={onSelectNextBowler}
              onQueueNextBatter={onQueueNextBatter}
              onCallStrategicTimeout={onCallStrategicTimeout}
              onTriggerLiveImpactSub={onTriggerLiveImpactSub}
            />
          )}
        </div>

        {/* Lightweight Change Bowler Popover */}
        {changeBowlerOpen && myTeamId === match?.bowlingTeam?.id && (
          <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-slate-900 border border-cyan-500/50 rounded-2xl p-4 space-y-3 shadow-2xl">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-cyan-200">
                  Override Next Over Bowler
                </span>
                <button
                  type="button"
                  onClick={() => setChangeBowlerOpen(false)}
                  className="text-xs text-slate-400 hover:text-white font-bold"
                >
                  Close
                </button>
              </div>
              <div className="space-y-1.5 max-h-64 overflow-y-auto">
                {(match.bowlingAttackSummary || []).map((bw) => (
                  <button
                    key={bw.id}
                    type="button"
                    disabled={bw.overs >= 4}
                    onClick={() => {
                      onQueueNextBowler?.(bw.id);
                      setChangeBowlerOpen(false);
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs disabled:opacity-40"
                  >
                    <span className="font-bold text-white">{bw.name}</span>
                    <span className="font-mono text-slate-400">{bw.overs || 0}/4 ov</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
