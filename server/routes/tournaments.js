import express from 'express';
import { supabaseAdmin } from '../lib/supabaseAdmin.js';
import { requireAuth } from '../middleware/requireAuth.js';
import {
  generateUniqueInviteCode,
  generateRoundRobinFixtures,
  computeSeasonStandings,
  computeHeadToHeadMatrix
} from '../services/tournamentPersistence.js';

const DEFAULT_SETTINGS = {
  purse: 10000, // Lakhs (₹100 Cr)
  maxSquadSize: 15,
  maxOverseas: 8,
  rtmLimit: 2,
  retentionLimit: 4,
  squadMode: 'quick',
  playerOrder: 'random',
  enableTrading: true,
  pitchType: 'RANDOM'
};

function sanitizeSettings(input = {}, base = DEFAULT_SETTINGS) {
  const purseRaw = Number(input.purse ?? base.purse);
  const purse = [10000, 12000].includes(purseRaw) ? purseRaw : purseRaw >= 5000 && purseRaw <= 20000 ? Math.round(purseRaw) : base.purse;
  const maxSquadSizeRaw = Number(input.maxSquadSize ?? base.maxSquadSize);
  const maxSquadSize = [15, 25].includes(maxSquadSizeRaw)
    ? maxSquadSizeRaw
    : Math.max(11, Math.min(25, Math.round(maxSquadSizeRaw || 15)));
  const maxOverseas = Math.max(4, Math.min(8, Math.round(Number(input.maxOverseas ?? base.maxOverseas) || 8)));
  const rtmLimit = Math.max(0, Math.min(5, Math.round(Number(input.rtmLimit ?? base.rtmLimit))));
  const retentionLimit = Math.max(0, Math.min(6, Math.round(Number(input.retentionLimit ?? base.retentionLimit))));
  const squadMode = maxSquadSize >= 20 ? 'full' : input.squadMode === 'full' ? 'full' : 'quick';

  return {
    purse,
    maxSquadSize,
    maxOverseas,
    rtmLimit: Number.isFinite(rtmLimit) ? rtmLimit : 2,
    retentionLimit: Number.isFinite(retentionLimit) ? retentionLimit : 4,
    squadMode,
    playerOrder: input.playerOrder === 'classic' ? 'classic' : 'random',
    enableTrading: input.enableTrading !== undefined ? Boolean(input.enableTrading) : Boolean(base.enableTrading),
    pitchType: typeof input.pitchType === 'string' ? input.pitchType : base.pitchType || 'RANDOM'
  };
}

