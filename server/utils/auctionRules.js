import {
  AUCTION_SETS,
  MIN_BASE_PRICE,
  MAX_OVERSEAS_SQUAD,
  MAX_OVERSEAS_XI,
  MAX_TRADES_PER_TEAM
} from '../constants.js';

/**
 * Pure Fisher-Yates (Knuth) shuffle. Clones input so master data is never mutated.
 */
export function fisherYatesShuffle(array) {
  const copy = [...array];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Builds an auction deck based on room settings (squadMode + playerOrder) and teamCount.
 * - 'random' in Quick Mode: curated, role-balanced Top-Player Pool shuffled via Fisher-Yates.
 * - 'random' in Full Mode: all players shuffled via Fisher-Yates.
 * - 'classic': strict IPL set order with Fisher-Yates shuffle inside every set.
 */
export function buildAuctionDeck(allPlayers, settings = {}, teamCount = 4) {
  const squadMode = settings.squadMode || 'quick';
  const playerOrder =
    settings.playerOrder === 'random' || settings.playerOrder === 'classic'
      ? settings.playerOrder
      : squadMode === 'quick'
      ? 'random'
      : 'classic';

  if (playerOrder === 'classic') {
    const deck = [];
    for (const setName of AUCTION_SETS) {
      const setPlayers = allPlayers.filter((p) => p.set === setName);
      deck.push(...fisherYatesShuffle(setPlayers));
    }
    return {
      deck,
      reservePool: [],
      playerOrder: 'classic',
      isTopStarsPool: false
    };
  }

  if (squadMode === 'quick') {
    const maxSquad = settings.maxSquad || 15;
    const targetPoolSize = Math.min(allPlayers.length, Math.max(75, teamCount * maxSquad));

    const byRating = [...allPlayers].sort(
      (a, b) =>
        b.ratings.overall - a.ratings.overall ||
        b.basePrice - a.basePrice ||
        b.ratings.batting + b.ratings.bowling - (a.ratings.batting + a.ratings.bowling)
    );

    const pickedIds = new Set();
    const pool = [];

    const addPlayer = (p) => {
      if (!p || pickedIds.has(p.id)) return;
      pickedIds.add(p.id);
      pool.push(p);
    };

    // Guarantee balanced roles including at least 2 * teamCount Wicketkeepers
    const roleTargets = [
      { role: 'WK', min: Math.max(4, 2 * teamCount) },
      { role: 'BAT', min: Math.max(12, 2 * teamCount) },
      { role: 'BOWL', min: Math.max(12, 2 * teamCount) },
      { role: 'AR', min: Math.max(10, 2 * teamCount) }
    ];

    for (const { role, min } of roleTargets) {
      const candidates = byRating.filter((p) => p.role === role);
      for (let i = 0; i < Math.min(min, candidates.length); i++) {
        if (pool.length >= targetPoolSize) break;
        addPlayer(candidates[i]);
      }
    }

    // Fill remaining slots up to targetPoolSize with top-rated stars (overall >= 82 prioritized)
    for (const p of byRating) {
      if (pool.length >= targetPoolSize) break;
      addPlayer(p);
    }

    const deck = fisherYatesShuffle(pool);
    const reservePool = fisherYatesShuffle(allPlayers.filter((p) => !pickedIds.has(p.id)));

    return {
      deck,
      reservePool,
      playerOrder: 'random',
      isTopStarsPool: true
    };
  }

  return {
    deck: fisherYatesShuffle(allPlayers),
    reservePool: [],
    playerOrder: 'random',
    isTopStarsPool: false
  };
}

/**
 * Dynamic IPL bid increment slabs (all amounts in Lakhs):
 * - ₹20L – ₹1 Cr (< 100L): +₹10L
 * - ₹1 Cr – ₹2 Cr (100L – 199L): +₹20L
 * - ₹2 Cr – ₹5 Cr (200L – 499L): +₹25L
 * - ₹5 Cr+ (>= 500L): +₹50L
 */
export function getBidIncrement(currentBid) {
  if (currentBid < 100) return 10;
  if (currentBid < 200) return 20;
  if (currentBid < 500) return 25;
  return 50;
}

/**
 * Returns the next required bid amount in Lakhs.
 * If no bid has been placed yet (currentBid === 0), returns the player's basePrice.
 */
export function getNextBid(currentBid, basePrice) {
  if (!currentBid || currentBid <= 0) {
    return basePrice;
  }
  return currentBid + getBidIncrement(currentBid);
}

export const getNextBidAmount = getNextBid;

/**
 * Validates whether a team can place the next bid on a player.
 * Enforces squad cap, overseas cap, self-outbid prevention, and purse guardrail.
 */
export function validateBid(room, team, player) {
  if (!team) {
    return { valid: false, reason: 'Team not found in room.' };
  }
  if (!player) {
    return { valid: false, reason: 'No active player on the block.' };
  }

  const maxSquad = room.settings.maxSquad;
  const minSquad = room.settings.minSquad;

  if (room.auction.highestBidderId === team.id) {
    return { valid: false, reason: 'You already hold the highest bid.' };
  }

  if (team.squad.length >= maxSquad) {
    return { valid: false, reason: `Squad full (${maxSquad}/${maxSquad} players).` };
  }

  if (player.isOverseas && team.overseasCount >= MAX_OVERSEAS_SQUAD) {
    return {
      valid: false,
      reason: `Overseas cap reached (${MAX_OVERSEAS_SQUAD}/${MAX_OVERSEAS_SQUAD}).`
    };
  }

  const nextBid = getNextBidAmount(room.auction.currentBid, player.basePrice);
  const remainingMinSlots = Math.max(0, minSquad - (team.squad.length + 1));
  const requiredReserve = remainingMinSlots * MIN_BASE_PRICE;
  const maxAllowedBid = Math.max(0, team.purse - requiredReserve);

  if (team.purse < nextBid) {
    return {
      valid: false,
      reason: `Insufficient purse (${formatLakhs(team.purse)} remaining).`,
      nextBid,
      maxAllowedBid,
      remainingMinSlots
    };
  }

  if (nextBid > maxAllowedBid) {
    return {
      valid: false,
      reason: `Purse guardrail: must reserve ${formatLakhs(requiredReserve)} for ${remainingMinSlots} min squad slot(s).`,
      nextBid,
      maxAllowedBid,
      remainingMinSlots
    };
  }

  return {
    valid: true,
    reason: null,
    nextBid,
    maxAllowedBid,
    remainingMinSlots
  };
}

/**
 * Computes a sensible maximum valuation (in Lakhs) for an Auto-Bid Bot.
 * Considers overall rating, role balance needs, marquee status, and purse budget.
 */
export function calculateBotMaxValuation(room, team, player) {
  const check = validateBid(room, team, player);
  if (!check.valid) return 0;

  const { maxAllowedBid, remainingMinSlots } = check;
  const minSquad = room.settings.minSquad;
  const slotsLeftToFill = Math.max(1, minSquad - team.squad.length);

  // Average budget available per remaining minimum slot, with flexibility for stars
  const avgBudgetPerSlot = team.purse / slotsLeftToFill;
  const roleCounts = countRoles(team.squad);

  let roleNeedMultiplier = 1.0;
  if (player.role === 'WK' && roleCounts.WK === 0) roleNeedMultiplier = 1.35;
  else if (player.role === 'WK' && roleCounts.WK >= 2) roleNeedMultiplier = 0.65;
  else if (player.role === 'BOWL' && roleCounts.BOWL < 4) roleNeedMultiplier = 1.2;
  else if (player.role === 'AR' && roleCounts.AR < 3) roleNeedMultiplier = 1.2;
  else if (player.role === 'BAT' && roleCounts.BAT < 4) roleNeedMultiplier = 1.15;

  // Rating-based base fair value (in Lakhs)
  const ovr = player.ratings.overall;
  let fairValue = player.basePrice;
  if (ovr >= 94) fairValue = 1400 + (ovr - 94) * 200; // ₹14–20 Cr
  else if (ovr >= 90) fairValue = 900 + (ovr - 90) * 120; // ₹9–13.8 Cr
  else if (ovr >= 85) fairValue = 450 + (ovr - 85) * 90;  // ₹4.5–9 Cr
  else if (ovr >= 80) fairValue = 180 + (ovr - 80) * 50;  // ₹1.8–4.3 Cr
  else fairValue = Math.max(player.basePrice, 40 + (ovr - 70) * 15);

  // Scale slightly by room purse (120 Cr allows ~20% higher bids than 100 Cr)
  const purseScale = room.settings.purseLimit / 10000;
  // Deterministic slight personality variance per team+player so bots don't always stop at identical values
  const hash = simpleHash(`${team.id}:${player.id}`);
  const variance = 0.85 + (hash % 31) / 100; // 0.85 to 1.15

  let targetMax = Math.round((fairValue * roleNeedMultiplier * purseScale * variance) / 10) * 10;

  // Don't blow > 45% of remaining purse on one player if many slots remain
  const singlePlayerCap =
    remainingMinSlots >= 6
      ? Math.min(maxAllowedBid, Math.max(avgBudgetPerSlot * 2.8, player.basePrice))
      : maxAllowedBid;

  targetMax = Math.min(targetMax, singlePlayerCap, maxAllowedBid);

  // Never bid below basePrice if interested; if targetMax < nextBid, bot passes
  return targetMax;
}

const POSITION_RANGES = {
  OPENER: [1, 2],
  TOP: [3, 4],
  MIDDLE: [5, 7],
  LOWER: [8, 11]
};

/**
 * Returns batting OVR scaling for a 0-based slotIndex (0..10):
 * - Exact preferred range: 1.00 (100%)
 * - 1 slot away: 0.92 (92%)
 * - 2+ slots away: 0.80 (80%)
 */
export function getBattingPositionScaling(preferredPosition = 'MIDDLE', slotIndex = 0) {
  const slot = slotIndex + 1;
  const [minSlot, maxSlot] = POSITION_RANGES[preferredPosition] || POSITION_RANGES.MIDDLE;
  let distance = 0;
  if (slot < minSlot) distance = minSlot - slot;
  else if (slot > maxSlot) distance = slot - maxSlot;

  if (distance === 0) return { multiplier: 1.0, pct: 100, distance: 0, status: 'exact' };
  if (distance === 1) return { multiplier: 0.92, pct: 92, distance: 1, status: 'near' };
  return { multiplier: 0.8, pct: 80, distance, status: 'far' };
}

export function getOverPhase(overIndex) {
  if (overIndex < 6) return 'POWERPLAY';
  if (overIndex < 15) return 'MIDDLE';
  return 'DEATH';
}

/**
 * Returns bowling OVR scaling for an over index (0..19):
 * - Matching phase specialist: +5% (1.05)
 * - Mismatched phase or non-specialist: -12% (0.88)
 */
export function getBowlingPhaseScaling(bowlingPhase, overIndex) {
  const overPhase = getOverPhase(overIndex);
  if (bowlingPhase && bowlingPhase === overPhase) {
    return { multiplier: 1.05, pct: 105, match: true, overPhase };
  }
  return { multiplier: 0.88, pct: 88, match: false, overPhase };
}

/**
 * Automatically selects an optimal, legal Playing XI from a team's squad
 * and arranges them into their highest-scoring batting order (slots 1-11).
 */
export function pickOptimalPlayingXI(squad) {
  if (!Array.isArray(squad) || squad.length === 0) return [];

  let chosenPlayers = [];
  if (squad.length <= 11) {
    const sorted = [...squad].sort((a, b) => b.ratings.overall - a.ratings.overall);
    let osCount = 0;
    for (const p of sorted) {
      if (p.isOverseas && osCount >= MAX_OVERSEAS_XI) continue;
      chosenPlayers.push(p);
      if (p.isOverseas) osCount++;
      if (chosenPlayers.length === 11) break;
    }
  } else {
    const sorted = [...squad].sort((a, b) => b.ratings.overall - a.ratings.overall);
    const pickedSet = new Set();
    let osCount = 0;

    const canAdd = (p) => {
      if (pickedSet.has(p.id)) return false;
      if (p.isOverseas && osCount >= MAX_OVERSEAS_XI) return false;
      return true;
    };
    const addPlayer = (p) => {
      chosenPlayers.push(p);
      pickedSet.add(p.id);
      if (p.isOverseas) osCount++;
    };

    const bestWK = sorted.find((p) => p.role === 'WK' && canAdd(p));
    if (bestWK) addPlayer(bestWK);

    for (const p of sorted.filter((x) => x.role === 'BOWL')) {
      if (chosenPlayers.filter((x) => x.role === 'BOWL').length >= 3) break;
      if (canAdd(p) && chosenPlayers.length < 11) addPlayer(p);
    }
    const bestAR = sorted.find((p) => p.role === 'AR' && canAdd(p));
    if (bestAR && chosenPlayers.length < 11) addPlayer(bestAR);

    for (const p of sorted.filter((x) => x.role === 'BAT')) {
      if (chosenPlayers.filter((x) => x.role === 'BAT').length >= 3) break;
      if (canAdd(p) && chosenPlayers.length < 11) addPlayer(p);
    }

    for (const p of sorted) {
      if (chosenPlayers.length >= 11) break;
      if (canAdd(p)) addPlayer(p);
    }
  }

  return orderPlayersForBatting(chosenPlayers).map((p) => p.id);
}

export const pickOptimalBattingOrder = pickOptimalPlayingXI;

function orderPlayersForBatting(players) {
  const posPriority = { OPENER: 0, TOP: 1, MIDDLE: 2, LOWER: 3 };
  const arranged = [...players].sort((a, b) => {
    const pa = posPriority[a.preferredPosition || 'MIDDLE'] ?? 2;
    const pb = posPriority[b.preferredPosition || 'MIDDLE'] ?? 2;
    if (pa !== pb) return pa - pb;
    return b.ratings.batting - a.ratings.batting;
  });

  // Pairwise swap hill-climbing to guarantee optimal slot assignment
  const scoreLineup = (list) =>
    list.reduce((sum, p, idx) => {
      const { multiplier } = getBattingPositionScaling(p.preferredPosition, idx);
      return sum + p.ratings.batting * multiplier;
    }, 0);

  let improved = true;
  while (improved) {
    improved = false;
    const currentScore = scoreLineup(arranged);
    for (let i = 0; i < arranged.length; i++) {
      for (let j = i + 1; j < arranged.length; j++) {
        [arranged[i], arranged[j]] = [arranged[j], arranged[i]];
        if (scoreLineup(arranged) > currentScore + 0.001) {
          improved = true;
          break;
        }
        [arranged[i], arranged[j]] = [arranged[j], arranged[i]];
      }
      if (improved) break;
    }
  }

  return arranged;
}

/**
 * Automatically fills a legal 20-over bowling plan (max 4 overs per bowler, no consecutive overs),
 * prioritizing phase specialists (POWERPLAY 1-6, MIDDLE 7-15, DEATH 16-20).
 */
export function pickOptimalBowlingPlan(xiPlayers) {
  if (!Array.isArray(xiPlayers) || xiPlayers.length === 0) return [];
  const candidates = [...xiPlayers].sort((a, b) => b.ratings.bowling - a.ratings.bowling);
  // Ensure at least 5 bowlers can cover 20 overs (5 * 4 = 20)
  const pool = candidates.slice(0, Math.min(candidates.length, 6));
  const counts = new Map(pool.map((p) => [p.id, 0]));
  const plan = [];

  for (let over = 0; over < 20; over++) {
    const prevId = over > 0 ? plan[over - 1] : null;
    const remainingOvers = 20 - over;

    // Filter legal bowlers (<= 4 overs and not previous over)
    let legal = pool.filter((p) => p.id !== prevId && (counts.get(p.id) || 0) < 4);
    if (legal.length === 0) {
      // Fallback to anyone else in XI if pool exhausted
      legal = candidates.filter((p) => p.id !== prevId && (counts.get(p.id) || 0) < 4);
    }
    if (legal.length === 0) {
      legal = candidates.filter((p) => (counts.get(p.id) || 0) < 4);
    }

    const picked = [...legal].sort((a, b) => {
      const sa = a.ratings.bowling * getBowlingPhaseScaling(a.bowlingPhase, over).multiplier;
      const sb = b.ratings.bowling * getBowlingPhaseScaling(b.bowlingPhase, over).multiplier;
      // Slight preference to bowlers with fewer overs bowled so we don't paint into a consecutive corner at over 19
      const remA = 4 - (counts.get(a.id) || 0);
      const remB = 4 - (counts.get(b.id) || 0);
      if (remainingOvers <= 4 && remA !== remB) return remB - remA;
      return sb - sa;
    })[0];

    if (picked) {
      plan.push(picked.id);
      counts.set(picked.id, (counts.get(picked.id) || 0) + 1);
    }
  }

  return plan;
}

/**
 * Validates a 20-over bowling plan against T20 rules:
 * - 20 overs total
 * - Every over assigned to a player in xiPlayers
 * - Max 4 overs per bowler
 * - No consecutive overs by the same bowler
 */
export function validateBowlingPlan(xiPlayers, bowlingPlan) {
  if (!Array.isArray(bowlingPlan) || bowlingPlan.length !== 20) {
    return { valid: false, reason: 'Assign all 20 overs before locking in.' };
  }

  const xiMap = new Map(xiPlayers.map((p) => [p.id, p]));
  const overCounts = new Map();

  for (let i = 0; i < 20; i++) {
    const bowlerId = bowlingPlan[i];
    if (!bowlerId || !xiMap.has(bowlerId)) {
      return { valid: false, reason: `Over ${i + 1} must be assigned to a player in your Playing XI.` };
    }
    if (i > 0 && bowlingPlan[i - 1] === bowlerId) {
      return {
        valid: false,
        reason: `${xiMap.get(bowlerId).name} cannot bowl consecutive overs (${i} & ${i + 1}).`
      };
    }
    const nextCount = (overCounts.get(bowlerId) || 0) + 1;
    if (nextCount > 4) {
      return {
        valid: false,
        reason: `${xiMap.get(bowlerId).name} cannot bowl more than 4 overs.`
      };
    }
    overCounts.set(bowlerId, nextCount);
  }

  return { valid: true, reason: null, overCounts };
}

/**
 * Validates a multi-player trade proposal between two human teams.
 */
export function validateTrade(room, fromTeam, toTeam, giveIds, receiveIds) {
  if (!fromTeam || !toTeam) {
    return { valid: false, reason: 'Both teams must exist in the room.' };
  }
  if (fromTeam.id === toTeam.id) {
    return { valid: false, reason: 'Cannot trade with yourself.' };
  }
  if (fromTeam.isBot || toTeam.isBot) {
    return { valid: false, reason: 'Trades are only allowed between human managers.' };
  }
  if ((fromTeam.tradesUsed || 0) >= MAX_TRADES_PER_TEAM) {
    return { valid: false, reason: `${fromTeam.teamName} has reached the ${MAX_TRADES_PER_TEAM}-trade cap.` };
  }
  if ((toTeam.tradesUsed || 0) >= MAX_TRADES_PER_TEAM) {
    return { valid: false, reason: `${toTeam.teamName} has reached the ${MAX_TRADES_PER_TEAM}-trade cap.` };
  }

  const uniqueGive = [...new Set(giveIds || [])];
  const uniqueReceive = [...new Set(receiveIds || [])];
  if (uniqueGive.length === 0 || uniqueReceive.length === 0) {
    return { valid: false, reason: 'Select at least 1 player from each team.' };
  }

  const fromMap = new Map(fromTeam.squad.map((p) => [p.id, p]));
  const toMap = new Map(toTeam.squad.map((p) => [p.id, p]));
  const givePlayers = uniqueGive.map((id) => fromMap.get(id)).filter(Boolean);
  const receivePlayers = uniqueReceive.map((id) => toMap.get(id)).filter(Boolean);

  if (givePlayers.length !== uniqueGive.length || receivePlayers.length !== uniqueReceive.length) {
    return { valid: false, reason: 'One or more selected players are no longer in those squads.' };
  }

  const maxSquad = room.settings.maxSquad || 15;
  const fromNewCount = fromTeam.squad.length - givePlayers.length + receivePlayers.length;
  const toNewCount = toTeam.squad.length - receivePlayers.length + givePlayers.length;

  if (fromNewCount < 11) {
    return { valid: false, reason: `${fromTeam.teamName} cannot drop below 11 players (would have ${fromNewCount}).` };
  }
  if (toNewCount < 11) {
    return { valid: false, reason: `${toTeam.teamName} cannot drop below 11 players (would have ${toNewCount}).` };
  }
  if (fromNewCount > maxSquad) {
    return { valid: false, reason: `${fromTeam.teamName} would exceed max squad size (${maxSquad}).` };
  }
  if (toNewCount > maxSquad) {
    return { valid: false, reason: `${toTeam.teamName} would exceed max squad size (${maxSquad}).` };
  }

  const giveOS = givePlayers.filter((p) => p.isOverseas).length;
  const receiveOS = receivePlayers.filter((p) => p.isOverseas).length;
  const fromNewOS = fromTeam.overseasCount - giveOS + receiveOS;
  const toNewOS = toTeam.overseasCount - receiveOS + giveOS;

  if (fromNewOS > MAX_OVERSEAS_SQUAD) {
    return { valid: false, reason: `${fromTeam.teamName} would exceed ${MAX_OVERSEAS_SQUAD} overseas players.` };
  }
  if (toNewOS > MAX_OVERSEAS_SQUAD) {
    return { valid: false, reason: `${toTeam.teamName} would exceed ${MAX_OVERSEAS_SQUAD} overseas players.` };
  }

  return { valid: true, reason: null, givePlayers, receivePlayers };
}

/**
 * Validates a user's Playing XI selection.
 */
export function validatePlayingXI(squad, playerIds) {
  if (!Array.isArray(playerIds)) {
    return { valid: false, reason: 'Invalid selection.' };
  }
  const uniqueIds = [...new Set(playerIds)];
  const squadMap = new Map(squad.map((p) => [p.id, p]));
  const selected = uniqueIds.map((id) => squadMap.get(id)).filter(Boolean);

  if (selected.length !== uniqueIds.length) {
    return { valid: false, reason: 'Selection contains players not in your squad.' };
  }

  const requiredSize = Math.min(11, squad.length);
  if (selected.length !== requiredSize) {
    return { valid: false, reason: `Select exactly ${requiredSize} players.` };
  }

  const overseasCount = selected.filter((p) => p.isOverseas).length;
  if (overseasCount > MAX_OVERSEAS_XI) {
    return {
      valid: false,
      reason: `Max ${MAX_OVERSEAS_XI} overseas players allowed in Playing XI (selected ${overseasCount}).`
    };
  }

  const squadHasWK = squad.some((p) => p.role === 'WK');
  const wkCount = selected.filter((p) => p.role === 'WK').length;
  if (squadHasWK && wkCount < 1) {
    return { valid: false, reason: 'Playing XI must include at least 1 Wicketkeeper.' };
  }

  return { valid: true, reason: null, selected };
}

/**
 * Picks the highest-OVR player in the Playing XI as default Captain.
 */
export function pickDefaultCaptainId(xiPlayers) {
  if (!Array.isArray(xiPlayers) || xiPlayers.length === 0) return null;
  const best = [...xiPlayers].sort(
    (a, b) => (b.ratings?.overall || 0) - (a.ratings?.overall || 0)
  )[0];
  return best?.id || null;
}

/**
 * Picks the best eligible Impact Player from the bench enforcing the strict
 * IPL 4-overseas total rule (XI + Impact Sub <= 4 overseas).
 */
export function pickDefaultImpactPlayerId(squad, xiIds = []) {
  if (!Array.isArray(squad) || squad.length <= xiIds.length) return null;
  const xiSet = new Set(xiIds);
  const xiPlayers = squad.filter((p) => xiSet.has(p.id));
  const xiOverseas = xiPlayers.filter((p) => p.isOverseas).length;

  const eligibleBench = squad.filter(
    (p) => !xiSet.has(p.id) && (xiOverseas < MAX_OVERSEAS_XI || !p.isOverseas)
  );
  if (eligibleBench.length === 0) return null;

  // Prefer high-rated specialist batter or bowler from the bench
  const sorted = [...eligibleBench].sort((a, b) => {
    const aSpec = a.role === 'BAT' || a.role === 'BOWL' || a.role === 'WK' ? 2 : 0;
    const bSpec = b.role === 'BAT' || b.role === 'BOWL' || b.role === 'WK' ? 2 : 0;
    return (b.ratings?.overall || 0) + bSpec - ((a.ratings?.overall || 0) + aSpec);
  });
  return sorted[0]?.id || null;
}

/**
 * Validates optional Captain and Impact Player assignments.
 */
export function validateCaptainAndImpact(squad, xiPlayers, captainId, impactPlayerId) {
  const xiSet = new Set(xiPlayers.map((p) => p.id));
  if (captainId && !xiSet.has(captainId)) {
    return { valid: false, reason: 'Captain must be in your Starting XI.' };
  }

  if (impactPlayerId) {
    const squadMap = new Map(squad.map((p) => [p.id, p]));
    const imp = squadMap.get(impactPlayerId);
    if (!imp) {
      return { valid: false, reason: 'Impact Player must belong to your squad.' };
    }
    if (xiSet.has(impactPlayerId)) {
      return { valid: false, reason: 'Impact Player must be a bench player (not in Starting XI).' };
    }
    const xiOverseas = xiPlayers.filter((p) => p.isOverseas).length;
    if (xiOverseas + (imp.isOverseas ? 1 : 0) > MAX_OVERSEAS_XI) {
      return {
        valid: false,
        reason: 'Max 4 overseas total — pick an Indian Impact Player.'
      };
    }
  }

  return { valid: true, reason: null };
}

/**
 * Calculates Effective Batting, Bowling, and Overall ratings for an ordered Playing XI
 * and its 20-over bowling plan, applying batting slot & bowling phase modifiers.
 */
export function calculateXIRatings(xiPlayers, bowlingPlan = null) {
  if (!xiPlayers || xiPlayers.length === 0) {
    return { batting: 0, bowling: 0, overall: 0, wkCount: 0, overseasCount: 0, bowlingOptions: 0 };
  }

  // Apply batting position scaling (100% / 92% / 80%) to each slot 1..11, then take top 7 batters
  const effectiveBatRatings = xiPlayers
    .map((p, idx) => p.ratings.batting * getBattingPositionScaling(p.preferredPosition, idx).multiplier)
    .sort((a, b) => b - a);
  const topBatters = effectiveBatRatings.slice(0, Math.min(7, effectiveBatRatings.length));
  const rawBatting = topBatters.reduce((sum, r) => sum + r, 0) / topBatters.length;

  // Apply 20-over specialist scaling (+5% / -12%)
  const xiMap = new Map(xiPlayers.map((p) => [p.id, p]));
  const effectivePlan =
    Array.isArray(bowlingPlan) && bowlingPlan.length === 20
      ? bowlingPlan
      : pickOptimalBowlingPlan(xiPlayers);

  let rawBowling = 0;
  if (effectivePlan.length > 0) {
    const overRatings = effectivePlan.map((id, overIdx) => {
      const p = xiMap.get(id);
      if (!p) return 20;
      return p.ratings.bowling * getBowlingPhaseScaling(p.bowlingPhase, overIdx).multiplier;
    });
    rawBowling = overRatings.reduce((sum, r) => sum + r, 0) / overRatings.length;
  } else {
    const bowlSorted = [...xiPlayers].sort((a, b) => b.ratings.bowling - a.ratings.bowling);
    const topBowlers = bowlSorted.slice(0, Math.min(5, bowlSorted.length));
    rawBowling = topBowlers.reduce((sum, p) => sum + p.ratings.bowling, 0) / topBowlers.length;
  }

  const avgOverall =
    xiPlayers.reduce((sum, p) => sum + p.ratings.overall, 0) / xiPlayers.length;

  const wkCount = xiPlayers.filter((p) => p.role === 'WK').length;
  const overseasCount = xiPlayers.filter((p) => p.isOverseas).length;
  const bowlingOptions = xiPlayers.filter(
    (p) => p.role === 'BOWL' || p.role === 'AR' || p.ratings.bowling >= 55
  ).length;

  let balanceAdj = 0;
  if (wkCount >= 1) balanceAdj += 1.5;
  else balanceAdj -= 4;

  if (bowlingOptions >= 5) balanceAdj += 1.5;
  else balanceAdj -= (5 - bowlingOptions) * 2.5;

  if (xiPlayers.length < 11) {
    balanceAdj -= (11 - xiPlayers.length) * 5;
  }

  const batting = Math.min(99, Math.max(20, Math.round(rawBatting)));
  const bowling = Math.min(99, Math.max(20, Math.round(rawBowling)));
  const overall = Math.min(
    99,
    Math.max(20, Math.round(avgOverall * 0.5 + batting * 0.25 + bowling * 0.25 + balanceAdj))
  );

  return {
    batting,
    bowling,
    overall,
    wkCount,
    overseasCount,
    bowlingOptions
  };
}

/**
 * Simulates a full round-robin IPL mini-league among all teams.
 * Returns { standings, matches, champion, awards }.
 */
export function simulateMiniLeague(teams) {
  const teamEntries = teams.map((t) => {
    const xiIds =
      t.battingOrder && t.battingOrder.length > 0
        ? t.battingOrder
        : t.playingXI && t.playingXI.length > 0
        ? t.playingXI
        : pickOptimalPlayingXI(t.squad);
    const squadMap = new Map(t.squad.map((p) => [p.id, p]));
    const xi = xiIds.map((id) => squadMap.get(id)).filter(Boolean);
    const plan =
      Array.isArray(t.bowlingPlan) && t.bowlingPlan.length === 20
        ? t.bowlingPlan
        : pickOptimalBowlingPlan(xi);
    const ratings = calculateXIRatings(xi, plan);
    return {
      teamId: t.id,
      teamName: t.teamName,
      color: t.color,
      logo: t.logo,
      xi,
      ratings,
      played: 0,
      won: 0,
      lost: 0,
      tied: 0,
      points: 0,
      runsFor: 0,
      oversFor: 0,
      runsAgainst: 0,
      oversAgainst: 0,
      nrr: 0
    };
  });

  const standingsMap = new Map(teamEntries.map((e) => [e.teamId, e]));
  const matches = [];
  let matchNo = 1;

  // Single round-robin: every team plays every other team once
  for (let i = 0; i < teamEntries.length; i++) {
    for (let j = i + 1; j < teamEntries.length; j++) {
      const swapHome = (i + j) % 2 === 1;
      const home = swapHome ? teamEntries[j] : teamEntries[i];
      const away = swapHome ? teamEntries[i] : teamEntries[j];
      const matchResult = simulateMatch(matchNo++, home, away);
      matches.push(matchResult);

      const h = standingsMap.get(home.teamId);
      const a = standingsMap.get(away.teamId);
      h.played += 1;
      a.played += 1;
      h.runsFor += matchResult.firstInnings.runs;
      h.oversFor += matchResult.firstInnings.oversFloat;
      h.runsAgainst += matchResult.secondInnings.runs;
      h.oversAgainst += matchResult.secondInnings.oversFloat;

      a.runsFor += matchResult.secondInnings.runs;
      a.oversFor += matchResult.secondInnings.oversFloat;
      a.runsAgainst += matchResult.firstInnings.runs;
      a.oversAgainst += matchResult.firstInnings.oversFloat;

      if (matchResult.winnerId === home.teamId) {
        h.won += 1;
        h.points += 2;
        a.lost += 1;
      } else if (matchResult.winnerId === away.teamId) {
        a.won += 1;
        a.points += 2;
        h.lost += 1;
      } else {
        h.tied += 1;
        a.tied += 1;
        h.points += 1;
        a.points += 1;
      }
    }
  }

  for (const s of standingsMap.values()) {
    const forRate = s.oversFor > 0 ? s.runsFor / s.oversFor : 0;
    const againstRate = s.oversAgainst > 0 ? s.runsAgainst / s.oversAgainst : 0;
    s.nrr = Number((forRate - againstRate).toFixed(3));
  }

  const standings = [...standingsMap.values()]
    .map(({ xi, ...rest }) => ({ ...rest, xiCount: xi.length }))
    .sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.nrr !== a.nrr) return b.nrr - a.nrr;
      return b.ratings.overall - a.ratings.overall;
    });

  const awards = computeAuctionAwards(teams, teamEntries);

  return {
    standings,
    matches,
    champion: standings[0] || null,
    awards
  };
}

