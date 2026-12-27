import express from 'express';
import { supabaseAdmin, STORAGE_BUCKET } from '../lib/supabaseAdmin.js';
import { requireAuth } from '../middleware/requireAuth.js';

export const franchiseRouter = express.Router();

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const SHORT_CODE_RE = /^[A-Z0-9]{2,5}$/;

function sanitizeShortCode(raw = '') {
  return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
}

function validateFranchisePayload(body = {}, { partial = false } = {}) {
  const out = {};

  if (!partial || body.name !== undefined) {
    const name = String(body.name || '').trim().slice(0, 40);
    if (name.length < 2) return { error: 'Franchise name must be at least 2 characters.' };
    out.name = name;
  }

  if (!partial || body.short_code !== undefined) {
    const shortCode = sanitizeShortCode(body.short_code);
    if (!SHORT_CODE_RE.test(shortCode)) {
      return { error: 'Short code must be 2 to 5 uppercase letters or numbers.' };
    }
    out.short_code = shortCode;
  }

  if (!partial || body.primary_color !== undefined) {
    const color = String(body.primary_color || '#F59E0B').trim();
    if (!HEX_COLOR_RE.test(color)) {
      return { error: 'Primary color must be a valid 6-digit hex color (e.g., #F59E0B).' };
    }
    out.primary_color = color.toUpperCase();
  }

  if (body.motto !== undefined) {
    out.motto = String(body.motto || '').trim().slice(0, 80) || null;
  }

  if (body.home_ground !== undefined) {
    out.home_ground = String(body.home_ground || '').trim().slice(0, 60) || null;
  }

  if (body.preset_badge !== undefined) {
    out.preset_badge = String(body.preset_badge || '').trim().slice(0, 16) || null;
  }

  if (body.logo_url !== undefined) {
    const logoUrl = body.logo_url ? String(body.logo_url).trim() : null;
    if (logoUrl && !/^https?:\/\//i.test(logoUrl)) {
      return { error: 'logo_url must be a valid http(s) URL.' };
    }
    out.logo_url = logoUrl;
  }

  return { data: out, error: null };
}

/**
 * GET /api/health-db
 * Verifies Supabase DB connectivity and `franchise-logos` Storage bucket existence.
 */
franchiseRouter.get('/health-db', async (_req, res) => {
  if (!supabaseAdmin) {
    return res.status(503).json({
      ok: false,
      supabaseConnected: false,
      bucketReady: false,
      error: 'SUPABASE_URL or SUPABASE_SECRET_KEY not configured.'
    });
  }

  try {
    const { error: dbErr } = await supabaseAdmin
      .from('franchises')
      .select('id', { head: true, count: 'exact' });

    const supabaseConnected = !dbErr;

    let bucketReady = false;
    const { data: buckets, error: storageErr } = await supabaseAdmin.storage.listBuckets();
    if (!storageErr && Array.isArray(buckets)) {
      bucketReady = buckets.some((b) => b.name === STORAGE_BUCKET || b.id === STORAGE_BUCKET);
    }

    const ok = supabaseConnected && bucketReady;
    return res.status(ok ? 200 : 503).json({
      ok,
      supabaseConnected,
      bucketReady,
      ...(dbErr ? { dbError: dbErr.message } : {}),
      ...(storageErr ? { storageError: storageErr.message } : {})
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      supabaseConnected: false,
      bucketReady: false,
      error: err?.message || 'Database health check failed.'
    });
  }
});

/**
 * GET /api/me
 * Returns `{ user, franchise, trophiesCount }` for the authenticated owner.
 */
