/**
 * Single defensive snapshot normalizer used everywhere `displaySnapshot` is updated
 * (match:delivery, onBallReveal, match:state, reconnect hydration, and Simulate/End Match).
 */

export function formatOversSafe(raw) {
  if (raw === null || raw === undefined) return '0.0';
  const s = String(raw).trim();
  const m = s.match(/^(\d+)\.(\d+)$/);
  if (m) {
    let whole = Number(m[1]) || 0;
    let balls = Number(m[2]) || 0;
    if (balls >= 6) {
      whole += Math.floor(balls / 6);
      balls %= 6;
    }
    return `${whole}.${balls}`;
  }
  return s || '0.0';
}

function normalizeBatter(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const runs = Number(raw.runs ?? 0) || 0;
  const balls = Number(raw.balls ?? 0) || 0;
  return {
    ...raw,
    id: raw.id || null,
    name: raw.name || 'Batter',
    runs,
    balls,
    fours: Number(raw.fours ?? 0) || 0,
    sixes: Number(raw.sixes ?? 0) || 0,
    sr: Number.isFinite(Number(raw.sr))
      ? Number(raw.sr)
      : balls > 0
      ? Number(((runs * 100) / balls).toFixed(1))
      : 0,
    battingStyle: raw.battingStyle || null
  };
}

function normalizeBowler(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const runs = Number(raw.runsConceded ?? raw.runs ?? 0) || 0;
  const oversStr = formatOversSafe(raw.oversDisplay ?? raw.overs ?? '0.0');
  return {
    ...raw,
    id: raw.id || null,
    name: raw.name || 'Bowler',
    overs: oversStr,
    oversDisplay: oversStr,
    runs,
    runsConceded: runs,
    wickets: Number(raw.wickets ?? 0) || 0,
    econ: Number.isFinite(Number(raw.economy ?? raw.econ)) ? Number(raw.economy ?? raw.econ) : 0
  };
}

export function normalizeMatchSnapshot(raw) {
  if (!raw || typeof raw !== 'object') {
    return {
      totalRuns: 0,
      wickets: 0,
      oversText: '0.0',
      crr: 0,
      rrr: null,
      target: null,
      partnership: { runs: 0, balls: 0 },
      currentOverBalls: [],
      lastSixBalls: [],
      fallOfWickets: [],
      wagonWheel: [],
      striker: null,
      nonStriker: null,
      bowler: null,
      matchupEdge: null
    };
  }

  const crrNum = Number(raw.crr);
  const rrrRaw = raw.rrr;
  const rrrNum = rrrRaw === null || rrrRaw === undefined ? NaN : Number(rrrRaw);

  const lastSixBalls = Array.isArray(raw.lastSixBalls)
    ? raw.lastSixBalls.map((b) => (typeof b === 'string' ? b : String(b?.outcome ?? '0')))
    : Array.isArray(raw.lastOver?.balls)
    ? raw.lastOver.balls.slice(-6).map(String)
    : [];

  const currentOverBalls = Array.isArray(raw.currentOverBalls)
    ? raw.currentOverBalls.map((b) => (typeof b === 'string' ? b : String(b?.outcome ?? '0')))
    : lastSixBalls;

  return {
    totalRuns: Number(raw.totalRuns ?? raw.scoreAfterBall ?? raw.teamRuns ?? raw.runs ?? 0) || 0,
    wickets: Number(raw.wickets ?? raw.wicketsAfterBall ?? raw.teamWickets ?? 0) || 0,
    oversText: formatOversSafe(raw.oversText ?? raw.overBallLabel ?? raw.oversDisplay ?? raw.overs ?? '0.0'),
    crr: Number.isFinite(crrNum) ? crrNum : 0,
    rrr: Number.isFinite(rrrNum) ? rrrNum : null,
    target: raw.target !== undefined && raw.target !== null ? Number(raw.target) || null : null,
    partnership: {
      runs: Number(raw.partnership?.runs ?? 0) || 0,
      balls: Number(raw.partnership?.balls ?? 0) || 0
    },
    currentOverBalls,
    lastSixBalls,
    fallOfWickets: Array.isArray(raw.fallOfWickets) ? raw.fallOfWickets : [],
    wagonWheel: Array.isArray(raw.wagonWheel)
      ? raw.wagonWheel
      : Array.isArray(raw.wagonShots)
      ? raw.wagonShots
      : [],
    striker: normalizeBatter(raw.striker ?? raw.strikerStats),
    nonStriker: normalizeBatter(raw.nonStriker ?? raw.nonStrikerStats),
    bowler: normalizeBowler(raw.bowler ?? raw.bowlerStats ?? raw.currentBowler),
    matchupEdge: raw.matchupEdge && typeof raw.matchupEdge === 'object' ? raw.matchupEdge : null
  };
}
