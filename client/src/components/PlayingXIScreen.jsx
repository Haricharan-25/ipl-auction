import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Sparkles,
  Globe,
  ShieldCheck,
  AlertTriangle,
  Users,
  ChevronUp,
  ChevronDown,
  Play,
  Home,
  ChevronRight,
  ChevronLeft,
  Check,
  Plus,
  ArrowLeftRight,
  CheckCircle2,
  X
} from 'lucide-react';
import { TeamLogo } from './TeamCrests';
import { SquadDrawer } from './SquadDrawer';
import { PlayerAvatar } from './PlayerAvatar';
import { PersonalityBadge } from './PersonalityBadge';
import {
  MAX_OVERSEAS_XI,
  ROLE_META,
  getBattingPositionScaling,
  getBowlingPhaseScaling,
  autoPickOptimalBattingOrder,
  sortXIForOptimalBatting,
  autoPickOptimalBowlingPlan,
  pickDefaultCaptainId,
  pickDefaultImpactPlayerId,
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
    title: 'Middle (Overs 7–15)',
    start: 6,
    end: 15,
    accent: 'border-amber-500/30 bg-amber-500/5',
    headerColor: 'text-amber-300'
  },
  {
    key: 'DEATH',
    title: 'Death (Overs 16–20)',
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
  const [swapOverIndex, setSwapOverIndex] = useState(null);
  const [bowlingWarning, setBowlingWarning] = useState('');
  const [showForceConfirm, setShowForceConfirm] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [openPhases, setOpenPhases] = useState({
    POWERPLAY: true,
    MIDDLE: true,
    DEATH: true
  });

  const [battingOrder, setBattingOrder] = useState(() => {
    if (myTeam?.battingOrder?.length === 11) return myTeam.battingOrder;
    if (myTeam?.playingXI?.length === 11) return myTeam.playingXI;
    return autoPickOptimalBattingOrder(myTeam?.squad || []);
  });

  const [bowlingPlan, setBowlingPlan] = useState(() => {
    if (myTeam?.bowlingPlan?.length === 20) return myTeam.bowlingPlan;
    return new Array(20).fill('');
  });

  const [captainId, setCaptainId] = useState(() => {
    if (myTeam?.captainId) return myTeam.captainId;
    const initIds =
      myTeam?.battingOrder?.length === 11
        ? myTeam.battingOrder
        : autoPickOptimalBattingOrder(myTeam?.squad || []);
    const initPlayers = (myTeam?.squad || []).filter((p) => initIds.includes(p.id));
    return pickDefaultCaptainId(initPlayers);
  });

  const [impactPlayerId, setImpactPlayerId] = useState(() => {
    if (myTeam?.impactPlayerId) return myTeam.impactPlayerId;
    const initIds =
      myTeam?.battingOrder?.length === 11
        ? myTeam.battingOrder
        : autoPickOptimalBattingOrder(myTeam?.squad || []);
    return pickDefaultImpactPlayerId(myTeam?.squad || [], initIds);
  });

  const lastPreSortedKeyRef = useRef('');

  const squadMap = useMemo(() => {
    const m = new Map();
    for (const p of myTeam?.squad || []) m.set(p.id, p);
    return m;
  }, [myTeam?.squad]);

  useEffect(() => {
    if (!myTeam) return;
    setBattingOrder((prev) => prev.filter((id) => squadMap.has(id)));
  }, [squadMap, myTeam]);

  const showWarning = (msg) => {
    setBowlingWarning(msg);
    setTimeout(() => {
      setBowlingWarning((cur) => (cur === msg ? '' : cur));
    }, 3500);
  };

  const xiPlayers = useMemo(
    () => battingOrder.map((id) => squadMap.get(id)).filter(Boolean),
    [battingOrder, squadMap]
  );

  const xiSet = useMemo(() => new Set(battingOrder), [battingOrder]);

  if (!myTeam) return null;

  const isHost = room.hostId === myTeamId;
  const lockedCount = room.teams.filter((t) => t.xiLocked).length;
  const totalTeams = room.teams.length;

  const squadHasWK = myTeam.squad.some((p) => p.role === 'WK');
  const osCount = xiPlayers.filter((p) => p.isOverseas).length;
  const wkCount = xiPlayers.filter((p) => p.role === 'WK').length;

  const has11 = xiPlayers.length === 11;
  const osOk = osCount <= MAX_OVERSEAS_XI;
  const wkOk = !squadHasWK || wkCount >= 1;
  const captainOk = Boolean(captainId && xiSet.has(captainId));
  const isXIValid = has11 && osOk && wkOk && captainOk;
  const impactPlayer = impactPlayerId && !xiSet.has(impactPlayerId) ? squadMap.get(impactPlayerId) : null;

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

  const bowlerCandidates = useMemo(
    () => [...xiPlayers].sort((a, b) => (b.ratings?.bowling || 0) - (a.ratings?.bowling || 0)),
    [xiPlayers]
  );

  // Step 1 Actions
  const handleToggleSelectPlayer = (player) => {
    if (xiSet.has(player.id)) {
      const nextOrder = battingOrder.filter((id) => id !== player.id);
      setBattingOrder(nextOrder);
      if (captainId === player.id) {
        const remainingPlayers = nextOrder.map((id) => squadMap.get(id)).filter(Boolean);
        setCaptainId(pickDefaultCaptainId(remainingPlayers));
      }
      return;
    }
    if (battingOrder.length >= 11) return;
    if (player.isOverseas && osCount >= MAX_OVERSEAS_XI) return;

    const nextOrder = [...battingOrder, player.id];
    setBattingOrder(nextOrder);
    if (!captainId || !nextOrder.includes(captainId)) {
      setCaptainId(player.id);
    }
    // If adding this player brings XI overseas count to 4, clear any overseas Impact Sub
    if (impactPlayerId === player.id) {
      setImpactPlayerId(null);
    } else if (player.isOverseas && impactPlayerId) {
      const imp = squadMap.get(impactPlayerId);
      const nextOs = osCount + 1;
      if (imp?.isOverseas && nextOs >= MAX_OVERSEAS_XI) {
        setImpactPlayerId(null);
      }
    }
  };

  const handleSetCaptain = (e, playerId) => {
    e.stopPropagation();
    if (!xiSet.has(playerId)) return;
    setCaptainId(playerId);
  };

  const handleSetImpactPlayer = (e, player) => {
    e.stopPropagation();
    if (xiSet.has(player.id)) return;
    if (impactPlayerId === player.id) {
      setImpactPlayerId(null);
      return;
    }
    if (player.isOverseas && osCount >= MAX_OVERSEAS_XI) return;
    setImpactPlayerId(player.id);
  };

  const handleAutoPickBestXI = () => {
    const optimalIds = autoPickOptimalBattingOrder(myTeam.squad);
    setBattingOrder(optimalIds);
    lastPreSortedKeyRef.current = [...optimalIds].sort().join('|');
    const optimalPlayers = optimalIds.map((id) => squadMap.get(id)).filter(Boolean);
    setBowlingPlan(autoPickOptimalBowlingPlan(optimalPlayers));
    setCaptainId(pickDefaultCaptainId(optimalPlayers));
    setImpactPlayerId(pickDefaultImpactPlayerId(myTeam.squad, optimalIds));
    setSwapIndex(null);
    setSwapOverIndex(null);
  };

  const goToStep = (targetStep) => {
    if ((targetStep === 2 || targetStep === 3) && !isXIValid) return;
    if (targetStep === 2) {
      const membershipKey = [...battingOrder].sort().join('|');
      if (lastPreSortedKeyRef.current !== membershipKey) {
        setBattingOrder(sortXIForOptimalBatting(xiPlayers));
        lastPreSortedKeyRef.current = membershipKey;
      }
      setSwapIndex(null);
    }
    if (targetStep === 3) {
      if (!bowlingPlanMatchesXI || !bowlingValidation.valid) {
        setBowlingPlan(autoPickOptimalBowlingPlan(xiPlayers));
      }
      setSwapOverIndex(null);
      setBowlingWarning('');
    }
    setStep(targetStep);
  };

  // Step 2 Actions (Dedicated Auto-Pick Batting Order + Tap-to-Swap + ▲/▼)
  const handleAutoPickBattingOrder = () => {
    if (!xiPlayers.length) return;
    const sortedIds = sortXIForOptimalBatting(xiPlayers);
    setBattingOrder(sortedIds);
    lastPreSortedKeyRef.current = [...sortedIds].sort().join('|');
    setSwapIndex(null);
  };

  const swapBattingSlots = (idxA, idxB) => {
    if (idxA === idxB || idxA < 0 || idxB < 0 || idxA >= battingOrder.length || idxB >= battingOrder.length) {
      return;
    }
    setBattingOrder((prev) => {
      const next = [...prev];
      [next[idxA], next[idxB]] = [next[idxB], next[idxA]];
      return next;
    });
  };

  const handleTapBatterRow = (idx) => {
    if (swapIndex === null) {
      setSwapIndex(idx);
      return;
    }
    if (swapIndex === idx) {
      setSwapIndex(null);
      return;
    }
    swapBattingSlots(swapIndex, idx);
    setSwapIndex(null);
  };

  const handleMoveBatterSlot = (e, fromIdx, toIdx) => {
    e.stopPropagation();
    swapBattingSlots(fromIdx, toIdx);
    setSwapIndex(null);
  };

  // Step 3 Actions (Dedicated Auto-Pick Bowling Plan + Vertical Tap-to-Swap + ▲/▼ + Inline Select)
  const handleAutoPickBowlingPlan = () => {
    if (!xiPlayers.length) return;
    setBowlingPlan(autoPickOptimalBowlingPlan(xiPlayers));
    setSwapOverIndex(null);
    setBowlingWarning('');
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
      return { ok: false, reason: '4/4 Overs Max' };
    }
    return { ok: true, reason: null };
  };

  const trySwapOvers = (idxA, idxB) => {
    if (idxA === idxB || idxA < 0 || idxB < 0 || idxA >= 20 || idxB >= 20) return false;
    const candidate = [...bowlingPlan];
    [candidate[idxA], candidate[idxB]] = [candidate[idxB], candidate[idxA]];
    const check = validateBowlingPlanClient(xiPlayers, candidate);
    if (!check.valid) {
      showWarning(check.reason || 'Illegal swap: breaks consecutive-over or 4-over limit.');
      return false;
    }
    setBowlingPlan(candidate);
    setBowlingWarning('');
    return true;
  };

  const handleTapOverRow = (idx) => {
    if (swapOverIndex === null) {
      setSwapOverIndex(idx);
      return;
    }
    if (swapOverIndex === idx) {
      setSwapOverIndex(null);
      return;
    }
    trySwapOvers(swapOverIndex, idx);
    setSwapOverIndex(null);
  };

  const handleMoveOverRow = (e, fromIdx, toIdx) => {
    e.stopPropagation();
    trySwapOvers(fromIdx, toIdx);
    setSwapOverIndex(null);
  };

  const handleInlineBowlerChange = (e, overIdx) => {
    e.stopPropagation();
    const nextBowlerId = e.target.value;
    if (!nextBowlerId) return;
    const check = canAssignBowlerToOver(nextBowlerId, overIdx);
    if (!check.ok) {
      const name = squadMap.get(nextBowlerId)?.name || 'Bowler';
      showWarning(`${name}: ${check.reason}.`);
      return;
    }
    setBowlingPlan((prev) => {
      const next = [...prev];
      next[overIdx] = nextBowlerId;
      return next;
    });
    setBowlingWarning('');
    setSwapOverIndex(null);
  };

  const handleLockTactics = () => {
    if (!isXIValid) return;
    const finalPlan = bowlingValidation.valid ? bowlingPlan : autoPickOptimalBowlingPlan(xiPlayers);
    onSubmitXI({
      battingOrder,
      bowlingPlan: finalPlan,
      captainId,
      impactPlayerId: impactPlayer ? impactPlayer.id : null
    });
  };

  return (
    <div className="min-h-[100dvh] px-3 sm:px-4 pt-4 pb-24 sm:py-6 max-w-6xl mx-auto space-y-4">
      {/* Header Bar — NO Countdown Timer, Live Teams Locked In Pill */}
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
          {/* Teams Locked In Status Pill */}
          <div
            className={`flex items-center gap-2 px-3.5 py-2 rounded-2xl border text-xs font-extrabold uppercase tracking-wider tabular-nums ${
              lockedCount === totalTeams
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                : 'bg-slate-950 border-amber-500/40 text-amber-300'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              Teams Locked In: {lockedCount} / {totalTeams}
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
              onClick={() => setShowForceConfirm(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs uppercase tracking-wider active:scale-95 transition"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span className="hidden sm:inline">Force Auto-Pick &amp; Start Match</span>
              <span className="sm:hidden">Force Start</span>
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

      {/* ==================== STEP 1: PICK YOUR 11 ==================== */}
      {step === 1 && (
        <div className="space-y-4">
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

              <span
                className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg border ${
                  captainOk
                    ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                (C): {captainOk ? '✓' : 'Pick 1'}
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

          {/* Dedicated Impact Sub (1 Bench Player) Slot */}
          <div className="bg-gradient-to-r from-purple-950/60 via-slate-900/90 to-slate-900/90 border border-purple-500/40 rounded-2xl p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="px-2.5 py-1 rounded-xl bg-purple-500/25 border border-purple-400/60 text-purple-200 text-xs font-extrabold uppercase tracking-wider shrink-0">
                IMP Sub
              </span>
              {impactPlayer ? (
                <div className="flex items-center gap-2.5 min-w-0">
                  <PlayerAvatar player={impactPlayer} size="sm" />
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white truncate flex items-center gap-1.5">
                      <span>{impactPlayer.name}</span>
                      {impactPlayer.isOverseas && (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300">
                          OS
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-purple-200/80">
                      {impactPlayer.role} • OVR {impactPlayer.ratings.overall} • Auto-subbed at Innings Break
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-slate-300">
                  Impact Sub (1 Bench Player): Tap <strong>IMP</strong> on any eligible bench card below.
                  {osCount >= MAX_OVERSEAS_XI && (
                    <span className="ml-1.5 text-amber-300 font-semibold">
                      (4/4 overseas in XI — pick an Indian Impact Player)
                    </span>
                  )}
                </div>
              )}
            </div>
            {impactPlayer && (
              <button
                type="button"
                onClick={() => setImpactPlayerId(null)}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-300 active:scale-95 transition"
              >
                Clear IMP
              </button>
            )}
          </div>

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

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {filteredSquad.map((player) => {
              const selected = xiSet.has(player.id);
              const isCaptain = selected && captainId === player.id;
              const isImpact = !selected && impactPlayerId === player.id;
              const roleInfo = ROLE_META[player.role] || ROLE_META.BAT;
              const blockedByCount = !selected && battingOrder.length >= 11;
              const blockedByOS = !selected && player.isOverseas && osCount >= MAX_OVERSEAS_XI;
              const impBlockedByOS = !selected && player.isOverseas && osCount >= MAX_OVERSEAS_XI;
              const disabled = blockedByCount || blockedByOS;

              return (
                <div
                  key={player.id}
                  onClick={() => !disabled && handleToggleSelectPlayer(player)}
                  role="button"
                  tabIndex={disabled ? -1 : 0}
                  onKeyDown={(e) => !disabled && e.key === 'Enter' && handleToggleSelectPlayer(player)}
                  className={`min-h-[60px] w-full text-left flex items-center gap-2.5 p-3 rounded-2xl border transition ${
                    selected
                      ? isCaptain
                        ? 'bg-emerald-500/15 border-amber-400 shadow-[0_0_16px_rgba(245,158,11,0.22)] cursor-pointer'
                        : 'bg-emerald-500/15 border-emerald-400 shadow-[0_0_14px_rgba(16,185,129,0.18)] cursor-pointer'
                      : isImpact
                      ? 'bg-purple-500/15 border-purple-400 shadow-[0_0_14px_rgba(168,85,247,0.24)] cursor-pointer'
                      : disabled
                      ? 'bg-slate-950/40 border-slate-800/70 opacity-70'
                      : 'bg-slate-900/85 border-slate-800 hover:border-slate-600 cursor-pointer'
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
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                          roleInfo.badgeClass || roleInfo.badge
                        }`}
                      >
                        {player.role}
                      </span>
                      <PersonalityBadge personality={player.personality} compact />
                      <span className="font-mono tabular-nums text-xs font-bold text-amber-300">
                        OVR {player.ratings.overall}
                      </span>
                    </div>
                  </div>

                  {/* Role Action Pills: C toggle for XI players; IMP toggle for bench players */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {selected ? (
                      <button
                        type="button"
                        onClick={(e) => handleSetCaptain(e, player.id)}
                        title={isCaptain ? 'Team Captain (+4% BAT/BWL, +5% Clutch)' : 'Set as Captain (C)'}
                        className={`w-9 h-9 rounded-xl font-display font-extrabold text-sm flex items-center justify-center border active:scale-95 transition ${
                          isCaptain
                            ? 'bg-amber-400 border-amber-200 text-slate-950 shadow'
                            : 'bg-slate-900/90 border-slate-700 text-amber-300 hover:border-amber-400/70'
                        }`}
                      >
                        C
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={impBlockedByOS}
                        onClick={(e) => handleSetImpactPlayer(e, player)}
                        title={
                          impBlockedByOS
                            ? 'Max 4 overseas total — pick an Indian Impact Player'
                            : isImpact
                            ? 'Remove Impact Sub'
                            : 'Assign as Impact Sub (IMP)'
                        }
                        className={`px-2 h-9 rounded-xl font-extrabold text-[11px] uppercase flex items-center justify-center border active:scale-95 transition disabled:opacity-35 disabled:cursor-not-allowed disabled:active:scale-100 ${
                          isImpact
                            ? 'bg-purple-500 border-purple-200 text-white shadow'
                            : 'bg-slate-900/90 border-slate-700 text-purple-300 hover:border-purple-400/70'
                        }`}
                      >
                        IMP
                      </button>
                    )}

                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold ${
                        selected
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-slate-800 text-slate-300 border border-slate-700'
                      }`}
                    >
                      {selected ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ==================== STEP 2: BATTING ORDER ==================== */}
      {step === 2 && (
        <div className="space-y-4">
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Batting Lineup (#1 – #11)
              </div>
              <p className="text-xs text-slate-300">
                {swapIndex !== null ? (
                  <span className="text-amber-300 font-bold">
                    Tap another player to swap with #{swapIndex + 1} ({xiPlayers[swapIndex]?.name})
                  </span>
                ) : (
                  'Tap two players to swap slots, or use ▲ / ▼ arrows.'
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 tabular-nums">
              <button
                type="button"
                onClick={handleAutoPickBattingOrder}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs uppercase tracking-wider shadow active:scale-95 transition"
              >
                <Sparkles className="w-4 h-4" />
                Auto-Pick Batting Order
              </button>
              <div className="bg-slate-950 border border-amber-500/40 rounded-xl px-3 py-1.5 text-center">
                <div className="text-[9px] font-bold uppercase text-amber-400">Eff BAT OVR</div>
                <div className="font-mono text-xl font-extrabold text-white">{ratings.batting}</div>
              </div>
              <div className="bg-slate-950 border border-emerald-500/30 rounded-xl px-3 py-1.5 text-center">
                <div className="text-[9px] font-bold uppercase text-emerald-400">Overall XI</div>
                <div className="font-mono text-xl font-extrabold text-emerald-300">{ratings.overall}</div>
              </div>
            </div>
          </div>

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
                  onClick={() => handleTapBatterRow(idx)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && handleTapBatterRow(idx)}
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
                      {captainId === player.id && (
                        <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 shrink-0">
                          (C)
                        </span>
                      )}
                      <span
                        className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded border shrink-0 ${
                          player.battingHand === 'LHB'
                            ? 'bg-purple-500/20 text-purple-300 border-purple-400/40'
                            : 'bg-slate-800 text-slate-300 border-slate-700'
                        }`}
                      >
                        {player.battingHand || 'RHB'}
                      </span>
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
                      onClick={(e) => handleMoveBatterSlot(e, idx, idx - 1)}
                      className="min-w-[38px] min-h-[42px] flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-30 text-slate-200 active:scale-95 transition"
                      aria-label={`Move ${player.name} up`}
                    >
                      <ChevronUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === xiPlayers.length - 1}
                      onClick={(e) => handleMoveBatterSlot(e, idx, idx + 1)}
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

      {/* ==================== STEP 3: VERTICAL 20-OVER BOWLING PLAN ==================== */}
      {step === 3 && (
        <div className="space-y-4">
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                20-Over Bowling Order (Overs 1 – 20)
              </div>
              <p className="text-xs text-slate-300">
                {swapOverIndex !== null ? (
                  <span className="text-amber-300 font-bold">
                    Tap another over to swap with Over {swapOverIndex + 1}
                  </span>
                ) : (
                  'Tap two overs to swap, use ▲ / ▼ arrows, or pick inline from dropdown.'
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 tabular-nums">
              <button
                type="button"
                onClick={handleAutoPickBowlingPlan}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs uppercase tracking-wider shadow active:scale-95 transition"
              >
                <Sparkles className="w-4 h-4" />
                Auto-Pick Bowling Plan
              </button>
              <div className="bg-slate-950 border border-rose-500/35 rounded-xl px-3 py-1.5 text-center">
                <div className="text-[9px] font-bold uppercase text-rose-400">Eff BWL OVR</div>
                <div className="font-mono text-xl font-extrabold text-white">{ratings.bowling}</div>
              </div>
              <div className="bg-slate-950 border border-emerald-500/30 rounded-xl px-3 py-1.5 text-center">
                <div className="text-[9px] font-bold uppercase text-emerald-400">Overall XI</div>
                <div className="font-mono text-xl font-extrabold text-emerald-300">{ratings.overall}</div>
              </div>
            </div>
          </div>

          {(bowlingWarning || !bowlingValidation.valid) && (
            <div className="bg-rose-500/15 border border-rose-500/45 text-rose-200 px-4 py-2.5 rounded-2xl text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{bowlingWarning || bowlingValidation.reason}</span>
            </div>
          )}

          {/* Stacked Vertical Over Rows grouped by Phase */}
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
                    className="w-full px-4 py-3 flex items-center justify-between text-left"
                  >
                    <span className={`font-display text-base sm:text-lg font-bold uppercase tracking-wider ${group.headerColor}`}>
                      {group.title}
                    </span>
                    <span className="flex items-center gap-2 text-xs text-slate-400">
                      <span className="hidden sm:inline">Max 4 ov/bowler • No back-to-back</span>
                      {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </span>
                  </button>

                  {isOpen && (
                    <div className="px-3 pb-3 sm:px-4 sm:pb-4 space-y-2">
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
                        const isSelectedForSwap = swapOverIndex === overIdx;

                        return (
                          <div
                            key={overIdx}
                            onClick={() => handleTapOverRow(overIdx)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => e.key === 'Enter' && handleTapOverRow(overIdx)}
                            className={`min-h-[64px] flex flex-wrap sm:flex-nowrap items-center gap-2.5 sm:gap-3 p-2.5 sm:p-3 rounded-2xl border cursor-pointer transition bg-slate-900/90 ${
                              isSelectedForSwap
                                ? 'border-amber-400 bg-amber-500/15 ring-2 ring-amber-400/50'
                                : 'border-slate-800 hover:border-slate-600'
                            }`}
                          >
                            {/* Over Label + Fit Pill */}
                            <div className="shrink-0 flex flex-col items-center justify-center min-w-[78px] sm:min-w-[104px] px-2 py-1.5 rounded-xl bg-slate-950 border border-slate-800">
                              <span className="text-[11px] font-extrabold text-white tabular-nums">
                                Over {overIdx + 1}
                              </span>
                              {scaling && (
                                <span
                                  className={`text-[9px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded border mt-1 whitespace-nowrap ${
                                    scaling.match
                                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                                      : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                                  }`}
                                >
                                  {scaling.match ? '★ Specialist (+5%)' : 'Out of Phase (-12%)'}
                                </span>
                              )}
                            </div>

                            {bowler && <PlayerAvatar player={bowler} size="sm" />}

                            {/* Bowler Name + Quota + Inline Dropdown */}
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-bold text-white truncate">
                                  {bowler?.name || 'Unassigned'}
                                </span>
                                {bowler && captainId === bowler.id && (
                                  <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 shrink-0">
                                    (C)
                                  </span>
                                )}
                                {bowler && (bowler.role === 'BAT' || bowler.role === 'WK') && (
                                  <span className="text-[9px] font-extrabold uppercase tracking-wide px-1.5 py-0.5 rounded border bg-rose-500/20 border-rose-400/60 text-rose-200 shrink-0">
                                    PART-TIMER • HIGH RISK
                                  </span>
                                )}
                                {bowler && (
                                  <span
                                    className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded tabular-nums shrink-0 ${
                                      totalOvers >= 4
                                        ? 'bg-emerald-500/20 text-emerald-300'
                                        : 'bg-slate-800 text-slate-300'
                                    }`}
                                  >
                                    {totalOvers}/4 ov
                                  </span>
                                )}
                              </div>

                              <select
                                value={assignedId}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => handleInlineBowlerChange(e, overIdx)}
                                aria-label={`Bowler for Over ${overIdx + 1}`}
                                className="w-full sm:w-auto max-w-[230px] bg-slate-950 border border-slate-700 focus:border-amber-400 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-200 outline-none"
                              >
                                {bowlerCandidates.map((cand) => {
                                  const check = canAssignBowlerToOver(cand.id, overIdx);
                                  const isCurr = cand.id === assignedId;
                                  const candUsed = bowlingValidation.overCounts.get(cand.id) || 0;
                                  const isSpec = cand.bowlingPhase === group.key;
                                  return (
                                    <option
                                      key={cand.id}
                                      value={cand.id}
                                      disabled={!isCurr && !check.ok}
                                    >
                                      {cand.name} ({candUsed}/4){isSpec ? ' ★' : ''}
                                      {cand.role === 'BAT' || cand.role === 'WK'
                                        ? ' — PART-TIMER • HIGH RISK'
                                        : ''}
                                      {!isCurr && !check.ok ? ` — ${check.reason}` : ''}
                                    </option>
                                  );
                                })}
                              </select>
                            </div>

                            {/* ▲ / ▼ Swap Buttons */}
                            <div className="flex items-center gap-1 shrink-0 ml-auto">
                              {swapOverIndex !== null && !isSelectedForSwap && (
                                <span className="hidden md:inline-flex items-center gap-1 text-[10px] font-bold text-amber-300 px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 mr-1">
                                  <ArrowLeftRight className="w-3 h-3" /> Swap
                                </span>
                              )}
                              <button
                                type="button"
                                disabled={overIdx === 0}
                                onClick={(e) => handleMoveOverRow(e, overIdx, overIdx - 1)}
                                className="min-w-[38px] min-h-[42px] flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-30 text-slate-200 active:scale-95 transition"
                                aria-label={`Swap Over ${overIdx + 1} up`}
                              >
                                <ChevronUp className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                disabled={overIdx === 19}
                                onClick={(e) => handleMoveOverRow(e, overIdx, overIdx + 1)}
                                className="min-w-[38px] min-h-[42px] flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-30 text-slate-200 active:scale-95 transition"
                                aria-label={`Swap Over ${overIdx + 1} down`}
                              >
                                <ChevronDown className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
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
            <span>{t.xiLocked ? '✓ Locked' : 'Setting up...'}</span>
          </div>
        ))}
      </div>

      {/* Bottom Wizard Navigation Bar */}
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

      {/* Host Force Auto-Pick & Start Match Confirmation Modal */}
      {showForceConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setShowForceConfirm(false)}
        >
          <div
            className="w-full max-w-md bg-slate-950 border border-amber-500/40 rounded-3xl p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-widest text-amber-400">
                  Host Override
                </div>
                <h3 className="font-display text-2xl font-extrabold uppercase text-white">
                  Force Auto-Pick &amp; Start Match?
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowForceConfirm(false)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Any franchise that has not locked in yet ({totalTeams - lockedCount} remaining) will be
              assigned its optimal legal Playing XI, Batting Order, and 20-Over Bowling Plan, and
              the tournament will begin immediately.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowForceConfirm(false)}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 active:scale-95 transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowForceConfirm(false);
                  onForceStartLeague();
                }}
                className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold uppercase tracking-wider active:scale-95 transition"
              >
                Confirm &amp; Start
              </button>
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
