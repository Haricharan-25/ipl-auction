import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  CheckCircle2,
  Sparkles,
  Globe,
  ShieldCheck,
  AlertTriangle,
  Clock,
  Users,
  ChevronUp,
  ChevronDown,
  Play,
  Home,
  ChevronRight,
  ChevronLeft,
  RotateCcw,
  Check,
  Plus,
  X,
  ArrowLeftRight
} from 'lucide-react';
import { TeamLogo } from './TeamCrests';
import { SquadDrawer } from './SquadDrawer';
import { PlayerAvatar } from './PlayerAvatar';
import {
  MAX_OVERSEAS_XI,
  ROLE_META,
  PHASE_META,
  formatTimerClock,
  getBattingPositionScaling,
  getBowlingPhaseScaling,
  autoPickOptimalBattingOrder,
  sortXIForOptimalBatting,
  autoPickOptimalBowlingPlan,
  validateBowlingPlanClient,
  computeTacticalRatings
} from '../utils/formatters';

const OVER_GROUPS = [
  {
    key: 'POWERPLAY',
    title: 'Powerplay (Overs 1–6)',
    start: 0,
    end: 6,
    accent: 'border-sky-500/30 bg-sky-500/5',
    headerColor: 'text-sky-300'
  },
  {
    key: 'MIDDLE',
    title: 'Middle Overs (7–15)',
    start: 6,
    end: 15,
    accent: 'border-amber-500/30 bg-amber-500/5',
    headerColor: 'text-amber-300'
  },
  {
    key: 'DEATH',
    title: 'Death Overs (16–20)',
    start: 15,
    end: 20,
    accent: 'border-rose-500/30 bg-rose-500/5',
    headerColor: 'text-rose-300'
  }
];

const ROLE_FILTERS = ['ALL', 'WK', 'BAT', 'AR', 'BOWL'];

function getSlotLabel(idx) {
  const slot = idx + 1;
  if (slot <= 2) return `#${slot} Opener`;
  if (slot <= 4) return `#${slot} Top`;
  if (slot <= 7) return `#${slot} Middle`;
  return `#${slot} Lower`;
}

