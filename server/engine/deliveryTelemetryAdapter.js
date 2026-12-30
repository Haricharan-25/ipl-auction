import {
  buildSpatialTelemetry,
  derivePlayerAttributes,
  getMatchPhase,
  BATTING_AGGRESSION_OPTIONS,
  BOWLING_INTENT_OPTIONS,
  FIELD_PRESET_OPTIONS
} from './battingStyles.js';

export function normalizeTactics(raw = {}, overIndex = 0) {
  const phase = getMatchPhase(overIndex);
  return {
    battingAggression: BATTING_AGGRESSION_OPTIONS.includes(raw?.battingAggression)
      ? raw.battingAggression
      : 'BALANCED',
    bowlingIntent: BOWLING_INTENT_OPTIONS.includes(raw?.bowlingIntent)
      ? raw.bowlingIntent
      : phase === 'DEATH'
      ? 'DEATH_YORKERS'
      : 'CONTAIN',
    fieldPreset: FIELD_PRESET_OPTIONS.includes(raw?.fieldPreset)
      ? raw.fieldPreset
      : 'BALANCED_RING'
  };
}

/**
 * Adapts a server-authoritative `matchEngine.js` ball snapshot into the exact
 * canonical Phase 4 `DeliveryEvent` contract (Phase 5 2D Canvas ready!).
 */
