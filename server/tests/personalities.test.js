import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getMatchupResult,
  createLiveMatchState,
  simulateNextOver,
  finishMatchInstantly,
  getEligibleBowlersForNextOver,
  setNextOverBowler,
  serializeLiveMatch
} from '../engine/matchEngine.js';
import { RoomManager } from '../roomManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLAYERS = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../data/players.json'), 'utf8')
);

test('Dataset has exact 151 players mapped to 56 AGGRESSIVE / 49 COOL / 46 CALCULATED', () => {
  assert.equal(PLAYERS.length, 151);
  const counts = { AGGRESSIVE: 0, COOL: 0, CALCULATED: 0 };
  for (const p of PLAYERS) {
    assert.ok(
      ['AGGRESSIVE', 'COOL', 'CALCULATED'].includes(p.personality),
      `Invalid personality on ${p.name}: ${p.personality}`
    );
    counts[p.personality] += 1;
  }
  assert.deepEqual(counts, { AGGRESSIVE: 56, COOL: 49, CALCULATED: 46 });
});

test('Matchup Triangle enforces AGGRESSIVE > CALCULATED > COOL > AGGRESSIVE', () => {
  assert.equal(getMatchupResult('AGGRESSIVE', 'CALCULATED').winner, 'BATTER');
  assert.equal(getMatchupResult('CALCULATED', 'AGGRESSIVE').winner, 'BOWLER');

  assert.equal(getMatchupResult('CALCULATED', 'COOL').winner, 'BATTER');
  assert.equal(getMatchupResult('COOL', 'CALCULATED').winner, 'BOWLER');

  assert.equal(getMatchupResult('COOL', 'AGGRESSIVE').winner, 'BATTER');
  assert.equal(getMatchupResult('AGGRESSIVE', 'COOL').winner, 'BOWLER');

  assert.equal(getMatchupResult('AGGRESSIVE', 'AGGRESSIVE').winner, 'NEUTRAL');
  assert.equal(getMatchupResult('COOL', 'COOL').winner, 'NEUTRAL');
  assert.equal(getMatchupResult('CALCULATED', 'CALCULATED').winner, 'NEUTRAL');
});

test('Between-over bowler picker enforces max 4 overs & no back-to-back overs and highlights counters', () => {
  const t1 = { id: 't1', teamName: 'Alpha', color: '#f59e0b', logo: 'crest-1', squad: PLAYERS.slice(0, 15) };
  const t2 = { id: 't2', teamName: 'Beta', color: '#38bdf8', logo: 'crest-2', squad: PLAYERS.slice(15, 30) };
  const map = new Map([['t1', t1], ['t2', t2]]);
  const ms = createLiveMatchState(
    { id: 'f1', matchNo: 1, teamAId: 't1', teamBId: 't2', title: 'Picker Test' },
    map,
    'BALANCED'
  );

  simulateNextOver(ms);
  const prevBowlerId = ms.innings[0].overHistory[0].bowlerId;

  const eligible = getEligibleBowlersForNextOver(ms);
  assert.ok(eligible.length > 0);
  // Previous over bowler must NOT be eligible for back-to-back over
  assert.equal(eligible.some((b) => b.id === prevBowlerId), false);
  assert.equal(setNextOverBowler(ms, prevBowlerId).ok, false);

  // Valid pick updates next over bowler
  const pick = eligible[0];
  const res = setNextOverBowler(ms, pick.id);
  assert.equal(res.ok, true);
  assert.equal(res.overNumber, 2);

  // Serialize includes captain aura & matchup
  ms.status = 'BOWLER_PICK';
  ms.bowlerPickEndsAt = Date.now() + 8000;
  const snap = serializeLiveMatch(ms);
  assert.ok(snap.teamA.captainAura?.label);
  assert.ok(snap.teamB.captainAura?.label);
  assert.ok(Array.isArray(snap.eligibleBowlers) && snap.eligibleBowlers.length > 0);
  assert.ok(snap.matchup?.winner);
});

