import React, { useEffect, useRef, useState, useCallback } from 'react';
import { io } from 'socket.io-client';
import { HomeScreen } from './components/HomeScreen';
import { LobbyScreen } from './components/LobbyScreen';
import { AuctionRoom } from './components/AuctionRoom';
import { PlayingXIScreen } from './components/PlayingXIScreen';
import { LeagueScreen } from './components/LeagueScreen';
import { ReactionOverlay } from './components/ReactionOverlay';
import { soundEngine } from './utils/soundEngine';

const SESSION_KEY = 'ipl_auction_session';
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

function writeSavedSession(session) {
  try {
    if (session) {
      const json = JSON.stringify(session);
      localStorage.setItem(SESSION_KEY, json);
      sessionStorage.setItem(SESSION_KEY, json);
    } else {
      localStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export default function App() {
  const socketRef = useRef(null);
  const lastTickSoundRef = useRef(null);

  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(false);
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
    const socket = io(SERVER_URL, {
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 10,
      reconnectionDelay: 1000
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
      const existing = readTabSession();
      if (existing?.roomCode && existing?.reconnectToken) {
        socket.emit('rejoin_room', existing, (res) => {
          if (res?.ok) {
            setRoom(res.state);
            setMyTeamId(res.teamId);
          } else {
            // Session expired on server; clear stale token if server restarted
            writeSavedSession(null);
            setSavedSession(null);
          }
        });
      }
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
      writeSavedSession(null);
      setSavedSession(null);
      setRoom(null);
      setMyTeamId(null);
      showError(payload?.reason || 'Removed from room.');
    });

    return () => {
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
    socket.emit('join_room', payload, (res) => {
      setLoading(false);
      if (res?.ok) {
        const session = {
          roomCode: res.roomCode,
          teamId: res.teamId,
          reconnectToken: res.reconnectToken
        };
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
    socket.emit('rejoin_room', savedSession, (res) => {
      setLoading(false);
      if (res?.ok) {
        writeSavedSession(savedSession);
        setRoom(res.state);
        setMyTeamId(res.teamId);
      } else {
        writeSavedSession(null);
        setSavedSession(null);
        showError(res?.error || 'Previous room expired.');
      }
    });
  };

  const handleClearSaved = () => {
    writeSavedSession(null);
    setSavedSession(null);
  };

  const handleLeaveRoom = () => {
    emitWithAck('leave_room');
    writeSavedSession(null);
    setSavedSession(null);
    setRoom(null);
    setMyTeamId(null);
  };

  const handleToggleMute = () => {
    const next = soundEngine.toggleMute();
    setMuted(next);
  };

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
        />
        <ReactionOverlay reactions={reactions} />
      </>
    );
  }

  if (room.phase === 'PLAYING_XI') {
    return (
      <PlayingXIScreen
        room={room}
        myTeamId={myTeamId}
        onSubmitXI={(playerIds) => emitWithAck('submit_playing_xi', { playerIds })}
        onForceStartLeague={() => emitWithAck('force_start_league')}
        error={error}
      />
    );
  }

  return (
    <LeagueScreen
      room={room}
      myTeamId={myTeamId}
      onRematch={() => emitWithAck('rematch_league')}
      onPlayAgain={() => emitWithAck('play_again')}
      onLeaveRoom={handleLeaveRoom}
    />
  );
}
