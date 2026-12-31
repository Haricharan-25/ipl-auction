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

function normalizeOrigin(raw = '') {
  return String(raw || '').trim().replace(/\/+$/, '');
}

const configuredOrigins = [
  process.env.FRONTEND_URL,
  process.env.CLIENT_URL,
  process.env.CORS_ORIGIN
]
  .filter(Boolean)
  .flatMap((entry) => String(entry).split(','))
  .map(normalizeOrigin)
  .filter((o) => o && o !== '*');

const LOCAL_DEV_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173'
];

const allowedOriginSet = new Set([...configuredOrigins, ...LOCAL_DEV_ORIGINS]);

const VERCEL_PREVIEW_PATTERNS = [
  /^https:\/\/[a-z0-9-]+-hari-charans-projects.*\.vercel\.app$/i,
  /^https:\/\/ipl-auction(?:-[a-z0-9-]+)?\.vercel\.app$/i
];

function isAllowedOrigin(origin) {
  // Allow requests without an Origin header (curl, Render health checks, server-to-server)
  if (!origin) return true;
  const normalized = normalizeOrigin(origin);
  if (allowedOriginSet.has(normalized)) return true;
  if (VERCEL_PREVIEW_PATTERNS.some((re) => re.test(normalized))) return true;
  console.warn(`[CORS] Rejected origin: ${origin} (allowed: ${[...allowedOriginSet].join(', ')})`);
  return false;
}

const corsOptions = {
  origin(origin, callback) {
    return callback(null, isAllowedOrigin(origin));
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true,
  optionsSuccessStatus: 204
};

const app = express();
app.use(cors(corsOptions));
// Express 4.x explicit preflight handler across all routes
app.options('*', cors(corsOptions));
app.use(express.json());

// Instant auth-free health checks (never block on Supabase DB)
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, ts: Date.now() });
});

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    ts: Date.now(),
    status: 'ok',
    service: 'ipl-auction-server',
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

app.get('/', (_req, res) => {
  res.json({
    message: 'IPL Auction Web Game Socket.io Server is running.',
    health: '/api/health'
  });
});

app.use('/api', franchiseRouter);

