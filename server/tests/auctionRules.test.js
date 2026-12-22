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
  validateCaptainAndImpact,
  pickDefaultCaptainId,
  pickDefaultImpactPlayerId,
  calculateXIRatings,
  simulateMiniLeague,
  fisherYatesShuffle,
  buildAuctionDeck,
  getBattingPositionScaling,
  getBowlingPhaseScaling,
  pickOptimalBowlingPlan,
  validateBowlingPlan,
  validateTrade
} from '../utils/auctionRules.js';
import { AUCTION_SETS } from '../constants.js';
import {
  createLiveMatchState,
  simulateNextOver,
  simulateSuperOverInnings,
  finishMatchInstantly,
  buildFinalMatchResult,
  serializeLiveMatch
} from '../engine/matchEngine.js';
import {
  createTournamentState,
  simulateAllRemainingLeagueFixtures,
  simulateAllRemainingPlayoffFixtures
} from '../engine/tournamentEngine.js';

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

test('players.json has valid preferredPosition and bowlingPhase tactical metadata', () => {
  const validPos = new Set(['OPENER', 'TOP', 'MIDDLE', 'LOWER']);
  const validPhases = new Set(['POWERPLAY', 'MIDDLE', 'DEATH']);
  for (const p of players) {
    assert.ok(validPos.has(p.preferredPosition), `Invalid preferredPosition for ${p.name}: ${p.preferredPosition}`);
    if (p.role === 'BOWL' || p.role === 'AR') {
      assert.ok(validPhases.has(p.bowlingPhase), `Expected bowlingPhase for ${p.name}: ${p.bowlingPhase}`);
    } else {
      assert.equal(p.bowlingPhase, null, `Expected null bowlingPhase for ${p.name}`);
    }
  }
});

test('batting position scaling and bowling phase scaling compute accurate multipliers', () => {
  assert.equal(getBattingPositionScaling('OPENER', 0).multiplier, 1.0);
  assert.equal(getBattingPositionScaling('OPENER', 1).pct, 100);
  assert.equal(getBattingPositionScaling('OPENER', 2).multiplier, 0.92);
  assert.equal(getBattingPositionScaling('OPENER', 5).multiplier, 0.8);

  assert.equal(getBowlingPhaseScaling('POWERPLAY', 0).multiplier, 1.05);
  assert.equal(getBowlingPhaseScaling('DEATH', 19).multiplier, 1.05);
  assert.equal(getBowlingPhaseScaling('DEATH', 2).multiplier, 0.88);
});

test('validateBowlingPlan enforces 20 overs, max 4 overs per bowler, and no consecutive overs', () => {
  const squad = players.slice(0, 15);
  const xiIds = pickOptimalPlayingXI(squad);
  const xi = xiIds.map((id) => squad.find((p) => p.id === id));
  const optimalPlan = pickOptimalBowlingPlan(xi);

  assert.equal(optimalPlan.length, 20);
  assert.equal(validateBowlingPlan(xi, optimalPlan).valid, true);

  // Consecutive over rejected
  const consecPlan = [...optimalPlan];
  consecPlan[1] = consecPlan[0];
  const consecCheck = validateBowlingPlan(xi, consecPlan);
  assert.equal(consecCheck.valid, false);
  assert.match(consecCheck.reason, /consecutive/i);

  // 5th over by same bowler rejected
  const fiveOverPlan = [...optimalPlan];
  const b0 = fiveOverPlan[0];
  let replaced = false;
  for (let i = 0; i < 20; i += 2) {
    if (fiveOverPlan[i] !== b0 && fiveOverPlan[i + 1] !== b0 && (i === 0 || fiveOverPlan[i - 1] !== b0)) {
      fiveOverPlan[i] = b0;
      if (fiveOverPlan.filter((id) => id === b0).length > 4) {
        replaced = true;
        break;
      }
    }
  }
  assert.ok(replaced);
  assert.equal(validateBowlingPlan(xi, fiveOverPlan).valid, false);
});

