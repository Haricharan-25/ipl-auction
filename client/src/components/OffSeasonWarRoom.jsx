import React, { useCallback, useEffect, useState } from 'react';
import {
  Shield,
  Repeat,
  Rocket,
  Check,
  X,
  Plus,
  Globe,
  AlertCircle,
  MessageSquare,
  Gavel
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';
import { TeamLogo } from './TeamCrests';
import { formatLakhs } from '../utils/formatters';

function franchiseToLogo(f) {
  if (f?.logo_url) return { type: 'upload', value: f.logo_url };
  if (f?.preset_badge) return { type: 'emoji', value: f.preset_badge };
  return { type: 'svg', value: 'crest-1' };
}

export function OffSeasonWarRoom({
  tournament,
  season,
  socket,
  onSeasonLaunched
}) {
  const { accessToken } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [tab, setTab] = useState('retentions'); // 'retentions' | 'trades' | 'launch'

  // Retention selection state
  const [retainedIds, setRetainedIds] = useState(new Set());
  const [savingRetentions, setSavingRetentions] = useState(false);

  // Trade modal state
  const [showTradeModal, setShowTradeModal] = useState(false);
  const [targetFid, setTargetFid] = useState('');
  const [offeredIds, setOfferedIds] = useState([]);
  const [requestedIds, setRequestedIds] = useState([]);
  const [purseDelta, setPurseDelta] = useState(0);
  const [tradeNote, setTradeNote] = useState('');
  const [submittingTrade, setSubmittingTrade] = useState(false);

  // Launch state
  const [launchMode, setLaunchMode] = useState('FRESH_AUCTION');
  const [launching, setLaunching] = useState(false);

  const loadOffseason = useCallback(async () => {
    if (!accessToken || !season?.id) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch(`/api/seasons/${season.id}/offseason`, { method: 'GET' }, accessToken);
      setData(res);
      const myPrev = (res.previousRosters || []).filter((r) => r.franchise_id === res.myFranchiseId);
      setRetainedIds(new Set(myPrev.filter((r) => r.is_retained).map((r) => String(r.player_id))));
    } catch (err) {
      setError(err?.message || 'Could not load Off-Season data.');
    } finally {
      setLoading(false);
    }
  }, [accessToken, season?.id]);

  useEffect(() => {
    loadOffseason();
  }, [loadOffseason]);

  useEffect(() => {
    if (!socket || !tournament?.id) return undefined;
    const onRefresh = (p) => {
      if (p?.tournamentId === tournament.id) loadOffseason();
    };
    socket.on('tournament:lobby_updated', onRefresh);
    socket.on('tournament:trade_proposed', onRefresh);
    socket.on('tournament:trade_resolved', onRefresh);
    return () => {
      socket.off('tournament:lobby_updated', onRefresh);
      socket.off('tournament:trade_proposed', onRefresh);
      socket.off('tournament:trade_resolved', onRefresh);
    };
  }, [socket, tournament?.id, loadOffseason]);

  if (loading && !data) {
    return (
      <div className="bg-slate-900/70 border border-slate-800 rounded-3xl p-8 text-center text-sm text-slate-400">
        Loading Off-Season War Room…
      </div>
    );
  }

  if (!data) return null;

  const { franchises = [], previousRosters = [], trades = [], purseSummary = [], myFranchiseId, isHost } = data;
  const fMap = new Map(franchises.map((f) => [f.franchise_id, f]));
  const retentionLimit = Number(season?.retention_limit_per_team ?? 4);
  const purseLimit = Number(tournament?.settings_json?.purse) || 10000;
  const myPrevSquad = previousRosters.filter((r) => r.franchise_id === myFranchiseId);
  const myPurseMeta = purseSummary.find((p) => p.franchise_id === myFranchiseId);
  const tradeDelta = myPurseMeta?.tradeDelta || 0;

  const selectedRetentionCost = myPrevSquad
    .filter((r) => retainedIds.has(String(r.player_id)))
    .reduce((sum, r) => sum + (Number(r.retentionCost) || 0), 0);
  const projectedRemainingPurse = Math.max(0, purseLimit + tradeDelta - selectedRetentionCost);

  const toggleRetain = (pid) => {
    setError('');
    setSuccess('');
    setRetainedIds((prev) => {
      const next = new Set(prev);
      if (next.has(pid)) {
        next.delete(pid);
      } else {
        if (next.size >= retentionLimit) {
          setError(`Retention limit reached (max ${retentionLimit} players).`);
          return prev;
        }
        next.add(pid);
      }
      return next;
    });
  };

  const handleSaveRetentions = async () => {
    setSavingRetentions(true);
    setError('');
    setSuccess('');
    try {
      await apiFetch(
        `/api/seasons/${season.id}/retentions`,
        { method: 'POST', body: JSON.stringify({ retainedPlayerIds: [...retainedIds] }) },
        accessToken
      );
      setSuccess('Retentions locked! Released players are now marked RTM-eligible.');
      await loadOffseason();
    } catch (err) {
      setError(err?.message || 'Could not save retentions.');
    } finally {
      setSavingRetentions(false);
    }
  };

  const otherFranchises = franchises.filter((f) => f.franchise_id !== myFranchiseId);
  const targetSquad = previousRosters.filter((r) => r.franchise_id === targetFid);

  const handleProposeTrade = async (e) => {
    e.preventDefault();
    setSubmittingTrade(true);
    setError('');
    try {
      await apiFetch(
        `/api/seasons/${season.id}/trades`,
        {
          method: 'POST',
          body: JSON.stringify({
            toFranchiseId: targetFid,
            offeredPlayerIds: offeredIds,
            requestedPlayerIds: requestedIds,
            purseDelta: Number(purseDelta) || 0,
            tradeNote: tradeNote.trim()
          })
        },
        accessToken
      );
      setShowTradeModal(false);
      setOfferedIds([]);
      setRequestedIds([]);
      setPurseDelta(0);
      setTradeNote('');
      setSuccess('Friendly trade offer sent!');
      await loadOffseason();
    } catch (err) {
      setError(err?.message || 'Could not send trade offer.');
    } finally {
      setSubmittingTrade(false);
    }
  };

  const handleRespondTrade = async (tradeId, action) => {
    setError('');
    setSuccess('');
    try {
      await apiFetch(
        `/api/trades/${tradeId}/respond`,
        { method: 'POST', body: JSON.stringify({ action }) },
        accessToken
      );
      setSuccess(`Trade ${action.toLowerCase()}ed.`);
      await loadOffseason();
    } catch (err) {
      setError(err?.message || 'Could not respond to trade.');
    }
  };

  const handleLaunchSeason = async () => {
    setLaunching(true);
    setError('');
    try {
      const res = await apiFetch(
        `/api/seasons/${season.id}/launch`,
        { method: 'POST', body: JSON.stringify({ mode: launchMode }) },
        accessToken
      );
      onSeasonLaunched?.(res);
    } catch (err) {
      setError(err?.message || 'Could not launch season.');
    } finally {
      setLaunching(false);
    }
  };

  const playerNameById = new Map(previousRosters.map((r) => [String(r.player_id), r.player_name]));

  return (
    <div className="space-y-4">
      {/* Banner + Sub-Tabs */}
      <div className="bg-gradient-to-r from-indigo-950/70 via-slate-900 to-amber-950/40 border border-indigo-400/40 rounded-3xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-widest text-indigo-300">
            Off-Season War Room • Season {season.season_number}
          </div>
          <h2 className="font-display text-2xl font-bold uppercase text-white">
            Retain, Trade &amp; Launch
          </h2>
          <p className="text-xs text-slate-400">
            Released players become <span className="text-amber-300 font-semibold">RTM-eligible</span> in the Season {season.season_number} auction!
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { id: 'retentions', label: 'Retain & Release', icon: Shield },
            { id: 'trades', label: 'Trade Desk', icon: Repeat },
            ...(isHost ? [{ id: 'launch', label: 'Host Launch', icon: Rocket }] : [])
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider transition ${
                  tab === t.id
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-950/70 border border-slate-700 text-slate-300 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 text-xs text-rose-200 bg-rose-950/60 border border-rose-500/40 rounded-2xl p-3">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="text-xs text-emerald-200 bg-emerald-950/60 border border-emerald-500/40 rounded-2xl p-3 font-semibold">
          {success}
        </div>
      )}

      {/* TAB 1: RETAIN & RELEASE */}
      {tab === 'retentions' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/80 border border-slate-800 rounded-2xl p-4">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <div>
                <span className="text-slate-400">Retained:</span>{' '}
                <strong className="text-amber-300 font-mono text-sm">
                  {retainedIds.size} / {retentionLimit}
                </strong>
              </div>
              <div>
                <span className="text-slate-400">Retention Cost:</span>{' '}
                <strong className="text-rose-300 font-mono">{formatLakhs(selectedRetentionCost)}</strong>
              </div>
              <div>
                <span className="text-slate-400">Starting Purse Preview:</span>{' '}
                <strong className="text-emerald-400 font-mono text-sm">
                  {formatLakhs(projectedRemainingPurse)}
                </strong>
              </div>
            </div>

            <button
              type="button"
              disabled={savingRetentions}
              onClick={handleSaveRetentions}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs uppercase tracking-wider active:scale-95 transition disabled:opacity-50"
            >
              {savingRetentions ? 'Saving…' : 'Save Retentions'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {myPrevSquad.length === 0 ? (
              <div className="col-span-full text-center py-8 text-xs text-slate-500 border border-dashed border-slate-800 rounded-2xl">
                No previous-season players found for your franchise.
              </div>
            ) : (
              myPrevSquad.map((p) => {
                const isRet = retainedIds.has(String(p.player_id));
                return (
                  <button
                    key={p.id || p.player_id}
                    type="button"
                    onClick={() => toggleRetain(String(p.player_id))}
                    className={`text-left p-3.5 rounded-2xl border transition flex items-center justify-between gap-2 ${
                      isRet
                        ? 'bg-emerald-950/40 border-emerald-400/70'
                        : 'bg-slate-900/70 border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-sm text-white truncate">{p.player_name}</span>
                        {p.isOverseas && <Globe className="w-3 h-3 text-sky-400 shrink-0" />}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        {p.role} • OVR {p.overall} • {formatLakhs(p.retentionCost)}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 text-[10px] font-bold uppercase px-2 py-1 rounded-lg border ${
                        isRet
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
                          : 'bg-slate-800 text-amber-300 border-slate-700'
                      }`}
                    >
                      {isRet ? 'Retained' : 'RTM Pool'}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 2: FRIENDLY TRADE DESK */}
      {tab === 'trades' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-widest text-slate-300">
              Pending &amp; Completed League Trades
            </h3>
            <button
              type="button"
              onClick={() => {
                setTargetFid(otherFranchises[0]?.franchise_id || '');
                setOfferedIds([]);
                setRequestedIds([]);
                setPurseDelta(0);
                setTradeNote('');
                setShowTradeModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs uppercase active:scale-95 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              Propose Trade
            </button>
          </div>

          {trades.length === 0 ? (
            <div className="bg-slate-900/60 border border-dashed border-slate-800 rounded-2xl p-8 text-center text-xs text-slate-500">
              No off-season trades yet. Propose a player swap with a friend!
            </div>
          ) : (
            <div className="space-y-2.5">
              {trades.map((tr) => {
                const fromF = fMap.get(tr.from_franchise_id);
                const toF = fMap.get(tr.to_franchise_id);
                const isIncoming = tr.status === 'PENDING' && tr.to_franchise_id === myFranchiseId;
                const isOutgoing = tr.status === 'PENDING' && tr.from_franchise_id === myFranchiseId;
                const offered = (tr.offered_player_ids || []).map((id) => playerNameById.get(String(id)) || id);
                const requested = (tr.requested_player_ids || []).map((id) => playerNameById.get(String(id)) || id);

                return (
                  <div
                    key={tr.id}
                    className="bg-slate-900/80 border border-slate-700/70 rounded-2xl p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-bold text-white flex items-center gap-2">
                        <span>{fromF?.short_code || fromF?.name}</span>
                        <Repeat className="w-3.5 h-3.5 text-sky-400" />
                        <span>{toF?.short_code || toF?.name}</span>
                      </div>
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${
                          tr.status === 'ACCEPTED'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40'
                            : tr.status === 'PENDING'
                            ? 'bg-amber-500/15 text-amber-300 border-amber-400/40'
                            : 'bg-slate-800 text-slate-400 border-slate-700'
                        }`}
                      >
                        {tr.status}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-2.5">
                        <span className="text-[10px] font-bold uppercase text-slate-500">
                          {fromF?.short_code} sends
                        </span>
                        <p className="text-slate-200 font-semibold mt-0.5">
                          {offered.join(', ') || 'Purse only'}
                          {Number(tr.purse_delta) > 0 && ` + ${formatLakhs(tr.purse_delta)}`}
                        </p>
                      </div>
                      <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-2.5">
                        <span className="text-[10px] font-bold uppercase text-slate-500">
                          {toF?.short_code} sends
                        </span>
                        <p className="text-slate-200 font-semibold mt-0.5">
                          {requested.join(', ') || 'Purse only'}
                          {Number(tr.purse_delta) < 0 && ` + ${formatLakhs(Math.abs(tr.purse_delta))}`}
                        </p>
                      </div>
                    </div>

                    {tr.trade_note && (
                      <p className="text-xs italic text-slate-400 flex items-center gap-1.5">
                        <MessageSquare className="w-3 h-3" /> “{tr.trade_note}”
                      </p>
                    )}

                    {(isIncoming || isOutgoing) && (
                      <div className="flex gap-2 pt-1">
                        {isIncoming && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleRespondTrade(tr.id, 'ACCEPT')}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs"
                            >
                              <Check className="w-3.5 h-3.5" /> Accept
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRespondTrade(tr.id, 'REJECT')}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-200 font-bold text-xs"
                            >
                              <X className="w-3.5 h-3.5" /> Reject
                            </button>
                          </>
                        )}
                        {isOutgoing && (
                          <button
                            type="button"
                            onClick={() => handleRespondTrade(tr.id, 'CANCEL')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs"
                          >
                            Cancel Offer
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: HOST LAUNCH PANEL */}
      {tab === 'launch' && isHost && (
        <div className="bg-slate-900/80 border border-amber-500/40 rounded-3xl p-5 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {franchises.map((f) => {
              const ps = purseSummary.find((x) => x.franchise_id === f.franchise_id);
              return (
                <div key={f.franchise_id} className="flex items-center justify-between bg-slate-950/60 border border-slate-800 rounded-xl p-3 text-xs">
                  <div className="flex items-center gap-2.5">
                    <TeamLogo logo={franchiseToLogo(f)} color={f.primary_color} size="xs" />
                    <div>
                      <div className="font-bold text-white">{f.name}</div>
                      <div className="text-slate-400">Retained: {ps?.retentionCount ?? 0}</div>
                    </div>
                  </div>
                  <div className="font-mono font-bold text-emerald-400">
                    {formatLakhs(ps?.remainingPurse ?? purseLimit)}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setLaunchMode('FRESH_AUCTION')}
              className={`p-4 rounded-2xl border text-left transition ${
                launchMode === 'FRESH_AUCTION'
                  ? 'bg-amber-500/15 border-amber-400 text-white'
                  : 'bg-slate-950/60 border-slate-800 text-slate-400'
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-sm text-amber-300">
                <Gavel className="w-4 h-4" /> Fresh Auction (Retentions + RTM)
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Excludes retained players, applies remaining purses, and enables 12s Right to Match on released players.
              </p>
            </button>
            <button
              type="button"
              onClick={() => setLaunchMode('CARRY_FORWARD')}
              className={`p-4 rounded-2xl border text-left transition ${
                launchMode === 'CARRY_FORWARD'
                  ? 'bg-emerald-500/15 border-emerald-400 text-white'
                  : 'bg-slate-950/60 border-slate-800 text-slate-400'
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-sm text-emerald-300">
                <Rocket className="w-4 h-4" /> Carry Forward Squads (No Auction)
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Clones full squads (with accepted off-season trades) straight into the Season {season.season_number} League Hub!
              </p>
            </button>
          </div>

          <button
            type="button"
            disabled={launching}
            onClick={handleLaunchSeason}
            className="w-full py-3.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-display text-lg font-bold uppercase tracking-wider shadow-lg active:scale-95 transition disabled:opacity-50"
          >
            {launching
              ? 'Launching Season…'
              : launchMode === 'CARRY_FORWARD'
              ? `Launch Season ${season.season_number} League`
              : `Launch Season ${season.season_number} Auction`}
          </button>
        </div>
      )}

      {/* Propose Trade Modal */}
      {showTradeModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleProposeTrade}
            className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-3xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-2xl font-bold uppercase text-white">Propose Friendly Trade</h3>
              <button type="button" onClick={() => setShowTradeModal(false)} className="p-1.5 rounded-lg text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Trade Partner</label>
              <select
                value={targetFid}
                onChange={(e) => {
                  setTargetFid(e.target.value);
                  setRequestedIds([]);
                }}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
              >
                {otherFranchises.map((f) => (
                  <option key={f.franchise_id} value={f.franchise_id}>{f.name} ({f.short_code})</option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3 space-y-1.5 max-h-48 overflow-y-auto">
                <div className="text-[10px] font-bold uppercase text-amber-300 mb-1">You Send</div>
                {myPrevSquad.map((p) => {
                  const active = offeredIds.includes(String(p.player_id));
                  return (
                    <button
                      key={p.player_id}
                      type="button"
                      onClick={() =>
                        setOfferedIds((cur) =>
                          cur.includes(String(p.player_id))
                            ? cur.filter((x) => x !== String(p.player_id))
                            : [...cur, String(p.player_id)]
                        )
                      }
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs border transition ${
                        active ? 'bg-amber-500/20 border-amber-400 text-white' : 'border-transparent text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {p.player_name} ({formatLakhs(p.price)})
                    </button>
                  );
                })}
              </div>

              <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3 space-y-1.5 max-h-48 overflow-y-auto">
                <div className="text-[10px] font-bold uppercase text-sky-300 mb-1">You Receive</div>
                {targetSquad.map((p) => {
                  const active = requestedIds.includes(String(p.player_id));
                  return (
                    <button
                      key={p.player_id}
                      type="button"
                      onClick={() =>
                        setRequestedIds((cur) =>
                          cur.includes(String(p.player_id))
                            ? cur.filter((x) => x !== String(p.player_id))
                            : [...cur, String(p.player_id)]
                        )
                      }
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs border transition ${
                        active ? 'bg-sky-500/20 border-sky-400 text-white' : 'border-transparent text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {p.player_name} ({formatLakhs(p.price)})
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                  Purse Adjustment (Lakhs, +you pay / -they pay)
                </label>
                <input
                  type="number"
                  step={50}
                  value={purseDelta}
                  onChange={(e) => setPurseDelta(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                  Banter Note (max 140 chars)
                </label>
                <input
                  type="text"
                  maxLength={140}
                  value={tradeNote}
                  onChange={(e) => setTradeNote(e.target.value)}
                  placeholder="Fair swap bro, trust me!"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowTradeModal(false)} className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold">
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingTrade || (offeredIds.length === 0 && requestedIds.length === 0)}
                className="px-5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs uppercase disabled:opacity-50"
              >
                {submittingTrade ? 'Sending…' : 'Send Trade Offer'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
