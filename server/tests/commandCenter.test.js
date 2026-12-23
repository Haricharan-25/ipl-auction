import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rankNextBowlers } from '../utils/matchupRanker.js';
import {
  createLiveMatchState,
  simulateNextOver,
  queueNextBowler,
  queueNextBatter,
  triggerLiveImpactSub,
  serializeLiveMatch
} from '../engine/matchEngine.js';
import { RoomManager } from '../roomManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLAYERS = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../data/players.json'), 'utf8')
);

test('rankNextBowlers partitions eligible/unavailable and boosts counter + phase + venue fit', () => {
  const bowlers = [
    { id: 'b1', name: 'Pacer Just Bowled', bowlingRating: 92, bowlingPhase: 'DEATH', bowlingType: 'PACE', personality: 'COOL', oversBowled: 2 },
    { id: 'b2', name: 'Done Spinner', bowlingRating: 95, bowlingPhase: 'MIDDLE', bowlingType: 'SPIN', personality: 'COOL', oversBowled: 4 },
    { id: 'b3', name: 'Cool Death', bowlingRating: 88, bowlingPhase: 'DEATH', bowlingType: 'PACE', personality: 'COOL', oversBowled: 1 },
    { id: 'b4', name: 'Agg Middle', bowlingRating: 88, bowlingPhase: 'MIDDLE', bowlingType: 'SPIN', personality: 'AGGRESSIVE', oversBowled: 1 }
  ];

  const ranked = rankNextBowlers({
    bowlers,
    currentBowlerId: 'b1',
    striker: { personality: 'AGGRESSIVE' }, // COOL counters AGGRESSIVE
    nextOverNumber: 18,
    venue: { venueId: 'WANKHEDE', pitchType: 'PACE' },
    inningsNumber: 1,
    captainPersonality: 'CALCULATED'
  });

  assert.equal(ranked.nextOverPhase, 'DEATH');
  assert.equal(ranked.eligible[0].id, 'b3');
  assert.equal(ranked.eligible[0].countersStriker, true);
  assert.equal(ranked.unavailable.find((u) => u.id === 'b1').unavailableReason, 'JUST BOWLED');
  assert.equal(ranked.unavailable.find((u) => u.id === 'b2').unavailableReason, '4/4 DONE');
});

test('queueNextBowler & queueNextBatter enforce privacy, roles, dugout & no-consecutive rules', () => {
  const t1 = { id: 't1', teamName: 'Alpha', color: '#f59e0b', logo: 'crest-1', squad: PLAYERS.slice(0, 15) };
  const t2 = { id: 't2', teamName: 'Beta', color: '#38bdf8', logo: 'crest-2', squad: PLAYERS.slice(15, 30) };
  const map = new Map([['t1', t1], ['t2', t2]]);
  const ms = createLiveMatchState(
    { id: 'cc1', matchNo: 1, teamAId: 't1', teamBId: 't2', title: 'CC Test' },
    map,
    'CHEPAUK'
  );

  simulateNextOver(ms);
  const inn = ms.innings[0];
  const prevBowlerId = inn.overHistory[0].bowlerId;

  // Batting captain cannot queue bowler
  assert.equal(queueNextBowler(ms, inn.battingTeamId, prevBowlerId).ok, false);
  // Consecutive over blocked
  assert.equal(queueNextBowler(ms, inn.bowlingTeamId, prevBowlerId).ok, false);

  const bowlTeam = ms.bowlingFirstTeam.teamId === inn.bowlingTeamId ? ms.bowlingFirstTeam : ms.battingFirstTeam;
  const validBowler = bowlTeam.xi.find((p) => p.id !== prevBowlerId);
  const qb = queueNextBowler(ms, inn.bowlingTeamId, validBowler.id);
  assert.equal(qb.ok, true);
  assert.equal(ms.queuedNextBowlerId, validBowler.id);

  // Dugout batter pre-queue
  const dugout = inn.batters.find((b, idx) => !b.isOut && idx !== inn.strikerIdx && idx !== inn.nonStrikerIdx);
  assert.ok(dugout);
  assert.equal(queueNextBatter(ms, inn.bowlingTeamId, dugout.id).ok, false);
  const qbat = queueNextBatter(ms, inn.battingTeamId, dugout.id);
  assert.equal(qbat.ok, true);
  assert.equal(ms.queuedNextBatterId, dugout.id);

  // Serialized public state omits private queues AND omits full commentaryFeed!
  const snap = serializeLiveMatch(ms);
  assert.equal(snap.commentaryFeed, undefined);
  assert.equal(snap.queuedNextBowlerId, undefined);
  assert.equal(snap.queuedNextBatterId, undefined);
  assert.ok(Array.isArray(snap.bowlingAttackSummary) && snap.bowlingAttackSummary.length >= 11);
  assert.ok(Array.isArray(snap.dugoutBatters));
});

