import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  LogOut,
  MapPin,
  Quote,
  ShieldCheck,
  Sparkles,
  Trophy,
  Upload,
  AlertCircle
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase, STORAGE_BUCKET } from '../lib/supabase';
import { apiFetch } from '../lib/api';
import { TEAM_COLORS } from '../utils/formatters';

const PRESET_BADGES = ['🦁', '🐯', '🦅', '👑', '⚡', '🔥', '🦈', '🐉'];

function resizeImageToWebpBlob(file, maxSize = 256) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please select a valid image file (PNG, JPG, WebP).'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not decode image file.'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        const tryEncode = (mime, quality, fallbackMime) => {
          canvas.toBlob(
            (blob) => {
              if (!blob && fallbackMime) {
                tryEncode(fallbackMime, 0.86, null);
                return;
              }
              if (!blob) {
                reject(new Error('Image compression failed.'));
                return;
              }
              if (blob.size > 220 * 1024 && quality > 0.45) {
                tryEncode(mime, quality - 0.15, fallbackMime);
                return;
              }
              resolve({ blob, mime: blob.type || mime, ext: (blob.type || mime).includes('png') ? 'png' : 'webp' });
            },
            mime,
            quality
          );
        };

        tryEncode('image/webp', 0.85, 'image/png');
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function FranchiseStudio({ onComplete, onCancel }) {
  const { user, authUser, accessToken, franchise, setFranchise, refreshProfile, signOut } = useAuth();
  const fileRef = useRef(null);

  const isEditing = Boolean(franchise?.id);

  const [name, setName] = useState(franchise?.name || '');
  const [shortCode, setShortCode] = useState(franchise?.short_code || '');
  const [primaryColor, setPrimaryColor] = useState(franchise?.primary_color || TEAM_COLORS[0]);
  const [motto, setMotto] = useState(franchise?.motto || '');
  const [homeGround, setHomeGround] = useState(franchise?.home_ground || '');
  const [presetBadge, setPresetBadge] = useState(franchise?.preset_badge || PRESET_BADGES[0]);
  const [logoUrl, setLogoUrl] = useState(franchise?.logo_url || '');
  const [logoMode, setLogoMode] = useState(franchise?.logo_url ? 'upload' : 'badge');

  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [legacy, setLegacy] = useState(null);

  useEffect(() => {
    if (!franchise?.id || !accessToken) {
      setLegacy(null);
      return;
    }
    let active = true;
    apiFetch(`/api/franchises/${franchise.id}/legacy`, { method: 'GET' }, accessToken)
      .then((data) => {
        if (active && data?.ok) setLegacy(data);
      })
      .catch(() => {
        // Non-fatal; studio still works without legacy details
      });
    return () => {
      active = false;
    };
  }, [franchise?.id, accessToken]);

  const handleNameChange = (val) => {
    setName(val);
    if (!isEditing && (!shortCode || shortCode === name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase())) {
      const words = val.trim().split(/\s+/).filter(Boolean);
      let suggested = '';
      if (words.length >= 2) {
        suggested = words.map((w) => w[0]).join('').slice(0, 4).toUpperCase();
      } else {
        suggested = val.replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase();
      }
      if (suggested.length >= 2) setShortCode(suggested);
    }
  };

  const handleUploadLogo = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!supabase || !authUser?.id) {
      setError('You must be signed in to upload a custom logo.');
      return;
    }

    setError('');
    setUploadMsg('Resizing logo to 256×256 WebP…');
    setUploading(true);
    try {
      const { blob, mime, ext } = await resizeImageToWebpBlob(file, 256);
      const path = `${authUser.id}/logo-${Date.now()}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(path, blob, {
          contentType: mime,
          cacheControl: '3600',
          upsert: false
        });

      if (uploadError) {
        throw new Error(uploadError.message || 'Storage upload failed.');
      }

      const { data: pubData } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(path);
      if (!pubData?.publicUrl) {
        throw new Error('Could not resolve public logo URL.');
      }

      setLogoUrl(pubData.publicUrl);
      setLogoMode('upload');
      setUploadMsg(`Uploaded (${Math.max(1, Math.round(blob.size / 1024))} KB) — click Save to apply`);
    } catch (err) {
      setError(err?.message || 'Failed to upload custom logo.');
      setUploadMsg('');
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    const cleanName = name.trim();
    const cleanCode = shortCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

    if (cleanName.length < 2) {
      setError('Franchise name must be at least 2 characters.');
      return;
    }
    if (cleanCode.length < 2 || cleanCode.length > 5) {
      setError('Short code must be 2 to 5 letters/numbers (e.g. MM, RCB, CSK).');
      return;
    }

    const payload = {
      name: cleanName,
      short_code: cleanCode,
      primary_color: primaryColor,
      motto: motto.trim(),
      home_ground: homeGround.trim(),
      preset_badge: presetBadge,
      logo_url: logoMode === 'upload' && logoUrl ? logoUrl : null
    };

    setSaving(true);
    try {
      const res = isEditing
        ? await apiFetch(
            `/api/franchises/${franchise.id}`,
            { method: 'PATCH', body: JSON.stringify(payload) },
            accessToken
          )
        : await apiFetch(
            '/api/franchises',
            { method: 'POST', body: JSON.stringify(payload) },
            accessToken
          );

      if (res?.franchise) {
        setFranchise(res.franchise);
        await refreshProfile(accessToken);
      }
      setSuccess(isEditing ? 'Franchise updated!' : 'Franchise created!');
      setTimeout(() => {
        onComplete?.(res?.franchise || franchise);
      }, 350);
    } catch (err) {
      setError(err?.message || 'Could not save franchise.');
    } finally {
      setSaving(false);
    }
  };

  const displayName = user?.display_name || authUser?.user_metadata?.full_name || authUser?.email || 'Owner';
  const avatarUrl = user?.avatar_url || authUser?.user_metadata?.avatar_url || '';

  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-5xl space-y-5">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {isEditing && onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900/80 border border-slate-700 hover:border-slate-500 text-xs font-semibold text-slate-200 transition"
              >
                <ArrowLeft className="w-4 h-4" />
                Back
              </button>
            )}
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold uppercase text-white tracking-tight">
                Franchise <span className="text-amber-400">Studio</span>
              </h1>
              <p className="text-xs text-slate-400">
                {isEditing
                  ? 'Update your permanent franchise identity anytime.'
                  : 'Welcome! Create your permanent franchise before entering auction rooms.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 bg-slate-900/80 border border-slate-700/80 rounded-2xl px-3 py-2">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="w-7 h-7 rounded-full object-cover border border-slate-600"
              />
            ) : (
              <div className="w-7 h-7 rounded-full bg-amber-500/20 text-amber-300 flex items-center justify-center text-xs font-bold">
                {displayName.charAt(0).toUpperCase()}
              </div>
            )}
            <span className="text-xs font-semibold text-slate-200 max-w-[140px] truncate">{displayName}</span>
            <button
              type="button"
              onClick={signOut}
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-slate-800 transition"
              title="Sign out"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Form */}
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-7 bg-slate-900/80 backdrop-blur-xl border border-slate-700/70 rounded-3xl p-5 sm:p-7 space-y-5 shadow-2xl"
          >
            <h2 className="text-xs font-bold uppercase tracking-widest text-amber-300 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4" />
              Identity Details
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
              <div className="sm:col-span-8">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  Franchise Name *
                </label>
                <input
                  type="text"
                  maxLength={24}
                  required
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="e.g. Royal Strikers"
                  className="w-full bg-slate-950/90 border border-slate-700 focus:border-amber-400 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-white outline-none transition"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  Short Code (2–5) *
                </label>
                <input
                  type="text"
                  maxLength={5}
                  required
                  value={shortCode}
                  onChange={(e) =>
                    setShortCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5))
                  }
                  placeholder="RST"
                  className="w-full font-mono uppercase tracking-widest bg-slate-950/90 border border-slate-700 focus:border-amber-400 rounded-xl px-3.5 py-2.5 text-sm font-bold text-white outline-none transition"
                />
              </div>
            </div>

            {/* Accent Color */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Team Accent Color
                </span>
                <span className="text-xs font-mono text-slate-400">{primaryColor.toUpperCase()}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {TEAM_COLORS.map((c) => {
                  const active = primaryColor.toLowerCase() === c.toLowerCase();
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setPrimaryColor(c)}
                      className={`w-8 h-8 rounded-lg flex items-center justify-center transition transform ${
                        active
                          ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-slate-950'
                          : 'hover:scale-105 opacity-85 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: c }}
                    >
                      {active && <Check className="w-4 h-4 text-slate-950 stroke-[3]" />}
                    </button>
                  );
                })}
                <label
                  className="relative w-8 h-8 rounded-lg border border-slate-600 bg-slate-800 flex items-center justify-center cursor-pointer hover:border-slate-400"
                  title="Custom hex color"
                >
                  <Sparkles className="w-3.5 h-3.5 text-slate-300" />
                  <input
                    type="color"
                    value={primaryColor}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                    className="absolute inset-0 opacity-0 cursor-pointer"
                  />
                </label>
              </div>
            </div>

            {/* Logo Picker */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Mascot Badge or Custom Logo Upload
                </span>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-amber-300 transition disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {uploading ? 'Uploading…' : 'Upload Image'}
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadLogo}
                  className="hidden"
                />
              </div>

              <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                {PRESET_BADGES.map((emoji) => {
                  const selected = logoMode === 'badge' && presetBadge === emoji;
                  return (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => {
                        setPresetBadge(emoji);
                        setLogoMode('badge');
                        setUploadMsg('');
                      }}
                      className={`h-11 rounded-xl border text-2xl flex items-center justify-center transition active:scale-95 ${
                        selected
                          ? 'bg-slate-800 border-white shadow-lg ring-1 ring-white/40'
                          : 'bg-slate-950/70 border-slate-800 hover:border-slate-600'
                      }`}
                    >
                      <span>{emoji}</span>
                    </button>
                  );
                })}
              </div>

              {logoUrl && (
                <button
                  type="button"
                  onClick={() => setLogoMode('upload')}
                  className={`w-full flex items-center gap-3 p-2.5 rounded-xl border text-left transition ${
                    logoMode === 'upload'
                      ? 'bg-amber-500/10 border-amber-400/70'
                      : 'bg-slate-950/60 border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <img
                    src={logoUrl}
                    alt="Uploaded franchise logo"
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-lg object-cover border border-slate-600"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-bold text-white">Custom Uploaded Logo</div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {logoMode === 'upload' ? 'Active logo' : 'Click to use this logo'}
                    </div>
                  </div>
                  {logoMode === 'upload' && (
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300">
                      Selected
                    </span>
                  )}
                </button>
              )}

              {uploadMsg && <p className="text-xs text-emerald-400 font-medium">{uploadMsg}</p>}
            </div>

            {/* Motto & Home Ground */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1.5">
                  <Quote className="w-3 h-3" /> Fun Motto
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={motto}
                  onChange={(e) => setMotto(e.target.value)}
                  placeholder="e.g. Play Bold, Bid Bolder"
                  className="w-full bg-slate-950/90 border border-slate-700 focus:border-amber-400 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none transition"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1.5">
                  <MapPin className="w-3 h-3" /> Home Ground
                </label>
                <input
                  type="text"
                  maxLength={48}
                  value={homeGround}
                  onChange={(e) => setHomeGround(e.target.value)}
                  placeholder="e.g. The Fortress"
                  className="w-full bg-slate-950/90 border border-slate-700 focus:border-amber-400 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none transition"
                />
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2 text-xs text-rose-200 bg-rose-950/60 border border-rose-500/40 rounded-xl p-3">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                <span>{error}</span>
              </div>
            )}

            {success && (
              <div className="text-xs text-emerald-200 bg-emerald-950/60 border border-emerald-500/40 rounded-xl p-3 font-semibold">
                {success}
              </div>
            )}

            <button
              type="submit"
              disabled={saving || uploading}
              className="w-full py-3.5 px-5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-display text-lg font-bold uppercase tracking-wider shadow-lg shadow-amber-500/20 active:scale-95 transition disabled:opacity-50"
            >
              {saving
                ? 'Saving Franchise…'
                : isEditing
                ? 'Save Franchise Changes'
                : 'Save & Enter Auction Arena'}
            </button>
          </form>

          {/* Right: Live Identity Card + Trophy Cabinet */}
          <div className="lg:col-span-5 space-y-5">
            <div
              className="relative overflow-hidden rounded-3xl border bg-slate-900/90 p-6 shadow-2xl"
              style={{
                borderColor: `${primaryColor}80`,
                boxShadow: `0 0 40px ${primaryColor}20`
              }}
            >
              <div
                className="absolute inset-x-0 top-0 h-24 opacity-25 pointer-events-none"
                style={{
                  background: `radial-gradient(circle at top right, ${primaryColor}, transparent 70%)`
                }}
              />
              <div className="relative flex items-center gap-4">
                <div
                  className="w-20 h-20 rounded-2xl border-2 bg-slate-950/90 flex items-center justify-center overflow-hidden shrink-0 shadow-xl"
                  style={{ borderColor: primaryColor }}
                >
                  {logoMode === 'upload' && logoUrl ? (
                    <img
                      src={logoUrl}
                      alt="Franchise preview"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-4xl select-none">{presetBadge}</span>
                  )}
                </div>
                <div className="min-w-0">
                  <div
                    className="inline-block px-2 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase tracking-widest mb-1"
                    style={{ backgroundColor: `${primaryColor}28`, color: primaryColor }}
                  >
                    {shortCode || 'TAG'}
                  </div>
                  <h3 className="font-display text-2xl font-bold text-white uppercase truncate">
                    {name.trim() || 'Your Franchise'}
                  </h3>
                  <p className="text-xs text-slate-400 truncate">
                    {homeGround.trim() || 'Home ground not set'}
                  </p>
                </div>
              </div>

              <div className="relative mt-5 pt-4 border-t border-slate-800/80">
                <p className="text-xs italic text-slate-300">
                  “{motto.trim() || 'Every auction night is a new dynasty.'}”
                </p>
                <p className="text-[11px] text-slate-500 mt-1.5">Owner: {displayName}</p>
              </div>
            </div>

            {/* Trophy Cabinet & Career Record */}
            <div className="bg-slate-900/75 border border-slate-800 rounded-3xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-widest text-amber-300 flex items-center gap-2">
                  <Trophy className="w-4 h-4" />
                  Trophy Cabinet &amp; Record
                </h3>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  All-Time
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3">
                  <div className="font-display text-2xl font-bold text-amber-400 tabular-nums">
                    {legacy?.total_titles ?? 0}
                  </div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Titles
                  </div>
                </div>
                <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3">
                  <div className="font-display text-2xl font-bold text-emerald-400 tabular-nums">
                    {legacy?.total_wins ?? 0}
                  </div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Wins
                  </div>
                </div>
                <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3">
                  <div className="font-display text-2xl font-bold text-rose-400 tabular-nums">
                    {legacy?.total_losses ?? 0}
                  </div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Losses
                  </div>
                </div>
              </div>

              {legacy?.trophies?.length > 0 ? (
                <div className="space-y-2">
                  {legacy.trophies.slice(0, 6).map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between text-xs bg-amber-950/30 border border-amber-500/35 rounded-xl px-3 py-2.5"
                    >
                      <span className="font-semibold text-amber-200 flex items-center gap-2 truncate">
                        <Trophy className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span className="truncate">{t.tournament_name || t.title || 'Champion'}</span>
                      </span>
                      <span className="text-amber-300 font-mono font-bold shrink-0 ml-2">
                        S{t.season_number || t.season || 1}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500 text-center py-1">
                  Win tournaments in future seasons to fill your cabinet!
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
