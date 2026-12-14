import React, { useState, useMemo } from 'react';
import {
  CheckCircle2,
  Wand2,
  Globe,
  Shield,
  Users,
  Play,
  Lock,
  AlertCircle,
  Clock,
  LogOut
} from 'lucide-react';
import { TeamLogo } from './TeamCrests';
import { SquadDrawer } from './SquadDrawer';
import { PlayerAvatar } from './PlayerAvatar';
import { ROLE_META, MAX_OVERSEAS_XI, formatLakhs } from '../utils/formatters';

function computeClientRatings(xiPlayers) {
  if (!xiPlayers.length) return { batting: 0, bowling: 0, overall: 0, bowlingOptions: 0 };
  const batSorted = [...xiPlayers].sort((a, b) => b.ratings.batting - a.ratings.batting);
  const topBat = batSorted.slice(0, Math.min(7, batSorted.length));
  const rawBat = topBat.reduce((s, p) => s + p.ratings.batting, 0) / topBat.length;

  const bowlSorted = [...xiPlayers].sort((a, b) => b.ratings.bowling - a.ratings.bowling);
  const topBowl = bowlSorted.slice(0, Math.min(5, bowlSorted.length));
  const rawBowl = topBowl.reduce((s, p) => s + p.ratings.bowling, 0) / topBowl.length;

  const avgOvr = xiPlayers.reduce((s, p) => s + p.ratings.overall, 0) / xiPlayers.length;
  const wkCount = xiPlayers.filter((p) => p.role === 'WK').length;
  const bowlingOptions = xiPlayers.filter(
    (p) => p.role === 'BOWL' || p.role === 'AR' || p.ratings.bowling >= 55
  ).length;

  let adj = 0;
  adj += wkCount >= 1 ? 1.5 : -4;
  adj += bowlingOptions >= 5 ? 1.5 : -(5 - bowlingOptions) * 2.5;
  if (xiPlayers.length < 11) adj -= (11 - xiPlayers.length) * 5;

  const batting = Math.min(99, Math.max(20, Math.round(rawBat)));
  const bowling = Math.min(99, Math.max(20, Math.round(rawBowl)));
  const overall = Math.min(
    99,
    Math.max(20, Math.round(avgOvr * 0.55 + batting * 0.225 + bowling * 0.225 + adj))
  );

  return { batting, bowling, overall, bowlingOptions };
}

function autoPickOptimal(squad) {
  const sorted = [...squad].sort((a, b) => b.ratings.overall - a.ratings.overall);
  const picked = [];
  const pickedSet = new Set();
  let os = 0;

  const canAdd = (p) => !pickedSet.has(p.id) && (!p.isOverseas || os < MAX_OVERSEAS_XI);
  const add = (p) => {
    picked.push(p.id);
    pickedSet.add(p.id);
    if (p.isOverseas) os++;
  };

  const wk = sorted.find((p) => p.role === 'WK' && canAdd(p));
  if (wk) add(wk);

  for (const p of sorted.filter((x) => x.role === 'BOWL')) {
    if (picked.filter((id) => squad.find((s) => s.id === id)?.role === 'BOWL').length >= 3) break;
    if (canAdd(p) && picked.length < 11) add(p);
  }
  const ar = sorted.find((x) => x.role === 'AR' && canAdd(x));
  if (ar && picked.length < 11) add(ar);

  for (const p of sorted.filter((x) => x.role === 'BAT')) {
    if (picked.filter((id) => squad.find((s) => s.id === id)?.role === 'BAT').length >= 3) break;
    if (canAdd(p) && picked.length < 11) add(p);
  }

  for (const p of sorted) {
    if (picked.length >= 11) break;
    if (canAdd(p)) add(p);
  }
  return picked;
}

