import React, { memo, useEffect, useRef, useState } from 'react';
import {
  Download,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  BeatGrid,
  GeneratedVariation,
  Stage3DConfig,
  VideoQualityPreset,
} from '../types/studio';
import { LiveAudioSpectrum } from '../utils/audioEngine';
import { RenderContextAssets, renderCompositeFrame } from '../utils/compositor';
import { LUT_PRESETS } from '../utils/luts';
import {
  exitNativeFullscreen,
  getNativeFullscreenElement,
  requestNativeFullscreen,
} from '../utils/fullscreen';

interface ResultsGalleryProps {
  variations: GeneratedVariation[];
  activeAudioUrl: string | null;
  beatGrid: BeatGrid;
  renderAssetsRef: React.MutableRefObject<RenderContextAssets>;
  spectrumRef: React.MutableRefObject<LiveAudioSpectrum>;
  stage3DConfig: Stage3DConfig;
  onEditVariation: (variation: GeneratedVariation) => void;
  onRegenerateReels: () => void;
  isRegeneratingReels?: boolean;
  onExportVariation: (
    variation: GeneratedVariation,
    quality: VideoQualityPreset
  ) => Promise<void>;
  exportingId: string | null;
  exportProgress: number;
}

interface ResultCardProps {
  variation: GeneratedVariation;
  cardIndex: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onFullscreen: () => void;
  onEdit: () => void;
  quality: VideoQualityPreset;
  onDownload: () => void;
  isExportingThis: boolean;
  exportProgress: number;
  renderAssetsRef: React.MutableRefObject<RenderContextAssets>;
  spectrumRef: React.MutableRefObject<LiveAudioSpectrum>;
  beatGrid: BeatGrid;
  stage3DConfig: Stage3DConfig;
  audioRef: React.RefObject<HTMLAudioElement | null>;
}

