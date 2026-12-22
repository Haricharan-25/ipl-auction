
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  AUCTION_SETS,
  SET_DISPLAY_NAMES,
  SQUAD_MODES,
  PURSE_OPTIONS,
  MAX_TEAMS,
  MIN_TEAMS_TO_START,
  INITIAL_TIMER_MAIN,
  INITIAL_TIMER_ACCELERATED,
  ANTI_SNIPE_RESET_SECONDS,
  REVEAL_DURATION_MS,
  PLAYING_XI_TIMER_SECONDS,
  TRADE_WINDOW_SECONDS,
  TACTICS_WITH_TRADING_SECONDS,
  TACTICS_NO_TRADING_SECONDS,
  MAX_TRADES_PER_TEAM,
  ROOM_PHASES,
  TEAM_COLORS,
  MAX_OVERSEAS_SQUAD,
  PITCH_TYPES,
  MATCH_SPEED_OPTIONS,
  MATCH_SPEED_MS,
  TOSS_BANNER_DURATION_MS
} from './constants.js';
import {
  validateBid,
  calculateBotMaxValuation,
  pickOptimalPlayingXI,
  pickOptimalBowlingPlan,
  validatePlayingXI,
  validateBowlingPlan,
  validateCaptainAndImpact,
  pickDefaultCaptainId,
  pickDefaultImpactPlayerId,
  validateTrade,
  formatLakhs,
  fisherYatesShuffle,
  buildAuctionDeck
} from './utils/auctionRules.js';
import {
  createLiveMatchState,
  simulateNextOver,
  simulateSuperOverInnings,
  finishMatchInstantly,
  buildFinalMatchResult,
  serializeLiveMatch,
  setBattingAggression as applyBattingAggression,
  applyBallChange
} from './engine/matchEngine.js';
import {
  createTournamentState,
  applyCompletedMatchToTournament,
  getNextPlayableFixture,
  simulateAllRemainingLeagueFixtures,
  serializeTournament,
  buildLeagueResultCompatibility
} from './engine/tournamentEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const playersPath = path.join(__dirname, 'data', 'players.json');
const ALL_PLAYERS = JSON.parse(fs.readFileSync(playersPath, 'utf-8'));

const BOT_PRESETS = [
  { name: 'Mumbai Mavericks', color: '#3B82F6', crest: 'crest-1' },
  { name: 'Chennai Chargers', color: '#F59E0B', crest: 'crest-2' },
  { name: 'Royal Strikers', color: '#EF4444', crest: 'crest-3' },
  { name: 'Kolkata Knights', color: '#8B5CF6', crest: 'crest-4' },
  { name: 'Sunrisers Fury', color: '#F97316', crest: 'crest-5' },
  { name: 'Gujarat Titans XI', color: '#06B6D4', crest: 'crest-6' },
  { name: 'Rajasthan Royals XI', color: '#EC4899', crest: 'crest-7' },
  { name: 'Delhi Daredevils', color: '#10B981', crest: 'crest-8' }
];