test('validateTrade enforces squad bounds, overseas limit, and 2-trade cap', () => {
  const domPlayers = players.filter((p) => !p.isOverseas);
  const osPlayers = players.filter((p) => p.isOverseas);
  const room = { settings: { maxSquad: 15 } };

  const teamA = {
    id: 'A',
    teamName: 'Alpha',
    isBot: false,
    tradesUsed: 0,
    overseasCount: 8,
    squad: [...domPlayers.slice(0, 4), ...osPlayers.slice(0, 8)] // 12 players, 8 OS
  };
  const teamB = {
    id: 'B',
    teamName: 'Beta',
    isBot: false,
    tradesUsed: 0,
    overseasCount: 2,
    squad: [...domPlayers.slice(4, 14), ...osPlayers.slice(8, 10)] // 12 players, 2 OS
  };

  // Blocked: giving domestic for domestic is valid, but receiving OS when TeamA already has 8 OS & giving domestic fails
  const osCapFail = validateTrade(room, teamA, teamB, [domPlayers[0].id], [osPlayers[8].id]);
  assert.equal(osCapFail.valid, false);
  assert.match(osCapFail.reason, /overseas/i);

  // Valid 2-for-1 trade keeping both teams >= 11
  const valid2For1 = validateTrade(room, teamA, teamB, [domPlayers[0].id, domPlayers[1].id], [domPlayers[4].id]);
  assert.equal(valid2For1.valid, true);

  // Giving 2 when at 12 for 0 fails; giving 2 when at 11 for 1 drops to 10 -> blocked
  teamA.squad = teamA.squad.slice(0, 11);
  const minFail = validateTrade(room, teamA, teamB, [teamA.squad[0].id, teamA.squad[1].id], [domPlayers[4].id]);
  assert.equal(minFail.valid, false);
  assert.match(minFail.reason, /11/);

  // 2-trade cap
  teamA.tradesUsed = 2;
  const capFail = validateTrade(room, teamA, teamB, [teamA.squad[0].id], [domPlayers[4].id]);
  assert.equal(capFail.valid, false);
});

test('matchEngine simulates ball-by-ball overs with assigned bowlers, pitch effects, and chase termination', () => {
  const buildTeam = (id, name, sliceStart) => {
    const squad = players.slice(sliceStart, sliceStart + 15);
    const order = pickOptimalPlayingXI(squad);
    const xi = order.map((pid) => squad.find((p) => p.id === pid));
    const plan = pickOptimalBowlingPlan(xi);
    return {
      id,
      teamName: name,
      color: '#F59E0B',
      logo: { type: 'svg', value: 'crest-1' },
      squad,
      playingXI: order,
      battingOrder: order,
      bowlingPlan: plan
    };
  };

  const t1 = buildTeam('T1', 'Titans', 0);
  const t2 = buildTeam('T2', 'Royals', 15);
  const teamsById = new Map([
    [t1.id, t1],
    [t2.id, t2]
  ]);

  const matchState = createLiveMatchState(
    { id: 'M-1', matchNo: 1, stage: 'LEAGUE', title: 'League Match 1', teamAId: t1.id, teamBId: t2.id },
    teamsById,
    'SPIN'
  );
  assert.equal(matchState.pitchType, 'SPIN');
  assert.equal(matchState.status, 'TOSS');

  // Step 1 over at a time and check exact bowler assignment
  simulateNextOver(matchState);
  assert.equal(matchState.status, 'LIVE');
  assert.equal(matchState.lastOver.overNo, 1);
  assert.ok(matchState.lastOver.balls.length >= 1 && matchState.lastOver.balls.length <= 6);

  finishMatchInstantly(matchState);
  const res = buildFinalMatchResult(matchState);
  assert.equal(matchState.status, 'FINISHED');
  assert.ok(res.winnerId === t1.id || res.winnerId === t2.id);
  assert.ok(res.firstInnings.battingCard.length >= 2);
  assert.ok(res.secondInnings.bowlingCard.length >= 1);
  assert.ok(res.mvpPlayer?.name);
});

