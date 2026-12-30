import { PITCH_META, VENUE_META, CONCRETE_VENUE_IDS } from '../constants.js';
import { getCommentary } from './commentary.js';
import { rankNextBowlers } from '../utils/matchupRanker.js';
import {
  getBattingPositionScaling,
  getBowlingPhaseScaling,
  getOverPhase,
  pickOptimalPlayingXI,
  pickOptimalBowlingPlan,
  pickDefaultCaptainId,
  pickDefaultImpactPlayerId,
  calculateXIRatings
} from '../utils/auctionRules.js';

export const DEW_FACTORS = ['NONE', 'MODERATE', 'HEAVY'];
export const PERSONALITY_TYPES = ['AGGRESSIVE', 'COOL', 'CALCULATED'];

export const CAPTAIN_AURA_META = {
  AGGRESSIVE: {
    personality: 'AGGRESSIVE',
    label: 'Powerplay Surge',
    short: 'PP Surge +4%',
    emoji: '🔥'
  },
  COOL: {
    personality: 'COOL',
    label: 'Collapse Shield',
    short: 'Collapse -50%',
    emoji: '❄️'
  },
  CALCULATED: {
    personality: 'CALCULATED',
    label: 'Tactical Edge',
    short: 'Matchup +10%',
    emoji: '🧠'
  }
};

const MATCHUP_BEATS = {
  AGGRESSIVE: 'CALCULATED',
  CALCULATED: 'COOL',
  COOL: 'AGGRESSIVE'
};

export function isNonBowlerPlayer(player) {
  const role = String(player?.role || 'BAT').toUpperCase();
  return role === 'BAT' || role === 'WK';
}

/**
 * Strict role-based effective bowling skill computation.
 * - BOWL: uses bowling rating (or overall if single rating exists) + phase/captain scaling.
 * - AR: uses bowling rating (or max(62, overall - 5) if single rating exists) + phase/captain scaling.
 * - BAT / WK (non-bowlers): NEVER inherits batting OVR; hard-capped at 32–38 (or max 52 for genuine part-timers).
 *   Strips all specialist phase and captain bowling bonuses.
 */
export function computeEffectiveBowlingSkill(player, overIdx = 0, options = {}) {
  const { isCaptain = false } = options || {};
  const role = String(player?.role || 'BAT').toUpperCase();
  const rawBowl = Number(player?.ratings?.bowling);
  const hasBowlRating = Number.isFinite(rawBowl) && rawBowl > 0;
  const ovr = Number(player?.ratings?.overall) || 65;

  if (role === 'BOWL') {
    const base = hasBowlRating ? rawBowl : ovr;
    const phaseScale = getBowlingPhaseScaling(player?.bowlingPhase, overIdx);
    return Math.round(base * phaseScale.multiplier * (isCaptain ? 1.04 : 1));
  }

  if (role === 'AR') {
    const base = hasBowlRating ? rawBowl : Math.max(62, ovr - 5);
    const phaseScale = getBowlingPhaseScaling(player?.bowlingPhase, overIdx);
    return Math.round(base * phaseScale.multiplier * (isCaptain ? 1.04 : 1));
  }

  // BAT / WK — pure emergency part-timer: NEVER use batting OVR, strip phase & captain bonuses
  const isGenuinePartTimer =
    Boolean(player?.isPartTimer) || (hasBowlRating && rawBowl >= 40);
  if (isGenuinePartTimer) {
    return Math.min(52, Math.max(32, Math.round(hasBowlRating ? rawBowl : 42)));
  }
  return Math.min(38, Math.max(32, Math.round(hasBowlRating ? rawBowl : 34)));
}

export function getMatchupResult(batterPers, bowlerPers) {
  const b = PERSONALITY_TYPES.includes(batterPers) ? batterPers : 'COOL';
  const bw = PERSONALITY_TYPES.includes(bowlerPers) ? bowlerPers : 'COOL';
  if (b === bw) {
    return { winner: 'NEUTRAL', label: `${b} vs ${bw} (Neutral)` };
  }
  if (MATCHUP_BEATS[b] === bw) {
    return { winner: 'BATTER', label: `${b} counters ${bw}` };
  }
  return { winner: 'BOWLER', label: `${bw} counters ${b}` };
}

const INNINGS2_CONDITION_LABELS = {
  HEAVY_DEW: 'Heavy Dew',
  MODERATE_DEW: 'Moderate Dew',
  SPIN_DETERIORATION: 'Spin Deterioration',
  CLEAR: 'Clear Conditions'
};

export function mapDewFromCondition(cond) {
  if (cond === 'HEAVY_DEW') return 'HEAVY';
  if (cond === 'MODERATE_DEW') return 'MODERATE';
  return 'NONE';
}

export function getEligibleBowlersForNextOver(matchState) {
  if (!matchState || matchState.status === 'FINISHED') return [];
  const innIdx = matchState.currentInnings === 1 ? 0 : 1;
  const inn = matchState.innings[innIdx];
  const bowlingTeam =
    innIdx === 0 ? matchState.bowlingFirstTeam : matchState.battingFirstTeam;
  const overIdx = inn.oversCompleted;
  if (overIdx >= 20) return [];

  const prevBowlerId =
    inn.overHistory.length > 0 ? inn.overHistory[inn.overHistory.length - 1].bowlerId : null;
  const plannedBowlerId = bowlingTeam.bowlingOverDetails[overIdx]?.bowlerId || null;
  const striker = inn.batters[inn.strikerIdx] || null;

  const rawBowlers = bowlingTeam.xi.map((p) => {
    const stat = inn.bowlersMap.get(p.id);
    const balls = stat?.balls || 0;
    return {
      id: p.id,
      name: p.name,
      role: p.role,
      imageUrl: p.imageUrl ?? null,
      bowlingPhase: p.bowlingPhase || null,
      bowlingType: p.bowlingType || null,
      personality: p.personality || 'COOL',
      bowlingRating: p.ratings?.bowling || 50,
      balls,
      oversBowled: Math.floor(balls / 6),
      isPlanned: p.id === plannedBowlerId
    };
  });

  const ranked = rankNextBowlers({
    bowlers: rawBowlers,
    currentBowlerId: prevBowlerId,
    striker,
    nextOverNumber: overIdx + 1,
    venue: { venueId: matchState.venueId, pitchType: matchState.pitchType },
    inningsNumber: innIdx + 1,
    captainPersonality: bowlingTeam.captainPersonality || 'COOL',
    dewFactor: matchState.dewFactor || 'NONE',
    ballChanged: Boolean(matchState.ballChanged)
  });

  return ranked.eligible;
}

export function queueNextBowler(matchState, teamId, bowlerId) {
  if (!matchState || matchState.status === 'FINISHED') {
    return { ok: false, error: 'No active match.' };
  }
  const innIdx = matchState.currentInnings === 1 ? 0 : 1;
  const inn = matchState.innings[innIdx];
  if (!inn || inn.completed) return { ok: false, error: 'Innings already complete.' };
  if (inn.bowlingTeamId !== teamId) {
    return { ok: false, error: 'Only the active bowling captain can queue the next bowler.' };
  }
  const bowlingTeam =
    innIdx === 0 ? matchState.bowlingFirstTeam : matchState.battingFirstTeam;
  const playerObj = bowlingTeam.xi.find((p) => p.id === bowlerId);
  if (!playerObj) return { ok: false, error: 'Bowler is not in your active bowling XI.' };

  const stat = inn.bowlersMap.get(bowlerId);
  const oversBowled = Math.floor((stat?.balls || 0) / 6);
  if (oversBowled >= 4) {
    return { ok: false, error: `${playerObj.name} has already bowled 4/4 overs.` };
  }
  const currentOverBowlerId =
    inn.overHistory.length > 0 ? inn.overHistory[inn.overHistory.length - 1].bowlerId : null;
  if (currentOverBowlerId && bowlerId === currentOverBowlerId) {
    return { ok: false, error: `${playerObj.name} just bowled and cannot bowl consecutive overs.` };
  }

  matchState.queuedNextBowlerId = bowlerId;
  return { ok: true, bowlerId, bowlerName: playerObj.name };
}

export function queueNextBatter(matchState, teamId, batterId) {
  if (!matchState || matchState.status === 'FINISHED') {
    return { ok: false, error: 'No active match.' };
  }
  const innIdx = matchState.currentInnings === 1 ? 0 : 1;
  const inn = matchState.innings[innIdx];
  if (!inn || inn.completed) return { ok: false, error: 'Innings already complete.' };
  if (inn.battingTeamId !== teamId) {
    return { ok: false, error: 'Only the active batting captain can pin the next batter.' };
  }
  const idx = inn.batters.findIndex((b) => b.id === batterId);
  if (idx < 0) return { ok: false, error: 'Batter is not in your active batting XI.' };
  const bat = inn.batters[idx];
  if (bat.isOut || idx === inn.strikerIdx || idx === inn.nonStrikerIdx) {
    return { ok: false, error: `${bat.name} is not available in the dugout.` };
  }

  matchState.queuedNextBatterId = batterId;
  return { ok: true, batterId, batterName: bat.name };
}

export function triggerLiveImpactSub(matchState, teamId, subInPlayerId, subOutPlayerId) {
  if (!matchState || matchState.status === 'FINISHED') {
    return { ok: false, error: 'No active match.' };
  }
  const innIdx = matchState.currentInnings === 1 ? 0 : 1;
  const inn = matchState.innings[innIdx];
  const isBatting = inn.battingTeamId === teamId;
  const isBowling = inn.bowlingTeamId === teamId;
  if (!isBatting && !isBowling) {
    return { ok: false, error: 'Only playing captains can activate an Impact Sub.' };
  }
  const team =
    matchState.battingFirstTeam.teamId === teamId
      ? matchState.battingFirstTeam
      : matchState.bowlingFirstTeam;
  if (team.impactUsed) {
    return { ok: false, error: 'Your team has already used its Impact Sub.' };
  }
  const imp = team.impactPlayer;
  if (!imp || (subInPlayerId && imp.id !== subInPlayerId)) {
    return { ok: false, error: 'Invalid Impact Sub player selected.' };
  }
  const xiOverseas = team.xi.filter((p) => p.isOverseas).length;
  const playerOut =
    team.xi.find((p) => p.id === subOutPlayerId && p.id !== team.captainId) ||
    team.xi.find((p) => p.id !== team.captainId);
  if (!playerOut) return { ok: false, error: 'No eligible player to substitute out.' };
  const resultingOverseas = xiOverseas - (playerOut.isOverseas ? 1 : 0) + (imp.isOverseas ? 1 : 0);
  if (resultingOverseas > 4) {
    return { ok: false, error: 'Max 4 overseas players allowed in active XI.' };
  }

  team.impactUsed = true;
  const subRecord = {
    id: `live-imp-${team.teamId}-${Date.now()}`,
    teamId: team.teamId,
    teamName: team.teamName,
    playerIn: imp.name,
    playerOut: playerOut.name,
    role: isBowling ? 'BOWLING' : 'BATTING'
  };
  if (!Array.isArray(matchState.impactSubs)) matchState.impactSubs = [];
  matchState.impactSubs.push(subRecord);

  // Add to active bowling XI immediately if bowling, or replace a dugout batter if batting
  if (isBowling) {
    const outIdx = team.xi.findIndex((p) => p.id === playerOut.id);
    if (outIdx >= 0) team.xi[outIdx] = { ...imp, isCaptain: false, isImpactPlayer: true };
    else team.xi.push({ ...imp, isCaptain: false, isImpactPlayer: true });
    // Also inject into upcoming legal over slot
    const nextIdx = inn.oversCompleted;
    if (nextIdx < 20) {
      const phaseScale = getBowlingPhaseScaling(imp.bowlingPhase, nextIdx);
      team.bowlingOverDetails[nextIdx] = {
        overIdx: nextIdx,
        phase: phaseScale.overPhase,
        bowlerId: imp.id,
        bowler: { ...imp, isCaptain: false, isImpactPlayer: true },
        phaseMatch: isNonBowlerPlayer(imp) ? false : phaseScale.match,
        effectiveBowling: computeEffectiveBowlingSkill(imp, nextIdx, { isCaptain: false })
      };
    }
  } else {
    const outBatIdx = inn.batters.findIndex(
      (b, idx) =>
        b.id === playerOut.id &&
        !b.isOut &&
        idx !== inn.strikerIdx &&
        idx !== inn.nonStrikerIdx
    );
    const subBatEntry = {
      id: imp.id,
      name: imp.name,
      role: imp.role,
      imageUrl: imp.imageUrl ?? null,
      preferredPosition: imp.preferredPosition,
      battingHand: imp.battingHand || 'RHB',
      personality: imp.personality || 'COOL',
      baseBatting: imp.ratings?.batting ?? 70,
      isCaptain: false,
      isImpactPlayer: true,
      positionPct: 100,
      effectiveBatting: imp.ratings?.batting ?? 70,
      slot: outBatIdx >= 0 ? outBatIdx + 1 : inn.batters.length + 1,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      consecutiveBoundaries: 0,
      consecutiveDots: 0,
      hotStreakBalls: 0,
      isOut: false,
      dismissalText: 'not out'
    };
    if (outBatIdx >= 0) {
      inn.batters[outBatIdx] = subBatEntry;
    } else {
      inn.batters.push(subBatEntry);
    }
  }

  return { ok: true, sub: subRecord };
}

function bringNextBatterToCrease(matchState, inn) {
  if (inn.wickets >= 10) return;
  if (matchState.queuedNextBatterId) {
    const qIdx = inn.batters.findIndex(
      (b, idx) =>
        b.id === matchState.queuedNextBatterId &&
        !b.isOut &&
        idx !== inn.strikerIdx &&
        idx !== inn.nonStrikerIdx
    );
    matchState.queuedNextBatterId = null;
    if (qIdx >= 0) {
      // Swap queued batter cleanly into nextBatterIdx so ordering stays consistent
      if (inn.nextBatterIdx < inn.batters.length && qIdx !== inn.nextBatterIdx) {
        const tmp = inn.batters[inn.nextBatterIdx];
        inn.batters[inn.nextBatterIdx] = inn.batters[qIdx];
        inn.batters[qIdx] = tmp;
        inn.strikerIdx = inn.nextBatterIdx;
        inn.nextBatterIdx += 1;
        return;
      }
      inn.strikerIdx = qIdx;
      return;
    }
  }
  if (inn.nextBatterIdx < inn.batters.length) {
    inn.strikerIdx = inn.nextBatterIdx;
    inn.nextBatterIdx += 1;
  }
}

export function setNextOverBowler(matchState, bowlerId) {
  if (!matchState || matchState.status === 'FINISHED') {
    return { ok: false, error: 'No active match.' };
  }
  const innIdx = matchState.currentInnings === 1 ? 0 : 1;
  const inn = matchState.innings[innIdx];
  const bowlingTeam =
    innIdx === 0 ? matchState.bowlingFirstTeam : matchState.battingFirstTeam;
  const overIdx = inn.oversCompleted;
  if (overIdx >= 20) return { ok: false, error: 'Innings already complete.' };

  const eligible = getEligibleBowlersForNextOver(matchState);
  const picked = eligible.find((b) => b.id === bowlerId);
  if (!picked) {
    return { ok: false, error: 'Bowler is not eligible (max 4 overs or bowled previous over).' };
  }

  const playerObj = bowlingTeam.xi.find((p) => p.id === bowlerId);
  if (!playerObj) return { ok: false, error: 'Bowler not found in Playing XI.' };

  const phaseScale = getBowlingPhaseScaling(playerObj.bowlingPhase, overIdx);
  const isCaptain = playerObj.id === bowlingTeam.captainId;
  bowlingTeam.bowlingOverDetails[overIdx] = {
    overIdx,
    phase: phaseScale.overPhase,
    bowlerId: playerObj.id,
    bowler: { ...playerObj, isCaptain, isImpactPlayer: false },
    phaseMatch: isNonBowlerPlayer(playerObj) ? false : phaseScale.match,
    effectiveBowling: computeEffectiveBowlingSkill(playerObj, overIdx, { isCaptain })
  };
  return { ok: true, bowlerName: playerObj.name, overNumber: overIdx + 1 };
}

export function applyTossDecision(matchState, decision) {
  const dec = String(decision || 'BAT').toUpperCase() === 'BOWL' ? 'BOWL' : 'BAT';
  const winnerId = matchState.toss?.winnerId || matchState.battingFirstTeam.teamId;
  const teamA = matchState.battingFirstTeam;
  const teamB = matchState.bowlingFirstTeam;
  const winner = teamA.teamId === winnerId ? teamA : teamB;
  const loser = winner.teamId === teamA.teamId ? teamB : teamA;

  const newBatFirst = dec === 'BAT' ? winner : loser;
  const newBowlFirst = dec === 'BAT' ? loser : winner;

  matchState.battingFirstTeam = newBatFirst;
  matchState.bowlingFirstTeam = newBowlFirst;
  matchState.innings = [
    createInningsState(newBatFirst, newBowlFirst),
    createInningsState(newBowlFirst, newBatFirst)
  ];
  matchState.currentInnings = 1;
  matchState.toss = {
    ...matchState.toss,
    decision: dec,
    battingFirstId: newBatFirst.teamId,
    bowlingFirstId: newBowlFirst.teamId,
    bannerText: `${winner.teamName} won the toss and elected to ${dec.toLowerCase()} first`
  };
  matchState.winProb = calculateWinProbability(matchState);
  return matchState;
}

const PITCH_PAR = {
  FLAT: 208,
  BATTING: 204,
  BALANCED: 185,
  PACE: 175,
  SPIN: 160
};

