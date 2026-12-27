import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() || '';
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() || '';
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() || '';
const supabaseKey = publishableKey || anonKey;
const keySource = publishableKey
  ? 'VITE_SUPABASE_PUBLISHABLE_KEY'
  : anonKey
  ? 'VITE_SUPABASE_ANON_KEY'
  : 'MISSING';

export const STORAGE_BUCKET =
  import.meta.env.VITE_STORAGE_BUCKET?.trim() || 'franchise-logos';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseKey);

if (typeof window !== 'undefined') {
  console.info('[Auth] Supabase config check:', {
    hasUrl: Boolean(supabaseUrl),
    urlOrigin: supabaseUrl ? (() => { try { return new URL(supabaseUrl).origin; } catch { return 'INVALID_URL'; } })() : null,
    hasKey: Boolean(supabaseKey),
    keySource,
    isSupabaseConfigured,
    pageOrigin: window.location.origin,
    storageBucket: STORAGE_BUCKET
  });
}

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    })
  : null;
