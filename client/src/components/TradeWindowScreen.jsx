import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowLeftRight,
  Clock,
  Check,
  X,
  Users,
  Globe,
  AlertTriangle,
  FastForward,
  Home,
  CheckCircle2,
  Send
} from 'lucide-react';
import { TeamLogo } from './TeamCrests';
import { PlayerAvatar } from './PlayerAvatar';
import { SquadDrawer } from './SquadDrawer';
import {
  MAX_TRADES_PER_TEAM,
  MAX_OVERSEAS_SQUAD,
  ROLE_META,
  POSITION_META,
  PHASE_META,
  formatLakhs,
  formatTimerClock,
  validateClientTrade
} from '../utils/formatters';

export function TradeWindowScreen({
  room,
  myTeamId,
  onProposeTrade,
  onAcceptTrade,
  onDeclineTrade,
  onEndTradingEarly,
  onLeaveRoom,
  error
}) {
  const myTeam = room.teams.find((t) => t.id === myTeamId);
  const humanPartners = useMemo(
    () => room.teams.filter((t) => t.id !== myTeamId && !t.isBot),
    [room.teams, myTeamId]
  );

  const [targetTeamId, setTargetTeamId] = useState(humanPartners[0]?.id || '');
  const [giveIds, setGiveIds] = useState([]);
  const [receiveIds, setReceiveIds] = useState([]);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const targetTeam = humanPartners.find((t) => t.id === targetTeamId) || humanPartners[0] || null;

  useEffect(() => {
    if (!targetTeam && humanPartners[0]) {
      setTargetTeamId(humanPartners[0].id);
    }
  }, [humanPartners, targetTeam]);

  // Clear selections that no longer belong to either squad after any trade completes
  useEffect(() => {
    if (!myTeam) return;
    const mySet = new Set(myTeam.squad.map((p) => p.id));
    setGiveIds((prev) => prev.filter((id) => mySet.has(id)));
  }, [myTeam?.squad]);

  useEffect(() => {
    if (!targetTeam) {
      setReceiveIds([]);
      return;
    }
    const targetSet = new Set(targetTeam.squad.map((p) => p.id));
    setReceiveIds((prev) => prev.filter((id) => targetSet.has(id)));
  }, [targetTeam?.id, targetTeam?.squad]);

  if (!myTeam) return null;

  const isHost = room.hostId === myTeamId;
  const maxSquad = room.settings?.maxSquad || 15;
  const myTradesUsed = myTeam.tradesUsed || 0;

  const tradeCheck = validateClientTrade(room, myTeam, targetTeam, giveIds, receiveIds);

  const toggleGive = (id) => {
    setGiveIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleReceive = (id) => {
    setReceiveIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSelectPartner = (id) => {
    setTargetTeamId(id);
    setReceiveIds([]);
  };

  const handlePropose = async () => {
    if (!tradeCheck.valid || !targetTeam) return;
    const res = await onProposeTrade({
      targetTeamId: targetTeam.id,
      givePlayerIds: giveIds,
      receivePlayerIds: receiveIds
    });
    if (res?.ok !== false) {
      setGiveIds([]);
      setReceiveIds([]);
    }
  };

  const pendingTrades = room.pendingTrades || [];
  const incomingOffers = pendingTrades.filter((t) => t.toTeamId === myTeamId);
  const outgoingOffers = pendingTrades.filter((t) => t.fromTeamId === myTeamId);
  const tradeHistory = room.tradeHistory || [];

  const getTeamById = (id) => room.teams.find((t) => t.id === id);

  return (
    <div className="min-h-[100dvh] px-3 sm:px-4 py-4 sm:py-6 max-w-7xl mx-auto space-y-4 sm:space-y-5">
      {/* Header */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 shadow-xl">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center">
            <ArrowLeftRight className="w-6 h-6 text-indigo-400" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-widest px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                Post-Auction Trade Window
              </span>
              <span className="text-xs text-slate-400">
                Trades Used:{' '}
                <strong className={myTradesUsed >= MAX_TRADES_PER_TEAM ? 'text-rose-400' : 'text-emerald-400'}>
                  {myTradesUsed}/{MAX_TRADES_PER_TEAM}
                </strong>
              </span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold uppercase tracking-wide text-white mt-0.5">
              Swap Players Before Tactics Lock
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 px-3.5 py-2 rounded-2xl tabular-nums">
            <Clock className={`w-4 h-4 ${room.tradeTimer <= 20 ? 'text-rose-400 animate-pulse' : 'text-amber-400'}`} />
            <span className="text-xs text-slate-400 uppercase font-bold">Time Left</span>
            <span className={`font-mono text-lg sm:text-xl font-extrabold ${room.tradeTimer <= 20 ? 'text-rose-400' : 'text-white'}`}>
              {formatTimerClock(room.tradeTimer)}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 border border-slate-700 active:scale-95 transition"
          >
            <Users className="w-3.5 h-3.5 text-amber-400" />
            All Squads
          </button>

          {isHost && (
            <button
              type="button"
              onClick={onEndTradingEarly}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs uppercase tracking-wider active:scale-95 transition"
            >
              <FastForward className="w-3.5 h-3.5" />
              End Trading Early → Tactics
            </button>
          )}

          <button
            type="button"
            onClick={onLeaveRoom}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-xs text-slate-300 border border-slate-700 transition"
            title="Leave Room"
          >
            <Home className="w-3.5 h-3.5" />
            Leave
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-rose-500/10 border border-rose-500/40 text-rose-300 px-4 py-3 rounded-2xl text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left & Center: Trade Builder (8 cols) */}
        <div className="xl:col-span-8 space-y-4">
          {humanPartners.length === 0 ? (
            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-8 text-center space-y-2">
              <ArrowLeftRight className="w-8 h-8 text-slate-500 mx-auto" />
              <div className="text-lg font-bold text-white">No Human Trade Partners Available</div>
              <p className="text-sm text-slate-400">
                Bot franchises do not participate in trades. {isHost ? 'Click "End Trading Early" to proceed straight to Tactics.' : 'Wait for the Host or timer to enter Tactics.'}
              </p>
            </div>
          ) : (
            <>
              {/* Partner Tabs */}
              <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3 flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400 px-2">
                  Trade With:
                </span>
                {humanPartners.map((partner) => {
                  const selected = targetTeam?.id === partner.id;
                  const pTrades = partner.tradesUsed || 0;
                  return (
                    <button
                      key={partner.id}
                      type="button"
                      onClick={() => handleSelectPartner(partner.id)}
                      className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold transition ${
                        selected
                          ? 'bg-indigo-500/20 border-indigo-400 text-white shadow'
                          : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <TeamLogo logo={partner.logo} color={partner.color} size={20} />
                      <span>{partner.teamName}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                        {partner.squad.length}/{maxSquad}
                      </span>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded ${
                          pTrades >= MAX_TRADES_PER_TEAM
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-emerald-500/15 text-emerald-300'
                        }`}
                      >
                        {pTrades}/2
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Dual Squad Selector — stacks cleanly on mobile/tablet */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Your Squad (Give) */}
                <SquadPickColumn
                  title="You Give"
                  team={myTeam}
                  selectedIds={giveIds}
                  onToggle={toggleGive}
                  maxSquad={maxSquad}
                  accent="rose"
                />

                {/* Partner Squad (Receive) */}
                {targetTeam && (
                  <SquadPickColumn
                    title="You Receive"
                    team={targetTeam}
                    selectedIds={receiveIds}
                    onToggle={toggleReceive}
                    maxSquad={maxSquad}
                    accent="emerald"
                  />
                )}
              </div>

              {/* Rule Verification & Submit Strip */}
              <div className="bg-slate-900/95 border border-slate-800 rounded-3xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-300 border border-rose-500/30 font-semibold">
                      Giving {giveIds.length} player{giveIds.length === 1 ? '' : 's'}
                    </span>
                    <ArrowLeftRight className="w-3.5 h-3.5 text-slate-500" />
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold">
                      Receiving {receiveIds.length} player{receiveIds.length === 1 ? '' : 's'}
                    </span>
                    {tradeCheck.valid && (
                      <>
                        <span className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 text-slate-300">
                          Your XI Pool: <strong>{tradeCheck.fromNewCount}</strong> (OS {tradeCheck.fromNewOS}/{MAX_OVERSEAS_SQUAD})
                        </span>
                        <span className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 text-slate-300">
                          {targetTeam?.teamName}: <strong>{tradeCheck.toNewCount}</strong> (OS {tradeCheck.toNewOS}/{MAX_OVERSEAS_SQUAD})
                        </span>
                      </>
                    )}
                  </div>
                  <div className={`text-xs flex items-center gap-1.5 ${tradeCheck.valid ? 'text-emerald-400' : 'text-amber-300'}`}>
                    {tradeCheck.valid ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>Valid swap — complies with squad limits (11–{maxSquad}), 8 overseas max &amp; 2-trade cap.</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>{tradeCheck.reason}</span>
                      </>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!tradeCheck.valid}
                  onClick={handlePropose}
                  className="shrink-0 flex items-center justify-center gap-2 px-5 py-3.5 rounded-2xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-sm uppercase tracking-wider active:scale-95 transition shadow-lg shadow-indigo-500/20"
                >
                  <Send className="w-4 h-4" />
                  Send Trade Offer
                </button>
              </div>
            </>
          )}
        </div>

        {/* Right Column: Offers & Trade Feed (4 cols) */}
        <div className="xl:col-span-4 space-y-4">
          {/* Incoming Offers */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
                Incoming Offers ({incomingOffers.length})
              </h2>
            </div>
            {incomingOffers.length === 0 ? (
              <div className="text-xs text-slate-500 py-3 text-center">No incoming trade offers yet.</div>
            ) : (
              <div className="space-y-3">
                {incomingOffers.map((trade) => {
                  const sender = getTeamById(trade.fromTeamId);
                  return (
                    <div key={trade.id} className="bg-slate-950/90 border border-indigo-500/35 rounded-2xl p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <TeamLogo logo={sender?.logo} color={sender?.color || '#6366f1'} size={22} />
                          <span className="text-xs font-bold text-white">{sender?.teamName || 'Franchise'}</span>
                        </div>
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300">
                          Offer
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div className="bg-slate-900 rounded-xl p-2 border border-emerald-500/20">
                          <div className="text-[10px] font-bold uppercase text-emerald-400 mb-1">You Get</div>
                          {trade.givePlayers.map((p) => (
                            <div key={p.id} className="text-slate-200 truncate">
                              • {p.name} ({p.role})
                            </div>
                          ))}
                        </div>
                        <div className="bg-slate-900 rounded-xl p-2 border border-rose-500/20">
                          <div className="text-[10px] font-bold uppercase text-rose-400 mb-1">You Give</div>
                          {trade.receivePlayers.map((p) => (
                            <div key={p.id} className="text-slate-200 truncate">
                              • {p.name} ({p.role})
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onAcceptTrade(trade.id)}
                          className="flex-1 flex items-center justify-center gap-1 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition"
                        >
                          <Check className="w-3.5 h-3.5" /> Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeclineTrade(trade.id)}
                          className="flex-1 flex items-center justify-center gap-1 py-2 rounded-xl bg-slate-800 hover:bg-rose-500/20 hover:text-rose-300 text-slate-300 font-bold text-xs border border-slate-700 transition"
                        >
                          <X className="w-3.5 h-3.5" /> Decline
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Outgoing Offers */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-4 space-y-3">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
              Outgoing Offers ({outgoingOffers.length})
            </h2>
            {outgoingOffers.length === 0 ? (
              <div className="text-xs text-slate-500 py-2 text-center">No active outgoing offers.</div>
            ) : (
              <div className="space-y-2.5">
                {outgoingOffers.map((trade) => {
                  const receiver = getTeamById(trade.toTeamId);
                  return (
                    <div key={trade.id} className="bg-slate-950/90 border border-slate-800 rounded-2xl p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <TeamLogo logo={receiver?.logo} color={receiver?.color || '#64748b'} size={20} />
                          <span className="text-xs font-bold text-white">To {receiver?.teamName}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onDeclineTrade(trade.id)}
                          className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 transition"
                        >
                          Cancel
                        </button>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        <span className="text-rose-300">{trade.givePlayers.map((p) => p.name).join(', ')}</span>
                        {' ⇄ '}
                        <span className="text-emerald-300">{trade.receivePlayers.map((p) => p.name).join(', ')}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Completed Deals */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-4 space-y-3">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
              Completed Trades ({tradeHistory.length})
            </h2>
            {tradeHistory.length === 0 ? (
              <div className="text-xs text-slate-500 py-2 text-center">No trades completed yet.</div>
            ) : (
              <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                {tradeHistory.map((trade) => {
                  const fromT = getTeamById(trade.fromTeamId);
                  const toT = getTeamById(trade.toTeamId);
                  return (
                    <div key={trade.id} className="bg-slate-950/80 border border-emerald-500/25 rounded-2xl p-2.5 text-[11px] space-y-1">
                      <div className="flex items-center justify-between font-bold text-slate-200">
                        <span>{fromT?.teamName} ⇄ {toT?.teamName}</span>
                        <span className="text-emerald-400 text-[10px]">DONE</span>
                      </div>
                      <div className="text-slate-400">
                        {trade.givePlayers.map((p) => p.name).join(', ')} ⇄ {trade.receivePlayers.map((p) => p.name).join(', ')}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <SquadDrawer isOpen={drawerOpen} onClose={() => setDrawerOpen(false)} room={room} initialTeamId={myTeamId} />
    </div>
  );
}

function SquadPickColumn({ title, team, selectedIds, onToggle, maxSquad, accent }) {
  const sortedSquad = useMemo(
    () => [...team.squad].sort((a, b) => (b.ratings?.overall || 0) - (a.ratings?.overall || 0)),
    [team.squad]
  );

  const ringClass =
    accent === 'rose'
      ? 'border-rose-400 bg-rose-500/15 ring-1 ring-rose-400/50'
      : 'border-emerald-400 bg-emerald-500/15 ring-1 ring-emerald-400/50';

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
        <div className="flex items-center gap-2">
          <TeamLogo logo={team.logo} color={team.color} size={26} />
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{title}</div>
            <div className="text-sm font-bold text-white">{team.teamName}</div>
          </div>
        </div>
        <div className="text-right text-[11px] text-slate-400">
          <div>
            Squad <strong className="text-white">{team.squad.length}</strong>/{maxSquad}
          </div>
          <div>
            OS <strong className="text-amber-300">{team.overseasCount}</strong>/{MAX_OVERSEAS_SQUAD}
          </div>
        </div>
      </div>

      <div className="space-y-1.5 max-h-[380px] overflow-y-auto pr-1">
        {sortedSquad.map((p) => {
          const checked = selectedIds.includes(p.id);
          const roleInfo = ROLE_META[p.role] || ROLE_META.BAT;
          const posMeta = POSITION_META[p.preferredPosition || 'MIDDLE'];
          const phaseMeta = p.bowlingPhase ? PHASE_META[p.bowlingPhase] : null;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onToggle(p.id)}
              className={`w-full text-left flex items-center gap-2.5 p-2 rounded-xl border transition ${
                checked ? ringClass : 'border-slate-800 bg-slate-950/75 hover:border-slate-700'
              }`}
            >
              <PlayerAvatar player={p} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-white truncate">{p.name}</span>
                  {p.isOverseas && <Globe className="w-3 h-3 text-amber-400 shrink-0" />}
                </div>
                <div className="flex flex-wrap items-center gap-1 mt-0.5">
                  <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${roleInfo.badge}`}>
                    {p.role}
                  </span>
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                    Slot {posMeta.short}
                  </span>
                  {phaseMeta && (
                    <span className={`text-[9px] px-1.5 py-0.5 rounded border ${phaseMeta.badgeClass}`}>
                      {phaseMeta.short}
                    </span>
                  )}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-xs font-extrabold text-white">OVR {p.ratings.overall}</div>
                <div className="text-[10px] text-slate-400">{formatLakhs(p.soldPrice || p.basePrice)}</div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
