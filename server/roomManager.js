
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
  getNextDeliveryDelayMs,
  serializeLiveMatch,
  getEligibleBowlersForNextOver,
  setNextOverBowler,
  queueNextBowler as applyQueueNextBowler,
  queueNextBatter as applyQueueNextBatter,
  triggerLiveImpactSub as applyLiveImpactSub,
  applyMatchTeamTactics,
  triggerStrategicTimeout,
  resolvePendingDrs,
  applyTossDecision,
  applyBallChange
} from './engine/matchEngine.js';
import {
  createTournamentState,
  applyCompletedMatchToTournament,
  getNextPlayableFixture,
  simulateAllRemainingLeagueFixtures,
  serializeTournament,
  buildLeagueResultCompatibility,
  buildSeasonSummary
} from './engine/tournamentEngine.js';
import {
  persistAuctionRosters,
  persistMatchResult,
  persistSeasonCompletion
} from './services/tournamentPersistence.js';
import {
  buildDeliveryEventFromSnapshot,
  normalizeTactics
} from './engine/deliveryTelemetryAdapter.js';
import {
  BATTING_AGGRESSION_OPTIONS,
  BOWLING_INTENT_OPTIONS,
  FIELD_PRESET_OPTIONS
} from './engine/battingStyles.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const playersPath = path.join(__dirname, 'data', 'players.json');
const ALL_PLAYERS = JSON.parse(fs.readFileSync(playersPath, 'utf-8'));

// Startup assertion: verify every player has a valid 3-Personality assignment
const VALID_PERSONALITIES = new Set(['AGGRESSIVE', 'COOL', 'CALCULATED']);
const personalityCounts = { AGGRESSIVE: 0, COOL: 0, CALCULATED: 0 };
const missingPersonalities = [];
for (const p of ALL_PLAYERS) {
  if (!VALID_PERSONALITIES.has(p.personality)) {
    missingPersonalities.push(`${p.id}:${p.name}`);
  } else {
    personalityCounts[p.personality] += 1;
  }
}
if (missingPersonalities.length > 0) {
  console.warn(
    `[PERSONALITY AUDIT] WARNING: ${missingPersonalities.length} players missing valid personality: ${missingPersonalities.join(', ')}`
  );
} else {
  console.log(
    `[PERSONALITY AUDIT] OK (${ALL_PLAYERS.length} players): ${personalityCounts.AGGRESSIVE} AGGRESSIVE / ${personalityCounts.COOL} COOL / ${personalityCounts.CALCULATED} CALCULATED`
  );
}

