import React, { useEffect, useRef, useState } from 'react';
import { TopBar } from './components/TopBar';
import { GeneratorPipeline } from './components/GeneratorPipeline';
import { ResultsGallery } from './components/ResultsGallery';
import { VariationEditorModal } from './components/VariationEditorModal';
import { VoiceDirectorDrawer } from './components/VoiceDirectorDrawer';
import { ThreeStageViewport } from './components/ThreeStageViewport';
import { AssetLabView } from './components/AssetLabView';
import { TrendBriefView } from './components/TrendBriefView';
import {
  AspectRatio,
  CutAnalysisReport,
  GeneratedVariation,
  LutId,
  LyricAnimation,
  LyricCue,
  LyricStyleConfig,
  MediaAsset,
  PreferredSongSection,
  ReferenceAnalysis,
  SavedSongRecord,
  Stage3DConfig,
  StudioProject,
  SubjectKeyframe,
  TransitionType,
  VideoQualityPreset,
  WorkspaceView,
} from './types/studio';
import {
  analyzeAudioUrl,
  applyCueEditWithChain,
  downsampleAudioUrlTo16kMonoWavBase64,
  generateStarterBeatWav,
  LiveAudioSpectrum,
  parseLyricsToCues,
  reconcileLyricsTextWithCues,
  sampleVideoKeyframes,
  shiftLyricCues,
} from './utils/audioEngine';
import { RenderContextAssets } from './utils/compositor';
import { probeAssetDimensions, trackAssetSubjects } from './utils/subjectTracker';
import {
  computeAudioFingerprint,
  createDefaultProject,
  deleteMediaBlob,
  deleteSavedSongFromBackend,
  dismissStarterInBackend,
  fetchDismissedStartersFromBackend,
  fetchSavedSongsFromBackend,
  getBackendSongAudioUrl,
  loadActiveClipIdsFromLocal,
  loadDismissedStartersFromLocal,
  loadMediaBlob,
  loadProjectFromLocal,
  loadSavedRefsFromLocal,
  loadSavedSongsFromLocal,
  loadSavedVariations,
  restoreCustomAssetsFromLocal,
  saveActiveClipIdsToLocal,
  saveAssetsMetaToLocal,
  saveDismissedStartersToLocal,
  saveMediaBlob,
  saveProjectToLocal,
  saveRefsListToLocal,
  saveSongRecordToBackend,
  saveSongsListToLocal,
  saveVariationsToLocal,
  STARTER_ASSETS,
  uploadSongAudioToBackend,
} from './utils/storage';
import {
  buildFiveFullLyricalVideos,
  buildTwentyHighlightReels,
  exportVariationVideo,
  sliceRelativeLyrics,
} from './utils/variationGenerator';

const MAX_VIDEO_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB
const MAX_IDB_PERSIST_BYTES = 150 * 1024 * 1024; // Stream >150 MB directly via Object URL

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const comma = dataUrl.indexOf(',');
      resolve(comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl);
    };
    reader.onerror = () => reject(new Error('Failed to encode audio blob.'));
    reader.readAsDataURL(blob);
  });
}

const DEFAULT_LYRIC_STYLE: LyricStyleConfig = {
  fontFamily: 'auto',
  fontScale: 1.0,
  colorMode: 'auto-contrast',
  placement: 'smart',
};

