import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Repeat,
  Save,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  BeatGrid,
  GeneratedVariation,
  LutId,
  LyricAnimation,
  LyricColorMode,
  LyricFontFamily,
  LyricPlacement,
  LyricStyleConfig,
  MediaAsset,
  MotionStyle,
  Stage3DConfig,
  TransitionType,
  VideoQualityPreset,
} from '../types/studio';
import { applyCueEditWithChain, deleteCueWithRipple, LiveAudioSpectrum } from '../utils/audioEngine';
import { RenderContextAssets, renderCompositeFrame } from '../utils/compositor';
import {
  exitNativeFullscreen,
  getNativeFullscreenElement,
  requestNativeFullscreen,
} from '../utils/fullscreen';
import { LUT_PRESETS } from '../utils/luts';
import { SampleAccuratePlayer } from '../utils/samplePlayer';

interface VariationEditorModalProps {
  variation: GeneratedVariation | null;
  onClose: () => void;
  onSaveVariation: (updated: GeneratedVariation) => void;
  availableVisualAssets: MediaAsset[];
  activeAudioUrl: string | null;
  beatGrid: BeatGrid;
  renderAssetsRef: React.MutableRefObject<RenderContextAssets>;
  spectrumRef: React.MutableRefObject<LiveAudioSpectrum>;
  stage3DConfig: Stage3DConfig;
  onExportVariation: (v: GeneratedVariation, quality: VideoQualityPreset) => Promise<void>;
  exportingId: string | null;
  exportProgress: number;
}

