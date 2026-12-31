import React, { useEffect, useRef, useState, useCallback } from 'react';
import { io } from 'socket.io-client';
import { HomeScreen } from './components/HomeScreen';
import { LobbyScreen } from './components/LobbyScreen';
import { AuctionRoom } from './components/AuctionRoom';
import { TradeWindowScreen } from './components/TradeWindowScreen';
import { PlayingXIScreen } from './components/PlayingXIScreen';
import { LeagueScreen } from './components/LeagueScreen';
import { ReactionOverlay } from './components/ReactionOverlay';
import { BroadcastStinger } from './components/BroadcastStinger';
import { DrsBroadcastModal } from './components/drs/DrsBroadcastModal';
import { SeasonWinnerAnimation } from './components/SeasonWinnerAnimation';
import { AuthGate } from './components/AuthGate';
import { FranchiseStudio } from './components/FranchiseStudio';
import { TournamentHub } from './components/TournamentHub';
import { TournamentLobby } from './components/TournamentLobby';
import { useAuth } from './context/AuthContext';

const PENDING_JOIN_KEY = 'ipl_pending_join_code';

function parseAppRoute() {
  if (typeof window === 'undefined') return { view: 'hub', tournamentId: null, joinCode: null };
  const path = window.location.pathname || '/';
  const joinMatch = path.match(/^\/join\/([A-Za-z0-9]{4,8})\/?$/);
  if (joinMatch) {
    return { view: 'hub', tournamentId: null, joinCode: joinMatch[1].toUpperCase() };
  }
  const tMatch = path.match(/^\/tournaments\/([0-9a-fA-F-]{8,64})\/?$/);
  if (tMatch) {
    return { view: 'tournament', tournamentId: tMatch[1], joinCode: null };
  }
  return { view: 'hub', tournamentId: null, joinCode: null };
}
import { soundEngine } from './utils/soundEngine';
import { announcerVoice } from './utils/announcerVoice';
import { API_BASE_URL } from './lib/api';

const SESSION_KEY = 'ipl_auction_session';
const ROOM_TOKENS_KEY = 'ipl_auction_room_tokens';
const SERVER_URL = API_BASE_URL || undefined;

function readSavedSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function readTokenForRoom(roomCode) {
  try {
    const code = String(roomCode || '').trim().toUpperCase();
    const saved = readSavedSession();
    if (saved?.roomCode === code && saved?.reconnectToken) return saved;
    const rawMap = localStorage.getItem(ROOM_TOKENS_KEY);
    const map = rawMap ? JSON.parse(rawMap) : {};
    return map[code] || null;
  } catch {
    return null;
  }
}

