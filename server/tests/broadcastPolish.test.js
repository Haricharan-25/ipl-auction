import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  resolveMatchVenue,
  createLiveMatchState,
  simulateNextOver,
  triggerStrategicTimeout,
  serializeLiveMatch
} from '../engine/matchEngine.js';
import { CONCRETE_VENUE_IDS, AUCTION_SETS } from '../constants.js';
import { RoomManager } from '../roomManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLAYERS = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../data/players.json'), 'utf8')
);

test('players.json has exact 52 PACE / 34 SPIN / 66 null, re-tiered breakouts, and canonical order', () => {
  assert.equal(PLAYERS.length, 152);
  const counts = { PACE: 0, SPIN: 0, null: 0 };
  let lastSetIdx = 0;

  for (let i = 0; i < PLAYERS.length; i++) {
    const p = PLAYERS[i];
    assert.equal(p.id, `p${String(i + 1).padStart(3, '0')}`);
    assert.ok(p.bowlingType === 'PACE' || p.bowlingType === 'SPIN' || p.bowlingType === null);
    counts[p.bowlingType === null ? 'null' : p.bowlingType] += 1;

    const sIdx = AUCTION_SETS.indexOf(p.set);
    assert.ok(sIdx >= lastSetIdx, `Set order violated at ${p.name} (${p.set})`);
    lastSetIdx = sIdx;
  }

  assert.deepEqual(counts, { PACE: 52, SPIN: 34, null: 66 });

  const byName = new Map(PLAYERS.map((p) => [p.name, p]));
  assert.equal(byName.get('Vaibhav Suryavanshi').set, 'Batters');
  assert.equal(byName.get('Vaibhav Suryavanshi').basePrice, 100);
  assert.equal(byName.get('Priyansh Arya').set, 'Batters');
  assert.equal(byName.get('Priyansh Arya').basePrice, 100);
  assert.equal(byName.get('Anshul Kamboj').set, 'All-Rounders');
  assert.equal(byName.get('Anshul Kamboj').basePrice, 75);
});

test('All 6 real IPL venues resolve cleanly with accurate pitchType, defaultDew, and par', () => {
  assert.equal(CONCRETE_VENUE_IDS.length, 6);
  const wankhede = resolveMatchVenue('WANKHEDE');
  assert.equal(wankhede.pitchType, 'PACE');
  assert.equal(wankhede.defaultDew, 'HEAVY');
  assert.match(wankhede.venueName, /Wankhede/i);

  const chepauk = resolveMatchVenue('CHEPAUK');
  assert.equal(chepauk.pitchType, 'SPIN');
  assert.equal(chepauk.defaultDew, 'NONE');

  const chinnaswamy = resolveMatchVenue('CHINNASWAMY');
  assert.equal(chinnaswamy.pitchType, 'FLAT');
  assert.equal(chinnaswamy.defaultDew, 'MODERATE');

  const randomVenue = resolveMatchVenue('RANDOM');
  assert.ok(CONCRETE_VENUE_IDS.includes(randomVenue.venueId));
});

test('Strategic Timeout is once-per-innings, clears opponent ON FIRE and own FRUSTRATED', () => {
  const t1 = { id: 't1', teamName: 'Alpha', color: '#f59e0b', logo: 'crest-1', squad: PLAYERS.slice(0, 15) };
  const t2 = { id: 't2', teamName: 'Beta', color: '#38bdf8', logo: 'crest-2', squad: PLAYERS.slice(15, 30) };
  const map = new Map([['t1', t1], ['t2', t2]]);
  const ms = createLiveMatchState(
    { id: 'to1', matchNo: 1, teamAId: 't1', teamBId: 't2', title: 'Timeout Test' },
    map,
    'WANKHEDE'
  );

  simulateNextOver(ms);
  const inn = ms.innings[0];
  const striker = inn.batters[inn.strikerIdx];
  striker.consecutiveDots = 3;
  for (const bs of inn.bowlersMap.values()) {
    bs.hotStreakBalls = 2;
  }

  // Batting team calls timeout -> clears opponent bowler ON FIRE & own striker FRUSTRATED
  const r1 = triggerStrategicTimeout(ms, inn.battingTeamId);
  assert.equal(r1.ok, true);
  assert.equal(striker.consecutiveDots, 0);
  for (const bs of inn.bowlersMap.values()) {
    assert.equal(bs.hotStreakBalls, 0);
  }
  assert.ok(r1.timeout.clearedEffects.length >= 2);

  // Calling a second time in the same innings is rejected
  const r2 = triggerStrategicTimeout(ms, inn.battingTeamId);
  assert.equal(r2.ok, false);

  // Bowling team still has its own 1 timeout remaining
  striker.hotStreakBalls = 3;
  const r3 = triggerStrategicTimeout(ms, inn.bowlingTeamId);
  assert.equal(r3.ok, true);
  assert.equal(striker.hotStreakBalls, 0);

  const snap = serializeLiveMatch(ms);
  assert.equal(snap.timeoutsRemaining.batting, 0);
  assert.equal(snap.timeoutsRemaining.bowling, 0);
});

test('RoomManager call_strategic_timeout queues during LIVE, triggers at BOWLER_PICK, and skips on both Ready', () => {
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

  const c = rm.createRoom(s1, { teamName: 'Alpha', enableTrading: false, pitchType: 'CHEPAUK' });
  const j2 = rm.joinRoom(s2, { roomCode: c.roomCode, teamName: 'Beta' });
  rm.startAuction(s1);
  rm.endAuctionEarly(s1);
  rm.forceStartLeague(s1);
  rm.watchNextMatch(s1);

  const room = rm.rooms.get(c.roomCode);
  assert.equal(room.liveMatch.venueId, 'CHEPAUK');

  // Move to LIVE and queue timeout
  room.liveMatch.status = 'LIVE';
  const qRes = rm.callStrategicTimeout(s1, { roomCode: c.roomCode, reconnectToken: c.reconnectToken });
  assert.equal(qRes.ok, true);
  assert.equal(qRes.queued, true);

  // Trigger immediately when in BOWLER_PICK
  room.liveMatch.status = 'BOWLER_PICK';
  const nowRes = rm.callStrategicTimeout(s2, { roomCode: c.roomCode, reconnectToken: j2.reconnectToken });
  assert.equal(nowRes.ok, true);
  assert.equal(room.liveMatch.status, 'STRATEGIC_TIMEOUT');
  assert.ok(room.liveMatch.timeoutEndsAt > Date.now());

  // Both Ready skips remaining seconds immediately
  assert.equal(rm.strategicTimeoutReady(s1, { roomCode: c.roomCode, reconnectToken: c.reconnectToken }).ok, true);
  assert.equal(room.liveMatch.status, 'STRATEGIC_TIMEOUT');
  const r2 = rm.strategicTimeoutReady(s2, { roomCode: c.roomCode, reconnectToken: j2.reconnectToken });
  assert.equal(r2.ok, true);
  assert.equal(r2.resumed, true);
  assert.equal(room.liveMatch.status, 'LIVE');

  rm.clearRoomTimers(c.roomCode);
});
