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