export function resolveMatchVenue(roomVenueOrPitch = 'RANDOM') {
  if (roomVenueOrPitch && VENUE_META[roomVenueOrPitch] && roomVenueOrPitch !== 'RANDOM') {
    const v = VENUE_META[roomVenueOrPitch];
    return {
      venueId: v.id,
      venueName: v.name,
      venueShortName: v.shortName,
      venueNotes: v.notes,
      pitchType: v.pitchType,
      defaultDew: v.defaultDew,
      par: v.par
    };
  }
  if (
    roomVenueOrPitch &&
    roomVenueOrPitch !== 'RANDOM' &&
    PITCH_PAR[roomVenueOrPitch]
  ) {
    const defaultDew =
      roomVenueOrPitch === 'PACE' ? 'HEAVY' : roomVenueOrPitch === 'SPIN' ? 'NONE' : 'MODERATE';
    return {
      venueId: null,
      venueName: PITCH_META[roomVenueOrPitch]?.label || roomVenueOrPitch,
      venueShortName: PITCH_META[roomVenueOrPitch]?.short || roomVenueOrPitch,
      venueNotes: PITCH_META[roomVenueOrPitch]?.description || '',
      pitchType: roomVenueOrPitch,
      defaultDew,
      par: PITCH_META[roomVenueOrPitch]?.par || `${PITCH_PAR[roomVenueOrPitch]} Par`
    };
  }
  const pickedId = CONCRETE_VENUE_IDS[Math.floor(Math.random() * CONCRETE_VENUE_IDS.length)];
  const v = VENUE_META[pickedId];
  return {
    venueId: v.id,
    venueName: v.name,
    venueShortName: v.shortName,
    venueNotes: v.notes,
    pitchType: v.pitchType,
    defaultDew: v.defaultDew,
    par: v.par
  };
}

export function resolveMatchPitch(roomPitchType = 'RANDOM') {
  return resolveMatchVenue(roomPitchType).pitchType;
}

export function prepareTeamForMatch(team) {
  const safeSquad = Array.isArray(team?.squad) ? team.squad.filter(Boolean) : [];
  const normalizedSquad = safeSquad.map((p, idx) => ({
    ...p,
    id: p.id || `fallback-${team?.id || 't'}-${idx}`,
    name: p.name || `Player ${idx + 1}`,
    role: p.role || 'BAT',
    ratings: {
      batting: Number(p.ratings?.batting) || 65,
      bowling: Number(p.ratings?.bowling) || 40,
      overall: Number(p.ratings?.overall) || 65
    }
  }));
  const squadMap = new Map(normalizedSquad.map((p) => [p.id, p]));
  const rawXiIds =
    Array.isArray(team?.battingOrder) && team.battingOrder.length > 0
      ? team.battingOrder
      : Array.isArray(team?.playingXI) && team.playingXI.length > 0
      ? team.playingXI
      : pickOptimalPlayingXI(normalizedSquad);

  let xi = rawXiIds.map((id) => squadMap.get(id)).filter(Boolean);
  if (xi.length === 0 && normalizedSquad.length > 0) {
    xi = normalizedSquad.slice(0, 11);
  }
  const xiSet = new Set(xi.map((p) => p.id));
  const rawPlan =
    Array.isArray(team?.bowlingPlan) && team.bowlingPlan.length === 20
      ? team.bowlingPlan
      : pickOptimalBowlingPlan(xi);
  const plan =
    Array.isArray(rawPlan) && rawPlan.length === 20
      ? rawPlan
      : Array.from({ length: 20 }, (_, i) => xi[i % Math.max(1, xi.length)]?.id).filter(Boolean);

  const captainId =
    team?.captainId && xiSet.has(team.captainId)
      ? team.captainId
      : pickDefaultCaptainId(xi);

  const impactCandidate = team?.impactPlayerId ? squadMap.get(team.impactPlayerId) : null;
  const xiOverseas = xi.filter((p) => p.isOverseas).length;
  const impactPlayer =
    impactCandidate &&
    !xiSet.has(impactCandidate.id) &&
    xiOverseas + (impactCandidate.isOverseas ? 1 : 0) <= 4
      ? impactCandidate
      : (() => {
          const fallbackId = pickDefaultImpactPlayerId(normalizedSquad, xi.map((p) => p.id));
          return fallbackId ? squadMap.get(fallbackId) || null : null;
        })();

  const ratings = calculateXIRatings(xi, plan);

  const battingLineup = xi.map((p, slotIdx) => {
    const posScale = getBattingPositionScaling(p.preferredPosition, slotIdx);
    const isCaptain = p.id === captainId;
    // Captain gets +4% Effective Batting OVR boost
    const effectiveBatting = Math.round(
      p.ratings.batting * posScale.multiplier * (isCaptain ? 1.04 : 1)
    );
    return {
      ...p,
      slotIdx,
      isCaptain,
      isImpactPlayer: false,
      positionPct: posScale.pct,
      effectiveBatting
    };
  });

  const xiMap = new Map(xi.map((p) => [p.id, p]));
  const bowlingOverDetails = plan.map((bowlerId, overIdx) => {
    const p = xiMap.get(bowlerId) || xi[0];
    const phaseScale = getBowlingPhaseScaling(p?.bowlingPhase, overIdx);
    const isCaptain = p?.id === captainId;
    const nonBowler = isNonBowlerPlayer(p);
    return {
      overIdx,
      phase: phaseScale.overPhase,
      bowlerId: p?.id || bowlerId,
      bowler: p ? { ...p, isCaptain, isImpactPlayer: false } : p,
      phaseMatch: nonBowler ? false : phaseScale.match,
      effectiveBowling: computeEffectiveBowlingSkill(p, overIdx, { isCaptain })
    };
  });

  const captainObj = xiMap.get(captainId) || xi[0];
  const captainPersonality = captainObj?.personality || 'COOL';

  return {
    teamId: team?.id,
    teamName: team?.teamName || 'Team',
    color: team?.color || '#F59E0B',
    logo: team?.logo || null,
    isBot: Boolean(team?.isBot),
    captainId,
    captainPersonality,
    captainAura: CAPTAIN_AURA_META[captainPersonality] || CAPTAIN_AURA_META.COOL,
    impactPlayer,
    impactUsed: false,
    xi,
    battingLineup,
    bowlingPlan: plan,
    bowlingOverDetails,
    ratings
  };
}

export function rollInnings2Condition(pitchType, forced = null) {
  if (forced && INNINGS2_CONDITION_LABELS[forced]) return forced;
  if (forced === 'HEAVY') return 'HEAVY_DEW';
  if (forced === 'MODERATE') return 'MODERATE_DEW';
  if (forced === 'NONE') return 'CLEAR';
  if (pitchType === 'SPIN') {
    const r = Math.random();
    if (r < 0.5) return 'SPIN_DETERIORATION';
    if (r < 0.72) return 'MODERATE_DEW';
    return 'CLEAR';
  }
  const r = Math.random();
  if (r < 0.38) return 'HEAVY_DEW';
  if (r < 0.68) return 'MODERATE_DEW';
  return 'CLEAR';
}

export function applyMatchTeamTactics(matchState, teamId, rawTeam) {
  if (!matchState || !rawTeam) return { ok: false, error: 'Invalid match or team.' };
  const prepared = prepareTeamForMatch(rawTeam);
  if (matchState.battingFirstTeam.teamId === teamId) {
    matchState.battingFirstTeam = prepared;
  } else if (matchState.bowlingFirstTeam.teamId === teamId) {
    matchState.bowlingFirstTeam = prepared;
  } else {
    return { ok: false, error: 'Team is not part of this match.' };
  }
  matchState.innings = [
    createInningsState(matchState.battingFirstTeam, matchState.bowlingFirstTeam),
    createInningsState(matchState.bowlingFirstTeam, matchState.battingFirstTeam)
  ];
  matchState.winProb = calculateWinProbability(matchState);
  return { ok: true };
}

export function triggerStrategicTimeout(matchState, teamId) {
  if (!matchState || matchState.status === 'FINISHED') {
    return { ok: false, error: 'No active match.' };
  }
  const innIdx = matchState.currentInnings === 1 ? 0 : 1;
  const inn = matchState.innings[innIdx];
  if (!inn || inn.completed) return { ok: false, error: 'Innings already completed.' };

  const isBatting = inn.battingTeamId === teamId;
  const isBowling = inn.bowlingTeamId === teamId;
  if (!isBatting && !isBowling) {
    return { ok: false, error: 'Only playing captains can call a Strategic Timeout.' };
  }

  const sideKey = isBatting ? 'batting' : 'bowling';
  if (!inn.timeoutsRemaining) inn.timeoutsRemaining = { batting: 1, bowling: 1 };
  if ((inn.timeoutsRemaining[sideKey] ?? 0) <= 0) {
    return { ok: false, error: 'Your team has already used its Strategic Timeout this innings.' };
  }

  inn.timeoutsRemaining[sideKey] = 0;
  const clearedEffects = [];

  // Extinguish any active opponent MOMENTUM_SURGE (ON FIRE) immediately
  if (isBatting) {
    for (const bs of inn.bowlersMap.values()) {
      if (bs.hotStreakBalls > 0) {
        clearedEffects.push(`Extinguished ${bs.name}'s 🔥 ON FIRE spell`);
        bs.hotStreakBalls = 0;
      }
    }
    const striker = inn.batters[inn.strikerIdx];
    if (striker && striker.consecutiveDots >= 3) {
      clearedEffects.push(`Cleared ${striker.name}'s FRUSTRATED pressure`);
      striker.consecutiveDots = 0;
    }
  } else {
    for (const bat of inn.batters) {
      if (bat.hotStreakBalls > 0) {
        clearedEffects.push(`Extinguished ${bat.name}'s 🔥 ON FIRE streak`);
        bat.hotStreakBalls = 0;
      }
    }
  }

  const callerName = isBatting ? inn.battingTeamName : inn.bowlingTeamName;
  matchState.timeout = {
    teamId,
    teamName: callerName,
    side: sideKey,
    clearedEffects,
    readyTeamIds: []
  };
  matchState.pendingTimeoutTeamId = null;
  return { ok: true, timeout: matchState.timeout };
}

export function performToss(
  team1Prepared,
  team2Prepared,
  pitchType,
  forcedInnings2Condition = null,
  venue = null
) {
  const winner = Math.random() < 0.5 ? team1Prepared : team2Prepared;
  const loser = winner.teamId === team1Prepared.teamId ? team2Prepared : team1Prepared;

  let bowlFirstProb = 0.5;
  if (pitchType === 'BATTING') bowlFirstProb = 0.7;
  else if (pitchType === 'PACE') bowlFirstProb = 0.75;
  else if (pitchType === 'SPIN') bowlFirstProb = 0.3;

  const decision = Math.random() < bowlFirstProb ? 'BOWL' : 'BAT';
  const battingFirst = decision === 'BAT' ? winner : loser;
  const bowlingFirst = decision === 'BAT' ? loser : winner;
  const pitchLabel = venue?.venueName || PITCH_META[pitchType]?.label || pitchType;
  const innings2Condition =
    forcedInnings2Condition
      ? rollInnings2Condition(pitchType, forcedInnings2Condition)
      : venue?.defaultDew
      ? venue.defaultDew === 'HEAVY'
        ? 'HEAVY_DEW'
        : venue.defaultDew === 'MODERATE'
        ? 'MODERATE_DEW'
        : pitchType === 'SPIN'
        ? 'SPIN_DETERIORATION'
        : 'CLEAR'
      : rollInnings2Condition(pitchType, null);
  const innings2ConditionLabel = INNINGS2_CONDITION_LABELS[innings2Condition] || 'Clear Conditions';

  return {
    winnerId: winner.teamId,
    winnerName: winner.teamName,
    decision,
    battingFirstId: battingFirst.teamId,
    bowlingFirstId: bowlingFirst.teamId,
    pitchType,
    pitchLabel,
    innings2Condition,
    innings2ConditionLabel,
    bannerText: `${winner.teamName} won the toss & elected to ${decision.toLowerCase()} first • Pitch: ${pitchLabel}`
  };
}

const SHOT_ZONES = [
  { zone: 'STRAIGHT', min: 345, max: 360 },
  { zone: 'STRAIGHT', min: 0, max: 15 },
  { zone: 'COVER', min: 15, max: 75 },
  { zone: 'POINT', min: 75, max: 120 },
  { zone: 'THIRD_MAN', min: 120, max: 165 },
  { zone: 'FINE_LEG', min: 195, max: 240 },
  { zone: 'MIDWICKET', min: 240, max: 300 },
  { zone: 'LONG_ON', min: 300, max: 345 }
];

function zoneForAngle(angle) {
  const a = ((Math.round(angle) % 360) + 360) % 360;
  for (const z of SHOT_ZONES) {
    if (a >= z.min && a < z.max) return z.zone;
  }
  return 'LONG_ON';
}

export function computeWagonShot(battingHand = 'RHB', outcome = '1', seed = 0) {
  const runs = outcome === '6' ? 6 : outcome === '4' ? 4 : Number(outcome) || 0;
  if (runs <= 0) return null;

  // Deterministic pseudo-random from seed
  const h = Math.abs(Math.sin(seed * 12.9898 + 78.233) * 43758.5453) % 1;
  const h2 = Math.abs(Math.sin(seed * 93.9898 + 19.133) * 29481.2317) % 1;

  // RHB favored arc: cover (25-70) & midwicket/long-on (255-330); LHB mirrors across 0/180
  let rawAngle;
  if (h < 0.36) {
    rawAngle = 25 + h2 * 55; // cover / extra-cover
  } else if (h < 0.7) {
    rawAngle = 245 + h2 * 85; // midwicket / long-on
  } else if (h < 0.85) {
    rawAngle = 75 + h2 * 70; // point / third man
  } else {
    rawAngle = 195 + h2 * 50; // fine leg / square leg
  }

  const shotAngle =
    battingHand === 'LHB'
      ? Math.round((360 - rawAngle) % 360)
      : Math.round(rawAngle % 360);
  const shotZone = zoneForAngle(shotAngle);
  const shotDistance =
    runs === 6
      ? 1.0
      : runs === 4
      ? 0.94
      : Number((0.35 + h2 * 0.4).toFixed(2));

  return { shotAngle, shotZone, shotDistance };
}

function recordTurningPoint(matchState, tp) {
  if (!matchState) return;
  if (!Array.isArray(matchState.turningPoints)) matchState.turningPoints = [];
  matchState.turningPoints.push({
    id: `tp-${matchState.turningPoints.length + 1}-${tp.overBall || 'ov'}`,
    ...tp
  });
}

export function getTopTurningPoints(matchState, limit = 4) {
  const list = matchState?.turningPoints || [];
  return [...list]
    .sort((a, b) => (b.impact || 0) - (a.impact || 0))
    .slice(0, limit);
}

export function buildUltraEdgeWaveform(hasSpike = false, length = 32) {
  const spikePattern = [46, -42, 34, -22, 11, -5];
  const mid = Math.floor(length * 0.56);
  const pts = [];
  for (let i = 0; i < length; i++) {
    if (hasSpike && i >= mid && i < mid + spikePattern.length) {
      pts.push(spikePattern[i - mid]);
    } else {
      const ripple = Math.round(Math.sin(i * 1.9) * 2);
      pts.push(ripple);
    }
  }
  return pts;
}

export function buildInteractiveDrsTruth({
  reviewType,
  onFieldDecision,
  batter,
  bowler,
  overBall,
  inningsNo,
  battingTeamId,
  battingTeamName,
  bowlingTeamId,
  bowlingTeamName
}) {
  const roll = Math.random();
  let finalVerdict;
  let reviewOutcome;
  if (onFieldDecision === 'OUT') {
    if (roll < 0.34) {
      finalVerdict = 'NOT_OUT';
      reviewOutcome = 'OVERTURNED';
    } else if (roll < 0.56) {
      finalVerdict = 'UMPIRES_CALL';
      reviewOutcome = 'UMPIRES_CALL';
    } else {
      finalVerdict = 'OUT';
      reviewOutcome = 'UPHELD';
    }
  } else {
    // NOT_OUT close appeal reviewed by bowling captain
    if (roll < 0.28) {
      finalVerdict = 'OUT';
      reviewOutcome = 'OVERTURNED';
    } else if (roll < 0.5) {
      finalVerdict = 'UMPIRES_CALL';
      reviewOutcome = 'UMPIRES_CALL';
    } else {
      finalVerdict = 'NOT_OUT';
      reviewOutcome = 'UPHELD';
    }
  }

  let pitching = null;
  let impact = null;
  let wickets = null;
  let trajectory = null;
  let ultraEdgeSpike = false;
  let waveform = null;

  if (reviewType === 'LBW') {
    pitching =
      finalVerdict === 'NOT_OUT' && Math.random() < 0.35 ? 'OUTSIDE_LEG' : 'IN_LINE';
    impact =
      finalVerdict === 'UMPIRES_CALL'
        ? Math.random() < 0.5
          ? 'UMPIRES_CALL'
          : 'IN_LINE'
        : finalVerdict === 'NOT_OUT' && pitching === 'IN_LINE' && Math.random() < 0.3
        ? 'OUTSIDE'
        : 'IN_LINE';
    wickets =
      finalVerdict === 'OUT'
        ? 'HITTING'
        : finalVerdict === 'UMPIRES_CALL'
        ? 'UMPIRES_CALL'
        : 'MISSING';
    trajectory = {
      startX: 18,
      startY: 44,
      bounceX: 116,
      bounceY: 82,
      impactX: 162,
      impactY: 66,
      endX: wickets === 'MISSING' ? 290 : wickets === 'UMPIRES_CALL' ? 255 : 244,
      endY: wickets === 'MISSING' ? 20 : wickets === 'UMPIRES_CALL' ? 50 : 66
    };
  } else {
    ultraEdgeSpike = finalVerdict === 'OUT';
    waveform = buildUltraEdgeWaveform(ultraEdgeSpike);
  }

  const isSpinBowler = isSpinner(bowler);
  const speedKmh = Number(
    (isSpinBowler ? 84 + Math.random() * 11 : 131 + Math.random() * 16).toFixed(1)
  );
  const seamDeg = Number((isSpinBowler ? 1.8 + Math.random() * 2.1 : 0.4 + Math.random() * 1.4).toFixed(1));
  const ultraPts = buildUltraEdgeWaveform(reviewType === 'CAUGHT_BEHIND' ? ultraEdgeSpike : false, 32);
  if (reviewType !== 'LBW') {
    waveform = ultraPts;
  }

  // Review retention: OVERTURNED -> keep; UMPIRES_CALL -> keep; UPHELD -> deduct 1
  const affectedSide = onFieldDecision === 'OUT' ? 'batting' : 'bowling';
  const affectedTeamId = onFieldDecision === 'OUT' ? battingTeamId : bowlingTeamId;
  const affectedTeamName = onFieldDecision === 'OUT' ? battingTeamName : bowlingTeamName;
  const reviewRetained = reviewOutcome !== 'UPHELD';

  return {
    id: `drs-${inningsNo}-${overBall}-${Math.random().toString(36).slice(2, 6)}`,
    reviewType,
    onFieldDecision,
    finalVerdict,
    verdict: finalVerdict,
    reviewOutcome,
    speedKmh,
    seamDeg,
    lbw: {
      pitching: pitching || 'IN_LINE',
      impact: impact || 'IN_LINE',
      wickets: wickets || 'HITTING'
    },
    ultraEdge: {
      spikeDetected: Boolean(ultraEdgeSpike),
      waveform: ultraPts
    },
    pitching,
    impact,
    wickets,
    trajectory,
    ultraEdgeSpike,
    waveform: ultraPts,
    overBall,
    inningsNo,
    batterId: batter.id,
    batterName: batter.name,
    bowlerId: bowler.id,
    bowlerName: bowler.name,
    battingTeamId,
    battingTeamName,
    bowlingTeamId,
    bowlingTeamName,
    affectedSide,
    affectedTeamId,
    affectedTeamName,
    reviewingTeamName: affectedTeamName,
    retainReview: reviewRetained,
    reviewRetained
  };
}

