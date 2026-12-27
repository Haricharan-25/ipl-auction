import 'dotenv/config';
import express from 'express';
import http from 'http';
import cors from 'cors';
import { Server } from 'socket.io';
import { RoomManager } from './roomManager.js';
import { franchiseRouter } from './routes/franchises.js';
import { createTournamentRouter } from './routes/tournaments.js';
import { createSeasonRouter } from './routes/seasons.js';
import { supabaseAdmin } from './lib/supabaseAdmin.js';
import { verifyAndSyncUser } from './middleware/requireAuth.js';

const PORT = Number(process.env.PORT) || 5000;
const RAW_ORIGINS =
  process.env.FRONTEND_URL || process.env.CLIENT_URL || 'http://localhost:5173';

const allowedOrigins =
  RAW_ORIGINS === '*'
    ? '*'
    : RAW_ORIGINS.split(',')
        .map((s) => s.trim())
        .filter(Boolean);

const app = express();
app.use(
  cors({
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
  })
);
app.use(express.json());
app.use('/api', franchiseRouter);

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
    methods: ['GET', 'POST', 'PATCH'],
    allowedHeaders: ['Content-Type', 'Authorization']
  },
  maxHttpBufferSize: 1e6 // 1 MB max packet (custom 128x128 Base64 logos are < 50 KB)
});

// Phase 1: Optional JWT Socket.IO auth handshake (never breaks existing room/reconnect flows)
io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (token && supabaseAdmin) {
      const { user } = await verifyAndSyncUser(token);
      if (user) {
        socket.data.user = user;
        const { data: franchise } = await supabaseAdmin
          .from('franchises')
          .select('*')
          .eq('owner_user_id', user.id)
          .maybeSingle();
        if (franchise) {
          socket.data.franchise = franchise;
        }
      }
    }
  } catch (err) {
    console.warn('[SOCKET AUTH] Non-fatal handshake error:', err?.message);
  }
  return next();
});

const roomManager = new RoomManager(io);
app.use('/api', createTournamentRouter(io, roomManager));
app.use('/api', createSeasonRouter(io, roomManager));

const LOBBY_REACTION_EMOJIS = new Set(['🔥', '🏏', '😂', '🏆', '👀', '👏']);
const lobbyReactionCooldowns = new Map();

io.on('connection', (socket) => {
  // Phase 2: Friendly Tournament Lobby real-time events (ephemeral, zero DB writes)
  socket.on('tournament:join_lobby', (payload) => {
    const tid = String(payload?.tournamentId || '').trim();
    if (!tid) return;
    socket.join(`tournament:${tid}`);
  });

  socket.on('tournament:leave_lobby', (payload) => {
    const tid = String(payload?.tournamentId || '').trim();
    if (!tid) return;
    socket.leave(`tournament:${tid}`);
  });

  socket.on('tournament:lobby_reaction', (payload, cb) => {
    const tid = String(payload?.tournamentId || '').trim();
    if (!tid) return cb?.({ ok: false, error: 'Missing tournamentId.' });

    const now = Date.now();
    const prev = lobbyReactionCooldowns.get(socket.id) || 0;
    if (now - prev < 400) {
      return cb?.({ ok: false, error: 'Too fast!' });
    }
    lobbyReactionCooldowns.set(socket.id, now);

    const rawEmoji = String(payload?.emoji || '').trim();
    const emoji = LOBBY_REACTION_EMOJIS.has(rawEmoji) ? rawEmoji : null;
    const text = String(payload?.text || '').trim().slice(0, 100);
    if (!emoji && !text) {
      return cb?.({ ok: false, error: 'Provide an emoji or message.' });
    }

    const sender = socket.data?.franchise;
    const eventPayload = {
      id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
      tournamentId: tid,
      emoji,
      text,
      franchiseId: sender?.id || null,
      franchiseName: sender?.name || socket.data?.user?.display_name || 'Friend',
      shortCode: sender?.short_code || '',
      primaryColor: sender?.primary_color || '#F59E0B',
      presetBadge: sender?.preset_badge || '🦁',
      logoUrl: sender?.logo_url || null,
      timestamp: now
    };

    io.to(`tournament:${tid}`).emit('tournament:lobby_reaction', eventPayload);
    return cb?.({ ok: true, event: eventPayload });
  });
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

  socket.on('auction:rtm_decision', (payload, cb) => {
    const res = roomManager.handleRtmDecision(socket, payload || {});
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

  socket.on('match:set_tactics', (payload, cb) => {
    const res = roomManager.setMatchTactics(socket, payload || {});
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