export function PlayingXIScreen({
  room,
  myTeamId,
  onSubmitXI,
  onForceStartLeague,
  onLeaveRoom,
  error
}) {
  const isHost = room.hostId === myTeamId;
  const myTeam = room.teams.find((t) => t.id === myTeamId);
  const [selectedIds, setSelectedIds] = useState(() =>
    myTeam?.playingXI?.length ? myTeam.playingXI : autoPickOptimal(myTeam?.squad || [])
  );
  const [drawerOpen, setDrawerOpen] = useState(false);

  const squad = myTeam?.squad || [];
  const requiredCount = Math.min(11, squad.length);
  const squadHasWK = squad.some((p) => p.role === 'WK');

  const selectedPlayers = useMemo(
    () => squad.filter((p) => selectedIds.includes(p.id)),
    [squad, selectedIds]
  );

  const overseasCount = selectedPlayers.filter((p) => p.isOverseas).length;
  const wkCount = selectedPlayers.filter((p) => p.role === 'WK').length;
  const ratings = useMemo(() => computeClientRatings(selectedPlayers), [selectedPlayers]);

  const togglePlayer = (playerId) => {
    if (myTeam?.xiLocked) return;
    setSelectedIds((prev) =>
      prev.includes(playerId) ? prev.filter((id) => id !== playerId) : [...prev, playerId]
    );
  };

  const handleAutoPick = () => {
    if (myTeam?.xiLocked) return;
    setSelectedIds(autoPickOptimal(squad));
  };

  let validationError = null;
  if (selectedPlayers.length !== requiredCount) {
    validationError = `Select exactly ${requiredCount} players (currently ${selectedPlayers.length}).`;
  } else if (overseasCount > MAX_OVERSEAS_XI) {
    validationError = `Max ${MAX_OVERSEAS_XI} overseas players allowed in Playing XI.`;
  } else if (squadHasWK && wkCount < 1) {
    validationError = 'Include at least 1 Wicketkeeper (WK).';
  }

  return (
    <div className="min-h-screen px-4 py-6 max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-900/80 border border-slate-700/70 rounded-3xl p-5">
        <div className="flex items-center gap-3.5">
          {myTeam && <TeamLogo logo={myTeam.logo} color={myTeam.color} size="lg" />}
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-amber-400">
              Post-Auction Strategy • Room {room.code}
            </div>
            <h1 className="font-display text-3xl font-bold uppercase text-white">
              Select Your Playing XI
            </h1>
            <p className="text-xs text-slate-400">
              Pick {requiredCount} starters (Max 4 Overseas, Min 1 WK) before simulating the Mini-League.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border font-mono text-xs font-bold ${
              (room.playingXiTimer ?? 90) <= 15
                ? 'bg-rose-500/20 border-rose-400 text-rose-300 animate-pulse'
                : 'bg-slate-800 border-slate-600 text-amber-300'
            }`}
          >
            <Clock className="w-4 h-4" />
            {room.playingXiTimer ?? 90}s
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-white"
          >
            <Users className="w-4 h-4 text-amber-400" />
            All Squads
          </button>
          {!myTeam?.xiLocked && (
            <button
              type="button"
              onClick={handleAutoPick}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-xs font-bold text-sky-300"
            >
              <Wand2 className="w-4 h-4" />
              Auto-Pick Best XI
            </button>
          )}
          <button
            type="button"
            onClick={onLeaveRoom}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-rose-950/60 border border-slate-700 hover:border-rose-500/40 text-xs font-semibold text-slate-300 hover:text-rose-300 transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            Leave
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-rose-950/60 border border-rose-500/40 text-rose-200 text-sm px-4 py-3 rounded-xl">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Squad Grid */}
        <div className="lg:col-span-8 bg-slate-900/75 border border-slate-700/70 rounded-3xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl font-bold uppercase text-white">
              Your Squad ({squad.length} Players)
            </h2>
            <div className="flex flex-wrap gap-2 text-xs font-bold">
              <span
                className={`px-2.5 py-1 rounded-lg border ${
                  selectedPlayers.length === requiredCount
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                }`}
              >
                XI: {selectedPlayers.length}/{requiredCount}
              </span>
              <span
                className={`px-2.5 py-1 rounded-lg border inline-flex items-center gap-1 ${
                  overseasCount <= MAX_OVERSEAS_XI
                    ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                    : 'bg-rose-500/20 border-rose-500/50 text-rose-300'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                OS: {overseasCount}/{MAX_OVERSEAS_XI}
              </span>
              <span
                className={`px-2.5 py-1 rounded-lg border ${
                  !squadHasWK || wkCount >= 1
                    ? 'bg-purple-500/15 border-purple-500/40 text-purple-300'
                    : 'bg-rose-500/20 border-rose-500/50 text-rose-300'
                }`}
              >
                WK: {wkCount} (min 1)
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {squad.map((p) => {
              const selected = selectedIds.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={myTeam?.xiLocked}
                  onClick={() => togglePlayer(p.id)}
                  className={`p-3 rounded-2xl border text-left transition flex items-center justify-between gap-3 ${
                    selected
                      ? 'bg-emerald-950/45 border-emerald-400 shadow-[0_0_15px_rgba(16,185,129,0.18)]'
                      : 'bg-slate-950/60 border-slate-800 hover:border-slate-600 opacity-75 hover:opacity-100'
                  } ${myTeam?.xiLocked ? 'cursor-default' : 'cursor-pointer'}`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <PlayerAvatar player={p} size="md" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                            ROLE_META[p.role]?.badgeClass
                          }`}
                        >
                          {p.role}
                        </span>
                        <span className="font-bold text-sm text-white truncate">{p.name}</span>
                        {p.isOverseas && (
                          <span className="text-[10px] font-bold text-sky-400">OS</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1">
                        BAT {p.ratings.batting} • BOWL {p.ratings.bowling} • OVR{' '}
                        <strong className="text-amber-300">{p.ratings.overall}</strong> •{' '}
                        <span className="font-mono">{formatLakhs(p.soldPrice)}</span>
                      </div>
                    </div>
                  </div>
                  <div
                    className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 ${
                      selected
                        ? 'bg-emerald-400 border-emerald-300 text-slate-950'
                        : 'border-slate-600'
                    }`}
                  >
                    {selected && <CheckCircle2 className="w-4 h-4" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Panel: XI Strength & Manager Lock Status */}
        <div className="lg:col-span-4 space-y-5">
          {/* Projected XI Ratings */}
          <div className="bg-slate-900/80 border border-slate-700/70 rounded-3xl p-5 space-y-4">
            <h3 className="font-display text-xl font-bold uppercase text-white flex items-center gap-2">
              <Shield className="w-5 h-5 text-amber-400" />
              Playing XI Strength
            </h3>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-3">
                <div className="text-[10px] uppercase font-bold text-sky-400">Batting</div>
                <div className="font-mono text-2xl font-bold text-white mt-0.5">
                  {ratings.batting}
                </div>
              </div>
              <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-3">
                <div className="text-[10px] uppercase font-bold text-emerald-400">Bowling</div>
                <div className="font-mono text-2xl font-bold text-white mt-0.5">
                  {ratings.bowling}
                </div>
              </div>
              <div className="bg-slate-950/80 border border-amber-500/40 rounded-2xl p-3">
                <div className="text-[10px] uppercase font-bold text-amber-400">Overall</div>
                <div className="font-mono text-2xl font-bold text-amber-300 mt-0.5">
                  {ratings.overall}
                </div>
              </div>
            </div>

            <div className="text-xs text-slate-400">
              Bowling Options in XI:{' '}
              <strong className={ratings.bowlingOptions >= 5 ? 'text-emerald-400' : 'text-amber-300'}>
                {ratings.bowlingOptions}
              </strong>{' '}
              (5+ recommended for bonus balance)
            </div>

            {validationError && !myTeam?.xiLocked && (
              <div className="text-xs text-rose-300 bg-rose-950/50 border border-rose-500/40 rounded-xl p-2.5 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {validationError}
              </div>
            )}

            {myTeam?.xiLocked ? (
              <div className="w-full py-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-bold text-sm flex items-center justify-center gap-2">
                <Lock className="w-4 h-4" />
                Playing XI Locked! Waiting for others…
              </div>
            ) : (
              <button
                type="button"
                disabled={Boolean(validationError)}
                onClick={() => onSubmitXI(selectedIds)}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-slate-950 font-display text-xl font-bold uppercase tracking-wider shadow-lg transition disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Lock Playing XI
              </button>
            )}
          </div>

          {/* Manager Readiness */}
          <div className="bg-slate-900/80 border border-slate-700/70 rounded-3xl p-5 space-y-3">
            <h3 className="font-display text-lg font-bold uppercase text-white">
              Manager Status
            </h3>
            <div className="space-y-2">
              {room.teams.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between gap-2 bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <TeamLogo logo={t.logo} color={t.color} size="xs" />
                    <span className="text-xs font-bold text-white truncate">{t.teamName}</span>
                  </div>
                  <span
                    className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                      t.xiLocked
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {t.xiLocked ? 'Locked' : 'Picking…'}
                  </span>
                </div>
              ))}
            </div>

            {isHost && (
              <button
                type="button"
                onClick={onForceStartLeague}
                className="w-full mt-2 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 transition"
              >
                <Play className="w-4 h-4 fill-current" />
                Lock All &amp; Simulate
              </button>
            )}
          </div>
        </div>
      </div>

      <SquadDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        room={room}
        initialTeamId={myTeamId}
      />
    </div>
  );
}
