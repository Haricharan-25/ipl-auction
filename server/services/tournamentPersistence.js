import crypto from 'crypto';
import { supabaseAdmin } from '../lib/supabaseAdmin.js';

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateInviteCode(length = 6) {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += INVITE_ALPHABET[crypto.randomInt(0, INVITE_ALPHABET.length)];
  }
  return code;
}

export async function generateUniqueInviteCode() {
  if (!supabaseAdmin) return generateInviteCode(6);
  for (let attempt = 0; attempt < 12; attempt++) {
    const code = generateInviteCode(6);
    const { data } = await supabaseAdmin
      .from('tournaments')
      .select('id')
      .eq('invite_code', code)
      .maybeSingle();
    if (!data) return code;
  }
  return `${generateInviteCode(4)}${crypto.randomInt(20, 99)}`;
}

/**
 * Generates a single round-robin fixture schedule for enrolled franchises.
 */
export function generateRoundRobinFixtures(franchises = []) {
  const list = franchises.map((f) => f.id || f.franchise_id).filter(Boolean);
  if (list.length < 2) return [];

  const teams = [...list];
  if (teams.length % 2 === 1) teams.push(null); // BYE

  const n = teams.length;
  const rounds = n - 1;
  const fixtures = [];

  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < n / 2; i++) {
      const home = teams[i];
      const away = teams[n - 1 - i];
      if (!home || !away) continue;
      fixtures.push({
        round: r + 1,
        stage: 'LEAGUE',
        home_franchise_id: r % 2 === 0 ? home : away,
        away_franchise_id: r % 2 === 0 ? away : home,
        status: 'SCHEDULED'
      });
    }
    // Rotate all except first element
    const fixed = teams[0];
    const rest = teams.slice(1);
    rest.unshift(rest.pop());
    teams.splice(0, teams.length, fixed, ...rest);
  }

  return fixtures;
}

function parseOversToDecimal(oversRaw) {
  if (typeof oversRaw === 'number' && Number.isFinite(oversRaw)) {
    const full = Math.floor(oversRaw);
    const balls = Math.round((oversRaw - full) * 10);
    if (balls >= 0 && balls < 6) return full + balls / 6;
    return oversRaw;
  }
  const str = String(oversRaw || '').trim();
  if (!str) return 20;
  const parts = str.split('.');
  const full = Number(parts[0]) || 0;
  const balls = Number(parts[1]) || 0;
  return full + Math.min(5, balls) / 6;
}

function extractInningsTotals(matchRow) {
  const sc = matchRow?.scorecard_json || {};
  const homeId = matchRow.home_franchise_id;
  const awayId = matchRow.away_franchise_id;

  // Support live-engine `innings` array shape OR simplified summary shape
  if (Array.isArray(sc.innings) && sc.innings.length >= 2) {
    const map = {};
    for (const inn of sc.innings) {
      const id = inn.battingFranchiseId || inn.franchiseId;
      if (!id) continue;
      const allOut = (inn.wickets ?? 0) >= 10;
      const oversDec = allOut ? 20 : parseOversToDecimal(inn.overs ?? inn.oversDisplay ?? inn.oversCompleted ?? 20);
      map[id] = { runs: Number(inn.runs) || 0, overs: Math.max(0.1667, oversDec) };
    }
    if (map[homeId] && map[awayId]) return { home: map[homeId], away: map[awayId] };
  }

  if (sc.homeRuns !== undefined && sc.awayRuns !== undefined) {
    return {
      home: { runs: Number(sc.homeRuns) || 0, overs: Math.max(0.1667, parseOversToDecimal(sc.homeOvers || 20)) },
      away: { runs: Number(sc.awayRuns) || 0, overs: Math.max(0.1667, parseOversToDecimal(sc.awayOvers || 20)) }
    };
  }

  // Fallback for generic scorecards containing team1/team2 names or runs
  if (sc.team1?.runs !== undefined && sc.team2?.runs !== undefined) {
    const t1Runs = Number(sc.team1.runs) || 0;
    const t2Runs = Number(sc.team2.runs) || 0;
    const t1Overs = (sc.team1.wickets ?? 0) >= 10 ? 20 : Math.max(0.1667, parseOversToDecimal(sc.team1.overs || 20));
    const t2Overs = (sc.team2.wickets ?? 0) >= 10 ? 20 : Math.max(0.1667, parseOversToDecimal(sc.team2.overs || 20));
    return {
      home: { runs: t1Runs, overs: t1Overs },
      away: { runs: t2Runs, overs: t2Overs }
    };
  }

  return null;
}