// Startup assertion: verify explicit bowlingType (52 PACE / 34 SPIN / 66 null)
const bowlingTypeCounts = { PACE: 0, SPIN: 0, null: 0 };
for (const p of ALL_PLAYERS) {
  if (p.bowlingType === 'PACE') bowlingTypeCounts.PACE += 1;
  else if (p.bowlingType === 'SPIN') bowlingTypeCounts.SPIN += 1;
  else bowlingTypeCounts.null += 1;
}
if (
  bowlingTypeCounts.PACE !== 52 ||
  bowlingTypeCounts.SPIN !== 34 ||
  bowlingTypeCounts.null !== 66
) {
  console.warn('[BOWLING TYPE AUDIT] Unexpected counts:', bowlingTypeCounts);
} else {
  console.log(
    `[BOWLING TYPE AUDIT] OK (${ALL_PLAYERS.length} players): ${bowlingTypeCounts.PACE} PACE / ${bowlingTypeCounts.SPIN} SPIN / ${bowlingTypeCounts.null} null`
  );
}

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
      logo.type === 'emoji' &&
      typeof logo.value === 'string' &&
      logo.value.trim().length > 0 &&
      logo.value.length <= 16
    ) {
      return { type: 'emoji', value: logo.value.trim() };
    }
    if (
      logo.type === 'upload' &&
      typeof logo.value === 'string' &&
      ((logo.value.startsWith('data:image/') && logo.value.length <= 75000) ||
        (/^https?:\/\//i.test(logo.value) && logo.value.length <= 500))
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
    if (room.liveMatch) {
      const innIdx = room.liveMatch.currentInnings === 1 ? 0 : 1;
      const inn = room.liveMatch.innings[innIdx];
      socket.emit('my_queue_state', {
        queuedNextBowlerId: inn?.bowlingTeamId === team.id ? room.liveMatch.queuedNextBowlerId : null,
        queuedNextBatterId: inn?.battingTeamId === team.id ? room.liveMatch.queuedNextBatterId : null
      });
    }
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
    if (room.auction.rtmDecision) {
      return { ok: false, error: 'Waiting for Right to Match (RTM) decision.' };
    }
    if (room.auction.lastResult || !room.auction.currentPlayer) {
      return { ok: false, error: 'Wait for the next player.' };
    }

    return this.executeBidForTeam(room, team);
  }

  executeBidForTeam(room, team) {
    const player = room.auction.currentPlayer;
    if (room.auction.passedTeams?.has(team.id)) {
      return { ok: false, error: 'You have already passed on this player' };
    }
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

    // Anti-snipe timer reset to 8s; keep passedTeams PERMANENT for this lot!
    this.setLotTimer(room, ANTI_SNIPE_RESET_SECONDS);
    room.auction.statusCue = '';
    if (!room.auction.passedTeams) room.auction.passedTeams = new Set();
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
      passedTeams: [...room.auction.passedTeams],
      statusCue: '',
      serverTime
    });
    this.io.to(room.code).emit('bid_placed', {
      teamId: team.id,
      teamName: team.teamName,
      amount: bidAmount
    });

    // Instant Auto-Hammer check after every bid
    if (this.checkAutoHammer(room)) {
      return { ok: true, amount: bidAmount, autoHammered: true };
    }

    this.scheduleBotEvaluations(room);
    return { ok: true, amount: bidAmount, lotEndsAt: room.auction.lotEndsAt };
  }

  checkAutoHammer(room) {
    const player = room.auction.currentPlayer;
    if (!player || room.auction.lastResult) return false;
    const passed = room.auction.passedTeams || new Set();
    const eligibleCompetingTeams = room.teams.filter(
      (t) =>
        t.id !== room.auction.highestBidderId &&
        !passed.has(t.id) &&
        validateBid(room, t, player).valid
    );

    if (eligibleCompetingTeams.length === 0) {
      this.io.to(room.code).emit('toast', {
        message: room.auction.highestBidderId
          ? 'No eligible competing bidders left — SOLD!'
          : 'All eligible teams passed — UNSOLD!'
      });
      this.resolveCurrentPlayer(room);
      return true;
    }
    return false;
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
    if (room.auction.passedTeams.has(team.id)) {
      return { ok: false, error: 'You have already passed on this player' };
    }
    room.auction.passedTeams.add(team.id);
    room.lastActivityAt = Date.now();

    this.io.to(room.code).emit('passed_teams_update', {
      passedTeamIds: [...room.auction.passedTeams]
    });

    // Instant Auto-Hammer: resolve immediately as SOLD or UNSOLD if 0 eligible competing teams remain
    const hammered = this.checkAutoHammer(room);
    return { ok: true, autoHammered: hammered };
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
    try {
      this.clearRoomTimers(room.code);
      room.liveMatch = null;
      room.tournament = createTournamentState(room.teams || [], room.settings?.pitchType || 'RANDOM');
      room.leagueResult = buildLeagueResultCompatibility(room.tournament);
      room.phase = ROOM_PHASES.SIMULATION;
      room.lastActivityAt = Date.now();
      this.broadcastRoomState(room);
    } catch (err) {
      console.error('[ROOM] runMiniLeague failed:', err?.stack || err?.message);
      this.io.to(room.code).emit('server_error', {
        event: 'run_mini_league',
        error: err?.message || 'Failed to initialize tournament fixtures.'
      });
    }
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

    try {
      const teamsById = new Map(room.teams.map((t) => [t.id, t]));
      room.liveMatch = createLiveMatchState(nextFixture, teamsById, room.tournament.pitchType);
      // Strict pre-match lifecycle: VENUE_PITCH_REPORT (10s) -> TOSS_CALL (10s) -> TOSS_FLIP (2.5s) -> TOSS_DECISION (10s) -> POST_TOSS_XI_LOCK (40s) -> LIVE
      room.liveMatch.status = 'VENUE_PITCH_REPORT';
      room.liveMatch.phaseEndsAt = Date.now() + 10000;
      room.liveMatch.tossCallerId =
        Math.random() < 0.5
          ? room.liveMatch.battingFirstTeam.teamId
          : room.liveMatch.bowlingFirstTeam.teamId;
      room.liveMatch.tossCall = null;
      room.liveMatch.tossOutcome = null;
      room.lastActivityAt = Date.now();

      const snap = serializeLiveMatch(room.liveMatch);
      this.broadcastRoomState(room);
      this.io.to(room.code).emit('match_over_update', { match: snap, metaOnly: true });
      this.scheduleLiveMatchTicker(room);
      return { ok: true, match: snap };
    } catch (err) {
      console.error('[ROOM] watchNextMatch failed:', err?.stack || err?.message);
      room.liveMatch = null;
      this.broadcastRoomState(room);
      this.io.to(room.code).emit('server_error', {
        event: 'host_watch_next_match',
        error: err?.message || 'Failed to launch next match.'
      });
      return { ok: false, error: err?.message || 'Failed to launch next match.' };
    }
  }

  enterTossCallStage(room) {
    if (
      !room.liveMatch ||
      (room.liveMatch.status !== 'VENUE_PITCH_REPORT' && room.liveMatch.status !== 'PITCH_REPORT')
    ) {
      return;
    }
    room.liveMatch.status = 'TOSS_CALL';
    room.liveMatch.phaseEndsAt = Date.now() + 10000;
    const caller = room.teams.find((t) => t.id === room.liveMatch.tossCallerId);
    const snap = serializeLiveMatch(room.liveMatch);
    this.io.to(room.code).emit('match_prematch_update', { match: snap });
    this.broadcastRoomState(room);

    const entry = this.timers.get(room.code) || {};
    if (entry.tossTimeout) clearTimeout(entry.tossTimeout);
    const delayMs = caller?.isBot ? 1200 : 10000;
    entry.tossTimeout = setTimeout(() => {
      entry.tossTimeout = null;
      if (!this.rooms.has(room.code) || room.liveMatch?.status !== 'TOSS_CALL') return;
      this.executeTossCall(room, 'HEADS');
    }, delayMs);
    if (entry.tossTimeout.unref) entry.tossTimeout.unref();
    this.timers.set(room.code, entry);
  }

  executeTossCall(room, call) {
    if (!room.liveMatch || room.liveMatch.status !== 'TOSS_CALL') return;
    const normalizedCall = String(call || 'HEADS').toUpperCase() === 'TAILS' ? 'TAILS' : 'HEADS';
    const outcome = Math.random() < 0.5 ? 'HEADS' : 'TAILS';
    const callerId = room.liveMatch.tossCallerId;
    const teamA = room.liveMatch.battingFirstTeam;
    const teamB = room.liveMatch.bowlingFirstTeam;
    const otherId = callerId === teamA.teamId ? teamB.teamId : teamA.teamId;
    const winnerId = normalizedCall === outcome ? callerId : otherId;
    const winnerTeam = winnerId === teamA.teamId ? teamA : teamB;

    room.liveMatch.tossCall = normalizedCall;
    room.liveMatch.tossOutcome = outcome;
    room.liveMatch.toss = {
      ...room.liveMatch.toss,
      winnerId,
      winnerName: winnerTeam.teamName
    };
    room.liveMatch.status = 'TOSS_FLIP';
    room.liveMatch.phaseEndsAt = Date.now() + 2500;
    room.lastActivityAt = Date.now();

    const snap = serializeLiveMatch(room.liveMatch);
    this.io.to(room.code).emit('match_prematch_update', { match: snap });
    this.broadcastRoomState(room);

    const entry = this.timers.get(room.code) || {};
    if (entry.tossTimeout) clearTimeout(entry.tossTimeout);
    entry.tossTimeout = setTimeout(() => {
      entry.tossTimeout = null;
      if (!this.rooms.has(room.code) || room.liveMatch?.status !== 'TOSS_FLIP') return;
      this.enterTossDecisionStage(room);
    }, 2500);
    if (entry.tossTimeout.unref) entry.tossTimeout.unref();
    this.timers.set(room.code, entry);
  }

  enterTossDecisionStage(room) {
    if (!room.liveMatch || room.liveMatch.status !== 'TOSS_FLIP') return;
    room.liveMatch.status = 'TOSS_DECISION';
    room.liveMatch.phaseEndsAt = Date.now() + 10000;
    const winner = room.teams.find((t) => t.id === room.liveMatch.toss?.winnerId);
    const snap = serializeLiveMatch(room.liveMatch);
    this.io.to(room.code).emit('match_prematch_update', { match: snap });
    this.broadcastRoomState(room);

    const entry = this.timers.get(room.code) || {};
    if (entry.tossTimeout) clearTimeout(entry.tossTimeout);
    const delayMs = winner?.isBot ? 1200 : 10000;
    entry.tossTimeout = setTimeout(() => {
      entry.tossTimeout = null;
      if (!this.rooms.has(room.code) || room.liveMatch?.status !== 'TOSS_DECISION') return;
      const smartDec = room.liveMatch.dewFactor === 'HEAVY' ? 'BOWL' : 'BAT';
      this.executeTossDecision(room, smartDec);
    }, delayMs);
    if (entry.tossTimeout.unref) entry.tossTimeout.unref();
    this.timers.set(room.code, entry);
  }

  executeTossDecision(room, decision) {
    if (!room.liveMatch || room.liveMatch.status !== 'TOSS_DECISION') return;
    applyTossDecision(room.liveMatch, decision);
    room.lastActivityAt = Date.now();
    this.io.to(room.code).emit('toast', {
      message: room.liveMatch.toss.bannerText
    });
    this.enterPostTossXiLockStage(room);
  }

  enterPostTossXiLockStage(room) {
    if (!room.liveMatch) return;
    const teamAId = room.liveMatch.battingFirstTeam.teamId;
    const teamBId = room.liveMatch.bowlingFirstTeam.teamId;
    const teamA = room.teams.find((t) => t.id === teamAId);
    const teamB = room.teams.find((t) => t.id === teamBId);

    // Clean per-match post-toss lock map strictly for the 2 participating teams!
    const postTossLocked = {
      [teamAId]: Boolean(!teamA || teamA.isBot),
      [teamBId]: Boolean(!teamB || teamB.isBot)
    };
    const lockedIds = Object.keys(postTossLocked).filter((id) => postTossLocked[id]);

    room.liveMatch.status = 'POST_TOSS_XI_LOCK';
    room.liveMatch.postTossLocked = postTossLocked;
    room.liveMatch.postTossResolved = false;
    room.liveMatch.xiLockedTeamIds = lockedIds;
    room.liveMatch.xiLockEndsAt = Date.now() + 40000;
    room.liveMatch.phaseEndsAt = room.liveMatch.xiLockEndsAt;
    room.lastActivityAt = Date.now();

    if (postTossLocked[teamAId] && postTossLocked[teamBId]) {
      this.finalizePostTossAndStartMatch(room);
      return;
    }

    const snap = serializeLiveMatch(room.liveMatch);
    this.io.to(room.code).emit('match_prematch_update', { match: snap });
    this.broadcastRoomState(room);

    const entry = this.timers.get(room.code) || {};
    if (entry.xiLockTimeout) clearTimeout(entry.xiLockTimeout);
    if (room.liveMatch.postTossTimer) clearTimeout(room.liveMatch.postTossTimer);

    const timer = setTimeout(() => {
      entry.xiLockTimeout = null;
      if (room.liveMatch) room.liveMatch.postTossTimer = null;
      if (!this.rooms.has(room.code) || room.liveMatch?.status !== 'POST_TOSS_XI_LOCK') return;
      this.finalizePostTossAndStartMatch(room);
    }, 40000);
    if (timer.unref) timer.unref();
    entry.xiLockTimeout = timer;
    room.liveMatch.postTossTimer = timer;
    this.timers.set(room.code, entry);
  }

  finalizePostTossAndStartMatch(room) {
    const match = room?.liveMatch;
    if (!match || match.postTossResolved) return;
    match.postTossResolved = true;

    const entry = this.timers.get(room.code) || {};
    if (entry.xiLockTimeout) {
      clearTimeout(entry.xiLockTimeout);
      entry.xiLockTimeout = null;
    }
    if (match.postTossTimer) {
      clearTimeout(match.postTossTimer);
      match.postTossTimer = null;
    }
    this.timers.set(room.code, entry);

    // Re-commit BOTH teams' latest saved post-toss lineups & 20-over bowling plans
    // before Innings 1 begins so opening batters and Over 1 bowler always match!
    const teamAId = match.battingFirstTeam.teamId;
    const teamBId = match.bowlingFirstTeam.teamId;
    const teamA = room.teams.find((t) => t.id === teamAId);
    const teamB = room.teams.find((t) => t.id === teamBId);
    if (teamA) applyMatchTeamTactics(match, teamA.id, teamA);
    if (teamB) applyMatchTeamTactics(match, teamB.id, teamB);

    match.xiLockEndsAt = null;
    match.status = 'LIVE';
    room.lastActivityAt = Date.now();

    const snap = serializeLiveMatch(match);
    this.io.to(room.code).emit('match_prematch_update', { match: snap });
    this.broadcastRoomState(room);
    this.scheduleLiveMatchTicker(room, 300);
  }

  startInnings1FromXiLock(room) {
    return this.finalizePostTossAndStartMatch(room);
  }

  lockPostTossXI(socket, payload = {}) {
    let ctx = this.getSessionContext(socket);
    if (!ctx && payload?.roomCode && payload?.reconnectToken) {
      const code = String(payload.roomCode).trim().toUpperCase();
      const token = String(payload.reconnectToken).trim();
      const room = this.rooms.get(code);
      const team = room?.teams.find((t) => t.reconnectToken === token);
      if (room && team) ctx = { room, team };
    }
    if (!ctx && payload?.roomCode) {
      const code = String(payload.roomCode).trim().toUpperCase();
      const room = this.rooms.get(code);
      const fid = socket?.data?.franchise?.id || payload?.franchiseId || null;
      const uid = socket?.data?.user?.id || null;
      const team = room?.teams.find(
        (t) => (fid && t.franchiseId === fid) || (uid && t.ownerUserId === uid)
      );
      if (room && team) ctx = { room, team };
    }
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;
    const match = room.liveMatch;

    if (!match || match.status !== 'POST_TOSS_XI_LOCK' || match.postTossResolved) {
      return { ok: false, error: 'Not in post-toss XI confirmation stage.' };
    }
    const teamAId = match.battingFirstTeam.teamId;
    const teamBId = match.bowlingFirstTeam.teamId;
    if (team.id !== teamAId && team.id !== teamBId) {
      return { ok: false, error: 'Only playing captains can lock their Playing XI.' };
    }

    if (!match.postTossLocked) {
      match.postTossLocked = { [teamAId]: false, [teamBId]: false };
    }
    if (match.postTossLocked[team.id]) {
      return { ok: false, error: 'Your post-toss Playing XI is already locked.' };
    }

    // Atomically validate & persist latest edited XI, Batting Order, Bowling Plan, Captain, Impact Sub
    const incomingOrder =
      Array.isArray(payload.battingOrder) && payload.battingOrder.length > 0
        ? payload.battingOrder
        : Array.isArray(payload.playingXI) && payload.playingXI.length > 0
        ? payload.playingXI
        : null;

    if (incomingOrder) {
      const xiCheck = validatePlayingXI(team.squad, incomingOrder);
      if (!xiCheck.valid) {
        return { ok: false, error: xiCheck.reason || 'Invalid Playing XI selection.' };
      }

      const squadMap = new Map((team.squad || []).map((p) => [p.id, p]));
      const xiPlayers = xiCheck.selected || incomingOrder.map((id) => squadMap.get(id)).filter(Boolean);

      const nextPlan =
        Array.isArray(payload.bowlingPlan) && payload.bowlingPlan.length === 20
          ? payload.bowlingPlan
          : Array.isArray(team.bowlingPlan) && team.bowlingPlan.length === 20
          ? team.bowlingPlan
          : pickOptimalBowlingPlan(xiPlayers);
      const bowlCheck = validateBowlingPlan(xiPlayers, nextPlan);
      const safePlan = bowlCheck.valid ? nextPlan : pickOptimalBowlingPlan(xiPlayers);

      const nextCap = payload.captainId || pickDefaultCaptainId(xiPlayers);
      const nextImp =
        payload.impactPlayerId !== undefined
          ? payload.impactPlayerId
          : payload.impactSubs !== undefined
          ? payload.impactSubs
          : pickDefaultImpactPlayerId(team.squad, incomingOrder);
      const roleCheck = validateCaptainAndImpact(team.squad, xiPlayers, nextCap, nextImp);
      if (!roleCheck.valid) {
        return { ok: false, error: roleCheck.reason || 'Invalid Captain or Impact Sub selection.' };
      }

      team.playingXI = [...incomingOrder];
      team.battingOrder = [...incomingOrder];
      team.bowlingPlan = [...safePlan];
      team.captainId = nextCap;
      team.impactPlayerId = nextImp || null;
      applyMatchTeamTactics(match, team.id, team);
    }

    match.postTossLocked[team.id] = true;
    match.xiLockedTeamIds = Object.keys(match.postTossLocked).filter(
      (id) => match.postTossLocked[id]
    );
    room.lastActivityAt = Date.now();

    const bothLocked =
      Boolean(match.postTossLocked[teamAId]) &&
      Boolean(match.postTossLocked[teamBId]);

    if (bothLocked) {
      this.finalizePostTossAndStartMatch(room);
      return { ok: true, started: true, lockedTeamIds: match.xiLockedTeamIds };
    }

    const snap = serializeLiveMatch(match);
    this.io.to(room.code).emit('match_prematch_update', { match: snap });
    this.broadcastRoomState(room);
    return {
      ok: true,
      started: false,
      lockedTeamIds: match.xiLockedTeamIds,
      postTossLocked: { ...match.postTossLocked }
    };
  }

  submitTossCall(socket, payload = {}) {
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

    if (!room.liveMatch || room.liveMatch.status !== 'TOSS_CALL') {
      return { ok: false, error: 'Not in toss call stage.' };
    }
    if (room.liveMatch.tossCallerId !== team.id) {
      return { ok: false, error: 'Waiting for the designated caller to call the toss.' };
    }
    this.executeTossCall(room, payload.call);
    return { ok: true, call: room.liveMatch.tossCall, outcome: room.liveMatch.tossOutcome };
  }

  submitTossDecision(socket, payload = {}) {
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

    if (!room.liveMatch || room.liveMatch.status !== 'TOSS_DECISION') {
      return { ok: false, error: 'Not in toss decision stage.' };
    }
    if (room.liveMatch.toss?.winnerId !== team.id) {
      return { ok: false, error: 'Only the toss winner can choose to bat or bowl.' };
    }
    this.executeTossDecision(room, payload.decision);
    return { ok: true, decision: room.liveMatch.toss?.decision };
  }

  clearNextBallTimer(room) {
    if (!room) return;
    const entry = this.timers.get(room.code) || {};
    if (entry.nextBallTimeout) {
      clearTimeout(entry.nextBallTimeout);
      entry.nextBallTimeout = null;
    }
    if (entry.nextOverTimeout) {
      clearTimeout(entry.nextOverTimeout);
      entry.nextOverTimeout = null;
    }
    if (room.liveMatch?.nextBallTimer) {
      clearTimeout(room.liveMatch.nextBallTimer);
      room.liveMatch.nextBallTimer = null;
    }
    this.timers.set(room.code, entry);
  }

  scheduleLiveMatchTicker(room, initialDelayMs = null) {
    const entry = this.timers.get(room.code) || {};
    if (entry.tossTimeout) clearTimeout(entry.tossTimeout);
    if (entry.matchInterval) clearInterval(entry.matchInterval);
    if (entry.nextOverTimeout) clearTimeout(entry.nextOverTimeout);
    if (entry.nextBallTimeout) clearTimeout(entry.nextBallTimeout);
    if (entry.superOverTimeout) clearTimeout(entry.superOverTimeout);
    if (entry.drsTimeout) clearTimeout(entry.drsTimeout);
    if (entry.bowlerPickTimeout) clearTimeout(entry.bowlerPickTimeout);
    if (entry.xiLockTimeout) clearTimeout(entry.xiLockTimeout);
    if (entry.timeoutTimeout) clearTimeout(entry.timeoutTimeout);
    if (room.liveMatch?.nextBallTimer) {
      clearTimeout(room.liveMatch.nextBallTimer);
      room.liveMatch.nextBallTimer = null;
    }
    entry.tossTimeout = null;
    entry.matchInterval = null;
    entry.nextOverTimeout = null;
    entry.nextBallTimeout = null;
    entry.superOverTimeout = null;
    entry.drsTimeout = null;
    entry.bowlerPickTimeout = null;
    entry.xiLockTimeout = null;
    entry.timeoutTimeout = null;

    if (!room.liveMatch || room.liveMatch.status === 'FINISHED' || room.liveMatch.isMatchPaused) {
      this.timers.set(room.code, entry);
      return;
    }

    const prepareOverDeliveries = () => {
      const snap = serializeLiveMatch(room.liveMatch);
      const lastOver = snap.lastOver;
      const activeTactics = normalizeTactics(
        room.liveMatch.tactics,
        Math.max(0, (lastOver?.overNo || 1) - 1)
      );
      snap.tactics = activeTactics;

      const ballSnaps = lastOver?.ballSnapshots || [];
      if (!Number.isFinite(room.liveMatch.deliverySeq)) room.liveMatch.deliverySeq = 0;
      const runningOverBalls = [];
      const deliveries = ballSnaps.map((ball, idx) => {
        room.liveMatch.deliverySeq += 1;
        const label =
          ball?.extraType === 'WIDE'
            ? 'Wd'
            : ball?.extraType === 'NO_BALL'
            ? 'Nb'
            : String(ball?.outcome ?? '0');
        runningOverBalls.push(label);
        return buildDeliveryEventFromSnapshot({
          ball,
          ballIndex: idx,
          inningsNo: lastOver?.inningsNo || snap.currentInnings || 1,
          overNo: lastOver?.overNo || 1,
          deliverySeq: room.liveMatch.deliverySeq,
          runningOverBalls: [...runningOverBalls],
          lastOver,
          matchState: room.liveMatch,
          tactics: activeTactics
        });
      });
      if (deliveries.length > 0) {
        room.liveMatch.latestDelivery = deliveries[deliveries.length - 1];
        snap.deliverySeq = room.liveMatch.deliverySeq;
        snap.latestDelivery = room.liveMatch.latestDelivery;
      }
      return { snap, lastOver, ballSnaps, deliveries };
    };

    const emitOverSummaryAndAlerts = (prepared) => {
      const { snap, lastOver, ballSnaps, deliveries } = prepared;
      this.io.to(room.code).emit('match_over_update', {
        overSeqId: lastOver?.overSeqId || snap.overSeqId || 0,
        overNumber: lastOver?.overNumber || lastOver?.overNo || 0,
        match: snap,
        balls: ballSnaps,
        deliveries,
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

    // Chained recursive setTimeout scheduler — emits ONE `match:delivery` at a time
    // with outcome-aware delays (normal 4.5s, boundary 5.5s, wicket 6.5s, end-of-over 6.0s @ 1x).
    const scheduleNextDelivery = (prepared, idx, onAllDelivered) => {
      this.clearNextBallTimer(room);
      const { deliveries } = prepared;
      if (
        !this.rooms.has(room.code) ||
        room.phase !== ROOM_PHASES.SIMULATION ||
        !room.liveMatch ||
        room.liveMatch.isMatchPaused
      ) {
        return;
      }

      if (!deliveries || deliveries.length === 0 || idx >= deliveries.length) {
        emitOverSummaryAndAlerts(prepared);
        if (typeof onAllDelivered === 'function') onAllDelivered();
        return;
      }

      const ev = deliveries[idx];
      room.liveMatch.latestDelivery = ev;
      this.io.to(room.code).emit('match:delivery', ev);

      const isEndOfOver = idx === deliveries.length - 1;
      const delayMs = getNextDeliveryDelayMs(ev, room.liveMatch.speed || 1, isEndOfOver);

      const eBall = this.timers.get(room.code) || {};
      const timer = setTimeout(() => {
        eBall.nextBallTimeout = null;
        if (room.liveMatch) room.liveMatch.nextBallTimer = null;
        if (
          !this.rooms.has(room.code) ||
          room.phase !== ROOM_PHASES.SIMULATION ||
          !room.liveMatch ||
          room.liveMatch.isMatchPaused
        ) {
          return;
        }
        if (isEndOfOver) {
          emitOverSummaryAndAlerts(prepared);
          if (typeof onAllDelivered === 'function') onAllDelivered();
        } else {
          scheduleNextDelivery(prepared, idx + 1, onAllDelivered);
        }
      }, delayMs);
      if (timer.unref) timer.unref();
      eBall.nextBallTimeout = timer;
      room.liveMatch.nextBallTimer = timer;
      this.timers.set(room.code, eBall);
    };

    // Kept for immediate terminal states (DRS prompt / Super Over / Match Finished)
    const emitOverPayload = () => {
      const prepared = prepareOverDeliveries();
      for (const ev of prepared.deliveries) {
        this.io.to(room.code).emit('match:delivery', ev);
      }
      emitOverSummaryAndAlerts(prepared);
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
          this._persistMatchIfLinked(room, result);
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

      try {
        const prevSubCount = (room.liveMatch.impactSubs || []).length;
        const isInteractive = (room.liveMatch.speed || 1) < 4;
        simulateNextOver(room.liveMatch, {
          interactiveDrs: isInteractive && !room.liveMatch.activeChunk,
          resumeChunk: Boolean(room.liveMatch.activeChunk),
          enforceLive: true
        });
        room.lastActivityAt = Date.now();

        const newSubs = (room.liveMatch.impactSubs || []).slice(prevSubCount);
        for (const sub of newSubs) {
          this.io.to(room.code).emit('impact_player_sub', sub);
        }

      if (room.liveMatch.status === 'DRS_PROMPT' && room.liveMatch.pendingDrs) {
        emitOverPayload();
        const snap = serializeLiveMatch(room.liveMatch);
        this.io.to(room.code).emit('drs_prompt', {
          match: snap,
          pendingDrs: snap.pendingDrs,
          drsPromptEndsAt: snap.drsPromptEndsAt
        });
        this.broadcastRoomState(room);

        const affectedTeam = room.teams.find(
          (t) => t.id === room.liveMatch.pendingDrs.truth.affectedTeamId
        );
        const promptDelay = affectedTeam?.isBot ? 1100 : 5000;
        const botTakesReview = Boolean(affectedTeam?.isBot && Math.random() < 0.45);
        if (e.drsTimeout) clearTimeout(e.drsTimeout);
        e.drsTimeout = setTimeout(() => {
          e.drsTimeout = null;
          if (
            !this.rooms.has(room.code) ||
            !room.liveMatch ||
            room.liveMatch.status !== 'DRS_PROMPT'
          ) {
            return;
          }
          this.executeDrsDecision(room, botTakesReview);
        }, promptDelay);
        if (e.drsTimeout.unref) e.drsTimeout.unref();
        this.timers.set(room.code, e);
        return;
      }

      if (room.liveMatch.status === 'SUPER_OVER_INTRO') {
        emitOverPayload();
        triggerSuperOverSequence();
        return;
      }

      if (room.liveMatch.status === 'FINISHED') {
        const result = buildFinalMatchResult(room.liveMatch);
        applyCompletedMatchToTournament(room.tournament, result);
        this._persistMatchIfLinked(room, result);
        room.leagueResult = buildLeagueResultCompatibility(room.tournament);
        emitOverPayload();
        this.broadcastRoomState(room);
        return;
      }

      const preparedOver = prepareOverDeliveries();

      const shouldOfferBowlerPick = () => {
        if (!room.liveMatch || room.liveMatch.status !== 'LIVE' || room.liveMatch.isMatchPaused) {
          return false;
        }
        if ((room.liveMatch.speed || 1) >= 4) return false;
        const innIdx = room.liveMatch.currentInnings === 1 ? 0 : 1;
        const inn = room.liveMatch.innings[innIdx];
        if (!inn || inn.completed || inn.oversCompleted >= 20 || inn.oversCompleted <= 0) {
          return false;
        }
        const bowlingTeam = room.teams.find((t) => t.id === inn.bowlingTeamId);
        if (!bowlingTeam || bowlingTeam.isBot || !bowlingTeam.connected) return false;
        const eligible = getEligibleBowlersForNextOver(room.liveMatch);
        return eligible.length > 1;
      };

      const startBowlerPickOrNextOver = () => {
        const ePick = this.timers.get(room.code) || {};
        ePick.nextOverTimeout = null;
        if (
          !this.rooms.has(room.code) ||
          room.phase !== ROOM_PHASES.SIMULATION ||
          !room.liveMatch ||
          room.liveMatch.status !== 'LIVE' ||
          room.liveMatch.isMatchPaused
        ) {
          this.timers.set(room.code, ePick);
          return;
        }

        // Fire queued Strategic Timeout cleanly at the end of the over
        if (room.liveMatch.pendingTimeoutTeamId) {
          const callerId = room.liveMatch.pendingTimeoutTeamId;
          this.startStrategicTimeoutNow(room, callerId);
          return;
        }

        // Check Bowling Captain's private pre-queued next bowler!
        const qBowlerId = room.liveMatch.queuedNextBowlerId;
        if (qBowlerId && shouldOfferBowlerPick()) {
          if (!room.liveMatch.wicketOnLastBall) {
            // No wicket on Ball 6 -> skip manual popup & launch Over N+1 seamlessly!
            const setRes = setNextOverBowler(room.liveMatch, qBowlerId);
            if (setRes.ok) {
              room.liveMatch.queuedNextBowlerId = null;
              room.liveMatch.bowlerOverrideEndsAt = null;
              room.liveMatch.wicketOnLastBall = false;
              const innIdxNow = room.liveMatch.currentInnings === 1 ? 0 : 1;
              const bTeamNow = room.teams.find(
                (t) => t.id === room.liveMatch.innings[innIdxNow]?.bowlingTeamId
              );
              if (bTeamNow?.socketId) {
                this.io.to(bTeamNow.socketId).emit('my_queue_state', {
                  queuedNextBowlerId: null
                });
              }
              runNextOverStep();
              return;
            }
          } else {
            // Wicket fell on Ball 6 -> 5-second override window!
            room.liveMatch.status = 'BOWLER_PICK';
            const ovEnd = Date.now() + 5000;
            room.liveMatch.bowlerOverrideEndsAt = ovEnd;
            room.liveMatch.bowlerPickEndsAt = ovEnd;
            room.lastActivityAt = Date.now();
            const snap = serializeLiveMatch(room.liveMatch);
            this.io.to(room.code).emit('match_bowler_pick_update', { match: snap });
            this.broadcastRoomState(room);

            if (ePick.bowlerPickTimeout) clearTimeout(ePick.bowlerPickTimeout);
            ePick.bowlerPickTimeout = setTimeout(() => {
              ePick.bowlerPickTimeout = null;
              if (
                !this.rooms.has(room.code) ||
                !room.liveMatch ||
                room.liveMatch.status !== 'BOWLER_PICK' ||
                room.liveMatch.isMatchPaused
              ) {
                return;
              }
              const pickId = room.liveMatch.queuedNextBowlerId || getEligibleBowlersForNextOver(room.liveMatch)[0]?.id;
              if (pickId) setNextOverBowler(room.liveMatch, pickId);
              room.liveMatch.queuedNextBowlerId = null;
              room.liveMatch.bowlerOverrideEndsAt = null;
              room.liveMatch.wicketOnLastBall = false;
              room.liveMatch.status = 'LIVE';
              room.liveMatch.bowlerPickEndsAt = null;
              this.io.to(room.code).emit('match_bowler_pick_update', {
                match: serializeLiveMatch(room.liveMatch)
              });
              runNextOverStep();
            }, 5000);
            if (ePick.bowlerPickTimeout.unref) ePick.bowlerPickTimeout.unref();
            this.timers.set(room.code, ePick);
            return;
          }
        }

        // Respect pre-set 20-Over Bowling Plan first (no blocking popup every over!)
        const innIdxPlan = room.liveMatch.currentInnings === 1 ? 0 : 1;
        const innPlan = room.liveMatch.innings[innIdxPlan];
        const plannedBowlerId =
          innPlan && Array.isArray(innPlan.bowlingPlan)
            ? innPlan.bowlingPlan[innPlan.oversCompleted]
            : null;
        if (!room.liveMatch.queuedNextBowlerId && plannedBowlerId && shouldOfferBowlerPick()) {
          const eligibleList = getEligibleBowlersForNextOver(room.liveMatch);
          const plannedEntry = eligibleList.find((b) => b.id === plannedBowlerId);
          if (plannedEntry) {
            const setPlanRes = setNextOverBowler(room.liveMatch, plannedBowlerId);
            if (setPlanRes.ok) {
              room.liveMatch.bowlerOverrideEndsAt = null;
              room.liveMatch.wicketOnLastBall = false;
              this.io.to(room.code).emit('match:planned_bowler', {
                overNumber: innPlan.oversCompleted + 1,
                bowlerId: plannedEntry.id,
                bowlerName: plannedEntry.name,
                source: 'PLANNED'
              });
              runNextOverStep();
              return;
            }
          }
        }

        if (shouldOfferBowlerPick()) {
          room.liveMatch.status = 'BOWLER_PICK';
          room.liveMatch.bowlerOverrideEndsAt = null;
          room.liveMatch.bowlerPickEndsAt = Date.now() + 8000;
          room.lastActivityAt = Date.now();
          const snap = serializeLiveMatch(room.liveMatch);
          this.io.to(room.code).emit('match_bowler_pick_update', { match: snap });
          this.broadcastRoomState(room);

          if (ePick.bowlerPickTimeout) clearTimeout(ePick.bowlerPickTimeout);
          ePick.bowlerPickTimeout = setTimeout(() => {
            ePick.bowlerPickTimeout = null;
            if (
              !this.rooms.has(room.code) ||
              !room.liveMatch ||
              room.liveMatch.status !== 'BOWLER_PICK' ||
              room.liveMatch.isMatchPaused
            ) {
              return;
            }
            // Auto-pick #1 highest-ranked bowler from shared Matchup Ranker!
            const eligible = getEligibleBowlersForNextOver(room.liveMatch);
            const fallback = eligible[0];
            if (fallback) {
              setNextOverBowler(room.liveMatch, fallback.id);
            }
            room.liveMatch.queuedNextBowlerId = null;
            room.liveMatch.bowlerOverrideEndsAt = null;
            room.liveMatch.wicketOnLastBall = false;
            room.liveMatch.status = 'LIVE';
            room.liveMatch.bowlerPickEndsAt = null;
            this.io.to(room.code).emit('match_bowler_pick_update', {
              match: serializeLiveMatch(room.liveMatch)
            });
            runNextOverStep();
          }, 8000);
          if (ePick.bowlerPickTimeout.unref) ePick.bowlerPickTimeout.unref();
          this.timers.set(room.code, ePick);
          return;
        }

        runNextOverStep();
      };

      if (!room.liveMatch.isMatchPaused) {
        scheduleNextDelivery(preparedOver, 0, startBowlerPickOrNextOver);
      }
      this.timers.set(room.code, e);
      } catch (err) {
        console.error('[ROOM] runNextOverStep error:', err?.stack || err?.message);
        if (room.liveMatch) room.liveMatch.isMatchPaused = true;
        this.io.to(room.code).emit('server_error', {
          event: 'match_simulation',
          error: err?.message || 'Match simulation encountered an error and was paused.'
        });
        this.broadcastRoomState(room);
        this.timers.set(room.code, e);
      }
    };

    if (room.liveMatch.status === 'SUPER_OVER_INTRO') {
      triggerSuperOverSequence();
    } else if (
      room.liveMatch.status === 'VENUE_PITCH_REPORT' ||
      room.liveMatch.status === 'PITCH_REPORT'
    ) {
      entry.tossTimeout = setTimeout(() => {
        entry.tossTimeout = null;
        if (!this.rooms.has(room.code) || !room.liveMatch) return;
        if (
          room.liveMatch.status === 'VENUE_PITCH_REPORT' ||
          room.liveMatch.status === 'PITCH_REPORT'
        ) {
          this.enterTossCallStage(room);
        }
      }, 10000);
      if (entry.tossTimeout.unref) entry.tossTimeout.unref();
      this.timers.set(room.code, entry);
    } else if (
      room.liveMatch.status === 'TOSS_CALL' ||
      room.liveMatch.status === 'TOSS_FLIP' ||
      room.liveMatch.status === 'TOSS_DECISION' ||
      room.liveMatch.status === 'POST_TOSS_XI_LOCK' ||
      room.liveMatch.status === 'STRATEGIC_TIMEOUT'
    ) {
      // Stage timers are already driven directly by stage entry helpers
      this.timers.set(room.code, entry);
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
      this.clearNextBallTimer(room);
      if (entry.tossTimeout) clearTimeout(entry.tossTimeout);
      if (entry.matchInterval) clearInterval(entry.matchInterval);
      if (entry.bowlerPickTimeout) clearTimeout(entry.bowlerPickTimeout);
      if (entry.xiLockTimeout) clearTimeout(entry.xiLockTimeout);
      if (entry.timeoutTimeout) clearTimeout(entry.timeoutTimeout);
      entry.tossTimeout = null;
      entry.matchInterval = null;
      entry.bowlerPickTimeout = null;
      entry.xiLockTimeout = null;
      entry.timeoutTimeout = null;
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
    this.clearNextBallTimer(room);
    if (entry?.tossTimeout) clearTimeout(entry.tossTimeout);
    if (entry?.matchInterval) clearInterval(entry.matchInterval);
    if (entry?.nextOverTimeout) clearTimeout(entry.nextOverTimeout);
    if (entry?.superOverTimeout) clearTimeout(entry.superOverTimeout);
    if (entry?.drsTimeout) clearTimeout(entry.drsTimeout);
    if (entry?.bowlerPickTimeout) clearTimeout(entry.bowlerPickTimeout);
    if (entry?.xiLockTimeout) clearTimeout(entry.xiLockTimeout);
    if (entry?.timeoutTimeout) clearTimeout(entry.timeoutTimeout);

    if (room.liveMatch.status !== 'FINISHED') {
      room.liveMatch.isMatchPaused = false;
      finishMatchInstantly(room.liveMatch);
      const result = buildFinalMatchResult(room.liveMatch);
      applyCompletedMatchToTournament(room.tournament, result);
      this._persistMatchIfLinked(room, result);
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

  executeDrsDecision(room, takeReview = false) {
    if (!room.liveMatch || room.liveMatch.status !== 'DRS_PROMPT') return { ok: false };
    const entry = this.timers.get(room.code) || {};
    if (entry.drsTimeout) clearTimeout(entry.drsTimeout);
    entry.drsTimeout = null;
    this.timers.set(room.code, entry);

    const res = resolvePendingDrs(room.liveMatch, takeReview);
    if (!res.ok) return res;

    if (!takeReview) {
      const snap = serializeLiveMatch(room.liveMatch);
      this.io.to(room.code).emit('drs_resolved', { match: snap, reviewed: false });
      this.broadcastRoomState(room);
      if (!room.liveMatch.isMatchPaused) {
        this.scheduleLiveMatchTicker(room, 250);
      }
      return { ok: true, reviewed: false };
    }

    // 5-second synchronized Third Umpire reveal!
    const snap = serializeLiveMatch(room.liveMatch);
    this.io.to(room.code).emit('drs_reveal', {
      match: snap,
      drs: res.drs,
      revealDurationMs: 5000,
      drsRevealEndsAt: res.drsRevealEndsAt
    });
    this.broadcastRoomState(room);

    entry.drsTimeout = setTimeout(() => {
      entry.drsTimeout = null;
      if (!this.rooms.has(room.code) || !room.liveMatch) return;
      room.liveMatch.drsReveal = null;
      room.liveMatch.drsRevealEndsAt = null;
      room.liveMatch.status = 'LIVE';
      const resolvedSnap = serializeLiveMatch(room.liveMatch);
      this.io.to(room.code).emit('drs_resolved', {
        match: resolvedSnap,
        reviewed: true,
        drs: res.drs,
        overturned: res.overturned
      });
      this.broadcastRoomState(room);
      if (!room.liveMatch.isMatchPaused) {
        this.scheduleLiveMatchTicker(room, 250);
      }
    }, 5000);
    if (entry.drsTimeout.unref) entry.drsTimeout.unref();
    this.timers.set(room.code, entry);
    return { ok: true, reviewed: true, drs: res.drs };
  }

  submitDrsDecision(socket, payload = {}) {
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

    if (!room.liveMatch || room.liveMatch.status !== 'DRS_PROMPT' || !room.liveMatch.pendingDrs) {
      return { ok: false, error: 'No active DRS decision window.' };
    }
    if (room.liveMatch.pendingDrs.truth.affectedTeamId !== team.id) {
      return { ok: false, error: 'Only the affected team captain can signal DRS.' };
    }
    return this.executeDrsDecision(room, Boolean(payload.takeReview));
  }

  rematchWithVenue(socket, payload = {}) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;
    if (room.hostId !== team.id) return { ok: false, error: 'Only Host can launch a rematch.' };
    if (!room.tournament || room.teams.length < 2) {
      return { ok: false, error: 'No finalized squads ready for rematch.' };
    }

    const venueId = PITCH_TYPES.includes(payload.venueId)
      ? payload.venueId
      : room.settings.pitchType || 'RANDOM';

    const lastMatch = room.liveMatch;
    const teamAId = lastMatch?.battingFirstTeam?.teamId || room.teams[0].id;
    const teamBId = lastMatch?.bowlingFirstTeam?.teamId || room.teams[1].id;

    this.clearRoomTimers(room.code);
    room.settings.pitchType = venueId;
    room.tournament.pitchType = venueId;

    const fixture = {
      id: `rematch-${Date.now()}`,
      matchNo: (room.tournament.completedMatches?.length || 0) + 1,
      stage: 'REMATCH',
      title: `Rematch • ${room.teams.find((t) => t.id === teamAId)?.teamName || 'Team A'} vs ${room.teams.find((t) => t.id === teamBId)?.teamName || 'Team B'}`,
      teamAId,
      teamBId
    };

    const teamsById = new Map(room.teams.map((t) => [t.id, t]));
    room.liveMatch = createLiveMatchState(fixture, teamsById, venueId);
    room.liveMatch.status = 'VENUE_PITCH_REPORT';
    room.liveMatch.phaseEndsAt = Date.now() + 10000;
    room.liveMatch.tossCallerId = Math.random() < 0.5 ? teamAId : teamBId;
    room.phase = ROOM_PHASES.SIMULATION;
    room.lastActivityAt = Date.now();

    const snap = serializeLiveMatch(room.liveMatch);
    this.broadcastRoomState(room);
    this.io.to(room.code).emit('match_over_update', { match: snap, metaOnly: true });
    this.scheduleLiveMatchTicker(room);
    return { ok: true, match: snap };
  }

  exportSnapshot(socket) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room } = ctx;
    const snapshot = {
      version: 1,
      exportedAt: new Date().toISOString(),
      sourceRoomCode: room.code,
      settings: { ...room.settings },
      teams: room.teams.map((t) => ({
        teamName: t.teamName,
        color: t.color,
        logo: t.logo,
        purse: t.purse,
        overseasCount: t.overseasCount,
        isBot: Boolean(t.isBot),
        squad: t.squad || [],
        playingXI: t.playingXI || [],
        battingOrder: t.battingOrder || [],
        bowlingPlan: t.bowlingPlan || [],
        captainId: t.captainId || null,
        impactPlayerId: t.impactPlayerId || null
      }))
    };
    return { ok: true, snapshot };
  }

  createRoomFromSnapshot(socket, payload = {}) {
    const snap = payload.snapshot;
    if (!snap || !Array.isArray(snap.teams) || snap.teams.length < 2) {
      return { ok: false, error: 'Invalid snapshot file: must contain at least 2 teams.' };
    }
    const roomCode = this.generateRoomCode();
    const hostToken = this.generateToken();

    const teams = snap.teams.slice(0, MAX_TEAMS).map((t, idx) => {
      const teamId = this.generateId('team');
      const isHostIdx = idx === 0;
      const squad = Array.isArray(t.squad) ? t.squad : [];
      const order =
        Array.isArray(t.battingOrder) && t.battingOrder.length === 11
          ? t.battingOrder
          : pickOptimalPlayingXI(squad);
      const squadMap = new Map(squad.map((p) => [p.id, p]));
      const xi = order.map((id) => squadMap.get(id)).filter(Boolean);
      return {
        id: teamId,
        reconnectToken: isHostIdx ? hostToken : this.generateToken(),
        socketId: isHostIdx ? socket.id : null,
        connected: isHostIdx,
        isBot: isHostIdx ? false : true,
        teamName: this.sanitizeTeamName(t.teamName, BOT_PRESETS[idx % BOT_PRESETS.length].name),
        color: this.sanitizeColor(t.color, TEAM_COLORS[idx % TEAM_COLORS.length]),
        logo: this.sanitizeLogo(t.logo, `crest-${(idx % 8) + 1}`),
        purse: Number(t.purse) || 0,
        squad,
        overseasCount: squad.filter((p) => p.isOverseas).length,
        tradesUsed: 0,
        playingXI: order,
        battingOrder: order,
        bowlingPlan:
          Array.isArray(t.bowlingPlan) && t.bowlingPlan.length === 20
            ? t.bowlingPlan
            : pickOptimalBowlingPlan(xi),
        captainId: t.captainId || pickDefaultCaptainId(xi),
        impactPlayerId: t.impactPlayerId || pickDefaultImpactPlayerId(squad, order),
        xiLocked: true
      };
    });

    const settings = {
      purseLimit: Number(snap.settings?.purseLimit) || 10000,
      squadMode: snap.settings?.squadMode || 'quick',
      minSquad: Number(snap.settings?.minSquad) || 11,
      maxSquad: Number(snap.settings?.maxSquad) || 15,
      maxOverseas: MAX_OVERSEAS_SQUAD,
      playerOrder: snap.settings?.playerOrder || 'random',
      enableTrading: false,
      pitchType: PITCH_TYPES.includes(snap.settings?.pitchType) ? snap.settings.pitchType : 'RANDOM'
    };

    const room = {
      code: roomCode,
      hostId: teams[0].id,
      hostToken,
      hostSocketId: socket.id,
      phase: ROOM_PHASES.SIMULATION,
      settings,
      teams,
      auction: this.createEmptyAuctionState(),
      banterFeed: [],
      pendingTrades: [],
      tradeHistory: [],
      tradeTimer: TRADE_WINDOW_SECONDS,
      playingXiTimer: PLAYING_XI_TIMER_SECONDS,
      tournament: createTournamentState(teams, settings.pitchType),
      liveMatch: null,
      leagueResult: null,
      allHumansDisconnectedAt: null,
      createdAt: Date.now(),
      lastActivityAt: Date.now()
    };
    room.leagueResult = buildLeagueResultCompatibility(room.tournament);

    this.rooms.set(roomCode, room);
    this.socketToSession.set(socket.id, { roomCode, teamId: teams[0].id });
    socket.join(roomCode);

    const state = this.serializeRoom(room);
    socket.emit('room_joined', state);
    return { ok: true, roomCode, teamId: teams[0].id, reconnectToken: hostToken, state };
  }

  startStrategicTimeoutNow(room, teamId) {
    if (!room.liveMatch || room.liveMatch.status === 'FINISHED') return { ok: false };
    const res = triggerStrategicTimeout(room.liveMatch, teamId);
    if (!res.ok) return res;

    const entry = this.timers.get(room.code) || {};
    if (entry.nextOverTimeout) clearTimeout(entry.nextOverTimeout);
    if (entry.bowlerPickTimeout) clearTimeout(entry.bowlerPickTimeout);
    if (entry.timeoutTimeout) clearTimeout(entry.timeoutTimeout);
    entry.nextOverTimeout = null;
    entry.bowlerPickTimeout = null;

    // Auto-ready any bot/offline playing captains
    const innIdx = room.liveMatch.currentInnings === 1 ? 0 : 1;
    const inn = room.liveMatch.innings[innIdx];
    const ready = new Set();
    for (const id of [inn.battingTeamId, inn.bowlingTeamId]) {
      const t = room.teams.find((x) => x.id === id);
      if (!t || t.isBot || !t.connected) ready.add(id);
    }
    room.liveMatch.timeout.readyTeamIds = [...ready];
    room.liveMatch.status = 'STRATEGIC_TIMEOUT';
    room.liveMatch.timeoutEndsAt = Date.now() + 15000;
    room.lastActivityAt = Date.now();

    const snap = serializeLiveMatch(room.liveMatch);
    this.io.to(room.code).emit('match_timeout_update', { match: snap });
    this.broadcastRoomState(room);

    entry.timeoutTimeout = setTimeout(() => {
      entry.timeoutTimeout = null;
      this.endStrategicTimeout(room);
    }, 15000);
    if (entry.timeoutTimeout.unref) entry.timeoutTimeout.unref();
    this.timers.set(room.code, entry);
    return { ok: true, match: snap };
  }

  endStrategicTimeout(room) {
    if (!room.liveMatch || room.liveMatch.status !== 'STRATEGIC_TIMEOUT') return;
    const entry = this.timers.get(room.code) || {};
    if (entry.timeoutTimeout) clearTimeout(entry.timeoutTimeout);
    entry.timeoutTimeout = null;
    this.timers.set(room.code, entry);

    room.liveMatch.timeout = null;
    room.liveMatch.timeoutEndsAt = null;
    room.liveMatch.status = 'LIVE';
    room.lastActivityAt = Date.now();

    const snap = serializeLiveMatch(room.liveMatch);
    this.io.to(room.code).emit('match_timeout_update', { match: snap });
    this.broadcastRoomState(room);

    if (!room.liveMatch.isMatchPaused) {
      this.scheduleLiveMatchTicker(room, 400);
    }
  }

  callStrategicTimeout(socket, payload = {}) {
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
      return { ok: false, error: 'No active match.' };
    }
    const innIdx = room.liveMatch.currentInnings === 1 ? 0 : 1;
    const inn = room.liveMatch.innings[innIdx];
    const isBatting = inn.battingTeamId === team.id;
    const isBowling = inn.bowlingTeamId === team.id;
    if (!isBatting && !isBowling) {
      return { ok: false, error: 'Only playing captains can call a Strategic Timeout.' };
    }
    const sideKey = isBatting ? 'batting' : 'bowling';
    if (!inn.timeoutsRemaining || (inn.timeoutsRemaining[sideKey] ?? 0) <= 0) {
      return { ok: false, error: 'Strategic Timeout already used this innings.' };
    }

    if (room.liveMatch.status === 'BOWLER_PICK') {
      return this.startStrategicTimeoutNow(room, team.id);
    }
    if (room.liveMatch.status !== 'LIVE') {
      return { ok: false, error: 'Timeout can only be called during live play or between overs.' };
    }

    room.liveMatch.pendingTimeoutTeamId = team.id;
    room.lastActivityAt = Date.now();
    const snap = serializeLiveMatch(room.liveMatch);
    this.io.to(room.code).emit('match_timeout_update', { match: snap });
    this.io.to(room.code).emit('toast', {
      message: `${team.teamName} requested Strategic Timeout (triggers at end of over)`
    });
    return { ok: true, queued: true, match: snap };
  }

  strategicTimeoutReady(socket, payload = {}) {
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

    if (!room.liveMatch || room.liveMatch.status !== 'STRATEGIC_TIMEOUT' || !room.liveMatch.timeout) {
      return { ok: false, error: 'Not currently in a Strategic Timeout.' };
    }
    const innIdx = room.liveMatch.currentInnings === 1 ? 0 : 1;
    const inn = room.liveMatch.innings[innIdx];
    const ready = new Set(room.liveMatch.timeout.readyTeamIds || []);
    ready.add(team.id);
    room.liveMatch.timeout.readyTeamIds = [...ready];

    if (ready.has(inn.battingTeamId) && ready.has(inn.bowlingTeamId)) {
      this.endStrategicTimeout(room);
      return { ok: true, resumed: true };
    }
    const snap = serializeLiveMatch(room.liveMatch);
    this.io.to(room.code).emit('match_timeout_update', { match: snap });
    return { ok: true, resumed: false, readyTeamIds: room.liveMatch.timeout.readyTeamIds };
  }

  queueNextBowler(socket, payload = {}) {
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

    const res = applyQueueNextBowler(room.liveMatch, team.id, payload.bowlerId);
    if (!res.ok) return res;

    room.lastActivityAt = Date.now();
    // Privacy-safe: emit confirmation ONLY to the bowling team's socket!
    socket.emit('my_queue_state', { queuedNextBowlerId: res.bowlerId });
    return { ok: true, queuedNextBowlerId: res.bowlerId, bowlerName: res.bowlerName };
  }

  queueNextBatter(socket, payload = {}) {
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

    const res = applyQueueNextBatter(room.liveMatch, team.id, payload.batterId);
    if (!res.ok) return res;

    room.lastActivityAt = Date.now();
    // Privacy-safe: emit confirmation ONLY to the batting team's socket!
    socket.emit('my_queue_state', { queuedNextBatterId: res.batterId });
    return { ok: true, queuedNextBatterId: res.batterId, batterName: res.batterName };
  }

  triggerLiveImpactSub(socket, payload = {}) {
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

    const res = applyLiveImpactSub(
      room.liveMatch,
      team.id,
      payload.subInPlayerId,
      payload.subOutPlayerId
    );
    if (!res.ok) return res;

    room.lastActivityAt = Date.now();
    const snap = serializeLiveMatch(room.liveMatch);
    this.io.to(room.code).emit('IMPACT_SUB_ACTIVATED', { sub: res.sub, match: snap });
    this.io.to(room.code).emit('impact_player_sub', res.sub);
    this.broadcastRoomState(room);
    return { ok: true, sub: res.sub, match: snap };
  }

  selectNextBowler(socket, payload = {}) {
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

    if (!room.liveMatch || room.liveMatch.status !== 'BOWLER_PICK') {
      return { ok: false, error: 'Not currently choosing next bowler.' };
    }
    const innIdx = room.liveMatch.currentInnings === 1 ? 0 : 1;
    const activeInn = room.liveMatch.innings[innIdx];
    if (!activeInn || activeInn.bowlingTeamId !== team.id) {
      return { ok: false, error: 'Only the bowling captain can pick the next bowler.' };
    }

    const res = setNextOverBowler(room.liveMatch, payload.bowlerId);
    if (!res.ok) return res;

    const entry = this.timers.get(room.code) || {};
    this.clearNextBallTimer(room);
    if (entry.bowlerPickTimeout) clearTimeout(entry.bowlerPickTimeout);
    entry.bowlerPickTimeout = null;
    this.timers.set(room.code, entry);

    room.liveMatch.status = 'LIVE';
    room.liveMatch.bowlerPickEndsAt = null;
    room.liveMatch.bowlerOverrideEndsAt = null;
    room.liveMatch.queuedNextBowlerId = null;
    room.liveMatch.wicketOnLastBall = false;
    room.lastActivityAt = Date.now();
    socket.emit('my_queue_state', { queuedNextBowlerId: null });

    const serialized = serializeLiveMatch(room.liveMatch);
    this.io.to(room.code).emit('match_bowler_pick_update', { match: serialized });
    this.io.to(room.code).emit('toast', {
      message: `${team.teamName} brings on ${res.bowlerName} for Over ${res.overNumber}`
    });
    this.broadcastRoomState(room);

    if (!room.liveMatch.isMatchPaused) {
      this.scheduleLiveMatchTicker(room, 300);
    }
    return { ok: true, bowlerName: res.bowlerName, overNumber: res.overNumber, match: serialized };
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
    this.clearNextBallTimer(room);
    if (entry?.tossTimeout) clearTimeout(entry.tossTimeout);
    if (entry?.matchInterval) clearInterval(entry.matchInterval);
    if (entry?.nextOverTimeout) clearTimeout(entry.nextOverTimeout);
    if (entry?.superOverTimeout) clearTimeout(entry.superOverTimeout);
    if (entry?.drsTimeout) clearTimeout(entry.drsTimeout);
    if (entry?.bowlerPickTimeout) clearTimeout(entry.bowlerPickTimeout);
    if (entry?.xiLockTimeout) clearTimeout(entry.xiLockTimeout);
    if (entry?.timeoutTimeout) clearTimeout(entry.timeoutTimeout);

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
    for (const cm of room.tournament.completedMatches || []) {
      this._persistMatchIfLinked(room, cm);
    }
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

      // Phase 3: Backend-Validated Right to Match (RTM) check (all 5 conditions must pass)
      const rtmMap = auction.rtmEligibleByPlayerId || {};
      const formerFranchiseId = rtmMap[String(player.id)] || null;
      if (winner && formerFranchiseId) {
        const formerTeam = room.teams.find(
          (t) => t.franchiseId === formerFranchiseId && t.id !== winner.id
        );
        const canAfford = formerTeam && formerTeam.purse >= soldPrice;
        const hasRtm = formerTeam && (Number(formerTeam.rtmRemaining) || 0) > 0;
        const hasSquadRoom = formerTeam && formerTeam.squad.length < (room.settings.maxSquad || 15);
        const hasOverseasRoom =
          formerTeam &&
          (!player.isOverseas || formerTeam.overseasCount < (room.settings.maxOverseas || MAX_OVERSEAS_SQUAD));

        if (formerTeam && hasRtm && canAfford && hasSquadRoom && hasOverseasRoom) {
          const rtmEndsAt = Date.now() + 12000;
          auction.rtmDecision = {
            player,
            highestBid: soldPrice,
            highestBidderTeamId: winner.id,
            highestBidderFranchiseId: winner.franchiseId || null,
            highestBidderName: winner.teamName,
            highestBidderColor: winner.color,
            highestBidderLogo: winner.logo,
            eligibleTeamId: formerTeam.id,
            eligibleFranchiseId: formerTeam.franchiseId,
            eligibleFranchiseName: formerTeam.teamName,
            eligibleFranchiseColor: formerTeam.color,
            eligibleFranchiseLogo: formerTeam.logo,
            rtmRemaining: formerTeam.rtmRemaining,
            rtmEndsAt
          };
          auction.statusCue = 'RTM DECISION';
          auction.lotEndsAt = rtmEndsAt;

          this.io.to(room.code).emit('auction:rtm_prompt', {
            player,
            highestBid: soldPrice,
            highestBidder: {
              id: winner.id,
              franchiseId: winner.franchiseId || null,
              name: winner.teamName,
              color: winner.color,
              logo: winner.logo
            },
            eligibleFranchise: {
              id: formerTeam.franchiseId,
              teamId: formerTeam.id,
              name: formerTeam.teamName,
              color: formerTeam.color,
              logo: formerTeam.logo
            },
            rtmRemaining: formerTeam.rtmRemaining,
            rtmEndsAt
          });
          this.broadcastRoomState(room);

          const rtmTimeout = setTimeout(() => {
            if (!this.rooms.has(room.code) || !room.auction.rtmDecision) return;
            this._finalizeRtmDecision(room, 'DECLINE', { timedOut: true });
          }, 12000);
          const entry = this.timers.get(room.code) || {};
          entry.rtmTimeout = rtmTimeout;
          this.timers.set(room.code, entry);
          return;
        }
      }

      if (winner) {
        this._awardPlayerToTeam(room, winner, player, soldPrice, 'AUCTION');
        return;
      }
    }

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

  _awardPlayerToTeam(room, winner, player, soldPrice, acquiredVia = 'AUCTION', revealMs = REVEAL_DURATION_MS) {
    const auction = room.auction;
    winner.purse -= soldPrice;
    winner.squad.push({
      ...player,
      soldPrice,
      acquiredVia,
      boughtInSet: acquiredVia === 'RTM' ? 'RTM Match' : auction.currentSet
    });
    if (player.isOverseas) {
      winner.overseasCount += 1;
    }
    auction.soldCount += 1;
    auction.rtmDecision = null;
    auction.statusCue = acquiredVia === 'RTM' ? 'RTM MATCHED!' : 'SOLD!';
    auction.lastResult = {
      status: 'SOLD',
      acquiredVia,
      player,
      teamId: winner.id,
      teamName: winner.teamName,
      teamColor: winner.color,
      amount: soldPrice
    };

    this.io.to(room.code).emit('player_resolved', {
      status: 'SOLD',
      acquiredVia,
      playerName: player.name,
      teamName: winner.teamName,
      amount: soldPrice
    });

    this.broadcastRoomState(room);

    const revealTimeout = setTimeout(() => {
      if (this.rooms.has(room.code)) {
        this.advanceToNextPlayer(room);
      }
    }, revealMs);

    const entry = this.timers.get(room.code) || {};
    entry.revealTimeout = revealTimeout;
    this.timers.set(room.code, entry);
  }

  _finalizeRtmDecision(room, action, { timedOut = false } = {}) {
    const auction = room.auction;
    const rtm = auction.rtmDecision;
    if (!rtm) return { ok: false, error: 'No active RTM decision.' };

    const entry = this.timers.get(room.code) || {};
    if (entry.rtmTimeout) {
      clearTimeout(entry.rtmTimeout);
      entry.rtmTimeout = null;
      this.timers.set(room.code, entry);
    }

    const player = rtm.player;
    const price = rtm.highestBid;
    const eligibleTeam = room.teams.find((t) => t.id === rtm.eligibleTeamId);
    const highestBidder = room.teams.find((t) => t.id === rtm.highestBidderTeamId);

    const canMatch =
      action === 'MATCH' &&
      eligibleTeam &&
      (Number(eligibleTeam.rtmRemaining) || 0) > 0 &&
      eligibleTeam.purse >= price &&
      eligibleTeam.squad.length < (room.settings.maxSquad || 15) &&
      (!player.isOverseas || eligibleTeam.overseasCount < (room.settings.maxOverseas || MAX_OVERSEAS_SQUAD));

    if (canMatch) {
      eligibleTeam.rtmRemaining = Math.max(0, (Number(eligibleTeam.rtmRemaining) || 0) - 1);
      // Remove RTM eligibility so player cannot be RTM-ed twice
      if (auction.rtmEligibleByPlayerId) delete auction.rtmEligibleByPlayerId[String(player.id)];

      this.io.to(room.code).emit('auction:rtm_resolved', {
        matched: true,
        timedOut: false,
        player,
        price,
        winnerTeamId: eligibleTeam.id,
        winnerFranchiseId: eligibleTeam.franchiseId || null,
        winnerName: eligibleTeam.teamName,
        winnerColor: eligibleTeam.color,
        rtmRemaining: eligibleTeam.rtmRemaining
      });
      this._awardPlayerToTeam(room, eligibleTeam, player, price, 'RTM', 2500);
      return { ok: true, matched: true, rtmRemaining: eligibleTeam.rtmRemaining };
    }

    // Decline or timeout or failed re-check -> original highest bidder wins
    if (highestBidder) {
      this.io.to(room.code).emit('auction:rtm_resolved', {
        matched: false,
        timedOut,
        player,
        price,
        winnerTeamId: highestBidder.id,
        winnerFranchiseId: highestBidder.franchiseId || null,
        winnerName: highestBidder.teamName,
        winnerColor: highestBidder.color
      });
      this._awardPlayerToTeam(room, highestBidder, player, price, 'AUCTION', 2500);
      return { ok: true, matched: false };
    }

    auction.rtmDecision = null;
    this.advanceToNextPlayer(room);
    return { ok: true, matched: false };
  }

  handleRtmDecision(socket, payload = {}) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;
    const rtm = room.auction?.rtmDecision;
    if (!rtm) return { ok: false, error: 'No active RTM decision.' };

    const authFranchiseId = socket.data?.franchise?.id || null;
    const ownsEligible =
      (authFranchiseId && authFranchiseId === rtm.eligibleFranchiseId) ||
      team.id === rtm.eligibleTeamId;

    if (!ownsEligible) {
      return { ok: false, error: `Only ${rtm.eligibleFranchiseName} can make this RTM decision.` };
    }

    const action = String(payload.action || '').trim().toUpperCase();
    if (action !== 'MATCH' && action !== 'DECLINE') {
      return { ok: false, error: 'Action must be MATCH or DECLINE.' };
    }

    return this._finalizeRtmDecision(room, action, { timedOut: false });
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
        if (room.auction.passedTeams?.has(bot.id)) continue;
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
    try {
      this.clearRoomTimers(room.code);

      // Ensure every team meets minSquad using remaining unsold or budget players if needed
      const ownedIds = new Set(
        (room.teams || []).flatMap((t) => (Array.isArray(t.squad) ? t.squad.map((p) => p?.id).filter(Boolean) : []))
      );
      const unsoldPool = Array.isArray(room.auction?.unsoldPool) ? room.auction.unsoldPool : [];
      const availablePool = [
        ...unsoldPool,
        ...ALL_PLAYERS.filter((p) => !ownedIds.has(p.id))
      ].sort((a, b) => (a.basePrice || 20) - (b.basePrice || 20) || (b.ratings?.overall || 0) - (a.ratings?.overall || 0));

      for (const team of room.teams || []) {
        if (!Array.isArray(team.squad)) team.squad = [];
        if (!Number.isFinite(team.overseasCount)) {
          team.overseasCount = team.squad.filter((p) => p?.isOverseas).length;
        }
        while (team.squad.length < (room.settings?.minSquad || 11) && (team.purse || 0) >= 20) {
          const candidateIdx = availablePool.findIndex((p) => {
            if (!p || ownedIds.has(p.id)) return false;
            if (p.isOverseas && team.overseasCount >= MAX_OVERSEAS_SQUAD) return false;
            const remainingAfter = Math.max(0, (room.settings?.minSquad || 11) - (team.squad.length + 1));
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

      // Prepare default optimal tactics for all teams (null-safe for short/AI squads)
      for (const team of room.teams || []) {
        team.tradesUsed = 0;
        const order = pickOptimalPlayingXI(team.squad || []);
        const squadMap = new Map((team.squad || []).map((p) => [p.id, p]));
        const xi = order.map((id) => squadMap.get(id)).filter(Boolean);
        team.playingXI = order;
        team.battingOrder = order;
        team.bowlingPlan = pickOptimalBowlingPlan(xi);
        team.captainId = pickDefaultCaptainId(xi);
        team.impactPlayerId = pickDefaultImpactPlayerId(team.squad || [], order);
        team.xiLocked = Boolean(team.isBot);
      }

      room.pendingTrades = [];
      room.tradeHistory = [];
      if (room.auction) {
        room.auction.currentPlayer = null;
        room.auction.lastResult = null;
      }
      room.lastActivityAt = Date.now();

      // Phase 2: Persist completed auction squads into Supabase `season_rosters` (never block or crash)
      if (room.tournamentMeta?.seasonId) {
        try {
          Promise.resolve(
            persistAuctionRosters({
              seasonId: room.tournamentMeta.seasonId,
              teams: room.teams
            })
          ).catch((err) => console.warn('[TOURNAMENT DB] roster hook error:', err?.message));
        } catch (dbErr) {
          console.warn('[TOURNAMENT DB] roster sync throw:', dbErr?.message);
        }
      }

      if (room.settings?.enableTrading !== false) {
        this.enterTradeWindow(room);
      } else {
        this.enterTacticsPhase(room, TACTICS_NO_TRADING_SECONDS);
      }
    } catch (err) {
      console.error('[ROOM] finishAuctionAndEnterPlayingXI failed:', err?.stack || err?.message);
      this.io.to(room.code).emit('server_error', {
        event: 'finish_auction',
        error: err?.message || 'Error finalizing auction squads. Moving to Playing XI setup.'
      });
      try {
        this.enterTacticsPhase(room, TACTICS_NO_TRADING_SECONDS);
      } catch (innerErr) {
        console.error('[ROOM] fallback enterTacticsPhase failed:', innerErr?.message);
      }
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
    if (entry.nextBallTimeout) clearTimeout(entry.nextBallTimeout);
    if (entry.superOverTimeout) clearTimeout(entry.superOverTimeout);
    if (entry.drsTimeout) clearTimeout(entry.drsTimeout);
    if (entry.bowlerPickTimeout) clearTimeout(entry.bowlerPickTimeout);
    if (entry.xiLockTimeout) clearTimeout(entry.xiLockTimeout);
    if (entry.timeoutTimeout) clearTimeout(entry.timeoutTimeout);
    if (entry.rtmTimeout) clearTimeout(entry.rtmTimeout);
    const room = this.rooms.get(roomCode);
    if (room?.liveMatch?.nextBallTimer) {
      clearTimeout(room.liveMatch.nextBallTimer);
      room.liveMatch.nextBallTimer = null;
    }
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
        rtmDecision: room.auction.rtmDecision || null,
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
      tournamentMeta: room.tournamentMeta
        ? {
            tournamentId: room.tournamentMeta.tournamentId,
            tournamentName: room.tournamentMeta.tournamentName,
            seasonId: room.tournamentMeta.seasonId,
            seasonNumber: room.tournamentMeta.seasonNumber,
            inviteCode: room.tournamentMeta.inviteCode
          }
        : null,
      tournament: serializeTournament(room.tournament, room.liveMatch),
      leagueResult: room.leagueResult,
      serverTime: Date.now()
    };
  }

  broadcastRoomState(room) {
    this.io.to(room.code).emit('room_state', this.serializeRoom(room));
  }

  setMatchTactics(socket, payload = {}) {
    const ctx = this.getSessionContext(socket);
    if (!ctx) return { ok: false, error: 'Not in a room.' };
    const { room, team } = ctx;
    const match = room.liveMatch;
    if (!match || match.status === 'FINISHED') {
      return { ok: false, error: 'No active match.' };
    }

    const innIdx = match.currentInnings === 2 ? 1 : 0;
    const inn = match.innings?.[innIdx];
    if (!inn) return { ok: false, error: 'Innings not initialized.' };

    if (!match.tactics) {
      match.tactics = normalizeTactics({}, inn.oversCompleted || 0);
    }

    const isBattingCaptain = team.id === inn.battingTeamId;
    const isBowlingCaptain = team.id === inn.bowlingTeamId;
    if (!isBattingCaptain && !isBowlingCaptain) {
      return { ok: false, error: 'Only an active team captain can change match tactics.' };
    }

    let changed = false;
    if (isBattingCaptain && payload.battingAggression !== undefined) {
      const val = String(payload.battingAggression).toUpperCase();
      if (!BATTING_AGGRESSION_OPTIONS.includes(val)) {
        return { ok: false, error: 'Invalid battingAggression value.' };
      }
      match.tactics.battingAggression = val;
      changed = true;
    }

    if (isBowlingCaptain && payload.bowlingIntent !== undefined) {
      const val = String(payload.bowlingIntent).toUpperCase();
      if (!BOWLING_INTENT_OPTIONS.includes(val)) {
        return { ok: false, error: 'Invalid bowlingIntent value.' };
      }
      match.tactics.bowlingIntent = val;
      changed = true;
    }

    if (isBowlingCaptain && payload.fieldPreset !== undefined) {
      const val = String(payload.fieldPreset).toUpperCase();
      if (!FIELD_PRESET_OPTIONS.includes(val)) {
        return { ok: false, error: 'Invalid fieldPreset value.' };
      }
      match.tactics.fieldPreset = val;
      changed = true;
    }

    if (!changed) {
      return { ok: false, error: 'No permitted tactical change provided for your role.' };
    }

    room.lastActivityAt = Date.now();
    this.io.to(room.code).emit('match:tactics_update', {
      fixtureId: match.fixtureId,
      tactics: { ...match.tactics }
    });
    return { ok: true, tactics: { ...match.tactics } };
  }

  getRoomByCode(roomCode) {
    const code = String(roomCode || '').trim().toUpperCase();
    return this.rooms.get(code) || null;
  }

  createTournamentAuctionRoom({
    tournament,
    season,
    franchises,
    hostUserId,
    retainedSquadsByFranchiseId = {},
    purseOverridesByFranchiseId = {},
    excludedPlayerIds = [],
    rtmEligibleByPlayerId = {},
    rtmLimitPerTeam = null
  }) {
    const roomCode = String(tournament.invite_code || '').trim().toUpperCase();
    const existing = this.rooms.get(roomCode);
    if (existing && existing.tournamentMeta?.seasonId === season.id) {
      return existing;
    }

    const s = tournament.settings_json || {};
    const defaultPurseLimit = Number(s.purse) || 10000;
    const maxSquad = Number(s.maxSquadSize) || 15;
    const isFull = maxSquad >= 20 || s.squadMode === 'full';
    const minSquad = isFull ? 18 : 11;
    const maxOverseas = Number(s.maxOverseas) || MAX_OVERSEAS_SQUAD;
    const playerOrder = s.playerOrder === 'classic' ? 'classic' : isFull ? 'classic' : 'random';
    const resolvedRtmLimit =
      rtmLimitPerTeam !== null && Number.isFinite(Number(rtmLimitPerTeam))
        ? Math.max(0, Number(rtmLimitPerTeam))
        : Math.max(0, Number(season.rtm_limit_per_team ?? s.rtmLimit ?? 2));

    const teams = franchises.map((f, idx) => {
      const fid = f.id || f.franchise_id;
      const teamId = this.generateId('team');
      const reconnectToken = this.generateToken();
      const logo = f.logo_url
        ? { type: 'upload', value: f.logo_url }
        : f.preset_badge
        ? { type: 'emoji', value: f.preset_badge }
        : { type: 'svg', value: `crest-${(idx % 8) + 1}` };
      const preloadedSquad = Array.isArray(retainedSquadsByFranchiseId[fid])
        ? retainedSquadsByFranchiseId[fid]
        : [];
      const preloadedOverseas = preloadedSquad.filter((p) => p.isOverseas).length;
      const startingPurse =
        purseOverridesByFranchiseId[fid] !== undefined
          ? Number(purseOverridesByFranchiseId[fid])
          : defaultPurseLimit;

      return {
        id: teamId,
        reconnectToken,
        socketId: null,
        connected: false,
        isBot: false,
        franchiseId: fid,
        ownerUserId: f.owner_user_id,
        shortCode: f.short_code || '',
        secondaryColor: f.secondary_color || '#1E293B',
        motto: f.motto || '',
        titlesWon: Number(f.total_titles) || 0,
        isDefendingChamp: Boolean(
          tournament.defending_champion_franchise_id
            ? tournament.defending_champion_franchise_id === fid
            : false
        ),
        teamName: this.sanitizeTeamName(f.name, `Franchise ${idx + 1}`),
        color: this.sanitizeColor(f.primary_color, TEAM_COLORS[idx % TEAM_COLORS.length]),
        logo: this.sanitizeLogo(logo, `crest-${(idx % 8) + 1}`),
        purse: startingPurse,
        rtmRemaining: resolvedRtmLimit,
        squad: preloadedSquad,
        overseasCount: preloadedOverseas,
        tradesUsed: 0,
        playingXI: [],
        battingOrder: [],
        bowlingPlan: [],
        captainId: null,
        impactPlayerId: null,
        xiLocked: false
      };
    });

    const hostTeam = teams.find((t) => t.ownerUserId === hostUserId) || teams[0];

    const room = {
      code: roomCode,
      hostId: hostTeam.id,
      hostToken: hostTeam.reconnectToken,
      hostSocketId: null,
      phase: ROOM_PHASES.LOBBY,
      settings: {
        purseLimit: defaultPurseLimit,
        squadMode: isFull ? 'full' : 'quick',
        minSquad,
        maxSquad,
        maxOverseas,
        playerOrder,
        enableTrading: s.enableTrading !== undefined ? Boolean(s.enableTrading) : false,
        pitchType: PITCH_TYPES.includes(s.pitchType) ? s.pitchType : 'RANDOM'
      },
      tournamentMeta: {
        tournamentId: tournament.id,
        tournamentName: tournament.name,
        seasonId: season.id,
        seasonNumber: season.season_number || 1,
        inviteCode: roomCode,
        persistedMatchKeys: new Set(),
        completionPersisted: false
      },
      teams,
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

    const excludedSet = new Set((excludedPlayerIds || []).map(String));
    const filteredPool = excludedSet.size > 0
      ? ALL_PLAYERS.filter((p) => !excludedSet.has(String(p.id)))
      : ALL_PLAYERS;

    const { deck, reservePool, playerOrder: resolvedOrder, isTopStarsPool } = buildAuctionDeck(
      filteredPool,
      room.settings,
      room.teams.length
    );

    room.phase = ROOM_PHASES.AUCTION;
    room.auction = {
      deck,
      reservePool,
      playerOrder: resolvedOrder,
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
      rtmEligibleByPlayerId: { ...(rtmEligibleByPlayerId || {}) },
      rtmDecision: null,
      timer: INITIAL_TIMER_MAIN,
      maxTimer: INITIAL_TIMER_MAIN,
      lotEndsAt: null,
      timerSpeed: 1,
      paused: false,
      statusCue: '',
      lastResult: null,
      isAccelerated: false
    };

    this.advanceToNextPlayer(room);
    return room;
  }

  createCarryForwardLeagueRoom({ tournament, season, franchises, clonedRosters = [], hostUserId }) {
    const roomCode = String(tournament.invite_code || '').trim().toUpperCase();
    this.clearRoomTimers(roomCode);

    const s = tournament.settings_json || {};
    const defaultPurseLimit = Number(s.purse) || 10000;
    const maxSquad = Number(s.maxSquadSize) || 15;
    const isFull = maxSquad >= 20 || s.squadMode === 'full';
    const minSquad = isFull ? 18 : 11;
    const maxOverseas = Number(s.maxOverseas) || MAX_OVERSEAS_SQUAD;
    const playersById = new Map(ALL_PLAYERS.map((p) => [String(p.id), p]));

    const teams = franchises.map((f, idx) => {
      const fid = f.id || f.franchise_id;
      const teamId = this.generateId('team');
      const reconnectToken = this.generateToken();
      const logo = f.logo_url
        ? { type: 'upload', value: f.logo_url }
        : f.preset_badge
        ? { type: 'emoji', value: f.preset_badge }
        : { type: 'svg', value: `crest-${(idx % 8) + 1}` };

      const fRows = clonedRosters.filter((r) => r.franchise_id === fid);
      const squad = fRows.map((r) => {
        const base = playersById.get(String(r.player_id));
        return {
          ...(base || {
            id: String(r.player_id),
            name: r.player_name || 'Player',
            role: 'BAT',
            country: 'India',
            isOverseas: false,
            basePrice: 20,
            ratings: { batting: 75, bowling: 30, overall: 75 },
            preferredPosition: 'MIDDLE',
            bowlingPhase: null,
            battingHand: 'RHB',
            personality: 'COOL',
            bowlingType: null
          }),
          soldPrice: Number(r.price) || 20,
          acquiredVia: r.acquired_via || 'CARRY_FORWARD',
          boughtInSet: 'Carry Forward'
        };
      });

      const overseasCount = squad.filter((p) => p.isOverseas).length;
      const order = pickOptimalPlayingXI(squad);
      const squadMap = new Map(squad.map((p) => [p.id, p]));
      const xi = order.map((id) => squadMap.get(id)).filter(Boolean);
      const bowlingPlan = pickOptimalBowlingPlan(xi);
      const captainId = pickDefaultCaptainId(xi);
      const impactPlayerId = pickDefaultImpactPlayerId(squad, order);

      return {
        id: teamId,
        reconnectToken,
        socketId: null,
        connected: false,
        isBot: false,
        franchiseId: fid,
        ownerUserId: f.owner_user_id,
        shortCode: f.short_code || '',
        secondaryColor: f.secondary_color || '#1E293B',
        motto: f.motto || '',
        titlesWon: Number(f.total_titles) || 0,
        isDefendingChamp: Boolean(
          tournament.defending_champion_franchise_id
            ? tournament.defending_champion_franchise_id === fid
            : false
        ),
        teamName: this.sanitizeTeamName(f.name, `Franchise ${idx + 1}`),
        color: this.sanitizeColor(f.primary_color, TEAM_COLORS[idx % TEAM_COLORS.length]),
        logo: this.sanitizeLogo(logo, `crest-${(idx % 8) + 1}`),
        purse: defaultPurseLimit,
        rtmRemaining: 0,
        squad,
        overseasCount,
        tradesUsed: 0,
        playingXI: order,
        battingOrder: order,
        bowlingPlan,
        captainId,
        impactPlayerId,
        xiLocked: true
      };
    });

    const hostTeam = teams.find((t) => t.ownerUserId === hostUserId) || teams[0];
    const pitchType = PITCH_TYPES.includes(s.pitchType) ? s.pitchType : 'RANDOM';
    const tournamentState = createTournamentState(teams, pitchType);

    const room = {
      code: roomCode,
      hostId: hostTeam.id,
      hostToken: hostTeam.reconnectToken,
      hostSocketId: null,
      phase: ROOM_PHASES.SIMULATION,
      settings: {
        purseLimit: defaultPurseLimit,
        squadMode: isFull ? 'full' : 'quick',
        minSquad,
        maxSquad,
        maxOverseas,
        playerOrder: isFull ? 'classic' : 'random',
        enableTrading: false,
        pitchType
      },
      tournamentMeta: {
        tournamentId: tournament.id,
        tournamentName: tournament.name,
        seasonId: season.id,
        seasonNumber: season.season_number || 1,
        inviteCode: roomCode,
        persistedMatchKeys: new Set(),
        completionPersisted: false
      },
      teams,
      auction: this.createEmptyAuctionState(),
      banterFeed: [],
      pendingTrades: [],
      tradeHistory: [],
      tradeTimer: TRADE_WINDOW_SECONDS,
      playingXiTimer: PLAYING_XI_TIMER_SECONDS,
      tournament: tournamentState,
      liveMatch: null,
      leagueResult: buildLeagueResultCompatibility(tournamentState),
      allHumansDisconnectedAt: null,
      createdAt: Date.now(),
      lastActivityAt: Date.now()
    };

    this.rooms.set(roomCode, room);
    return room;
  }

  getSeatForUser(roomCode, userId, franchiseId = null) {
    const room = this.getRoomByCode(roomCode);
    if (!room) return null;
    const team = room.teams.find(
      (t) =>
        (userId && t.ownerUserId === userId) ||
        (franchiseId && t.franchiseId === franchiseId)
    );
    if (!team) return null;
    return {
      roomCode: room.code,
      teamId: team.id,
      reconnectToken: team.reconnectToken,
      state: this.serializeRoom(room)
    };
  }

  _persistMatchIfLinked(room, result) {
    try {
      const meta = room?.tournamentMeta;
      const teamsById = new Map((room.teams || []).map((t) => [t.id, t]));

      // Always build seasonSummary + crown defending champ for ANY Final (standalone OR Supabase tournament)
      if (room.tournament?.stage === 'COMPLETED' && !room.tournament.seasonSummary) {
        const champId = room.tournament.champion?.teamId || room.tournament.champion?.id;
        const champTeam = teamsById.get(champId);
        const summary = buildSeasonSummary(
          room.tournament,
          teamsById,
          result,
          meta?.seasonNumber || 1
        );
        room.tournament.seasonSummary = summary;
        for (const t of room.teams || []) {
          t.isDefendingChamp = t.id === champId;
        }
        if (champTeam) {
          champTeam.titlesWon = (Number(champTeam.titlesWon) || 0) + 1;
        }
        if (summary) {
          this.io.to(room.code).emit('tournament:champion_crowned', {
            tournamentId: meta?.tournamentId || null,
            seasonId: meta?.seasonId || null,
            seasonNumber: meta?.seasonNumber || 1,
            seasonSummary: summary
          });
        }
      }

      if (!meta?.seasonId || !result) return;
      const matchKey = String(result.fixtureId || result.matchNo || `${result.teamA?.id}-${result.teamB?.id}-${result.stage}`);
      if (meta.persistedMatchKeys.has(matchKey)) return;
      meta.persistedMatchKeys.add(matchKey);

      Promise.resolve(
        persistMatchResult({
          seasonId: meta.seasonId,
          result,
          teamsById
        })
      )
        .then(() => {
          this.io.to(`tournament:${meta.tournamentId}`).emit('tournament:match_recorded', {
            tournamentId: meta.tournamentId,
            seasonId: meta.seasonId,
            matchKey
          });
        })
        .catch((err) => console.warn('[TOURNAMENT DB] match hook error:', err?.message));

      if (room.tournament?.stage === 'COMPLETED' && !meta.completionPersisted) {
        meta.completionPersisted = true;
        const champTeam = teamsById.get(room.tournament.champion?.id || room.tournament.champion?.teamId);
        const runnerId =
          result?.loserId ||
          room.tournament.runnerUp?.id ||
          room.tournament.runnerUp?.teamId ||
          room.tournament.standings?.find((s) => s.teamId !== champTeam?.id)?.teamId;
        const runnerTeam = runnerId ? teamsById.get(runnerId) : null;
        if (champTeam?.franchiseId) {
          Promise.resolve(
            persistSeasonCompletion({
              tournamentId: meta.tournamentId,
              seasonId: meta.seasonId,
              seasonNumber: meta.seasonNumber,
              tournamentName: meta.tournamentName,
              championFranchiseId: champTeam.franchiseId,
              runnerUpFranchiseId: runnerTeam?.franchiseId || null,
              seasonSummary: room.tournament.seasonSummary || null
            })
          ).catch((err) => console.warn('[TOURNAMENT DB] completion hook error:', err?.message));
        }
      }
    } catch (err) {
      console.warn('[TOURNAMENT DB] _persistMatchIfLinked sync error:', err?.message);
    }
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