export function buildDeliveryEventFromSnapshot({
  ball,
  ballIndex = 0,
  inningsNo = 1,
  overNo = 1,
  deliverySeq = 0,
  runningOverBalls = [],
  lastOver = {},
  matchState = {},
  tactics = {}
}) {
  const outcomeStr = String(ball?.outcome ?? '0');
  const isWicket = outcomeStr === 'W' || Boolean(ball?.isWicket);
  const runs = isWicket ? 0 : Math.max(0, Number(ball?.runsAdded ?? outcomeStr) || 0);
  const wicketType = isWicket
    ? String(ball?.wicketType || (ball?.drs?.reviewType === 'LBW' ? 'LBW' : 'CAUGHT')).toUpperCase()
    : null;

  const outcome = {
    runs,
    batRuns: runs,
    extras: 0,
    extraType: null,
    isBoundaryFour: !isWicket && runs === 4,
    isBoundarySix: !isWicket && runs === 6,
    isWicket,
    wicketType,
    dismissedPlayerId: isWicket ? ball?.dismissedBatterId || ball?.strikerStats?.id || null : null,
    fielderId: null
  };

  const normTactics = normalizeTactics(tactics, Math.max(0, overNo - 1));
  const strikerHand = ball?.strikerStats?.battingHand || 'RHB';
  const bowlerType = ball?.bowlerStats?.bowlingType || 'PACE';
  const deliveryType =
    bowlerType === 'SPIN'
      ? ball?.outcome === 'W' ? 'LEG_BREAK' : 'OFF_BREAK'
      : overNo >= 16 && normTactics.bowlingIntent === 'DEATH_YORKERS'
      ? 'YORKER'
      : overNo <= 6
      ? 'FULL_SWING'
      : 'GOOD_LENGTH';

  const shotType = isWicket
    ? wicketType === 'BOWLED' || wicketType === 'LBW'
      ? 'MISS'
      : wicketType === 'CAUGHT_BEHIND' || wicketType === 'STUMPED'
      ? 'EDGE'
      : 'LOFT'
    : runs === 6
    ? 'SLOG'
    : runs === 4
    ? 'DRIVE'
    : runs >= 1
    ? 'ROTATE'
    : 'DEFENSIVE';

  const shotQuality = isWicket
    ? wicketType === 'BOWLED' || wicketType === 'LBW'
      ? 'BEATEN'
      : wicketType === 'CAUGHT_BEHIND'
      ? 'EDGED'
      : 'MISTIMED'
    : runs >= 4
    ? 'TIMED'
    : runs === 0
    ? 'TIMED'
    : 'TIMED';

  // Deterministic pseudo-RNG seeded by innings/over/ball so telemetry stays consistent across reconnects
  let seed = (inningsNo * 10000 + overNo * 100 + (ballIndex + 1)) >>> 0;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const telemetry = buildSpatialTelemetry({
    deliveryType,
    bowlingType: bowlerType,
    battingHand: strikerHand,
    shotType,
    shotQuality,
    outcome,
    fieldPreset: normTactics.fieldPreset,
    rng
  });

  // Preserve engine's exact shot angle if present and compatible
  if (typeof ball?.shotAngle === 'number' && !isWicket && runs >= 1) {
    telemetry.shotAngleDeg = Math.round(((ball.shotAngle % 360) + 360) % 360);
  }

  const strikerAttrs = derivePlayerAttributes({
    ratings: { batting: ball?.strikerStats?.batting ?? 78, bowling: 30 },
    role: ball?.strikerStats?.role || 'BAT',
    preferredPosition: ball?.strikerStats?.preferredPosition || 'TOP',
    personality: ball?.strikerStats?.personality || 'COOL',
    stats: { strikeRate: ball?.strikerStats?.sr ?? 130 }
  });

  const nonStrikerAttrs = derivePlayerAttributes({
    ratings: { batting: ball?.nonStrikerStats?.batting ?? 75, bowling: 30 },
    role: ball?.nonStrikerStats?.role || 'BAT',
    preferredPosition: ball?.nonStrikerStats?.preferredPosition || 'MIDDLE',
    personality: ball?.nonStrikerStats?.personality || 'COOL',
    stats: { strikeRate: ball?.nonStrikerStats?.sr ?? 128 }
  });

  const wagonWheelPoint =
    isWicket || runs >= 1
      ? {
          batterId: ball?.strikerStats?.id || null,
          angleDeg: telemetry.shotAngleDeg,
          distanceNorm: telemetry.shotDistanceNorm,
          runs,
          isWicket
        }
      : null;

  const strikerName = ball?.strikerStats?.name || 'Batter';
  const headline = isWicket
    ? `${wicketType?.replace(/_/g, ' ')}! ${strikerName} departs!`
    : runs === 6
    ? `MASSIVE SIX over ${telemetry.fielderZone.replace(/_/g, ' ')} by ${strikerName}!`
    : runs === 4
    ? `Crisp ${telemetry.shotType.replace(/_/g, ' ').toLowerCase()} for FOUR!`
    : runs === 0
    ? 'Tight dot ball.'
    : `${runs} run${runs === 1 ? '' : 's'} to ${telemetry.fielderZone.replace(/_/g, ' ')}.`;

  const innIdx = inningsNo === 1 ? 0 : 1;
  const inn = matchState?.innings?.[innIdx] || {};
  const fowList = Array.isArray(inn.fallOfWickets)
    ? inn.fallOfWickets.slice(-10).map((f, i) => ({
        wicket: f.wicket || i + 1,
        score: f.score ?? f.runs ?? 0,
        over: f.over || f.oversDisplay || '',
        batterName: f.batterName || f.name || ''
      }))
    : [];

  return {
    deliverySeq: Number(deliverySeq) || 0,
    deliveryId: `inn${inningsNo}_o${overNo}_b${ballIndex + 1}_s${deliverySeq || 0}`,
    innings: inningsNo,
    over: overNo,
    ballInOver: ballIndex + 1,
    legalBall: !['WIDE', 'NO_BALL'].includes(String(ball?.extraType || '').toUpperCase()),
    strikerId: ball?.strikerStats?.id || null,
    nonStrikerId: ball?.nonStrikerStats?.id || null,
    bowlerId: lastOver?.bowlerId || ball?.bowlerStats?.id || null,
    outcome,
    telemetry,
    tactics: normTactics,
    headline,
    drs: {
      eligible: Boolean(ball?.drs),
      reviewType: ball?.drs?.reviewType || null
    },
    snapshot: {
      deliverySeq: Number(deliverySeq) || 0,
      totalRuns: Number(ball?.scoreAfterBall ?? ball?.teamRuns ?? 0),
      wickets: Number(ball?.wicketsAfterBall ?? ball?.teamWickets ?? 0),
      oversText: String(ball?.overBallLabel || ball?.oversDisplay || `${overNo - 1}.${ballIndex + 1}`),
      crr: Number(ball?.crr ?? 0),
      rrr: ball?.rrr !== undefined ? ball.rrr : null,
      target: matchState?.innings?.[0] && inningsNo === 2 ? matchState.innings[0].runs + 1 : null,
      partnership: {
        runs: Number(inn.currentPartnershipRuns ?? 0),
        balls: Number(inn.currentPartnershipBalls ?? 0)
      },
      currentOverBalls: runningOverBalls.length > 0 ? [...runningOverBalls] : (lastOver?.balls || []).slice(0, ballIndex + 1).map(String),
      lastSixBalls: (runningOverBalls.length > 0 ? runningOverBalls : (lastOver?.balls || []).slice(0, ballIndex + 1)).slice(-6).map(String),
      striker: ball?.strikerStats
        ? {
            id: ball.strikerStats.id,
            name: ball.strikerStats.name,
            runs: Number(ball.strikerStats.runs) || 0,
            balls: Number(ball.strikerStats.balls) || 0,
            fours: Number(ball.strikerStats.fours) || 0,
            sixes: Number(ball.strikerStats.sixes) || 0,
            sr:
              ball.strikerStats.balls > 0
                ? Number(((ball.strikerStats.runs * 100) / ball.strikerStats.balls).toFixed(1))
                : 0,
            battingStyle: strikerAttrs.battingStyle
          }
        : null,
      nonStriker: ball?.nonStrikerStats
        ? {
            id: ball.nonStrikerStats.id,
            name: ball.nonStrikerStats.name,
            runs: Number(ball.nonStrikerStats.runs) || 0,
            balls: Number(ball.nonStrikerStats.balls) || 0,
            fours: Number(ball.nonStrikerStats.fours) || 0,
            sixes: Number(ball.nonStrikerStats.sixes) || 0,
            sr:
              ball.nonStrikerStats.balls > 0
                ? Number(((ball.nonStrikerStats.runs * 100) / ball.nonStrikerStats.balls).toFixed(1))
                : 0,
            battingStyle: nonStrikerAttrs.battingStyle
          }
        : null,
      bowler: ball?.bowlerStats
        ? {
            id: ball.bowlerStats.id || lastOver?.bowlerId || null,
            name: ball.bowlerStats.name || lastOver?.bowlerName || 'Bowler',
            overs: String(ball.bowlerStats.oversDisplay || ball.bowlerStats.overs || '0.0'),
            runs: Number(ball.bowlerStats.runsConceded ?? ball.bowlerStats.runs ?? 0),
            wickets: Number(ball.bowlerStats.wickets) || 0,
            econ: Number(ball.bowlerStats.economy ?? ball.bowlerStats.econ ?? 0)
          }
        : null,
      fallOfWickets: fowList,
      wagonWheelPoint,
      matchupEdge: ball?.matchupEdge || matchState?.matchupEdge || null
    }
  };
}
