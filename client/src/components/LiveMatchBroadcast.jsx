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
  Coins
} from 'lucide-react';
import { TeamLogo } from './TeamCrests';
import { PlayerAvatar } from './PlayerAvatar';
import { PITCH_META } from '../utils/formatters';

function BallPill({ ball }) {
  if (ball === 'W') {
    return (
      <span className="w-9 h-9 rounded-xl border border-rose-400/70 bg-rose-500/30 text-rose-200 font-extrabold text-sm flex items-center justify-center shadow-sm">
        W
      </span>
    );
  }
  if (ball === '6') {
    return (
      <span className="w-9 h-9 rounded-xl border border-amber-400/80 bg-amber-400/25 text-amber-300 font-extrabold text-sm flex items-center justify-center shadow-sm">
        6
      </span>
    );
  }
  if (ball === '4') {
    return (
      <span className="w-9 h-9 rounded-xl border border-sky-400/70 bg-sky-500/25 text-sky-300 font-extrabold text-sm flex items-center justify-center shadow-sm">
        4
      </span>
    );
  }
  return (
    <span className="w-9 h-9 rounded-xl border border-slate-700 bg-slate-800/90 text-slate-200 font-bold text-sm flex items-center justify-center">
      {ball}
    </span>
  );
}

export function LiveMatchBroadcast({
  match,
  isHost,
  onCycleSpeed,
  onEndMatch,
  onCloseMatch
}) {
  const [showScorecard, setShowScorecard] = useState(true);
  const [activeCardInn, setActiveCardInn] = useState(match.currentInnings === 2 ? 2 : 1);
  const [mobileTab, setMobileTab] = useState('live'); // 'live' | 'scorecard'

  if (!match) return null;

  const pitchInfo = PITCH_META[match.pitchType] || PITCH_META.BALANCED;
  const probA = match.winProb?.[match.teamA.id] ?? 50;
  const probB = match.winProb?.[match.teamB.id] ?? 50;
  const isFinished = match.status === 'FINISHED';
  const isToss = match.status === 'TOSS';

  const cardInnings =
    activeCardInn === 2 && match.secondInnings ? match.secondInnings : match.firstInnings;

  const renderLiveOverAndCrease = () => (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* 6-Ball Strip */}
      <div className="lg:col-span-5 bg-slate-900/90 border border-slate-800 rounded-3xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-400 tabular-nums">
            {match.lastOver
              ? `Inn ${match.lastOver.inningsNo} • Over ${match.lastOver.overNo} (${match.lastOver.runs}r, ${match.lastOver.wickets}w)`
              : 'Awaiting First Over'}
          </span>
          {match.lastOver && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-300 shrink-0">
              {match.lastOver.phase}
            </span>
          )}
        </div>

        {match.lastOver ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {match.lastOver.balls.map((ball, i) => (
                <BallPill key={i} ball={ball} />
              ))}
            </div>
            <p className="text-xs text-slate-300 leading-relaxed bg-slate-950/80 border border-slate-800/80 rounded-xl p-2.5">
              {match.lastOver.commentary}
            </p>
          </>
        ) : (
          <div className="text-xs text-slate-500 py-4">
            Over commentary appears ball-by-ball here.
          </div>
        )}
      </div>

      {/* Batters & Bowler Cards */}
      <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Crease Batters */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-4 space-y-2.5">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
            At The Crease
          </div>
          {[
            { p: match.striker, onStrike: true },
            { p: match.nonStriker, onStrike: false }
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
                    <div className="text-xs font-bold text-white truncate">
                      {p.name}
                      {onStrike && <span className="text-amber-400 ml-1">*</span>}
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
          {match.currentBowler ? (
            <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-950/90 border border-rose-500/30">
              <div className="flex items-center gap-3 min-w-0">
                <PlayerAvatar player={match.currentBowler} size="md" />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">
                    {match.currentBowler.name}
                  </div>
                  <div className="text-[11px] text-slate-400 tabular-nums">
                    Econ:{' '}
                    <strong className="font-mono text-slate-200">
                      {match.currentBowler.economy ?? 0}
                    </strong>
                  </div>
                </div>
              </div>
              <div className="text-right font-mono tabular-nums shrink-0">
                <div className="text-sm sm:text-base font-extrabold text-rose-300">
                  {match.currentBowler.oversDisplay || '0.0'}-
                  {match.currentBowler.maidens || 0}-
                  {match.currentBowler.runsConceded || 0}-
                  {match.currentBowler.wickets || 0}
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
                      <div className="font-semibold text-white truncate max-w-[150px]">
                        #{b.slot} {b.name}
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
                    <td className="py-1.5 pr-2 font-semibold text-white truncate max-w-[140px]">
                      {bw.name}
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
                {match.runs}/{match.wickets}{' '}
                <span className="text-xs text-slate-300 font-normal">({match.overs})</span>
              </div>
            </div>
          </div>

          <div className="text-right text-[11px] text-slate-300 tabular-nums shrink-0">
            <div>
              CRR <strong className="font-mono text-white">{match.crr}</strong>
              {match.rrr !== null && (
                <span className="ml-2">
                  RRR <strong className="font-mono text-amber-300">{match.rrr}</strong>
                </span>
              )}
            </div>
            {match.target !== null && (
              <div className="text-[10px] text-emerald-300 font-semibold">
                Target {match.target} • {isFinished ? 'Done' : `${match.runsNeeded} off ${match.ballsRemaining}b`}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10px] font-bold tabular-nums">
            <span style={{ color: match.teamA.color }}>
              {match.teamA.name} {probA}%
            </span>
            <span style={{ color: match.teamB.color }}>
              {probB}% {match.teamB.name}
            </span>
          </div>
          <div className="h-2 w-full rounded-full overflow-hidden bg-slate-800 flex">
            <div className="h-full transition-all duration-500" style={{ width: `${probA}%`, backgroundColor: match.teamA.color }} />
            <div className="h-full transition-all duration-500" style={{ width: `${probB}%`, backgroundColor: match.teamB.color }} />
          </div>
        </div>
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
                onClick={onCycleSpeed}
                className="flex-1 sm:flex-none min-h-[42px] flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-300 text-xs font-extrabold uppercase tracking-wider active:scale-95 transition tabular-nums"
              >
                <FastForward className="w-3.5 h-3.5" />
                Speed: {match.speed || 1}x
              </button>
              <button
                type="button"
                onClick={onEndMatch}
                className="flex-1 sm:flex-none min-h-[42px] flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-extrabold uppercase tracking-wider active:scale-95 transition"
              >
                <SkipForward className="w-3.5 h-3.5" />
                End Match
              </button>
            </>
          )}
          {!isFinished && !isHost && (
            <span className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-slate-800 text-slate-300 border border-slate-700 tabular-nums">
              Live Speed: {match.speed || 1}x
            </span>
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

      {/* Pre-Match Toss Banner */}
      {isToss && match.toss && (
        <div className="bg-gradient-to-r from-amber-500/20 via-indigo-500/20 to-emerald-500/20 border border-amber-400/50 rounded-3xl p-5 sm:p-6 text-center space-y-2 shadow-xl animate-pulse">
          <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-widest text-amber-300">
            <Coins className="w-4 h-4" /> Pre-Match Toss Call
          </div>
          <div className="font-display text-xl sm:text-3xl font-extrabold text-white">
            {match.toss.bannerText}
          </div>
          <div className="text-xs text-slate-300">First ball coming up shortly…</div>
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
                  {match.runs}/{match.wickets}
                </span>
                <span className="font-mono text-lg font-bold text-slate-300">
                  ({match.overs} ov)
                </span>
              </div>
            </div>
          </div>

          <div className="bg-slate-950/85 border border-slate-800 rounded-2xl px-4 py-3 text-sm space-y-1 min-w-[240px] tabular-nums">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>
                CRR: <strong className="font-mono text-white">{match.crr}</strong>
              </span>
              {match.rrr !== null && (
                <span>
                  RRR: <strong className="font-mono text-amber-300">{match.rrr}</strong>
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
                    Need <strong className="text-amber-300">{match.runsNeeded}</strong> off{' '}
                    <strong className="text-white">{match.ballsRemaining}</strong> balls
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
            </span>
            <span className="text-[10px] uppercase tracking-widest text-slate-400">
              Live Win Probability
            </span>
            <span className="flex items-center gap-1.5" style={{ color: match.teamB.color }}>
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
        </div>
      </div>

      {/* Finished Result + POTM Banner */}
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
