import React, { useState } from 'react';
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
  Shield
} from 'lucide-react';
import { TeamLogo } from './TeamCrests';
import { SquadDrawer } from './SquadDrawer';
import { PlayerAvatar } from './PlayerAvatar';
import { formatLakhs } from '../utils/formatters';

export function LeagueScreen({
  room,
  myTeamId,
  onRematch,
  onPlayAgain,
  onLeaveRoom
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTeamId, setDrawerTeamId] = useState(myTeamId);
  const [expandedMatchNo, setExpandedMatchNo] = useState(null);

  const isHost = room.hostId === myTeamId;
  const league = room.leagueResult;
  if (!league) return null;

  const champion = league.champion;

  const inspectTeam = (teamId) => {
    setDrawerTeamId(teamId);
    setDrawerOpen(true);
  };

  return (
    <div className="min-h-screen px-4 py-6 sm:py-8 max-w-6xl mx-auto space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs font-bold uppercase tracking-widest text-slate-400">
          Season Finale • Room <span className="font-mono text-amber-300">{room.code}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => inspectTeam(myTeamId)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-white"
          >
            <Users className="w-4 h-4 text-amber-400" />
            Inspect All Squads
          </button>
          {isHost && (
            <>
              <button
                type="button"
                onClick={onRematch}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold"
              >
                <RefreshCw className="w-4 h-4" />
                Re-Simulate Season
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

      {/* Champion Banner */}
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
              <div className="absolute -top-2 -right-2 w-7 h-7 rounded-full bg-amber-400 text-slate-950 flex items-center justify-center shadow-lg">
                <Trophy className="w-4 h-4" />
              </div>
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-widest text-amber-300 mb-1">
                <Sparkles className="w-3.5 h-3.5" />
                IPL Auction Mini-League Champion
              </div>
              <h1 className="font-display text-4xl sm:text-5xl font-bold uppercase text-white">
                {champion.teamName}
              </h1>
              <p className="text-sm text-slate-300 mt-1">
                {champion.won}W – {champion.lost}L •{' '}
                <strong className="text-amber-300">{champion.points} Pts</strong> • NRR{' '}
                <strong className="font-mono">
                  {champion.nrr >= 0 ? `+${champion.nrr.toFixed(3)}` : champion.nrr.toFixed(3)}
                </strong>
              </p>
            </div>
          </div>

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
        </div>
      )}

      {/* Auction Awards */}
      {league.awards && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {league.awards.mostExpensive && (
            <div className="bg-slate-900/80 border border-amber-500/35 rounded-2xl p-4 flex items-center gap-3">
              <PlayerAvatar player={league.awards.mostExpensive} size="md" />
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-widest text-amber-400 flex items-center gap-1">
                  <Flame className="w-3 h-3" /> Most Expensive Buy
                </div>
                <div className="font-bold text-white truncate">
                  {league.awards.mostExpensive.playerName}
                </div>
                <div className="text-xs text-slate-400 truncate">
                  <span style={{ color: league.awards.mostExpensive.teamColor }} className="font-semibold">
                    {league.awards.mostExpensive.teamName}
                  </span>{' '}
                  •{' '}
                  <span className="font-mono font-bold text-amber-300">
                    {formatLakhs(league.awards.mostExpensive.soldPrice)}
                  </span>
                </div>
              </div>
            </div>
          )}

          {league.awards.bestBargain && (
            <div className="bg-slate-900/80 border border-emerald-500/35 rounded-2xl p-4 flex items-center gap-3">
              <PlayerAvatar player={league.awards.bestBargain} size="md" />
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-widest text-emerald-400 flex items-center gap-1">
                  <Gem className="w-3 h-3" /> Best Bargain (OVR / Cr)
                </div>
                <div className="font-bold text-white truncate">
                  {league.awards.bestBargain.playerName}
                </div>
                <div className="text-xs text-slate-400 truncate">
                  OVR {league.awards.bestBargain.overall} at{' '}
                  <span className="font-mono font-bold text-emerald-300">
                    {formatLakhs(league.awards.bestBargain.soldPrice)}
                  </span>{' '}
                  ({league.awards.bestBargain.teamName})
                </div>
              </div>
            </div>
          )}

          {league.awards.strongestXI && (
            <div className="bg-slate-900/80 border border-sky-500/35 rounded-2xl p-4 flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-sky-500/20 border border-sky-500/40 flex items-center justify-center text-sky-300 shrink-0">
                <Shield className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-widest text-sky-400">
                  Strongest Playing XI
                </div>
                <div className="font-bold text-white truncate">
                  {league.awards.strongestXI.teamName}
                </div>
                <div className="text-xs text-slate-400">
                  OVR <strong className="font-mono text-sky-300">{league.awards.strongestXI.overall}</strong> • BAT {league.awards.strongestXI.batting} / BOWL {league.awards.strongestXI.bowling}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Points Table */}
      <div className="bg-slate-900/80 border border-slate-700/70 rounded-3xl p-5 sm:p-6 overflow-x-auto">
        <h2 className="font-display text-2xl font-bold uppercase text-white mb-4 flex items-center gap-2">
          <Award className="w-5 h-5 text-amber-400" />
          League Standings &amp; XI Ratings
        </h2>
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
            {league.standings.map((row, idx) => (
              <tr
                key={row.teamId}
                onClick={() => inspectTeam(row.teamId)}
                className="hover:bg-slate-800/40 cursor-pointer transition"
              >
                <td className="py-3 px-2 font-mono font-bold text-slate-400">
                  {idx === 0 ? '🏆 1' : idx + 1}
                </td>
                <td className="py-3 px-2">
                  <div className="flex items-center gap-2.5">
                    <TeamLogo logo={row.logo} color={row.color} size="xs" />
                    <span className="font-bold text-white">
                      {row.teamName}
                      {row.teamId === myTeamId && (
                        <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-slate-200">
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
            ))}
          </tbody>
        </table>
      </div>

      {/* Expandable Match Results Feed */}
      <div className="bg-slate-900/80 border border-slate-700/70 rounded-3xl p-5 sm:p-6">
        <h2 className="font-display text-2xl font-bold uppercase text-white mb-4">
          Simulated Match Results ({league.matches.length} Matches — Click for Scorecard)
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {league.matches.map((m) => {
            const isExpanded = expandedMatchNo === m.matchNo;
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
                <div className="flex items-center justify-between text-[11px] text-slate-400 font-bold uppercase">
                  <span>Match {m.matchNo}</span>
                  <div className="flex items-center gap-2">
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
                  <div className="pt-2 border-t border-slate-800/80 space-y-1.5 text-[11px] text-slate-300">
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

      <SquadDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        room={room}
        initialTeamId={drawerTeamId}
      />
    </div>
  );
}
