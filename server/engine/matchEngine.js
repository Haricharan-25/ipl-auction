import { PITCH_META } from '../constants.js';
import {
  getBattingPositionScaling,
  getBowlingPhaseScaling,
  getOverPhase,
  pickOptimalPlayingXI,
  pickOptimalBowlingPlan,
  calculateXIRatings
} from '../utils/auctionRules.js';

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
  const plan =
    Array.isArray(team.bowlingPlan) && team.bowlingPlan.length === 20
      ? team.bowlingPlan
      : pickOptimalBowlingPlan(xi);

  const ratings = calculateXIRatings(xi, plan);

  const battingLineup = xi.map((p, slotIdx) => {
    const posScale = getBattingPositionScaling(p.preferredPosition, slotIdx);
    const effectiveBatting = Math.round(p.ratings.batting * posScale.multiplier);
    return {
      ...p,
      slotIdx,
      positionPct: posScale.pct,
      effectiveBatting
    };
  });

  const xiMap = new Map(xi.map((p) => [p.id, p]));
  const bowlingOverDetails = plan.map((bowlerId, overIdx) => {
    const p = xiMap.get(bowlerId) || xi[0];
    const phaseScale = getBowlingPhaseScaling(p?.bowlingPhase, overIdx);
    const baseBowl = p?.ratings?.bowling || 50;
    return {
      overIdx,
      phase: phaseScale.overPhase,
      bowlerId: p?.id || bowlerId,
      bowler: p,
      phaseMatch: phaseScale.match,
      effectiveBowling: Math.round(baseBowl * phaseScale.multiplier)
    };
  });

  return {
    teamId: team.id,
    teamName: team.teamName,
    color: team.color,
    logo: team.logo,
    xi,
    battingLineup,
    bowlingPlan: plan,
    bowlingOverDetails,
    ratings
  };
}

