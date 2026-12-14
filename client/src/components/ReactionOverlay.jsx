import React from 'react';

export function ReactionOverlay({ reactions = [] }) {
  if (!reactions.length) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {reactions.map((burst) =>
        burst.particles.map((p) => (
          <div
            key={p.key}
            className="animate-float-reaction absolute bottom-12 flex flex-col items-center"
            style={{
              left: `${p.startLeftPct}%`,
              animationDelay: `${p.delayMs}ms`,
              '--drift-x': `${p.driftX}px`
            }}
          >
            <span
              className="drop-shadow-[0_4px_12px_rgba(0,0,0,0.75)] select-none"
              style={{ fontSize: `${p.fontSize}px`, lineHeight: 1 }}
            >
              {burst.emoji}
            </span>
            {p.isPrimary && (
              <span
                className="mt-1 px-2 py-0.5 rounded-full bg-slate-950/85 border text-[10px] font-bold text-white whitespace-nowrap shadow-lg"
                style={{ borderColor: `${burst.teamColor}88` }}
              >
                {burst.teamName} {burst.emoji}
              </span>
            )}
          </div>
        ))
      )}
    </div>
  );
}
