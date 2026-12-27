/**
 * Phase 4: Batting Style Archetypes, Attribute Synergy, and Outcome-Consistent Spatial Telemetry.
 * Backward compatible with all 152 players in `players.json` (derives `battingStyle` gracefully).
 */

export const BATTING_STYLES = ['AGGRESSIVE', 'ANCHOR', 'FINISHER', 'BALANCED', 'TAILENDER'];

export const BATTING_AGGRESSION_OPTIONS = ['CONSERVATIVE', 'BALANCED', 'ATTACKING', 'ALL_OUT'];
export const BOWLING_INTENT_OPTIONS = ['ATTACKING', 'CONTAIN', 'DEATH_YORKERS'];
export const FIELD_PRESET_OPTIONS = ['ATTACKING_SLIPS', 'BALANCED_RING', 'BOUNDARY_PROTECTION'];

export const DELIVERY_TYPES_PACE = ['GOOD_LENGTH', 'YORKER', 'BOUNCER', 'FULL_SWING', 'SLOWER_BALL'];
export const DELIVERY_TYPES_SPIN = ['OFF_BREAK', 'LEG_BREAK', 'GOOD_LENGTH', 'SLOWER_BALL'];

/**
 * Derives a clean batting-style archetype for any player record.
 */
export function resolveBattingStyle(player = {}) {
  if (player.battingStyle && BATTING_STYLES.includes(String(player.battingStyle).toUpperCase())) {
    return String(player.battingStyle).toUpperCase();
  }
  const bat = Number(player.ratings?.batting ?? 60);
  const role = String(player.role || 'BAT').toUpperCase();
  const pos = String(player.preferredPosition || 'MIDDLE').toUpperCase();
  const pers = String(player.personality || 'COOL').toUpperCase();
  const sr = Number(player.stats?.strikeRate ?? 128);

  if (role === 'BOWL' || bat < 48) {
    return 'TAILENDER';
  }
  if (pos === 'MIDDLE' && (sr >= 140 || pers === 'AGGRESSIVE' || role === 'AR')) {
    return 'FINISHER';
  }
  if (pers === 'AGGRESSIVE' || (pos === 'OPENER' && sr >= 138)) {
    return 'AGGRESSIVE';
  }
  if (pers === 'CALCULATED' || pers === 'COOL' || (pos === 'OPENER' && sr < 138) || pos === 'TOP') {
    return 'ANCHOR';
  }
  return 'BALANCED';
}

/**
 * Derives granular batting/bowling sub-attributes from existing player ratings & stats.
 */
export function derivePlayerAttributes(player = {}) {
  const style = resolveBattingStyle(player);
  const bat = Number(player.ratings?.batting ?? 60);
  const bowl = Number(player.ratings?.bowling ?? 40);
  const sr = Number(player.stats?.strikeRate ?? 128);
  const econ = Number(player.stats?.economy ?? 8.2);
  const wickets = Number(player.stats?.wickets ?? 10);

  // Timing / Control (0-100): Anchors & high-OVR batters excel
  const timingBase =
    bat * 0.86 +
    (style === 'ANCHOR' ? 10 : style === 'BALANCED' ? 5 : style === 'FINISHER' ? 3 : style === 'AGGRESSIVE' ? 1 : -12);
  const timing = Math.max(18, Math.min(99, Math.round(timingBase)));

  // Power (0-100): Dashers, finishers, high strike-rate batters excel
  const powerBase =
    bat * 0.72 +
    (sr - 115) * 0.38 +
    (style === 'FINISHER' ? 12 : style === 'AGGRESSIVE' ? 10 : style === 'ANCHOR' ? -4 : style === 'TAILENDER' ? -18 : 2);
  const power = Math.max(18, Math.min(99, Math.round(powerBase)));

  // Bowler Control (from economy) & Wicket-Taking threat
  const control = Math.max(20, Math.min(99, Math.round(bowl * 0.78 + (9.5 - Math.min(11, Math.max(5.5, econ))) * 6)));
  const wicketSkill = Math.max(20, Math.min(99, Math.round(bowl * 0.82 + Math.min(16, Math.sqrt(Math.max(0, wickets)) * 1.1))));

  return {
    battingStyle: style,
    timing,
    power,
    control,
    wicketSkill,
    bowlingType: player.bowlingType || (player.role === 'BOWL' ? 'PACE' : 'SPIN'),
    battingHand: player.battingHand || 'RHB'
  };
}