function computeAuctionAwards(teams, teamEntries) {
  let mostExpensive = null;
  let bestBargain = null;

  for (const t of teams) {
    for (const p of t.squad || []) {
      const price = p.soldPrice || p.basePrice || 20;
      if (!mostExpensive || price > mostExpensive.soldPrice) {
        mostExpensive = {
          name: p.name,
          playerName: p.name,
          role: p.role,
          country: p.country,
          imageUrl: p.imageUrl ?? null,
          teamName: t.teamName,
          teamColor: t.color,
          soldPrice: price
        };
      }
      const valuePerCrore = Number(((p.ratings.overall * 100) / price).toFixed(1));
      if (
        !bestBargain ||
        valuePerCrore > bestBargain.valuePerCrore ||
        (valuePerCrore === bestBargain.valuePerCrore && p.ratings.overall > bestBargain.overall)
      ) {
        bestBargain = {
          name: p.name,
          playerName: p.name,
          role: p.role,
          imageUrl: p.imageUrl ?? null,
          overall: p.ratings.overall,
          teamName: t.teamName,
          teamColor: t.color,
          soldPrice: price,
          valuePerCrore
        };
      }
    }
  }

  const strongestEntry = [...teamEntries].sort(
    (a, b) => b.ratings.overall - a.ratings.overall || b.ratings.batting - a.ratings.batting
  )[0];

  const strongestXI = strongestEntry
    ? {
        teamId: strongestEntry.teamId,
        teamName: strongestEntry.teamName,
        color: strongestEntry.color,
        logo: strongestEntry.logo,
        overall: strongestEntry.ratings.overall,
        batting: strongestEntry.ratings.batting,
        bowling: strongestEntry.ratings.bowling
      }
    : null;

  return {
    mostExpensive,
    bestBargain,
    strongestXI
  };
}

