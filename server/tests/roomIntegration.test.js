import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { Server } from 'socket.io';
import { RoomManager } from '../roomManager.js';

test('RoomManager full lifecycle: create, join, rejoin, bid, skip, end early -> Playing XI -> League', async () => {
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server);
  const manager = new RoomManager(io);

  // Minimal mock sockets compatible with RoomManager
  const makeMockSocket = (id) => {
    const rooms = new Set();
    const emitted = [];
    return {
      id,
      rooms,
      emitted,
      join(roomCode) {
        rooms.add(roomCode);
      },
      leave(roomCode) {
        rooms.delete(roomCode);
      },
      emit(event, payload) {
        emitted.push({ event, payload });
      }
    };
  };

  const hostSock = makeMockSocket('sock_host');
  const p2Sock = makeMockSocket('sock_p2');

  const created = manager.createRoom(hostSock, {
    teamName: 'Host Titans',
    purseLimit: 10000,
    squadMode: 'quick'
  });
  assert.equal(created.ok, true);
  assert.equal(created.roomCode.length, 4);
  assert.ok(created.reconnectToken);

  const joined = manager.joinRoom(p2Sock, {
    roomCode: created.roomCode,
    teamName: 'Challenger XI'
  });
  assert.equal(joined.ok, true);
  assert.equal(joined.state.teams.length, 2);

  // Simulate disconnect & reconnect with reconnectToken for P2 and Host
  manager.handleDisconnect(p2Sock);
  const roomObj = manager.rooms.get(created.roomCode);
  assert.equal(roomObj.teams[1].connected, false);
  assert.equal(roomObj.allHumansDisconnectedAt, null); // Host still online

  // Disconnect Host too -> allHumansDisconnectedAt set, room preserved
  manager.handleDisconnect(hostSock);
  assert.ok(roomObj.allHumansDisconnectedAt);

  const hostReSock = makeMockSocket('sock_host_reconnected');
  const hostRejoined = manager.rejoinRoom(hostReSock, {
    roomCode: created.roomCode,
    reconnectToken: created.reconnectToken
  });
  assert.equal(hostRejoined.ok, true);
  assert.equal(roomObj.hostSocketId, 'sock_host_reconnected');
  assert.equal(roomObj.allHumansDisconnectedAt, null);

  // Missing room emits rejoin_failed
  const badSock = makeMockSocket('sock_bad');
  const badRejoin = manager.rejoinRoom(badSock, { roomCode: 'ZZZZ', reconnectToken: 'none' });
  assert.equal(badRejoin.ok, false);
  assert.ok(badSock.emitted.some((e) => e.event === 'rejoin_failed'));

  const p2NewSock = makeMockSocket('sock_p2_reconnected');
  const rejoined = manager.rejoinRoom(p2NewSock, {
    roomCode: created.roomCode,
    reconnectToken: joined.reconnectToken
  });
  assert.equal(rejoined.ok, true);
  assert.equal(rejoined.teamId, joined.teamId);
  assert.equal(roomObj.teams[1].connected, true);

  // Start auction (Host still works via hostReSock)
  const started = manager.startAuction(hostReSock);
  assert.equal(started.ok, true);
  assert.equal(roomObj.phase, 'AUCTION');
  assert.ok(roomObj.auction.currentPlayer);

  // Host places opening bid, P2 outbids, Host cannot self-outbid
  const bid1 = manager.placeBid(hostReSock);
  assert.equal(bid1.ok, true);
  assert.equal(roomObj.auction.highestBidderId, created.teamId);
  assert.equal(roomObj.auction.timer, 8); // anti-snipe reset

  const selfOutbid = manager.placeBid(hostReSock);
  assert.equal(selfOutbid.ok, false);

  const bid2 = manager.placeBid(p2NewSock);
  assert.equal(bid2.ok, true);
  assert.equal(roomObj.auction.highestBidderId, joined.teamId);

  // Host passes -> permanent lock + only P2 remains -> Instant Auto-Hammer (SOLD to P2)
  const passed = manager.passCurrentPlayer(hostReSock);
  assert.equal(passed.ok, true);
  assert.equal(passed.autoHammered, true);
  assert.equal(roomObj.auction.lastResult.status, 'SOLD');
  assert.equal(roomObj.auction.lastResult.teamId, joined.teamId);

  // Move to next lot and verify pass lock resets + fastForwardCurrentPlayer cycles 1 -> 2 -> 3
  manager.advanceToNextPlayer(roomObj);
  assert.equal(roomObj.auction.passedTeams.size, 0);
  const bid3 = manager.placeBid(hostReSock);
  assert.equal(bid3.ok, true);
  assert.equal(roomObj.auction.timer, 8);

  // Host fast-forward cycles timerSpeed 1 -> 2 -> 3 without changing timer or bids
  const ff2 = manager.fastForwardCurrentPlayer(hostReSock);
  assert.equal(ff2.ok, true);
  assert.equal(ff2.timerSpeed, 2);
  assert.equal(roomObj.auction.timerSpeed, 2);
  assert.equal(roomObj.auction.timer, 8);
  assert.equal(roomObj.auction.highestBidderId, created.teamId);

  const ff3 = manager.fastForwardCurrentPlayer(hostReSock);
  assert.equal(ff3.timerSpeed, 3);

  // Placing a valid bid during 3x speed keeps timerSpeed at 3x and resets timer to 8s
  const bid4 = manager.placeBid(p2NewSock);
  assert.equal(bid4.ok, true);
  assert.equal(roomObj.auction.timerSpeed, 3);
  assert.equal(roomObj.auction.timer, 8);

  // Pause & resume
  const paused = manager.togglePause(hostReSock);
  assert.equal(paused.paused, true);
  const bidWhilePaused = manager.placeBid(hostReSock);
  assert.equal(bidWhilePaused.ok, false);
  manager.togglePause(hostReSock);

  // Resolve current player naturally -> sells to P2 (teams[1], who already won lot 1 via Auto-Hammer)
  manager.resolveCurrentPlayer(roomObj);
  assert.equal(roomObj.teams[1].squad.length, 2);

  // Advance to next player -> auto-resets timerSpeed back to 1x
  manager.advanceToNextPlayer(roomObj);
  assert.equal(roomObj.auction.timerSpeed, 1);
  const skipped = manager.skipCurrentPlayer(hostReSock);
  assert.equal(skipped.ok, true);
  assert.equal(roomObj.auction.unsoldPool.length, 1);
  assert.equal(roomObj.auction.lastResult.status, 'UNSOLD');

  // Banter & Reaction tests (1s banter cooldown, 500ms reaction throttle, emoji allowlist)
  const bMsg = manager.sendBanter(hostReSock, { roomCode: created.roomCode, text: '  🔥 Bidding War!  ', isTaunt: true });
  assert.equal(bMsg.ok, true);
  assert.equal(bMsg.message.text, '🔥 Bidding War!');
  assert.equal(roomObj.banterFeed.length, 1);

  const bSpam = manager.sendBanter(hostReSock, { roomCode: created.roomCode, text: 'spam' });
  assert.equal(bSpam.ok, false);

  const rBad = manager.sendReaction(hostReSock, { roomCode: created.roomCode, emoji: '🚀' });
  assert.equal(rBad.ok, false);
  const rOk = manager.sendReaction(hostReSock, { roomCode: created.roomCode, emoji: '🔥' });
  assert.equal(rOk.ok, true);
  const rSpam = manager.sendReaction(hostReSock, { roomCode: created.roomCode, emoji: '💸' });
  assert.equal(rSpam.ok, false);
  assert.equal(manager.serializeRoom(roomObj).banterFeed.length, 1);

  // Trigger Accelerated Round using unsoldPool
  const accel = manager.triggerAcceleratedRound(hostReSock);
  assert.equal(accel.ok, true);
  assert.equal(roomObj.phase, 'ACCELERATED');
  assert.equal(roomObj.auction.timer, 10);

  // Toggle bot takeover on P2
  const botOn = manager.replaceWithBot(hostReSock, joined.teamId);
  assert.equal(botOn.ok, true);
  assert.equal(botOn.isBot, true);

  // Finish auction early -> auto-fills remaining minSquad (11) and enters TRADE_WINDOW (3-minute / 180s timer)
  const ended = manager.endAuctionEarly(hostReSock);
  assert.equal(ended.ok, true);
  assert.equal(roomObj.phase, 'TRADE_WINDOW');
  assert.equal(roomObj.tradeTimer, 180);
  assert.equal(roomObj.teams[0].squad.length, 11);
  assert.equal(roomObj.teams[1].squad.length, 11);

  // Host ends trading early -> enters untimed TACTICS (playingXiTimer === null)
  const endTrade = manager.endTradingEarly(hostReSock);
  assert.equal(endTrade.ok, true);
  assert.equal(roomObj.phase, 'TACTICS');
  assert.equal(roomObj.playingXiTimer, null);

  // Bot team auto-locked XI + 20-over bowlingPlan; submitting Host battingOrder + bowlingPlan triggers SIMULATION automatically
  assert.equal(roomObj.teams[1].xiLocked, true);
  const xi1 = manager.submitPlayingXI(hostReSock, {
    battingOrder: roomObj.teams[0].battingOrder,
    bowlingPlan: roomObj.teams[0].bowlingPlan
  });
  assert.equal(xi1.ok, true);
  assert.equal(roomObj.phase, 'SIMULATION');
  assert.ok(roomObj.leagueResult.champion);
  assert.ok(roomObj.leagueResult.awards);
  assert.equal(roomObj.leagueResult.standings.length, 2);

  // Play Again resets back to LOBBY preserving teams
  const reset = manager.playAgain(hostReSock);
  assert.equal(reset.ok, true);
  assert.equal(roomObj.phase, 'LOBBY');
  assert.equal(roomObj.teams[0].squad.length, 0);
  assert.equal(roomObj.teams[0].purse, 10000);

  manager.clearRoomTimers(created.roomCode);
  io.close();
  server.close();
});