export function performToss(team1Prepared, team2Prepared, pitchType) {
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

  return {
    winnerId: winner.teamId,
    winnerName: winner.teamName,
    decision,
    battingFirstId: battingFirst.teamId,
    bowlingFirstId: bowlingFirst.teamId,
    pitchType,
    pitchLabel,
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
  const { overIdx, pitchType, inningsNo, wickets, ballsLeft, target, currentRuns } = context;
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

  // Batter vs Bowler rating duel
  const effBat = batter?.effectiveBatting ?? 55;
  const skillDiff = Math.max(-1.4, Math.min(1.4, (effBat - adjustedBowl) / 26));
  weights['4'] *= 1 + skillDiff * 0.22;
  weights['6'] *= 1 + skillDiff * 0.26;
  weights['1'] *= 1 + skillDiff * 0.06;
  weights['0'] *= 1 - skillDiff * 0.12;
  weights.W *= 1 - skillDiff * 0.19;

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

export function createLiveMatchState(fixture, teamsById, roomPitchType = 'RANDOM') {
  const rawA = teamsById.get(fixture.teamAId);
  const rawB = teamsById.get(fixture.teamBId);
  const prepA = prepareTeamForMatch(rawA);
  const prepB = prepareTeamForMatch(rawB);

  const pitchType = resolveMatchPitch(roomPitchType);
  const toss = performToss(prepA, prepB, pitchType);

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
    battingFirstTeam,
    bowlingFirstTeam,
    status: 'TOSS',
    speed: 1,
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

function finalizeMatchResult(matchState) {
  const inn1 = matchState.innings[0];
  const inn2 = matchState.innings[1];
  const team1 = matchState.battingFirstTeam;
  const team2 = matchState.bowlingFirstTeam;

  let winnerTeam = null;
  let loserTeam = null;
  let resultText = '';

  if (inn2.runs > inn1.runs) {
    winnerTeam = team2;
    loserTeam = team1;
    resultText = `${team2.teamName} won by ${10 - inn2.wickets} wicket${10 - inn2.wickets === 1 ? '' : 's'}`;
  } else if (inn1.runs > inn2.runs) {
    winnerTeam = team1;
    loserTeam = team2;
    resultText = `${team1.teamName} won by ${inn1.runs - inn2.runs} run${inn1.runs - inn2.runs === 1 ? '' : 's'}`;
  } else {
    // Super Over tie-breaker weighted by ratings + random swing
    const super1 = team1.ratings.overall + Math.random() * 14;
    const super2 = team2.ratings.overall + Math.random() * 14;
    winnerTeam = super1 >= super2 ? team1 : team2;
    loserTeam = winnerTeam.teamId === team1.teamId ? team2 : team1;
    resultText = `Match Tied (${winnerTeam.teamName} won Super Over)`;
  }

  matchState.status = 'FINISHED';
  matchState.winnerId = winnerTeam.teamId;
  matchState.loserId = loserTeam.teamId;
  matchState.resultText = resultText;
  matchState.winProb = calculateWinProbability(matchState);

  // Pick Player of the Match from winning team based on match impact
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
  let overRuns = 0;
  let overWickets = 0;
  const activeNames = new Set();

  for (let b = 0; b < 6; b++) {
    if (inn.wickets >= 10) break;
    if (target !== null && inn.runs >= target) break;

    const striker = inn.batters[inn.strikerIdx];
    if (!striker) break;
    activeNames.add(striker.name);

    const outcome = simulateDelivery(striker, bowler, overSpec.effectiveBowling, {
      overIdx,
      pitchType: matchState.pitchType,
      inningsNo: innIdx + 1,
      wickets: inn.wickets,
      ballsLeft: 120 - inn.balls,
      target,
      currentRuns: inn.runs
    });

    overBalls.push(outcome);
    inn.balls += 1;
    bowlerStat.balls += 1;
    striker.balls += 1;

    if (outcome === 'W') {
      inn.wickets += 1;
      bowlerStat.wickets += 1;
      overWickets += 1;
      striker.isOut = true;
      striker.dismissalText = `b ${bowler.name}`;

      if (inn.wickets < 10 && inn.nextBatterIdx < inn.batters.length) {
        inn.strikerIdx = inn.nextBatterIdx;
        inn.nextBatterIdx += 1;
      }
    } else {
      const runs = Number(outcome);
      inn.runs += runs;
      overRuns += runs;
      bowlerStat.runsConceded += runs;
      striker.runs += runs;
      if (runs === 4) striker.fours += 1;
      if (runs === 6) striker.sixes += 1;

      if (runs === 1 || runs === 3) {
        [inn.strikerIdx, inn.nonStrikerIdx] = [inn.nonStrikerIdx, inn.strikerIdx];
      }
    }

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

  const commentary = buildOverCommentary(overBalls, overRuns, overWickets, bowler.name, [
    ...activeNames
  ]);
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
    scoreAfter: `${inn.runs}/${inn.wickets}`,
    commentary
  };
  inn.overHistory.push(overRecord);
  matchState.lastOver = overRecord;

  const chasedTarget = target !== null && inn.runs >= target;
  const inningsDone = chasedTarget || inn.wickets >= 10 || inn.oversCompleted >= 20;

  if (inningsDone) {
    finalizeInnings(inn, chasedTarget);
    if (innIdx === 0) {
      matchState.currentInnings = 2;
      matchState.status = 'LIVE';
    } else {
      finalizeMatchResult(matchState);
    }
  }

  matchState.winProb = calculateWinProbability(matchState);
  return matchState;
}

export function finishMatchInstantly(matchState) {
  if (matchState.status === 'TOSS') {
    matchState.status = 'LIVE';
  }
  while (matchState.status !== 'FINISHED') {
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
    currentBowler,
    lastOver: matchState.lastOver,
    winProb: matchState.winProb,
    firstInnings: summarizeInnings(inn1),
    secondInnings: innIdx === 1 || matchState.status === 'FINISHED' ? summarizeInnings(inn2) : null,
    winnerId: matchState.winnerId,
    resultText: matchState.resultText,
    mvp: matchState.mvp,
    mvpPlayer: matchState.mvpPlayer
  };
}
