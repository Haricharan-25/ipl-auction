import React, { useState } from 'react';
import { Gavel, Trophy, ShieldCheck, Sparkles, AlertCircle, RotateCcw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

function GoogleIcon({ className = 'w-5 h-5' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

export function AuthGate() {
  const { signInWithGoogle, retryAuth, authError, isConfigured } = useAuth();
  const [signingIn, setSigningIn] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } finally {
      setSigningIn(false);
    }
  };

  const handleRetry = async () => {
    setRetrying(true);
    try {
      await retryAuth();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="text-center mb-7">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-300 text-xs font-bold tracking-widest uppercase mb-3">
            <Gavel className="w-3.5 h-3.5" />
            Friends Edition
          </div>
          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-white uppercase">
            IPL{' '}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-amber-400 via-orange-400 to-yellow-300">
              Mega Auction
            </span>
          </h1>
          <p className="text-slate-400 text-sm mt-2">
            Sign in to claim your permanent franchise, upload your custom crest, and keep your trophy cabinet across every auction night.
          </p>
        </div>

        <div className="bg-slate-900/80 backdrop-blur-xl border border-slate-700/70 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-5">
          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-3">
              <ShieldCheck className="w-5 h-5 text-amber-400 mx-auto mb-1" />
              <div className="text-[11px] font-bold text-slate-200">Custom Crest</div>
              <div className="text-[10px] text-slate-400">Saved forever</div>
            </div>
            <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-3">
              <Trophy className="w-5 h-5 text-emerald-400 mx-auto mb-1" />
              <div className="text-[11px] font-bold text-slate-200">Trophy Case</div>
              <div className="text-[10px] text-slate-400">Track legacy</div>
            </div>
            <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-3">
              <Sparkles className="w-5 h-5 text-sky-400 mx-auto mb-1" />
              <div className="text-[11px] font-bold text-slate-200">1-Click Sync</div>
              <div className="text-[10px] text-slate-400">Any device</div>
            </div>
          </div>

          {!isConfigured && (
            <div className="flex items-start gap-2.5 text-xs text-amber-200 bg-amber-950/60 border border-amber-500/40 rounded-xl p-3">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              <span>
                Supabase keys are missing in <code className="font-mono">client/.env</code>. Set{' '}
                <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
                <code className="font-mono">VITE_SUPABASE_PUBLISHABLE_KEY</code> to enable Google Sign-In.
              </span>
            </div>
          )}

          {authError && (
            <div className="space-y-2.5 text-xs text-rose-200 bg-rose-950/60 border border-rose-500/40 rounded-xl p-3">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                <span className="break-words">{authError}</span>
              </div>
              <button
                type="button"
                onClick={handleRetry}
                disabled={retrying}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-100 font-semibold transition disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {retrying ? 'Retrying…' : 'Retry'}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={signingIn || !isConfigured}
            className="w-full py-3.5 px-5 rounded-xl bg-white hover:bg-slate-100 text-slate-900 font-bold text-sm flex items-center justify-center gap-3 shadow-lg active:scale-95 transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <GoogleIcon className="w-5 h-5" />
            {signingIn ? 'Redirecting to Google…' : 'Continue with Google'}
          </button>

          <p className="text-[11px] text-center text-slate-500">
            100% free &amp; private for your friends group. We only store your display name, email, and franchise badge.
          </p>
        </div>
      </div>
    </div>
  );
}