const ResultCard: React.FC<ResultCardProps> = memo(
  ({
    variation,
    cardIndex,
    isPlaying,
    onTogglePlay,
    onFullscreen,
    onEdit,
    quality,
    onDownload,
    isExportingThis,
    exportProgress,
    renderAssetsRef,
    spectrumRef,
    beatGrid,
    stage3DConfig,
    audioRef,
  }) => {
    const cardRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [inView, setInView] = useState(cardIndex < 4);
    const w = variation.aspectRatio === '9:16' ? 270 : 480;
    const h = variation.aspectRatio === '9:16' ? 480 : 270;

    useEffect(() => {
      const el = cardRef.current;
      if (!el || typeof IntersectionObserver === 'undefined') {
        setInView(true);
        return;
      }
      const obs = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            setInView(true);
            obs.disconnect();
          }
        },
        { rootMargin: '240px' }
      );
      obs.observe(el);
      return () => obs.disconnect();
    }, []);

    useEffect(() => {
      if (!inView && !isPlaying) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const slicedBeatGrid = {
        ...beatGrid,
        durationSec: variation.durationSec,
        beatsSec: beatGrid.beatsSec
          .filter((b) => b >= variation.startSec && b <= variation.endSec)
          .map((b) => Number((b - variation.startSec).toFixed(3))),
      };

      const drawAt = (tRel: number) => {
        renderCompositeFrame(
          ctx,
          w,
          h,
          tRel,
          {
            title: variation.title,
            aspectRatio: variation.aspectRatio,
            lutId: variation.lutId,
            lutIntensity: variation.lutIntensity,
            filmGrain: variation.filmGrain,
            beatShake: variation.beatShake,
            audioAssetId: null,
            clips: variation.clips,
            lyrics: variation.lyrics,
            lyricStyle: variation.lyricStyle,
            beatGrid: slicedBeatGrid,
            stage3D: stage3DConfig,
            directorSummary: null,
          },
          renderAssetsRef.current,
          spectrumRef.current
        );
      };

      if (!isPlaying) {
        // Stagger static thumbnail draws across animation frames so 20 cards render with zero hitch
        const delayMs = (cardIndex % 6) * 18;
        const timer = window.setTimeout(() => {
          drawAt(Math.min(1.2, variation.durationSec * 0.25));
        }, delayMs);
        return () => window.clearTimeout(timer);
      }

      let rafId = 0;
      const loop = () => {
        const audio = audioRef.current;
        const tRel = audio ? Math.max(0, audio.currentTime - variation.startSec) : 0;
        drawAt(tRel);
        rafId = requestAnimationFrame(loop);
      };
      rafId = requestAnimationFrame(loop);
      return () => cancelAnimationFrame(rafId);
    }, [
      audioRef,
      beatGrid,
      cardIndex,
      h,
      inView,
      isPlaying,
      renderAssetsRef,
      spectrumRef,
      stage3DConfig,
      variation,
      w,
    ]);

    const lutName = LUT_PRESETS[variation.lutId]?.name ?? 'Original';

    return (
      <div
        ref={cardRef}
        className="rounded-xl bg-[#13161D] border border-white/10 overflow-hidden flex flex-col"
      >
        {/* Live Playable Preview Frame */}
        <div
          className={`relative bg-black flex items-center justify-center ${
            variation.aspectRatio === '9:16' ? 'aspect-[9/14]' : 'aspect-video'
          }`}
        >
          <canvas ref={canvasRef} width={w} height={h} className="w-full h-full object-cover" />

          <button
            type="button"
            onClick={onFullscreen}
            title="Watch in Full Screen"
            aria-label="Watch in Full Screen"
            className="absolute top-2.5 right-2.5 inline-flex items-center justify-center w-9 h-9 sm:w-8 sm:h-8 touch-comfortable rounded-lg bg-black/75 hover:bg-black text-zinc-100 hover:text-amber-300 border border-white/15 transition-colors"
          >
            <Maximize2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 px-3.5 min-h-[42px] sm:min-h-0 sm:py-1.5 touch-comfortable rounded-lg bg-black/80 hover:bg-black text-white text-xs font-medium border border-white/15 transition-colors"
          >
            {isPlaying ? (
              <>
                <Pause className="w-3.5 h-3.5 text-amber-400" /> Pause
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 text-amber-400" /> Preview
              </>
            )}
          </button>

          <span className="absolute bottom-3 right-3 px-2 py-1 rounded bg-black/75 text-[11px] font-mono-tabular text-zinc-200 border border-white/10">
            {variation.durationSec.toFixed(0)}s
          </span>
        </div>

        {/* Metadata & Actions */}
        <div className="p-3.5 space-y-3 flex-1 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white truncate">{variation.title}</h3>
            <p className="text-xs text-zinc-400 mt-1 font-mono-tabular">
              {variation.startSec.toFixed(0)}s–{variation.endSec.toFixed(0)}s · {variation.clips.length}{' '}
              cuts · {lutName}
            </p>
            <p className="text-[11px] text-zinc-500 mt-1 line-clamp-2">{variation.directorNotes}</p>
          </div>

          <div className="flex items-center gap-2 pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={onEdit}
              className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-0 sm:py-2 px-2.5 rounded-lg bg-[#1B1F29] hover:bg-[#252B3B] border border-white/10 text-xs font-medium text-zinc-200 transition-colors whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
              Edit &amp; Sync
            </button>

            <button
              type="button"
              onClick={onDownload}
              disabled={isExportingThis}
              className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-0 sm:py-2 px-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              {isExportingThis
                ? `${Math.round(exportProgress * 100)}%`
                : `Download ${quality}`}
            </button>
          </div>
        </div>
      </div>
    );
  }
);
ResultCard.displayName = 'ResultCard';