export function computeSeasonStandings(franchises = [], completedMatches = []) {
  const table = new Map();
  for (const f of franchises) {
    const fid = f.id || f.franchise_id;
    if (!fid) continue;
    table.set(fid, {
      franchise_id: fid,
      name: f.name,
      short_code: f.short_code,
      primary_color: f.primary_color,
      logo_url: f.logo_url || null,
      preset_badge: f.preset_badge || '🦁',
      played: 0,
      won: 0,
      lost: 0,
      points: 0,
      runsFor: 0,
      oversFor: 0,
      runsAgainst: 0,
      oversAgainst: 0,
      nrr: 0
    });
  }

  for (const m of completedMatches) {
    if (m.status !== 'COMPLETED') continue;
    if (m.stage && m.stage !== 'LEAGUE') continue; // Points table counts league stage
    const home = table.get(m.home_franchise_id);
    const away = table.get(m.away_franchise_id);
    if (!home || !away) continue;

    home.played += 1;
    away.played += 1;

    if (m.winner_franchise_id === m.home_franchise_id) {
      home.won += 1;
      home.points += 2;
      away.lost += 1;
    } else if (m.winner_franchise_id === m.away_franchise_id) {
      away.won += 1;
      away.points += 2;
      home.lost += 1;
    } else {
      home.points += 1;
      away.points += 1;
    }

    const totals = extractInningsTotals(m);
    if (totals) {
      home.runsFor += totals.home.runs;
      home.oversFor += totals.home.overs;
      home.runsAgainst += totals.away.runs;
      home.oversAgainst += totals.away.overs;

      away.runsFor += totals.away.runs;
      away.oversFor += totals.away.overs;
      away.runsAgainst += totals.home.runs;
      away.oversAgainst += totals.home.overs;
    }
  }

  const rows = [...table.values()].map((r) => {
    const forRate = r.oversFor > 0 ? r.runsFor / r.oversFor : 0;
    const againstRate = r.oversAgainst > 0 ? r.runsAgainst / r.oversAgainst : 0;
    const nrr = r.oversFor > 0 && r.oversAgainst > 0 ? Number((forRate - againstRate).toFixed(3)) : 0;
    return { ...r, nrr };
  });

  rows.sort((a, b) => b.points - a.points || b.nrr - a.nrr || b.won - a.won || a.name.localeCompare(b.name));
  return rows;
}

export function computeHeadToHeadMatrix(franchises = [], completedMatches = []) {
  const matrix = {};
  for (const f of franchises) {
    const id = f.id || f.franchise_id;
    matrix[id] = {};
    for (const opp of franchises) {
      const oid = opp.id || opp.franchise_id;
      if (id === oid) continue;
      matrix[id][oid] = { wins: 0, losses: 0, played: 0 };
    }
  }

  for (const m of completedMatches) {
    if (m.status !== 'COMPLETED') continue;
    const h = m.home_franchise_id;
    const a = m.away_franchise_id;
    if (!matrix[h]?.[a] || !matrix[a]?.[h]) continue;
    matrix[h][a].played += 1;
    matrix[a][h].played += 1;
    if (m.winner_franchise_id === h) {
      matrix[h][a].wins += 1;
      matrix[a][h].losses += 1;
    } else if (m.winner_franchise_id === a) {
      matrix[a][h].wins += 1;
      matrix[h][a].losses += 1;
    }
  }

  return matrix;
}

/**
 * Bulk-upserts all auctioned players into `public.season_rosters` and advances phase to `LEAGUE`.
 */
