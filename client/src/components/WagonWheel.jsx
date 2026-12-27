import React, { useMemo, useState } from 'react';
import { Target } from 'lucide-react';

function WagonWheelInner({ shots = [], currentStrikerId = null, title = 'Wagon Wheel' }) {
  const [filter, setFilter] = useState('INNINGS'); // 'INNINGS' | 'STRIKER' | batterId

  const batters = useMemo(() => {
    const map = new Map();
    for (const s of shots) {
      if (s?.batterId && !map.has(s.batterId)) {
        map.set(s.batterId, s.batterName || s.batterId);
      }
    }
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [shots]);

  const activeShots = useMemo(() => {
    if (filter === 'INNINGS') return shots;
    if (filter === 'STRIKER') {
      return currentStrikerId ? shots.filter((s) => s.batterId === currentStrikerId) : shots;
    }
    return shots.filter((s) => s.batterId === filter);
  }, [shots, filter, currentStrikerId]);

  const breakdown = useMemo(() => {
    let singles = 0;
    let fours = 0;
    let sixes = 0;
    let wickets = 0;
    for (const s of activeShots) {
      if (s.isWicket || s.outcome === 'W') wickets += 1;
      else if (s.outcome === '6' || s.runs === 6) sixes += 1;
      else if (s.outcome === '4' || s.runs === 4) fours += 1;
      else singles += 1;
    }
    return { singles, fours, sixes, wickets };
  }, [activeShots]);

  const cx = 120;
  const cy = 120;
  const maxR = 104;

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-300">
          <Target className="w-3.5 h-3.5 text-emerald-400" />
          {title}
        </span>
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="text-[11px] font-bold bg-slate-950 border border-slate-700 text-slate-200 rounded-lg px-2 py-1 focus:outline-none focus:border-emerald-400"
        >
          <option value="INNINGS">Full Innings ({shots.length})</option>
          {currentStrikerId && <option value="STRIKER">Current Striker</option>}
          {batters.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col items-center">
        <svg viewBox="0 0 240 240" className="w-48 h-48 sm:w-52 sm:h-52">
          {/* Outer Turf */}
          <circle cx={cx} cy={cy} r={maxR + 6} fill="#064e3b" stroke="#0f172a" strokeWidth="4" />
          {/* Boundary Rope */}
          <circle cx={cx} cy={cy} r={maxR - 2} fill="#065f46" stroke="#e2e8f0" strokeWidth="1.5" strokeDasharray="4 2" opacity="0.9" />
          {/* 30-yard Circle */}
          <circle cx={cx} cy={cy} r={maxR * 0.56} fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="1.2" strokeDasharray="3 3" />
          {/* Pitch Strip */}
          <rect x={cx - 5} y={cy - 18} width="10" height="36" rx="2" fill="#d6b384" opacity="0.92" />

          {/* Zone Labels */}
          <text x={cx} y="24" textAnchor="middle" fill="rgba(255,255,255,0.45)" fontSize="8" fontWeight="bold">STRAIGHT</text>
          <text x="210" y={cy + 3} textAnchor="end" fill="rgba(255,255,255,0.45)" fontSize="8" fontWeight="bold">OFF</text>
          <text x="30" y={cy + 3} textAnchor="start" fill="rgba(255,255,255,0.45)" fontSize="8" fontWeight="bold">LEG</text>

          {/* Animated Shot Lines (supports both DeliveryEvent wagonWheelPoint & legacy shots) */}
          {activeShots.map((s, idx) => {
            const angle = Number(s.angleDeg ?? s.shotAngle) || 0;
            const rawDist = Number(s.distanceNorm ?? s.shotDistance) || 0.5;
            const rad = ((angle - 90) * Math.PI) / 180;
            const dist = Math.min(1.06, Math.max(0.14, rawDist));
            const x2 = cx + Math.cos(rad) * maxR * dist;
            const y2 = cy + Math.sin(rad) * maxR * dist;
            const isWicket = Boolean(s.isWicket) || s.outcome === 'W';
            const isSix = !isWicket && (s.outcome === '6' || s.runs === 6);
            const isFour = !isWicket && (s.outcome === '4' || s.runs === 4);
            const color = isWicket ? '#ef4444' : isSix ? '#fbbf24' : isFour ? '#38bdf8' : '#e2e8f0';
            const strokeW = isWicket ? 1.8 : isSix ? 2.6 : isFour ? 2.1 : 1.3;
            return (
              <g key={s.id || s.deliveryId || `${s.overBall}-${angle}-${idx}`}>
                <line
                  x1={cx}
                  y1={cy}
                  x2={x2}
                  y2={y2}
                  stroke={color}
                  strokeWidth={strokeW}
                  strokeLinecap="round"
                  strokeDasharray={isWicket ? '3 2' : undefined}
                  opacity={isWicket ? 0.9 : isSix ? 0.96 : isFour ? 0.88 : 0.6}
                />
                {isWicket ? (
                  <g stroke="#ef4444" strokeWidth="2.2" strokeLinecap="round">
                    <line x1={x2 - 4} y1={y2 - 4} x2={x2 + 4} y2={y2 + 4} />
                    <line x1={x2 + 4} y1={y2 - 4} x2={x2 - 4} y2={y2 + 4} />
                  </g>
                ) : (isSix || isFour) ? (
                  <circle cx={x2} cy={y2} r={isSix ? 3.2 : 2.3} fill={isSix ? '#e879f9' : '#38bdf8'} />
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Run Breakdown Legend */}
      <div className="flex flex-wrap items-center justify-center gap-3 text-[11px] font-bold tabular-nums">
        <span className="inline-flex items-center gap-1 text-slate-200">
          <span className="w-2.5 h-2.5 rounded-full bg-slate-200" />
          1s/2s/3s: {breakdown.singles}
        </span>
        <span className="inline-flex items-center gap-1 text-sky-300">
          <span className="w-2.5 h-2.5 rounded-full bg-sky-400" />
          4s: {breakdown.fours}
        </span>
        <span className="inline-flex items-center gap-1 text-amber-300">
          <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
          6s: {breakdown.sixes}
        </span>
        {breakdown.wickets > 0 && (
          <span className="inline-flex items-center gap-1 text-rose-400">
            ✕ W: {breakdown.wickets}
          </span>
        )}
      </div>
    </div>
  );
}

export const WagonWheel = React.memo(WagonWheelInner);