export function getMatchPhase(overIndex = 0) {
  if (overIndex < 6) return 'POWERPLAY';
  if (overIndex < 15) return 'MIDDLE';
  return 'DEATH';
}

function weightedPick(rng, entries) {
  let total = 0;
  for (const e of entries) total += Math.max(0, e.weight);
  if (total <= 0) return entries[0]?.key;
  let roll = rng() * total;
  for (const e of entries) {
    const w = Math.max(0, e.weight);
    if (roll < w) return e.key;
    roll -= w;
  }
  return entries[entries.length - 1]?.key;
}

/**
 * Picks a realistic delivery type based on bowler type, phase, pitch, and bowlingIntent.
 */
export function selectDeliveryType({ bowlingType, phase, pitchType, bowlingIntent, rng }) {
  const isSpin = bowlingType === 'SPIN';
  if (isSpin) {
    return weightedPick(rng, [
      { key: 'OFF_BREAK', weight: pitchType === 'SPIN' ? 42 : 34 },
      { key: 'LEG_BREAK', weight: bowlingIntent === 'ATTACKING' ? 38 : 28 },
      { key: 'GOOD_LENGTH', weight: bowlingIntent === 'CONTAIN' ? 32 : 20 },
      { key: 'SLOWER_BALL', weight: phase === 'DEATH' ? 22 : 12 }
    ]);
  }
  return weightedPick(rng, [
    { key: 'YORKER', weight: bowlingIntent === 'DEATH_YORKERS' ? 52 : phase === 'DEATH' ? 32 : 7 },
    { key: 'FULL_SWING', weight: phase === 'POWERPLAY' ? (pitchType === 'PACE' ? 38 : 28) : 12 },
    { key: 'GOOD_LENGTH', weight: bowlingIntent === 'CONTAIN' ? 34 : 28 },
    { key: 'BOUNCER', weight: bowlingIntent === 'ATTACKING' ? 24 : 12 },
    { key: 'SLOWER_BALL', weight: phase === 'DEATH' ? 26 : phase === 'MIDDLE' ? 18 : 8 }
  ]);
}

/**
 * Step A — Shot Selection (Batting Style + Phase + Aggression + RRR Pressure + Delivery Type).
 */
export function selectAttemptedShot({
  battingStyle,
  phase,
  battingAggression,
  pressureLevel,
  ballsFaced,
  deliveryType,
  rng
}) {
  const weights = {
    DEFENSIVE: 16,
    ROTATE: 30,
    DRIVE: 22,
    PULL_CUT: 14,
    LOFT: 10,
    SLOG: 6,
    LEAVE: 2
  };

  // Style-specific base tendencies
  if (battingStyle === 'AGGRESSIVE') {
    weights.DEFENSIVE *= 0.55;
    weights.LOFT *= 1.85;
    weights.SLOG *= 1.65;
    weights.PULL_CUT *= 1.35;
    if (phase === 'POWERPLAY') {
      weights.LOFT *= 1.3;
      weights.DRIVE *= 1.2;
    }
  } else if (battingStyle === 'ANCHOR') {
    weights.DEFENSIVE *= 1.25;
    weights.ROTATE *= 1.4;
    weights.DRIVE *= 1.25;
    weights.LOFT *= 0.45;
    weights.SLOG *= 0.35;
    // Accelerates gradually once set (15+ balls)
    if (ballsFaced >= 15) {
      weights.DRIVE *= 1.25;
      weights.LOFT *= 1.55;
      weights.DEFENSIVE *= 0.7;
    }
  } else if (battingStyle === 'FINISHER') {
    if (phase === 'MIDDLE') {
      weights.ROTATE *= 1.25;
      weights.DEFENSIVE *= 0.9;
      weights.SLOG *= 0.75;
    } else if (phase === 'DEATH' || pressureLevel > 0.35) {
      weights.LOFT *= 1.95;
      weights.SLOG *= 2.45;
      weights.DEFENSIVE *= 0.25;
    }
  } else if (battingStyle === 'TAILENDER') {
    weights.DEFENSIVE *= 1.45;
    weights.SLOG *= 1.35;
    weights.DRIVE *= 0.45;
    weights.ROTATE *= 0.75;
    weights.LEAVE *= 1.6;
  }

  // Live Batting Aggression tactical modifier
  if (battingAggression === 'CONSERVATIVE') {
    weights.DEFENSIVE *= 1.65;
    weights.ROTATE *= 1.3;
    weights.LOFT *= 0.42;
    weights.SLOG *= 0.28;
  } else if (battingAggression === 'ATTACKING') {
    weights.DEFENSIVE *= 0.52;
    weights.LOFT *= 1.48;
    weights.SLOG *= 1.55;
    weights.PULL_CUT *= 1.2;
  } else if (battingAggression === 'ALL_OUT') {
    weights.DEFENSIVE *= 0.22;
    weights.ROTATE *= 0.65;
    weights.LOFT *= 1.95;
    weights.SLOG *= 2.45;
  }

  // Pressure (high RRR chase / collapse recovery)
  if (pressureLevel > 0.2) {
    weights.LOFT *= 1 + pressureLevel * 0.55;
    weights.SLOG *= 1 + pressureLevel * 0.7;
    weights.DEFENSIVE *= Math.max(0.3, 1 - pressureLevel * 0.55);
  }

  // Phase scaling
  if (phase === 'DEATH') {
    weights.LOFT *= 1.35;
    weights.SLOG *= 1.55;
    weights.DEFENSIVE *= 0.35;
  }

  // Delivery reaction
  if (deliveryType === 'YORKER') {
    weights.DEFENSIVE *= 1.4;
    weights.LOFT *= 0.75;
  } else if (deliveryType === 'BOUNCER') {
    weights.PULL_CUT *= 1.7;
    weights.DRIVE *= 0.5;
  }

  return weightedPick(
    rng,
    Object.entries(weights).map(([key, weight]) => ({ key, weight }))
  );
}