export const ResultsGallery: React.FC<ResultsGalleryProps> = ({
  variations,
  activeAudioUrl,
  beatGrid,
  renderAssetsRef,
  spectrumRef,
  stage3DConfig,
  onEditVariation,
  onRegenerateReels,
  isRegeneratingReels = false,
  onExportVariation,
  exportingId,
  exportProgress,
}) => {
  const [filterKind, setFilterKind] = useState<'reel' | 'full'>('reel');
  const [quality, setQuality] = useState<VideoQualityPreset>('1080p');
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [fullscreenVar, setFullscreenVar] = useState<GeneratedVariation | null>(null);
  const [fsRelTime, setFsRelTime] = useState(0);

  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const fsContainerRef = useRef<HTMLDivElement | null>(null);
  const fsCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const playingVarRef = useRef<GeneratedVariation | null>(null);
  const loadedAudioUrlRef = useRef<string | null>(null);

  const reelItems = variations.filter((v) => v.kind === 'reel');
  const fullItems = variations.filter((v) => v.kind === 'full');

  // Auto-switch tab if user just generated full videos and reels are empty
  useEffect(() => {
    if (reelItems.length === 0 && fullItems.length > 0) setFilterKind('full');
    else if (reelItems.length > 0 && fullItems.length === 0) setFilterKind('reel');
  }, [reelItems.length, fullItems.length]);

  useEffect(() => {
    const audio = previewAudioRef.current;
    if (audio && loadedAudioUrlRef.current !== activeAudioUrl) {
      audio.pause();
      playingVarRef.current = null;
      setPlayingId(null);
      loadedAudioUrlRef.current = activeAudioUrl;
      if (activeAudioUrl) {
        audio.src = activeAudioUrl;
      } else {
        audio.removeAttribute('src');
      }
    }
  }, [activeAudioUrl]);

  // Run preview video-sync loop ONLY when a Reel card is actively playing (0 CPU when idle)
  useEffect(() => {
    if (!playingId) {
      renderAssetsRef.current.videos.forEach((vid) => {
        if (!vid.paused) {
          try {
            vid.pause();
          } catch {
            // ignore
          }
        }
      });
      return;
    }

    let rafId = 0;
    const tick = () => {
      const activeVar = playingVarRef.current;
      const audio = previewAudioRef.current;
      if (activeVar && audio && !audio.paused) {
        const tRel = Math.max(0, audio.currentTime - activeVar.startSec);

        // Sync active video elements cleanly without 4K seeking thrash
        const clip = activeVar.clips.find((c) => tRel >= c.startSec && tRel < c.endSec);
        renderAssetsRef.current.videos.forEach((vid, id) => {
          if (clip && clip.assetId === id) {
            const target =
              (clip.trimStartSec + (tRel - clip.startSec)) % Math.max(0.5, vid.duration || 10);
            if (!vid.seeking && Math.abs(vid.currentTime - target) > 0.45) {
              vid.currentTime = target;
            }
            if (vid.paused) void vid.play().catch(() => {});
          } else if (!vid.paused) {
            vid.pause();
          }
        });

        if (audio.currentTime >= activeVar.endSec || audio.ended) {
          audio.pause();
          playingVarRef.current = null;
          setPlayingId(null);
          return;
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playingId, renderAssetsRef]);

  const togglePlayCard = async (variation: GeneratedVariation) => {
    const audio = previewAudioRef.current;
    if (!audio || !activeAudioUrl) return;

    if (playingId === variation.id) {
      audio.pause();
      playingVarRef.current = null;
      setPlayingId(null);
      return;
    }

    if (loadedAudioUrlRef.current !== activeAudioUrl) {
      audio.src = activeAudioUrl;
      loadedAudioUrlRef.current = activeAudioUrl;
    }
    audio.currentTime = variation.startSec;
    playingVarRef.current = variation;
    setPlayingId(variation.id);
    await audio.play().catch(() => {});
  };

  const openFullscreenVariation = async (variation: GeneratedVariation) => {
    setFullscreenVar(variation);
    setFsRelTime(0);
    const audio = previewAudioRef.current;
    if (audio && activeAudioUrl) {
      if (loadedAudioUrlRef.current !== activeAudioUrl) {
        audio.src = activeAudioUrl;
        loadedAudioUrlRef.current = activeAudioUrl;
      }
      audio.currentTime = variation.startSec;
      playingVarRef.current = variation;
      setPlayingId(variation.id);
      await audio.play().catch(() => {});
    }
    window.setTimeout(() => {
      if (fsContainerRef.current) {
        void requestNativeFullscreen(fsContainerRef.current);
      }
    }, 30);
  };

  const closeFullscreenVariation = async () => {
    setFullscreenVar(null);
    if (getNativeFullscreenElement()) {
      await exitNativeFullscreen();
    }
  };

  useEffect(() => {
    if (!fullscreenVar) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        void closeFullscreenVariation();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreenVar]);

  // Render crisp full-screen canvas synced to preview audio
  useEffect(() => {
    if (!fullscreenVar) return;
    const canvas = fsCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = fullscreenVar.aspectRatio === '9:16' ? 540 : 960;
    const h = fullscreenVar.aspectRatio === '9:16' ? 960 : 540;
    const slicedBeatGrid = {
      ...beatGrid,
      durationSec: fullscreenVar.durationSec,
      beatsSec: beatGrid.beatsSec
        .filter((b) => b >= fullscreenVar.startSec && b <= fullscreenVar.endSec)
        .map((b) => Number((b - fullscreenVar.startSec).toFixed(3))),
    };

    const drawFrame = (tRel: number) => {
      renderCompositeFrame(
        ctx,
        w,
        h,
        tRel,
        {
          title: fullscreenVar.title,
          aspectRatio: fullscreenVar.aspectRatio,
          lutId: fullscreenVar.lutId,
          lutIntensity: fullscreenVar.lutIntensity,
          filmGrain: fullscreenVar.filmGrain,
          beatShake: fullscreenVar.beatShake,
          audioAssetId: null,
          clips: fullscreenVar.clips,
          lyrics: fullscreenVar.lyrics,
          lyricStyle: fullscreenVar.lyricStyle,
          beatGrid: slicedBeatGrid,
          stage3D: stage3DConfig,
          directorSummary: null,
        },
        renderAssetsRef.current,
        spectrumRef.current
      );
    };

    const isActivelyPlaying = playingId === fullscreenVar.id;
    if (!isActivelyPlaying) {
      drawFrame(fsRelTime);
      return;
    }

    let rafId = 0;
    let lastUi = 0;
    const loop = () => {
      const audio = previewAudioRef.current;
      const tRel = audio
        ? Math.max(0, Math.min(fullscreenVar.durationSec, audio.currentTime - fullscreenVar.startSec))
        : fsRelTime;
      drawFrame(tRel);
      const now = performance.now();
      if (now - lastUi >= 80) {
        lastUi = now;
        setFsRelTime(tRel);
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [beatGrid, fsRelTime, fullscreenVar, playingId, renderAssetsRef, spectrumRef, stage3DConfig]);

  if (variations.length === 0) return null;

  const visibleList = filterKind === 'reel' ? reelItems : fullItems;

  return (
    <section className="max-w-[1260px] mx-auto w-full px-3.5 sm:px-6 pb-16 pt-2 space-y-5">
      <audio ref={previewAudioRef} className="hidden" crossOrigin="anonymous" />

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-t border-white/10 pt-6">
        <div>
          <h2 className="font-display text-xl font-bold text-white">Generated Video Results</h2>
          <p className="text-xs text-zinc-400 mt-1">
            Preview any cut, fine-tune lyric sync or transitions, or click{' '}
            <strong className="text-amber-300">Regenerate</strong> to shuffle 20 brand-new Reel
            formats anytime.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3 w-full lg:w-auto">
          {/* Auto-appearing Regenerate 20 Reels CTA whenever 20 Reel outputs exist */}
          {reelItems.length > 0 && (
            <button
              type="button"
              onClick={() => {
                previewAudioRef.current?.pause();
                playingVarRef.current = null;
                setPlayingId(null);
                onRegenerateReels();
              }}
              disabled={isRegeneratingReels}
              className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[44px] sm:min-h-0 sm:py-2 rounded-xl sm:rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-zinc-950 text-xs font-bold transition-colors whitespace-nowrap shadow-sm"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isRegeneratingReels ? 'animate-spin' : ''}`}
              />
              {isRegeneratingReels ? 'Regenerating...' : 'Regenerate 20 Reels'}
            </button>
          )}

          {/* Batch Filter Tabs */}
          <div className="grid grid-cols-2 sm:flex items-center gap-1 p-1 rounded-xl sm:rounded-lg bg-[#13161D] border border-white/10">
            <button
              type="button"
              onClick={() => setFilterKind('reel')}
              className={`min-h-[42px] sm:min-h-0 px-3 sm:py-1.5 rounded-lg sm:rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                filterKind === 'reel'
                  ? 'bg-amber-500 text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Highlight Reels ({reelItems.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterKind('full')}
              className={`min-h-[42px] sm:min-h-0 px-3 sm:py-1.5 rounded-lg sm:rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                filterKind === 'full'
                  ? 'bg-amber-500 text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Full Videos ({fullItems.length})
            </button>
          </div>

          {/* Output Video Quality Selector */}
          <div className="flex items-center justify-between sm:justify-start gap-2 bg-[#13161D] border border-white/10 rounded-xl sm:rounded-lg px-3 min-h-[44px] sm:min-h-0 sm:py-1.5">
            <span className="text-xs text-zinc-400 whitespace-nowrap">Output Quality</span>
            <select
              value={quality}
              onChange={(e) => setQuality(e.target.value as VideoQualityPreset)}
              className="bg-transparent text-xs font-semibold text-amber-400 focus:outline-none"
            >
              <option value="720p" className="bg-[#13161D] text-white">
                720p Fast (256k Audio)
              </option>
              <option value="1080p" className="bg-[#13161D] text-white">
                1080p Full HD (256k Audio)
              </option>
              <option value="4k" className="bg-[#13161D] text-white">
                4K Ultra Master (256k Audio)
              </option>
              <option value="prores" className="bg-[#13161D] text-white">
                High Fidelity (ProRes)
              </option>
              <option value="hevc" className="bg-[#13161D] text-white">
                Mobile Optimized (HEVC)
              </option>
            </select>
          </div>
        </div>
      </div>

      {visibleList.length === 0 ? (
        <div className="rounded-xl bg-[#13161D] border border-white/10 p-8 text-center text-sm text-zinc-400">
          No {filterKind === 'reel' ? 'Highlight Reels' : 'Full Lyrical Videos'} generated yet. Use
          the buttons above to build this batch.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {visibleList.map((item, idx) => (
            <ResultCard
              key={item.id}
              cardIndex={idx}
              variation={item}
              isPlaying={playingId === item.id}
              onTogglePlay={() => void togglePlayCard(item)}
              onFullscreen={() => void openFullscreenVariation(item)}
              onEdit={() => {
                if (playingId === item.id) {
                  previewAudioRef.current?.pause();
                  playingVarRef.current = null;
                  setPlayingId(null);
                }
                onEditVariation(item);
              }}
              quality={quality}
              onDownload={() => void onExportVariation(item, quality)}
              isExportingThis={exportingId === item.id}
              exportProgress={exportingId === item.id ? exportProgress : 0}
              renderAssetsRef={renderAssetsRef}
              spectrumRef={spectrumRef}
              beatGrid={beatGrid}
              stage3DConfig={stage3DConfig}
              audioRef={previewAudioRef}
            />
          ))}
        </div>
      )}

      {/* Full Screen Theater Preview Overlay (adaptive for mobile portrait, landscape & desktop mode) */}
      {fullscreenVar && (
        <div
          ref={fsContainerRef}
          className="fixed inset-0 z-[70] bg-black/95 flex flex-col justify-between w-screen h-[100dvh] overflow-hidden"
        >
          {/* Floating Top Header */}
          <div className="px-4 py-2.5 flex items-center justify-between gap-3 bg-gradient-to-b from-black/80 to-transparent shrink-0 z-10">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-white truncate">{fullscreenVar.title}</h3>
              <p className="text-[11px] text-zinc-400 font-mono-tabular">
                {fullscreenVar.aspectRatio} · {fullscreenVar.durationSec.toFixed(1)}s ·{' '}
                {LUT_PRESETS[fullscreenVar.lutId]?.name ?? 'Original'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const target = fullscreenVar;
                  void closeFullscreenVariation().then(() => onEditVariation(target));
                }}
                className="inline-flex items-center gap-1.5 px-3 min-h-[38px] touch-comfortable rounded-lg bg-[#1B1F29] hover:bg-[#252B3B] border border-white/15 text-xs font-medium text-white"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden sm:inline">Edit &amp; Sync</span>
              </button>
              <button
                type="button"
                onClick={() => void closeFullscreenVariation()}
                aria-label="Exit Full Screen"
                className="inline-flex items-center gap-1.5 px-3 min-h-[38px] touch-comfortable rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white"
              >
                <Minimize2 className="w-4 h-4 text-amber-400" />
                <span className="hidden sm:inline">Exit</span>
              </button>
            </div>
          </div>

          {/* Edge-to-Edge Centered Canvas */}
          <div className="flex-1 min-h-0 flex items-center justify-center p-2 sm:p-4">
            <canvas
              ref={fsCanvasRef}
              width={fullscreenVar.aspectRatio === '9:16' ? 540 : 960}
              height={fullscreenVar.aspectRatio === '9:16' ? 960 : 540}
              onClick={() => void togglePlayCard(fullscreenVar)}
              className={`max-w-full max-h-full w-auto h-auto rounded-xl shadow-2xl border border-white/10 cursor-pointer ${
                fullscreenVar.aspectRatio === '9:16' ? 'aspect-[9/16]' : 'aspect-video'
              }`}
            />
          </div>

          {/* Compact Bottom Transport Controls (Safe-area aware for mobile / landscape) */}
          <div className="px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-black/90 to-transparent flex flex-wrap items-center gap-3 shrink-0 z-10">
            <button
              type="button"
              onClick={() => void togglePlayCard(fullscreenVar)}
              className="inline-flex items-center gap-1.5 px-4 min-h-[42px] touch-comfortable rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold whitespace-nowrap"
            >
              {playingId === fullscreenVar.id ? (
                <>
                  <Pause className="w-4 h-4" /> Pause
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" /> Play
                </>
              )}
            </button>

            <input
              type="range"
              min={0}
              max={fullscreenVar.durationSec}
              step={0.05}
              value={fsRelTime}
              onChange={(e) => {
                const nextRel = Number(e.target.value);
                setFsRelTime(nextRel);
                const audio = previewAudioRef.current;
                if (audio) {
                  audio.currentTime = fullscreenVar.startSec + nextRel;
                }
              }}
              className="flex-1 min-w-[120px] accent-amber-500"
            />

            <span className="text-xs font-mono-tabular text-zinc-300 shrink-0">
              {fsRelTime.toFixed(1)}s / {fullscreenVar.durationSec.toFixed(1)}s
            </span>

            <button
              type="button"
              onClick={() => void onExportVariation(fullscreenVar, quality)}
              disabled={exportingId === fullscreenVar.id}
              className="inline-flex items-center gap-1.5 px-3.5 min-h-[42px] touch-comfortable rounded-lg bg-[#1B1F29] hover:bg-[#252B3B] border border-white/15 text-xs font-semibold text-white whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-amber-400" />
              {exportingId === fullscreenVar.id
                ? `${Math.round(exportProgress * 100)}%`
                : quality}
            </button>

            <button
              type="button"
              onClick={() => void closeFullscreenVariation()}
              aria-label="Close overlay"
              className="sm:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg bg-white/10 text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
