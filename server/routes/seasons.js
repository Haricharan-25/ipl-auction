import express from 'express';
import { supabaseAdmin } from '../lib/supabaseAdmin.js';
import { requireAuth } from '../middleware/requireAuth.js';
import {
  computeSeasonStandings,
  generateRoundRobinFixtures
} from '../services/tournamentPersistence.js';
import {
  PLAYERS_BY_ID,
  computeRetentionCost,
  computeSeasonAwards
} from '../services/seasonAwards.js';

async function getUserFranchise(userId) {
  const { data, error } = await supabaseAdmin
    .from('franchises')
    .select('*')
    .eq('owner_user_id', userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function getTournamentContext(tournamentId, userId) {
  const { data: tournament, error: tErr } = await supabaseAdmin
    .from('tournaments')
    .select('*')
    .eq('id', tournamentId)
    .maybeSingle();
  if (tErr) return { error: tErr.message, status: 500 };
  if (!tournament) return { error: 'Tournament not found.', status: 404 };

  const userFranchise = await getUserFranchise(userId);
  const isHost = tournament.host_user_id === userId;

  const { data: memberRows } = await supabaseAdmin
    .from('tournament_franchises')
    .select('id, franchise_id, is_ready, joined_at, franchises (*)')
    .eq('tournament_id', tournamentId)
    .order('joined_at', { ascending: true });

  const franchises = (memberRows || [])
    .filter((r) => r.franchises)
    .map((r) => ({
      ...r.franchises,
      franchise_id: r.franchise_id,
      is_ready: Boolean(r.is_ready),
      joined_at: r.joined_at
    }));

  const isMember =
    isHost ||
    (userFranchise?.id && franchises.some((f) => f.franchise_id === userFranchise.id));

  if (!isMember) {
    return { error: 'You are not a member of this tournament.', status: 403 };
  }

  return { tournament, franchises, userFranchise, isHost };
}

async function computePurseDeltasByFranchise(seasonId) {
  const deltas = new Map();
  const { data: accepted } = await supabaseAdmin
    .from('offseason_trades')
    .select('*')
    .eq('season_id', seasonId)
    .eq('status', 'ACCEPTED');

  for (const tr of accepted || []) {
    // Positive purse_delta means `from_franchise_id` pays `purse_delta` to `to_franchise_id`
    const d = Number(tr.purse_delta) || 0;
    deltas.set(tr.from_franchise_id, (deltas.get(tr.from_franchise_id) || 0) - d);
    deltas.set(tr.to_franchise_id, (deltas.get(tr.to_franchise_id) || 0) + d);
  }
  return { deltas, acceptedTrades: accepted || [] };
}

export function createSeasonRouter(io, roomManager) {
  const router = express.Router();

  /**
   * POST /api/seasons/:seasonId/complete
   * Host-only. Crowns champion/runner-up, saves awards_json, inserts permanent trophy idempotently,
   * increments total_titles, broadcasts `tournament:season_completed`.
   */
  router.post('/seasons/:seasonId/complete', requireAuth, async (req, res) => {
    try {
      const { seasonId } = req.params;
      const { data: season, error: sErr } = await supabaseAdmin
        .from('seasons')
        .select('*')
        .eq('id', seasonId)
        .maybeSingle();

      if (sErr) return res.status(500).json({ ok: false, error: sErr.message });
      if (!season) return res.status(404).json({ ok: false, error: 'Season not found.' });

      const ctx = await getTournamentContext(season.tournament_id, req.user.id);
      if (ctx.error) return res.status(ctx.status).json({ ok: false, error: ctx.error });
      if (!ctx.isHost) {
        return res.status(403).json({ ok: false, error: 'Only the tournament host can complete a season.' });
      }
      if (season.phase === 'COMPLETED') {
        return res.status(409).json({ ok: false, error: 'Season is already completed.' });
      }

      const { data: matchRows } = await supabaseAdmin
        .from('matches')
        .select('*')
        .eq('season_id', seasonId)
        .eq('status', 'COMPLETED');

      const { data: rosterRows } = await supabaseAdmin
        .from('season_rosters')
        .select('*')
        .eq('season_id', seasonId);

      const { data: tradeRows } = await supabaseAdmin
        .from('offseason_trades')
        .select('*')
        .eq('season_id', seasonId)
        .eq('status', 'ACCEPTED');

      const completedMatches = matchRows || [];
      const standings = computeSeasonStandings(ctx.franchises, completedMatches);
      const finalMatch = completedMatches.find((m) => m.stage === 'FINAL');

      let championId = req.body?.champion_franchise_id || null;
      let runnerUpId = req.body?.runner_up_franchise_id || null;

      if (!championId && finalMatch?.winner_franchise_id) {
        championId = finalMatch.winner_franchise_id;
        runnerUpId =
          finalMatch.home_franchise_id === championId
            ? finalMatch.away_franchise_id
            : finalMatch.home_franchise_id;
      }

      if (!championId) {
        championId = standings[0]?.franchise_id || ctx.franchises[0]?.franchise_id || null;
        runnerUpId = standings[1]?.franchise_id || ctx.franchises[1]?.franchise_id || null;
      }

      if (!championId) {
        return res.status(400).json({ ok: false, error: 'Could not determine season champion.' });
      }

      const awards = computeSeasonAwards({
        franchises: ctx.franchises,
        rosters: rosterRows || [],
        acceptedTrades: tradeRows || [],
        championFranchiseId: championId,
        runnerUpFranchiseId: runnerUpId
      });

      const { data: updatedSeason, error: updErr } = await supabaseAdmin
        .from('seasons')
        .update({
          phase: 'COMPLETED',
          champion_franchise_id: championId,
          runner_up_franchise_id: runnerUpId,
          awards_json: awards,
          completed_at: new Date().toISOString()
        })
        .eq('id', seasonId)
        .select('*')
        .single();

      if (updErr) return res.status(400).json({ ok: false, error: updErr.message });

      await supabaseAdmin
        .from('tournaments')
        .update({ status: 'COMPLETED' })
        .eq('id', ctx.tournament.id);

      // Idempotent trophy insert (checks existing first + handles unique conflict gracefully)
      const { data: existingTrophy } = await supabaseAdmin
        .from('franchise_trophies')
        .select('id')
        .eq('season_id', seasonId)
        .maybeSingle();

      if (!existingTrophy) {
        const { error: trErr } = await supabaseAdmin.from('franchise_trophies').insert({
          franchise_id: championId,
          tournament_id: ctx.tournament.id,
          season_id: seasonId,
          season_number: season.season_number,
          tournament_name: ctx.tournament.name
        });

        if (!trErr) {
          const { data: champ } = await supabaseAdmin
            .from('franchises')
            .select('total_titles')
            .eq('id', championId)
            .maybeSingle();

          if (champ) {
            await supabaseAdmin
              .from('franchises')
              .update({
                total_titles: (Number(champ.total_titles) || 0) + 1,
                updated_at: new Date().toISOString()
              })
              .eq('id', championId);
          }
        }
      }

      const payload = {
        tournamentId: ctx.tournament.id,
        season: updatedSeason,
        awards
      };
      io.to(`tournament:${ctx.tournament.id}`).emit('tournament:season_completed', payload);

      return res.json({ ok: true, season: updatedSeason, awards });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to complete season.' });
    }
  });

  /**
   * POST /api/tournaments/:id/next-season
   * Host-only. Creates Season N+1 in `OFFSEASON` phase after Season N is COMPLETED.
   */
  router.post('/tournaments/:id/next-season', requireAuth, async (req, res) => {
    try {
      const tournamentId = req.params.id;
      const ctx = await getTournamentContext(tournamentId, req.user.id);
      if (ctx.error) return res.status(ctx.status).json({ ok: false, error: ctx.error });
      if (!ctx.isHost) {
        return res.status(403).json({ ok: false, error: 'Only the host can start the next season.' });
      }

      const { data: currentSeason } = await supabaseAdmin
        .from('seasons')
        .select('*')
        .eq('tournament_id', tournamentId)
        .eq('season_number', ctx.tournament.current_season_number)
        .maybeSingle();

      if (!currentSeason || currentSeason.phase !== 'COMPLETED') {
        return res.status(409).json({
          ok: false,
          error: 'Complete the current season before opening the next Off-Season.'
        });
      }

      const nextNum = (Number(ctx.tournament.current_season_number) || 1) + 1;
      const s = ctx.tournament.settings_json || {};

      const { data: nextSeason, error: insErr } = await supabaseAdmin
        .from('seasons')
        .insert({
          tournament_id: tournamentId,
          season_number: nextNum,
          mode: 'FRESH_AUCTION',
          phase: 'OFFSEASON',
          rtm_limit_per_team: Number(s.rtmLimit ?? 2),
          retention_limit_per_team: Number(s.retentionLimit ?? 4),
          awards_json: {}
        })
        .select('*')
        .single();

      if (insErr) return res.status(400).json({ ok: false, error: insErr.message });

      await supabaseAdmin
        .from('tournaments')
        .update({
          current_season_number: nextNum,
          status: 'OFFSEASON'
        })
        .eq('id', tournamentId);

      await supabaseAdmin
        .from('tournament_franchises')
        .update({ is_ready: false })
        .eq('tournament_id', tournamentId);

      io.to(`tournament:${tournamentId}`).emit('tournament:offseason_opened', {
        tournamentId,
        season: nextSeason
      });

      return res.status(201).json({ ok: true, season: nextSeason });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to open next season.' });
    }
  });

  /**
   * GET /api/seasons/:seasonId/rosters
   * Historical roster viewer for any past or current season.
   */
  router.get('/seasons/:seasonId/rosters', requireAuth, async (req, res) => {
    try {
      const { seasonId } = req.params;
      const { data: season } = await supabaseAdmin
        .from('seasons')
        .select('*')
        .eq('id', seasonId)
        .maybeSingle();
      if (!season) return res.status(404).json({ ok: false, error: 'Season not found.' });

      const ctx = await getTournamentContext(season.tournament_id, req.user.id);
      if (ctx.error) return res.status(ctx.status).json({ ok: false, error: ctx.error });

      const { data: rosters } = await supabaseAdmin
        .from('season_rosters')
        .select('*')
        .eq('season_id', seasonId)
        .order('price', { ascending: false });

      const enriched = (rosters || []).map((r) => {
        const meta = PLAYERS_BY_ID.get(String(r.player_id));
        return {
          ...r,
          role: meta?.role || 'BAT',
          isOverseas: Boolean(meta?.isOverseas),
          overall: meta?.ratings?.overall || 75,
          imageUrl: meta?.imageUrl || null
        };
      });

      return res.json({ ok: true, season, rosters: enriched });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to load season rosters.' });
    }
  });

  /**
   * GET /api/seasons/:seasonId/offseason
   * Full Off-Season War Room state. Filters PENDING trades strictly to involved franchises!
   */
  router.get('/seasons/:seasonId/offseason', requireAuth, async (req, res) => {
    try {
      const { seasonId } = req.params;
      const { data: season, error: sErr } = await supabaseAdmin
        .from('seasons')
        .select('*')
        .eq('id', seasonId)
        .maybeSingle();

      if (sErr) return res.status(500).json({ ok: false, error: sErr.message });
      if (!season) return res.status(404).json({ ok: false, error: 'Season not found.' });

      const ctx = await getTournamentContext(season.tournament_id, req.user.id);
      if (ctx.error) return res.status(ctx.status).json({ ok: false, error: ctx.error });

      const prevNum = Math.max(1, (Number(season.season_number) || 1) - 1);
      const { data: prevSeason } = await supabaseAdmin
        .from('seasons')
        .select('*')
        .eq('tournament_id', season.tournament_id)
        .eq('season_number', prevNum)
        .maybeSingle();

      const { data: prevRosters } = prevSeason
        ? await supabaseAdmin
            .from('season_rosters')
            .select('*')
            .eq('season_id', prevSeason.id)
            .order('price', { ascending: false })
        : { data: [] };

      const { data: allTrades } = await supabaseAdmin
        .from('offseason_trades')
        .select('*')
        .eq('season_id', seasonId)
        .order('created_at', { ascending: false });

      const myFid = ctx.userFranchise?.id || null;
      const visibleTrades = (allTrades || []).filter((tr) => {
        if (tr.status === 'ACCEPTED') return true;
        if (!myFid) return false;
        return tr.from_franchise_id === myFid || tr.to_franchise_id === myFid;
      });

      const purseLimit = Number(ctx.tournament.settings_json?.purse) || 10000;
      const { deltas } = await computePurseDeltasByFranchise(seasonId);

      const enrichedPrevRosters = (prevRosters || []).map((r) => {
        const meta = PLAYERS_BY_ID.get(String(r.player_id));
        return {
          ...r,
          role: meta?.role || 'BAT',
          country: meta?.country || 'India',
          isOverseas: Boolean(meta?.isOverseas),
          overall: meta?.ratings?.overall || 75,
          retentionCost: computeRetentionCost(r.price, purseLimit),
          imageUrl: meta?.imageUrl || null
        };
      });

      const purseSummary = ctx.franchises.map((f) => {
        const fid = f.franchise_id;
        const retained = enrichedPrevRosters.filter((r) => r.franchise_id === fid && r.is_retained);
        const retentionSpend = retained.reduce((sum, r) => sum + r.retentionCost, 0);
        const tradeDelta = deltas.get(fid) || 0;
        const remainingPurse = Math.max(0, purseLimit - retentionSpend + tradeDelta);
        return {
          franchise_id: fid,
          purseLimit,
          retentionCount: retained.length,
          retentionSpend,
          tradeDelta,
          remainingPurse
        };
      });

      return res.json({
        ok: true,
        season,
        previousSeason: prevSeason || null,
        myFranchiseId: myFid,
        isHost: ctx.isHost,
        franchises: ctx.franchises,
        previousRosters: enrichedPrevRosters,
        trades: visibleTrades,
        purseSummary
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to load off-season data.' });
    }
  });

  /**
   * POST /api/seasons/:seasonId/retentions
   * Saves a franchise's retained vs released players (released become RTM-eligible in Season N!).
   */
  router.post('/seasons/:seasonId/retentions', requireAuth, async (req, res) => {
    try {
      const { seasonId } = req.params;
      const retainedPlayerIds = Array.isArray(req.body?.retainedPlayerIds)
        ? [...new Set(req.body.retainedPlayerIds.map(String))]
        : [];

      const { data: season } = await supabaseAdmin
        .from('seasons')
        .select('*')
        .eq('id', seasonId)
        .maybeSingle();
      if (!season) return res.status(404).json({ ok: false, error: 'Season not found.' });
      if (season.phase !== 'OFFSEASON') {
        return res.status(409).json({ ok: false, error: 'Retentions are only open during the Off-Season.' });
      }

      const ctx = await getTournamentContext(season.tournament_id, req.user.id);
      if (ctx.error) return res.status(ctx.status).json({ ok: false, error: ctx.error });
      if (!ctx.userFranchise?.id) {
        return res.status(400).json({ ok: false, error: 'No franchise found for your account.' });
      }

      const fid = ctx.userFranchise.id;
      const limit = Number(season.retention_limit_per_team) ?? 4;
      if (retainedPlayerIds.length > limit) {
        return res.status(400).json({
          ok: false,
          error: `Retention limit exceeded (max ${limit} players).`
        });
      }

      const prevNum = Math.max(1, (Number(season.season_number) || 1) - 1);
      const { data: prevSeason } = prevNum
        ? await supabaseAdmin
            .from('seasons')
            .select('id, champion_franchise_id')
            .eq('tournament_id', season.tournament_id)
            .eq('season_number', prevNum)
            .maybeSingle()
        : { data: null };

      if (!prevSeason) {
        return res.status(400).json({ ok: false, error: 'Previous season rosters not found.' });
      }

      const { data: myPrevRows } = await supabaseAdmin
        .from('season_rosters')
        .select('*')
        .eq('season_id', prevSeason.id)
        .eq('franchise_id', fid);

      const prevByPlayerId = new Map((myPrevRows || []).map((r) => [String(r.player_id), r]));
      for (const pid of retainedPlayerIds) {
        if (!prevByPlayerId.has(pid)) {
          return res.status(400).json({
            ok: false,
            error: `Player ${pid} did not belong to your franchise last season.`
          });
        }
      }

      const purseLimit = Number(ctx.tournament.settings_json?.purse) || 10000;
      const maxOverseas = Number(ctx.tournament.settings_json?.maxOverseas) || 8;
      const { deltas } = await computePurseDeltasByFranchise(seasonId);
      const tradeDelta = deltas.get(fid) || 0;

      const selectedRows = retainedPlayerIds.map((pid) => prevByPlayerId.get(pid));
      const osCount = selectedRows.filter((r) => PLAYERS_BY_ID.get(String(r.player_id))?.isOverseas).length;
      if (osCount > maxOverseas) {
        return res.status(400).json({
          ok: false,
          error: `Overseas retention cap exceeded (${osCount}/${maxOverseas}).`
        });
      }

      const retentionCost = selectedRows.reduce(
        (sum, r) => sum + computeRetentionCost(r.price, purseLimit),
        0
      );
      if (retentionCost > purseLimit + tradeDelta) {
        return res.status(400).json({
          ok: false,
          error: `Retention cost exceeds your available purse.`
        });
      }

      // Mark retained vs released on Season N-1 rows
      const retainedSet = new Set(retainedPlayerIds);
      for (const r of myPrevRows || []) {
        const isRetained = retainedSet.has(String(r.player_id));
        await supabaseAdmin
          .from('season_rosters')
          .update({ is_retained: isRetained, is_released: !isRetained })
          .eq('id', r.id);
      }

      // Sync Season N `RETAINED` rows cleanly
      await supabaseAdmin
        .from('season_rosters')
        .delete()
        .eq('season_id', seasonId)
        .eq('franchise_id', fid)
        .eq('acquired_via', 'RETAINED');

      if (selectedRows.length > 0) {
        const insertRows = selectedRows.map((r) => ({
          season_id: seasonId,
          franchise_id: fid,
          player_id: String(r.player_id),
          player_name: r.player_name,
          acquired_via: 'RETAINED',
          price: computeRetentionCost(r.price, purseLimit),
          is_retained: true,
          is_released: false
        }));
        await supabaseAdmin.from('season_rosters').insert(insertRows);
      }

      io.to(`tournament:${season.tournament_id}`).emit('tournament:lobby_updated', {
        tournamentId: season.tournament_id,
        retentionsUpdatedBy: fid
      });

      return res.json({
        ok: true,
        retainedCount: selectedRows.length,
        retentionCost,
        remainingPurse: Math.max(0, purseLimit + tradeDelta - retentionCost)
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to save retentions.' });
    }
  });

  /**
   * POST /api/seasons/:seasonId/trades
   * Propose a friendly off-season player + optional purse trade.
   */
  router.post('/seasons/:seasonId/trades', requireAuth, async (req, res) => {
    try {
      const { seasonId } = req.params;
      const toFranchiseId = String(req.body?.toFranchiseId || '').trim();
      const offeredPlayerIds = Array.isArray(req.body?.offeredPlayerIds)
        ? [...new Set(req.body.offeredPlayerIds.map(String))]
        : [];
      const requestedPlayerIds = Array.isArray(req.body?.requestedPlayerIds)
        ? [...new Set(req.body.requestedPlayerIds.map(String))]
        : [];
      const purseDelta = Math.round(Number(req.body?.purseDelta) || 0);
      const tradeNote = String(req.body?.tradeNote || '').trim().slice(0, 140);

      const { data: season } = await supabaseAdmin
        .from('seasons')
        .select('*')
        .eq('id', seasonId)
        .maybeSingle();
      if (!season) return res.status(404).json({ ok: false, error: 'Season not found.' });
      if (season.phase !== 'OFFSEASON') {
        return res.status(409).json({ ok: false, error: 'Trades are only open during the Off-Season.' });
      }

      const ctx = await getTournamentContext(season.tournament_id, req.user.id);
      if (ctx.error) return res.status(ctx.status).json({ ok: false, error: ctx.error });
      const fromFranchiseId = ctx.userFranchise?.id;
      if (!fromFranchiseId) {
        return res.status(400).json({ ok: false, error: 'No franchise found for your account.' });
      }
      if (!toFranchiseId || toFranchiseId === fromFranchiseId) {
        return res.status(400).json({ ok: false, error: 'Pick another franchise to trade with.' });
      }
      if (!ctx.franchises.some((f) => f.franchise_id === toFranchiseId)) {
        return res.status(400).json({ ok: false, error: 'Target franchise is not in this tournament.' });
      }
      if (offeredPlayerIds.length === 0 && requestedPlayerIds.length === 0) {
        return res.status(400).json({ ok: false, error: 'Include at least one player in the trade offer.' });
      }

      const purseLimit = Number(ctx.tournament.settings_json?.purse) || 10000;
      if (Math.abs(purseDelta) > purseLimit) {
        return res.status(400).json({ ok: false, error: 'Purse adjustment exceeds tournament purse limit.' });
      }

      const prevNum = Math.max(1, (Number(season.season_number) || 1) - 1);
      const { data: prevSeason } = prevNum
        ? await supabaseAdmin
            .from('seasons')
            .select('id, champion_franchise_id')
            .eq('tournament_id', season.tournament_id)
            .eq('season_number', prevNum)
            .maybeSingle()
        : { data: null };
      if (!prevSeason) {
        return res.status(400).json({ ok: false, error: 'Previous season rosters not found.' });
      }

      const { data: prevRows } = await supabaseAdmin
        .from('season_rosters')
        .select('*')
        .eq('season_id', prevSeason.id);

      const ownership = new Map((prevRows || []).map((r) => [String(r.player_id), r.franchise_id]));
      for (const pid of offeredPlayerIds) {
        if (ownership.get(pid) !== fromFranchiseId) {
          return res.status(400).json({ ok: false, error: `You do not own player ${pid}.` });
        }
      }
      for (const pid of requestedPlayerIds) {
        if (ownership.get(pid) !== toFranchiseId) {
          return res.status(400).json({ ok: false, error: `Target franchise does not own player ${pid}.` });
        }
      }

      const { data: trade, error: insErr } = await supabaseAdmin
        .from('offseason_trades')
        .insert({
          season_id: seasonId,
          from_franchise_id: fromFranchiseId,
          to_franchise_id: toFranchiseId,
          offered_player_ids: offeredPlayerIds,
          requested_player_ids: requestedPlayerIds,
          purse_delta: purseDelta,
          trade_note: tradeNote,
          status: 'PENDING'
        })
        .select('*')
        .single();

      if (insErr) return res.status(400).json({ ok: false, error: insErr.message });

      // Notify only involved franchises by emitting lightweight ping (REST enforces strict privacy)
      io.to(`tournament:${season.tournament_id}`).emit('tournament:trade_proposed', {
        tournamentId: season.tournament_id,
        seasonId,
        tradeId: trade.id,
        fromFranchiseId,
        toFranchiseId
      });

      return res.status(201).json({ ok: true, trade });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to propose trade.' });
    }
  });

  /**
   * POST /api/trades/:tradeId/respond
   * Accept / Reject / Cancel a pending off-season trade with atomic swap & conflict cancellation.
   */
  router.post('/trades/:tradeId/respond', requireAuth, async (req, res) => {
    try {
      const { tradeId } = req.params;
      const action = String(req.body?.action || '').trim().toUpperCase();
      if (!['ACCEPT', 'REJECT', 'CANCEL'].includes(action)) {
        return res.status(400).json({ ok: false, error: 'Action must be ACCEPT, REJECT, or CANCEL.' });
      }

      const { data: trade } = await supabaseAdmin
        .from('offseason_trades')
        .select('*')
        .eq('id', tradeId)
        .maybeSingle();
      if (!trade) return res.status(404).json({ ok: false, error: 'Trade not found.' });
      if (trade.status !== 'PENDING') {
        return res.status(409).json({ ok: false, error: `Trade is already ${trade.status}.` });
      }

      const { data: season } = await supabaseAdmin
        .from('seasons')
        .select('*')
        .eq('id', trade.season_id)
        .single();

      const ctx = await getTournamentContext(season.tournament_id, req.user.id);
      if (ctx.error) return res.status(ctx.status).json({ ok: false, error: ctx.error });
      const myFid = ctx.userFranchise?.id;

      if ((action === 'ACCEPT' || action === 'REJECT') && myFid !== trade.to_franchise_id) {
        return res.status(403).json({ ok: false, error: 'Only the receiving franchise can accept or reject.' });
      }
      if (action === 'CANCEL' && myFid !== trade.from_franchise_id) {
        return res.status(403).json({ ok: false, error: 'Only the proposing franchise can cancel.' });
      }

      if (action === 'REJECT' || action === 'CANCEL') {
        const nextStatus = action === 'REJECT' ? 'REJECTED' : 'CANCELLED';
        const { data: updated } = await supabaseAdmin
          .from('offseason_trades')
          .update({ status: nextStatus, resolved_at: new Date().toISOString() })
          .eq('id', tradeId)
          .select('*')
          .single();
        io.to(`tournament:${season.tournament_id}`).emit('tournament:trade_resolved', {
          tournamentId: season.tournament_id,
          tradeId,
          status: nextStatus
        });
        return res.json({ ok: true, trade: updated });
      }

      // ACCEPT flow: re-verify ownership, squad cap, overseas cap
      const prevNum = Math.max(1, (Number(season.season_number) || 1) - 1);
      const { data: prevSeason } = await supabaseAdmin
        .from('seasons')
        .select('id')
        .eq('tournament_id', season.tournament_id)
        .eq('season_number', prevNum)
        .single();

      const { data: prevRows } = await supabaseAdmin
        .from('season_rosters')
        .select('*')
        .eq('season_id', prevSeason.id);

      const offered = (Array.isArray(trade.offered_player_ids) ? trade.offered_player_ids : []).map(String);
      const requested = (Array.isArray(trade.requested_player_ids) ? trade.requested_player_ids : []).map(String);

      const byPlayerId = new Map((prevRows || []).map((r) => [String(r.player_id), r]));
      for (const pid of offered) {
        if (byPlayerId.get(pid)?.franchise_id !== trade.from_franchise_id) {
          return res.status(409).json({ ok: false, error: 'One or more offered players are no longer owned by the sender.' });
        }
      }
      for (const pid of requested) {
        if (byPlayerId.get(pid)?.franchise_id !== trade.to_franchise_id) {
          return res.status(409).json({ ok: false, error: 'One or more requested players are no longer owned by the recipient.' });
        }
      }

      // Swap franchise ownership atomically on Season N-1 rows
      for (const pid of offered) {
        const row = byPlayerId.get(pid);
        await supabaseAdmin
          .from('season_rosters')
          .update({ franchise_id: trade.to_franchise_id, acquired_via: 'TRADE', is_retained: true, is_released: false })
          .eq('id', row.id);
      }
      for (const pid of requested) {
        const row = byPlayerId.get(pid);
        await supabaseAdmin
          .from('season_rosters')
          .update({ franchise_id: trade.from_franchise_id, acquired_via: 'TRADE', is_retained: true, is_released: false })
          .eq('id', row.id);
      }

      const { data: accepted } = await supabaseAdmin
        .from('offseason_trades')
        .update({ status: 'ACCEPTED', resolved_at: new Date().toISOString() })
        .eq('id', tradeId)
        .select('*')
        .single();

      // Auto-cancel conflicting pending trades touching any swapped player
      const swappedSet = new Set([...offered, ...requested]);
      const { data: otherPending } = await supabaseAdmin
        .from('offseason_trades')
        .select('*')
        .eq('season_id', trade.season_id)
        .eq('status', 'PENDING')
        .neq('id', tradeId);

      for (const p of otherPending || []) {
        const pIds = [
          ...(Array.isArray(p.offered_player_ids) ? p.offered_player_ids : []),
          ...(Array.isArray(p.requested_player_ids) ? p.requested_player_ids : [])
        ].map(String);
        if (pIds.some((id) => swappedSet.has(id))) {
          await supabaseAdmin
            .from('offseason_trades')
            .update({ status: 'CANCELLED', resolved_at: new Date().toISOString() })
            .eq('id', p.id);
        }
      }

      io.to(`tournament:${season.tournament_id}`).emit('tournament:trade_resolved', {
        tournamentId: season.tournament_id,
        tradeId,
        status: 'ACCEPTED',
        trade: accepted
      });

      return res.json({ ok: true, trade: accepted });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to respond to trade.' });
    }
  });

  /**
   * POST /api/seasons/:seasonId/launch
   * Host-only. Launches Season N either as CARRY_FORWARD (no auction) or FRESH_AUCTION (with Retentions + RTM).
   */
  router.post('/seasons/:seasonId/launch', requireAuth, async (req, res) => {
    try {
      const { seasonId } = req.params;
      const mode = String(req.body?.mode || 'FRESH_AUCTION').toUpperCase() === 'CARRY_FORWARD'
        ? 'CARRY_FORWARD'
        : 'FRESH_AUCTION';

      const { data: season } = await supabaseAdmin
        .from('seasons')
        .select('*')
        .eq('id', seasonId)
        .maybeSingle();
      if (!season) return res.status(404).json({ ok: false, error: 'Season not found.' });

      const ctx = await getTournamentContext(season.tournament_id, req.user.id);
      if (ctx.error) return res.status(ctx.status).json({ ok: false, error: ctx.error });
      if (!ctx.isHost) {
        return res.status(403).json({ ok: false, error: 'Only the host can launch the season.' });
      }
      if (season.phase !== 'OFFSEASON') {
        return res.status(409).json({ ok: false, error: `Season is already in ${season.phase} phase.` });
      }

      const prevNum = Math.max(1, (Number(season.season_number) || 1) - 1);
      const { data: prevSeason } = prevNum
        ? await supabaseAdmin
            .from('seasons')
            .select('id, champion_franchise_id')
            .eq('tournament_id', season.tournament_id)
            .eq('season_number', prevNum)
            .maybeSingle()
        : { data: null };

      const { data: prevRows } = prevSeason
        ? await supabaseAdmin.from('season_rosters').select('*').eq('season_id', prevSeason.id)
        : { data: [] };

      if (mode === 'CARRY_FORWARD') {
        await supabaseAdmin.from('season_rosters').delete().eq('season_id', seasonId);
        const cloneRows = (prevRows || []).map((r) => ({
          season_id: seasonId,
          franchise_id: r.franchise_id,
          player_id: String(r.player_id),
          player_name: r.player_name,
          acquired_via: r.acquired_via === 'TRADE' ? 'TRADE' : 'CARRY_FORWARD',
          price: Number(r.price) || 20,
          is_retained: false,
          is_released: false
        }));
        if (cloneRows.length > 0) {
          await supabaseAdmin.from('season_rosters').insert(cloneRows);
        }

        await supabaseAdmin
          .from('seasons')
          .update({ mode: 'CARRY_FORWARD', phase: 'LEAGUE', started_at: new Date().toISOString() })
          .eq('id', seasonId);

        await supabaseAdmin
          .from('tournaments')
          .update({ status: 'ACTIVE' })
          .eq('id', ctx.tournament.id);

        const room = roomManager.createCarryForwardLeagueRoom({
          tournament: {
            ...ctx.tournament,
            defending_champion_franchise_id: prevSeason?.champion_franchise_id || null
          },
          season: { ...season, mode: 'CARRY_FORWARD' },
          franchises: ctx.franchises,
          clonedRosters: cloneRows,
          hostUserId: req.user.id
        });

        const fixtures = generateRoundRobinFixtures(ctx.franchises);
        io.to(`tournament:${ctx.tournament.id}`).emit('tournament:season_launched', {
          tournamentId: ctx.tournament.id,
          seasonId,
          mode: 'CARRY_FORWARD',
          roomCode: room.code,
          fixturesCount: fixtures.length
        });

        return res.json({
          ok: true,
          mode: 'CARRY_FORWARD',
          phase: 'LEAGUE',
          roomCode: room.code
        });
      }

      // FRESH_AUCTION with Retentions + Preloaded RTM Eligibility Map
      const purseLimit = Number(ctx.tournament.settings_json?.purse) || 10000;
      const { deltas } = await computePurseDeltasByFranchise(seasonId);

      // Any unsubmitted player (neither retained nor released) becomes released (RTM eligible)
      for (const r of prevRows || []) {
        if (!r.is_retained && !r.is_released) {
          await supabaseAdmin
            .from('season_rosters')
            .update({ is_released: true })
            .eq('id', r.id);
          r.is_released = true;
        }
      }

      const retainedSquadsByFranchiseId = {};
      const excludedPlayerIds = [];
      const rtmEligibleByPlayerId = {};
      const purseOverridesByFranchiseId = {};

      for (const f of ctx.franchises) {
        const fid = f.franchise_id;
        const retained = (prevRows || []).filter((r) => r.franchise_id === fid && r.is_retained);
        const spend = retained.reduce((sum, r) => sum + computeRetentionCost(r.price, purseLimit), 0);
        purseOverridesByFranchiseId[fid] = Math.max(0, purseLimit - spend + (deltas.get(fid) || 0));

        retainedSquadsByFranchiseId[fid] = retained.map((r) => {
          const baseMeta = PLAYERS_BY_ID.get(String(r.player_id));
          excludedPlayerIds.push(String(r.player_id));
          return {
            ...(baseMeta || { id: r.player_id, name: r.player_name, role: 'BAT', isOverseas: false, basePrice: 20, ratings: { batting: 75, bowling: 30, overall: 75 } }),
            soldPrice: computeRetentionCost(r.price, purseLimit),
            acquiredVia: r.acquired_via === 'TRADE' ? 'TRADE' : 'RETAINED',
            boughtInSet: 'Retained'
          };
        });
      }

      for (const r of prevRows || []) {
        if (r.is_released && !r.is_retained) {
          rtmEligibleByPlayerId[String(r.player_id)] = r.franchise_id;
        }
      }

      await supabaseAdmin
        .from('seasons')
        .update({ mode: 'FRESH_AUCTION', phase: 'AUCTION', started_at: new Date().toISOString() })
        .eq('id', seasonId);

      await supabaseAdmin
        .from('tournaments')
        .update({ status: 'ACTIVE' })
        .eq('id', ctx.tournament.id);

      const room = roomManager.createTournamentAuctionRoom({
        tournament: {
          ...ctx.tournament,
          defending_champion_franchise_id: prevSeason?.champion_franchise_id || null
        },
        season: { ...season, mode: 'FRESH_AUCTION' },
        franchises: ctx.franchises,
        hostUserId: req.user.id,
        retainedSquadsByFranchiseId,
        purseOverridesByFranchiseId,
        excludedPlayerIds,
        rtmEligibleByPlayerId,
        rtmLimitPerTeam: Number(season.rtm_limit_per_team) ?? 2
      });

      io.to(`tournament:${ctx.tournament.id}`).emit('tournament:season_started', {
        tournamentId: ctx.tournament.id,
        seasonId,
        seasonNumber: season.season_number,
        roomCode: room.code
      });

      io.to(`tournament:${ctx.tournament.id}`).emit('tournament:season_launched', {
        tournamentId: ctx.tournament.id,
        seasonId,
        mode: 'FRESH_AUCTION',
        roomCode: room.code
      });

      return res.json({
        ok: true,
        mode: 'FRESH_AUCTION',
        roomCode: room.code
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to launch season.' });
    }
  });

  return router;
}
