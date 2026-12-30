import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  RotateCcw,
  Undo2,
  Trash2,
  Download,
  Award,
  X,
  ArrowRight,
  Lock,
  Wand2
} from 'lucide-react';
import { createStageWinnerEngine } from '../utils/winnerCanvasEngine';
import { soundEngine } from '../utils/soundEngine';
import { downloadChampionPoster } from '../utils/generateChampionPoster';

const REACTION_EMOJIS = ['🏆', '🔥', '👑', '🎆'];

function drawStrokesSmooth(ctx, strokes, w, h) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    const pts = s?.points;
    if (!Array.isArray(pts) || pts.length === 0) continue;
    ctx.strokeStyle = s.color || '#F5C542';
    ctx.lineWidth = s.width || Math.max(3.5, Math.min(w, h) * 0.008);
    ctx.beginPath();
    const p0x = pts[0].x * w;
    const p0y = pts[0].y * h;
    if (pts.length === 1) {
      ctx.arc(p0x, p0y, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fillStyle = s.color || '#F5C542';
      ctx.fill();
      continue;
    }
    ctx.moveTo(p0x, p0y);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = ((pts[i].x + pts[i + 1].x) / 2) * w;
      const my = ((pts[i].y + pts[i + 1].y) / 2) * h;
      ctx.quadraticCurveTo(pts[i].x * w, pts[i].y * h, mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x * w, last.y * h);
    ctx.stroke();
  }
}