test('RoomManager emits private my_queue_state only to owning socket and activates live Impact Sub', () => {
  const roomEmits = [];
  const sock1Emits = [];
  const sock2Emits = [];
  const io = {
    to: (room) => ({
      emit: (event, payload) => roomEmits.push({ room, event, payload })
    })
  };
  const makeSock = (id, bag) => ({
    id,
    join() {},
    leave() {},
    emit: (event, payload) => bag.push({ event, payload })
  });
  const rm = new RoomManager(io);
  const s1 = makeSock('sock-1', sock1Emits);
  const s2 = makeSock('sock-2', sock2Emits);

  const c = rm.createRoom(s1, { teamName: 'Alpha', enableTrading: false, pitchType: 'CHEPAUK' });
  const j2 = rm.joinRoom(s2, { roomCode: c.roomCode, teamName: 'Beta' });
  rm.startAuction(s1);
  rm.endAuctionEarly(s1);
  rm.forceStartLeague(s1);
  rm.watchNextMatch(s1);

  const room = rm.rooms.get(c.roomCode);
  simulateNextOver(room.liveMatch);
  const inn = room.liveMatch.innings[0];
  const bowlId = inn.bowlingTeamId;
  const bowlSock = bowlId === c.teamId ? s1 : s2;
  const bowlBag = bowlId === c.teamId ? sock1Emits : sock2Emits;
  const batBag = bowlId === c.teamId ? sock2Emits : sock1Emits;
  const bowlTok = bowlId === c.teamId ? c.reconnectToken : j2.reconnectToken;

  const bowlTeam =
    room.liveMatch.bowlingFirstTeam.teamId === bowlId
      ? room.liveMatch.bowlingFirstTeam
      : room.liveMatch.battingFirstTeam;
  const prevBowler = inn.overHistory[0].bowlerId;
  const pick = bowlTeam.xi.find((p) => p.id !== prevBowler);

  const res = rm.queueNextBowler(bowlSock, { roomCode: c.roomCode, reconnectToken: bowlTok, bowlerId: pick.id });
  assert.equal(res.ok, true);
  // Private confirmation sent ONLY to bowling socket, NEVER broadcast to room or batting socket!
  assert.ok(bowlBag.some((e) => e.event === 'my_queue_state' && e.payload.queuedNextBowlerId === pick.id));
  assert.equal(batBag.some((e) => e.event === 'my_queue_state'), false);
  assert.equal(roomEmits.some((e) => e.event === 'my_queue_state'), false);

  // Trigger Live Impact Sub if available
  if (bowlTeam.impactPlayer) {
    const subRes = rm.triggerLiveImpactSub(bowlSock, {
      roomCode: c.roomCode,
      reconnectToken: bowlTok,
      subInPlayerId: bowlTeam.impactPlayer.id
    });
    assert.equal(subRes.ok, true);
    assert.ok(roomEmits.some((e) => e.event === 'IMPACT_SUB_ACTIVATED'));
  }

  rm.clearRoomTimers(c.roomCode);
});
