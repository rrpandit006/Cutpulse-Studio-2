import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Film,
  FolderOpen,
  Heart,
  Image as ImageIcon,
  Music,
  Play,
  Plus,
  Scissors,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { AspectRatio, MediaAsset } from '../types/studio';
import { generateStarterBeatWav } from '../utils/audioEngine';
import {
  buildSequentialClipWindows,
  clipLongVideoIntoShorts,
  createMotionClipFromImage,
  ProbedVideoInfo,
  probeLocalVideoMetadata,
} from '../utils/longVideoClipper';

interface AssetLabViewProps {
  assets: MediaAsset[];
  activeClipIds: string[];
  defaultAspectRatio: AspectRatio;
  onAddGeneratedAsset: (asset: MediaAsset, addToMix?: boolean, deferTrack?: boolean) => void;
  onBatchTrackAssets?: (assets: MediaAsset[]) => void;
  onToggleClipInBatch: (assetId: string) => void;
  onAddClipIdsToBatch?: (ids: string[]) => void;
  onRemoveClipIdsFromBatch?: (ids: string[]) => void;
  onSetFolderClipsActive?: (folderName: string, active: boolean) => void;
  onToggleLikeAsset: (assetId: string) => void;
  onDeleteAsset: (assetId: string) => Promise<void>;
  onDeleteAssetsBatch?: (assetIds: string[]) => Promise<void>;
  onUseGeneratedSong: (asset: MediaAsset) => Promise<void>;
}

async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

