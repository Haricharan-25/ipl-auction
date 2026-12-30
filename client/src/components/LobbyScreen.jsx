import React, { useState } from 'react';
import {
  Copy,
  Check,
  Crown,
  Bot,
  Play,
  Users,
  Settings,
  Trash2,
  Edit3,
  LogOut,
  Share2
} from 'lucide-react';
import { TeamLogo, ChampionBadge } from './TeamCrests';
import { TeamCustomizer } from './TeamCustomizer';
import { formatLakhs, VENUE_OPTIONS } from '../utils/formatters';

export function LobbyScreen({
  room,
  myTeamId,
  onUpdateProfile,
  onUpdateSettings,
  onAddBot,
  onRemoveTeam,
  onStartAuction,
  onLeaveRoom,
  error
}) {
  const isHost = room.hostId === myTeamId;
  const myTeam = room.teams.find((t) => t.id === myTeamId);

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [editingTeam, setEditingTeam] = useState(false);

  const [draftName, setDraftName] = useState(myTeam?.teamName || '');
  const [draftColor, setDraftColor] = useState(myTeam?.color || '#F59E0B');
  const [draftLogo, setDraftLogo] = useState(myTeam?.logo || { type: 'svg', value: 'crest-1' });

  const openEditor = () => {
    if (!myTeam) return;
    setDraftName(myTeam.teamName);
    setDraftColor(myTeam.color);
    setDraftLogo(myTeam.logo);
    setEditingTeam(true);
  };

  const saveProfile = () => {
    onUpdateProfile({ teamName: draftName, color: draftColor, logo: draftLogo });
    setEditingTeam(false);
  };

  const copyRoomCode = () => {
    navigator.clipboard?.writeText(room.code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const copyInviteLink = () => {
    const url = `${window.location.origin}?room=${room.code}`;
    navigator.clipboard?.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const canStart = room.teams.length >= 2;

  return (
    <div className="min-h-[100dvh] px-4 py-6 sm:py-10 max-w-6xl mx-auto">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          <div className="bg-slate-900/90 border border-amber-500/40 rounded-2xl px-4 py-2 flex items-center gap-3">
            <div>
              <div className="text-[10px] uppercase tracking-widest text-slate-400 font-bold">
                Room Code
              </div>
              <div className="font-mono text-2xl font-bold tracking-[0.22em] text-amber-300">
                {room.code}
              </div>
            </div>
            <button
              type="button"
              onClick={copyRoomCode}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 transition"
              title="Copy Room Code"
            >
              {copiedCode ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={copyInviteLink}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-300 text-xs font-bold transition"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
              {copiedLink ? 'Link Copied!' : 'Invite Link'}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={openEditor}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-sm font-semibold text-white transition"
          >
            <Edit3 className="w-4 h-4 text-amber-400" />
            Customize My Team
          </button>
          <button
            type="button"
            onClick={onLeaveRoom}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-rose-950/60 border border-slate-700 hover:border-rose-500/40 text-sm font-semibold text-slate-300 hover:text-rose-300 transition"
          >
            <LogOut className="w-4 h-4" />
            Leave
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-5 bg-rose-950/60 border border-rose-500/40 text-rose-200 text-sm px-4 py-3 rounded-xl">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Teams Grid */}
        <div className="lg:col-span-8 bg-slate-900/75 backdrop-blur-xl border border-slate-700/70 rounded-3xl p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="font-display text-2xl font-bold uppercase tracking-wide text-white flex items-center gap-2">
                <Users className="w-5 h-5 text-amber-400" />
                Auction Table ({room.teams.length}/8 Franchises)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                4–8 friends recommended for intense bidding wars (2+ allowed to start).
              </p>
            </div>

            {isHost && room.teams.length < 8 && (
              <button
                type="button"
                onClick={onAddBot}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-cyan-300 transition"
              >
                <Bot className="w-4 h-4" />
                + Add AI Bot
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {room.teams.map((t) => {
              const isMe = t.id === myTeamId;
              const teamIsHost = t.id === room.hostId;
              return (
                <div
                  key={t.id}
                  className="relative rounded-2xl p-3.5 border bg-slate-950/70 flex items-center gap-3.5 transition"
                  style={{
                    borderColor: t.isDefendingChamp
                      ? '#fbbf24'
                      : isMe
                      ? t.color
                      : 'rgba(51, 65, 85, 0.7)',
                    boxShadow: t.isDefendingChamp
                      ? '0 0 22px rgba(251, 191, 36, 0.25)'
                      : isMe
                      ? `0 0 22px ${t.color}22`
                      : undefined
                  }}
                >
                  <TeamLogo logo={t.logo} color={t.color} size="md" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-white truncate">{t.teamName}</span>
                      <ChampionBadge titlesWon={t.titlesWon} isDefendingChamp={t.isDefendingChamp} compact />
                      {teamIsHost && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-bold uppercase">
                          <Crown className="w-2.5 h-2.5" /> Host
                        </span>
                      )}
                      {t.isBot && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-[10px] font-bold uppercase">
                          <Bot className="w-2.5 h-2.5" /> Bot
                        </span>
                      )}
                      {isMe && (
                        <span className="px-1.5 py-0.5 rounded bg-white/10 text-white text-[10px] font-bold uppercase">
                          You
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-400 mt-1">
                      <span className="font-mono font-semibold text-emerald-400">
                        {formatLakhs(t.purse)}
                      </span>
                      <span>•</span>
                      <span className={t.connected ? 'text-emerald-400' : 'text-amber-400'}>
                        {t.isBot ? 'Auto-Bid Ready' : t.connected ? 'Online' : 'Offline / Reconnecting...'}
                      </span>
                    </div>
                  </div>

                  {isHost && !teamIsHost && (
                    <button
                      type="button"
                      onClick={() => onRemoveTeam(t.id)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-950/50 transition"
                      title="Remove team"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Host Rules Panel */}
        <div className="lg:col-span-4 bg-slate-900/75 backdrop-blur-xl border border-slate-700/70 rounded-3xl p-5 sm:p-6 flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <h2 className="font-display text-xl font-bold uppercase tracking-wide text-white flex items-center gap-2">
              <Settings className="w-5 h-5 text-amber-400" />
              Auction Rules {isHost ? '(Host)' : '(Read-Only)'}
            </h2>

            {/* Purse Limit */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Purse Limit
              </label>
              <div className="grid grid-cols-2 gap-2">
                {[10000, 12000].map((val) => {
                  const active = room.settings.purseLimit === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      disabled={!isHost}
                      onClick={() => onUpdateSettings({ purseLimit: val })}
                      className={`py-2.5 px-3 rounded-xl border text-sm font-bold transition ${
                        active
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                          : 'bg-slate-950/70 border-slate-800 text-slate-400'
                      } ${isHost ? 'hover:border-slate-600 cursor-pointer' : 'cursor-default opacity-80'}`}
                    >
                      {formatLakhs(val)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Squad Mode */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Squad Size Mode
              </label>
              <div className="space-y-2">
                {[
                  { id: 'quick', label: 'Quick Party Mode', sub: 'Min 11 / Max 15 players' },
                  { id: 'full', label: 'Full IPL Mode', sub: 'Min 18 / Max 25 players' }
                ].map((opt) => {
                  const active = room.settings.squadMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={!isHost}
                      onClick={() => onUpdateSettings({ squadMode: opt.id })}
                      className={`w-full p-3 rounded-xl border text-left transition ${
                        active
                          ? 'bg-amber-500/20 border-amber-400 text-white'
                          : 'bg-slate-950/70 border-slate-800 text-slate-400'
                      } ${isHost ? 'hover:border-slate-600 cursor-pointer' : 'cursor-default opacity-80'}`}
                    >
                      <div className="font-bold text-sm">{opt.label}</div>
                      <div className="text-xs opacity-75">{opt.sub}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Player Order */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Player Order
              </label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'random', label: 'Random Mix', sub: 'Shuffled stars' },
                  { id: 'classic', label: 'Classic IPL Sets', sub: 'Marquee → Uncapped' }
                ].map((opt) => {
                  const currentOrder =
                    room.settings.playerOrder ||
                    (room.settings.squadMode === 'quick' ? 'random' : 'classic');
                  const active = currentOrder === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={!isHost}
                      onClick={() => onUpdateSettings({ playerOrder: opt.id })}
                      className={`p-2.5 rounded-xl border text-left transition ${
                        active
                          ? 'bg-amber-500/20 border-amber-400 text-white'
                          : 'bg-slate-950/70 border-slate-800 text-slate-400'
                      } ${isHost ? 'hover:border-slate-600 cursor-pointer' : 'cursor-default opacity-80'}`}
                    >
                      <div className="font-bold text-sm">{opt.label}</div>
                      <div className="text-[11px] opacity-75">{opt.sub}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* IPL Stadium Venue Selector */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                IPL Stadium Venue
              </label>
              <div className="grid grid-cols-1 gap-1.5 max-h-64 overflow-y-auto pr-0.5">
                {VENUE_OPTIONS.map((opt) => {
                  const active = (room.settings.pitchType || 'RANDOM') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={!isHost}
                      onClick={() => onUpdateSettings({ pitchType: opt.id })}
                      className={`w-full px-3 py-2 rounded-xl border text-left transition flex items-center justify-between gap-2 ${
                        active
                          ? 'bg-emerald-500/15 border-emerald-400 text-white'
                          : 'bg-slate-950/70 border-slate-800 text-slate-400'
                      } ${isHost ? 'hover:border-slate-600 cursor-pointer' : 'cursor-default opacity-80'}`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{opt.label}</div>
                        <div className="text-[10px] opacity-75 truncate">{opt.sub}</div>
                      </div>
                      <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${opt.badgeClass}`}>
                        {opt.badge}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Player Trading Toggle */}
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-300">Post-Auction Trading</div>
              <button
                type="button"
                disabled={!isHost}
                onClick={() => onUpdateSettings({ enableTrading: !Boolean(room.settings.enableTrading) })}
                className={`w-full flex items-center justify-between gap-3 py-2.5 px-3 rounded-xl border text-left transition ${
                  room.settings.enableTrading !== false
                    ? 'border-indigo-400 bg-indigo-500/15 text-white'
                    : 'border-slate-700 bg-slate-950/70 text-slate-300'
                } ${!isHost ? 'opacity-75 cursor-not-allowed' : 'hover:border-slate-500'}`}
              >
                <div>
                  <div className="text-xs font-bold">Enable Player Trading (Max 2 per team)</div>
                  <div className="text-[11px] text-slate-400">
                    {room.settings.enableTrading !== false
                      ? 'ON: 3m Trade Window → Untimed Tactics'
                      : 'OFF: Straight to Untimed Tactics'}
                  </div>
                </div>
                <span
                  className={`text-[10px] font-extrabold uppercase px-2 py-1 rounded-lg ${
                    room.settings.enableTrading !== false
                      ? 'bg-indigo-500 text-white'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {room.settings.enableTrading !== false ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>

            {/* Fixed IPL Rules Summary */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3.5 space-y-1.5 text-xs text-slate-300">
              <div className="flex justify-between">
                <span className="text-slate-400">Overseas Squad Cap</span>
                <span className="font-bold text-white">Max 8 Players</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Playing XI Overseas</span>
                <span className="font-bold text-white">Max 4 Players</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Player Pool</span>
                <span className="font-bold text-amber-300">152 Cricketers (6 Sets)</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Clock / Anti-Snipe</span>
                <span className="font-bold text-white">15s → 8s reset</span>
              </div>
            </div>
          </div>

          {isHost ? (
            <button
              type="button"
              disabled={!canStart}
              onClick={onStartAuction}
              className="w-full py-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-slate-950 font-display text-xl font-bold uppercase tracking-wider flex items-center justify-center gap-2 shadow-xl shadow-emerald-500/20 active:scale-95 transition disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Play className="w-5 h-5 fill-current" />
              {canStart ? 'Start Mega Auction' : 'Need 2+ Teams'}
            </button>
          ) : (
            <div className="text-center py-3.5 px-4 rounded-2xl bg-slate-950/80 border border-slate-800 text-xs font-semibold text-slate-400">
              Waiting for Host to start the auction…
            </div>
          )}
        </div>
      </div>

      {/* Team Customization Modal */}
      {editingTeam && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl max-w-lg w-full p-6 space-y-5 shadow-2xl">
            <h3 className="font-display text-2xl font-bold text-white uppercase">
              Customize Franchise
            </h3>
            <TeamCustomizer
              teamName={draftName}
              setTeamName={setDraftName}
              color={draftColor}
              setColor={setDraftColor}
              logo={draftLogo}
              setLogo={setDraftLogo}
              compact
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingTeam(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveProfile}
                className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-bold"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
