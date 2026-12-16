import React, { useEffect, useRef, useState, useCallback } from 'react';
import { io } from 'socket.io-client';
import { HomeScreen } from './components/HomeScreen';
import { LobbyScreen } from './components/LobbyScreen';
import { AuctionRoom } from './components/AuctionRoom';
import { TradeWindowScreen } from './components/TradeWindowScreen';
import { PlayingXIScreen } from './components/PlayingXIScreen';
import { LeagueScreen } from './components/LeagueScreen';
import { ReactionOverlay } from './components/ReactionOverlay';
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

function readTabSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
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
      const json = JSON.stringify(session);
      localStorage.setItem(SESSION_KEY, json);
      sessionStorage.setItem(SESSION_KEY, json);
      const rawMap = localStorage.getItem(ROOM_TOKENS_KEY);
      const map = rawMap ? JSON.parse(rawMap) : {};
      map[session.roomCode] = session;
      localStorage.setItem(ROOM_TOKENS_KEY, JSON.stringify(map));
    } else {
      localStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem(SESSION_KEY);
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

function isSessionActiveInAnotherTab(reconnectToken) {
  if (typeof BroadcastChannel === 'undefined' || !reconnectToken) {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    const bc = new BroadcastChannel('ipl_auction_tabs');
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      bc.close();
      resolve(val);
    };
    bc.onmessage = (ev) => {
      if (ev.data?.type === 'ACTIVE_ACK' && ev.data.reconnectToken === reconnectToken) {
        done(true);
      }
    };
    bc.postMessage({ type: 'PING_SESSION', reconnectToken });
    setTimeout(() => done(false), 60);
  });
}

export default function App() {
  const socketRef = useRef(null);
  const lastTickSoundRef = useRef(null);
  const activeTokenRef = useRef(null);

  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [error, setError] = useState('');
  const [room, setRoom] = useState(null);
  const [myTeamId, setMyTeamId] = useState(null);
  const [savedSession, setSavedSession] = useState(() => readSavedSession());
  const [muted, setMuted] = useState(() => soundEngine.isMuted());
  const [phaseBanner, setPhaseBanner] = useState(null);
  const [toast, setToast] = useState('');
  const [reactions, setReactions] = useState([]);

  const initialRoomCode = (() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return (params.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    } catch {
      return '';
    }
  })();

  const showError = useCallback((msg) => {
    setError(msg || 'Something went wrong.');
    setTimeout(() => {
      setError((cur) => (cur === msg ? '' : cur));
    }, 4500);
  }, []);

  useEffect(() => {
    let bc = null;
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel('ipl_auction_tabs');
      bc.onmessage = (ev) => {
        if (
          ev.data?.type === 'PING_SESSION' &&
          activeTokenRef.current &&
          ev.data.reconnectToken === activeTokenRef.current
        ) {
          bc.postMessage({ type: 'ACTIVE_ACK', reconnectToken: activeTokenRef.current });
        }
      };
    }

    const socket = io(SERVER_URL, {
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 10,
      reconnectionDelay: 1000
    });
    socketRef.current = socket;

    const attemptRejoin = (session) => {
      setReconnecting(true);
      socket.emit('rejoin_room', session, (res) => {
        setReconnecting(false);
        if (res?.ok) {
          activeTokenRef.current = res.reconnectToken || session.reconnectToken;
          writeSavedSession({
            roomCode: res.roomCode,
            teamId: res.teamId,
            reconnectToken: res.reconnectToken || session.reconnectToken
          });
          setRoom(res.state);
          setMyTeamId(res.teamId);
        } else {
          activeTokenRef.current = null;
          clearTokenForRoom(session.roomCode);
          writeSavedSession(null);
          setSavedSession(null);
        }
      });
    };

    socket.on('connect', async () => {
      setConnected(true);
      const tabSession = readTabSession();
      if (tabSession?.roomCode && tabSession?.reconnectToken) {
        attemptRejoin(tabSession);
        return;
      }

      const localSession = readSavedSession();
      if (localSession?.roomCode && localSession?.reconnectToken) {
        const usedElsewhere = await isSessionActiveInAnotherTab(localSession.reconnectToken);
        if (!usedElsewhere) {
          attemptRejoin(localSession);
        }
      }
    });

    socket.on('rejoin_failed', (payload) => {
      setReconnecting(false);
      activeTokenRef.current = null;
      if (payload?.roomCode) clearTokenForRoom(payload.roomCode);
      writeSavedSession(null);
      setSavedSession(null);
    });

    socket.on('disconnect', () => {
      setConnected(false);
    });

    socket.on('timer_tick', (tick) => {
      if (!tick) return;
      setRoom((prev) => {
        if (!prev?.auction) return prev;
        if (tick.currentPlayerId && prev.auction.currentPlayer?.id !== tick.currentPlayerId) {
          return prev;
        }
        return {
          ...prev,
          auction: {
            ...prev.auction,
            timer: tick.timer,
            maxTimer: tick.maxTimer,
            timerSpeed: tick.timerSpeed ?? prev.auction.timerSpeed ?? 1,
            statusCue: tick.statusCue,
            paused: tick.paused
          }
        };
      });

      if (!tick.paused && tick.timer >= 1) {
        const tickKey = `${tick.currentPlayerId}-${tick.timer}-${tick.statusCue}`;
        if (lastTickSoundRef.current !== tickKey) {
          lastTickSoundRef.current = tickKey;
          soundEngine.playTick(tick.timer <= 3, tick.timerSpeed || 1);
        }
      }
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
    });

    socket.on('room_state', (nextState) => {
      setRoom(nextState);
    });

    socket.on('bid_placed', () => {
      soundEngine.playBidChime();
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
      activeTokenRef.current = null;
      writeSavedSession(null);
      setSavedSession(null);
      setRoom(null);
      setMyTeamId(null);
      showError(payload?.reason || 'Removed from room.');
    });

    return () => {
      if (bc) bc.close();
      socket.disconnect();
    };
  }, [showError]);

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
        writeSavedSession(session);
        setSavedSession(session);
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
            activeTokenRef.current = res.reconnectToken;
            writeSavedSession({
              roomCode: res.roomCode,
              teamId: res.teamId,
              reconnectToken: res.reconnectToken
            });
            setSavedSession({
              roomCode: res.roomCode,
              teamId: res.teamId,
              reconnectToken: res.reconnectToken
            });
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
                writeSavedSession(session);
                setSavedSession(session);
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
        writeSavedSession(session);
        setSavedSession(session);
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
        activeTokenRef.current = res.reconnectToken || savedSession.reconnectToken;
        writeSavedSession(savedSession);
        setRoom(res.state);
        setMyTeamId(res.teamId);
      } else {
        activeTokenRef.current = null;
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
    const currentCode = room?.code;
    emitWithAck('leave_room');
    activeTokenRef.current = null;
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
          onToggleMute={handleToggleMute}
          onPlaceBid={() => emitWithAck('place_bid')}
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
    <LeagueScreen
      room={room}
      myTeamId={myTeamId}
      onWatchNextMatch={() => emitWithAck('host_watch_next_match')}
      onCycleMatchSpeed={() => emitWithAck('host_match_speed')}
      onEndMatch={() => emitWithAck('host_end_match')}
      onCloseLiveMatch={() => emitWithAck('host_close_live_match')}
      onSimRemainingLeague={() => emitWithAck('host_sim_remaining_league')}
      onRematch={() => emitWithAck('rematch_league')}
      onPlayAgain={() => emitWithAck('play_again')}
      onLeaveRoom={handleLeaveRoom}
    />
  );
}