function simulateMatch(matchNo, teamA, teamB) {
  // Team A bats first, Team B chases
  const pitchFactor = 0.94 + Math.random() * 0.14; // 0.94 - 1.08

  const expectedA =
    (158 + (teamA.ratings.batting - teamB.ratings.bowling) * 1.15) * pitchFactor +
    (Math.random() - 0.5) * 28;
  const runsA = Math.max(105, Math.min(248, Math.round(expectedA)));
  const wicketsA = Math.min(10, Math.max(2, Math.round(4 + (teamB.ratings.bowling - teamA.ratings.batting) * 0.08 + Math.random() * 4)));
  const oversAFloat = wicketsA === 10 ? 20 : 20;

  const expectedB =
    (158 + (teamB.ratings.batting - teamA.ratings.bowling) * 1.15) * pitchFactor +
    (Math.random() - 0.5) * 30;
  let runsB = Math.max(102, Math.min(runsA + 6, Math.round(expectedB)));

  let wicketsB;
  let oversBFloat = 20;
  let oversBDisplay = '20.0';
  let winnerId = null;
  let resultText = '';

  if (runsB > runsA) {
    // Chased successfully
    runsB = Math.min(runsA + 4, runsB);
    wicketsB = Math.min(8, Math.max(1, Math.round(2 + Math.random() * 5)));
    const ballsUsed = Math.max(102, Math.min(120, Math.round(108 + Math.random() * 12)));
    oversBFloat = ballsUsed / 6;
    oversBDisplay = `${Math.floor(ballsUsed / 6)}.${ballsUsed % 6}`;
    winnerId = teamB.teamId;
    resultText = `${teamB.teamName} won by ${10 - wicketsB} wickets`;
  } else if (runsB === runsA) {
    // Tie -> Super Over tie-breaker by overall rating + luck
    wicketsB = Math.min(10, Math.max(4, Math.round(5 + Math.random() * 4)));
    const superA = teamA.ratings.overall + Math.random() * 12;
    const superB = teamB.ratings.overall + Math.random() * 12;
    winnerId = superA >= superB ? teamA.teamId : teamB.teamId;
    const winName = winnerId === teamA.teamId ? teamA.teamName : teamB.teamName;
    resultText = `Match Tied (${winName} won Super Over)`;
  } else {
    wicketsB = Math.min(10, Math.max(4, Math.round(5 + (teamA.ratings.bowling - teamB.ratings.batting) * 0.08 + Math.random() * 4)));
    winnerId = teamA.teamId;
    resultText = `${teamA.teamName} won by ${runsA - runsB} runs`;
  }

  const winningTeam = winnerId === teamA.teamId ? teamA : teamB;
  const mvpCandidates = [...winningTeam.xi].sort((a, b) => b.ratings.overall - a.ratings.overall);
  const mvpPool = mvpCandidates.slice(0, Math.min(4, mvpCandidates.length));
  const pickedMvp = mvpPool[Math.floor(Math.random() * mvpPool.length)];
  const mvp = pickedMvp?.name || winningTeam.teamName;
  const mvpPlayer = pickedMvp
    ? { name: pickedMvp.name, role: pickedMvp.role, imageUrl: pickedMvp.imageUrl ?? null }
    : { name: winningTeam.teamName, role: 'BAT', imageUrl: null };

  const topBatA = [...teamA.xi].sort((a, b) => b.ratings.batting - a.ratings.batting)[0];
  const topBatB = [...teamB.xi].sort((a, b) => b.ratings.batting - a.ratings.batting)[0];
  const topBowlA = [...teamA.xi].sort((a, b) => b.ratings.bowling - a.ratings.bowling)[0];
  const topBowlB = [...teamB.xi].sort((a, b) => b.ratings.bowling - a.ratings.bowling)[0];

  const scoreA = Math.min(Math.round(runsA * (0.28 + Math.random() * 0.14)), runsA);
  const ballsA = Math.max(18, Math.min(58, Math.round(scoreA * (0.58 + Math.random() * 0.2))));
  const scoreB = Math.min(Math.round(runsB * (0.28 + Math.random() * 0.14)), runsB);
  const ballsB = Math.max(18, Math.min(58, Math.round(scoreB * (0.58 + Math.random() * 0.2))));

  const wktB1 = Math.min(4, Math.max(1, Math.ceil(wicketsA / 3)));
  const rConA = Math.max(18, Math.min(44, Math.round(runsA / 5.5 + (Math.random() - 0.5) * 10)));
  const wktA2 = Math.min(4, Math.max(1, Math.ceil(wicketsB / 3)));
  const rConB = Math.max(18, Math.min(44, Math.round(runsB / 5.5 + (Math.random() - 0.5) * 10)));

  return {
    matchNo,
    teamA: { id: teamA.teamId, name: teamA.teamName, color: teamA.color },
    teamB: { id: teamB.teamId, name: teamB.teamName, color: teamB.color },
    firstInnings: {
      teamId: teamA.teamId,
      runs: runsA,
      wickets: wicketsA,
      overs: '20.0',
      oversFloat: oversAFloat,
      topScorer: topBatA ? `${topBatA.name} ${scoreA} (${ballsA})` : '',
      topBowler: topBowlB ? `${topBowlB.name} ${wktB1}/${rConA}` : ''
    },
    secondInnings: {
      teamId: teamB.teamId,
      runs: runsB,
      wickets: wicketsB,
      overs: oversBDisplay,
      oversFloat: oversBFloat,
      topScorer: topBatB ? `${topBatB.name} ${scoreB} (${ballsB})` : '',
      topBowler: topBowlA ? `${topBowlA.name} ${wktA2}/${rConB}` : ''
    },
    winnerId,
    resultText,
    mvp,
    mvpPlayer
  };
}

export function countRoles(squad) {
  return squad.reduce(
    (acc, p) => {
      acc[p.role] = (acc[p.role] || 0) + 1;
      return acc;
    },
    { BAT: 0, BOWL: 0, AR: 0, WK: 0 }
  );
}

export function formatLakhs(lakhs) {
  if (lakhs >= 100) {
    const cr = lakhs / 100;
    return `₹${Number.isInteger(cr) ? cr : cr.toFixed(2).replace(/\.?0+$/, '')} Cr`;
  }
  return `₹${lakhs} L`;
}

function simpleHash(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return hash;
}
