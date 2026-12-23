import express from 'express';
import http from 'http';
import cors from 'cors';
import { Server } from 'socket.io';
import { RoomManager } from './roomManager.js';

const PORT = Number(process.env.PORT) || 3001;
const CLIENT_URL = process.env.CLIENT_URL || '*';

const allowedOrigins =
  CLIENT_URL === '*'
    ? '*'
    : CLIENT_URL.split(',')
        .map((s) => s.trim())
        .filter(Boolean);

const app = express();
app.use(
  cors({
    origin: allowedOrigins,
    methods: ['GET', 'POST']
  })
);
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    status: 'ok',
    service: 'ipl-auction-server',
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

app.get('/', (_req, res) => {
  res.json({
    message: 'IPL Auction Web Game Socket.io Server is running.',
    health: '/health'
  });
});

const server = http.createServer(app);
const io = new Server(server, {
  transports: ['websocket'],
  cors: {
    origin: allowedOrigins,
    methods: ['GET', 'POST']
  },
  maxHttpBufferSize: 1e6 // 1 MB max packet (custom 128x128 Base64 logos are < 50 KB)
});

const roomManager = new RoomManager(io);

io.on('connection', (socket) => {
  socket.on('create_room', (payload, cb) => {
    const res = roomManager.createRoom(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('join_room', (payload, cb) => {
    const res = roomManager.joinRoom(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('rejoin_room', (payload, cb) => {
    const res = roomManager.rejoinRoom(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('request_sync', (payload, cb) => {
    const res = roomManager.requestSync(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('leave_room', (_payload, cb) => {
    const res = roomManager.leaveRoom(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('update_team_profile', (payload, cb) => {
    const res = roomManager.updateTeamProfile(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('update_lobby_settings', (payload, cb) => {
    const res = roomManager.updateLobbySettings(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('add_bot_team', (_payload, cb) => {
    const res = roomManager.addBotTeam(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('remove_lobby_team', (payload, cb) => {
    const res = roomManager.removeLobbyTeam(socket, payload?.teamId);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('start_auction', (_payload, cb) => {
    const res = roomManager.startAuction(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('place_bid', (payloadOrCb, maybeCb) => {
    const cb = typeof payloadOrCb === 'function' ? payloadOrCb : maybeCb;
    const res = roomManager.placeBid(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('placeBid', (payloadOrCb, maybeCb) => {
    const cb = typeof payloadOrCb === 'function' ? payloadOrCb : maybeCb;
    const res = roomManager.placeBid(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('player_pass', (_payload, cb) => {
    const res = roomManager.passCurrentPlayer(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('passBid', (_payload, cb) => {
    const res = roomManager.passCurrentPlayer(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('host_fast_forward', (_payload, cb) => {
    const res = roomManager.fastForwardCurrentPlayer(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('host_pause_resume', (_payload, cb) => {
    const res = roomManager.togglePause(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('toggle_pause', (_payload, cb) => {
    const res = roomManager.togglePause(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('host_skip_player', (_payload, cb) => {
    const res = roomManager.skipCurrentPlayer(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('skip_player', (_payload, cb) => {
    const res = roomManager.skipCurrentPlayer(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('host_trigger_accelerated', (_payload, cb) => {
    const res = roomManager.triggerAcceleratedRound(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('trigger_accelerated', (_payload, cb) => {
    const res = roomManager.triggerAcceleratedRound(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('end_auction_early', (_payload, cb) => {
    const res = roomManager.endAuctionEarly(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('host_kick_or_bot', (payload, cb) => {
    const res = roomManager.replaceWithBot(socket, payload?.teamId);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('replace_with_bot', (payload, cb) => {
    const res = roomManager.replaceWithBot(socket, payload?.teamId);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('submit_playing_xi', (payload, cb) => {
    const res = roomManager.submitPlayingXI(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('propose_trade', (payload, cb) => {
    const res = roomManager.proposeTrade(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('accept_trade', (payload, cb) => {
    const res = roomManager.acceptTrade(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('decline_trade', (payload, cb) => {
    const res = roomManager.declineTrade(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('end_trading_early', (_payload, cb) => {
    const res = roomManager.endTradingEarly(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('force_start_league', (_payload, cb) => {
    const res = roomManager.forceStartLeague(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('rematch_league', (_payload, cb) => {
    const res = roomManager.rematchLeague(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('host_watch_next_match', (_payload, cb) => {
    const res = roomManager.watchNextMatch(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('host_match_speed', (_payload, cb) => {
    const res = roomManager.cycleMatchSpeed(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('toggle_match_pause', (payload, cb) => {
    const res = roomManager.toggleMatchPause(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('host_end_match', (_payload, cb) => {
    const res = roomManager.endLiveMatchEarly(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('select_next_bowler', (payload, cb) => {
    const res = roomManager.selectNextBowler(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('queueNextBowler', (payload, cb) => {
    const res = roomManager.queueNextBowler(socket, payload);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('queue_next_bowler', (payload, cb) => {
    const res = roomManager.queueNextBowler(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('queueNextBatter', (payload, cb) => {
    const res = roomManager.queueNextBatter(socket, payload);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('queue_next_batter', (payload, cb) => {
    const res = roomManager.queueNextBatter(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('triggerLiveImpactSub', (payload, cb) => {
    const res = roomManager.triggerLiveImpactSub(socket, payload);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('trigger_live_impact_sub', (payload, cb) => {
    const res = roomManager.triggerLiveImpactSub(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('lock_post_toss_xi', (payload, cb) => {
    const res = roomManager.lockPostTossXI(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('call_strategic_timeout', (payload, cb) => {
    const res = roomManager.callStrategicTimeout(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('strategic_timeout_ready', (payload, cb) => {
    const res = roomManager.strategicTimeoutReady(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('submit_drs_decision', (payload, cb) => {
    const res = roomManager.submitDrsDecision(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('rematch_with_venue', (payload, cb) => {
    const res = roomManager.rematchWithVenue(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('export_snapshot', (_payload, cb) => {
    const res = roomManager.exportSnapshot(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('create_room_from_snapshot', (payload, cb) => {
    const res = roomManager.createRoomFromSnapshot(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('submit_toss_call', (payload, cb) => {
    const res = roomManager.submitTossCall(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('submit_toss_decision', (payload, cb) => {
    const res = roomManager.submitTossDecision(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('request_ball_change', (payload, cb) => {
    const res = roomManager.requestBallChange(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('host_close_live_match', (_payload, cb) => {
    const res = roomManager.closeLiveMatch(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('host_sim_remaining_league', (_payload, cb) => {
    const res = roomManager.simRemainingLeague(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('play_again', (_payload, cb) => {
    const res = roomManager.playAgain(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('send_banter', (payload, cb) => {
    const res = roomManager.sendBanter(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('send_reaction', (payload, cb) => {
    const res = roomManager.sendReaction(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('disconnect', () => {
    roomManager.handleDisconnect(socket);
  });
});

server.listen(PORT, () => {
  console.log(`IPL Auction server listening on http://localhost:${PORT}`);
});
