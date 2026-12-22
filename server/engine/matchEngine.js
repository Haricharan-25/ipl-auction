import { PITCH_META } from '../constants.js';
import { getCommentary } from './commentary.js';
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

export const BATTING_STANCES = ['REBUILD', 'BALANCED', 'ATTACK'];

const INNINGS2_CONDITION_LABELS = {
  HEAVY_DEW: 'Heavy Dew',
  SPIN_DETERIORATION: 'Spin Deterioration',
  CLEAR: 'Clear Conditions'
};

const CONCRETE_PITCHES = ['BATTING', 'PACE', 'SPIN', 'BALANCED'];

const PITCH_PAR = {
  BATTING: 204,
  BALANCED: 175,
  PACE: 168,
  SPIN: 158
};

export function resolveMatchPitch(roomPitchType = 'RANDOM') {
  if (roomPitchType && roomPitchType !== 'RANDOM' && PITCH_PAR[roomPitchType]) {
    return roomPitchType;
  }
  return CONCRETE_PITCHES[Math.floor(Math.random() * CONCRETE_PITCHES.length)];
}

export function prepareTeamForMatch(team) {
  const squadMap = new Map((team.squad || []).map((p) => [p.id, p]));
  const xiIds =
    Array.isArray(team.battingOrder) && team.battingOrder.length > 0
      ? team.battingOrder
      : Array.isArray(team.playingXI) && team.playingXI.length > 0
      ? team.playingXI
      : pickOptimalPlayingXI(team.squad || []);

  const xi = xiIds.map((id) => squadMap.get(id)).filter(Boolean);
  const xiSet = new Set(xi.map((p) => p.id));
  const plan =
    Array.isArray(team.bowlingPlan) && team.bowlingPlan.length === 20
      ? team.bowlingPlan
      : pickOptimalBowlingPlan(xi);

  const captainId =
    team.captainId && xiSet.has(team.captainId)
      ? team.captainId
      : pickDefaultCaptainId(xi);

  const impactCandidate = team.impactPlayerId ? squadMap.get(team.impactPlayerId) : null;
  const xiOverseas = xi.filter((p) => p.isOverseas).length;
  const impactPlayer =
    impactCandidate &&
    !xiSet.has(impactCandidate.id) &&
    xiOverseas + (impactCandidate.isOverseas ? 1 : 0) <= 4
      ? impactCandidate
      : (() => {
          const fallbackId = pickDefaultImpactPlayerId(team.squad || [], xi.map((p) => p.id));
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
    const baseBowl = p?.ratings?.bowling || 50;
    const isCaptain = p?.id === captainId;
    // Captain gets +4% Effective Bowling OVR boost
    return {
      overIdx,
      phase: phaseScale.overPhase,
      bowlerId: p?.id || bowlerId,
      bowler: p ? { ...p, isCaptain, isImpactPlayer: false } : p,
      phaseMatch: phaseScale.match,
      effectiveBowling: Math.round(baseBowl * phaseScale.multiplier * (isCaptain ? 1.04 : 1))
    };
  });

  return {
    teamId: team.id,
    teamName: team.teamName,
    color: team.color,
    logo: team.logo,
    isBot: Boolean(team.isBot),
    captainId,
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
  if (pitchType === 'SPIN') {
    return Math.random() < 0.55 ? 'SPIN_DETERIORATION' : 'CLEAR';
  }
  return Math.random() < 0.5 ? 'HEAVY_DEW' : 'CLEAR';
}

export function performToss(team1Prepared, team2Prepared, pitchType, forcedInnings2Condition = null) {
  const winner = Math.random() < 0.5 ? team1Prepared : team2Prepared;
  const loser = winner.teamId === team1Prepared.teamId ? team2Prepared : team1Prepared;

  let bowlFirstProb = 0.5;
  if (pitchType === 'BATTING') bowlFirstProb = 0.7;
  else if (pitchType === 'PACE') bowlFirstProb = 0.75;
  else if (pitchType === 'SPIN') bowlFirstProb = 0.3;

  const decision = Math.random() < bowlFirstProb ? 'BOWL' : 'BAT';
  const battingFirst = decision === 'BAT' ? winner : loser;
  const bowlingFirst = decision === 'BAT' ? loser : winner;
  const pitchLabel = PITCH_META[pitchType]?.label || pitchType;
  const innings2Condition = rollInnings2Condition(pitchType, forcedInnings2Condition);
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

function createInningsState(battingTeam, bowlingTeam) {
  const batters = battingTeam.battingLineup.map((p, idx) => ({
    id: p.id,
    name: p.name,
    role: p.role,
    imageUrl: p.imageUrl ?? null,
    preferredPosition: p.preferredPosition,
    battingHand: p.battingHand || 'RHB',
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
    battingClutchCount: 0,
    bowlingClutchCount: 0,
    drsReviewsLeft: { batting: 2, bowling: 2 },
    batters,
    bowlersMap: new Map(),
    overHistory: [],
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
      isCaptain: Boolean(bowler.isCaptain),
      isImpactPlayer: Boolean(bowler.isImpactPlayer),
      balls: 0,
      runsConceded: 0,
      wickets: 0,
      maidens: 0,
      oversDisplay: '0.0',
      economy: 0
    });
  }
  return inn.bowlersMap.get(bowler.id);
}

function isPacer(player) {
  if (!player) return true;
  if (player.bowlingPhase === 'MIDDLE' && (player.role === 'BOWL' || player.role === 'AR')) {
    return false;
  }
  return true;
}

function isSpinner(player) {
  return Boolean(player && player.bowlingPhase === 'MIDDLE');
}

function simulateDelivery(batter, bowler, effectiveBowling, context) {
  const {
    overIdx,
    pitchType,
    inningsNo,
    wickets,
    ballsLeft,
    target,
    currentRuns,
    isLhbRhb = false,
    clutchMode = null,
    battingAggression = 'BALANCED',
    innings2Condition = 'CLEAR',
    ballChanged = false
  } = context;
  const overPhase = getOverPhase(overIdx);

  // Base T20 phase distribution (calibrated for ~175 par on BALANCED)
  let weights;
  if (overPhase === 'POWERPLAY') {
    weights = { '0': 0.34, '1': 0.27, '2': 0.08, '3': 0.01, '4': 0.17, '6': 0.08, W: 0.05 };
  } else if (overPhase === 'MIDDLE') {
    weights = { '0': 0.33, '1': 0.39, '2': 0.09, '3': 0.01, '4': 0.09, '6': 0.05, W: 0.04 };
  } else {
    weights = { '0': 0.25, '1': 0.27, '2': 0.1, '3': 0.01, '4': 0.16, '6': 0.13, W: 0.08 };
  }

  let adjustedBowl = effectiveBowling;

  // Pitch effects + specialist pitch interactions
  if (pitchType === 'BATTING') {
    weights['4'] *= 1.19;
    weights['6'] *= 1.26;
    weights['1'] *= 1.05;
    weights['0'] *= 0.84;
    weights.W *= 0.78;
  } else if (pitchType === 'PACE') {
    if ((overPhase === 'POWERPLAY' || overPhase === 'DEATH') && isPacer(bowler)) {
      adjustedBowl += 6;
      weights.W *= 1.25;
      weights['4'] *= 0.9;
      weights['6'] *= 0.88;
      weights['0'] *= 1.08;
    } else {
      weights.W *= 1.08;
    }
  } else if (pitchType === 'SPIN') {
    if (overPhase === 'MIDDLE' && isSpinner(bowler)) {
      adjustedBowl += 7;
      weights.W *= 1.24;
      weights['4'] *= 0.74;
      weights['6'] *= 0.72;
      weights['0'] *= 1.18;
    } else {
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
      if (isSpinner(bowler)) {
        adjustedBowl *= 1.08;
        weights['4'] *= 0.9;
        weights['6'] *= 0.88;
        weights['0'] *= 1.1;
      } else {
        weights['4'] *= 0.96;
        weights['6'] *= 0.95;
      }
    } else if (innings2Condition === 'HEAVY_DEW') {
      if (!ballChanged) {
        effBat *= 1.06;
        adjustedBowl *= isSpinner(bowler) ? 0.92 : 0.96;
        weights['0'] *= 0.9;
        weights['4'] *= 1.06;
        weights['6'] *= 1.06;
      } else {
        effBat *= 1.02;
        adjustedBowl *= isSpinner(bowler) ? 0.97 : 0.99;
      }
    }
  }

  const skillDiff = Math.max(-1.4, Math.min(1.4, (effBat - adjustedBowl) / 26));
  weights['4'] *= 1 + skillDiff * 0.22;
  weights['6'] *= 1 + skillDiff * 0.26;
  weights['1'] *= 1 + skillDiff * 0.06;
  weights['0'] *= 1 - skillDiff * 0.12;
  weights.W *= 1 - skillDiff * 0.19;

  // Live Batting Aggression Stance modifiers
  if (battingAggression === 'REBUILD') {
    weights.W *= 0.7;
    weights['0'] *= 1.15;
    weights['1'] *= 1.18;
    weights['2'] *= 1.12;
    weights['4'] *= 0.75;
    weights['6'] *= 0.75;
  } else if (battingAggression === 'ATTACK') {
    weights['4'] *= 1.25;
    weights['6'] *= 1.25;
    weights.W *= 1.25;
    weights['0'] *= 0.76;
  }

  // Death-Over Clutch Surge / Spell modifiers
  if (clutchMode === 'BATTING') {
    weights['6'] *= 1.55;
    weights['4'] *= 1.38;
    weights['0'] *= 0.6;
    weights.W *= 0.85;
  } else if (clutchMode === 'BOWLING') {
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
      weights.W *= 1.22;
      weights['0'] *= 0.88;
    } else if (rrr < 6.5 && wickets >= 4) {
      weights['1'] *= 1.22;
      weights.W *= 0.76;
    }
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

export function getBotDesiredAggression(innIdx, inn, overIdx, target) {
  if (inn.wickets >= 3 && overIdx < 6) {
    return 'REBUILD';
  }
  const ballsLeft = Math.max(1, 120 - inn.balls);
  const rrr = target !== null ? ((target - inn.runs) * 6) / ballsLeft : null;
  if ((innIdx === 1 && rrr !== null && rrr >= 11) || (overIdx >= 15 && inn.wickets <= 5)) {
    return 'ATTACK';
  }
  return 'BALANCED';
}

function appendCommentary(matchState, entry) {
  if (!Array.isArray(matchState.commentaryFeed)) matchState.commentaryFeed = [];
  matchState.commentaryFeed.unshift(entry);
  if (matchState.commentaryFeed.length > 40) {
    matchState.commentaryFeed.length = 40;
  }
}

export function setBattingAggression(matchState, stance) {
  const normalized = String(stance || '').toUpperCase();
  if (!BATTING_STANCES.includes(normalized)) {
    return { ok: false, error: 'Invalid batting stance.' };
  }
  const innIdx = matchState.currentInnings === 1 ? 0 : 1;
  const activeInn = matchState.innings[innIdx];
  if (matchState.status === 'TOSS' || (activeInn && activeInn.balls === 0)) {
    matchState.battingAggression = normalized;
    matchState.pendingBattingAggression = null;
  } else {
    matchState.pendingBattingAggression = normalized;
  }
  return {
    ok: true,
    stance: normalized,
    queued: matchState.pendingBattingAggression !== null
  };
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
  const spin = isSpinner(bowler);
  const r = Math.random();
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

  const pitchType = resolveMatchPitch(roomPitchType);
  const toss = performToss(prepA, prepB, pitchType, options.forceInnings2Condition || null);

  const battingFirstTeam = toss.battingFirstId === prepA.teamId ? prepA : prepB;
  const bowlingFirstTeam = toss.bowlingFirstId === prepA.teamId ? prepA : prepB;

  const inn1 = createInningsState(battingFirstTeam, bowlingFirstTeam);
  const inn2 = createInningsState(bowlingFirstTeam, battingFirstTeam);

  const state = {
    fixtureId: fixture.id,
    matchNo: fixture.matchNo,
    stage: fixture.stage || 'LEAGUE',
    title: fixture.title || `Match ${fixture.matchNo}`,
    pitchType,
    toss,
    innings2Condition: toss.innings2Condition,
    ballChanged: false,
    ballChangedAtOver: null,
    battingAggression: 'BALANCED',
    pendingBattingAggression: null,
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

function buildOverCommentary(balls, overRuns, overWickets, bowlerName, batterNames) {
  if (overWickets >= 2) {
    return `Double strike from ${bowlerName}! ${overWickets} wickets fall in a dramatic over.`;
  }
  if (overWickets === 1 && overRuns >= 10) {
    return `High drama! ${bowlerName} takes a wicket, but the batters still plunder ${overRuns} runs.`;
  }
  if (overWickets === 1) {
    return `Breakthrough! ${bowlerName} strikes cleanly, conceding just ${overRuns} off the over.`;
  }
  if (balls.includes('6') && overRuns >= 14) {
    return `Carnage! Maximum into the stands — ${overRuns} runs leaked by ${bowlerName}.`;
  }
  if (balls.filter((b) => b === '4' || b === '6').length >= 2) {
    return `Boundaries flowing cleanly! ${batterNames.join(' & ')} take ${overRuns} from the over.`;
  }
  if (overRuns <= 4) {
    return `Stranglehold from ${bowlerName} — tidy over going for only ${overRuns} runs.`;
  }
  return `Steady rotation against ${bowlerName}; ${overRuns} runs added to the total.`;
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
      breatherMs: 400,
      drsHoldMs,
      totalDelayMs: 1200 + drsHoldMs
    };
  }
  if (speed === 2) {
    const drsHoldMs = hasDrs ? 2000 : 0;
    return {
      speed: 2,
      ballDelayMs: 400,
      dramaticBonusMs: 0,
      breatherMs: 1000,
      drsHoldMs,
      totalDelayMs: 3400 + drsHoldMs
    };
  }
  // Default 1x TV Broadcast
  const dramaticBonusMs = Math.min(2400, dramaticCount * 800);
  const drsHoldMs = hasDrs ? 3000 : 0;
  return {
    speed: 1,
    ballDelayMs: 800,
    dramaticBonusMs,
    breatherMs: 2000,
    drsHoldMs,
    totalDelayMs: 6800 + dramaticBonusMs + drsHoldMs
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
export function simulateNextOver(matchState) {
  if (matchState.status === 'FINISHED') return matchState;
  if (matchState.status === 'TOSS') {
    matchState.status = 'LIVE';
  }

  const innIdx = matchState.currentInnings === 1 ? 0 : 1;
  const inn = matchState.innings[innIdx];
  const battingTeam =
    innIdx === 0 ? matchState.battingFirstTeam : matchState.bowlingFirstTeam;
  const bowlingTeam =
    innIdx === 0 ? matchState.bowlingFirstTeam : matchState.battingFirstTeam;

  const overIdx = inn.oversCompleted;
  if (overIdx >= 20 || inn.completed) {
    finalizeInnings(inn, false);
    if (innIdx === 0) {
      matchState.currentInnings = 2;
      matchState.status = 'LIVE';
      return simulateNextOver(matchState);
    }
    finalizeMatchResult(matchState);
    return matchState;
  }

  const overSpec = bowlingTeam.bowlingOverDetails[overIdx] || bowlingTeam.bowlingOverDetails[0];
  const bowler = overSpec.bowler;
  const bowlerStat = getOrCreateBowlerStat(inn, bowler);

  const target = innIdx === 1 ? matchState.innings[0].runs + 1 : null;
  const overBalls = [];
  const ballSnapshots = [];
  const overCommentaryLines = [];
  const overDrsReviews = [];
  let overRuns = 0;
  let overWickets = 0;
  let nailBiterAlert = '';
  const activeNames = new Set();
  const eventsSet = new Set();
  let duckBatter = '';
  let milestoneBatter = '';
  let hatTrickBowler = '';
  let clutchMode = null;
  let clutchCallout = '';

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

  // Apply queued batting aggression change cleanly at start of over (or Bot AI stance update)
  if (matchState.pendingBattingAggression) {
    if (matchState.pendingBattingAggression !== matchState.battingAggression) {
      matchState.battingAggression = matchState.pendingBattingAggression;
      pushLine(
        'EVENT',
        getCommentary('AGGRESSION_CHANGE', {
          team: battingTeam.teamName,
          stance: matchState.battingAggression
        }),
        `${overIdx}.0`,
        true
      );
    }
    matchState.pendingBattingAggression = null;
  } else if (battingTeam.isBot) {
    const desired = getBotDesiredAggression(innIdx, inn, overIdx, target);
    if (desired !== matchState.battingAggression) {
      matchState.battingAggression = desired;
      pushLine(
        'EVENT',
        getCommentary('AGGRESSION_CHANGE', {
          team: battingTeam.teamName,
          stance: desired
        }),
        `${overIdx}.0`,
        true
      );
    }
  }

  // Death-Over Clutch evaluation (Overs 16–20)
  if (overIdx >= 15) {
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
  for (let b = 0; b < 6; b++) {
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
    let outcome = simulateDelivery(striker, bowler, overSpec.effectiveBowling, {
      overIdx,
      pitchType: matchState.pitchType,
      inningsNo: innIdx + 1,
      wickets: inn.wickets,
      ballsLeft: 120 - inn.balls,
      target,
      currentRuns: inn.runs,
      isLhbRhb,
      clutchMode,
      battingAggression: matchState.battingAggression || 'BALANCED',
      innings2Condition: matchState.innings2Condition || 'CLEAR',
      ballChanged: Boolean(matchState.ballChanged)
    });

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

      if (inn.wickets < 10 && inn.nextBatterIdx < inn.batters.length) {
        inn.strikerIdx = inn.nextBatterIdx;
        inn.nextBatterIdx += 1;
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

    if (target !== null && inn.runs >= target) {
      break;
    }
  }

  bowlerStat.oversDisplay = formatOvers(bowlerStat.balls);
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

  // Rotate strike at end of complete over
  if (overBalls.length === 6 && inn.wickets < 10 && (target === null || inn.runs < target)) {
    [inn.strikerIdx, inn.nonStrikerIdx] = [inn.nonStrikerIdx, inn.strikerIdx];
  }

  const baseCommentary = buildOverCommentary(overBalls, overRuns, overWickets, bowler.name, [
    ...activeNames
  ]);
  const events = [...eventsSet];
  const overSummaryText = clutchCallout ? `${clutchCallout} ${baseCommentary}` : baseCommentary;
  const overRecord = {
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
    commentaryLines: overCommentaryLines,
    overSummary: {
      overNo: overIdx + 1,
      inningsNo: innIdx + 1,
      runs: overRuns,
      wickets: overWickets,
      scoreAfter: `${inn.runs}/${inn.wickets}`,
      bowlerName: bowler.name,
      text: overSummaryText
    },
    nailBiterAlert: nailBiterAlert || null,
    commentary: overSummaryText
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
      matchState.battingAggression = 'BALANCED';
      matchState.pendingBattingAggression = null;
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
  if (matchState.status === 'TOSS') {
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
    pitchType: matchState.pitchType,
    pitchLabel: PITCH_META[matchState.pitchType]?.label || matchState.pitchType,
    toss: matchState.toss,
    teamA: {
      id: matchState.battingFirstTeam.teamId,
      name: matchState.battingFirstTeam.teamName,
      color: matchState.battingFirstTeam.color,
      logo: matchState.battingFirstTeam.logo
    },
    teamB: {
      id: matchState.bowlingFirstTeam.teamId,
      name: matchState.bowlingFirstTeam.teamName,
      color: matchState.bowlingFirstTeam.color,
      logo: matchState.bowlingFirstTeam.logo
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
    pitchType: matchState.pitchType,
    pitchLabel: PITCH_META[matchState.pitchType]?.label || matchState.pitchType,
    pitchPar: PITCH_META[matchState.pitchType]?.par || '175 Par',
    toss: matchState.toss,
    status: matchState.status,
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
      logo: matchState.battingFirstTeam.logo
    },
    teamB: {
      id: matchState.bowlingFirstTeam.teamId,
      name: matchState.bowlingFirstTeam.teamName,
      color: matchState.bowlingFirstTeam.color,
      logo: matchState.bowlingFirstTeam.logo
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
    lastOver: matchState.lastOver,
    events: matchState.lastOver?.events || [],
    commentaryFeed: (matchState.commentaryFeed || []).slice(0, 40),
    battingAggression: matchState.battingAggression || 'BALANCED',
    pendingBattingAggression: matchState.pendingBattingAggression || null,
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
