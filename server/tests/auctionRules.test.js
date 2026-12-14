import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getBidIncrement,
  getNextBidAmount,
  validateBid,
  pickOptimalPlayingXI,
  validatePlayingXI,
  calculateXIRatings,
  simulateMiniLeague,
  fisherYatesShuffle,
  buildAuctionDeck
} from '../utils/auctionRules.js';
import { AUCTION_SETS } from '../constants.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const players = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'data', 'players.json'), 'utf-8')
);

test('players.json dataset meets size, schema, and set requirements', () => {
  assert.ok(players.length >= 120, `Expected >= 120 players, got ${players.length}`);
  const ids = new Set();
  for (const p of players) {
    assert.ok(p.id && !ids.has(p.id), `Duplicate or missing id: ${p.id}`);
    ids.add(p.id);
    assert.ok(p.name && p.country);
    assert.equal(typeof p.isOverseas, 'boolean');
    assert.ok(['BAT', 'BOWL', 'AR', 'WK'].includes(p.role), `Invalid role: ${p.role}`);
    assert.ok(AUCTION_SETS.includes(p.set), `Invalid set: ${p.set}`);
    assert.ok(p.basePrice >= 20, `Base price below 20L for ${p.name}`);
    assert.ok(p.imageUrl === null || typeof p.imageUrl === 'string', `Invalid imageUrl for ${p.name}`);
    assert.ok(
      p.stats &&
        typeof p.stats.matches === 'number' &&
        typeof p.stats.runs === 'number' &&
        typeof p.stats.battingAvg === 'number' &&
        typeof p.stats.strikeRate === 'number' &&
        typeof p.stats.hundreds === 'number' &&
        typeof p.stats.fifties === 'number' &&
        typeof p.stats.wickets === 'number' &&
        typeof p.stats.economy === 'number' &&
        typeof p.stats.bestBowling === 'string',
      `Invalid stats for ${p.name}`
    );
    assert.ok(
      p.ratings.batting >= 1 &&
        p.ratings.batting <= 100 &&
        p.ratings.bowling >= 1 &&
        p.ratings.bowling <= 100 &&
        p.ratings.overall >= 1 &&
        p.ratings.overall <= 100
    );
  }
});

test('dynamic bid increments match IPL slabs', () => {
  assert.equal(getBidIncrement(20), 10);
  assert.equal(getBidIncrement(90), 10);
  assert.equal(getBidIncrement(100), 20);
  assert.equal(getBidIncrement(180), 20);
  assert.equal(getBidIncrement(200), 25);
  assert.equal(getBidIncrement(475), 25);
  assert.equal(getBidIncrement(500), 50);
  assert.equal(getBidIncrement(1500), 50);

  assert.equal(getNextBidAmount(0, 200), 200);
  assert.equal(getNextBidAmount(90, 20), 100);
  assert.equal(getNextBidAmount(100, 20), 120);
  assert.equal(getNextBidAmount(200, 200), 225);
  assert.equal(getNextBidAmount(500, 200), 550);
});

test('validateBid enforces purse guardrail, overseas cap, squad cap, and self-outbid prevention', () => {
  const room = {
    settings: { minSquad: 11, maxSquad: 15, maxOverseas: 8 },
    auction: { currentBid: 0, highestBidderId: null }
  };
  const overseasStar = { id: 'p1', name: 'Star OS', isOverseas: true, basePrice: 200 };
  const indianBudget = { id: 'p2', name: 'Local', isOverseas: false, basePrice: 20 };

  // Purse guardrail: 0 players, minSquad 11 -> needs 10 * 20 = 200L reserved. Purse 350L -> max bid 150L.
  const tightTeam = {
    id: 't1',
    purse: 350,
    squad: [],
    overseasCount: 0
  };
  const failPurse = validateBid(room, tightTeam, overseasStar);
  assert.equal(failPurse.valid, false);
  assert.match(failPurse.reason, /Purse guardrail/);

  const okPurse = validateBid(room, { ...tightTeam, purse: 400 }, overseasStar);
  assert.equal(okPurse.valid, true);
  assert.equal(okPurse.nextBid, 200);

  // Overseas cap: 8 overseas already
  const osFullTeam = { id: 't2', purse: 5000, squad: new Array(8).fill(overseasStar), overseasCount: 8 };
  const failOS = validateBid(room, osFullTeam, overseasStar);
  assert.equal(failOS.valid, false);
  assert.match(failOS.reason, /Overseas cap/);
  assert.equal(validateBid(room, osFullTeam, indianBudget).valid, true);

  // Squad cap: 15/15
  const fullSquadTeam = { id: 't3', purse: 5000, squad: new Array(15).fill(indianBudget), overseasCount: 0 };
  const failFull = validateBid(room, fullSquadTeam, indianBudget);
  assert.equal(failFull.valid, false);
  assert.match(failFull.reason, /Squad full/);

  // Self-outbid prevention
  room.auction.currentBid = 200;
  room.auction.highestBidderId = 't4';
  const selfTeam = { id: 't4', purse: 5000, squad: [], overseasCount: 0 };
  const failSelf = validateBid(room, selfTeam, overseasStar);
  assert.equal(failSelf.valid, false);
  assert.match(failSelf.reason, /already hold the highest bid/);
});

