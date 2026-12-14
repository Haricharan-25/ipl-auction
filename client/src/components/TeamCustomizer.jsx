import React, { useRef, useState } from 'react';
import { Upload, Check, Sparkles } from 'lucide-react';
import { CREST_IDS, CREST_NAMES, SvgCrest, TeamLogo } from './TeamCrests';
import { TEAM_COLORS } from '../utils/formatters';
import { compressLogoImage } from '../utils/imageCompress';

export function TeamCustomizer({
  teamName,
  setTeamName,
  color,
  setColor,
  logo,
  setLogo,
  compact = false
}) {
  const fileRef = useRef(null);
  const [uploadInfo, setUploadInfo] = useState('');
  const [uploadError, setUploadError] = useState('');

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    setUploadInfo('Compressing to 128×128px…');
    try {
      const { dataUrl, kb } = await compressLogoImage(file);
      setLogo({ type: 'upload', value: dataUrl });
      setUploadInfo(`Ready (${kb} KB, 128×128px)`);
    } catch (err) {
      setUploadError(err.message || 'Failed to process image.');
      setUploadInfo('');
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-4">
      {/* Live Preview + Name */}
      <div className="flex items-center gap-3.5 bg-slate-900/70 border border-slate-700/60 rounded-xl p-3">
        <TeamLogo logo={logo} color={color} size="lg" />
        <div className="flex-1 min-w-0">
          <label className="block text-[11px] uppercase tracking-wider text-slate-400 font-semibold mb-1">
            Franchise Name
          </label>
          <input
            type="text"
            maxLength={24}
            value={teamName}
            onChange={(e) => setTeamName(e.target.value)}
            placeholder="e.g. Mumbai Mavericks"
            className="w-full bg-slate-950/90 border border-slate-700 focus:border-amber-400 rounded-lg px-3 py-1.5 text-sm font-semibold text-white outline-none transition"
          />
        </div>
      </div>

      {/* Primary Theme Color */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Team Primary Color
          </span>
          <span className="text-xs font-mono text-slate-400">{color.toUpperCase()}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {TEAM_COLORS.map((c) => {
            const active = color.toLowerCase() === c.toLowerCase();
            return (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                className={`w-8 h-8 rounded-lg flex items-center justify-center transition transform ${
                  active ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-slate-950' : 'hover:scale-105 opacity-85 hover:opacity-100'
                }`}
                style={{ backgroundColor: c }}
                title={c}
              >
                {active && <Check className="w-4 h-4 text-slate-950 stroke-[3]" />}
              </button>
            );
          })}
          <label className="relative w-8 h-8 rounded-lg border border-slate-600 bg-slate-800 flex items-center justify-center cursor-pointer hover:border-slate-400" title="Custom hex color">
            <Sparkles className="w-3.5 h-3.5 text-slate-300" />
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="absolute inset-0 opacity-0 cursor-pointer"
            />
          </label>
        </div>
      </div>

      {/* Logo Picker: 8 Built-in Crests OR Custom Upload */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Team Crest or Custom Logo
          </span>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-amber-300 transition"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Image
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>

        <div className={`grid ${compact ? 'grid-cols-4' : 'grid-cols-4 sm:grid-cols-8'} gap-2`}>
          {CREST_IDS.map((id) => {
            const selected = logo?.type === 'svg' && logo?.value === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setLogo({ type: 'svg', value: id });
                  setUploadInfo('');
                  setUploadError('');
                }}
                title={CREST_NAMES[id]}
                className={`p-2 rounded-xl border flex flex-col items-center justify-center transition ${
                  selected
                    ? 'bg-slate-800/90 border-white shadow-lg'
                    : 'bg-slate-900/60 border-slate-800 hover:border-slate-600'
                }`}
              >
                <SvgCrest crestId={id} color={color} className="w-7 h-7" />
              </button>
            );
          })}
        </div>

        {uploadInfo && (
          <p className="text-xs text-emerald-400 mt-1.5 font-medium">{uploadInfo}</p>
        )}
        {uploadError && (
          <p className="text-xs text-rose-400 mt-1.5 font-medium">{uploadError}</p>
        )}
      </div>
    </div>
  );
}
