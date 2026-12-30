import React, { useEffect, useRef, useState } from 'react';
import {
  Trophy,
  Download,
  Award,
  Flame,
  Sparkles,
  ChevronRight,
  ChevronLeft,
  X,
  ArrowRight
} from 'lucide-react';
import { TeamLogo } from './TeamCrests';
import { PlayerAvatar } from './PlayerAvatar';
import { soundEngine } from '../utils/soundEngine';
import { downloadChampionPoster } from '../utils/generateChampionPoster';

const REACTION_EMOJIS = ['🏆', '🔥', '👑', '👏'];

/**
 * Lightweight zero-dependency Canvas particle overlay:
 * Side-cannon confetti in champion `primaryColor` + gold, plus stadium fireworks!
 */
function CelebrationCanvas({ primaryColor = '#F59E0B' }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let rafId = null;
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const palette = [primaryColor, '#fbbf24', '#fde047', '#ffffff', '#f59e0b'];
    const particles = [];

    const spawnCannon = (fromLeft) => {
      const originX = fromLeft ? 0 : canvas.width;
      const originY = canvas.height * 0.72;
      for (let i = 0; i < 42; i++) {
        const angle = fromLeft
          ? -Math.PI * (0.2 + Math.random() * 0.28)
          : -Math.PI * (0.52 + Math.random() * 0.28);
        const speed = 7 + Math.random() * 11;
        particles.push({
          x: originX,
          y: originY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          w: 6 + Math.random() * 7,
          h: 4 + Math.random() * 5,
          color: palette[Math.floor(Math.random() * palette.length)],
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.24,
          life: 1,
          decay: 0.0045 + Math.random() * 0.004,
          kind: 'confetti'
        });
      }
    };

    const spawnFirework = () => {
      const cx = canvas.width * (0.18 + Math.random() * 0.64);
      const cy = canvas.height * (0.12 + Math.random() * 0.34);
      const col = palette[Math.floor(Math.random() * palette.length)];
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2;
        const sp = 2 + Math.random() * 4.5;
        particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          w: 3.5,
          h: 3.5,
          color: col,
          rot: 0,
          vRot: 0,
          life: 1,
          decay: 0.015 + Math.random() * 0.01,
          kind: 'spark'
        });
      }
    };

    // Opening cannons + staggered fireworks bursts
    spawnCannon(true);
    spawnCannon(false);
    const t1 = setTimeout(() => { spawnCannon(true); spawnCannon(false); spawnFirework(); }, 650);
    const t2 = setTimeout(() => { spawnFirework(); spawnFirework(); }, 1500);
    const interval = setInterval(() => {
      if (particles.length < 180) spawnFirework();
    }, 2100);

    const tick = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += p.kind === 'confetti' ? 0.16 : 0.06;
        p.vx *= 0.992;
        p.rot += p.vRot;
        p.life -= p.decay;
        if (p.life <= 0 || p.y > canvas.height + 30) {
          particles.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        if (p.kind === 'spark') {
          ctx.beginPath();
          ctx.arc(0, 0, p.w * 0.7, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        }
        ctx.restore();
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      clearTimeout(t1);
      clearTimeout(t2);
      clearInterval(interval);
      window.removeEventListener('resize', resize);
    };
  }, [primaryColor]);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 z-[60] pointer-events-none"
      aria-hidden="true"
    />
  );
}

function AwardCard({ icon, label, accent, player, statPrimary, statSecondary }) {
  return (
    <div className={`bg-slate-950/85 border rounded-2xl p-3.5 sm:p-4 flex items-center gap-3 ${accent}`}>
      <PlayerAvatar
        player={player || { name: 'TBD', role: 'BAT', imageUrl: null }}
        size="md"
        className="shrink-0"
      />
      <div className="min-w-0 flex-1 text-left">
        <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-widest opacity-90">
          {icon}
          <span>{label}</span>
        </div>
        <div className="font-bold text-white text-sm sm:text-base truncate mt-0.5">
          {player?.name || '—'}
        </div>
        <div className="text-[11px] text-slate-300 truncate">
          {statPrimary}
          {statSecondary && <span className="text-slate-400"> • {statSecondary}</span>}
        </div>
        {player?.teamName && (
          <div className="text-[10px] font-semibold mt-0.5" style={{ color: player.teamColor || '#fbbf24' }}>
            {player.teamName}
          </div>
        )}
      </div>
    </div>
  );
}