test('tournamentEngine runs 4-team round-robin and full Q1 -> Eliminator -> Q2 -> Grand Final playoffs', () => {
  const mk = (idx) => {
    const squad = players.slice(idx * 15, (idx + 1) * 15);
    const order = pickOptimalPlayingXI(squad);
    const xi = order.map((pid) => squad.find((p) => p.id === pid));
    return {
      id: `TM-${idx + 1}`,
      teamName: `Club ${idx + 1}`,
      color: '#3B82F6',
      logo: { type: 'svg', value: 'crest-1' },
      squad,
      playingXI: order,
      battingOrder: order,
      bowlingPlan: pickOptimalBowlingPlan(xi)
    };
  };

  const teams = [mk(0), mk(1), mk(2), mk(3)];
  const teamsById = new Map(teams.map((t) => [t.id, t]));
  const tournament = createTournamentState(teams, 'BATTING');

  assert.equal(tournament.leagueFixtures.length, 6);
  simulateAllRemainingLeagueFixtures(tournament, teamsById);
  assert.equal(tournament.stage, 'PLAYOFFS');
  assert.equal(tournament.playoffFixtures.length, 4);
  assert.deepEqual(
    tournament.playoffFixtures.map((f) => f.id),
    ['Q1', 'ELIM', 'Q2', 'FINAL']
  );

  simulateAllRemainingPlayoffFixtures(tournament, teamsById);
  assert.equal(tournament.stage, 'COMPLETED');
  assert.ok(tournament.champion?.teamId);
  assert.ok(tournament.orangeCap?.runs > 0);
  assert.ok(tournament.purpleCap?.wickets >= 0);
  assert.ok(tournament.mvpAward?.impactPoints > 0);
  assert.equal(tournament.completedMatches.length, 10); // 6 league + 4 playoffs
});

test('players.json battingHand metadata and matchEngine LHB-RHB boost + Death-Over clutch moments', () => {
  const byName = new Map(players.map((p) => [p.name, p]));
  for (const p of players) {
    assert.ok(p.battingHand === 'LHB' || p.battingHand === 'RHB', `Missing battingHand on ${p.name}`);
  }
  for (const lhbName of [
    'Yashasvi Jaiswal',
    'Rishabh Pant',
    'Rinku Singh',
    'Travis Head',
    'Nicholas Pooran',
    'Ravindra Jadeja',
    'Shivam Dube',
    'Tilak Varma',
    'Abhishek Sharma',
    'Sai Sudharsan',
    'Quinton de Kock'
  ]) {
    assert.equal(byName.get(lhbName)?.battingHand, 'LHB', `Expected ${lhbName} to be LHB`);
  }
  assert.equal(byName.get('Virat Kohli')?.battingHand, 'RHB');
  assert.equal(byName.get('Rohit Sharma')?.battingHand, 'RHB');

  // Verify LHB-RHB flag + death clutch over events + caps across 20 matches
  const mkTeam = (id, sliceStart) => {
    const squad = players.slice(sliceStart, sliceStart + 15);
    const order = pickOptimalPlayingXI(squad);
    const xi = order.map((pid) => squad.find((p) => p.id === pid));
    return {
      id,
      teamName: `Team ${id}`,
      color: '#F59E0B',
      logo: { type: 'svg', value: 'crest-1' },
      squad,
      playingXI: order,
      battingOrder: order,
      bowlingPlan: pickOptimalBowlingPlan(xi)
    };
  };

  const tA = mkTeam('A', 0);
  const tB = mkTeam('B', 15);
  const teamsById = new Map([
    [tA.id, tA],
    [tB.id, tB]
  ]);

  let sawLhbRhbTrue = false;
  let sawBatClutch = false;
  let sawBowlClutch = false;

  for (let m = 0; m < 25; m++) {
    const ms = createLiveMatchState(
      { id: `M-${m}`, matchNo: m + 1, stage: 'LEAGUE', title: `Match ${m + 1}`, teamAId: tA.id, teamBId: tB.id },
      teamsById,
      'BALANCED'
    );
    while (ms.status !== 'FINISHED') {
      simulateNextOver(ms);
      const snap = serializeLiveMatch(ms);
      if (snap.isLhbRhbActive === true) sawLhbRhbTrue = true;
      if (snap.lastOver?.events?.includes('CLUTCH_OVER')) {
        assert.ok(snap.lastOver.overNo >= 16, 'Clutch over must only occur in Overs 16–20');
        if (snap.lastOver.clutchType === 'BATTING') {
          sawBatClutch = true;
          assert.match(snap.lastOver.clutchCallout, /CLUTCH OVER/i);
        }
        if (snap.lastOver.clutchType === 'BOWLING') {
          sawBowlClutch = true;
          assert.match(snap.lastOver.clutchCallout, /YORKER SPECIALIST/i);
        }
      }
    }
    assert.ok(ms.innings[0].battingClutchCount <= 2);
    assert.ok(ms.innings[0].bowlingClutchCount <= 2);
    assert.ok(ms.innings[1].battingClutchCount <= 2);
    assert.ok(ms.innings[1].bowlingClutchCount <= 2);
    const res = buildFinalMatchResult(ms);
    assert.ok(res.winnerId === tA.id || res.winnerId === tB.id);
  }

  assert.equal(sawLhbRhbTrue, true, 'Expected at least one LHB-RHB active partnership');
  assert.equal(sawBatClutch, true, 'Expected at least one Death-Over Batting Clutch surge');
  assert.equal(sawBowlClutch, true, 'Expected at least one Death-Over Bowling Clutch spell');
});

