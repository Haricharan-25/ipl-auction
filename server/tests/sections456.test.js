import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeWagonShot,
  buildUltraEdgeWaveform,
  buildInteractiveDrsTruth,
  resolvePendingDrs,
  createLiveMatchState,
  simulateNextOver,
  finishMatchInstantly,
  buildFinalMatchResult
} from '../engine/matchEngine.js';
import { RoomManager } from '../roomManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLAYERS = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../data/players.json'), 'utf8')
);

test('Wagon Wheel generates deterministic shotAngle, shotZone, and shotDistance mirroring LHB/RHB', () => {
  const s4 = computeWagonShot('RHB', '4', 101);
  assert.ok(s4.shotAngle >= 0 && s4.shotAngle < 360);
  assert.equal(s4.shotDistance, 0.94);
  assert.ok(typeof s4.shotZone === 'string' && s4.shotZone.length > 0);

  const s6 = computeWagonShot('LHB', '6', 101);
  assert.equal(s6.shotDistance, 1.0);
  assert.equal(computeWagonShot('RHB', '0', 101), null);

  const waveFlat = buildUltraEdgeWaveform(false);
  const waveSpike = buildUltraEdgeWaveform(true);
  assert.equal(waveFlat.length, 32);
  assert.equal(waveSpike.length, 32);
  assert.ok(Math.max(...waveSpike) >= 40);
  assert.ok(Math.max(...waveFlat) <= 5);
});

test('Interactive DRS truth & review retention enforce OVERTURNED/UMPIRES_CALL/UPHELD and resume chunk', () => {
  const t1 = { id: 't1', teamName: 'Alpha', color: '#f59e0b', logo: 'crest-1', squad: PLAYERS.slice(0, 15) };
  const t2 = { id: 't2', teamName: 'Beta', color: '#38bdf8', logo: 'crest-2', squad: PLAYERS.slice(15, 30) };
  const map = new Map([['t1', t1], ['t2', t2]]);
  const ms = createLiveMatchState(
    { id: 'drs-chunk', matchNo: 1, teamAId: 't1', teamBId: 't2', title: 'DRS Chunk Test' },
    map,
    'WANKHEDE'
  );

  // Trigger chunked interactive DRS (run up to 20 overs until a prompt fires)
  let sawPrompt = false;
  for (let i = 0; i < 20; i++) {
    simulateNextOver(ms, { interactiveDrs: true });
    if (ms.status === 'DRS_PROMPT') {
      sawPrompt = true;
      break;
    }
  }
  assert.equal(sawPrompt, true, 'Expected at least one interactive DRS_PROMPT across 20 overs');
  assert.ok(ms.pendingDrs?.truth);
  assert.ok(ms.lastOver?.awaitingDrs);
  assert.ok(ms.activeChunk);

  const truth = ms.pendingDrs.truth;
  const side = truth.affectedSide;
  const beforeLeft = ms.innings[0].drsReviewsLeft[side];
  const res = resolvePendingDrs(ms, true);
  assert.equal(res.ok, true);
  assert.equal(res.revealDurationMs, 5000);
  // Exact TV-broadcast DRS_REVEAL payload contract
  assert.equal(res.drs.drsActive, true);
  assert.ok(typeof res.drs.reviewingTeamName === 'string');
  assert.ok(typeof res.drs.reviewingTeamColor === 'string');
  assert.equal(typeof res.drs.reviewsRemainingAfter, 'number');
  assert.equal(typeof res.drs.reviewRetained, 'boolean');
  assert.equal(typeof res.drs.speedKmh, 'number');
  assert.equal(typeof res.drs.seamDeg, 'number');
  assert.ok(res.drs.lbw?.pitching && res.drs.lbw?.impact && res.drs.lbw?.wickets);
  assert.ok(res.drs.ultraEdge && Array.isArray(res.drs.ultraEdge.waveform) && res.drs.ultraEdge.waveform.length === 32);
  if (truth.reviewOutcome === 'UPHELD') {
    assert.equal(ms.innings[0].drsReviewsLeft[side], beforeLeft - 1);
  } else {
    assert.equal(ms.innings[0].drsReviewsLeft[side], beforeLeft);
  }

  // Resume chunk cleanly completes the over
  simulateNextOver(ms, { interactiveDrs: false, resumeChunk: true });
  assert.equal(ms.activeChunk, null);
  assert.ok(ms.innings[0].oversCompleted >= 1);

  finishMatchInstantly(ms);
  const finalRes = buildFinalMatchResult(ms);
  assert.ok(Array.isArray(finalRes.turningPoints));
  assert.ok(finalRes.turningPoints.length <= 4);

  // Verify LBW & Caught Behind truth structure
  const lbw = buildInteractiveDrsTruth({
    reviewType: 'LBW',
    onFieldDecision: 'OUT',
    batter: t1.squad[0],
    bowler: t2.squad[0],
    overBall: '2.3',
    inningsNo: 1,
    battingTeamId: 't1',
    battingTeamName: 'Alpha',
    bowlingTeamId: 't2',
    bowlingTeamName: 'Beta'
  });
  assert.ok(lbw.trajectory && typeof lbw.trajectory.endX === 'number');
  assert.ok(['IN_LINE', 'OUTSIDE_OFF', 'OUTSIDE_LEG'].includes(lbw.pitching));
});

test('Rematch with venue and Export/Import snapshot restore exact squads cleanly', () => {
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

  const c = rm.createRoom(s1, { teamName: 'Alpha', enableTrading: false, pitchType: 'WANKHEDE' });
  rm.joinRoom(s2, { roomCode: c.roomCode, teamName: 'Beta' });
  rm.startAuction(s1);
  rm.endAuctionEarly(s1);
  rm.forceStartLeague(s1);

  // Export snapshot
  const exp = rm.exportSnapshot(s1);
  assert.equal(exp.ok, true);
  assert.equal(exp.snapshot.teams.length, 2);

  // Rematch with new venue
  const rem = rm.rematchWithVenue(s1, { venueId: 'CHINNASWAMY' });
  assert.equal(rem.ok, true);
  assert.equal(rem.match.venueId, 'CHINNASWAMY');
  assert.equal(rem.match.status, 'VENUE_PITCH_REPORT');

  // Import snapshot into brand-new room
  const s3 = makeSock('sock-3');
  const imp = rm.createRoomFromSnapshot(s3, { snapshot: exp.snapshot });
  assert.equal(imp.ok, true);
  assert.notEqual(imp.roomCode, c.roomCode);
  assert.equal(imp.state.teams.length, 2);
  assert.equal(imp.state.phase, 'SIMULATION');

  rm.clearRoomTimers(c.roomCode);
  rm.clearRoomTimers(imp.roomCode);
});