const ZONES_BY_SHOT = {
  DRIVE: [
    { zone: 'COVER', angleOff: 42 },
    { zone: 'MID_OFF', angleOff: 18 },
    { zone: 'EXTRA_COVER', angleOff: 62 }
  ],
  PULL_CUT: [
    { zone: 'SQUARE_LEG', angleOff: -86 },
    { zone: 'FINE_LEG', angleOff: -124 },
    { zone: 'POINT', angleOff: 92 }
  ],
  LOFT: [
    { zone: 'LONG_ON', angleOff: -24 },
    { zone: 'LONG_OFF', angleOff: 22 },
    { zone: 'MID_WICKET', angleOff: -54 },
    { zone: 'EXTRA_COVER', angleOff: 56 }
  ],
  SLOG: [
    { zone: 'MID_WICKET', angleOff: -60 },
    { zone: 'LONG_ON', angleOff: -28 },
    { zone: 'DEEP_MID', angleOff: -72 }
  ],
  ROTATE: [
    { zone: 'MID_ON', angleOff: -35 },
    { zone: 'MID_OFF', angleOff: 32 },
    { zone: 'THIRD_MAN', angleOff: 132 },
    { zone: 'FINE_LEG', angleOff: -135 }
  ],
  DEFENSIVE: [
    { zone: 'MID_OFF', angleOff: 16 },
    { zone: 'BOWLER', angleOff: 0 },
    { zone: 'MID_ON', angleOff: -18 }
  ],
  EDGE: [
    { zone: 'SLIP', angleOff: 152 },
    { zone: 'KEEPER', angleOff: 175 },
    { zone: 'THIRD_MAN', angleOff: 138 }
  ],
  MISS: [{ zone: 'KEEPER', angleOff: 180 }],
  LEAVE: [{ zone: 'KEEPER', angleOff: 180 }]
};

/**
 * Generates guaranteed outcome-consistent spatial telemetry for Phase 5 2D Canvas animation.
 */
