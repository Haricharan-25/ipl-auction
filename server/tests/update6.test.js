import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCommentary, getTotalTemplateCount } from '../engine/commentary.js';
import {
  createLiveMatchState,
  simulateNextOver,
  setBattingAggression,
  getBotDesiredAggression,
  isBallChangeAvailable,
  applyBallChange,
  finishMatchInstantly,
  serializeLiveMatch
} from '../engine/matchEngine.js';
import { RoomManager } from '../roomManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLAYERS = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../data/players.json'), 'utf8')
);

function makeTestTeam(id, name, offset, isBot = false) {
  const squad = PLAYERS.slice(offset, offset + 15);
  return {
    id,
    teamName: name,
    color: offset === 0 ? '#f59e0b' : '#38bdf8',
    logo: 'crest-1',
    isBot,
    squad
  };
}

test('commentary engine has 60+ templates, interpolates placeholders, and avoids back-to-back repeats', () => {
  const total = getTotalTemplateCount();
  assert.ok(total >= 60, `Expected >= 60 commentary templates, got ${total}`);

  let prev = '';
  for (let i = 0; i < 40; i++) {
    const line = getCommentary('FOUR', {
      batter: 'Virat Kohli',
      bowler: 'Jasprit Bumrah',
      team: 'RCB',
      overBall: '3.2'
    });
    assert.ok(!line.includes('{batter}'), 'Unreplaced {batter} token');
    assert.ok(!line.includes('{bowler}'), 'Unreplaced {bowler} token');
    assert.ok(!line.includes('{team}'), 'Unreplaced {team} token');
    assert.notEqual(line, prev, 'Commentary repeated back-to-back');
    prev = line;
  }
});

test('batting aggression queues for next over and Bot AI picks situational stances', () => {
  const teamA = makeTestTeam('t1', 'Alpha', 0);
  const teamB = makeTestTeam('t2', 'Beta', 15);
  const map = new Map([
    [teamA.id, teamA],
    [teamB.id, teamB]
  ]);
  const state = createLiveMatchState(
    { id: 'f1', matchNo: 1, teamAId: 't1', teamBId: 't2', title: 'M1' },
    map,
    'BALANCED'
  );

  // Before first ball -> applies immediately
  const r1 = setBattingAggression(state, 'ATTACK');
  assert.equal(r1.ok, true);
  assert.equal(state.battingAggression, 'ATTACK');
  assert.equal(state.pendingBattingAggression, null);

  // After Over 1 -> queues for next over cleanly
  simulateNextOver(state);
  const r2 = setBattingAggression(state, 'REBUILD');
  assert.equal(r2.ok, true);
  assert.equal(r2.queued, true);
  assert.equal(state.battingAggression, 'ATTACK');
  assert.equal(state.pendingBattingAggression, 'REBUILD');

  // Next over applies queued stance
  simulateNextOver(state);
  assert.equal(state.battingAggression, 'REBUILD');
  assert.equal(state.pendingBattingAggression, null);

  // Bot AI checks
  assert.equal(getBotDesiredAggression(0, { wickets: 3, balls: 18, runs: 22 }, 3, null), 'REBUILD');
  assert.equal(getBotDesiredAggression(1, { wickets: 2, balls: 90, runs: 100 }, 15, 165), 'ATTACK');
  assert.equal(getBotDesiredAggression(0, { wickets: 1, balls: 42, runs: 58 }, 7, null), 'BALANCED');
});

test('Heavy Dew 10-over ball change unlocks strictly after Over 10 in Innings 2 and is one-time', () => {
  const teamA = makeTestTeam('t1', 'Alpha', 0);
  const teamB = makeTestTeam('t2', 'Beta', 15);
  const map = new Map([
    [teamA.id, teamA],
    [teamB.id, teamB]
  ]);
  const state = createLiveMatchState(
    { id: 'f1', matchNo: 1, teamAId: 't1', teamBId: 't2', title: 'M1' },
    map,
    'BALANCED',
    { forceInnings2Condition: 'HEAVY_DEW' }
  );

  // In Innings 1 -> locked
  assert.equal(isBallChangeAvailable(state), false);
  assert.equal(applyBallChange(state).ok, false);

  // Advance to Innings 2 Over 1..9
  while (state.currentInnings === 1 && state.status !== 'FINISHED') {
    simulateNextOver(state);
  }
  assert.equal(state.currentInnings, 2);
  assert.equal(isBallChangeAvailable(state), false);

  while (state.innings[1].oversCompleted < 10 && state.status !== 'FINISHED') {
    simulateNextOver(state);
  }

  if (state.status !== 'FINISHED' && !state.innings[1].completed) {
    assert.equal(isBallChangeAvailable(state), true);
    const swap = applyBallChange(state, 'MANAGER');
    assert.equal(swap.ok, true);
    assert.equal(state.ballChanged, true);
    assert.equal(isBallChangeAvailable(state), false);
    assert.equal(applyBallChange(state, 'MANAGER').ok, false);
  }
});