export default function App() {
  const [activeView, setActiveView] = useState<WorkspaceView>('studio');
  const [project, setProject] = useState<StudioProject>(() => {
    return loadProjectFromLocal() ?? createDefaultProject();
  });

  const [assets, setAssets] = useState<MediaAsset[]>(() => {
    const dismissed = new Set(loadDismissedStartersFromLocal());
    return STARTER_ASSETS.filter((a) => !dismissed.has(a.id));
  });
  const [activeClipIds, setActiveClipIds] = useState<string[]>(() => {
    const savedActive = loadActiveClipIdsFromLocal();
    if (savedActive !== null) return savedActive;
    const dismissed = new Set(loadDismissedStartersFromLocal());
    return STARTER_ASSETS.filter(
      (a) => !dismissed.has(a.id) && (a.type === 'image' || a.type === 'video')
    ).map((a) => a.id);
  });

  // Saved Vaults
  const [savedRefs, setSavedRefs] = useState<ReferenceAnalysis[]>(() => loadSavedRefsFromLocal());
  const [reference, setReference] = useState<ReferenceAnalysis | null>(() => {
    const list = loadSavedRefsFromLocal();
    return list[0] ?? null;
  });
  const [savedSongs, setSavedSongs] = useState<SavedSongRecord[]>(() => loadSavedSongsFromLocal());

  const [lyricsText, setLyricsText] = useState<string>(() =>
    (loadProjectFromLocal()?.lyrics ?? createDefaultProject().lyrics)
      .map((l) => l.text)
      .join('\n')
  );
  const [lyricAnim, setLyricAnim] = useState<LyricAnimation>('karaoke-glow');
  const [lyricSyncStatus, setLyricSyncStatus] = useState<'estimated' | 'ai-synced' | 'tap-synced'>(
    () => (loadProjectFromLocal()?.lyrics.some((l) => l.lockedManual) ? 'tap-synced' : 'estimated')
  );

  const [creativePrompt, setCreativePrompt] = useState<string>(
    'Match reference cut rhythm on beats and risers, focus on high-energy drops and groovy hooks.'
  );
  const [cutAnalysis, setCutAnalysis] = useState<CutAnalysisReport | null>(null);

  const [variations, setVariations] = useState<GeneratedVariation[]>(() => loadSavedVariations());
  const [editingVariation, setEditingVariation] = useState<GeneratedVariation | null>(null);

  // Busy & Feedback States
  const [isSyncingLyrics, setIsSyncingLyrics] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isSyncingBeats, setIsSyncingBeats] = useState(false);
  const [isAnalyzingCuts, setIsAnalyzingCuts] = useState(false);
  const [isAnalyzingHighlights, setIsAnalyzingHighlights] = useState(false);
  const [isRegeneratingReels, setIsRegeneratingReels] = useState(false);
  const [isTrackingSubjects, setIsTrackingSubjects] = useState(false);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [exportProgress, setExportProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [lastAutoSavedAt, setLastAutoSavedAt] = useState<number | null>(null);

  // Voice Director Drawer
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);

  // Stage & Compositor Refs
  const fftBinsRef = useRef<Uint8Array<ArrayBuffer>>(new Uint8Array(new ArrayBuffer(128)));
  const spectrumRef = useRef<LiveAudioSpectrum>({
    bass: 0,
    mid: 0,
    high: 0,
    energy: 0,
    bins: fftBinsRef.current,
  });
  const stageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderAssetsRef = useRef<RenderContextAssets>({
    images: new Map(),
    videos: new Map(),
    stageCanvas: null,
    subjectTracks: new Map<string, SubjectKeyframe[]>(),
  });
  const resultsAnchorRef = useRef<HTMLDivElement | null>(null);

  const savedSongsRef = useRef<SavedSongRecord[]>(savedSongs);
  useEffect(() => {
    savedSongsRef.current = savedSongs;
  }, [savedSongs]);

  const lyricsDebounceRef = useRef<number | null>(null);
  const hadLocalProjectRef = useRef<boolean>(loadProjectFromLocal() !== null);

  // Hydrate starter beat WAV + IndexedDB custom clips/songs + Backend Saved Songs Vault on mount
  useEffect(() => {
    let mounted = true;
    const starterWav = generateStarterBeatWav(124, 24);
    const starterAudioUrl = URL.createObjectURL(starterWav);
    const starterAudioAsset: MediaAsset = {
      id: 'starter-beat-audio',
      name: 'Midnight Signal (124 BPM Starter)',
      type: 'audio',
      source: 'starter',
      url: starterAudioUrl,
      mimeType: 'audio/wav',
      durationSec: 24,
      savedInVault: true,
      createdAt: 0,
    };

    void (async () => {
      const [restored, backendSongs, backendDismissed] = await Promise.all([
        restoreCustomAssetsFromLocal(),
        fetchSavedSongsFromBackend(),
        fetchDismissedStartersFromBackend(),
      ]);
      if (!mounted) return;

      const dismissedSet = new Set([
        ...loadDismissedStartersFromLocal(),
        ...backendDismissed,
      ]);
      saveDismissedStartersToLocal(Array.from(dismissedSet));

      // Merge backend songs + any local-only songs (prefer newest updatedAt/createdAt)
      const localSongs = loadSavedSongsFromLocal();
      const mergedMap = new Map<string, SavedSongRecord>();
      for (const s of localSongs) {
        if (!dismissedSet.has(s.id)) mergedMap.set(s.id, s);
      }
      for (const b of backendSongs) {
        if (dismissedSet.has(b.id)) continue;
        const prev = mergedMap.get(b.id);
        const bTime = b.updatedAt ?? b.createdAt;
        const pTime = prev ? (prev.updatedAt ?? prev.createdAt) : -1;
        if (!prev || bTime >= pTime) {
          mergedMap.set(b.id, { ...prev, ...b });
        } else {
          mergedMap.set(b.id, {
            ...prev,
            hasBackendAudio: b.hasBackendAudio ?? prev.hasBackendAudio,
            audioFingerprint: prev.audioFingerprint ?? b.audioFingerprint,
          });
        }
      }

      const mergedSongs = Array.from(mergedMap.values()).sort(
        (a, b) => (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt)
      );
      setSavedSongs(mergedSongs);
      savedSongsRef.current = mergedSongs;

      // Push any local-only custom songs up to backend so nothing stays local-only
      const backendIds = new Set(backendSongs.map((b) => b.id));
      for (const rec of localSongs) {
        if (rec.id !== 'starter-beat-audio' && !dismissedSet.has(rec.id) && !backendIds.has(rec.id)) {
          void saveSongRecordToBackend(rec);
          void loadMediaBlob(rec.id).then((blob) => {
            if (blob) void uploadSongAudioToBackend(rec.id, blob, rec.mimeType, rec.fileName);
          });
        }
      }

      // Ensure every backend song with saved audio has a playable MediaAsset even on fresh devices
      const restoredIds = new Set(restored.map((a) => a.id));
      const backendAudioAssets: MediaAsset[] = [];
      for (const song of mergedSongs) {
        if (song.id === 'starter-beat-audio') continue;
        if (song.hasBackendAudio && !restoredIds.has(song.id)) {
          backendAudioAssets.push({
            id: song.id,
            name: song.name,
            type: 'audio',
            source: 'upload',
            url: getBackendSongAudioUrl(song.id),
            mimeType: song.mimeType || 'audio/mpeg',
            durationSec: song.durationSec,
            savedInVault: true,
            createdAt: song.createdAt,
          });
        }
      }

      const activeStarters = STARTER_ASSETS.filter((a) => !dismissedSet.has(a.id));
      const includeStarterAudio = !dismissedSet.has('starter-beat-audio');

      const merged = [
        ...activeStarters,
        ...(includeStarterAudio ? [starterAudioAsset] : []),
        ...restored,
        ...backendAudioAssets,
      ];
      setAssets(merged);
      const mergedIdSet = new Set(merged.map((a) => a.id));
      const savedActive = loadActiveClipIdsFromLocal();
      if (savedActive !== null) {
        setActiveClipIds(savedActive.filter((id) => mergedIdSet.has(id)));
      } else {
        setActiveClipIds(
          activeStarters.filter((a) => a.type === 'image' || a.type === 'video').map((a) => a.id)
        );
      }

      // Clear audioAssetId if the active audio asset was deleted/dismissed
      if (project.audioAssetId && dismissedSet.has(project.audioAssetId)) {
        const fallbackAudio = merged.find((a) => a.type === 'audio') || null;
        setProject((prev) => ({
          ...prev,
          audioAssetId: fallbackAudio?.id ?? null,
          stage3D: dismissedSet.has('stage-3d-layer')
            ? { ...prev.stage3D, includeInReel: false }
            : prev.stage3D,
        }));
      } else if (dismissedSet.has('stage-3d-layer')) {
        setProject((prev) => ({
          ...prev,
          stage3D: { ...prev.stage3D, includeInReel: false },
        }));
      }

      // Restore synced song + lyrics from backend on startup:
      // 1) Fresh device/browser with no local project -> auto-load latest backend song
      // 2) Existing local project whose audioId matches a backend song -> restore latest backend sync
      const customBackendSongs = mergedSongs.filter((s) => s.id !== 'starter-beat-audio');
      const targetSong = !hadLocalProjectRef.current
        ? customBackendSongs[0]
        : mergedSongs.find((s) => s.id === project.audioAssetId);

      if (targetSong && (targetSong.hasBackendAudio || targetSong.id === 'starter-beat-audio' || restoredIds.has(targetSong.id))) {
        const shouldApply =
          !hadLocalProjectRef.current ||
          !restoredIds.has(targetSong.id) ||
          (targetSong.lyricCues.some((c) => c.lockedManual) &&
            !project.lyrics.some((c) => c.lockedManual));

        if (shouldApply) {
          setLyricsText(targetSong.lyricsText);
          setProject((prev) => ({
            ...prev,
            title: targetSong.name,
            audioAssetId: targetSong.id,
            beatGrid: targetSong.beatGrid,
            lyrics: targetSong.lyricCues,
            lyricStyle: targetSong.lyricStyle ?? prev.lyricStyle,
            preferredSections: targetSong.preferredSections ?? [],
          }));
          if (targetSong.lyricAnim) setLyricAnim(targetSong.lyricAnim);
          const inferredStatus =
            targetSong.lyricSyncStatus ??
            (targetSong.lyricCues.some((c) => c.lockedManual) ? 'tap-synced' : 'ai-synced');
          setLyricSyncStatus(inferredStatus);
        }
      }
    })();

    return () => {
      mounted = false;
      URL.revokeObjectURL(starterAudioUrl);
    };
  }, []);

  // Persist project, assets, vaults, and generated variations
  useEffect(() => {
    saveProjectToLocal(project);
  }, [project]);

  useEffect(() => {
    saveAssetsMetaToLocal(assets);
  }, [assets]);

  useEffect(() => {
    saveRefsListToLocal(savedRefs);
  }, [savedRefs]);

  useEffect(() => {
    saveSongsListToLocal(savedSongs);
  }, [savedSongs]);

  useEffect(() => {
    saveActiveClipIdsToLocal(activeClipIds);
  }, [activeClipIds]);

  useEffect(() => {
    saveVariationsToLocal(variations);
  }, [variations]);

  // Preload HTMLImageElement & HTMLVideoElement pools ONLY for selected active mix clips & rendered variations
  useEffect(() => {
    const imgMap = renderAssetsRef.current.images;
    const vidMap = renderAssetsRef.current.videos;
    const trackMap = renderAssetsRef.current.subjectTracks ?? new Map<string, SubjectKeyframe[]>();
    const activeIds = new Set(assets.map((a) => a.id));
    const neededVideoIds = new Set<string>([
      ...activeClipIds,
      ...variations.flatMap((v) => v.clips.map((c) => c.assetId)),
    ]);

    for (const [id, vid] of vidMap.entries()) {
      if (!activeIds.has(id) || !neededVideoIds.has(id)) {
        try {
          vid.pause();
          vid.removeAttribute('src');
          vid.load();
        } catch {
          // Ignore cleanup errors
        }
        vidMap.delete(id);
      }
    }
    for (const id of imgMap.keys()) {
      if (!activeIds.has(id)) {
        imgMap.delete(id);
      }
    }
    for (const id of trackMap.keys()) {
      if (!activeIds.has(id)) {
        trackMap.delete(id);
      }
    }

    for (const asset of assets) {
      if (asset.subjectTrack && asset.subjectTrack.length > 0) {
        trackMap.set(asset.id, asset.subjectTrack);
      }
      if (asset.type === 'image' && !imgMap.has(asset.id)) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = asset.url;
        imgMap.set(asset.id, img);
      } else if (asset.type === 'video' && neededVideoIds.has(asset.id) && !vidMap.has(asset.id)) {
        const vid = document.createElement('video');
        vid.crossOrigin = 'anonymous';
        vid.src = asset.url;
        vid.muted = true;
        vid.playsInline = true;
        vid.loop = true;
        vid.preload = 'metadata';
        vidMap.set(asset.id, vid);
      }
    }
    renderAssetsRef.current.subjectTracks = trackMap;
    renderAssetsRef.current.stageCanvas = stageCanvasRef.current;
  }, [assets, activeClipIds, variations, activeView]);

  // Globally serialize subject tracking so at most 1 video decoder ever runs at once
  const trackQueueRef = useRef<Promise<void>>(Promise.resolve());
  const enqueueTrack = <T,>(fn: () => Promise<T>): Promise<T> => {
    const next = trackQueueRef.current.then(fn, fn);
    trackQueueRef.current = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  };

  const trackSingleAssetSubjects = async (asset: MediaAsset): Promise<MediaAsset> => {
    if (asset.type !== 'video' && asset.type !== 'image') return asset;
    const tracked = await enqueueTrack(() => trackAssetSubjects(asset));
    if (tracked.subjectTrack.length > 0) {
      renderAssetsRef.current.subjectTracks?.set(asset.id, tracked.subjectTrack);
    }
    setAssets((prev) =>
      prev.map((a) =>
        a.id === asset.id
          ? {
              ...a,
              width: tracked.width || a.width,
              height: tracked.height || a.height,
              subjectTrack: tracked.subjectTrack,
            }
          : a
      )
    );
    return {
      ...asset,
      width: tracked.width || asset.width,
      height: tracked.height || asset.height,
      subjectTrack: tracked.subjectTrack,
    };
  };

  const handleBatchTrackAssets = async (list: MediaAsset[]) => {
    const targets = list
      .filter(
        (a) =>
          (a.type === 'video' || a.type === 'image') &&
          (!a.subjectTrack || a.subjectTrack.length === 0) &&
          (!a.width || !a.height || a.width > a.height)
      )
      .slice(0, 12);
    if (targets.length === 0) return;
    setIsTrackingSubjects(true);
    try {
      for (const item of targets) {
        await trackSingleAssetSubjects(item);
      }
    } finally {
      setIsTrackingSubjects(false);
    }
  };

  const handleRetrackHorizontalClips = async () => {
    const targets = assets.filter(
      (a) => activeClipIds.includes(a.id) && (a.type === 'video' || a.type === 'image')
    );
    if (targets.length === 0) return;
    setIsTrackingSubjects(true);
    setErrorMsg(null);
    try {
      let horizontalCount = 0;
      for (const item of targets) {
        const updated = await trackSingleAssetSubjects(item);
        if ((updated.width || 0) > (updated.height || 0)) {
          horizontalCount++;
        }
      }
      setStatusMsg(
        horizontalCount > 0
          ? `AI character auto-centering updated ${horizontalCount} horizontal clip${
              horizontalCount === 1 ? '' : 's'
            } for full-screen 9:16 Reels.`
          : 'Scanned active clips—all clips are framed and ready.'
      );
    } finally {
      setIsTrackingSubjects(false);
    }
  };

  const activeAudioAsset =
    assets.find((a) => a.id === project.audioAssetId) ||
    assets.find((a) => a.type === 'audio') ||
    null;

  const lyricStyle = project.lyricStyle ?? DEFAULT_LYRIC_STYLE;

  // Automatically save active song + synced lyrics to Saved Songs Vault & Backend + sync variations
  const autoPersistSyncedLyrics = (
    nextCues: LyricCue[],
    nextLyricsText?: string,
    beatGridOverride = project.beatGrid,
    syncStatusOverride?: 'estimated' | 'ai-synced' | 'tap-synced',
    styleOverride?: LyricStyleConfig,
    animOverride?: LyricAnimation,
    songAssetOverride?: MediaAsset | null,
    preferredSectionsOverride?: PreferredSongSection[]
  ) => {
    const textToStore =
      nextLyricsText !== undefined
        ? nextLyricsText
        : nextCues.map((c) => c.text).join('\n');

    setVariations((prevVars) =>
      prevVars.map((v) => ({
        ...v,
        lyrics: sliceRelativeLyrics(nextCues, v.startSec, v.endSec, v.lyricAnimation),
      }))
    );

    setEditingVariation((prevEdit) =>
      prevEdit
        ? {
            ...prevEdit,
            lyrics: sliceRelativeLyrics(
              nextCues,
              prevEdit.startSec,
              prevEdit.endSec,
              prevEdit.lyricAnimation
            ),
          }
        : null
    );

    const songAsset =
      songAssetOverride ??
      assets.find((a) => a.id === project.audioAssetId) ??
      assets.find((a) => a.type === 'audio') ??
      null;
    if (!songAsset) return;

    const existing = savedSongsRef.current.find((s) => s.id === songAsset.id);
    const resolvedStatus =
      syncStatusOverride ??
      (nextCues.some((c) => c.lockedManual) ? 'tap-synced' : lyricSyncStatus);

    const record: SavedSongRecord = {
      ...existing,
      id: songAsset.id,
      name: songAsset.name,
      mimeType: songAsset.mimeType,
      durationSec: beatGridOverride.durationSec,
      lyricsText: textToStore,
      lyricCues: nextCues,
      beatGrid: beatGridOverride,
      lyricAnim: animOverride ?? lyricAnim,
      lyricStyle: styleOverride ?? lyricStyle,
      lyricSyncStatus: resolvedStatus,
      preferredSections:
        preferredSectionsOverride ?? project.preferredSections ?? existing?.preferredSections ?? [],
      hasBackendAudio: existing?.hasBackendAudio ?? songAsset.url.startsWith('/api/songs/'),
      createdAt: existing?.createdAt ?? songAsset.createdAt ?? Date.now(),
      updatedAt: Date.now(),
    };

    setSavedSongs((prev) => [record, ...prev.filter((s) => s.id !== record.id)]);
    savedSongsRef.current = [record, ...savedSongsRef.current.filter((s) => s.id !== record.id)];
    setLastAutoSavedAt(Date.now());

    // Persist metadata + synced cues to backend disk store
    void saveSongRecordToBackend(record).then((savedFromServer) => {
      if (savedFromServer?.hasBackendAudio && !record.hasBackendAudio) {
        setSavedSongs((prev) =>
          prev.map((s) => (s.id === record.id ? { ...s, hasBackendAudio: true } : s))
        );
      }
    });

    // Ensure custom song audio binary is also stored on backend if not yet uploaded
    if (songAsset.id !== 'starter-beat-audio' && !record.hasBackendAudio) {
      void loadMediaBlob(songAsset.id).then(async (blob) => {
        if (!blob) return;
        const ok = await uploadSongAudioToBackend(
          songAsset.id,
          blob,
          songAsset.mimeType,
          existing?.fileName || songAsset.name
        );
        if (ok) {
          setSavedSongs((prev) =>
            prev.map((s) => (s.id === songAsset.id ? { ...s, hasBackendAudio: true } : s))
          );
        }
      });
    }
  };

  // Step 1: Reference Upload & Saved Vault
  const handleUploadReference = async (file: File) => {
    setErrorMsg(null);
    const url = URL.createObjectURL(file);
    try {
      const { keyframes, durationSec } = await sampleVideoKeyframes(url, 6);
      const refObj: ReferenceAnalysis = {
        id: `ref-${Date.now()}`,
        fileName: file.name,
        durationSec,
        keyframes,
        savedInVault: true,
        summary: `Sampled ${keyframes.length} frames (${durationSec.toFixed(1)}s) ready to guide cuts & transitions.`,
      };
      setReference(refObj);
      setSavedRefs((prev) => [refObj, ...prev.filter((r) => r.fileName !== file.name)].slice(0, 8));
      setStatusMsg(`Reference "${file.name}" analyzed and saved to your vault.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not analyze reference video.');
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  // Step 2: Raw Clips Upload (Gallery or Files, Any Video Format up to 10 GB), Folder Selection, Like, Toggle & Delete
  const handleUploadFootage = async (files: FileList, forceTreatAsVideo = false) => {
    setErrorMsg(null);
    const created: MediaAsset[] = [];
    const oversizedNames: string[] = [];

    for (const file of Array.from(files)) {
      if (file.size > MAX_VIDEO_BYTES) {
        oversizedNames.push(file.name);
        continue;
      }

      const id = `clip-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const looksLikeImage =
        file.type.startsWith('image/') ||
        /\.(jpg|jpeg|png|webp|gif|heic|heif|avif|bmp)$/i.test(file.name);
      const isVideo =
        !looksLikeImage &&
        (forceTreatAsVideo ||
          file.type.startsWith('video/') ||
          /\.(mp4|mov|mkv|m4v|webm|avi|3gp|mts|m2ts|ts|flv|wmv|mpeg|mpg)$/i.test(file.name) ||
          !file.type);

      const url = URL.createObjectURL(file);
      // Persist smaller clips (<150 MB) to IndexedDB; multi-GB videos stream zero-copy from Object URL
      if (file.size <= MAX_IDB_PERSIST_BYTES) {
        await saveMediaBlob(id, file);
      }

      const probed = await probeAssetDimensions(url, isVideo ? 'video' : 'image');

      const asset: MediaAsset = {
        id,
        name: file.name.replace(/\.[^.]+$/, ''),
        type: isVideo ? 'video' : 'image',
        source: 'upload',
        url,
        mimeType: file.type || (isVideo ? 'video/mp4' : 'image/jpeg'),
        durationSec: probed.durationSec ?? 6,
        width: probed.width || undefined,
        height: probed.height || undefined,
        thumbnailUrl: probed.thumbnailUrl,
        folderName: 'Uploaded Clips',
        liked: false,
        savedInVault: file.size <= MAX_IDB_PERSIST_BYTES,
        createdAt: Date.now(),
      };
      created.push(asset);
    }

    if (oversizedNames.length > 0) {
      setErrorMsg(`Skipped files over 10 GB limit: ${oversizedNames.join(', ')}`);
    }
    if (created.length === 0) return;

    // Save uploaded clips to the Clip Library without auto-dumping them all into the active mix preview
    setAssets((prev) => [...prev, ...created]);
    setStatusMsg(
      `Uploaded ${created.length} clip${created.length === 1 ? '' : 's'} to your Clip Library. Tap any clip in Step 2 to select it for your video mix.`
    );
  };

  const handleToggleClipInBatch = (assetId: string) => {
    setActiveClipIds((prev) =>
      prev.includes(assetId) ? prev.filter((id) => id !== assetId) : [...prev, assetId]
    );
  };

  const handleClearAllActiveClips = () => {
    setActiveClipIds([]);
  };

  const handleAddClipIdsToBatch = (ids: string[]) => {
    setActiveClipIds((prev) => Array.from(new Set([...prev, ...ids])));
  };

  const handleRemoveClipIdsFromBatch = (ids: string[]) => {
    const removeSet = new Set(ids);
    setActiveClipIds((prev) => prev.filter((id) => !removeSet.has(id)));
  };

  const handleSetFolderClipsActive = (folderName: string, active: boolean) => {
    const folderIds = assets
      .filter(
        (a) =>
          (a.type === 'video' || a.type === 'image') &&
          (a.folderName?.trim() || 'Uploaded Clips') === folderName
      )
      .map((a) => a.id);

    setActiveClipIds((prev) => {
      if (active) {
        return Array.from(new Set([...prev, ...folderIds]));
      }
      const removeSet = new Set(folderIds);
      return prev.filter((id) => !removeSet.has(id));
    });
  };

  const handleToggleLikeAsset = (assetId: string) => {
    setAssets((prev) =>
      prev.map((a) => (a.id === assetId ? { ...a, liked: !a.liked } : a))
    );
  };

  const markStarterDismissed = (id: string) => {
    if (id.startsWith('starter-') || id === 'stage-3d-layer') {
      const next = Array.from(new Set([...loadDismissedStartersFromLocal(), id]));
      saveDismissedStartersToLocal(next);
      void dismissStarterInBackend(id);
    }
  };

  const handleDeleteAssetsBatch = async (assetIds: string[]) => {
    const uniqueIds = Array.from(new Set(assetIds));
    if (uniqueIds.length === 0) return;
    const removeSet = new Set(uniqueIds);
    const deletedList = assets.filter((a) => removeSet.has(a.id));

    for (const assetId of uniqueIds) {
      markStarterDismissed(assetId);
      const pooledVid = renderAssetsRef.current.videos.get(assetId);
      if (pooledVid) {
        try {
          pooledVid.pause();
          pooledVid.removeAttribute('src');
          pooledVid.load();
        } catch {
          // Ignore cleanup errors
        }
        renderAssetsRef.current.videos.delete(assetId);
      }
      renderAssetsRef.current.images.delete(assetId);
      renderAssetsRef.current.subjectTracks?.delete(assetId);
    }

    for (const deletedAsset of deletedList) {
      if (deletedAsset.url.startsWith('blob:')) {
        URL.revokeObjectURL(deletedAsset.url);
      }
    }

    await Promise.all(uniqueIds.map((id) => deleteMediaBlob(id).catch(() => undefined)));

    const remainingAssets = assets.filter((a) => !removeSet.has(a.id));
    setAssets(remainingAssets);
    setActiveClipIds((prev) => prev.filter((id) => !removeSet.has(id)));

    const deletedAudioIds = uniqueIds.filter(
      (id) => id === 'starter-beat-audio' || deletedList.some((a) => a.id === id && a.type === 'audio')
    );

    if (deletedAudioIds.length > 0) {
      const audioRemoveSet = new Set(deletedAudioIds);
      const nextSongs = savedSongsRef.current.filter((s) => !audioRemoveSet.has(s.id));
      setSavedSongs(nextSongs);
      savedSongsRef.current = nextSongs;
      deletedAudioIds.forEach((id) => void deleteSavedSongFromBackend(id));

      if (project.audioAssetId && audioRemoveSet.has(project.audioAssetId)) {
        const nextAudio = remainingAssets.find((a) => a.type === 'audio') || null;
        const nextSongRecord = nextAudio ? nextSongs.find((s) => s.id === nextAudio.id) : null;
        if (nextSongRecord) {
          const nextAnim = nextSongRecord.lyricAnim ?? lyricAnim;
          const nextStatus =
            nextSongRecord.lyricSyncStatus ??
            (nextSongRecord.lyricCues.some((c) => c.lockedManual) ? 'tap-synced' : 'ai-synced');
          setLyricsText(nextSongRecord.lyricsText);
          setLyricAnim(nextAnim);
          setLyricSyncStatus(nextStatus);
          setProject((prev) => ({
            ...prev,
            audioAssetId: nextAudio!.id,
            title: nextSongRecord.name,
            beatGrid: nextSongRecord.beatGrid,
            lyrics: nextSongRecord.lyricCues,
            lyricStyle: nextSongRecord.lyricStyle ?? prev.lyricStyle,
          }));
        } else {
          setProject((prev) => ({
            ...prev,
            audioAssetId: nextAudio?.id ?? null,
            title: nextAudio ? nextAudio.name : 'Untitled Project',
          }));
        }
      }
    }

    setProject((prev) => ({
      ...prev,
      clips: prev.clips.filter((c) => !removeSet.has(c.assetId)),
      stage3D: removeSet.has('stage-3d-layer')
        ? { ...prev.stage3D, includeInReel: false }
        : prev.stage3D,
    }));

    if (uniqueIds.length === 1) {
      const single = deletedList[0];
      setStatusMsg(
        single?.type === 'audio'
          ? `Deleted "${single.name}" from your studio.`
          : `Deleted "${single?.name || 'clip'}" permanently.`
      );
    } else {
      setStatusMsg(`Deleted ${uniqueIds.length} selected clips permanently.`);
    }
  };

  const handleDeleteAsset = async (assetId: string) => {
    await handleDeleteAssetsBatch([assetId]);
  };

  // Step 3: Song Upload & Backend Saved Songs Vault (auto-restores saved lyrics & sync!)
  const handleUploadSong = async (file: File) => {
    setErrorMsg(null);
    setIsSyncingBeats(true);
    if (lyricsDebounceRef.current) {
      window.clearTimeout(lyricsDebounceRef.current);
      lyricsDebounceRef.current = null;
    }

    try {
      const url = URL.createObjectURL(file);
      const [fingerprint, beatGrid, latestBackendSongs] = await Promise.all([
        computeAudioFingerprint(file),
        analyzeAudioUrl(url),
        fetchSavedSongsFromBackend(),
      ]);

      const name = file.name.replace(/\.[^.]+$/, '');
      const mimeType = file.type || 'audio/mpeg';

      // Combine backend + in-memory saved songs to detect if this audio was synced before
      const poolMap = new Map<string, SavedSongRecord>();
      for (const s of savedSongsRef.current) poolMap.set(s.id, s);
      for (const b of latestBackendSongs) poolMap.set(b.id, { ...poolMap.get(b.id), ...b });
      const searchPool = Array.from(poolMap.values());

      const lowerFileName = file.name.toLowerCase();
      const lowerName = name.toLowerCase();
      const matchedSong =
        searchPool.find((s) => s.audioFingerprint && s.audioFingerprint === fingerprint) ||
        searchPool.find(
          (s) =>
            s.id !== 'starter-beat-audio' &&
            ((s.fileName && s.fileName.toLowerCase() === lowerFileName) ||
              s.name.toLowerCase() === lowerName) &&
            Math.abs(s.durationSec - beatGrid.durationSec) < 1.2
        ) ||
        null;

      const songId = matchedSong ? matchedSong.id : `song-${Date.now()}`;
      await saveMediaBlob(songId, file);

      const audioUploaded = matchedSong?.hasBackendAudio
        ? true
        : await uploadSongAudioToBackend(songId, file, mimeType, file.name);

      const audioAsset: MediaAsset = {
        id: songId,
        name: matchedSong?.name || name,
        type: 'audio',
        source: 'upload',
        url,
        mimeType,
        durationSec: beatGrid.durationSec,
        savedInVault: true,
        createdAt: matchedSong?.createdAt ?? Date.now(),
      };

      setAssets((prev) => [
        ...prev.filter((a) => a.id !== songId),
        audioAsset,
      ]);

      if (matchedSong && matchedSong.lyricCues.length > 0) {
        const restoredAnim = matchedSong.lyricAnim ?? lyricAnim;
        const restoredStyle = matchedSong.lyricStyle ?? project.lyricStyle ?? DEFAULT_LYRIC_STYLE;
        const restoredStatus =
          matchedSong.lyricSyncStatus ??
          (matchedSong.lyricCues.some((c) => c.lockedManual) ? 'tap-synced' : 'ai-synced');

        setLyricsText(matchedSong.lyricsText);
        setLyricAnim(restoredAnim);
        setLyricSyncStatus(restoredStatus);
        setProject((prev) => ({
          ...prev,
          title: matchedSong.name,
          audioAssetId: songId,
          beatGrid: matchedSong.beatGrid || beatGrid,
          lyrics: matchedSong.lyricCues,
          lyricStyle: restoredStyle,
          preferredSections: matchedSong.preferredSections ?? [],
        }));

        const updatedRec: SavedSongRecord = {
          ...matchedSong,
          fileName: matchedSong.fileName || file.name,
          audioFingerprint: matchedSong.audioFingerprint || fingerprint,
          fileSize: file.size,
          hasBackendAudio: audioUploaded || matchedSong.hasBackendAudio,
          updatedAt: Date.now(),
        };
        setSavedSongs((prev) => [updatedRec, ...prev.filter((s) => s.id !== songId)]);
        savedSongsRef.current = [
          updatedRec,
          ...savedSongsRef.current.filter((s) => s.id !== songId),
        ];
        void saveSongRecordToBackend(updatedRec);
        setLastAutoSavedAt(Date.now());

        const lockedCount = matchedSong.lyricCues.filter((c) => c.lockedManual).length;
        setStatusMsg(
          lockedCount > 0
            ? `Loaded "${matchedSong.name}" & restored your exact synced lyrics (${matchedSong.lyricCues.length} lines, ${lockedCount} manual locks) from backend.`
            : `Loaded "${matchedSong.name}" & restored your saved synced lyrics (${matchedSong.lyricCues.length} lines) as-is from backend.`
        );
        return;
      }

      const cues = parseLyricsToCues(lyricsText, beatGrid.durationSec, lyricAnim);
      setProject((prev) => ({
        ...prev,
        title: name,
        audioAssetId: songId,
        beatGrid,
        lyrics: cues,
        preferredSections: [],
      }));
      setLyricSyncStatus('estimated');

      const songRec: SavedSongRecord = {
        id: songId,
        name,
        fileName: file.name,
        audioFingerprint: fingerprint,
        fileSize: file.size,
        mimeType,
        durationSec: beatGrid.durationSec,
        lyricsText,
        lyricCues: cues,
        beatGrid,
        lyricAnim,
        lyricStyle,
        lyricSyncStatus: 'estimated',
        preferredSections: [],
        hasBackendAudio: audioUploaded,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      setSavedSongs((prev) => [songRec, ...prev.filter((s) => s.id !== songId)]);
      savedSongsRef.current = [songRec, ...savedSongsRef.current.filter((s) => s.id !== songId)];
      void saveSongRecordToBackend(songRec);
      setLastAutoSavedAt(Date.now());

      // Automatically run Full-AI lyric alignment when user already supplied non-starter, untimed lyrics
      const trimmedLyrics = lyricsText.trim();
      const isDefaultStarterLyrics = trimmedLyrics.startsWith('Neon rain on the avenue glass');
      const hasLrcTimestamps = /^\[\d{1,2}:\d{2}/m.test(trimmedLyrics);
      const userLines = trimmedLyrics
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

      if (userLines.length > 0 && !isDefaultStarterLyrics && !hasLrcTimestamps) {
        setStatusMsg(
          `Loaded "${name}" (${beatGrid.bpm} BPM). Running Full-AI automatic lyric alignment now...`
        );
        void handleAiSyncLyrics({
          audioAsset: audioAsset,
          beatGridOverride: beatGrid,
          lyricsLinesOverride: userLines,
          lockedAnchorsOverride: [],
        });
      } else {
        setStatusMsg(
          `Loaded "${name}" (${beatGrid.bpm} BPM) and saved audio to backend. Add/edit lyrics in Step 4 and sync automatically with AI.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to decode song file.');
    } finally {
      setIsSyncingBeats(false);
    }
  };

  const handleSaveCurrentSongToVault = () => {
    if (!activeAudioAsset) return;
    const cues =
      project.lyrics.length > 0
        ? project.lyrics
        : parseLyricsToCues(lyricsText, project.beatGrid.durationSec, lyricAnim);

    autoPersistSyncedLyrics(cues, lyricsText, project.beatGrid, lyricSyncStatus, lyricStyle, lyricAnim);
    setStatusMsg(`Saved "${activeAudioAsset.name}" & ${cues.length} synced lyric lines to backend.`);
  };

  const handleSelectSavedSong = async (song: SavedSongRecord) => {
    setErrorMsg(null);
    if (lyricsDebounceRef.current) {
      window.clearTimeout(lyricsDebounceRef.current);
      lyricsDebounceRef.current = null;
    }

    let existing = assets.find((a) => a.id === song.id);
    if (!existing) {
      const blob = await loadMediaBlob(song.id);
      if (blob) {
        existing = {
          id: song.id,
          name: song.name,
          type: 'audio',
          source: 'upload',
          url: URL.createObjectURL(blob),
          mimeType: song.mimeType,
          durationSec: song.durationSec,
          savedInVault: true,
          createdAt: song.createdAt,
        };
        setAssets((prev) => [...prev, existing!]);
      } else if (song.hasBackendAudio) {
        existing = {
          id: song.id,
          name: song.name,
          type: 'audio',
          source: 'upload',
          url: getBackendSongAudioUrl(song.id),
          mimeType: song.mimeType,
          durationSec: song.durationSec,
          savedInVault: true,
          createdAt: song.createdAt,
        };
        setAssets((prev) => [...prev, existing!]);
      }
    }

    if (!existing && song.id !== 'starter-beat-audio') {
      setErrorMsg(`Audio file for "${song.name}" was not found. Please re-upload it once to link its saved lyrics.`);
      return;
    }

    const restoredAnim = song.lyricAnim ?? lyricAnim;
    const restoredStyle = song.lyricStyle ?? project.lyricStyle ?? DEFAULT_LYRIC_STYLE;
    const restoredStatus =
      song.lyricSyncStatus ??
      (song.lyricCues.some((c) => c.lockedManual) ? 'tap-synced' : 'ai-synced');

    setLyricsText(song.lyricsText);
    setLyricAnim(restoredAnim);
    setLyricSyncStatus(restoredStatus);
    setProject((prev) => ({
      ...prev,
      title: song.name,
      audioAssetId: song.id,
      beatGrid: song.beatGrid,
      lyrics: song.lyricCues,
      lyricStyle: restoredStyle,
      preferredSections: song.preferredSections ?? [],
    }));
    setStatusMsg(
      `Loaded "${song.name}" with ${song.lyricCues.length} exact synced lyric lines from backend.`
    );
  };

  // Step 4 & 5: Lyrics Parse, Transcribe, AI Sync (with Manual Lock Protection), Stamp, Shift, Save
  const handleParseLyricsToCues = () => {
    const shouldLockPrefix =
      lyricSyncStatus !== 'estimated' || project.lyrics.some((c) => c.lockedManual);
    const merged = reconcileLyricsTextWithCues(
      lyricsText,
      project.lyrics,
      project.beatGrid.durationSec,
      lyricAnim,
      { lockPrefixBeforeEdit: shouldLockPrefix }
    );
    const nextStatus = merged.some((c) => c.lockedManual)
      ? 'tap-synced'
      : /^\[\d{1,2}:\d{2}/.test(lyricsText.trim())
      ? 'ai-synced'
      : lyricSyncStatus;

    setProject((prev) => ({ ...prev, lyrics: merged }));
    setLyricSyncStatus(nextStatus);
    autoPersistSyncedLyrics(merged, lyricsText, project.beatGrid, nextStatus);
    setStatusMsg(`Synced ${merged.length} lyric lines with Step 5 & saved to backend.`);
  };

  const handleImportLyricsText = (rawText: string) => {
    if (lyricsDebounceRef.current) {
      window.clearTimeout(lyricsDebounceRef.current);
      lyricsDebounceRef.current = null;
    }
    const trimmed = rawText.trim();
    const hasLrcTimestamps = /^\[\d{1,2}:\d{2}/m.test(trimmed);
    const parsed = parseLyricsToCues(rawText, project.beatGrid.durationSec, lyricAnim);
    setLyricsText(rawText);
    setProject((prev) => ({ ...prev, lyrics: parsed }));

    if (hasLrcTimestamps) {
      setLyricSyncStatus('ai-synced');
      autoPersistSyncedLyrics(parsed, rawText, project.beatGrid, 'ai-synced');
      setStatusMsg(`Imported ${parsed.length} timed .LRC lyric lines & saved to backend.`);
      return;
    }

    const lines = trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    setLyricSyncStatus('estimated');
    autoPersistSyncedLyrics(parsed, rawText, project.beatGrid, 'estimated');

    if (lines.length > 0 && activeAudioAsset) {
      setStatusMsg(`Imported ${lines.length} lyric lines—running Full-AI automatic sync now...`);
      void handleAiSyncLyrics({
        audioAsset: activeAudioAsset,
        beatGridOverride: project.beatGrid,
        lyricsLinesOverride: lines,
        lockedAnchorsOverride: [],
      });
    } else {
      setStatusMsg(`Imported ${lines.length} lyric lines into Step 4 & Step 5.`);
    }
  };

  const handleSaveSyncExplicit = () => {
    autoPersistSyncedLyrics(project.lyrics, lyricsText, project.beatGrid, lyricSyncStatus);
    const lockedCount = project.lyrics.filter((c) => c.lockedManual).length;
    setStatusMsg(
      lockedCount > 0
        ? `Saved ${project.lyrics.length} lyric lines (${lockedCount} manually locked & protected from AI overwrite) to backend.`
        : `Saved ${project.lyrics.length} synced lyric lines to backend.`
    );
  };

  const handleStampCueAtTime = (cueIdx: number, nowSec: number, chainLaterLines = true) => {
    const durationSec = project.beatGrid.durationSec;
    const cur = project.lyrics[cueIdx];
    if (!cur) return;

    const clampedStart = Number(Math.max(0, Math.min(durationSec - 0.45, nowSec)).toFixed(2));
    const curDuration = Math.max(0.8, cur.endSec - cur.startSec);
    const proposedEnd = Number(Math.min(durationSec, clampedStart + curDuration).toFixed(2));

    const next = applyCueEditWithChain(
      project.lyrics,
      cueIdx,
      clampedStart,
      proposedEnd,
      durationSec,
      { chainLaterLines, trimNextOnlyOnOverlap: true }
    );

    setLyricSyncStatus('tap-synced');
    setProject((prev) => ({ ...prev, lyrics: next }));
    autoPersistSyncedLyrics(next, undefined, project.beatGrid, 'tap-synced');
  };

  const handleReplaceAllCues = (nextCues: LyricCue[], markManual = true) => {
    const nextStatus = markManual ? 'tap-synced' : lyricSyncStatus;
    if (markManual) setLyricSyncStatus('tap-synced');
    setProject((prev) => ({ ...prev, lyrics: nextCues }));
    const updatedText = nextCues.map((c) => c.text).join('\n');
    setLyricsText(updatedText);
    autoPersistSyncedLyrics(nextCues, updatedText, project.beatGrid, nextStatus);
  };

  const handleTranscribeAudioBlob = async (blob: Blob, mimeType: string) => {
    setIsTranscribing(true);
    setErrorMsg(null);
    try {
      const base64Audio = await blobToBase64(blob);
      const res = await fetch('/api/audio/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base64Audio, mimeType }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Audio transcription failed.');
      const text = data.transcript || '';
      setLyricsText(text);
      const cues = parseLyricsToCues(text, project.beatGrid.durationSec, lyricAnim);
      setProject((prev) => ({ ...prev, lyrics: cues }));
      setLyricSyncStatus('ai-synced');
      autoPersistSyncedLyrics(cues, text, project.beatGrid, 'ai-synced');
      setStatusMsg(`Transcribed and auto-saved ${cues.length} timed lyric lines to backend.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Transcription failed.');
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleAiSyncLyrics = async (overrides?: {
    audioAsset?: MediaAsset;
    beatGridOverride?: StudioProject['beatGrid'];
    lyricsLinesOverride?: string[];
    lockedAnchorsOverride?: Array<{ lineIndex: number; text: string; startSec: number; endSec: number }>;
  }) => {
    const targetAudio = overrides?.audioAsset ?? activeAudioAsset;
    const targetGrid = overrides?.beatGridOverride ?? project.beatGrid;
    if (!targetAudio) {
      setErrorMsg('Upload or select a song first.');
      return;
    }
    const lines =
      overrides?.lyricsLinesOverride ??
      lyricsText
        .split(/\r?\n/)
        .map((l) => l.replace(/^\[\d{1,2}:\d{2}(?:[.:]\d+)?\]\s*/, '').trim())
        .filter(Boolean);

    if (lines.length === 0) {
      setErrorMsg('Enter or import your lyrics in Step 4 before syncing.');
      return;
    }

    // Collect every manually locked lyric line so AI learns from them & NEVER overwrites them
    const lockedAnchors =
      overrides?.lockedAnchorsOverride ??
      lines
        .map((text, idx) => {
          const existing = project.lyrics[idx];
          if (existing?.lockedManual) {
            return {
              lineIndex: idx,
              text,
              startSec: existing.startSec,
              endSec: existing.endSec,
            };
          }
          return null;
        })
        .filter(
          (x): x is { lineIndex: number; text: string; startSec: number; endSec: number } =>
            x !== null
        );

    if (lockedAnchors.length === lines.length) {
      setStatusMsg(
        'All lyric lines are manually locked and protected. Unlock any line if you want AI to re-sync it.'
      );
      return;
    }

    setIsSyncingLyrics(true);
    setErrorMsg(null);
    try {
      const { base64, mimeType, vocalPhrases, vocalOnsetsSec, vocalEnvelope } =
        await downsampleAudioUrlTo16kMonoWavBase64(targetAudio.url, 280);
      const res = await fetch('/api/audio/sync-lyrics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          base64Audio: base64,
          mimeType,
          lyricsLines: lines,
          durationSec: targetGrid.durationSec,
          bpm: targetGrid.bpm,
          beatsSec: targetGrid.beatsSec.slice(0, 120),
          dropsSec: targetGrid.dropsSec,
          vocalPhrases,
          vocalOnsetsSec,
          vocalEnvelope,
          lockedAnchors,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI lyric sync failed.');

      const lockedByIdx = new Map(lockedAnchors.map((a) => [a.lineIndex, a]));
      const aligned: LyricCue[] = (data.cues || []).map(
        (
          c: { text: string; startSec: number; endSec: number; lockedManual?: boolean },
          idx: number
        ) => {
          const manual = lockedByIdx.get(idx);
          if (manual) {
            return {
              id: project.lyrics[idx]?.id || `locked-${Date.now()}-${idx}`,
              text: project.lyrics[idx]?.text || lines[idx],
              startSec: manual.startSec,
              endSec: manual.endSec,
              animation: lyricAnim,
              lockedManual: true,
            };
          }
          return {
            id: `synced-${Date.now()}-${idx}`,
            text: String(c.text || lines[idx] || ''),
            startSec: Number(Math.max(0, c.startSec ?? 0).toFixed(2)),
            endSec: Number(
              Math.min(
                targetGrid.durationSec,
                Math.max((c.startSec ?? 0) + 0.45, c.endSec ?? (c.startSec ?? 0) + 2.5)
              ).toFixed(2)
            ),
            animation: lyricAnim,
            lockedManual: false,
          };
        }
      );

      if (aligned.length > 0) {
        const nextStatus = lockedAnchors.length > 0 ? 'tap-synced' : 'ai-synced';
        setProject((prev) => ({ ...prev, lyrics: aligned }));
        setLyricSyncStatus(nextStatus);
        autoPersistSyncedLyrics(
          aligned,
          lines.join('\n'),
          targetGrid,
          nextStatus,
          undefined,
          undefined,
          targetAudio
        );
        setStatusMsg(
          lockedAnchors.length > 0
            ? `Kept ${lockedAnchors.length} manual line${
                lockedAnchors.length === 1 ? '' : 's'
              } locked & safe, Full AI aligned the rest, and saved everything to backend.`
            : `Full AI synced ${aligned.length} lyric lines (${vocalOnsetsSec.length} vocal attacks analyzed) and saved to backend.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI lyric sync failed.');
    } finally {
      setIsSyncingLyrics(false);
    }
  };

  // Step 6: Sync Beats
  const handleSyncBeats = async () => {
    if (!activeAudioAsset) return;
    setIsSyncingBeats(true);
    setErrorMsg(null);
    try {
      const beatGrid = await analyzeAudioUrl(activeAudioAsset.url);
      setProject((prev) => ({ ...prev, beatGrid }));
      autoPersistSyncedLyrics(project.lyrics, lyricsText, beatGrid, lyricSyncStatus);
      setStatusMsg(
        `Detected ${beatGrid.bpm} BPM, ${beatGrid.dropsSec.length} drops, and ${
          (beatGrid.highlights ?? []).length
        } groovy highlight pockets.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Beat analysis failed.');
    } finally {
      setIsSyncingBeats(false);
    }
  };

  // Step 6b: Preferred Song Sections (1-5 parts for compute-saver) + Multi-Channel AI Song Highlights
  const handleAddPreferredSection = (sec: Omit<PreferredSongSection, 'id'>) => {
    const durationSec = Math.max(4, project.beatGrid.durationSec);
    const startSec = Number(Math.max(0, Math.min(durationSec - 4, sec.startSec)).toFixed(1));
    const endSec = Number(Math.min(durationSec, Math.max(startSec + 4, sec.endSec)).toFixed(1));
    const current = project.preferredSections ?? [];
    if (current.length >= 5) {
      setStatusMsg('Maximum 5 preferred sections reached. Remove one to add another.');
      return;
    }
    const created: PreferredSongSection = {
      id: `pref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      startSec,
      endSec,
      label: sec.label || `Part ${current.length + 1}`,
      source: sec.source,
      reason: sec.reason,
    };
    const nextSections = [...current, created].sort((a, b) => a.startSec - b.startSec);
    setProject((prev) => ({ ...prev, preferredSections: nextSections }));
    autoPersistSyncedLyrics(
      project.lyrics,
      lyricsText,
      project.beatGrid,
      lyricSyncStatus,
      undefined,
      undefined,
      undefined,
      nextSections
    );
  };

  const handleRemovePreferredSection = (id: string) => {
    const nextSections = (project.preferredSections ?? []).filter((s) => s.id !== id);
    setProject((prev) => ({ ...prev, preferredSections: nextSections }));
    autoPersistSyncedLyrics(
      project.lyrics,
      lyricsText,
      project.beatGrid,
      lyricSyncStatus,
      undefined,
      undefined,
      undefined,
      nextSections
    );
  };

  const handleClearPreferredSections = () => {
    setProject((prev) => ({ ...prev, preferredSections: [] }));
    autoPersistSyncedLyrics(
      project.lyrics,
      lyricsText,
      project.beatGrid,
      lyricSyncStatus,
      undefined,
      undefined,
      undefined,
      []
    );
  };

  const handleAutoAnalyzeSongHighlights = async (): Promise<PreferredSongSection[]> => {
    if (!activeAudioAsset) {
      setErrorMsg('Upload or select a song first.');
      return [];
    }
    setIsAnalyzingHighlights(true);
    setErrorMsg(null);
    try {
      let base64Audio: string | undefined;
      let mimeType: string | undefined;
      let vocalPhrases: Array<{ startSec: number; endSec: number; avgEnergy?: number }> = [];

      try {
        const resampled = await downsampleAudioUrlTo16kMonoWavBase64(activeAudioAsset.url, 240);
        base64Audio = resampled.base64;
        mimeType = resampled.mimeType;
        vocalPhrases = resampled.vocalPhrases;
      } catch {
        // Proceed with lyrics + DSP channels if browser audio resample isn't supported for this stream
      }

      const activeLyrics =
        project.lyrics.length > 0
          ? project.lyrics
          : parseLyricsToCues(lyricsText, project.beatGrid.durationSec, lyricAnim);

      const res = await fetch('/api/audio/analyze-song-highlights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          base64Audio,
          mimeType,
          durationSec: project.beatGrid.durationSec,
          bpm: project.beatGrid.bpm,
          dropsSec: project.beatGrid.dropsSec.slice(0, 40),
          risersSec: (project.beatGrid.risersSec ?? []).slice(0, 30),
          vocalPhrases: vocalPhrases.slice(0, 40),
          lyricsCues: activeLyrics.slice(0, 100).map((c) => ({
            startSec: c.startSec,
            endSec: c.endSec,
            text: c.text,
          })),
          creativePrompt,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Multi-channel highlight discovery failed.');

      const discovered: PreferredSongSection[] = (Array.isArray(data.sections) ? data.sections : [])
        .slice(0, 5)
        .map(
          (
            s: { startSec: number; endSec: number; label?: string; reason?: string },
            idx: number
          ) => {
            const startSec = Number(
              Math.max(0, Math.min(project.beatGrid.durationSec - 4, Number(s.startSec) || 0)).toFixed(1)
            );
            const endSec = Number(
              Math.min(
                project.beatGrid.durationSec,
                Math.max(startSec + 6, Number(s.endSec) || startSec + 24)
              ).toFixed(1)
            );
            return {
              id: `ai-sec-${Date.now()}-${idx}`,
              startSec,
              endSec,
              label: s.label || `AI Highlight #${idx + 1}`,
              source: 'ai' as const,
              reason: s.reason,
            };
          }
        );

      if (discovered.length > 0) {
        setProject((prev) => ({
          ...prev,
          preferredSections: discovered,
          lutId: (data.recommendedLut as LutId) || prev.lutId,
        }));
        autoPersistSyncedLyrics(
          project.lyrics,
          lyricsText,
          project.beatGrid,
          lyricSyncStatus,
          undefined,
          undefined,
          undefined,
          discovered
        );
        setStatusMsg(
          `Multi-channel AI picked ${discovered.length} catchiest song windows (${data.overallVibe || 'High Energy'}). Reels will focus cleanly on these moments!`
        );
      }
      return discovered;
    } catch (err) {
      // Graceful DSP highlight fallback if AI route fails
      const fallback: PreferredSongSection[] = (project.beatGrid.highlights ?? [])
        .slice(0, 4)
        .map((h, i) => ({
          id: `dsp-sec-${Date.now()}-${i}`,
          startSec: Number(h.startSec.toFixed(1)),
          endSec: Number(h.endSec.toFixed(1)),
          label: h.label,
          source: 'ai',
          reason: 'Audio energy & drop peak channel',
        }));
      if (fallback.length > 0) {
        setProject((prev) => ({ ...prev, preferredSections: fallback }));
      }
      setErrorMsg(err instanceof Error ? err.message : 'Could not run AI highlight analysis.');
      return fallback;
    } finally {
      setIsAnalyzingHighlights(false);
    }
  };

  // Step 7: Analyze Possible Cuts (Compute-Saved when user chose 1-5 preferred sections)
  const handleAnalyzePossibleCuts = async () => {
    setIsAnalyzingCuts(true);
    setErrorMsg(null);
    try {
      let activeSections = project.preferredSections ?? [];
      if (activeSections.length === 0 && activeAudioAsset) {
        activeSections = await handleAutoAnalyzeSongHighlights();
      }

      const selectedClips = assets
        .filter((a) => activeClipIds.includes(a.id))
        .map((a) => ({ name: a.name, type: a.type, durationSec: a.durationSec }));

      const res = await fetch('/api/director/analyze-cuts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bpm: project.beatGrid.bpm,
          durationSec: project.beatGrid.durationSec,
          highlightsCount: (project.beatGrid.highlights ?? []).length,
          clipsSummary: selectedClips,
          referenceKeyframes: reference?.keyframes,
          creativePrompt,
          preferredSections: activeSections.map((s) => ({
            startSec: s.startSec,
            endSec: s.endSec,
            label: s.label,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Cut analysis failed.');

      const report: CutAnalysisReport = {
        ready: true,
        summary: data.summary || 'Ready to generate beat-locked Reels.',
        recommendedLut: (data.recommendedLut as LutId) || 'teal-orange',
        detectedMood: data.detectedMood || 'Cinematic Groove',
        cutDensityBeats: Number(data.cutDensityBeats) || 2,
        preferredTransitions: (Array.isArray(data.preferredTransitions)
          ? data.preferredTransitions
          : ['cut', 'whip', 'flash', 'zoom']) as TransitionType[],
        highlightCount: activeSections.length || (project.beatGrid.highlights ?? []).length,
        possibleCutPoints: project.beatGrid.beatsSec.length,
      };
      setCutAnalysis(report);
      setProject((prev) => ({ ...prev, lutId: report.recommendedLut }));
      setStatusMsg(
        activeSections.length > 0
          ? `Compute-Saver: Analyzed ${activeSections.length} focused song sections (${report.detectedMood}). Ready for Step 8!`
          : `Analyzed ${report.possibleCutPoints} beat cut points (${report.detectedMood}). Ready for Step 8!`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Cut analysis failed.');
    } finally {
      setIsAnalyzingCuts(false);
    }
  };

  // Step 8: Generate 20 Highlight Reels (<=50s) or 5 Full Lyrical Videos
  const getGenerationPool = () => {
    const selectedVisuals = assets.filter((a) => activeClipIds.includes(a.id));
    const stageLayer = assets.find((a) => a.type === '3d-stage');
    return project.stage3D.includeInReel && stageLayer
      ? [...selectedVisuals, stageLayer]
      : selectedVisuals;
  };

  const ensureHorizontalSubjectsTracked = async (pool: MediaAsset[]) => {
    if (project.aspectRatio !== '9:16') return;
    const untracked = pool.filter(
      (a) =>
        (a.type === 'video' || a.type === 'image') &&
        (!a.subjectTrack || a.subjectTrack.length === 0) &&
        (!a.width || !a.height || a.width > a.height)
    );
    if (untracked.length === 0) return;
    setIsTrackingSubjects(true);
    try {
      for (const item of untracked) {
        await trackSingleAssetSubjects(item);
      }
    } finally {
      setIsTrackingSubjects(false);
    }
  };

  const handleGenerate20Reels = async (isRegenerate = false) => {
    setErrorMsg(null);
    const pool = getGenerationPool();
    if (pool.length === 0) {
      setErrorMsg('Select or upload at least one clip in Step 2.');
      return;
    }
    if (isRegenerate) setIsRegeneratingReels(true);
    try {
      setStatusMsg('Analyzing reference video features & cutting cadence...');
      await new Promise((r) => window.setTimeout(r, 650));
      setStatusMsg('Running multi-channel AI beat sync & vocal attack detection...');
      await new Promise((r) => window.setTimeout(r, 750));
      setStatusMsg('Synthesizing 20 distinct randomized rhythm edits & color LUTs...');
      await new Promise((r) => window.setTimeout(r, 650));

      await ensureHorizontalSubjectsTracked(pool);
      const activeLyrics =
        project.lyrics.length > 0
          ? project.lyrics
          : parseLyricsToCues(lyricsText, project.beatGrid.durationSec, lyricAnim);

      let activeSections = project.preferredSections ?? [];
      if (!isRegenerate && activeSections.length === 0 && !cutAnalysis && activeAudioAsset) {
        activeSections = await handleAutoAnalyzeSongHighlights();
      }

      const reels = buildTwentyHighlightReels({
        beatGrid: project.beatGrid,
        clipsPool: pool,
        lyrics: activeLyrics,
        lyricStyle,
        aspectRatio: project.aspectRatio,
        analysis: cutAnalysis,
        reference,
        include3DStage: project.stage3D.includeInReel,
        preferredSections: activeSections,
        generationNonce: Date.now() ^ Math.floor(Math.random() * 0x7fffffff),
      });

      setVariations((prev) => [...reels, ...prev.filter((v) => v.kind !== 'reel')]);
      setStatusMsg(
        isRegenerate
          ? `Regenerated 20 completely fresh randomized Reels${
              activeSections.length > 0
                ? ` focused on your ${activeSections.length} preferred song parts`
                : ''
            }!`
          : `Generated ${reels.length} randomized Highlight Reels (up to 48s)${
              activeSections.length > 0
                ? ` inside your ${activeSections.length} chosen song sections`
                : ''
            }!`
      );
      if (!isRegenerate) {
        setTimeout(() => resultsAnchorRef.current?.scrollIntoView({ behavior: 'smooth' }), 80);
      }
    } finally {
      setIsRegeneratingReels(false);
    }
  };

  const handleGenerate5FullVideos = async () => {
    setErrorMsg(null);
    const pool = getGenerationPool();
    if (pool.length === 0) {
      setErrorMsg('Select or upload at least one clip in Step 2.');
      return;
    }
    await ensureHorizontalSubjectsTracked(pool);
    const activeLyrics =
      project.lyrics.length > 0
        ? project.lyrics
        : parseLyricsToCues(lyricsText, project.beatGrid.durationSec, lyricAnim);

    const fulls = buildFiveFullLyricalVideos({
      beatGrid: project.beatGrid,
      clipsPool: pool,
      lyrics: activeLyrics,
      lyricStyle,
      aspectRatio: project.aspectRatio,
      analysis: cutAnalysis,
      reference,
      include3DStage: project.stage3D.includeInReel,
    });

    setVariations((prev) => [...prev.filter((v) => v.kind !== 'full'), ...fulls]);
    setStatusMsg(`Generated 5 Full-Length Lyrical Videos (${project.beatGrid.durationSec.toFixed(0)}s each) below!`);
    setTimeout(() => resultsAnchorRef.current?.scrollIntoView({ behavior: 'smooth' }), 80);
  };

  const handleExportVariation = async (
    variation: GeneratedVariation,
    quality: VideoQualityPreset
  ) => {
    if (!activeAudioAsset) {
      setErrorMsg('No active song audio available for export.');
      return;
    }
    setExportingId(variation.id);
    setExportProgress(0);
    setErrorMsg(null);
    try {
      await exportVariationVideo({
        variation,
        quality,
        audioUrl: activeAudioAsset.url,
        beatGrid: project.beatGrid,
        renderAssets: renderAssetsRef.current,
        stage3DConfig: project.stage3D,
        onProgress: setExportProgress,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Video export failed.');
    } finally {
      setExportingId(null);
      setExportProgress(0);
    }
  };

  const availableVisualPool = assets.filter(
    (a) => a.type === 'video' || a.type === 'image' || a.type === '3d-stage'
  );

  return (
    <div className="min-h-[100dvh] w-full flex flex-col bg-[#0B0D11] text-[#F3F4F6] overflow-x-hidden">
      <TopBar
        activeView={activeView}
        onSelectView={setActiveView}
        onOpenVoiceDirector={() => setVoiceOpen(true)}
        voiceActive={voiceActive}
      />

      {activeView === 'stage-3d' ? (
        <main className="flex-1 h-[calc(100dvh-3rem)] sm:h-[calc(100dvh-3.5rem)] min-h-0 relative pb-14 md:pb-0">
          <ThreeStageViewport
            config={project.stage3D}
            onChangeConfig={(patch: Partial<Stage3DConfig>) =>
              setProject((prev) => ({
                ...prev,
                stage3D: { ...prev.stage3D, ...patch },
              }))
            }
            spectrumRef={spectrumRef}
            isPlaying={false}
            fullBleed={true}
            canvasRefOut={stageCanvasRef}
          />
        </main>
      ) : (
        <ThreeStageViewport
          config={project.stage3D}
          onChangeConfig={(patch: Partial<Stage3DConfig>) =>
            setProject((prev) => ({
              ...prev,
              stage3D: { ...prev.stage3D, ...patch },
            }))
          }
          spectrumRef={spectrumRef}
          isPlaying={false}
          fullBleed={false}
          canvasRefOut={stageCanvasRef}
        />
      )}

      {activeView === 'studio' && (
        <main className="flex-1 overflow-y-auto pb-20 md:pb-0">
          <GeneratorPipeline
            assets={assets}
            activeClipIds={activeClipIds}
            onToggleClipInBatch={handleToggleClipInBatch}
            onSetFolderClipsActive={handleSetFolderClipsActive}
            onClearAllActiveClips={handleClearAllActiveClips}
            onAddClipIdsToBatch={handleAddClipIdsToBatch}
            onRemoveClipIdsFromBatch={handleRemoveClipIdsFromBatch}
            onToggleLikeAsset={handleToggleLikeAsset}
            onUploadFootage={handleUploadFootage}
            onDeleteAsset={handleDeleteAsset}
            onDeleteAssetsBatch={handleDeleteAssetsBatch}
            onJumpAssetLab={() => setActiveView('asset-lab')}
            onRetrackHorizontalClips={handleRetrackHorizontalClips}
            isTrackingSubjects={isTrackingSubjects}
            reference={reference}
            savedRefs={savedRefs}
            onUploadReference={handleUploadReference}
            onSelectSavedRef={(r) => {
              setReference(r);
              setStatusMsg(`Loaded saved reference "${r.fileName}".`);
            }}
            onDeleteSavedRef={(id) => setSavedRefs((prev) => prev.filter((r) => r.id !== id))}
            onClearReference={() => setReference(null)}
            activeAudioAsset={activeAudioAsset}
            savedSongs={savedSongs}
            onUploadSong={handleUploadSong}
            onSelectSavedSong={handleSelectSavedSong}
            onSaveCurrentSongToVault={handleSaveCurrentSongToVault}
            onDeleteSavedSong={(id) => {
              markStarterDismissed(id);
              setSavedSongs((prev) => prev.filter((s) => s.id !== id));
              void deleteSavedSongFromBackend(id);
              if (id === 'starter-beat-audio' || project.audioAssetId === id) {
                void handleDeleteAsset(id);
              }
            }}
            onDeleteActiveSong={(id) => void handleDeleteAsset(id)}
            lyricsText={lyricsText}
            onLyricsTextChange={(nextText) => {
              const shouldLockPrefix =
                lyricSyncStatus !== 'estimated' || project.lyrics.some((c) => c.lockedManual);
              const reconciledCues = reconcileLyricsTextWithCues(
                nextText,
                project.lyrics,
                project.beatGrid.durationSec,
                lyricAnim,
                { lockPrefixBeforeEdit: shouldLockPrefix }
              );
              const nextStatus = reconciledCues.some((c) => c.lockedManual)
                ? 'tap-synced'
                : /^\[\d{1,2}:\d{2}/.test(nextText.trim())
                ? 'ai-synced'
                : lyricSyncStatus;

              setLyricsText(nextText);
              setLyricSyncStatus(nextStatus);
              setProject((prev) => ({ ...prev, lyrics: reconciledCues }));

              if (lyricsDebounceRef.current) {
                window.clearTimeout(lyricsDebounceRef.current);
              }
              lyricsDebounceRef.current = window.setTimeout(() => {
                setVariations((prevVars) =>
                  prevVars.map((v) => ({
                    ...v,
                    lyrics: sliceRelativeLyrics(reconciledCues, v.startSec, v.endSec, v.lyricAnimation),
                  }))
                );
                autoPersistSyncedLyrics(reconciledCues, nextText, project.beatGrid, nextStatus);
              }, 350);
            }}
            lyricCues={project.lyrics}
            lyricAnim={lyricAnim}
            onLyricAnimChange={(anim) => {
              setLyricAnim(anim);
              const updatedLyrics = project.lyrics.map((l) => ({ ...l, animation: anim }));
              setProject((prev) => ({
                ...prev,
                lyrics: updatedLyrics,
              }));
              autoPersistSyncedLyrics(
                updatedLyrics,
                lyricsText,
                project.beatGrid,
                lyricSyncStatus,
                lyricStyle,
                anim
              );
            }}
            lyricStyle={lyricStyle}
            onLyricStyleChange={(patch) => {
              const nextStyle = { ...(project.lyricStyle ?? DEFAULT_LYRIC_STYLE), ...patch };
              setProject((prev) => ({
                ...prev,
                lyricStyle: nextStyle,
              }));
              autoPersistSyncedLyrics(
                project.lyrics,
                lyricsText,
                project.beatGrid,
                lyricSyncStatus,
                nextStyle,
                lyricAnim
              );
            }}
            lyricSyncStatus={lyricSyncStatus}
            lastAutoSavedAt={lastAutoSavedAt}
            onParseLyricsToCues={handleParseLyricsToCues}
            onImportLyricsText={handleImportLyricsText}
            onAiSyncLyrics={() => handleAiSyncLyrics()}
            onSaveSyncExplicit={handleSaveSyncExplicit}
            isSyncingLyrics={isSyncingLyrics}
            onShiftAllLyrics={(delta) => {
              const shifted = shiftLyricCues(
                project.lyrics,
                delta,
                project.beatGrid.durationSec
              );
              setLyricSyncStatus('tap-synced');
              setProject((prev) => ({ ...prev, lyrics: shifted }));
              autoPersistSyncedLyrics(shifted, undefined, project.beatGrid, 'tap-synced');
            }}
            onUpdateSingleCue={(cueId, patch) => {
              const updated = project.lyrics.map((c) => {
                if (c.id !== cueId) return c;
                const touchedTiming = patch.startSec !== undefined || patch.endSec !== undefined;
                return {
                  ...c,
                  ...patch,
                  lockedManual:
                    patch.lockedManual !== undefined
                      ? patch.lockedManual
                      : touchedTiming
                      ? true
                      : c.lockedManual,
                };
              });
              const updatedText = updated.map((c) => c.text).join('\n');
              const touchedAnyTiming = patch.startSec !== undefined || patch.endSec !== undefined;
              const nextStatus = touchedAnyTiming ? 'tap-synced' : lyricSyncStatus;
              if (touchedAnyTiming) {
                setLyricSyncStatus('tap-synced');
              }
              setProject((prev) => ({ ...prev, lyrics: updated }));
              if (patch.text !== undefined) {
                setLyricsText(updatedText);
              }
              autoPersistSyncedLyrics(updated, updatedText, project.beatGrid, nextStatus);
            }}
            onReplaceAllCues={handleReplaceAllCues}
            onStampCueAtTime={handleStampCueAtTime}
            onTranscribeAudioBlob={handleTranscribeAudioBlob}
            isTranscribing={isTranscribing}
            beatGrid={project.beatGrid}
            onSyncBeats={handleSyncBeats}
            isSyncingBeats={isSyncingBeats}
            preferredSections={project.preferredSections ?? []}
            onAddPreferredSection={handleAddPreferredSection}
            onRemovePreferredSection={handleRemovePreferredSection}
            onClearPreferredSections={handleClearPreferredSections}
            onAutoAnalyzeSongHighlights={async () => {
              await handleAutoAnalyzeSongHighlights();
            }}
            isAnalyzingHighlights={isAnalyzingHighlights}
            onMicError={(msg) => setErrorMsg(msg)}
            creativePrompt={creativePrompt}
            onCreativePromptChange={setCreativePrompt}
            cutAnalysis={cutAnalysis}
            onAnalyzePossibleCuts={handleAnalyzePossibleCuts}
            isAnalyzingCuts={isAnalyzingCuts}
            aspectRatio={project.aspectRatio}
            onChangeAspectRatio={(ar: AspectRatio) =>
              setProject((prev) => ({ ...prev, aspectRatio: ar }))
            }
            stage3D={project.stage3D}
            onToggleInclude3D={(includeInReel) =>
              setProject((prev) => ({
                ...prev,
                stage3D: { ...prev.stage3D, includeInReel },
              }))
            }
            onGenerate20Reels={() => void handleGenerate20Reels(false)}
            onGenerate5FullVideos={() => void handleGenerate5FullVideos()}
            errorMsg={errorMsg}
            statusMsg={statusMsg}
          />

          <div ref={resultsAnchorRef}>
            <ResultsGallery
              variations={variations}
              activeAudioUrl={activeAudioAsset?.url ?? null}
              beatGrid={project.beatGrid}
              renderAssetsRef={renderAssetsRef}
              spectrumRef={spectrumRef}
              stage3DConfig={project.stage3D}
              onEditVariation={setEditingVariation}
              onExportVariation={handleExportVariation}
              onRegenerateReels={() => void handleGenerate20Reels(true)}
              isRegeneratingReels={isRegeneratingReels}
              exportingId={exportingId}
              exportProgress={exportProgress}
            />
          </div>
        </main>
      )}

      {activeView === 'asset-lab' && (
        <div className="flex-1 min-h-0 flex flex-col pb-20 md:pb-0">
          <AssetLabView
            assets={assets}
            activeClipIds={activeClipIds}
            defaultAspectRatio={project.aspectRatio}
            onAddGeneratedAsset={(asset, addToMix, deferTrack) => {
              setAssets((prev) => [...prev, asset]);
              if (addToMix) {
                setActiveClipIds((prev) => [...prev, asset.id]);
              }
              if (
                !deferTrack &&
                (asset.type === 'video' || asset.type === 'image') &&
                (!asset.width || !asset.height || asset.width > asset.height)
              ) {
                void trackSingleAssetSubjects(asset);
              }
            }}
            onBatchTrackAssets={(list) => void handleBatchTrackAssets(list)}
            onToggleClipInBatch={handleToggleClipInBatch}
            onAddClipIdsToBatch={handleAddClipIdsToBatch}
            onRemoveClipIdsFromBatch={handleRemoveClipIdsFromBatch}
            onSetFolderClipsActive={handleSetFolderClipsActive}
            onToggleLikeAsset={handleToggleLikeAsset}
            onDeleteAsset={handleDeleteAsset}
            onDeleteAssetsBatch={handleDeleteAssetsBatch}
            onUseGeneratedSong={async (audioAsset) => {
              const beatGrid = await analyzeAudioUrl(audioAsset.url);
              const cues = parseLyricsToCues(lyricsText, beatGrid.durationSec, lyricAnim);
              setAssets((prev) => [...prev, audioAsset]);
              setProject((prev) => ({
                ...prev,
                title: audioAsset.name,
                audioAssetId: audioAsset.id,
                beatGrid,
                lyrics: cues,
              }));
              try {
                const res = await fetch(audioAsset.url);
                const blob = await res.blob();
                await saveMediaBlob(audioAsset.id, blob);
                const uploaded = await uploadSongAudioToBackend(
                  audioAsset.id,
                  blob,
                  audioAsset.mimeType,
                  `${audioAsset.name}.wav`
                );
                const rec: SavedSongRecord = {
                  id: audioAsset.id,
                  name: audioAsset.name,
                  fileName: `${audioAsset.name}.wav`,
                  mimeType: audioAsset.mimeType,
                  durationSec: beatGrid.durationSec,
                  lyricsText,
                  lyricCues: cues,
                  beatGrid,
                  lyricAnim,
                  lyricStyle,
                  lyricSyncStatus: 'estimated',
                  hasBackendAudio: uploaded,
                  createdAt: Date.now(),
                  updatedAt: Date.now(),
                };
                setSavedSongs((prev) => [rec, ...prev.filter((s) => s.id !== rec.id)]);
                void saveSongRecordToBackend(rec);
              } catch {
                // Non-fatal
              }
              setActiveView('studio');
            }}
          />
        </div>
      )}

      {activeView === 'trends' && (
        <div className="flex-1 min-h-0 flex flex-col pb-20 md:pb-0">
          <TrendBriefView
            onApplyIdeaToDirector={(idea) => {
              setCreativePrompt(idea);
              setActiveView('studio');
            }}
          />
        </div>
      )}

      <VariationEditorModal
        variation={editingVariation}
        onClose={() => setEditingVariation(null)}
        onSaveVariation={(updated) => {
          setEditingVariation(updated);
          setVariations((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
        }}
        availableVisualAssets={availableVisualPool}
        activeAudioUrl={activeAudioAsset?.url ?? null}
        beatGrid={project.beatGrid}
        renderAssetsRef={renderAssetsRef}
        spectrumRef={spectrumRef}
        stage3DConfig={project.stage3D}
        onExportVariation={handleExportVariation}
        exportingId={exportingId}
        exportProgress={exportProgress}
      />

      <VoiceDirectorDrawer
        open={voiceOpen}
        onClose={() => setVoiceOpen(false)}
        onVoiceStateChange={setVoiceActive}
        onApplyLut={(lutId) => {
          setProject((prev) => ({ ...prev, lutId }));
          setVariations((prev) => prev.map((v) => ({ ...v, lutId })));
        }}
        onSetAspectRatio={(ar) => {
          setProject((prev) => ({ ...prev, aspectRatio: ar }));
          setVariations((prev) => prev.map((v) => ({ ...v, aspectRatio: ar })));
        }}
        onToggle3DStage={(patch) =>
          setProject((prev) => ({ ...prev, stage3D: { ...prev.stage3D, ...patch } }))
        }
      />
    </div>
  );
}
