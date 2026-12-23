import React, { useState, useRef, useEffect } from 'react';

export const PERSONALITY_META = {
  AGGRESSIVE: {
    id: 'AGGRESSIVE',
    emoji: '🔥',
    label: 'Aggressive',
    short: 'AGG',
    badgeClass: 'bg-orange-500/20 text-orange-200 border-orange-400/50',
    batTrait: '+14% 4/6, +10% W risk',
    bowlTrait: '+14% W, +10% 4/6 leaked',
    trigger: 'ON FIRE: 2 straight 4/6s or wicket (+12% for 3 balls). FRUSTRATED: 3 straight dots (+10% W risk).',
    beats: 'CALCULATED',
    aura: 'Powerplay Surge (+4% in Overs 1-6)'
  },
  COOL: {
    id: 'COOL',
    emoji: '❄️',
    label: 'Cool',
    short: 'COOL',
    badgeClass: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50',
    batTrait: '-12% W risk, +8% clutch boost',
    bowlTrait: '-10% 4/6 leaked, +8% death control',
    trigger: 'ICE IN VEINS: Collapse (2+ W in 12b) or tense death chase (+10% execution).',
    beats: 'AGGRESSIVE',
    aura: 'Collapse Shield (-50% pressure)'
  },
  CALCULATED: {
    id: 'CALCULATED',
    emoji: '🧠',
    label: 'Calculated',
    short: 'CALC',
    badgeClass: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/50',
    batTrait: '-18% dots (1s/2s), +6% preferred slot',
    bowlTrait: '+10% dots, +8% phase/pitch match',
    trigger: 'GAME READ: 6+ balls faced or 1+ over bowled (halves counter penalty, +6% control).',
    beats: 'COOL',
    aura: 'Tactical Edge (+10% Matchup)'
  }
};

export function doesPersonalityCounter(a, b) {
  if (!a || !b || a === b) return false;
  return PERSONALITY_META[a]?.beats === b;
}

export function PersonalityBadge({ personality, compact = false, showTooltip = true, className = '' }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const meta = PERSONALITY_META[personality];

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onDocClick);
    return () => document.removeEventListener('pointerdown', onDocClick);
  }, [open]);

  if (!meta) return null;

  return (
    <span
      ref={wrapRef}
      className={`relative inline-flex items-center shrink-0 ${className}`}
      onMouseEnter={() => showTooltip && setOpen(true)}
      onMouseLeave={() => showTooltip && setOpen(false)}
    >
      <button
        type="button"
        onClick={(e) => {
          if (!showTooltip) return;
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className={`inline-flex items-center gap-1 font-extrabold border rounded-lg transition ${
          compact ? 'text-[9px] px-1.5 py-0.5' : 'text-[10px] sm:text-xs px-2 py-0.5'
        } ${meta.badgeClass}`}
        aria-label={`${meta.label} personality details`}
      >
        <span>{meta.emoji}</span>
        <span>{compact ? meta.short : meta.label}</span>
      </button>

      {showTooltip && open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 z-50 w-64 rounded-2xl bg-slate-950/98 border border-slate-600/90 p-3 text-left shadow-2xl pointer-events-auto"
        >
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-xs font-extrabold text-white">
              {meta.emoji} {meta.label}
            </span>
            <span className="text-[10px] font-bold text-amber-300">
              🔥 &gt; 🧠 &gt; ❄️ &gt; 🔥
            </span>
          </div>
          <div className="space-y-1 text-[10px] text-slate-300 leading-snug">
            <div>
              <strong className="text-sky-300">Bat:</strong> {meta.batTrait}
            </div>
            <div>
              <strong className="text-emerald-300">Bowl:</strong> {meta.bowlTrait}
            </div>
            <div>
              <strong className="text-amber-300">Trigger:</strong> {meta.trigger}
            </div>
            <div className="pt-1 border-t border-slate-800 text-purple-200">
              <strong>Captain Aura:</strong> {meta.aura}
            </div>
          </div>
        </div>
      )}
    </span>
  );
}
