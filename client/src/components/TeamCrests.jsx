import React from 'react';

export const CREST_IDS = [
  'crest-1',
  'crest-2',
  'crest-3',
  'crest-4',
  'crest-5',
  'crest-6',
  'crest-7',
  'crest-8'
];

export const CREST_NAMES = {
  'crest-1': 'Royal Crown',
  'crest-2': 'Thunder Bolt',
  'crest-3': 'Flame Shield',
  'crest-4': 'Knight Crest',
  'crest-5': 'Wicket Glory',
  'crest-6': 'Sunburst XI',
  'crest-7': 'Falcon Wings',
  'crest-8': 'Titan Star'
};

export function SvgCrest({ crestId = 'crest-1', color = '#F59E0B', className = 'w-10 h-10' }) {
  const renderIcon = () => {
    switch (crestId) {
      case 'crest-1': // Royal Crown + Shield
        return (
          <>
            <path d="M12 3L4 6.5V12.5C4 17.5 7.4 21.4 12 22.5C16.6 21.4 20 17.5 20 12.5V6.5L12 3Z" fill={color} fillOpacity="0.22" stroke={color} strokeWidth="1.8" />
            <path d="M7.5 14.5L8.5 9.5L12 12L15.5 9.5L16.5 14.5H7.5Z" fill={color} />
            <circle cx="12" cy="8" r="1.1" fill="#fff" />
          </>
        );
      case 'crest-2': // Thunder Bolt
        return (
          <>
            <polygon points="12,2 21,7 21,17 12,22 3,17 3,7" fill={color} fillOpacity="0.22" stroke={color} strokeWidth="1.8" />
            <path d="M13 5L7.5 13H11.5L10.5 19L16.5 11H12.5L13 5Z" fill={color} />
          </>
        );
      case 'crest-3': // Flame / Cricket Ball
        return (
          <>
            <circle cx="12" cy="12" r="9.5" fill={color} fillOpacity="0.22" stroke={color} strokeWidth="1.8" />
            <path d="M7.5 7.5C10.5 10.5 13.5 13.5 16.5 16.5" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="2 2" />
            <path d="M12 5.5C14.5 8 15.5 11 12 16.5C8.5 11 9.5 8 12 5.5Z" fill={color} fillOpacity="0.85" />
          </>
        );
      case 'crest-4': // Knight Shield + Crossed Bats
        return (
          <>
            <path d="M12 2.5L19.5 5.5V12C19.5 16.8 16.2 20.5 12 22C7.8 20.5 4.5 16.8 4.5 12V5.5L12 2.5Z" fill={color} fillOpacity="0.2" stroke={color} strokeWidth="1.8" />
            <path d="M8 16L16 8M16 16L8 8" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
            <circle cx="12" cy="12" r="2.2" fill={color} />
          </>
        );
      case 'crest-5': // Wicket Stumps + Bails
        return (
          <>
            <rect x="3.5" y="3.5" width="17" height="17" rx="4" fill={color} fillOpacity="0.22" stroke={color} strokeWidth="1.8" />
            <path d="M8.5 8.5V17.5M12 8.5V17.5M15.5 8.5V17.5" stroke={color} strokeWidth="2" strokeLinecap="round" />
            <path d="M8 7.5H16" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
          </>
        );
      case 'crest-6': // Sunburst XI
        return (
          <>
            <circle cx="12" cy="12" r="9.5" fill={color} fillOpacity="0.2" stroke={color} strokeWidth="1.8" />
            <polygon points="12,5 13.8,9.8 19,10 14.9,13.2 16.3,18.2 12,15.3 7.7,18.2 9.1,13.2 5,10 10.2,9.8" fill={color} />
          </>
        );
      case 'crest-7': // Falcon Wings
        return (
          <>
            <path d="M12 3L20 9L17 20H7L4 9L12 3Z" fill={color} fillOpacity="0.2" stroke={color} strokeWidth="1.8" />
            <path d="M6.5 10.5C9.5 10.5 11 12 12 15C13 12 14.5 10.5 17.5 10.5C15.5 13.5 14 15.5 12 17.5C10 15.5 8.5 13.5 6.5 10.5Z" fill={color} />
          </>
        );
      case 'crest-8': // Titan Diamond
      default:
        return (
          <>
            <polygon points="12,2.5 21.5,12 12,21.5 2.5,12" fill={color} fillOpacity="0.22" stroke={color} strokeWidth="1.8" />
            <polygon points="12,6.5 17.5,12 12,17.5 6.5,12" fill={color} />
            <circle cx="12" cy="12" r="2" fill="#fff" />
          </>
        );
    }
  };

  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      {renderIcon()}
    </svg>
  );
}

