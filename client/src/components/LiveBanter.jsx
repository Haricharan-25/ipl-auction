import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send } from 'lucide-react';
import { TeamLogo } from './TeamCrests';

const TAUNT_PILLS = [
  { emoji: '🔥', text: '🔥 Bidding War!' },
  { emoji: '💸', text: '💸 Overpaid!' },
  { emoji: '🤫', text: '🤫 Steal!' },
  { emoji: '💀', text: '💀 RIP Purse' },
  { emoji: '😂', text: '😂 Stop Bidding' }
];

const QUICK_EMOJIS = ['🔥', '💸', '😂', '💀', '👏', '🤫'];

export function LiveBanter({ banterFeed = [], onSendBanter, onSendReaction }) {
  const [text, setText] = useState('');
  const feedRef = useRef(null);

  useEffect(() => {
    if (feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [banterFeed.length]);

  const handleTauntClick = (pill) => {
    onSendBanter(pill.text, true);
    onSendReaction(pill.emoji);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    onSendBanter(trimmed, false);
    setText('');
  };

  return (
    <div className="bg-slate-900/80 backdrop-blur-xl border border-slate-700/70 rounded-3xl p-4 sm:p-5 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-lg font-bold uppercase tracking-wider text-white flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-amber-400" />
          Live Banter
        </h3>

        {/* Quick Floating Emoji Triggers */}
        <div className="flex items-center gap-1">
          {QUICK_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onSendReaction(emoji)}
              title={`React ${emoji}`}
              className="w-7 h-7 rounded-lg bg-slate-950/80 hover:bg-slate-800 border border-slate-800 hover:border-slate-600 text-sm flex items-center justify-center transition transform active:scale-90"
            >
              {emoji}
            </button>
          ))}
        </div>
      </div>

      {/* 1-Click IPL Taunt Pills */}
      <div className="flex flex-wrap gap-1.5">
        {TAUNT_PILLS.map((pill) => (
          <button
            key={pill.text}
            type="button"
            onClick={() => handleTauntClick(pill)}
            className="px-2.5 py-1 rounded-full bg-slate-950/80 hover:bg-amber-500/20 border border-slate-700/80 hover:border-amber-400/60 text-[11px] font-semibold text-slate-200 hover:text-amber-200 transition transform active:scale-95"
          >
            {pill.text}
          </button>
        ))}
      </div>

      {/* Compact Auto-Scrolling Chat Feed */}
      <div
        ref={feedRef}
        className="max-h-40 min-h-[92px] overflow-y-auto space-y-1.5 pr-1"
      >
        {banterFeed.length === 0 ? (
          <div className="h-[88px] flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-2xl px-4 text-center">
            Drop a taunt or talk trash while the gavel ticks…
          </div>
        ) : (
          banterFeed.map((msg) => (
            <div
              key={msg.id}
              className={`flex items-start gap-2 px-2.5 py-1.5 rounded-xl border text-xs ${
                msg.isTaunt
                  ? 'bg-amber-500/10 border-amber-500/30'
                  : 'bg-slate-950/65 border-slate-800/80'
              }`}
            >
              {msg.teamLogo ? (
                <TeamLogo logo={msg.teamLogo} color={msg.teamColor} size="xs" className="w-5 h-5 mt-0.5" />
              ) : (
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0 mt-1"
                  style={{ backgroundColor: msg.teamColor }}
                />
              )}
              <div className="min-w-0 leading-snug">
                <span className="font-bold mr-1.5" style={{ color: msg.teamColor }}>
                  {msg.teamName}:
                </span>
                <span className={msg.isTaunt ? 'font-semibold text-amber-100' : 'text-slate-200'}>
                  {msg.text}
                </span>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Quick Input Row */}
      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <input
          type="text"
          maxLength={120}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Talk trash..."
          className="flex-1 min-w-0 bg-slate-950/90 border border-slate-700 focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none transition"
        />
        <button
          type="submit"
          disabled={!text.trim()}
          aria-label="Send banter"
          className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1 transition disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          Send
        </button>
      </form>
    </div>
  );
}
