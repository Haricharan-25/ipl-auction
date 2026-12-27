import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager } from '../roomManager.js';
import { computeRetentionCost, computeSeasonAwards } from '../services/seasonAwards.js';

function createMockIo() {
  const emitted = [];
  const io = {
    to(room) {
      return {
        emit(event, payload) {
          emitted.push({ room, event, payload });
        }
      };
    },
    emit(event, payload) {
      emitted.push({ room: '*', event, payload });
    }
  };
  return { io, emitted };
}

function createMockSocket(id, franchiseId = null) {
  return {
    id,
    data: franchiseId ? { franchise: { id: franchiseId } } : {},
    rooms: new Set(),
    join(r) { this.rooms.add(r); },
    leave(r) { this.rooms.delete(r); },
    emit() {},
    to() { return { emit() {} }; }
  };
}

test('computeRetentionCost and computeSeasonAwards produce valid Phase 3 awards', () => {
  assert.equal(computeRetentionCost(1200, 10000), 1200);
  assert.equal(computeRetentionCost(8000, 10000), 5000); // capped at 50% of purse

  const franchises = [
    { franchise_id: 'f1', name: 'Alpha XI', short_code: 'ALP', primary_color: '#F59E0B' },
    { franchise_id: 'f2', name: 'Beta XI', short_code: 'BET', primary_color: '#3B82F6' }
  ];
  const rosters = [
    { franchise_id: 'f1', player_id: 'p001', player_name: 'Virat Kohli', price: 1800 },
    { franchise_id: 'f2', player_id: 'p002', player_name: 'Budget Star', price: 50 }
  ];
  const trades = [
    { status: 'ACCEPTED', from_franchise_id: 'f1', to_franchise_id: 'f2' }
  ];

  const awards = computeSeasonAwards({
    franchises,
    rosters,
    acceptedTrades: trades,
    championFranchiseId: 'f1',
    runnerUpFranchiseId: 'f2'
  });

  assert.equal(awards.champion.short_code, 'ALP');
  assert.equal(awards.runnerUp.short_code, 'BET');
  assert.equal(awards.bigSpender.player_name, 'Virat Kohli');
  assert.equal(awards.bigSpender.price, 1800);
  assert.ok(awards.auctionSteal);
  assert.equal(awards.tradeShark.trades_completed, 1);
});

test('Backend-validated RTM triggers 12s prompt, blocks unauthorized team, and MATCH assigns acquiredVia RTM', () => {
  const { io, emitted } = createMockIo();
  const rm = new RoomManager(io);

  const tournament = {
    id: 't1',
    name: 'Friends Cup',
    invite_code: 'RTM123',
    settings_json: { purse: 10000, maxSquadSize: 15, maxOverseas: 8, rtmLimit: 2 }
  };
  const season = { id: 's2', season_number: 2, rtm_limit_per_team: 2 };
  const franchises = [
    { id: 'f1', owner_user_id: 'u1', name: 'Alpha', short_code: 'ALP', primary_color: '#F59E0B', preset_badge: '🦁' },
    { id: 'f2', owner_user_id: 'u2', name: 'Beta', short_code: 'BET', primary_color: '#3B82F6', preset_badge: '🐯' }
  ];

  const room = rm.createTournamentAuctionRoom({
    tournament,
    season,
    franchises,
    hostUserId: 'u1',
    rtmLimitPerTeam: 2
  });

  // Pause timers & wire mock sockets into both seats
  rm.clearRoomTimers(room.code);
  const s1 = createMockSocket('sock1', 'f1');
  const s2 = createMockSocket('sock2', 'f2');
  const seat1 = rm.getSeatForUser(room.code, 'u1', 'f1');
  const seat2 = rm.getSeatForUser(room.code, 'u2', 'f2');
  rm.rejoinRoom(s1, { roomCode: room.code, reconnectToken: seat1.reconnectToken });
  rm.rejoinRoom(s2, { roomCode: room.code, reconnectToken: seat2.reconnectToken });

  const team1 = room.teams.find((t) => t.franchiseId === 'f1');
  const team2 = room.teams.find((t) => t.franchiseId === 'f2');
  const testPlayer = room.auction.currentPlayer;

  // Mark player as formerly owned by f1 (released in Season 1)
  room.auction.rtmEligibleByPlayerId = { [String(testPlayer.id)]: 'f1' };
  room.auction.highestBidderId = team2.id;
  room.auction.currentBid = 500;

  // Trigger lot resolution -> should enter RTM_DECISION instead of SOLD
  rm.resolveCurrentPlayer(room);
  assert.ok(room.auction.rtmDecision, 'RTM decision should be active');
  assert.equal(room.auction.rtmDecision.eligibleFranchiseId, 'f1');
  assert.ok(emitted.some((e) => e.event === 'auction:rtm_prompt'));

  // Non-eligible team (f2) MUST be rejected
  const unauthorized = rm.handleRtmDecision(s2, { action: 'MATCH' });
  assert.equal(unauthorized.ok, false);

  // Reconnect hydration includes active rtmDecision
  const snap = rm.serializeRoom(room);
  assert.ok(snap.auction.rtmDecision?.rtmEndsAt);

  // Eligible team (f1) clicks MATCH
  const matched = rm.handleRtmDecision(s1, { action: 'MATCH' });
  assert.equal(matched.ok, true);
  assert.equal(matched.matched, true);
  assert.equal(team1.rtmRemaining, 1);
  assert.equal(team1.purse, 9500);
  assert.equal(team1.squad[0].id, testPlayer.id);
  assert.equal(team1.squad[0].acquiredVia, 'RTM');
  assert.equal(team2.squad.length, 0);
  assert.ok(emitted.some((e) => e.event === 'auction:rtm_resolved' && e.payload.matched === true));

  rm.clearRoomTimers(room.code);
});