export function resolvePendingDrs(matchState, takeReview = false) {
  const pending = matchState?.pendingDrs;
  if (!pending) return { ok: false, error: 'No pending DRS prompt.' };

  const innIdx = matchState.currentInnings === 1 ? 0 : 1;
  const inn = matchState.innings[innIdx];
  const truth = pending.truth;

  if (!takeReview) {
    matchState.pendingDrs = null;
    matchState.drsPromptEndsAt = null;
    matchState.drsRevealEndsAt = null;
    matchState.drsReveal = null;
    matchState.status = 'LIVE';
    return {
      ok: true,
      reviewed: false,
      overturned: false,
      drs: null
    };
  }

  // Review taken! Apply exact retention rule
  const side = truth.affectedSide;
  if (!truth.retainReview) {
    inn.drsReviewsLeft[side] = Math.max(0, (inn.drsReviewsLeft[side] ?? 1) - 1);
  }
  const reviewsRemaining = inn.drsReviewsLeft[side];

  let overturned = false;
  if (truth.reviewOutcome === 'OVERTURNED') {
    overturned = true;
    const batter = inn.batters.find((b) => b.id === truth.batterId);
    const bowlerStat = inn.bowlersMap.get(truth.bowlerId);
    if (truth.onFieldDecision === 'OUT' && truth.finalVerdict === 'NOT_OUT') {
      // Restore dismissed batter cleanly
      if (batter) {
        batter.isOut = false;
        batter.dismissalText = 'not out';
        const batIdx = inn.batters.indexOf(batter);
        if (batIdx >= 0) {
          inn.strikerIdx = batIdx;
          if (inn.nextBatterIdx > batIdx + 1) inn.nextBatterIdx -= 1;
        }
      }
      if (inn.wickets > 0) inn.wickets -= 1;
      if (bowlerStat && bowlerStat.wickets > 0) bowlerStat.wickets -= 1;
      if (inn.consecutiveWickets > 0) inn.consecutiveWickets -= 1;
    } else if (truth.onFieldDecision === 'NOT_OUT' && truth.finalVerdict === 'OUT') {
      // Overturn close appeal to OUT atomically!
      if (batter && !batter.isOut) {
        batter.isOut = true;
        batter.dismissalText =
          truth.reviewType === 'LBW'
            ? `lbw b ${truth.bowlerName}`
            : `c † wk b ${truth.bowlerName}`;
        inn.wickets += 1;
        if (bowlerStat) bowlerStat.wickets += 1;
        inn.consecutiveWickets = (inn.consecutiveWickets || 0) + 1;
        if (inn.wickets < 10) {
          bringNextBatterToCrease(matchState, inn);
        }
      }
    }

    recordTurningPoint(matchState, {
      impact: 94,
      type: 'DRS_OVERTURN',
      inningsNo: truth.inningsNo,
      overBall: truth.overBall,
      title: `DRS Overturned! ${truth.batterName}`,
      detail: `${truth.affectedTeamName} review flipped ${truth.onFieldDecision.replace('_', ' ')} → ${truth.finalVerdict.replace('_', ' ')}`
    });
  }

  const reviewingTeamColor =
    truth.affectedTeamId === inn.battingTeamId
      ? inn.battingTeamColor
      : inn.bowlingTeamColor;
  const drsRevealEndsAt = Date.now() + 5000;
  const revealPayload = {
    ...truth,
    drsActive: true,
    drsRevealEndsAt,
    revealDurationMs: 5000,
    reviewingTeamName: truth.reviewingTeamName || truth.affectedTeamName,
    reviewingTeamColor: reviewingTeamColor || '#22d3ee',
    reviewsRemainingAfter: reviewsRemaining,
    reviewsRemaining,
    reviewRetained: Boolean(truth.reviewRetained)
  };

  matchState.pendingDrs = null;
  matchState.drsPromptEndsAt = null;
  matchState.drsReveal = revealPayload;
  matchState.drsRevealEndsAt = revealPayload.drsRevealEndsAt;
  matchState.status = 'DRS_REVEAL';

  return {
    ok: true,
    reviewed: true,
    overturned,
    drs: revealPayload,
    revealDurationMs: 5000,
    drsRevealEndsAt: revealPayload.drsRevealEndsAt
  };
}

function createInningsState(battingTeam, bowlingTeam) {
  const batters = battingTeam.battingLineup.map((p, idx) => ({
    id: p.id,
    name: p.name,
    role: p.role,
    imageUrl: p.imageUrl ?? null,
    preferredPosition: p.preferredPosition,
    battingHand: p.battingHand || 'RHB',
    personality: p.personality || 'COOL',
    baseBatting: p.ratings?.batting ?? 55,
    isCaptain: Boolean(p.isCaptain),
    isImpactPlayer: Boolean(p.isImpactPlayer),
    positionPct: p.positionPct,
    effectiveBatting: p.effectiveBatting,
    slot: idx + 1,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    consecutiveBoundaries: 0,
    consecutiveDots: 0,
    hotStreakBalls: 0,
    isOut: false,
    dismissalText: 'not out'
  }));

  return {
    battingTeamId: battingTeam.teamId,
    battingTeamName: battingTeam.teamName,
    battingTeamColor: battingTeam.color,
    battingTeamLogo: battingTeam.logo,
    bowlingTeamId: bowlingTeam.teamId,
    bowlingTeamName: bowlingTeam.teamName,
    bowlingTeamColor: bowlingTeam.color,
    bowlingTeamLogo: bowlingTeam.logo,
    runs: 0,
    wickets: 0,
    balls: 0,
    oversCompleted: 0,
    oversDisplay: '0.0',
    oversFloat: 0,
    strikerIdx: 0,
    nonStrikerIdx: batters.length > 1 ? 1 : 0,
    nextBatterIdx: 2,
    consecutiveWickets: 0,
    recentBallsWickets: [],
    battingClutchCount: 0,
    bowlingClutchCount: 0,
    drsReviewsLeft: { batting: 2, bowling: 2 },
    timeoutsRemaining: { batting: 1, bowling: 1 },
    batters,
    bowlersMap: new Map(),
    overHistory: [],
    wagonShots: [],
    completed: false
  };
}

function formatOvers(balls) {
  return `${Math.floor(balls / 6)}.${balls % 6}`;
}

function getOrCreateBowlerStat(inn, bowler) {
  if (!inn.bowlersMap.has(bowler.id)) {
    inn.bowlersMap.set(bowler.id, {
      id: bowler.id,
      name: bowler.name,
      role: bowler.role,
      imageUrl: bowler.imageUrl ?? null,
      bowlingPhase: bowler.bowlingPhase || null,
      bowlingType: bowler.bowlingType || null,
      personality: bowler.personality || 'COOL',
      isCaptain: Boolean(bowler.isCaptain),
      isImpactPlayer: Boolean(bowler.isImpactPlayer),
      balls: 0,
      runsConceded: 0,
      wickets: 0,
      maidens: 0,
      hotStreakBalls: 0,
      oversCompleted: 0,
      oversDisplay: '0.0',
      economy: 0
    });
  }
  return inn.bowlersMap.get(bowler.id);
}

function isPacer(player) {
  if (!player) return true;
  if (player.bowlingType === 'PACE') return true;
  if (player.bowlingType === 'SPIN') return false;
  if (player.bowlingPhase === 'MIDDLE' && (player.role === 'BOWL' || player.role === 'AR')) {
    return false;
  }
  return true;
}

function isSpinner(player) {
  if (!player) return false;
  if (player.bowlingType === 'SPIN') return true;
  if (player.bowlingType === 'PACE') return false;
  return Boolean(player.bowlingPhase === 'MIDDLE');
}

function simulateDelivery(batter, bowler, effectiveBowling, context) {
  const {
    overIdx,
    pitchType,
    venueId = null,
    inningsNo,
    wickets,
    ballsLeft,
    target,
    currentRuns,
    isLhbRhb = false,
    clutchMode = null,
    innings2Condition = 'CLEAR',
    ballChanged = false,
    wicketsInLast12Balls = 0,
    strikerBallsFaced = 0,
    strikerConsecutiveDots = 0,
    strikerHotStreakBalls = 0,
    bowlerHotStreakBalls = 0,
    bowlerOversCompleted = 0,
    battingCaptainPersonality = 'COOL',
    bowlingCaptainPersonality = 'COOL'
  } = context;
  const overPhase = getOverPhase(overIdx);
  const nonBowler = isNonBowlerPlayer(bowler);
  const tactics = context.tactics || {};
  const battingAggression = String(tactics.battingAggression || 'BALANCED').toUpperCase();
  const bowlingIntent = String(tactics.bowlingIntent || 'CONTAIN').toUpperCase();
  const batterPers = batter?.personality || 'COOL';
  const bowlerPers = bowler?.personality || 'COOL';
  const rrrNow = target !== null && ballsLeft > 0 ? ((target - currentRuns) * 6) / ballsLeft : null;
  const runsNeededNow = target !== null ? target - currentRuns : null;
  const isCollapse = wicketsInLast12Balls >= 2;
  const isTightChase = inningsNo === 2 && overIdx >= 15 && rrrNow !== null && rrrNow >= 10;
  const isTightDefense = inningsNo === 2 && overIdx >= 18 && runsNeededNow !== null && runsNeededNow <= 24;
  const isDeath = overIdx >= 15;
  const isPowerplay = overIdx < 6;
  const isPreferredSlot = Boolean(batter?.positionPct === 100);
  const isFinisherBatter = Boolean(
    batter?.preferredPosition === 'MIDDLE' ||
      String(batter?.battingStyle || '').toUpperCase() === 'FINISHER' ||
      (batter?.baseBatting ?? batter?.ratings?.batting ?? 0) >= 85
  );
  // Non-bowlers NEVER receive phase or pitch specialist bonuses
  const isMatchingPhaseOrPitch = !nonBowler && Boolean(
    (bowler?.bowlingPhase && bowler.bowlingPhase === overPhase) ||
      (pitchType === 'SPIN' && isSpinner(bowler)) ||
      (pitchType === 'PACE' && isPacer(bowler))
  );

  // Base T20 phase distribution (calibrated for ~175 par on BALANCED)
  let weights;
  if (overPhase === 'POWERPLAY') {
    weights = { '0': 0.34, '1': 0.27, '2': 0.08, '3': 0.01, '4': 0.17, '6': 0.08, W: 0.05 };
  } else if (overPhase === 'MIDDLE') {
    weights = { '0': 0.33, '1': 0.39, '2': 0.09, '3': 0.01, '4': 0.09, '6': 0.05, W: 0.04 };
  } else {
    weights = { '0': 0.25, '1': 0.27, '2': 0.1, '3': 0.01, '4': 0.16, '6': 0.13, W: 0.08 };
  }

  let adjustedBowl = nonBowler
    ? computeEffectiveBowlingSkill(bowler, overIdx, { isCaptain: false })
    : effectiveBowling;

  // Venue-specific modifiers (wired directly to explicit PACE / SPIN bowlingType; strip bowler perks for non-bowlers)
  if (venueId === 'WANKHEDE') {
    weights['4'] *= 1.06;
    weights['6'] *= 1.06;
    if (!nonBowler && overPhase === 'POWERPLAY' && isPacer(bowler)) {
      adjustedBowl += 4;
      weights.W *= 1.08;
      weights['0'] *= 1.06;
    }
  } else if (venueId === 'CHEPAUK') {
    weights['4'] *= 0.94;
    weights['6'] *= 0.94;
    if (!nonBowler && isSpinner(bowler)) {
      adjustedBowl += 5;
      weights.W *= 1.12;
      weights['0'] *= 1.12;
    }
  } else if (venueId === 'CHINNASWAMY') {
    weights['6'] *= 1.12;
    weights['4'] *= 1.06;
    weights['0'] *= 0.9;
    weights.W *= 0.9;
  } else if (venueId === 'EKANA') {
    weights['6'] *= 0.92;
    if (!nonBowler && isSpinner(bowler)) {
      adjustedBowl += 4;
      weights.W *= 1.09;
      weights['0'] *= 1.09;
    } else if (!nonBowler) {
      weights['0'] *= 1.05;
    }
  } else if (venueId === 'EDEN_GARDENS') {
    weights['4'] *= 1.02;
    weights['6'] *= 1.02;
  } else if (venueId === 'AHMEDABAD') {
    weights['2'] *= 1.06;
    weights['3'] *= 1.06;
  } else if (pitchType === 'BATTING' || pitchType === 'FLAT') {
    weights['4'] *= 1.19;
    weights['6'] *= 1.26;
    weights['1'] *= 1.05;
    weights['0'] *= 0.84;
    weights.W *= 0.78;
  } else if (pitchType === 'PACE') {
    if (!nonBowler && (overPhase === 'POWERPLAY' || overPhase === 'DEATH') && isPacer(bowler)) {
      adjustedBowl += 6;
      weights.W *= 1.25;
      weights['4'] *= 0.9;
      weights['6'] *= 0.88;
      weights['0'] *= 1.08;
    } else if (!nonBowler) {
      weights.W *= 1.08;
    }
  } else if (pitchType === 'SPIN') {
    if (!nonBowler && overPhase === 'MIDDLE' && isSpinner(bowler)) {
      adjustedBowl += 7;
      weights.W *= 1.24;
      weights['4'] *= 0.74;
      weights['6'] *= 0.72;
      weights['0'] *= 1.18;
    } else if (!nonBowler) {
      weights['4'] *= 0.84;
      weights['6'] *= 0.8;
      weights['0'] *= 1.12;
      weights.W *= 1.08;
    }
  }

  // Batter vs Bowler rating duel (+5% Effective Batting OVR on LHB–RHB pairs)
  const baseEffBat = batter?.effectiveBatting ?? 55;
  let effBat = isLhbRhb ? baseEffBat * 1.05 : baseEffBat;

  // 2nd-Innings Dew Factor & Spin Deterioration (halved after 10-over ball change)
  if (inningsNo === 2) {
    if (innings2Condition === 'SPIN_DETERIORATION') {
      if (!nonBowler && isSpinner(bowler)) {
        adjustedBowl *= 1.08;
        weights['4'] *= 0.9;
        weights['6'] *= 0.88;
        weights['0'] *= 1.1;
      } else if (!nonBowler) {
        weights['4'] *= 0.96;
        weights['6'] *= 0.95;
      }
    } else if (innings2Condition === 'MODERATE_DEW') {
      effBat *= 1.03;
      if (!nonBowler && isSpinner(bowler)) adjustedBowl *= 0.96;
    } else if (innings2Condition === 'HEAVY_DEW') {
      if (!ballChanged) {
        effBat *= 1.05;
        if (!nonBowler) adjustedBowl *= isSpinner(bowler) ? 0.92 : 0.96;
        weights['0'] *= 0.9;
        weights['4'] *= 1.06;
        weights['6'] *= 1.06;
      } else {
        effBat *= 1.02;
        if (!nonBowler) adjustedBowl *= isSpinner(bowler) ? 0.97 : 0.99;
      }
    }
  }

  // Smooth OVR skill-gap curve (no low clamp erasing non-bowler disparity!)
  const rawSkillDiff = (effBat - adjustedBowl) / 22;
  const skillDiff = nonBowler
    ? Math.max(-0.5, Math.min(2.6, rawSkillDiff))
    : Math.max(-1.6, Math.min(1.6, rawSkillDiff));
  weights['4'] *= 1 + skillDiff * 0.24;
  weights['6'] *= 1 + skillDiff * 0.28;
  weights['1'] *= Math.max(0.5, 1 + skillDiff * 0.06);
  weights['0'] *= Math.max(0.32, 1 - skillDiff * 0.14);
  weights.W *= Math.max(0.28, 1 - skillDiff * 0.24);

  // Live Batting Aggression & Bowling Intent (with 60% reduced wicket-risk penalty vs non-bowlers)
  const aggWicketScale = (rawMult) => (nonBowler ? 1 + (rawMult - 1) * 0.4 : rawMult);
  if (battingAggression === 'CONSERVATIVE') {
    weights.W *= 0.72;
    weights['4'] *= 0.75;
    weights['6'] *= 0.65;
    weights['0'] *= 1.18;
  } else if (battingAggression === 'ATTACKING') {
    weights.W *= aggWicketScale(1.25);
    weights['4'] *= 1.2;
    weights['6'] *= 1.28;
    weights['0'] *= 0.8;
  } else if (battingAggression === 'ALL_OUT') {
    weights.W *= aggWicketScale(1.48);
    weights['4'] *= 1.32;
    weights['6'] *= 1.5;
    weights['0'] *= 0.65;
  }

  if (bowlingIntent === 'DEATH_YORKERS') {
    if (nonBowler) {
      // Non-bowlers trying yorkers bowl failed full-tosses!
      weights['6'] *= 1.22;
      weights['4'] *= 1.12;
      weights['0'] *= 0.8;
    } else if (isDeath) {
      weights['6'] *= 0.78;
      weights.W *= 1.14;
      weights['0'] *= 1.14;
    }
  } else if (bowlingIntent === 'ATTACKING' && !nonBowler) {
    weights.W *= 1.12;
    weights['4'] *= 1.08;
    weights['6'] *= 1.08;
  }

  // === 3-PERSONALITY SYSTEM (Base Traits, Matchup Triangle, Signature Triggers, Captain Aura) ===
  const triggeredEffects = [];

  // A. Base Personality Traits (Strip all bowler perks for non-bowlers!)
  if (batterPers === 'AGGRESSIVE') {
    weights['4'] *= 1.14;
    weights['6'] *= 1.14;
    weights.W *= aggWicketScale(1.1);
  } else if (batterPers === 'COOL') {
    weights.W *= 0.88;
    if (isDeath || isTightChase) {
      weights['4'] *= 1.08;
      weights['6'] *= 1.08;
    }
  } else if (batterPers === 'CALCULATED') {
    const dotShift = weights['0'] * 0.18;
    weights['0'] -= dotShift;
    weights['1'] += dotShift * 0.72;
    weights['2'] += dotShift * 0.28;
    if (isPreferredSlot) {
      weights['4'] *= 1.06;
      weights['6'] *= 1.06;
    }
  }

  if (!nonBowler) {
    if (bowlerPers === 'AGGRESSIVE') {
      weights.W *= 1.14;
      weights['4'] *= 1.1;
      weights['6'] *= 1.1;
    } else if (bowlerPers === 'COOL') {
      weights['4'] *= 0.9;
      weights['6'] *= 0.9;
      weights['0'] *= 1.08;
      if (isDeath) {
        weights['0'] *= 1.08;
        weights['4'] *= 0.94;
        weights['6'] *= 0.94;
      }
    } else if (bowlerPers === 'CALCULATED') {
      weights['0'] *= 1.1;
      if (isMatchingPhaseOrPitch) {
        weights.W *= 1.08;
        weights['4'] *= 0.94;
        weights['6'] *= 0.94;
      }
    }
  }

  // B. Rock–Paper–Scissors Matchup Triangle + D. CALCULATED Captain Aura (+7% -> +10%)
  const matchup = getMatchupResult(batterPers, bowlerPers);
  const batGameRead = batterPers === 'CALCULATED' && strikerBallsFaced >= 6;
  const bowlGameRead = !nonBowler && bowlerPers === 'CALCULATED' && bowlerOversCompleted >= 1;

  if (matchup.winner === 'BATTER') {
    let adv = battingCaptainPersonality === 'CALCULATED' ? 0.1 : 0.07;
    if (bowlGameRead) adv *= 0.5;
    weights['4'] *= 1 + adv;
    weights['6'] *= 1 + adv;
    weights['1'] *= 1 + adv * 0.5;
  } else if (matchup.winner === 'BOWLER' && !nonBowler) {
    // Non-bowlers NEVER receive Matchup Triangle wicket/control boosts
    let adv = bowlingCaptainPersonality === 'CALCULATED' ? 0.1 : 0.07;
    if (batGameRead) adv *= 0.5;
    weights['0'] *= 1 + adv;
    weights.W *= 1 + adv;
    weights['4'] *= 1 - adv * 0.5;
    weights['6'] *= 1 - adv * 0.5;
  }

  // C. Live Signature Triggers
  if (batterPers === 'AGGRESSIVE' && strikerHotStreakBalls > 0) {
    weights['4'] *= 1.12;
    weights['6'] *= 1.12;
    weights['0'] *= 0.9;
    triggeredEffects.push({
      type: 'MOMENTUM_SURGE',
      playerName: batter?.name || 'Batter',
      personality: 'AGGRESSIVE',
      label: 'ON FIRE'
    });
  }
  if (batterPers === 'AGGRESSIVE' && strikerConsecutiveDots >= 3 && !nonBowler) {
    weights.W *= 1.1;
    triggeredEffects.push({
      type: 'FRUSTRATED',
      playerName: batter?.name || 'Batter',
      personality: 'AGGRESSIVE',
      label: 'FRUSTRATED'
    });
  }
  if (!nonBowler && bowlerPers === 'AGGRESSIVE' && bowlerHotStreakBalls > 0) {
    weights.W *= 1.12;
    weights['0'] *= 1.08;
    triggeredEffects.push({
      type: 'MOMENTUM_SURGE',
      playerName: bowler?.name || 'Bowler',
      personality: 'AGGRESSIVE',
      label: 'ON FIRE'
    });
  }
  if (batterPers === 'COOL' && (isCollapse || isTightChase)) {
    weights['4'] *= 1.1;
    weights['6'] *= 1.1;
    weights.W *= 0.9;
    triggeredEffects.push({
      type: 'ICE_IN_VEINS',
      playerName: batter?.name || 'Batter',
      personality: 'COOL',
      label: 'ICE IN VEINS'
    });
  }
  if (!nonBowler && bowlerPers === 'COOL' && (isCollapse || isTightDefense)) {
    weights['0'] *= 1.1;
    weights.W *= 1.1;
    weights['4'] *= 0.92;
    weights['6'] *= 0.92;
    triggeredEffects.push({
      type: 'ICE_IN_VEINS',
      playerName: bowler?.name || 'Bowler',
      personality: 'COOL',
      label: 'ICE IN VEINS'
    });
  }
  if (batGameRead) {
    weights['1'] *= 1.06;
    weights['2'] *= 1.06;
    if (strikerBallsFaced === 6) {
      triggeredEffects.push({
        type: 'GAME_READ',
        playerName: batter?.name || 'Batter',
        personality: 'CALCULATED',
        label: 'GAME READ'
      });
    }
  }
  if (bowlGameRead) {
    weights['0'] *= 1.06;
    weights['4'] *= 0.96;
    if (bowlerOversCompleted === 1 && ballsLeft % 6 === 0) {
      triggeredEffects.push({
        type: 'GAME_READ',
        playerName: bowler?.name || 'Bowler',
        personality: 'CALCULATED',
        label: 'GAME READ'
      });
    }
  }

  // D. Captain Auras (AGGRESSIVE Powerplay Surge +4%, COOL Collapse Shield -50%)
  if (isPowerplay && battingCaptainPersonality === 'AGGRESSIVE') {
    weights['4'] *= 1.04;
    weights['6'] *= 1.04;
  }
  if (!nonBowler && isPowerplay && bowlingCaptainPersonality === 'AGGRESSIVE') {
    weights.W *= 1.04;
    weights['0'] *= 1.04;
  }
  if (!nonBowler && isCollapse && batterPers !== 'COOL') {
    const collapsePenalty = battingCaptainPersonality === 'COOL' ? 1.04 : 1.08;
    weights.W *= collapsePenalty;
  }

  if (context.outMeta) {
    context.outMeta.matchupWinner = matchup.winner;
    context.outMeta.matchupLabel = matchup.label;
    context.outMeta.triggeredEffects = triggeredEffects;
  }

  // Death-Over Clutch Surge / Spell modifiers (never give BOWLING clutch to non-bowlers)
  if (clutchMode === 'BATTING') {
    weights['6'] *= 1.55;
    weights['4'] *= 1.38;
    weights['0'] *= 0.6;
    weights.W *= 0.85;
  } else if (clutchMode === 'BOWLING' && !nonBowler) {
    weights.W *= 1.75;
    weights['0'] *= 1.45;
    weights['4'] *= 0.55;
    weights['6'] *= 0.45;
  }

  // Tailender penalty
  if (effBat < 50) {
    weights['4'] *= 0.65;
    weights['6'] *= 0.55;
    weights.W *= 1.38;
    weights['0'] *= 1.15;
  }

  // Chase pressure in Innings 2
  if (inningsNo === 2 && target) {
    const runsNeeded = target - currentRuns;
    const rrr = ballsLeft > 0 ? (runsNeeded * 6) / ballsLeft : 99;
    if (rrr > 11.5) {
      weights['6'] *= 1.25;
      weights['4'] *= 1.14;
      weights.W *= aggWicketScale(1.22);
      weights['0'] *= 0.88;
    } else if (rrr < 6.5 && wickets >= 4) {
      weights['1'] *= 1.22;
      weights.W *= 0.76;
    }
  }

  // Explicit Non-Bowler Punishment Multipliers (applied BEFORE final normalization!)
  if (nonBowler) {
    weights['4'] *= 1.55;
    weights['6'] *= isDeath || isFinisherBatter ? 2.1 : 1.85;
    weights['0'] *= 0.45;
    weights.W *= 0.35;
  }

  // Clamp and normalize
  const keys = ['0', '1', '2', '3', '4', '6', 'W'];
  let total = 0;
  for (const k of keys) {
    weights[k] = Math.max(0.005, weights[k]);
    total += weights[k];
  }

  let r = Math.random() * total;
  for (const k of keys) {
    r -= weights[k];
    if (r <= 0) return k;
  }
  return '1';
}