test('RoomManager Update 1: 2-for-1 trade, conflict cancel, 2-trade cap & enableTrading=false 5m timer', () => {
  const createMockSocket = (id) => ({ id, join() {}, leave() {}, emit() {} });
  const server = http.createServer();
  const io = new Server(server);
  const manager = new RoomManager(io);

  const s1 = createMockSocket('h-trade');
  const s2 = createMockSocket('g-trade');
  const created = manager.createRoom(s1, {
    teamName: 'Traders A',
    enableTrading: true
  });
  assert.equal(created.ok, true);
  const joined = manager.joinRoom(s2, {
    roomCode: created.roomCode,
    teamName: 'Traders B'
  });
  assert.equal(joined.ok, true);

  manager.startAuction(s1);
  manager.endAuctionEarly(s1);
  const roomObj = manager.rooms.get(created.roomCode);
  assert.equal(roomObj.phase, 'TRADE_WINDOW');

  const t1 = roomObj.teams[0];
  const t2 = roomObj.teams[1];

  // Give both teams an extra domestic player (12 total) so 2-for-1 keeps both >= 11
  const dom = (idSuffix, extra = {}) => ({
    id: idSuffix,
    name: `Player ${idSuffix}`,
    country: 'India',
    isOverseas: false,
    role: 'BAT',
    set: 'Batters',
    basePrice: 20,
    soldPrice: 20,
    ratings: { batting: 75, bowling: 30, overall: 74 },
    preferredPosition: 'MIDDLE',
    bowlingPhase: null,
    ...extra
  });
  t1.squad.push(dom('t1-extra-1'), dom('t1-extra-2'));
  t2.squad.push(dom('t2-extra-1'), dom('t2-extra-2'));

  // Propose two overlapping offers so conflict cancellation can be verified
  const offer1 = manager.proposeTrade(s1, {
    targetTeamId: t2.id,
    givePlayerIds: [t1.squad[0].id, 't1-extra-1'],
    receivePlayerIds: ['t2-extra-1']
  });
  assert.equal(offer1.ok, true);

  const offerConflict = manager.proposeTrade(s1, {
    targetTeamId: t2.id,
    givePlayerIds: ['t1-extra-1'],
    receivePlayerIds: ['t2-extra-2']
  });
  assert.equal(offerConflict.ok, true);
  assert.equal(roomObj.pendingTrades.length, 2);

  // Accept offer1 -> 2-for-1 swap completes, conflict offer canceled automatically
  const accepted1 = manager.acceptTrade(s2, { tradeId: offer1.trade.id });
  assert.equal(accepted1.ok, true);
  assert.equal(t1.tradesUsed, 1);
  assert.equal(t2.tradesUsed, 1);
  assert.equal(roomObj.pendingTrades.length, 0);
  assert.equal(roomObj.tradeHistory.length, 1);

  // Declining an offer does NOT increment tradesUsed
  const offerDecline = manager.proposeTrade(s1, {
    targetTeamId: t2.id,
    givePlayerIds: ['t1-extra-2'],
    receivePlayerIds: ['t2-extra-2']
  });
  assert.equal(offerDecline.ok, true);
  const declined = manager.declineTrade(s2, { tradeId: offerDecline.trade.id });
  assert.equal(declined.ok, true);
  assert.equal(t1.tradesUsed, 1);

  // Second accepted trade hits 2-trade cap; third offer must be rejected
  const offer2 = manager.proposeTrade(s1, {
    targetTeamId: t2.id,
    givePlayerIds: ['t1-extra-2'],
    receivePlayerIds: ['t2-extra-2']
  });
  assert.equal(offer2.ok, true);
  assert.equal(manager.acceptTrade(s2, { tradeId: offer2.trade.id }).ok, true);
  assert.equal(t1.tradesUsed, 2);

  const third = manager.proposeTrade(s1, {
    targetTeamId: t2.id,
    givePlayerIds: [t1.squad[1].id],
    receivePlayerIds: [t2.squad[0].id]
  });
  assert.equal(third.ok, false);
  assert.match(third.error, /2/);

  manager.clearRoomTimers(created.roomCode);

  // Test enableTrading: false goes straight to untimed TACTICS (playingXiTimer === null)
  const s3 = createMockSocket('h-notrade');
  const s4 = createMockSocket('g-notrade');
  const rNoTrade = manager.createRoom(s3, { teamName: 'NoTrade A', enableTrading: false });
  manager.joinRoom(s4, { roomCode: rNoTrade.roomCode, teamName: 'NoTrade B' });
  manager.startAuction(s3);
  manager.endAuctionEarly(s3);
  const roomNoTrade = manager.rooms.get(rNoTrade.roomCode);
  assert.equal(roomNoTrade.phase, 'TACTICS');
  assert.equal(roomNoTrade.playingXiTimer, null);

  manager.clearRoomTimers(rNoTrade.roomCode);
  io.close();
  server.close();
});