async function exportBroadcastSnapshot({ bgCanvas, strokes, summary, signerName }) {
  const W = 1280;
  const H = 720;
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const ctx = out.getContext('2d');

  const champ = summary?.champion || {};
  const primary = champ.primaryColor || '#F59E0B';
  const seasonNum = summary?.seasonNumber || 1;

  ctx.fillStyle = '#020617';
  ctx.fillRect(0, 0, W, H);

  if (bgCanvas && bgCanvas.width > 0 && bgCanvas.height > 0) {
    try {
      ctx.drawImage(bgCanvas, 0, 0, W, H);
    } catch {
      // safe fallback
    }
  }

  // Broadcast viewfinder corner brackets
  ctx.strokeStyle = 'rgba(255,255,255,0.72)';
  ctx.lineWidth = 4;
  const pad = 28;
  const arm = 40;
  for (const [cx, cy, dx, dy] of [
    [pad, pad, 1, 1],
    [W - pad, pad, -1, 1],
    [pad, H - pad, 1, -1],
    [W - pad, H - pad, -1, -1]
  ]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * arm, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + dy * arm);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(2,6,23,0.78)';
  ctx.beginPath();
  ctx.roundRect(48, 42, 246, 36, 10);
  ctx.fill();
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.arc(68, 60, 6.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 15px ui-monospace, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('REC  LIVE FEED  CAM 01', 84, 61);

  drawStrokesSmooth(ctx, strokes, W, H);

  const barY = H - 108;
  ctx.fillStyle = 'rgba(2,6,23,0.88)';
  ctx.beginPath();
  ctx.roundRect(48, barY, W - 96, 68, 14);
  ctx.fill();
  ctx.strokeStyle = primary;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#fde047';
  ctx.font = '800 14px system-ui, sans-serif';
  ctx.fillText(`★ SEASON ${seasonNum} CHAMPIONS`, 74, barY + 23);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 26px system-ui, sans-serif';
  ctx.fillText(String(champ.name || 'CHAMPIONS').toUpperCase(), 74, barY + 48);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`Signed by ${signerName || champ.captainName || 'Captain'}`, W - 74, barY + 36);

  const blob = await new Promise((resolve) => out.toBlob((b) => resolve(b), 'image/png', 0.96));
  if (!blob) return false;
  const fileName = `season-${seasonNum}-${String(champ.shortCode || 'champ').toLowerCase()}-camera-sign.png`;

  if (typeof navigator !== 'undefined' && navigator.canShare) {
    try {
      const file = new File([blob], fileName, { type: 'image/png' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `Season ${seasonNum} Champions Autograph!`,
          text: `${champ.name} lifted the trophy!`,
          files: [file]
        });
        return true;
      }
    } catch (err) {
      if (err?.name === 'AbortError') return false;
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

export function SeasonWinnerAnimation({
  isOpen,
  summary,
  roomCode = null,
  socket = null,
  canSign = false,
  isDevPreview = false,
  onClose,
  onOpenAwards,
  onContinueOffSeason,
  onSendReaction,
  onDevTeamSwitch
}) {
  const stageCanvasRef = useRef(null);
  const engineRef = useRef(null);
  const sigCanvasRef = useRef(null);
  const drawingRef = useRef(false);
  const currentStrokeRef = useRef(null);

  const [act, setAct] = useState(1); // 1: Stage Cup Lift, 2: Sign on Camera
  const [penColor, setPenColor] = useState('#F5C542');
  const [strokes, setStrokes] = useState([]);
  const [isLocked, setIsLocked] = useState(false);
  const [signerName, setSignerName] = useState('');
  const [snapping, setSnapping] = useState(false);

  const champ = summary?.champion || {};
  const primary = champ.primaryColor || '#F59E0B';
  const allowDraw = (isDevPreview || canSign) && !isLocked;

  const penOptions = useMemo(
    () => [
      { label: 'Gold', color: '#F5C542' },
      { label: 'White', color: '#FFFFFF' },
      { label: 'Team', color: primary }
    ],
    [primary]
  );

  // Mount ONE single unified 1280x720 HTML5 stage canvas!
  useEffect(() => {
    if (!isOpen || !stageCanvasRef.current) return undefined;
    const engine = createStageWinnerEngine(stageCanvasRef.current, summary);
    engine?.setOnPeak(() => {
      soundEngine.playChampionshipFanfare?.();
    });
    engineRef.current = engine;
    return () => {
      engine?.destroy();
      engineRef.current = null;
    };
  }, [isOpen]);

  useEffect(() => {
    if (engineRef.current && summary) {
      engineRef.current.updateSummary(summary);
    }
  }, [summary]);

  useEffect(() => {
    if (isOpen) {
      setAct(1);
      setStrokes([]);
      setIsLocked(false);
      setSignerName(champ.captainName || 'Captain');
    }
  }, [isOpen, summary?.completedAt, champ.captainName]);

  // Live multiplayer signature sync
  useEffect(() => {
    if (!isOpen || !socket) return undefined;
    const onStroke = (payload) => {
      if (roomCode && payload?.roomCode && payload.roomCode !== roomCode) return;
      if (payload?.stroke) setStrokes((prev) => [...prev, payload.stroke]);
    };
    const onLock = (payload) => {
      if (roomCode && payload?.roomCode && payload.roomCode !== roomCode) return;
      if (Array.isArray(payload?.strokes)) setStrokes(payload.strokes);
      if (payload?.signerName) setSignerName(payload.signerName);
      setIsLocked(true);
      engineRef.current?.triggerSkyBurst();
    };
    socket.on('match:winner_signature_stroke', onStroke);
    socket.on('match:winner_signature_lock', onLock);
    return () => {
      socket.off('match:winner_signature_stroke', onStroke);
      socket.off('match:winner_signature_lock', onLock);
    };
  }, [isOpen, socket, roomCode]);

  // Paint Act 2 signature canvas cleanly
  useEffect(() => {
    if (act !== 2) return undefined;
    const canvas = sigCanvasRef.current;
    if (!canvas) return undefined;

    const paint = () => {
      const rect = canvas.parentElement?.getBoundingClientRect();
      const w = Math.round(rect?.width || window.innerWidth);
      const h = Math.round(rect?.height || window.innerHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      drawStrokesSmooth(ctx, strokes, w, h);
      if (currentStrokeRef.current) {
        drawStrokesSmooth(ctx, [currentStrokeRef.current], w, h);
      }
    };
    paint();
    window.addEventListener('resize', paint);
    return () => window.removeEventListener('resize', paint);
  }, [act, strokes]);

  const handleReplay = () => {
    setAct(1);
    engineRef.current?.replay();
  };

  const handleReaction = (emoji) => {
    engineRef.current?.triggerReaction(emoji);
    onSendReaction?.(emoji);
  };

  const getNormPoint = (e) => {
    const rect = sigCanvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)))
    };
  };

  const handlePointerDown = (e) => {
    if (!allowDraw || act !== 2) return;
    e.preventDefault();
    const pt = getNormPoint(e);
    if (!pt) return;
    drawingRef.current = true;
    currentStrokeRef.current = { color: penColor, width: 5, points: [pt] };
    sigCanvasRef.current?.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e) => {
    if (!drawingRef.current || !currentStrokeRef.current) return;
    const pt = getNormPoint(e);
    if (!pt) return;
    currentStrokeRef.current.points.push(pt);
    const canvas = sigCanvasRef.current;
    const rect = canvas?.getBoundingClientRect();
    const ctx = canvas?.getContext('2d');
    if (ctx && rect) {
      ctx.clearRect(0, 0, rect.width, rect.height);
      drawStrokesSmooth(ctx, strokes, rect.width, rect.height);
      drawStrokesSmooth(ctx, [currentStrokeRef.current], rect.width, rect.height);
    }
  };

  const handlePointerUp = () => {
    if (!drawingRef.current || !currentStrokeRef.current) return;
    drawingRef.current = false;
    const finished = currentStrokeRef.current;
    currentStrokeRef.current = null;
    setStrokes((prev) => [...prev, finished]);
    if (socket?.connected && roomCode) {
      socket.emit('match:winner_signature_stroke', { roomCode, stroke: finished });
    }
  };

  const handleAutoSign = () => {
    if (!allowDraw) return;
    const pts = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      pts.push({
        x: 0.30 + t * 0.40,
        y: 0.46 + Math.sin(t * Math.PI * 3) * 0.055 - t * 0.035
      });
    }
    const underline = {
      color: '#F5C542',
      width: 5,
      points: [
        { x: 0.28, y: 0.54 },
        { x: 0.50, y: 0.51 },
        { x: 0.72, y: 0.52 }
      ]
    };
    const main = { color: penColor, width: 6, points: pts };
    setStrokes((prev) => [...prev, main, underline]);
    if (socket?.connected && roomCode) {
      socket.emit('match:winner_signature_stroke', { roomCode, stroke: main });
      socket.emit('match:winner_signature_stroke', { roomCode, stroke: underline });
    }
  };

  const handleLockAndSnap = async () => {
    setSnapping(true);
    try {
      setIsLocked(true);
      if (socket?.connected && roomCode) {
        socket.emit('match:winner_signature_lock', {
          roomCode,
          strokes,
          signerName: champ.captainName || 'Captain'
        });
      }
      engineRef.current?.triggerSkyBurst();
      await exportBroadcastSnapshot({
        bgCanvas: stageCanvasRef.current,
        strokes,
        summary,
        signerName: champ.captainName || 'Captain'
      });
    } finally {
      setSnapping(false);
    }
  };

  if (!isOpen || !summary?.champion) return null;

  return (
    <div className="fixed inset-0 z-50 bg-[#020617] flex flex-col select-none overflow-hidden">
      {/* Top Floating Dev / Close Controls */}
      <div className="absolute top-3 right-3 z-40 flex items-center gap-2">
        {isDevPreview && (
          <div className="flex items-center gap-1 bg-slate-950/85 border border-slate-700 rounded-xl p-1 text-[10px] font-bold">
            <button
              type="button"
              onClick={() => onDevTeamSwitch?.('#F59E0B', '#1E3A8A', 'CSK')}
              className="px-2 py-1 rounded-lg bg-amber-500/20 text-amber-300"
            >
              Gold
            </button>
            <button
              type="button"
              onClick={() => onDevTeamSwitch?.('#EF4444', '#111827', 'RCB')}
              className="px-2 py-1 rounded-lg bg-rose-500/20 text-rose-300"
            >
              Red
            </button>
            <button
              type="button"
              onClick={() => onDevTeamSwitch?.('#3B82F6', '#0F172A', 'MI')}
              className="px-2 py-1 rounded-lg bg-sky-500/20 text-sky-300"
            >
              Blue
            </button>
          </div>
        )}
        <button
          type="button"
          onClick={onClose}
          className="p-2 rounded-xl bg-slate-950/85 hover:bg-slate-800 border border-slate-700 text-slate-200"
          aria-label="Close celebration"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Main Single-Canvas Stage Area (fills all height above compact bottom bar!) */}
      <div className="relative flex-1 min-h-0 w-full overflow-hidden">
        <canvas
          ref={stageCanvasRef}
          className={`block w-full h-full transition-all duration-300 ${
            act === 2 ? 'brightness-[0.72]' : ''
          }`}
        />

        {/* Act 2 Camera Viewfinder + Interactive Drawing Overlay */}
        {act === 2 && (
          <>
            <div className="absolute top-3 left-3 z-30 inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-950/85 border border-white/25 text-xs font-mono font-bold text-white pointer-events-none">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
              REC • LIVE FEED • CAM 01
            </div>
            <div className="pointer-events-none absolute inset-4 sm:inset-6 z-20">
              <div className="absolute top-0 left-0 w-8 h-8 border-t-4 border-l-4 border-white/65 rounded-tl-lg" />
              <div className="absolute top-0 right-0 w-8 h-8 border-t-4 border-r-4 border-white/65 rounded-tr-lg" />
              <div className="absolute bottom-0 left-0 w-8 h-8 border-b-4 border-l-4 border-white/65 rounded-bl-lg" />
              <div className="absolute bottom-0 right-0 w-8 h-8 border-b-4 border-r-4 border-white/65 rounded-br-lg" />
            </div>
            <canvas
              ref={sigCanvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className={`absolute inset-0 z-[25] touch-none ${
                allowDraw ? 'cursor-crosshair' : 'pointer-events-none'
              }`}
            />
          </>
        )}
      </div>

      {/* Compact Bottom Controls Bar (BELOW the stage — NEVER covers players!) */}
      <div className="shrink-0 bg-slate-950 border-t border-slate-800 px-3 sm:px-5 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        {act === 1 ? (
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-2xl p-1">
              {REACTION_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => handleReaction(em)}
                  className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl hover:bg-slate-800 text-lg active:scale-90 transition"
                >
                  {em}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleReplay}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-200 active:scale-95 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Replay
              </button>

              <button
                type="button"
                onClick={() => setAct(2)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 font-extrabold text-xs uppercase tracking-wider active:scale-95 transition"
              >
                <Camera className="w-4 h-4" /> Sign on Camera 🎥
              </button>

              {onOpenAwards && (
                <button
                  type="button"
                  onClick={onOpenAwards}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-amber-400/40 text-xs font-bold text-amber-200 active:scale-95 transition"
                >
                  <Award className="w-3.5 h-3.5" /> Awards
                </button>
              )}

              <button
                type="button"
                onClick={() => downloadChampionPoster(summary)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-white active:scale-95 transition"
              >
                <Download className="w-3.5 h-3.5" /> Poster
              </button>

              <button
                type="button"
                onClick={onContinueOffSeason || onClose}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs uppercase active:scale-95 transition"
              >
                Continue <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
                {isLocked
                  ? `Signed by ${signerName}`
                  : allowDraw
                  ? 'Sign the Lens'
                  : `Watching ${champ.captainName || 'Captain'}…`}
              </span>
              <div className="flex items-center gap-1">
                {penOptions.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    disabled={!allowDraw}
                    onClick={() => setPenColor(p.color)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold border flex items-center gap-1 disabled:opacity-40 ${
                      penColor === p.color
                        ? 'bg-slate-800 border-amber-400 text-white'
                        : 'bg-slate-900 border-slate-700 text-slate-400'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-white/40"
                      style={{ backgroundColor: p.color }}
                    />
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAct(1)}
                className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-bold text-slate-200"
              >
                Back to Stage
              </button>
              <button
                type="button"
                disabled={!allowDraw || strokes.length === 0}
                onClick={() => setStrokes((prev) => prev.slice(0, -1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-[11px] font-bold text-slate-200"
              >
                <Undo2 className="w-3.5 h-3.5" /> Undo
              </button>
              <button
                type="button"
                disabled={!allowDraw || strokes.length === 0}
                onClick={() => setStrokes([])}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-[11px] font-bold text-slate-200"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear
              </button>
              <button
                type="button"
                disabled={!allowDraw}
                onClick={handleAutoSign}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-500/25 hover:bg-indigo-500/40 border border-indigo-400/50 disabled:opacity-35 text-[11px] font-bold text-indigo-200"
              >
                <Wand2 className="w-3.5 h-3.5" /> Auto-Sign
              </button>
              <button
                type="button"
                disabled={snapping}
                onClick={handleLockAndSnap}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 font-extrabold text-[11px] uppercase tracking-wider active:scale-95 transition disabled:opacity-50"
              >
                <Lock className="w-3.5 h-3.5" />
                {snapping ? 'Saving…' : 'Lock & Snap 📸'}
              </button>
              <button
                type="button"
                onClick={onContinueOffSeason || onClose}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-[11px] uppercase"
              >
                Continue <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