test('Playing XI picker & validator enforce 11 players, max 4 overseas, and >=1 WK', () => {
  const sampleSquad = players.slice(0, 15);
  const xiIds = pickOptimalPlayingXI(sampleSquad);
  assert.equal(xiIds.length, 11);
  const validation = validatePlayingXI(sampleSquad, xiIds);
  assert.equal(validation.valid, true);
  const ratings = calculateXIRatings(validation.selected);
  assert.ok(ratings.overall > 70 && ratings.batting > 60 && ratings.bowling > 50);
  assert.ok(ratings.overseasCount <= 4);
  assert.ok(ratings.wkCount >= 1);
});

test('simulateMiniLeague produces valid standings and champion', () => {
  const teams = [0, 1, 2, 3].map((idx) => {
    const squad = players.slice(idx * 15, (idx + 1) * 15);
    return {
      id: `t${idx}`,
      teamName: `Team ${idx + 1}`,
      color: '#F59E0B',
      logo: { type: 'svg', value: `crest-${idx + 1}` },
      squad,
      playingXI: pickOptimalPlayingXI(squad)
    };
  });

  const result = simulateMiniLeague(teams);
  assert.equal(result.standings.length, 4);
  assert.equal(result.matches.length, 6); // single round robin for 4 teams
  assert.ok(result.champion);
  assert.equal(result.champion.teamId, result.standings[0].teamId);
  assert.ok(result.awards.mostExpensive);
  assert.ok(result.awards.bestBargain);
  assert.ok(result.awards.strongestXI);
});

test('fisherYatesShuffle is pure and non-mutating', () => {
  const original = [1, 2, 3, 4, 5, 6, 7, 8];
  const snapshot = [...original];
  const shuffled = fisherYatesShuffle(original);
  assert.deepEqual(original, snapshot);
  assert.equal(shuffled.length, original.length);
  assert.deepEqual([...shuffled].sort((a, b) => a - b), original);
});

test('buildAuctionDeck builds randomized Top-Player Pool in Quick Mode and ordered sets in Classic Full Mode', () => {
  const teamCount = 4;
  const quick = buildAuctionDeck(players, { squadMode: 'quick', maxSquad: 15 }, teamCount);
  assert.equal(quick.playerOrder, 'random');
  assert.equal(quick.isTopStarsPool, true);
  assert.equal(quick.deck.length, 75);
  assert.equal(quick.deck.length + quick.reservePool.length, players.length);
  assert.ok(quick.deck.every((p) => p.ratings.overall >= 82));
  const quickWks = quick.deck.filter((p) => p.role === 'WK').length;
  assert.ok(quickWks >= 2 * teamCount, `Expected >= ${2 * teamCount} WKs, got ${quickWks}`);

  const classic = buildAuctionDeck(players, { squadMode: 'full', maxSquad: 25 }, teamCount);
  assert.equal(classic.playerOrder, 'classic');
  assert.equal(classic.deck.length, players.length);
  // Strict set progression preserved in classic mode
  let lastSetIdx = 0;
  for (const p of classic.deck) {
    const idx = AUCTION_SETS.indexOf(p.set);
    assert.ok(idx >= lastSetIdx, `Set order violated: ${p.set}`);
    lastSetIdx = idx;
  }
});
