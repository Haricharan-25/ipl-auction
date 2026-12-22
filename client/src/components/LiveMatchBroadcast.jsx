import React, { useState } from 'react';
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
  Play
} from 'lucide-react';
import { TeamLogo } from './TeamCrests';
import { PlayerAvatar } from './PlayerAvatar';
import { PITCH_META } from '../utils/formatters';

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

const STANCE_OPTIONS = [
  { id: 'REBUILD', label: 'Rebuild', emoji: '🛡️', desc: '-30% W risk' },
  { id: 'BALANCED', label: 'Balanced', emoji: '⚖️', desc: 'Standard T20' },
  { id: 'ATTACK', label: 'Attack', emoji: '🔥', desc: '+25% 4/6 & W' }
];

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

function CommentaryTagPill({ tag }) {
  if (tag === '6') {
    return (
      <span className="shrink-0 w-9 text-center px-1 py-0.5 rounded bg-amber-400/25 border border-amber-400/70 text-amber-300 font-mono text-[10px] font-extrabold">
        6
      </span>
    );
  }
  if (tag === '4') {
    return (
      <span className="shrink-0 w-9 text-center px-1 py-0.5 rounded bg-sky-500/25 border border-sky-400/70 text-sky-300 font-mono text-[10px] font-extrabold">
        4
      </span>
    );
  }
  if (tag === 'W') {
    return (
      <span className="shrink-0 w-9 text-center px-1 py-0.5 rounded bg-rose-500/30 border border-rose-400/70 text-rose-200 font-mono text-[10px] font-extrabold">
        W
      </span>
    );
  }
  if (tag === 'DRS') {
    return (
      <span className="shrink-0 w-9 text-center px-1 py-0.5 rounded bg-cyan-500/25 border border-cyan-400/70 text-cyan-200 font-mono text-[9px] font-extrabold">
        DRS
      </span>
    );
  }
  if (tag === 'EVENT') {
    return (
      <span className="shrink-0 w-9 text-center px-1 py-0.5 rounded bg-purple-500/25 border border-purple-400/60 text-purple-200 font-mono text-[9px] font-extrabold">
        INFO
      </span>
    );
  }
  return (
    <span className="shrink-0 w-9 text-center px-1 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300 font-mono text-[10px] font-bold">
      {tag}
    </span>
  );
}