async function getUserFranchise(userId) {
  const { data, error } = await supabaseAdmin
    .from('franchises')
    .select('*')
    .eq('owner_user_id', userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function verifyMembership(tournamentId, userId) {
  const { data: tournament, error: tErr } = await supabaseAdmin
    .from('tournaments')
    .select('*')
    .eq('id', tournamentId)
    .maybeSingle();

  if (tErr) return { error: tErr.message, status: 500 };
  if (!tournament) return { error: 'Tournament not found.', status: 404 };

  const userFranchise = await getUserFranchise(userId);
  const isHost = tournament.host_user_id === userId;

  let isMember = isHost;
  if (!isMember && userFranchise?.id) {
    const { data: enrollment } = await supabaseAdmin
      .from('tournament_franchises')
      .select('id')
      .eq('tournament_id', tournamentId)
      .eq('franchise_id', userFranchise.id)
      .maybeSingle();
    isMember = Boolean(enrollment);
  }

  if (!isMember) {
    return { error: 'You are not a member of this tournament.', status: 403 };
  }

  return { tournament, userFranchise, isHost };
}

async function buildTournamentLobbyPayload(tournamentId) {
  const { data: tournament } = await supabaseAdmin
    .from('tournaments')
    .select('*')
    .eq('id', tournamentId)
    .single();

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

  const { data: seasons } = await supabaseAdmin
    .from('seasons')
    .select('*')
    .eq('tournament_id', tournamentId)
    .order('season_number', { ascending: false });

  return {
    tournament,
    franchises,
    seasons: seasons || [],
    currentSeason: (seasons || []).find((s) => s.season_number === tournament.current_season_number) || seasons?.[0] || null
  };
}

export function createTournamentRouter(io, roomManager) {
  const router = express.Router();

  const emitLobbyUpdate = async (tournamentId) => {
    try {
      const payload = await buildTournamentLobbyPayload(tournamentId);
      io.to(`tournament:${tournamentId}`).emit('tournament:lobby_updated', payload);
    } catch (err) {
      console.warn('[TOURNAMENT] Failed to emit lobby_updated:', err?.message);
    }
  };

  /**
   * POST /api/tournaments
   * Creates a tournament, Season 1 (LOBBY), and enrolls host franchise as ready.
   */
  router.post('/tournaments', requireAuth, async (req, res) => {
    try {
      const name = String(req.body?.name || '').trim().slice(0, 48);
      if (name.length < 2) {
        return res.status(400).json({ ok: false, error: 'Tournament name must be at least 2 characters.' });
      }

      const hostFranchise = await getUserFranchise(req.user.id);
      if (!hostFranchise) {
        return res.status(400).json({ ok: false, error: 'Create your franchise before starting a tournament.' });
      }

      const maxFranchises = Math.max(2, Math.min(8, Math.round(Number(req.body?.max_franchises) || 8)));
      const settings = sanitizeSettings(req.body?.settings_json || req.body?.settings || {}, DEFAULT_SETTINGS);
      const inviteCode = await generateUniqueInviteCode();

      const { data: tournament, error: tErr } = await supabaseAdmin
        .from('tournaments')
        .insert({
          name,
          invite_code: inviteCode,
          host_user_id: req.user.id,
          max_franchises: maxFranchises,
          current_season_number: 1,
          status: 'LOBBY',
          settings_json: settings
        })
        .select('*')
        .single();

      if (tErr) return res.status(400).json({ ok: false, error: tErr.message });

      const { data: season, error: sErr } = await supabaseAdmin
        .from('seasons')
        .insert({
          tournament_id: tournament.id,
          season_number: 1,
          mode: 'FRESH_AUCTION',
          phase: 'LOBBY',
          rtm_limit_per_team: settings.rtmLimit,
          retention_limit_per_team: settings.retentionLimit,
          awards_json: {}
        })
        .select('*')
        .single();

      if (sErr) {
        await supabaseAdmin.from('tournaments').delete().eq('id', tournament.id);
        return res.status(400).json({ ok: false, error: sErr.message });
      }

      const { error: tfErr } = await supabaseAdmin.from('tournament_franchises').insert({
        tournament_id: tournament.id,
        franchise_id: hostFranchise.id,
        is_ready: true
      });

      if (tfErr) {
        return res.status(400).json({ ok: false, error: tfErr.message });
      }

      return res.status(201).json({
        ok: true,
        tournament,
        season
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to create tournament.' });
    }
  });

  /**
   * POST /api/tournaments/join
   * Join a tournament by 6-char invite code (idempotent if already joined).
   */
  router.post('/tournaments/join', requireAuth, async (req, res) => {
    try {
      const inviteCode = String(req.body?.invite_code || req.body?.inviteCode || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '');

      if (inviteCode.length < 4) {
        return res.status(400).json({ ok: false, error: 'Please enter a valid invite code.' });
      }

      const franchise = await getUserFranchise(req.user.id);
      if (!franchise) {
        return res.status(400).json({ ok: false, error: 'Please create your franchise first before joining.' });
      }

      const { data: tournament, error: tErr } = await supabaseAdmin
        .from('tournaments')
        .select('*')
        .eq('invite_code', inviteCode)
        .maybeSingle();

      if (tErr) return res.status(500).json({ ok: false, error: tErr.message });
      if (!tournament) {
        return res.status(404).json({ ok: false, error: `No tournament found with code "${inviteCode}".` });
      }

      const { data: existing } = await supabaseAdmin
        .from('tournament_franchises')
        .select('id')
        .eq('tournament_id', tournament.id)
        .eq('franchise_id', franchise.id)
        .maybeSingle();

      if (existing) {
        return res.json({ ok: true, alreadyJoined: true, tournament });
      }

      const { count } = await supabaseAdmin
        .from('tournament_franchises')
        .select('id', { head: true, count: 'exact' })
        .eq('tournament_id', tournament.id);

      if ((count || 0) >= tournament.max_franchises) {
        return res.status(409).json({
          ok: false,
          error: `Tournament is full (${tournament.max_franchises}/${tournament.max_franchises} franchises).`
        });
      }

      const { error: insErr } = await supabaseAdmin.from('tournament_franchises').insert({
        tournament_id: tournament.id,
        franchise_id: franchise.id,
        is_ready: false
      });

      if (insErr) return res.status(400).json({ ok: false, error: insErr.message });

      await emitLobbyUpdate(tournament.id);
      return res.status(201).json({ ok: true, tournament });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to join tournament.' });
    }
  });

  /**
   * GET /api/tournaments
   * Lists tournaments where user is host or their franchise is enrolled.
   */
  router.get('/tournaments', requireAuth, async (req, res) => {
    try {
      const franchise = await getUserFranchise(req.user.id);
      const idSet = new Set();

      const { data: hosted } = await supabaseAdmin
        .from('tournaments')
        .select('id')
        .eq('host_user_id', req.user.id);
      for (const r of hosted || []) idSet.add(r.id);

      if (franchise?.id) {
        const { data: joined } = await supabaseAdmin
          .from('tournament_franchises')
          .select('tournament_id')
          .eq('franchise_id', franchise.id);
        for (const r of joined || []) idSet.add(r.tournament_id);
      }

      const ids = [...idSet];
      if (ids.length === 0) {
        return res.json({ ok: true, tournaments: [] });
      }

      const { data: tournaments, error: tErr } = await supabaseAdmin
        .from('tournaments')
        .select('*')
        .in('id', ids)
        .order('created_at', { ascending: false });

      if (tErr) return res.status(500).json({ ok: false, error: tErr.message });

      const { data: allMembers } = await supabaseAdmin
        .from('tournament_franchises')
        .select('tournament_id, franchise_id')
        .in('tournament_id', ids);

      const { data: allSeasons } = await supabaseAdmin
        .from('seasons')
        .select('id, tournament_id, season_number, phase, champion_franchise_id')
        .in('tournament_id', ids)
        .order('season_number', { ascending: false });

      const champIds = [...new Set((allSeasons || []).map((s) => s.champion_franchise_id).filter(Boolean))];
      let champMap = new Map();
      if (champIds.length > 0) {
        const { data: champs } = await supabaseAdmin
          .from('franchises')
          .select('id, name, short_code, primary_color, preset_badge, logo_url')
          .in('id', champIds);
        champMap = new Map((champs || []).map((c) => [c.id, c]));
      }

      const memberCountMap = new Map();
      for (const m of allMembers || []) {
        memberCountMap.set(m.tournament_id, (memberCountMap.get(m.tournament_id) || 0) + 1);
      }

      const result = (tournaments || []).map((t) => {
        const tSeasons = (allSeasons || []).filter((s) => s.tournament_id === t.id);
        const currentSeason =
          tSeasons.find((s) => s.season_number === t.current_season_number) || tSeasons[0] || null;
        const pastChampSeason = tSeasons.find((s) => s.champion_franchise_id);
        const champion = pastChampSeason ? champMap.get(pastChampSeason.champion_franchise_id) || null : null;

        return {
          ...t,
          isHost: t.host_user_id === req.user.id,
          memberCount: memberCountMap.get(t.id) || 0,
          currentSeason,
          lastChampion: champion
            ? { ...champion, season_number: pastChampSeason.season_number }
            : null
        };
      });

      return res.json({ ok: true, tournaments: result });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to list tournaments.' });
    }
  });

  /**
   * GET /api/tournaments/:id
   * Full tournament detail: members, seasons, rosters, standings, fixtures, rivalry matrix.
   */
  router.get('/tournaments/:id', requireAuth, async (req, res) => {
    try {
      const tournamentId = req.params.id;
      const check = await verifyMembership(tournamentId, req.user.id);
      if (check.error) {
        return res.status(check.status).json({ ok: false, error: check.error });
      }

      const { tournament, franchises, seasons, currentSeason } = await buildTournamentLobbyPayload(tournamentId);
      const seasonIds = seasons.map((s) => s.id);

      let allMatches = [];
      let currentRosters = [];

      if (seasonIds.length > 0) {
        const { data: matchRows } = await supabaseAdmin
          .from('matches')
          .select('*')
          .in('season_id', seasonIds)
          .order('completed_at', { ascending: false });
        allMatches = matchRows || [];
      }

      if (currentSeason?.id) {
        const { data: rosterRows } = await supabaseAdmin
          .from('season_rosters')
          .select('*')
          .eq('season_id', currentSeason.id)
          .order('price', { ascending: false });
        currentRosters = rosterRows || [];
      }

      const currentMatches = currentSeason
        ? allMatches.filter((m) => m.season_id === currentSeason.id)
        : [];

      const standings = computeSeasonStandings(franchises, currentMatches);
      const fixtures = generateRoundRobinFixtures(franchises);
      const rivalryMatrix = computeHeadToHeadMatrix(franchises, allMatches);

      const activeRoom = roomManager.getRoomByCode(tournament.invite_code);
      const activeAuctionRoom =
        activeRoom && activeRoom.tournamentMeta?.seasonId === currentSeason?.id
          ? { roomCode: activeRoom.code, phase: activeRoom.phase }
          : null;

      return res.json({
        ok: true,
        tournament,
        isHost: check.isHost,
        myFranchiseId: check.userFranchise?.id || null,
        franchises,
        seasons,
        currentSeason,
        rosters: currentRosters,
        standings,
        fixtures,
        matches: currentMatches,
        rivalryMatrix,
        activeAuctionRoom
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to load tournament.' });
    }
  });

  /**
   * PATCH /api/tournaments/:id/settings
   * Host-only settings update while current season phase is LOBBY.
   */
  router.patch('/tournaments/:id/settings', requireAuth, async (req, res) => {
    try {
      const tournamentId = req.params.id;
      const { data: tournament, error: tErr } = await supabaseAdmin
        .from('tournaments')
        .select('*')
        .eq('id', tournamentId)
        .maybeSingle();

      if (tErr) return res.status(500).json({ ok: false, error: tErr.message });
      if (!tournament) return res.status(404).json({ ok: false, error: 'Tournament not found.' });
      if (tournament.host_user_id !== req.user.id) {
        return res.status(403).json({ ok: false, error: 'Only the host can update tournament settings.' });
      }

      const { data: currentSeason } = await supabaseAdmin
        .from('seasons')
        .select('*')
        .eq('tournament_id', tournamentId)
        .eq('season_number', tournament.current_season_number)
        .maybeSingle();

      if (currentSeason && currentSeason.phase !== 'LOBBY') {
        return res.status(409).json({ ok: false, error: 'Settings can only be changed while in the Lobby.' });
      }

      const merged = sanitizeSettings(req.body?.settings_json || req.body || {}, tournament.settings_json || DEFAULT_SETTINGS);

      const { data: updated, error: updErr } = await supabaseAdmin
        .from('tournaments')
        .update({ settings_json: merged })
        .eq('id', tournamentId)
        .select('*')
        .single();

      if (updErr) return res.status(400).json({ ok: false, error: updErr.message });

      if (currentSeason?.id) {
        await supabaseAdmin
          .from('seasons')
          .update({
            rtm_limit_per_team: merged.rtmLimit,
            retention_limit_per_team: merged.retentionLimit
          })
          .eq('id', currentSeason.id);
      }

      await emitLobbyUpdate(tournamentId);
      return res.json({ ok: true, tournament: updated });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to update settings.' });
    }
  });

  /**
   * POST /api/tournaments/:id/ready
   * Toggle caller's franchise `is_ready` flag in `tournament_franchises`.
   */
  router.post('/tournaments/:id/ready', requireAuth, async (req, res) => {
    try {
      const tournamentId = req.params.id;
      const franchise = await getUserFranchise(req.user.id);
      if (!franchise) {
        return res.status(400).json({ ok: false, error: 'You do not have a franchise.' });
      }

      const { data: row, error: fetchErr } = await supabaseAdmin
        .from('tournament_franchises')
        .select('*')
        .eq('tournament_id', tournamentId)
        .eq('franchise_id', franchise.id)
        .maybeSingle();

      if (fetchErr) return res.status(500).json({ ok: false, error: fetchErr.message });
      if (!row) return res.status(403).json({ ok: false, error: 'You have not joined this tournament.' });

      const nextReady =
        req.body?.is_ready !== undefined ? Boolean(req.body.is_ready) : !Boolean(row.is_ready);

      const { data: updated, error: updErr } = await supabaseAdmin
        .from('tournament_franchises')
        .update({ is_ready: nextReady })
        .eq('id', row.id)
        .select('*')
        .single();

      if (updErr) return res.status(400).json({ ok: false, error: updErr.message });

      await emitLobbyUpdate(tournamentId);
      return res.json({ ok: true, is_ready: Boolean(updated.is_ready) });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to update ready state.' });
    }
  });

  /**
   * POST /api/tournaments/:id/start-season
   * Host-only. Requires >=2 enrolled & ready franchises. Starts Season Auction room.
   */
  router.post('/tournaments/:id/start-season', requireAuth, async (req, res) => {
    try {
      const tournamentId = req.params.id;
      const payload = await buildTournamentLobbyPayload(tournamentId);
      const { tournament, franchises, currentSeason } = payload;

      if (!tournament) return res.status(404).json({ ok: false, error: 'Tournament not found.' });
      if (tournament.host_user_id !== req.user.id) {
        return res.status(403).json({ ok: false, error: 'Only the host can start the season.' });
      }
      if (!currentSeason) {
        return res.status(400).json({ ok: false, error: 'Current season not found.' });
      }
      if (currentSeason.phase !== 'LOBBY') {
        const existingRoom = roomManager.getRoomByCode(tournament.invite_code);
        return res.json({
          ok: true,
          alreadyStarted: true,
          roomCode: existingRoom?.code || tournament.invite_code,
          tournamentId: tournament.id,
          seasonId: currentSeason.id
        });
      }

      if (franchises.length < 2) {
        return res.status(400).json({ ok: false, error: 'Need at least 2 franchises enrolled to start.' });
      }
      if (franchises.length > tournament.max_franchises) {
        return res.status(400).json({ ok: false, error: `Exceeds max franchises (${tournament.max_franchises}).` });
      }

      const notReady = franchises.filter((f) => !f.is_ready);
      if (notReady.length > 0) {
        return res.status(400).json({
          ok: false,
          error: `Waiting for everyone to Ready Up: ${notReady.map((f) => f.name).join(', ')}`
        });
      }

      await supabaseAdmin
        .from('seasons')
        .update({ phase: 'AUCTION', started_at: new Date().toISOString() })
        .eq('id', currentSeason.id);

      await supabaseAdmin
        .from('tournaments')
        .update({ status: 'ACTIVE' })
        .eq('id', tournament.id);

      const room = roomManager.createTournamentAuctionRoom({
        tournament,
        season: currentSeason,
        franchises,
        hostUserId: req.user.id
      });

      io.to(`tournament:${tournament.id}`).emit('tournament:season_started', {
        tournamentId: tournament.id,
        seasonId: currentSeason.id,
        seasonNumber: currentSeason.season_number,
        roomCode: room.code
      });

      await emitLobbyUpdate(tournament.id);

      return res.json({
        ok: true,
        tournamentId: tournament.id,
        seasonId: currentSeason.id,
        roomCode: room.code
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to start season.' });
    }
  });

  /**
   * POST /api/tournaments/:id/auction-seat
   * Authenticated endpoint returning ONLY the requesting user's reconnect seat in the linked Auction Room.
   */
  router.post('/tournaments/:id/auction-seat', requireAuth, async (req, res) => {
    try {
      const tournamentId = req.params.id;
      const check = await verifyMembership(tournamentId, req.user.id);
      if (check.error) return res.status(check.status).json({ ok: false, error: check.error });

      const roomCode = check.tournament.invite_code.toUpperCase();
      const seat = roomManager.getSeatForUser(roomCode, req.user.id, check.userFranchise?.id);
      if (!seat) {
        return res.status(404).json({
          ok: false,
          error: 'No active auction room found for this season yet.'
        });
      }

      return res.json({ ok: true, ...seat });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Could not claim auction seat.' });
    }
  });

  /**
   * GET /api/seasons/:seasonId/standings
   * Live Points Table (P, W, L, Pts, NRR) + Fixtures + Completed Matches.
   */
  router.get('/seasons/:seasonId/standings', requireAuth, async (req, res) => {
    try {
      const { seasonId } = req.params;
      const { data: season, error: sErr } = await supabaseAdmin
        .from('seasons')
        .select('*')
        .eq('id', seasonId)
        .maybeSingle();

      if (sErr) return res.status(500).json({ ok: false, error: sErr.message });
      if (!season) return res.status(404).json({ ok: false, error: 'Season not found.' });

      const check = await verifyMembership(season.tournament_id, req.user.id);
      if (check.error) return res.status(check.status).json({ ok: false, error: check.error });

      const { franchises } = await buildTournamentLobbyPayload(season.tournament_id);
      const { data: matchRows } = await supabaseAdmin
        .from('matches')
        .select('*')
        .eq('season_id', seasonId)
        .order('completed_at', { ascending: false });

      const completedMatches = matchRows || [];
      const standings = computeSeasonStandings(franchises, completedMatches);
      const fixtures = generateRoundRobinFixtures(franchises);

      return res.json({
        ok: true,
        season,
        standings,
        fixtures,
        matches: completedMatches
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to load standings.' });
    }
  });

  return router;
}
