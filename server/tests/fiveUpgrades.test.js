import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createLiveMatchState,
  simulateNextOver,
  applyTossDecision
} from '../engine/matchEngine.js';
import { RoomManager } from '../roomManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLAYERS = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../data/players.json'), 'utf8')
);

function createMockEnv() {
  const emitted = [];
  const io = {
    to: (room) => ({
      emit: (event, payload) => emitted.push({ room, event, payload })
    })
  };
  const makeSock = (id) => ({ id, join() {}, leave() {}, emit() {} });
  return { emitted, io, makeSock, rm: new RoomManager(io) };
}

test('Permanent per-player pass lock rejects bids from passed teams & triggers Instant Auto-Hammer', () => {
  const { rm, makeSock, emitted } = createMockEnv();
  const s1 = makeSock('sock-1');
  const s2 = makeSock('sock-2');
  const s3 = makeSock('sock-3');

  const c = rm.createRoom(s1, { teamName: 'Alpha', enableTrading: false });
  const j2 = rm.joinRoom(s2, { roomCode: c.roomCode, teamName: 'Beta' });
  const j3 = rm.joinRoom(s3, { roomCode: c.roomCode, teamName: 'Gamma' });
  rm.startAuction(s1);

  const room = rm.rooms.get(c.roomCode);
  const firstPlayerId = room.auction.currentPlayer.id;

  // Alpha places opening bid
  assert.equal(rm.placeBid(s1).ok, true);
  // Alpha cannot self-pass while holding highest bid
  assert.equal(rm.passCurrentPlayer(s1).ok, false);

  // Beta passes permanently
  const p2 = rm.passCurrentPlayer(s2);
  assert.equal(p2.ok, true);
  assert.equal(p2.autoHammered, false);

  // Gamma bids -> passedTeams MUST NOT clear for Beta!
  assert.equal(rm.placeBid(s3).ok, true);
  assert.equal(room.auction.passedTeams.has(j2.teamId), true);

  // Beta tries to bid after passing -> strictly rejected!
  const blockedBid = rm.placeBid(s2);
  assert.equal(blockedBid.ok, false);
  assert.match(blockedBid.error, /already passed/i);

  // Alpha passes -> only Gamma (highestBidder) remains -> INSTANT SOLD!
  const p1 = rm.passCurrentPlayer(s1);
  assert.equal(p1.ok, true);
  assert.equal(p1.autoHammered, true);
  assert.equal(room.auction.lastResult.status, 'SOLD');
  assert.equal(room.auction.lastResult.teamId, j3.teamId);
  assert.equal(room.auction.lastResult.player.id, firstPlayerId);

  // Verify instant UNSOLD when all teams pass with 0 bids
  rm.advanceToNextPlayer(room);
  assert.equal(room.auction.passedTeams.size, 0); // cleared on next lot!
  assert.equal(rm.passCurrentPlayer(s1).ok, true);
  assert.equal(rm.passCurrentPlayer(s2).ok, true);
  const p3 = rm.passCurrentPlayer(s3);
  assert.equal(p3.ok, true);
  assert.equal(p3.autoHammered, true);
  assert.equal(room.auction.lastResult.status, 'UNSOLD');
  assert.ok(emitted.some((e) => e.event === 'player_resolved' && e.payload.status === 'UNSOLD'));

  // Accelerated Round resets pass locks
  rm.startAcceleratedRound(room);
  assert.equal(room.auction.passedTeams.size, 0);

  rm.clearRoomTimers(c.roomCode);
});