test('RoomManager Update 2: Pitch selection, live match 1x->4x->EndMatch, Sim Remaining League & 4-team Playoffs', () => {
  const createMockSocket = (id) => ({ id, join() {}, leave() {}, emit() {} });
  const server = http.createServer();
  const io = new Server(server);
  const manager = new RoomManager(io);

  const s1 = createMockSocket('h-u2');
  const created = manager.createRoom(s1, {
    teamName: 'Champions XI',
    enableTrading: false,
    pitchType: 'PACE'
  });
  assert.equal(created.ok, true);
  assert.equal(manager.addBotTeam(s1).ok, true);
  assert.equal(manager.addBotTeam(s1).ok, true);
  assert.equal(manager.addBotTeam(s1).ok, true);

  // Update pitch in lobby and verify
  assert.equal(manager.updateLobbySettings(s1, { pitchType: 'BATTING' }).ok, true);
  const roomObj = manager.rooms.get(created.roomCode);
  assert.equal(roomObj.settings.pitchType, 'BATTING');

  assert.equal(manager.startAuction(s1).ok, true);
  assert.equal(manager.endAuctionEarly(s1).ok, true);
  assert.equal(roomObj.phase, 'TACTICS');

  assert.equal(manager.forceStartLeague(s1).ok, true);
  assert.equal(roomObj.phase, 'SIMULATION');
  assert.equal(roomObj.tournament.leagueFixtures.length, 6);

  // Launch League Match 1 live, test speed cycle 1 -> 2 -> 4 -> 1, then End Match
  const watch1 = manager.watchNextMatch(s1);
  assert.equal(watch1.ok, true);
  assert.equal(roomObj.liveMatch.pitchType, 'BATTING');
  assert.equal(manager.cycleMatchSpeed(s1).speed, 2);
  assert.equal(manager.cycleMatchSpeed(s1).speed, 4);
  assert.equal(manager.cycleMatchSpeed(s1).speed, 1);

  const ended1 = manager.endLiveMatchEarly(s1);
  assert.equal(ended1.ok, true);
  assert.equal(roomObj.liveMatch.status, 'FINISHED');
  assert.equal(roomObj.tournament.completedMatches.length, 1);
  assert.equal(manager.closeLiveMatch(s1).ok, true);
  assert.equal(roomObj.liveMatch, null);

  // Sim Remaining League Matches -> transitions straight to PLAYOFFS (Q1, ELIM, Q2, FINAL)
  assert.equal(manager.simRemainingLeague(s1).ok, true);
  assert.equal(roomObj.tournament.stage, 'PLAYOFFS');
  assert.equal(roomObj.tournament.completedMatches.length, 6);

  // Complete all 4 playoff matches via watchNextMatch + endLiveMatchEarly
  for (let i = 0; i < 4; i++) {
    assert.equal(manager.watchNextMatch(s1).ok, true);
    assert.equal(manager.endLiveMatchEarly(s1).ok, true);
    assert.equal(manager.closeLiveMatch(s1).ok, true);
  }

  assert.equal(roomObj.tournament.stage, 'COMPLETED');
  assert.ok(roomObj.tournament.champion?.teamName);
  assert.ok(roomObj.tournament.orangeCap?.runs > 0);
  assert.ok(roomObj.tournament.purpleCap?.wickets >= 0);
  assert.ok(roomObj.tournament.mvpAward?.name);

  manager.clearRoomTimers(created.roomCode);
  io.close();
  server.close();
});

