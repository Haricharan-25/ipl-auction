import React, { useEffect, useMemo, useState } from 'react';
import { BallTrackingSVG } from './BallTrackingSVG';
import { UltraEdgeSVG } from './UltraEdgeSVG';
import { scheduleDrsSfx } from '../../utils/drsAudio';
import './drsBroadcast.css';

/**
 * Shared 5-Second TV-Broadcast Third Umpire DRS Reveal Modal.
 * Reconnect-safe clock seek: locks `elapsedMs` once from server `drsRevealEndsAt`
 * and applies negative CSS `animation-delay` so refreshing mid-review stays frame-accurate.
 */
export function DrsBroadcastModal({ drsData, clockOffset = 0, isMuted = false, onComplete }) {
  const [skipped, setSkipped] = useState(false);

  const syncState = useMemo(() => {
    if (!drsData || drsData.drsActive === false) return null;
    const durationMs = Number(drsData.revealDurationMs) || 5000;
    const endsAt = Number(drsData.drsRevealEndsAt) || Date.now() + clockOffset + durationMs;
    const nowServer = Date.now() + clockOffset;
    const remainingMs = Math.max(0, endsAt - nowServer);
    const elapsedMs = Math.min(durationMs, Math.max(0, durationMs - remainingMs));
    const revealStartTs = Date.now() - elapsedMs;
    return { durationMs, remainingMs, elapsedMs, endsAt, revealStartTs };
  }, [drsData?.id, drsData?.drsRevealEndsAt, drsData?.revealDurationMs]);

  useEffect(() => {
    if (!syncState || !drsData) return;
    if (syncState.remainingMs <= 100) {
      setSkipped(true);
      onComplete?.();
      return;
    }
    setSkipped(false);

    const stopSfx = scheduleDrsSfx({
      reviewType: drsData.reviewType || 'LBW',
      spikeDetected: Boolean(drsData.ultraEdge?.spikeDetected ?? drsData.ultraEdgeSpike),
      finalVerdict: drsData.finalVerdict || drsData.verdict || 'OUT',
      onFieldDecision: drsData.onFieldDecision || 'OUT',
      elapsedMs: syncState.elapsedMs,
      isMuted
    });

    const endTid = setTimeout(() => {
      onComplete?.();
    }, syncState.remainingMs);

    return () => {
      clearTimeout(endTid);
      stopSfx();
    };
  }, [syncState, drsData?.id, isMuted]);

  const isLbwHook = drsData?.reviewType === 'LBW';
  const skipBtHook = Boolean(drsData?.skipBallTracking);
  const elapsedHook = syncState?.elapsedMs ?? 0;
  const [lbwStep2Ready, setLbwStep2Ready] = useState(
    () => !isLbwHook || skipBtHook || elapsedHook >= 1250
  );
  useEffect(() => {
    if (!drsData || !syncState || !isLbwHook || skipBtHook || elapsedHook >= 1250) {
      setLbwStep2Ready(true);
      return;
    }
    setLbwStep2Ready(false);
    const tid = setTimeout(() => setLbwStep2Ready(true), Math.max(0, 1250 - elapsedHook));
    return () => clearTimeout(tid);
  }, [isLbwHook, skipBtHook, elapsedHook, drsData?.id, Boolean(syncState)]);

  if (!drsData || !syncState || skipped || syncState.remainingMs <= 100) return null;

  const isLbw = drsData.reviewType === 'LBW';
  const ultraEdgeOnly = Boolean(drsData.ultraEdgeOnly) || !isLbw;
  const skipBallTracking = Boolean(drsData.skipBallTracking);
  const spikeDetected = Boolean(drsData.ultraEdge?.spikeDetected ?? drsData.ultraEdgeSpike);

  // STRICT CRICKET RULE: NEVER allow "UMPIRE'S CALL" on UltraEdge / Caught-Behind / Stumped
  // or when LBW Step 1 UltraEdge detects an inside edge!
  const rawVerdict = drsData.finalVerdict || drsData.verdict || 'OUT';
  const verdict =
    (ultraEdgeOnly || skipBallTracking) && rawVerdict === 'UMPIRES_CALL'
      ? spikeDetected && ultraEdgeOnly
        ? 'OUT'
        : 'NOT_OUT'
      : rawVerdict;
  const onField = drsData.onFieldDecision || 'OUT';
  const isUmp = !ultraEdgeOnly && !skipBallTracking && verdict === 'UMPIRES_CALL';
  const isOverturned =
    drsData.reviewOutcome === 'OVERTURNED' ||
    (!isUmp && verdict !== onField);

  const verdictHex = verdict === 'NOT_OUT' ? '#22C55E' : isUmp ? '#F59E0B' : '#EF4444';
  const verdictLabel = verdict === 'NOT_OUT' ? 'NOT OUT' : isUmp ? "UMPIRE'S CALL" : 'OUT';
  const subPillText =
    isLbw && skipBallTracking
      ? 'INSIDE EDGE ON ULTRAEDGE — NOT OUT — REVIEW RETAINED'
      : ultraEdgeOnly
      ? spikeDetected
        ? onField === 'OUT'
          ? 'SPIKE DETECTED — OUT STANDS — REVIEW LOST'
          : 'SPIKE DETECTED — OVERTURNED TO OUT — REVIEW RETAINED'
        : onField === 'OUT'
        ? 'FLAT LINE (NO EDGE) — OVERTURNED TO NOT OUT — REVIEW RETAINED'
        : 'FLAT LINE (NO EDGE) — NOT OUT STANDS — REVIEW LOST'
      : isOverturned
      ? 'DECISION OVERTURNED — REVIEW RETAINED'
      : isUmp
      ? "UMPIRE'S CALL — REVIEW RETAINED"
      : 'ORIGINAL DECISION STANDS — REVIEW LOST';

  const reviewTeam = drsData.reviewingTeamName || drsData.affectedTeamName || 'TEAM';
  const teamColor = drsData.reviewingTeamColor || '#38BDF8';
  const reviewsLeft = drsData.reviewsRemainingAfter ?? drsData.reviewsRemaining ?? 0;

  const seekDelay = (startMs) => ({ animationDelay: `${startMs - syncState.elapsedMs}ms` });
  const stageModeLabel = ultraEdgeOnly
    ? 'ULTRAEDGE'
    : skipBallTracking || !lbwStep2Ready
    ? 'STEP 1: ULTRAEDGE'
    : 'STEP 2: BALL-TRACKING';

  return (
    <div
      className="drs-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4"
      role="status"
      aria-live="assertive"
    >
      <div className="drs-broadcast-stage rounded-xl sm:rounded-2xl">
        {/* Top Broadcast Bug (height: 44px desktop, 36px narrow mobile) */}
        <div className="drs-top-bug px-2.5 sm:px-4 flex items-center justify-between gap-2 text-[9px] sm:text-xs font-black uppercase tracking-wider">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <span className="drs-live-dot w-2 h-2 rounded-full bg-[#EF4444] shrink-0" />
            <span className="text-white truncate">THIRD UMPIRE REVIEW</span>
          </div>

          <div className="text-sky-300 font-mono tracking-widest shrink-0">
            {stageModeLabel}
          </div>

          <div
            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-white shrink-0"
            style={{ borderColor: teamColor, backgroundColor: `${teamColor}26` }}
          >
            <span className="truncate max-w-[70px] sm:max-w-[120px]">{reviewTeam}</span>
            <span className="text-amber-300 font-mono">REVIEWS: {reviewsLeft}</span>
          </div>
        </div>

        {/* Scanline Overlay */}
        <div className="drs-scanlines" />

        {/* Main 16:9 SVG Visualization */}
        {ultraEdgeOnly || skipBallTracking ? (
          <UltraEdgeSVG
            drsData={drsData}
            elapsedMs={syncState.elapsedMs}
            revealStartTs={syncState.revealStartTs}
          />
        ) : !lbwStep2Ready ? (
          <div className="w-full h-full flex flex-col items-center justify-center bg-[#070B14] px-6 text-center gap-3 pt-10">
            <div className="text-xs sm:text-sm font-mono font-black uppercase tracking-widest text-sky-300">
              Step 1 of 2 — UltraEdge Inside-Edge Check
            </div>
            <div className="w-full max-w-md h-16 rounded-xl border border-emerald-500/50 bg-[#040B07] flex items-center justify-center">
              <div className="w-[90%] h-0.5 bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.8)]" />
            </div>
            <div className="px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/60 text-emerald-200 text-xs font-black uppercase tracking-wider">
              Flat Line — No Bat Involved • Proceeding to Ball-Tracking
            </div>
          </div>
        ) : (
          <BallTrackingSVG drsData={drsData} elapsedMs={syncState.elapsedMs} />
        )}

        {/* Giant Screen Verdict Slam (3800ms -> 5000ms) */}
        <div
          className="drs-giant-screen pointer-events-none absolute inset-0 z-30 flex items-center justify-center p-4"
          style={seekDelay(3800)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border-4 px-5 py-5 sm:px-8 sm:py-7 text-center shadow-2xl"
            style={{
              borderColor: verdictHex,
              backgroundColor: 'rgba(7, 11, 20, 0.88)',
              boxShadow: `0 0 48px ${verdictHex}55`
            }}
          >
            <div
              className="font-display text-4xl sm:text-6xl font-black uppercase tracking-wider leading-none"
              style={{ color: verdictHex, textShadow: `0 0 28px ${verdictHex}88` }}
            >
              {verdictLabel}
            </div>
            <div
              className="inline-block mt-3 px-3 py-1 rounded-full text-[9px] sm:text-xs font-black uppercase tracking-widest border"
              style={{
                color: '#F8FAFC',
                borderColor: `${verdictHex}AA`,
                backgroundColor: `${verdictHex}28`
              }}
            >
              {subPillText}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
