import { supabaseAdmin } from '../lib/supabaseAdmin.js';

export function buildUserRecord(authUser) {
  const email = authUser.email || '';
  const fallbackName = email.includes('@') ? email.split('@')[0] : 'Franchise Owner';
  return {
    id: authUser.id,
    email,
    display_name:
      authUser.user_metadata?.full_name ||
      authUser.user_metadata?.name ||
      fallbackName,
    avatar_url:
      authUser.user_metadata?.avatar_url ||
      authUser.user_metadata?.picture ||
      null
  };
}

export async function verifyAndSyncUser(token) {
  if (!supabaseAdmin || !token) return { user: null, error: 'Missing auth token.' };

  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data?.user) {
    return { user: null, error: error?.message || 'Invalid or expired token.' };
  }

  const record = buildUserRecord(data.user);

  const { data: synced, error: upsertErr } = await supabaseAdmin
    .from('users')
    .upsert(record, { onConflict: 'id' })
    .select('*')
    .single();

  if (upsertErr) {
    console.warn('[AUTH] Failed to upsert public.users:', upsertErr.message);
    // Still return verified user data so auth doesn't falsely fail if column optionality differs
    return { user: record, authUser: data.user, error: null };
  }

  return { user: synced || record, authUser: data.user, error: null };
}

export async function requireAuth(req, res, next) {
  if (!supabaseAdmin) {
    return res.status(503).json({
      ok: false,
      error: 'Supabase is not configured on this server.'
    });
  }

  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : '';

  if (!token) {
    return res.status(401).json({ ok: false, error: 'Missing Authorization Bearer token.' });
  }

  try {
    const { user, error } = await verifyAndSyncUser(token);
    if (error || !user) {
      return res.status(401).json({ ok: false, error: error || 'Unauthorized.' });
    }
    req.user = user;
    return next();
  } catch (err) {
    return res.status(401).json({ ok: false, error: err?.message || 'Authentication failed.' });
  }
}