function writeSavedSession(session) {
  try {
    if (session) {
      const normalized = {
        roomCode: String(session.roomCode || '').trim().toUpperCase(),
        reconnectToken: session.reconnectToken,
        teamId: session.teamId
      };
      localStorage.setItem(SESSION_KEY, JSON.stringify(normalized));
      const rawMap = localStorage.getItem(ROOM_TOKENS_KEY);
      const map = rawMap ? JSON.parse(rawMap) : {};
      map[normalized.roomCode] = normalized;
      localStorage.setItem(ROOM_TOKENS_KEY, JSON.stringify(map));
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function clearTokenForRoom(roomCode) {
  try {
    const code = String(roomCode || '').trim().toUpperCase();
    const rawMap = localStorage.getItem(ROOM_TOKENS_KEY);
    if (rawMap) {
      const map = JSON.parse(rawMap);
      delete map[code];
      localStorage.setItem(ROOM_TOKENS_KEY, JSON.stringify(map));
    }
  } catch {
    // ignore
  }
}

export default function App() {
  const {
    isConfigured: authConfigured,
    session: authSession,
    accessToken,
    user: authProfile,
    franchise,
    loading: authLoading,
    profileLoading,
    isWakingServer,
    profileAttempt,
    profileError,
    refreshProfile,
    signOut
  } = useAuth();
  const accessTokenRef = useRef(accessToken);
  const prevAccessTokenRef = useRef(null);
  const roomRef = useRef(null);
  const [showStudio, setShowStudio] = useState(false);
  const [showQuickPlay, setShowQuickPlay] = useState(false);
  const [route, setRoute] = useState(() => parseAppRoute());
  const [pendingJoinCode, setPendingJoinCode] = useState(() => {
    const parsed = parseAppRoute();
    if (parsed.joinCode) {
      try { sessionStorage.setItem(PENDING_JOIN_KEY, parsed.joinCode); } catch { /* ignore */ }
      return parsed.joinCode;
    }
    try { return sessionStorage.getItem(PENDING_JOIN_KEY) || ''; } catch { return ''; }
  });

  const navigateTo = useCallback((nextPath) => {
    try {
      if (window.location.pathname !== nextPath) {
        window.history.pushState({}, '', nextPath);
      }
    } catch {
      // ignore
    }
    setRoute(parseAppRoute());
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(parseAppRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const clearPendingJoin = useCallback(() => {
    setPendingJoinCode('');
    try { sessionStorage.removeItem(PENDING_JOIN_KEY); } catch { /* ignore */ }
  }, []);

  const socketRef = useRef(null);
  const lastTickSoundRef = useRef(null);
  const activeTokenRef = useRef(null);
  const activeSessionRef = useRef(readSavedSession());
  const isBiddingRef = useRef(false);
  const bidFailsafeRef = useRef(null);
  const clockOffsetRef = useRef(0);
  const lastStingerAtRef = useRef(0);
  const stingerTimerRef = useRef(null);
  const drsTimerRef = useRef(null);
  const drsVerdictTimerRef = useRef(null);
  const revealTimersRef = useRef([]);
  const nailBiterTimerRef = useRef(null);
  const signatureTimerRef = useRef(null);
  const lastMatchOverKeyRef = useRef('');
  const lastFixtureIdRef = useRef('');
  const lastProcessedOverSeqRef = useRef(0);
  const lastProcessedDeliveryIdRef = useRef('');
  const lastQueuedSeqRef = useRef(0);
  const deliveryQueueRef = useRef([]);
  const overQueueRef = useRef([]);
  const isAnimatingOverRef = useRef(false);
  const drsPausedRef = useRef(false);
  const lastFlipIdRef = useRef('');

  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [isBidding, setIsBidding] = useState(false);
  const [clockOffset, setClockOffset] = useState(0);
  const [stinger, setStinger] = useState(null);
  const [drsOverlay, setDrsOverlay] = useState(null);
  const [nailBiterAlert, setNailBiterAlert] = useState('');
  const [signatureBanner, setSignatureBanner] = useState(null);
  const [liveReveal, setLiveReveal] = useState(null);
  const [myQueuedNextBowlerId, setMyQueuedNextBowlerId] = useState(null);
  const [myQueuedNextBatterId, setMyQueuedNextBatterId] = useState(null);
  const [matchTactics, setMatchTactics] = useState(null);
  const [latestDelivery, setLatestDelivery] = useState(null);
  const [deliveryBatch, setDeliveryBatch] = useState([]);
  const [plannedBowlerNotice, setPlannedBowlerNotice] = useState(null);
  const [error, setError] = useState('');
  const [room, setRoom] = useState(null);
  const [myTeamId, setMyTeamId] = useState(null);
  const [savedSession, setSavedSession] = useState(() => readSavedSession());
  const [muted, setMuted] = useState(() => soundEngine.isMuted());
  const [voiceEnabled, setVoiceEnabled] = useState(() => announcerVoice.isEnabled());
  const [phaseBanner, setPhaseBanner] = useState(null);
  const [toast, setToast] = useState('');
  const [reactions, setReactions] = useState([]);
  const [championSummary, setChampionSummary] = useState(null);
  const [devPreviewSummary, setDevPreviewSummary] = useState(null);

  // Dev helper: call window.previewWinnerAnimation() in console anytime to test 3D/2D fallback & Act 2 Sign-on-Camera
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    window.previewWinnerAnimation = (overrides = {}) => {
      setDevPreviewSummary({
        seasonNumber: overrides.seasonNumber || 1,
        champion: {
          teamId: 'preview-champ',
          name: overrides.name || 'Royal Champions',
          shortCode: overrides.shortCode || 'CSK',
          primaryColor: overrides.primaryColor || '#F59E0B',
          secondaryColor: overrides.secondaryColor || '#1E3A8A',
          logo: overrides.logo || { type: 'emoji', value: '🦁' },
          logoUrl: overrides.logoUrl || null,
          motto: overrides.motto || 'Built at the Auction. Crowned on the Field.',
          captainName: overrides.captainName || 'MS Dhoni',
          finalMargin: overrides.finalMargin || 'Won by 6 wickets (4 balls remaining)',
          finalScoreline: 'Royal Champions 192/4 (19.2) vs Metro Titans 188/7 (20.0)',
          playingXI: [
            { id: '1', name: 'Shubman Gill', role: 'BAT' },
            { id: '2', name: 'Vaibhav Suryavanshi', role: 'BAT' },
            { id: '3', name: 'Virat Kohli', role: 'BAT' },
            { id: '4', name: 'Suryakumar Yadav', role: 'BAT' },
            { id: '5', name: 'MS Dhoni', role: 'WK', isCaptain: true },
            { id: '6', name: 'Hardik Pandya', role: 'AR' },
            { id: '7', name: 'Ravindra Jadeja', role: 'AR' },
            { id: '8', name: 'Rashid Khan', role: 'BOWL' },
            { id: '9', name: 'Jasprit Bumrah', role: 'BOWL' },
            { id: '10', name: 'Mohammed Siraj', role: 'BOWL' },
            { id: '11', name: 'Arshdeep Singh', role: 'BOWL' }
          ]
        },
        runnerUp: { name: 'Metro Titans', shortCode: 'MTN' },
        awards: {
          playerOfFinal: { name: 'MS Dhoni', teamName: 'Royal Champions', statsText: '48*(19) & 2 catches' },
          orangeCap: { name: 'Shubman Gill', teamName: 'Royal Champions', runs: 412, avg: 58.9, strikeRate: 156.2 },
          purpleCap: { name: 'Jasprit Bumrah', teamName: 'Royal Champions', wickets: 16, economy: 6.42 },
          mvp: { name: 'Hardik Pandya', teamName: 'Royal Champions', impactPoints: 342 },
          maxSixes: { name: 'Vaibhav Suryavanshi', teamName: 'Royal Champions', sixes: 24, runs: 368 }
        },
        completedAt: new Date().toISOString()
      });
    };
    return () => {
      delete window.previewWinnerAnimation;
    };
  }, []);

  const syncClock = useCallback((serverTime) => {
    if (typeof serverTime !== 'number' || !Number.isFinite(serverTime)) return;
    const nextOffset = serverTime - Date.now();
    clockOffsetRef.current = nextOffset;
    setClockOffset(nextOffset);
  }, []);

  const handleEnterAuctionSeat = useCallback(
    (seat) => {
      if (!seat?.roomCode || !seat?.reconnectToken) return;
      const nextSession = {
        roomCode: seat.roomCode,
        teamId: seat.teamId,
        reconnectToken: seat.reconnectToken
      };
      activeTokenRef.current = nextSession.reconnectToken;
      activeSessionRef.current = nextSession;
      writeSavedSession(nextSession);
      setSavedSession(nextSession);

      const socket = socketRef.current;
      if (socket?.connected) {
        socket.emit(
          'rejoin_room',
          { roomCode: seat.roomCode, reconnectToken: seat.reconnectToken },
          (res) => {
            if (res?.ok && res.state) {
              if (res.state.serverTime) syncClock(res.state.serverTime);
              setRoom(res.state);
              setMyTeamId(res.teamId);
            } else if (seat.state) {
              if (seat.state.serverTime) syncClock(seat.state.serverTime);
              setRoom(seat.state);
              setMyTeamId(seat.teamId);
            }
          }
        );
      } else if (seat.state) {
        if (seat.state.serverTime) syncClock(seat.state.serverTime);
        setRoom(seat.state);
        setMyTeamId(seat.teamId);
      }
    },
    [syncClock]
  );

  const initialRoomCode = (() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return (params.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    } catch {
      return '';
    }
  })();

  const clearRevealTimers = useCallback(() => {
    for (const tid of revealTimersRef.current) {
      clearTimeout(tid);
    }
    revealTimersRef.current = [];
    if (signatureTimerRef.current) {
      clearTimeout(signatureTimerRef.current);
      signatureTimerRef.current = null;
    }
    isAnimatingOverRef.current = false;
  }, []);

  const resetOverPlaybackQueue = useCallback(() => {
    clearRevealTimers();
    drsPausedRef.current = false;
    overQueueRef.current = [];
    lastProcessedOverSeqRef.current = 0;
    lastMatchOverKeyRef.current = '';
  }, [clearRevealTimers]);

  const showError = useCallback((msg) => {
    setError(msg || 'Something went wrong.');
    setTimeout(() => {
      setError((cur) => (cur === msg ? '' : cur));
    }, 4500);
  }, []);

  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  useEffect(() => {
    const prev = prevAccessTokenRef.current;
    prevAccessTokenRef.current = accessToken;
    accessTokenRef.current = accessToken;
    const sock = socketRef.current;
    if (sock) {
      sock.auth = { token: accessToken || undefined };
      // Re-handshake once when signing in while idle so server attaches socket.data.user/franchise
      if (!prev && accessToken && !roomRef.current && sock.connected) {
        sock.disconnect().connect();
      }
    }
  }, [accessToken]);

  useEffect(() => {
    const socket = io(SERVER_URL, {
      transports: ['websocket', 'polling'],
      auth: { token: accessTokenRef.current || undefined },
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000
    });
    socketRef.current = socket;

    const clearSession = (code) => {
      activeTokenRef.current = null;
      activeSessionRef.current = null;
      if (code) clearTokenForRoom(code);
      writeSavedSession(null);
      setSavedSession(null);
    };

    const applyFullState = (state, teamId) => {
      if (state?.serverTime) syncClock(state.serverTime);
      if (state) setRoom(state);
      if (teamId) setMyTeamId(teamId);
    };

    const flashStinger = (type, subText = '', isDuck = false, duckBatter = '', durMs = 1100) => {
      const now = Date.now();
      lastStingerAtRef.current = now;
      if (stingerTimerRef.current) clearTimeout(stingerTimerRef.current);
      setStinger({
        id: `${type}-${now}`,
        type,
        subText,
        isDuck,
        duckBatter
      });
      stingerTimerRef.current = setTimeout(() => {
        setStinger(null);
      }, durMs);
    };

    const queueRevealTimeout = (fn, ms) => {
      const id = setTimeout(() => {
        revealTimersRef.current = revealTimersRef.current.filter((t) => t !== id);
        fn();
      }, ms);
      revealTimersRef.current.push(id);
      return id;
    };

    const attemptRejoin = (session) => {
      if (!session?.roomCode || !session?.reconnectToken) return;
      setReconnecting(true);
      socket.emit(
        'rejoin_room',
        { roomCode: session.roomCode, reconnectToken: session.reconnectToken },
        (res) => {
          setReconnecting(false);
          if (res?.ok && res.state) {
            const nextSession = {
              roomCode: res.roomCode,
              teamId: res.teamId,
              reconnectToken: res.reconnectToken || session.reconnectToken
            };
            activeTokenRef.current = nextSession.reconnectToken;
            activeSessionRef.current = nextSession;
            writeSavedSession(nextSession);
            setSavedSession(nextSession);
            applyFullState(res.state, res.teamId);
          }
          // Note: localStorage is ONLY cleared on explicit rejoin_failed or Leave Room click
        }
      );
    };

    const requestSync = (sessionOverride) => {
      const session = sessionOverride || activeSessionRef.current || readSavedSession();
      if (!session?.roomCode || !session?.reconnectToken || !socket.connected) return;
      socket.emit(
        'request_sync',
        { roomCode: session.roomCode, reconnectToken: session.reconnectToken },
        (res) => {
          if (res?.ok && res.state) {
            applyFullState(res.state, res.teamId);
          }
        }
      );
    };

    socket.on('connect', () => {
      setConnected(true);
      const session = activeSessionRef.current || readSavedSession();
      if (session?.roomCode && session?.reconnectToken) {
        attemptRejoin(session);
      }
    });

    socket.on('rejoin_failed', (payload) => {
      setReconnecting(false);
      clearSession(payload?.roomCode);
      setRoom(null);
      setMyTeamId(null);
    });

    socket.on('disconnect', () => {
      setConnected(false);
      if (bidFailsafeRef.current) {
        clearTimeout(bidFailsafeRef.current);
        bidFailsafeRef.current = null;
      }
      isBiddingRef.current = false;
      setIsBidding(false);
    });

    socket.on('timer_tick', (tick) => {
      if (!tick) return;
      if (tick.serverTime) syncClock(tick.serverTime);
      const nextRemaining = tick.remainingSeconds ?? tick.timer;
      setRoom((prev) => {
        if (!prev?.auction) return prev;
        if (tick.currentPlayerId && prev.auction.currentPlayer?.id !== tick.currentPlayerId) {
          return prev;
        }
        return {
          ...prev,
          auction: {
            ...prev.auction,
            timer: nextRemaining ?? prev.auction.timer,
            remainingSeconds: nextRemaining ?? prev.auction.remainingSeconds,
            lotEndsAt: tick.lotEndsAt !== undefined ? tick.lotEndsAt : prev.auction.lotEndsAt,
            timerSpeed: tick.timerSpeed ?? prev.auction.timerSpeed ?? 1,
            statusCue: tick.statusCue !== undefined ? tick.statusCue : prev.auction.statusCue,
            paused: tick.paused !== undefined ? tick.paused : prev.auction.paused
          }
        };
      });

      if (!tick.paused && nextRemaining >= 1) {
        const tickKey = `${tick.currentPlayerId}-${nextRemaining}-${tick.statusCue}`;
        if (lastTickSoundRef.current !== tickKey) {
          lastTickSoundRef.current = tickKey;
          soundEngine.playTick(nextRemaining <= 3, tick.timerSpeed || 1);
          if (tick.statusCue === 'Going once...') announcerVoice.goingOnce(tick.currentPlayerId);
          else if (tick.statusCue === 'Going twice...') announcerVoice.goingTwice(tick.currentPlayerId);
        }
      }
    });

    socket.on('bid_update', (update) => {
      if (!update) return;
      if (update.serverTime) syncClock(update.serverTime);
      soundEngine.playBidChime();

      setRoom((prev) => {
        if (!prev?.auction) return prev;
        const existingHistory = prev.auction.bidHistory || [];
        const item = update.bidHistoryItem;
        const nextHistory =
          item && !existingHistory.some((b) => b.id === item.id)
            ? [item, ...existingHistory].slice(0, 25)
            : existingHistory;

        return {
          ...prev,
          auction: {
            ...prev.auction,
            currentBid: update.currentBid,
            highestBidderId: update.highestBidderId,
            highestBidderName: update.highestBidderName,
            highestBidderColor: update.highestBidderColor ?? prev.auction.highestBidderColor,
            bidHistory: nextHistory,
            timer: update.remainingSeconds ?? prev.auction.timer,
            remainingSeconds: update.remainingSeconds ?? prev.auction.remainingSeconds,
            lotEndsAt: update.lotEndsAt !== undefined ? update.lotEndsAt : prev.auction.lotEndsAt,
            passedTeamIds: update.passedTeams ?? [],
            statusCue: update.statusCue ?? ''
          }
        };
      });
    });

    socket.on('passed_teams_update', (payload) => {
      if (!Array.isArray(payload?.passedTeamIds)) return;
      setRoom((prev) => {
        if (!prev?.auction) return prev;
        return {
          ...prev,
          auction: {
            ...prev.auction,
            passedTeamIds: payload.passedTeamIds
          }
        };
      });
    });

    socket.on('team_status_update', (payload) => {
      if (!payload?.teamId) return;
      setRoom((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          hostId: payload.hostId ?? prev.hostId,
          teams: prev.teams.map((t) =>
            t.id === payload.teamId
              ? {
                ...t,
                connected: payload.connected !== undefined ? payload.connected : t.connected,
                isBot: payload.isBot !== undefined ? payload.isBot : t.isBot
              }
              : t
          )
        };
      });
    });

    socket.on('xi_timer_tick', (tick) => {
      if (tick?.timer === undefined) return;
      setRoom((prev) => (prev ? { ...prev, playingXiTimer: tick.timer } : prev));
    });

    socket.on('tactics_timer_tick', (tick) => {
      if (tick?.timer === undefined) return;
      setRoom((prev) => (prev ? { ...prev, playingXiTimer: tick.timer } : prev));
    });

    socket.on('trade_timer_tick', (tick) => {
      if (tick?.timer === undefined) return;
      setRoom((prev) => (prev ? { ...prev, tradeTimer: tick.timer } : prev));
    });

    const pumpOverQueue = () => {
      if (isAnimatingOverRef.current || drsPausedRef.current) return;
      const nextItem = overQueueRef.current.shift();
      if (!nextItem) return;
      const { match, balls, pacing } = nextItem;
      if (!match?.lastOver) {
        pumpOverQueue();
        return;
      }

      isAnimatingOverRef.current = true;
      const overKey = `${match.fixtureId}-${match.lastOver.inningsNo}-${match.lastOver.overNo}`;
      lastMatchOverKeyRef.current = overKey;

      const speed = Number(pacing?.speed ?? match.speed ?? 1) || 1;
      const ballDelayMs = speed >= 4 ? 0 : speed === 2 ? 400 : 800;
      const overBeatMs = 350; // silent 350ms beat after final ball before next over starts
      const safeBalls = Array.isArray(balls) && balls.length > 0 ? balls : match.lastOver.ballSnapshots || [];

      const triggerBallAudioAndStinger = (ball) => {
        // Strict per-delivery deduplication so wicket banner & SFX fire ONCE per unique ball
        const dKey =
          ball.deliveryId ||
          `${match.fixtureId}_${match.currentInnings}_${match.lastOver.overNo}_${ball.overBallLabel || ball.ballLabel}_${ball.teamRuns ?? ball.scoreAfterBall ?? 0}_${ball.teamWickets ?? ball.wicketsAfterBall ?? 0}`;
        if (lastProcessedDeliveryIdRef.current === dKey) {
          return;
        }
        lastProcessedDeliveryIdRef.current = dKey;

        const bev = ball.events || [];
        if (bev.includes('HAT_TRICK') || bev.includes('WICKET')) {
          soundEngine.playWicketHorn();
        } else if (bev.includes('SIX')) {
          soundEngine.playBoundaryRoar(true);
        } else if (bev.includes('FOUR')) {
          soundEngine.playBoundaryRoar(false);
        }

        if (
          match.currentInnings === 2 &&
          match.lastOver.overNo >= 19 &&
          ball.runsNeeded !== null &&
          ball.runsNeeded > 0 &&
          ball.runsNeeded <= 24
        ) {
          soundEngine.playHeartbeat();
        }

        if (bev.includes('HAT_TRICK')) {
          flashStinger('HAT_TRICK', match.lastOver.bowlerName);
          announcerVoice.bigWicket(ball.overBallLabel || ball.ballLabel);
        } else if (bev.includes('CENTURY')) {
          flashStinger('CENTURY', ball.milestoneBatter || '');
        } else if (bev.includes('FIFTY')) {
          flashStinger('FIFTY', ball.milestoneBatter || '');
        } else if (bev.includes('WICKET')) {
          flashStinger(
            'WICKET',
            match.lastOver.bowlerName ? `By ${match.lastOver.bowlerName}` : '',
            Boolean(ball.isGoldenDuck),
            ball.isGoldenDuck ? ball.dismissedBatterName : ''
          );
          announcerVoice.bigWicket(ball.overBallLabel || ball.ballLabel);
        } else if (bev.includes('SIX')) {
          flashStinger('SIX', `Over ${match.lastOver.overNo}`);
          announcerVoice.hugeSix(ball.overBallLabel || ball.ballLabel);
        }

        if (Array.isArray(ball.triggeredEffects) && ball.triggeredEffects.length > 0) {
          const eff = ball.triggeredEffects[0];
          // Legacy personality signature audio removed (replaced by live momentum bar)
          if (signatureTimerRef.current) clearTimeout(signatureTimerRef.current);
          setSignatureBanner({
            id: `${eff.type}-${Date.now()}`,
            ...eff
          });
          signatureTimerRef.current = setTimeout(() => {
            setSignatureBanner(null);
            signatureTimerRef.current = null;
          }, 1800);
        }
      };

      const finishOverAndAdvance = () => {
        isAnimatingOverRef.current = false;
        pumpOverQueue();
      };

      // 4x Turbo Sim: batch-reveal all balls immediately + silent 350ms beat
      if (speed >= 4 || safeBalls.length === 0) {
        const lastBall = safeBalls[safeBalls.length - 1] || null;
        const drsBall = safeBalls.find((b) => b.drs);
        setLiveReveal({
          fixtureId: match.fixtureId,
          overKey,
          revealedBalls: safeBalls,
          latestSnap: lastBall,
          overDone: true
        });
        if (drsBall?.drs) {
          if (drsTimerRef.current) clearTimeout(drsTimerRef.current);
          soundEngine.playDrsTension();
          setDrsOverlay({
            ...drsBall.drs,
            drsActive: true,
            revealDurationMs: 1200,
            drsRevealEndsAt: Date.now() + clockOffsetRef.current + 1200
          });
          drsTimerRef.current = setTimeout(() => setDrsOverlay(null), 1250);
        } else if (lastBall) {
          const wBall = safeBalls.find((b) => b.events?.includes('WICKET') || b.events?.includes('HAT_TRICK'));
          const sixBall = safeBalls.find((b) => b.events?.includes('SIX'));
          triggerBallAudioAndStinger(wBall || sixBall || lastBall);
        }
        queueRevealTimeout(finishOverAndAdvance, overBeatMs);
        return;
      }

      // 1x / 2x Sequential Ball-by-Ball Reveal Loop (atomic scoreAfterBall snapshots only!)
      // Keep Over N pills visible until Ball 1 of Over N+1 actually commits.
      let revealedBallsAcc = [];

      const revealBallAt = (idx) => {
        if (idx >= safeBalls.length) {
          setLiveReveal((prev) =>
            prev && prev.overKey === overKey
              ? { ...prev, overDone: true }
              : prev
          );
          // Silent 350ms beat so Ball 6 registers visually before advancing
          queueRevealTimeout(finishOverAndAdvance, overBeatMs);
          return;
        }

        const ball = safeBalls[idx];
        const commitBall = () => {
          revealedBallsAcc = [...revealedBallsAcc, ball];
          setLiveReveal({
            fixtureId: match.fixtureId,
            overKey,
            revealedBalls: revealedBallsAcc,
            latestSnap: ball,
            overDone: false
          });
        };

        if (ball.drs) {
          const drsDuration = speed === 2 ? 2000 : 3000;
          const verdictDelay = Math.round(drsDuration * 0.55);
          if (drsTimerRef.current) clearTimeout(drsTimerRef.current);
          if (drsVerdictTimerRef.current) clearTimeout(drsVerdictTimerRef.current);
          soundEngine.playDrsTension();
          setDrsOverlay({
            ...ball.drs,
            drsActive: true,
            revealDurationMs: drsDuration,
            drsRevealEndsAt: Date.now() + clockOffsetRef.current + drsDuration
          });

          drsVerdictTimerRef.current = setTimeout(() => {
            soundEngine.playDrsVerdict(ball.drs.verdict !== 'NOT_OUT');
            commitBall();
          }, verdictDelay);

          drsTimerRef.current = setTimeout(() => {
            setDrsOverlay(null);
          }, drsDuration + 100);

          queueRevealTimeout(() => revealBallAt(idx + 1), drsDuration + (speed === 1 ? 300 : 150));
          return;
        }

        commitBall();
        triggerBallAudioAndStinger(ball);
        const dramaticExtra =
          speed === 1 && (ball.outcome === 'W' || ball.outcome === '6') ? 800 : 0;
        queueRevealTimeout(() => revealBallAt(idx + 1), ballDelayMs + dramaticExtra);
      };

      queueRevealTimeout(() => revealBallAt(0), speed === 1 ? 150 : 80);
    };

    const enqueueOverReveal = (match, balls, pacing, seqId) => {
      if (!match?.lastOver) return;
      if (match.fixtureId !== lastFixtureIdRef.current) {
        lastFixtureIdRef.current = match.fixtureId;
        resetOverPlaybackQueue();
      }

      const incomingSeq = Number(seqId ?? match.lastOver.overSeqId ?? match.overSeqId ?? 0);
      // Ignore duplicate or stale payloads so scoreboard never flickers backward
      if (incomingSeq > 0 && incomingSeq <= lastProcessedOverSeqRef.current) {
        return;
      }
      if (incomingSeq > 0) {
        lastProcessedOverSeqRef.current = incomingSeq;
      }

      overQueueRef.current.push({ match, balls, pacing });
      pumpOverQueue();
    };

    socket.on('match_prematch_update', (payload) => {
      if (!payload?.match) return;
      if (payload.match.serverTime) syncClock(payload.match.serverTime);
      if (payload.match.status === 'TOSS_FLIP') {
        const flipKey = `${payload.match.fixtureId}-${payload.match.tossOutcome}`;
        if (lastFlipIdRef.current !== flipKey) {
          lastFlipIdRef.current = flipKey;
          soundEngine.playCoinFlip();
        }
      }
      setRoom((prev) => {
        if (!prev?.tournament) return prev;
        return {
          ...prev,
          tournament: {
            ...prev.tournament,
            liveMatch: payload.match
          }
        };
      });
    });

    socket.on('match_bowler_pick_update', (payload) => {
      if (!payload?.match) return;
      if (payload.match.serverTime) syncClock(payload.match.serverTime);
      setRoom((prev) => {
        if (!prev?.tournament) return prev;
        return {
          ...prev,
          tournament: {
            ...prev.tournament,
            liveMatch: payload.match
          }
        };
      });
    });

    socket.on('my_queue_state', (payload) => {
      if (!payload) return;
      if ('queuedNextBowlerId' in payload) {
        setMyQueuedNextBowlerId(payload.queuedNextBowlerId || null);
      }
      if ('queuedNextBatterId' in payload) {
        setMyQueuedNextBatterId(payload.queuedNextBatterId || null);
      }
    });

    socket.on('match:delivery', (ev) => {
      if (!ev) return;
      const seq = Number(ev.deliverySeq ?? ev.snapshot?.deliverySeq ?? 0) || 0;
      if (seq > 0) {
        if (seq <= lastQueuedSeqRef.current) return;
        lastQueuedSeqRef.current = seq;
      }
      // Push directly into mutable FIFO ref queue (never overwritten by React batching!)
      deliveryQueueRef.current.push(ev);
      if (deliveryQueueRef.current.length > 60) {
        deliveryQueueRef.current.splice(0, deliveryQueueRef.current.length - 60);
      }
      setLatestDelivery((cur) => (cur?.deliverySeq === seq && seq > 0 ? cur : ev));
      if (ev.tactics) setMatchTactics(ev.tactics);
    });

    socket.on('match:planned_bowler', (payload) => {
      if (!payload?.bowlerName) return;
      setPlannedBowlerNotice(payload);
      setTimeout(() => {
        setPlannedBowlerNotice((cur) =>
          cur?.overNumber === payload.overNumber ? null : cur
        );
      }, 4200);
    });

    socket.on('match:tactics_update', (payload) => {
      if (!payload?.tactics) return;
      setMatchTactics(payload.tactics);
    });

    socket.on('IMPACT_SUB_ACTIVATED', (payload) => {
      if (payload?.match) {
        setRoom((prev) => {
          if (!prev?.tournament) return prev;
          return {
            ...prev,
            tournament: {
              ...prev.tournament,
              liveMatch: payload.match
            }
          };
        });
      }
    });

    socket.on('match_timeout_update', (payload) => {
      if (!payload?.match) return;
      if (payload.match.serverTime) syncClock(payload.match.serverTime);
      setRoom((prev) => {
        if (!prev?.tournament) return prev;
        return {
          ...prev,
          tournament: {
            ...prev.tournament,
            liveMatch: payload.match
          }
        };
      });
    });

    socket.on('drs_prompt', (payload) => {
      if (!payload?.match) return;
      drsPausedRef.current = true;
      if (payload.match.serverTime) syncClock(payload.match.serverTime);
      setRoom((prev) => {
        if (!prev?.tournament) return prev;
        return {
          ...prev,
          tournament: {
            ...prev.tournament,
            liveMatch: payload.match
          }
        };
      });
    });

    socket.on('drs_reveal', (payload) => {
      if (!payload?.drs) return;
      drsPausedRef.current = true;
      if (payload.match?.serverTime) syncClock(payload.match.serverTime);
      if (payload.match) {
        setRoom((prev) => {
          if (!prev?.tournament) return prev;
          return {
            ...prev,
            tournament: {
              ...prev.tournament,
              liveMatch: payload.match
            }
          };
        });
      }
      const durMs = payload.revealDurationMs || 5000;
      const endsAt = payload.drsRevealEndsAt || payload.drs.drsRevealEndsAt || Date.now() + durMs;
      if (drsTimerRef.current) clearTimeout(drsTimerRef.current);
      if (drsVerdictTimerRef.current) clearTimeout(drsVerdictTimerRef.current);
      announcerVoice.drsTaken(payload.drs.id);
      setDrsOverlay({
        ...payload.drs,
        drsActive: true,
        revealDurationMs: durMs,
        drsRevealEndsAt: endsAt
      });
      drsVerdictTimerRef.current = setTimeout(() => {
        announcerVoice.drsVerdict(payload.drs.finalVerdict || payload.drs.verdict, payload.drs.id);
      }, 3800);
    });

    socket.on('drs_resolved', (payload) => {
      if (!payload?.match) return;
      if (drsTimerRef.current) clearTimeout(drsTimerRef.current);
      if (drsVerdictTimerRef.current) clearTimeout(drsVerdictTimerRef.current);
      drsPausedRef.current = false;
      setDrsOverlay(null);
      // Sync atomic resolved DRS snapshot (replace striker & nonStriker together atomically)
      setLiveReveal((prev) => {
        if (!prev || prev.fixtureId !== payload.match.fixtureId) return prev;
        const m = payload.match;
        const safeNonStriker =
          m.nonStriker && m.striker && m.nonStriker.id === m.striker.id ? null : m.nonStriker;
        const updatedSnap = prev.latestSnap
          ? {
            ...prev.latestSnap,
            scoreAfterBall: m.runs,
            wicketsAfterBall: m.wickets,
            teamRuns: m.runs,
            teamWickets: m.wickets,
            strikerStats: m.striker,
            nonStrikerStats: safeNonStriker,
            bowlerStats: m.currentBowler,
            drsReviewsLeft: m.drsReviewsLeft,
            teamDrsLeft: m.teamDrsLeft
          }
          : null;
        return updatedSnap ? { ...prev, latestSnap: updatedSnap } : prev;
      });
      setRoom((prev) => {
        if (!prev?.tournament) return prev;
        return {
          ...prev,
          tournament: {
            ...prev.tournament,
            liveMatch: payload.match
          }
        };
      });
      pumpOverQueue();
    });

    socket.on('match_over_update', (payload) => {
      if (!payload?.match) return;
      setRoom((prev) => {
        if (!prev?.tournament) return prev;
        return {
          ...prev,
          tournament: {
            ...prev.tournament,
            liveMatch: payload.match
          }
        };
      });

      if (payload.metaOnly) {
        return;
      }

      if (payload.snapFinal) {
        resetOverPlaybackQueue();
        setLiveReveal(null);
        return;
      }

      const freshBalls = payload.balls || payload.match.lastOver?.ballSnapshots || [];
      if (Array.isArray(payload.deliveries) && payload.deliveries.length > 0) {
        setDeliveryBatch(payload.deliveries);
      }
      if (freshBalls.length > 0) {
        enqueueOverReveal(
          payload.match,
          freshBalls,
          payload.pacing,
          payload.overSeqId
        );
      } else if (
        payload.match.status === 'TOSS' ||
        payload.match.status === 'PITCH_REPORT'
      ) {
        resetOverPlaybackQueue();
        setLiveReveal(null);
      }
    });

    socket.on('match_pause_state', (payload) => {
      if (payload?.isMatchPaused === undefined) return;
      setRoom((prev) => {
        if (!prev?.tournament?.liveMatch) return prev;
        return {
          ...prev,
          tournament: {
            ...prev.tournament,
            liveMatch: {
              ...prev.tournament.liveMatch,
              isMatchPaused: Boolean(payload.isMatchPaused),
              speed: payload.speed ?? prev.tournament.liveMatch.speed,
              matchSpeed: payload.matchSpeed ?? prev.tournament.liveMatch.matchSpeed
            }
          }
        };
      });
    });

    socket.on('match_speed_update', (payload) => {
      if (!payload?.speed) return;
      setRoom((prev) => {
        if (!prev?.tournament?.liveMatch) return prev;
        return {
          ...prev,
          tournament: {
            ...prev.tournament,
            liveMatch: {
              ...prev.tournament.liveMatch,
              speed: payload.speed,
              matchSpeed: payload.matchSpeed || `${payload.speed}x`,
              isMatchPaused: payload.isMatchPaused ?? prev.tournament.liveMatch.isMatchPaused
            }
          }
        };
      });
    });

    socket.on('nail_biter_alert', (payload) => {
      const msg = payload?.message || '🔥 NAIL-BITER ALERT: LAST 2 OVERS!';
      setNailBiterAlert(msg);
      if (nailBiterTimerRef.current) clearTimeout(nailBiterTimerRef.current);
      nailBiterTimerRef.current = setTimeout(() => {
        setNailBiterAlert('');
      }, 2200);
      setRoom((prev) => {
        if (!prev?.tournament?.liveMatch) return prev;
        return {
          ...prev,
          tournament: {
            ...prev.tournament,
            liveMatch: {
              ...prev.tournament.liveMatch,
              speed: 1,
              matchSpeed: '1x',
              nailBiterTriggered: true
            }
          }
        };
      });
    });

    socket.on('clear_drs', () => {
      if (drsTimerRef.current) clearTimeout(drsTimerRef.current);
      if (drsVerdictTimerRef.current) clearTimeout(drsVerdictTimerRef.current);
      drsPausedRef.current = false;
      clearRevealTimers();
      setLiveReveal(null);
      setDrsOverlay(null);
    });

    socket.on('super_over_start', (payload) => {
      soundEngine.playSuperOverSiren();
      if (!payload?.match) return;
      setRoom((prev) => {
        if (!prev?.tournament) return prev;
        return {
          ...prev,
          tournament: {
            ...prev.tournament,
            liveMatch: payload.match
          }
        };
      });
    });

    socket.on('impact_player_sub', (sub) => {
      if (!sub?.playerIn) return;
      const now = Date.now();
      lastStingerAtRef.current = now;
      if (stingerTimerRef.current) clearTimeout(stingerTimerRef.current);
      setStinger({
        id: `imp-${sub.teamId}-${now}`,
        type: 'IMPACT_SUB',
        subText: `IN: ${sub.playerIn} • OUT: ${sub.playerOut}`,
        isDuck: false
      });
      stingerTimerRef.current = setTimeout(() => {
        setStinger(null);
      }, 2200);
    });

    socket.on('super_over_update', (payload) => {
      if (!payload?.match) return;
      const so = payload.match.superOver;
      const latestInn = so?.secondInnings || so?.firstInnings;
      if (latestInn?.balls?.includes('W')) {
        soundEngine.playWicketHorn();
      } else if (latestInn?.balls?.includes('6')) {
        soundEngine.playBoundaryRoar(true);
      } else if (latestInn?.balls?.includes('4')) {
        soundEngine.playBoundaryRoar(false);
      }
      setRoom((prev) => {
        if (!prev?.tournament) return prev;
        return {
          ...prev,
          tournament: {
            ...prev.tournament,
            liveMatch: payload.match
          }
        };
      });
    });

    socket.on('room_joined', (nextState) => {
      applyFullState(nextState);
    });

    socket.on('room_state', (nextState) => {
      applyFullState(nextState);
      if (
        (nextState?.phase === 'AUCTION' || nextState?.phase === 'ACCELERATED') &&
        nextState?.auction?.currentPlayer?.name &&
        !nextState?.auction?.lastResult &&
        nextState?.auction?.currentBid === 0
      ) {
        announcerVoice.playerIntro(
          nextState.auction.currentPlayer.name,
          nextState.auction.currentPlayer.basePrice
        );
      }
      // Refresh mid-DRS hydration (exact clock-seek contract)
      if (nextState?.tournament?.liveMatch?.status === 'DRS_REVEAL' && nextState.tournament.liveMatch.drsReveal) {
        const d = nextState.tournament.liveMatch.drsReveal;
        const endsAt = nextState.tournament.liveMatch.drsRevealEndsAt || d.drsRevealEndsAt;
        if (endsAt && endsAt - Date.now() > 100) {
          setDrsOverlay({
            ...d,
            drsActive: true,
            revealDurationMs: d.revealDurationMs || 5000,
            drsRevealEndsAt: endsAt
          });
        }
      }
    });

    socket.on('player_resolved', (payload) => {
      if (payload?.status === 'SOLD') {
        soundEngine.playGavelSlam();
        announcerVoice.sold(payload.playerName, payload.teamName, payload.amount);
      } else if (payload?.status === 'UNSOLD') {
        soundEngine.playUnsoldBuzzer();
        announcerVoice.unsold(payload.playerName);
      }
    });

    socket.on('phase_banner', (banner) => {
      setPhaseBanner(banner);
      setTimeout(() => setPhaseBanner(null), 6000);
    });

    socket.on('toast', (payload) => {
      const msg = payload?.message;
      if (!msg) return;
      setToast(msg);
      setTimeout(() => {
        setToast((cur) => (cur === msg ? '' : cur));
      }, 3500);
    });

    socket.on('new_banter', (entry) => {
      if (!entry) return;
      setRoom((prev) => {
        if (!prev) return prev;
        const existing = prev.banterFeed || [];
        if (existing.some((m) => m.id === entry.id)) return prev;
        return {
          ...prev,
          banterFeed: [...existing, entry].slice(-30)
        };
      });
    });

    socket.on('new_reaction', (rxn) => {
      if (!rxn?.emoji) return;
      soundEngine.playReactionPop();
      const burstId = rxn.id || `${Date.now()}-${Math.random()}`;
      const baseLeft = 58 + Math.random() * 26;
      const particles = [0, 1, 2, 3].map((idx) => ({
        key: `${burstId}-${idx}`,
        isPrimary: idx === 0,
        startLeftPct: Math.max(48, Math.min(92, baseLeft + (Math.random() - 0.5) * 14)),
        driftX: Math.round((Math.random() - 0.5) * 90),
        delayMs: idx * 75,
        fontSize: idx === 0 ? 34 : 22 + Math.floor(Math.random() * 10)
      }));

      setReactions((prev) => [...prev.slice(-14), { ...rxn, burstId, particles }]);
      setTimeout(() => {
        setReactions((prev) => prev.filter((b) => b.burstId !== burstId));
      }, 2050);
    });

    socket.on('kicked_from_room', (payload) => {
      clearSession(activeSessionRef.current?.roomCode);
      setRoom(null);
      setMyTeamId(null);
      showError(payload?.reason || 'Removed from room.');
    });

    socket.on('server_error', (payload) => {
      showError(payload?.error || payload?.message || 'Server error while updating match.');
    });

    socket.on('tournament:champion_crowned', (payload) => {
      if (payload?.seasonSummary) {
        setChampionSummary(payload.seasonSummary);
      }
    });

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        requestSync();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (bidFailsafeRef.current) {
        clearTimeout(bidFailsafeRef.current);
        bidFailsafeRef.current = null;
      }
      if (drsTimerRef.current) clearTimeout(drsTimerRef.current);
      if (drsVerdictTimerRef.current) clearTimeout(drsVerdictTimerRef.current);
      if (nailBiterTimerRef.current) clearTimeout(nailBiterTimerRef.current);
      if (signatureTimerRef.current) clearTimeout(signatureTimerRef.current);
      clearRevealTimers();
      socket.disconnect();
    };
  }, [showError, syncClock]);

  const handlePlaceBid = useCallback(() => {
    const socket = socketRef.current;
    if (!socket || !socket.connected || isBiddingRef.current) return;

    isBiddingRef.current = true;
    setIsBidding(true);

    if (bidFailsafeRef.current) clearTimeout(bidFailsafeRef.current);
    // 2-second failsafe timeout: unlocks button & syncs state if packet dropped
    bidFailsafeRef.current = setTimeout(() => {
      bidFailsafeRef.current = null;
      isBiddingRef.current = false;
      setIsBidding(false);
      const session = activeSessionRef.current || readSavedSession();
      if (socket.connected && session?.roomCode && session?.reconnectToken) {
        socket.emit('request_sync', session, (res) => {
          if (res?.ok && res.state) {
            if (res.state.serverTime) syncClock(res.state.serverTime);
            setRoom(res.state);
          }
        });
      }
    }, 2000);

    socket.emit('place_bid', {}, (res) => {
      if (bidFailsafeRef.current) {
        clearTimeout(bidFailsafeRef.current);
        bidFailsafeRef.current = null;
      }
      isBiddingRef.current = false;
      setIsBidding(false);
      if (res && !res.ok && res.error) {
        showError(res.error);
      }
    });
  }, [showError, syncClock]);

  const emitWithAck = (event, payload) => {
    const socket = socketRef.current;
    if (!socket || !socket.connected) {
      showError('Not connected to server.');
      return;
    }
    socket.emit(event, payload, (res) => {
      if (res && !res.ok && res.error) {
        showError(res.error);
      }
    });
  };

  const handleCreateRoom = (payload) => {
    const socket = socketRef.current;
    if (!socket) return;
    setLoading(true);
    setError('');
    socket.emit('create_room', payload, (res) => {
      setLoading(false);
      if (res?.ok) {
        const session = {
          roomCode: res.roomCode,
          teamId: res.teamId,
          reconnectToken: res.reconnectToken
        };
        activeTokenRef.current = session.reconnectToken;
        activeSessionRef.current = session;
        writeSavedSession(session);
        setSavedSession(session);
        if (res.state?.serverTime) syncClock(res.state.serverTime);
        setRoom(res.state);
        setMyTeamId(res.teamId);
      } else {
        showError(res?.error || 'Could not create room.');
      }
    });
  };

  const handleJoinRoom = (payload) => {
    const socket = socketRef.current;
    if (!socket) return;
    setLoading(true);
    setError('');

    const existingForRoom = readTokenForRoom(payload.roomCode);
    if (existingForRoom?.reconnectToken) {
      socket.emit(
        'rejoin_room',
        { roomCode: payload.roomCode, reconnectToken: existingForRoom.reconnectToken },
        (res) => {
          if (res?.ok) {
            setLoading(false);
            const nextSession = {
              roomCode: res.roomCode,
              teamId: res.teamId,
              reconnectToken: res.reconnectToken
            };
            activeTokenRef.current = nextSession.reconnectToken;
            activeSessionRef.current = nextSession;
            writeSavedSession(nextSession);
            setSavedSession(nextSession);
            if (res.state?.serverTime) syncClock(res.state.serverTime);
            setRoom(res.state);
            setMyTeamId(res.teamId);
          } else {
            // Token expired/invalid; fall back to normal join_room
            clearTokenForRoom(payload.roomCode);
            socket.emit('join_room', payload, (joinRes) => {
              setLoading(false);
              if (joinRes?.ok) {
                const session = {
                  roomCode: joinRes.roomCode,
                  teamId: joinRes.teamId,
                  reconnectToken: joinRes.reconnectToken
                };
                activeTokenRef.current = session.reconnectToken;
                activeSessionRef.current = session;
                writeSavedSession(session);
                setSavedSession(session);
                if (joinRes.state?.serverTime) syncClock(joinRes.state.serverTime);
                setRoom(joinRes.state);
                setMyTeamId(joinRes.teamId);
              } else {
                showError(joinRes?.error || 'Could not join room.');
              }
            });
          }
        }
      );
      return;
    }

    socket.emit('join_room', payload, (res) => {
      setLoading(false);
      if (res?.ok) {
        const session = {
          roomCode: res.roomCode,
          teamId: res.teamId,
          reconnectToken: res.reconnectToken
        };
        activeTokenRef.current = session.reconnectToken;
        activeSessionRef.current = session;
        writeSavedSession(session);
        setSavedSession(session);
        if (res.state?.serverTime) syncClock(res.state.serverTime);
        setRoom(res.state);
        setMyTeamId(res.teamId);
      } else {
        showError(res?.error || 'Could not join room.');
      }
    });
  };

  const handleRejoinSaved = () => {
    const socket = socketRef.current;
    if (!socket || !savedSession) return;
    setLoading(true);
    setReconnecting(true);
    socket.emit('rejoin_room', savedSession, (res) => {
      setLoading(false);
      setReconnecting(false);
      if (res?.ok) {
        const nextSession = {
          roomCode: res.roomCode || savedSession.roomCode,
          teamId: res.teamId || savedSession.teamId,
          reconnectToken: res.reconnectToken || savedSession.reconnectToken
        };
        activeTokenRef.current = nextSession.reconnectToken;
        activeSessionRef.current = nextSession;
        writeSavedSession(nextSession);
        setSavedSession(nextSession);
        if (res.state?.serverTime) syncClock(res.state.serverTime);
        setRoom(res.state);
        setMyTeamId(res.teamId);
      } else {
        activeTokenRef.current = null;
        activeSessionRef.current = null;
        clearTokenForRoom(savedSession.roomCode);
        writeSavedSession(null);
        setSavedSession(null);
        showError(res?.error || 'Previous room expired.');
      }
    });
  };

  const handleClearSaved = () => {
    if (savedSession?.roomCode) clearTokenForRoom(savedSession.roomCode);
    writeSavedSession(null);
    setSavedSession(null);
  };

  const handleLeaveRoom = () => {
    clearRevealTimers();
    setLiveReveal(null);
    const currentCode = room?.code;
    emitWithAck('leave_room');
    activeTokenRef.current = null;
    activeSessionRef.current = null;
    if (currentCode) clearTokenForRoom(currentCode);
    writeSavedSession(null);
    setSavedSession(null);
    setRoom(null);
    setMyTeamId(null);
  };

  const handleToggleMute = () => {
    const next = soundEngine.toggleMute();
    setMuted(next);
  };

  const handleToggleVoice = () => {
    const next = announcerVoice.toggle();
    setVoiceEnabled(next);
  };

  const handleImportSnapshot = async (snapshot) => {
    const socket = socketRef.current;
    if (!socket?.connected) return showError('Not connected to server.');
    setLoading(true);
    socket.emit('create_room_from_snapshot', { snapshot }, (res) => {
      setLoading(false);
      if (!res?.ok) return showError(res?.error || 'Could not import snapshot.');
      const nextSession = {
        roomCode: res.roomCode,
        reconnectToken: res.reconnectToken,
        teamId: res.teamId
      };
      activeTokenRef.current = res.reconnectToken;
      activeSessionRef.current = nextSession;
      writeSavedSession(nextSession);
      setSavedSession(nextSession);
      setMyTeamId(res.teamId);
      setRoom(res.state);
    });
  };

  const handleExportSnapshot = () => {
    const socket = socketRef.current;
    if (!socket?.connected) return showError('Not connected to server.');
    socket.emit('export_snapshot', {}, (res) => {
      if (!res?.ok || !res.snapshot) return showError(res?.error || 'Could not export snapshot.');
      const blob = new Blob([JSON.stringify(res.snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ipl-auction-${room?.code || 'snapshot'}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });
  };

  if (devPreviewSummary) {
    return (
      <SeasonWinnerAnimation
        isOpen
        summary={devPreviewSummary}
        isDevPreview
        onClose={() => setDevPreviewSummary(null)}
        onDevTeamSwitch={(primaryColor, secondaryColor, shortCode) =>
          setDevPreviewSummary((prev) =>
            prev
              ? {
                  ...prev,
                  champion: { ...prev.champion, primaryColor, secondaryColor, shortCode }
                }
              : prev
          )
        }
      />
    );
  }

  if (authLoading) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center px-4 text-center">
        <div className="bg-slate-900/85 border border-slate-700/80 rounded-3xl p-8 max-w-sm w-full space-y-3 shadow-2xl">
          <div className="w-10 h-10 mx-auto rounded-full border-4 border-amber-400 border-t-transparent animate-spin" />
          <h2 className="font-display text-2xl font-bold uppercase text-white">
            Loading IPL Arena...
          </h2>
          <p className="text-xs text-slate-400">Checking your account and franchise profile.</p>
        </div>
      </div>
    );
  }

  if (authConfigured && !authSession) {
    return <AuthGate />;
  }

  if (!room && reconnecting) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center px-4 text-center">
        <div className="bg-slate-900/85 border border-slate-700/80 rounded-3xl p-8 max-w-sm w-full space-y-3 shadow-2xl">
          <div className="w-10 h-10 mx-auto rounded-full border-4 border-amber-400 border-t-transparent animate-spin" />
          <h2 className="font-display text-2xl font-bold uppercase text-white">
            Reconnecting to room...
          </h2>
          <p className="text-xs text-slate-400">
            Restoring your franchise, squad, purse, and live auction state.
          </p>
        </div>
      </div>
    );
  }

  if (!room && authConfigured && profileLoading && !franchise) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center px-4 text-center">
        <div className="bg-slate-900/85 border border-slate-700/80 rounded-3xl p-8 max-w-sm w-full space-y-3 shadow-2xl">
          <div className="w-10 h-10 mx-auto rounded-full border-4 border-amber-400 border-t-transparent animate-spin" />
          <h2 className="font-display text-2xl font-bold uppercase text-white">
            {isWakingServer ? 'Waking up game server...' : 'Loading Franchise...'}
          </h2>
          <p className="text-xs text-slate-400">
            {isWakingServer
              ? `Connecting to server (attempt ${profileAttempt}/3). Free-tier servers can take ~30–50s to wake.`
              : 'Syncing your badge, colors, and trophy record.'}
          </p>
        </div>
      </div>
    );
  }

  if (!room && authConfigured && authSession && profileError && !franchise) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center px-4 text-center">
        <div className="bg-slate-900/85 border border-rose-500/40 rounded-3xl p-7 max-w-md w-full space-y-4 shadow-2xl">
          <div className="text-xs font-bold uppercase tracking-widest text-rose-300">
            Session Active • Profile Sync Failed
          </div>
          <h2 className="font-display text-2xl font-bold uppercase text-white">
            Could Not Load Your Franchise
          </h2>
          <p className="text-xs text-rose-200 bg-rose-950/60 border border-rose-500/30 rounded-xl p-3 text-left break-words">
            {profileError}
          </p>
          <p className="text-[11px] text-slate-400">
            Signed in as <span className="text-slate-200 font-semibold">{authSession.user?.email}</span>. Your Supabase session is still active.
          </p>
          <div className="flex items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => refreshProfile(authSession.access_token)}
              className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm transition active:scale-95"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={signOut}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 font-semibold text-sm transition"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!room && authConfigured && (showStudio || !franchise)) {
    return (
      <FranchiseStudio
        onComplete={() => setShowStudio(false)}
        onCancel={franchise ? () => setShowStudio(false) : undefined}
      />
    );
  }

  if (!room && authConfigured && route.view === 'tournament' && route.tournamentId) {
    return (
      <TournamentLobby
        tournamentId={route.tournamentId}
        socket={socketRef.current}
        onBack={() => navigateTo('/')}
        onEnterAuctionSeat={handleEnterAuctionSeat}
      />
    );
  }

  if (!room && authConfigured && !showQuickPlay) {
    return (
      <TournamentHub
        pendingJoinCode={pendingJoinCode}
        onClearPendingJoin={clearPendingJoin}
        onOpenTournament={(tid) => navigateTo(`/tournaments/${tid}`)}
        onOpenStudio={() => setShowStudio(true)}
        onOpenQuickPlay={() => setShowQuickPlay(true)}
      />
    );
  }

  if (!room) {
    return (
      <HomeScreen
        initialRoomCode={initialRoomCode}
        savedSession={savedSession}
        franchise={franchise}
        profile={authProfile}
        onOpenStudio={() => setShowStudio(true)}
        onBackToHub={authConfigured ? () => setShowQuickPlay(false) : undefined}
        onSignOut={authConfigured ? signOut : undefined}
        onCreateRoom={handleCreateRoom}
        onJoinRoom={handleJoinRoom}
        onRejoinSaved={handleRejoinSaved}
        onClearSaved={handleClearSaved}
        onImportSnapshot={handleImportSnapshot}
        loading={loading}
        error={error}
        connected={connected}
      />
    );
  }

  if (room.phase === 'LOBBY') {
    return (
      <LobbyScreen
        room={room}
        myTeamId={myTeamId}
        onUpdateProfile={(data) => emitWithAck('update_team_profile', data)}
        onUpdateSettings={(data) => emitWithAck('update_lobby_settings', data)}
        onAddBot={() => emitWithAck('add_bot_team')}
        onRemoveTeam={(teamId) => emitWithAck('remove_lobby_team', { teamId })}
        onStartAuction={() => emitWithAck('start_auction')}
        onLeaveRoom={handleLeaveRoom}
        error={error}
      />
    );
  }

  if (room.phase === 'AUCTION' || room.phase === 'ACCELERATED') {
    return (
      <>
        <AuctionRoom
          room={room}
          myTeamId={myTeamId}
          myFranchiseId={franchise?.id || null}
          muted={muted}
          voiceEnabled={voiceEnabled}
          isBidding={isBidding}
          clockOffset={clockOffset}
          onToggleMute={handleToggleMute}
          onToggleVoice={handleToggleVoice}
          onPlaceBid={handlePlaceBid}
          onPassPlayer={() => emitWithAck('player_pass')}
          onRtmDecision={(action) => emitWithAck('auction:rtm_decision', { action })}
          onFastForward={() => emitWithAck('host_fast_forward')}
          onTogglePause={() => emitWithAck('host_pause_resume')}
          onSkipPlayer={() => emitWithAck('host_skip_player')}
          onTriggerAccelerated={() => emitWithAck('host_trigger_accelerated')}
          onEndAuctionEarly={() => emitWithAck('end_auction_early')}
          onReplaceWithBot={(teamId) => emitWithAck('host_kick_or_bot', { teamId })}
          onSendBanter={(text, isTaunt) =>
            emitWithAck('send_banter', { roomCode: room.code, text, isTaunt })
          }
          onSendReaction={(emoji) => {
            const socket = socketRef.current;
            if (socket?.connected) {
              socket.emit('send_reaction', { roomCode: room.code, emoji });
            }
          }}
          phaseBanner={phaseBanner}
          toast={toast}
          error={error}
          onLeaveRoom={handleLeaveRoom}
        />
        <ReactionOverlay reactions={reactions} />
      </>
    );
  }

  if (room.phase === 'TRADE_WINDOW') {
    return (
      <TradeWindowScreen
        room={room}
        myTeamId={myTeamId}
        onProposeTrade={(payload) => emitWithAck('propose_trade', payload)}
        onAcceptTrade={(tradeId) => emitWithAck('accept_trade', { tradeId })}
        onDeclineTrade={(tradeId) => emitWithAck('decline_trade', { tradeId })}
        onEndTradingEarly={() => emitWithAck('end_trading_early')}
        onLeaveRoom={handleLeaveRoom}
        error={error}
      />
    );
  }

  if (room.phase === 'TACTICS' || room.phase === 'PLAYING_XI') {
    return (
      <PlayingXIScreen
        room={room}
        myTeamId={myTeamId}
        onSubmitXI={(payload) => emitWithAck('submit_playing_xi', payload)}
        onForceStartLeague={() => emitWithAck('force_start_league')}
        onLeaveRoom={handleLeaveRoom}
        error={error}
      />
    );
  }

  return (
    <>
      <LeagueScreen
        room={room}
        myTeamId={myTeamId}
        muted={muted}
        voiceEnabled={voiceEnabled}
        clockOffset={clockOffset}
        onToggleMute={handleToggleMute}
        onToggleVoice={handleToggleVoice}
        liveReveal={liveReveal}
        nailBiterAlert={nailBiterAlert}
        signatureBanner={signatureBanner}
        myQueuedNextBowlerId={myQueuedNextBowlerId}
        myQueuedNextBatterId={myQueuedNextBatterId}
        matchTactics={matchTactics}
        latestDelivery={latestDelivery}
        deliveryBatch={deliveryBatch}
        plannedBowlerNotice={plannedBowlerNotice}
        onSetMatchTactics={(patch) => emitWithAck('match:set_tactics', patch)}
        onWatchNextMatch={() => {
          resetOverPlaybackQueue();
          setLiveReveal(null);
          emitWithAck('host_watch_next_match');
        }}
        onCycleMatchSpeed={() => emitWithAck('host_match_speed')}
        onToggleMatchPause={() =>
          emitWithAck('toggle_match_pause', {
            roomCode: room.code,
            reconnectToken: activeSessionRef.current?.reconnectToken
          })
        }
        onEndMatch={() => {
          resetOverPlaybackQueue();
          deliveryQueueRef.current = [];
          setDeliveryBatch([]);
          setLatestDelivery(null);
          setLiveReveal(null);
          emitWithAck('host_end_match');
        }}
        onCloseLiveMatch={() => {
          resetOverPlaybackQueue();
          deliveryQueueRef.current = [];
          setDeliveryBatch([]);
          setLatestDelivery(null);
          setLiveReveal(null);
          emitWithAck('host_close_live_match');
        }}
        onSimRemainingLeague={() => {
          resetOverPlaybackQueue();
          deliveryQueueRef.current = [];
          setDeliveryBatch([]);
          setLatestDelivery(null);
          setLiveReveal(null);
          emitWithAck('host_sim_remaining_league');
        }}
        onSelectNextBowler={(bowlerId) =>
          emitWithAck('select_next_bowler', {
            roomCode: room.code,
            reconnectToken: activeSessionRef.current?.reconnectToken,
            bowlerId
          })
        }
        onQueueNextBowler={(bowlerId) =>
          emitWithAck('queueNextBowler', {
            roomCode: room.code,
            reconnectToken: activeSessionRef.current?.reconnectToken,
            bowlerId
          })
        }
        onQueueNextBatter={(batterId) =>
          emitWithAck('queueNextBatter', {
            roomCode: room.code,
            reconnectToken: activeSessionRef.current?.reconnectToken,
            batterId
          })
        }
        onTriggerLiveImpactSub={(subInPlayerId, subOutPlayerId) =>
          emitWithAck('triggerLiveImpactSub', {
            roomCode: room.code,
            reconnectToken: activeSessionRef.current?.reconnectToken,
            subInPlayerId,
            subOutPlayerId
          })
        }
        onLockPostTossXI={(payload) =>
          emitWithAck('lock_post_toss_xi', {
            roomCode: room.code,
            reconnectToken: activeSessionRef.current?.reconnectToken,
            ...(payload || {})
          })
        }
        onCallStrategicTimeout={() =>
          emitWithAck('call_strategic_timeout', {
            roomCode: room.code,
            reconnectToken: activeSessionRef.current?.reconnectToken
          })
        }
        onStrategicTimeoutReady={() =>
          emitWithAck('strategic_timeout_ready', {
            roomCode: room.code,
            reconnectToken: activeSessionRef.current?.reconnectToken
          })
        }
        onSubmitDrsDecision={(takeReview) =>
          emitWithAck('submit_drs_decision', {
            roomCode: room.code,
            reconnectToken: activeSessionRef.current?.reconnectToken,
            takeReview
          })
        }
        onRematchWithVenue={(venueId) => {
          resetOverPlaybackQueue();
          setLiveReveal(null);
          emitWithAck('rematch_with_venue', { venueId });
        }}
        onExportSnapshot={handleExportSnapshot}
        onSubmitTossCall={(call) =>
          emitWithAck('submit_toss_call', {
            roomCode: room.code,
            reconnectToken: activeSessionRef.current?.reconnectToken,
            call
          })
        }
        onSubmitTossDecision={(decision) =>
          emitWithAck('submit_toss_decision', {
            roomCode: room.code,
            reconnectToken: activeSessionRef.current?.reconnectToken,
            decision
          })
        }
        onRequestBallChange={() =>
          emitWithAck('request_ball_change', {
            roomCode: room.code,
            reconnectToken: activeSessionRef.current?.reconnectToken
          })
        }
        onSendReaction={(emoji) => {
          const socket = socketRef.current;
          if (socket?.connected) {
            socket.emit('send_reaction', { roomCode: room.code, emoji });
          }
        }}
        championSummary={championSummary || room.tournament?.seasonSummary || null}
        socket={socketRef.current}
        onRematch={() => {
          setChampionSummary(null);
          emitWithAck('rematch_league');
        }}
        onPlayAgain={() => {
          setChampionSummary(null);
          emitWithAck('play_again');
        }}
        onLeaveRoom={handleLeaveRoom}
      />
      <ReactionOverlay reactions={reactions} />
      <BroadcastStinger stinger={stinger} />
      <DrsBroadcastModal
        drsData={drsOverlay}
        clockOffset={clockOffset}
        isMuted={muted}
        onComplete={() => setDrsOverlay(null)}
      />
    </>
  );
}
