import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const playersPath = path.join(__dirname, '..', 'data', 'players.json');
const ALL_PLAYERS = JSON.parse(fs.readFileSync(playersPath, 'utf-8'));
export const PLAYERS_BY_ID = new Map(ALL_PLAYERS.map((p) => [String(p.id), p]));

/**
 * Transparent retention purse deduction (Lakhs).
 * Uses previous auction price (min ₹50L so free/cheap fills don't break balance),
 * capped so a team can't be deducted more than the purse per player.
 */
export function computeRetentionCost(previousPrice, purseLimit = 10000) {
  const raw = Math.max(20, Number(previousPrice) || 20);
  return Math.min(raw, Math.floor(purseLimit * 0.5));
}

/**
 * Computes friendly end-of-season awards stored in `seasons.awards_json`.
 */
export function computeSeasonAwards({
  franchises = [],
  rosters = [],
  acceptedTrades = [],
  championFranchiseId = null,
  runnerUpFranchiseId = null
}) {
  const fMap = new Map(franchises.map((f) => [f.id || f.franchise_id, f]));
  const pickFranchiseMeta = (fid) => {
    const f = fMap.get(fid);
    if (!f) return null;
    return {
      franchise_id: fid,
      name: f.name,
      short_code: f.short_code,
      primary_color: f.primary_color,
      logo_url: f.logo_url || null,
      preset_badge: f.preset_badge || '🦁'
    };
  };

  // Big Spender: highest single purchase in this season
  let bigSpender = null;
  let maxPrice = -1;
  for (const r of rosters) {
    const price = Number(r.price) || 0;
    if (price > maxPrice) {
      maxPrice = price;
      bigSpender = {
        player_id: r.player_id,
        player_name: r.player_name,
        price,
        franchise: pickFranchiseMeta(r.franchise_id)
      };
    }
  }

  // Auction Steal: highest OVR-per-lakh bargain among players bought <= ₹200L (or best overall ratio)
  let auctionSteal = null;
  let bestRatio = -1;
  for (const r of rosters) {
    const price = Math.max(20, Number(r.price) || 20);
    const meta = PLAYERS_BY_ID.get(String(r.player_id));
    const ovr = Number(meta?.ratings?.overall) || 75;
    // Favor high-OVR bargains strongly
    const score = (ovr * ovr) / Math.sqrt(price);
    if (score > bestRatio) {
      bestRatio = score;
      auctionSteal = {
        player_id: r.player_id,
        player_name: r.player_name,
        price,
        overall: ovr,
        franchise: pickFranchiseMeta(r.franchise_id)
      };
    }
  }

  // Trade Shark: most accepted off-season trades
  const tradeCounts = new Map();
  for (const t of acceptedTrades || []) {
    if (t.status !== 'ACCEPTED') continue;
    tradeCounts.set(t.from_franchise_id, (tradeCounts.get(t.from_franchise_id) || 0) + 1);
    tradeCounts.set(t.to_franchise_id, (tradeCounts.get(t.to_franchise_id) || 0) + 1);
  }
  let tradeShark = null;
  let maxTrades = 0;
  for (const [fid, count] of tradeCounts.entries()) {
    if (count > maxTrades) {
      maxTrades = count;
      tradeShark = {
        trades_completed: count,
        franchise: pickFranchiseMeta(fid)
      };
    }
  }

  return {
    champion: pickFranchiseMeta(championFranchiseId),
    runnerUp: pickFranchiseMeta(runnerUpFranchiseId),
    bigSpender,
    auctionSteal,
    tradeShark
  };
}
