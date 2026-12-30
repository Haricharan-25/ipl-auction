export function getNextOverPhase(nextOverNumber = 1) {
  const n = Number(nextOverNumber) || 1;
  if (n <= 6) return 'POWERPLAY';
  if (n <= 15) return 'MIDDLE';
  return 'DEATH';
}

/**
 * Deterministic bowler ranker shared across backend AFK fallback and frontend Command Center.
 * Uses pure cricket factors: bowling rating, phase fit, venue/pitch, dew, and live spell state.
 */
export function rankNextBowlers({
  bowlers = [],
  currentBowlerId = null,
  nextOverNumber = 1,
  venue = null,
  inningsNumber = 1,
  dewFactor = 'NONE',
  ballChanged = false
} = {}) {
  const nextOverPhase = getNextOverPhase(nextOverNumber);
  const venueId = typeof venue === 'string' ? venue : venue?.venueId || venue?.id || null;
  const pitchType = typeof venue === 'object' ? venue?.pitchType : null;

  const eligible = [];
  const unavailable = [];

  for (const b of bowlers) {
    if (!b?.id) continue;
    const oversBowled =
      typeof b.oversBowled === 'number'
        ? b.oversBowled
        : Math.floor((Number(b.balls) || 0) / 6);
    const oversLeft = Math.max(0, 4 - oversBowled);

    if (b.impactStatus === 'SUB_OUT') {
      continue;
    }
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

    const isPartTimer = b.role === 'BAT' || b.role === 'WK' || Boolean(b.isNonBowler);
    let score = Number(b.bowlingRating ?? b.ratings?.bowling ?? 50);
    const tags = [];

    const phaseMatch = !isPartTimer && Boolean(b.bowlingPhase && b.bowlingPhase === nextOverPhase);
    if (phaseMatch) {
      score += 10;
      tags.push({ label: `${nextOverPhase} Spec`, tone: 'amber' });
    }

    const isSpin = b.bowlingType === 'SPIN' || (!b.bowlingType && b.bowlingPhase === 'MIDDLE');
    const isPace = b.bowlingType === 'PACE' || (!b.bowlingType && !isSpin);

    if (
      !isPartTimer &&
      (venueId === 'CHEPAUK' || venueId === 'EKANA' || pitchType === 'SPIN') &&
      isSpin
    ) {
      score += venueId === 'CHEPAUK' ? 11 : 8;
      tags.push({ label: 'Venue Spin Fit', tone: 'cyan' });
    } else if (
      !isPartTimer &&
      (venueId === 'WANKHEDE' || pitchType === 'PACE') &&
      isPace &&
      nextOverPhase === 'POWERPLAY'
    ) {
      score += 8;
      tags.push({ label: 'Venue Pace Fit', tone: 'sky' });
    }

    if (inningsNumber === 2 && isSpin && !isPartTimer) {
      if (dewFactor === 'HEAVY' && !ballChanged) {
        score -= 7;
        tags.push({ label: 'Heavy Dew Risk', tone: 'orange' });
      } else if (dewFactor === 'MODERATE' && !ballChanged) {
        score -= 3;
      }
    }

    // Live spell momentum adjustment for tactical clarity
    const formState = b.bowlerFormState || null;
    if (formState === 'HOT_HAND' && !isPartTimer) {
      score += 7;
      tags.unshift({ label: 'Hot Hand', tone: 'amber' });
    } else if (formState === 'PRESSURE' && !isPartTimer) {
      score += 5;
      tags.unshift({ label: 'Pressure', tone: 'emerald' });
    } else if (formState === 'UNDER_ATTACK') {
      score -= 6;
      tags.unshift({ label: 'Under Attack', tone: 'rose' });
    }

    eligible.push({
      ...b,
      oversBowled,
      oversLeft,
      score: Math.round(score),
      phaseMatch,
      tags
    });
  }

  eligible.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.phaseMatch !== b.phaseMatch) return a.phaseMatch ? -1 : 1;
    return (b.bowlingRating ?? 0) - (a.bowlingRating ?? 0);
  });

  return { eligible, unavailable, nextOverPhase };
}