export const AssetLabView: React.FC<AssetLabViewProps> = ({
  assets,
  activeClipIds,
  defaultAspectRatio,
  onAddGeneratedAsset,
  onBatchTrackAssets,
  onToggleClipInBatch,
  onAddClipIdsToBatch,
  onRemoveClipIdsFromBatch,
  onSetFolderClipsActive,
  onToggleLikeAsset,
  onDeleteAsset,
  onDeleteAssetsBatch,
  onUseGeneratedSong,
}) => {
  // 1. Long Video (up to 10 GB) -> 5s-20s Short Clips Converter
  const [videoFolderName, setVideoFolderName] = useState('');
  const [nameWarning, setNameWarning] = useState(false);
  const [lengthPreset, setLengthPreset] = useState<'5' | '10' | '15' | '20' | 'mix'>('mix');
  const [extractMode, setExtractMode] = useState<'highlights' | 'sequential'>('highlights');
  const [clipCount, setClipCount] = useState<number>(10);
  const [startOffsetSec, setStartOffsetSec] = useState<number>(0);

  const [stagedVideoFile, setStagedVideoFile] = useState<File | null>(null);
  const [stagedVideoInfo, setStagedVideoInfo] = useState<ProbedVideoInfo | null>(null);
  const [clippingBusy, setClippingBusy] = useState(false);
  const [clipProgress, setClipProgress] = useState<{ current: number; total: number; status: string } | null>(null);
  const [clipError, setClipError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const filesAnyFormatInputRef = useRef<HTMLInputElement | null>(null);

  // Explicit Delete Consent, Vault Click-to-Play & Gallery Multi-Select State
  const [confirmDeleteClip, setConfirmDeleteClip] = useState<MediaAsset | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [playingVaultClipId, setPlayingVaultClipId] = useState<string | null>(null);
  const [contextMenuClip, setContextMenuClip] = useState<MediaAsset | null>(null);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedVaultIds, setSelectedVaultIds] = useState<string[]>([]);
  const longPressTimerRef = useRef<number | null>(null);
  const pressStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const suppressNextClickRef = useRef(false);

  // 2. Free Photo-to-Motion Clip Builder
  const imageAssets = assets.filter((a) => a.type === 'image');
  const [motionSourceUrl, setMotionSourceUrl] = useState(imageAssets[0]?.url || '');
  const [motionFolder, setMotionFolder] = useState('Animated Photo Clips');
  const [motionName, setMotionName] = useState('Animated Scene');
  const [motionStyle, setMotionStyle] = useState<'zoom-in' | 'pan-left' | 'handheld'>('zoom-in');
  const [motionDur, setMotionDur] = useState<number>(6);
  const [motionAspect, setMotionAspect] = useState<AspectRatio>(defaultAspectRatio);
  const [motionBusy, setMotionBusy] = useState(false);
  const [motionError, setMotionError] = useState<string | null>(null);

  // 3. Free Synth Beat Generator
  const [beatTitle, setBeatTitle] = useState('Midnight Groove Beat');
  const [beatBpm, setBeatBpm] = useState<number>(124);
  const [beatDur, setBeatDur] = useState<number>(32);
  const [beatBusy, setBeatBusy] = useState(false);
  const [generatedBeatUrl, setGeneratedBeatUrl] = useState<string | null>(null);
  const [generatedBeatAsset, setGeneratedBeatAsset] = useState<MediaAsset | null>(null);

  // Group all visual clips by folderName (organized under their Video Name!)
  const visualAssets = useMemo(
    () => assets.filter((a) => a.type === 'video' || a.type === 'image'),
    [assets]
  );

  const groupedFolders = useMemo(() => {
    const map = new Map<string, MediaAsset[]>();
    for (const item of visualAssets) {
      const folder = item.folderName?.trim() || 'Uploaded Clips';
      const arr = map.get(folder) || [];
      arr.push(item);
      map.set(folder, arr);
    }
    return Array.from(map.entries());
  }, [visualAssets]);

  const validSelectedIds = useMemo(() => {
    const validSet = new Set(visualAssets.map((a) => a.id));
    return selectedVaultIds.filter((id) => validSet.has(id));
  }, [selectedVaultIds, visualAssets]);

  const isSelecting = multiSelectMode || validSelectedIds.length > 0;
  const anySelectedInMix = validSelectedIds.some((id) => activeClipIds.includes(id));

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressStartPosRef.current = null;
  };

  const handleCardPointerDown = (clip: MediaAsset, e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    clearLongPressTimer();
    pressStartPosRef.current = { x: e.clientX, y: e.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      suppressNextClickRef.current = true;
      setPlayingVaultClipId(null);
      setContextMenuClip(clip);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(22);
      }
    }, 420);
  };

  const handleCardPointerMove = (e: React.PointerEvent) => {
    if (!pressStartPosRef.current || longPressTimerRef.current === null) return;
    const dx = Math.abs(e.clientX - pressStartPosRef.current.x);
    const dy = Math.abs(e.clientY - pressStartPosRef.current.y);
    if (dx > 10 || dy > 10) {
      clearLongPressTimer();
    }
  };

  const toggleSelectVaultCard = (clipId: string) => {
    setSelectedVaultIds((prev) =>
      prev.includes(clipId) ? prev.filter((id) => id !== clipId) : [...prev, clipId]
    );
  };

  const exitMultiSelect = () => {
    setMultiSelectMode(false);
    setSelectedVaultIds([]);
  };

  const estimatedSequentialClips = useMemo(() => {
    if (extractMode !== 'sequential' || !stagedVideoInfo?.durationSec) return null;
    const minS = lengthPreset === 'mix' ? 5 : Number(lengthPreset);
    const maxS = lengthPreset === 'mix' ? 20 : Number(lengthPreset);
    return buildSequentialClipWindows(stagedVideoInfo.durationSec, startOffsetSec, minS, maxS).length;
  }, [extractMode, stagedVideoInfo, lengthPreset, startOffsetSec]);

  const formatBytes = (bytes: number) => {
    if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    return `${Math.max(1, Math.round(bytes / (1024 * 1024)))} MB`;
  };

  const handleOpenLongVideoPicker = (useFilesApp = false) => {
    if (!videoFolderName.trim()) {
      setNameWarning(true);
      return;
    }
    setNameWarning(false);
    if (useFilesApp) {
      filesAnyFormatInputRef.current?.click();
    } else {
      fileInputRef.current?.click();
    }
  };

  const runLongVideoClipper = async (file: File, cleanName: string) => {
    setClipError(null);
    setClippingBusy(true);
    setPlayingVaultClipId(null);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const minClipSec = lengthPreset === 'mix' ? 5 : Number(lengthPreset);
    const maxClipSec = lengthPreset === 'mix' ? 20 : Number(lengthPreset);
    const createdClips: MediaAsset[] = [];

    try {
      await clipLongVideoIntoShorts({
        file,
        folderName: cleanName,
        minClipSec,
        maxClipSec,
        clipCount,
        mode: extractMode,
        startOffsetSec,
        onProgress: setClipProgress,
        onClipCreated: (asset) => {
          createdClips.push(asset);
          // Save clipped segments cleanly to Vault; let user manually select which clips enter Step 2 mix
          onAddGeneratedAsset(asset, false, true);
        },
        signal: controller.signal,
      });
    } catch (err) {
      setClipError(err instanceof Error ? err.message : 'Long video clipping failed.');
    } finally {
      setClippingBusy(false);
      abortControllerRef.current = null;
      if (createdClips.length > 0 && onBatchTrackAssets) {
        // Yield briefly so the OS/browser finishes tearing down the 2GB-10GB video decoder first
        await new Promise((r) => window.setTimeout(r, 200));
        onBatchTrackAssets(createdClips);
      }
    }
  };

  const handleLongVideoSelected = async (file: File) => {
    setStagedVideoFile(file);
    setClipError(null);

    try {
      const info = await probeLocalVideoMetadata(file);
      setStagedVideoInfo(info);
    } catch {
      setStagedVideoInfo({
        width: 0,
        height: 0,
        durationSec: 0,
        is4K: false,
        fileSizeBytes: file.size,
      });
    }

    const cleanName = videoFolderName.trim();
    if (!cleanName) {
      setNameWarning(true);
      return;
    }
    setNameWarning(false);
    // Let the probe decoder fully close before opening the multi-GB file for clipping
    await new Promise((r) => window.setTimeout(r, 200));
    await runLongVideoClipper(file, cleanName);
  };

  const handleBuildMotionClip = async () => {
    if (!motionSourceUrl) {
      setMotionError('Pick or upload a photo first.');
      return;
    }
    setMotionError(null);
    setMotionBusy(true);
    try {
      const created = await createMotionClipFromImage({
        imageUrl: motionSourceUrl,
        clipName: motionName,
        folderName: motionFolder,
        durationSec: motionDur,
        aspectRatio: motionAspect,
        motion: motionStyle,
      });
      onAddGeneratedAsset(created, false);
    } catch (err) {
      setMotionError(err instanceof Error ? err.message : 'Could not animate photo.');
    } finally {
      setMotionBusy(false);
    }
  };

  const handleBuildFreeBeat = async () => {
    setBeatBusy(true);
    try {
      const wavBlob = generateStarterBeatWav(beatBpm, beatDur);
      const url = URL.createObjectURL(wavBlob);
      const asset: MediaAsset = {
        id: `synth-${Date.now()}`,
        name: `${beatTitle.trim() || 'Custom Beat'} (${beatBpm} BPM)`,
        type: 'audio',
        source: 'procedural',
        url,
        mimeType: 'audio/wav',
        durationSec: beatDur,
        savedInVault: true,
        createdAt: Date.now(),
      };
      setGeneratedBeatUrl(url);
      setGeneratedBeatAsset(asset);
    } finally {
      setBeatBusy(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#0B0D11] p-4 sm:p-6">
      <div className="max-w-[1260px] mx-auto space-y-5 sm:space-y-6">
        <div className="border-b border-white/10 pb-4">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
            Asset Lab — 100% Free Studio Tools
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1">
            Convert long movies or raw videos up to 10 GB into organized 5s–20s clips, animate
            photos, or synthesize backing beats completely free in your browser.
          </p>
        </div>

        {/* PRIMARY TOOL: LONG VIDEO TO SHORT CLIPS (UP TO 10 GB) */}
        <section className="rounded-xl bg-[#13161D] border border-white/10 p-4 sm:p-6 space-y-4 sm:space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
                <Scissors className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-white">
                  Long Video Clipper (Up to 10 GB → 5s–20s Clips)
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Streams directly from your device with zero upload limits. Name your video folder
                  first, then upload to auto-save short clips under that name.
                </p>
              </div>
            </div>
          </div>

          {/* Step A: Required Video / Folder Name BEFORE Uploading */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end bg-[#0B0D11] border border-white/10 rounded-xl p-4">
            <div className="md:col-span-3 space-y-1.5">
              <label className="text-xs font-semibold text-zinc-200 block">
                1. Video / Folder Name (Required first)
              </label>
              <input
                type="text"
                value={videoFolderName}
                onChange={(e) => {
                  setVideoFolderName(e.target.value);
                  if (e.target.value.trim()) setNameWarning(false);
                }}
                placeholder="e.g., Interstellar Clips, Goa Vlog, Studio B-Roll"
                className={`w-full rounded-lg bg-[#13161D] border px-3 min-h-[42px] sm:min-h-0 sm:py-2 text-xs text-white focus:outline-none ${
                  nameWarning
                    ? 'border-rose-500 focus:border-rose-400'
                    : 'border-white/15 focus:border-amber-500/60'
                }`}
              />
              {nameWarning && (
                <p className="text-[11px] text-rose-400">
                  Please enter a Video Name first so your clips stay organized under its folder.
                </p>
              )}
            </div>

            <div className="md:col-span-2 space-y-1.5">
              <label className="text-xs text-zinc-400 block">Clip Length</label>
              <select
                value={lengthPreset}
                onChange={(e) =>
                  setLengthPreset(e.target.value as '5' | '10' | '15' | '20' | 'mix')
                }
                className="w-full rounded-lg bg-[#13161D] border border-white/15 px-2.5 min-h-[42px] sm:min-h-0 sm:py-2 text-xs text-white"
              >
                <option value="mix">Smart Mix (5s–20s)</option>
                <option value="5">5s Fast Cuts</option>
                <option value="10">10s Clips</option>
                <option value="15">15s Clips</option>
                <option value="20">20s Clips</option>
              </select>
            </div>

            <div className="md:col-span-2 space-y-1.5">
              <label className="text-xs text-zinc-400 block">Sampling Mode</label>
              <select
                value={extractMode}
                onChange={(e) => setExtractMode(e.target.value as 'highlights' | 'sequential')}
                className="w-full rounded-lg bg-[#13161D] border border-white/15 px-2.5 min-h-[42px] sm:min-h-0 sm:py-2 text-xs text-white"
              >
                <option value="highlights">AI Highlights (Full Video)</option>
                <option value="sequential">Consecutive (Entire Video)</option>
              </select>
            </div>

            <div className="md:col-span-2 space-y-1.5">
              <label className="text-xs text-zinc-400 block">
                {extractMode === 'sequential' ? 'Coverage' : 'Highlights to Pick'}
              </label>
              {extractMode === 'sequential' ? (
                <div className="w-full rounded-lg bg-[#13161D] border border-amber-500/35 px-2.5 min-h-[42px] sm:min-h-0 sm:py-2 text-xs text-amber-300 font-medium flex items-center justify-between gap-1">
                  <span className="truncate">Full Video (Start–End)</span>
                  {estimatedSequentialClips !== null && (
                    <span className="font-mono-tabular text-[11px] text-amber-400 shrink-0">
                      ~{estimatedSequentialClips}
                    </span>
                  )}
                </div>
              ) : (
                <select
                  value={clipCount}
                  onChange={(e) => setClipCount(Number(e.target.value))}
                  className="w-full rounded-lg bg-[#13161D] border border-white/15 px-2.5 min-h-[42px] sm:min-h-0 sm:py-2 text-xs text-white font-mono-tabular"
                >
                  <option value={5}>5 highlights</option>
                  <option value={10}>10 highlights</option>
                  <option value={15}>15 highlights</option>
                  <option value={20}>20 highlights</option>
                  <option value={30}>30 highlights</option>
                  <option value={50}>50 highlights</option>
                  <option value={75}>75 highlights</option>
                  <option value={100}>100 highlights (Max)</option>
                </select>
              )}
            </div>

            <div className="md:col-span-3 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="video/*,.mp4,.mov,.mkv,.m4v,.webm,.avi,.3gp,.mts,.m2ts,video/mp4,video/quicktime,video/x-matroska"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleLongVideoSelected(f);
                  e.target.value = '';
                }}
              />
              {/* Unfiltered input opens native Mobile Files app for MKV/MOV/4K/10GB videos */}
              <input
                ref={filesAnyFormatInputRef}
                type="file"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleLongVideoSelected(f);
                  e.target.value = '';
                }}
              />
              {!clippingBusy ? (
                <>
                  <button
                    type="button"
                    onClick={() => handleOpenLongVideoPicker(true)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 min-h-[44px] sm:min-h-[38px] rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold transition-colors whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    2. Pick from Files
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenLongVideoPicker(false)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 min-h-[44px] sm:min-h-[38px] rounded-lg bg-[#1B1F29] hover:bg-[#252B3B] border border-white/15 text-zinc-100 text-xs font-medium transition-colors whitespace-nowrap"
                  >
                    Gallery
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => abortControllerRef.current?.abort()}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[44px] sm:min-h-[38px] rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <Square className="w-3.5 h-3.5" />
                  Stop &amp; Keep
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-xs text-zinc-400">
            <label className="inline-flex items-center gap-2">
              <span>Start from (sec):</span>
              <input
                type="number"
                min={0}
                value={startOffsetSec}
                onChange={(e) => setStartOffsetSec(Math.max(0, Number(e.target.value)))}
                className="w-24 sm:w-20 rounded-lg sm:rounded bg-[#0B0D11] border border-white/10 px-2.5 min-h-[42px] sm:min-h-0 sm:py-1.5 text-sm sm:text-xs text-white font-mono-tabular"
              />
            </label>
            <span>
              {extractMode === 'sequential' ? (
                <>
                  <strong className="text-amber-300">Consecutive mode</strong> slices the{' '}
                  <strong className="text-zinc-200">entire video from start to finish</strong>{' '}
                  (every remaining clip, no 30-clip cutoff).
                </>
              ) : (
                <>
                  <strong className="text-amber-300">AI Highlights</strong> studies the entire
                  video first (motion, contrast &amp; Gemini Vision) before clipping top scenes.
                </>
              )}{' '}
              Use <strong className="text-zinc-200">Pick from Files</strong> for 4K / multi-GB files up to 10 GB.
            </span>
          </div>

          {stagedVideoFile && (
            <div className="rounded-xl bg-[#0B0D11] border border-white/15 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
              <div className="flex items-center gap-3 min-w-0">
                {stagedVideoInfo?.previewThumbUrl ? (
                  <img
                    src={stagedVideoInfo.previewThumbUrl}
                    alt={stagedVideoFile.name}
                    className="w-20 h-14 object-cover rounded-lg border border-white/15 shrink-0"
                  />
                ) : (
                  <div className="w-20 h-14 rounded-lg bg-[#13161D] border border-white/10 flex items-center justify-center shrink-0">
                    <Film className="w-5 h-5 text-amber-400" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-white truncate">
                      {stagedVideoFile.name}
                    </span>
                    {stagedVideoInfo?.is4K && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[10px] font-bold text-amber-300 whitespace-nowrap">
                        4K UHD
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-zinc-400 font-mono-tabular mt-0.5">
                    {formatBytes(stagedVideoFile.size)}
                    {stagedVideoInfo && stagedVideoInfo.width > 0
                      ? ` · ${stagedVideoInfo.width}×${stagedVideoInfo.height}`
                      : ''}
                    {stagedVideoInfo && stagedVideoInfo.durationSec > 0
                      ? ` · ${stagedVideoInfo.durationSec.toFixed(0)}s`
                      : ''}
                    {stagedVideoInfo?.is4K ? ' · Auto-optimized to 720p fast cuts' : ''}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                {!clippingBusy && (
                  <button
                    type="button"
                    onClick={() => {
                      const clean = videoFolderName.trim();
                      if (!clean) {
                        setNameWarning(true);
                        return;
                      }
                      setNameWarning(false);
                      void runLongVideoClipper(stagedVideoFile, clean);
                    }}
                    className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[44px] sm:min-h-0 sm:py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold whitespace-nowrap"
                  >
                    <Scissors className="w-3.5 h-3.5" />
                    Extract Clips
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setStagedVideoFile(null);
                    setStagedVideoInfo(null);
                    setClipProgress(null);
                  }}
                  disabled={clippingBusy}
                  className="px-3.5 min-h-[44px] sm:min-h-0 sm:py-1.5 rounded-lg bg-[#1B1F29] hover:bg-[#252B3B] disabled:opacity-50 text-xs text-zinc-300"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          {clipProgress && (
            <div className="rounded-lg bg-[#0B0D11] border border-white/10 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-200">{clipProgress.status}</span>
                <span className="font-mono-tabular text-amber-400">
                  {clipProgress.current}/{clipProgress.total}
                </span>
              </div>
              <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-500 transition-all"
                  style={{
                    width: `${
                      clipProgress.total > 0
                        ? Math.round((clipProgress.current / clipProgress.total) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          )}

          {clipError && (
            <p className="text-xs text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded-lg p-3">
              {clipError}
            </p>
          )}
        </section>

        {/* ORGANIZED SAVED CLIPS BY VIDEO NAME (With Gallery Long-Press Multi-Select, Like & Delete) */}
        <section className="rounded-xl bg-[#13161D] border border-white/10 p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-amber-400" />
              <div>
                <h2 className="text-base font-semibold text-white">
                  Saved Clips Vault (Organized by Video Name)
                </h2>
                <p className="text-[11px] text-zinc-400">
                  Long-press any clip (or tap Select) to pick multiple files to add to mix or delete together.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="text-xs text-zinc-400 font-mono-tabular">
                {groupedFolders.length} folder{groupedFolders.length === 1 ? '' : 's'}
              </span>
              {visualAssets.length > 0 && (
                <button
                  type="button"
                  onClick={() => (isSelecting ? exitMultiSelect() : setMultiSelectMode(true))}
                  className={`inline-flex items-center gap-1.5 px-3 min-h-[36px] sm:min-h-0 sm:py-1.5 rounded-lg sm:rounded-md border text-xs font-medium transition-colors whitespace-nowrap ${
                    isSelecting
                      ? 'bg-amber-500 text-zinc-950 border-amber-400 font-semibold'
                      : 'bg-[#0B0D11] hover:bg-[#1B1F29] border-white/15 text-zinc-200'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                  {isSelecting ? 'Done' : 'Select'}
                </button>
              )}
            </div>
          </div>

          {isSelecting && (
            <div className="sticky top-2 z-20 rounded-xl bg-[#0B0D11]/95 backdrop-blur border border-amber-500/40 p-2.5 sm:p-3 flex flex-wrap items-center justify-between gap-2 shadow-lg">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-amber-300 font-mono-tabular">
                  {validSelectedIds.length} selected
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (validSelectedIds.length === visualAssets.length) {
                      setSelectedVaultIds([]);
                    } else {
                      setSelectedVaultIds(visualAssets.map((a) => a.id));
                    }
                  }}
                  className="px-2.5 min-h-[34px] sm:min-h-0 sm:py-1 rounded bg-[#13161D] hover:bg-[#1E2330] border border-white/10 text-[11px] text-zinc-200 whitespace-nowrap"
                >
                  {validSelectedIds.length === visualAssets.length ? 'Deselect All' : `Select All (${visualAssets.length})`}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {onAddClipIdsToBatch && (
                  <button
                    type="button"
                    disabled={validSelectedIds.length === 0}
                    onClick={() => {
                      onAddClipIdsToBatch(validSelectedIds);
                      exitMultiSelect();
                    }}
                    className="inline-flex items-center gap-1 px-3 min-h-[36px] sm:min-h-0 sm:py-1.5 rounded-lg sm:rounded-md bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-950 text-xs font-semibold whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add to Mix
                  </button>
                )}

                {onRemoveClipIdsFromBatch && anySelectedInMix && (
                  <button
                    type="button"
                    onClick={() => {
                      onRemoveClipIdsFromBatch(validSelectedIds);
                      exitMultiSelect();
                    }}
                    className="inline-flex items-center gap-1 px-2.5 min-h-[36px] sm:min-h-0 sm:py-1.5 rounded-lg sm:rounded-md bg-[#13161D] hover:bg-[#1E2330] border border-white/15 text-zinc-200 text-xs whitespace-nowrap"
                  >
                    Remove from Mix
                  </button>
                )}

                <button
                  type="button"
                  disabled={validSelectedIds.length === 0}
                  onClick={() => setConfirmBulkDelete(true)}
                  className="inline-flex items-center gap-1 px-3 min-h-[36px] sm:min-h-0 sm:py-1.5 rounded-lg sm:rounded-md bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete ({validSelectedIds.length})
                </button>
              </div>
            </div>
          )}

          <div className="space-y-4 sm:space-y-5">
            {groupedFolders.map(([folderName, items]) => {
              const allFolderSelected =
                items.length > 0 && items.every((i) => validSelectedIds.includes(i.id));
              return (
                <div
                  key={folderName}
                  className="rounded-xl bg-[#0B0D11] border border-white/10 p-3.5 sm:p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <Film className="w-4 h-4 text-amber-400 shrink-0" />
                      <h3 className="text-sm font-semibold text-white truncate">{folderName}</h3>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                      <span className="text-xs text-zinc-400 font-mono-tabular">
                        {items.filter((i) => activeClipIds.includes(i.id)).length}/{items.length} in mix ·{' '}
                        {items.filter((i) => i.liked).length} liked
                      </span>
                      {isSelecting ? (
                        <button
                          type="button"
                          onClick={() => {
                            const folderIds = items.map((i) => i.id);
                            if (allFolderSelected) {
                              const rem = new Set(folderIds);
                              setSelectedVaultIds((prev) => prev.filter((id) => !rem.has(id)));
                            } else {
                              setSelectedVaultIds((prev) => Array.from(new Set([...prev, ...folderIds])));
                            }
                          }}
                          className="px-2.5 min-h-[32px] sm:min-h-0 sm:py-1 rounded bg-[#13161D] hover:bg-[#1E2330] border border-amber-500/40 text-[11px] font-medium text-amber-300 whitespace-nowrap"
                        >
                          {allFolderSelected ? 'Deselect Folder' : 'Select Folder'}
                        </button>
                      ) : (
                        onSetFolderClipsActive && (
                          <button
                            type="button"
                            onClick={() => {
                              const allInMix = items.every((i) => activeClipIds.includes(i.id));
                              onSetFolderClipsActive(folderName, !allInMix);
                            }}
                            className="px-2.5 min-h-[32px] sm:min-h-0 sm:py-1 rounded bg-[#13161D] hover:bg-[#1E2330] border border-white/10 text-[11px] font-medium text-amber-400 whitespace-nowrap"
                          >
                            {items.every((i) => activeClipIds.includes(i.id))
                              ? 'Remove Folder from Mix'
                              : 'Add Folder to Mix'}
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {items.map((clip) => {
                      const inMix = activeClipIds.includes(clip.id);
                      const isChecked = validSelectedIds.includes(clip.id);
                      return (
                        <div
                          key={clip.id}
                          onPointerDown={(e) => handleCardPointerDown(clip, e)}
                          onPointerMove={handleCardPointerMove}
                          onPointerUp={clearLongPressTimer}
                          onPointerCancel={clearLongPressTimer}
                          onPointerLeave={clearLongPressTimer}
                          onContextMenu={(e) => e.preventDefault()}
                          onClick={() => {
                            if (suppressNextClickRef.current) {
                              suppressNextClickRef.current = false;
                              return;
                            }
                            if (isSelecting) {
                              toggleSelectVaultCard(clip.id);
                            }
                          }}
                          className={`rounded-lg overflow-hidden flex flex-col select-none touch-manipulation transition-all border ${
                            isChecked
                              ? 'bg-amber-500/15 border-amber-400 shadow-[0_0_0_1px_rgba(245,158,11,0.5)] cursor-pointer'
                              : isSelecting
                              ? 'bg-[#13161D] border-white/20 hover:border-amber-500/50 cursor-pointer'
                              : 'bg-[#13161D] border-white/10'
                          }`}
                        >
                          <div className="relative aspect-video bg-black">
                            {clip.type === 'video' ? (
                              playingVaultClipId === clip.id && !isSelecting ? (
                                <video
                                  src={clip.url}
                                  poster={clip.thumbnailUrl}
                                  controls
                                  autoPlay
                                  preload="metadata"
                                  playsInline
                                  muted
                                  onEnded={() =>
                                    setPlayingVaultClipId((curr) => (curr === clip.id ? null : curr))
                                  }
                                  className="w-full h-full object-cover"
                                />
                              ) : clip.thumbnailUrl ? (
                                <div className="relative w-full h-full">
                                  <img
                                    src={clip.thumbnailUrl}
                                    alt={clip.name}
                                    draggable={false}
                                    className="w-full h-full object-cover"
                                  />
                                  {!isSelecting && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setPlayingVaultClipId(clip.id);
                                      }}
                                      title="Play clip preview"
                                      className="absolute inset-0 flex items-center justify-center bg-black/25 hover:bg-black/40 transition-colors"
                                    >
                                      <span className="w-10 h-10 rounded-full bg-black/75 border border-white/25 text-white flex items-center justify-center shadow-lg">
                                        <Play className="w-4 h-4 fill-white ml-0.5" />
                                      </span>
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <video
                                  src={clip.url}
                                  controls={!isSelecting}
                                  preload="none"
                                  playsInline
                                  muted
                                  className="w-full h-full object-cover"
                                />
                              )
                            ) : (
                              <img
                                src={clip.url}
                                alt={clip.name}
                                referrerPolicy="no-referrer"
                                draggable={false}
                                className="w-full h-full object-cover"
                              />
                            )}

                            {isSelecting && (
                              <span
                                className={`absolute top-2 left-2 w-6 h-6 rounded-full border-2 flex items-center justify-center transition-colors shadow ${
                                  isChecked
                                    ? 'bg-amber-500 border-amber-400 text-zinc-950'
                                    : 'bg-black/60 border-white/70 text-transparent'
                                }`}
                              >
                                <Check className="w-3.5 h-3.5 stroke-[3]" />
                              </span>
                            )}

                            <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono-tabular text-zinc-200 pointer-events-none">
                              {clip.durationSec.toFixed(1)}s
                            </span>
                          </div>

                          <div className="p-2.5 space-y-2">
                            <div className="text-xs font-medium text-white truncate">{clip.name}</div>
                            {!isSelecting && (
                              <div className="flex items-center justify-between gap-1.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onToggleLikeAsset(clip.id);
                                  }}
                                  title="Like this clip"
                                  className={`inline-flex items-center justify-center gap-1 px-2.5 min-h-[42px] sm:min-h-0 sm:py-1 rounded-md sm:rounded text-xs sm:text-[11px] font-medium border transition-colors ${
                                    clip.liked
                                      ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                                      : 'bg-[#0B0D11] border-white/10 text-zinc-400 hover:text-white'
                                  }`}
                                >
                                  <Heart
                                    className={`w-3.5 h-3.5 sm:w-3 sm:h-3 ${clip.liked ? 'fill-rose-400 text-rose-400' : ''}`}
                                  />
                                  {clip.liked ? 'Liked' : 'Like'}
                                </button>

                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onToggleClipInBatch(clip.id);
                                  }}
                                  className={`flex-1 inline-flex items-center justify-center gap-1 px-2.5 min-h-[42px] sm:min-h-0 sm:py-1 rounded-md sm:rounded text-xs sm:text-[11px] font-medium border transition-colors ${
                                    inMix
                                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                                      : 'bg-[#0B0D11] border-white/10 text-zinc-400 hover:text-white'
                                  }`}
                                >
                                  <Check className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                                  {inMix ? 'In Mix' : 'Use'}
                                </button>

                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setConfirmDeleteClip(clip);
                                  }}
                                  title="Delete clip"
                                  className="min-w-[42px] min-h-[42px] sm:min-w-0 sm:min-h-0 sm:p-1.5 rounded-md sm:rounded bg-[#0B0D11] border border-white/10 text-zinc-400 hover:text-rose-400 hover:border-rose-500/40 flex items-center justify-center transition-colors"
                                >
                                  <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* SECONDARY FREE TOOLS: PHOTO-TO-MOTION & FREE BPM BEAT SYNTHESIZER */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
          {/* Free Photo-to-Motion Clip Maker */}
          <div className="rounded-xl bg-[#13161D] border border-white/10 p-4 sm:p-5 space-y-4">
            <div className="flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-amber-400" />
              <h2 className="text-sm font-semibold text-white">
                Free Photo-to-Motion Clip Builder
              </h2>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-400">Pick or upload a photo</span>
              <label className="inline-flex items-center gap-1 min-h-[38px] sm:min-h-0 px-2 text-amber-400 cursor-pointer hover:underline">
                <Upload className="w-3.5 h-3.5" /> Upload Photo
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setMotionSourceUrl(await fileToDataUrl(f));
                    e.target.value = '';
                  }}
                />
              </label>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {imageAssets.map((img) => (
                <button
                  key={img.id}
                  type="button"
                  onClick={() => setMotionSourceUrl(img.url)}
                  className={`w-14 h-16 sm:w-12 sm:h-14 rounded overflow-hidden border shrink-0 ${
                    motionSourceUrl === img.url ? 'border-amber-400' : 'border-white/10 opacity-70'
                  }`}
                >
                  <img
                    src={img.url}
                    alt={img.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={motionFolder}
                onChange={(e) => setMotionFolder(e.target.value)}
                placeholder="Folder name"
                className="rounded-lg bg-[#0B0D11] border border-white/10 px-3 min-h-[42px] sm:min-h-0 sm:py-2 text-sm sm:text-xs text-white"
              />
              <input
                type="text"
                value={motionName}
                onChange={(e) => setMotionName(e.target.value)}
                placeholder="Clip name"
                className="rounded-lg bg-[#0B0D11] border border-white/10 px-3 min-h-[42px] sm:min-h-0 sm:py-2 text-sm sm:text-xs text-white"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <select
                value={motionStyle}
                onChange={(e) => setMotionStyle(e.target.value as 'zoom-in' | 'pan-left' | 'handheld')}
                className="bg-[#0B0D11] border border-white/10 rounded-lg px-2 min-h-[42px] sm:min-h-0 sm:py-2 text-xs text-white"
              >
                <option value="zoom-in">Slow Zoom</option>
                <option value="pan-left">Cinema Pan</option>
                <option value="handheld">Handheld</option>
              </select>
              <select
                value={motionAspect}
                onChange={(e) => setMotionAspect(e.target.value as AspectRatio)}
                className="bg-[#0B0D11] border border-white/10 rounded-lg px-2 min-h-[42px] sm:min-h-0 sm:py-2 text-xs text-white"
              >
                <option value="9:16">9:16 Reels</option>
                <option value="16:9">16:9 Wide</option>
              </select>
              <select
                value={motionDur}
                onChange={(e) => setMotionDur(Number(e.target.value))}
                className="bg-[#0B0D11] border border-white/10 rounded-lg px-2 min-h-[42px] sm:min-h-0 sm:py-2 text-xs text-white font-mono-tabular"
              >
                <option value={5}>5s</option>
                <option value={8}>8s</option>
                <option value={12}>12s</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => void handleBuildMotionClip()}
              disabled={motionBusy}
              className="w-full min-h-[46px] sm:min-h-0 sm:py-2.5 rounded-lg bg-[#1B1F29] hover:bg-[#252B3B] border border-white/15 text-xs font-semibold text-white"
            >
              {motionBusy ? 'Rendering Motion Clip...' : 'Create Free Motion Clip'}
            </button>

            {motionError && <p className="text-xs text-rose-400">{motionError}</p>}
          </div>

          {/* Free Synth Beat Backing Track Maker */}
          <div className="rounded-xl bg-[#13161D] border border-white/10 p-4 sm:p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Music className="w-4 h-4 text-amber-400" />
              <h2 className="text-sm font-semibold text-white">Free Backing Beat Generator</h2>
            </div>

            <p className="text-xs text-zinc-400">
              Need a quick rhythmic track with risers and drops for testing or promos? Synthesize a
              custom BPM WAV track directly in your browser.
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={beatTitle}
                onChange={(e) => setBeatTitle(e.target.value)}
                placeholder="Track Name"
                className="col-span-2 sm:col-span-1 rounded-lg bg-[#0B0D11] border border-white/10 px-3 min-h-[42px] sm:min-h-0 sm:py-2 text-sm sm:text-xs text-white"
              />
              <label className="flex items-center justify-between gap-2 bg-[#0B0D11] border border-white/10 rounded-lg px-2.5 min-h-[42px] sm:min-h-0 sm:py-2 text-xs text-zinc-300">
                <span>BPM</span>
                <input
                  type="number"
                  min={75}
                  max={165}
                  value={beatBpm}
                  onChange={(e) => setBeatBpm(Math.max(75, Math.min(165, Number(e.target.value))))}
                  className="w-14 bg-transparent text-right text-amber-400 font-mono-tabular focus:outline-none"
                />
              </label>
              <select
                value={beatDur}
                onChange={(e) => setBeatDur(Number(e.target.value))}
                className="bg-[#0B0D11] border border-white/10 rounded-lg px-2.5 min-h-[42px] sm:min-h-0 sm:py-2 text-xs text-white font-mono-tabular"
              >
                <option value={24}>24s</option>
                <option value={32}>32s</option>
                <option value={48}>48s</option>
                <option value={60}>60s</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => void handleBuildFreeBeat()}
              disabled={beatBusy}
              className="w-full min-h-[46px] sm:min-h-0 sm:py-2.5 rounded-lg bg-[#1B1F29] hover:bg-[#252B3B] border border-white/15 text-xs font-semibold text-white"
            >
              {beatBusy ? 'Synthesizing...' : 'Generate Free Backing Track'}
            </button>

            {generatedBeatUrl && generatedBeatAsset && (
              <div className="space-y-2.5 pt-2 border-t border-white/10">
                <audio src={generatedBeatUrl} controls className="w-full h-10 sm:h-9" />
                <button
                  type="button"
                  onClick={() => void onUseGeneratedSong(generatedBeatAsset)}
                  className="w-full inline-flex items-center justify-center gap-1.5 min-h-[46px] sm:min-h-0 sm:py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Set as Active Song &amp; Sync Beats
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* EXPLICIT DELETE CONSENT CONFIRMATION MODAL */}
      {confirmDeleteClip && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-xl bg-[#13161D] border border-white/15 p-5 pb-safe space-y-4 shadow-2xl">
            <div className="sm:hidden w-10 h-1 bg-zinc-700 rounded-full mx-auto -mt-1 mb-2" />
            <h3 className="text-sm font-semibold text-white">Confirm Delete Clip</h3>
            <p className="text-xs text-zinc-300 leading-relaxed">
              Are you sure you want to delete{' '}
              <strong className="text-white">&ldquo;{confirmDeleteClip.name}&rdquo;</strong> from{' '}
              <span className="text-amber-400">
                {confirmDeleteClip.folderName || 'Saved Clips'}
              </span>
              ? This action cannot be undone.
            </p>
            <div className="grid grid-cols-2 sm:flex items-center justify-end gap-2 pt-1 pb-2 sm:pb-0">
              <button
                type="button"
                onClick={() => setConfirmDeleteClip(null)}
                className="px-3.5 min-h-[46px] sm:min-h-0 sm:py-2 rounded-lg bg-[#1B1F29] hover:bg-[#252B3B] text-xs font-medium text-zinc-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const targetId = confirmDeleteClip.id;
                  setConfirmDeleteClip(null);
                  setPlayingVaultClipId((curr) => (curr === targetId ? null : curr));
                  await onDeleteAsset(targetId);
                }}
                className="px-4 min-h-[46px] sm:min-h-0 sm:py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
              >
                Yes, Delete Clip
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BULK DELETE CONFIRMATION MODAL */}
      {confirmBulkDelete && validSelectedIds.length > 0 && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-xl bg-[#13161D] border border-white/15 p-5 pb-safe space-y-4 shadow-2xl">
            <div className="sm:hidden w-10 h-1 bg-zinc-700 rounded-full mx-auto -mt-1 mb-2" />
            <h3 className="text-sm font-semibold text-white">
              Delete {validSelectedIds.length} Selected Clip{validSelectedIds.length === 1 ? '' : 's'}
            </h3>
            <p className="text-xs text-zinc-300 leading-relaxed">
              Are you sure you want to permanently delete{' '}
              <strong className="text-white">{validSelectedIds.length} selected files</strong> from
              your vault? This action cannot be undone.
            </p>
            <div className="grid grid-cols-2 sm:flex items-center justify-end gap-2 pt-1 pb-2 sm:pb-0">
              <button
                type="button"
                onClick={() => setConfirmBulkDelete(false)}
                className="px-3.5 min-h-[46px] sm:min-h-0 sm:py-2 rounded-lg bg-[#1B1F29] hover:bg-[#252B3B] text-xs font-medium text-zinc-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const targets = validSelectedIds.slice();
                  setConfirmBulkDelete(false);
                  setPlayingVaultClipId(null);
                  exitMultiSelect();
                  if (onDeleteAssetsBatch) {
                    await onDeleteAssetsBatch(targets);
                  } else {
                    for (const id of targets) await onDeleteAsset(id);
                  }
                }}
                className="px-4 min-h-[46px] sm:min-h-0 sm:py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
              >
                Yes, Delete All ({validSelectedIds.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {contextMenuClip && (
        <div className="fixed inset-0 z-60 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-xl bg-[#13161D] border border-white/15 p-5 space-y-4 shadow-2xl">
            <h3 className="text-sm font-semibold text-white truncate">
              Clip Options: {contextMenuClip.name}
            </h3>
            <p className="text-xs text-zinc-400">
              Download directly using browser default download in MP4 format.
            </p>
            <div className="space-y-2">
              <a
                href={contextMenuClip.url}
                download={`${contextMenuClip.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.mp4`}
                onClick={() => setContextMenuClip(null)}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold transition-colors"
              >
                <Download className="w-4 h-4" />
                Browser Default Download (.mp4)
              </a>
              <button
                type="button"
                onClick={() => {
                  setMultiSelectMode(true);
                  setSelectedVaultIds((prev) => (prev.includes(contextMenuClip.id) ? prev : [...prev, contextMenuClip.id]));
                  setContextMenuClip(null);
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#1B1F29] hover:bg-[#252B3B] border border-white/15 text-xs font-medium text-zinc-200 transition-colors"
              >
                Select for Batch Action
              </button>
              <button
                type="button"
                onClick={() => setContextMenuClip(null)}
                className="w-full py-2 text-xs text-zinc-400 hover:text-white"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
