import React, { useState, useEffect, useRef } from 'react';
import { Gavel, Users, PlusCircle, LogIn, RotateCcw, Trophy, ShieldCheck, Upload, Palette, LogOut } from 'lucide-react';
import { TeamCustomizer } from './TeamCustomizer';
import { TeamLogo } from './TeamCrests';
import { TEAM_COLORS, VENUE_OPTIONS } from '../utils/formatters';
import { API_BASE_URL } from '../lib/api';

function franchiseToLogo(franchise) {
  if (franchise?.logo_url) return { type: 'upload', value: franchise.logo_url };
  if (franchise?.preset_badge) return { type: 'emoji', value: franchise.preset_badge };
  return { type: 'svg', value: 'crest-1' };
}

export function HomeScreen({
  initialRoomCode = '',
  savedSession,
  franchise,
  profile,
  onOpenStudio,
  onBackToHub,
  onSignOut,
  onCreateRoom,
  onJoinRoom,
  onRejoinSaved,
  onClearSaved,
  onImportSnapshot,
  loading,
  error,
  connected
}) {
  const fileInputRef = useRef(null);
  const [healthState, setHealthState] = useState('checking'); // 'checking' | 'warming' | 'ready'

  useEffect(() => {
    let active = true;
    const warmTimer = setTimeout(() => {
      if (active) setHealthState((cur) => (cur === 'ready' ? 'ready' : 'warming'));
    }, 1500);
    if (!API_BASE_URL) {
      return () => {
        active = false;
        clearTimeout(warmTimer);
      };
    }
    fetch(`${API_BASE_URL}/health`)
      .then((res) => {
        if (active && res.ok) setHealthState('ready');
      })
      .catch(() => {
        // Keep checking silently; socket connection status still shown
      })
      .finally(() => {
        clearTimeout(warmTimer);
      });
    return () => {
      active = false;
      clearTimeout(warmTimer);
    };
  }, []);

  const handleSnapshotFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        onImportSnapshot?.(parsed);
      } catch {
        // invalid json
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };
  const [mode, setMode] = useState(initialRoomCode ? 'join' : 'create');
  const [roomCode, setRoomCode] = useState(initialRoomCode.toUpperCase());
  const [teamName, setTeamName] = useState(franchise?.name || 'Mumbai Mavericks');
  const [color, setColor] = useState(franchise?.primary_color || TEAM_COLORS[0]);
  const [logo, setLogo] = useState(() => franchiseToLogo(franchise));
  const [purseLimit, setPurseLimit] = useState(10000);
  const [squadMode, setSquadMode] = useState('quick');
  const [playerOrder, setPlayerOrder] = useState('random');
  const [enableTrading, setEnableTrading] = useState(true);
  const [pitchType, setPitchType] = useState('RANDOM');

  useEffect(() => {
    if (!franchise) return;
    if (franchise.name) setTeamName(franchise.name);
    if (franchise.primary_color) setColor(franchise.primary_color);
    setLogo(franchiseToLogo(franchise));
  }, [franchise?.id, franchise?.name, franchise?.primary_color, franchise?.logo_url, franchise?.preset_badge]);

  const handleSquadModeChange = (nextMode) => {
    setSquadMode(nextMode);
    setPlayerOrder(nextMode === 'quick' ? 'random' : 'classic');
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (mode === 'create') {
      onCreateRoom({ teamName, color, logo, purseLimit, squadMode, playerOrder, enableTrading, pitchType });
    } else {
      onJoinRoom({ roomCode: roomCode.trim().toUpperCase(), teamName, color, logo });
    }
  };

  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-4xl">
        {/* Profile / Franchise Studio Bar */}
        {(franchise || profile) && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 bg-slate-900/75 backdrop-blur-xl border border-slate-700/70 rounded-2xl px-4 py-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <TeamLogo logo={franchiseToLogo(franchise)} color={franchise?.primary_color || color} size="sm" />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-white truncate">
                    {franchise?.name || profile?.display_name || 'Franchise Owner'}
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
                <p className="text-[11px] text-slate-400 truncate">
                  {profile?.display_name || profile?.email || 'Signed in'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {onBackToHub && (
                <button
                  type="button"
                  onClick={onBackToHub}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-semibold text-sky-300 transition"
                >
                  ← Tournaments
                </button>
              )}
              {onOpenStudio && (
                <button
                  type="button"
                  onClick={onOpenStudio}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-semibold text-amber-300 transition"
                >
                  <Palette className="w-3.5 h-3.5" />
                  Franchise Studio
                </button>
              )}
              {onSignOut && (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-300 hover:text-rose-300 transition"
                  title="Sign out"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Sign Out</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Broadcast Hero Header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-300 text-xs font-bold tracking-widest uppercase mb-3">
            <Gavel className="w-3.5 h-3.5" />
            Live Multiplayer Fantasy Cricket
          </div>
          <h1 className="font-display text-4xl sm:text-6xl font-bold tracking-tight text-white uppercase">
            IPL <span className="text-transparent bg-clip-text bg-gradient-to-r from-amber-400 via-orange-400 to-yellow-300">Mega Auction</span>
          </h1>
          <p className="text-slate-400 text-sm sm:text-base mt-2 max-w-xl mx-auto">
            Draft 150+ real IPL &amp; international stars with 4–8 friends, manage your purse &amp; overseas cap, pick your Playing XI, and simulate the title league.
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-900/80 border border-slate-700/70">
              <span className={`w-2 h-2 rounded-full ${connected ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'}`} />
              <span className="text-slate-300">
                {connected ? 'Connected to Auction Server' : 'Connecting to server…'}
              </span>
            </span>
            {healthState === 'warming' && (
              <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-400/50 text-amber-200 animate-pulse">
                <span className="w-2 h-2 rounded-full bg-amber-400" />
                Warming up auction arena… (~15–30s on free server)
              </span>
            )}
            {healthState === 'ready' && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 font-semibold">
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                Server Ready
              </span>
            )}
          </div>
        </div>

        {/* Resume Saved Session Banner */}
        {savedSession && (
          <div className="mb-6 bg-emerald-950/50 border border-emerald-500/40 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-300">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-bold text-white">
                  Previous Room Found: <span className="font-mono text-emerald-300">{savedSession.roomCode}</span>
                </p>
                <p className="text-xs text-slate-300">
                  Rejoin your exact franchise, squad, and purse instantly.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={onRejoinSaved}
                disabled={loading || !connected}
                className="flex-1 sm:flex-initial px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm transition disabled:opacity-50"
              >
                Rejoin Room
              </button>
              <button
                type="button"
                onClick={onClearSaved}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Main Card */}
        <form
          onSubmit={handleSubmit}
          className="bg-slate-900/75 backdrop-blur-xl border border-slate-700/70 rounded-3xl shadow-2xl overflow-hidden"
        >
          {/* Mode Tabs */}
          <div className="grid grid-cols-2 border-b border-slate-800">
            <button
              type="button"
              onClick={() => setMode('create')}
              className={`py-4 px-4 flex items-center justify-center gap-2 text-sm font-bold uppercase tracking-wider transition ${
                mode === 'create'
                  ? 'bg-amber-500/15 text-amber-300 border-b-2 border-amber-400'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
              }`}
            >
              <PlusCircle className="w-4 h-4" />
              Create Auction Room
            </button>
            <button
              type="button"
              onClick={() => setMode('join')}
              className={`py-4 px-4 flex items-center justify-center gap-2 text-sm font-bold uppercase tracking-wider transition ${
                mode === 'join'
                  ? 'bg-sky-500/15 text-sky-300 border-b-2 border-sky-400'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
              }`}
            >
              <LogIn className="w-4 h-4" />
              Join via Room Code
            </button>
          </div>

          <div className="p-5 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Column: Team Customization */}
            <div className="lg:col-span-7">
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-300 mb-3 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-amber-400" />
                Customize Your Franchise
              </h2>
              <TeamCustomizer
                teamName={teamName}
                setTeamName={setTeamName}
                color={color}
                setColor={setColor}
                logo={logo}
                setLogo={setLogo}
              />
            </div>

            {/* Right Column: Room Action / Rules */}
            <div className="lg:col-span-5 flex flex-col justify-between bg-slate-950/60 border border-slate-800 rounded-2xl p-5 space-y-5">
              {mode === 'create' ? (
                <div className="space-y-4">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-amber-300 flex items-center gap-2">
                    <Trophy className="w-4 h-4" />
                    Room Settings
                  </h3>

                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                      Starting Purse Limit
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { value: 10000, label: '₹100 Cr', sub: 'Classic Cap' },
                        { value: 12000, label: '₹120 Cr', sub: 'Mega Purse' }
                      ].map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setPurseLimit(opt.value)}
                          className={`p-2.5 rounded-xl border text-left transition ${
                            purseLimit === opt.value
                              ? 'bg-amber-500/15 border-amber-400 text-white'
                              : 'bg-slate-900/80 border-slate-800 text-slate-400 hover:border-slate-600'
                          }`}
                        >
                          <div className="font-bold text-sm">{opt.label}</div>
                          <div className="text-[11px] opacity-75">{opt.sub}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                      Squad Size Mode
                    </label>
                    <div className="grid grid-cols-1 gap-2">
                      {[
                        { id: 'quick', label: 'Quick Party Mode', sub: 'Min 11 / Max 15 players (~20 min)' },
                        { id: 'full', label: 'Full IPL Mode', sub: 'Min 18 / Max 25 players (Deep draft)' }
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSquadModeChange(opt.id)}
                          className={`p-2.5 rounded-xl border text-left transition ${
                            squadMode === opt.id
                              ? 'bg-amber-500/15 border-amber-400 text-white'
                              : 'bg-slate-900/80 border-slate-800 text-slate-400 hover:border-slate-600'
                          }`}
                        >
                          <div className="font-bold text-sm">{opt.label}</div>
                          <div className="text-[11px] opacity-75">{opt.sub}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                      Player Order
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { id: 'random', label: 'Random Mix', sub: 'Fresh shuffled stars' },
                        { id: 'classic', label: 'Classic IPL Sets', sub: 'Marquee → Uncapped' }
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setPlayerOrder(opt.id)}
                          className={`p-2.5 rounded-xl border text-left transition ${
                            playerOrder === opt.id
                              ? 'bg-amber-500/15 border-amber-400 text-white'
                              : 'bg-slate-900/80 border-slate-800 text-slate-400 hover:border-slate-600'
                          }`}
                        >
                          <div className="font-bold text-sm">{opt.label}</div>
                          <div className="text-[11px] opacity-75">{opt.sub}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                      IPL Stadium Venue
                    </label>
                    <select
                      value={pitchType}
                      onChange={(e) => setPitchType(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700/80 focus:border-amber-400 rounded-xl px-3 py-2.5 text-sm font-semibold text-white outline-none transition"
                    >
                      {VENUE_OPTIONS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label} ({p.par}) — {p.sub}
                        </option>
                      ))}
                    </select>
                  </div>

                  <label className="flex items-center justify-between gap-3 bg-slate-900/80 border border-slate-700/80 rounded-xl p-3 cursor-pointer hover:border-slate-600 transition">
                    <div>
                      <div className="text-xs font-semibold text-white">Enable Player Trading (Max 2 per team)</div>
                      <div className="text-[11px] text-slate-400">
                        Adds a 3-min trade window before untimed Tactics, or goes straight to Tactics if off.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={enableTrading}
                      onChange={(e) => setEnableTrading(e.target.checked)}
                      className="w-4 h-4 accent-amber-400 rounded cursor-pointer shrink-0"
                    />
                  </label>

                  <div className="text-xs text-slate-400 bg-slate-900/70 rounded-xl p-3 border border-slate-800/80">
                    <span className="font-semibold text-slate-200">Overseas Rule:</span> Max 8 overseas players in squad, max 4 in Playing XI. 4–8 friends recommended (2+ to start).
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-sky-300 flex items-center gap-2">
                    <Users className="w-4 h-4" />
                    Enter Room Code
                  </h3>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                      4-Letter Room Code
                    </label>
                    <input
                      type="text"
                      maxLength={4}
                      value={roomCode}
                      onChange={(e) => setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
                      placeholder="ABCD"
                      className="w-full text-center font-mono text-3xl tracking-[0.4em] font-bold uppercase bg-slate-900 border border-slate-700 focus:border-sky-400 rounded-xl py-4 text-white outline-none transition"
                    />
                  </div>
                  <p className="text-xs text-slate-400">
                    Ask your Host for the 4-letter code or invite link. You can fine-tune your team crest and colors in the lobby too.
                  </p>
                </div>
              )}

              <div className="space-y-2.5 pt-2">
                {error && (
                  <div className="text-xs text-rose-300 bg-rose-950/60 border border-rose-500/40 rounded-xl px-3 py-2">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading || !connected || (mode === 'join' && roomCode.trim().length < 4)}
                  className={`w-full py-3.5 px-5 rounded-xl font-display text-lg font-bold uppercase tracking-wider active:scale-95 transition shadow-lg disabled:opacity-50 disabled:cursor-not-allowed ${
                    mode === 'create'
                      ? 'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 shadow-amber-500/20'
                      : 'bg-gradient-to-r from-sky-500 to-cyan-500 hover:from-sky-400 hover:to-cyan-400 text-slate-950 shadow-sky-500/20'
                  }`}
                >
                  {loading
                    ? 'Connecting…'
                    : mode === 'create'
                    ? 'Create Room & Enter Lobby'
                    : 'Join Auction Lobby'}
                </button>

                {mode === 'create' && onImportSnapshot && (
                  <div className="pt-1">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="application/json,.json"
                      className="hidden"
                      onChange={handleSnapshotFile}
                    />
                    <button
                      type="button"
                      disabled={loading || !connected}
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-indigo-400/60 text-xs font-bold text-indigo-200 inline-flex items-center justify-center gap-2 transition disabled:opacity-50"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Import Squad Snapshot (.json)
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