export function buildSpatialTelemetry({
  deliveryType,
  bowlingType,
  battingHand,
  shotType,
  shotQuality,
  outcome,
  fieldPreset,
  rng
}) {
  const isSpin = bowlingType === 'SPIN';
  const speedKph = isSpin
    ? Math.round(82 + rng() * 17)
    : deliveryType === 'SLOWER_BALL'
    ? Math.round(112 + rng() * 14)
    : deliveryType === 'YORKER'
    ? Math.round(136 + rng() * 12)
    : Math.round(132 + rng() * 18);

  const pitchX = Number(((rng() - 0.5) * 0.44).toFixed(2));
  const pitchY =
    deliveryType === 'YORKER'
      ? Number((0.88 + rng() * 0.1).toFixed(2))
      : deliveryType === 'BOUNCER'
      ? Number((0.32 + rng() * 0.16).toFixed(2))
      : deliveryType === 'FULL_SWING'
      ? Number((0.76 + rng() * 0.12).toFixed(2))
      : Number((0.56 + rng() * 0.16).toFixed(2));

  const handSign = battingHand === 'LHB' ? -1 : 1;

  // Determine exact zone + angle + distance + arc strictly matching outcome!
  const effectiveShotKey =
    outcome.wicketType === 'BOWLED' || outcome.wicketType === 'LBW'
      ? 'MISS'
      : outcome.wicketType === 'CAUGHT_BEHIND' || outcome.wicketType === 'STUMPED'
      ? 'EDGE'
      : ZONES_BY_SHOT[shotType]
      ? shotType
      : 'ROTATE';

  const zonePool = ZONES_BY_SHOT[effectiveShotKey];
  const chosenZone = zonePool[Math.floor(rng() * zonePool.length)] || { zone: 'COVER', angleOff: 40 };

  let angleDeg = ((chosenZone.angleOff * handSign) + (rng() - 0.5) * 18 + 360) % 360;
  angleDeg = Math.round(angleDeg);
  let fielderZone = chosenZone.zone;
  let shotDistanceNorm = 0.45;
  let trajectoryArc = 'GROUND';
  let finalShotType = shotType;

  if (outcome.isWicket) {
    if (outcome.wicketType === 'BOWLED' || outcome.wicketType === 'LBW') {
      trajectoryArc = 'STUMPS';
      shotDistanceNorm = 0.05;
      fielderZone = outcome.wicketType === 'BOWLED' ? 'BOWLER' : 'KEEPER';
      finalShotType = 'MISS';
    } else if (outcome.wicketType === 'CAUGHT_BEHIND' || outcome.wicketType === 'STUMPED') {
      trajectoryArc = 'CATCH';
      shotDistanceNorm = 0.16;
      fielderZone = 'KEEPER';
      finalShotType = 'EDGE';
    } else {
      trajectoryArc = 'CATCH';
      shotDistanceNorm = fieldPreset === 'ATTACKING_SLIPS' && shotQuality === 'EDGED' ? 0.18 : Number((0.55 + rng() * 0.3).toFixed(2));
      fielderZone =
        fieldPreset === 'ATTACKING_SLIPS' && shotQuality === 'EDGED'
          ? 'SLIP'
          : chosenZone.zone === 'KEEPER'
          ? 'MID_OFF'
          : chosenZone.zone;
    }
  } else if (outcome.isBoundarySix) {
    trajectoryArc = 'HIGH_LOFT';
    shotDistanceNorm = Number((1.05 + rng() * 0.16).toFixed(2));
    if (['SLIP', 'KEEPER', 'BOWLER'].includes(fielderZone)) {
      fielderZone = 'LONG_ON';
      angleDeg = Math.round(((handSign * -28) + 360) % 360);
    }
  } else if (outcome.isBoundaryFour) {
    trajectoryArc = shotType === 'LOFT' || shotType === 'SLOG' ? 'FLAT_AERIAL' : 'GROUND';
    shotDistanceNorm = 1.0;
    if (['SLIP', 'KEEPER', 'BOWLER'].includes(fielderZone)) {
      fielderZone = 'COVER';
      angleDeg = Math.round(((handSign * 42) + 360) % 360);
    }
  } else if (outcome.batRuns >= 1) {
    trajectoryArc = shotQuality === 'MISTIMED' ? 'FLAT_AERIAL' : 'GROUND';
    shotDistanceNorm =
      outcome.batRuns === 1
        ? Number((0.35 + rng() * 0.25).toFixed(2))
        : outcome.batRuns === 2
        ? Number((0.58 + rng() * 0.22).toFixed(2))
        : Number((0.76 + rng() * 0.15).toFixed(2));
  } else {
    // Dot ball
    trajectoryArc = 'GROUND';
    shotDistanceNorm = shotType === 'MISS' || shotType === 'LEAVE' ? 0.08 : Number((0.18 + rng() * 0.16).toFixed(2));
  }

  return {
    deliveryType,
    speedKph,
    ballPitchCoord: { x: pitchX, y: pitchY },
    shotType: finalShotType,
    shotQuality,
    shotAngleDeg: angleDeg,
    shotDistanceNorm,
    trajectoryArc,
    fielderZone,
    fieldPreset
  };
}