export function calculateWinProbability(matchState) {
  if (matchState.status === 'FINISHED' && matchState.winnerId) {
    return {
      [matchState.battingFirstTeam.teamId]:
        matchState.winnerId === matchState.battingFirstTeam.teamId ? 100 : 0,
      [matchState.bowlingFirstTeam.teamId]:
        matchState.winnerId === matchState.bowlingFirstTeam.teamId ? 100 : 0
    };
  }

  const team1 = matchState.battingFirstTeam;
  const team2 = matchState.bowlingFirstTeam;
  const par = PITCH_PAR[matchState.pitchType] || 175;
  const ratingEdge = (team1.ratings.overall - team2.ratings.overall) * 0.04;

  if (matchState.currentInnings === 1) {
    const inn1 = matchState.innings[0];
    const overs = Math.max(0.5, inn1.balls / 6);
    const wicketFactor = Math.max(0.55, 1 - inn1.wickets * 0.055);
    const projected = (inn1.runs / overs) * 20 * wicketFactor;
    const z = (projected - par) / 22 + ratingEdge;
    const prob1 = Math.max(8, Math.min(92, Math.round((1 / (1 + Math.exp(-z))) * 100)));
    return {
      [team1.teamId]: prob1,
      [team2.teamId]: 100 - prob1
    };
  }

  const inn1 = matchState.innings[0];
  const inn2 = matchState.innings[1];
  const target = inn1.runs + 1;
  const runsNeeded = Math.max(0, target - inn2.runs);
  const ballsLeft = Math.max(0, 120 - inn2.balls);
  const wicketsLeft = Math.max(0, 10 - inn2.wickets);

  if (runsNeeded === 0) {
    return { [team1.teamId]: 0, [team2.teamId]: 100 };
  }
  if (wicketsLeft === 0 || ballsLeft === 0) {
    return { [team1.teamId]: 100, [team2.teamId]: 0 };
  }

  const rrr = (runsNeeded * 6) / ballsLeft;
  const parRate = par / 20;
  const wicketBonus = (wicketsLeft - 5) * 0.35;
  const zChase = (parRate + 1.0 - rrr) * 0.45 + wicketBonus - ratingEdge * 0.6;
  const prob2 = Math.max(3, Math.min(97, Math.round((1 / (1 + Math.exp(-zChase))) * 100)));
  return {
    [team1.teamId]: 100 - prob2,
    [team2.teamId]: prob2
  };
}

function appendCommentary(matchState, entry) {
  if (!Array.isArray(matchState.commentaryFeed)) matchState.commentaryFeed = [];
  matchState.commentaryFeed.unshift(entry);
  if (matchState.commentaryFeed.length > 40) {
    matchState.commentaryFeed.length = 40;
  }
}

export function isBallChangeAvailable(matchState) {
  if (!matchState || matchState.status === 'FINISHED') return false;
  if (matchState.currentInnings !== 2) return false;
  if (matchState.innings2Condition !== 'HEAVY_DEW') return false;
  if (matchState.ballChanged) return false;
  const inn2 = matchState.innings?.[1];
  return Boolean(inn2 && inn2.oversCompleted >= 10 && inn2.oversCompleted < 20 && !inn2.completed);
}