franchiseRouter.get('/me', requireAuth, async (req, res) => {
  try {
    const { data: franchise, error: frErr } = await supabaseAdmin
      .from('franchises')
      .select('*')
      .eq('owner_user_id', req.user.id)
      .maybeSingle();

    if (frErr) {
      return res.status(500).json({ ok: false, error: frErr.message });
    }

    let trophiesCount = 0;
    if (franchise?.id) {
      const { count } = await supabaseAdmin
        .from('franchise_trophies')
        .select('id', { head: true, count: 'exact' })
        .eq('franchise_id', franchise.id);
      trophiesCount = count || 0;
    }

    return res.json({
      ok: true,
      user: req.user,
      franchise: franchise || null,
      trophiesCount
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to load profile.' });
  }
});

/**
 * POST /api/franchises
 * Creates a persistent franchise owned by `req.user.id` (server-authoritative write).
 */
franchiseRouter.post('/franchises', requireAuth, async (req, res) => {
  const { data: fields, error: valErr } = validateFranchisePayload(req.body, { partial: false });
  if (valErr) {
    return res.status(400).json({ ok: false, error: valErr });
  }

  try {
    const { data: existing } = await supabaseAdmin
      .from('franchises')
      .select('*')
      .eq('owner_user_id', req.user.id)
      .maybeSingle();

    if (existing) {
      return res.status(409).json({
        ok: false,
        error: 'You already have a franchise. Edit it in Franchise Studio.',
        franchise: existing
      });
    }

    const insertRow = {
      owner_user_id: req.user.id,
      ...fields,
      updated_at: new Date().toISOString()
    };

    const { data: created, error: insErr } = await supabaseAdmin
      .from('franchises')
      .insert(insertRow)
      .select('*')
      .single();

    if (insErr) {
      return res.status(400).json({ ok: false, error: insErr.message });
    }

    return res.status(201).json({ ok: true, franchise: created });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to create franchise.' });
  }
});

/**
 * PATCH /api/franchises/:id
 * Updates a franchise ONLY if `owner_user_id === req.user.id`.
 */
franchiseRouter.patch('/franchises/:id', requireAuth, async (req, res) => {
  const franchiseId = req.params.id;
  const { data: fields, error: valErr } = validateFranchisePayload(req.body, { partial: true });
  if (valErr) {
    return res.status(400).json({ ok: false, error: valErr });
  }

  try {
    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from('franchises')
      .select('id, owner_user_id')
      .eq('id', franchiseId)
      .maybeSingle();

    if (fetchErr) {
      return res.status(500).json({ ok: false, error: fetchErr.message });
    }
    if (!existing) {
      return res.status(404).json({ ok: false, error: 'Franchise not found.' });
    }
    if (existing.owner_user_id !== req.user.id) {
      return res.status(403).json({ ok: false, error: 'You do not own this franchise.' });
    }

    const { data: updated, error: updErr } = await supabaseAdmin
      .from('franchises')
      .update({
        ...fields,
        updated_at: new Date().toISOString()
      })
      .eq('id', franchiseId)
      .eq('owner_user_id', req.user.id)
      .select('*')
      .single();

    if (updErr) {
      return res.status(400).json({ ok: false, error: updErr.message });
    }

    return res.json({ ok: true, franchise: updated });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to update franchise.' });
  }
});

/**
 * GET /api/franchises/:id/legacy
 * Returns franchise profile, career counts, and trophy cabinet rows.
 */
franchiseRouter.get('/franchises/:id/legacy', requireAuth, async (req, res) => {
  const franchiseId = req.params.id;
  try {
    const { data: franchise, error: frErr } = await supabaseAdmin
      .from('franchises')
      .select('*')
      .eq('id', franchiseId)
      .maybeSingle();

    if (frErr) return res.status(500).json({ ok: false, error: frErr.message });
    if (!franchise) return res.status(404).json({ ok: false, error: 'Franchise not found.' });

    const { data: trophies, error: trErr } = await supabaseAdmin
      .from('franchise_trophies')
      .select('*')
      .eq('franchise_id', franchiseId)
      .order('awarded_at', { ascending: false });

    if (trErr) {
      console.warn('[LEGACY] Could not query franchise_trophies:', trErr.message);
    }

    return res.json({
      ok: true,
      franchise,
      total_titles: franchise.total_titles ?? 0,
      total_wins: franchise.total_wins ?? 0,
      total_losses: franchise.total_losses ?? 0,
      trophies: Array.isArray(trophies) ? trophies : []
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to load legacy data.' });
  }
});
