import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { simulateDeliveryV2, simulateInningsV2 } from '../engine/matchEngineV2.js';
import { resolveBattingStyle } from '../engine/battingStyles.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const players = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'players.json'), 'utf-8'));

// Build balanced 11-player squads for calibration
const batters = players.filter((p) => p.role === 'BAT' || p.role === 'WK').slice(0, 12);
const ars = players.filter((p) => p.role === 'AR').slice(0, 6);
const bowlers = players.filter((p) => p.role === 'BOWL').slice(0, 8);

const teamA = [...batters.slice(0, 5), ...ars.slice(0, 2), ...bowlers.slice(0, 4)];
const teamB = [...batters.slice(5, 10), ...ars.slice(2, 4), ...bowlers.slice(4, 8)];

const PITCHES = ['BALANCED', 'FLAT', 'PACE', 'SPIN'];
const INNINGS_PER_PITCH = 50; // 200 T20 innings total

let totalDeliveriesChecked = 0;
let telemetryMismatches = 0;

function checkTelemetry(ev) {
  totalDeliveriesChecked += 1;
  const { outcome, telemetry } = ev;
  if (outcome.isBoundarySix) {
    if (telemetry.trajectoryArc !== 'HIGH_LOFT' || telemetry.shotDistanceNorm <= 1.0) {
      telemetryMismatches += 1;
    }
  } else if (outcome.isBoundaryFour) {
    if (telemetry.shotDistanceNorm !== 1.0 || !['GROUND', 'FLAT_AERIAL'].includes(telemetry.trajectoryArc)) {
      telemetryMismatches += 1;
    }
  } else if (outcome.isWicket) {
    if ((outcome.wicketType === 'BOWLED' || outcome.wicketType === 'LBW') && telemetry.trajectoryArc !== 'STUMPS') {
      telemetryMismatches += 1;
    }
    if ((outcome.wicketType === 'CAUGHT' || outcome.wicketType === 'CAUGHT_BEHIND' || outcome.wicketType === 'STUMPED') && telemetry.trajectoryArc !== 'CATCH') {
      telemetryMismatches += 1;
    }
  }
}

console.log('=== PHASE 4 MATCH ENGINE V2 CALIBRATION (200 T20 INNINGS) ===\n');
console.log('Pitch     | Avg Score | Avg Wkts | PP RPO | MID RPO | DEATH RPO');
console.log('----------+-----------+----------+--------+---------+----------');

for (const pitch of PITCHES) {
  let runs = 0;
  let wkts = 0;
  const ps = {
    POWERPLAY: { r: 0, b: 0 },
    MIDDLE: { r: 0, b: 0 },
    DEATH: { r: 0, b: 0 }
  };

  for (let i = 0; i < INNINGS_PER_PITCH; i++) {
    const inn = simulateInningsV2({
      battingTeam: i % 2 === 0 ? teamA : teamB,
      bowlingTeam: i % 2 === 0 ? teamB : teamA,
      inningsNo: 1,
      pitchType: pitch,
      seed: 1000 + PITCHES.indexOf(pitch) * 500 + i
    });
    runs += inn.totalRuns;
    wkts += inn.wickets;
    for (const ph of ['POWERPLAY', 'MIDDLE', 'DEATH']) {
      ps[ph].r += inn.phaseStats[ph].runs;
      ps[ph].b += inn.phaseStats[ph].balls;
    }
    for (const ev of inn.deliveries) checkTelemetry(ev);
  }

  const rpo = (p) => (p.b > 0 ? ((p.r * 6) / p.b).toFixed(2) : '0.00');
  console.log(
    `${pitch.padEnd(9)} | ${(runs / INNINGS_PER_PITCH).toFixed(1).padStart(9)} | ${(wkts / INNINGS_PER_PITCH).toFixed(2).padStart(8)} | ${rpo(ps.POWERPLAY).padStart(6)} | ${rpo(ps.MIDDLE).padStart(7)} | ${rpo(ps.DEATH).padStart(9)}`
  );
}

