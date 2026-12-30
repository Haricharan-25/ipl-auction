import {
  derivePlayerAttributes,
  getMatchPhase,
  selectDeliveryType,
  selectAttemptedShot,
  buildSpatialTelemetry,
  BATTING_AGGRESSION_OPTIONS,
  BOWLING_INTENT_OPTIONS,
  FIELD_PRESET_OPTIONS
} from './battingStyles.js';

function createRng(seed) {
  if (typeof seed !== 'number' || !Number.isFinite(seed)) return Math.random;
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function formatOvers(legalBalls) {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

function pickHeadline(outcome, telemetry, strikerName) {
  if (outcome.isWicket) {
    if (outcome.wicketType === 'BOWLED') return `BOWLED! Timber! ${strikerName} departs!`;
    if (outcome.wicketType === 'LBW') return `LBW! Trapped in front — ${strikerName} is out!`;
    if (outcome.wicketType === 'CAUGHT_BEHIND') return `Edged and taken behind the stumps!`;
    if (outcome.wicketType === 'STUMPED') return `Stumped! Lightning glovework removes ${strikerName}!`;
    return `Caught at ${telemetry.fielderZone.replace(/_/g, ' ')}! ${strikerName} walks!`;
  }
  if (outcome.isBoundarySix) {
    return `MASSIVE SIX over ${telemetry.fielderZone.replace(/_/g, ' ')} by ${strikerName}!`;
  }
  if (outcome.isBoundaryFour) {
    return `Crisp ${telemetry.shotType.replace(/_/g, ' ').toLowerCase()} through ${telemetry.fielderZone.replace(/_/g, ' ')} for FOUR!`;
  }
  if (outcome.batRuns === 3) return `Great running — three taken into ${telemetry.fielderZone.replace(/_/g, ' ')}.`;
  if (outcome.batRuns === 2) return `Driven into the gap for a sharp couple.`;
  if (outcome.batRuns === 1) return `Worked to ${telemetry.fielderZone.replace(/_/g, ' ')} for a single.`;
  if (telemetry.shotQuality === 'BEATEN') return `Beaten! Tight delivery flashes past the edge.`;
  return `Solid dot ball — pressure builds.`;
}

/**
 * Computes a single authoritative `DeliveryEvent` with Step A (Shot Selection)
 * and Step B (Attribute Synergy Execution).
 */
export function simulateDeliveryV2({
  striker,
  nonStriker,
  bowler,
  inningsNo = 1,
  overIndex = 0,
  ballInOver = 1,
  pitchType = 'BALANCED',
  target = null,
  totalRuns = 0,
  wickets = 0,
  legalBallsBowled = 0,
  wicketsInLast18Balls = 0,
  strikerBallsFaced = 0,
  tactics = {},
  rng = Math.random
}) {
  const phase = getMatchPhase(overIndex);
  const battingAggression = BATTING_AGGRESSION_OPTIONS.includes(tactics.battingAggression)
    ? tactics.battingAggression
    : 'BALANCED';
  const bowlingIntent = BOWLING_INTENT_OPTIONS.includes(tactics.bowlingIntent)
    ? tactics.bowlingIntent
    : phase === 'DEATH'
    ? 'DEATH_YORKERS'
    : 'CONTAIN';
  const fieldPreset = FIELD_PRESET_OPTIONS.includes(tactics.fieldPreset)
    ? tactics.fieldPreset
    : 'BALANCED_RING';

  const batAttrs = derivePlayerAttributes(striker);
  const bowlAttrs = derivePlayerAttributes(bowler);
  const bowlerRole = String(bowler?.role || 'BAT').toUpperCase();
  const isNonBowler = bowlerRole === 'BAT' || bowlerRole === 'WK';
  if (isNonBowler) {
    // Hard-cap non-bowler control & wicketSkill (never inherit batting OVR)
    const rawB = Number(bowler?.ratings?.bowling);
    const emergencyCap = Number.isFinite(rawB) && rawB >= 40 ? Math.min(52, rawB) : 36;
    bowlAttrs.control = Math.min(bowlAttrs.control, emergencyCap);
    bowlAttrs.wicketSkill = Math.min(bowlAttrs.wicketSkill, Math.min(34, emergencyCap));
  }

  // Match Pressure & RRR
  const remainingBalls = Math.max(1, 120 - legalBallsBowled);
  const rrr =
    inningsNo === 2 && target !== null
      ? Number((((target - totalRuns) * 6) / remainingBalls).toFixed(2))
      : null;
  let pressureLevel = 0;
  if (rrr !== null && rrr > 10.5) pressureLevel += clamp((rrr - 10.5) / 8, 0, 0.7);
  if (wicketsInLast18Balls >= 2) pressureLevel += 0.35;
  pressureLevel = clamp(pressureLevel, 0, 1);

  const deliveryType = selectDeliveryType({
    bowlingType: bowlAttrs.bowlingType,
    phase,
    pitchType,
    bowlingIntent,
    rng
  });

  // Step A: Shot Selection
  const shotType = selectAttemptedShot({
    battingStyle: batAttrs.battingStyle,
    phase,
    battingAggression,
    pressureLevel,
    ballsFaced: strikerBallsFaced,
    deliveryType,
    rng
  });

  // Step B: Multi-Factor Execution & Attribute Synergy
  const isSpin = bowlAttrs.bowlingType === 'SPIN';
  const skillEdge = (batAttrs.timing - bowlAttrs.control) / 100; // roughly -0.6..+0.6
  const powerFactor = batAttrs.power / 100;
  const wicketFactor = bowlAttrs.wicketSkill / 100;

  // Pitch adjustment (strip bowler perks for non-bowlers)
  let pitchRunMod = 0;
  let pitchWicketMod = 0;
  if (pitchType === 'FLAT') {
    pitchRunMod = 0.24;
    pitchWicketMod = -0.22;
  } else if (pitchType === 'PACE' && !isNonBowler) {
    pitchRunMod = phase === 'POWERPLAY' ? -0.14 : -0.06;
    pitchWicketMod = phase === 'POWERPLAY' ? 0.30 : 0.14;
  } else if (pitchType === 'SPIN' && !isNonBowler) {
    pitchRunMod = isSpin && phase === 'MIDDLE' ? -0.24 : -0.12;
    pitchWicketMod = isSpin ? 0.30 : 0.08;
  }

  // Handedness matchup (off-spin vs LHB, leg-spin vs RHB slight edge — proper bowlers only)
  const handMatchup =
    !isNonBowler &&
    ((deliveryType === 'OFF_BREAK' && batAttrs.battingHand === 'LHB') ||
      (deliveryType === 'LEG_BREAK' && batAttrs.battingHand === 'RHB'))
      ? 0.06
      : 0;

  // Set batter bonus (Anchor excels once settled)
  const setBonus =
    batAttrs.battingStyle === 'ANCHOR' && strikerBallsFaced >= 15
      ? 0.1
      : strikerBallsFaced >= 20
      ? 0.06
      : 0;

  // Field preset effects
  const slipWicketMod = !isNonBowler && fieldPreset === 'ATTACKING_SLIPS' ? 0.34 : fieldPreset === 'BOUNDARY_PROTECTION' ? -0.16 : 0;
  const fieldBoundaryMod = fieldPreset === 'ATTACKING_SLIPS' ? 0.28 : fieldPreset === 'BOUNDARY_PROTECTION' ? -0.26 : 0;
  const fieldSingleMod = fieldPreset === 'BOUNDARY_PROTECTION' ? 0.20 : 0;

  // Bowling intent effects (strip DEATH_YORKERS perk for non-bowlers -> failed full-tosses)
  const intentWicketMod = isNonBowler
    ? 0
    : bowlingIntent === 'ATTACKING'
    ? 0.18
    : bowlingIntent === 'DEATH_YORKERS' && phase === 'DEATH'
    ? 0.14
    : -0.06;
  const intentBoundaryMod = isNonBowler
    ? bowlingIntent === 'DEATH_YORKERS'
      ? 0.22
      : 0
    : bowlingIntent === 'ATTACKING'
    ? 0.16
    : bowlingIntent === 'CONTAIN'
    ? -0.14
    : -0.08;

  // Base probabilities per shot type
  let pWicket = 0.036;
  let pDot = 0.34;
  let p1 = 0.34;
  let p2 = 0.08;
  let p3 = 0.01;
  let p4 = 0.13;
  let p6 = 0.064;

  if (shotType === 'DEFENSIVE' || shotType === 'LEAVE') {
    pWicket = 0.016;
    pDot = 0.78;
    p1 = 0.18;
    p2 = 0.02;
    p3 = 0.002;
    p4 = 0.002;
    p6 = 0;
  } else if (shotType === 'ROTATE') {
    pWicket = 0.022;
    pDot = 0.24;
    p1 = 0.56;
    p2 = 0.13;
    p3 = 0.018;
    p4 = 0.03;
    p6 = 0;
  } else if (shotType === 'DRIVE' || shotType === 'PULL_CUT') {
    pWicket = 0.045;
    pDot = 0.26;
    p1 = 0.31;
    p2 = 0.10;
    p3 = 0.015;
    p4 = 0.23;
    p6 = 0.04;
  } else if (shotType === 'LOFT') {
    pWicket = 0.078;
    pDot = 0.24;
    p1 = 0.16;
    p2 = 0.05;
    p3 = 0.005;
    p4 = 0.22;
    p6 = 0.247;
  } else if (shotType === 'SLOG') {
    pWicket = 0.108;
    pDot = 0.28;
    p1 = 0.11;
    p2 = 0.04;
    p3 = 0.004;
    p4 = 0.17;
    p6 = 0.288;
  }

  // Apply Batting Style execution traits
  if (batAttrs.battingStyle === 'ANCHOR') {
    pWicket *= phase === 'POWERPLAY' || phase === 'MIDDLE' ? 0.68 : 0.85;
    pDot *= 0.9;
  } else if (batAttrs.battingStyle === 'AGGRESSIVE') {
    pWicket *= 1.18;
    p4 *= 1.15;
    p6 *= 1.15;
  } else if (batAttrs.battingStyle === 'FINISHER' && phase === 'DEATH') {
    p6 *= 1.32;
    p4 *= 1.18;
    pDot *= 0.72;
  } else if (batAttrs.battingStyle === 'TAILENDER') {
    pWicket *= 1.65;
    p4 *= 0.55;
    p6 *= 0.45;
    pDot *= 1.25;
  }

  // Apply attribute synergy & multi-factor modifiers
  const rawAggRisk = pressureLevel * 0.15;
  pWicket *= clamp(
    1 + (wicketFactor - 0.68) * 0.6 - skillEdge * 0.55 - setBonus + pitchWicketMod + slipWicketMod + intentWicketMod + handMatchup + (isNonBowler ? rawAggRisk * 0.4 : rawAggRisk),
    0.25,
    2.6
  );
  const boundaryMult = clamp(1 + skillEdge * 0.45 + setBonus + pitchRunMod + fieldBoundaryMod + intentBoundaryMod, 0.4, 2.2);
  p4 *= boundaryMult;
  p6 *= boundaryMult * clamp(0.62 + powerFactor * 0.65, 0.45, 1.55);
  p1 *= clamp(1 + fieldSingleMod + (batAttrs.timing > 78 ? 0.08 : 0), 0.7, 1.45);
  pDot *= clamp(1 - pitchRunMod * 0.6 - skillEdge * 0.25 + (bowlAttrs.control - 70) / 220, 0.45, 1.65);

  // Explicit Non-Bowler Punishment Multipliers (applied before final normalization!)
  if (isNonBowler) {
    p4 *= 1.55;
    p6 *= phase === 'DEATH' || batAttrs.battingStyle === 'FINISHER' ? 2.1 : 1.85;
    pDot *= 0.45;
    pWicket *= 0.35;
  }

  const totalW = pWicket + pDot + p1 + p2 + p3 + p4 + p6;
  const roll = rng() * totalW;

  let runs = 0;
  let isWicket = false;
  let wicketType = null;
  let shotQuality = 'TIMED';

  if (roll < pWicket) {
    isWicket = true;
    if (isNonBowler) {
      // Non-bowlers rarely get clean bowled/LBW breakthroughs
      wicketType = rng() < 0.8 ? 'CAUGHT' : rng() < 0.94 ? 'CAUGHT_BEHIND' : 'BOWLED';
      shotQuality = wicketType === 'CAUGHT_BEHIND' ? 'EDGED' : 'MISTIMED';
    } else if (deliveryType === 'YORKER' || deliveryType === 'FULL_SWING') {
      wicketType = rng() < 0.52 ? 'BOWLED' : rng() < 0.78 ? 'LBW' : 'CAUGHT_BEHIND';
      shotQuality = wicketType === 'CAUGHT_BEHIND' ? 'EDGED' : 'BEATEN';
    } else if (isSpin) {
      wicketType = rng() < 0.28 ? 'STUMPED' : rng() < 0.5 ? 'LBW' : rng() < 0.72 ? 'BOWLED' : 'CAUGHT';
      shotQuality = wicketType === 'CAUGHT' ? 'MISTIMED' : 'BEATEN';
    } else {
      wicketType = rng() < 0.24 ? 'CAUGHT_BEHIND' : 'CAUGHT';
      shotQuality = wicketType === 'CAUGHT_BEHIND' ? 'EDGED' : 'MISTIMED';
    }
  } else if (roll < pWicket + pDot) {
    runs = 0;
    shotQuality = rng() < 0.28 ? 'BEATEN' : 'TIMED';
  } else if (roll < pWicket + pDot + p1) {
    runs = 1;
    shotQuality = rng() < 0.2 ? 'MISTIMED' : 'TIMED';
  } else if (roll < pWicket + pDot + p1 + p2) {
    runs = 2;
  } else if (roll < pWicket + pDot + p1 + p2 + p3) {
    runs = 3;
  } else if (roll < pWicket + pDot + p1 + p2 + p3 + p4) {
    runs = 4;
  } else {
    runs = 6;
  }

  const outcome = {
    runs,
    batRuns: runs,
    extras: 0,
    extraType: null,
    isBoundaryFour: !isWicket && runs === 4,
    isBoundarySix: !isWicket && runs === 6,
    isWicket,
    wicketType,
    dismissedPlayerId: isWicket ? striker.id : null,
    fielderId: null
  };

  const telemetry = buildSpatialTelemetry({
    deliveryType,
    bowlingType: bowlAttrs.bowlingType,
    battingHand: batAttrs.battingHand,
    shotType,
    shotQuality,
    outcome,
    fieldPreset,
    rng
  });

  const drsEligible =
    isWicket && (wicketType === 'LBW' || wicketType === 'CAUGHT_BEHIND');

  return {
    deliveryId: `inn${inningsNo}_o${overIndex + 1}_b${ballInOver}`,
    innings: inningsNo,
    over: overIndex + 1,
    ballInOver,
    legalBall: true,
    strikerId: striker.id,
    nonStrikerId: nonStriker?.id || null,
    bowlerId: bowler.id,
    outcome,
    telemetry,
    tactics: { battingAggression, bowlingIntent, fieldPreset },
    headline: pickHeadline(outcome, telemetry, striker.name || 'Batter'),
    drs: {
      eligible: drsEligible,
      reviewType: drsEligible ? wicketType : null
    },
    _meta: {
      phase,
      battingStyle: batAttrs.battingStyle,
      rrr
    }
  };
}

/**
 * Simulates a full 20-over T20 innings using `simulateDeliveryV2` and returns complete
 * scorecard, phase breakdown, wagon wheel points, and `DeliveryEvent[]`.
 */
export function simulateInningsV2({
  battingTeam,
  bowlingTeam,
  inningsNo = 1,
  pitchType = 'BALANCED',
  target = null,
  tactics = {},
  seed = null
}) {
  const rng = createRng(seed);
  const lineup = battingTeam.slice(0, 11);
  const bowlers = bowlingTeam.filter((p) => p.role === 'BOWL' || p.role === 'AR' || (p.ratings?.bowling || 0) >= 55);
  const bowlPool = bowlers.length >= 4 ? bowlers.slice(0, 6) : bowlingTeam.slice(-5);

  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;
  let nextBatterIdx = 2;
  let strikerIdx = 0;
  let nonStrikerIdx = 1;
  let partnerRuns = 0;
  let partnerBalls = 0;

  const recentWicketsAt = [];
  const lastSixBalls = [];
  const fallOfWickets = [];
  const wagonWheel = [];
  const deliveries = [];
  const phaseStats = {
    POWERPLAY: { runs: 0, balls: 0, wickets: 0 },
    MIDDLE: { runs: 0, balls: 0, wickets: 0 },
    DEATH: { runs: 0, balls: 0, wickets: 0 }
  };

  const batterStats = new Map(
    lineup.map((p) => [
      p.id,
      {
        id: p.id,
        name: p.name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        battingStyle: derivePlayerAttributes(p).battingStyle,
        dismissed: false
      }
    ])
  );

  const bowlerStats = new Map(
    bowlPool.map((p) => [p.id, { id: p.id, name: p.name, balls: 0, runs: 0, wickets: 0 }])
  );

  let lastBowlerId = null;

  for (let over = 0; over < 20; over++) {
    if (wickets >= 10) break;
    if (target !== null && totalRuns >= target) break;

    const eligibleBowlers = bowlPool.filter(
      (b) => b.id !== lastBowlerId && (bowlerStats.get(b.id)?.balls || 0) < 24
    );
    const bowler = eligibleBowlers[over % Math.max(1, eligibleBowlers.length)] || bowlPool[0];
    lastBowlerId = bowler.id;
    const phase = getMatchPhase(over);

    for (let b = 1; b <= 6; b++) {
      if (wickets >= 10) break;
      if (target !== null && totalRuns >= target) break;

      const striker = lineup[strikerIdx];
      const nonStriker = lineup[nonStrikerIdx];
      const st = batterStats.get(striker.id);
      const bw = bowlerStats.get(bowler.id);
      const wicketsInLast18 = recentWicketsAt.filter((ballNo) => legalBalls - ballNo <= 18).length;

      const ev = simulateDeliveryV2({
        striker,
        nonStriker,
        bowler,
        inningsNo,
        overIndex: over,
        ballInOver: b,
        pitchType,
        target,
        totalRuns,
        wickets,
        legalBallsBowled: legalBalls,
        wicketsInLast18Balls: wicketsInLast18,
        strikerBallsFaced: st.balls,
        tactics,
        rng
      });

      legalBalls += 1;
      phaseStats[phase].balls += 1;
      st.balls += 1;
      bw.balls += 1;
      partnerBalls += 1;

      const label = ev.outcome.isWicket ? 'W' : String(ev.outcome.runs);
      lastSixBalls.push(label);
      if (lastSixBalls.length > 6) lastSixBalls.shift();

      let wagonWheelPoint = null;
      if (ev.outcome.isWicket) {
        wickets += 1;
        bw.wickets += 1;
        phaseStats[phase].wickets += 1;
        st.dismissed = true;
        recentWicketsAt.push(legalBalls);
        fallOfWickets.push({
          wicket: wickets,
          score: totalRuns,
          over: formatOvers(legalBalls),
          batterName: striker.name
        });
        wagonWheelPoint = {
          batterId: striker.id,
          angleDeg: ev.telemetry.shotAngleDeg,
          distanceNorm: ev.telemetry.shotDistanceNorm,
          runs: 0,
          isWicket: true
        };
        wagonWheel.push(wagonWheelPoint);
        partnerRuns = 0;
        partnerBalls = 0;
        if (nextBatterIdx < lineup.length) {
          strikerIdx = nextBatterIdx;
          nextBatterIdx += 1;
        }
      } else {
        totalRuns += ev.outcome.runs;
        st.runs += ev.outcome.runs;
        bw.runs += ev.outcome.runs;
        phaseStats[phase].runs += ev.outcome.runs;
        partnerRuns += ev.outcome.runs;
        if (ev.outcome.isBoundaryFour) st.fours += 1;
        if (ev.outcome.isBoundarySix) st.sixes += 1;
        if (ev.outcome.runs >= 1) {
          wagonWheelPoint = {
            batterId: striker.id,
            angleDeg: ev.telemetry.shotAngleDeg,
            distanceNorm: ev.telemetry.shotDistanceNorm,
            runs: ev.outcome.runs,
            isWicket: false
          };
          wagonWheel.push(wagonWheelPoint);
        }
        if (ev.outcome.runs % 2 === 1) {
          [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
        }
      }

      const oversText = formatOvers(legalBalls);
      const crr = Number(((totalRuns * 6) / Math.max(1, legalBalls)).toFixed(2));
      const remBalls = Math.max(1, 120 - legalBalls);
      const rrr =
        target !== null && totalRuns < target
          ? Number((((target - totalRuns) * 6) / remBalls).toFixed(2))
          : null;

      const curStriker = lineup[strikerIdx] || striker;
      const curNonStriker = lineup[nonStrikerIdx] || nonStriker;
      const curSt = batterStats.get(curStriker.id) || st;
      const curNst = batterStats.get(curNonStriker?.id) || st;

      ev.snapshot = {
        totalRuns,
        wickets,
        oversText,
        crr,
        rrr,
        target,
        partnership: { runs: partnerRuns, balls: partnerBalls },
        lastSixBalls: [...lastSixBalls],
        striker: {
          id: curStriker.id,
          name: curStriker.name,
          runs: curSt.runs,
          balls: curSt.balls,
          fours: curSt.fours,
          sixes: curSt.sixes,
          sr: curSt.balls > 0 ? Number(((curSt.runs * 100) / curSt.balls).toFixed(1)) : 0,
          battingStyle: curSt.battingStyle
        },
        nonStriker: {
          id: curNonStriker.id,
          name: curNonStriker.name,
          runs: curNst.runs,
          balls: curNst.balls,
          fours: curNst.fours,
          sixes: curNst.sixes,
          sr: curNst.balls > 0 ? Number(((curNst.runs * 100) / curNst.balls).toFixed(1)) : 0,
          battingStyle: curNst.battingStyle
        },
        bowler: {
          id: bowler.id,
          name: bowler.name,
          overs: formatOvers(bw.balls),
          runs: bw.runs,
          wickets: bw.wickets,
          econ: bw.balls > 0 ? Number(((bw.runs * 6) / bw.balls).toFixed(2)) : 0
        },
        fallOfWickets: [...fallOfWickets],
        wagonWheelPoint
      };

      deliveries.push(ev);
    }

    // Rotate strike at end of over
    [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
  }

  return {
    totalRuns,
    wickets,
    legalBalls,
    oversText: formatOvers(legalBalls),
    phaseStats,
    fallOfWickets,
    wagonWheel,
    batters: [...batterStats.values()],
    bowlers: [...bowlerStats.values()].filter((b) => b.balls > 0),
    deliveries
  };
}

/**
 * Weighted Player of the Match calculation (runs + SR bonus + wickets*25 + economy bonus + winner tiebreaker).
 */
export function computePlayerOfTheMatch({ innings1, innings2, winnerSide = 1 }) {
  const candidates = [];
  const collect = (inn, side) => {
    const batMap = new Map((inn?.batters || []).map((b) => [b.id, b]));
    const bowlMap = new Map((inn?.bowlers || []).map((b) => [b.id, b]));
    const ids = new Set([...batMap.keys(), ...bowlMap.keys()]);
    for (const id of ids) {
      const bt = batMap.get(id);
      const bw = bowlMap.get(id);
      const runs = bt?.runs || 0;
      const balls = bt?.balls || 0;
      const sr = balls >= 8 ? (runs * 100) / balls : 100;
      const srBonus = balls >= 8 ? Math.max(-5, Math.min(25, (sr - 125) * 0.28)) : 0;
      const wkts = bw?.wickets || 0;
      const bBalls = bw?.balls || 0;
      const econ = bBalls >= 6 ? ((bw?.runs || 0) * 6) / bBalls : 8.5;
      const econBonus = bBalls >= 6 ? Math.max(-8, Math.min(20, (8.2 - econ) * 4)) : 0;
      const winBonus = side === winnerSide ? 6 : 0;
      const impact = Number((runs + srBonus + wkts * 25 + econBonus + winBonus).toFixed(1));
      candidates.push({
        id,
        name: bt?.name || bw?.name || 'Player',
        runs,
        balls,
        wickets: wkts,
        bowlingRuns: bw?.runs || 0,
        overs: bw ? formatOvers(bw.balls) : null,
        impact
      });
    }
  };
  collect(innings1, 1);
  collect(innings2, 2);
  candidates.sort((a, b) => b.impact - a.impact);
  return candidates[0] || null;
}
