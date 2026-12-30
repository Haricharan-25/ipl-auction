import React, { useEffect, useRef, useState } from 'react';
import {
  Trophy,
  RefreshCw,
  Users,
  Award,
  Sparkles,
  Home,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  Flame,
  Gem,
  Shield,
  Play,
  FastForward,
  Crown,
  Volume2,
  VolumeX,
  Mic,
  MicOff,
  Download
} from 'lucide-react';
import { TeamLogo, ChampionBadge } from './TeamCrests';
import { SquadDrawer } from './SquadDrawer';
import { PlayerAvatar } from './PlayerAvatar';
import { LiveMatchBroadcast } from './LiveMatchBroadcast';
import { MatchErrorBoundary } from './MatchErrorBoundary';
import { ChampionshipCeremony } from './ChampionshipCeremony';
import { SeasonWinnerAnimation } from './SeasonWinnerAnimation';
import { downloadChampionPoster } from '../utils/generateChampionPoster';
import { announcerVoice } from '../utils/announcerVoice';
import { formatLakhs, PITCH_META } from '../utils/formatters';

export function LeagueScreen({
  room,
  myTeamId,
  muted = false,
  voiceEnabled = false,
  clockOffset = 0,
  onToggleMute,
  onToggleVoice,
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
  onWatchNextMatch,
  onCycleMatchSpeed,
  onToggleMatchPause,
  onEndMatch,
  onCloseLiveMatch,
  onSimRemainingLeague,
  onSelectNextBowler,
  onQueueNextBowler,
  onQueueNextBatter,
  onTriggerLiveImpactSub,
  onLockPostTossXI,
  onCallStrategicTimeout,
  onStrategicTimeoutReady,
  onSubmitDrsDecision,
  onRematchWithVenue,
  onExportSnapshot,
  onSubmitTossCall,
  onSubmitTossDecision,
  onRequestBallChange,
  onRematch,
  onPlayAgain,
  onLeaveRoom,
  onSendReaction,
  championSummary = null,
  socket = null
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTeamId, setDrawerTeamId] = useState(myTeamId);
  const [expandedMatchNo, setExpandedMatchNo] = useState(null);
  const [ceremonyOpen, setCeremonyOpen] = useState(false);
  const [winnerAnimOpen, setWinnerAnimOpen] = useState(false);
  const ceremonyShownForRef = useRef('');

  const isHost = room.hostId === myTeamId;
  const tournament = room.tournament;
  const league = room.leagueResult;
  const activeSummary = championSummary || tournament?.seasonSummary || null;
  const liveMatchForGate = tournament?.liveMatch || null;
  const activeRevealForGate =
    liveReveal && liveMatchForGate && liveReveal.fixtureId === liveMatchForGate.fixtureId
      ? liveReveal
      : null;
  const finalBallSettled =
    !liveMatchForGate ||
    (liveMatchForGate.status === 'FINISHED' &&
      (!activeRevealForGate || activeRevealForGate.overDone));

  // Synced trigger: wait until Final's winning ball finishes animating before launching stage Cup Lift!
  useEffect(() => {
    if (tournament?.stage !== 'COMPLETED' || !activeSummary?.completedAt) return undefined;
    if (!finalBallSettled) return undefined;
    if (ceremonyShownForRef.current === activeSummary.completedAt) return undefined;
    const tid = setTimeout(() => {
      ceremonyShownForRef.current = activeSummary.completedAt;
      setWinnerAnimOpen(true);
    }, 650);
    return () => clearTimeout(tid);
  }, [tournament?.stage, activeSummary?.completedAt, finalBallSettled]);

  if (!tournament && !league) return null;

  const standings = tournament?.standings || league?.standings || [];
  const completedMatches = tournament?.completedMatches || league?.matches || [];
  const awards = tournament?.awards || league?.awards;
  const liveMatch = tournament?.liveMatch || null;
  const nextFixture = tournament?.nextFixture || null;
  const isCompleted = tournament?.stage === 'COMPLETED';
  const champion = isCompleted ? tournament.champion : null;
  const pitchMeta = PITCH_META[tournament?.pitchType || room.settings?.pitchType || 'RANDOM'] || PITCH_META.RANDOM;

  const inspectTeam = (teamId) => {
    setDrawerTeamId(teamId);
    setDrawerOpen(true);
  };

  return (
    <div className="min-h-[100dvh] px-3 sm:px-4 py-4 sm:py-8 max-w-6xl mx-auto space-y-5 sm:space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-widest text-slate-400">
          <span>
            IPL Tournament Hub • Room <span className="font-mono text-amber-300">{room.code}</span>
          </span>
          <span className={`px-2 py-0.5 rounded border text-[10px] ${pitchMeta.badgeClass}`}>
            Pitch Setting: {pitchMeta.label}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {onToggleMute && (
            <button
              type="button"
              onClick={onToggleMute}
              title={muted ? 'Unmute Stadium SFX' : 'Mute Stadium SFX'}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 active:scale-95 transition"
            >
              {muted ? (
                <VolumeX className="w-4 h-4 text-rose-400" />
              ) : (
                <Volume2 className="w-4 h-4 text-emerald-400" />
              )}
            </button>
          )}
          {onToggleVoice && announcerVoice.isSupported() && (
            <button
              type="button"
              onClick={onToggleVoice}
              title={voiceEnabled ? 'Turn Announcer Voice OFF' : 'Turn Announcer Voice ON'}
              className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border text-xs font-bold active:scale-95 transition ${
                voiceEnabled
                  ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-600 text-slate-300'
              }`}
            >
              {voiceEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
              <span className="hidden sm:inline">{voiceEnabled ? 'Voice ON' : 'Voice OFF'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => inspectTeam(myTeamId)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-white"
          >
            <Users className="w-4 h-4 text-amber-400" />
            Inspect All Squads
          </button>
          {isHost && onExportSnapshot && (
            <button
              type="button"
              onClick={onExportSnapshot}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/50 text-indigo-200 text-xs font-bold"
              title="Download Auction Squad Snapshot (.json)"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Export Snapshot</span>
            </button>
          )}
          {isHost && (
            <>
              <button
                type="button"
                onClick={onRematch}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-300 text-xs font-bold"
              >
                <RefreshCw className="w-4 h-4" />
                Reset Tournament
              </button>
              <button
                type="button"
                onClick={onPlayAgain}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
              >
                <RotateCcw className="w-4 h-4" />
                Play Again
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onLeaveRoom}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-300"
          >
            <Home className="w-4 h-4" />
            Leave Room
          </button>
        </div>
      </div>

      {/* Live Match Broadcast View (if active) */}
      {liveMatch ? (
        <MatchErrorBoundary onRecover={() => window.location.reload()}>
          <LiveMatchBroadcast
            match={liveMatch}
            myTeamId={myTeamId}
            myTeam={room.teams.find((t) => t.id === myTeamId) || null}
            isHost={isHost}
            clockOffset={clockOffset}
            liveReveal={liveReveal}
            nailBiterAlert={nailBiterAlert}
            signatureBanner={signatureBanner}
            myQueuedNextBowlerId={myQueuedNextBowlerId}
            myQueuedNextBatterId={myQueuedNextBatterId}
            matchTactics={matchTactics}
            latestDelivery={latestDelivery}
            deliveryBatch={deliveryBatch}
            plannedBowlerNotice={plannedBowlerNotice}
            onSetMatchTactics={onSetMatchTactics}
            onCycleSpeed={onCycleMatchSpeed}
            onTogglePause={onToggleMatchPause}
            onEndMatch={onEndMatch}
            onCloseMatch={onCloseLiveMatch}
            onSelectNextBowler={onSelectNextBowler}
            onQueueNextBowler={onQueueNextBowler}
            onQueueNextBatter={onQueueNextBatter}
            onTriggerLiveImpactSub={onTriggerLiveImpactSub}
            onLockPostTossXI={onLockPostTossXI}
            onCallStrategicTimeout={onCallStrategicTimeout}
            onStrategicTimeoutReady={onStrategicTimeoutReady}
            onSubmitDrsDecision={onSubmitDrsDecision}
            onRematchWithVenue={onRematchWithVenue}
            onSubmitTossCall={onSubmitTossCall}
            onSubmitTossDecision={onSubmitTossDecision}
            onRequestBallChange={onRequestBallChange}
          />
        </MatchErrorBoundary>
      ) : (
        <>
          {/* Grand Final Champion Banner */}
          {champion && (
            <div
              className="relative overflow-hidden rounded-3xl border p-6 sm:p-8 bg-slate-900/90 shadow-2xl flex flex-col sm:flex-row items-center justify-between gap-6"
              style={{
                borderColor: champion.color,
                boxShadow: `0 0 60px ${champion.color}28`
              }}
            >
              <div className="flex flex-col sm:flex-row items-center gap-5 text-center sm:text-left">
                <div className="relative">
                  <TeamLogo logo={champion.logo} color={champion.color} size="xl" />
                  <div className="absolute -top-2 -right-2 w-8 h-8 rounded-full bg-amber-400 text-slate-950 flex items-center justify-center shadow-lg">
                    <Trophy className="w-4 h-4" />
                  </div>
                </div>
                <div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-widest text-amber-300 mb-1">
                    <Sparkles className="w-3.5 h-3.5" />
                    Grand Final Champion Trophy
                  </div>
                  <h1 className="font-display text-4xl sm:text-5xl font-bold uppercase text-white">
                    {champion.teamName}
                  </h1>
                  <p className="text-sm text-emerald-300 font-semibold mt-1">
                    {tournament?.championMargin || champion.finalResult}
                  </p>
                  <p className="text-xs text-slate-300 mt-1">
                    League Record: {champion.won}W – {champion.lost}L •{' '}
                    <strong className="text-amber-300">{champion.points} Pts</strong> • NRR{' '}
                    <strong className="font-mono">
                      {champion.nrr >= 0 ? `+${champion.nrr.toFixed(3)}` : champion.nrr.toFixed(3)}
                    </strong>
                  </p>
                </div>
              </div>

              {champion.ratings && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-3 gap-3 text-center">
                    <div className="bg-slate-950/80 border border-slate-800 rounded-2xl px-4 py-3">
                      <div className="text-[10px] font-bold uppercase text-sky-400">BAT</div>
                      <div className="font-mono text-2xl font-bold text-white">{champion.ratings.batting}</div>
                    </div>
                    <div className="bg-slate-950/80 border border-slate-800 rounded-2xl px-4 py-3">
                      <div className="text-[10px] font-bold uppercase text-emerald-400">BOWL</div>
                      <div className="font-mono text-2xl font-bold text-white">{champion.ratings.bowling}</div>
                    </div>
                    <div className="bg-slate-950/80 border border-amber-500/40 rounded-2xl px-4 py-3">
                      <div className="text-[10px] font-bold uppercase text-amber-400">OVR</div>
                      <div className="font-mono text-2xl font-bold text-amber-300">{champion.ratings.overall}</div>
                    </div>
                  </div>
                  {activeSummary && (
                    <div className="flex flex-wrap gap-2 justify-center sm:justify-end">
                      <button
                        type="button"
                        onClick={() => setWinnerAnimOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs uppercase active:scale-95 transition"
                      >
                        <Trophy className="w-3.5 h-3.5" />
                        Replay Ceremony
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadChampionPoster(activeSummary)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-amber-400/40 text-amber-200 font-bold text-xs uppercase active:scale-95 transition"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Champion Poster
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Matchday Hub & Host Pacing Controls */}
          {!isCompleted && nextFixture && (
            <div className="bg-slate-900/90 border border-amber-500/35 rounded-3xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xl">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-widest px-2.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35">
                    {tournament?.stage === 'PLAYOFFS' ? 'IPL Playoffs' : 'League Stage'}
                  </span>
                  <span className="text-xs text-slate-400">
                    Next Fixture: <strong className="text-white">{nextFixture.title}</strong>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <div className="flex items-center gap-2">
                    <TeamLogo logo={nextFixture.teamALogo} color={nextFixture.teamAColor} size={28} />
                    <span className="font-display text-xl font-bold text-white">{nextFixture.teamAName}</span>
                  </div>
                  <span className="text-xs font-extrabold uppercase text-amber-400">vs</span>
                  <div className="flex items-center gap-2">
                    <TeamLogo logo={nextFixture.teamBLogo} color={nextFixture.teamBColor} size={28} />
                    <span className="font-display text-xl font-bold text-white">{nextFixture.teamBName}</span>
                  </div>
                </div>
              </div>

              {isHost ? (
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={onWatchNextMatch}
                    className="flex items-center gap-2 px-5 py-3 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-slate-950 font-extrabold text-xs uppercase tracking-wider shadow-lg shadow-emerald-500/20 active:scale-95 transition"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    Watch Next Match Live
                  </button>
                  {tournament?.stage === 'LEAGUE' && (
                    <button
                      type="button"
                      onClick={onSimRemainingLeague}
                      className="flex items-center gap-2 px-4 py-3 rounded-2xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/50 text-indigo-200 font-bold text-xs uppercase tracking-wider active:scale-95 transition"
                    >
                      <FastForward className="w-4 h-4" />
                      Sim Remaining League Matches
                    </button>
                  )}
                </div>
              ) : (
                <div className="text-xs font-semibold text-slate-400 bg-slate-950/80 border border-slate-800 px-4 py-2.5 rounded-xl">
                  Waiting for Host to start {nextFixture.title}…
                </div>
              )}
            </div>
          )}

          {/* Playoffs Bracket (shown once Playoffs start or completed) */}
          {tournament?.playoffFixtures?.length > 0 && (
            <div className="bg-slate-900/85 border border-slate-700/70 rounded-3xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-2xl font-bold uppercase text-white flex items-center gap-2">
                  <Crown className="w-5 h-5 text-amber-400" />
                  IPL Playoffs Bracket
                </h2>
                <span className="text-xs text-slate-400">
                  {standings.length >= 4
                    ? 'Q1 → Eliminator → Q2 → Grand Final'
                    : 'Direct Grand Final'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {tournament.playoffFixtures.map((pf) => {
                  const isNext = nextFixture?.id === pf.id;
                  return (
                    <div
                      key={pf.id}
                      className={`rounded-2xl border p-3.5 space-y-2 ${pf.status === 'COMPLETED'
                          ? 'bg-slate-950/85 border-emerald-500/35'
                          : isNext
                            ? 'bg-amber-500/10 border-amber-400/60'
                            : 'bg-slate-950/60 border-slate-800'
                        }`}
                    >
                      <div className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider">
                        <span className={pf.stage === 'FINAL' ? 'text-amber-300' : 'text-indigo-300'}>
                          {pf.title}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded ${pf.status === 'COMPLETED'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : isNext
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                        >
                          {pf.status}
                        </span>
                      </div>

                      <div className="space-y-1 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-white truncate">{pf.teamAName}</span>
                          {pf.result && (
                            <span className="font-mono text-slate-300 shrink-0">
                              {pf.result.firstInnings.teamId === pf.teamAId
                                ? `${pf.result.firstInnings.runs}/${pf.result.firstInnings.wickets}`
                                : `${pf.result.secondInnings.runs}/${pf.result.secondInnings.wickets}`}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-white truncate">{pf.teamBName}</span>
                          {pf.result && (
                            <span className="font-mono text-slate-300 shrink-0">
                              {pf.result.firstInnings.teamId === pf.teamBId
                                ? `${pf.result.firstInnings.runs}/${pf.result.firstInnings.wickets}`
                                : `${pf.result.secondInnings.runs}/${pf.result.secondInnings.wickets}`}
                            </span>
                          )}
                        </div>
                      </div>

                      {pf.result && (
                        <div className="text-[11px] font-semibold text-emerald-400 pt-1 border-t border-slate-800/80">
                          {pf.result.resultText}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Tournament Caps (Orange Cap, Purple Cap, Tournament MVP) */}
          {(tournament?.orangeCap || tournament?.purpleCap || tournament?.mvpAward) && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {tournament.orangeCap && (
                <div className="bg-gradient-to-br from-orange-500/15 to-slate-900 border border-orange-400/45 rounded-2xl p-4 flex items-center gap-3">
                  <PlayerAvatar player={tournament.orangeCap} size="md" />
                  <div className="min-w-0">
                    <div className="text-[10px] font-extrabold uppercase tracking-widest text-orange-400">
                      🧡 Orange Cap (Most Runs)
                    </div>
                    <div className="font-bold text-white truncate">{tournament.orangeCap.name}</div>
                    <div className="text-xs text-slate-300 truncate">
                      <strong className="font-mono text-orange-300">{tournament.orangeCap.runs} runs</strong> • SR{' '}
                      <span className="font-mono">{tournament.orangeCap.strikeRate}</span> ({tournament.orangeCap.teamName})
                    </div>
                  </div>
                </div>
              )}

              {tournament.purpleCap && (
                <div className="bg-gradient-to-br from-purple-500/15 to-slate-900 border border-purple-400/45 rounded-2xl p-4 flex items-center gap-3">
                  <PlayerAvatar player={tournament.purpleCap} size="md" />
                  <div className="min-w-0">
                    <div className="text-[10px] font-extrabold uppercase tracking-widest text-purple-300">
                      💜 Purple Cap (Most Wickets)
                    </div>
                    <div className="font-bold text-white truncate">{tournament.purpleCap.name}</div>
                    <div className="text-xs text-slate-300 truncate">
                      <strong className="font-mono text-purple-300">{tournament.purpleCap.wickets} wkts</strong> • Econ{' '}
                      <span className="font-mono">{tournament.purpleCap.economy}</span> ({tournament.purpleCap.teamName})
                    </div>
                  </div>
                </div>
              )}

              {tournament.mvpAward && (
                <div className="bg-gradient-to-br from-amber-500/15 to-slate-900 border border-amber-400/45 rounded-2xl p-4 flex items-center gap-3">
                  <PlayerAvatar player={tournament.mvpAward} size="md" />
                  <div className="min-w-0">
                    <div className="text-[10px] font-extrabold uppercase tracking-widest text-amber-300">
                      🏆 Tournament MVP
                    </div>
                    <div className="font-bold text-white truncate">{tournament.mvpAward.name}</div>
                    <div className="text-xs text-slate-300 truncate">
                      <strong className="font-mono text-amber-300">{tournament.mvpAward.impactPoints} pts</strong> ({tournament.mvpAward.teamName})
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Auction Awards */}
          {awards && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {awards.mostExpensive && (
                <div className="bg-slate-900/80 border border-amber-500/35 rounded-2xl p-4 flex items-center gap-3">
                  <PlayerAvatar player={awards.mostExpensive} size="md" />
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-widest text-amber-400 flex items-center gap-1">
                      <Flame className="w-3 h-3" /> Most Expensive Buy
                    </div>
                    <div className="font-bold text-white truncate">{awards.mostExpensive.playerName}</div>
                    <div className="text-xs text-slate-400 truncate">
                      <span style={{ color: awards.mostExpensive.teamColor }} className="font-semibold">
                        {awards.mostExpensive.teamName}
                      </span>{' '}
                      • <span className="font-mono font-bold text-amber-300">{formatLakhs(awards.mostExpensive.soldPrice)}</span>
                    </div>
                  </div>
                </div>
              )}

              {awards.bestBargain && (
                <div className="bg-slate-900/80 border border-emerald-500/35 rounded-2xl p-4 flex items-center gap-3">
                  <PlayerAvatar player={awards.bestBargain} size="md" />
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-widest text-emerald-400 flex items-center gap-1">
                      <Gem className="w-3 h-3" /> Best Bargain (OVR / Cr)
                    </div>
                    <div className="font-bold text-white truncate">{awards.bestBargain.playerName}</div>
                    <div className="text-xs text-slate-400 truncate">
                      OVR {awards.bestBargain.overall} at{' '}
                      <span className="font-mono font-bold text-emerald-300">{formatLakhs(awards.bestBargain.soldPrice)}</span> ({awards.bestBargain.teamName})
                    </div>
                  </div>
                </div>
              )}

              {awards.strongestXI && (
                <div className="bg-slate-900/80 border border-sky-500/35 rounded-2xl p-4 flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-sky-500/20 border border-sky-500/40 flex items-center justify-center text-sky-300 shrink-0">
                    <Shield className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-widest text-sky-400">
                      Strongest Playing XI
                    </div>
                    <div className="font-bold text-white truncate">{awards.strongestXI.teamName}</div>
                    <div className="text-xs text-slate-400">
                      OVR <strong className="font-mono text-sky-300">{awards.strongestXI.overall}</strong> • BAT {awards.strongestXI.batting} / BOWL {awards.strongestXI.bowling}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Points Table */}
          <div className="bg-slate-900/80 border border-slate-700/70 rounded-3xl p-5 sm:p-6 overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="font-display text-2xl font-bold uppercase text-white flex items-center gap-2">
                <Award className="w-5 h-5 text-amber-400" />
                Live Points Table &amp; XI Ratings
              </h2>
              <span className="text-xs text-slate-400">
                {standings.length >= 4 ? 'Top 4 qualify for IPL Playoffs' : 'Top 2 advance to Grand Final'}
              </span>
            </div>
            <table className="w-full text-left border-collapse min-w-[640px]">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                  <th className="py-2.5 px-2">#</th>
                  <th className="py-2.5 px-2">Franchise</th>
                  <th className="py-2.5 px-2 text-center">P</th>
                  <th className="py-2.5 px-2 text-center">W</th>
                  <th className="py-2.5 px-2 text-center">L</th>
                  <th className="py-2.5 px-2 text-center">Pts</th>
                  <th className="py-2.5 px-2 text-right">NRR</th>
                  <th className="py-2.5 px-2 text-center">BAT / BOWL / OVR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-sm">
                {standings.map((row, idx) => {
                  const cutoff = standings.length >= 4 ? 4 : 2;
                  const inPlayoffZone = idx < cutoff;
                  return (
                    <tr
                      key={row.teamId}
                      onClick={() => inspectTeam(row.teamId)}
                      className={`hover:bg-slate-800/40 cursor-pointer transition ${idx === cutoff - 1 && standings.length > cutoff ? 'border-b-2 border-amber-500/40' : ''
                        }`}
                    >
                      <td className="py-3 px-2 font-mono font-bold text-slate-400">
                        <span className={inPlayoffZone ? 'text-amber-300' : ''}>
                          {champion?.teamId === row.teamId ? '🏆' : inPlayoffZone ? `Q ${idx + 1}` : idx + 1}
                        </span>
                      </td>
                      <td className="py-3 px-2">
                        <div className="flex items-center gap-2.5">
                          <TeamLogo logo={row.logo} color={row.color} size="xs" />
                          <span className="font-bold text-white flex items-center gap-1.5 flex-wrap">
                            <span>{row.teamName}</span>
                            {(() => {
                              const roomTeam = room.teams.find((tm) => tm.id === row.teamId);
                              return (
                                <ChampionBadge
                                  titlesWon={roomTeam?.titlesWon}
                                  isDefendingChamp={roomTeam?.isDefendingChamp}
                                  compact
                                />
                              );
                            })()}
                            {row.teamId === myTeamId && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-slate-200">
                                You
                              </span>
                            )}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-2 text-center font-mono">{row.played}</td>
                      <td className="py-3 px-2 text-center font-mono text-emerald-400">{row.won}</td>
                      <td className="py-3 px-2 text-center font-mono text-rose-400">{row.lost}</td>
                      <td className="py-3 px-2 text-center font-mono font-bold text-amber-300">
                        {row.points}
                      </td>
                      <td className="py-3 px-2 text-right font-mono text-xs">
                        {row.nrr >= 0 ? `+${row.nrr.toFixed(3)}` : row.nrr.toFixed(3)}
                      </td>
                      <td className="py-3 px-2 text-center font-mono text-xs">
                        <span className="text-sky-300">{row.ratings.batting}</span> /{' '}
                        <span className="text-emerald-300">{row.ratings.bowling}</span> /{' '}
                        <strong className="text-amber-300">{row.ratings.overall}</strong>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Completed Match Results Feed */}
          {completedMatches.length > 0 && (
            <div className="bg-slate-900/80 border border-slate-700/70 rounded-3xl p-5 sm:p-6">
              <h2 className="font-display text-2xl font-bold uppercase text-white mb-4">
                Completed Match Results ({completedMatches.length} Matches — Click for Full Scorecard)
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {completedMatches.map((m) => {
                  const isExpanded = expandedMatchNo === m.matchNo;
                  const pitchBadge = PITCH_META[m.pitchType] || PITCH_META.BALANCED;
                  return (
                    <div
                      key={m.matchNo}
                      onClick={() => setExpandedMatchNo(isExpanded ? null : m.matchNo)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) =>
                        e.key === 'Enter' && setExpandedMatchNo(isExpanded ? null : m.matchNo)
                      }
                      className="bg-slate-950/75 hover:bg-slate-950 border border-slate-800 hover:border-slate-600 rounded-2xl p-4 space-y-2 cursor-pointer transition"
                    >
                      <div className="flex items-center justify-between text-[11px] text-slate-400 font-bold uppercase gap-2">
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="text-amber-300">{m.title || `Match ${m.matchNo}`}</span>
                          <span className={`px-1.5 py-0.5 rounded border text-[9px] ${pitchBadge.badgeClass}`}>
                            {pitchBadge.label}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <PlayerAvatar
                            player={m.mvpPlayer || { name: m.mvp, role: 'BAT', imageUrl: null }}
                            size="sm"
                            className="w-6 h-6"
                          />
                          <span className="text-amber-300">POTM: {m.mvp}</span>
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                          )}
                        </div>
                      </div>

                      <div className="space-y-1 text-sm">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-white flex items-center gap-2">
                            <span
                              className="w-2.5 h-2.5 rounded-full"
                              style={{ backgroundColor: m.teamA.color }}
                            />
                            {m.teamA.name}
                          </span>
                          <span className="font-mono font-bold text-slate-200">
                            {m.firstInnings.runs}/{m.firstInnings.wickets} ({m.firstInnings.overs})
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-white flex items-center gap-2">
                            <span
                              className="w-2.5 h-2.5 rounded-full"
                              style={{ backgroundColor: m.teamB.color }}
                            />
                            {m.teamB.name}
                          </span>
                          <span className="font-mono font-bold text-slate-200">
                            {m.secondInnings.runs}/{m.secondInnings.wickets} ({m.secondInnings.overs})
                          </span>
                        </div>
                      </div>

                      <div className="text-xs font-semibold text-emerald-400 pt-1 border-t border-slate-800/80">
                        {m.resultText}
                      </div>

                      {isExpanded && (
                        <div className="pt-2 border-t border-slate-800/80 space-y-2 text-[11px] text-slate-300">
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-400">{m.teamA.name} Top Bat:</span>
                            <span className="font-mono text-white">{m.firstInnings.topScorer}</span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-400">{m.teamB.name} Top Bowl:</span>
                            <span className="font-mono text-sky-300">{m.firstInnings.topBowler}</span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-400">{m.teamB.name} Top Bat:</span>
                            <span className="font-mono text-white">{m.secondInnings.topScorer}</span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-400">{m.teamA.name} Top Bowl:</span>
                            <span className="font-mono text-sky-300">{m.secondInnings.topBowler}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}

      <SquadDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        room={room}
        initialTeamId={drawerTeamId}
      />

      <SeasonWinnerAnimation
        isOpen={winnerAnimOpen}
        summary={activeSummary}
        roomCode={room.code}
        socket={socket}
        canSign={Boolean(myTeamId && activeSummary?.champion?.teamId === myTeamId)}
        onClose={() => setWinnerAnimOpen(false)}
        onOpenAwards={() => {
          setWinnerAnimOpen(false);
          setCeremonyOpen(true);
        }}
        onContinueOffSeason={() => {
          setWinnerAnimOpen(false);
          if (isHost && onCloseLiveMatch && tournament?.liveMatch) {
            onCloseLiveMatch();
          }
        }}
        onSendReaction={onSendReaction}
      />

      <ChampionshipCeremony
        isOpen={ceremonyOpen}
        summary={activeSummary}
        onClose={() => setCeremonyOpen(false)}
        onViewTrophyCabinet={() => {
          setCeremonyOpen(false);
          inspectTeam(activeSummary?.champion?.teamId || myTeamId);
        }}
        onContinueOffSeason={() => {
          setCeremonyOpen(false);
          if (isHost && onCloseLiveMatch && tournament?.liveMatch) {
            onCloseLiveMatch();
          }
        }}
        onSendReaction={onSendReaction}
      />
    </div>
  );
}