const server = http.createServer(app);
const io = new Server(server, {
  transports: ['websocket', 'polling'],
  cors: {
    origin(origin, callback) {
      return callback(null, isAllowedOrigin(origin));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true
  },
  maxHttpBufferSize: 1e6 // 1 MB max packet (custom 128x128 Base64 logos are < 50 KB)
});

function safeSocketCall(socket, eventName, fn, cb) {
  try {
    const res = fn();
    if (typeof cb === 'function') cb(res);
  } catch (err) {
    console.error(`[SOCKET ERROR] ${eventName}:`, err?.stack || err?.message || err);
    const errorPayload = { ok: false, error: err?.message || `Server error in ${eventName}.` };
    if (typeof cb === 'function') cb(errorPayload);
    socket.emit('server_error', { event: eventName, error: errorPayload.error });
  }
}

process.on('unhandledRejection', (reason) => {
  console.error('[PROCESS] Unhandled Rejection:', reason?.stack || reason);
});

process.on('uncaughtException', (err) => {
  console.error('[PROCESS] Uncaught Exception:', err?.stack || err?.message || err);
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

// Global JSON error handler (runs after CORS middleware so error responses stay readable)
app.use((err, req, res, _next) => {
  const status = Number(err?.status || err?.statusCode) || 500;
  const origin = req.headers?.origin;
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  console.error('[HTTP ERROR]', req.method, req.originalUrl, err?.stack || err?.message || err);
  if (res.headersSent) return;
  return res.status(status).json({
    ok: false,
    error: err?.message || 'Internal server error.'
  });
});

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
    safeSocketCall(socket, 'end_auction_early', () => roomManager.endAuctionEarly(socket), cb);
  });

  socket.on('host_kick_or_bot', (payload, cb) => {
    safeSocketCall(socket, 'host_kick_or_bot', () => roomManager.replaceWithBot(socket, payload?.teamId), cb);
  });
  socket.on('replace_with_bot', (payload, cb) => {
    safeSocketCall(socket, 'replace_with_bot', () => roomManager.replaceWithBot(socket, payload?.teamId), cb);
  });

  socket.on('submit_playing_xi', (payload, cb) => {
    safeSocketCall(socket, 'submit_playing_xi', () => roomManager.submitPlayingXI(socket, payload), cb);
  });

  socket.on('propose_trade', (payload, cb) => {
    safeSocketCall(socket, 'propose_trade', () => roomManager.proposeTrade(socket, payload), cb);
  });

  socket.on('accept_trade', (payload, cb) => {
    safeSocketCall(socket, 'accept_trade', () => roomManager.acceptTrade(socket, payload), cb);
  });

  socket.on('decline_trade', (payload, cb) => {
    safeSocketCall(socket, 'decline_trade', () => roomManager.declineTrade(socket, payload), cb);
  });

  socket.on('end_trading_early', (_payload, cb) => {
    safeSocketCall(socket, 'end_trading_early', () => roomManager.endTradingEarly(socket), cb);
  });

  socket.on('force_start_league', (_payload, cb) => {
    safeSocketCall(socket, 'force_start_league', () => roomManager.forceStartLeague(socket), cb);
  });

  socket.on('rematch_league', (_payload, cb) => {
    safeSocketCall(socket, 'rematch_league', () => roomManager.rematchLeague(socket), cb);
  });

  socket.on('host_watch_next_match', (_payload, cb) => {
    safeSocketCall(socket, 'host_watch_next_match', () => roomManager.watchNextMatch(socket), cb);
  });

  socket.on('host_match_speed', (_payload, cb) => {
    safeSocketCall(socket, 'host_match_speed', () => roomManager.cycleMatchSpeed(socket), cb);
  });

  socket.on('toggle_match_pause', (payload, cb) => {
    safeSocketCall(socket, 'toggle_match_pause', () => roomManager.toggleMatchPause(socket, payload), cb);
  });

  socket.on('host_end_match', (_payload, cb) => {
    safeSocketCall(socket, 'host_end_match', () => roomManager.endLiveMatchEarly(socket), cb);
  });

  socket.on('select_next_bowler', (payload, cb) => {
    safeSocketCall(socket, 'select_next_bowler', () => roomManager.selectNextBowler(socket, payload), cb);
  });

  socket.on('queueNextBowler', (payload, cb) => {
    safeSocketCall(socket, 'queueNextBowler', () => roomManager.queueNextBowler(socket, payload), cb);
  });
  socket.on('queue_next_bowler', (payload, cb) => {
    safeSocketCall(socket, 'queue_next_bowler', () => roomManager.queueNextBowler(socket, payload), cb);
  });

  socket.on('queueNextBatter', (payload, cb) => {
    safeSocketCall(socket, 'queueNextBatter', () => roomManager.queueNextBatter(socket, payload), cb);
  });
  socket.on('queue_next_batter', (payload, cb) => {
    safeSocketCall(socket, 'queue_next_batter', () => roomManager.queueNextBatter(socket, payload), cb);
  });

  socket.on('match:set_tactics', (payload, cb) => {
    safeSocketCall(socket, 'match:set_tactics', () => roomManager.setMatchTactics(socket, payload || {}), cb);
  });

  socket.on('triggerLiveImpactSub', (payload, cb) => {
    safeSocketCall(socket, 'triggerLiveImpactSub', () => roomManager.triggerLiveImpactSub(socket, payload), cb);
  });
  socket.on('trigger_live_impact_sub', (payload, cb) => {
    safeSocketCall(socket, 'trigger_live_impact_sub', () => roomManager.triggerLiveImpactSub(socket, payload), cb);
  });

  socket.on('lock_post_toss_xi', (payload, cb) => {
    safeSocketCall(socket, 'lock_post_toss_xi', () => roomManager.lockPostTossXI(socket, payload), cb);
  });

  socket.on('call_strategic_timeout', (payload, cb) => {
    safeSocketCall(socket, 'call_strategic_timeout', () => roomManager.callStrategicTimeout(socket, payload), cb);
  });

  socket.on('strategic_timeout_ready', (payload, cb) => {
    safeSocketCall(socket, 'strategic_timeout_ready', () => roomManager.strategicTimeoutReady(socket, payload), cb);
  });

  socket.on('submit_drs_decision', (payload, cb) => {
    safeSocketCall(socket, 'submit_drs_decision', () => roomManager.submitDrsDecision(socket, payload), cb);
  });

  socket.on('rematch_with_venue', (payload, cb) => {
    safeSocketCall(socket, 'rematch_with_venue', () => roomManager.rematchWithVenue(socket, payload), cb);
  });

  socket.on('export_snapshot', (_payload, cb) => {
    safeSocketCall(socket, 'export_snapshot', () => roomManager.exportSnapshot(socket), cb);
  });

  socket.on('create_room_from_snapshot', (payload, cb) => {
    safeSocketCall(socket, 'create_room_from_snapshot', () => roomManager.createRoomFromSnapshot(socket, payload), cb);
  });

  socket.on('submit_toss_call', (payload, cb) => {
    safeSocketCall(socket, 'submit_toss_call', () => roomManager.submitTossCall(socket, payload), cb);
  });

  socket.on('submit_toss_decision', (payload, cb) => {
    safeSocketCall(socket, 'submit_toss_decision', () => roomManager.submitTossDecision(socket, payload), cb);
  });

  socket.on('request_ball_change', (payload, cb) => {
    safeSocketCall(socket, 'request_ball_change', () => roomManager.requestBallChange(socket, payload), cb);
  });

  socket.on('host_close_live_match', (_payload, cb) => {
    safeSocketCall(socket, 'host_close_live_match', () => roomManager.closeLiveMatch(socket), cb);
  });

  socket.on('host_sim_remaining_league', (_payload, cb) => {
    safeSocketCall(socket, 'host_sim_remaining_league', () => roomManager.simRemainingLeague(socket), cb);
  });

  socket.on('play_again', (_payload, cb) => {
    safeSocketCall(socket, 'play_again', () => roomManager.playAgain(socket), cb);
  });

  socket.on('send_banter', (payload, cb) => {
    const res = roomManager.sendBanter(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('send_reaction', (payload, cb) => {
    const res = roomManager.sendReaction(socket, payload);
    if (typeof cb === 'function') cb(res);
  });

  // Ephemeral Act 2 "Sign on Camera" live autograph sync (zero DB writes)
  socket.on('match:winner_signature_stroke', (payload) => {
    const code = String(payload?.roomCode || '').trim().toUpperCase();
    if (!code || !payload?.stroke) return;
    socket.to(code).emit('match:winner_signature_stroke', {
      roomCode: code,
      stroke: payload.stroke
    });
  });

  socket.on('match:winner_signature_lock', (payload) => {
    const code = String(payload?.roomCode || '').trim().toUpperCase();
    if (!code) return;
    io.to(code).emit('match:winner_signature_lock', {
      roomCode: code,
      locked: true,
      strokes: Array.isArray(payload?.strokes) ? payload.strokes.slice(-80) : [],
      signerName: String(payload?.signerName || 'Captain').slice(0, 48)
    });
  });

  socket.on('disconnect', () => {
    roomManager.handleDisconnect(socket);
  });
});

server.listen(PORT, () => {
  console.log(`IPL Auction server listening on http://localhost:${PORT}`);
  console.log(`[CORS] Allowed explicit origins: ${[...allowedOriginSet].join(', ')}`);
});