export function TeamLogo({ logo, color = '#F59E0B', size = 'md', shortCode = '', className = '' }) {
  const [imgFailed, setImgFailed] = React.useState(false);
  const sizeClasses = {
    xs: 'w-6 h-6 text-xs',
    sm: 'w-8 h-8 text-sm',
    md: 'w-11 h-11 text-lg',
    lg: 'w-14 h-14 text-2xl',
    xl: 'w-16 h-16 text-3xl'
  };
  const dim = sizeClasses[size] || sizeClasses.md;

  React.useEffect(() => {
    setImgFailed(false);
  }, [logo?.value]);

  if (logo?.type === 'upload' && logo?.value && !imgFailed) {
    return (
      <div
        className={`${dim} rounded-xl overflow-hidden shrink-0 border-2 bg-slate-900 flex items-center justify-center ${className}`}
        style={{ borderColor: color }}
      >
        <img
          src={logo.value}
          alt="Team logo"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  if (logo?.type === 'emoji' && logo?.value) {
    return (
      <div
        className={`${dim} rounded-xl shrink-0 flex items-center justify-center bg-slate-900/90 border-2 select-none ${className}`}
        style={{ borderColor: `${color}99`, boxShadow: `0 0 18px ${color}26` }}
      >
        <span className="leading-none">{logo.value}</span>
      </div>
    );
  }

  if (imgFailed && shortCode) {
    return (
      <div
        className={`${dim} rounded-xl shrink-0 flex items-center justify-center bg-slate-900/95 border-2 font-mono font-extrabold text-white select-none ${className}`}
        style={{ borderColor: color }}
      >
        {String(shortCode).slice(0, 3).toUpperCase()}
      </div>
    );
  }

  return (
    <div
      className={`${dim} rounded-xl shrink-0 flex items-center justify-center bg-slate-900/90 border ${className}`}
      style={{ borderColor: `${color}55`, boxShadow: `0 0 18px ${color}22` }}
    >
      <SvgCrest crestId={logo?.value && !imgFailed ? logo.value : 'crest-1'} color={color} className="w-3/4 h-3/4" />
    </div>
  );
}

/**
 * Compact permanent Championship Flex badge:
 * - Gold `★` stars matching `titlesWon` (e.g., `★★` for 2-time winners)
 * - Optional subtle gold `DEFENDING CHAMP` pill for the reigning champion
 */
export function ChampionBadge({ titlesWon = 0, isDefendingChamp = false, compact = false }) {
  const count = Math.max(0, Number(titlesWon) || 0);
  if (count <= 0 && !isDefendingChamp) return null;

  const starsText = count > 5 ? `★×${count}` : '★'.repeat(count);

  return (
    <span className="inline-flex items-center gap-1 shrink-0 align-middle">
      {count > 0 && (
        <span
          className="text-amber-400 font-bold leading-none drop-shadow-[0_0_6px_rgba(251,191,36,0.55)]"
          style={{ fontSize: compact ? '10px' : '11px' }}
          title={`${count} Title${count === 1 ? '' : 's'} Won`}
        >
          {starsText}
        </span>
      )}
      {isDefendingChamp && (
        <span
          className={`uppercase font-extrabold tracking-wider rounded border border-amber-400/70 bg-gradient-to-r from-amber-500/25 via-yellow-400/20 to-amber-500/25 text-amber-200 leading-none ${
            compact ? 'text-[8px] px-1 py-0.5' : 'text-[9px] px-1.5 py-0.5'
          }`}
        >
          {compact ? 'CHAMP' : 'DEFENDING CHAMP'}
        </span>
      )}
    </span>
  );
}