export function ChampionshipCeremony({
  isOpen,
  summary,
  onClose,
  onViewTrophyCabinet,
  onContinueOffSeason,
  onSendReaction
}) {
  const [beat, setBeat] = useState(1); // 1: Trophy Lift, 2: Awards Podium, 3: Actions
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setBeat(1);
    soundEngine.playChampionshipFanfare?.();
  }, [isOpen, summary?.completedAt]);

  if (!isOpen || !summary?.champion) return null;

  const champ = summary.champion;
  const awards = summary.awards || {};
  const primary = champ.primaryColor || '#F59E0B';

  const handleDownloadPoster = async () => {
    setDownloading(true);
    try {
      await downloadChampionPoster(summary);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/92 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <CelebrationCanvas primaryColor={primary} />

      <div
        className="relative z-[65] w-full max-w-3xl rounded-3xl border-2 bg-gradient-to-b from-slate-900 via-slate-950 to-slate-950 p-5 sm:p-8 shadow-2xl overflow-hidden space-y-5"
        style={{ borderColor: primary, boxShadow: `0 0 80px ${primary}44` }}
      >
        {/* Top Controls + Skip */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {[1, 2, 3].map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setBeat(b)}
                className={`h-2 rounded-full transition-all ${
                  beat === b ? 'w-7 bg-amber-400' : 'w-2 bg-slate-700 hover:bg-slate-500'
                }`}
                aria-label={`Beat ${b}`}
              />
            ))}
          </div>
          <div className="flex items-center gap-2">
            {beat < 3 && (
              <button
                type="button"
                onClick={() => setBeat(3)}
                className="text-[11px] font-bold uppercase tracking-wider px-3 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300"
              >
                Skip
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300"
              aria-label="Close ceremony"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* BEAT 1: TROPHY LIFT */}
        {beat === 1 && (
          <div className="text-center space-y-4 py-2 relative">
            {/* Subtle Spotlight Cone */}
            <div
              className="pointer-events-none mx-auto w-72 h-72 rounded-full blur-3xl opacity-30 absolute left-1/2 -translate-x-1/2 -top-6"
              style={{ backgroundColor: primary }}
            />

            <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/60 text-amber-300 text-[11px] font-extrabold uppercase tracking-widest">
              <Sparkles className="w-3.5 h-3.5" />
              Season {summary.seasonNumber || 1} Champions
            </div>

            {/* Golden IPL-Style Animated Trophy SVG */}
            <div className="relative flex justify-center py-1 animate-bounce" style={{ animationDuration: '2.6s' }}>
              <svg viewBox="0 0 120 120" className="w-28 h-28 sm:w-32 sm:h-32 drop-shadow-[0_0_28px_rgba(251,191,36,0.65)]">
                <defs>
                  <linearGradient id="iplGold" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#fef08a" />
                    <stop offset="45%" stopColor="#f59e0b" />
                    <stop offset="75%" stopColor="#b45309" />
                    <stop offset="100%" stopColor="#fde047" />
                  </linearGradient>
                </defs>
                <path d="M28 32 C8 32, 10 66, 36 70" fill="none" stroke="url(#iplGold)" strokeWidth="7" strokeLinecap="round" />
                <path d="M92 32 C112 32, 110 66, 84 70" fill="none" stroke="url(#iplGold)" strokeWidth="7" strokeLinecap="round" />
                <path d="M28 22 H92 C92 64, 74 78, 60 82 C46 78, 28 64, 28 22 Z" fill="url(#iplGold)" />
                <rect x="24" y="16" width="72" height="9" rx="4.5" fill="#fef9c3" />
                <rect x="53" y="80" width="14" height="16" fill="url(#iplGold)" />
                <rect x="38" y="95" width="44" height="9" rx="3" fill="url(#iplGold)" />
                <rect x="30" y="104" width="60" height="11" rx="3" fill="#0f172a" stroke="#fbbf24" strokeWidth="2" />
                <text x="60" y="54" textAnchor="middle" fill="#fef9c3" fontSize="22" fontWeight="900">★</text>
              </svg>
            </div>

            <div className="flex flex-col items-center gap-2 relative">
              <div className="flex items-center justify-center gap-3">
                <TeamLogo logo={champ.logo} color={primary} size="lg" shortCode={champ.shortCode} />
                <div className="text-left">
                  <h2 className="font-display text-3xl sm:text-5xl font-extrabold uppercase text-white leading-none">
                    {champ.name}
                  </h2>
                  <p className="text-xs italic text-slate-300 mt-1">
                    “{champ.motto || 'Built at the Auction. Crowned on the Field.'}”
                  </p>
                </div>
              </div>
              <div className="mt-1 px-4 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/50 text-emerald-300 text-xs sm:text-sm font-extrabold">
                {champ.finalMargin}
              </div>
              {summary.runnerUp && (
                <p className="text-xs text-slate-400">
                  Runners-Up: <strong className="text-slate-200">{summary.runnerUp.name}</strong>
                </p>
              )}
            </div>

            {/* Live Reaction Bar */}
            {onSendReaction && (
              <div className="flex items-center justify-center gap-2 pt-2">
                {REACTION_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => onSendReaction(em)}
                    className="w-11 h-11 rounded-2xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xl active:scale-90 transition"
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* BEAT 2: SEASON AWARDS PODIUM */}
        {beat === 2 && (
          <div className="space-y-4">
            <div className="text-center space-y-1">
              <div className="text-[11px] font-extrabold uppercase tracking-widest text-amber-300">
                Official Presentation Podium
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold uppercase text-white">
                Season {summary.seasonNumber || 1} Awards
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <AwardCard
                icon={<Award className="w-3.5 h-3.5 text-sky-300" />}
                label="Player of the Final"
                accent="border-sky-400/50 text-sky-300"
                player={awards.playerOfFinal}
                statPrimary={awards.playerOfFinal?.statsText || 'Final Match Hero'}
              />
              <AwardCard
                icon={<Flame className="w-3.5 h-3.5 text-orange-400" />}
                label="Orange Cap"
                accent="border-orange-400/50 text-orange-300"
                player={awards.orangeCap}
                statPrimary={awards.orangeCap ? `${awards.orangeCap.runs} runs` : '—'}
                statSecondary={
                  awards.orangeCap
                    ? `Avg ${awards.orangeCap.avg ?? awards.orangeCap.runs} • SR ${awards.orangeCap.strikeRate}`
                    : ''
                }
              />
              <AwardCard
                icon={<Trophy className="w-3.5 h-3.5 text-purple-300" />}
                label="Purple Cap"
                accent="border-purple-400/50 text-purple-300"
                player={awards.purpleCap}
                statPrimary={awards.purpleCap ? `${awards.purpleCap.wickets} wickets` : '—'}
                statSecondary={awards.purpleCap ? `Econ ${awards.purpleCap.economy}` : ''}
              />
              <AwardCard
                icon={<Sparkles className="w-3.5 h-3.5 text-amber-300" />}
                label="Season MVP"
                accent="border-amber-400/60 text-amber-300"
                player={awards.mvp}
                statPrimary={awards.mvp ? `${awards.mvp.impactPoints} Impact Pts` : '—'}
              />
              <div className="sm:col-span-2">
                <AwardCard
                  icon={<Flame className="w-3.5 h-3.5 text-rose-400" />}
                  label="Most Sixes"
                  accent="border-rose-400/50 text-rose-300"
                  player={awards.maxSixes}
                  statPrimary={awards.maxSixes ? `${awards.maxSixes.sixes} sixes` : '—'}
                  statSecondary={awards.maxSixes ? `${awards.maxSixes.runs} runs` : ''}
                />
              </div>
            </div>
          </div>
        )}

        {/* BEAT 3: ACTIONS */}
        {beat === 3 && (
          <div className="text-center space-y-5 py-3">
            <div className="space-y-1">
              <div className="text-[11px] font-extrabold uppercase tracking-widest text-amber-300">
                Immortalized in League History
              </div>
              <h2 className="font-display text-3xl sm:text-4xl font-extrabold uppercase text-white">
                {champ.name} Lift the Trophy!
              </h2>
              <p className="text-xs text-slate-300 max-w-md mx-auto">
                A permanent <span className="text-amber-300 font-bold">★ Gold Star</span> and{' '}
                <strong className="text-amber-200">Defending Champ</strong> aura have been added to{' '}
                {champ.name} for next season!
              </p>
            </div>

            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-center gap-3">
              <button
                type="button"
                disabled={downloading}
                onClick={handleDownloadPoster}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 font-extrabold text-xs uppercase tracking-wider shadow-lg active:scale-95 transition disabled:opacity-60"
              >
                <Download className="w-4 h-4" />
                {downloading ? 'Generating Poster…' : 'Download Champion Poster (PNG)'}
              </button>

              {onViewTrophyCabinet && (
                <button
                  type="button"
                  onClick={onViewTrophyCabinet}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-amber-400/40 text-amber-200 font-bold text-xs uppercase tracking-wider active:scale-95 transition"
                >
                  <Trophy className="w-4 h-4" />
                  View Full Trophy Cabinet
                </button>
              )}

              <button
                type="button"
                onClick={onContinueOffSeason || onClose}
                className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs uppercase tracking-wider active:scale-95 transition"
              >
                Continue to Off-Season War Room
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Beat Navigation Footer */}
        <div className="flex items-center justify-between pt-3 border-t border-slate-800/80">
          <button
            type="button"
            disabled={beat <= 1}
            onClick={() => setBeat((b) => Math.max(1, b - 1))}
            className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-30 text-xs font-bold text-slate-200"
          >
            <ChevronLeft className="w-4 h-4" /> Back
          </button>
          <span className="text-[11px] font-mono font-bold text-slate-400 uppercase">
            {beat === 1 ? 'Trophy Lift' : beat === 2 ? 'Season Awards' : 'Celebrate & Share'} • {beat}/3
          </span>
          {beat < 3 ? (
            <button
              type="button"
              onClick={() => setBeat((b) => Math.min(3, b + 1))}
              className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-xs font-extrabold text-slate-950"
            >
              Next <ChevronRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200"
            >
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