export class RoomManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
    this.socketToSession = new Map(); // socketId -> { roomCode, teamId }
    this.timers = new Map(); // roomCode -> { tickInterval, revealTimeout, botTimeout }
    this.emptyRoomTimers = new Map(); // roomCode -> 15-min empty room cleanup timeout
    this.banterCooldowns = new Map(); // socketId -> lastTimestamp
    this.reactionCooldowns = new Map(); // socketId -> lastTimestamp

    // Periodically clean up rooms where all humans disconnected > 15m (or total idle > 4h)
    this.cleanupInterval = setInterval(() => this.cleanupOldRooms(), 60 * 1000);
    if (this.cleanupInterval.unref) this.cleanupInterval.unref();
  }

  generateRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // avoid ambiguous I/O if desired, or all A-Z
    let code = '';
    do {
      code = '';
      for (let i = 0; i < 4; i++) {
        code += chars[Math.floor(Math.random() * chars.length)];
      }
    } while (this.rooms.has(code));
    return code;
  }

  generateId(prefix = 't') {
    return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
  }

  generateToken() {
    return crypto.randomUUID();
  }

  sanitizeLogo(logo, fallbackCrest = 'crest-1') {
    if (!logo || typeof logo !== 'object') {
      return { type: 'svg', value: fallbackCrest };
    }
    if (logo.type === 'svg' && typeof logo.value === 'string' && /^crest-[1-8]$/.test(logo.value)) {
      return { type: 'svg', value: logo.value };
    }
    if (
      logo.type === 'upload' &&
      typeof logo.value === 'string' &&
      logo.value.startsWith('data:image/') &&
      logo.value.length <= 75000
    ) {
      return { type: 'upload', value: logo.value };
    }
    return { type: 'svg', value: fallbackCrest };
  }

  sanitizeColor(color, fallback = TEAM_COLORS[0]) {
    if (typeof color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(color)) {
      return color;
    }
    return fallback;
  }

  sanitizeTeamName(name, fallback = 'Franchise XI') {
    if (typeof name !== 'string') return fallback;
    const trimmed = name.trim().slice(0, 24);
    return trimmed.length >= 2 ? trimmed : fallback;
  }

  createRoom(socket, payload = {}) {
    const roomCode = this.generateRoomCode();
    const teamId = this.generateId('team');
    const reconnectToken = this.generateToken();

    const mode = SQUAD_MODES[payload.squadMode] || SQUAD_MODES.quick;
    const defaultOrder = mode.id === 'quick' ? 'random' : 'classic';
    const playerOrder =
      payload.playerOrder === 'random' || payload.playerOrder === 'classic'
        ? payload.playerOrder
        : defaultOrder;
    const purseLimit = PURSE_OPTIONS.includes(Number(payload.purseLimit))
      ? Number(payload.purseLimit)
      : 10000;

    const hostTeam = {
      id: teamId,
      reconnectToken,
      socketId: socket.id,
      connected: true,
      isBot: false,
      teamName: this.sanitizeTeamName(payload.teamName, 'Mumbai Mavericks'),
      color: this.sanitizeColor(payload.color, TEAM_COLORS[0]),
      logo: this.sanitizeLogo(payload.logo, 'crest-1'),
      purse: purseLimit,
      squad: [],
      overseasCount: 0,
      tradesUsed: 0,
      playingXI: [],
      battingOrder: [],
      bowlingPlan: [],
      captainId: null,
      impactPlayerId: null,
      xiLocked: false
    };

    const room = {
      code: roomCode,
      hostId: teamId,
      hostToken: reconnectToken,
      hostSocketId: socket.id,
      phase: ROOM_PHASES.LOBBY,
      settings: {
        purseLimit,
        squadMode: mode.id,
        minSquad: mode.minSquad,
        maxSquad: mode.maxSquad,
        maxOverseas: MAX_OVERSEAS_SQUAD,
        playerOrder,
        enableTrading: payload.enableTrading !== undefined ? Boolean(payload.enableTrading) : true,
        pitchType: PITCH_TYPES.includes(payload.pitchType) ? payload.pitchType : 'RANDOM'
      },
      teams: [hostTeam],
      auction: this.createEmptyAuctionState(),
      banterFeed: [],
      pendingTrades: [],
      tradeHistory: [],
      tradeTimer: TRADE_WINDOW_SECONDS,
      playingXiTimer: PLAYING_XI_TIMER_SECONDS,
      tournament: null,
      liveMatch: null,
      leagueResult: null,
      allHumansDisconnectedAt: null,
      createdAt: Date.now(),
      lastActivityAt: Date.now()
    };

    this.rooms.set(roomCode, room);
    this.socketToSession.set(socket.id, { roomCode, teamId });
    socket.join(roomCode);

    const state = this.serializeRoom(room);
    socket.emit('room_joined', state);

    return {
      ok: true,
      roomCode,
      teamId,
      reconnectToken,
      state
    };
  }

  joinRoom(socket, payload = {}) {
    const code = String(payload.roomCode || '').trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: `Room "${code}" not found.` };
    }
    if (room.phase !== ROOM_PHASES.LOBBY) {
      if (payload.reconnectToken) {
        const matched = room.teams.find((t) => t.reconnectToken === String(payload.reconnectToken).trim());
        if (matched) {
          return this.rejoinRoom(socket, { roomCode: code, reconnectToken: matched.reconnectToken });
        }
      }
      return { ok: false, error: 'Auction has already started. Use your reconnect link/token if you were in this room.' };
    }
    if (room.teams.length >= MAX_TEAMS) {
      return { ok: false, error: `Room is full (max ${MAX_TEAMS} teams).` };
    }

    const idx = room.teams.length;
    const preset = BOT_PRESETS[idx % BOT_PRESETS.length];
    const teamId = this.generateId('team');
    const reconnectToken = this.generateToken();

    const newTeam = {
      id: teamId,
      reconnectToken,
      socketId: socket.id,
      connected: true,
      isBot: false,
      teamName: this.sanitizeTeamName(payload.teamName, preset.name),
      color: this.sanitizeColor(payload.color, TEAM_COLORS[idx % TEAM_COLORS.length]),
      logo: this.sanitizeLogo(payload.logo, `crest-${(idx % 8) + 1}`),
      purse: room.settings.purseLimit,
      squad: [],
      overseasCount: 0,
      tradesUsed: 0,
      playingXI: [],
      battingOrder: [],
      bowlingPlan: [],
      xiLocked: false
    };

    room.teams.push(newTeam);
    this.cancelEmptyRoomTimer(code);
    room.allHumansDisconnectedAt = null;
    room.lastActivityAt = Date.now();

    this.socketToSession.set(socket.id, { roomCode: code, teamId });
    socket.join(code);
    const state = this.serializeRoom(room);
    socket.emit('room_joined', state);
    this.broadcastRoomState(room);

    return {
      ok: true,
      roomCode: code,
      teamId,
      reconnectToken,
      state
    };
  }

  rejoinRoom(socket, payload = {}) {
    const code = String(payload.roomCode || '').trim().toUpperCase();
    const token = String(payload.reconnectToken || '').trim();
    const room = this.rooms.get(code);

    if (!room) {
      const error = 'Room no longer exists.';
      socket.emit('rejoin_failed', { roomCode: code, error });
      return { ok: false, error };
    }

    const team = room.teams.find((t) => t.reconnectToken === token);
    if (!team) {
      const error = 'Invalid or expired reconnect session.';
      socket.emit('rejoin_failed', { roomCode: code, error });
      return { ok: false, error };
    }

    // Detach old socket mapping if any
    if (team.socketId && team.socketId !== socket.id) {
      this.socketToSession.delete(team.socketId);
    }

    team.socketId = socket.id;
    team.connected = true;
    team.isBot = false; // Reclaim human control if replaced by bot while away
    this.cancelEmptyRoomTimer(code);
    room.allHumansDisconnectedAt = null;
    room.lastActivityAt = Date.now();

    if (room.hostToken === team.reconnectToken || room.hostId === team.id) {
      room.hostId = team.id;
      room.hostSocketId = socket.id;
    }

    this.socketToSession.set(socket.id, { roomCode: code, teamId: team.id });
    socket.join(code);

    const state = this.serializeRoom(room);
    socket.emit('room_state', state);
    const statusPayload = {
      teamId: team.id,
      connected: true,
      isBot: false,
      hostId: room.hostId
    };
    if (typeof socket.to === 'function') {
      socket.to(code).emit('team_status_update', statusPayload);
    } else {
      this.io.to(code).emit('team_status_update', statusPayload);
    }

    return {
      ok: true,
      roomCode: code,
      teamId: team.id,
      reconnectToken: team.reconnectToken,
      state
    };
  }

  requestSync(socket, payload = {}) {
    let ctx = this.getSessionContext(socket);

    if (!ctx && payload?.roomCode && payload?.reconnectToken) {
      const code = String(payload.roomCode).trim().toUpperCase();
      const token = String(payload.reconnectToken).trim();
      const room = this.rooms.get(code);
      if (!room) {
        const error = 'Room no longer exists.';
        socket.emit('rejoin_failed', { roomCode: code, error });
        return { ok: false, error };
      }
      const team = room.teams.find((t) => t.reconnectToken === token);
      if (!team) {
        const error = 'Invalid or expired reconnect session.';
        socket.emit('rejoin_failed', { roomCode: code, error });
        return { ok: false, error };
      }
      if (team.socketId && team.socketId !== socket.id) {
        this.socketToSession.delete(team.socketId);
      }
      team.socketId = socket.id;
      team.connected = true;
      this.cancelEmptyRoomTimer(code);
      room.allHumansDisconnectedAt = null;
      if (room.hostToken === team.reconnectToken || room.hostId === team.id) {
        room.hostId = team.id;
        room.hostSocketId = socket.id;
      }
      this.socketToSession.set(socket.id, { roomCode: code, teamId: team.id });
      socket.join(code);
      ctx = { room, team };
    }

    if (!ctx) {
      return { ok: false, error: 'Not in a room.' };
    }

    const { room, team } = ctx;
    socket.join(room.code);
    const state = this.serializeRoom(room);
    socket.emit('room_state', state);
    return {
      ok: true,
      roomCode: room.code,
      teamId: team.id,
      reconnectToken: team.reconnectToken,
      state
    };
  }

  cancelEmptyRoomTimer(roomCode) {
    const t = this.emptyRoomTimers.get(roomCode);
    if (t) {
      clearTimeout(t);
      this.emptyRoomTimers.delete(roomCode);
    }
  }

  scheduleEmptyRoomCleanup(room) {
    this.cancelEmptyRoomTimer(room.code);
    const graceMs = 15 * 60 * 1000; // 15 minutes
    const timeout = setTimeout(() => {
      this.emptyRoomTimers.delete(room.code);
      const current = this.rooms.get(room.code);
      if (!current) return;
      const anyHumanOnline = current.teams.some((t) => !t.isBot && t.connected);
      if (!anyHumanOnline && current.allHumansDisconnectedAt !== null) {
        this.clearRoomTimers(current.code);
        this.rooms.delete(current.code);
      }
    }, graceMs);
    if (timeout.unref) timeout.unref();
    this.emptyRoomTimers.set(room.code, timeout);
  }

  handleDisconnect(socket) {
    this.banterCooldowns.delete(socket.id);
    this.reactionCooldowns.delete(socket.id);
    const session = this.socketToSession.get(socket.id);
    if (!session) return;

    this.socketToSession.delete(socket.id);
    const room = this.rooms.get(session.roomCode);
    if (!room) return;

    const team = room.teams.find((t) => t.id === session.teamId);
    if (team && team.socketId === socket.id) {
      team.connected = false;
      team.socketId = null;

      const anyHumanOnline = room.teams.some((t) => !t.isBot && t.connected);
      if (!anyHumanOnline) {
        room.allHumansDisconnectedAt = Date.now();
        this.scheduleEmptyRoomCleanup(room);
      }
      // Lightweight status delta instead of heavy full room_state
      this.io.to(room.code).emit('team_status_update', {
        teamId: team.id,
        connected: false,
        isBot: team.isBot,
        hostId: room.hostId
      });
    }
  }

  leaveRoom(socket) {
    const session = this.socketToSession.get(socket.id);
    if (!session) return { ok: true };

    const room = this.rooms.get(session.roomCode);
    this.socketToSession.delete(socket.id);
    socket.leave(session.roomCode);

    if (!room) return { ok: true };

    if (room.phase === ROOM_PHASES.LOBBY) {
      room.teams = room.teams.filter((t) => t.id !== session.teamId);
      if (room.teams.length === 0 || room.teams.every((t) => t.isBot)) {
        this.cancelEmptyRoomTimer(room.code);
        this.clearRoomTimers(room.code);
        this.rooms.delete(room.code);
        return { ok: true };
      }
      if (room.hostId === session.teamId) {
        const nextHuman = room.teams.find((t) => !t.isBot) || room.teams[0];
        room.hostId = nextHuman.id;
        room.hostToken = nextHuman.reconnectToken;
        room.hostSocketId = nextHuman.socketId;
      }
      this.broadcastRoomState(room);
    } else {
      const team = room.teams.find((t) => t.id === session.teamId);
      if (team) {
        team.connected = false;
        team.socketId = null;
        const anyHumanOnline = room.teams.some((t) => !t.isBot && t.connected);
        if (!anyHumanOnline) {
          room.allHumansDisconnectedAt = Date.now();
          this.scheduleEmptyRoomCleanup(room);
        }
        this.broadcastRoomState(room);
      }
    }
    return { ok: true };
  }

  updateTeamProfile(socket, payload = {}) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.phase !== ROOM_PHASES.LOBBY) {
      return { ok: false, error: 'Team customization is locked once the auction starts.' };
    }

    if (payload.teamName !== undefined) {
      team.teamName = this.sanitizeTeamName(payload.teamName, team.teamName);
    }
    if (payload.color !== undefined) {
      team.color = this.sanitizeColor(payload.color, team.color);
    }
    if (payload.logo !== undefined) {
      team.logo = this.sanitizeLogo(payload.logo, team.logo.value);
    }

    room.lastActivityAt = Date.now();
    this.broadcastRoomState(room);
    return { ok: true };
  }

  updateLobbySettings(socket, payload = {}) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.hostId !== team.id) {
      return { ok: false, error: 'Only the Host can update lobby rules.' };
    }
    if (room.phase !== ROOM_PHASES.LOBBY) {
      return { ok: false, error: 'Cannot change settings after auction starts.' };
    }

    if (payload.purseLimit !== undefined) {
      const purse = Number(payload.purseLimit);
      if (PURSE_OPTIONS.includes(purse)) {
        room.settings.purseLimit = purse;
        for (const t of room.teams) {
          t.purse = purse;
        }
      }
    }

    if (payload.squadMode !== undefined && SQUAD_MODES[payload.squadMode]) {
      const mode = SQUAD_MODES[payload.squadMode];
      room.settings.squadMode = mode.id;
      room.settings.minSquad = mode.minSquad;
      room.settings.maxSquad = mode.maxSquad;
      if (payload.playerOrder === undefined) {
        room.settings.playerOrder = mode.id === 'quick' ? 'random' : 'classic';
      }
    }

    if (payload.playerOrder === 'random' || payload.playerOrder === 'classic') {
      room.settings.playerOrder = payload.playerOrder;
    }

    if (typeof payload.enableTrading === 'boolean') {
      room.settings.enableTrading = payload.enableTrading;
    }

    if (PITCH_TYPES.includes(payload.pitchType)) {
      room.settings.pitchType = payload.pitchType;
    }

    room.lastActivityAt = Date.now();
    this.broadcastRoomState(room);
    return { ok: true };
  }

  addBotTeam(socket) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.hostId !== team.id) return { ok: false, error: 'Only the Host can add bots.' };
    if (room.phase !== ROOM_PHASES.LOBBY) return { ok: false, error: 'Cannot add teams mid-auction.' };
    if (room.teams.length >= MAX_TEAMS) return { ok: false, error: `Max ${MAX_TEAMS} teams reached.` };

    const usedNames = new Set(room.teams.map((t) => t.teamName));
    const preset =
      BOT_PRESETS.find((p) => !usedNames.has(p.name)) ||
      BOT_PRESETS[room.teams.length % BOT_PRESETS.length];

    const botTeam = {
      id: this.generateId('bot'),
      reconnectToken: this.generateToken(),
      socketId: null,
      connected: true,
      isBot: true,
      teamName: usedNames.has(preset.name) ? `Bot XI #${room.teams.length + 1}` : preset.name,
      color: preset.color,
      logo: { type: 'svg', value: preset.crest },
      purse: room.settings.purseLimit,
      squad: [],
      overseasCount: 0,
      tradesUsed: 0,
      playingXI: [],
      battingOrder: [],
      bowlingPlan: [],
      xiLocked: false
    };

    room.teams.push(botTeam);
    room.lastActivityAt = Date.now();
    this.broadcastRoomState(room);
    return { ok: true };
  }

  removeLobbyTeam(socket, targetTeamId) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.hostId !== team.id) return { ok: false, error: 'Only the Host can remove teams.' };
    if (room.phase !== ROOM_PHASES.LOBBY) return { ok: false, error: 'Cannot remove teams after start.' };
    if (targetTeamId === room.hostId) return { ok: false, error: 'Host cannot remove themselves.' };

    const target = room.teams.find((t) => t.id === targetTeamId);
    if (!target) return { ok: false, error: 'Team not found.' };

    if (target.socketId) {
      this.io.to(target.socketId).emit('kicked_from_room', { reason: 'Removed by Host.' });
      this.socketToSession.delete(target.socketId);
    }

    room.teams = room.teams.filter((t) => t.id !== targetTeamId);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  startAuction(socket) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.hostId !== team.id) {
      return { ok: false, error: 'Only the Host can start the auction.' };
    }
    if (room.phase !== ROOM_PHASES.LOBBY) {
      return { ok: false, error: 'Auction already started.' };
    }
    if (room.teams.length < MIN_TEAMS_TO_START) {
      return { ok: false, error: `Need at least ${MIN_TEAMS_TO_START} teams to start.` };
    }

    const { deck, reservePool, playerOrder, isTopStarsPool } = buildAuctionDeck(
      ALL_PLAYERS,
      room.settings,
      room.teams.length
    );

    room.phase = ROOM_PHASES.AUCTION;
    room.auction = {
      deck,
      reservePool,
      playerOrder,
      isTopStarsPool,
      currentIndex: -1,
      currentSet: isTopStarsPool ? 'Quick Auction: Top Stars' : AUCTION_SETS[0],
      currentPlayer: null,
      unsoldPool: [],
      soldCount: 0,
      currentBid: 0,
      highestBidderId: null,
      highestBidderName: null,
      highestBidderColor: null,
      bidHistory: [],
      passedTeams: new Set(),
      timer: INITIAL_TIMER_MAIN,
      maxTimer: INITIAL_TIMER_MAIN,
      lotEndsAt: null,
      timerSpeed: 1,
      paused: false,
      statusCue: '',
      lastResult: null,
      isAccelerated: false
    };

    room.lastActivityAt = Date.now();
    this.advanceToNextPlayer(room);
    return { ok: true };
  }

  placeBid(socket) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.phase !== ROOM_PHASES.AUCTION && room.phase !== ROOM_PHASES.ACCELERATED) {
      return { ok: false, error: 'Auction is not active.' };
    }
    if (room.auction.paused) {
      return { ok: false, error: 'Auction is paused by Host.' };
    }
    if (room.auction.lastResult || !room.auction.currentPlayer) {
      return { ok: false, error: 'Wait for the next player.' };
    }

    return this.executeBidForTeam(room, team);
  }

  executeBidForTeam(room, team) {
    const player = room.auction.currentPlayer;
    const validation = validateBid(room, team, player);
    if (!validation.valid) {
      return { ok: false, error: validation.reason };
    }

    const bidAmount = validation.nextBid;
    room.auction.currentBid = bidAmount;
    room.auction.highestBidderId = team.id;
    room.auction.highestBidderName = team.teamName;
    room.auction.highestBidderColor = team.color;
    const bidHistoryItem = {
      id: this.generateId('bid'),
      teamId: team.id,
      teamName: team.teamName,
      teamColor: team.color,
      amount: bidAmount,
      timestamp: Date.now()
    };
    room.auction.bidHistory.unshift(bidHistoryItem);
    if (room.auction.bidHistory.length > 25) {
      room.auction.bidHistory.length = 25;
    }

    // Anti-snipe timer reset to 8s and clear passedTeams so passed managers can reconsider
    this.setLotTimer(room, ANTI_SNIPE_RESET_SECONDS);
    room.auction.statusCue = '';
    room.auction.passedTeams = new Set();
    const serverTime = Date.now();
    room.lastActivityAt = serverTime;

    // Slim delta payload (no Base64 logos or full squads)
    this.io.to(room.code).emit('bid_update', {
      currentBid: bidAmount,
      highestBidderId: team.id,
      highestBidderName: team.teamName,
      highestBidderColor: team.color,
      bidHistoryItem,
      remainingSeconds: room.auction.timer,
      lotEndsAt: room.auction.lotEndsAt,
      passedTeams: [],
      statusCue: '',
      serverTime
    });
    this.io.to(room.code).emit('bid_placed', {
      teamId: team.id,
      teamName: team.teamName,
      amount: bidAmount
    });

    this.scheduleBotEvaluations(room);
    return { ok: true, amount: bidAmount, lotEndsAt: room.auction.lotEndsAt };
  }

  togglePause(socket) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.hostId !== team.id) return { ok: false, error: 'Only Host can pause/resume.' };
    if (room.phase !== ROOM_PHASES.AUCTION && room.phase !== ROOM_PHASES.ACCELERATED) {
      return { ok: false, error: 'Auction is not running.' };
    }

    room.auction.paused = !room.auction.paused;
    if (room.auction.paused) {
      room.auction.lotEndsAt = null;
    } else {
      this.setLotTimer(room, room.auction.timer);
      if (!room.auction.lastResult) {
        this.scheduleBotEvaluations(room);
      }
    }
    this.io.to(room.code).emit('timer_tick', {
      remainingSeconds: room.auction.timer,
      timer: room.auction.timer,
      lotEndsAt: room.auction.lotEndsAt,
      timerSpeed: room.auction.timerSpeed || 1,
      statusCue: room.auction.statusCue,
      paused: room.auction.paused,
      currentPlayerId: room.auction.currentPlayer?.id,
      serverTime: Date.now()
    });
    return { ok: true, paused: room.auction.paused };
  }

  skipCurrentPlayer(socket) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.hostId !== team.id) return { ok: false, error: 'Only Host can skip players.' };
    if (room.phase !== ROOM_PHASES.AUCTION && room.phase !== ROOM_PHASES.ACCELERATED) {
      return { ok: false, error: 'Auction is not running.' };
    }
    if (!room.auction.currentPlayer || room.auction.lastResult) {
      return { ok: false, error: 'Transition already in progress.' };
    }

    // host_skip_player immediately marks current player UNSOLD and advances
    this.resolveCurrentPlayer(room, { forceUnsold: true });
    return { ok: true };
  }

  passCurrentPlayer(socket) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.phase !== ROOM_PHASES.AUCTION && room.phase !== ROOM_PHASES.ACCELERATED) {
      return { ok: false, error: 'Auction is not running.' };
    }
    if (room.auction.paused) {
      return { ok: false, error: 'Auction is paused by Host.' };
    }
    const player = room.auction.currentPlayer;
    if (!player || room.auction.lastResult) {
      return { ok: false, error: 'Wait for the next player.' };
    }
    if (room.auction.highestBidderId === team.id) {
      return { ok: false, error: 'You already hold the highest bid.' };
    }

    const eligibility = validateBid(room, team, player);
    if (!eligibility.valid) {
      return { ok: false, error: eligibility.reason };
    }

    if (!room.auction.passedTeams) room.auction.passedTeams = new Set();
    room.auction.passedTeams.add(team.id);
    room.lastActivityAt = Date.now();

    // Auto-accelerate if all eligible non-bot teams (except current highest bidder) have passed
    const eligibleNonBots = room.teams.filter(
      (t) =>
        !t.isBot &&
        t.id !== room.auction.highestBidderId &&
        validateBid(room, t, player).valid
    );

    if (
      eligibleNonBots.length > 0 &&
      eligibleNonBots.every((t) => room.auction.passedTeams.has(t.id)) &&
      room.auction.timer > 2
    ) {
      this.setLotTimer(room, 2);
      room.auction.statusCue = 'Going twice...';
      this.io.to(room.code).emit('timer_tick', {
        remainingSeconds: 2,
        timer: 2,
        lotEndsAt: room.auction.lotEndsAt,
        timerSpeed: room.auction.timerSpeed || 1,
        statusCue: 'Going twice...',
        paused: room.auction.paused,
        currentPlayerId: player.id,
        serverTime: Date.now()
      });
      this.io.to(room.code).emit('toast', {
        message: 'All other teams passed — fast-forwarding!'
      });
    }

    this.io.to(room.code).emit('passed_teams_update', {
      passedTeamIds: [...room.auction.passedTeams]
    });
    return { ok: true };
  }

  fastForwardCurrentPlayer(socket) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.hostId !== team.id) return { ok: false, error: 'Only Host can fast-forward.' };
    if (room.phase !== ROOM_PHASES.AUCTION && room.phase !== ROOM_PHASES.ACCELERATED) {
      return { ok: false, error: 'Auction is not running.' };
    }
    if (room.auction.paused) {
      return { ok: false, error: 'Resume auction before fast-forwarding.' };
    }
    const player = room.auction.currentPlayer;
    if (!player || room.auction.lastResult) {
      return { ok: false, error: 'Transition already in progress.' };
    }

    const currentSpeed = room.auction.timerSpeed || 1;
    const nextSpeed = currentSpeed === 1 ? 2 : currentSpeed === 2 ? 3 : 1;
    room.auction.timerSpeed = nextSpeed;
    this.setLotTimer(room, room.auction.timer);
    room.lastActivityAt = Date.now();

    // Restart tick interval at 1x (1000ms), 2x (500ms), or 3x (333ms) without altering bids or timer
    this.startAuctionTick(room);

    this.io.to(room.code).emit('timer_tick', {
      remainingSeconds: room.auction.timer,
      timer: room.auction.timer,
      lotEndsAt: room.auction.lotEndsAt,
      timerSpeed: nextSpeed,
      statusCue: room.auction.statusCue,
      paused: room.auction.paused,
      currentPlayerId: player.id,
      serverTime: Date.now()
    });
    this.io.to(room.code).emit('toast', {
      message:
        nextSpeed > 1
          ? `Host enabled ${nextSpeed}x Fast-Forward speed!`
          : 'Host returned clock to 1x normal speed.'
    });

    return { ok: true, timerSpeed: nextSpeed };
  }

  triggerAcceleratedRound(socket) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.hostId !== team.id) return { ok: false, error: 'Only Host can trigger Accelerated Round.' };
    if (room.phase !== ROOM_PHASES.AUCTION) {
      return { ok: false, error: 'Accelerated Round can only be triggered during the main auction.' };
    }
    if (room.auction.unsoldPool.length === 0) {
      return { ok: false, error: 'No unsold players in the pool yet.' };
    }

    this.clearRoomTimers(room.code);
    this.startAcceleratedRound(room);
    return { ok: true };
  }

  endAuctionEarly(socket) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.hostId !== team.id) return { ok: false, error: 'Only Host can finish the auction.' };
    if (room.phase !== ROOM_PHASES.AUCTION && room.phase !== ROOM_PHASES.ACCELERATED) {
      return { ok: false, error: 'Auction is not running.' };
    }

    this.clearRoomTimers(room.code);
    this.finishAuctionAndEnterPlayingXI(room);
    return { ok: true };
  }

  replaceWithBot(socket, targetTeamId) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.hostId !== team.id) return { ok: false, error: 'Only Host can toggle bot takeover.' };
    const target = room.teams.find((t) => t.id === targetTeamId);
    if (!target) return { ok: false, error: 'Team not found.' };
    if (target.id === room.hostId) return { ok: false, error: 'Cannot replace Host with a bot.' };

    // Toggle bot takeover when player is AFK/connected, or enforce bot if disconnected
    const enableBot = !target.isBot;
    target.isBot = enableBot;

    if (enableBot) {
      target.connected = true;
      if (target.socketId) {
        this.io.to(target.socketId).emit('kicked_from_room', {
          reason: 'Host handed your team over to an Auto-Bid Bot.'
        });
        this.socketToSession.delete(target.socketId);
        target.socketId = null;
      }
      if (room.phase === ROOM_PHASES.TACTICS && !target.xiLocked) {
        const order = pickOptimalPlayingXI(target.squad);
        const squadMap = new Map(target.squad.map((p) => [p.id, p]));
        const xi = order.map((id) => squadMap.get(id)).filter(Boolean);
        target.playingXI = order;
        target.battingOrder = order;
        target.bowlingPlan = pickOptimalBowlingPlan(xi);
        target.xiLocked = true;
      }
    }

    this.broadcastRoomState(room);
    if (room.phase === ROOM_PHASES.AUCTION || room.phase === ROOM_PHASES.ACCELERATED) {
      this.scheduleBotEvaluations(room);
    }
    return { ok: true, isBot: target.isBot };
  }

  proposeTrade(socket, payload = {}) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.phase !== ROOM_PHASES.TRADE_WINDOW) {
      return { ok: false, error: 'Trading window is not open.' };
    }

    const toTeam = room.teams.find((t) => t.id === payload.targetTeamId);
    const validation = validateTrade(
      room,
      team,
      toTeam,
      payload.givePlayerIds,
      payload.receivePlayerIds
    );
    if (!validation.valid) {
      return { ok: false, error: validation.reason };
    }

    const trade = {
      id: this.generateId('trd'),
      fromTeamId: team.id,
      fromTeamName: team.teamName,
      fromTeamColor: team.color,
      toTeamId: toTeam.id,
      toTeamName: toTeam.teamName,
      toTeamColor: toTeam.color,
      givePlayers: validation.givePlayers,
      receivePlayers: validation.receivePlayers,
      createdAt: Date.now()
    };

    if (!Array.isArray(room.pendingTrades)) room.pendingTrades = [];
    room.pendingTrades.push(trade);
    room.lastActivityAt = Date.now();
    this.io.to(room.code).emit('toast', {
      message: `${team.teamName} sent a trade offer to ${toTeam.teamName}!`
    });
    this.broadcastRoomState(room);
    return { ok: true, trade };
  }

  acceptTrade(socket, payload = {}) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.phase !== ROOM_PHASES.TRADE_WINDOW) {
      return { ok: false, error: 'Trading window is closed.' };
    }

    const trade = (room.pendingTrades || []).find((t) => t.id === payload.tradeId);
    if (!trade) {
      return { ok: false, error: 'Trade offer no longer exists or was canceled.' };
    }
    if (trade.toTeamId !== team.id) {
      return { ok: false, error: 'Only the receiving manager can accept this trade.' };
    }

    const fromTeam = room.teams.find((t) => t.id === trade.fromTeamId);
    const giveIds = trade.givePlayers.map((p) => p.id);
    const receiveIds = trade.receivePlayers.map((p) => p.id);
    const validation = validateTrade(room, fromTeam, team, giveIds, receiveIds);
    if (!validation.valid) {
      room.pendingTrades = room.pendingTrades.filter((t) => t.id !== trade.id);
      this.broadcastRoomState(room);
      return { ok: false, error: validation.reason };
    }

    // Execute swap
    const giveSet = new Set(giveIds);
    const receiveSet = new Set(receiveIds);
    fromTeam.squad = [
      ...fromTeam.squad.filter((p) => !giveSet.has(p.id)),
      ...validation.receivePlayers
    ];
    team.squad = [
      ...team.squad.filter((p) => !receiveSet.has(p.id)),
      ...validation.givePlayers
    ];

    fromTeam.overseasCount = fromTeam.squad.filter((p) => p.isOverseas).length;
    team.overseasCount = team.squad.filter((p) => p.isOverseas).length;
    fromTeam.tradesUsed = (fromTeam.tradesUsed || 0) + 1;
    team.tradesUsed = (team.tradesUsed || 0) + 1;

    // Refresh optimal default tactics for both swapped squads
    for (const affected of [fromTeam, team]) {
      const order = pickOptimalPlayingXI(affected.squad);
      const map = new Map(affected.squad.map((p) => [p.id, p]));
      const xi = order.map((id) => map.get(id)).filter(Boolean);
      affected.playingXI = order;
      affected.battingOrder = order;
      affected.bowlingPlan = pickOptimalBowlingPlan(xi);
    }

    // Conflict resolution: cancel this trade & any pending offer involving swapped players or maxed-out teams
    const tradedPlayerIds = new Set([...giveIds, ...receiveIds]);
    room.pendingTrades = room.pendingTrades.filter((pending) => {
      if (pending.id === trade.id) return false;
      const pIds = [
        ...pending.givePlayers.map((p) => p.id),
        ...pending.receivePlayers.map((p) => p.id)
      ];
      if (pIds.some((id) => tradedPlayerIds.has(id))) return false;
      const fTeam = room.teams.find((t) => t.id === pending.fromTeamId);
      const tTeam = room.teams.find((t) => t.id === pending.toTeamId);
      if ((fTeam?.tradesUsed || 0) >= MAX_TRADES_PER_TEAM) return false;
      if ((tTeam?.tradesUsed || 0) >= MAX_TRADES_PER_TEAM) return false;
      return true;
    });

    if (!Array.isArray(room.tradeHistory)) room.tradeHistory = [];
    room.tradeHistory.unshift({
      ...trade,
      acceptedAt: Date.now()
    });

    room.lastActivityAt = Date.now();
    this.io.to(room.code).emit('toast', {
      message: `Trade completed: ${fromTeam.teamName} ⇄ ${team.teamName}!`
    });
    this.broadcastRoomState(room);
    return { ok: true };
  }

  declineTrade(socket, payload = {}) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    const trade = (room.pendingTrades || []).find((t) => t.id === payload.tradeId);
    if (!trade) return { ok: false, error: 'Trade offer not found.' };
    if (trade.toTeamId !== team.id && trade.fromTeamId !== team.id) {
      return { ok: false, error: 'Not authorized to decline this trade.' };
    }

    room.pendingTrades = room.pendingTrades.filter((t) => t.id !== trade.id);
    room.lastActivityAt = Date.now();
    this.broadcastRoomState(room);
    return { ok: true };
  }

  endTradingEarly(socket) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.hostId !== team.id) return { ok: false, error: 'Only Host can end trading early.' };
    if (room.phase !== ROOM_PHASES.TRADE_WINDOW) {
      return { ok: false, error: 'Not in Trading Window.' };
    }

    this.clearRoomTimers(room.code);
    room.pendingTrades = [];
    this.enterTacticsPhase(room, TACTICS_WITH_TRADING_SECONDS);
    return { ok: true };
  }

  submitPlayingXI(socket, payload) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.phase !== ROOM_PHASES.TACTICS) {
      return { ok: false, error: 'Tactics & Playing XI selection is not open.' };
    }

    const battingOrder = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.battingOrder)
      ? payload.battingOrder
      : payload?.playerIds;
    const bowlingPlan = Array.isArray(payload?.bowlingPlan) ? payload.bowlingPlan : null;

    const validation = validatePlayingXI(team.squad, battingOrder);
    if (!validation.valid) {
      return { ok: false, error: validation.reason };
    }

    const captainId =
      payload?.captainId !== undefined && payload?.captainId !== null
        ? payload.captainId
        : pickDefaultCaptainId(validation.selected);
    const impactPlayerId =
      payload?.impactPlayerId !== undefined && payload?.impactPlayerId !== null && payload?.impactPlayerId !== ''
        ? payload.impactPlayerId
        : null;

    const ciCheck = validateCaptainAndImpact(
      team.squad,
      validation.selected,
      captainId,
      impactPlayerId
    );
    if (!ciCheck.valid) {
      return { ok: false, error: ciCheck.reason };
    }

    let finalBowlingPlan;
    if (bowlingPlan) {
      const bowlCheck = validateBowlingPlan(validation.selected, bowlingPlan);
      if (!bowlCheck.valid) {
        return { ok: false, error: bowlCheck.reason };
      }
      finalBowlingPlan = bowlingPlan;
    } else {
      finalBowlingPlan = pickOptimalBowlingPlan(validation.selected);
    }

    team.playingXI = battingOrder;
    team.battingOrder = battingOrder;
    team.bowlingPlan = finalBowlingPlan;
    team.captainId = captainId;
    team.impactPlayerId = impactPlayerId;
    team.xiLocked = true;
    room.lastActivityAt = Date.now();

    // Check if all teams have locked their XI
    if (room.teams.every((t) => t.xiLocked)) {
      this.runMiniLeague(room);
    } else {
      this.broadcastRoomState(room);
    }

    return { ok: true };
  }

  forceStartLeague(socket) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.hostId !== team.id) return { ok: false, error: 'Only Host can start the mini-league.' };
    if (room.phase !== ROOM_PHASES.TACTICS) return { ok: false, error: 'Not in Tactics phase.' };

    for (const t of room.teams) {
      if (!t.xiLocked) {
        const order =
          t.battingOrder && t.battingOrder.length > 0
            ? t.battingOrder
            : pickOptimalPlayingXI(t.squad);
        const map = new Map(t.squad.map((p) => [p.id, p]));
        const xi = order.map((id) => map.get(id)).filter(Boolean);
        t.playingXI = order;
        t.battingOrder = order;
        t.bowlingPlan =
          t.bowlingPlan && t.bowlingPlan.length === 20
            ? t.bowlingPlan
            : pickOptimalBowlingPlan(xi);
        if (!t.captainId || !order.includes(t.captainId)) {
          t.captainId = pickDefaultCaptainId(xi);
        }
        if (!t.impactPlayerId) {
          t.impactPlayerId = pickDefaultImpactPlayerId(t.squad, order);
        }
        t.xiLocked = true;
      }
    }

    this.runMiniLeague(room);
    return { ok: true };
  }

  rematchLeague(socket) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.hostId !== team.id) return { ok: false, error: 'Only Host can re-simulate.' };
    if (room.phase !== ROOM_PHASES.SIMULATION) return { ok: false, error: 'Not in Simulation phase.' };

    this.runMiniLeague(room);
    return { ok: true };
  }

  playAgain(socket) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.hostId !== team.id) return { ok: false, error: 'Only Host can start a new season.' };

    this.clearRoomTimers(room.code);
    room.phase = ROOM_PHASES.LOBBY;
    room.auction = this.createEmptyAuctionState();
    room.banterFeed = [];
    room.pendingTrades = [];
    room.tradeHistory = [];
    room.tradeTimer = TRADE_WINDOW_SECONDS;
    room.playingXiTimer = PLAYING_XI_TIMER_SECONDS;
    room.tournament = null;
    room.liveMatch = null;
    room.leagueResult = null;
    for (const t of room.teams) {
      t.purse = room.settings.purseLimit;
      t.squad = [];
      t.overseasCount = 0;
      t.tradesUsed = 0;
      t.playingXI = [];
      t.battingOrder = [];
      t.bowlingPlan = [];
      t.captainId = null;
      t.impactPlayerId = null;
      t.xiLocked = false;
    }
    room.lastActivityAt = Date.now();
    this.broadcastRoomState(room);
    return { ok: true };
  }

  runMiniLeague(room) {
    this.clearRoomTimers(room.code);
    room.liveMatch = null;
    room.tournament = createTournamentState(room.teams, room.settings.pitchType || 'RANDOM');
    room.leagueResult = buildLeagueResultCompatibility(room.tournament);
    room.phase = ROOM_PHASES.SIMULATION;
    room.lastActivityAt = Date.now();
    this.broadcastRoomState(room);
  }

  watchNextMatch(socket) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.hostId !== team.id) return { ok: false, error: 'Only Host can launch matches.' };
    if (room.phase !== ROOM_PHASES.SIMULATION || !room.tournament) {
      return { ok: false, error: 'Tournament has not started yet.' };
    }
    if (room.liveMatch && room.liveMatch.status !== 'FINISHED') {
      return { ok: false, error: 'A match broadcast is already in progress.' };
    }

    const nextFixture = getNextPlayableFixture(room.tournament);
    if (!nextFixture) {
      return { ok: false, error: 'All tournament fixtures are already completed.' };
    }

    const teamsById = new Map(room.teams.map((t) => [t.id, t]));
    room.liveMatch = createLiveMatchState(nextFixture, teamsById, room.tournament.pitchType);
    room.lastActivityAt = Date.now();

    this.broadcastRoomState(room);
    this.io.to(room.code).emit('match_over_update', {
      match: serializeLiveMatch(room.liveMatch)
    });
    this.scheduleLiveMatchTicker(room);
    return { ok: true, match: serializeLiveMatch(room.liveMatch) };
  }

  scheduleLiveMatchTicker(room, initialDelayMs = null) {
    const entry = this.timers.get(room.code) || {};
    if (entry.tossTimeout) clearTimeout(entry.tossTimeout);
    if (entry.matchInterval) clearInterval(entry.matchInterval);
    if (entry.nextOverTimeout) clearTimeout(entry.nextOverTimeout);
    if (entry.superOverTimeout) clearTimeout(entry.superOverTimeout);
    if (entry.drsTimeout) clearTimeout(entry.drsTimeout);
    entry.tossTimeout = null;
    entry.matchInterval = null;
    entry.nextOverTimeout = null;
    entry.superOverTimeout = null;
    entry.drsTimeout = null;

    if (!room.liveMatch || room.liveMatch.status === 'FINISHED' || room.liveMatch.isMatchPaused) {
      this.timers.set(room.code, entry);
      return;
    }

    const emitOverPayload = () => {
      const snap = serializeLiveMatch(room.liveMatch);
      const lastOver = snap.lastOver;
      this.io.to(room.code).emit('match_over_update', {
        match: snap,
        balls: lastOver?.ballSnapshots || [],
        overSummary: lastOver?.overSummary || null,
        pacing: lastOver?.pacing || snap.pacing
      });
      if (lastOver?.nailBiterAlert) {
        this.io.to(room.code).emit('nail_biter_alert', {
          message: lastOver.nailBiterAlert,
          speed: 1,
          matchSpeed: '1x'
        });
      }
    };

    const triggerSuperOverSequence = () => {
      const e = this.timers.get(room.code) || {};
      if (e.nextOverTimeout) clearTimeout(e.nextOverTimeout);
      if (e.superOverTimeout) clearTimeout(e.superOverTimeout);
      e.nextOverTimeout = null;

      this.io.to(room.code).emit('super_over_start', {
        match: serializeLiveMatch(room.liveMatch)
      });

      e.superOverTimeout = setTimeout(() => {
        if (!this.rooms.has(room.code) || !room.liveMatch) return;
        simulateSuperOverInnings(room.liveMatch, 1);
        this.io.to(room.code).emit('super_over_update', {
          match: serializeLiveMatch(room.liveMatch)
        });

        const e2 = this.timers.get(room.code) || {};
        e2.superOverTimeout = setTimeout(() => {
          if (!this.rooms.has(room.code) || !room.liveMatch) return;
          simulateSuperOverInnings(room.liveMatch, 2);
          const result = buildFinalMatchResult(room.liveMatch);
          applyCompletedMatchToTournament(room.tournament, result);
          room.leagueResult = buildLeagueResultCompatibility(room.tournament);
          const snap = serializeLiveMatch(room.liveMatch);
          this.io.to(room.code).emit('super_over_update', { match: snap });
          emitOverPayload();
          this.broadcastRoomState(room);
        }, 1800);
        if (e2.superOverTimeout.unref) e2.superOverTimeout.unref();
        this.timers.set(room.code, e2);
      }, 2500);
      if (e.superOverTimeout.unref) e.superOverTimeout.unref();
      this.timers.set(room.code, e);
    };

    const runNextOverStep = () => {
      const e = this.timers.get(room.code) || {};
      e.nextOverTimeout = null;

      if (
        !this.rooms.has(room.code) ||
        room.phase !== ROOM_PHASES.SIMULATION ||
        !room.liveMatch ||
        room.liveMatch.status === 'FINISHED' ||
        room.liveMatch.isMatchPaused
      ) {
        this.timers.set(room.code, e);
        return;
      }

      const prevSubCount = (room.liveMatch.impactSubs || []).length;
      simulateNextOver(room.liveMatch);
      room.lastActivityAt = Date.now();

      const newSubs = (room.liveMatch.impactSubs || []).slice(prevSubCount);
      for (const sub of newSubs) {
        this.io.to(room.code).emit('impact_player_sub', sub);
      }

      if (room.liveMatch.status === 'SUPER_OVER_INTRO') {
        emitOverPayload();
        triggerSuperOverSequence();
        return;
      }

      if (room.liveMatch.status === 'FINISHED') {
        const result = buildFinalMatchResult(room.liveMatch);
        applyCompletedMatchToTournament(room.tournament, result);
        room.leagueResult = buildLeagueResultCompatibility(room.tournament);
        emitOverPayload();
        this.broadcastRoomState(room);
        return;
      }

      emitOverPayload();

      // Dynamic buffer before emitting the next over so client ball reveals + DRS + breathers finish cleanly
      const nextDelayMs =
        room.liveMatch.lastOver?.pacing?.totalDelayMs ||
        MATCH_SPEED_MS[room.liveMatch.speed] ||
        6800;

      if (!room.liveMatch.isMatchPaused) {
        e.nextOverTimeout = setTimeout(runNextOverStep, nextDelayMs);
        if (e.nextOverTimeout.unref) e.nextOverTimeout.unref();
      }
      this.timers.set(room.code, e);
    };

    if (room.liveMatch.status === 'SUPER_OVER_INTRO') {
      triggerSuperOverSequence();
    } else if (room.liveMatch.status === 'TOSS') {
      entry.tossTimeout = setTimeout(() => {
        entry.tossTimeout = null;
        if (!this.rooms.has(room.code) || !room.liveMatch || room.liveMatch.isMatchPaused) return;
        if (room.liveMatch.status === 'TOSS') {
          runNextOverStep();
        }
      }, TOSS_BANNER_DURATION_MS);
      if (entry.tossTimeout.unref) entry.tossTimeout.unref();
      this.timers.set(room.code, entry);
    } else {
      const waitMs =
        typeof initialDelayMs === 'number'
          ? initialDelayMs
          : room.liveMatch.lastOver?.pacing?.totalDelayMs || 500;
      entry.nextOverTimeout = setTimeout(runNextOverStep, waitMs);
      if (entry.nextOverTimeout.unref) entry.nextOverTimeout.unref();
      this.timers.set(room.code, entry);
    }
  }

  toggleMatchPause(socket, payload = {}) {
    let ctx = this.getSessionContext(socket);
    if (!ctx && payload?.roomCode && payload?.reconnectToken) {
      const code = String(payload.roomCode).trim().toUpperCase();
      const token = String(payload.reconnectToken).trim();
      const room = this.rooms.get(code);
      const team = room?.teams.find((t) => t.reconnectToken === token);
      if (room && team) ctx = { room, team };
    }
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    const isHost =
      room.hostId === team.id ||
      (payload?.reconnectToken && payload.reconnectToken === room.hostToken);
    if (!isHost) return { ok: false, error: 'Only Host can pause or resume the match.' };
    if (!room.liveMatch || room.liveMatch.status === 'FINISHED') {
      return { ok: false, error: 'No active live match.' };
    }

    const nextPaused = !room.liveMatch.isMatchPaused;
    room.liveMatch.isMatchPaused = nextPaused;
    room.lastActivityAt = Date.now();

    const entry = this.timers.get(room.code) || {};
    if (nextPaused) {
      if (entry.tossTimeout) clearTimeout(entry.tossTimeout);
      if (entry.matchInterval) clearInterval(entry.matchInterval);
      if (entry.nextOverTimeout) clearTimeout(entry.nextOverTimeout);
      entry.tossTimeout = null;
      entry.matchInterval = null;
      entry.nextOverTimeout = null;
      this.timers.set(room.code, entry);
    } else {
      // Resume cleanly after a short 500ms beat
      this.scheduleLiveMatchTicker(room, 500);
    }

    this.io.to(room.code).emit('match_pause_state', {
      isMatchPaused: nextPaused,
      speed: room.liveMatch.speed || 1,
      matchSpeed: `${room.liveMatch.speed || 1}x`
    });
    this.broadcastRoomState(room);
    return { ok: true, isMatchPaused: nextPaused };
  }

  cycleMatchSpeed(socket) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.hostId !== team.id) return { ok: false, error: 'Only Host can change match speed.' };
    if (!room.liveMatch || room.liveMatch.status === 'FINISHED') {
      return { ok: false, error: 'No active live match.' };
    }

    const idx = MATCH_SPEED_OPTIONS.indexOf(room.liveMatch.speed || 1);
    const nextSpeed = MATCH_SPEED_OPTIONS[(idx + 1) % MATCH_SPEED_OPTIONS.length];
    room.liveMatch.speed = nextSpeed;
    room.lastActivityAt = Date.now();

    if (room.liveMatch.status === 'LIVE' && !room.liveMatch.isMatchPaused) {
      this.scheduleLiveMatchTicker(room, nextSpeed >= 4 ? 300 : nextSpeed === 2 ? 700 : 1200);
    }

    this.io.to(room.code).emit('match_speed_update', {
      speed: nextSpeed,
      matchSpeed: `${nextSpeed}x`,
      isMatchPaused: Boolean(room.liveMatch.isMatchPaused)
    });
    this.broadcastRoomState(room);
    return { ok: true, speed: nextSpeed };
  }

  endLiveMatchEarly(socket) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.hostId !== team.id) return { ok: false, error: 'Only Host can skip to final result.' };
    if (!room.liveMatch) return { ok: false, error: 'No active match.' };

    const entry = this.timers.get(room.code);
    if (entry?.tossTimeout) clearTimeout(entry.tossTimeout);
    if (entry?.matchInterval) clearInterval(entry.matchInterval);
    if (entry?.nextOverTimeout) clearTimeout(entry.nextOverTimeout);
    if (entry?.superOverTimeout) clearTimeout(entry.superOverTimeout);
    if (entry?.drsTimeout) clearTimeout(entry.drsTimeout);

    if (room.liveMatch.status !== 'FINISHED') {
      room.liveMatch.isMatchPaused = false;
      finishMatchInstantly(room.liveMatch);
      const result = buildFinalMatchResult(room.liveMatch);
      applyCompletedMatchToTournament(room.tournament, result);
      room.leagueResult = buildLeagueResultCompatibility(room.tournament);
    }

    room.lastActivityAt = Date.now();
    this.io.to(room.code).emit('clear_drs');
    this.io.to(room.code).emit('match_over_update', {
      match: serializeLiveMatch(room.liveMatch),
      metaOnly: false,
      snapFinal: true
    });
    this.broadcastRoomState(room);
    return { ok: true, match: serializeLiveMatch(room.liveMatch) };
  }

  setBattingAggression(socket, payload = {}) {
    let ctx = this.getSessionContext(socket);
    if (!ctx && payload?.roomCode && payload?.reconnectToken) {
      const code = String(payload.roomCode).trim().toUpperCase();
      const token = String(payload.reconnectToken).trim();
      const room = this.rooms.get(code);
      const team = room?.teams.find((t) => t.reconnectToken === token);
      if (room && team) ctx = { room, team };
    }
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (!room.liveMatch || room.liveMatch.status === 'FINISHED') {
      return { ok: false, error: 'No live match in progress.' };
    }
    const innIdx = room.liveMatch.currentInnings === 1 ? 0 : 1;
    const activeInn = room.liveMatch.innings[innIdx];
    if (!activeInn || activeInn.battingTeamId !== team.id) {
      return { ok: false, error: 'Only the currently batting team can change aggression.' };
    }

    const res = applyBattingAggression(room.liveMatch, payload.stance);
    if (!res.ok) return res;

    room.lastActivityAt = Date.now();
    const serialized = serializeLiveMatch(room.liveMatch);
    this.io.to(room.code).emit('match_over_update', { match: serialized, metaOnly: true });
    this.io.to(room.code).emit('toast', {
      message: res.queued
        ? `${team.teamName} queued ${res.stance} batting stance (next over).`
        : `${team.teamName} set batting stance to ${res.stance}.`
    });
    return { ok: true, stance: res.stance, queued: res.queued, match: serialized };
  }

  requestBallChange(socket, payload = {}) {
    let ctx = this.getSessionContext(socket);
    if (!ctx && payload?.roomCode && payload?.reconnectToken) {
      const code = String(payload.roomCode).trim().toUpperCase();
      const token = String(payload.reconnectToken).trim();
      const room = this.rooms.get(code);
      const team = room?.teams.find((t) => t.reconnectToken === token);
      if (room && team) ctx = { room, team };
    }
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (!room.liveMatch || room.liveMatch.status === 'FINISHED') {
      return { ok: false, error: 'No live match in progress.' };
    }
    const innIdx = room.liveMatch.currentInnings === 1 ? 0 : 1;
    const activeInn = room.liveMatch.innings[innIdx];
    if (!activeInn || activeInn.bowlingTeamId !== team.id) {
      return { ok: false, error: 'Only the currently bowling team can request a ball change.' };
    }

    const res = applyBallChange(room.liveMatch, 'MANAGER');
    if (!res.ok) return res;

    room.lastActivityAt = Date.now();
    const serialized = serializeLiveMatch(room.liveMatch);
    this.io.to(room.code).emit('match_over_update', { match: serialized, metaOnly: true });
    this.io.to(room.code).emit('toast', {
      message: `🏐 ${team.teamName} swapped the wet ball! Dew penalty reduced.`
    });
    return { ok: true, match: serialized };
  }

  closeLiveMatch(socket) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.hostId !== team.id) return { ok: false, error: 'Only Host can close scorecard.' };
    if (!room.liveMatch) return { ok: true };

    if (room.liveMatch.status !== 'FINISHED') {
      return this.endLiveMatchEarly(socket);
    }

    room.liveMatch = null;
    room.lastActivityAt = Date.now();
    this.broadcastRoomState(room);
    return { ok: true };
  }

  simRemainingLeague(socket) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (room.hostId !== team.id) return { ok: false, error: 'Only Host can fast-forward league matches.' };
    if (room.phase !== ROOM_PHASES.SIMULATION || !room.tournament) {
      return { ok: false, error: 'Not in Tournament stage.' };
    }

    const entry = this.timers.get(room.code);
    if (entry?.tossTimeout) clearTimeout(entry.tossTimeout);
    if (entry?.matchInterval) clearInterval(entry.matchInterval);
    if (entry?.nextOverTimeout) clearTimeout(entry.nextOverTimeout);
    if (entry?.superOverTimeout) clearTimeout(entry.superOverTimeout);
    if (entry?.drsTimeout) clearTimeout(entry.drsTimeout);

    // Finish active live match if one is in progress
    if (room.liveMatch && room.liveMatch.status !== 'FINISHED') {
      finishMatchInstantly(room.liveMatch);
      const result = buildFinalMatchResult(room.liveMatch);
      applyCompletedMatchToTournament(room.tournament, result);
    }
    room.liveMatch = null;
    this.io.to(room.code).emit('clear_drs');

    const teamsById = new Map(room.teams.map((t) => [t.id, t]));
    simulateAllRemainingLeagueFixtures(room.tournament, teamsById);
    room.leagueResult = buildLeagueResultCompatibility(room.tournament);
    room.lastActivityAt = Date.now();
    this.broadcastRoomState(room);
    return { ok: true };
  }

  sendBanter(socket, payload = {}) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (payload.roomCode && String(payload.roomCode).trim().toUpperCase() !== room.code) {
      return { ok: false, error: 'Room mismatch.' };
    }

    const now = Date.now();
    const lastSent = this.banterCooldowns.get(socket.id) || 0;
    if (now - lastSent < 1000) {
      return { ok: false, error: 'Slow down! Wait 1s between banter messages.' };
    }

    const cleanText = typeof payload.text === 'string' ? payload.text.trim().slice(0, 120) : '';
    if (!cleanText) {
      return { ok: false, error: 'Message cannot be empty.' };
    }

    this.banterCooldowns.set(socket.id, now);
    if (!Array.isArray(room.banterFeed)) room.banterFeed = [];

    const entry = {
      id: this.generateId('msg'),
      teamId: team.id,
      teamName: team.teamName,
      teamColor: team.color,
      teamLogo: team.logo,
      text: cleanText,
      isTaunt: Boolean(payload.isTaunt),
      timestamp: now
    };

    room.banterFeed.push(entry);
    if (room.banterFeed.length > 30) {
      room.banterFeed.splice(0, room.banterFeed.length - 30);
    }

    room.lastActivityAt = now;
    this.io.to(room.code).emit('new_banter', entry);
    return { ok: true, message: entry };
  }

  sendReaction(socket, payload = {}) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;

    if (payload.roomCode && String(payload.roomCode).trim().toUpperCase() !== room.code) {
      return { ok: false, error: 'Room mismatch.' };
    }

    const ALLOWED_EMOJIS = new Set(['🔥', '💸', '😂', '💀', '👏', '🤫']);
    const emoji = String(payload.emoji || '').trim();
    if (!ALLOWED_EMOJIS.has(emoji)) {
      return { ok: false, error: 'Unsupported reaction emoji.' };
    }

    const now = Date.now();
    const lastReact = this.reactionCooldowns.get(socket.id) || 0;
    if (now - lastReact < 500) {
      return { ok: false, error: 'Reaction throttled (500ms).' };
    }

    this.reactionCooldowns.set(socket.id, now);
    room.lastActivityAt = now;

    const reaction = {
      id: this.generateId('rxn'),
      emoji,
      teamName: team.teamName,
      teamColor: team.color
    };

    this.io.to(room.code).emit('new_reaction', reaction);
    return { ok: true, reaction };
  }

  advanceToNextPlayer(room) {
    this.clearRoomTimers(room.code);
    const auction = room.auction;
    auction.currentIndex += 1;
    auction.lastResult = null;
    auction.currentBid = 0;
    auction.highestBidderId = null;
    auction.highestBidderName = null;
    auction.highestBidderColor = null;
    auction.bidHistory = [];
    auction.passedTeams = new Set();
    auction.statusCue = '';

    // Skip any player if all teams are at maxSquad
    const allTeamsFull = room.teams.every((t) => t.squad.length >= room.settings.maxSquad);
    const anyTeamUnderMin = room.teams.some((t) => t.squad.length < room.settings.minSquad);
    if (allTeamsFull || auction.currentIndex >= auction.deck.length) {
      if (
        !auction.isAccelerated &&
        !allTeamsFull &&
        (auction.unsoldPool.length > 0 || (anyTeamUnderMin && auction.reservePool?.length > 0))
      ) {
        if (auction.unsoldPool.length === 0 && auction.reservePool?.length > 0) {
          auction.unsoldPool = [...auction.reservePool];
          auction.reservePool = [];
        }
        this.startAcceleratedRound(room);
      } else {
        this.finishAuctionAndEnterPlayingXI(room);
      }
      return;
    }

    const nextPlayer = auction.deck[auction.currentIndex];
    auction.currentPlayer = nextPlayer;
    auction.currentSet = auction.isAccelerated
      ? 'Accelerated Round'
      : auction.isTopStarsPool
      ? 'Quick Auction: Top Stars'
      : auction.playerOrder === 'random'
      ? 'Random Mix'
      : nextPlayer.set;
    const startSec = auction.isAccelerated ? INITIAL_TIMER_ACCELERATED : INITIAL_TIMER_MAIN;
    auction.maxTimer = startSec;
    auction.timerSpeed = 1; // Auto-reset to 1x when a new player loads
    this.setLotTimer(room, startSec);

    this.broadcastRoomState(room);
    this.startAuctionTick(room);
    this.scheduleBotEvaluations(room);
  }

  getTickIntervalMs(speed = 1) {
    return speed === 3 ? 333 : speed === 2 ? 500 : 1000;
  }

  setLotTimer(room, remainingSeconds) {
    const secs = Math.max(0, remainingSeconds);
    room.auction.timer = secs;
    if (room.auction.paused || secs <= 0) {
      room.auction.lotEndsAt = null;
    } else {
      const intervalMs = this.getTickIntervalMs(room.auction.timerSpeed || 1);
      room.auction.lotEndsAt = Date.now() + secs * intervalMs;
    }
  }

  startAcceleratedRound(room) {
    room.phase = ROOM_PHASES.ACCELERATED;
    room.auction.isAccelerated = true;
    room.auction.deck = [...room.auction.unsoldPool];
    room.auction.unsoldPool = [];
    room.auction.currentIndex = -1;
    room.auction.currentSet = 'Accelerated Round';
    room.auction.paused = false;

    this.io.to(room.code).emit('phase_banner', {
      title: 'ACCELERATED ROUND',
      subtitle: `${room.auction.deck.length} unsold players return — 10s rapid clock!`
    });

    this.advanceToNextPlayer(room);
  }

  startAuctionTick(room) {
    const existing = this.timers.get(room.code);
    if (existing?.tickInterval) {
      clearInterval(existing.tickInterval);
      existing.tickInterval = null;
    }

    const speed = room.auction.timerSpeed || 1;
    const intervalMs = this.getTickIntervalMs(speed);

    const timerHandle = setInterval(() => {
      if (!this.rooms.has(room.code)) {
        clearInterval(timerHandle);
        return;
      }
      if (room.auction.paused || room.auction.lastResult || !room.auction.currentPlayer) {
        return;
      }

      const nextSecs = Math.max(0, room.auction.timer - 1);
      room.auction.timer = nextSecs;
      const now = Date.now();
      room.auction.lotEndsAt = nextSecs > 0 ? now + nextSecs * intervalMs : null;

      if (nextSecs === 3) {
        room.auction.statusCue = 'Going once...';
      } else if (nextSecs === 2 || nextSecs === 1) {
        room.auction.statusCue = 'Going twice...';
      } else if (nextSecs === 0) {
        this.resolveCurrentPlayer(room);
        return;
      } else {
        room.auction.statusCue = '';
      }

      // Slim delta payload ONLY — never broadcast Base64 logos or squads every second
      this.io.to(room.code).emit('timer_tick', {
        remainingSeconds: room.auction.timer,
        timer: room.auction.timer,
        lotEndsAt: room.auction.lotEndsAt,
        timerSpeed: room.auction.timerSpeed || 1,
        statusCue: room.auction.statusCue,
        paused: room.auction.paused,
        currentPlayerId: room.auction.currentPlayer.id,
        serverTime: now
      });
    }, intervalMs);

    const entry = this.timers.get(room.code) || {};
    entry.tickInterval = timerHandle;
    this.timers.set(room.code, entry);
  }

  resolveCurrentPlayer(room, { forceUnsold = false } = {}) {
    this.clearRoomTimers(room.code);
    const auction = room.auction;
    const player = auction.currentPlayer;
    if (!player) return;

    if (!forceUnsold && auction.highestBidderId) {
      const winner = room.teams.find((t) => t.id === auction.highestBidderId);
      const soldPrice = auction.currentBid;
      if (winner) {
        winner.purse -= soldPrice;
        winner.squad.push({
          ...player,
          soldPrice,
          boughtInSet: auction.currentSet
        });
        if (player.isOverseas) {
          winner.overseasCount += 1;
        }
        auction.soldCount += 1;
        auction.statusCue = 'SOLD!';
        auction.lastResult = {
          status: 'SOLD',
          player,
          teamId: winner.id,
          teamName: winner.teamName,
          teamColor: winner.color,
          amount: soldPrice
        };

        this.io.to(room.code).emit('player_resolved', {
          status: 'SOLD',
          playerName: player.name,
          teamName: winner.teamName,
          amount: soldPrice
        });
      }
    } else {
      auction.unsoldPool.push(player);
      auction.statusCue = 'UNSOLD!';
      auction.lastResult = {
        status: 'UNSOLD',
        player
      };

      this.io.to(room.code).emit('player_resolved', {
        status: 'UNSOLD',
        playerName: player.name
      });
    }

    this.broadcastRoomState(room);

    const revealTimeout = setTimeout(() => {
      if (this.rooms.has(room.code)) {
        this.advanceToNextPlayer(room);
      }
    }, REVEAL_DURATION_MS);

    const entry = this.timers.get(room.code) || {};
    entry.revealTimeout = revealTimeout;
    this.timers.set(room.code, entry);
  }

  scheduleBotEvaluations(room) {
    const entry = this.timers.get(room.code) || {};
    if (entry.botTimeout) {
      clearTimeout(entry.botTimeout);
      entry.botTimeout = null;
    }

    const hasBots = room.teams.some((t) => t.isBot);
    if (!hasBots || room.auction.paused || room.auction.lastResult || !room.auction.currentPlayer) {
      this.timers.set(room.code, entry);
      return;
    }

    const delayMs = room.auction.isAccelerated
      ? 1100 + Math.floor(Math.random() * 1400)
      : 1500 + Math.floor(Math.random() * 2000);

    entry.botTimeout = setTimeout(() => {
      if (!this.rooms.has(room.code)) return;
      if (room.auction.paused || room.auction.lastResult || !room.auction.currentPlayer) return;

      const player = room.auction.currentPlayer;
      const bots = fisherYatesShuffle(room.teams.filter((t) => t.isBot));

      let bestBot = null;
      let bestMaxVal = 0;

      for (const bot of bots) {
        const check = validateBid(room, bot, player);
        if (!check.valid) continue;
        const maxVal = calculateBotMaxValuation(room, bot, player);
        if (check.nextBid <= maxVal && maxVal > bestMaxVal) {
          bestMaxVal = maxVal;
          bestBot = bot;
        }
      }

      if (bestBot) {
        this.executeBidForTeam(room, bestBot);
      }
    }, delayMs);

    this.timers.set(room.code, entry);
  }

  finishAuctionAndEnterPlayingXI(room) {
    this.clearRoomTimers(room.code);

    // Ensure every team meets minSquad using remaining unsold or budget players if needed
    const ownedIds = new Set(room.teams.flatMap((t) => t.squad.map((p) => p.id)));
    const availablePool = [
      ...room.auction.unsoldPool,
      ...ALL_PLAYERS.filter((p) => !ownedIds.has(p.id))
    ].sort((a, b) => a.basePrice - b.basePrice || b.ratings.overall - a.ratings.overall);

    for (const team of room.teams) {
      while (team.squad.length < room.settings.minSquad && team.purse >= 20) {
        const candidateIdx = availablePool.findIndex((p) => {
          if (ownedIds.has(p.id)) return false;
          if (p.isOverseas && team.overseasCount >= MAX_OVERSEAS_SQUAD) return false;
          const remainingAfter = Math.max(0, room.settings.minSquad - (team.squad.length + 1));
          return team.purse - 20 >= remainingAfter * 20;
        });
        if (candidateIdx === -1) break;
        const [picked] = availablePool.splice(candidateIdx, 1);
        ownedIds.add(picked.id);
        team.purse -= 20;
        team.squad.push({
          ...picked,
          soldPrice: 20,
          boughtInSet: 'Auto-Draft Fill'
        });
        if (picked.isOverseas) team.overseasCount += 1;
      }
    }

    // Prepare default optimal tactics for all teams
    for (const team of room.teams) {
      team.tradesUsed = 0;
      const order = pickOptimalPlayingXI(team.squad);
      const squadMap = new Map(team.squad.map((p) => [p.id, p]));
      const xi = order.map((id) => squadMap.get(id)).filter(Boolean);
      team.playingXI = order;
      team.battingOrder = order;
      team.bowlingPlan = pickOptimalBowlingPlan(xi);
      team.xiLocked = Boolean(team.isBot);
    }

    room.pendingTrades = [];
    room.tradeHistory = [];
    room.auction.currentPlayer = null;
    room.auction.lastResult = null;
    room.lastActivityAt = Date.now();

    if (room.settings.enableTrading !== false) {
      this.enterTradeWindow(room);
    } else {
      this.enterTacticsPhase(room, TACTICS_NO_TRADING_SECONDS);
    }
  }

  enterTradeWindow(room) {
    this.clearRoomTimers(room.code);
    room.phase = ROOM_PHASES.TRADE_WINDOW;
    room.tradeTimer = TRADE_WINDOW_SECONDS;
    room.lastActivityAt = Date.now();
    this.broadcastRoomState(room);

    const tradeInterval = setInterval(() => {
      if (!this.rooms.has(room.code) || room.phase !== ROOM_PHASES.TRADE_WINDOW) {
        clearInterval(tradeInterval);
        return;
      }
      room.tradeTimer = Math.max(0, room.tradeTimer - 1);
      this.io.to(room.code).emit('trade_timer_tick', { timer: room.tradeTimer });

      if (room.tradeTimer === 0) {
        clearInterval(tradeInterval);
        room.pendingTrades = [];
        this.enterTacticsPhase(room, TACTICS_WITH_TRADING_SECONDS);
      }
    }, 1000);
    if (tradeInterval.unref) tradeInterval.unref();

    const entry = this.timers.get(room.code) || {};
    entry.tradeInterval = tradeInterval;
    this.timers.set(room.code, entry);
  }

  enterTacticsPhase(room) {
    this.clearRoomTimers(room.code);

    for (const team of room.teams) {
      const order =
        team.battingOrder && team.battingOrder.length > 0
          ? team.battingOrder
          : pickOptimalPlayingXI(team.squad);
      const squadMap = new Map(team.squad.map((p) => [p.id, p]));
      const xi = order.map((id) => squadMap.get(id)).filter(Boolean);
      team.playingXI = order;
      team.battingOrder = order;
      team.bowlingPlan =
        team.bowlingPlan && team.bowlingPlan.length === 20
          ? team.bowlingPlan
          : pickOptimalBowlingPlan(xi);
      team.captainId =
        team.captainId && order.includes(team.captainId)
          ? team.captainId
          : pickDefaultCaptainId(xi);
      team.impactPlayerId =
        team.impactPlayerId && !order.includes(team.impactPlayerId)
          ? team.impactPlayerId
          : pickDefaultImpactPlayerId(team.squad, order);
      team.xiLocked = Boolean(team.isBot);
    }

    room.phase = ROOM_PHASES.TACTICS;
    room.playingXiTimer = null; // Untimed Tactics phase — auto-advances when all human teams lock in
    room.lastActivityAt = Date.now();
    this.broadcastRoomState(room);
  }

  clearRoomTimers(roomCode) {
    const entry = this.timers.get(roomCode);
    if (!entry) return;
    if (entry.tickInterval) clearInterval(entry.tickInterval);
    if (entry.revealTimeout) clearTimeout(entry.revealTimeout);
    if (entry.botTimeout) clearTimeout(entry.botTimeout);
    if (entry.tradeInterval) clearInterval(entry.tradeInterval);
    if (entry.xiInterval) clearInterval(entry.xiInterval);
    if (entry.tossTimeout) clearTimeout(entry.tossTimeout);
    if (entry.matchInterval) clearInterval(entry.matchInterval);
    if (entry.nextOverTimeout) clearTimeout(entry.nextOverTimeout);
    if (entry.superOverTimeout) clearTimeout(entry.superOverTimeout);
    if (entry.drsTimeout) clearTimeout(entry.drsTimeout);
    this.timers.delete(roomCode);
  }

  getSessionContext(socket) {
    const session = this.socketToSession.get(socket.id);
    if (!session) return null;
    const room = this.rooms.get(session.roomCode);
    if (!room) return null;
    const team = room.teams.find((t) => t.id === session.teamId);
    if (!team) return null;
    return { room, team };
  }

  createEmptyAuctionState() {
    return {
      deck: [],
      reservePool: [],
      playerOrder: 'random',
      isTopStarsPool: false,
      currentIndex: -1,
      currentSet: AUCTION_SETS[0],
      currentPlayer: null,
      unsoldPool: [],
      soldCount: 0,
      currentBid: 0,
      highestBidderId: null,
      highestBidderName: null,
      highestBidderColor: null,
      bidHistory: [],
      passedTeams: new Set(),
      timer: INITIAL_TIMER_MAIN,
      maxTimer: INITIAL_TIMER_MAIN,
      lotEndsAt: null,
      timerSpeed: 1,
      paused: false,
      statusCue: '',
      lastResult: null,
      isAccelerated: false
    };
  }

  serializeRoom(room) {
    return {
      code: room.code,
      hostId: room.hostId,
      phase: room.phase,
      settings: room.settings,
      teams: room.teams.map(({ reconnectToken, socketId, ...publicTeam }) => publicTeam),
      auction: {
        currentIndex: room.auction.currentIndex,
        totalInDeck: room.auction.deck.length,
        currentSet: room.auction.currentSet,
        setBanner: room.auction.isAccelerated
          ? 'ACCELERATED ROUND'
          : room.auction.isTopStarsPool
          ? 'QUICK AUCTION: TOP STARS'
          : room.auction.playerOrder === 'random'
          ? 'RANDOM MIX: ALL PLAYERS'
          : SET_DISPLAY_NAMES[room.auction.currentSet] || room.auction.currentSet,
        remainingInSet:
          room.auction.isAccelerated || room.auction.playerOrder === 'random'
            ? Math.max(0, room.auction.deck.length - (room.auction.currentIndex + 1))
            : room.auction.deck
                .slice(room.auction.currentIndex + 1)
                .filter((p) => p.set === room.auction.currentSet).length,
        currentPlayer: room.auction.currentPlayer,
        unsoldCount: room.auction.unsoldPool.length,
        soldCount: room.auction.soldCount,
        currentBid: room.auction.currentBid,
        highestBidderId: room.auction.highestBidderId,
        highestBidderName: room.auction.highestBidderName,
        highestBidderColor: room.auction.highestBidderColor,
        bidHistory: room.auction.bidHistory,
        passedTeamIds: room.auction.passedTeams ? [...room.auction.passedTeams] : [],
        timer: room.auction.timer,
        remainingSeconds: room.auction.timer,
        maxTimer: room.auction.maxTimer,
        lotEndsAt: room.auction.lotEndsAt ?? null,
        timerSpeed: room.auction.timerSpeed || 1,
        paused: room.auction.paused,
        statusCue: room.auction.statusCue,
        lastResult: room.auction.lastResult,
        isAccelerated: room.auction.isAccelerated,
        upcomingPlayers: room.auction.deck
          .slice(room.auction.currentIndex + 1, room.auction.currentIndex + 5)
          .map((p) => ({
            id: p.id,
            name: p.name,
            role: p.role,
            set: p.set,
            basePrice: p.basePrice,
            isOverseas: p.isOverseas
          }))
      },
      playingXiTimer: null,
      tradeTimer: room.tradeTimer ?? TRADE_WINDOW_SECONDS,
      pendingTrades: room.pendingTrades || [],
      tradeHistory: room.tradeHistory || [],
      timerSpeed: room.auction.timerSpeed || 1,
      banterFeed: room.banterFeed || [],
      tournament: serializeTournament(room.tournament, room.liveMatch),
      leagueResult: room.leagueResult,
      serverTime: Date.now()
    };
  }

  broadcastRoomState(room) {
    this.io.to(room.code).emit('room_state', this.serializeRoom(room));
  }

  cleanupOldRooms() {
    const now = Date.now();
    const emptyGraceCutoff = now - 15 * 60 * 1000; // 15 minutes when all humans disconnected
    const maxIdleCutoff = now - 4 * 60 * 60 * 1000;
    for (const [code, room] of this.rooms.entries()) {
      const emptyExpired =
        room.allHumansDisconnectedAt !== null && room.allHumansDisconnectedAt < emptyGraceCutoff;
      if (emptyExpired || room.lastActivityAt < maxIdleCutoff) {
        this.cancelEmptyRoomTimer(code);
        this.clearRoomTimers(code);
        this.rooms.delete(code);
      }
    }
  }
}