export function PlayingXIScreen({
  room,
  myTeamId,
  onSubmitXI,
  onForceStartLeague,
  onLeaveRoom,
  error
}) {
  const myTeam = room.teams.find((t) => t.id === myTeamId);

  const [step, setStep] = useState(1); // 1 = Pick XI, 2 = Batting Order, 3 = Bowling Plan
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [swapIndex, setSwapIndex] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Step 3 mobile accordion + Tap-to-Change Over sheet
  const [openPhases, setOpenPhases] = useState({
    POWERPLAY: true,
    MIDDLE: true,
    DEATH: true
  });
  const [editingOverIdx, setEditingOverIdx] = useState(null);

  const [battingOrder, setBattingOrder] = useState(() => {
    if (myTeam?.battingOrder?.length === 11) return myTeam.battingOrder;
    if (myTeam?.playingXI?.length === 11) return myTeam.playingXI;
    return autoPickOptimalBattingOrder(myTeam?.squad || []);
  });

  const [bowlingPlan, setBowlingPlan] = useState(() => {
    if (myTeam?.bowlingPlan?.length === 20) return myTeam.bowlingPlan;
    return new Array(20).fill('');
  });

  const lastPreSortedKeyRef = useRef('');

  const squadMap = useMemo(() => {
    const m = new Map();
    for (const p of myTeam?.squad || []) m.set(p.id, p);
    return m;
  }, [myTeam?.squad]);

  // Keep selections valid if squad changed
  useEffect(() => {
    if (!myTeam) return;
    setBattingOrder((prev) => prev.filter((id) => squadMap.has(id)));
  }, [squadMap, myTeam]);

  const xiPlayers = useMemo(
    () => battingOrder.map((id) => squadMap.get(id)).filter(Boolean),
    [battingOrder, squadMap]
  );

  const xiSet = useMemo(() => new Set(battingOrder), [battingOrder]);

  if (!myTeam) return null;

  const isHost = room.hostId === myTeamId;
  const squadHasWK = myTeam.squad.some((p) => p.role === 'WK');
  const osCount = xiPlayers.filter((p) => p.isOverseas).length;
  const wkCount = xiPlayers.filter((p) => p.role === 'WK').length;

  const has11 = xiPlayers.length === 11;
  const osOk = osCount <= MAX_OVERSEAS_XI;
  const wkOk = !squadHasWK || wkCount >= 1;
  const isXIValid = has11 && osOk && wkOk;

  // Ensure bowling plan always auto-fills when entering Step 3 or if invalid against current XI
  const bowlingPlanMatchesXI =
    bowlingPlan.length === 20 && bowlingPlan.every((id) => id && xiSet.has(id));
  const bowlingValidation = validateBowlingPlanClient(xiPlayers, bowlingPlan);
  const ratings = computeTacticalRatings(xiPlayers, bowlingPlanMatchesXI ? bowlingPlan : []);

  const roleCounts = useMemo(() => {
    const c = { ALL: myTeam.squad.length, WK: 0, BAT: 0, AR: 0, BOWL: 0 };
    for (const p of myTeam.squad) {
      if (c[p.role] !== undefined) c[p.role] += 1;
    }
    return c;
  }, [myTeam.squad]);

  const filteredSquad = useMemo(() => {
    const list =
      roleFilter === 'ALL'
        ? myTeam.squad
        : myTeam.squad.filter((p) => p.role === roleFilter);
    return [...list].sort((a, b) => (b.ratings?.overall || 0) - (a.ratings?.overall || 0));
  }, [myTeam.squad, roleFilter]);

  // Step 1 Actions
  const handleToggleSelectPlayer = (player) => {
    if (xiSet.has(player.id)) {
      setBattingOrder((prev) => prev.filter((id) => id !== player.id));
      return;
    }
    if (battingOrder.length >= 11) return;
    if (player.isOverseas && osCount >= MAX_OVERSEAS_XI) return;
    setBattingOrder((prev) => [...prev, player.id]);
  };

  const handleAutoPickBestXI = () => {
    const optimalIds = autoPickOptimalBattingOrder(myTeam.squad);
    setBattingOrder(optimalIds);
    lastPreSortedKeyRef.current = [...optimalIds].sort().join('|');
    const optimalPlayers = optimalIds.map((id) => squadMap.get(id)).filter(Boolean);
    setBowlingPlan(autoPickOptimalBowlingPlan(optimalPlayers));
    setSwapIndex(null);
  };

  const goToStep = (targetStep) => {
    if (targetStep === 2 || targetStep === 3) {
      if (!isXIValid) return;
    }
    if (targetStep === 2) {
      const membershipKey = [...battingOrder].sort().join('|');
      if (lastPreSortedKeyRef.current !== membershipKey) {
        const sortedIds = sortXIForOptimalBatting(xiPlayers);
        setBattingOrder(sortedIds);
        lastPreSortedKeyRef.current = membershipKey;
      }
      setSwapIndex(null);
    }
    if (targetStep === 3) {
      if (!bowlingPlanMatchesXI || !bowlingValidation.valid) {
        setBowlingPlan(autoPickOptimalBowlingPlan(xiPlayers));
      }
    }
    setStep(targetStep);
  };

  // Step 2 Actions (Tap-to-Swap + Move Up/Down)
  const swapSlots = (idxA, idxB) => {
    if (idxA === idxB || idxA < 0 || idxB < 0 || idxA >= battingOrder.length || idxB >= battingOrder.length) {
      return;
    }
    setBattingOrder((prev) => {
      const next = [...prev];
      [next[idxA], next[idxB]] = [next[idxB], next[idxA]];
      return next;
    });
  };

  const handleTapPlayerRow = (idx) => {
    if (swapIndex === null) {
      setSwapIndex(idx);
      return;
    }
    if (swapIndex === idx) {
      setSwapIndex(null);
      return;
    }
    swapSlots(swapIndex, idx);
    setSwapIndex(null);
  };

  const handleMoveSlot = (e, fromIdx, toIdx) => {
    e.stopPropagation();
    swapSlots(fromIdx, toIdx);
    setSwapIndex(null);
  };

  // Step 3 Actions
  const handleResetSmartBowling = () => {
    setBowlingPlan(autoPickOptimalBowlingPlan(xiPlayers));
  };

  const canAssignBowlerToOver = (bowlerId, overIdx) => {
    if (!bowlerId || !xiSet.has(bowlerId)) return { ok: false, reason: 'Not in XI' };
    if (overIdx > 0 && bowlingPlan[overIdx - 1] === bowlerId) {
      return { ok: false, reason: `Bowled Over ${overIdx}` };
    }
    if (overIdx < 19 && bowlingPlan[overIdx + 1] === bowlerId) {
      return { ok: false, reason: `Bowls Over ${overIdx + 2}` };
    }
    const usedElsewhere = bowlingPlan.filter((id, idx) => idx !== overIdx && id === bowlerId).length;
    if (usedElsewhere >= 4) {
      return { ok: false, reason: '4/4 Overs Used' };
    }
    return { ok: true, reason: null };
  };

  const handleSelectBowlerForOver = (bowlerId) => {
    if (editingOverIdx === null) return;
    const check = canAssignBowlerToOver(bowlerId, editingOverIdx);
    if (!check.ok) return;
    setBowlingPlan((prev) => {
      const next = [...prev];
      next[editingOverIdx] = bowlerId;
      return next;
    });
    setEditingOverIdx(null);
  };

  const handleLockTactics = () => {
    if (!isXIValid) return;
    const finalPlan = bowlingValidation.valid ? bowlingPlan : autoPickOptimalBowlingPlan(xiPlayers);
    onSubmitXI({ battingOrder, bowlingPlan: finalPlan });
  };

  const bowlerCandidates = useMemo(
    () => [...xiPlayers].sort((a, b) => (b.ratings?.bowling || 0) - (a.ratings?.bowling || 0)),
    [xiPlayers]
  );

  return (
    <div className="min-h-[100dvh] px-3 sm:px-4 pt-4 pb-24 sm:py-6 max-w-6xl mx-auto space-y-4">
      {/* Header Bar */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-3.5 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-xl">
        <div className="flex items-center gap-3 min-w-0">
          <TeamLogo logo={myTeam.logo} color={myTeam.color} size={42} />
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-widest text-emerald-300">
              Playing XI &amp; Tactics Wizard
            </div>
            <h1 className="font-display text-xl sm:text-3xl font-extrabold uppercase text-white truncate">
              {myTeam.teamName}
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-2xl tabular-nums">
            <Clock
              className={`w-4 h-4 ${
                room.playingXiTimer <= 20 ? 'text-rose-400 animate-pulse' : 'text-amber-400'
              }`}
            />
            <span className="text-[11px] text-slate-400 uppercase font-bold hidden sm:inline">
              Timer
            </span>
            <span
              className={`font-mono text-lg sm:text-xl font-extrabold ${
                room.playingXiTimer <= 20 ? 'text-rose-400' : 'text-white'
              }`}
            >
              {formatTimerClock(room.playingXiTimer)}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 border border-slate-700 active:scale-95 transition"
          >
            <Users className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">All Squads</span>
          </button>

          {isHost && (
            <button
              type="button"
              onClick={onForceStartLeague}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs uppercase tracking-wider active:scale-95 transition"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span className="hidden sm:inline">Lock All &amp; Simulate</span>
              <span className="sm:hidden">Simulate</span>
            </button>
          )}

          <button
            type="button"
            onClick={onLeaveRoom}
            className="flex items-center gap-1 px-2.5 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-xs text-slate-300 border border-slate-700 active:scale-95 transition"
            title="Leave Room"
          >
            <Home className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 3-Step Top Progress Stepper */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-1.5 grid grid-cols-3 gap-1.5">
        {[
          { num: 1, label: '1. Pick XI', enabled: true },
          { num: 2, label: '2. Batting Order', enabled: isXIValid },
          { num: 3, label: '3. Bowling Plan', enabled: isXIValid }
        ].map((s) => {
          const active = step === s.num;
          const completed = step > s.num && s.enabled;
          return (
            <button
              key={s.num}
              type="button"
              disabled={!s.enabled}
              onClick={() => goToStep(s.num)}
              className={`min-h-[44px] px-2 py-2 rounded-xl text-[11px] sm:text-xs font-extrabold uppercase tracking-wider flex items-center justify-center gap-1.5 active:scale-95 transition ${
                active
                  ? 'bg-emerald-500 text-slate-950 shadow'
                  : completed
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  : s.enabled
                  ? 'bg-slate-950/70 text-slate-300 hover:text-white'
                  : 'bg-slate-950/35 text-slate-600 cursor-not-allowed active:scale-100'
              }`}
            >
              {completed && <Check className="w-3.5 h-3.5 shrink-0" />}
              <span className="truncate">{s.label}</span>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="bg-rose-500/10 border border-rose-500/40 text-rose-300 px-4 py-2.5 rounded-2xl text-xs sm:text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* ==================== STEP 1: PICK YOUR 11 (ZERO CLUTTER) ==================== */}
      {step === 1 && (
        <div className="space-y-4">
          {/* Sticky Rule Checklist Bar */}
          <div className="sticky top-2 z-20 bg-slate-950/95 backdrop-blur-xl border border-slate-700/80 rounded-2xl p-3 sm:p-4 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 tabular-nums">
              <span
                className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg border ${
                  has11
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                    : 'bg-slate-900 border-slate-700 text-slate-300'
                }`}
              >
                {has11 ? '✓' : '•'} {xiPlayers.length}/11 Players
              </span>

              <span
                className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg border ${
                  osOk
                    ? 'bg-sky-500/15 border-sky-400/40 text-sky-300'
                    : 'bg-rose-500/20 border-rose-400/50 text-rose-300'
                }`}
              >
                Overseas: {osCount}/{MAX_OVERSEAS_XI}
              </span>

              <span
                className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg border ${
                  wkOk
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                    : 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                }`}
              >
                WK: {wkOk ? '✓' : 'Need 1'}
              </span>
            </div>

            <button
              type="button"
              onClick={handleAutoPickBestXI}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs uppercase tracking-wider shadow-lg shadow-amber-500/20 active:scale-95 transition"
            >
              <Sparkles className="w-4 h-4" />
              Auto-Pick Best XI
            </button>
          </div>

          {/* Role Filter Tabs */}
          <div className="flex overflow-x-auto gap-1.5 pb-1">
            {ROLE_FILTERS.map((role) => {
              const active = roleFilter === role;
              return (
                <button
                  key={role}
                  type="button"
                  onClick={() => setRoleFilter(role)}
                  className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider border shrink-0 active:scale-95 transition tabular-nums ${
                    active
                      ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                      : 'bg-slate-900/80 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  {role} ({roleCounts[role] || 0})
                </button>
              );
            })}
          </div>

          {/* Simple Tap-to-Select Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {filteredSquad.map((player) => {
              const selected = xiSet.has(player.id);
              const roleInfo = ROLE_META[player.role] || ROLE_META.BAT;
              const blockedByCount = !selected && battingOrder.length >= 11;
              const blockedByOS = !selected && player.isOverseas && osCount >= MAX_OVERSEAS_XI;
              const disabled = blockedByCount || blockedByOS;

              return (
                <button
                  key={player.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => handleToggleSelectPlayer(player)}
                  className={`min-h-[60px] w-full text-left flex items-center gap-3 p-3 rounded-2xl border active:scale-[0.98] transition ${
                    selected
                      ? 'bg-emerald-500/15 border-emerald-400 shadow-[0_0_14px_rgba(16,185,129,0.18)]'
                      : disabled
                      ? 'bg-slate-950/40 border-slate-800/70 opacity-45 cursor-not-allowed active:scale-100'
                      : 'bg-slate-900/85 border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <PlayerAvatar player={player} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-bold text-white truncate">{player.name}</span>
                      {player.isOverseas && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 shrink-0">
                          <Globe className="w-2.5 h-2.5" />
                          OS
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-1">
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                          roleInfo.badgeClass || roleInfo.badge
                        }`}
                      >
                        {player.role}
                      </span>
                      <span className="font-mono tabular-nums text-xs font-bold text-amber-300">
                        OVR {player.ratings.overall}
                      </span>
                    </div>
                  </div>
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 font-bold ${
                      selected
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300 border border-slate-700'
                    }`}
                  >
                    {selected ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ==================== STEP 2: BATTING ORDER (PRE-SORTED & TAP-TO-SWAP) ==================== */}
      {step === 2 && (
        <div className="space-y-4">
          {/* Live Batting OVR Header */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Pre-Sorted Optimal Batting Slots
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                {swapIndex !== null ? (
                  <span className="text-amber-300 font-bold">
                    Tap any other player to swap with #{swapIndex + 1} ({xiPlayers[swapIndex]?.name})
                  </span>
                ) : (
                  'Tap two players to swap slots, or use ▲ / ▼ arrows.'
                )}
              </p>
            </div>
            <div className="flex items-center gap-3 tabular-nums">
              <div className="bg-slate-950 border border-amber-500/40 rounded-xl px-3.5 py-2 text-center">
                <div className="text-[10px] font-bold uppercase text-amber-400">Effective BAT OVR</div>
                <div className="font-mono text-2xl font-extrabold text-white">{ratings.batting}</div>
              </div>
              <div className="bg-slate-950 border border-emerald-500/30 rounded-xl px-3.5 py-2 text-center">
                <div className="text-[10px] font-bold uppercase text-emerald-400">Overall XI</div>
                <div className="font-mono text-2xl font-extrabold text-emerald-300">{ratings.overall}</div>
              </div>
            </div>
          </div>

          {/* 1-11 Batting Order List */}
          <div className="space-y-2">
            {xiPlayers.map((player, idx) => {
              const roleInfo = ROLE_META[player.role] || ROLE_META.BAT;
              const scaling = getBattingPositionScaling(player.preferredPosition, idx);
              const effBat = Math.round(player.ratings.batting * scaling.multiplier);
              const isSelectedForSwap = swapIndex === idx;

              const fitBadgeClass =
                scaling.status === 'exact'
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : scaling.status === 'near'
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-rose-500/20 text-rose-300 border-rose-500/40';

              const fitDot =
                scaling.status === 'exact' ? '🟢' : scaling.status === 'near' ? '🟡' : '🔴';

              return (
                <div
                  key={player.id}
                  onClick={() => handleTapPlayerRow(idx)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && handleTapPlayerRow(idx)}
                  className={`min-h-[64px] flex items-center gap-2.5 sm:gap-3 p-2.5 sm:p-3 rounded-2xl border cursor-pointer transition ${
                    isSelectedForSwap
                      ? 'bg-amber-500/15 border-amber-400 ring-2 ring-amber-400/50'
                      : 'bg-slate-900/85 border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="shrink-0 flex flex-col items-center justify-center min-w-[74px] sm:min-w-[88px] px-2 py-1.5 rounded-xl bg-slate-950 border border-slate-800">
                    <span className="text-[11px] font-extrabold text-white tabular-nums">
                      {getSlotLabel(idx)}
                    </span>
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border mt-1 tabular-nums ${fitBadgeClass}`}>
                      {fitDot} {scaling.pct}% Fit
                    </span>
                  </div>

                  <PlayerAvatar player={player} size="sm" />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-bold text-white truncate">{player.name}</span>
                      {player.isOverseas && <Globe className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[11px] text-slate-400 tabular-nums">
                      <span
                        className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${
                          roleInfo.badgeClass || roleInfo.badge
                        }`}
                      >
                        {player.role}
                      </span>
                      <span>
                        Eff BAT: <strong className="text-white font-mono">{effBat}</strong>
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {swapIndex !== null && !isSelectedForSwap && (
                      <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-bold text-amber-300 px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 mr-1">
                        <ArrowLeftRight className="w-3 h-3" /> Swap
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={(e) => handleMoveSlot(e, idx, idx - 1)}
                      className="min-w-[38px] min-h-[42px] flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-30 text-slate-200 active:scale-95 transition"
                      aria-label={`Move ${player.name} up`}
                    >
                      <ChevronUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === xiPlayers.length - 1}
                      onClick={(e) => handleMoveSlot(e, idx, idx + 1)}
                      className="min-w-[38px] min-h-[42px] flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-30 text-slate-200 active:scale-95 transition"
                      aria-label={`Move ${player.name} down`}
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ==================== STEP 3: 20-OVER BOWLING PLAN (SMART DEFAULT) ==================== */}
      {step === 3 && (
        <div className="space-y-4">
          {/* Top Summary & Reset Button */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-4 tabular-nums">
              <div>
                <div className="text-[10px] font-bold uppercase text-rose-400">Effective BWL OVR</div>
                <div className="font-mono text-2xl font-extrabold text-white">{ratings.bowling}</div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-emerald-400">Overall XI OVR</div>
                <div className="font-mono text-2xl font-extrabold text-emerald-300">{ratings.overall}</div>
              </div>
              <div className="hidden sm:block text-xs text-slate-400 border-l border-slate-800 pl-4">
                Tap any over below to change its bowler • Max 4 overs/bowler • No back-to-back overs.
              </div>
            </div>

            <button
              type="button"
              onClick={handleResetSmartBowling}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-300 font-bold text-xs uppercase tracking-wider active:scale-95 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset to Smart Plan
            </button>
          </div>

          {!bowlingValidation.valid && (
            <div className="bg-amber-500/10 border border-amber-500/35 text-amber-200 px-4 py-2.5 rounded-2xl text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{bowlingValidation.reason}</span>
            </div>
          )}

          {/* 3 Collapsible Phase Accordions */}
          <div className="space-y-3">
            {OVER_GROUPS.map((group) => {
              const isOpen = openPhases[group.key];
              return (
                <div key={group.key} className={`rounded-3xl border overflow-hidden ${group.accent}`}>
                  <button
                    type="button"
                    onClick={() =>
                      setOpenPhases((prev) => ({ ...prev, [group.key]: !prev[group.key] }))
                    }
                    className="w-full px-4 py-3.5 flex items-center justify-between text-left"
                  >
                    <span className={`font-display text-base sm:text-lg font-bold uppercase tracking-wider ${group.headerColor}`}>
                      {group.title}
                    </span>
                    <span className="flex items-center gap-2 text-xs text-slate-400">
                      <span className="hidden sm:inline">Tap an over to change bowler</span>
                      {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </span>
                  </button>

                  {isOpen && (
                    <div className="px-4 pb-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {Array.from({ length: group.end - group.start }, (_, offset) => {
                        const overIdx = group.start + offset;
                        const assignedId = bowlingPlan[overIdx] || '';
                        const bowler = assignedId ? squadMap.get(assignedId) : null;
                        const scaling = bowler
                          ? getBowlingPhaseScaling(bowler.bowlingPhase, overIdx)
                          : null;
                        const totalOvers = bowler
                          ? bowlingValidation.overCounts.get(bowler.id) || 0
                          : 0;

                        return (
                          <button
                            key={overIdx}
                            type="button"
                            onClick={() => setEditingOverIdx(overIdx)}
                            className="min-h-[60px] text-left bg-slate-950/90 hover:bg-slate-900 border border-slate-800 hover:border-amber-400/60 rounded-2xl p-3 flex items-center justify-between gap-2.5 active:scale-[0.98] transition"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="w-9 h-9 rounded-xl bg-slate-800 text-white font-display font-extrabold text-sm flex items-center justify-center shrink-0 tabular-nums">
                                Ov {overIdx + 1}
                              </span>
                              {bowler ? (
                                <>
                                  <PlayerAvatar player={bowler} size="sm" />
                                  <div className="min-w-0">
                                    <div className="text-xs font-bold text-white truncate">
                                      {bowler.name}
                                    </div>
                                    <div className="text-[10px] text-slate-400 tabular-nums">
                                      BWL {bowler.ratings.bowling} • {totalOvers}/4 ov
                                    </div>
                                  </div>
                                </>
                              ) : (
                                <span className="text-xs text-amber-300 font-semibold">
                                  Tap to Assign
                                </span>
                              )}
                            </div>

                            {scaling && (
                              <span
                                className={`text-[10px] font-extrabold px-2 py-1 rounded-lg border shrink-0 tabular-nums ${
                                  scaling.match
                                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                                    : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                                }`}
                              >
                                {scaling.match ? '★ Specialist' : '-12% Off'}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Manager Lock Status Strip */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {room.teams.map((t) => (
          <div
            key={t.id}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs ${
              t.xiLocked
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-slate-900/80 border-slate-800 text-slate-400'
            }`}
          >
            <TeamLogo logo={t.logo} color={t.color} size={18} />
            <span className="font-semibold text-white">{t.teamName}</span>
            <span>{t.xiLocked ? '✓ Locked' : 'Planning...'}</span>
          </div>
        ))}
      </div>

      {/* Bottom Wizard Navigation Bar (Sticky on Mobile, Inline on Desktop) */}
      <div className="fixed bottom-0 inset-x-0 z-30 pb-[env(safe-area-inset-bottom)] bg-slate-950/95 backdrop-blur-xl border-t border-slate-800 px-3 py-2.5 sm:static sm:bg-transparent sm:border-0 sm:p-0 sm:backdrop-blur-none">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => goToStep(step - 1)}
              className="min-h-[48px] px-4 sm:px-5 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs sm:text-sm font-bold text-white flex items-center gap-1.5 active:scale-95 transition"
            >
              <ChevronLeft className="w-4 h-4" />
              Back
            </button>
          ) : (
            <div className="text-xs text-slate-400 hidden sm:block">
              Select 11 players to unlock Batting Order &amp; Bowling Plan.
            </div>
          )}

          {step === 1 && (
            <button
              type="button"
              disabled={!isXIValid}
              onClick={() => goToStep(2)}
              className="flex-1 sm:flex-none min-h-[48px] px-6 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-extrabold text-sm uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 active:scale-95 transition"
            >
              Next: Batting Order
              <ChevronRight className="w-4 h-4" />
            </button>
          )}

          {step === 2 && (
            <button
              type="button"
              disabled={!isXIValid}
              onClick={() => goToStep(3)}
              className="flex-1 sm:flex-none min-h-[48px] px-6 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-extrabold text-sm uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 active:scale-95 transition"
            >
              Next: Bowling Plan
              <ChevronRight className="w-4 h-4" />
            </button>
          )}

          {step === 3 && (
            <button
              type="button"
              disabled={!isXIValid || !bowlingValidation.valid}
              onClick={handleLockTactics}
              className="flex-1 sm:flex-none min-h-[48px] px-6 py-3 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-extrabold text-sm uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/25 active:scale-95 transition"
            >
              <ShieldCheck className="w-4 h-4" />
              {myTeam.xiLocked ? 'Update Locked Team ✓' : 'Lock In Team ✓'}
            </button>
          )}
        </div>
      </div>

      {/* Tap-to-Change Bowler Bottom-Sheet / Modal */}
      {editingOverIdx !== null && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => setEditingOverIdx(null)}
        >
          <div
            className="w-full sm:max-w-lg bg-slate-950 border-t sm:border border-slate-700 rounded-t-3xl sm:rounded-3xl p-4 sm:p-5 pb-[calc(1rem+env(safe-area-inset-bottom))] max-h-[82dvh] flex flex-col gap-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-amber-400">
                  {editingOverIdx < 6
                    ? 'Powerplay (1–6)'
                    : editingOverIdx < 15
                    ? 'Middle Overs (7–15)'
                    : 'Death Overs (16–20)'}
                </div>
                <h3 className="font-display text-xl font-extrabold uppercase text-white tabular-nums">
                  Select Bowler for Over {editingOverIdx + 1}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingOverIdx(null)}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 active:scale-95 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 overflow-y-auto pr-1">
              {bowlerCandidates.map((cand) => {
                const check = canAssignBowlerToOver(cand.id, editingOverIdx);
                const isCurrent = bowlingPlan[editingOverIdx] === cand.id;
                const totalUsed = bowlingValidation.overCounts.get(cand.id) || 0;
                const phaseScale = getBowlingPhaseScaling(cand.bowlingPhase, editingOverIdx);
                const phaseMeta = cand.bowlingPhase ? PHASE_META[cand.bowlingPhase] : null;
                const disabled = !isCurrent && !check.ok;

                return (
                  <button
                    key={cand.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => handleSelectBowlerForOver(cand.id)}
                    className={`min-h-[54px] w-full text-left flex items-center justify-between gap-2.5 p-2.5 rounded-2xl border active:scale-[0.98] transition ${
                      isCurrent
                        ? 'bg-amber-500/20 border-amber-400'
                        : disabled
                        ? 'bg-slate-900/40 border-slate-800/70 opacity-45 cursor-not-allowed active:scale-100'
                        : 'bg-slate-900 border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <PlayerAvatar player={cand} size="sm" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-bold text-white truncate">{cand.name}</span>
                          {phaseScale.match && (
                            <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shrink-0">
                              ★ Specialist
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-0.5 tabular-nums">
                          <span>BWL {cand.ratings.bowling}</span>
                          {phaseMeta && <span>• {phaseMeta.short}</span>}
                          {disabled && check.reason && (
                            <span className="text-rose-400 font-semibold">• {check.reason}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <span
                      className={`text-xs font-extrabold px-2.5 py-1 rounded-xl shrink-0 tabular-nums ${
                        totalUsed >= 4
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-slate-800 text-slate-200'
                      }`}
                    >
                      {totalUsed}/4 Ov
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <SquadDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        room={room}
        initialTeamId={myTeamId}
      />
    </div>
  );
}
