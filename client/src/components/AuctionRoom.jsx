import React, { useState } from 'react';
import {
  Gavel,
  Volume2,
  VolumeX,
  Users,
  Pause,
  Play,
  Zap,
  Flag,
  Globe,
  Bot,
  AlertTriangle,
  Clock,
  TrendingUp,
  FastForward,
  Hand,
  LogOut
} from 'lucide-react';
import { TeamLogo } from './TeamCrests';
import { SquadDrawer } from './SquadDrawer';
import { PlayerAvatar } from './PlayerAvatar';
import { LiveBanter } from './LiveBanter';
import {
  ROLE_META,
  COUNTRY_FLAGS,
  formatLakhs,
  getBidIncrement,
  validateClientBid,
  countRoles
} from '../utils/formatters';

export function AuctionRoom({
  room,
  myTeamId,
  muted,
  onToggleMute,
  onPlaceBid,
  onPassPlayer,
  onFastForward,
  onTogglePause,
  onSkipPlayer,
  onTriggerAccelerated,
  onEndAuctionEarly,
  onReplaceWithBot,
  onSendBanter,
  onSendReaction,
  onLeaveRoom,
  phaseBanner,
  toast,
  error
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTeamId, setDrawerTeamId] = useState(myTeamId);

  const isHost = room.hostId === myTeamId;
  const myTeam = room.teams.find((t) => t.id === myTeamId);
  const auction = room.auction;
  const player = auction.currentPlayer;
  const bidCheck = validateClientBid(room, myTeam);
  const myRoles = countRoles(myTeam?.squad || []);
  const passedIds = auction.passedTeamIds || [];
  const hasPassed = passedIds.includes(myTeamId);

  const openSquadFor = (teamId) => {
    setDrawerTeamId(teamId);
    setDrawerOpen(true);
  };

  const timerRatio = auction.maxTimer > 0 ? Math.max(0, Math.min(1, auction.timer / auction.maxTimer)) : 0;
  const isUrgent = auction.timer <= 3 && !auction.lastResult && !auction.paused;
  const ringRadius = 42;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - timerRatio);
  const highestTeam = room.teams.find((t) => t.id === auction.highestBidderId);
  const teamsById = new Map(room.teams.map((t) => [t.id, t]));

  const incrementText =
    auction.currentBid > 0
      ? `+${formatLakhs(getBidIncrement(auction.currentBid))}`
      : 'Base Price';

  return (
    <div className="min-h-screen flex flex-col px-3 sm:px-6 py-4 max-w-[1440px] mx-auto">
      {/* Top Broadcast Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/85 backdrop-blur-xl border border-slate-700/70 rounded-2xl px-4 py-3 mb-4 shadow-lg">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
              <Gavel className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-widest text-slate-400 font-bold">
                Room <span className="font-mono text-amber-300">{room.code}</span>
              </div>
              <div className="font-display text-lg font-bold leading-none text-white uppercase">
                IPL Mega Auction
              </div>
            </div>
          </div>

          <span
            className={`px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider border ${
              auction.isAccelerated
                ? 'bg-orange-500/20 border-orange-400 text-orange-300 animate-pulse'
                : 'bg-sky-500/15 border-sky-500/40 text-sky-300'
            }`}
          >
            {auction.isAccelerated
              ? '⚡ ACCELERATED ROUND'
              : auction.setBanner || `Set: ${auction.currentSet}`}
          </span>

          <div className="hidden md:flex items-center gap-3 text-xs text-slate-400">
            <span>
              Set Left:{' '}
              <strong className="text-amber-300 font-mono">{auction.remainingInSet ?? 0}</strong>
            </span>
            <span>•</span>
            <span>
              Lot{' '}
              <strong className="text-white font-mono">
                {Math.min(auction.currentIndex + 1, auction.totalInDeck)}/{auction.totalInDeck}
              </strong>
            </span>
            <span>•</span>
            <span>
              Sold: <strong className="text-emerald-400 font-mono">{auction.soldCount}</strong>
            </span>
            <span>•</span>
            <span>
              Unsold: <strong className="text-amber-300 font-mono">{auction.unsoldCount}</strong>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openSquadFor(myTeamId)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-white transition"
          >
            <Users className="w-4 h-4 text-amber-400" />
            View All Squads
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 transition"
            title={muted ? 'Unmute Sound Effects' : 'Mute Sound Effects'}
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
          </button>

          <button
            type="button"
            onClick={onLeaveRoom}
            title="Leave Room"
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-900 hover:bg-rose-950/60 border border-slate-700 hover:border-rose-500/40 text-xs font-semibold text-slate-300 hover:text-rose-300 transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            Leave
          </button>
        </div>
      </header>

      {/* Accelerated Banner Notification */}
      {phaseBanner && (
        <div className="mb-4 bg-gradient-to-r from-orange-600/30 via-amber-500/25 to-orange-600/30 border border-amber-400/60 rounded-2xl px-4 py-3 text-center">
          <div className="font-display text-xl font-bold uppercase text-amber-300 tracking-wider">
            ⚡ {phaseBanner.title}
          </div>
          <div className="text-xs text-amber-100">{phaseBanner.subtitle}</div>
        </div>
      )}

      {toast && (
        <div className="mb-4 bg-amber-500/20 border border-amber-400/60 text-amber-200 text-xs sm:text-sm font-bold px-4 py-2.5 rounded-xl flex items-center justify-center gap-2 shadow-lg">
          <FastForward className="w-4 h-4 text-amber-300 shrink-0" />
          {toast}
        </div>
      )}

      {error && (
        <div className="mb-4 bg-rose-950/70 border border-rose-500/50 text-rose-200 text-xs sm:text-sm px-4 py-2.5 rounded-xl flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          {error}
        </div>
      )}

      {/* Main Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1">
        {/* Left/Center Stage: Player Card + Ticker + Bid Button */}
        <div className="lg:col-span-8 flex flex-col gap-4">
          {/* Active Player Broadcast Stage */}
          <div className="relative bg-slate-900/80 backdrop-blur-xl border border-slate-700/80 rounded-3xl p-5 sm:p-7 shadow-2xl overflow-hidden">
            {/* Accent top border glow */}
            <div
              className="absolute top-0 inset-x-0 h-1.5 transition-colors duration-300"
              style={{
                backgroundColor: auction.highestBidderColor || '#F59E0B'
              }}
            />

            {/* Paused Overlay */}
            {auction.paused && !auction.lastResult && (
              <div className="absolute inset-0 z-20 bg-slate-950/75 backdrop-blur-sm flex flex-col items-center justify-center">
                <Pause className="w-12 h-12 text-amber-400 mb-2" />
                <div className="font-display text-3xl font-bold uppercase tracking-widest text-white">
                  Auction Paused
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  Waiting for Host to resume…
                </div>
              </div>
            )}

            {/* SOLD / UNSOLD Stamp Overlay */}
            {auction.lastResult && (
              <div className="absolute inset-0 z-30 bg-slate-950/85 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center">
                {auction.lastResult.status === 'SOLD' ? (
                  <>
                    <div className="animate-slam border-4 border-emerald-400 text-emerald-300 font-display text-5xl sm:text-7xl font-bold uppercase tracking-widest px-8 py-2 rounded-2xl shadow-[0_0_50px_rgba(16,185,129,0.4)] mb-4">
                      SOLD!
                    </div>
                    <div className="text-lg sm:text-2xl font-bold text-white">
                      {auction.lastResult.player.name}
                    </div>
                    <div className="mt-2 flex items-center gap-2 text-base sm:text-xl font-bold">
                      <span style={{ color: auction.lastResult.teamColor }}>
                        {auction.lastResult.teamName}
                      </span>
                      <span className="text-slate-400">for</span>
                      <span className="font-mono text-amber-300">
                        {formatLakhs(auction.lastResult.amount)}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="animate-slam border-4 border-rose-500 text-rose-400 font-display text-5xl sm:text-7xl font-bold uppercase tracking-widest px-8 py-2 rounded-2xl shadow-[0_0_50px_rgba(244,63,94,0.3)] mb-4">
                      UNSOLD
                    </div>
                    <div className="text-lg font-bold text-slate-200">
                      {auction.lastResult.player.name} goes into the Accelerated Pool
                    </div>
                  </>
                )}
              </div>
            )}

            {player && (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
                {/* Player Info & Stat Bars */}
                <div className="md:col-span-7 space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-xs font-bold uppercase px-2.5 py-1 rounded-lg border ${
                        ROLE_META[player.role]?.badgeClass
                      }`}
                    >
                      {ROLE_META[player.role]?.label || player.role}
                    </span>

                    <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 inline-flex items-center gap-1.5">
                      <span>{COUNTRY_FLAGS[player.country] || '🏏'}</span>
                      <span>{player.country}</span>
                    </span>

                    {player.isOverseas ? (
                      <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg bg-sky-500/20 border border-sky-500/40 text-sky-300">
                        <Globe className="w-3.5 h-3.5" />
                        OVERSEAS
                      </span>
                    ) : (
                      <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
                        INDIAN
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                    <PlayerAvatar player={player} size="lg" />
                    <div className="min-w-0">
                      <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white uppercase leading-none">
                        {player.name}
                      </h1>
                      <p className="text-sm text-slate-400 mt-2">
                        Base Price:{' '}
                        <span className="font-mono font-bold text-amber-300">
                          {formatLakhs(player.basePrice)}
                        </span>
                      </p>
                    </div>
                  </div>

                  {/* Rating Bars */}
                  <div className="space-y-2.5 pt-1">
                    {[
                      { label: 'Overall Rating', val: player.ratings.overall, bar: 'from-amber-500 to-yellow-300' },
                      { label: 'Batting', val: player.ratings.batting, bar: 'from-sky-500 to-cyan-300' },
                      { label: 'Bowling', val: player.ratings.bowling, bar: 'from-emerald-500 to-teal-300' }
                    ].map((stat) => (
                      <div key={stat.label}>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="text-slate-400 font-semibold uppercase tracking-wider">
                            {stat.label}
                          </span>
                          <span className="font-mono font-bold text-white">{stat.val}/100</span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full bg-gradient-to-r ${stat.bar} transition-all duration-500`}
                            style={{ width: `${stat.val}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Detailed Career T20/IPL Stats */}
                  {player.stats && (
                    <div className="pt-2 border-t border-slate-800/90">
                      <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-2">
                        Career T20 / IPL Stats
                      </div>
                      <div className="grid grid-cols-4 gap-2">
                        {[
                          { label: 'MAT', value: player.stats.matches },
                          { label: 'RUNS', value: player.stats.runs },
                          { label: 'AVG', value: player.stats.battingAvg },
                          { label: 'SR', value: player.stats.strikeRate },
                          { label: '50 / 100', value: `${player.stats.fifties}/${player.stats.hundreds}` },
                          { label: 'WKTS', value: player.stats.wickets },
                          { label: 'ECON', value: player.stats.economy > 0 ? player.stats.economy.toFixed(2) : '-' },
                          { label: 'BEST', value: player.stats.bestBowling || '-' }
                        ].map((item) => (
                          <div
                            key={item.label}
                            className="bg-slate-950/75 border border-slate-800/90 rounded-xl px-2.5 py-1.5 text-center"
                          >
                            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
                              {item.label}
                            </div>
                            <div className="font-mono text-xs sm:text-sm font-bold text-slate-100 mt-0.5">
                              {item.value}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Timer + Current Bid Ticker */}
                <div className="md:col-span-5 flex flex-col items-center justify-center bg-slate-950/75 border border-slate-800 rounded-2xl p-5 text-center space-y-4">
                  {/* Pulsing Circular Countdown Ring */}
                  <div className="flex flex-col items-center">
                    <div className="flex items-center gap-3">
                      <div className={`relative w-24 h-24 flex items-center justify-center ${isUrgent ? 'animate-pulse-fast' : ''}`}>
                        <svg className="w-24 h-24 -rotate-90" viewBox="0 0 100 100">
                          <circle
                            cx="50"
                            cy="50"
                            r={ringRadius}
                            fill="none"
                            stroke="rgba(30, 41, 59, 0.9)"
                            strokeWidth="8"
                          />
                          <circle
                            cx="50"
                            cy="50"
                            r={ringRadius}
                            fill="none"
                            stroke={isUrgent ? '#F43F5E' : (auction.timerSpeed || 1) > 1 ? '#F59E0B' : '#10B981'}
                            strokeWidth="8"
                            strokeLinecap="round"
                            strokeDasharray={ringCircumference}
                            strokeDashoffset={ringOffset}
                            className="transition-all duration-150"
                          />
                        </svg>
                        <div className="absolute inset-0 flex flex-col items-center justify-center">
                          <span className={`font-mono text-2xl font-bold leading-none ${isUrgent ? 'text-rose-400' : 'text-white'}`}>
                            {auction.timer}s
                          </span>
                          <span className="text-[9px] uppercase tracking-widest text-slate-400 mt-0.5 flex items-center gap-0.5">
                            <Clock className="w-2.5 h-2.5" /> Clock
                          </span>
                        </div>
                      </div>

                      {(auction.timerSpeed || 1) > 1 && (
                        <div className="animate-pulse px-2.5 py-1.5 rounded-xl bg-amber-500/20 border border-amber-400/70 text-amber-300 text-xs font-extrabold uppercase tracking-wider shadow-[0_0_16px_rgba(245,158,11,0.3)]">
                          ⏩ {auction.timerSpeed}x SPEED
                        </div>
                      )}
                    </div>

                    <div className="h-5 mt-1 flex items-center justify-center">
                      {auction.statusCue && (
                        <span className="text-xs font-extrabold uppercase tracking-widest text-amber-300 animate-pulse">
                          {auction.statusCue}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Current Bid */}
                  <div className="w-full py-3 px-4 rounded-2xl bg-slate-900/90 border border-slate-800">
                    <div className="text-[11px] uppercase tracking-widest text-slate-400 font-bold">
                      {auction.currentBid > 0 ? 'Current Highest Bid' : 'Opening Bid'}
                    </div>
                    <div
                      key={auction.currentBid}
                      className="animate-bid-pop font-mono text-3xl sm:text-4xl font-bold text-amber-300 mt-0.5"
                    >
                      {formatLakhs(auction.currentBid > 0 ? auction.currentBid : player.basePrice)}
                    </div>

                    {auction.highestBidderId ? (
                      <div
                        className="mt-2.5 inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-950 border"
                        style={{ borderColor: `${auction.highestBidderColor}88` }}
                      >
                        <TeamLogo
                          logo={highestTeam?.logo}
                          color={auction.highestBidderColor}
                          size="xs"
                        />
                        <span className="text-xs font-bold text-white">
                          {auction.highestBidderName}
                          {auction.highestBidderId === myTeamId ? ' (You)' : ''}
                        </span>
                      </div>
                    ) : (
                      <div className="mt-2 text-xs text-slate-500 font-medium">
                        No bids placed yet
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Bidding Console + My Team Status */}
          <div className="bg-slate-900/80 backdrop-blur-xl border border-slate-700/80 rounded-3xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
              {myTeam && (
                <div className="flex items-center gap-3.5">
                  <TeamLogo logo={myTeam.logo} color={myTeam.color} size="md" />
                  <div>
                    <div className="font-bold text-white text-sm sm:text-base">
                      {myTeam.teamName}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300 mt-0.5">
                      <span>
                        Purse:{' '}
                        <strong className="font-mono text-emerald-400">
                          {formatLakhs(myTeam.purse)}
                        </strong>
                      </span>
                      <span>
                        Squad:{' '}
                        <strong className="text-white">
                          {myTeam.squad.length}/{room.settings.maxSquad}
                        </strong>{' '}
                        <span className="text-slate-500">(min {room.settings.minSquad})</span>
                      </span>
                      <span>
                        OS:{' '}
                        <strong className="text-sky-300">
                          {myTeam.overseasCount}/{room.settings.maxOverseas}
                        </strong>
                      </span>
                    </div>
                    <div className="flex gap-2 mt-1.5 text-[10px] font-bold text-slate-400">
                      <span>BAT {myRoles.BAT}</span>
                      <span>•</span>
                      <span>BOWL {myRoles.BOWL}</span>
                      <span>•</span>
                      <span>AR {myRoles.AR}</span>
                      <span>•</span>
                      <span className={myRoles.WK === 0 ? 'text-amber-300' : 'text-purple-300'}>
                        WK {myRoles.WK}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <div className="sm:min-w-[340px] flex flex-col items-stretch">
                <div className="flex items-stretch gap-2">
                  <button
                    type="button"
                    disabled={!bidCheck.valid}
                    title={!bidCheck.valid && bidCheck.reason ? bidCheck.reason : `Place bid of ${formatLakhs(bidCheck.nextBid)}`}
                    onClick={onPlaceBid}
                    className="flex-1 py-4 px-5 rounded-2xl bg-gradient-to-r from-amber-500 via-orange-500 to-amber-400 hover:from-amber-400 hover:to-yellow-300 text-slate-950 font-display text-xl font-bold uppercase tracking-wider shadow-xl shadow-amber-500/20 transition transform active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed disabled:transform-none flex items-center justify-center gap-2"
                  >
                    <Gavel className="w-5 h-5" />
                    {bidCheck.valid
                      ? `BID ${formatLakhs(bidCheck.nextBid)} (${incrementText})`
                      : auction.highestBidderId === myTeamId
                      ? 'Leading Bid'
                      : 'Bid Locked'}
                  </button>

                  <button
                    type="button"
                    disabled={!bidCheck.valid || hasPassed}
                    onClick={onPassPlayer}
                    title={
                      hasPassed
                        ? 'You passed on the current bid (resets if another team bids)'
                        : 'Pass / opt out on this player'
                    }
                    className={`px-4 py-4 rounded-2xl border font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 transition shrink-0 ${
                      hasPassed
                        ? 'bg-slate-800/80 border-slate-600 text-slate-300 cursor-default'
                        : 'bg-slate-950/90 hover:bg-slate-800 border-slate-700 hover:border-slate-500 text-slate-200 disabled:opacity-35 disabled:cursor-not-allowed'
                    }`}
                  >
                    <Hand className="w-4 h-4 text-amber-400" />
                    {hasPassed ? 'Passed ✓' : "Pass / I'm Out"}
                  </button>
                </div>
                {!bidCheck.valid && bidCheck.reason && (
                  <p className="text-[11px] text-amber-300/90 text-center mt-1.5 font-medium">
                    {bidCheck.reason}
                  </p>
                )}
                {bidCheck.valid && (
                  <p className="text-[11px] text-slate-400 text-center mt-1.5">
                    Max safe bid on this lot:{' '}
                    <span className="font-mono text-slate-200 font-semibold">
                      {formatLakhs(bidCheck.maxAllowedBid)}
                    </span>
                  </p>
                )}
              </div>
            </div>

            {/* Host Controls Bar */}
            {isHost && (
              <div className="pt-3 border-t border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                    Host Controls
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={onTogglePause}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-white transition"
                    >
                      {auction.paused ? <Play className="w-3.5 h-3.5 text-emerald-400" /> : <Pause className="w-3.5 h-3.5 text-amber-400" />}
                      {auction.paused ? 'Resume' : 'Pause'}
                    </button>

                    <button
                      type="button"
                      disabled={auction.paused || Boolean(auction.lastResult)}
                      onClick={onFastForward}
                      title="Cycle countdown clock speed (1x → 2x → 3x → 1x) without altering bids"
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition disabled:opacity-40 ${
                        (auction.timerSpeed || 1) > 1
                          ? 'bg-amber-500/25 border-amber-400 text-amber-200 shadow-[0_0_12px_rgba(245,158,11,0.25)]'
                          : 'bg-slate-800 hover:bg-slate-700 border-slate-600 text-amber-300'
                      }`}
                    >
                      <FastForward className="w-3.5 h-3.5" />
                      ⏩ Fast-Forward ({auction.timerSpeed || 1}x)
                    </button>

                    {!auction.isAccelerated && (
                      <button
                        type="button"
                        disabled={auction.unsoldCount === 0}
                        onClick={onTriggerAccelerated}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-orange-500/20 hover:bg-orange-500/30 border border-orange-500/40 text-xs font-bold text-orange-300 transition disabled:opacity-40"
                      >
                        <Zap className="w-3.5 h-3.5" />
                        Start Accelerated ({auction.unsoldCount})
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={onEndAuctionEarly}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-xs font-bold text-rose-300 transition"
                    >
                      <Flag className="w-3.5 h-3.5" />
                      Finish Auction &amp; Pick XI
                    </button>
                  </div>
                </div>

                {/* Bot Takeover Toggle List */}
                {room.teams.some((t) => t.id !== myTeamId) && (
                  <div className="flex flex-wrap items-center gap-2 bg-slate-950/60 border border-slate-800 rounded-xl px-3 py-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">
                      Bot Takeover:
                    </span>
                    {room.teams
                      .filter((t) => t.id !== myTeamId)
                      .map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => onReplaceWithBot(t.id)}
                          title={t.isBot ? 'Click to turn Bot OFF' : 'Click to replace manager with Auto-Bid Bot'}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition ${
                            t.isBot
                              ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                              : !t.connected
                              ? 'bg-rose-500/20 border-rose-400/60 text-rose-200'
                              : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                          }`}
                        >
                          <Bot className="w-3 h-3" />
                          <span className="truncate max-w-[100px]">{t.teamName}</span>
                          <span className="text-[9px] font-bold uppercase">
                            {t.isBot ? 'BOT ON' : !t.connected ? 'OFFLINE' : 'HUMAN'}
                          </span>
                        </button>
                      ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* All Franchises Purse Strip */}
          <div className="bg-slate-900/70 border border-slate-800 rounded-3xl p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Franchise Purse &amp; Squad Tracker (Click to inspect)
              </h3>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {room.teams.map((t) => {
                const isLeader = auction.highestBidderId === t.id;
                const teamPassed = passedIds.includes(t.id);
                return (
                  <div
                    key={t.id}
                    onClick={() => openSquadFor(t.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => e.key === 'Enter' && openSquadFor(t.id)}
                    className={`rounded-xl p-2.5 border cursor-pointer transition ${
                      isLeader
                        ? 'bg-slate-800/90 border-white shadow-lg'
                        : 'bg-slate-950/60 border-slate-800 hover:border-slate-600'
                    }`}
                    style={isLeader ? { borderColor: t.color, boxShadow: `0 0 18px ${t.color}30` } : undefined}
                  >
                    <div className="flex items-center gap-2 mb-1.5">
                      <TeamLogo logo={t.logo} color={t.color} size="xs" />
                      <span className="text-xs font-bold text-white truncate flex-1">
                        {t.teamName}
                      </span>
                      {teamPassed && (
                        <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-800 border border-slate-600 text-slate-300 shrink-0">
                          Passed
                        </span>
                      )}
                      {t.isBot && <Bot className="w-3.5 h-3.5 text-cyan-400 shrink-0" />}
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-mono font-bold text-emerald-400">
                        {formatLakhs(t.purse)}
                      </span>
                      <span className="text-slate-400">
                        {t.squad.length}/{room.settings.maxSquad} • OS {t.overseasCount}
                      </span>
                    </div>

                    {!t.connected && !t.isBot && (
                      <div className="mt-2 flex items-center justify-between gap-1 bg-rose-950/60 border border-rose-500/40 rounded-lg px-2 py-1">
                        <span className="text-[10px] text-rose-300 font-semibold">Offline / Reconnecting...</span>
                        {isHost && t.id !== myTeamId && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onReplaceWithBot(t.id);
                            }}
                            className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-cyan-500 text-slate-950 hover:bg-cyan-400"
                          >
                            Use Bot
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Sidebar: Live Bid Feed, Live Banter & Up Next */}
        <div className="lg:col-span-4 flex flex-col gap-4">
          {/* Live Bid History (capped scrollable height) */}
          <div className="bg-slate-900/80 backdrop-blur-xl border border-slate-700/70 rounded-3xl p-4 sm:p-5 flex flex-col">
            <h3 className="font-display text-lg font-bold uppercase tracking-wider text-white flex items-center gap-2 mb-3">
              <TrendingUp className="w-4 h-4 text-amber-400" />
              Live Bid Feed
            </h3>

            {auction.bidHistory.length === 0 ? (
              <div className="h-24 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-2xl px-4 text-center">
                Bids for the active cricketer will stream here in real time.
              </div>
            ) : (
              <div className="space-y-2 overflow-y-auto max-h-60 pr-1">
                {auction.bidHistory.map((b, i) => {
                  const bidTeam = teamsById.get(b.teamId);
                  return (
                    <div
                      key={b.id}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${
                        i === 0
                          ? 'bg-slate-800/90 border-amber-500/40'
                          : 'bg-slate-950/60 border-slate-800/80 opacity-80'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <TeamLogo
                          logo={bidTeam?.logo}
                          color={b.teamColor}
                          size="xs"
                        />
                        <span className="text-xs font-bold text-white truncate">
                          {b.teamName}{' '}
                          <span className="text-slate-400 font-normal">bid</span>
                        </span>
                      </div>
                      <span className="font-mono text-xs font-bold text-amber-300 shrink-0">
                        {formatLakhs(b.amount)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Live Banter & 1-Click Taunts */}
          <LiveBanter
            banterFeed={room.banterFeed || []}
            onSendBanter={onSendBanter}
            onSendReaction={onSendReaction}
          />

          {/* Upcoming Players Queue */}
          <div className="bg-slate-900/80 border border-slate-700/70 rounded-3xl p-4 sm:p-5">
            <h3 className="font-display text-lg font-bold uppercase tracking-wider text-white mb-3">
              On Deck Next
            </h3>
            {auction.upcomingPlayers?.length === 0 ? (
              <p className="text-xs text-slate-500">Final player in current deck.</p>
            ) : (
              <div className="space-y-2">
                {auction.upcomingPlayers.map((up) => (
                  <div
                    key={up.id}
                    className="flex items-center justify-between gap-2 bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${ROLE_META[up.role]?.badgeClass}`}
                      >
                        {up.role}
                      </span>
                      <span className="text-xs font-semibold text-slate-200 truncate">
                        {up.name}
                      </span>
                      {up.isOverseas && (
                        <span className="text-[9px] font-bold text-sky-400">OS</span>
                      )}
                    </div>
                    <span className="font-mono text-xs text-slate-400 shrink-0">
                      {formatLakhs(up.basePrice)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Live Squad Drawer */}
      <SquadDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        room={room}
        initialTeamId={drawerTeamId}
      />
    </div>
  );
}
