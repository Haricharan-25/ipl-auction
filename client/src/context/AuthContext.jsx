import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { API_BASE_URL } from '../lib/api';

const AuthContext = createContext(null);

function readOAuthUrlInfo() {
  if (typeof window === 'undefined') {
    return { hasCallbackParams: false, errorMessage: '' };
  }

  const searchParams = new URLSearchParams(window.location.search);
  const rawHash = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  const hashParams = new URLSearchParams(rawHash);

  const errorDescription =
    searchParams.get('error_description') ||
    hashParams.get('error_description') ||
    searchParams.get('error') ||
    hashParams.get('error') ||
    '';

  const errorCode =
    searchParams.get('error_code') || hashParams.get('error_code') || '';

  const hasCallbackParams = Boolean(
    searchParams.get('code') ||
      hashParams.get('access_token') ||
      hashParams.get('refresh_token') ||
      hashParams.get('code')
  );

  let errorMessage = '';
  if (errorDescription) {
    const decoded = decodeURIComponent(errorDescription.replace(/\+/g, ' '));
    errorMessage = errorCode ? `${decoded} (${errorCode})` : decoded;
  }

  return { hasCallbackParams, errorMessage };
}

function getLocalStorageAuthKeys() {
  try {
    return Object.keys(window.localStorage).filter(
      (k) => k.startsWith('sb-') && k.includes('auth-token')
    );
  } catch {
    return [];
  }
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [franchise, setFranchise] = useState(null);
  const [trophiesCount, setTrophiesCount] = useState(0);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [profileLoading, setProfileLoading] = useState(false);
  const [isWakingServer, setIsWakingServer] = useState(false);
  const [profileAttempt, setProfileAttempt] = useState(0);
  const [profileError, setProfileError] = useState('');
  const [profileErrorStatus, setProfileErrorStatus] = useState(null);
  const [authError, setAuthError] = useState('');

  const sessionRef = useRef(null);
  const inFlightProfileRef = useRef(null);
  const authEventResolvedRef = useRef(false);
  const getSessionResolvedRef = useRef(false);

  const refreshProfile = useCallback(async (tokenOverride) => {
    const token = tokenOverride || sessionRef.current?.access_token;
    if (!token) {
      setUser(null);
      setFranchise(null);
      setTrophiesCount(0);
      setProfileError('');
      setProfileErrorStatus(null);
      return null;
    }

    // Deduplicate simultaneous /api/me requests for the same token
    if (inFlightProfileRef.current?.token === token) {
      return inFlightProfileRef.current.promise;
    }

    setProfileLoading(true);
    setIsWakingServer(false);
    setProfileAttempt(1);
    setProfileError('');
    setProfileErrorStatus(null);

    const requestUrl = `${API_BASE_URL}/api/me`;
    const clientOrigin = typeof window !== 'undefined' ? window.location.origin : 'unknown';
    const MAX_ATTEMPTS = 3;
    const PER_ATTEMPT_TIMEOUT_MS = 20000;
    const RETRY_DELAYS_MS = [0, 2500, 4500];

    const promise = (async () => {
      try {
        for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
          setProfileAttempt(attempt);
          if (attempt > 1) {
            setIsWakingServer(true);
            await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt - 1] || 3000));
          }

          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), PER_ATTEMPT_TIMEOUT_MS);

          let res;
          try {
            res = await fetch(requestUrl, {
              method: 'GET',
              headers: {
                Authorization: `Bearer ${token}`
              },
              signal: controller.signal
            });
          } catch (err) {
            clearTimeout(timeoutId);
            const isTimeout = err?.name === 'AbortError';
            const detail = isTimeout
              ? `Request timed out after ${Math.round(PER_ATTEMPT_TIMEOUT_MS / 1000)}s`
              : err?.message || 'Failed to fetch';

            console.warn(`[Auth] GET /api/me attempt ${attempt}/${MAX_ATTEMPTS} failed:`, {
              url: requestUrl,
              origin: clientOrigin,
              error: detail
            });

            if (attempt < MAX_ATTEMPTS) {
              setIsWakingServer(true);
              continue;
            }

            // Exhausted cold-start retries — NEVER call supabase.auth.signOut()
            const msg = `GET /api/me network error (${requestUrl} from origin ${clientOrigin}): ${detail}`;
            setProfileError(msg);
            setProfileErrorStatus(0);
            setAuthError(msg);
            return null;
          }

          clearTimeout(timeoutId);

          const text = await res.text();
          let data = null;
          try {
            data = text ? JSON.parse(text) : null;
          } catch {
            data = { error: text || `HTTP ${res.status}` };
          }

          console.info('[Auth] GET /api/me response:', {
            url: requestUrl,
            origin: clientOrigin,
            attempt,
            status: res.status,
            ok: res.ok,
            hasUser: Boolean(data?.user),
            hasFranchise: Boolean(data?.franchise),
            error: res.ok ? null : data?.error || data?.message || `HTTP ${res.status}`
          });

          if (!res.ok) {
            // Transient gateway wakeup (502/503/504) -> retry cleanly; real 401/403 -> fail immediately
            if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < MAX_ATTEMPTS) {
              setIsWakingServer(true);
              continue;
            }
            // NEVER call supabase.auth.signOut() here — keep the Supabase session alive!
            const msg = `GET /api/me failed (${res.status}) from ${clientOrigin}: ${data?.error || data?.message || res.statusText || 'Request failed'}`;
            setProfileError(msg);
            setProfileErrorStatus(res.status);
            setAuthError(msg);
            return null;
          }

          setUser(data?.user || null);
          setFranchise(data?.franchise || null);
          setTrophiesCount(Number(data?.trophiesCount) || 0);
          setProfileError('');
          setProfileErrorStatus(null);
          setAuthError('');
          return data;
        }
        return null;
      } finally {
        setProfileLoading(false);
        setIsWakingServer(false);
        inFlightProfileRef.current = null;
      }
    })();

    inFlightProfileRef.current = { token, promise };
    return promise;
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      console.warn('[Auth] Supabase client not configured; skipping session bootstrap.');
      setLoading(false);
      return undefined;
    }

    let mounted = true;
    const urlInfo = readOAuthUrlInfo();

    console.info('[Auth] Bootstrap start:', {
      href: window.location.href.split('#')[0].split('?')[0],
      hasQuery: Boolean(window.location.search),
      hasHash: Boolean(window.location.hash),
      hasCallbackParams: urlInfo.hasCallbackParams,
      hasOAuthError: Boolean(urlInfo.errorMessage),
      localStorageAuthKeys: getLocalStorageAuthKeys()
    });

    if (urlInfo.errorMessage) {
      console.error('[Auth] OAuth callback error in URL:', urlInfo.errorMessage);
      setAuthError(`OAuth sign-in error: ${urlInfo.errorMessage}`);
    }

    let callbackSafetyTimer = null;

    const maybeFinishLoading = () => {
      if (!mounted) return;
      if (getSessionResolvedRef.current && (!urlInfo.hasCallbackParams || authEventResolvedRef.current)) {
        if (callbackSafetyTimer) {
          clearTimeout(callbackSafetyTimer);
          callbackSafetyTimer = null;
        }
        setLoading(false);
      }
    };

    if (urlInfo.hasCallbackParams) {
      // Allow time for Supabase to exchange ?code= or parse #access_token= without clearing URL
      callbackSafetyTimer = setTimeout(() => {
        if (!mounted) return;
        console.warn('[Auth] OAuth callback wait timed out after 6s; current keys:', getLocalStorageAuthKeys());
        authEventResolvedRef.current = true;
        setLoading(false);
      }, 6000);
    }

    const { data: subscriptionWrap } = supabase.auth.onAuthStateChange(
      async (event, nextSession) => {
        if (!mounted) return;
        console.info('[Auth] onAuthStateChange:', {
          event,
          hasSession: Boolean(nextSession),
          userId: nextSession?.user?.id || null,
          localStorageAuthKeys: getLocalStorageAuthKeys()
        });

        authEventResolvedRef.current = true;
        sessionRef.current = nextSession || null;
        setSession(nextSession || null);

        if (event === 'SIGNED_OUT') {
          setUser(null);
          setFranchise(null);
          setTrophiesCount(0);
          setProfileError('');
          setProfileErrorStatus(null);
          setAuthError('');
          maybeFinishLoading();
          return;
        }

        if (nextSession?.access_token) {
          if (
            event === 'INITIAL_SESSION' ||
            event === 'SIGNED_IN' ||
            event === 'TOKEN_REFRESHED' ||
            event === 'USER_UPDATED'
          ) {
            await refreshProfile(nextSession.access_token);
          }
        }
        // Do NOT clear authError when INITIAL_SESSION arrives with null session
        maybeFinishLoading();
      }
    );

    const bootstrap = async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (!mounted) return;
        console.info('[Auth] getSession() resolved:', {
          hasSession: Boolean(data?.session),
          userId: data?.session?.user?.id || null,
          error: error?.message || null,
          localStorageAuthKeys: getLocalStorageAuthKeys()
        });

        if (error) {
          console.error('[Auth] getSession error:', error.message);
          setAuthError((prev) => prev || `Session error: ${error.message}`);
        }

        const initialSession = data?.session || null;
        if (initialSession) {
          sessionRef.current = initialSession;
          setSession(initialSession);
          authEventResolvedRef.current = true;
          await refreshProfile(initialSession.access_token);
        }
      } catch (err) {
        console.error('[Auth] bootstrap exception:', err);
        if (mounted) {
          setAuthError((prev) => prev || err?.message || 'Authentication error.');
        }
      } finally {
        getSessionResolvedRef.current = true;
        maybeFinishLoading();
      }
    };

    bootstrap();

    return () => {
      mounted = false;
      if (callbackSafetyTimer) clearTimeout(callbackSafetyTimer);
      subscriptionWrap?.subscription?.unsubscribe();
    };
  }, [refreshProfile]);

  const signInWithGoogle = useCallback(async () => {
    if (!supabase) {
      setAuthError('Supabase is not configured. Check your client .env variables.');
      return;
    }
    setAuthError('');
    setProfileError('');
    setProfileErrorStatus(null);
    console.info('[Auth] Starting Google OAuth with redirectTo:', window.location.origin);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin
      }
    });
    if (error) {
      console.error('[Auth] signInWithOAuth error:', error.message);
      setAuthError(error.message || 'Google sign-in failed.');
    }
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    console.info('[Auth] Manual signOut requested.');
    setAuthError('');
    setProfileError('');
    setProfileErrorStatus(null);
    const { error } = await supabase.auth.signOut();
    if (error) {
      setAuthError(error.message || 'Sign out failed.');
    }
    sessionRef.current = null;
    setSession(null);
    setUser(null);
    setFranchise(null);
    setTrophiesCount(0);
  }, []);

  const retryAuth = useCallback(async () => {
    if (sessionRef.current?.access_token) {
      return refreshProfile(sessionRef.current.access_token);
    }
    if (!supabase) return null;
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.getSession();
      console.info('[Auth] Manual retry getSession():', {
        hasSession: Boolean(data?.session),
        error: error?.message || null,
        localStorageAuthKeys: getLocalStorageAuthKeys()
      });
      if (error) {
        setAuthError(`Session error: ${error.message}`);
        return null;
      }
      if (data?.session?.access_token) {
        sessionRef.current = data.session;
        setSession(data.session);
        return await refreshProfile(data.session.access_token);
      }
      return null;
    } finally {
      setLoading(false);
    }
  }, [refreshProfile]);

  const value = {
    isConfigured: isSupabaseConfigured,
    session,
    accessToken: session?.access_token || null,
    user,
    authUser: session?.user || null,
    franchise,
    setFranchise,
    trophiesCount,
    loading,
    profileLoading,
    isWakingServer,
    profileAttempt,
    profileError,
    profileErrorStatus,
    authError,
    setAuthError,
    signInWithGoogle,
    signOut,
    refreshProfile,
    retryAuth
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return ctx;
}
