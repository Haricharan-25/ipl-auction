import React from 'react';

const STINGER_STYLES = {
  HAT_TRICK: {
    container:
      'from-purple-700/95 via-fuchsia-600/95 to-amber-500/95 border-amber-300 shadow-[0_0_50px_rgba(168,85,247,0.65)]',
    title: '🎩 HAT-TRICK!'
  },
  CENTURY: {
    container:
      'from-emerald-600/95 via-teal-500/95 to-amber-400/95 border-amber-200 shadow-[0_0_50px_rgba(16,185,129,0.6)]',
    title: '💯 100* CENTURY!'
  },
  FIFTY: {
    container:
      'from-sky-600/95 via-blue-500/95 to-amber-400/95 border-sky-200 shadow-[0_0_40px_rgba(56,189,248,0.55)]',
    title: '⭐ 50* FIFTY!'
  },
  WICKET: {
    container:
      'from-rose-700/95 via-red-600/95 to-orange-600/95 border-rose-300 shadow-[0_0_45px_rgba(244,63,94,0.65)]',
    title: 'OUT! WICKET! 🔥'
  },
  SIX: {
    container:
      'from-amber-500/95 via-yellow-400/95 to-orange-500/95 border-yellow-100 text-slate-950 shadow-[0_0_45px_rgba(250,204,21,0.65)]',
    title: 'MAXIMUM SIX! 💥'
  },
  IMPACT_SUB: {
    container:
      'from-purple-700/95 via-violet-600/95 to-indigo-600/95 border-purple-200 shadow-[0_0_45px_rgba(168,85,247,0.7)]',
    title: '⚡ IMPACT PLAYER SUB'
  }
};

export function BroadcastStinger({ stinger }) {
  if (!stinger?.type) return null;
  const style = STINGER_STYLES[stinger.type] || STINGER_STYLES.SIX;
  const isLightText = stinger.type !== 'SIX';

  return (
    <div className="pointer-events-none fixed inset-x-0 top-20 sm:top-24 z-50 flex justify-center px-4">
      <div
        key={stinger.id}
        className={`bg-gradient-to-r border-2 rounded-2xl px-6 sm:px-9 py-3 sm:py-3.5 flex flex-col items-center justify-center text-center animate-slam ${style.container}`}
      >
        <div
          className={`font-display text-2xl sm:text-4xl font-extrabold uppercase tracking-widest leading-none drop-shadow ${
            isLightText ? 'text-white' : 'text-slate-950'
          }`}
        >
          {style.title}
        </div>
        {stinger.subText && (
          <div
            className={`text-xs sm:text-sm font-extrabold uppercase tracking-wider mt-1 ${
              isLightText ? 'text-amber-100' : 'text-slate-900'
            }`}
          >
            {stinger.subText}
          </div>
        )}
        {stinger.isDuck && (
          <span className="mt-1.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-950/85 text-amber-300 border border-amber-300/60 text-[11px] font-extrabold uppercase tracking-wider">
            🦆 DUCK!{stinger.duckBatter ? ` — ${stinger.duckBatter}` : ''}
          </span>
        )}
      </div>
    </div>
  );
}