export async function persistAuctionRosters({ seasonId, teams = [] }) {
  if (!supabaseAdmin || !seasonId) return { ok: false, skipped: true };

  try {
    const rows = [];
    for (const team of teams) {
      if (!team.franchiseId) continue;
      for (const p of team.squad || []) {
        const acquiredVia =
          p.acquiredVia && ['AUCTION', 'RETAINED', 'RTM', 'TRADE', 'CARRY_FORWARD'].includes(p.acquiredVia)
            ? p.acquiredVia
            : p.boughtInSet === 'Retained'
            ? 'RETAINED'
            : 'AUCTION';
        rows.push({
          season_id: seasonId,
          franchise_id: team.franchiseId,
          player_id: String(p.id),
          player_name: String(p.name || 'Unknown Player'),
          acquired_via: acquiredVia,
          price: Number(p.soldPrice) || Number(p.basePrice) || 20,
          is_retained: acquiredVia === 'RETAINED',
          is_released: false
        });
      }
    }

    if (rows.length > 0) {
      // Remove stale rows for this season cleanly so re-runs stay idempotent while preserving acquired_via
      await supabaseAdmin
        .from('season_rosters')
        .delete()
        .eq('season_id', seasonId);

      const { error: insErr } = await supabaseAdmin.from('season_rosters').insert(rows);
      if (insErr) {
        console.warn('[TOURNAMENT DB] Failed to insert season_rosters:', insErr.message);
        return { ok: false, error: insErr.message };
      }
    }

    const { error: phaseErr } = await supabaseAdmin
      .from('seasons')
      .update({ phase: 'LEAGUE' })
      .eq('id', seasonId);

    if (phaseErr) {
      console.warn('[TOURNAMENT DB] Failed to update season phase -> LEAGUE:', phaseErr.message);
    }

    console.log(`[TOURNAMENT DB] Persisted ${rows.length} roster entries for season ${seasonId}`);
    return { ok: true, count: rows.length };
  } catch (err) {
    console.warn('[TOURNAMENT DB] persistAuctionRosters error:', err?.message);
    return { ok: false, error: err?.message };
  }
}

function mapStageName(rawStage = 'LEAGUE') {
  const s = String(rawStage || '').toUpperCase();
  if (s.includes('FINAL') && !s.includes('SEMI')) return 'FINAL';
  if (s.includes('QUALIFIER') || s.includes('Q1') || s.includes('Q2')) return s;
  if (s.includes('ELIM')) return 'ELIMINATOR';
  return 'LEAGUE';
}

function buildCompactScorecard(result, homeFranchiseId, awayFranchiseId) {
  const inn1 = result.firstInnings || {};
  const inn2 = result.secondInnings || {};

  const compactInnings = [
    {
      battingFranchiseId: homeFranchiseId,
      teamName: result.teamA?.name || result.team1Name || '',
      runs: Number(inn1.runs ?? result.score1?.runs ?? 0),
      wickets: Number(inn1.wickets ?? result.score1?.wickets ?? 0),
      overs: inn1.oversDisplay || inn1.overs || result.score1?.overs || '20.0'
    },
    {
      battingFranchiseId: awayFranchiseId,
      teamName: result.teamB?.name || result.team2Name || '',
      runs: Number(inn2.runs ?? result.score2?.runs ?? 0),
      wickets: Number(inn2.wickets ?? result.score2?.wickets ?? 0),
      overs: inn2.oversDisplay || inn2.overs || result.score2?.overs || '20.0'
    }
  ];

  return {
    fixtureId: result.fixtureId || null,
    matchNo: result.matchNo || null,
    stage: result.stage || 'LEAGUE',
    margin: result.resultText || result.margin || result.summary || '',
    pitchType: result.pitchType || null,
    venueName: result.venueName || null,
    potm: result.mvp || result.mvpPlayer || null,
    innings: compactInnings,
    team1: {
      name: result.teamA?.name || result.team1Name || '',
      runs: compactInnings[0].runs,
      wickets: compactInnings[0].wickets,
      overs: compactInnings[0].overs
    },
    team2: {
      name: result.teamB?.name || result.team2Name || '',
      runs: compactInnings[1].runs,
      wickets: compactInnings[1].wickets,
      overs: compactInnings[1].overs
    }
  };
}

/**
 * Increments `total_wins` / `total_losses` atomically via read-then-update on `public.franchises`.
 */
async function incrementFranchiseWinLoss(winnerId, loserId) {
  if (!supabaseAdmin) return;
  try {
    const ids = [winnerId, loserId].filter(Boolean);
    if (ids.length === 0) return;
    const { data: rows } = await supabaseAdmin
      .from('franchises')
      .select('id, total_wins, total_losses')
      .in('id', ids);

    for (const r of rows || []) {
      const update =
        r.id === winnerId
          ? { total_wins: (Number(r.total_wins) || 0) + 1, updated_at: new Date().toISOString() }
          : { total_losses: (Number(r.total_losses) || 0) + 1, updated_at: new Date().toISOString() };
      await supabaseAdmin.from('franchises').update(update).eq('id', r.id);
    }
  } catch (err) {
    console.warn('[TOURNAMENT DB] incrementFranchiseWinLoss error:', err?.message);
  }
}

/**
 * Persists a single completed match into `public.matches` and increments franchise win/loss totals.
 */