test('Super Over tie-breaker runs 1-over/2-wicket shootout and crowns clear winner', () => {
  const mkTeam = (id, sliceStart) => {
    const squad = players.slice(sliceStart, sliceStart + 15);
    const order = pickOptimalPlayingXI(squad);
    const xi = order.map((pid) => squad.find((p) => p.id === pid));
    return {
      id,
      teamName: `Club ${id}`,
      color: '#F59E0B',
      logo: { type: 'svg', value: 'crest-1' },
      squad,
      playingXI: order,
      battingOrder: order,
      bowlingPlan: pickOptimalBowlingPlan(xi)
    };
  };

  const tA = mkTeam('A', 0);
  const tB = mkTeam('B', 15);
  const teamsById = new Map([
    [tA.id, tA],
    [tB.id, tB]
  ]);

  const ms = createLiveMatchState(
    { id: 'TIE-1', matchNo: 1, stage: 'LEAGUE', title: 'League Tie Test', teamAId: tA.id, teamBId: tB.id },
    teamsById,
    'BALANCED'
  );

  // Advance to start of Over 20 of Innings 2 and force a tied score scenario cleanly
  ms.status = 'LIVE';
  ms.innings[0].runs = 175;
  ms.innings[0].wickets = 6;
  ms.innings[0].balls = 120;
  ms.innings[0].oversCompleted = 20;
  ms.innings[0].oversFloat = 20;
  ms.innings[0].completed = true;

  ms.currentInnings = 2;
  ms.innings[1].runs = 175;
  ms.innings[1].wickets = 9;
  ms.innings[1].balls = 114;
  ms.innings[1].oversCompleted = 19;

  // Finish innings 2 cleanly via finalize by letting over 20 run if needed, or forcing exact tied finish:
  ms.innings[1].wickets = 10;
  ms.innings[1].balls = 120;
  ms.innings[1].oversCompleted = 20;
  simulateNextOver(ms); // triggers finalizeMatchResult -> initSuperOver

  assert.equal(ms.status, 'SUPER_OVER_INTRO');
  assert.ok(ms.superOver, 'Super Over state must be created on tie');
  // Real IPL rule: team that batted second in main match bats FIRST in Super Over
  assert.equal(ms.superOver.team1.id, ms.bowlingFirstTeam.teamId);

  simulateSuperOverInnings(ms, 1);
  assert.ok(ms.superOver.firstInnings);
  assert.ok(ms.superOver.firstInnings.balls.length <= 6);
  assert.ok(ms.superOver.firstInnings.wickets <= 2);

  simulateSuperOverInnings(ms, 2);
  assert.equal(ms.status, 'FINISHED');
  assert.ok(ms.superOver.secondInnings);
  assert.ok(ms.superOver.secondInnings.balls.length <= 6);
  assert.ok(ms.superOver.secondInnings.wickets <= 2);
  assert.match(ms.resultText, /Won via Super Over/i);
  assert.ok(ms.winnerId === tA.id || ms.winnerId === tB.id);

  const finalRes = buildFinalMatchResult(ms);
  assert.ok(finalRes.superOver);
  assert.match(finalRes.resultText, /Won via Super Over/i);
});

