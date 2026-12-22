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
import { DrsOverlay } from './components/DrsOverlay';
import { soundEngine } from './utils/soundEngine';

const SESSION_KEY = 'ipl_auction_session';
const ROOM_TOKENS_KEY = 'ipl_auction_room_tokens';
const SERVER_URL = import.meta.env.VITE_SERVER_URL?.trim() || undefined;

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
  const lastMatchOverKeyRef = useRef('');
  const lastFixtureIdRef = useRef('');
  const baseCommentaryRef = useRef([]);

  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [isBidding, setIsBidding] = useState(false);
  const [clockOffset, setClockOffset] = useState(0);
  const [stinger, setStinger] = useState(null);
  const [drsOverlay, setDrsOverlay] = useState(null);
  const [nailBiterAlert, setNailBiterAlert] = useState('');
  const [liveReveal, setLiveReveal] = useState(null);
  const [error, setError] = useState('');
  const [room, setRoom] = useState(null);
  const [myTeamId, setMyTeamId] = useState(null);
  const [savedSession, setSavedSession] = useState(() => readSavedSession());
  const [muted, setMuted] = useState(() => soundEngine.isMuted());
  const [phaseBanner, setPhaseBanner] = useState(null);
  const [toast, setToast] = useState('');
  const [reactions, setReactions] = useState([]);

  const syncClock = useCallback((serverTime) => {
    if (typeof serverTime !== 'number' || !Number.isFinite(serverTime)) return;
    const nextOffset = serverTime - Date.now();
    clockOffsetRef.current = nextOffset;
    setClockOffset(nextOffset);
  }, []);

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
  }, []);

  const showError = useCallback((msg) => {
    setError(msg || 'Something went wrong.');
    setTimeout(() => {
      setError((cur) => (cur === msg ? '' : cur));
    }, 4500);
  }, []);

  useEffect(() => {
    const socket = io(SERVER_URL, {
      transports: ['websocket'],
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

    const runSequentialOverReveal = (match, balls, overSummary, pacing) => {
      if (!match?.lastOver) return;
      if (match.fixtureId !== lastFixtureIdRef.current) {
        lastFixtureIdRef.current = match.fixtureId;
        baseCommentaryRef.current = [];
      }

      const overKey = `${match.fixtureId}-${match.lastOver.inningsNo}-${match.lastOver.overNo}`;
      if (lastMatchOverKeyRef.current === overKey) return;
      lastMatchOverKeyRef.current = overKey;
      clearRevealTimers();

      const speed = Number(pacing?.speed ?? match.speed ?? 1) || 1;
      const ballDelayMs = speed >= 4 ? 0 : speed === 2 ? 400 : 800;
      const fullFeed = match.commentaryFeed || [];
      const currentOverLineIds = new Set(
        (match.lastOver.commentaryLines || []).map((c) => c?.id).filter(Boolean)
      );
      const priorFeed = fullFeed.filter((c) => c && !currentOverLineIds.has(c.id));
      baseCommentaryRef.current = priorFeed.slice(0, 34);

      const safeBalls = Array.isArray(balls) && balls.length > 0 ? balls : match.lastOver.ballSnapshots || [];

      const triggerBallAudioAndStinger = (ball) => {
        const bev = ball.events || [];
        // SFX per exact delivery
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

        // Broadcast Stinger per exact delivery
        if (bev.includes('HAT_TRICK')) {
          flashStinger('HAT_TRICK', match.lastOver.bowlerName);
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
        } else if (bev.includes('SIX')) {
          flashStinger('SIX', `Over ${match.lastOver.overNo}`);
        }
      };

      // 4x Turbo Sim: batch-reveal all 6 balls immediately + show summary card right away
      if (speed >= 4 || safeBalls.length === 0) {
        const lastBall = safeBalls[safeBalls.length - 1] || null;
        const drsBall = safeBalls.find((b) => b.drs);
        setLiveReveal({
          fixtureId: match.fixtureId,
          overKey,
          revealedBalls: safeBalls,
          latestSnap: lastBall,
          commentaryFeed: fullFeed.slice(0, 40),
          newestCommentaryId: fullFeed[0]?.id || '',
          showOverSummary: true,
          overSummary: overSummary || match.lastOver.overSummary || null
        });
        if (drsBall?.drs) {
          if (drsTimerRef.current) clearTimeout(drsTimerRef.current);
          soundEngine.playDrsTension();
          setDrsOverlay({ drs: drsBall.drs, durationMs: 1200, speed: 4 });
          drsTimerRef.current = setTimeout(() => setDrsOverlay(null), 1250);
        } else if (lastBall) {
          // Pick most dramatic ball SFX/stinger for the 4x batch
          const wBall = safeBalls.find((b) => b.events?.includes('WICKET') || b.events?.includes('HAT_TRICK'));
          const sixBall = safeBalls.find((b) => b.events?.includes('SIX'));
          triggerBallAudioAndStinger(wBall || sixBall || lastBall);
        }
        return;
      }

      // 1x / 2x Sequential Ball-by-Ball Reveal Loop
      let revealedBallsAcc = [];
      let commentaryAcc = [...baseCommentaryRef.current];

      // Reset strip cleanly for the new over before .1 appears
      setLiveReveal({
        fixtureId: match.fixtureId,
        overKey,
        revealedBalls: [],
        latestSnap: null,
        commentaryFeed: commentaryAcc.slice(0, 40),
        newestCommentaryId: '',
        showOverSummary: false,
        overSummary: overSummary || match.lastOver.overSummary || null
      });

      const revealBallAt = (idx) => {
        if (idx >= safeBalls.length) {
          // End of over: reveal summary card cleanly for the breather window
          setLiveReveal((prev) =>
            prev && prev.overKey === overKey
              ? {
                  ...prev,
                  showOverSummary: true,
                  commentaryFeed: fullFeed.slice(0, 40)
                }
              : prev
          );
          return;
        }

        const ball = safeBalls[idx];

        const commitBall = () => {
          revealedBallsAcc = [...revealedBallsAcc, ball];
          if (ball.commentaryItem) {
            commentaryAcc = [
              ball.commentaryItem,
              ...commentaryAcc.filter((c) => c.id !== ball.commentaryItem.id)
            ].slice(0, 40);
          }
          setLiveReveal({
            fixtureId: match.fixtureId,
            overKey,
            revealedBalls: revealedBallsAcc,
            latestSnap: ball,
            commentaryFeed: commentaryAcc,
            newestCommentaryId: ball.commentaryItem?.id || '',
            showOverSummary: false,
            overSummary: overSummary || match.lastOver.overSummary || null
          });
        };

        if (ball.drs) {
          // DRS Spoiler Protection: hold scorebug/wicket count until verdict flashes!
          const drsDuration = speed === 2 ? 2000 : 3000;
          const verdictDelay = Math.round(drsDuration * 0.55);
          if (drsTimerRef.current) clearTimeout(drsTimerRef.current);
          if (drsVerdictTimerRef.current) clearTimeout(drsVerdictTimerRef.current);
          soundEngine.playDrsTension();
          setDrsOverlay({ drs: ball.drs, durationMs: drsDuration, speed });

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
        // Stance / wet-ball metadata change — never interrupt current ball reveal
        return;
      }

      if (payload.snapFinal) {
        clearRevealTimers();
        setLiveReveal(null);
        return;
      }

      const freshBalls = payload.balls || payload.match.lastOver?.ballSnapshots || [];
      if (freshBalls.length > 0) {
        runSequentialOverReveal(payload.match, freshBalls, payload.overSummary, payload.pacing);
      } else {
        // Toss banner or fallback with no balls
        if (payload.match.status === 'TOSS') {
          clearRevealTimers();
          setLiveReveal(null);
          lastMatchOverKeyRef.current = '';
        }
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
    });

    socket.on('player_resolved', (payload) => {
      if (payload?.status === 'SOLD') {
        soundEngine.playGavelSlam();
      } else if (payload?.status === 'UNSOLD') {
        soundEngine.playUnsoldBuzzer();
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

  if (!room) {
    return (
      <HomeScreen
        initialRoomCode={initialRoomCode}
        savedSession={savedSession}
        onCreateRoom={handleCreateRoom}
        onJoinRoom={handleJoinRoom}
        onRejoinSaved={handleRejoinSaved}
        onClearSaved={handleClearSaved}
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
          muted={muted}
          isBidding={isBidding}
          clockOffset={clockOffset}
          onToggleMute={handleToggleMute}
          onPlaceBid={handlePlaceBid}
          onPassPlayer={() => emitWithAck('player_pass')}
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
        onToggleMute={handleToggleMute}
        liveReveal={liveReveal}
        nailBiterAlert={nailBiterAlert}
        onWatchNextMatch={() => {
          clearRevealTimers();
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
          clearRevealTimers();
          setLiveReveal(null);
          emitWithAck('host_end_match');
        }}
        onCloseLiveMatch={() => {
          clearRevealTimers();
          setLiveReveal(null);
          emitWithAck('host_close_live_match');
        }}
        onSimRemainingLeague={() => {
          clearRevealTimers();
          setLiveReveal(null);
          emitWithAck('host_sim_remaining_league');
        }}
        onSetBattingAggression={(stance) =>
          emitWithAck('set_batting_aggression', {
            roomCode: room.code,
            reconnectToken: activeSessionRef.current?.reconnectToken,
            stance
          })
        }
        onRequestBallChange={() =>
          emitWithAck('request_ball_change', {
            roomCode: room.code,
            reconnectToken: activeSessionRef.current?.reconnectToken
          })
        }
        onRematch={() => emitWithAck('rematch_league')}
        onPlayAgain={() => emitWithAck('play_again')}
        onLeaveRoom={handleLeaveRoom}
      />
      <BroadcastStinger stinger={stinger} />
      <DrsOverlay drsState={drsOverlay} />
    </>
  );
}
