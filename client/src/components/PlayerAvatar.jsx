import React, { useState, useEffect } from 'react';

const ROLE_ACCENT = {
  BAT: { hex: '#F59E0B', border: 'rgba(245, 158, 11, 0.5)', bgFrom: '#291c08', bgTo: '#0f172a' },
  BOWL: { hex: '#F43F5E', border: 'rgba(244, 63, 94, 0.5)', bgFrom: '#2d0d17', bgTo: '#0f172a' },
  AR: { hex: '#10B981', border: 'rgba(16, 185, 129, 0.5)', bgFrom: '#08261c', bgTo: '#0f172a' },
  WK: { hex: '#06B6D4', border: 'rgba(6, 182, 212, 0.5)', bgFrom: '#08242e', bgTo: '#0f172a' }
};

const SIZE_MAP = {
  sm: { box: 'w-9 h-9 rounded-full', text: 'text-xs', badge: 'text-[9px]' },
  md: { box: 'w-12 h-12 rounded-xl', text: 'text-sm', badge: 'text-[10px]' },
  lg: { box: 'w-28 h-36 sm:w-36 sm:h-44 rounded-2xl', text: 'text-3xl', badge: 'text-xs' }
};

function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function PlayerAvatar({ player, size = 'md', className = '' }) {
  const imageUrl = player?.imageUrl || null;
  const role = player?.role || 'BAT';
  const name = player?.name || player?.playerName || 'Player';

  const [loaded, setLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setImgError(false);
  }, [player?.id, imageUrl]);

  const accent = ROLE_ACCENT[role] || ROLE_ACCENT.BAT;
  const dim = SIZE_MAP[size] || SIZE_MAP.md;
  const initials = getInitials(name);
  const showFallback = !imageUrl || imgError;

  return (
    <div
      className={`relative overflow-hidden shrink-0 select-none border bg-slate-900 ${dim.box} ${className}`}
      style={{
        borderColor: accent.border,
        boxShadow: size === 'lg' ? `0 0 28px ${accent.hex}33` : `0 0 10px ${accent.hex}22`
      }}
    >
      {showFallback ? (
        <div
          className="w-full h-full flex items-center justify-center relative"
          style={{
            background: `linear-gradient(155deg, ${accent.bgFrom} 0%, ${accent.bgTo} 78%)`
          }}
          aria-label={name}
        >
          {/* Cricket jersey / player silhouette SVG */}
          <svg
            viewBox="0 0 100 100"
            className="w-full h-full opacity-35"
            aria-hidden="true"
          >
            <circle cx="50" cy="34" r="16" fill={accent.hex} />
            <path
              d="M20 96 C20 68 34 56 50 56 C66 56 80 68 80 96 Z"
              fill={accent.hex}
            />
            <path
              d="M39 58 L50 68 L61 58"
              fill="none"
              stroke="#0f172a"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span
            className={`absolute inset-0 flex items-center justify-center font-display font-bold tracking-wider text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)] ${dim.text}`}
          >
            {initials}
          </span>
        </div>
      ) : (
        <>
          {!loaded && (
            <div className="absolute inset-0 bg-slate-800 animate-pulse" />
          )}
          <img
            src={imageUrl}
            alt={name}
            referrerPolicy="no-referrer"
            loading="lazy"
            onLoad={() => setLoaded(true)}
            onError={() => setImgError(true)}
            className={`w-full h-full object-cover object-top transition-opacity duration-300 ${
              loaded ? 'opacity-100' : 'opacity-0'
            }`}
          />
          {size === 'lg' && (
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-slate-950/80 to-transparent"
            />
          )}
        </>
      )}
    </div>
  );
}
