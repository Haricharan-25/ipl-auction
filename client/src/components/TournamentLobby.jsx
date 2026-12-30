import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Copy,
  Gavel,
  Settings,
  Send,
  Swords,
  Trophy,
  Users,
  AlertCircle,
  Play
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';
import { TeamLogo, ChampionBadge } from './TeamCrests';
import { OffSeasonWarRoom } from './OffSeasonWarRoom';
import { SeasonFinaleModal } from './SeasonFinaleModal';
import { formatLakhs } from '../utils/formatters';

const REACTION_EMOJIS = ['🔥', '🏏', '😂', '🏆', '👀', '👏'];

function franchiseToLogo(f) {
  if (f?.logo_url) return { type: 'upload', value: f.logo_url };
  if (f?.preset_badge) return { type: 'emoji', value: f.preset_badge };
  return { type: 'svg', value: 'crest-1' };
}

export function TournamentLobby({
  tournamentId,
  socket,
  onBack,
  onEnterAuctionSeat
}) {
  const { accessToken, franchise } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('hub'); // 'hub' | 'squads' | 'rivalries'
  const [copied, setCopied] = useState(false);
  const [togglingReady, setTogglingReady] = useState(false);
  const [startingSeason, setStartingSeason] = useState(false);
  const [joiningSeat, setJoiningSeat] = useState(false);
  const [completingSeason, setCompletingSeason] = useState(false);
  const [startingNextSeason, setStartingNextSeason] = useState(false);
  const [finaleModal, setFinaleModal] = useState(null); // { season, awards }
  const [selectedSquadSeasonId, setSelectedSquadSeasonId] = useState('');
  const [selectedSeasonRosters, setSelectedSeasonRosters] = useState(null);

  // Lobby reactions & banter (ephemeral socket events)
  const [lobbyFeed, setLobbyFeed] = useState([]);
  const [banterText, setBanterText] = useState('');
  const [floatingReactions, setFloatingReactions] = useState([]);

  // Host settings drawer state
  const [showSettings, setShowSettings] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState(null);
  const [savingSettings, setSavingSettings] = useState(false);

  const loadTournament = useCallback(async () => {
    if (!accessToken || !tournamentId) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch(`/api/tournaments/${tournamentId}`, { method: 'GET' }, accessToken);
      setData(res);
      setSettingsDraft(res?.tournament?.settings_json || {});
      if (res?.currentSeason?.id) {
        setSelectedSquadSeasonId((cur) => cur || res.currentSeason.id);
      }
    } catch (err) {
      setError(err?.message || 'Could not load tournament.');
    } finally {
      setLoading(false);
    }
  }, [accessToken, tournamentId]);

  useEffect(() => {
    loadTournament();
  }, [loadTournament]);

  const claimAuctionSeat = useCallback(async () => {
    if (!accessToken || !tournamentId) return;
    setJoiningSeat(true);
    setError('');
    try {
      const seat = await apiFetch(
        `/api/tournaments/${tournamentId}/auction-seat`,
        { method: 'POST' },
        accessToken
      );
      if (seat?.roomCode && seat?.reconnectToken) {
        onEnterAuctionSeat(seat);
      } else {
        setError('Auction room seat not ready yet. Try again in a moment.');
      }
    } catch (err) {
      setError(err?.message || 'Could not enter auction room.');
    } finally {
      setJoiningSeat(false);
    }
  }, [accessToken, tournamentId, onEnterAuctionSeat]);

  // Real-time Tournament Lobby Socket listeners
  useEffect(() => {
    if (!socket || !tournamentId) return undefined;

    const joinLobbyRoom = () => {
      if (socket.connected) socket.emit('tournament:join_lobby', { tournamentId });
    };
    joinLobbyRoom();
    socket.on('connect', joinLobbyRoom);

    const onLobbyUpdated = (payload) => {
      if (payload?.tournament?.id !== tournamentId) return;
      setData((prev) =>
        prev
          ? {
              ...prev,
              tournament: payload.tournament,
              franchises: payload.franchises || prev.franchises,
              seasons: payload.seasons || prev.seasons,
              currentSeason: payload.currentSeason || prev.currentSeason
            }
          : prev
      );
      if (payload.tournament?.settings_json) {
        setSettingsDraft(payload.tournament.settings_json);
      }
    };

    const onSeasonStarted = (payload) => {
      if (payload?.tournamentId !== tournamentId) return;
      claimAuctionSeat();
    };

    const onLobbyReaction = (ev) => {
      if (ev?.tournamentId !== tournamentId) return;
      setLobbyFeed((prev) => [...prev.slice(-24), ev]);
      if (ev.emoji) {
        const fid = `${ev.id}-${Math.random()}`;
        setFloatingReactions((prev) => [...prev.slice(-12), { ...ev, fid, left: 20 + Math.random() * 60 }]);
        setTimeout(() => {
          setFloatingReactions((prev) => prev.filter((x) => x.fid !== fid));
        }, 1800);
      }
    };

    const onMatchRecorded = (payload) => {
      if (payload?.tournamentId !== tournamentId) return;
      loadTournament();
    };

    const onSeasonCompleted = (payload) => {
      if (payload?.tournamentId !== tournamentId) return;
      if (payload.season) {
        setFinaleModal({ season: payload.season, awards: payload.awards || payload.season.awards_json });
      }
      loadTournament();
    };

    const onOffseasonOpened = (payload) => {
      if (payload?.tournamentId !== tournamentId) return;
      setFinaleModal(null);
      setActiveTab('hub');
      loadTournament();
    };

    const onSeasonLaunched = (payload) => {
      if (payload?.tournamentId !== tournamentId) return;
      if (payload.roomCode) {
        claimAuctionSeat();
      } else {
        loadTournament();
      }
    };

    socket.on('tournament:lobby_updated', onLobbyUpdated);
    socket.on('tournament:season_started', onSeasonStarted);
    socket.on('tournament:lobby_reaction', onLobbyReaction);
    socket.on('tournament:match_recorded', onMatchRecorded);
    socket.on('tournament:season_completed', onSeasonCompleted);
    socket.on('tournament:offseason_opened', onOffseasonOpened);
    socket.on('tournament:season_launched', onSeasonLaunched);

    return () => {
      socket.emit('tournament:leave_lobby', { tournamentId });
      socket.off('connect', joinLobbyRoom);
      socket.off('tournament:lobby_updated', onLobbyUpdated);
      socket.off('tournament:season_started', onSeasonStarted);
      socket.off('tournament:lobby_reaction', onLobbyReaction);
      socket.off('tournament:match_recorded', onMatchRecorded);
      socket.off('tournament:season_completed', onSeasonCompleted);
      socket.off('tournament:offseason_opened', onOffseasonOpened);
      socket.off('tournament:season_launched', onSeasonLaunched);
    };
  }, [socket, tournamentId, claimAuctionSeat, loadTournament]);

  // Fetch historical rosters whenever user switches the Season Selector dropdown
  useEffect(() => {
    if (activeTab !== 'squads' || !selectedSquadSeasonId || !accessToken) return;
    let active = true;
    apiFetch(`/api/seasons/${selectedSquadSeasonId}/rosters`, { method: 'GET' }, accessToken)
      .then((res) => {
        if (active && res?.ok) setSelectedSeasonRosters(res.rosters || []);
      })
      .catch(() => {
        if (active) setSelectedSeasonRosters([]);
      });
    return () => {
      active = false;
    };
  }, [activeTab, selectedSquadSeasonId, accessToken]);

  const handleCompleteSeason = async () => {
    const sid = data?.currentSeason?.id;
    if (!sid) return;
    setCompletingSeason(true);
    setError('');
    try {
      const res = await apiFetch(`/api/seasons/${sid}/complete`, { method: 'POST' }, accessToken);
      if (res?.season) {
        setFinaleModal({ season: res.season, awards: res.awards || res.season.awards_json });
      }
      await loadTournament();
    } catch (err) {
      setError(err?.message || 'Could not complete season.');
    } finally {
      setCompletingSeason(false);
    }
  };

  const handleStartNextSeason = async () => {
    setStartingNextSeason(true);
    setError('');
    try {
      await apiFetch(`/api/tournaments/${tournamentId}/next-season`, { method: 'POST' }, accessToken);
      setFinaleModal(null);
      setActiveTab('hub');
      await loadTournament();
    } catch (err) {
      setError(err?.message || 'Could not start next off-season.');
    } finally {
      setStartingNextSeason(false);
    }
  };

  const handleCopyInvite = async () => {
    const code = data?.tournament?.invite_code;
    if (!code) return;
    const url = `${window.location.origin}/join/${code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError(`Share this link: ${url}`);
    }
  };

  const handleToggleReady = async () => {
    setTogglingReady(true);
    setError('');
    try {
      await apiFetch(`/api/tournaments/${tournamentId}/ready`, { method: 'POST' }, accessToken);
    } catch (err) {
      setError(err?.message || 'Could not toggle ready status.');
    } finally {
      setTogglingReady(false);
    }
  };

  const handleStartSeason = async () => {
    setStartingSeason(true);
    setError('');
    try {
      await apiFetch(`/api/tournaments/${tournamentId}/start-season`, { method: 'POST' }, accessToken);
      await claimAuctionSeat();
    } catch (err) {
      setError(err?.message || 'Could not start season.');
    } finally {
      setStartingSeason(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSavingSettings(true);
    setError('');
    try {
      await apiFetch(
        `/api/tournaments/${tournamentId}/settings`,
        { method: 'PATCH', body: JSON.stringify({ settings_json: settingsDraft }) },
        accessToken
      );
      setShowSettings(false);
    } catch (err) {
      setError(err?.message || 'Could not update settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const sendReaction = (emoji, text = '') => {
    if (!socket?.connected) return;
    socket.emit('tournament:lobby_reaction', { tournamentId, emoji, text });
    if (text) setBanterText('');
  };

  if (loading && !data) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center p-4">
        <div className="text-slate-300 text-sm">Loading tournament lobby…</div>
      </div>
    );
  }

  if (!data?.tournament) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center p-4 gap-3">
        <p className="text-rose-300 text-sm">{error || 'Tournament not found.'}</p>
        <button onClick={onBack} className="px-4 py-2 rounded-xl bg-slate-800 text-white text-sm font-semibold">
          Back to Hub
        </button>
      </div>
    );
  }

  const { tournament, isHost, franchises = [], seasons = [], currentSeason, rosters = [], standings = [], fixtures = [], rivalryMatrix = {}, activeAuctionRoom } = data;
  const phase = currentSeason?.phase || tournament.status || 'LOBBY';
  const myMember = franchises.find((f) => f.id === franchise?.id || f.franchise_id === data.myFranchiseId);
  const readyCount = franchises.filter((f) => f.is_ready).length;
  const canStart = isHost && phase === 'LOBBY' && franchises.length >= 2 && readyCount === franchises.length;
  const settings = tournament.settings_json || {};
  const franchiseById = new Map(franchises.map((f) => [f.id || f.franchise_id, f]));

  return (
    <div className="min-h-[100dvh] px-4 py-6 relative overflow-x-hidden">
      {/* Floating Lobby Reactions */}
      <div className="fixed inset-x-0 bottom-10 pointer-events-none z-40 h-64 overflow-hidden">
        {floatingReactions.map((r) => (
          <div
            key={r.fid}
            className="absolute bottom-0 animate-bounce text-4xl drop-shadow-lg"
            style={{ left: `${r.left}%` }}
          >
            {r.emoji}
          </div>
        ))}
      </div>

      <div className="max-w-5xl mx-auto space-y-5">
        {/* Header */}
        <header className="bg-slate-900/80 backdrop-blur-xl border border-slate-700/70 rounded-3xl p-5 shadow-xl space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <button
                type="button"
                onClick={onBack}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 transition"
                title="Back to Tournament Hub"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-display text-2xl sm:text-3xl font-bold uppercase text-white tracking-tight">
                    {tournament.name}
                  </h1>
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-400/40">
                    Season {currentSeason?.season_number || tournament.current_season_number} • {phase}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  Purse: ₹{(Number(settings.purse) || 10000) / 100} Cr • Squad Max: {settings.maxSquadSize || 15} • RTM: {settings.rtmLimit ?? 2} • Retentions: {settings.retentionLimit ?? 4}
                </p>
              </div>
            </div>

            {/* Invite Code + Copy Link */}
            <div className="flex items-center gap-2 bg-slate-950/80 border border-slate-700 rounded-2xl px-3.5 py-2">
              <div className="text-left">
                <div className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Invite Code</div>
                <div className="font-mono text-lg font-bold tracking-[0.2em] text-amber-300 leading-tight">
                  {tournament.invite_code}
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyInvite}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs active:scale-95 transition"
              >
                <Copy className="w-3.5 h-3.5" />
                {copied ? 'Copied!' : 'Copy Invite Link'}
              </button>
            </div>
          </div>

          {/* Sub-Navigation Tabs */}
          <div className="flex flex-wrap gap-2 border-t border-slate-800 pt-3">
            {[
              { id: 'hub', label: 'Lobby / Season Hub', icon: Users },
              { id: 'squads', label: 'Squads', icon: Gavel },
              { id: 'rivalries', label: 'Rivalries & History', icon: Swords }
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider transition ${
                    active
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-400/50'
                      : 'bg-slate-950/60 text-slate-400 border border-slate-800 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </header>

        {error && (
          <div className="flex items-start gap-2 text-xs text-rose-200 bg-rose-950/60 border border-rose-500/40 rounded-2xl p-3.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {/* TAB 1: LOBBY / SEASON HUB */}
        {activeTab === 'hub' && (
          <div className="space-y-5">
            {phase === 'LOBBY' && (
              <>
                {/* Control Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/75 border border-slate-800 rounded-2xl p-4">
                  <div className="text-sm font-semibold text-slate-200">
                    Franchises Ready:{' '}
                    <span className="text-emerald-400 font-bold tabular-nums">
                      {readyCount} / {franchises.length}
                    </span>
                    <span className="text-xs text-slate-500 ml-2">
                      (max {tournament.max_franchises})
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {myMember && (
                      <button
                        type="button"
                        disabled={togglingReady}
                        onClick={handleToggleReady}
                        className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl font-bold text-xs uppercase tracking-wider active:scale-95 transition ${
                          myMember.is_ready
                            ? 'bg-emerald-500/20 border border-emerald-400 text-emerald-300'
                            : 'bg-slate-800 border border-slate-600 text-white hover:border-emerald-400'
                        }`}
                      >
                        {myMember.is_ready ? <CheckCircle2 className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                        {myMember.is_ready ? 'Ready!' : 'Ready Up'}
                      </button>
                    )}

                    {isHost && (
                      <button
                        type="button"
                        onClick={() => setShowSettings((s) => !s)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-slate-200 transition"
                      >
                        <Settings className="w-4 h-4" />
                        Settings
                      </button>
                    )}

                    {isHost && (
                      <button
                        type="button"
                        disabled={!canStart || startingSeason}
                        onClick={handleStartSeason}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-bold text-xs uppercase tracking-wider shadow-lg active:scale-95 transition disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Play className="w-4 h-4 fill-current" />
                        {startingSeason
                          ? 'Starting…'
                          : `Start Season ${currentSeason?.season_number || 1} Auction`}
                      </button>
                    )}
                  </div>
                </div>

                {/* Host Settings Drawer */}
                {isHost && showSettings && settingsDraft && (
                  <form
                    onSubmit={handleSaveSettings}
                    className="bg-slate-900/90 border border-amber-500/40 rounded-2xl p-5 grid grid-cols-2 sm:grid-cols-5 gap-3"
                  >
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Purse</label>
                      <select
                        value={settingsDraft.purse || 10000}
                        onChange={(e) => setSettingsDraft((d) => ({ ...d, purse: Number(e.target.value) }))}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"
                      >
                        <option value={10000}>₹100 Cr</option>
                        <option value={12000}>₹120 Cr</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Max Squad</label>
                      <select
                        value={settingsDraft.maxSquadSize || 15}
                        onChange={(e) => setSettingsDraft((d) => ({ ...d, maxSquadSize: Number(e.target.value) }))}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"
                      >
                        <option value={15}>15 (Quick)</option>
                        <option value={25}>25 (Full)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Overseas</label>
                      <input
                        type="number"
                        min={4}
                        max={8}
                        value={settingsDraft.maxOverseas ?? 8}
                        onChange={(e) => setSettingsDraft((d) => ({ ...d, maxOverseas: Number(e.target.value) }))}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">RTM / Ret.</label>
                      <div className="flex gap-1.5">
                        <input
                          type="number"
                          min={0}
                          max={5}
                          value={settingsDraft.rtmLimit ?? 2}
                          onChange={(e) => setSettingsDraft((d) => ({ ...d, rtmLimit: Number(e.target.value) }))}
                          className="w-1/2 bg-slate-950 border border-slate-700 rounded-lg px-2 py-2 text-xs text-white"
                          title="RTM Limit"
                        />
                        <input
                          type="number"
                          min={0}
                          max={6}
                          value={settingsDraft.retentionLimit ?? 4}
                          onChange={(e) => setSettingsDraft((d) => ({ ...d, retentionLimit: Number(e.target.value) }))}
                          className="w-1/2 bg-slate-950 border border-slate-700 rounded-lg px-2 py-2 text-xs text-white"
                          title="Retention Limit"
                        />
                      </div>
                    </div>
                    <div className="flex items-end">
                      <button
                        type="submit"
                        disabled={savingSettings}
                        className="w-full py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs"
                      >
                        {savingSettings ? 'Saving…' : 'Save'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Participating Franchises Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  {franchises.map((f) => {
                    const lastCompleted = (seasons || []).find((s) => s.phase === 'COMPLETED' && s.champion_franchise_id);
                    const isDefending = Boolean(
                      lastCompleted && lastCompleted.champion_franchise_id === (f.id || f.franchise_id)
                    );
                    return (
                    <div
                      key={f.id || f.franchise_id}
                      className={`bg-slate-900/80 border rounded-2xl p-4 space-y-3 shadow-lg ${
                        isDefending ? 'ring-1 ring-amber-400/60 shadow-[0_0_24px_rgba(251,191,36,0.2)]' : ''
                      }`}
                      style={{ borderColor: isDefending ? '#fbbf24' : `${f.primary_color || '#F59E0B'}66` }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <TeamLogo logo={franchiseToLogo(f)} color={f.primary_color || '#F59E0B'} size="md" />
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${
                            f.is_ready
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40'
                              : 'bg-amber-500/15 text-amber-300 border-amber-400/40'
                          }`}
                        >
                          {f.is_ready ? 'Ready' : 'Waiting'}
                        </span>
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <div className="font-display text-lg font-bold uppercase text-white truncate">
                            {f.name}
                          </div>
                          <ChampionBadge titlesWon={f.total_titles} isDefendingChamp={isDefending} compact />
                        </div>
                        <p className="text-[11px] text-slate-400 italic truncate">
                          “{f.motto || 'Ready for auction night'}”
                        </p>
                      </div>
                      <div className="flex items-center justify-between text-[11px] pt-2 border-t border-slate-800">
                        <span className="font-mono font-bold text-slate-300">{f.short_code}</span>
                        <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                          <Trophy className="w-3 h-3" /> {f.total_titles ?? 0}
                        </span>
                      </div>
                    </div>
                    );
                  })}
                </div>

                {/* Friendly Lobby Reaction + Banter Bar */}
                <div className="bg-slate-900/75 border border-slate-800 rounded-2xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
                      Lobby Vibes &amp; Reactions
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {REACTION_EMOJIS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => sendReaction(em)}
                          className="w-9 h-9 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-700 text-lg active:scale-90 transition"
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  </div>

                  {lobbyFeed.length > 0 && (
                    <div className="max-h-32 overflow-y-auto space-y-1.5 pr-1">
                      {lobbyFeed.map((m) => (
                        <div key={m.id} className="text-xs flex items-center gap-2">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: m.primaryColor || '#F59E0B' }}
                          />
                          <span className="font-bold text-slate-200">{m.shortCode || m.franchiseName}:</span>
                          <span className="text-slate-300">
                            {m.emoji && <span className="mr-1">{m.emoji}</span>}
                            {m.text}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (banterText.trim()) sendReaction('', banterText.trim());
                    }}
                    className="flex gap-2"
                  >
                    <input
                      type="text"
                      maxLength={100}
                      value={banterText}
                      onChange={(e) => setBanterText(e.target.value)}
                      placeholder="Drop a friendly line while waiting…"
                      className="flex-1 bg-slate-950 border border-slate-700 focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-white outline-none"
                    />
                    <button
                      type="submit"
                      className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-amber-500 hover:text-slate-950 text-white transition"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </div>
              </>
            )}

            {phase === 'AUCTION' && (
              <div className="bg-gradient-to-br from-amber-950/50 via-slate-900 to-slate-900 border border-amber-500/40 rounded-3xl p-8 text-center space-y-4 shadow-xl">
                <Gavel className="w-10 h-10 text-amber-400 mx-auto" />
                <h2 className="font-display text-3xl font-bold uppercase text-white">
                  Season {currentSeason?.season_number || 1} Auction is Live!
                </h2>
                <p className="text-sm text-slate-300 max-w-md mx-auto">
                  Jump straight into the live bidding room with your real franchise badge, colors, and purse.
                </p>
                <button
                  type="button"
                  disabled={joiningSeat}
                  onClick={claimAuctionSeat}
                  className="px-7 py-3.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-display text-lg font-bold uppercase tracking-wider shadow-lg active:scale-95 transition disabled:opacity-50"
                >
                  {joiningSeat ? 'Entering Room…' : 'Enter Live Auction Room'}
                </button>
              </div>
            )}

            {phase === 'OFFSEASON' && currentSeason && (
              <OffSeasonWarRoom
                tournament={tournament}
                season={currentSeason}
                socket={socket}
                onSeasonLaunched={(res) => {
                  if (res?.roomCode) {
                    claimAuctionSeat();
                  } else {
                    loadTournament();
                  }
                }}
              />
            )}

            {(phase === 'LEAGUE' || phase === 'COMPLETED') && (
              <div className="space-y-5">
                {isHost && phase === 'LEAGUE' && (data?.matches?.length || 0) > 0 && (
                  <div className="bg-amber-950/35 border border-amber-500/40 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-amber-200">Ready to Crown Season {currentSeason?.season_number} Champion?</p>
                      <p className="text-xs text-slate-400">Saves trophy permanently, computes season awards, and unlocks Off-Season.</p>
                    </div>
                    <button
                      type="button"
                      disabled={completingSeason}
                      onClick={handleCompleteSeason}
                      className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs uppercase tracking-wider active:scale-95 transition disabled:opacity-50"
                    >
                      {completingSeason ? 'Crowning…' : 'Complete Season & Crown'}
                    </button>
                  </div>
                )}

                {phase === 'COMPLETED' && (
                  <div className="bg-gradient-to-r from-amber-950/50 via-slate-900 to-purple-950/40 border border-amber-400/50 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <Trophy className="w-6 h-6 text-amber-400" />
                      <div>
                        <p className="text-sm font-bold text-white">Season {currentSeason?.season_number} Completed!</p>
                        <p className="text-xs text-amber-200">
                          Champion:{' '}
                          {franchiseById.get(currentSeason?.champion_franchise_id)?.name || 'Crowned'}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setFinaleModal({
                            season: currentSeason,
                            awards: currentSeason?.awards_json || {}
                          })
                        }
                        className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-amber-300 font-bold text-xs uppercase"
                      >
                        View Awards
                      </button>
                      {isHost && (
                        <button
                          type="button"
                          disabled={startingNextSeason}
                          onClick={handleStartNextSeason}
                          className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-bold text-xs uppercase active:scale-95 transition disabled:opacity-50"
                        >
                          {startingNextSeason
                            ? 'Opening…'
                            : `Start Season ${(currentSeason?.season_number || 1) + 1} Off-Season`}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {activeAuctionRoom && (
                  <div className="bg-emerald-950/40 border border-emerald-500/40 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-white">Live Match Arena Active</p>
                      <p className="text-xs text-slate-300">Return to your active room to set tactics or watch matches live.</p>
                    </div>
                    <button
                      type="button"
                      disabled={joiningSeat}
                      onClick={claimAuctionSeat}
                      className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs uppercase"
                    >
                      {joiningSeat ? 'Entering…' : 'Open Match Arena'}
                    </button>
                  </div>
                )}

                {/* Points Table */}
                <div className="bg-slate-900/80 border border-slate-700/70 rounded-3xl overflow-hidden shadow-xl">
                  <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-widest text-amber-300">
                      Season {currentSeason?.season_number || 1} Points Table
                    </h3>
                    <span className="text-[11px] text-slate-400">Live NRR</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-950/70 text-slate-400 uppercase text-[10px] tracking-wider">
                        <tr>
                          <th className="py-2.5 px-4">Team</th>
                          <th className="py-2.5 px-2 text-center">P</th>
                          <th className="py-2.5 px-2 text-center">W</th>
                          <th className="py-2.5 px-2 text-center">L</th>
                          <th className="py-2.5 px-2 text-center">Pts</th>
                          <th className="py-2.5 px-4 text-right">NRR</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/80">
                        {standings.map((r, idx) => (
                          <tr key={r.franchise_id} className={idx < 2 ? 'bg-emerald-950/15' : ''}>
                            <td className="py-2.5 px-4 flex items-center gap-2.5 font-semibold text-white">
                              <span className="text-slate-500 w-4 tabular-nums">{idx + 1}</span>
                              <TeamLogo logo={franchiseToLogo(r)} color={r.primary_color} size="xs" />
                              <span>{r.name}</span>
                            </td>
                            <td className="py-2.5 px-2 text-center tabular-nums text-slate-300">{r.played}</td>
                            <td className="py-2.5 px-2 text-center tabular-nums text-emerald-400 font-semibold">{r.won}</td>
                            <td className="py-2.5 px-2 text-center tabular-nums text-rose-400">{r.lost}</td>
                            <td className="py-2.5 px-2 text-center tabular-nums font-bold text-amber-300">{r.points}</td>
                            <td className="py-2.5 px-4 text-right tabular-nums font-mono text-slate-300">
                              {r.nrr >= 0 ? `+${r.nrr.toFixed(3)}` : r.nrr.toFixed(3)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Fixtures */}
                <div className="bg-slate-900/75 border border-slate-800 rounded-3xl p-5 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-widest text-slate-300">
                    League Fixtures
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {fixtures.map((fx, i) => {
                      const h = franchiseById.get(fx.home_franchise_id);
                      const a = franchiseById.get(fx.away_franchise_id);
                      return (
                        <div
                          key={`${fx.home_franchise_id}-${fx.away_franchise_id}-${i}`}
                          className="flex items-center justify-between bg-slate-950/60 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs"
                        >
                          <span className="font-semibold text-white truncate">{h?.short_code || h?.name}</span>
                          <span className="text-[10px] font-bold text-slate-500 px-2">R{fx.round} • VS</span>
                          <span className="font-semibold text-white truncate">{a?.short_code || a?.name}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: SQUADS (with Historical Season Selector) */}
        {activeTab === 'squads' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900/70 border border-slate-800 rounded-2xl px-4 py-3">
              <span className="text-xs font-bold uppercase tracking-widest text-slate-300">
                Historical Squad Viewer
              </span>
              <select
                value={selectedSquadSeasonId || currentSeason?.id || ''}
                onChange={(e) => setSelectedSquadSeasonId(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs font-semibold text-amber-300 outline-none"
              >
                {seasons.map((s) => (
                  <option key={s.id} value={s.id}>
                    Season {s.season_number} ({s.phase})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {franchises.map((f) => {
                const fid = f.id || f.franchise_id;
                const activeRosters =
                  selectedSquadSeasonId && selectedSquadSeasonId !== currentSeason?.id
                    ? selectedSeasonRosters || []
                    : selectedSeasonRosters ?? rosters;
                const squad = activeRosters.filter((r) => r.franchise_id === fid);
                return (
                  <div key={fid} className="bg-slate-900/80 border border-slate-700/70 rounded-3xl overflow-hidden">
                    <div
                      className="px-4 py-3 border-b border-slate-800 flex items-center justify-between"
                      style={{ background: `linear-gradient(90deg, ${f.primary_color}22, transparent)` }}
                    >
                      <div className="flex items-center gap-2.5">
                        <TeamLogo logo={franchiseToLogo(f)} color={f.primary_color} size="sm" />
                        <div>
                          <div className="font-display text-lg font-bold uppercase text-white">{f.name}</div>
                          <div className="text-[11px] text-slate-400">{squad.length} Players</div>
                        </div>
                      </div>
                    </div>
                    <div className="p-3 max-h-72 overflow-y-auto space-y-1.5">
                      {squad.length === 0 ? (
                        <p className="text-xs text-slate-500 text-center py-6">
                          No persisted players for this season yet.
                        </p>
                      ) : (
                        squad.map((p) => (
                          <div
                            key={p.id || `${fid}-${p.player_id}`}
                            className="flex items-center justify-between gap-2 text-xs bg-slate-950/60 border border-slate-800/80 rounded-xl px-3 py-2"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-semibold text-white truncate">{p.player_name}</span>
                              {p.acquired_via === 'RTM' && (
                                <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-200 border border-purple-400/40 shrink-0">
                                  RTM
                                </span>
                              )}
                              {p.acquired_via === 'RETAINED' && (
                                <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-400/40 shrink-0">
                                  RET
                                </span>
                              )}
                              {p.acquired_via === 'TRADE' && (
                                <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-200 border border-sky-400/40 shrink-0">
                                  TRADE
                                </span>
                              )}
                            </div>
                            <span className="font-mono text-amber-300 font-bold shrink-0">
                              {formatLakhs(p.price)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: RIVALRIES & HISTORY */}
        {activeTab === 'rivalries' && (
          <div className="space-y-5">
            <div className="bg-slate-900/80 border border-slate-700/70 rounded-3xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-800">
                <h3 className="text-xs font-bold uppercase tracking-widest text-amber-300 flex items-center gap-2">
                  <Swords className="w-4 h-4" />
                  Head-to-Head Rivalry Matrix (W–L)
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-center">
                  <thead className="bg-slate-950/70 text-slate-400 text-[10px] uppercase">
                    <tr>
                      <th className="py-2.5 px-3 text-left">Franchise</th>
                      {franchises.map((f) => (
                        <th key={f.id} className="py-2.5 px-2 font-mono">{f.short_code}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {franchises.map((rowF) => (
                      <tr key={rowF.id}>
                        <td className="py-2.5 px-3 text-left font-bold text-white whitespace-nowrap">
                          {rowF.short_code}
                        </td>
                        {franchises.map((colF) => {
                          if (rowF.id === colF.id) {
                            return <td key={colF.id} className="py-2.5 px-2 text-slate-600">—</td>;
                          }
                          const rec = rivalryMatrix?.[rowF.id]?.[colF.id] || { wins: 0, losses: 0 };
                          return (
                            <td
                              key={colF.id}
                              className={`py-2.5 px-2 font-mono tabular-nums ${
                                rec.wins > rec.losses
                                  ? 'text-emerald-400 font-bold'
                                  : rec.losses > rec.wins
                                  ? 'text-rose-400'
                                  : 'text-slate-400'
                              }`}
                            >
                              {rec.wins}–{rec.losses}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-slate-900/75 border border-slate-800 rounded-3xl p-5 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-widest text-slate-300 flex items-center gap-2">
                <Trophy className="w-4 h-4 text-amber-400" />
                Seasons History
              </h3>
              <div className="space-y-2">
                {seasons.map((s) => {
                  const champ = s.champion_franchise_id ? franchiseById.get(s.champion_franchise_id) : null;
                  return (
                    <div
                      key={s.id}
                      className="flex flex-wrap items-center justify-between gap-2 bg-slate-950/60 border border-slate-800 rounded-xl px-4 py-3 text-xs"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono font-bold text-amber-300">S{s.season_number}</span>
                        <span className="text-slate-300 font-semibold">{s.mode}</span>
                        <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-slate-800 text-slate-400">
                          {s.phase}
                        </span>
                      </div>
                      <span className="text-slate-300 font-semibold">
                        {champ ? `👑 Champion: ${champ.name}` : 'In Progress'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Season Finale & Trophy Celebration Modal */}
      <SeasonFinaleModal
        isOpen={Boolean(finaleModal)}
        onClose={() => setFinaleModal(null)}
        season={finaleModal?.season}
        awards={finaleModal?.awards}
        isHost={isHost}
        onStartNextSeason={handleStartNextSeason}
        startingNext={startingNextSeason}
      />
    </div>
  );
}