export const VariationEditorModal: React.FC<VariationEditorModalProps> = ({
  variation,
  onClose,
  onSaveVariation,
  availableVisualAssets,
  activeAudioUrl,
  beatGrid,
  renderAssetsRef,
  spectrumRef,
  stage3DConfig,
  onExportVariation,
  exportingId,
  exportProgress,
}) => {
  const [draft, setDraft] = useState<GeneratedVariation | null>(variation);
  const [activeTab, setActiveTab] = useState<'lyrics' | 'cuts' | 'look'>('lyrics');
  const [aiInstruction, setAiInstruction] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [quality, setQuality] = useState<VideoQualityPreset>('1080p');

  const [playing, setPlaying] = useState(false);
  const [relTime, setRelTime] = useState(0);
  const [focusedCueIdx, setFocusedCueIdx] = useState(0);
  const [autoPlayOnEdit, setAutoPlayOnEdit] = useState(true);
  const [loopLine, setLoopLine] = useState(false);
  const loopLineRef = useRef(false);
  loopLineRef.current = loopLine;
  const [autoShiftNextLines, setAutoShiftNextLines] = useState(true);
  const [activeSliceCueId, setActiveSliceCueId] = useState<string | null>(null);
  const [saveFlash, setSaveFlash] = useState(false);
  const [videoFullscreen, setVideoFullscreen] = useState(false);
  const [pendingOverlapConsent, setPendingOverlapConsent] = useState<{
    idx: number;
    mode: 'window' | 'duration';
    proposedStart: number;
    proposedEnd: number;
    overlapDelta: number;
  } | null>(null);

  const previewWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playerRef = useRef<SampleAccuratePlayer | null>(null);
  if (!playerRef.current) {
    playerRef.current = new SampleAccuratePlayer();
  }

  useEffect(() => {
    if (!videoFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setVideoFullscreen(false);
        if (getNativeFullscreenElement()) {
          void exitNativeFullscreen();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [videoFullscreen]);

  const togglePreviewFullscreen = async () => {
    if (videoFullscreen) {
      setVideoFullscreen(false);
      if (getNativeFullscreenElement()) {
        await exitNativeFullscreen();
      }
      return;
    }
    setVideoFullscreen(true);
    if (previewWrapRef.current) {
      await requestNativeFullscreen(previewWrapRef.current);
    }
  };

  useEffect(() => {
    return () => {
      playerRef.current?.dispose();
    };
  }, []);

  useEffect(() => {
    if (activeAudioUrl) {
      void playerRef.current?.loadUrl(activeAudioUrl);
    }
  }, [activeAudioUrl]);

  const prevVariationIdRef = useRef<string | null>(null);
  useEffect(() => {
    setDraft(variation);
    const nextId = variation?.id ?? null;
    if (prevVariationIdRef.current !== nextId) {
      prevVariationIdRef.current = nextId;
      playerRef.current?.pause(variation ? variation.startSec : 0);
      setPlaying(false);
      setRelTime(0);
      setFocusedCueIdx(0);
      setActiveSliceCueId(null);
      setPendingOverlapConsent(null);
      setAiError(null);
    }
  }, [variation]);

  const draftRef = useRef(draft);
  draftRef.current = draft;

  const drawFrameAt = useRef<(tRel: number) => void>(() => {});
  drawFrameAt.current = (tRel: number) => {
    const curDraft = draftRef.current;
    const canvas = canvasRef.current;
    if (!curDraft || !canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!ctx) return;

    const w = curDraft.aspectRatio === '9:16' ? 360 : 640;
    const h = curDraft.aspectRatio === '9:16' ? 640 : 360;

    renderCompositeFrame(
      ctx,
      w,
      h,
      tRel,
      {
        title: curDraft.title,
        aspectRatio: curDraft.aspectRatio,
        lutId: curDraft.lutId,
        lutIntensity: curDraft.lutIntensity,
        filmGrain: curDraft.filmGrain,
        beatShake: curDraft.beatShake,
        audioAssetId: null,
        clips: curDraft.clips,
        lyrics: curDraft.lyrics,
        lyricStyle: curDraft.lyricStyle,
        beatGrid: {
          ...beatGrid,
          durationSec: curDraft.durationSec,
          beatsSec: beatGrid.beatsSec
            .filter((b) => b >= curDraft.startSec && b <= curDraft.endSec)
            .map((b) => Number((b - curDraft.startSec).toFixed(3))),
        },
        stage3D: stage3DConfig,
        directorSummary: null,
      },
      renderAssetsRef.current,
      spectrumRef.current
    );
  };

  // Immediate redraw & video pause when stopped or scrubbed
  useEffect(() => {
    if (!playing) {
      renderAssetsRef.current.videos.forEach((vid) => {
        if (!vid.paused) vid.pause();
      });
      drawFrameAt.current(relTime);
    }
  }, [beatGrid, draft, playing, relTime, renderAssetsRef, spectrumRef, stage3DConfig]);

  // Direct rAF render loop synced to Web Audio PCM sample clock
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastUiUpdateMs = 0;

    const tick = () => {
      const player = playerRef.current;
      const curDraft = draftRef.current;
      if (player && curDraft && player.isPlaying()) {
        const t = Math.max(0, Math.min(curDraft.durationSec, player.getCurrentTime() - curDraft.startSec));

        const clip = curDraft.clips.find((c) => t >= c.startSec && t < c.endSec);
        renderAssetsRef.current.videos.forEach((vid, id) => {
          if (clip && clip.assetId === id) {
            const target =
              (clip.trimStartSec + (t - clip.startSec)) % Math.max(0.5, vid.duration || 10);
            if (!vid.seeking && Math.abs(vid.currentTime - target) > 0.45) {
              vid.currentTime = target;
            }
            if (vid.paused) void vid.play().catch(() => {});
          } else if (!vid.paused) {
            vid.pause();
          }
        });

        drawFrameAt.current(t);

        const now = performance.now();
        if (now - lastUiUpdateMs >= 65) {
          lastUiUpdateMs = now;
          setRelTime(t);
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, renderAssetsRef]);

  if (!draft) return null;

  const w = draft.aspectRatio === '9:16' ? 360 : 640;
  const h = draft.aspectRatio === '9:16' ? 640 : 360;

  const playLineSlice = async (startRel: number, endRel: number, cueId: string) => {
    const player = playerRef.current;
    if (!player || !activeAudioUrl) return;

    const clampedStart = Math.max(0, Math.min(Math.max(0, draft.durationSec - 0.35), startRel));
    const clampedEnd = Math.max(clampedStart + 0.35, Math.min(draft.durationSec, endRel));

    setActiveSliceCueId(cueId);
    setRelTime(clampedStart);
    setPlaying(true);

    const ok = await player.playRange(
      activeAudioUrl,
      draft.startSec + clampedStart,
      draft.startSec + clampedEnd,
      {
        loop: loopLineRef.current,
        onEnded: () => {
          setActiveSliceCueId(null);
          setPlaying(false);
          setRelTime(clampedStart);
        },
      }
    );
    if (!ok) {
      setActiveSliceCueId(null);
      setPlaying(false);
    }
  };

  const togglePlay = async (seekRel?: number) => {
    const player = playerRef.current;
    if (typeof seekRel === 'number') {
      const clamped = Math.max(0, Math.min(Math.max(0, draft.durationSec - 0.15), seekRel));
      setRelTime(clamped);
      if (!player || !activeAudioUrl) return;
      setActiveSliceCueId(null);
      setPlaying(true);
      const ok = await player.playRange(activeAudioUrl, draft.startSec + clamped, draft.endSec, {
        loop: false,
        onEnded: () => {
          setActiveSliceCueId(null);
          setPlaying(false);
          setRelTime(0);
        },
      });
      if (!ok) setPlaying(false);
      return;
    }
    if (!player || !activeAudioUrl) return;

    if (playing) {
      player.pause();
      setActiveSliceCueId(null);
      setPlaying(false);
      setRelTime(Math.max(0, player.getCurrentTime() - draft.startSec));
    } else {
      const startRel = relTime >= draft.durationSec - 0.2 ? 0 : Math.max(0, relTime);
      setActiveSliceCueId(null);
      setPlaying(true);
      const ok = await player.playRange(activeAudioUrl, draft.startSec + startRel, draft.endSec, {
        loop: false,
        onEnded: () => {
          setActiveSliceCueId(null);
          setPlaying(false);
          setRelTime(0);
        },
      });
      if (!ok) setPlaying(false);
    }
  };

  const commitChange = (next: GeneratedVariation) => {
    setDraft(next);
    onSaveVariation(next);
  };

  const handleAiEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiInstruction.trim()) return;
    setAiBusy(true);
    setAiError(null);
    try {
      const relBeats = beatGrid.beatsSec
        .filter((b) => b >= draft.startSec && b <= draft.endSec)
        .map((b) => Number((b - draft.startSec).toFixed(3)));

      const res = await fetch('/api/director/edit-variation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instruction: aiInstruction.trim(),
          variationTitle: draft.title,
          durationSec: draft.durationSec,
          bpm: beatGrid.bpm,
          beatsSec: relBeats,
          currentLutId: draft.lutId,
          clips: draft.clips,
          availableClips: availableVisualAssets.map((a) => ({
            id: a.id,
            name: a.name,
            type: a.type,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI variation edit failed.');

      const validIds = new Set(availableVisualAssets.map((a) => a.id));
      const fallbackId = availableVisualAssets[0]?.id || 'starter-neon-rain';
      const updatedClips =
        Array.isArray(data.cuts) && data.cuts.length > 0
          ? data.cuts.map((c: Record<string, unknown>, idx: number) => ({
              id: `ai-vclip-${Date.now()}-${idx}`,
              assetId: validIds.has(String(c.assetId)) ? String(c.assetId) : fallbackId,
              label: String(c.label || `Cut ${idx + 1}`),
              startSec: Number(c.startSec ?? 0),
              endSec: Number(c.endSec ?? draft.durationSec),
              trimStartSec: Number(c.trimStartSec ?? 0),
              transitionIn: (['cut', 'whip', 'flash', 'zoom', 'dissolve', 'beat-fade'].includes(
                String(c.transitionIn)
              )
                ? String(c.transitionIn)
                : 'cut') as TransitionType,
              motion: (['ken-burns', 'beat-punch', 'handheld', 'static'].includes(
                String(c.motion)
              )
                ? String(c.motion)
                : 'beat-punch') as MotionStyle,
              speed: 1,
            }))
          : draft.clips;

      commitChange({
        ...draft,
        lutId: (LUT_PRESETS[data.lutId as LutId] ? data.lutId : draft.lutId) as LutId,
        beatShake: typeof data.beatShake === 'number' ? data.beatShake : draft.beatShake,
        filmGrain: typeof data.filmGrain === 'number' ? data.filmGrain : draft.filmGrain,
        directorNotes: data.directorNotes || draft.directorNotes,
        clips: updatedClips,
      });
      setAiInstruction('');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI edit failed.');
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-0 sm:p-4">

      <div className="w-full max-w-[1060px] h-[100dvh] sm:h-auto sm:max-h-[95dvh] sm:rounded-2xl bg-[#13161D] border border-white/15 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="h-14 px-4 sm:px-5 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-white truncate">{draft.title}</h2>
            <p className="text-[11px] text-zinc-400 font-mono-tabular">
              {draft.startSec.toFixed(1)}s – {draft.endSec.toFixed(1)}s ({draft.durationSec.toFixed(1)}
              s) · {draft.aspectRatio}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void togglePreviewFullscreen()}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 min-h-[38px] sm:min-h-0 sm:py-1.5 touch-comfortable rounded-lg bg-[#1B1F29] hover:bg-[#252B3B] border border-white/10 text-xs font-medium text-zinc-200"
              title="Full Screen Video Preview"
            >
              <Maximize2 className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">Full Video</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setVideoFullscreen(false);
                if (getNativeFullscreenElement()) {
                  void exitNativeFullscreen();
                }
                playerRef.current?.pause(0);
                setPlaying(false);
                onClose();
              }}
              className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:p-1.5 touch-comfortable rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 flex items-center justify-center"
            >
              <X className="w-5 h-5 sm:w-4 sm:h-4" />
            </button>
          </div>
        </div>

        {/* Body (Scrollable cleanly on mobile portrait & short Mobile Desktop Mode landscape) */}
        <div className="flex-1 min-h-0 flex flex-col md:grid md:grid-cols-12 overflow-y-auto md:overflow-hidden">
          {/* Left Preview Player */}
          <div className="md:col-span-5 md:overflow-y-auto bg-[#090B10] p-4 sm:p-5 flex flex-col items-center justify-start md:justify-center gap-3 border-b md:border-b-0 md:border-r border-white/10 shrink-0">
            <div
              ref={previewWrapRef}
              className={
                videoFullscreen
                  ? 'fixed inset-0 z-[70] w-screen h-[100dvh] bg-black flex flex-col justify-between p-3 sm:p-5 overflow-hidden'
                  : 'w-full flex flex-col items-center gap-3'
              }
            >
              {videoFullscreen && (
                <div className="flex items-center justify-between gap-3 shrink-0">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-white truncate">{draft.title}</h3>
                    <p className="text-[11px] text-zinc-400 font-mono-tabular">
                      {draft.aspectRatio} · {draft.durationSec.toFixed(1)}s
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void togglePreviewFullscreen()}
                    className="inline-flex items-center gap-1.5 px-3 min-h-[40px] touch-comfortable rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white"
                  >
                    <Minimize2 className="w-4 h-4 text-amber-400" />
                    Exit Full Screen
                  </button>
                </div>
              )}

              <div
                className={
                  videoFullscreen
                    ? 'flex-1 min-h-0 w-full flex items-center justify-center py-2'
                    : `relative rounded-xl overflow-hidden bg-black border border-white/10 shadow-xl ${
                        draft.aspectRatio === '9:16'
                          ? 'h-[220px] sm:h-[280px] md:h-[min(360px,46dvh)] aspect-[9/16]'
                          : 'w-full max-h-[42dvh] aspect-video'
                      }`
                }
              >
                <canvas
                  ref={canvasRef}
                  width={w}
                  height={h}
                  onClick={() => void togglePlay()}
                  className={
                    videoFullscreen
                      ? `max-w-full max-h-full w-auto h-auto rounded-xl border border-white/10 cursor-pointer ${
                          draft.aspectRatio === '9:16' ? 'aspect-[9/16]' : 'aspect-video'
                        }`
                      : 'w-full h-full object-contain cursor-pointer'
                  }
                />
                {!videoFullscreen && (
                  <button
                    type="button"
                    onClick={() => void togglePreviewFullscreen()}
                    title="Full Screen Video"
                    aria-label="Full Screen Video"
                    className="absolute top-2 right-2 w-8 h-8 touch-comfortable rounded-lg bg-black/75 hover:bg-black text-zinc-100 hover:text-amber-300 border border-white/15 flex items-center justify-center"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div
                className={`w-full flex items-center gap-3 ${
                  videoFullscreen ? 'pb-[max(0.5rem,env(safe-area-inset-bottom))] shrink-0' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => void togglePlay()}
                  className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] sm:min-h-0 sm:py-1.5 touch-comfortable rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold whitespace-nowrap"
                >
                  {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {playing ? 'Pause' : 'Play'}
                </button>
                <input
                  type="range"
                  min={0}
                  max={draft.durationSec}
                  step={0.05}
                  value={relTime}
                  onChange={(e) => void togglePlay(Number(e.target.value))}
                  className="flex-1 accent-amber-500"
                />
                <span className="text-xs font-mono-tabular text-zinc-300 shrink-0">
                  {relTime.toFixed(1)}s
                </span>
              </div>
            </div>

            {/* AI Edit Form */}
            <form onSubmit={handleAiEdit} className="w-full space-y-2 pt-2 border-t border-white/10">
              <label className="text-[11px] font-medium text-zinc-400 block">
                AI Edit This Video (e.g., &ldquo;faster cuts on beats, switch to neon noir&rdquo;)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={aiInstruction}
                  onChange={(e) => setAiInstruction(e.target.value)}
                  placeholder="Describe change..."
                  className="flex-1 rounded-lg bg-[#13161D] border border-white/10 px-3 min-h-[44px] sm:min-h-0 sm:py-2 touch-comfortable text-sm sm:text-xs text-white focus:outline-none focus:border-amber-500/60"
                />
                <button
                  type="submit"
                  disabled={aiBusy}
                  className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] sm:min-h-0 sm:py-2 touch-comfortable rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-zinc-950 text-xs font-semibold whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {aiBusy ? 'Applying...' : 'AI Edit'}
                </button>
              </div>
              {aiError && <p className="text-xs text-rose-400">{aiError}</p>}
            </form>
          </div>

          {/* Right Controls: Lyrics Overseer / Cuts / Look */}
          <div className="md:col-span-7 flex flex-col md:min-h-0">
            <div className="px-4 sm:px-5 pt-3 border-b border-white/10 flex items-center gap-4 sm:gap-5 overflow-x-auto shrink-0">
              {(
                [
                  { id: 'lyrics', label: `Oversee Lyrics Sync (${draft.lyrics.length})` },
                  { id: 'cuts', label: `Cuts & Transitions (${draft.clips.length})` },
                  { id: 'look', label: 'Color & Motion' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`pb-2.5 min-h-[40px] sm:min-h-0 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                    activeTab === tab.id
                      ? 'border-amber-500 text-white'
                      : 'border-transparent text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex-1 md:overflow-y-auto p-4 sm:p-5 space-y-3">
              {activeTab === 'lyrics' && (() => {
                const applyMoveWindowDelta = (idx: number, deltaSec: number) => {
                  const cue = draft.lyrics[idx];
                  if (!cue) return;
                  setPendingOverlapConsent(null);
                  setFocusedCueIdx(idx);
                  const dur = Math.max(0.4, cue.endSec - cue.startSec);
                  const minStart = idx > 0 ? Math.max(0, draft.lyrics[idx - 1].startSec + 0.35) : 0;
                  const proposedStart = Number(
                    Math.max(minStart, Math.min(draft.durationSec - dur, cue.startSec + deltaSec)).toFixed(2)
                  );
                  const proposedEnd = Number(Math.min(draft.durationSec, proposedStart + dur).toFixed(2));
                  const nextCue = draft.lyrics[idx + 1];
                  if (deltaSec > 0 && nextCue && proposedEnd > nextCue.startSec - 0.05 && !autoShiftNextLines) {
                    const overlapDelta = Number((proposedEnd + 0.1 - nextCue.startSec).toFixed(2));
                    setPendingOverlapConsent({
                      idx,
                      mode: 'window',
                      proposedStart,
                      proposedEnd,
                      overlapDelta,
                    });
                    return;
                  }
                  const withPrecedingLock = (
                    list: GeneratedVariation['lyrics'],
                    idx: number
                  ): GeneratedVariation['lyrics'] =>
                    list.map((c, i) => (i <= idx ? { ...c, lockedManual: true } : c));

                  const updated = applyCueEditWithChain(
                    draft.lyrics,
                    idx,
                    proposedStart,
                    proposedEnd,
                    draft.durationSec,
                    { chainLaterLines: autoShiftNextLines }
                  );
                  commitChange({ ...draft, lyrics: withPrecedingLock(updated, idx) });
                  if (autoPlayOnEdit) void playLineSlice(proposedStart, proposedEnd, cue.id);
                };

                const applyStartDelta = (idx: number, deltaSec: number) => {
                  const cue = draft.lyrics[idx];
                  if (!cue) return;
                  setPendingOverlapConsent(null);
                  setFocusedCueIdx(idx);
                  const minStart = idx > 0 ? Math.max(0, draft.lyrics[idx - 1].startSec + 0.35) : 0;
                  const maxStart = Number(Math.max(minStart, cue.endSec - 0.4).toFixed(2));
                  const newStart = Number(
                    Math.max(minStart, Math.min(maxStart, cue.startSec + deltaSec)).toFixed(2)
                  );
                  const updated = applyCueEditWithChain(
                    draft.lyrics,
                    idx,
                    newStart,
                    cue.endSec,
                    draft.durationSec,
                    { chainLaterLines: false }
                  ).map((c, i) => (i <= idx ? { ...c, lockedManual: true } : c));
                  commitChange({ ...draft, lyrics: updated });
                  if (autoPlayOnEdit) void playLineSlice(newStart, cue.endSec, cue.id);
                };

                const applyDurationDelta = (idx: number, deltaSec: number) => {
                  const cue = draft.lyrics[idx];
                  if (!cue) return;
                  setPendingOverlapConsent(null);
                  setFocusedCueIdx(idx);
                  const proposedEnd = Number(
                    Math.min(draft.durationSec, Math.max(cue.startSec + 0.35, cue.endSec + deltaSec)).toFixed(2)
                  );
                  const nextCue = draft.lyrics[idx + 1];
                  if (deltaSec > 0 && nextCue && proposedEnd > nextCue.startSec - 0.05 && !autoShiftNextLines) {
                    const overlapDelta = Number((proposedEnd + 0.1 - nextCue.startSec).toFixed(2));
                    setPendingOverlapConsent({
                      idx,
                      mode: 'duration',
                      proposedStart: cue.startSec,
                      proposedEnd,
                      overlapDelta,
                    });
                    return;
                  }
                  const updated = applyCueEditWithChain(
                    draft.lyrics,
                    idx,
                    cue.startSec,
                    proposedEnd,
                    draft.durationSec,
                    { chainLaterLines: autoShiftNextLines }
                  ).map((c, i) => (i <= idx ? { ...c, lockedManual: true } : c));
                  commitChange({ ...draft, lyrics: updated });
                  if (autoPlayOnEdit) void playLineSlice(cue.startSec, proposedEnd, cue.id);
                };

                const resolveOverlapConsent = (choice: 'shift' | 'trim-next') => {
                  if (!pendingOverlapConsent) return;
                  const { idx, proposedStart, proposedEnd } = pendingOverlapConsent;
                  const cue = draft.lyrics[idx];
                  if (!cue) return;
                  const updated = applyCueEditWithChain(
                    draft.lyrics,
                    idx,
                    proposedStart,
                    proposedEnd,
                    draft.durationSec,
                    {
                      chainLaterLines: choice === 'shift',
                      trimNextOnlyOnOverlap: choice === 'trim-next',
                    }
                  ).map((c, i) => (i <= idx ? { ...c, lockedManual: true } : c));
                  setPendingOverlapConsent(null);
                  commitChange({ ...draft, lyrics: updated });
                  if (autoPlayOnEdit) void playLineSlice(proposedStart, proposedEnd, cue.id);
                };

                const safeIdx = Math.min(focusedCueIdx, Math.max(0, draft.lyrics.length - 1));
                const fc = draft.lyrics[safeIdx];
                const steps = [-1, -0.5, -0.1, 0.1, 0.5, 1] as const;

                return (
                  <>
                    {/* Top Navigation & Save Sync Header */}
                    <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-between gap-2 pb-2.5 border-b border-white/10">
                      <div className="grid grid-cols-3 sm:flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={safeIdx === 0 || draft.lyrics.length === 0}
                          onClick={() => {
                            const prevIdx = Math.max(0, safeIdx - 1);
                            const target = draft.lyrics[prevIdx];
                            setFocusedCueIdx(prevIdx);
                            setPendingOverlapConsent(null);
                            if (target && autoPlayOnEdit) {
                              void playLineSlice(target.startSec, target.endSec, target.id);
                            }
                          }}
                          className="inline-flex items-center justify-center gap-1 px-3 min-h-[46px] sm:min-h-[36px] rounded-lg bg-[#0B0D11] hover:bg-[#1B1F29] disabled:opacity-35 text-xs font-semibold text-zinc-100 border border-white/15"
                        >
                          <ChevronLeft className="w-4 h-4" />
                          Prev
                        </button>
                        <button
                          type="button"
                          disabled={safeIdx >= draft.lyrics.length - 1 || draft.lyrics.length === 0}
                          onClick={() => {
                            const nextIdx = Math.min(draft.lyrics.length - 1, safeIdx + 1);
                            const target = draft.lyrics[nextIdx];
                            setFocusedCueIdx(nextIdx);
                            setPendingOverlapConsent(null);
                            if (target && autoPlayOnEdit) {
                              void playLineSlice(target.startSec, target.endSec, target.id);
                            }
                          }}
                          className="inline-flex items-center justify-center gap-1 px-3 min-h-[46px] sm:min-h-[36px] rounded-lg bg-[#0B0D11] hover:bg-[#1B1F29] disabled:opacity-35 text-xs font-semibold text-zinc-100 border border-white/15"
                        >
                          Next
                          <ChevronRight className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onSaveVariation(draft);
                            setSaveFlash(true);
                            window.setTimeout(() => setSaveFlash(false), 1800);
                          }}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[46px] sm:min-h-[36px] rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold whitespace-nowrap"
                        >
                          <Save className="w-3.5 h-3.5" />
                          {saveFlash ? 'Saved!' : 'Save Sync'}
                        </button>
                      </div>

                      <div className="grid grid-cols-5 sm:flex items-center gap-1 bg-[#0B0D11] border border-white/10 rounded-lg sm:rounded-md p-1 sm:p-0.5">
                        <span className="text-[11px] text-zinc-400 px-1.5 flex items-center justify-center">All</span>
                        {([-0.5, -0.1, 0.1, 0.5] as const).map((delta) => (
                          <button
                            key={`mall-${delta}`}
                            type="button"
                            onClick={() =>
                              commitChange({
                                ...draft,
                                lyrics: draft.lyrics.map((l) => {
                                  const s = Number(Math.max(0, Math.min(draft.durationSec - 0.4, l.startSec + delta)).toFixed(2));
                                  const e = Number(Math.min(draft.durationSec, Math.max(s + 0.35, l.endSec + delta)).toFixed(2));
                                  return { ...l, startSec: s, endSec: e };
                                }),
                              })
                            }
                            className="px-2 min-h-[38px] sm:min-h-0 sm:py-0.5 rounded hover:bg-[#1B1F29] text-xs sm:text-[11px] font-mono-tabular text-zinc-200"
                          >
                            {delta > 0 ? `+${delta}` : delta}
                          </button>
                        ))}
                      </div>
                    </div>

                    {fc && (
                      <div className="rounded-lg bg-[#0B0D11] border border-white/10 p-3.5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-semibold text-amber-400 truncate max-w-[190px]">
                              Line #{safeIdx + 1}: &ldquo;{fc.text}&rdquo;
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                commitChange({
                                  ...draft,
                                  lyrics: draft.lyrics.map((l) =>
                                    l.id === fc.id ? { ...l, lockedManual: !l.lockedManual } : l
                                  ),
                                })
                              }
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] ${
                                fc.lockedManual
                                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                  : 'bg-[#13161D] border-white/10 text-zinc-400'
                              }`}
                            >
                              {fc.lockedManual ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
                              {fc.lockedManual ? 'Locked' : 'Auto'}
                            </button>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void playLineSlice(fc.startSec, fc.endSec, fc.id)}
                              className="px-3 min-h-[36px] sm:min-h-0 sm:py-1 rounded bg-amber-500 text-zinc-950 font-semibold"
                            >
                              Play Line
                            </button>
                            <label className="inline-flex items-center gap-1 text-zinc-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={autoPlayOnEdit}
                                onChange={(e) => setAutoPlayOnEdit(e.target.checked)}
                                className="accent-amber-500 w-4 h-4"
                              />
                              Auto-play
                            </label>
                            <button
                              type="button"
                              onClick={() => {
                                const nextLoop = !loopLine;
                                setLoopLine(nextLoop);
                                loopLineRef.current = nextLoop;
                                if (playing && activeSliceCueId === fc.id) {
                                  void playLineSlice(fc.startSec, fc.endSec, fc.id);
                                }
                              }}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded border ${
                                loopLine
                                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                                  : 'bg-[#13161D] border-white/10 text-zinc-400'
                              }`}
                            >
                              <Repeat className="w-3 h-3" /> Loop
                            </button>
                            <label
                              className="inline-flex items-center gap-1 text-zinc-300 cursor-pointer"
                              title="Sets next line start to End + 0.1s and shifts all later lines by the same offset"
                            >
                              <input
                                type="checkbox"
                                checked={autoShiftNextLines}
                                onChange={(e) => setAutoShiftNextLines(e.target.checked)}
                                className="accent-amber-500 w-4 h-4"
                              />
                              Auto-chain (+0.1s)
                            </label>
                          </div>
                        </div>

                        <div className="space-y-2.5">
                          <div className="space-y-1">
                            <span className="text-[11px] text-zinc-400 block">
                              Shift Line: <strong className="text-zinc-200 font-mono-tabular">{fc.startSec.toFixed(1)}s–{fc.endSec.toFixed(1)}s</strong>
                            </span>
                            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 sm:gap-1">
                              {steps.map((d) => (
                                <button
                                  key={`mwin-${d}`}
                                  type="button"
                                  onClick={() => applyMoveWindowDelta(safeIdx, d)}
                                  className="min-h-[42px] sm:min-h-0 sm:py-1 rounded bg-[#13161D] hover:bg-zinc-800 border border-white/10 text-xs sm:text-[11px] font-mono-tabular text-zinc-200"
                                >
                                  {d > 0 ? `+${d}` : d}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-1">
                            <span className="text-[11px] text-zinc-400 block">
                              Start Only: <strong className="text-amber-400 font-mono-tabular">{fc.startSec.toFixed(1)}s</strong>
                            </span>
                            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 sm:gap-1">
                              {steps.map((d) => (
                                <button
                                  key={`mstart-${d}`}
                                  type="button"
                                  onClick={() => applyStartDelta(safeIdx, d)}
                                  className="min-h-[42px] sm:min-h-0 sm:py-1 rounded bg-[#13161D] hover:bg-zinc-800 border border-white/10 text-xs sm:text-[11px] font-mono-tabular text-amber-300"
                                >
                                  {d > 0 ? `+${d}` : d}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-1">
                            <span className="text-[11px] text-zinc-400 block">
                              Duration: <strong className="text-emerald-400 font-mono-tabular">{(fc.endSec - fc.startSec).toFixed(1)}s</strong>
                            </span>
                            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 sm:gap-1">
                              {steps.map((d) => (
                                <button
                                  key={`mdur-${d}`}
                                  type="button"
                                  onClick={() => applyDurationDelta(safeIdx, d)}
                                  className="min-h-[42px] sm:min-h-0 sm:py-1 rounded bg-[#13161D] hover:bg-zinc-800 border border-emerald-500/25 text-xs sm:text-[11px] font-mono-tabular text-emerald-300"
                                >
                                  {d > 0 ? `+${d}` : d}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        {pendingOverlapConsent && pendingOverlapConsent.idx === safeIdx && (
                          <div className="rounded-lg bg-amber-500/15 border border-amber-500/40 p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span className="text-amber-100">
                              Overlaps next line. Shift later lines +{pendingOverlapConsent.overlapDelta.toFixed(1)}s?
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => resolveOverlapConsent('shift')}
                                className="px-2 py-1 rounded bg-amber-500 text-zinc-950 font-semibold"
                              >
                                Shift Later Lines
                              </button>
                              <button
                                type="button"
                                onClick={() => resolveOverlapConsent('trim-next')}
                                className="px-2 py-1 rounded bg-[#1B1F29] text-white border border-white/15"
                              >
                                Trim Next Start
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingOverlapConsent(null)}
                                className="px-1.5 py-1 text-zinc-400"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {draft.lyrics.length === 0 ? (
                      <p className="text-xs text-zinc-500">
                        No lyrics fall inside this time window ({draft.startSec.toFixed(0)}s–
                        {draft.endSec.toFixed(0)}s).
                      </p>
                    ) : (
                      <div className="rounded-lg bg-[#0B0D11] border border-white/10 divide-y divide-white/5">
                        {draft.lyrics.map((cue, idx) => (
                          <div
                            key={cue.id}
                            onClick={() => {
                              setFocusedCueIdx(idx);
                              setPendingOverlapConsent(null);
                            }}
                            className={`flex items-center gap-2.5 px-3 min-h-[46px] py-2 cursor-pointer transition-colors ${
                              idx === safeIdx ? 'bg-amber-500/12' : 'hover:bg-white/[0.03]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setFocusedCueIdx(idx);
                                void playLineSlice(cue.startSec, cue.endSec, cue.id);
                              }}
                              className="w-8 h-8 sm:w-6 sm:h-6 rounded bg-[#1B1F29] hover:bg-amber-500 hover:text-zinc-950 text-amber-400 flex items-center justify-center shrink-0 transition-colors"
                              title="Play only this line"
                            >
                              <Play className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                            </button>
                            <span className="text-[11px] font-mono-tabular text-zinc-500 w-5 shrink-0">
                              {idx + 1}
                            </span>
                            <input
                              type="text"
                              value={cue.text}
                              onClick={(e) => {
                                e.stopPropagation();
                                setFocusedCueIdx(idx);
                              }}
                              onChange={(e) =>
                                commitChange({
                                  ...draft,
                                  lyrics: draft.lyrics.map((l) =>
                                    l.id === cue.id ? { ...l, text: e.target.value } : l
                                  ),
                                })
                              }
                              className="flex-1 min-w-0 bg-transparent text-xs text-white focus:outline-none truncate"
                            />
                            {cue.lockedManual && (
                              <span title="Manually synced & protected" className="text-emerald-400 shrink-0">
                                <Lock className="w-3 h-3" />
                              </span>
                            )}
                            <span className="text-[11px] font-mono-tabular text-zinc-400 shrink-0">
                              {cue.startSec.toFixed(1)}s–{cue.endSec.toFixed(1)}s
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const curPlaySec = playerRef.current
                                  ? Math.max(0, playerRef.current.getCurrentTime() - draft.startSec)
                                  : relTime;
                                const newStart = Number(
                                  Math.max(0, Math.min(draft.durationSec - 0.5, curPlaySec)).toFixed(2)
                                );
                                const curDur = Math.max(0.8, cue.endSec - cue.startSec);
                                const newEnd = Number(
                                  Math.min(draft.durationSec, newStart + curDur).toFixed(2)
                                );
                                const updated = applyCueEditWithChain(
                                  draft.lyrics,
                                  idx,
                                  newStart,
                                  newEnd,
                                  draft.durationSec,
                                  { chainLaterLines: autoShiftNextLines, trimNextOnlyOnOverlap: true }
                                ).map((c, i) => (i <= idx ? { ...c, lockedManual: true } : c));
                                setFocusedCueIdx(idx);
                                commitChange({ ...draft, lyrics: updated });
                                if (autoPlayOnEdit) void playLineSlice(newStart, newEnd, cue.id);
                              }}
                              className="px-2.5 min-h-[34px] sm:min-h-0 sm:py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-[11px] font-mono-tabular shrink-0"
                              title="Set start to current playhead"
                            >
                              Stamp {relTime.toFixed(1)}s
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const nextLyrics = deleteCueWithRipple(
                                  draft.lyrics,
                                  idx,
                                  draft.durationSec,
                                  { lockPreceding: true }
                                );
                                setFocusedCueIdx(Math.max(0, Math.min(idx, nextLyrics.length - 1)));
                                commitChange({ ...draft, lyrics: nextLyrics });
                              }}
                              title="Remove line from this variation"
                              className="min-w-[32px] min-h-[32px] sm:min-w-0 sm:min-h-0 sm:p-1 flex items-center justify-center text-zinc-500 hover:text-rose-400 shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                );
              })()}

              {activeTab === 'cuts' && (
                <div className="space-y-2.5">
                  {draft.clips.map((clip, idx) => (
                    <div
                      key={clip.id}
                      className="p-3 rounded-lg bg-[#0B0D11] border border-white/10 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 text-xs"
                    >
                      <span className="col-span-2 sm:col-span-1 font-mono-tabular text-zinc-400 sm:text-zinc-500 sm:w-16">
                        {clip.startSec.toFixed(1)}–{clip.endSec.toFixed(1)}s
                      </span>
                      <select
                        value={clip.assetId}
                        onChange={(e) => {
                          const asset = availableVisualAssets.find((a) => a.id === e.target.value);
                          commitChange({
                            ...draft,
                            clips: draft.clips.map((c) =>
                              c.id === clip.id
                                ? {
                                    ...c,
                                    assetId: e.target.value,
                                    label: asset?.name || c.label,
                                  }
                                : c
                            ),
                          });
                        }}
                        className="col-span-2 sm:flex-1 sm:min-w-[140px] bg-[#13161D] border border-white/10 rounded-lg sm:rounded px-2.5 min-h-[42px] sm:min-h-0 sm:py-1 text-zinc-100"
                      >
                        {availableVisualAssets.map((a) => (
                          <option key={a.id} value={a.id}>
                            Cut #{idx + 1}: {a.name}
                          </option>
                        ))}
                      </select>

                      <select
                        value={clip.transitionIn}
                        onChange={(e) =>
                          commitChange({
                            ...draft,
                            clips: draft.clips.map((c) =>
                              c.id === clip.id
                                ? { ...c, transitionIn: e.target.value as TransitionType }
                                : c
                            ),
                          })
                        }
                        className="bg-[#13161D] border border-white/10 rounded-lg sm:rounded px-2.5 min-h-[42px] sm:min-h-0 sm:py-1 text-zinc-200"
                      >
                        <option value="cut">Hard Cut</option>
                        <option value="flash">Flash</option>
                        <option value="whip">Whip</option>
                        <option value="zoom">Zoom</option>
                        <option value="dissolve">Dissolve</option>
                        <option value="beat-fade">Beat-Based Fade</option>
                      </select>

                      <select
                        value={clip.motion}
                        onChange={(e) =>
                          commitChange({
                            ...draft,
                            clips: draft.clips.map((c) =>
                              c.id === clip.id
                                ? { ...c, motion: e.target.value as MotionStyle }
                                : c
                            ),
                          })
                        }
                        className="bg-[#13161D] border border-white/10 rounded-lg sm:rounded px-2.5 min-h-[42px] sm:min-h-0 sm:py-1 text-zinc-200"
                      >
                        <option value="beat-punch">Beat Punch</option>
                        <option value="ken-burns">Ken Burns</option>
                        <option value="handheld">Handheld</option>
                        <option value="static">Static</option>
                      </select>
                    </div>
                  ))}
                </div>
              )}

              {activeTab === 'look' && (
                <div className="space-y-4">
                  <div>
                    <label className="text-xs text-zinc-400 block mb-2">Color Grade LUT</label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {(Object.keys(LUT_PRESETS) as LutId[]).map((id) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => commitChange({ ...draft, lutId: id })}
                          className={`p-2.5 min-h-[42px] sm:min-h-0 sm:p-2 rounded-lg border text-left text-xs ${
                            draft.lutId === id
                              ? 'bg-amber-500/15 border-amber-500 text-white font-semibold'
                              : 'bg-[#0B0D11] border-white/10 text-zinc-300'
                          }`}
                        >
                          {LUT_PRESETS[id].name}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="text-xs text-zinc-300 space-y-1.5">
                      <span className="flex justify-between">
                        <span>Beat Shake</span>
                        <span className="font-mono-tabular text-amber-400">
                          {Math.round(draft.beatShake * 100)}%
                        </span>
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={draft.beatShake}
                        onChange={(e) =>
                          commitChange({ ...draft, beatShake: Number(e.target.value) })
                        }
                        className="w-full accent-amber-500"
                      />
                    </label>

                    <label className="text-xs text-zinc-300 space-y-1.5">
                      <span className="flex justify-between">
                        <span>35mm Film Grain</span>
                        <span className="font-mono-tabular text-amber-400">
                          {Math.round(draft.filmGrain * 100)}%
                        </span>
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={draft.filmGrain}
                        onChange={(e) =>
                          commitChange({ ...draft, filmGrain: Number(e.target.value) })
                        }
                        className="w-full accent-amber-500"
                      />
                    </label>
                  </div>

                  <div>
                    <label className="text-xs text-zinc-400 block mb-1.5">Lyric Animation</label>
                    <select
                      value={draft.lyricAnimation}
                      onChange={(e) => {
                        const anim = e.target.value as LyricAnimation;
                        commitChange({
                          ...draft,
                          lyricAnimation: anim,
                          lyrics: draft.lyrics.map((l) => ({ ...l, animation: anim })),
                        });
                      }}
                      className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 min-h-[44px] sm:min-h-0 sm:py-2 text-xs text-white"
                    >
                      <option value="karaoke-glow">Word Karaoke Glow</option>
                      <option value="pop">Pop Beat Punch</option>
                      <option value="slide-up">Cinema Slide-Up</option>
                    </select>
                  </div>

                  {/* Smart Lyric Typography & Background Color Adaptation */}
                  {(() => {
                    const ls: LyricStyleConfig = draft.lyricStyle ?? {
                      fontFamily: 'auto',
                      fontScale: 1.0,
                      colorMode: 'auto-contrast',
                      placement: 'smart',
                      glowColor: '#f59e0b',
                      glowIntensity: 0.8,
                      glitterSparkles: true,
                    };
                    const updateLyricStyle = (patch: Partial<LyricStyleConfig>) =>
                      commitChange({ ...draft, lyricStyle: { ...ls, ...patch } });
                    return (
                      <div className="space-y-3 pt-2 border-t border-white/10">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="text-xs text-zinc-400 block mb-1">Font Style (Calligraphy & Fashion)</label>
                            <select
                              value={ls.fontFamily}
                              onChange={(e) =>
                                updateLyricStyle({ fontFamily: e.target.value as LyricFontFamily })
                              }
                              className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-2.5 min-h-[44px] sm:min-h-0 sm:py-2 text-xs text-white"
                            >
                              <option value="auto">Smart Auto</option>
                              <option value="calligraphy">Calligraphy (Dancing Script)</option>
                              <option value="glitter-serif">Glitter Serif (Cinzel)</option>
                              <option value="neon-script">Neon Script (Pacifico)</option>
                              <option value="cinema">Cinema Tall</option>
                              <option value="modern">Modern Bold</option>
                              <option value="editorial">Editorial Serif</option>
                              <option value="street">Street Grotesk</option>
                            </select>
                          </div>

                          <div>
                            <label className="text-xs text-zinc-400 block mb-1">Color Mode</label>
                            <select
                              value={ls.colorMode}
                              onChange={(e) =>
                                updateLyricStyle({ colorMode: e.target.value as LyricColorMode })
                              }
                              className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-2.5 min-h-[44px] sm:min-h-0 sm:py-2 text-xs text-white"
                            >
                              <option value="auto-contrast">Auto Per Background</option>
                              <option value="amber-gold">Amber Gold</option>
                              <option value="pure-white">Pure White</option>
                              <option value="cyan-neon">Cyan Neon</option>
                              <option value="rose-editorial">Rose Editorial</option>
                            </select>
                          </div>

                          <div>
                            <label className="text-xs text-zinc-400 block mb-1">Placement</label>
                            <select
                              value={ls.placement}
                              onChange={(e) =>
                                updateLyricStyle({ placement: e.target.value as LyricPlacement })
                              }
                              className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-2.5 min-h-[44px] sm:min-h-0 sm:py-2 text-xs text-white"
                            >
                              <option value="smart">Smart Dynamic</option>
                              <option value="bottom">Lower Third</option>
                              <option value="center">Center Hook</option>
                            </select>
                          </div>

                          <label className="text-xs text-zinc-300 space-y-1.5">
                            <span className="flex justify-between">
                              <span className="text-zinc-400">Lyric Size</span>
                              <span className="font-mono-tabular text-amber-400">
                                {Math.round(ls.fontScale * 100)}%
                              </span>
                            </span>
                            <input
                              type="range"
                              min={0.75}
                              max={1.45}
                              step={0.05}
                              value={ls.fontScale}
                              onChange={(e) =>
                                updateLyricStyle({ fontScale: Number(e.target.value) })
                              }
                              className="w-full accent-amber-500"
                            />
                          </label>
                        </div>

                        {/* Glow Color, Intensity & Glitter Sparkles */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-white/5 items-center">
                          <div className="flex items-center gap-2">
                            <label className="text-xs text-zinc-400 shrink-0">Glow Color:</label>
                            <input
                              type="color"
                              value={ls.glowColor || '#f59e0b'}
                              onChange={(e) => updateLyricStyle({ glowColor: e.target.value })}
                              className="w-9 h-8 rounded bg-[#0B0D11] border border-white/10 cursor-pointer"
                            />
                          </div>

                          <label className="text-xs text-zinc-300 space-y-1">
                            <span className="flex justify-between text-[11px]">
                              <span className="text-zinc-400">Glow Intensity</span>
                              <span className="font-mono-tabular text-amber-400">
                                {Math.round((ls.glowIntensity ?? 0.8) * 100)}%
                              </span>
                            </span>
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.05}
                              value={ls.glowIntensity ?? 0.8}
                              onChange={(e) =>
                                updateLyricStyle({ glowIntensity: Number(e.target.value) })
                              }
                              className="w-full accent-amber-500"
                            />
                          </label>

                          <div className="flex items-center justify-between sm:justify-start gap-3">
                            <label className="text-xs text-zinc-400">Glitter Sparkles:</label>
                            <button
                              type="button"
                              onClick={() => updateLyricStyle({ glitterSparkles: !(ls.glitterSparkles ?? true) })}
                              className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                                ls.glitterSparkles ?? true
                                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-300 font-semibold'
                                  : 'bg-[#0B0D11] border-white/10 text-zinc-400'
                              }`}
                            >
                              {ls.glitterSparkles ?? true ? 'Sparkles Active' : 'Off'}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer with Instant Download & Quality */}
        <div className="py-3 px-4 sm:px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-white/10 flex flex-wrap items-center justify-between gap-3 shrink-0 bg-[#0B0D11]">
          <span className="text-[11px] sm:text-xs text-zinc-400 hidden sm:inline">
            Changes save automatically. Audio exports at constant 256kbps studio quality.
          </span>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <select
              value={quality}
              onChange={(e) => setQuality(e.target.value as VideoQualityPreset)}
              className="bg-[#13161D] border border-white/10 rounded-lg px-3 min-h-[46px] sm:min-h-0 sm:py-2 text-xs text-amber-400 font-semibold"
            >
              <option value="720p">720p Fast</option>
              <option value="1080p">1080p Full HD</option>
              <option value="4k">4K Master</option>
              <option value="prores">High Fidelity (ProRes)</option>
              <option value="hevc">Mobile Optimized (HEVC)</option>
            </select>

            <button
              type="button"
              onClick={() => void onExportVariation(draft, quality)}
              disabled={exportingId === draft.id}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 min-h-[46px] sm:min-h-0 sm:py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-zinc-950 text-xs font-bold whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              {exportingId === draft.id
                ? `Exporting ${Math.round(exportProgress * 100)}%`
                : `Download ${quality}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