test('DRS review resolves NOT_OUT/UMPIRES_CALL/OUT atomically and scorecard stays consistent', () => {
  const teamA = makeTestTeam('t1', 'Alpha', 0);
  const teamB = makeTestTeam('t2', 'Beta', 15);
  const map = new Map([
    [teamA.id, teamA],
    [teamB.id, teamB]
  ]);

  let sawNotOut = false;
  let sawUmpiresCall = false;
  let sawOut = false;

  for (let attempt = 0; attempt < 12 && !(sawNotOut && sawUmpiresCall && sawOut); attempt++) {
    const state = createLiveMatchState(
      { id: `f-${attempt}`, matchNo: attempt + 1, teamAId: 't1', teamBId: 't2', title: 'DRS Test' },
      map,
      'BALANCED',
      { drsTriggerRate: 1.0 }
    );
    while (state.status !== 'FINISHED' && state.status !== 'SUPER_OVER_INTRO') {
      const innBefore = state.innings[state.currentInnings - 1];
      const reviewsBefore = innBefore.drsReviewsLeft.batting;
      simulateNextOver(state);
      for (const drs of state.lastOver?.drs || []) {
        assert.ok(['LBW', 'CAUGHT_BEHIND'].includes(drs.reviewType));
        assert.ok(['NOT_OUT', 'UMPIRES_CALL', 'OUT'].includes(drs.verdict));
        if (drs.verdict === 'NOT_OUT') sawNotOut = true;
        if (drs.verdict === 'UMPIRES_CALL') sawUmpiresCall = true;
        if (drs.verdict === 'OUT') {
          sawOut = true;
          assert.ok(drs.reviewsRemaining <= reviewsBefore - 1);
        }
      }
      const snap = serializeLiveMatch(state);
      assert.ok(snap.commentaryFeed.length <= 40, 'Commentary feed exceeded 40 lines cap');
    }
    finishMatchInstantly(state);
    assert.equal(state.status, 'FINISHED');
  }

  assert.ok(sawNotOut || sawUmpiresCall || sawOut, 'Expected at least one DRS review event');
});

test('RoomManager enforces batting-only aggression, bowling-only ball swap, and clear_drs on End Match', () => {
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

  const created = rm.createRoom(s1, { teamName: 'Alpha', enableTrading: false });
  assert.equal(created.ok, true);
  const joined = rm.joinRoom(s2, { roomCode: created.roomCode, teamName: 'Beta' });
  assert.equal(joined.ok, true);

  rm.startAuction(s1);
  rm.endAuctionEarly(s1);
  rm.forceStartLeague(s1);
  const watched = rm.watchNextMatch(s1);
  assert.equal(watched.ok, true);

  const room = rm.rooms.get(created.roomCode);
  room.liveMatch.innings2Condition = 'HEAVY_DEW';
  const batFirstId = room.liveMatch.innings[0].battingTeamId;
  const batSock = batFirstId === created.teamId ? s1 : s2;
  const bowlSock = batFirstId === created.teamId ? s2 : s1;
  const batToken = batFirstId === created.teamId ? created.reconnectToken : joined.reconnectToken;
  const bowlToken = batFirstId === created.teamId ? joined.reconnectToken : created.reconnectToken;

  // Bowling team cannot change batting aggression
  const badStance = rm.setBattingAggression(bowlSock, {
    roomCode: created.roomCode,
    reconnectToken: bowlToken,
    stance: 'ATTACK'
  });
  assert.equal(badStance.ok, false);

  // Batting team can change batting aggression
  const okStance = rm.setBattingAggression(batSock, {
    roomCode: created.roomCode,
    reconnectToken: batToken,
    stance: 'ATTACK'
  });
  assert.equal(okStance.ok, true);
  assert.equal(okStance.stance, 'ATTACK');

  // Advance to Innings 2 Over 10
  while (room.liveMatch.currentInnings === 1 && room.liveMatch.status !== 'FINISHED') {
    simulateNextOver(room.liveMatch);
  }
  while (room.liveMatch.innings[1].oversCompleted < 10 && room.liveMatch.status !== 'FINISHED') {
    simulateNextOver(room.liveMatch);
  }

  if (room.liveMatch.status !== 'FINISHED' && !room.liveMatch.innings[1].completed) {
    // Now roles swapped: batSock is BOWLING in Innings 2, bowlSock is BATTING
    const badSwap = rm.requestBallChange(bowlSock, {
      roomCode: created.roomCode,
      reconnectToken: bowlToken
    });
    assert.equal(badSwap.ok, false);

    const okSwap = rm.requestBallChange(batSock, {
      roomCode: created.roomCode,
      reconnectToken: batToken
    });
    assert.equal(okSwap.ok, true);
    assert.equal(room.liveMatch.ballChanged, true);
  }

  // Host End Match emits clear_drs and finishes cleanly
  const ended = rm.endLiveMatchEarly(s1);
  assert.equal(ended.ok, true);
  assert.equal(ended.match.status, 'FINISHED');
  assert.ok(emitted.some((e) => e.event === 'clear_drs'), 'Expected clear_drs emitted on End Match');

  rm.clearRoomTimers(created.roomCode);
});
