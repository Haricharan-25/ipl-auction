import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL?.trim() || '';
const SUPABASE_SECRET_KEY =
  process.env.SUPABASE_SECRET_KEY?.trim() ||
  process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
  '';

export const STORAGE_BUCKET = process.env.STORAGE_BUCKET?.trim() || 'franchise-logos';

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_SECRET_KEY);

export const supabaseAdmin = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false
      }
    })
  : null;

if (!isSupabaseConfigured) {
  console.warn(
    '[SUPABASE] SUPABASE_URL or SUPABASE_SECRET_KEY not set — DB auth/franchise routes will return 503.'
  );
}