// A/B Statistical Proofs (5,000 balls each for rock-solid significance)
const sampleBowler = bowlers[0];
const aggBatter = { id: 'agg_t', name: 'Agg Test', role: 'BAT', preferredPosition: 'OPENER', battingStyle: 'AGGRESSIVE', battingHand: 'RHB', ratings: { batting: 85, bowling: 20, overall: 85 }, stats: { strikeRate: 145 } };
const ancBatter = { id: 'anc_t', name: 'Anc Test', role: 'BAT', preferredPosition: 'TOP', battingStyle: 'ANCHOR', battingHand: 'RHB', ratings: { batting: 85, bowling: 20, overall: 85 }, stats: { strikeRate: 128 } };
const finBatter = { id: 'fin_t', name: 'Fin Test', role: 'BAT', preferredPosition: 'MIDDLE', battingStyle: 'FINISHER', battingHand: 'RHB', ratings: { batting: 85, bowling: 20, overall: 85 }, stats: { strikeRate: 152 } };

function runAB(batter, overIndex, fieldPreset = 'BALANCED_RING', n = 5000) {
  let runs = 0;
  let boundaries = 0;
  let wickets = 0;
  let state = 424242;
  const rng = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let i = 0; i < n; i++) {
    const ev = simulateDeliveryV2({
      striker: batter,
      nonStriker: ancBatter,
      bowler: sampleBowler,
      inningsNo: 1,
      overIndex,
      ballInOver: (i % 6) + 1,
      pitchType: 'BALANCED',
      strikerBallsFaced: overIndex >= 15 ? 10 : 12,
      tactics: { battingAggression: 'BALANCED', bowlingIntent: 'ATTACKING', fieldPreset },
      rng
    });
    checkTelemetry(ev);
    runs += ev.outcome.runs;
    if (ev.outcome.isBoundaryFour || ev.outcome.isBoundarySix) boundaries += 1;
    if (ev.outcome.isWicket) wickets += 1;
  }
  return {
    sr: ((runs * 100) / n).toFixed(1),
    boundaryPct: ((boundaries * 100) / n).toFixed(2),
    wicketPct: ((wickets * 100) / n).toFixed(2)
  };
}

const abAgg = runAB(aggBatter, 2);
const abAnc = runAB(ancBatter, 2);
const abFinMid = runAB(finBatter, 10);
const abFinDeath = runAB(finBatter, 17);
const abSlips = runAB(aggBatter, 3, 'ATTACKING_SLIPS');
const abBoundary = runAB(aggBatter, 3, 'BOUNDARY_PROTECTION');

console.log('\n=== A/B STATISTICAL PROOFS (5,000 deliveries each) ===');
console.log(`AGGRESSIVE (PP):  SR=${abAgg.sr}  Boundary%=${abAgg.boundaryPct}%  Wicket%=${abAgg.wicketPct}%`);
console.log(`ANCHOR (PP):      SR=${abAnc.sr}  Boundary%=${abAnc.boundaryPct}%  Wicket%=${abAnc.wicketPct}%`);
console.log(`FINISHER (MID):   SR=${abFinMid.sr}  Boundary%=${abFinMid.boundaryPct}%  Wicket%=${abFinMid.wicketPct}%`);
console.log(`FINISHER (DEATH): SR=${abFinDeath.sr}  Boundary%=${abFinDeath.boundaryPct}%  Wicket%=${abFinDeath.wicketPct}%`);
console.log(`ATTACKING_SLIPS:      Boundary%=${abSlips.boundaryPct}%  Wicket%=${abSlips.wicketPct}%`);
console.log(`BOUNDARY_PROTECTION:  Boundary%=${abBoundary.boundaryPct}%  Wicket%=${abBoundary.wicketPct}%`);

const styleDist = players.reduce((acc, p) => {
  const s = resolveBattingStyle(p);
  acc[s] = (acc[s] || 0) + 1;
  return acc;
}, {});
console.log('\n152-Player Derived Batting Styles:', styleDist);
console.log(`\nTelemetry Schema Check: ${totalDeliveriesChecked} deliveries checked, ${telemetryMismatches} mismatches.`);

const ok =
  telemetryMismatches === 0 &&
  Number(abAgg.boundaryPct) > Number(abAnc.boundaryPct) &&
  Number(abAgg.wicketPct) > Number(abAnc.wicketPct) &&
  Number(abFinDeath.sr) > Number(abFinMid.sr) &&
  Number(abSlips.wicketPct) > Number(abBoundary.wicketPct) &&
  Number(abSlips.boundaryPct) > Number(abBoundary.boundaryPct);

if (!ok) {
  console.error('CALIBRATION ASSERTIONS FAILED!');
  process.exit(1);
}
console.log('\nALL CALIBRATION & TELEMETRY ASSERTIONS PASSED ✅');
