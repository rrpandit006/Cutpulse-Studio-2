import React, { useState } from 'react';
import { ArrowRight, ExternalLink, Search } from 'lucide-react';
import { TrendGroundingResult } from '../types/studio';

interface TrendBriefViewProps {
  onApplyIdeaToDirector: (idea: string) => void;
}

const PRESET_QUERIES = [
  'Trending Instagram Reels editing pacing and hooks for indie musicians',
  'YouTube Shorts music promo lyric video styles with high retention',
  'Fast beat-cut cinema movie clip Reels trends for hip-hop and electronic artists',
];

function safeExternalUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export const TrendBriefView: React.FC<TrendBriefViewProps> = ({ onApplyIdeaToDirector }) => {
  const [genreMood, setGenreMood] = useState('Alternative R&B / Nocturnal Electronic');
  const [query, setQuery] = useState(PRESET_QUERIES[0]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TrendGroundingResult | null>(null);

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/director/trends', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, genreMood }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Trend search failed.');
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Trend search failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#0B0D11] p-4 sm:p-6">
      <div className="max-w-[980px] mx-auto space-y-5 sm:space-y-6">
        <div className="border-b border-white/10 pb-4">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
            Reels &amp; Shorts Trend Brief
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1">
            Pull live web insights on short-form visual hooks, cut rhythms, and music promotion
            formats grounded in Google Search.
          </p>
        </div>

        <form
          onSubmit={handleSearch}
          className="rounded-xl bg-[#13161D] border border-white/10 p-4 sm:p-5 space-y-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4">
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">Artist Genre / Aesthetic</label>
              <input
                type="text"
                value={genreMood}
                onChange={(e) => setGenreMood(e.target.value)}
                placeholder="e.g., Indie synth-pop, melodic rap..."
                className="w-full rounded-lg bg-[#0B0D11] border border-white/10 px-3 min-h-[44px] sm:min-h-0 sm:py-2 text-sm sm:text-xs text-zinc-100 focus:outline-none focus:border-amber-500/60"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs text-zinc-400 mb-1.5">Research Question</label>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="flex-1 rounded-lg bg-[#0B0D11] border border-white/10 px-3 min-h-[44px] sm:min-h-0 sm:py-2 text-sm sm:text-xs text-zinc-100 focus:outline-none focus:border-amber-500/60"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[44px] sm:min-h-0 sm:py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-zinc-950 text-xs font-semibold whitespace-nowrap"
                >
                  <Search className="w-3.5 h-3.5" />
                  {loading ? 'Searching...' : 'Search Trends'}
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 pt-1">
            {PRESET_QUERIES.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setQuery(preset)}
                className="text-left text-xs text-zinc-400 hover:text-amber-300 bg-[#0B0D11] border border-white/10 rounded-lg sm:rounded-md px-3 py-2 sm:py-1.5 transition-colors"
              >
                {preset}
              </button>
            ))}
          </div>
        </form>

        {error && (
          <div className="rounded-xl bg-rose-950/40 border border-rose-500/30 p-4 text-xs text-rose-300">
            {error}
          </div>
        )}

        {result && (
          <div className="rounded-xl bg-[#13161D] border border-white/10 p-4 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
              <h2 className="text-sm font-semibold text-white">Live Grounded Strategy Brief</h2>
              <button
                type="button"
                onClick={() =>
                  onApplyIdeaToDirector(
                    `Apply these trend insights for ${genreMood}: ${result.markdown.slice(0, 420)}`
                  )
                }
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 min-h-[44px] sm:min-h-0 sm:py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold"
              >
                Send to AI Director <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap">
              {result.markdown}
            </div>

            {result.sources.length > 0 && (
              <div className="pt-4 border-t border-white/10 space-y-2">
                <h3 className="text-xs font-semibold text-zinc-400">Sources Cited</h3>
                <div className="flex flex-wrap gap-3">
                  {result.sources.map((src, i) => {
                    const safeHref = safeExternalUrl(src.uri);
                    if (!safeHref) return null;
                    return (
                      <a
                        key={i}
                        href={safeHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs text-amber-400 hover:text-amber-300 underline underline-offset-2 py-1"
                      >
                        <span className="truncate max-w-[260px]">{src.title}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
