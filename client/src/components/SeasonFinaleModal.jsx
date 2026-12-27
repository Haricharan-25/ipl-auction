import React from 'react';
import { Trophy, Sparkles, DollarSign, Repeat, Award, ArrowRight, X } from 'lucide-react';
import { TeamLogo } from './TeamCrests';
import { formatLakhs } from '../utils/formatters';

function franchiseToLogo(f) {
  if (f?.logo_url) return { type: 'upload', value: f.logo_url };
  if (f?.preset_badge) return { type: 'emoji', value: f.preset_badge };
  return { type: 'svg', value: 'crest-1' };
}

export function SeasonFinaleModal({
  isOpen,
  onClose,
  season,
  awards,
  isHost,
  onStartNextSeason,
  startingNext
}) {
  if (!isOpen || !season) return null;

  const champ = awards?.champion || null;
  const runnerUp = awards?.runnerUp || null;
  const bigSpender = awards?.bigSpender || null;
  const auctionSteal = awards?.auctionSteal || null;
  const tradeShark = awards?.tradeShark || null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className="relative w-full max-w-2xl bg-gradient-to-b from-amber-950/60 via-slate-900 to-slate-950 border-2 border-amber-400/60 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 p-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Trophy Header */}
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-300 text-[11px] font-bold uppercase tracking-widest">
            <Sparkles className="w-3.5 h-3.5" />
            Season {season.season_number} Finale
          </div>
          <div className="w-20 h-20 mx-auto rounded-full bg-gradient-to-br from-amber-300 via-yellow-500 to-orange-600 flex items-center justify-center shadow-[0_0_50px_rgba(245,158,11,0.45)]">
            <Trophy className="w-11 h-11 text-slate-950 stroke-[2.2]" />
          </div>
          {champ ? (
            <div className="flex flex-col items-center gap-2">
              <div className="flex items-center gap-3">
                <TeamLogo logo={franchiseToLogo(champ)} color={champ.primary_color || '#F59E0B'} size="md" />
                <h2 className="font-display text-3xl sm:text-4xl font-bold uppercase text-white tracking-tight">
                  {champ.name}
                </h2>
              </div>
              <p className="text-xs font-bold uppercase tracking-widest text-amber-300">
                Champions • Trophy Added Permanently!
              </p>
            </div>
          ) : (
            <h2 className="font-display text-3xl font-bold uppercase text-white">
              Season {season.season_number} Completed
            </h2>
          )}
          {runnerUp && (
            <p className="text-xs text-slate-400">
              Runner-Up: <span className="font-semibold text-slate-200">{runnerUp.name}</span>
            </p>
          )}
        </div>

        {/* Fun Season Awards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-4 space-y-1.5">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
              <DollarSign className="w-3.5 h-3.5" />
              Big Spender
            </div>
            {bigSpender ? (
              <>
                <div className="font-bold text-sm text-white truncate">{bigSpender.player_name}</div>
                <div className="font-mono text-xs text-amber-400 font-bold">{formatLakhs(bigSpender.price)}</div>
                <div className="text-[11px] text-slate-400 truncate">{bigSpender.franchise?.name}</div>
              </>
            ) : (
              <div className="text-xs text-slate-500">—</div>
            )}
          </div>

          <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-4 space-y-1.5">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
              <Award className="w-3.5 h-3.5" />
              Auction Steal
            </div>
            {auctionSteal ? (
              <>
                <div className="font-bold text-sm text-white truncate">{auctionSteal.player_name}</div>
                <div className="font-mono text-xs text-emerald-400 font-bold">
                  {formatLakhs(auctionSteal.price)} • OVR {auctionSteal.overall}
                </div>
                <div className="text-[11px] text-slate-400 truncate">{auctionSteal.franchise?.name}</div>
              </>
            ) : (
              <div className="text-xs text-slate-500">—</div>
            )}
          </div>

          <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-4 space-y-1.5">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-sky-300">
              <Repeat className="w-3.5 h-3.5" />
              Trade Shark
            </div>
            {tradeShark ? (
              <>
                <div className="font-bold text-sm text-white truncate">{tradeShark.franchise?.name}</div>
                <div className="font-mono text-xs text-sky-400 font-bold">
                  {tradeShark.trades_completed} trade(s)
                </div>
                <div className="text-[11px] text-slate-400">Deal maker</div>
              </>
            ) : (
              <div className="text-xs text-slate-500">No off-season trades</div>
            )}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          {isHost && (
            <button
              type="button"
              disabled={startingNext}
              onClick={onStartNextSeason}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-display text-base font-bold uppercase tracking-wider shadow-lg active:scale-95 transition disabled:opacity-50"
            >
              {startingNext ? 'Opening Off-Season…' : `Start Off-Season for Season ${season.season_number + 1}`}
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-sm"
          >
            View History &amp; Cabinet
          </button>
        </div>
      </div>
    </div>
  );
}
