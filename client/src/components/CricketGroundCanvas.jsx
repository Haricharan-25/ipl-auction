import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  createGroundState,
  enqueueNormalizedDelivery,
  flushGroundQueue,
  setFieldPresetTargets,
  stepGroundState,
  renderStaticStadiumLayer,
  drawGroundFrame,
  isGroundAnimating
} from '../utils/groundAnimationEngine';
import { playBatCrack } from '../utils/matchAudio';
import { BATTING_STYLE_BADGE } from './TacticalControlsBar';

/**
 * Optimized Phase 5 + Sync-Locked Cricket Ground Canvas:
 * - Offscreen static stadium layer drawn ONCE per resize/pitch/color change
 * - Demand-driven rAF loop (sleeps at 0% CPU when idle, pauses on `document.hidden`)
 * - Exposes imperative `enqueue(ev)` / `flush()` / `wake()` ref API so Socket.IO
 *   pushes directly into the FIFO ref queue with ZERO React batching drops!
 * - Fires `onBallReveal(delivery)` at the EXACT resolution frame (bat contact / boundary / stumps).
 */
const CricketGroundCanvasInner = React.forwardRef(function CricketGroundCanvasInner(
  {
    delivery = null,
    deliveryBatch = null,
    fieldPreset = 'BALANCED_RING',
    venueName = 'IPL Stadium',
    pitchType = 'BALANCED',
    accentColor = '#F59E0B',
    speedMultiplier = 1,
    onBallReveal,
    onDeliveryImpact
  },
  ref
) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const staticLayerRef = useRef(null);
  const stateRef = useRef(null);
  const sizeRef = useRef({ width: 0, height: 0, dpr: 1 });
  const propsRef = useRef({
    fieldPreset,
    pitchType,
    accentColor,
    speedMultiplier,
    onBallReveal,
    onDeliveryImpact
  });
  const wakeRef = useRef(() => {});
  const drawOnceRef = useRef(() => {});
  const impactHandlerRef = useRef(() => {});

  const [tickerText, setTickerText] = useState(
    'Bowler running in — awaiting next delivery…'
  );
  const [tickerMeta, setTickerMeta] = useState(null);

  useImperativeHandle(
    ref,
    () => ({
      enqueue(ev) {
        if (!stateRef.current) stateRef.current = createGroundState();
        if (enqueueNormalizedDelivery(stateRef.current, ev)) {
          wakeRef.current();
          return true;
        }
        return false;
      },
      enqueueMany(list) {
        if (!Array.isArray(list) || list.length === 0) return 0;
        if (!stateRef.current) stateRef.current = createGroundState();
        let added = 0;
        for (const ev of list) {
          if (enqueueNormalizedDelivery(stateRef.current, ev)) added += 1;
        }
        if (added > 0) wakeRef.current();
        return added;
      },
      flush(options = {}) {
        if (!stateRef.current) return null;
        const cb = options.silent ? null : impactHandlerRef.current;
        const latest = flushGroundQueue(stateRef.current, cb);
        drawOnceRef.current?.();
        return latest;
      },
      wake() {
        wakeRef.current();
      }
    }),
    []
  );

  const rebuildStaticLayer = () => {
    const { width, height, dpr } = sizeRef.current;
    if (width <= 0 || height <= 0) return;
    if (!staticLayerRef.current) {
      staticLayerRef.current = document.createElement('canvas');
    }
    const off = staticLayerRef.current;
    off.width = Math.round(width * dpr);
    off.height = Math.round(height * dpr);
    const offCtx = off.getContext('2d');
    if (offCtx) {
      renderStaticStadiumLayer(offCtx, width, height, dpr, {
        pitchType: propsRef.current.pitchType,
        accentColor: propsRef.current.accentColor
      });
    }
  };

  useEffect(() => {
    const prev = propsRef.current;
    propsRef.current = {
      fieldPreset,
      pitchType,
      accentColor,
      speedMultiplier,
      onBallReveal,
      onDeliveryImpact
    };
    if (prev.pitchType !== pitchType || prev.accentColor !== accentColor) {
      rebuildStaticLayer();
      wakeRef.current();
    }
    if (stateRef.current && fieldPreset && fieldPreset !== stateRef.current.activePreset) {
      setFieldPresetTargets(stateRef.current, fieldPreset);
      wakeRef.current();
    }
  }, [fieldPreset, pitchType, accentColor, speedMultiplier, onBallReveal, onDeliveryImpact]);

  // Fallback prop-driven enqueue (deduplicated strictly by deliverySeq inside engine)
  useEffect(() => {
    if (!stateRef.current || !Array.isArray(deliveryBatch) || deliveryBatch.length === 0) return;
    let added = false;
    for (const d of deliveryBatch) {
      if (enqueueNormalizedDelivery(stateRef.current, d)) added = true;
    }
    if (added) wakeRef.current();
  }, [deliveryBatch]);

  useEffect(() => {
    if (!stateRef.current || !delivery) return;
    if (enqueueNormalizedDelivery(stateRef.current, delivery)) {
      wakeRef.current();
    }
  }, [delivery]);

  // Single decoupled demand-driven rAF loop + HiDPI ResizeObserver + visibility pause
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return undefined;

    if (!stateRef.current) {
      stateRef.current = createGroundState();
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let rafId = null;
    let lastTime = performance.now();

    const drawOnce = () => {
      const { width, height, dpr } = sizeRef.current;
      if (width > 0 && height > 0 && canvas.width > 0 && canvas.height > 0) {
        drawGroundFrame(ctx, staticLayerRef.current, stateRef.current, width, height, dpr);
      }
    };
    drawOnceRef.current = drawOnce;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const rawW = rect.width || container.clientWidth || 0;
      const rawH = rect.height || container.clientHeight || 0;
      if (rawW === 0 || rawH === 0) return false;

      const width = Math.round(rawW);
      const height = Math.round(rawH);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const prev = sizeRef.current;
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);

      if (canvas.width !== targetW || canvas.height !== targetH || prev.dpr !== dpr) {
        canvas.width = targetW;
        canvas.height = targetH;
        sizeRef.current = { width, height, dpr };
        rebuildStaticLayer();
        drawOnce();
      }
      return true;
    };

    const handleBallReveal = (impactDelivery, meta) => {
      if (!meta?.fastForward) {
        playBatCrack(
          impactDelivery?.outcome?.isBoundarySix
            ? 1.25
            : impactDelivery?.outcome?.isBoundaryFour
            ? 1.05
            : 0.75
        );
      }
      if (impactDelivery?.headline) {
        setTickerText(impactDelivery.headline);
        setTickerMeta({
          speedKph: impactDelivery.telemetry?.speedKph || 136,
          shotType: impactDelivery.telemetry?.shotType || 'SHOT',
          battingStyle: impactDelivery.snapshot?.striker?.battingStyle || null
        });
      }
      propsRef.current.onBallReveal?.(impactDelivery, meta);
      propsRef.current.onDeliveryImpact?.(impactDelivery, meta);
    };
    impactHandlerRef.current = handleBallReveal;

    const frame = (now) => {
      rafId = null;
      if (document.hidden) return;

      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      if (canvas.width === 0 || canvas.height === 0) {
        resize();
      }

      stepGroundState(stateRef.current, dt, propsRef.current.speedMultiplier, handleBallReveal);
      drawOnce();

      if (isGroundAnimating(stateRef.current)) {
        rafId = window.requestAnimationFrame(frame);
      }
    };

    const wakeLoop = () => {
      if (document.hidden) return;
      if (rafId === null) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(frame);
      }
    };
    wakeRef.current = wakeLoop;

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else {
        // Snap cleanly on return from background tab
        flushGroundQueue(stateRef.current, handleBallReveal);
        resize();
        drawOnce();
      }
    };

    resize();
    drawOnce();

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => {
      if (resize()) wakeLoop();
    }) : null;
    if (ro) ro.observe(container);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (ro) ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return (
    <div className="bg-slate-900/90 border border-slate-700/80 rounded-3xl overflow-hidden shadow-2xl">
      {/* Top Venue Pill Strip */}
      <div className="px-4 py-2 bg-slate-950/85 border-b border-slate-800/80 flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider">
        <span className="text-slate-300 truncate">
          {venueName} <span className="text-slate-500">• {pitchType}</span>
        </span>
        <div className="flex items-center gap-2 shrink-0">
          {tickerMeta?.battingStyle && (
            <span
              className={`px-1.5 py-0.5 rounded border ${
                BATTING_STYLE_BADGE[tickerMeta.battingStyle] || BATTING_STYLE_BADGE.BALANCED
              }`}
            >
              {tickerMeta.battingStyle}
            </span>
          )}
          <span className="text-emerald-300 font-mono">
            {String(fieldPreset || 'BALANCED_RING').replace(/_/g, ' ')}
          </span>
        </div>
      </div>

      {/* Crisp HiDPI 60fps Canvas Stage */}
      <div
        ref={containerRef}
        className="w-full aspect-square sm:aspect-[16/11] min-h-[290px] max-h-[540px] relative overflow-hidden bg-slate-950"
      >
        <canvas ref={canvasRef} className="block w-full h-full" />
      </div>

      {/* Compact 1-Line Live Delivery Ticker */}
      <div className="px-4 py-2.5 bg-slate-950/90 border-t border-slate-800/80 flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-white truncate">{tickerText}</span>
        {tickerMeta && (
          <span className="font-mono text-[10px] text-slate-400 shrink-0">
            {tickerMeta.speedKph} kph •{' '}
            <span className="text-sky-300 font-bold">{tickerMeta.shotType}</span>
          </span>
        )}
      </div>
    </div>
  );
});

export const CricketGroundCanvas = React.memo(CricketGroundCanvasInner);