export function applyBallChange(matchState, triggeredBy = 'MANAGER') {
  if (!isBallChangeAvailable(matchState)) {
    return { ok: false, error: 'Wet ball swap is only available after Over 10 under Heavy Dew.' };
  }
  const inn2 = matchState.innings[1];
  matchState.ballChanged = true;
  matchState.ballChangedAtOver = inn2.oversCompleted;
  const nextSpec = matchState.battingFirstTeam.bowlingOverDetails[inn2.oversCompleted];
  const bowlerName = nextSpec?.bowler?.name || 'the bowling side';
  const text = getCommentary('BALL_CHANGED', {
    bowler: bowlerName,
    team: matchState.battingFirstTeam.teamName,
    overNo: inn2.oversCompleted + 1
  });
  appendCommentary(matchState, {
    id: `bc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    inningsNo: 2,
    overBall: `${inn2.oversCompleted}.0`,
    tag: 'EVENT',
    text,
    isSpecial: true,
    triggeredBy
  });
  return { ok: true, ballChangedAtOver: matchState.ballChangedAtOver, commentary: text };
}

function pickDismissalType(bowler) {
  const r = Math.random();
  if (isNonBowlerPlayer(bowler)) {
    // Non-bowlers rarely get clean bowled/LBW breakthroughs
    if (r < 0.78) return 'CAUGHT';
    if (r < 0.9) return 'CAUGHT_BEHIND';
    if (r < 0.98) return 'RUNOUT';
    return 'BOWLED';
  }
  const spin = isSpinner(bowler);
  if (spin) {
    if (r < 0.34) return 'CAUGHT';
    if (r < 0.52) return 'CAUGHT_BEHIND';
    if (r < 0.72) return 'LBW';
    if (r < 0.86) return 'STUMPED';
    if (r < 0.94) return 'BOWLED';
    return 'RUNOUT';
  }
  if (r < 0.34) return 'CAUGHT';
  if (r < 0.54) return 'CAUGHT_BEHIND';
  if (r < 0.72) return 'LBW';
  if (r < 0.9) return 'BOWLED';
  return 'RUNOUT';
}

function getDismissalText(dismissalType, bowlerName) {
  if (dismissalType === 'CAUGHT_BEHIND') return `c † wk b ${bowlerName}`;
  if (dismissalType === 'CAUGHT') return `c field b ${bowlerName}`;
  if (dismissalType === 'LBW') return `lbw b ${bowlerName}`;
  if (dismissalType === 'STUMPED') return `st † wk b ${bowlerName}`;
  if (dismissalType === 'RUNOUT') return `run out`;
  return `b ${bowlerName}`;
}

export function createLiveMatchState(fixture, teamsById, roomPitchType = 'RANDOM', options = {}) {
  const rawA = teamsById.get(fixture.teamAId);
  const rawB = teamsById.get(fixture.teamBId);
  const prepA = prepareTeamForMatch(rawA);
  const prepB = prepareTeamForMatch(rawB);

  const venue = resolveMatchVenue(roomPitchType);
  const pitchType = venue.pitchType;
  const toss = performToss(prepA, prepB, pitchType, options.forceInnings2Condition || null, venue);

  const battingFirstTeam = toss.battingFirstId === prepA.teamId ? prepA : prepB;
  const bowlingFirstTeam = toss.bowlingFirstId === prepA.teamId ? prepA : prepB;

  const inn1 = createInningsState(battingFirstTeam, bowlingFirstTeam);
  const inn2 = createInningsState(bowlingFirstTeam, battingFirstTeam);

  const state = {
    fixtureId: fixture.id,
    matchNo: fixture.matchNo,
    stage: fixture.stage || 'LEAGUE',
    title: fixture.title || `Match ${fixture.matchNo}`,
    venueId: venue.venueId,
    venueName: venue.venueName,
    venueShortName: venue.venueShortName,
    venueNotes: venue.venueNotes,
    venuePar: venue.par,
    pitchType,
    toss,
    innings2Condition: toss.innings2Condition,
    dewFactor: mapDewFromCondition(toss.innings2Condition),
    ballChanged: false,
    ballChangedAtOver: null,
    overSeqId: 0,
    phaseEndsAt: null,
    xiLockEndsAt: null,
    xiLockedTeamIds: [],
    bowlerPickEndsAt: null,
    bowlerOverrideEndsAt: null,
    queuedNextBowlerId: null,
    queuedNextBatterId: null,
    wicketOnLastBall: false,
    drsPromptEndsAt: null,
    drsRevealEndsAt: null,
    drsReveal: null,
    pendingDrs: null,
    turningPoints: [],
    timeoutEndsAt: null,
    timeout: null,
    pendingTimeoutTeamId: null,
    tossCallerId: null,
    tossCall: null,
    tossOutcome: null,
    drsTriggerRate: typeof options.drsTriggerRate === 'number' ? options.drsTriggerRate : 0.18,
    commentaryFeed: [],
    battingFirstTeam,
    bowlingFirstTeam,
    status: 'TOSS',
    speed: 1,
    isMatchPaused: false,
    nailBiterTriggered: false,
    currentInnings: 1,
    innings: [inn1, inn2],
    lastOver: null,
    winProb: {
      [battingFirstTeam.teamId]: 50,
      [bowlingFirstTeam.teamId]: 50
    },
    winnerId: null,
    loserId: null,
    resultText: '',
    superOver: null,
    impactSubs: [],
    mvp: '',
    mvpPlayer: null
  };

  state.winProb = calculateWinProbability(state);
  return state;
}

function finalizeInnings(inn, chasedTarget = false) {
  inn.completed = true;
  inn.oversDisplay = formatOvers(inn.balls);
  // Official NRR rule: all-out team counts as full 20 overs unless successfully chasing
  if (!chasedTarget && inn.wickets >= 10) {
    inn.oversFloat = 20;
  } else {
    inn.oversFloat = inn.balls > 0 ? inn.balls / 6 : 0;
  }
}

function pickSuperOverSquad(teamPrepared) {
  const topBatters = [...teamPrepared.battingLineup]
    .sort((a, b) => (b.ratings?.batting || 0) - (a.ratings?.batting || 0))
    .slice(0, 3);
  const deathBowlers = teamPrepared.xi.filter((p) => p.bowlingPhase === 'DEATH');
  const bowlerPool = deathBowlers.length > 0 ? deathBowlers : teamPrepared.xi;
  const bestBowler = [...bowlerPool].sort((a, b) => (b.ratings?.bowling || 0) - (a.ratings?.bowling || 0))[0];
  return { batters: topBatters, bowler: bestBowler };
}

function initSuperOver(matchState) {
  // Real IPL rule: team that batted SECOND in main match bats FIRST in Super Over
  const team1 = matchState.bowlingFirstTeam;
  const team2 = matchState.battingFirstTeam;
  matchState.status = 'SUPER_OVER_INTRO';
  matchState.superOver = {
    phase: 'INTRO',
    team1: {
      id: team1.teamId,
      name: team1.teamName,
      color: team1.color,
      logo: team1.logo
    },
    team2: {
      id: team2.teamId,
      name: team2.teamName,
      color: team2.color,
      logo: team2.logo
    },
    firstSquad: pickSuperOverSquad(team1),
    secondSquad: pickSuperOverSquad(team2),
    firstInnings: null,
    secondInnings: null,
    winnerId: null,
    resolvedBy: null
  };
  matchState.resultText = 'Match Tied! Heading to a SUPER OVER!';
}

export function simulateSuperOverInnings(matchState, innNumber = 1) {
  const so = matchState.superOver;
  if (!so) return matchState;

  const isFirst = innNumber === 1;
  const battingTeam = isFirst ? so.team1 : so.team2;
  const bowlingTeam = isFirst ? so.team2 : so.team1;
  const batSquad = isFirst ? so.firstSquad.batters : so.secondSquad.batters;
  const bowler = isFirst ? so.secondSquad.bowler : so.firstSquad.bowler;
  const target = isFirst ? null : so.firstInnings.runs + 1;

  const balls = [];
  let runs = 0;
  let wickets = 0;
  let strikerIdx = 0;
  let nonStrikerIdx = batSquad.length > 1 ? 1 : 0;
  let nextIdx = 2;

  for (let b = 0; b < 6; b++) {
    if (wickets >= 2) break;
    if (target !== null && runs >= target) break;

    const striker = batSquad[strikerIdx] || batSquad[0];
    const nonStriker = batSquad[nonStrikerIdx] || batSquad[0];
    const isLhbRhb = Boolean(
      striker && nonStriker && striker.id !== nonStriker.id && striker.battingHand !== nonStriker.battingHand
    );

    const outcome = simulateDelivery(
      {
        ...striker,
        effectiveBatting: striker?.ratings?.batting ?? 80
      },
      bowler,
      bowler?.ratings?.bowling ?? 80,
      {
        overIdx: 19,
        pitchType: matchState.pitchType,
        venueId: matchState.venueId,
        inningsNo: isFirst ? 1 : 2,
        wickets,
        ballsLeft: 6 - b,
        target,
        currentRuns: runs,
        isLhbRhb,
        clutchMode: null
      }
    );

    balls.push(outcome);
    if (outcome === 'W') {
      wickets += 1;
      if (wickets < 2 && nextIdx < batSquad.length) {
        strikerIdx = nextIdx;
        nextIdx += 1;
      }
    } else {
      const r = Number(outcome);
      runs += r;
      if (r === 1 || r === 3) {
        [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
      }
    }
  }

  const summary = {
    teamId: battingTeam.id,
    teamName: battingTeam.name,
    teamColor: battingTeam.color,
    teamLogo: battingTeam.logo,
    bowlingTeamName: bowlingTeam.name,
    bowlerName: bowler?.name || bowlingTeam.name,
    batters: batSquad.map((p) => p.name),
    runs,
    wickets,
    balls,
    overs: formatOvers(balls.length)
  };

  if (isFirst) {
    so.firstInnings = summary;
    so.phase = 'INN1';
    matchState.status = 'SUPER_OVER_LIVE';
  } else {
    so.secondInnings = summary;
    so.phase = 'INN2';
    finalizeSuperOverResult(matchState);
  }
  return matchState;
}

function countTeamMatchBoundaries(inn) {
  return (inn.batters || []).reduce((sum, b) => sum + (b.fours || 0) + (b.sixes || 0), 0);
}

export function finalizeSuperOverResult(matchState) {
  const so = matchState.superOver;
  if (!so || !so.firstInnings || !so.secondInnings) return matchState;

  const team1Prep = matchState.bowlingFirstTeam; // batted 1st in SO
  const team2Prep = matchState.battingFirstTeam; // batted 2nd in SO

  let winnerTeam = null;
  let loserTeam = null;
  let resolvedBy = 'SUPER_OVER';
  let resultText = '';

  if (so.secondInnings.runs > so.firstInnings.runs) {
    winnerTeam = team2Prep;
    loserTeam = team1Prep;
    resultText = `${winnerTeam.teamName} Won via Super Over`;
  } else if (so.firstInnings.runs > so.secondInnings.runs) {
    winnerTeam = team1Prep;
    loserTeam = team2Prep;
    resultText = `${winnerTeam.teamName} Won via Super Over`;
  } else {
    // Secondary tie-breaker: total match boundaries (4s + 6s)
    const b1 = countTeamMatchBoundaries(matchState.innings[1]); // team1Prep batted in inn2
    const b2 = countTeamMatchBoundaries(matchState.innings[0]); // team2Prep batted in inn1
    resolvedBy = 'BOUNDARY_COUNT';
    if (b1 >= b2) {
      winnerTeam = team1Prep;
      loserTeam = team2Prep;
    } else {
      winnerTeam = team2Prep;
      loserTeam = team1Prep;
    }
    resultText = `${winnerTeam.teamName} Won via Super Over (Boundary Count: ${Math.max(b1, b2)} vs ${Math.min(b1, b2)})`;
  }

  so.phase = 'FINISHED';
  so.winnerId = winnerTeam.teamId;
  so.resolvedBy = resolvedBy;

  matchState.status = 'FINISHED';
  matchState.winnerId = winnerTeam.teamId;
  matchState.loserId = loserTeam.teamId;
  matchState.resultText = resultText;
  matchState.winProb = calculateWinProbability(matchState);
  assignPlayerOfTheMatch(matchState, winnerTeam);
  return matchState;
}

function assignPlayerOfTheMatch(matchState, winnerTeam) {
  const inn1 = matchState.innings[0];
  const inn2 = matchState.innings[1];
  const winInnBat =
    winnerTeam.teamId === inn1.battingTeamId ? inn1.batters : inn2.batters;
  const winInnBowl =
    winnerTeam.teamId === inn1.bowlingTeamId
      ? [...inn1.bowlersMap.values()]
      : [...inn2.bowlersMap.values()];

  const impactMap = new Map();
  for (const b of winInnBat) {
    const srBonus = b.balls >= 10 && b.runs / b.balls >= 1.5 ? 8 : 0;
    impactMap.set(b.id, {
      player: b,
      score: b.runs * 1.15 + b.sixes * 2 + b.fours + srBonus
    });
  }
  for (const bw of winInnBowl) {
    const prev = impactMap.get(bw.id) || { player: bw, score: 0 };
    const econBonus = bw.balls >= 12 && bw.runsConceded / (bw.balls / 6) <= 7 ? 8 : 0;
    prev.score += bw.wickets * 24 - bw.runsConceded * 0.15 + econBonus;
    impactMap.set(bw.id, prev);
  }

  const bestMvp = [...impactMap.values()].sort((a, b) => b.score - a.score)[0]?.player;
  matchState.mvp = bestMvp?.name || winnerTeam.teamName;
  matchState.mvpPlayer = bestMvp
    ? {
        id: bestMvp.id,
        name: bestMvp.name,
        role: bestMvp.role,
        imageUrl: bestMvp.imageUrl ?? null
      }
    : { id: null, name: winnerTeam.teamName, role: 'BAT', imageUrl: null };
}

function finalizeMatchResult(matchState) {
  const inn1 = matchState.innings[0];
  const inn2 = matchState.innings[1];
  const team1 = matchState.battingFirstTeam;
  const team2 = matchState.bowlingFirstTeam;

  if (inn2.runs === inn1.runs && !matchState.superOver) {
    initSuperOver(matchState);
    return;
  }

  let winnerTeam = null;
  let loserTeam = null;
  let resultText = '';

  if (inn2.runs > inn1.runs) {
    winnerTeam = team2;
    loserTeam = team1;
    resultText = `${team2.teamName} won by ${10 - inn2.wickets} wicket${10 - inn2.wickets === 1 ? '' : 's'}`;
  } else {
    winnerTeam = team1;
    loserTeam = team2;
    resultText = `${team1.teamName} won by ${inn1.runs - inn2.runs} run${inn1.runs - inn2.runs === 1 ? '' : 's'}`;
  }

  matchState.status = 'FINISHED';
  matchState.winnerId = winnerTeam.teamId;
  matchState.loserId = loserTeam.teamId;
  matchState.resultText = resultText;
  matchState.winProb = calculateWinProbability(matchState);
  assignPlayerOfTheMatch(matchState, winnerTeam);
}


/**
 * Event-aware per-delivery delay for relaxed TV broadcast pacing (recursive setTimeout scheduler).
 * - Normal ball (0, 1, 2, 3, Wide, No-Ball): 4500ms @ 1x (2400ms @ 2x)
 * - Boundary (4 or 6):                       5500ms @ 1x (2900ms @ 2x)
 * - Wicket (W):                              6500ms @ 1x (3400ms @ 2x)
 * - End of Over (after Ball 6):              6000ms @ 1x (3200ms @ 2x)
 */
export function getNextDeliveryDelayMs(delivery, speed = 1, isEndOfOver = false) {
  const s = Number(speed) || 1;
  const o = delivery?.outcome || delivery || {};
  const isWicket = Boolean(o.isWicket || o === 'W' || delivery?.outcome === 'W');
  const isBoundary =
    !isWicket &&
    Boolean(
      o.isBoundaryFour ||
        o.isBoundarySix ||
        o.runs === 4 ||
        o.runs === 6 ||
        o === '4' ||
        o === '6' ||
        delivery?.outcome === '4' ||
        delivery?.outcome === '6'
    );

  if (s >= 4) {
    if (isWicket) return 650;
    if (isEndOfOver) return 600;
    if (isBoundary) return 500;
    return 350;
  }

  const is2x = s === 2;
  let ballDelay = is2x ? 2400 : 4500;
  if (isWicket) {
    ballDelay = is2x ? 3400 : 6500;
  } else if (isBoundary) {
    ballDelay = is2x ? 2900 : 5500;
  }

  if (isEndOfOver) {
    const overEndDelay = is2x ? 3200 : 6000;
    return Math.max(ballDelay, overEndDelay);
  }
  return ballDelay;
}

export function computeOverPacing(matchState, overRecord) {
  const speed = Number(matchState?.speed) || 1;
  const rawBalls = overRecord?.balls || [];
  const dramaticCount = rawBalls.filter((b) => b === 'W' || b === '6').length;
  const hasDrs = Boolean(overRecord?.drs && overRecord.drs.length > 0);

  if (speed >= 4) {
    const drsHoldMs = hasDrs ? 1200 : 0;
    return {
      speed: 4,
      ballDelayMs: 0,
      dramaticBonusMs: 0,
      breatherMs: 350,
      drsHoldMs,
      totalDelayMs: 800 + 350 + drsHoldMs
    };
  }
  if (speed === 2) {
    const drsHoldMs = hasDrs ? 2000 : 0;
    return {
      speed: 2,
      ballDelayMs: 400,
      dramaticBonusMs: 0,
      breatherMs: 350,
      drsHoldMs,
      totalDelayMs: 2400 + 350 + drsHoldMs
    };
  }
  // Default 1x TV Broadcast (silent 350ms beat — no per-over summary delay)
  const dramaticBonusMs = Math.min(2400, dramaticCount * 800);
  const drsHoldMs = hasDrs ? 3000 : 0;
  return {
    speed: 1,
    ballDelayMs: 800,
    dramaticBonusMs,
    breatherMs: 350,
    drsHoldMs,
    totalDelayMs: 4800 + 350 + dramaticBonusMs + drsHoldMs
  };
}

function cloneBatterSnap(b) {
  if (!b) return null;
  return {
    id: b.id,
    name: b.name,
    role: b.role,
    imageUrl: b.imageUrl ?? null,
    battingHand: b.battingHand || 'RHB',
    personality: b.personality || 'COOL',
    isCaptain: Boolean(b.isCaptain),
    isImpactPlayer: Boolean(b.isImpactPlayer),
    runs: b.runs,
    balls: b.balls,
    fours: b.fours,
    sixes: b.sixes,
    isOut: Boolean(b.isOut)
  };
}

function cloneBowlerSnap(bw) {
  if (!bw) return null;
  return {
    id: bw.id,
    name: bw.name,
    role: bw.role,
    imageUrl: bw.imageUrl ?? null,
    personality: bw.personality || 'COOL',
    isCaptain: Boolean(bw.isCaptain),
    isImpactPlayer: Boolean(bw.isImpactPlayer),
    oversDisplay: formatOvers(bw.balls),
    maidens: bw.maidens || 0,
    runsConceded: bw.runsConceded || 0,
    wickets: bw.wickets || 0,
    economy:
      bw.balls > 0 ? Number((bw.runsConceded / (bw.balls / 6)).toFixed(2)) : 0
  };
}

/**
 * Advances matchState by ONE over (or initializes Innings 2 if Innings 1 just finished).
 */
export function simulateNextOver(matchState, options = {}) {
  const { interactiveDrs = false, resumeChunk = false, enforceLive = false } = options || {};
  if (matchState.status === 'FINISHED') return matchState;
  const isPreMatchStatus =
    matchState.status === 'TOSS' ||
    matchState.status === 'PITCH_REPORT' ||
    matchState.status === 'VENUE_PITCH_REPORT' ||
    matchState.status === 'TOSS_CALL' ||
    matchState.status === 'TOSS_FLIP' ||
    matchState.status === 'TOSS_DECISION' ||
    matchState.status === 'POST_TOSS_XI_LOCK';
  if (enforceLive && isPreMatchStatus) {
    return matchState;
  }
  if (
    isPreMatchStatus ||
    matchState.status === 'BOWLER_PICK' ||
    matchState.status === 'STRATEGIC_TIMEOUT' ||
    matchState.status === 'DRS_PROMPT' ||
    matchState.status === 'DRS_REVEAL'
  ) {
    matchState.status = 'LIVE';
  }

  const chunk = resumeChunk && matchState.activeChunk ? matchState.activeChunk : null;
  if (resumeChunk) {
    matchState.activeChunk = null;
  }

  const innIdx = chunk ? chunk.innIdx : matchState.currentInnings === 1 ? 0 : 1;
  const inn = matchState.innings[innIdx];
  const battingTeam =
    innIdx === 0 ? matchState.battingFirstTeam : matchState.bowlingFirstTeam;
  const bowlingTeam =
    innIdx === 0 ? matchState.bowlingFirstTeam : matchState.battingFirstTeam;

  const overIdx = chunk ? chunk.overIdx : inn.oversCompleted;
  if (!chunk && (overIdx >= 20 || inn.completed)) {
    finalizeInnings(inn, false);
    if (innIdx === 0) {
      matchState.currentInnings = 2;
      matchState.status = 'LIVE';
      return simulateNextOver(matchState, options);
    }
    finalizeMatchResult(matchState);
    return matchState;
  }

  const overSpec = chunk
    ? bowlingTeam.bowlingOverDetails?.[overIdx] || bowlingTeam.bowlingOverDetails?.[0]
    : bowlingTeam.bowlingOverDetails?.[overIdx] || bowlingTeam.bowlingOverDetails?.[0];
  const bowler = overSpec?.bowler || bowlingTeam.xi?.[0];
  if (!bowler) {
    finalizeInnings(inn, false);
    if (innIdx === 0) {
      matchState.currentInnings = 2;
      matchState.status = 'LIVE';
      return matchState;
    }
    finalizeMatchResult(matchState);
    return matchState;
  }
  const bowlerStat = getOrCreateBowlerStat(inn, bowler);

  const target = innIdx === 1 ? matchState.innings[0].runs + 1 : null;
  const overBalls = chunk ? [...chunk.overBalls] : [];
  const ballSnapshots = chunk ? [...chunk.ballSnapshots] : [];
  const overCommentaryLines = chunk ? [...chunk.overCommentaryLines] : [];
  const overDrsReviews = chunk ? [...chunk.overDrsReviews] : [];
  let overRuns = chunk ? chunk.overRuns : 0;
  let overWickets = chunk ? chunk.overWickets : 0;
  let nailBiterAlert = chunk ? chunk.nailBiterAlert : '';
  const activeNames = new Set(chunk ? chunk.activeNames : []);
  const eventsSet = new Set(chunk ? chunk.eventsSet : []);
  let duckBatter = chunk ? chunk.duckBatter : '';
  let milestoneBatter = chunk ? chunk.milestoneBatter : '';
  let hatTrickBowler = chunk ? chunk.hatTrickBowler : '';
  let clutchMode = chunk ? chunk.clutchMode : null;
  let clutchCallout = chunk ? chunk.clutchCallout : '';
  const startBallIdx = chunk ? chunk.nextBallIdx : 0;

  // Last-2-Overs Thriller Auto-Slowdown (one-time per match)
  if (
    innIdx === 1 &&
    (overIdx === 18 || overIdx === 19) &&
    target !== null &&
    !matchState.nailBiterTriggered
  ) {
    const neededNow = target - inn.runs;
    if (neededNow > 0 && neededNow <= 30 && (matchState.speed || 1) !== 1) {
      matchState.nailBiterTriggered = true;
      matchState.speed = 1;
      nailBiterAlert = '🔥 NAIL-BITER ALERT: LAST 2 OVERS!';
    }
  }

  const pushLine = (tag, text, overBall, isSpecial = false) => {
    const entry = {
      id: `cm-${innIdx + 1}-${overIdx + 1}-${overCommentaryLines.length}-${Math.random().toString(36).slice(2, 6)}`,
      inningsNo: innIdx + 1,
      overBall,
      tag,
      text,
      isSpecial
    };
    overCommentaryLines.push(entry);
    appendCommentary(matchState, entry);
  };

  // Announce Innings 2 Dew / Spin Deterioration on Over 1 of Innings 2
  if (innIdx === 1 && overIdx === 0) {
    if (matchState.innings2Condition === 'HEAVY_DEW') {
      pushLine(
        'EVENT',
        getCommentary('DEW_ACTIVE', { team: battingTeam.teamName }),
        '0.0',
        true
      );
    } else if (matchState.innings2Condition === 'SPIN_DETERIORATION') {
      pushLine(
        'EVENT',
        getCommentary('SPIN_DETERIORATION', { team: bowlingTeam.teamName }),
        '0.0',
        true
      );
    }
  }

  // Bot bowling under Heavy Dew automatically swaps wet ball after Over 10 or 11
  if (
    innIdx === 1 &&
    bowlingTeam.isBot &&
    matchState.innings2Condition === 'HEAVY_DEW' &&
    !matchState.ballChanged &&
    overIdx >= 10 &&
    (overIdx === 11 || Math.random() < 0.7)
  ) {
    const res = applyBallChange(matchState, 'BOT');
    if (res.ok && res.commentary) {
      overCommentaryLines.push(matchState.commentaryFeed[0]);
    }
  }

  // Death-Over Clutch evaluation (Overs 16–20)
  if (!chunk && overIdx >= 15) {
    const ballsLeftStart = 120 - inn.balls;
    const rrrStart =
      target !== null && ballsLeftStart > 0
        ? ((target - inn.runs) * 6) / ballsLeftStart
        : null;
    const isCompetitive =
      innIdx === 0 || (rrrStart !== null && rrrStart >= 8.5 && rrrStart <= 16.0);

    if (isCompetitive) {
      const leadStriker = inn.batters[inn.strikerIdx];
      const isQualifiedFinisher =
        leadStriker &&
        ((leadStriker.baseBatting ?? leadStriker.effectiveBatting) >= 82 ||
          leadStriker.preferredPosition === 'MIDDLE');
      const isQualifiedDeathBowler =
        bowler &&
        !isNonBowlerPlayer(bowler) &&
        (bowler.bowlingPhase === 'DEATH' || (bowler.ratings?.bowling ?? 0) >= 84);

      const batClutchChance = leadStriker?.isCaptain ? 0.27 : 0.22;
      const bowlClutchChance = bowler?.isCaptain ? 0.27 : 0.22;

      if (inn.battingClutchCount < 2 && isQualifiedFinisher && Math.random() < batClutchChance) {
        clutchMode = 'BATTING';
        inn.battingClutchCount += 1;
        eventsSet.add('CLUTCH_OVER');
        clutchCallout = getCommentary('CLUTCH_BAT', {
          batter: leadStriker.name,
          bowler: bowler.name,
          team: battingTeam.teamName
        });
        pushLine('EVENT', clutchCallout, `${overIdx}.0`, true);
      } else if (inn.bowlingClutchCount < 2 && isQualifiedDeathBowler && Math.random() < bowlClutchChance) {
        clutchMode = 'BOWLING';
        inn.bowlingClutchCount += 1;
        eventsSet.add('CLUTCH_OVER');
        clutchCallout = getCommentary('CLUTCH_BOWL', {
          bowler: bowler.name,
          team: bowlingTeam.teamName
        });
        pushLine('EVENT', clutchCallout, `${overIdx}.0`, true);
      }
    }
  }

  let lhbRhbCommented = false;
  for (let b = startBallIdx; b < 6; b++) {
    if (inn.wickets >= 10) break;
    if (target !== null && inn.runs >= target) break;

    const striker = inn.batters[inn.strikerIdx];
    const nonStriker = inn.batters[inn.nonStrikerIdx];
    if (!striker) break;
    activeNames.add(striker.name);

    const overBall = `${overIdx}.${b + 1}`;
    const isLhbRhb = Boolean(
      striker &&
        nonStriker &&
        striker.id !== nonStriker.id &&
        striker.battingHand &&
        nonStriker.battingHand &&
        striker.battingHand !== nonStriker.battingHand
    );

    if (isLhbRhb && !lhbRhbCommented && b === 0 && overIdx > 0 && Math.random() < 0.18) {
      lhbRhbCommented = true;
      pushLine(
        'EVENT',
        getCommentary('LHB_RHB_BOOST', { bowler: bowler.name, batter: striker.name }),
        overBall,
        false
      );
    }

    const ballsLeftNow = Math.max(1, 120 - inn.balls);
    const rrrNow =
      target !== null ? Number((((target - inn.runs) * 6) / ballsLeftNow).toFixed(2)) : null;

    const prevRuns = striker.runs;
    const deliveryMeta = { matchupWinner: 'NEUTRAL', matchupLabel: '', triggeredEffects: [] };
    const wicketsLast12 = (inn.recentBallsWickets || []).filter(Boolean).length;
    let outcome = simulateDelivery(striker, bowler, overSpec.effectiveBowling, {
      overIdx,
      pitchType: matchState.pitchType,
      venueId: matchState.venueId,
      inningsNo: innIdx + 1,
      wickets: inn.wickets,
      ballsLeft: 120 - inn.balls,
      target,
      currentRuns: inn.runs,
      isLhbRhb,
      clutchMode,
      innings2Condition: matchState.innings2Condition || 'CLEAR',
      ballChanged: Boolean(matchState.ballChanged),
      wicketsInLast12Balls: wicketsLast12,
      strikerBallsFaced: striker.balls || 0,
      strikerConsecutiveDots: striker.consecutiveDots || 0,
      strikerHotStreakBalls: striker.hotStreakBalls || 0,
      bowlerHotStreakBalls: bowlerStat.hotStreakBalls || 0,
      bowlerOversCompleted: bowlerStat.oversCompleted || 0,
      battingCaptainPersonality: battingTeam.captainPersonality || 'COOL',
      bowlingCaptainPersonality: bowlingTeam.captainPersonality || 'COOL',
      tactics: matchState.tactics || null,
      outMeta: deliveryMeta
    });

    // Extra / Wide / No-Ball control (Non-bowlers suffer 2.5x poor-control extras, higher on DEATH_YORKERS)
    let isExtra = false;
    let extraType = null;
    const isBowlerNonBowler = isNonBowlerPlayer(bowler);
    const isDeathYorkers = String(matchState.tactics?.bowlingIntent || '').toUpperCase() === 'DEATH_YORKERS';
    const heavyDewActive =
      innIdx === 1 && matchState.innings2Condition === 'HEAVY_DEW' && !matchState.ballChanged;
    const nonBowlerExtraChance = isDeathYorkers ? 0.1 : 0.0625;
    if (outcome !== 'W' && isBowlerNonBowler && Math.random() < nonBowlerExtraChance) {
      inn.runs += 1;
      overRuns += 1;
      bowlerStat.runsConceded += 1;
      isExtra = true;
      extraType = Math.random() < 0.4 ? 'NB' : 'WD';
    } else if (outcome !== 'W' && heavyDewActive && Math.random() < 0.02) {
      inn.runs += 1;
      overRuns += 1;
      bowlerStat.runsConceded += 1;
      isExtra = true;
      extraType = 'WD';
    }

    if (striker.hotStreakBalls > 0) striker.hotStreakBalls -= 1;
    if (bowlerStat.hotStreakBalls > 0) bowlerStat.hotStreakBalls -= 1;

    inn.balls += 1;
    bowlerStat.balls += 1;
    striker.balls += 1;

    let dismissalType = null;
    let ballDrs = null;
    const ballEvents = [];
    let ballCommentaryItem = null;
    let ballGoldenDuck = false;
    let ballMilestoneBatter = '';
    const prevStrikerForSnap = striker;
    const prevNonStrikerForSnap = nonStriker;
    if (outcome === 'W') {
      dismissalType = pickDismissalType(bowler);
      const isReviewable = dismissalType === 'LBW' || dismissalType === 'CAUGHT_BEHIND';
      const isKeyDismissal = striker.runs >= 25 || striker.isCaptain || overIdx >= 15;
      const triggerRate =
        typeof matchState.drsTriggerRate === 'number' ? matchState.drsTriggerRate : 0.18;

      if (
        !interactiveDrs &&
        isReviewable &&
        isKeyDismissal &&
        inn.drsReviewsLeft.batting > 0 &&
        Math.random() < triggerRate
      ) {
        const roll = Math.random();
        let verdict = 'OUT';
        if (roll < 0.35) verdict = 'NOT_OUT';
        else if (roll < 0.5) verdict = 'UMPIRES_CALL';

        let pitching = 'IN_LINE';
        let impact = 'IN_LINE';
        let wicketsHawk = 'HITTING';
        let ultraEdgeSpike = false;

        if (dismissalType === 'CAUGHT_BEHIND') {
          ultraEdgeSpike = verdict !== 'NOT_OUT';
          wicketsHawk = verdict === 'NOT_OUT' ? 'MISSING' : 'HITTING';
        } else {
          if (verdict === 'NOT_OUT') {
            if (Math.random() < 0.4) {
              pitching = 'OUTSIDE_OFF';
              wicketsHawk = 'MISSING';
            } else {
              wicketsHawk = 'MISSING';
            }
          } else if (verdict === 'UMPIRES_CALL') {
            if (Math.random() < 0.5) {
              impact = 'UMPIRES_CALL';
              wicketsHawk = 'HITTING';
            } else {
              wicketsHawk = 'UMPIRES_CALL';
            }
          }
        }

        if (verdict === 'OUT') {
          inn.drsReviewsLeft.batting = Math.max(0, inn.drsReviewsLeft.batting - 1);
        }

        const drsObj = {
          id: `drs-${innIdx + 1}-${overIdx + 1}-${b + 1}-${Math.random().toString(36).slice(2, 6)}`,
          inningsNo: innIdx + 1,
          overBall,
          reviewType: dismissalType,
          batterName: striker.name,
          bowlerName: bowler.name,
          battingTeamName: battingTeam.teamName,
          verdict,
          pitching,
          impact,
          wickets: wicketsHawk,
          ultraEdgeSpike,
          reviewsRemaining: inn.drsReviewsLeft.batting
        };
        ballDrs = drsObj;
        overDrsReviews.push(drsObj);
        eventsSet.add('DRS');
        ballEvents.push('DRS');

        const drsKey =
          verdict === 'NOT_OUT'
            ? 'DRS_NOT_OUT'
            : verdict === 'UMPIRES_CALL'
            ? 'DRS_UMPIRES_CALL'
            : 'DRS_OUT';
        pushLine(
          'DRS',
          getCommentary(drsKey, {
            batter: striker.name,
            bowler: bowler.name,
            team: battingTeam.teamName,
            overBall
          }),
          overBall,
          true
        );
        ballCommentaryItem = overCommentaryLines[overCommentaryLines.length - 1];

        if (verdict === 'NOT_OUT') {
          // Overturned atomically before committing wicket/batter swap
          outcome = '0';
        }
      }
    }

    overBalls.push(outcome);
    let runsAdded = 0;

    if (outcome === 'W') {
      inn.wickets += 1;
      bowlerStat.wickets += 1;
      overWickets += 1;
      inn.consecutiveWickets = (inn.consecutiveWickets || 0) + 1;
      striker.isOut = true;
      striker.dismissalText = getDismissalText(dismissalType || 'BOWLED', bowler.name);

      eventsSet.add('WICKET');
      ballEvents.push('WICKET');
      const wCategory =
        dismissalType === 'LBW'
          ? 'WICKET_LBW'
          : dismissalType === 'RUNOUT'
          ? 'WICKET_RUNOUT'
          : dismissalType === 'STUMPED'
          ? 'WICKET_STUMPED'
          : dismissalType === 'CAUGHT' || dismissalType === 'CAUGHT_BEHIND'
          ? 'WICKET_CAUGHT'
          : 'WICKET_BOWLED';
      pushLine(
        'W',
        getCommentary(wCategory, {
          batter: striker.name,
          bowler: bowler.name,
          team: battingTeam.teamName,
          overBall
        }),
        overBall,
        true
      );
      if (!ballCommentaryItem) {
        ballCommentaryItem = overCommentaryLines[overCommentaryLines.length - 1];
      }

      if (striker.runs === 0) {
        eventsSet.add('DUCK');
        ballEvents.push('DUCK');
        duckBatter = striker.name;
        ballGoldenDuck = striker.balls === 1;
        pushLine(
          'W',
          getCommentary('DUCK', { batter: striker.name, bowler: bowler.name, overBall }),
          overBall,
          true
        );
      }
      if (inn.consecutiveWickets >= 3) {
        eventsSet.add('HAT_TRICK');
        ballEvents.push('HAT_TRICK');
        hatTrickBowler = bowler.name;
        pushLine(
          'W',
          getCommentary('HAT_TRICK', { bowler: bowler.name, overBall }),
          overBall,
          true
        );
      }

      if (inn.wickets < 10) {
        bringNextBatterToCrease(matchState, inn);
      }
    } else {
      inn.consecutiveWickets = 0;
      const runs = Number(outcome);
      runsAdded = runs;
      inn.runs += runs;
      overRuns += runs;
      bowlerStat.runsConceded += runs;
      striker.runs += runs;
      if (runs === 4) {
        striker.fours += 1;
        ballEvents.push('FOUR');
      }
      if (runs === 6) {
        striker.sixes += 1;
        eventsSet.add('SIX');
        ballEvents.push('SIX');
      }

      const commType =
        runs === 0
          ? 'DOT'
          : runs === 1
          ? 'SINGLE'
          : runs === 2
          ? 'DOUBLE'
          : runs === 3
          ? 'TRIPLE'
          : runs === 4
          ? 'FOUR'
          : 'SIX';
      pushLine(
        outcome,
        getCommentary(commType, {
          batter: striker.name,
          bowler: bowler.name,
          team: battingTeam.teamName,
          runs,
          rrr: rrrNow,
          overBall
        }),
        overBall,
        runs >= 4
      );
      if (!ballCommentaryItem) {
        ballCommentaryItem = overCommentaryLines[overCommentaryLines.length - 1];
      }

      if (prevRuns < 50 && striker.runs >= 50) {
        eventsSet.add('FIFTY');
        ballEvents.push('FIFTY');
        milestoneBatter = `${striker.name} ${striker.runs}*`;
        ballMilestoneBatter = milestoneBatter;
        pushLine(
          'EVENT',
          getCommentary('FIFTY', { batter: striker.name, team: battingTeam.teamName, overBall }),
          overBall,
          true
        );
      }
      if (prevRuns < 100 && striker.runs >= 100) {
        eventsSet.add('CENTURY');
        ballEvents.push('CENTURY');
        milestoneBatter = `${striker.name} ${striker.runs}*`;
        ballMilestoneBatter = milestoneBatter;
        pushLine(
          'EVENT',
          getCommentary('CENTURY', { batter: striker.name, team: battingTeam.teamName, overBall }),
          overBall,
          true
        );
      }

      if (runs === 1 || runs === 3) {
        [inn.strikerIdx, inn.nonStrikerIdx] = [inn.nonStrikerIdx, inn.strikerIdx];
      }
    }

    // Deterministic SVG Wagon Wheel shot coordinates on scoring deliveries
    let wagonShot = null;
    if (outcome !== 'W' && runsAdded > 0) {
      const coords = computeWagonShot(
        prevStrikerForSnap.battingHand || 'RHB',
        outcome,
        inn.balls * 31 + inn.runs * 7 + prevStrikerForSnap.slot * 13
      );
      if (coords) {
        wagonShot = {
          id: `ws-${innIdx + 1}-${inn.balls}`,
          inningsNo: innIdx + 1,
          overBall,
          batterId: prevStrikerForSnap.id,
          batterName: prevStrikerForSnap.name,
          runs: runsAdded,
          outcome,
          ...coords
        };
        if (!Array.isArray(inn.wagonShots)) inn.wagonShots = [];
        inn.wagonShots.push(wagonShot);
      }
    }

    // Score high-impact Match Turning Points
    if (outcome === 'W' && (prevStrikerForSnap.runs >= 30 || prevStrikerForSnap.isCaptain || overIdx >= 15)) {
      recordTurningPoint(matchState, {
        impact: 78 + (overIdx >= 16 ? 14 : 0) + (prevStrikerForSnap.runs >= 45 ? 10 : 0),
        type: 'BIG_WICKET',
        inningsNo: innIdx + 1,
        overBall,
        title: `${bowler.name} removes ${prevStrikerForSnap.name}`,
        detail: `${prevStrikerForSnap.runs} (${prevStrikerForSnap.balls}) dismissed at a crucial moment`
      });
    } else if (outcome === '6' && innIdx === 1 && overIdx >= 17) {
      recordTurningPoint(matchState, {
        impact: 84,
        type: 'CLUTCH_SIX',
        inningsNo: innIdx + 1,
        overBall,
        title: `Huge SIX by ${prevStrikerForSnap.name}!`,
        detail: `Smoked ${bowler.name} in the death chase`
      });
    }

    // Update rolling 12-ball wicket tracker & batter/bowler signature trigger streaks
    if (!Array.isArray(inn.recentBallsWickets)) inn.recentBallsWickets = [];
    inn.recentBallsWickets.push(outcome === 'W');
    if (inn.recentBallsWickets.length > 12) inn.recentBallsWickets.shift();

    if (outcome === 'W') {
      prevStrikerForSnap.consecutiveDots = 0;
      prevStrikerForSnap.consecutiveBoundaries = 0;
      prevStrikerForSnap.hotStreakBalls = 0;
      if ((bowler.personality || 'COOL') === 'AGGRESSIVE') {
        bowlerStat.hotStreakBalls = 3;
        deliveryMeta.triggeredEffects.push({
          type: 'MOMENTUM_SURGE',
          playerName: bowler.name,
          personality: 'AGGRESSIVE',
          label: 'ON FIRE'
        });
      }
    } else if (outcome === '0') {
      prevStrikerForSnap.consecutiveDots = (prevStrikerForSnap.consecutiveDots || 0) + 1;
      prevStrikerForSnap.consecutiveBoundaries = 0;
    } else {
      prevStrikerForSnap.consecutiveDots = 0;
      if (outcome === '4' || outcome === '6') {
        prevStrikerForSnap.consecutiveBoundaries =
          (prevStrikerForSnap.consecutiveBoundaries || 0) + 1;
        if (
          prevStrikerForSnap.consecutiveBoundaries >= 2 &&
          (prevStrikerForSnap.personality || 'COOL') === 'AGGRESSIVE'
        ) {
          prevStrikerForSnap.hotStreakBalls = 3;
          deliveryMeta.triggeredEffects.push({
            type: 'MOMENTUM_SURGE',
            playerName: prevStrikerForSnap.name,
            personality: 'AGGRESSIVE',
            label: 'ON FIRE'
          });
        }
      } else {
        prevStrikerForSnap.consecutiveBoundaries = 0;
      }
    }

    const seenTrig = new Set();
    const uniqueTriggers = deliveryMeta.triggeredEffects.filter((t) => {
      const k = `${t.type}:${t.playerName}`;
      if (seenTrig.has(k)) return false;
      seenTrig.add(k);
      return true;
    });
    if (uniqueTriggers.length > 0 && !ballCommentaryItem) {
      const tr = uniqueTriggers[0];
      const key =
        tr.type === 'MOMENTUM_SURGE'
          ? tr.playerName === bowler.name
            ? 'MOMENTUM_SURGE_BOWL'
            : 'MOMENTUM_SURGE_BAT'
          : tr.type === 'FRUSTRATED'
          ? 'FRUSTRATED'
          : tr.type === 'ICE_IN_VEINS'
          ? tr.playerName === bowler.name
            ? 'ICE_IN_VEINS_BOWL'
            : 'ICE_IN_VEINS'
          : tr.playerName === bowler.name
          ? 'GAME_READ_BOWL'
          : 'GAME_READ_BAT';
      pushLine(
        'EVENT',
        getCommentary(key, { batter: prevStrikerForSnap.name, bowler: bowler.name, overBall }),
        overBall,
        true
      );
    } else if (uniqueTriggers.length > 0 && uniqueTriggers[0].type === 'FRUSTRATED') {
      pushLine(
        'EVENT',
        getCommentary('FRUSTRATED', { batter: prevStrikerForSnap.name, bowler: bowler.name, overBall }),
        overBall,
        true
      );
    } else if (uniqueTriggers.length > 0 && uniqueTriggers[0].type === 'ICE_IN_VEINS' && Math.random() < 0.25) {
      pushLine(
        'EVENT',
        getCommentary(
          uniqueTriggers[0].playerName === bowler.name ? 'ICE_IN_VEINS_BOWL' : 'ICE_IN_VEINS',
          { batter: prevStrikerForSnap.name, bowler: bowler.name, overBall }
        ),
        overBall,
        false
      );
    }

    // Record exact post-delivery snapshot for client-side sequential ball-by-ball ticking
    const snapBallsLeft = Math.max(0, 120 - inn.balls);
    const snapRunsNeeded = target !== null ? Math.max(0, target - inn.runs) : null;
    const snapCrr = inn.balls > 0 ? Number((inn.runs / (inn.balls / 6)).toFixed(2)) : 0;
    const snapRrr =
      target !== null && snapBallsLeft > 0
        ? Number(((snapRunsNeeded * 6) / snapBallsLeft).toFixed(2))
        : null;
    const postStriker = inn.batters[inn.strikerIdx] || prevStrikerForSnap;
    const postNonStriker = inn.batters[inn.nonStrikerIdx] || prevNonStrikerForSnap;
    const snapWinProb = calculateWinProbability(matchState);

    ballSnapshots.push({
      ballIndex: b,
      overNumber: overIdx + 1,
      ballInOver: b + 1,
      overBallLabel: overBall,
      runsThisBall: outcome === 'W' ? 0 : runsAdded + (isExtra ? 1 : 0),
      isExtra,
      extraType,
      scoreAfterBall: inn.runs,
      wicketsAfterBall: inn.wickets,
      strikerId: prevStrikerForSnap.id,
      nonStrikerId: prevNonStrikerForSnap?.id || null,
      bowlerId: bowler.id,
      strikerRuns: prevStrikerForSnap.runs,
      strikerBalls: prevStrikerForSnap.balls,
      bowlerRuns: bowlerStat.runsConceded,
      bowlerWickets: bowlerStat.wickets,
      commentary: ballCommentaryItem?.text || '',
      matchupWinner: deliveryMeta.matchupWinner,
      matchupLabel: deliveryMeta.matchupLabel,
      triggeredEffects: uniqueTriggers,
      wagonShot,
      shotAngle: wagonShot?.shotAngle ?? null,
      shotZone: wagonShot?.shotZone ?? null,
      shotDistance: wagonShot?.shotDistance ?? null,
      // Existing pacing fields (kept for full compatibility)
      ballLabel: overBall,
      outcome,
      runsAdded,
      isWicket: outcome === 'W',
      isGoldenDuck: ballGoldenDuck,
      dismissedBatterName: outcome === 'W' ? prevStrikerForSnap.name : '',
      milestoneBatter: ballMilestoneBatter,
      teamRuns: inn.runs,
      teamWickets: inn.wickets,
      ballsBowled: inn.balls,
      oversDisplay: formatOvers(inn.balls),
      crr: snapCrr,
      rrr: snapRrr,
      runsNeeded: snapRunsNeeded,
      ballsRemaining: snapBallsLeft,
      winProb: snapWinProb,
      isLhbRhbActive: Boolean(
        postStriker &&
          postNonStriker &&
          postStriker.id !== postNonStriker.id &&
          postStriker.battingHand &&
          postNonStriker.battingHand &&
          postStriker.battingHand !== postNonStriker.battingHand
      ),
      strikerStats: cloneBatterSnap(postStriker),
      nonStrikerStats: cloneBatterSnap(postNonStriker),
      bowlerStats: cloneBowlerSnap(bowlerStat),
      commentaryItem: ballCommentaryItem,
      events: ballEvents,
      drs: ballDrs,
      drsReviewsLeft: { ...inn.drsReviewsLeft },
      teamDrsLeft: {
        [inn.battingTeamId]: inn.drsReviewsLeft.batting,
        [inn.bowlingTeamId]: inn.drsReviewsLeft.bowling
      }
    });

    // === Chunked Interactive DRS Trigger (pauses mid-over for 5s captain prompt) ===
    if (interactiveDrs) {
      const isOutReviewable =
        outcome === 'W' &&
        (dismissalType === 'LBW' || dismissalType === 'CAUGHT_BEHIND') &&
        (inn.drsReviewsLeft?.batting ?? 0) > 0 &&
        Math.random() < 0.55;
      const isCloseDotAppeal =
        outcome === '0' &&
        (inn.drsReviewsLeft?.bowling ?? 0) > 0 &&
        Math.random() < 0.15;

      if (isOutReviewable || isCloseDotAppeal) {
        const revType = isOutReviewable
          ? dismissalType
          : Math.random() < 0.55
          ? 'LBW'
          : 'CAUGHT_BEHIND';
        const truth = buildInteractiveDrsTruth({
          reviewType: revType,
          onFieldDecision: isOutReviewable ? 'OUT' : 'NOT_OUT',
          batter: prevStrikerForSnap,
          bowler,
          overBall,
          inningsNo: innIdx + 1,
          battingTeamId: inn.battingTeamId,
          battingTeamName: inn.battingTeamName,
          bowlingTeamId: inn.bowlingTeamId,
          bowlingTeamName: inn.bowlingTeamName
        });
        const chunkState = {
          innIdx,
          overIdx,
          nextBallIdx: b + 1,
          overBalls: [...overBalls],
          ballSnapshots: [...ballSnapshots],
          overCommentaryLines: [...overCommentaryLines],
          overDrsReviews: [...overDrsReviews],
          overRuns,
          overWickets,
          nailBiterAlert,
          activeNames: [...activeNames],
          eventsSet: [...eventsSet],
          duckBatter,
          milestoneBatter,
          hatTrickBowler,
          clutchMode,
          clutchCallout
        };
        matchState.pendingDrs = { truth };
        matchState.activeChunk = chunkState;
        matchState.status = 'DRS_PROMPT';
        matchState.drsPromptEndsAt = Date.now() + 5000;
        matchState.overSeqId = (matchState.overSeqId || 0) + 1;
        matchState.lastOver = {
          overSeqId: matchState.overSeqId,
          overNumber: overIdx + 1,
          inningsNo: innIdx + 1,
          overNo: overIdx + 1,
          phase: overSpec.phase,
          bowlerId: bowler.id,
          bowlerName: bowler.name,
          balls: overBalls,
          ballSnapshots,
          runs: overRuns,
          wickets: overWickets,
          events: [...eventsSet],
          drs: overDrsReviews,
          awaitingDrs: true,
          drsPromptEndsAt: matchState.drsPromptEndsAt,
          commentaryLines: overCommentaryLines,
          pacing: computeOverPacing(matchState, { balls: overBalls, drs: overDrsReviews })
        };
        matchState.winProb = calculateWinProbability(matchState);
        return matchState;
      }
    }

    if (target !== null && inn.runs >= target) {
      break;
    }
  }

  if (overRuns >= 18) {
    recordTurningPoint(matchState, {
      impact: 76 + Math.min(20, overRuns - 16),
      type: 'BIG_OVER',
      inningsNo: innIdx + 1,
      overBall: `${overIdx + 1}.0`,
      title: `${overRuns}-run blitz off ${bowler.name}!`,
      detail: `Over ${overIdx + 1} swung momentum toward ${battingTeam.teamName}`
    });
  }

  bowlerStat.oversDisplay = formatOvers(bowlerStat.balls);
  bowlerStat.oversCompleted = Math.floor(bowlerStat.balls / 6);
  bowlerStat.economy =
    bowlerStat.balls > 0
      ? Number((bowlerStat.runsConceded / (bowlerStat.balls / 6)).toFixed(2))
      : 0;
  if (overBalls.length === 6 && overRuns === 0) {
    bowlerStat.maidens += 1;
  }

  inn.oversCompleted += 1;
  inn.oversDisplay = formatOvers(inn.balls);
  inn.oversFloat = inn.balls > 0 ? inn.balls / 6 : 0;
  matchState.wicketOnLastBall = Boolean(
    overBalls.length > 0 && overBalls[overBalls.length - 1] === 'W'
  );

  // Rotate strike at end of complete over
  if (overBalls.length === 6 && inn.wickets < 10 && (target === null || inn.runs < target)) {
    [inn.strikerIdx, inn.nonStrikerIdx] = [inn.nonStrikerIdx, inn.strikerIdx];
  }

  const events = [...eventsSet];
  matchState.overSeqId = (matchState.overSeqId || 0) + 1;
  const overRecord = {
    overSeqId: matchState.overSeqId,
    overNumber: overIdx + 1,
    overNo: overIdx + 1,
    phase: overSpec.phase,
    phaseMatch: overSpec.phaseMatch,
    inningsNo: innIdx + 1,
    bowlerId: bowler.id,
    bowlerName: bowler.name,
    runs: overRuns,
    wickets: overWickets,
    balls: overBalls,
    ballSnapshots,
    scoreAfter: `${inn.runs}/${inn.wickets}`,
    events,
    eventDetails: { duckBatter, milestoneBatter, hatTrickBowler },
    clutchType: clutchMode,
    clutchCallout,
    drs: overDrsReviews,
    nailBiterAlert: nailBiterAlert || null
  };
  overRecord.pacing = computeOverPacing(matchState, overRecord);
  inn.overHistory.push(overRecord);
  matchState.lastOver = overRecord;

  const chasedTarget = target !== null && inn.runs >= target;
  const inningsDone = chasedTarget || inn.wickets >= 10 || inn.oversCompleted >= 20;

  if (inningsDone) {
    finalizeInnings(inn, chasedTarget);
    if (innIdx === 0) {
      applyImpactSubsAtInningsBreak(matchState);
      if (matchState.impactSubs.length > 0 && !overRecord.events.includes('IMPACT_SUB')) {
        overRecord.events.push('IMPACT_SUB');
      }
      matchState.currentInnings = 2;
      matchState.status = 'LIVE';
    } else {
      finalizeMatchResult(matchState);
    }
  }

  matchState.winProb = calculateWinProbability(matchState);
  return matchState;
}

function getPreferredSlotIndex(preferredPosition = 'MIDDLE') {
  if (preferredPosition === 'OPENER') return 1;
  if (preferredPosition === 'TOP') return 2;
  if (preferredPosition === 'MIDDLE') return 4;
  return 7;
}

function applyImpactSubsAtInningsBreak(matchState) {
  if (!Array.isArray(matchState.impactSubs)) matchState.impactSubs = [];

  // 1) Team that batted 1st is now about to BOWL in Innings 2 -> bring in Bowling Impact Player
  const bowlingTeam = matchState.battingFirstTeam;
  if (bowlingTeam?.impactPlayer && !bowlingTeam.impactUsed) {
    const imp = bowlingTeam.impactPlayer;
    const isBowlerImp =
      imp.role === 'BOWL' ||
      (imp.role === 'AR' && (imp.ratings?.bowling || 0) >= (imp.ratings?.batting || 0));

    if (isBowlerImp) {
      const pureBatters = [...bowlingTeam.xi].sort((a, b) => {
        const aPure = a.role === 'BAT' || a.role === 'WK' ? 0 : 1;
        const bPure = b.role === 'BAT' || b.role === 'WK' ? 0 : 1;
        if (aPure !== bPure) return aPure - bPure;
        return (a.ratings?.bowling || 0) - (b.ratings?.bowling || 0);
      });
      const playerOut = pureBatters.find((p) => p.id !== bowlingTeam.captainId) || pureBatters[0];

      // Assign up to 4 optimal overs matching imp.bowlingPhase without back-to-back violations
      const overDetails = bowlingTeam.bowlingOverDetails;
      const targetPhase = imp.bowlingPhase || 'MIDDLE';
      const preferredOrder = [
        ...overDetails.map((_, i) => i).filter((i) => getOverPhase(i) === targetPhase),
        ...overDetails.map((_, i) => i).filter((i) => getOverPhase(i) !== targetPhase)
      ];

      let assigned = 0;
      const impBowlerObj = { ...imp, isCaptain: false, isImpactPlayer: true };
      const chosenIndices = new Set();

      // First replace any overs originally assigned to playerOut if legal
      for (const idx of preferredOrder) {
        if (assigned >= 4) break;
        const prevBowler = idx > 0 ? overDetails[idx - 1].bowlerId : null;
        const nextBowler = idx < 19 ? overDetails[idx + 1].bowlerId : null;
        if (prevBowler === imp.id || nextBowler === imp.id) continue;

        const curr = overDetails[idx];
        const phaseScale = getBowlingPhaseScaling(imp.bowlingPhase, idx);
        const impEff = Math.round((imp.ratings?.bowling || 55) * phaseScale.multiplier);

        if (curr.bowlerId === playerOut?.id || impEff > curr.effectiveBowling) {
          overDetails[idx] = {
            overIdx: idx,
            phase: phaseScale.overPhase,
            bowlerId: imp.id,
            bowler: impBowlerObj,
            phaseMatch: phaseScale.match,
            effectiveBowling: impEff
          };
          chosenIndices.add(idx);
          assigned += 1;
        }
      }

      if (assigned > 0 && playerOut) {
        bowlingTeam.impactUsed = true;
        matchState.impactSubs.push({
          id: `imp-${bowlingTeam.teamId}-${imp.id}`,
          teamId: bowlingTeam.teamId,
          teamName: bowlingTeam.teamName,
          teamColor: bowlingTeam.color,
          type: 'BOWL',
          inning: 2,
          playerIn: imp.name,
          playerInId: imp.id,
          playerOut: playerOut.name,
          playerOutId: playerOut.id,
          oversAssigned: assigned
        });
      }
    }
  }

  // 2) Team that bowled 1st is now about to BAT in Innings 2 -> bring in Batting Impact Player
  const battingTeam = matchState.bowlingFirstTeam;
  if (battingTeam?.impactPlayer && !battingTeam.impactUsed) {
    const imp = battingTeam.impactPlayer;
    const isBatterImp =
      imp.role === 'BAT' ||
      imp.role === 'WK' ||
      (imp.role === 'AR' && (imp.ratings?.batting || 0) > (imp.ratings?.bowling || 0));

    if (isBatterImp) {
      const inn2 = matchState.innings[1];
      const candidatesOut = [...inn2.batters].sort((a, b) => {
        const aPureBowl = a.role === 'BOWL' ? 0 : 1;
        const bPureBowl = b.role === 'BOWL' ? 0 : 1;
        if (aPureBowl !== bPureBowl) return aPureBowl - bPureBowl;
        return (a.baseBatting ?? 0) - (b.baseBatting ?? 0);
      });
      const playerOut =
        candidatesOut.find((b) => !b.isCaptain) || candidatesOut[0];

      if (playerOut) {
        // Remove lowest-batting bowler and insert Impact Batter at preferred slot (keep exactly 11 batters!)
        const remaining = inn2.batters.filter((b) => b.id !== playerOut.id);
        const insertIdx = Math.min(
          remaining.length,
          getPreferredSlotIndex(imp.preferredPosition)
        );
        const posScale = getBattingPositionScaling(imp.preferredPosition, insertIdx);
        const impBatterEntry = {
          id: imp.id,
          name: imp.name,
          role: imp.role,
          imageUrl: imp.imageUrl ?? null,
          preferredPosition: imp.preferredPosition,
          battingHand: imp.battingHand || 'RHB',
          baseBatting: imp.ratings?.batting ?? 65,
          isCaptain: false,
          isImpactPlayer: true,
          positionPct: posScale.pct,
          effectiveBatting: Math.round((imp.ratings?.batting ?? 65) * posScale.multiplier),
          slot: insertIdx + 1,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          isOut: false,
          dismissalText: 'not out'
        };
        remaining.splice(insertIdx, 0, impBatterEntry);
        inn2.batters = remaining.map((b, idx) => ({ ...b, slot: idx + 1 }));
        battingTeam.impactUsed = true;

        matchState.impactSubs.push({
          id: `imp-${battingTeam.teamId}-${imp.id}`,
          teamId: battingTeam.teamId,
          teamName: battingTeam.teamName,
          teamColor: battingTeam.color,
          type: 'BAT',
          inning: 2,
          playerIn: imp.name,
          playerInId: imp.id,
          playerOut: playerOut.name,
          playerOutId: playerOut.id,
          slot: insertIdx + 1
        });
      }
    }
  }
}

export function finishMatchInstantly(matchState) {
  if (
    matchState.status === 'TOSS' ||
    matchState.status === 'PITCH_REPORT' ||
    matchState.status === 'VENUE_PITCH_REPORT' ||
    matchState.status === 'TOSS_CALL' ||
    matchState.status === 'TOSS_FLIP' ||
    matchState.status === 'TOSS_DECISION' ||
    matchState.status === 'POST_TOSS_XI_LOCK' ||
    matchState.status === 'BOWLER_PICK' ||
    matchState.status === 'STRATEGIC_TIMEOUT'
  ) {
    matchState.status = 'LIVE';
  }
  while (matchState.status !== 'FINISHED') {
    if (matchState.status === 'SUPER_OVER_INTRO') {
      simulateSuperOverInnings(matchState, 1);
      simulateSuperOverInnings(matchState, 2);
      break;
    }
    if (matchState.status === 'SUPER_OVER_LIVE') {
      simulateSuperOverInnings(matchState, 2);
      break;
    }
    simulateNextOver(matchState);
  }
  return matchState;
}

function summarizeInnings(inn) {
  const sortedBat = [...inn.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  const topBat = sortedBat[0];
  const sortedBowl = [...inn.bowlersMap.values()].sort(
    (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded
  );
  const topBowl = sortedBowl[0];

  const battingCard = inn.batters
    .filter((b) => b.balls > 0 || b.isOut)
    .map((b) => ({
      id: b.id,
      name: b.name,
      role: b.role,
      imageUrl: b.imageUrl,
      isCaptain: Boolean(b.isCaptain),
      isImpactPlayer: Boolean(b.isImpactPlayer),
      slot: b.slot,
      positionPct: b.positionPct,
      runs: b.runs,
      balls: b.balls,
      fours: b.fours,
      sixes: b.sixes,
      strikeRate: b.balls > 0 ? Number(((b.runs * 100) / b.balls).toFixed(1)) : 0,
      isOut: b.isOut,
      dismissalText: b.dismissalText
    }));

  const bowlingCard = [...inn.bowlersMap.values()].map((bw) => ({
    id: bw.id,
    name: bw.name,
    role: bw.role,
    imageUrl: bw.imageUrl,
    isCaptain: Boolean(bw.isCaptain),
    isImpactPlayer: Boolean(bw.isImpactPlayer),
    bowlingPhase: bw.bowlingPhase,
    overs: bw.oversDisplay,
    balls: bw.balls,
    maidens: bw.maidens,
    runsConceded: bw.runsConceded,
    wickets: bw.wickets,
    economy: bw.economy
  }));

  return {
    teamId: inn.battingTeamId,
    teamName: inn.battingTeamName,
    teamColor: inn.battingTeamColor,
    bowlingTeamId: inn.bowlingTeamId,
    bowlingTeamName: inn.bowlingTeamName,
    runs: inn.runs,
    wickets: inn.wickets,
    balls: inn.balls,
    overs: inn.oversDisplay,
    oversFloat: inn.oversFloat || 20,
    topScorer: topBat ? `${topBat.name} ${topBat.runs} (${topBat.balls})` : '',
    topBowler: topBowl ? `${topBowl.name} ${topBowl.wickets}/${topBowl.runsConceded}` : '',
    battingCard,
    bowlingCard
  };
}

export function buildFinalMatchResult(matchState) {
  if (matchState.status !== 'FINISHED') {
    finishMatchInstantly(matchState);
  }
  const inn1Summary = summarizeInnings(matchState.innings[0]);
  const inn2Summary = summarizeInnings(matchState.innings[1]);

  return {
    fixtureId: matchState.fixtureId,
    matchNo: matchState.matchNo,
    stage: matchState.stage,
    title: matchState.title,
    venueId: matchState.venueId || null,
    venueName: matchState.venueName || PITCH_META[matchState.pitchType]?.label || matchState.pitchType,
    venueShortName: matchState.venueShortName || PITCH_META[matchState.pitchType]?.short || matchState.pitchType,
    pitchType: matchState.pitchType,
    pitchLabel: matchState.venueName || PITCH_META[matchState.pitchType]?.label || matchState.pitchType,
    toss: matchState.toss,
    teamA: {
      id: matchState.battingFirstTeam.teamId,
      name: matchState.battingFirstTeam.teamName,
      color: matchState.battingFirstTeam.color,
      logo: matchState.battingFirstTeam.logo,
      captainPersonality: matchState.battingFirstTeam.captainPersonality || 'COOL',
      captainAura: matchState.battingFirstTeam.captainAura || CAPTAIN_AURA_META.COOL
    },
    teamB: {
      id: matchState.bowlingFirstTeam.teamId,
      name: matchState.bowlingFirstTeam.teamName,
      color: matchState.bowlingFirstTeam.color,
      logo: matchState.bowlingFirstTeam.logo,
      captainPersonality: matchState.bowlingFirstTeam.captainPersonality || 'COOL',
      captainAura: matchState.bowlingFirstTeam.captainAura || CAPTAIN_AURA_META.COOL
    },
    firstInnings: inn1Summary,
    secondInnings: inn2Summary,
    winnerId: matchState.winnerId,
    loserId: matchState.loserId,
    resultText: matchState.resultText,
    superOver: matchState.superOver
      ? {
          team1: matchState.superOver.team1,
          team2: matchState.superOver.team2,
          firstInnings: matchState.superOver.firstInnings,
          secondInnings: matchState.superOver.secondInnings,
          winnerId: matchState.superOver.winnerId,
          resolvedBy: matchState.superOver.resolvedBy
        }
      : null,
    impactSubs: matchState.impactSubs || [],
    turningPoints: getTopTurningPoints(matchState, 4),
    mvp: matchState.mvp,
    mvpPlayer: matchState.mvpPlayer
  };
}

export function serializeLiveMatch(matchState) {
  if (!matchState) return null;
  const innIdx = matchState.currentInnings === 1 ? 0 : 1;
  const activeInn = matchState.innings[innIdx];
  const inn1 = matchState.innings[0];
  const inn2 = matchState.innings[1];
  const target = innIdx === 1 ? inn1.runs + 1 : null;

  const striker = activeInn.batters[activeInn.strikerIdx] || null;
  const nonStriker = activeInn.batters[activeInn.nonStrikerIdx] || null;

  let currentBowler = null;
  if (matchState.lastOver && matchState.lastOver.inningsNo === matchState.currentInnings) {
    currentBowler = activeInn.bowlersMap.get(matchState.lastOver.bowlerId) || null;
  } else {
    const bowlingTeam =
      innIdx === 0 ? matchState.bowlingFirstTeam : matchState.battingFirstTeam;
    const nextOverSpec = bowlingTeam.bowlingOverDetails[activeInn.oversCompleted];
    if (nextOverSpec?.bowler) {
      currentBowler = {
        id: nextOverSpec.bowler.id,
        name: nextOverSpec.bowler.name,
        role: nextOverSpec.bowler.role,
        imageUrl: nextOverSpec.bowler.imageUrl ?? null,
        bowlingPhase: nextOverSpec.bowler.bowlingPhase || null,
        bowlingType: nextOverSpec.bowler.bowlingType || null,
        personality: nextOverSpec.bowler.personality || 'COOL',
        isCaptain: Boolean(nextOverSpec.bowler.isCaptain),
        isImpactPlayer: Boolean(nextOverSpec.bowler.isImpactPlayer),
        oversDisplay: '0.0',
        maidens: 0,
        runsConceded: 0,
        wickets: 0,
        economy: 0
      };
    }
  }

  const crr =
    activeInn.balls > 0
      ? Number((activeInn.runs / (activeInn.balls / 6)).toFixed(2))
      : 0;
  const ballsRemaining = Math.max(0, 120 - activeInn.balls);
  const runsNeeded = target !== null ? Math.max(0, target - activeInn.runs) : null;
  const rrr =
    target !== null && ballsRemaining > 0
      ? Number(((runsNeeded * 6) / ballsRemaining).toFixed(2))
      : null;

  return {
    fixtureId: matchState.fixtureId,
    matchNo: matchState.matchNo,
    stage: matchState.stage,
    title: matchState.title,
    venueId: matchState.venueId || null,
    venueName: matchState.venueName || PITCH_META[matchState.pitchType]?.label || matchState.pitchType,
    venueShortName: matchState.venueShortName || PITCH_META[matchState.pitchType]?.short || matchState.pitchType,
    venueNotes: matchState.venueNotes || PITCH_META[matchState.pitchType]?.description || '',
    pitchType: matchState.pitchType,
    pitchLabel: matchState.venueName || PITCH_META[matchState.pitchType]?.label || matchState.pitchType,
    pitchPar: matchState.venuePar || PITCH_META[matchState.pitchType]?.par || '175 Par',
    toss: matchState.toss,
    status: matchState.status,
    phase: (() => {
      const s = matchState.status;
      if (s === 'VENUE_PITCH_REPORT' || s === 'PITCH_REPORT') return 'PRE_MATCH_XI';
      if (s === 'TOSS' || s === 'TOSS_CALL' || s === 'TOSS_FLIP' || s === 'TOSS_DECISION') return 'TOSS';
      if (s === 'POST_TOSS_XI_LOCK') return 'POST_TOSS_LOCK';
      if (s === 'INNINGS_BREAK') return 'INNINGS_BREAK';
      if (s === 'FINISHED') return 'COMPLETED';
      return matchState.currentInnings === 2 ? 'LIVE_INNINGS_2' : 'LIVE_INNINGS_1';
    })(),
    phaseEndsAt: matchState.phaseEndsAt ?? null,
    xiLockEndsAt: matchState.xiLockEndsAt ?? null,
    xiLockedTeamIds: matchState.xiLockedTeamIds || [],
    postTossLocked: matchState.postTossLocked || {},
    postTossResolved: Boolean(matchState.postTossResolved),
    bowlerPickEndsAt: matchState.bowlerPickEndsAt ?? null,
    drsPromptEndsAt: matchState.drsPromptEndsAt ?? null,
    drsRevealEndsAt: matchState.drsRevealEndsAt ?? null,
    drsReveal: matchState.drsReveal || null,
    pendingDrs: matchState.pendingDrs
      ? {
          id: matchState.pendingDrs.truth.id,
          reviewType: matchState.pendingDrs.truth.reviewType,
          onFieldDecision: matchState.pendingDrs.truth.onFieldDecision,
          affectedSide: matchState.pendingDrs.truth.affectedSide,
          affectedTeamId: matchState.pendingDrs.truth.affectedTeamId,
          affectedTeamName: matchState.pendingDrs.truth.affectedTeamName,
          batterName: matchState.pendingDrs.truth.batterName,
          bowlerName: matchState.pendingDrs.truth.bowlerName,
          overBall: matchState.pendingDrs.truth.overBall
        }
      : null,
    battingDrsLeft: activeInn.drsReviewsLeft?.batting ?? 2,
    bowlingDrsLeft: activeInn.drsReviewsLeft?.bowling ?? 2,
    wagonShots: (activeInn.wagonShots || []).slice(-120),
    turningPoints: getTopTurningPoints(matchState, 4),
    timeoutEndsAt: matchState.timeoutEndsAt ?? null,
    timeout: matchState.timeout || null,
    pendingTimeoutTeamId: matchState.pendingTimeoutTeamId || null,
    timeoutsRemaining: activeInn.timeoutsRemaining || { batting: 1, bowling: 1 },
    eligibleBowlers:
      matchState.status === 'BOWLER_PICK' ? getEligibleBowlersForNextOver(matchState) : [],
    tossCallerId: matchState.tossCallerId ?? null,
    tossCall: matchState.tossCall ?? null,
    tossOutcome: matchState.tossOutcome ?? null,
    overSeqId: matchState.overSeqId || 0,
    speed: matchState.speed,
    matchSpeed: `${matchState.speed || 1}x`,
    isMatchPaused: Boolean(matchState.isMatchPaused),
    nailBiterTriggered: Boolean(matchState.nailBiterTriggered),
    pacing: matchState.lastOver?.pacing || computeOverPacing(matchState, null),
    currentInnings: matchState.currentInnings,
    battingTeam: {
      id: activeInn.battingTeamId,
      name: activeInn.battingTeamName,
      color: activeInn.battingTeamColor,
      logo: activeInn.battingTeamLogo
    },
    bowlingTeam: {
      id: activeInn.bowlingTeamId,
      name: activeInn.bowlingTeamName,
      color: activeInn.bowlingTeamColor,
      logo: activeInn.bowlingTeamLogo
    },
    teamA: {
      id: matchState.battingFirstTeam.teamId,
      name: matchState.battingFirstTeam.teamName,
      color: matchState.battingFirstTeam.color,
      logo: matchState.battingFirstTeam.logo,
      captainPersonality: matchState.battingFirstTeam.captainPersonality || 'COOL',
      captainAura: matchState.battingFirstTeam.captainAura || CAPTAIN_AURA_META.COOL
    },
    teamB: {
      id: matchState.bowlingFirstTeam.teamId,
      name: matchState.bowlingFirstTeam.teamName,
      color: matchState.bowlingFirstTeam.color,
      logo: matchState.bowlingFirstTeam.logo,
      captainPersonality: matchState.bowlingFirstTeam.captainPersonality || 'COOL',
      captainAura: matchState.bowlingFirstTeam.captainAura || CAPTAIN_AURA_META.COOL
    },
    runs: activeInn.runs,
    wickets: activeInn.wickets,
    balls: activeInn.balls,
    overs: activeInn.oversDisplay,
    target,
    runsNeeded,
    ballsRemaining,
    crr,
    rrr,
    striker,
    nonStriker,
    isLhbRhbActive: Boolean(
      striker &&
        nonStriker &&
        striker.id !== nonStriker.id &&
        striker.battingHand &&
        nonStriker.battingHand &&
        striker.battingHand !== nonStriker.battingHand
    ),
    currentBowler,
    tactics: matchState.tactics || {
      battingAggression: 'BALANCED',
      bowlingIntent: 'CONTAIN',
      fieldPreset: 'BALANCED_RING'
    },
    latestDelivery: matchState.latestDelivery || null,
    lastOver: matchState.lastOver,
    events: matchState.lastOver?.events || [],
    bowlerOverrideEndsAt: matchState.bowlerOverrideEndsAt ?? null,
    wicketOnLastBall: Boolean(matchState.wicketOnLastBall),
    bowlingAttackSummary: (innIdx === 0 ? matchState.bowlingFirstTeam : matchState.battingFirstTeam).xi.map((p) => {
      const stat = activeInn.bowlersMap.get(p.id);
      const balls = stat?.balls || 0;
      const oversBowled = Math.floor(balls / 6);
      return {
        id: p.id,
        name: p.name,
        role: p.role,
        imageUrl: p.imageUrl ?? null,
        bowlingPhase: p.bowlingPhase || null,
        bowlingType: p.bowlingType || null,
        personality: p.personality || 'COOL',
        bowlingRating: computeEffectiveBowlingSkill(p, activeInn.oversCompleted, { isCaptain: false }),
        isNonBowler: isNonBowlerPlayer(p),
        oversBowled,
        oversLeft: Math.max(0, 4 - oversBowled),
        wickets: stat?.wickets || 0,
        runsConceded: stat?.runsConceded || 0
      };
    }),
    dugoutBatters: activeInn.batters
      .map((b, idx) => ({
        id: b.id,
        name: b.name,
        role: b.role,
        imageUrl: b.imageUrl ?? null,
        battingHand: b.battingHand || 'RHB',
        preferredPosition: b.preferredPosition || 'MIDDLE',
        personality: b.personality || 'COOL',
        battingRating: b.baseBatting ?? 60,
        isOut: Boolean(b.isOut),
        isAtCrease: idx === activeInn.strikerIdx || idx === activeInn.nonStrikerIdx,
        isImpactPlayer: Boolean(b.isImpactPlayer)
      }))
      .filter((b) => !b.isOut && !b.isAtCrease),
    impactSubState: {
      [matchState.battingFirstTeam.teamId]: {
        used: Boolean(matchState.battingFirstTeam.impactUsed),
        player: matchState.battingFirstTeam.impactPlayer
          ? {
              id: matchState.battingFirstTeam.impactPlayer.id,
              name: matchState.battingFirstTeam.impactPlayer.name,
              role: matchState.battingFirstTeam.impactPlayer.role,
              isOverseas: Boolean(matchState.battingFirstTeam.impactPlayer.isOverseas),
              bowlingType: matchState.battingFirstTeam.impactPlayer.bowlingType || null,
              bowlingPhase: matchState.battingFirstTeam.impactPlayer.bowlingPhase || null,
              personality: matchState.battingFirstTeam.impactPlayer.personality || 'COOL'
            }
          : null
      },
      [matchState.bowlingFirstTeam.teamId]: {
        used: Boolean(matchState.bowlingFirstTeam.impactUsed),
        player: matchState.bowlingFirstTeam.impactPlayer
          ? {
              id: matchState.bowlingFirstTeam.impactPlayer.id,
              name: matchState.bowlingFirstTeam.impactPlayer.name,
              role: matchState.bowlingFirstTeam.impactPlayer.role,
              isOverseas: Boolean(matchState.bowlingFirstTeam.impactPlayer.isOverseas),
              bowlingType: matchState.bowlingFirstTeam.impactPlayer.bowlingType || null,
              bowlingPhase: matchState.bowlingFirstTeam.impactPlayer.bowlingPhase || null,
              personality: matchState.bowlingFirstTeam.impactPlayer.personality || 'COOL'
            }
          : null
      }
    },
    matchup: getMatchupResult(striker?.personality, currentBowler?.personality),
    dewFactor: matchState.dewFactor || mapDewFromCondition(matchState.innings2Condition),
    innings2Condition: matchState.innings2Condition || 'CLEAR',
    innings2ConditionLabel:
      INNINGS2_CONDITION_LABELS[matchState.innings2Condition] || 'Clear Conditions',
    ballChanged: Boolean(matchState.ballChanged),
    ballChangedAtOver: matchState.ballChangedAtOver ?? null,
    ballChangeAvailable: isBallChangeAvailable(matchState),
    drsReviewsLeft: activeInn.drsReviewsLeft || { batting: 2, bowling: 2 },
    teamDrsLeft: {
      [activeInn.battingTeamId]: activeInn.drsReviewsLeft?.batting ?? 2,
      [activeInn.bowlingTeamId]: activeInn.drsReviewsLeft?.bowling ?? 2
    },
    impactSubs: matchState.impactSubs || [],
    superOver: matchState.superOver
      ? {
          phase: matchState.superOver.phase,
          team1: matchState.superOver.team1,
          team2: matchState.superOver.team2,
          firstInnings: matchState.superOver.firstInnings,
          secondInnings: matchState.superOver.secondInnings,
          winnerId: matchState.superOver.winnerId,
          resolvedBy: matchState.superOver.resolvedBy
        }
      : null,
    winProb: matchState.winProb,
    firstInnings: summarizeInnings(inn1),
    secondInnings: innIdx === 1 || matchState.status === 'FINISHED' ? summarizeInnings(inn2) : null,
    winnerId: matchState.winnerId,
    resultText: matchState.resultText,
    mvp: matchState.mvp,
    mvpPlayer: matchState.mvpPlayer
  };
}
