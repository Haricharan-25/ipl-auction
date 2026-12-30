import React, { useState, useEffect, useRef } from 'react';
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
  LogOut,
  Settings,
  ChevronDown,
  ChevronUp,
  Mic,
  MicOff
} from 'lucide-react';
import { TeamLogo, ChampionBadge } from './TeamCrests';
import { SquadDrawer } from './SquadDrawer';
import { PlayerAvatar } from './PlayerAvatar';
import { LiveBanter } from './LiveBanter';
import { PersonalityBadge } from './PersonalityBadge';
import { RtmOverlay } from './RtmOverlay';
import { announcerVoice } from '../utils/announcerVoice';
import {
  ROLE_META,
  COUNTRY_FLAGS,
  POSITION_META,
  PHASE_META,
  BOWLING_TYPE_META,
  getSquadFitHint,
  formatLakhs,
  getBidIncrement,
  validateClientBid,
  countRoles
} from '../utils/formatters';

export function AuctionRoom({
  room,
  myTeamId,
  myFranchiseId = null,
  muted,
  voiceEnabled = false,
  isBidding = false,
  clockOffset = 0,
  onToggleMute,
  onToggleVoice,
  onPlaceBid,
  onPassPlayer,
  onRtmDecision,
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
  const [mobileTab, setMobileTab] = useState('bids'); // 'bids' | 'banter' | 'ondeck'
  const [unreadBanter, setUnreadBanter] = useState(false);
  const [hostToolsOpen, setHostToolsOpen] = useState(false);
  const [syncedTimer, setSyncedTimer] = useState(room.auction.timer);

  const banterCount = (room.banterFeed || []).length;
  const prevBanterCountRef = useRef(banterCount);

  useEffect(() => {
    if (banterCount > prevBanterCountRef.current && mobileTab !== 'banter') {
      setUnreadBanter(true);
    }
    prevBanterCountRef.current = banterCount;
  }, [banterCount, mobileTab]);

  const auction = room.auction;

  // Timestamp-based synchronized countdown using server lotEndsAt + clockOffset
  useEffect(() => {
    if (auction.paused || auction.lastResult || !auction.lotEndsAt) {
      setSyncedTimer(auction.timer);
      return;
    }

    const computeRemaining = () => {
      const speed = auction.timerSpeed || 1;
      const intervalMs = speed === 3 ? 333 : speed === 2 ? 500 : 1000;
      const serverNow = Date.now() + clockOffset;
      const rem = Math.max(0, Math.ceil((auction.lotEndsAt - serverNow) / intervalMs));
      return Math.min(auction.maxTimer || 15, rem);
    };

    setSyncedTimer(computeRemaining());
    const id = setInterval(() => {
      setSyncedTimer(computeRemaining());
    }, 100);
    return () => clearInterval(id);
  }, [auction.lotEndsAt, auction.timer, auction.timerSpeed, auction.maxTimer, auction.paused, auction.lastResult, clockOffset]);

  const handleSelectMobileTab = (tab) => {
    setMobileTab(tab);
    if (tab === 'banter') {
      setUnreadBanter(false);
    }
  };

  const isHost = room.hostId === myTeamId;
  const myTeam = room.teams.find((t) => t.id === myTeamId);
  const player = auction.currentPlayer;
  const bidCheck = validateClientBid(room, myTeam);
  const myRoles = countRoles(myTeam?.squad || []);
  const passedIds = auction.passedTeamIds || [];
  const hasPassed = passedIds.includes(myTeamId);

  const openSquadFor = (teamId) => {
    setDrawerTeamId(teamId);
    setDrawerOpen(true);
  };

  const displayTimer = syncedTimer;
  const timerRatio =
    auction.maxTimer > 0 ? Math.max(0, Math.min(1, displayTimer / auction.maxTimer)) : 0;
  const isUrgent = displayTimer <= 3 && !auction.lastResult && !auction.paused;
  const ringRadius = 42;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - timerRatio);
  const highestTeam = room.teams.find((t) => t.id === auction.highestBidderId);
  const teamsById = new Map(room.teams.map((t) => [t.id, t]));

  const incrementText =
    auction.currentBid > 0
      ? `+${formatLakhs(getBidIncrement(auction.currentBid))}`
      : 'Base Price';

  const renderBidFeedCard = (isMobile = false) => (
    <div className="bg-slate-900/80 backdrop-blur-xl border border-slate-700/70 rounded-3xl p-4 sm:p-5 flex flex-col">
      {!isMobile && (
        <h3 className="font-display text-lg font-bold uppercase tracking-wider text-white flex items-center gap-2 mb-3">
          <TrendingUp className="w-4 h-4 text-amber-400" />
          Live Bid Feed
        </h3>
      )}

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
                  <TeamLogo logo={bidTeam?.logo} color={b.teamColor} size="xs" />
                  <span className="text-xs font-bold text-white truncate">
                    {b.teamName} <span className="text-slate-400 font-normal">bid</span>
                  </span>
                </div>
                <span className="font-mono tabular-nums text-xs font-bold text-amber-300 shrink-0">
                  {formatLakhs(b.amount)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  const renderOnDeckCard = (isMobile = false) => (
    <div className="bg-slate-900/80 border border-slate-700/70 rounded-3xl p-4 sm:p-5">
      {!isMobile && (
        <h3 className="font-display text-lg font-bold uppercase tracking-wider text-white mb-3">
          On Deck Next
        </h3>
      )}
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
                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${ROLE_META[up.role]?.badgeClass}`}
                >
                  {up.role}
                </span>
                <span className="text-xs font-semibold text-slate-200 truncate">
                  {up.name}
                </span>
                {up.isOverseas && (
                  <span className="text-[9px] font-bold text-sky-400 shrink-0">OS</span>
                )}
              </div>
              <span className="font-mono tabular-nums text-xs text-slate-400 shrink-0">
                {formatLakhs(up.basePrice)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const renderHostControlsInner = () => (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="hidden md:inline text-[11px] font-bold uppercase tracking-wider text-amber-400">
          Host Controls
        </span>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onTogglePause}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-white active:scale-95 transition"
          >
            {auction.paused ? (
              <Play className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Pause className="w-3.5 h-3.5 text-amber-400" />
            )}
            {auction.paused ? 'Resume' : 'Pause'}
          </button>

          <button
            type="button"
            disabled={auction.paused || Boolean(auction.lastResult)}
            onClick={onFastForward}
            title="Cycle countdown clock speed (1x → 2x → 3x → 1x) without altering bids"
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold active:scale-95 transition disabled:opacity-40 tabular-nums ${
              (auction.timerSpeed || 1) > 1
                ? 'bg-amber-500/25 border-amber-400 text-amber-200 shadow-[0_0_12px_rgba(245,158,11,0.25)]'
                : 'bg-slate-800 hover:bg-slate-700 border-slate-600 text-amber-300'
            }`}
          >
            <FastForward className="w-3.5 h-3.5" />
            Speed ({auction.timerSpeed || 1}x)
          </button>

          {!auction.isAccelerated && (
            <button
              type="button"
              disabled={auction.unsoldCount === 0}
              onClick={onTriggerAccelerated}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-orange-500/20 hover:bg-orange-500/30 border border-orange-500/40 text-xs font-bold text-orange-300 active:scale-95 transition disabled:opacity-40 tabular-nums"
            >
              <Zap className="w-3.5 h-3.5" />
              Accelerated ({auction.unsoldCount})
            </button>
          )}

          <button
            type="button"
            onClick={onEndAuctionEarly}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-xs font-bold text-rose-300 active:scale-95 transition"
          >
            <Flag className="w-3.5 h-3.5" />
            Finish Auction &amp; Pick XI
          </button>
        </div>
      </div>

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
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold active:scale-95 transition ${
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
  );

  return (
    <div className="min-h-[100dvh] flex flex-col px-3 sm:px-6 pt-3 pb-40 md:py-4 md:pb-6 max-w-[1440px] mx-auto">
      {/* Top Broadcast Bar */}
      <header className="flex flex-wrap items-center justify-between gap-2.5 bg-slate-900/85 backdrop-blur-xl border border-slate-700/70 rounded-2xl px-3 sm:px-4 py-2.5 sm:py-3 mb-3 sm:mb-4 shadow-lg">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
              <Gavel className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-widest text-slate-400 font-bold">
                Room <span className="font-mono tabular-nums text-amber-300">{room.code}</span>
              </div>
              <div className="font-display text-base sm:text-lg font-bold leading-none text-white uppercase">
                IPL Mega Auction
              </div>
            </div>
          </div>

          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider border truncate max-w-[200px] sm:max-w-none ${
              auction.isAccelerated
                ? 'bg-orange-500/20 border-orange-400 text-orange-300 animate-pulse'
                : 'bg-sky-500/15 border-sky-500/40 text-sky-300'
            }`}
          >
            {auction.isAccelerated
              ? '⚡ ACCELERATED'
              : auction.setBanner || `Set: ${auction.currentSet}`}
          </span>

          <div className="hidden md:flex items-center gap-3 text-xs text-slate-400 tabular-nums">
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

        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => openSquadFor(myTeamId)}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-white active:scale-95 transition"
          >
            <Users className="w-4 h-4 text-amber-400" />
            <span className="hidden sm:inline">View All Squads</span>
            <span className="sm:hidden">Squads</span>
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 active:scale-95 transition"
            title={muted ? 'Unmute Sound Effects' : 'Mute Sound Effects'}
          >
            {muted ? (
              <VolumeX className="w-4 h-4 text-rose-400" />
            ) : (
              <Volume2 className="w-4 h-4 text-emerald-400" />
            )}
          </button>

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
              <span className="hidden sm:inline">{voiceEnabled ? 'Voice' : 'Off'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onLeaveRoom}
            title="Leave Room"
            className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-2 rounded-xl bg-slate-900 hover:bg-rose-950/60 border border-slate-700 hover:border-rose-500/40 text-xs font-semibold text-slate-300 hover:text-rose-300 active:scale-95 transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Leave</span>
          </button>
        </div>
      </header>

      {/* Collapsible Host Tools on Mobile */}
      {isHost && (
        <div className="md:hidden mb-3">
          <button
            type="button"
            onClick={() => setHostToolsOpen((v) => !v)}
            className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-slate-900/90 border border-amber-500/35 text-xs font-bold text-amber-300 active:scale-[0.99] transition"
          >
            <span className="flex items-center gap-2">
              <Settings className="w-4 h-4" />
              Host Tools ⚙️
              {(auction.paused || (auction.timerSpeed || 1) > 1) && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-[10px] tabular-nums">
                  {auction.paused ? 'PAUSED' : `${auction.timerSpeed}x`}
                </span>
              )}
            </span>
            {hostToolsOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
          {hostToolsOpen && (
            <div className="mt-2 bg-slate-900/95 border border-slate-700/80 rounded-2xl p-3">
              {renderHostControlsInner()}
            </div>
          )}
        </div>
      )}

      {/* Accelerated Banner Notification */}
      {phaseBanner && (
        <div className="mb-3 bg-gradient-to-r from-orange-600/30 via-amber-500/25 to-orange-600/30 border border-amber-400/60 rounded-2xl px-4 py-2.5 text-center">
          <div className="font-display text-lg sm:text-xl font-bold uppercase text-amber-300 tracking-wider">
            ⚡ {phaseBanner.title}
          </div>
          <div className="text-xs text-amber-100">{phaseBanner.subtitle}</div>
        </div>
      )}

      {toast && (
        <div className="mb-3 bg-amber-500/20 border border-amber-400/60 text-amber-200 text-xs sm:text-sm font-bold px-4 py-2 rounded-xl flex items-center justify-center gap-2 shadow-lg">
          <FastForward className="w-4 h-4 text-amber-300 shrink-0" />
          {toast}
        </div>
      )}

      {error && (
        <div className="mb-3 bg-rose-950/70 border border-rose-500/50 text-rose-200 text-xs sm:text-sm px-4 py-2 rounded-xl flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          {error}
        </div>
      )}

      {/* Main Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 flex-1">
        {/* Left/Center Stage: Player Card + Ticker + Bid Dock + Team Strip */}
        <div className="lg:col-span-8 flex flex-col gap-4">
          {/* Active Player Broadcast Stage */}
          <div className="relative bg-slate-900/80 backdrop-blur-xl border border-slate-700/80 rounded-3xl p-4 sm:p-6 shadow-2xl overflow-hidden">
            {/* Accent top border glow */}
            <div
              className="absolute top-0 inset-x-0 h-1.5 transition-colors duration-300"
              style={{
                backgroundColor: auction.highestBidderColor || '#F59E0B'
              }}
            />

            {/* Paused Overlay */}
            {auction.paused && !auction.lastResult && (
              <div className="absolute inset-0 z-20 bg-slate-950/75 backdrop-blur-sm flex flex-col items-center justify-center p-4 text-center">
                <Pause className="w-12 h-12 text-amber-400 mb-2" />
                <div className="font-display text-3xl font-bold uppercase tracking-widest text-white">
                  Auction Paused
                </div>
                <div className="text-xs text-slate-400 mt-1">Waiting for Host to resume…</div>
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
                    <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-base sm:text-xl font-bold">
                      <span style={{ color: auction.lastResult.teamColor }}>
                        {auction.lastResult.teamName}
                      </span>
                      <span className="text-slate-400">for</span>
                      <span className="font-mono tabular-nums text-amber-300">
                        {formatLakhs(auction.lastResult.amount)}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="animate-slam border-4 border-rose-500 text-rose-400 font-display text-5xl sm:text-7xl font-bold uppercase tracking-widest px-8 py-2 rounded-2xl shadow-[0_0_50px_rgba(244,63,94,0.3)] mb-4">
                      UNSOLD
                    </div>
                    <div className="text-base sm:text-lg font-bold text-slate-200">
                      {auction.lastResult.player.name} goes into the Accelerated Pool
                    </div>
                  </>
                )}
              </div>
            )}

            {player && (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-6 items-center">
                {/* Player Info & Stat Bars */}
                <div className="md:col-span-7 space-y-3 sm:space-y-4">
                  {/* Mobile Tight Top Row: Avatar + Name/Badges + Clock */}
                  <div className="flex items-start justify-between gap-3 md:block">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div className="md:hidden shrink-0">
                        <PlayerAvatar player={player} size="md" className="w-16 h-20 rounded-2xl" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                          <span
                            className={`text-[10px] sm:text-xs font-bold uppercase px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg border ${
                              ROLE_META[player.role]?.badgeClass
                            }`}
                          >
                            {ROLE_META[player.role]?.label || player.role}
                          </span>

                          <span className="text-[10px] sm:text-xs font-semibold px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 inline-flex items-center gap-1">
                            <span>{COUNTRY_FLAGS[player.country] || '🏏'}</span>
                            <span className="truncate max-w-[75px] sm:max-w-none">{player.country}</span>
                          </span>

                          {player.isOverseas ? (
                            <span className="inline-flex items-center gap-1 text-[10px] sm:text-xs font-bold px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg bg-sky-500/20 border border-sky-500/40 text-sky-300">
                              <Globe className="w-3 h-3" />
                              OS
                            </span>
                          ) : (
                            <span className="text-[10px] sm:text-xs font-bold px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
                              IND
                            </span>
                          )}
                        </div>

                        {/* Desktop Avatar + Name */}
                        <div className="hidden md:flex md:items-center gap-4 mt-3">
                          <PlayerAvatar player={player} size="lg" />
                          <div className="min-w-0">
                            <h1 className="font-display text-3xl lg:text-5xl font-bold tracking-tight text-white uppercase leading-none">
                              {player.name}
                            </h1>
                            <p className="text-sm text-slate-400 mt-2">
                              Base Price:{' '}
                              <span className="font-mono tabular-nums font-bold text-amber-300">
                                {formatLakhs(player.basePrice)}
                              </span>
                            </p>
                          </div>
                        </div>

                        {/* Mobile Name & Base Price */}
                        <div className="md:hidden">
                          <h1 className="font-display text-2xl font-bold tracking-tight text-white uppercase leading-tight truncate">
                            {player.name}
                          </h1>
                          <p className="text-xs text-slate-400 mt-0.5">
                            Base:{' '}
                            <span className="font-mono tabular-nums font-bold text-amber-300">
                              {formatLakhs(player.basePrice)}
                            </span>
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Mobile Compact Countdown Clock */}
                    <div className="md:hidden flex flex-col items-center shrink-0">
                      <div className={`relative w-16 h-16 flex items-center justify-center ${isUrgent ? 'animate-pulse-fast' : ''}`}>
                        <svg className="w-16 h-16 -rotate-90" viewBox="0 0 100 100">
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
                          <span className={`font-mono tabular-nums text-base font-extrabold leading-none ${isUrgent ? 'text-rose-400' : 'text-white'}`}>
                            {displayTimer}s
                          </span>
                        </div>
                      </div>
                      {(auction.timerSpeed || 1) > 1 && (
                        <span className="text-[9px] font-extrabold text-amber-300 uppercase mt-0.5 tabular-nums">
                          {auction.timerSpeed}x
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Role-Specific Tactical Badges + Private Squad Fit Hint */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(player.role === 'BAT' || player.role === 'WK') && (
                      <>
                        {player.preferredPosition && (
                          <span className="text-[10px] sm:text-xs font-bold px-2 py-0.5 rounded-lg bg-indigo-500/20 border border-indigo-400/40 text-indigo-200">
                            {POSITION_META[player.preferredPosition]?.label || player.preferredPosition}
                          </span>
                        )}
                        <span
                          className={`text-[10px] sm:text-xs font-extrabold px-2 py-0.5 rounded-lg border ${
                            player.battingHand === 'LHB'
                              ? 'bg-purple-500/20 border-purple-400/45 text-purple-200'
                              : 'bg-slate-800 border-slate-600 text-slate-300'
                          }`}
                        >
                          {player.battingHand || 'RHB'}
                        </span>
                      </>
                    )}
                    {player.role === 'BOWL' && (
                      <>
                        {player.bowlingPhase && (
                          <span
                            className={`text-[10px] sm:text-xs font-bold px-2.5 py-0.5 rounded-lg border ${
                              PHASE_META[player.bowlingPhase]?.badgeClass || 'bg-slate-800 border-slate-700 text-slate-200'
                            }`}
                          >
                            {PHASE_META[player.bowlingPhase]?.label || player.bowlingPhase}
                          </span>
                        )}
                        {player.bowlingType && BOWLING_TYPE_META[player.bowlingType] && (
                          <span
                            className={`text-[10px] sm:text-xs font-bold px-2 py-0.5 rounded-lg border ${
                              BOWLING_TYPE_META[player.bowlingType].badgeClass
                            }`}
                          >
                            {BOWLING_TYPE_META[player.bowlingType].label}
                          </span>
                        )}
                      </>
                    )}
                    {player.role === 'AR' && (
                      <>
                        {player.preferredPosition && (
                          <span className="text-[10px] sm:text-xs font-bold px-2 py-0.5 rounded-lg bg-indigo-500/20 border border-indigo-400/40 text-indigo-200">
                            Bat: {POSITION_META[player.preferredPosition]?.label || player.preferredPosition}
                          </span>
                        )}
                        {player.bowlingPhase && (
                          <span
                            className={`text-[10px] sm:text-xs font-bold px-2 py-0.5 rounded-lg border ${
                              PHASE_META[player.bowlingPhase]?.badgeClass || 'bg-slate-800 border-slate-700 text-slate-200'
                            }`}
                          >
                            Bowl: {PHASE_META[player.bowlingPhase]?.label || player.bowlingPhase}
                          </span>
                        )}
                        {player.bowlingType && BOWLING_TYPE_META[player.bowlingType] && (
                          <span
                            className={`text-[10px] sm:text-xs font-bold px-2 py-0.5 rounded-lg border ${
                              BOWLING_TYPE_META[player.bowlingType].badgeClass
                            }`}
                          >
                            {BOWLING_TYPE_META[player.bowlingType].label}
                          </span>
                        )}
                        <span
                          className={`text-[10px] sm:text-xs font-extrabold px-2 py-0.5 rounded-lg border ${
                            player.battingHand === 'LHB'
                              ? 'bg-purple-500/20 border-purple-400/45 text-purple-200'
                              : 'bg-slate-800 border-slate-600 text-slate-300'
                          }`}
                        >
                          {player.battingHand || 'RHB'}
                        </span>
                      </>
                    )}
                    <PersonalityBadge personality={player.personality} />
                  </div>
                  {myTeam && (() => {
                    const fitHint = getSquadFitHint(player, myTeam.squad || []);
                    const squad = myTeam.squad || [];
                    const aggCount = squad.filter((p) => p.personality === 'AGGRESSIVE').length;
                    const coolCount = squad.filter((p) => p.personality === 'COOL').length;
                    const calcCount = squad.filter((p) => p.personality === 'CALCULATED').length;
                    const total = squad.length;
                    const skewHint =
                      total >= 5 && aggCount / total >= 0.6
                        ? 'High 🔥 volatility — draft a ❄️ Cool stabilizer'
                        : total >= 5 && coolCount / total >= 0.6
                        ? 'Very cautious ❄️ mix — draft a 🔥 Aggressive spark'
                        : total >= 5 && calcCount / total >= 0.6
                        ? 'Heavy 🧠 planners — add 🔥 firepower or ❄️ ice'
                        : null;
                    return (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {fitHint && (
                          <div className="text-[11px] font-semibold text-amber-200/90 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1 inline-flex items-center gap-1.5">
                            <span className="text-[9px] font-extrabold uppercase tracking-wider text-amber-400">Squad Fit:</span>
                            <span>{fitHint}</span>
                          </div>
                        )}
                        <div className="text-[10px] font-bold text-slate-200 bg-slate-950/80 border border-slate-700/80 rounded-lg px-2.5 py-1 inline-flex items-center gap-1.5 tabular-nums">
                          <span className="text-[9px] uppercase tracking-wider text-slate-400">Your Mix:</span>
                          <span className="text-orange-300">🔥 {aggCount}</span>
                          <span className="text-slate-600">|</span>
                          <span className="text-cyan-300">❄️ {coolCount}</span>
                          <span className="text-slate-600">|</span>
                          <span className="text-indigo-300">🧠 {calcCount}</span>
                        </div>
                        {skewHint && (
                          <span className="text-[10px] font-semibold text-rose-200 bg-rose-500/10 border border-rose-500/30 rounded-lg px-2 py-0.5">
                            {skewHint}
                          </span>
                        )}
                      </div>
                    );
                  })()}

                  {/* Rating Bars */}
                  <div className="grid grid-cols-3 md:grid-cols-1 gap-2 md:gap-2.5 pt-1">
                    {[
                      { label: 'OVR', fullLabel: 'Overall Rating', val: player.ratings.overall, bar: 'from-amber-500 to-yellow-300' },
                      { label: 'BAT', fullLabel: 'Batting', val: player.ratings.batting, bar: 'from-sky-500 to-cyan-300' },
                      { label: 'BWL', fullLabel: 'Bowling', val: player.ratings.bowling, bar: 'from-emerald-500 to-teal-300' }
                    ].map((stat) => (
                      <div key={stat.label}>
                        <div className="flex justify-between text-[11px] sm:text-xs mb-1">
                          <span className="text-slate-400 font-semibold uppercase tracking-wider">
                            <span className="md:hidden">{stat.label}</span>
                            <span className="hidden md:inline">{stat.fullLabel}</span>
                          </span>
                          <span className="font-mono tabular-nums font-bold text-white">
                            {stat.val}
                            <span className="hidden md:inline">/100</span>
                          </span>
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

                  {/* Detailed Career T20/IPL Stats (Compact 4-Column Grid) */}
                  {player.stats && (
                    <div className="pt-2 border-t border-slate-800/90">
                      <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1.5">
                        Career T20 / IPL Stats
                      </div>
                      <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
                        {[
                          { label: 'MAT', value: player.stats.matches },
                          { label: 'RUNS', value: player.stats.runs },
                          { label: 'AVG', value: player.stats.battingAvg },
                          { label: 'SR', value: player.stats.strikeRate },
                          { label: '50/100', value: `${player.stats.fifties}/${player.stats.hundreds}` },
                          { label: 'WKTS', value: player.stats.wickets },
                          { label: 'ECON', value: player.stats.economy > 0 ? player.stats.economy.toFixed(2) : '-' },
                          { label: 'BEST', value: player.stats.bestBowling || '-' }
                        ].map((item) => (
                          <div
                            key={item.label}
                            className="bg-slate-950/75 border border-slate-800/90 rounded-xl px-1.5 sm:px-2.5 py-1.5 text-center"
                          >
                            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
                              {item.label}
                            </div>
                            <div className="font-mono tabular-nums text-[11px] sm:text-sm font-bold text-slate-100 mt-0.5 truncate">
                              {item.value}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Desktop Timer + Current Bid Ticker / Mobile Compact Bid Banner */}
                <div className="md:col-span-5 flex flex-col items-center justify-center bg-slate-950/75 border border-slate-800 rounded-2xl p-3.5 sm:p-5 text-center space-y-2 md:space-y-4">
                  {/* Desktop Pulsing Circular Countdown Ring */}
                  <div className="hidden md:flex flex-col items-center">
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
                          <span className={`font-mono tabular-nums text-2xl font-bold leading-none ${isUrgent ? 'text-rose-400' : 'text-white'}`}>
                            {displayTimer}s
                          </span>
                          <span className="text-[9px] uppercase tracking-widest text-slate-400 mt-0.5 flex items-center gap-0.5">
                            <Clock className="w-2.5 h-2.5" /> Clock
                          </span>
                        </div>
                      </div>

                      {(auction.timerSpeed || 1) > 1 && (
                        <div className="animate-pulse px-2.5 py-1.5 rounded-xl bg-amber-500/20 border border-amber-400/70 text-amber-300 text-xs font-extrabold uppercase tracking-wider shadow-[0_0_16px_rgba(245,158,11,0.3)] tabular-nums">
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

                  {/* Mobile status cue */}
                  {auction.statusCue && (
                    <div className="md:hidden text-xs font-extrabold uppercase tracking-widest text-amber-300 animate-pulse">
                      {auction.statusCue}
                    </div>
                  )}

                  {/* Current Bid */}
                  <div className="w-full py-2.5 sm:py-3 px-3 sm:px-4 rounded-2xl bg-slate-900/90 border border-slate-800 flex md:block items-center justify-between gap-2">
                    <div className="text-left md:text-center">
                      <div className="text-[10px] sm:text-[11px] uppercase tracking-widest text-slate-400 font-bold">
                        {auction.currentBid > 0 ? 'Current Bid' : 'Opening Bid'}
                      </div>
                      <div
                        key={auction.currentBid}
                        className="animate-bid-pop font-mono tabular-nums text-2xl sm:text-4xl font-bold text-amber-300 mt-0.5"
                      >
                        {formatLakhs(auction.currentBid > 0 ? auction.currentBid : player.basePrice)}
                      </div>
                    </div>

                    {auction.highestBidderId ? (
                      <div
                        className={`md:mt-2.5 inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-slate-950 border shrink-0 max-w-[195px] md:max-w-none ${
                          highestTeam?.isDefendingChamp
                            ? 'ring-2 ring-amber-400/70 shadow-[0_0_24px_rgba(251,191,36,0.35)] animate-pulse'
                            : ''
                        }`}
                        style={{
                          borderColor: highestTeam?.isDefendingChamp
                            ? '#fbbf24'
                            : `${auction.highestBidderColor}88`
                        }}
                      >
                        <TeamLogo
                          logo={highestTeam?.logo}
                          color={auction.highestBidderColor}
                          size="xs"
                        />
                        <div className="min-w-0 flex flex-col">
                          <span className="text-xs font-bold text-white truncate">
                            {auction.highestBidderName}
                            {auction.highestBidderId === myTeamId ? ' (You)' : ''}
                          </span>
                          <ChampionBadge
                            titlesWon={highestTeam?.titlesWon}
                            isDefendingChamp={highestTeam?.isDefendingChamp}
                            compact
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="md:mt-2 text-xs text-slate-500 font-medium">
                        No bids yet
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Sticky Mobile Thumb-Zone Bid Dock / Desktop Bidding Console */}
          <div className="fixed bottom-0 inset-x-0 z-40 pb-[env(safe-area-inset-bottom)] bg-slate-950/95 backdrop-blur-xl border-t border-slate-700/90 px-3 pt-2.5 pb-2.5 shadow-[0_-12px_32px_rgba(0,0,0,0.65)] md:static md:bg-slate-900/80 md:border md:border-slate-700/80 md:rounded-3xl md:p-5 md:shadow-none space-y-2 md:space-y-4">
            <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2 md:gap-4">
              {myTeam && (
                <>
                  {/* Mobile Compact Purse Row */}
                  <div className="flex md:hidden items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <TeamLogo logo={myTeam.logo} color={myTeam.color} size={22} />
                      <span className="font-bold text-white truncate">{myTeam.teamName}</span>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                      <span className="font-mono font-extrabold text-emerald-400">
                        {formatLakhs(myTeam.purse)}
                      </span>
                      <span className="text-slate-400">
                        {myTeam.squad.length}/{room.settings.maxSquad} • OS {myTeam.overseasCount}
                      </span>
                    </div>
                  </div>

                  {/* Desktop Team Details */}
                  <div className="hidden md:flex items-center gap-3.5">
                    <TeamLogo logo={myTeam.logo} color={myTeam.color} size="md" />
                    <div>
                      <div className="font-bold text-white text-sm sm:text-base">
                        {myTeam.teamName}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300 mt-0.5 tabular-nums">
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
                      <div className="flex gap-2 mt-1.5 text-[10px] font-bold text-slate-400 tabular-nums">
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
                </>
              )}

              <div className="md:min-w-[340px] flex flex-col items-stretch">
                <div className="flex items-stretch gap-2">
                  <button
                    type="button"
                    disabled={!bidCheck.valid || hasPassed || isBidding}
                    title={
                      hasPassed
                        ? 'You have already passed on this player'
                        : !bidCheck.valid && bidCheck.reason
                        ? bidCheck.reason
                        : `Place bid of ${formatLakhs(bidCheck.nextBid)}`
                    }
                    onClick={onPlaceBid}
                    className="flex-1 min-h-[48px] py-3 md:py-4 px-4 md:px-5 rounded-2xl bg-gradient-to-r from-amber-500 via-orange-500 to-amber-400 hover:from-amber-400 hover:to-yellow-300 text-slate-950 font-display text-lg md:text-xl font-bold uppercase tracking-wider shadow-xl shadow-amber-500/20 active:scale-95 transition disabled:opacity-40 disabled:cursor-not-allowed disabled:active:scale-100 flex items-center justify-center gap-2 tabular-nums"
                  >
                    <Gavel className="w-5 h-5 shrink-0" />
                    <span className="truncate">
                      {hasPassed
                        ? 'PASSED'
                        : isBidding
                        ? 'Bidding...'
                        : bidCheck.valid
                        ? `BID ${formatLakhs(bidCheck.nextBid)} (${incrementText})`
                        : auction.highestBidderId === myTeamId
                        ? 'Leading Bid'
                        : 'Bid Locked'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={!bidCheck.valid || hasPassed || auction.highestBidderId === myTeamId}
                    onClick={onPassPlayer}
                    title={
                      hasPassed
                        ? 'You have permanently passed on this player for this lot'
                        : auction.highestBidderId === myTeamId
                        ? 'You already hold the highest bid'
                        : 'Pass / permanently opt out on this player'
                    }
                    className={`min-h-[48px] px-3.5 md:px-4 py-3 md:py-4 rounded-2xl border font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 active:scale-95 transition shrink-0 ${
                      hasPassed
                        ? 'bg-rose-950/60 border-rose-500/50 text-rose-300 cursor-not-allowed'
                        : 'bg-slate-950/90 hover:bg-slate-800 border-slate-700 hover:border-slate-500 text-slate-200 disabled:opacity-35 disabled:cursor-not-allowed disabled:active:scale-100'
                    }`}
                  >
                    <Hand className="w-4 h-4 text-amber-400" />
                    <span className="hidden sm:inline">{hasPassed ? 'PASSED' : "Pass / I'm Out"}</span>
                    <span className="sm:hidden">{hasPassed ? 'PASSED' : 'Pass'}</span>
                  </button>
                </div>
                {!bidCheck.valid && bidCheck.reason && (
                  <p className="text-[11px] text-amber-300/90 text-center mt-1 font-medium truncate">
                    {bidCheck.reason}
                  </p>
                )}
                {bidCheck.valid && (
                  <p className="hidden md:block text-[11px] text-slate-400 text-center mt-1.5 tabular-nums">
                    Max safe bid on this lot:{' '}
                    <span className="font-mono text-slate-200 font-semibold">
                      {formatLakhs(bidCheck.maxAllowedBid)}
                    </span>
                  </p>
                )}
              </div>
            </div>

            {/* Desktop Host Controls Bar */}
            {isHost && (
              <div className="hidden md:block pt-3 border-t border-slate-800">
                {renderHostControlsInner()}
              </div>
            )}
          </div>

          {/* Swipeable Mobile / Grid Desktop All Franchises Purse Strip */}
          <div className="bg-slate-900/70 border border-slate-800 rounded-3xl p-3.5 sm:p-4">
            <div className="flex items-center justify-between mb-2.5 sm:mb-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Franchise Purse &amp; Squad Tracker
              </h3>
              <span className="text-[10px] text-slate-500 md:hidden">Swipe →</span>
            </div>
            <div className="flex overflow-x-auto snap-x gap-2 pb-1 md:pb-0 md:grid md:grid-cols-4 md:gap-2.5 md:overflow-visible">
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
                    className={`min-w-[168px] snap-start md:min-w-0 rounded-xl p-2.5 border cursor-pointer transition shrink-0 ${
                      isLeader
                        ? t.isDefendingChamp
                          ? 'bg-amber-950/35 border-amber-400 shadow-[0_0_20px_rgba(251,191,36,0.3)]'
                          : 'bg-slate-800/90 border-white shadow-lg'
                        : t.isDefendingChamp
                        ? 'bg-slate-950/70 border-amber-400/50 hover:border-amber-300'
                        : 'bg-slate-950/60 border-slate-800 hover:border-slate-600'
                    }`}
                    style={
                      isLeader
                        ? { borderColor: t.color, boxShadow: `0 0 18px ${t.color}30` }
                        : undefined
                    }
                  >
                    <div className="flex items-center gap-2 mb-1.5">
                      <TeamLogo logo={t.logo} color={t.color} size="xs" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-white truncate">
                          {t.teamName}
                        </div>
                        <ChampionBadge titlesWon={t.titlesWon} isDefendingChamp={t.isDefendingChamp} compact />
                      </div>
                      {teamPassed && (
                        <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-rose-950/80 border border-rose-500/50 text-rose-300 shrink-0">
                          PASSED
                        </span>
                      )}
                      {t.isBot && <Bot className="w-3.5 h-3.5 text-cyan-400 shrink-0" />}
                    </div>
                    <div className="flex items-center justify-between text-[11px] tabular-nums">
                      <span className="font-mono font-bold text-emerald-400">
                        {formatLakhs(t.purse)}
                      </span>
                      <span className="text-slate-400">
                        {t.squad.length}/{room.settings.maxSquad} • OS {t.overseasCount}
                      </span>
                    </div>
                    {typeof t.rtmRemaining === 'number' && (
                      <div className="mt-1 flex items-center justify-between text-[10px]">
                        <span className="font-mono font-bold px-1.5 py-0.5 rounded bg-purple-500/20 border border-purple-400/40 text-purple-200">
                          RTM: {t.rtmRemaining}
                        </span>
                      </div>
                    )}

                    {!t.connected && !t.isBot && (
                      <div className="mt-2 flex items-center justify-between gap-1 bg-rose-950/60 border border-rose-500/40 rounded-lg px-2 py-1">
                        <span className="text-[10px] text-rose-300 font-semibold">Offline</span>
                        {isHost && t.id !== myTeamId && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onReplaceWithBot(t.id);
                            }}
                            className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-cyan-500 text-slate-950 hover:bg-cyan-400 active:scale-95 transition"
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

          {/* Mobile 3-Tab Switcher for Bid Feed | Banter 🔥 | On Deck */}
          <div className="lg:hidden space-y-3">
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-1.5 grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => handleSelectMobileTab('bids')}
                className={`py-2 px-2 rounded-xl text-xs font-bold uppercase tracking-wider active:scale-95 transition ${
                  mobileTab === 'bids'
                    ? 'bg-amber-500 text-slate-950 shadow'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                Bid Feed
              </button>
              <button
                type="button"
                onClick={() => handleSelectMobileTab('banter')}
                className={`relative py-2 px-2 rounded-xl text-xs font-bold uppercase tracking-wider active:scale-95 transition flex items-center justify-center gap-1 ${
                  mobileTab === 'banter'
                    ? 'bg-amber-500 text-slate-950 shadow'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <span>Banter 🔥</span>
                {unreadBanter && mobileTab !== 'banter' && (
                  <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                )}
              </button>
              <button
                type="button"
                onClick={() => handleSelectMobileTab('ondeck')}
                className={`py-2 px-2 rounded-xl text-xs font-bold uppercase tracking-wider active:scale-95 transition ${
                  mobileTab === 'ondeck'
                    ? 'bg-amber-500 text-slate-950 shadow'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                On Deck
              </button>
            </div>

            {mobileTab === 'bids' && renderBidFeedCard(true)}
            {mobileTab === 'banter' && (
              <LiveBanter
                banterFeed={room.banterFeed || []}
                onSendBanter={onSendBanter}
                onSendReaction={onSendReaction}
              />
            )}
            {mobileTab === 'ondeck' && renderOnDeckCard(true)}
          </div>
        </div>

        {/* Desktop Right Sidebar: Live Bid Feed, Live Banter & Up Next */}
        <div className="hidden lg:flex lg:col-span-4 flex-col gap-4">
          {renderBidFeedCard(false)}
          <LiveBanter
            banterFeed={room.banterFeed || []}
            onSendBanter={onSendBanter}
            onSendReaction={onSendReaction}
          />
          {renderOnDeckCard(false)}
        </div>
      </div>

      {/* Live Squad Drawer */}
      <SquadDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        room={room}
        initialTeamId={drawerTeamId}
      />

      {/* Right to Match (RTM) Broadcast Overlay */}
      <RtmOverlay
        rtmDecision={auction.rtmDecision}
        myTeamId={myTeamId}
        myFranchiseId={myFranchiseId}
        clockOffset={clockOffset}
        onDecision={onRtmDecision}
      />
    </div>
  );
}
