import React, { useCallback, useEffect, useState } from 'react';
import {
  Trophy,
  Plus,
  LogIn,
  Users,
  Palette,
  LogOut,
  ChevronRight,
  X,
  Gavel,
  Sparkles,
  AlertCircle,
  Zap
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';
import { TeamLogo } from './TeamCrests';

function franchiseToLogo(f) {
  if (f?.logo_url) return { type: 'upload', value: f.logo_url };
  if (f?.preset_badge) return { type: 'emoji', value: f.preset_badge };
  return { type: 'svg', value: 'crest-1' };
}

function PhaseBadge({ phase }) {
  const p = String(phase || 'LOBBY').toUpperCase();
  const styles = {
    LOBBY: 'bg-sky-500/15 text-sky-300 border-sky-400/40',
    AUCTION: 'bg-amber-500/15 text-amber-300 border-amber-400/40',
    LEAGUE: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40',
    COMPLETED: 'bg-purple-500/15 text-purple-300 border-purple-400/40'
  };
  return (
    <span className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${styles[p] || styles.LOBBY}`}>
      {p}
    </span>
  );
}

export function TournamentHub({
  onOpenTournament,
  onOpenStudio,
  onOpenQuickPlay,
  pendingJoinCode,
  onClearPendingJoin
}) {
  const { accessToken, franchise, user, signOut, trophiesCount } = useAuth();
  const [tournaments, setTournaments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [joinCode, setJoinCode] = useState(pendingJoinCode || '');
  const [joining, setJoining] = useState(false);

  // Create modal state
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [maxFranchises, setMaxFranchises] = useState(8);
  const [purse, setPurse] = useState(10000);
  const [maxSquadSize, setMaxSquadSize] = useState(15);
  const [rtmLimit, setRtmLimit] = useState(2);
  const [retentionLimit, setRetentionLimit] = useState(4);
  const [creating, setCreating] = useState(false);

  const loadTournaments = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/api/tournaments', { method: 'GET' }, accessToken);
      setTournaments(Array.isArray(data?.tournaments) ? data.tournaments : []);
    } catch (err) {
      setError(err?.message || 'Could not load tournaments.');
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    loadTournaments();
  }, [loadTournaments]);

  const handleJoinByCode = useCallback(
    async (rawCode) => {
      const code = String(rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (code.length < 4) {
        setError('Enter a valid 6-character invite code.');
        return;
      }
      setJoining(true);
      setError('');
      try {
        const res = await apiFetch(
          '/api/tournaments/join',
          { method: 'POST', body: JSON.stringify({ invite_code: code }) },
          accessToken
        );
        if (onClearPendingJoin) onClearPendingJoin();
        if (res?.tournament?.id) {
          onOpenTournament(res.tournament.id);
        }
      } catch (err) {
        setError(err?.message || 'Could not join tournament.');
      } finally {
        setJoining(false);
      }
    },
    [accessToken, onOpenTournament, onClearPendingJoin]
  );

  // Auto-join when redirected from /join/:inviteCode
  useEffect(() => {
    if (pendingJoinCode && accessToken && franchise?.id) {
      setJoinCode(pendingJoinCode);
      handleJoinByCode(pendingJoinCode);
    }
  }, [pendingJoinCode, accessToken, franchise?.id, handleJoinByCode]);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError('Tournament name must be at least 2 characters.');
      return;
    }
    setCreating(true);
    setError('');
    try {
      const res = await apiFetch(
        '/api/tournaments',
        {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim(),
            max_franchises: Number(maxFranchises),
            settings_json: {
              purse: Number(purse),
              maxSquadSize: Number(maxSquadSize),
              maxOverseas: 8,
              rtmLimit: Number(rtmLimit),
              retentionLimit: Number(retentionLimit),
              squadMode: Number(maxSquadSize) >= 20 ? 'full' : 'quick',
              playerOrder: Number(maxSquadSize) >= 20 ? 'classic' : 'random',
              enableTrading: false,
              pitchType: 'RANDOM'
            }
          })
        },
        accessToken
      );
      setShowCreate(false);
      setName('');
      if (res?.tournament?.id) {
        onOpenTournament(res.tournament.id);
      } else {
        await loadTournaments();
      }
    } catch (err) {
      setError(err?.message || 'Could not create tournament.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="min-h-[100dvh] px-4 py-6 sm:py-8">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Top Profile Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/80 backdrop-blur-xl border border-slate-700/70 rounded-2xl px-4 py-3 shadow-xl">
          <button
            type="button"
            onClick={onOpenStudio}
            className="flex items-center gap-3 min-w-0 text-left hover:opacity-90 transition"
            title="Open Franchise Studio"
          >
            <TeamLogo logo={franchiseToLogo(franchise)} color={franchise?.primary_color || '#F59E0B'} size="md" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-display text-lg font-bold uppercase text-white truncate">
                  {franchise?.name || user?.display_name || 'Your Franchise'}
                </span>
                {franchise?.short_code && (
                  <span
                    className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded"
                    style={{
                      backgroundColor: `${franchise.primary_color || '#F59E0B'}28`,
                      color: franchise.primary_color || '#F59E0B'
                    }}
                  >
                    {franchise.short_code}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 flex items-center gap-2">
                <span className="truncate">{franchise?.motto || 'Edit your badge, motto & colors'}</span>
                <span className="inline-flex items-center gap-1 text-amber-300 font-semibold shrink-0">
                  <Trophy className="w-3 h-3" /> {franchise?.total_titles ?? trophiesCount ?? 0}
                </span>
              </p>
            </div>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenStudio}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-semibold text-amber-300 transition"
            >
              <Palette className="w-3.5 h-3.5" />
              Studio
            </button>
            {onOpenQuickPlay && (
              <button
                type="button"
                onClick={onOpenQuickPlay}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-semibold text-sky-300 transition"
                title="Classic standalone room without tournament history"
              >
                <Zap className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Quick Room</span>
              </button>
            )}
            <button
              type="button"
              onClick={signOut}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-300 hover:text-rose-300 transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </header>

        {/* Hero Action Bar */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 bg-gradient-to-br from-slate-900/90 via-slate-900/80 to-amber-950/30 border border-amber-500/30 rounded-3xl p-6 flex flex-col justify-between gap-4 shadow-xl">
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-amber-300 mb-2">
                <Sparkles className="w-3.5 h-3.5" />
                Friendly Multi-Season Leagues
              </div>
              <h1 className="font-display text-3xl sm:text-4xl font-bold uppercase text-white tracking-tight">
                Tournament Hub
              </h1>
              <p className="text-xs sm:text-sm text-slate-400 mt-1.5">
                Host up to 8 friends across seasons. Share a link, ready up with your real franchise badges, auction live, and track rivalries forever.
              </p>
            </div>
            <div>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setShowCreate(true);
                }}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-display text-base font-bold uppercase tracking-wider shadow-lg shadow-amber-500/20 active:scale-95 transition"
              >
                <Plus className="w-5 h-5 stroke-[2.5]" />
                Create Tournament
              </button>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleJoinByCode(joinCode);
            }}
            className="lg:col-span-5 bg-slate-900/80 border border-slate-700/70 rounded-3xl p-6 flex flex-col justify-between gap-4 shadow-xl"
          >
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-sky-300 mb-2">
                <LogIn className="w-3.5 h-3.5" />
                Join Friends
              </div>
              <h2 className="font-display text-2xl font-bold uppercase text-white">
                Invite Code
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Paste the 6-character code from WhatsApp or Discord.
              </p>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={6}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                placeholder="ABC234"
                className="flex-1 min-w-0 font-mono text-lg tracking-[0.25em] font-bold uppercase bg-slate-950 border border-slate-700 focus:border-sky-400 rounded-xl px-3.5 py-2.5 text-white outline-none transition"
              />
              <button
                type="submit"
                disabled={joining || joinCode.trim().length < 4}
                className="px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm active:scale-95 transition disabled:opacity-50"
              >
                {joining ? 'Joining…' : 'Join'}
              </button>
            </div>
          </form>
        </div>

        {error && (
          <div className="flex items-start gap-2.5 text-xs text-rose-200 bg-rose-950/60 border border-rose-500/40 rounded-2xl p-3.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {/* My Tournaments Grid */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-widest text-slate-300 flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-400" />
              My Tournaments
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {tournaments.length} total
            </span>
          </div>

          {loading ? (
            <div className="bg-slate-900/60 border border-slate-800 rounded-3xl p-10 text-center text-sm text-slate-400">
              Loading your tournaments…
            </div>
          ) : tournaments.length === 0 ? (
            <div className="bg-slate-900/60 border border-dashed border-slate-700 rounded-3xl p-10 text-center space-y-2">
              <Gavel className="w-8 h-8 text-slate-600 mx-auto" />
              <p className="text-sm font-semibold text-slate-300">No tournaments yet</p>
              <p className="text-xs text-slate-500">
                Create a tournament above or enter a friend&apos;s invite code to get started!
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {tournaments.map((t) => (
                <div
                  key={t.id}
                  className="bg-slate-900/80 hover:bg-slate-900 border border-slate-700/70 hover:border-amber-400/50 rounded-3xl p-5 flex flex-col justify-between gap-4 transition shadow-lg"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display text-xl font-bold uppercase text-white tracking-tight">
                          {t.name}
                        </h3>
                        <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                          CODE: <span className="text-amber-300 font-bold">{t.invite_code}</span>
                          {t.isHost && (
                            <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-sans font-bold text-[10px] uppercase">
                              Host
                            </span>
                          )}
                        </p>
                      </div>
                      <PhaseBadge phase={t.currentSeason?.phase || t.status} />
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300 pt-1">
                      <span className="inline-flex items-center gap-1.5 bg-slate-950/70 border border-slate-800 px-2.5 py-1 rounded-lg">
                        <Trophy className="w-3.5 h-3.5 text-amber-400" />
                        Season {t.current_season_number || 1}
                      </span>
                      <span className="inline-flex items-center gap-1.5 bg-slate-950/70 border border-slate-800 px-2.5 py-1 rounded-lg tabular-nums">
                        <Users className="w-3.5 h-3.5 text-sky-400" />
                        {t.memberCount} / {t.max_franchises}
                      </span>
                      {t.lastChampion && (
                        <span className="inline-flex items-center gap-1.5 bg-amber-950/40 border border-amber-500/30 px-2.5 py-1 rounded-lg text-amber-200">
                          👑 {t.lastChampion.short_code || t.lastChampion.name} (S{t.lastChampion.season_number})
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenTournament(t.id)}
                    className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-amber-500 hover:text-slate-950 text-white font-bold text-sm inline-flex items-center justify-center gap-1.5 transition"
                  >
                    Open Tournament
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Create Tournament Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-3xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-bold uppercase text-white">
                Create Tournament
              </h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                Tournament Name *
              </label>
              <input
                type="text"
                maxLength={48}
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Weekend Champions Cup"
                className="w-full bg-slate-950 border border-slate-700 focus:border-amber-400 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-white outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Max Franchises
                </label>
                <select
                  value={maxFranchises}
                  onChange={(e) => setMaxFranchises(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-sm font-semibold text-white outline-none"
                >
                  {[2, 3, 4, 5, 6, 7, 8].map((n) => (
                    <option key={n} value={n}>{n} Teams</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Starting Purse
                </label>
                <select
                  value={purse}
                  onChange={(e) => setPurse(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-sm font-semibold text-white outline-none"
                >
                  <option value={10000}>₹100 Cr</option>
                  <option value={12000}>₹120 Cr</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Squad Size
                </label>
                <select
                  value={maxSquadSize}
                  onChange={(e) => setMaxSquadSize(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-white outline-none"
                >
                  <option value={15}>Quick (11–15)</option>
                  <option value={25}>Full (18–25)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  RTM Limit
                </label>
                <input
                  type="number"
                  min={0}
                  max={5}
                  value={rtmLimit}
                  onChange={(e) => setRtmLimit(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Retentions
                </label>
                <input
                  type="number"
                  min={0}
                  max={6}
                  value={retentionLimit}
                  onChange={(e) => setRetentionLimit(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-white outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-bold text-sm active:scale-95 transition disabled:opacity-50"
              >
                {creating ? 'Creating…' : 'Create & Open Lobby'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
