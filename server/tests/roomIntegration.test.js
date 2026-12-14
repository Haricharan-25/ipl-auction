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
    return {
      id,
      rooms,
      join(roomCode) {
        rooms.add(roomCode);
      },
      leave(roomCode) {
        rooms.delete(roomCode);
      },
      emit() {}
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

  // Simulate disconnect & reconnect with reconnectToken
  manager.handleDisconnect(p2Sock);
  const roomObj = manager.rooms.get(created.roomCode);
  assert.equal(roomObj.teams[1].connected, false);

  const p2NewSock = makeMockSocket('sock_p2_reconnected');
  const rejoined = manager.rejoinRoom(p2NewSock, {
    roomCode: created.roomCode,
    reconnectToken: joined.reconnectToken
  });
  assert.equal(rejoined.ok, true);
  assert.equal(rejoined.teamId, joined.teamId);
  assert.equal(roomObj.teams[1].connected, true);

  // Start auction
  const started = manager.startAuction(hostSock);
  assert.equal(started.ok, true);
  assert.equal(roomObj.phase, 'AUCTION');
  assert.ok(roomObj.auction.currentPlayer);

  // Host places opening bid, P2 outbids, Host cannot self-outbid
  const bid1 = manager.placeBid(hostSock);
  assert.equal(bid1.ok, true);
  assert.equal(roomObj.auction.highestBidderId, created.teamId);
  assert.equal(roomObj.auction.timer, 8); // anti-snipe reset

  const selfOutbid = manager.placeBid(hostSock);
  assert.equal(selfOutbid.ok, false);

  const bid2 = manager.placeBid(p2NewSock);
  assert.equal(bid2.ok, true);
  assert.equal(roomObj.auction.highestBidderId, joined.teamId);

  // Host passes -> only non-bot other team passed -> auto-accelerates timer to 2s
  const passed = manager.passCurrentPlayer(hostSock);
  assert.equal(passed.ok, true);
  assert.equal(roomObj.auction.timer, 2);

  // If Host decides to bid anyway (not locked out), passedTeams resets
  const bid3 = manager.placeBid(hostSock);
  assert.equal(bid3.ok, true);
  assert.equal(roomObj.auction.passedTeams.size, 0);
  assert.equal(roomObj.auction.timer, 8);

  // Host fast-forward cycles timerSpeed 1 -> 2 -> 3 without changing timer or bids
  const ff2 = manager.fastForwardCurrentPlayer(hostSock);
  assert.equal(ff2.ok, true);
  assert.equal(ff2.timerSpeed, 2);
  assert.equal(roomObj.auction.timerSpeed, 2);
  assert.equal(roomObj.auction.timer, 8);
  assert.equal(roomObj.auction.highestBidderId, created.teamId);

  const ff3 = manager.fastForwardCurrentPlayer(hostSock);
  assert.equal(ff3.timerSpeed, 3);

  // Placing a valid bid during 3x speed keeps timerSpeed at 3x and resets timer to 8s
  const bid4 = manager.placeBid(p2NewSock);
  assert.equal(bid4.ok, true);
  assert.equal(roomObj.auction.timerSpeed, 3);
  assert.equal(roomObj.auction.timer, 8);

  // Pause & resume
  const paused = manager.togglePause(hostSock);
  assert.equal(paused.paused, true);
  const bidWhilePaused = manager.placeBid(hostSock);
  assert.equal(bidWhilePaused.ok, false);
  manager.togglePause(hostSock);

  // Resolve current player naturally -> sells to P2 (teams[1])
  manager.resolveCurrentPlayer(roomObj);
  assert.equal(roomObj.teams[1].squad.length, 1);

  // Advance to next player -> auto-resets timerSpeed back to 1x
  manager.advanceToNextPlayer(roomObj);
  assert.equal(roomObj.auction.timerSpeed, 1);
  const skipped = manager.skipCurrentPlayer(hostSock);
  assert.equal(skipped.ok, true);
  assert.equal(roomObj.auction.unsoldPool.length, 1);
  assert.equal(roomObj.auction.lastResult.status, 'UNSOLD');

  // Banter & Reaction tests (1s banter cooldown, 500ms reaction throttle, emoji allowlist)
  const bMsg = manager.sendBanter(hostSock, { roomCode: created.roomCode, text: '  🔥 Bidding War!  ', isTaunt: true });
  assert.equal(bMsg.ok, true);
  assert.equal(bMsg.message.text, '🔥 Bidding War!');
  assert.equal(roomObj.banterFeed.length, 1);

  const bSpam = manager.sendBanter(hostSock, { roomCode: created.roomCode, text: 'spam' });
  assert.equal(bSpam.ok, false);

  const rBad = manager.sendReaction(hostSock, { roomCode: created.roomCode, emoji: '🚀' });
  assert.equal(rBad.ok, false);
  const rOk = manager.sendReaction(hostSock, { roomCode: created.roomCode, emoji: '🔥' });
  assert.equal(rOk.ok, true);
  const rSpam = manager.sendReaction(hostSock, { roomCode: created.roomCode, emoji: '💸' });
  assert.equal(rSpam.ok, false);
  assert.equal(manager.serializeRoom(roomObj).banterFeed.length, 1);

  // Trigger Accelerated Round using unsoldPool
  const accel = manager.triggerAcceleratedRound(hostSock);
  assert.equal(accel.ok, true);
  assert.equal(roomObj.phase, 'ACCELERATED');
  assert.equal(roomObj.auction.timer, 10);

  // Toggle bot takeover on P2
  const botOn = manager.replaceWithBot(hostSock, joined.teamId);
  assert.equal(botOn.ok, true);
  assert.equal(botOn.isBot, true);

  // Finish auction early -> auto-fills remaining minSquad (11) and enters PLAYING_XI
  const ended = manager.endAuctionEarly(hostSock);
  assert.equal(ended.ok, true);
  assert.equal(roomObj.phase, 'PLAYING_XI');
  assert.equal(roomObj.teams[0].squad.length, 11);
  assert.equal(roomObj.teams[1].squad.length, 11);

  // Bot team auto-locked XI; submitting Host XI triggers SIMULATION automatically
  assert.equal(roomObj.playingXiTimer, 90);
  assert.equal(roomObj.teams[1].xiLocked, true);
  const xi1 = manager.submitPlayingXI(hostSock, roomObj.teams[0].playingXI);
  assert.equal(xi1.ok, true);
  assert.equal(roomObj.phase, 'SIMULATION');
  assert.ok(roomObj.leagueResult.champion);
  assert.ok(roomObj.leagueResult.awards);
  assert.equal(roomObj.leagueResult.standings.length, 2);

  // Play Again resets back to LOBBY preserving teams
  const reset = manager.playAgain(hostSock);
  assert.equal(reset.ok, true);
  assert.equal(roomObj.phase, 'LOBBY');
  assert.equal(roomObj.teams[0].squad.length, 0);
  assert.equal(roomObj.teams[0].purse, 10000);

  manager.clearRoomTimers(created.roomCode);
  io.close();
  server.close();
});