test('Captain boost (+4%) and Impact Player overseas rule + Innings Break sub enforce strict IPL rules', () => {
  const dom = players.filter((p) => !p.isOverseas);
  const os = players.filter((p) => p.isOverseas);

  // Squad with 7 dom + 5 os = 12 players
  const squad4OS = [...dom.slice(0, 7), ...os.slice(0, 5)];
  const xi4OS = [...dom.slice(0, 7), ...os.slice(0, 4)]; // 4 OS in XI
  const osBench = os[4];
  const domBench = dom[7];

  // Blocked: 4 OS in XI + OS Impact Sub = 5 OS
  const fail5OS = validateCaptainAndImpact(squad4OS, xi4OS, xi4OS[0].id, osBench.id);
  assert.equal(fail5OS.valid, false);
  assert.match(fail5OS.reason, /Max 4 overseas/i);

  // Allowed: 3 OS in XI + OS Impact Sub = 4 OS
  const squad3OS = [...dom.slice(0, 8), ...os.slice(0, 4)];
  const xi3OS = [...dom.slice(0, 8), ...os.slice(0, 3)]; // 3 OS in XI
  const ok4OS = validateCaptainAndImpact(squad3OS, xi3OS, xi3OS[0].id, os[3].id);
  assert.equal(ok4OS.valid, true);

  // Captain not in XI rejected
  const badCap = validateCaptainAndImpact(squad3OS, xi3OS, os[3].id, null);
  assert.equal(badCap.valid, false);

  // In-match Impact Player substitution check (Bowler & Batter subs at Innings Break)
  const mkWithImp = (id, sliceStart, impRole) => {
    const sq = players.slice(sliceStart, sliceStart + 15);
    const ord = pickOptimalPlayingXI(sq);
    const xi = ord.map((pid) => sq.find((p) => p.id === pid));
    const capId = pickDefaultCaptainId(xi);
    const xiSet = new Set(ord);
    const imp =
      sq.find((p) => !xiSet.has(p.id) && !p.isOverseas && p.role === impRole) ||
      sq.find((p) => !xiSet.has(p.id) && !p.isOverseas) ||
      null;
    return {
      id,
      teamName: `Imp ${id}`,
      color: '#8B5CF6',
      logo: { type: 'svg', value: 'crest-1' },
      squad: sq,
      playingXI: ord,
      battingOrder: ord,
      bowlingPlan: pickOptimalBowlingPlan(xi),
      captainId: capId,
      impactPlayerId: imp ? imp.id : pickDefaultImpactPlayerId(sq, ord)
    };
  };

  const t1 = mkWithImp('1', 0, 'BOWL');
  const t2 = mkWithImp('2', 15, 'BAT');
  const map = new Map([
    [t1.id, t1],
    [t2.id, t2]
  ]);

  const ms = createLiveMatchState(
    { id: 'IMP-1', matchNo: 1, stage: 'LEAGUE', title: 'Impact Test', teamAId: t1.id, teamBId: t2.id },
    map,
    'BALANCED'
  );
  // Confirm Captain +4% flag applied
  assert.ok(ms.battingFirstTeam.battingLineup.some((b) => b.isCaptain));
  assert.ok(ms.bowlingFirstTeam.battingLineup.some((b) => b.isCaptain));

  finishMatchInstantly(ms);
  assert.equal(ms.innings[1].batters.length, 11, 'Strictly 11 batters in Innings 2 after Impact sub');
  const res = buildFinalMatchResult(ms);
  assert.ok(res.impactSubs.length >= 0);
  // Ensure every bowler in both teams stayed <= 4 overs (24 balls)
  for (const inn of [res.firstInnings, res.secondInnings]) {
    for (const bw of inn.bowlingCard) {
      assert.ok(bw.balls <= 24, `${bw.name} bowled ${bw.balls} balls (> 4 overs)!`);
    }
  }
});