test('4-stage pre-match state machine validates caller/winner & sets dew factor + toss order', () => {
  const { rm, makeSock } = createMockEnv();
  const s1 = makeSock('sock-1');
  const s2 = makeSock('sock-2');

  const c = rm.createRoom(s1, { teamName: 'Alpha', enableTrading: false });
  const j2 = rm.joinRoom(s2, { roomCode: c.roomCode, teamName: 'Beta' });
  rm.startAuction(s1);
  rm.endAuctionEarly(s1);
  rm.forceStartLeague(s1);
  rm.watchNextMatch(s1);

  const room = rm.rooms.get(c.roomCode);
  assert.equal(room.liveMatch.status, 'VENUE_PITCH_REPORT');
  assert.ok(['NONE', 'MODERATE', 'HEAVY'].includes(room.liveMatch.dewFactor));
  assert.ok(room.liveMatch.phaseEndsAt > Date.now());

  // Advance VENUE_PITCH_REPORT -> TOSS_CALL
  rm.enterTossCallStage(room);
  assert.equal(room.liveMatch.status, 'TOSS_CALL');
  const callerId = room.liveMatch.tossCallerId;
  const callerSock = callerId === c.teamId ? s1 : s2;
  const otherSock = callerId === c.teamId ? s2 : s1;
  const callerTok = callerId === c.teamId ? c.reconnectToken : j2.reconnectToken;
  const otherTok = callerId === c.teamId ? j2.reconnectToken : c.reconnectToken;

  // Non-caller blocked
  assert.equal(
    rm.submitTossCall(otherSock, { roomCode: c.roomCode, reconnectToken: otherTok, call: 'HEADS' }).ok,
    false
  );

  // Caller calls TAILS -> TOSS_FLIP
  const callRes = rm.submitTossCall(callerSock, {
    roomCode: c.roomCode,
    reconnectToken: callerTok,
    call: 'TAILS'
  });
  assert.equal(callRes.ok, true);
  assert.equal(room.liveMatch.status, 'TOSS_FLIP');
  assert.ok(['HEADS', 'TAILS'].includes(room.liveMatch.tossOutcome));

  // Advance TOSS_FLIP -> TOSS_DECISION
  rm.enterTossDecisionStage(room);
  assert.equal(room.liveMatch.status, 'TOSS_DECISION');
  const winnerId = room.liveMatch.toss.winnerId;
  const winSock = winnerId === c.teamId ? s1 : s2;
  const loseSock = winnerId === c.teamId ? s2 : s1;
  const winTok = winnerId === c.teamId ? c.reconnectToken : j2.reconnectToken;
  const loseTok = winnerId === c.teamId ? j2.reconnectToken : c.reconnectToken;

  // Loser blocked from deciding
  assert.equal(
    rm.submitTossDecision(loseSock, { roomCode: c.roomCode, reconnectToken: loseTok, decision: 'BAT' }).ok,
    false
  );

  // Winner chooses BOWL -> transitions to POST_TOSS_XI_LOCK (45s)
  const decRes = rm.submitTossDecision(winSock, {
    roomCode: c.roomCode,
    reconnectToken: winTok,
    decision: 'BOWL'
  });
  assert.equal(decRes.ok, true);
  assert.equal(room.liveMatch.bowlingFirstTeam.teamId, winnerId);
  assert.equal(room.liveMatch.status, 'POST_TOSS_XI_LOCK');
  assert.ok(room.liveMatch.xiLockEndsAt > Date.now());

  // Both teams lock XI -> match transitions straight to LIVE
  assert.equal(rm.lockPostTossXI(winSock, { roomCode: c.roomCode, reconnectToken: winTok }).ok, true);
  assert.equal(room.liveMatch.status, 'POST_TOSS_XI_LOCK');
  const lock2 = rm.lockPostTossXI(loseSock, { roomCode: c.roomCode, reconnectToken: loseTok });
  assert.equal(lock2.ok, true);
  assert.equal(lock2.started, true);
  assert.equal(room.liveMatch.status, 'LIVE');

  rm.clearRoomTimers(c.roomCode);
});

test('overSeqId increments monotonically and ballSnapshots contain exact atomic fields', () => {
  const t1 = { id: 't1', teamName: 'Alpha', color: '#f59e0b', logo: 'crest-1', squad: PLAYERS.slice(0, 15) };
  const t2 = { id: 't2', teamName: 'Beta', color: '#38bdf8', logo: 'crest-2', squad: PLAYERS.slice(15, 30) };
  const map = new Map([['t1', t1], ['t2', t2]]);
  const ms = createLiveMatchState(
    { id: 'f1', matchNo: 1, teamAId: 't1', teamBId: 't2', title: 'Atomic Test' },
    map,
    'BALANCED',
    { forceInnings2Condition: 'HEAVY_DEW' }
  );

  simulateNextOver(ms);
  assert.equal(ms.lastOver.overSeqId, 1);
  assert.equal(ms.lastOver.overNumber, 1);

  for (let i = 0; i < ms.lastOver.ballSnapshots.length; i++) {
    const b = ms.lastOver.ballSnapshots[i];
    assert.equal(b.ballIndex, i);
    assert.equal(b.overNumber, 1);
    assert.equal(b.ballInOver, i + 1);
    assert.equal(b.overBallLabel, `0.${i + 1}`);
    assert.equal(typeof b.runsThisBall, 'number');
    assert.equal(typeof b.isWicket, 'boolean');
    assert.equal(typeof b.isExtra, 'boolean');
    assert.equal(typeof b.scoreAfterBall, 'number');
    assert.equal(typeof b.wicketsAfterBall, 'number');
    assert.ok(b.strikerId);
    assert.ok(b.bowlerId);
    assert.equal(typeof b.strikerRuns, 'number');
    assert.equal(typeof b.strikerBalls, 'number');
    assert.equal(typeof b.bowlerRuns, 'number');
    assert.equal(typeof b.bowlerWickets, 'number');
    assert.equal(typeof b.commentary, 'string');
  }

  simulateNextOver(ms);
  assert.equal(ms.lastOver.overSeqId, 2);
  assert.equal(ms.lastOver.overNumber, 2);

  // applyTossDecision swaps correctly
  applyTossDecision(ms, 'BOWL');
  assert.equal(ms.bowlingFirstTeam.teamId, ms.toss.winnerId);
});