export async function persistMatchResult({ seasonId, result, teamsById }) {
  if (!supabaseAdmin || !seasonId || !result) return { ok: false, skipped: true };

  try {
    const teamAId = result.teamA?.id || result.team1Id || result.homeTeamId;
    const teamBId = result.teamB?.id || result.team2Id || result.awayTeamId;
    const homeTeam = teamsById.get(teamAId);
    const awayTeam = teamsById.get(teamBId);
    const winnerTeam = teamsById.get(result.winnerId);

    const homeFranchiseId = homeTeam?.franchiseId || result.homeFranchiseId;
    const awayFranchiseId = awayTeam?.franchiseId || result.awayFranchiseId;
    const winnerFranchiseId = winnerTeam?.franchiseId || result.winnerFranchiseId || null;

    if (!homeFranchiseId || !awayFranchiseId) {
      return { ok: false, skipped: true };
    }

    const stage = mapStageName(result.stage || result.stageLabel || 'LEAGUE');
    const summaryText =
      result.resultText ||
      result.summary ||
      `${winnerTeam?.teamName || 'Winner'} won${result.margin ? ` (${result.margin})` : ''}`;

    const { data: inserted, error: insErr } = await supabaseAdmin
      .from('matches')
      .insert({
        season_id: seasonId,
        stage,
        home_franchise_id: homeFranchiseId,
        away_franchise_id: awayFranchiseId,
        winner_franchise_id: winnerFranchiseId,
        summary_text: String(summaryText).slice(0, 240),
        scorecard_json: buildCompactScorecard(result, homeFranchiseId, awayFranchiseId),
        status: 'COMPLETED',
        completed_at: new Date().toISOString()
      })
      .select('id')
      .single();

    if (insErr) {
      console.warn('[TOURNAMENT DB] Failed to persist match:', insErr.message);
      return { ok: false, error: insErr.message };
    }

    if (winnerFranchiseId) {
      const loserFranchiseId =
        winnerFranchiseId === homeFranchiseId ? awayFranchiseId : homeFranchiseId;
      await incrementFranchiseWinLoss(winnerFranchiseId, loserFranchiseId);
    }

    return { ok: true, matchId: inserted?.id };
  } catch (err) {
    console.warn('[TOURNAMENT DB] persistMatchResult error:', err?.message);
    return { ok: false, error: err?.message };
  }
}

/**
 * Records season champion, runner-up, trophy row, and tournament status when a season completes.
 */
export async function persistSeasonCompletion({
  tournamentId,
  seasonId,
  seasonNumber,
  tournamentName,
  championFranchiseId,
  runnerUpFranchiseId,
  seasonSummary = null
}) {
  if (!supabaseAdmin || !tournamentId || !seasonId || !championFranchiseId) {
    return { ok: false, skipped: true };
  }
  try {
    const seasonPatch = {
      phase: 'COMPLETED',
      champion_franchise_id: championFranchiseId,
      runner_up_franchise_id: runnerUpFranchiseId || null,
      completed_at: new Date().toISOString()
    };

    // Safely merge seasonSummary into existing JSONB `awards_json` (no DB migration required)
    if (seasonSummary) {
      const { data: existingSeason } = await supabaseAdmin
        .from('seasons')
        .select('awards_json')
        .eq('id', seasonId)
        .maybeSingle();
      seasonPatch.awards_json = {
        ...(existingSeason?.awards_json || {}),
        seasonSummary
      };
    }

    await supabaseAdmin
      .from('seasons')
      .update(seasonPatch)
      .eq('id', seasonId);

    await supabaseAdmin
      .from('tournaments')
      .update({ status: 'COMPLETED' })
      .eq('id', tournamentId);

    const { data: existingTrophy } = await supabaseAdmin
      .from('franchise_trophies')
      .select('id')
      .eq('season_id', seasonId)
      .eq('franchise_id', championFranchiseId)
      .maybeSingle();

    if (!existingTrophy) {
      await supabaseAdmin.from('franchise_trophies').insert({
        franchise_id: championFranchiseId,
        tournament_id: tournamentId,
        season_id: seasonId,
        season_number: seasonNumber || 1,
        tournament_name: tournamentName || 'Tournament'
      });

      const { data: champ } = await supabaseAdmin
        .from('franchises')
        .select('total_titles')
        .eq('id', championFranchiseId)
        .maybeSingle();

      if (champ) {
        await supabaseAdmin
          .from('franchises')
          .update({
            total_titles: (Number(champ.total_titles) || 0) + 1,
            updated_at: new Date().toISOString()
          })
          .eq('id', championFranchiseId);
      }
    }

    return { ok: true };
  } catch (err) {
    console.warn('[TOURNAMENT DB] persistSeasonCompletion error:', err?.message);
    return { ok: false, error: err?.message };
  }
}
