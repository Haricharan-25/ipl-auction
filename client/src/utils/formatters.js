export const MIN_BASE_PRICE = 20;
export const MAX_OVERSEAS_SQUAD = 8;
export const MAX_OVERSEAS_XI = 4;

export const TEAM_COLORS = [
  '#F59E0B',
  '#3B82F6',
  '#EF4444',
  '#8B5CF6',
  '#EC4899',
  '#10B981',
  '#F97316',
  '#06B6D4'
];

export const ROLE_META = {
  BAT: { label: 'Batter', short: 'BAT', badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-500/40' },
  BOWL: { label: 'Bowler', short: 'BOWL', badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' },
  AR: { label: 'All-Rounder', short: 'AR', badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40' },
  WK: { label: 'Wicketkeeper', short: 'WK', badgeClass: 'bg-purple-500/20 text-purple-300 border-purple-500/40' }
};

export const COUNTRY_FLAGS = {
  India: '🇮🇳',
  Australia: '🇦🇺',
  England: '🏴󠁧󠁢󠁥󠁮󠁧󠁿',
  'South Africa': '🇿🇦',
  'New Zealand': '🇳🇿',
  'West Indies': '🌴',
  Afghanistan: '🇦🇫',
  'Sri Lanka': '🇱🇰',
  Bangladesh: '🇧🇩',
  Ireland: '🇮🇪'
};

export function formatLakhs(lakhs) {
  if (lakhs === null || lakhs === undefined) return '₹0 L';
  if (lakhs >= 100) {
    const cr = lakhs / 100;
    return `₹${Number.isInteger(cr) ? cr : cr.toFixed(2).replace(/\.?0+$/, '')} Cr`;
  }
  return `₹${lakhs} L`;
}

export function getBidIncrement(currentBid) {
  if (currentBid < 100) return 10;
  if (currentBid < 200) return 20;
  if (currentBid < 500) return 25;
  return 50;
}

export function getNextBid(currentBid, basePrice) {
  if (!currentBid || currentBid <= 0) return basePrice;
  return currentBid + getBidIncrement(currentBid);
}

export const getNextBidAmount = getNextBid;

export function validateClientBid(room, myTeam) {
  if (!room || !myTeam || !room.auction?.currentPlayer) {
    return { valid: false, reason: 'Waiting for player...', nextBid: 0, maxAllowedBid: 0 };
  }
  if (room.auction.paused) {
    return { valid: false, reason: 'Auction paused by Host', nextBid: 0, maxAllowedBid: 0 };
  }
  if (room.auction.lastResult) {
    return { valid: false, reason: 'Hammer falling...', nextBid: 0, maxAllowedBid: 0 };
  }

  const player = room.auction.currentPlayer;
  const maxSquad = room.settings.maxSquad;
  const minSquad = room.settings.minSquad;
  const nextBid = getNextBidAmount(room.auction.currentBid, player.basePrice);
  const remainingMinSlots = Math.max(0, minSquad - (myTeam.squad.length + 1));
  const requiredReserve = remainingMinSlots * MIN_BASE_PRICE;
  const maxAllowedBid = Math.max(0, myTeam.purse - requiredReserve);

  if (room.auction.highestBidderId === myTeam.id) {
    return { valid: false, reason: 'You hold the highest bid', nextBid, maxAllowedBid };
  }
  if ((room.auction.passedTeamIds || []).includes(myTeam.id)) {
    return { valid: false, reason: 'You have already passed on this player', nextBid, maxAllowedBid };
  }
  if (myTeam.squad.length >= maxSquad) {
    return { valid: false, reason: `Squad full (${maxSquad}/${maxSquad})`, nextBid, maxAllowedBid };
  }
  if (player.isOverseas && myTeam.overseasCount >= MAX_OVERSEAS_SQUAD) {
    return { valid: false, reason: `Overseas limit (${MAX_OVERSEAS_SQUAD}/${MAX_OVERSEAS_SQUAD}) reached`, nextBid, maxAllowedBid };
  }
  if (myTeam.purse < nextBid) {
    return { valid: false, reason: `Insufficient purse (${formatLakhs(myTeam.purse)})`, nextBid, maxAllowedBid };
  }
  if (nextBid > maxAllowedBid) {
    return {
      valid: false,
      reason: `Purse guardrail: must reserve ${formatLakhs(requiredReserve)} for ${remainingMinSlots} min slot(s)`,
      nextBid,
      maxAllowedBid
    };
  }

  return { valid: true, reason: null, nextBid, maxAllowedBid };
}

export function countRoles(squad = []) {
  return squad.reduce(
    (acc, p) => {
      acc[p.role] = (acc[p.role] || 0) + 1;
      return acc;
    },
    { BAT: 0, BOWL: 0, AR: 0, WK: 0 }
  );
}

export const MAX_TRADES_PER_TEAM = 2;

export const POSITION_META = {
  OPENER: { label: 'Opener (1-2)', short: '1-2', range: [1, 2] },
  TOP: { label: 'Top Order (3-4)', short: '3-4', range: [3, 4] },
  MIDDLE: { label: 'Middle / Finisher (5-7)', short: '5-7', range: [5, 7] },
  LOWER: { label: 'Lower Order (8-11)', short: '8-11', range: [8, 11] }
};

export const PHASE_META = {
  POWERPLAY: { label: 'Powerplay (1-6)', short: 'PP', badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-500/40' },
  MIDDLE: { label: 'Middle Overs (7-15)', short: 'MID', badgeClass: 'bg-purple-500/20 text-purple-300 border-purple-500/40' },
  DEATH: { label: 'Death Overs (16-20)', short: 'DEATH', badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/40' }
};

export function getSquadFitHint(player, mySquad = []) {
  if (!player) return '';
  const squad = Array.isArray(mySquad) ? mySquad : [];
  const openers = squad.filter((p) => (p.role === 'BAT' || p.role === 'WK' || p.role === 'AR') && p.preferredPosition === 'OPENER').length;
  const top = squad.filter((p) => (p.role === 'BAT' || p.role === 'WK' || p.role === 'AR') && p.preferredPosition === 'TOP').length;
  const middle = squad.filter((p) => (p.role === 'BAT' || p.role === 'WK' || p.role === 'AR') && p.preferredPosition === 'MIDDLE').length;
  const wks = squad.filter((p) => p.role === 'WK').length;
  const ppBowlers = squad.filter((p) => (p.role === 'BOWL' || p.role === 'AR') && p.bowlingPhase === 'POWERPLAY').length;
  const midBowlers = squad.filter((p) => (p.role === 'BOWL' || p.role === 'AR') && p.bowlingPhase === 'MIDDLE').length;
  const deathBowlers = squad.filter((p) => (p.role === 'BOWL' || p.role === 'AR') && p.bowlingPhase === 'DEATH').length;

  if (player.role === 'WK' && wks === 0) {
    return 'Fills missing Wicketkeeper slot';
  }
  if (player.role === 'BOWL') {
    if (player.bowlingPhase === 'DEATH' && deathBowlers === 0) return 'Fills missing Death Bowler slot';
    if (player.bowlingPhase === 'POWERPLAY' && ppBowlers === 0) return 'Fills missing Powerplay Bowler slot';
    if (player.bowlingPhase === 'MIDDLE' && midBowlers === 0) return 'Fills missing Middle-Overs Bowler slot';
    if (player.bowlingPhase === 'DEATH' && deathBowlers >= 2) return `You already have ${deathBowlers} Death Bowlers`;
    if (player.bowlingPhase === 'POWERPLAY' && ppBowlers >= 2) return `You already have ${ppBowlers} Powerplay Bowlers`;
    if (player.bowlingPhase === 'MIDDLE' && midBowlers >= 3) return `You already have ${midBowlers} Middle-Overs Bowlers`;
    return `Adds depth to ${PHASE_META[player.bowlingPhase]?.label || 'Bowling'} attack`;
  }
  if (player.role === 'AR') {
    if (player.bowlingPhase === 'DEATH' && deathBowlers === 0) return 'Fills missing Death Bowler + Bat depth';
    if (player.preferredPosition === 'MIDDLE' && middle < 2) return 'Fills Middle/Finisher All-Rounder slot';
    if (player.preferredPosition === 'OPENER' && openers < 2) return 'Needs an Opener — strong AR option';
    if (player.bowlingPhase === 'MIDDLE' && midBowlers === 0) return 'Fills missing Middle-Overs Bowler slot';
    return 'Balanced two-way All-Rounder upgrade';
  }
  if (player.preferredPosition === 'OPENER') {
    if (openers === 0) return 'Needs an Opener';
    if (openers >= 3) return `You already have ${openers} Openers`;
    return `Adds Opener depth (currently ${openers})`;
  }
  if (player.preferredPosition === 'TOP') {
    if (top === 0) return 'Fills missing Top Order (3-4) slot';
    if (top >= 3) return `You already have ${top} Top-Order batters`;
    return `Adds Top-Order depth (currently ${top})`;
  }
  if (player.preferredPosition === 'MIDDLE') {
    if (middle === 0) return 'Fills missing Finisher / Middle Order slot';
    if (middle >= 3) return `You already have ${middle} Middle-Order batters`;
    return `Adds Middle / Finisher depth (currently ${middle})`;
  }
  return '';
}

export const VENUE_OPTIONS = [
  {
    id: 'RANDOM',
    label: 'Random IPL Venue',
    shortName: 'Random Venue',
    pitchType: 'RANDOM',
    defaultDew: 'NONE',
    badge: 'Recommended',
    par: 'Dynamic',
    sub: 'Rolls one of 6 real IPL stadiums per match',
    badgeClass: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
  },
  {
    id: 'WANKHEDE',
    label: 'Wankhede Stadium, Mumbai',
    shortName: 'Wankhede',
    pitchType: 'PACE',
    defaultDew: 'HEAVY',
    badge: 'PACE · Heavy Dew',
    par: '195 Par',
    sub: '+8% PP pace swing, +6% boundaries, heavy dew',
    badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-500/40'
  },
  {
    id: 'CHEPAUK',
    label: 'MA Chidambaram (Chepauk), Chennai',
    shortName: 'Chepauk',
    pitchType: 'SPIN',
    defaultDew: 'NONE',
    badge: 'SPIN · No Dew',
    par: '162 Par',
    sub: '+12% spin wickets/dots, -6% boundaries',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
  },
  {
    id: 'CHINNASWAMY',
    label: 'M. Chinnaswamy Stadium, Bengaluru',
    shortName: 'Chinnaswamy',
    pitchType: 'FLAT',
    defaultDew: 'MODERATE',
    badge: 'FLAT · Mod Dew',
    par: '208 Par',
    sub: 'Short boundaries: +12% 6s, +6% 4s, mod dew',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40'
  },
  {
    id: 'EKANA',
    label: 'BRSABV Ekana Stadium, Lucknow',
    shortName: 'Ekana',
    pitchType: 'SPIN',
    defaultDew: 'NONE',
    badge: 'SPIN · No Dew',
    par: '158 Par',
    sub: 'Slow surface: +9% spin/control, -8% 6s',
    badgeClass: 'bg-teal-500/20 text-teal-300 border-teal-500/40'
  },
  {
    id: 'EDEN_GARDENS',
    label: 'Eden Gardens, Kolkata',
    shortName: 'Eden Gardens',
    pitchType: 'BALANCED',
    defaultDew: 'HEAVY',
    badge: 'BAL · Heavy Dew',
    par: '188 Par',
    sub: 'Balanced carry Inn 1, heavy 2nd-inn dew',
    badgeClass: 'bg-purple-500/20 text-purple-300 border-purple-500/40'
  },
  {
    id: 'AHMEDABAD',
    label: 'Narendra Modi Stadium, Ahmedabad',
    shortName: 'Ahmedabad',
    pitchType: 'BALANCED',
    defaultDew: 'MODERATE',
    badge: 'BAL · Mod Dew',
    par: '182 Par',
    sub: 'Big outfield: +6% 2s/3s running weight',
    badgeClass: 'bg-slate-600/40 text-slate-200 border-slate-500/60'
  }
];

export const PITCH_OPTIONS = [
  ...VENUE_OPTIONS,
  {
    id: 'FLAT',
    label: 'Flat Track',
    shortName: 'Flat Track',
    badge: '208 Par',
    par: '208 Par',
    sub: 'Short boundaries, high 6s & 4s',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40'
  },
  {
    id: 'BATTING',
    label: 'Batting Paradise',
    shortName: 'Batting',
    badge: '195–215 Par',
    par: '195–215',
    sub: '+15% runs, high boundary rate',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40'
  },
  {
    id: 'PACE',
    label: 'Pace & Bounce',
    shortName: 'Pace',
    badge: '165–195 Par',
    par: '165–195',
    sub: 'Boosts PP & Death pacers',
    badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-500/40'
  },
  {
    id: 'SPIN',
    label: 'Spin Turner',
    shortName: 'Spin',
    badge: '155–165 Par',
    par: '155–165',
    sub: 'Boosts spinners & dots',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
  },
  {
    id: 'BALANCED',
    label: 'Balanced T20',
    shortName: 'Balanced',
    badge: '175–190 Par',
    par: '175–190',
    sub: 'Standard balanced T20 deck',
    badgeClass: 'bg-slate-700/60 text-slate-200 border-slate-600'
  }
];

export const PITCH_META = Object.fromEntries(PITCH_OPTIONS.map((p) => [p.id, p]));

export const BOWLING_TYPE_META = {
  PACE: {
    label: 'Pace',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-400/40'
  },
  SPIN: {
    label: 'Spin',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40'
  }
};

export function formatTimerClock(seconds = 0) {
  const s = Math.max(0, Number(seconds) || 0);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function getBattingPositionScaling(preferredPosition = 'MIDDLE', slotIndex = 0) {
  const slot = slotIndex + 1;
  const [minSlot, maxSlot] = POSITION_META[preferredPosition]?.range || [5, 7];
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

export function getBowlingPhaseScaling(bowlingPhase, overIndex) {
  const overPhase = getOverPhase(overIndex);
  if (bowlingPhase && bowlingPhase === overPhase) {
    return { multiplier: 1.05, pct: 105, match: true, overPhase };
  }
  return { multiplier: 0.88, pct: 88, match: false, overPhase };
}

export function autoPickOptimalBattingOrder(squad = []) {
  if (!squad.length) return [];
  const sorted = [...squad].sort((a, b) => b.ratings.overall - a.ratings.overall);
  let chosen = [];

  if (squad.length <= 11) {
    let os = 0;
    for (const p of sorted) {
      if (p.isOverseas && os >= MAX_OVERSEAS_XI) continue;
      chosen.push(p);
      if (p.isOverseas) os++;
      if (chosen.length === 11) break;
    }
  } else {
    const pickedSet = new Set();
    let os = 0;
    const canAdd = (p) => !pickedSet.has(p.id) && (!p.isOverseas || os < MAX_OVERSEAS_XI);
    const add = (p) => {
      chosen.push(p);
      pickedSet.add(p.id);
      if (p.isOverseas) os++;
    };

    const wk = sorted.find((p) => p.role === 'WK' && canAdd(p));
    if (wk) add(wk);
    for (const p of sorted.filter((x) => x.role === 'BOWL')) {
      if (chosen.filter((x) => x.role === 'BOWL').length >= 3) break;
      if (canAdd(p) && chosen.length < 11) add(p);
    }
    const ar = sorted.find((p) => p.role === 'AR' && canAdd(p));
    if (ar && chosen.length < 11) add(ar);
    for (const p of sorted.filter((x) => x.role === 'BAT')) {
      if (chosen.filter((x) => x.role === 'BAT').length >= 3) break;
      if (canAdd(p) && chosen.length < 11) add(p);
    }
    for (const p of sorted) {
      if (chosen.length >= 11) break;
      if (canAdd(p)) add(p);
    }
  }

  const posPriority = { OPENER: 0, TOP: 1, MIDDLE: 2, LOWER: 3 };
  const arranged = [...chosen].sort((a, b) => {
    const pa = posPriority[a.preferredPosition || 'MIDDLE'] ?? 2;
    const pb = posPriority[b.preferredPosition || 'MIDDLE'] ?? 2;
    if (pa !== pb) return pa - pb;
    return b.ratings.batting - a.ratings.batting;
  });

  const scoreLineup = (list) =>
    list.reduce(
      (sum, p, idx) => sum + p.ratings.batting * getBattingPositionScaling(p.preferredPosition, idx).multiplier,
      0
    );

  let improved = true;
  while (improved) {
    improved = false;
    const base = scoreLineup(arranged);
    for (let i = 0; i < arranged.length; i++) {
      for (let j = i + 1; j < arranged.length; j++) {
        [arranged[i], arranged[j]] = [arranged[j], arranged[i]];
        if (scoreLineup(arranged) > base + 0.001) {
          improved = true;
          break;
        }
        [arranged[i], arranged[j]] = [arranged[j], arranged[i]];
      }
      if (improved) break;
    }
  }

  return arranged.map((p) => p.id);
}

export function sortXIForOptimalBatting(xiPlayers = []) {
  if (!xiPlayers.length) return [];
  const posPriority = { OPENER: 0, TOP: 1, MIDDLE: 2, LOWER: 3 };
  const arranged = [...xiPlayers].sort((a, b) => {
    const pa = posPriority[a.preferredPosition || 'MIDDLE'] ?? 2;
    const pb = posPriority[b.preferredPosition || 'MIDDLE'] ?? 2;
    if (pa !== pb) return pa - pb;
    return (b.ratings?.batting || 0) - (a.ratings?.batting || 0);
  });

  const scoreLineup = (list) =>
    list.reduce(
      (sum, p, idx) =>
        sum + (p.ratings?.batting || 0) * getBattingPositionScaling(p.preferredPosition, idx).multiplier,
      0
    );

  let improved = true;
  while (improved) {
    improved = false;
    const base = scoreLineup(arranged);
    for (let i = 0; i < arranged.length; i++) {
      for (let j = i + 1; j < arranged.length; j++) {
        [arranged[i], arranged[j]] = [arranged[j], arranged[i]];
        if (scoreLineup(arranged) > base + 0.001) {
          improved = true;
          break;
        }
        [arranged[i], arranged[j]] = [arranged[j], arranged[i]];
      }
      if (improved) break;
    }
  }
  return arranged.map((p) => p.id);
}

export function autoPickOptimalBowlingPlan(xiPlayers = []) {
  if (!xiPlayers.length) return new Array(20).fill('');
  const candidates = [...xiPlayers].sort((a, b) => b.ratings.bowling - a.ratings.bowling);
  const pool = candidates.slice(0, Math.min(candidates.length, 6));
  const counts = new Map(pool.map((p) => [p.id, 0]));
  const plan = [];

  for (let over = 0; over < 20; over++) {
    const prevId = over > 0 ? plan[over - 1] : null;
    const remainingOvers = 20 - over;
    let legal = pool.filter((p) => p.id !== prevId && (counts.get(p.id) || 0) < 4);
    if (legal.length === 0) legal = candidates.filter((p) => p.id !== prevId && (counts.get(p.id) || 0) < 4);
    if (legal.length === 0) legal = candidates.filter((p) => (counts.get(p.id) || 0) < 4);

    const picked = [...legal].sort((a, b) => {
      const sa = a.ratings.bowling * getBowlingPhaseScaling(a.bowlingPhase, over).multiplier;
      const sb = b.ratings.bowling * getBowlingPhaseScaling(b.bowlingPhase, over).multiplier;
      const remA = 4 - (counts.get(a.id) || 0);
      const remB = 4 - (counts.get(b.id) || 0);
      if (remainingOvers <= 4 && remA !== remB) return remB - remA;
      return sb - sa;
    })[0];

    if (picked) {
      plan.push(picked.id);
      counts.set(picked.id, (counts.get(picked.id) || 0) + 1);
    } else {
      plan.push('');
    }
  }
  return plan;
}

export function validateBowlingPlanClient(xiPlayers = [], bowlingPlan = []) {
  const xiMap = new Map(xiPlayers.map((p) => [p.id, p]));
  const overCounts = new Map();
  if (!Array.isArray(bowlingPlan) || bowlingPlan.length !== 20) {
    return { valid: false, reason: 'Assign all 20 overs.', overCounts };
  }

  let firstError = null;
  for (let i = 0; i < 20; i++) {
    const id = bowlingPlan[i];
    if (!id || !xiMap.has(id)) {
      if (!firstError) firstError = `Assign Over ${i + 1} to a player in your XI.`;
      continue;
    }
    if (i > 0 && bowlingPlan[i - 1] === id && !firstError) {
      firstError = `${xiMap.get(id).name} cannot bowl consecutive overs (${i} & ${i + 1}).`;
    }
    const next = (overCounts.get(id) || 0) + 1;
    if (next > 4 && !firstError) {
      firstError = `${xiMap.get(id).name} exceeded max 4 overs.`;
    }
    overCounts.set(id, next);
  }

  return { valid: !firstError, reason: firstError, overCounts };
}

export function computeTacticalRatings(xiPlayers = [], bowlingPlan = []) {
  if (!xiPlayers.length) {
    return { batting: 0, bowling: 0, overall: 0, bowlingOptions: 0 };
  }

  const effectiveBat = xiPlayers
    .map((p, idx) => p.ratings.batting * getBattingPositionScaling(p.preferredPosition, idx).multiplier)
    .sort((a, b) => b - a);
  const topBat = effectiveBat.slice(0, Math.min(7, effectiveBat.length));
  const rawBat = topBat.reduce((s, r) => s + r, 0) / topBat.length;

  const xiMap = new Map(xiPlayers.map((p) => [p.id, p]));
  const assignedOvers = bowlingPlan.filter((id) => xiMap.has(id));
  let rawBowl = 0;
  if (assignedOvers.length === 20) {
    const overRatings = bowlingPlan.map((id, idx) => {
      const p = xiMap.get(id);
      return p.ratings.bowling * getBowlingPhaseScaling(p.bowlingPhase, idx).multiplier;
    });
    rawBowl = overRatings.reduce((s, r) => s + r, 0) / 20;
  } else {
    const bowlSorted = [...xiPlayers].sort((a, b) => b.ratings.bowling - a.ratings.bowling);
    const topBowl = bowlSorted.slice(0, Math.min(5, bowlSorted.length));
    rawBowl = topBowl.reduce((s, p) => s + p.ratings.bowling, 0) / topBowl.length;
  }

  const avgOvr = xiPlayers.reduce((s, p) => s + p.ratings.overall, 0) / xiPlayers.length;
  const wkCount = xiPlayers.filter((p) => p.role === 'WK').length;
  const bowlingOptions = xiPlayers.filter(
    (p) => p.role === 'BOWL' || p.role === 'AR' || p.ratings.bowling >= 55
  ).length;

  let adj = 0;
  adj += wkCount >= 1 ? 1.5 : -4;
  adj += bowlingOptions >= 5 ? 1.5 : -(5 - bowlingOptions) * 2.5;
  if (xiPlayers.length < 11) adj -= (11 - xiPlayers.length) * 5;

  const batting = Math.min(99, Math.max(20, Math.round(rawBat)));
  const bowling = Math.min(99, Math.max(20, Math.round(rawBowl)));
  const overall = Math.min(
    99,
    Math.max(20, Math.round(avgOvr * 0.5 + batting * 0.25 + bowling * 0.25 + adj))
  );

  return { batting, bowling, overall, bowlingOptions };
}

export function validateClientTrade(room, fromTeam, toTeam, giveIds = [], receiveIds = []) {
  if (!fromTeam || !toTeam) return { valid: false, reason: 'Select a target human franchise.' };
  if (fromTeam.id === toTeam.id) return { valid: false, reason: 'Cannot trade with yourself.' };
  if (toTeam.isBot) return { valid: false, reason: 'Bots do not accept trades.' };
  if ((fromTeam.tradesUsed || 0) >= MAX_TRADES_PER_TEAM) {
    return { valid: false, reason: `You used all ${MAX_TRADES_PER_TEAM}/${MAX_TRADES_PER_TEAM} trades.` };
  }
  if ((toTeam.tradesUsed || 0) >= MAX_TRADES_PER_TEAM) {
    return { valid: false, reason: `${toTeam.teamName} reached the ${MAX_TRADES_PER_TEAM}-trade cap.` };
  }
  if (!giveIds.length || !receiveIds.length) {
    return { valid: false, reason: 'Pick at least 1 player to give and 1 to receive.' };
  }

  const givePlayers = fromTeam.squad.filter((p) => giveIds.includes(p.id));
  const receivePlayers = toTeam.squad.filter((p) => receiveIds.includes(p.id));
  const maxSquad = room.settings.maxSquad || 15;
  const fromNewCount = fromTeam.squad.length - givePlayers.length + receivePlayers.length;
  const toNewCount = toTeam.squad.length - receivePlayers.length + givePlayers.length;

  if (fromNewCount < 11) return { valid: false, reason: `Your squad cannot drop below 11 (${fromNewCount}).` };
  if (toNewCount < 11) return { valid: false, reason: `${toTeam.teamName} cannot drop below 11 (${toNewCount}).` };
  if (fromNewCount > maxSquad) return { valid: false, reason: `Your squad would exceed ${maxSquad} (${fromNewCount}).` };
  if (toNewCount > maxSquad) return { valid: false, reason: `${toTeam.teamName} would exceed ${maxSquad} (${toNewCount}).` };

  const giveOS = givePlayers.filter((p) => p.isOverseas).length;
  const receiveOS = receivePlayers.filter((p) => p.isOverseas).length;
  const fromNewOS = fromTeam.overseasCount - giveOS + receiveOS;
  const toNewOS = toTeam.overseasCount - receiveOS + giveOS;

  if (fromNewOS > MAX_OVERSEAS_SQUAD) return { valid: false, reason: `Your overseas count would be ${fromNewOS}/8.` };
  if (toNewOS > MAX_OVERSEAS_SQUAD) return { valid: false, reason: `${toTeam.teamName} overseas would be ${toNewOS}/8.` };

  return { valid: true, reason: null, fromNewCount, toNewCount, fromNewOS, toNewOS };
}

export function pickDefaultCaptainId(xiPlayers = []) {
  if (!xiPlayers.length) return null;
  const best = [...xiPlayers].sort(
    (a, b) => (b.ratings?.overall || 0) - (a.ratings?.overall || 0)
  )[0];
  return best?.id || null;
}

export function pickDefaultImpactPlayerId(squad = [], xiIds = []) {
  if (squad.length <= xiIds.length) return null;
  const xiSet = new Set(xiIds);
  const xiPlayers = squad.filter((p) => xiSet.has(p.id));
  const xiOverseas = xiPlayers.filter((p) => p.isOverseas).length;

  const eligible = squad.filter(
    (p) => !xiSet.has(p.id) && (xiOverseas < MAX_OVERSEAS_XI || !p.isOverseas)
  );
  if (!eligible.length) return null;

  return [...eligible].sort((a, b) => {
    const aSpec = a.role === 'BAT' || a.role === 'BOWL' || a.role === 'WK' ? 2 : 0;
    const bSpec = b.role === 'BAT' || b.role === 'BOWL' || b.role === 'WK' ? 2 : 0;
    return (b.ratings?.overall || 0) + bSpec - ((a.ratings?.overall || 0) + aSpec);
  })[0]?.id || null;
}
