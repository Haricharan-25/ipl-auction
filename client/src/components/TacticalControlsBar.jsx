import React from 'react';
import { Shield, Flame, Crosshair } from 'lucide-react';

const BATTING_AGGR = [
  { id: 'CONSERVATIVE', label: 'Safe', full: 'Conservative' },
  { id: 'BALANCED', label: 'Balanced', full: 'Balanced' },
  { id: 'ATTACKING', label: 'Attacking', full: 'Attacking' },
  { id: 'ALL_OUT', label: 'All-Out', full: 'All-Out' }
];

const BOWLING_INTENT = [
  { id: 'ATTACKING', label: 'Attack' },
  { id: 'CONTAIN', label: 'Contain' },
  { id: 'DEATH_YORKERS', label: 'Yorkers' }
];

const FIELD_PRESETS = [
  { id: 'ATTACKING_SLIPS', label: 'Slips' },
  { id: 'BALANCED_RING', label: 'Balanced' },
  { id: 'BOUNDARY_PROTECTION', label: 'Boundary' }
];

export const BATTING_STYLE_BADGE = {
  AGGRESSIVE: 'bg-rose-500/20 text-rose-300 border-rose-400/40',
  ANCHOR: 'bg-sky-500/20 text-sky-300 border-sky-400/40',
  FINISHER: 'bg-amber-500/20 text-amber-300 border-amber-400/40',
  BALANCED: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40',
  TAILENDER: 'bg-slate-700/60 text-slate-300 border-slate-600'
};

function TacticalControlsBarInner({
  tactics = {},
  isBattingCaptain = false,
  isBowlingCaptain = false,
  onSetTactics,
  onOpenChangeBowler
}) {
  const agg = tactics?.battingAggression || 'BALANCED';
  const intent = tactics?.bowlingIntent || 'CONTAIN';
  const field = tactics?.fieldPreset || 'BALANCED_RING';

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3 space-y-2.5">
      {/* Batting Captain sees ONLY Batting Aggression (+ tiny opponent read-only badge) */}
      {isBattingCaptain ? (
        <>
          <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider">
            <span className="inline-flex items-center gap-1 text-amber-300">
              <Flame className="w-3 h-3" /> Batting Posture
            </span>
            <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-400 whitespace-nowrap">
              Bowl: {intent.replace('_', ' ')} • {field.split('_')[0]}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {BATTING_AGGR.map((opt) => {
              const active = agg === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  title={opt.full}
                  onClick={() => onSetTactics?.({ battingAggression: opt.id })}
                  className={`min-h-[36px] py-1.5 px-2 rounded-lg text-[10px] font-bold uppercase whitespace-nowrap border transition active:scale-95 ${
                    active
                      ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                      : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:border-slate-500'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </>
      ) : isBowlingCaptain ? (
        /* Bowling Captain sees ONLY Bowling Intent + Field Preset + [Change Bowler] */
        <>
          <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider">
            <span className="inline-flex items-center gap-1 text-sky-300">
              <Crosshair className="w-3 h-3" /> Bowling &amp; Field
            </span>
            <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-400 whitespace-nowrap">
              Bat: {agg.replace('_', '-')}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {BOWLING_INTENT.map((opt) => {
              const active = intent === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onSetTactics?.({ bowlingIntent: opt.id })}
                  className={`min-h-[36px] py-1.5 px-2 rounded-lg text-[10px] font-bold uppercase whitespace-nowrap border transition active:scale-95 ${
                    active
                      ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                      : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:border-slate-500'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {FIELD_PRESETS.map((opt) => {
              const active = field === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onSetTactics?.({ fieldPreset: opt.id })}
                  className={`min-h-[36px] py-1.5 px-2 rounded-lg text-[10px] font-bold uppercase whitespace-nowrap border transition active:scale-95 inline-flex items-center justify-center gap-1 ${
                    active
                      ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                      : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-500'
                  }`}
                >
                  <Shield className="w-2.5 h-2.5 shrink-0" />
                  {opt.label}
                </button>
              );
            })}
          </div>
          {onOpenChangeBowler && (
            <button
              type="button"
              onClick={onOpenChangeBowler}
              className="w-full min-h-[36px] py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-bold uppercase tracking-wider text-cyan-200 transition whitespace-nowrap"
            >
              Change Next Bowler
            </button>
          )}
        </>
      ) : (
        /* Spectator / Solo Read-Only Posture Strip */
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider">
          <span className="px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-400/30 text-amber-200">
            Bat: {agg.replace('_', '-')}
          </span>
          <span className="px-2 py-1 rounded-lg bg-sky-500/15 border border-sky-400/30 text-sky-200">
            Bowl: {intent.replace('_', ' ')}
          </span>
          <span className="px-2 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-200">
            Field: {field.split('_')[0]}
          </span>
        </div>
      )}
    </div>
  );
}

export const TacticalControlsBar = React.memo(TacticalControlsBarInner);