test('RoomManager Performance & Sync: 15m grace timer, slim bid_update/timer_tick deltas, and requestSync', () => {
  const emitted = [];
  const server = http.createServer();
  const io = new Server(server);
  const origTo = io.to.bind(io);
  io.to = (room) => {
    const chain = origTo(room);
    const origEmit = chain.emit.bind(chain);
    chain.emit = (event, payload) => {
      emitted.push({ event, payload });
      return origEmit(event, payload);
    };
    return chain;
  };
  const manager = new RoomManager(io);

  const mkSock = (id) => ({
    id,
    join() {},
    leave() {},
    emit(ev, data) {
      emitted.push({ event: `direct:${ev}`, payload: data });
    },
    to() {
      return { emit() {} };
    }
  });

  const s1 = mkSock('sync-h1');
  const created = manager.createRoom(s1, { teamName: 'Sync Alpha' });
  assert.equal(created.ok, true);
  assert.equal(manager.addBotTeam(s1).ok, true);
  assert.equal(manager.startAuction(s1).ok, true);

  emitted.length = 0;
  const bidRes = manager.placeBid(s1);
  assert.equal(bidRes.ok, true);

  // Verify slim bid_update emitted (and NOT heavy room_state)
  const bidDelta = emitted.find((e) => e.event === 'bid_update');
  assert.ok(bidDelta, 'Expected bid_update event');
  assert.equal(bidDelta.payload.highestBidderId, created.teamId);
  assert.ok(bidDelta.payload.bidHistoryItem?.id);
  assert.equal(bidDelta.payload.remainingSeconds, 8);
  assert.ok(typeof bidDelta.payload.lotEndsAt === 'number');
  assert.ok(typeof bidDelta.payload.serverTime === 'number');
  assert.equal(bidDelta.payload.teams, undefined, 'bid_update must NOT carry heavy teams array');
  assert.equal(
    emitted.some((e) => e.event === 'room_state'),
    false,
    'placeBid must NOT broadcast full room_state'
  );

  // Disconnect last human -> 15m empty-room grace timer scheduled, team preserved
  manager.handleDisconnect(s1);
  const roomObj = manager.rooms.get(created.roomCode);
  assert.ok(roomObj, 'Room must remain alive during 15-min grace period');
  assert.equal(roomObj.teams[0].connected, false);
  assert.ok(manager.emptyRoomTimers.has(created.roomCode));

  // Rejoin cancels grace timer and restores host + socket
  const s1New = mkSock('sync-h1-new');
  const rej = manager.rejoinRoom(s1New, {
    roomCode: created.roomCode,
    reconnectToken: created.reconnectToken
  });
  assert.equal(rej.ok, true);
  assert.equal(manager.emptyRoomTimers.has(created.roomCode), false);
  assert.equal(roomObj.hostSocketId, 'sync-h1-new');
  assert.ok(typeof rej.state.serverTime === 'number');
  assert.ok(typeof rej.state.auction.lotEndsAt === 'number');

  // requestSync snaps state for background tab recovery
  const s1Wake = mkSock('sync-h1-wake');
  const synced = manager.requestSync(s1Wake, {
    roomCode: created.roomCode,
    reconnectToken: created.reconnectToken
  });
  assert.equal(synced.ok, true);
  assert.equal(synced.state.auction.currentBid, bidRes.amount);
  assert.ok(typeof synced.state.serverTime === 'number');

  manager.cancelEmptyRoomTimer(created.roomCode);
  manager.clearRoomTimers(created.roomCode);
  io.close();
  server.close();
});
