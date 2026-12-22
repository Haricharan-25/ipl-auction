import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createLiveMatchState,
  simulateNextOver,
  computeOverPacing,
  serializeLiveMatch
} from '../engine/matchEngine.js';
import { RoomManager } from '../roomManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLAYERS = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../data/players.json'), 'utf8')
);

function makeTestTeam(id, name, offset) {
  return {
    id,
    teamName: name,
    color: offset === 0 ? '#f59e0b' : '#38bdf8',
    logo: 'crest-1',
    isBot: false,
    squad: PLAYERS.slice(offset, offset + 15)
  };
}

test('computeOverPacing follows exact 1x / 2x / 4x timing table and caps dramatic bonus', () => {
  const calmOver = { balls: ['0', '1', '2', '0', '1', '4'], drs: [] };
  const crazyOver = { balls: ['W', '6', '6', 'W', '6', 'W'], drs: [{ id: 'd1' }] };

  const p1Calm = computeOverPacing({ speed: 1 }, calmOver);
  assert.equal(p1Calm.ballDelayMs, 800);
  assert.equal(p1Calm.dramaticBonusMs, 0);
  assert.equal(p1Calm.breatherMs, 2000);
  assert.equal(p1Calm.totalDelayMs, 6800);

  const p1Crazy = computeOverPacing({ speed: 1 }, crazyOver);
  assert.equal(p1Crazy.dramaticBonusMs, 2400); // capped at +2400ms
  assert.equal(p1Crazy.drsHoldMs, 3000);
  assert.equal(p1Crazy.totalDelayMs, 6800 + 2400 + 3000);

  const p2 = computeOverPacing({ speed: 2 }, crazyOver);
  assert.equal(p2.ballDelayMs, 400);
  assert.equal(p2.breatherMs, 1000);
  assert.equal(p2.drsHoldMs, 2000);
  assert.equal(p2.totalDelayMs, 3400 + 2000);

  const p4 = computeOverPacing({ speed: 4 }, crazyOver);
  assert.equal(p4.ballDelayMs, 0);
  assert.equal(p4.breatherMs, 400);
  assert.equal(p4.drsHoldMs, 1200);
  assert.equal(p4.totalDelayMs, 1200 + 1200);
});

test('ballSnapshots tick scoreboard monotonically and overSummary is separate', () => {
  const t1 = makeTestTeam('t1', 'Alpha', 0);
  const t2 = makeTestTeam('t2', 'Beta', 15);
  const map = new Map([
    [t1.id, t1],
    [t2.id, t2]
  ]);
  const state = createLiveMatchState(
    { id: 'f1', matchNo: 1, teamAId: 't1', teamBId: 't2', title: 'M1' },
    map,
    'BALANCED'
  );

  simulateNextOver(state);
  const ov = state.lastOver;
  assert.ok(Array.isArray(ov.ballSnapshots));
  assert.equal(ov.ballSnapshots.length, ov.balls.length);
  assert.ok(ov.overSummary);
  assert.equal(ov.overSummary.overNo, 1);

  let prevRuns = 0;
  let prevWkts = 0;
  for (let i = 0; i < ov.ballSnapshots.length; i++) {
    const s = ov.ballSnapshots[i];
    assert.equal(s.ballLabel, `0.${i + 1}`);
    assert.equal(s.oversDisplay, i === 5 ? '1.0' : `0.${i + 1}`);
    assert.ok(s.teamRuns >= prevRuns);
    assert.ok(s.teamWickets >= prevWkts);
    assert.ok(s.strikerStats);
    assert.ok(s.bowlerStats);
    assert.ok(s.commentaryItem);
    prevRuns = s.teamRuns;
    prevWkts = s.teamWickets;
  }
  assert.equal(prevRuns, state.innings[0].runs);
  assert.equal(prevWkts, state.innings[0].wickets);
});

test('Last-2-Overs thriller auto-slowdown triggers once from 4x to 1x', () => {
  const t1 = makeTestTeam('t1', 'Alpha', 0);
  const t2 = makeTestTeam('t2', 'Beta', 15);
  const map = new Map([
    [t1.id, t1],
    [t2.id, t2]
  ]);
  const state = createLiveMatchState(
    { id: 'f2', matchNo: 2, teamAId: 't1', teamBId: 't2', title: 'M2' },
    map,
    'BALANCED'
  );

  state.speed = 4;
  state.currentInnings = 2;
  state.status = 'LIVE';
  state.innings[0].completed = true;
  state.innings[0].runs = 180;
  state.innings[1].oversCompleted = 18; // entering Over 19
  state.innings[1].balls = 108;
  state.innings[1].runs = 158; // needs 23 off 12 balls (<= 30)
  state.innings[1].wickets = 4;

  simulateNextOver(state);
  assert.equal(state.nailBiterTriggered, true);
  assert.equal(state.speed, 1);
  assert.ok(state.lastOver.nailBiterAlert);

  // If Host manually bumps speed back up later, server must NOT fight them on Over 20
  state.speed = 4;
  if (state.status !== 'FINISHED' && !state.innings[1].completed) {
    simulateNextOver(state);
    assert.equal(state.speed, 4);
    assert.equal(state.lastOver.nailBiterAlert, null);
  }
});

test('RoomManager toggleMatchPause validates Host, broadcasts match_pause_state, and syncs in requestSync', () => {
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
  const joined = rm.joinRoom(s2, { roomCode: created.roomCode, teamName: 'Beta' });
  rm.startAuction(s1);
  rm.endAuctionEarly(s1);
  rm.forceStartLeague(s1);
  rm.watchNextMatch(s1);

  // Non-host blocked
  const denied = rm.toggleMatchPause(s2, {
    roomCode: created.roomCode,
    reconnectToken: joined.reconnectToken
  });
  assert.equal(denied.ok, false);

  // Host pauses
  const paused = rm.toggleMatchPause(s1, {
    roomCode: created.roomCode,
    reconnectToken: created.reconnectToken
  });
  assert.equal(paused.ok, true);
  assert.equal(paused.isMatchPaused, true);
  assert.ok(emitted.some((e) => e.event === 'match_pause_state' && e.payload.isMatchPaused === true));

  // requestSync reflects isMatchPaused + matchSpeed
  const synced = rm.requestSync(s2, {
    roomCode: created.roomCode,
    reconnectToken: joined.reconnectToken
  });
  assert.equal(synced.ok, true);
  assert.equal(synced.state.tournament.liveMatch.isMatchPaused, true);
  assert.equal(synced.state.tournament.liveMatch.matchSpeed, '1x');

  // Host resumes
  const resumed = rm.toggleMatchPause(s1, {
    roomCode: created.roomCode,
    reconnectToken: created.reconnectToken
  });
  assert.equal(resumed.ok, true);
  assert.equal(resumed.isMatchPaused, false);
  assert.ok(emitted.some((e) => e.event === 'match_pause_state' && e.payload.isMatchPaused === false));

  const liveSnap = serializeLiveMatch(rm.rooms.get(created.roomCode).liveMatch);
  assert.equal(liveSnap.isMatchPaused, false);

  rm.clearRoomTimers(created.roomCode);
});
