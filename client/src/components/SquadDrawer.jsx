import React, { useState, useEffect } from 'react';
import { X, Globe, Shield, Users } from 'lucide-react';
import { TeamLogo } from './TeamCrests';
import { PlayerAvatar } from './PlayerAvatar';
import { PersonalityBadge } from './PersonalityBadge';
import { ROLE_META, POSITION_META, PHASE_META, formatLakhs, countRoles } from '../utils/formatters';

export function SquadDrawer({ isOpen, onClose, room, initialTeamId }) {
  const [selectedTeamId, setSelectedTeamId] = useState(initialTeamId || room.teams[0]?.id);

  useEffect(() => {
    if (isOpen && initialTeamId) {
      setSelectedTeamId(initialTeamId);
    }
  }, [isOpen, initialTeamId]);

  if (!isOpen) return null;

  const activeTeam = room.teams.find((t) => t.id === selectedTeamId) || room.teams[0];
  const roles = countRoles(activeTeam?.squad || []);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-2xl bg-slate-950 border-l border-slate-800 h-full flex flex-col shadow-2xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-900/90">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-amber-400" />
            <h2 className="font-display text-xl font-bold uppercase tracking-wider text-white">
              Franchise Squads &amp; Purses
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Team Tabs */}
        <div className="px-4 py-3 border-b border-slate-800/80 flex gap-2 overflow-x-auto bg-slate-900/40">
          {room.teams.map((t) => {
            const active = t.id === activeTeam?.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedTeamId(t.id)}
                className={`shrink-0 flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition ${
                  active
                    ? 'bg-slate-800 border-white text-white shadow'
                    : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:border-slate-600'
                }`}
              >
                <TeamLogo logo={t.logo} color={t.color} size="xs" />
                <div>
                  <div className="text-xs font-bold leading-tight max-w-[110px] truncate">
                    {t.teamName}
                  </div>
                  <div className="text-[10px] font-mono text-emerald-400">
                    {formatLakhs(t.purse)} • {t.squad.length}/{room.settings.maxSquad}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Active Team Summary */}
        {activeTeam && (
          <div className="p-5 flex-1 overflow-y-auto space-y-5">
            <div
              className="rounded-2xl p-4 border bg-slate-900/80 flex flex-wrap items-center justify-between gap-4"
              style={{ borderColor: `${activeTeam.color}55` }}
            >
              <div className="flex items-center gap-3.5">
                <TeamLogo logo={activeTeam.logo} color={activeTeam.color} size="lg" />
                <div>
                  <h3 className="font-display text-2xl font-bold text-white uppercase">
                    {activeTeam.teamName}
                  </h3>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300 mt-1">
                    <span>
                      Purse Left:{' '}
                      <strong className="font-mono text-emerald-400">
                        {formatLakhs(activeTeam.purse)}
                      </strong>
                    </span>
                    <span>•</span>
                    <span>
                      Squad:{' '}
                      <strong className="text-white">
                        {activeTeam.squad.length}
                      </strong>
                      /{room.settings.maxSquad} (Min {room.settings.minSquad})
                    </span>
                    <span>•</span>
                    <span className="inline-flex items-center gap-1">
                      <Globe className="w-3.5 h-3.5 text-sky-400" />
                      Overseas:{' '}
                      <strong className="text-sky-300">
                        {activeTeam.overseasCount}/{room.settings.maxOverseas}
                      </strong>
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex gap-2">
                {(['BAT', 'BOWL', 'AR', 'WK']).map((r) => (
                  <div
                    key={r}
                    className={`px-2.5 py-1 rounded-lg border text-center ${ROLE_META[r].badgeClass}`}
                  >
                    <div className="text-[10px] font-bold">{r}</div>
                    <div className="text-sm font-bold">{roles[r]}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Bought Players Roster Table (sorted by price desc) */}
            {activeTeam.squad.length === 0 ? (
              <div className="text-center py-12 border border-dashed border-slate-800 rounded-2xl text-slate-500 text-sm">
                No players bought yet by {activeTeam.teamName}.
              </div>
            ) : (
              <div className="bg-slate-900/60 border border-slate-800 rounded-2xl overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/70 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">Player</th>
                      <th className="py-2.5 px-2">Role</th>
                      <th className="py-2.5 px-2 text-center">OVR</th>
                      <th className="py-2.5 px-3 text-right">Price</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {[...activeTeam.squad]
                      .sort((a, b) => (b.soldPrice || 0) - (a.soldPrice || 0) || b.ratings.overall - a.ratings.overall)
                      .map((p, idx) => (
                        <tr key={p.id} className="hover:bg-slate-800/30 transition">
                          <td className="py-2.5 px-3 text-xs font-mono text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2.5">
                              <PlayerAvatar player={p} size="sm" />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-semibold text-sm text-white truncate">
                                    {p.name}
                                  </span>
                                  {p.isOverseas && (
                                    <Globe
                                      className="w-3.5 h-3.5 text-sky-400 shrink-0"
                                      title="Overseas Player"
                                    />
                                  )}
                                  {p.acquiredVia === 'RTM' && (
                                    <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-purple-500/25 border border-purple-400/50 text-purple-200 shrink-0">
                                      RTM
                                    </span>
                                  )}
                                  {p.acquiredVia === 'RETAINED' && (
                                    <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 shrink-0">
                                      RETAINED
                                    </span>
                                  )}
                                  {p.acquiredVia === 'TRADE' && (
                                    <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/50 text-sky-200 shrink-0">
                                      TRADE
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-1.5">
                                  <span>{p.country}</span>
                                  {(p.role === 'BAT' || p.role === 'WK' || p.role === 'AR') && p.preferredPosition && (
                                    <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
                                      {POSITION_META[p.preferredPosition]?.label}
                                    </span>
                                  )}
                                  {(p.role === 'BOWL' || p.role === 'AR') && p.bowlingPhase && (
                                    <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded border ${PHASE_META[p.bowlingPhase]?.badgeClass}`}>
                                      {PHASE_META[p.bowlingPhase]?.label}
                                    </span>
                                  )}
                                  {(p.role === 'BAT' || p.role === 'WK' || p.role === 'AR') && (
                                    <span className="text-[9px] font-bold text-slate-400">{p.battingHand || 'RHB'}</span>
                                  )}
                                  <PersonalityBadge personality={p.personality} compact />
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-2">
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded border ${ROLE_META[p.role]?.badgeClass}`}
                            >
                              {p.role}
                            </span>
                          </td>
                          <td className="py-2.5 px-2 text-center font-mono text-xs font-bold text-white">
                            {p.ratings.overall}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="font-mono text-sm font-bold text-amber-300">
                              {formatLakhs(p.soldPrice)}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              Base {formatLakhs(p.basePrice)}
                            </div>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