test('select_next_bowler validates bowling captain ownership and advances match', () => {
  const emitted = [];
  const io = {
    to: (room) => ({
      emit: (event, payload) => emitted.push({ room, event, payload })
    })
  };
  const makeSock = (id) => ({ id, join() {}, leave() {}, emit() {} });
  const rm = new RoomManager(io);
  const s1 = makeSock('sock-1');
  const s2 = makeSock('sock-2');

  const c = rm.createRoom(s1, { teamName: 'Alpha', enableTrading: false });
  const j2 = rm.joinRoom(s2, { roomCode: c.roomCode, teamName: 'Beta' });
  rm.startAuction(s1);
  rm.endAuctionEarly(s1);
  rm.forceStartLeague(s1);
  rm.watchNextMatch(s1);

  const room = rm.rooms.get(c.roomCode);
  simulateNextOver(room.liveMatch);
  room.liveMatch.status = 'BOWLER_PICK';
  room.liveMatch.bowlerPickEndsAt = Date.now() + 8000;

  const bowlId = room.liveMatch.innings[0].bowlingTeamId;
  const bowlSock = bowlId === c.teamId ? s1 : s2;
  const batSock = bowlId === c.teamId ? s2 : s1;
  const bowlTok = bowlId === c.teamId ? c.reconnectToken : j2.reconnectToken;
  const batTok = bowlId === c.teamId ? j2.reconnectToken : c.reconnectToken;

  const eligible = getEligibleBowlersForNextOver(room.liveMatch);
  assert.ok(eligible.length > 0);

  // Batting captain cannot choose opponent bowler
  const denied = rm.selectNextBowler(batSock, {
    roomCode: c.roomCode,
    reconnectToken: batTok,
    bowlerId: eligible[0].id
  });
  assert.equal(denied.ok, false);

  // Bowling captain chooses eligible bowler cleanly
  const ok = rm.selectNextBowler(bowlSock, {
    roomCode: c.roomCode,
    reconnectToken: bowlTok,
    bowlerId: eligible[0].id
  });
  assert.equal(ok.ok, true);
  assert.equal(room.liveMatch.status, 'LIVE');
  assert.ok(emitted.some((e) => e.event === 'match_bowler_pick_update'));

  rm.clearRoomTimers(c.roomCode);
});

test('20-match simulation produces balanced T20 scores and populates signature triggers & matchup metadata', () => {
  const buildBalancedSquad = (offset) => {
    const bats = PLAYERS.filter((p) => p.role === 'BAT' || p.role === 'WK').slice(offset * 7, offset * 7 + 7);
    const ars = PLAYERS.filter((p) => p.role === 'AR').slice(offset * 3, offset * 3 + 3);
    const bowls = PLAYERS.filter((p) => p.role === 'BOWL').slice(offset * 5, offset * 5 + 5);
    return [...bats, ...ars, ...bowls];
  };
  const t1 = { id: 't1', teamName: 'Alpha', color: '#f59e0b', logo: 'crest-1', squad: buildBalancedSquad(0) };
  const t2 = { id: 't2', teamName: 'Beta', color: '#38bdf8', logo: 'crest-2', squad: buildBalancedSquad(1) };
  const map = new Map([['t1', t1], ['t2', t2]]);

  let totalRuns = 0;
  let inningsCount = 0;
  let triggerCount = 0;
  let matchupChecked = 0;

  for (let i = 0; i < 20; i++) {
    const ms = createLiveMatchState(
      { id: `bal-${i}`, matchNo: i + 1, teamAId: 't1', teamBId: 't2', title: `M${i + 1}` },
      map,
      'BALANCED',
      { drsTriggerRate: 0.05 }
    );
    while (ms.status !== 'FINISHED' && ms.status !== 'SUPER_OVER_INTRO') {
      simulateNextOver(ms);
      for (const b of ms.lastOver?.ballSnapshots || []) {
        assert.ok(['BATTER', 'BOWLER', 'NEUTRAL'].includes(b.matchupWinner));
        assert.equal(typeof b.matchupLabel, 'string');
        assert.ok(Array.isArray(b.triggeredEffects));
        matchupChecked += 1;
        triggerCount += b.triggeredEffects.length;
      }
    }
    finishMatchInstantly(ms);
    if (ms.innings[0].wickets < 10 || ms.innings[0].balls >= 110) {
      totalRuns += ms.innings[0].runs;
      inningsCount += 1;
    }
  }

  const avgScore = totalRuns / Math.max(1, inningsCount);
  assert.ok(matchupChecked > 1000, `Expected >1000 deliveries checked, got ${matchupChecked}`);
  assert.ok(triggerCount > 0, 'Expected live signature triggers to fire across 20 matches');
  assert.ok(
    avgScore >= 135 && avgScore <= 225,
    `Expected realistic T20 avg 1st-innings score (135-225), got ${avgScore.toFixed(1)}`
  );
  console.log(
    `[BALANCE CHECK] 20 matches: avg 1st-inn=${avgScore.toFixed(1)}, balls=${matchupChecked}, triggers=${triggerCount}`
  );
});