export function LiveMatchBroadcast({
  match,
  myTeamId,
  isHost,
  liveReveal = null,
  nailBiterAlert = '',
  onCycleSpeed,
  onTogglePause,
  onEndMatch,
  onCloseMatch,
  onSetBattingAggression,
  onRequestBallChange
}) {
  const [showScorecard, setShowScorecard] = useState(true);
  const [activeCardInn, setActiveCardInn] = useState(match.currentInnings === 2 ? 2 : 1);
  const [mobileTab, setMobileTab] = useState('live'); // 'live' | 'scorecard'

  if (!match) return null;

  const pitchInfo = PITCH_META[match.pitchType] || PITCH_META.BALANCED;
  const activeReveal =
    liveReveal && liveReveal.fixtureId === match.fixtureId ? liveReveal : null;
  const snap = activeReveal?.latestSnap || null;
  const isFinished = match.status === 'FINISHED' && (!activeReveal || activeReveal.showOverSummary);
  const isToss = match.status === 'TOSS';
  const isPaused = Boolean(match.isMatchPaused);

  const displayRuns = snap ? snap.teamRuns : match.runs;
  const displayWickets = snap ? snap.teamWickets : match.wickets;
  const displayOvers = snap ? snap.oversDisplay : match.overs;
  const displayCrr = snap ? snap.crr : match.crr;
  const displayRrr = snap ? snap.rrr : match.rrr;
  const displayRunsNeeded = snap ? snap.runsNeeded : match.runsNeeded;
  const displayBallsRemaining = snap ? snap.ballsRemaining : match.ballsRemaining;
  const displayWinProb = snap?.winProb || match.winProb;
  const displayStriker = snap?.strikerStats || match.striker;
  const displayNonStriker = snap?.nonStrikerStats || match.nonStriker;
  const displayBowler = snap?.bowlerStats || match.currentBowler;
  const displayIsLhbRhb = snap ? snap.isLhbRhbActive : match.isLhbRhbActive;
  const displayTeamDrs = snap?.teamDrsLeft || match.teamDrsLeft;

  const probA = displayWinProb?.[match.teamA.id] ?? 50;
  const probB = displayWinProb?.[match.teamB.id] ?? 50;

  const cardInnings =
    activeCardInn === 2 && match.secondInnings ? match.secondInnings : match.firstInnings;

  const isClutchOver = Boolean(match.lastOver?.events?.includes('CLUTCH_OVER'));
  const isBattingManager = Boolean(myTeamId && myTeamId === match.battingTeam?.id && !isFinished);
  const isBowlingManager = Boolean(myTeamId && myTeamId === match.bowlingTeam?.id && !isFinished);
  const activeStance = match.battingAggression || 'BALANCED';
  const queuedStance = match.pendingBattingAggression || null;
  const displayStance = queuedStance || activeStance;
  const drsA = displayTeamDrs?.[match.teamA.id] ?? 2;
  const drsB = displayTeamDrs?.[match.teamB.id] ?? 2;
  const commentaryFeed = activeReveal ? activeReveal.commentaryFeed || [] : match.commentaryFeed || [];
  const newestCommId = activeReveal?.newestCommentaryId || '';
  const revealedBalls = activeReveal
    ? activeReveal.revealedBalls || []
    : (match.lastOver?.balls || []).map((o, i) => ({ outcome: o, ballLabel: String(i + 1) }));
  const showOverSummary = activeReveal ? Boolean(activeReveal.showOverSummary) : Boolean(match.lastOver);
  const overSummary = activeReveal?.overSummary || match.lastOver?.overSummary || null;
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
              {showOverSummary && (
                <div className="rounded-xl p-2.5 bg-gradient-to-r from-slate-950 via-slate-900/95 to-slate-950 border border-amber-400/40 space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-widest text-amber-300 tabular-nums">
                    <span>End of Over {overSummary?.overNo ?? match.lastOver.overNo}</span>
                    <span>
                      {overSummary?.runs ?? match.lastOver.runs} runs •{' '}
                      {overSummary?.wickets ?? match.lastOver.wickets} wkt
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {overSummary?.text || match.lastOver.commentary}
                  </p>
                </div>
              )}
            </>
          ) : (
            <div className="text-xs text-slate-500 py-4">
              Over commentary appears ball-by-ball here.
            </div>
          )}
        </div>

        {/* Live Commentary Feed */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Live Commentary
            </span>
            <span className="text-[10px] font-mono text-slate-500 tabular-nums">
              {commentaryFeed.length} lines
            </span>
          </div>
          {commentaryFeed.length > 0 ? (
            <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
              {commentaryFeed.map((entry) => (
                <div
                  key={entry.id}
                  className={`flex items-start gap-2 rounded-xl px-2.5 py-2 border text-[11px] leading-snug transition-all ${
                    entry.id === newestCommId ? 'animate-commentary-flash' : ''
                  } ${
                    entry.tag === 'DRS'
                      ? 'bg-cyan-500/10 border-cyan-500/35 text-cyan-100'
                      : entry.tag === 'W'
                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-100'
                      : entry.tag === '6'
                      ? 'bg-amber-500/10 border-amber-500/30 text-amber-100'
                      : entry.tag === '4'
                      ? 'bg-sky-500/10 border-sky-500/25 text-sky-100'
                      : entry.tag === 'EVENT'
                      ? 'bg-purple-500/10 border-purple-500/25 text-purple-100'
                      : 'bg-slate-950/75 border-slate-800/80 text-slate-300'
                  }`}
                >
                  <CommentaryTagPill tag={entry.tag} />
                  <div className="min-w-0 flex-1 break-words">
                    {entry.overBall && (
                      <span className="font-mono text-[10px] text-slate-400 mr-1.5 tabular-nums">
                        {entry.overBall}
                      </span>
                    )}
                    <span>{entry.text}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-slate-500 py-3">
              Ball-by-ball broadcast lines will stream here.
            </div>
          )}
        </div>
      </div>

      {/* Batters & Bowler Cards + Batting Aggression Controls */}
      <div className="lg:col-span-7 space-y-4">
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
                      <div className="flex items-center gap-1.5 text-xs font-bold text-white">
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
                    <div className="text-sm font-bold text-white flex items-center gap-1.5">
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

        {/* Live Batting Aggression Controls (below Live Crease Card) */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Batting Aggression • {match.battingTeam?.name}
            </span>
            {queuedStance && queuedStance !== activeStance ? (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-300">
                Queued for next over: {queuedStance}
              </span>
            ) : (
              <span className="text-[10px] font-semibold text-slate-500">
                {isBattingManager ? 'Takes effect next over' : 'Read-only live stance'}
              </span>
            )}
          </div>

          {isBattingManager ? (
            <div className="grid grid-cols-3 gap-2">
              {STANCE_OPTIONS.map((opt) => {
                const isSelected = displayStance === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onSetBattingAggression?.(opt.id)}
                    className={`min-h-[46px] rounded-2xl border px-2 py-2 text-center transition active:scale-95 ${
                      isSelected
                        ? opt.id === 'ATTACK'
                          ? 'bg-rose-500/25 border-rose-400 text-rose-100 shadow-[0_0_14px_rgba(244,63,94,0.28)]'
                          : opt.id === 'REBUILD'
                          ? 'bg-sky-500/25 border-sky-400 text-sky-100 shadow-[0_0_14px_rgba(56,189,248,0.25)]'
                          : 'bg-amber-500/25 border-amber-400 text-amber-100 shadow-[0_0_14px_rgba(245,158,11,0.25)]'
                        : 'bg-slate-950/80 border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <div className="text-xs font-extrabold whitespace-nowrap">
                      {opt.emoji} {opt.label}
                    </div>
                    <div className="text-[10px] opacity-75">{opt.desc}</div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {STANCE_OPTIONS.filter((o) => o.id === activeStance).map((opt) => (
                <span
                  key={opt.id}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-extrabold uppercase tracking-wider ${
                    opt.id === 'ATTACK'
                      ? 'bg-rose-500/20 border-rose-400/60 text-rose-200'
                      : opt.id === 'REBUILD'
                      ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                      : 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                  }`}
                >
                  {opt.emoji} {opt.label} ({opt.desc})
                </span>
              ))}
              <span className="text-[11px] text-slate-400">
                Only {match.battingTeam?.name} can adjust aggression.
              </span>
            </div>
          )}
        </div>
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
      {/* Pinned Mobile Mini Scorebug */}
      <div className="md:hidden sticky top-2 z-30 bg-slate-950/95 backdrop-blur-xl border border-slate-700/80 rounded-2xl p-3 shadow-xl space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <TeamLogo logo={match.battingTeam.logo} color={match.battingTeam.color} size={26} />
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">{match.battingTeam.name}</div>
              <div className="font-mono tabular-nums text-base font-extrabold text-amber-300 leading-tight">
                {displayRuns}/{displayWickets}{' '}
                <span className="text-xs text-slate-300 font-normal">({displayOvers})</span>
              </div>
            </div>
          </div>

          <div className="text-right text-[11px] text-slate-300 tabular-nums shrink-0">
            <div>
              CRR <strong className="font-mono text-white">{displayCrr}</strong>
              {displayRrr !== null && (
                <span className="ml-2">
                  RRR <strong className="font-mono text-amber-300">{displayRrr}</strong>
                </span>
              )}
            </div>
            {match.target !== null && (
              <div className="text-[10px] text-emerald-300 font-semibold">
                Target {match.target} • {isFinished ? 'Done' : `${displayRunsNeeded} off ${displayBallsRemaining}b`}
              </div>
            )}
          </div>
        </div>
        {isPaused && (
          <div className="text-center text-[10px] font-extrabold uppercase tracking-widest py-1 rounded-lg bg-amber-500/20 border border-amber-400/60 text-amber-200">
            ⏸️ Match Paused
          </div>
        )}

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10px] font-bold tabular-nums gap-1">
            <span className="flex items-center min-w-0 truncate" style={{ color: match.teamA.color }}>
              <span className="truncate">{match.teamA.name}</span>
              <span className="ml-1 shrink-0">{probA}%</span>
              <DrsDots count={drsA} />
            </span>
            <span className="flex items-center min-w-0 truncate" style={{ color: match.teamB.color }}>
              <DrsDots count={drsB} />
              <span className="mx-1 shrink-0">{probB}%</span>
              <span className="truncate">{match.teamB.name}</span>
            </span>
          </div>
          <div className="h-2 w-full rounded-full overflow-hidden bg-slate-800 flex">
            <div className="h-full transition-all duration-500" style={{ width: `${probA}%`, backgroundColor: match.teamA.color }} />
            <div className="h-full transition-all duration-500" style={{ width: `${probB}%`, backgroundColor: match.teamB.color }} />
          </div>
        </div>
        {(showDewConditionBadge || match.ballChanged || showWetBallControl) && (
          <div className="pt-0.5">{renderConditionPills()}</div>
        )}
      </div>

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
            Pitch: {pitchInfo.label} ({pitchInfo.par})
          </span>
        </div>

        {/* Host Pacing Controls */}
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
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

      {/* Desktop Top Broadcast Scorebug */}
      <div className="hidden md:block bg-slate-900/95 border border-slate-800 rounded-3xl p-5 space-y-4 shadow-xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <TeamLogo
              logo={match.battingTeam.logo}
              color={match.battingTeam.color}
              size={54}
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
                <TeamLogo logo={match.bowlingTeam.logo} color={match.bowlingTeam.color} size={18} />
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
      )}

      {/* Mobile 2-Tab Switcher: Live Over | Scorecard */}
      <div className="md:hidden space-y-3">
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-1.5 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setMobileTab('live')}
            className={`min-h-[42px] py-2 px-3 rounded-xl text-xs font-extrabold uppercase tracking-wider active:scale-95 transition ${
              mobileTab === 'live'
                ? 'bg-amber-500 text-slate-950 shadow'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            Live Over
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('scorecard')}
            className={`min-h-[42px] py-2 px-3 rounded-xl text-xs font-extrabold uppercase tracking-wider active:scale-95 transition ${
              mobileTab === 'scorecard'
                ? 'bg-amber-500 text-slate-950 shadow'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            Scorecard
          </button>
        </div>

        {mobileTab === 'live' ? (
          renderLiveOverAndCrease()
        ) : (
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-3.5">
            {renderScorecardTables(true)}
          </div>
        )}
      </div>

      {/* Desktop View: Live Over + Expandable Full Scorecard */}
      <div className="hidden md:block space-y-4">
        {renderLiveOverAndCrease()}

        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-4 sm:p-5 space-y-4">
          <button
            type="button"
            onClick={() => setShowScorecard((v) => !v)}
            className="w-full flex items-center justify-between text-left"
          >
            <span className="font-display text-lg font-bold uppercase text-white">
              Full Match Scorecard
            </span>
            <span className="flex items-center gap-1 text-xs text-slate-400">
              {showScorecard ? 'Hide' : 'Expand'}
              {showScorecard ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </span>
          </button>

          {showScorecard && renderScorecardTables(false)}
        </div>
      </div>
    </div>
  );
}
