const MATCHUP_BEATS = {
  AGGRESSIVE: 'CALCULATED',
  CALCULATED: 'COOL',
  COOL: 'AGGRESSIVE'
};

export function getNextOverPhase(nextOverNumber = 1) {
  const n = Number(nextOverNumber) || 1;
  if (n <= 6) return 'POWERPLAY';
  if (n <= 15) return 'MIDDLE';
  return 'DEATH';
}

export function getTriangleEdge(bowlerPers, batterPers) {
  const bw = bowlerPers || 'COOL';
  const bt = batterPers || 'COOL';
  if (bw === bt) return 'NEUTRAL';
  if (MATCHUP_BEATS[bw] === bt) return 'COUNTERS';
  return 'COUNTERED';
}

/**
 * Deterministic bowler ranker shared across backend AFK fallback and frontend Command Center.
 */
export function rankNextBowlers({
  bowlers = [],
  currentBowlerId = null,
  striker = null,
  nextOverNumber = 1,
  venue = null,
  inningsNumber = 1,
  captainPersonality = 'COOL',
  dewFactor = 'NONE',
  ballChanged = false
} = {}) {
  const nextOverPhase = getNextOverPhase(nextOverNumber);
  const venueId = typeof venue === 'string' ? venue : venue?.venueId || venue?.id || null;
  const pitchType = typeof venue === 'object' ? venue?.pitchType : null;
  const strikerPers = striker?.personality || 'COOL';

  const eligible = [];
  const unavailable = [];

  for (const b of bowlers) {
    if (!b?.id) continue;
    const oversBowled =
      typeof b.oversBowled === 'number'
        ? b.oversBowled
        : Math.floor((Number(b.balls) || 0) / 6);
    const oversLeft = Math.max(0, 4 - oversBowled);

    if (oversBowled >= 4) {
      unavailable.push({
        ...b,
        oversBowled,
        oversLeft: 0,
        unavailableReason: '4/4 DONE'
      });
      continue;
    }
    if (currentBowlerId && b.id === currentBowlerId) {
      unavailable.push({
        ...b,
        oversBowled,
        oversLeft,
        unavailableReason: 'JUST BOWLED'
      });
      continue;
    }

    let score = Number(b.bowlingRating ?? b.ratings?.bowling ?? 50);
    const tags = [];
    const edge = getTriangleEdge(b.personality, strikerPers);
    const countersStriker = edge === 'COUNTERS';

    if (edge === 'COUNTERS') {
      const bonus = captainPersonality === 'CALCULATED' ? 15 : 12;
      score += bonus;
      tags.push({ label: 'Counters Striker', tone: 'emerald' });
    } else if (edge === 'COUNTERED') {
      score -= 8;
      tags.push({ label: 'Risky Matchup', tone: 'rose' });
    }

    const phaseMatch = Boolean(b.bowlingPhase && b.bowlingPhase === nextOverPhase);
    if (phaseMatch) {
      score += 10;
      tags.push({ label: `${nextOverPhase} Spec`, tone: 'amber' });
    }

    const isSpin = b.bowlingType === 'SPIN' || (!b.bowlingType && b.bowlingPhase === 'MIDDLE');
    const isPace = b.bowlingType === 'PACE' || (!b.bowlingType && !isSpin);

    if (
      (venueId === 'CHEPAUK' || venueId === 'EKANA' || pitchType === 'SPIN') &&
      isSpin
    ) {
      score += venueId === 'CHEPAUK' ? 11 : 8;
      tags.push({ label: 'Venue Spin Fit', tone: 'cyan' });
    } else if (
      (venueId === 'WANKHEDE' || pitchType === 'PACE') &&
      isPace &&
      nextOverPhase === 'POWERPLAY'
    ) {
      score += 8;
      tags.push({ label: 'Venue Pace Fit', tone: 'sky' });
    }

    if (inningsNumber === 2 && isSpin) {
      if (dewFactor === 'HEAVY' && !ballChanged) {
        score -= 7;
        tags.push({ label: 'Heavy Dew Risk', tone: 'orange' });
      } else if (dewFactor === 'MODERATE' && !ballChanged) {
        score -= 3;
      }
    }

    eligible.push({
      ...b,
      oversBowled,
      oversLeft,
      score: Math.round(score),
      countersStriker,
      matchupEdge: edge,
      phaseMatch,
      tags
    });
  }

  eligible.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.countersStriker !== b.countersStriker) return a.countersStriker ? -1 : 1;
    if (a.phaseMatch !== b.phaseMatch) return a.phaseMatch ? -1 : 1;
    return (b.bowlingRating ?? 0) - (a.bowlingRating ?? 0);
  });

  return { eligible, unavailable, nextOverPhase };
}
