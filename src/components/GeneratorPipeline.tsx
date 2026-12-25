import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  Film,
  FolderOpen,
  Heart,
  Layers,
  Lock,
  Mic,
  Music,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Save,
  Scissors,
  Sparkles,
  Square,
  Trash2,
  Unlock,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  AspectRatio,
  BeatGrid,
  CutAnalysisReport,
  LyricAnimation,
  LyricColorMode,
  LyricCue,
  LyricFontFamily,
  LyricPlacement,
  LyricStyleConfig,
  MediaAsset,
  PreferredSongSection,
  ReferenceAnalysis,
  SavedSongRecord,
  Stage3DConfig,
} from '../types/studio';
import { LUT_PRESETS } from '../utils/luts';
import { applyCueEditWithChain, deleteCueWithRipple } from '../utils/audioEngine';
import { SampleAccuratePlayer } from '../utils/samplePlayer';

interface GeneratorPipelineProps {
  assets: MediaAsset[];
  activeClipIds: string[];
  onToggleClipInBatch: (assetId: string) => void;
  onSetFolderClipsActive: (folderName: string, active: boolean) => void;
  onClearAllActiveClips: () => void;
  onAddClipIdsToBatch: (ids: string[]) => void;
  onRemoveClipIdsFromBatch: (ids: string[]) => void;
  onToggleLikeAsset: (assetId: string) => void;
  onUploadFootage: (files: FileList, forceTreatAsVideo?: boolean) => Promise<void>;
  onDeleteAsset: (assetId: string) => Promise<void>;
  onDeleteAssetsBatch: (assetIds: string[]) => Promise<void>;
  onJumpAssetLab: () => void;
  onRetrackHorizontalClips: () => Promise<void>;
  isTrackingSubjects: boolean;

  reference: ReferenceAnalysis | null;
  savedRefs: ReferenceAnalysis[];
  onUploadReference: (file: File) => Promise<void>;
  onSelectSavedRef: (ref: ReferenceAnalysis) => void;
  onDeleteSavedRef: (id: string) => void;
  onClearReference: () => void;

  activeAudioAsset: MediaAsset | null;
  savedSongs: SavedSongRecord[];
  onUploadSong: (file: File) => Promise<void>;
  onSelectSavedSong: (song: SavedSongRecord) => Promise<void>;
  onSaveCurrentSongToVault: () => void;
  onDeleteSavedSong: (songId: string) => void;
  onDeleteActiveSong: (assetId: string) => void;

  lyricsText: string;
  onLyricsTextChange: (text: string) => void;
  lyricCues: LyricCue[];
  lyricAnim: LyricAnimation;
  onLyricAnimChange: (anim: LyricAnimation) => void;
  lyricStyle: LyricStyleConfig;
  onLyricStyleChange: (patch: Partial<LyricStyleConfig>) => void;
  lyricSyncStatus: 'estimated' | 'ai-synced' | 'tap-synced';
  lastAutoSavedAt: number | null;
  onParseLyricsToCues: () => void;
  onImportLyricsText: (text: string) => void;
  onAiSyncLyrics: () => Promise<void>;
  onSaveSyncExplicit: () => void;
  isSyncingLyrics: boolean;
  onShiftAllLyrics: (deltaSec: number) => void;
  onUpdateSingleCue: (cueId: string, patch: Partial<LyricCue>) => void;
  onReplaceAllCues: (cues: LyricCue[], markManual?: boolean) => void;
  onStampCueAtTime: (cueIdx: number, timeSec: number, chainLaterLines?: boolean) => void;
  onTranscribeAudioBlob: (blob: Blob, mimeType: string) => Promise<void>;
  isTranscribing: boolean;

  beatGrid: BeatGrid;
  onSyncBeats: () => Promise<void>;
  isSyncingBeats: boolean;

  preferredSections: PreferredSongSection[];
  onAddPreferredSection: (sec: Omit<PreferredSongSection, 'id'>) => void;
  onRemovePreferredSection: (id: string) => void;
  onClearPreferredSections: () => void;
  onAutoAnalyzeSongHighlights: () => Promise<void>;
  isAnalyzingHighlights: boolean;
  onMicError: (msg: string) => void;

  creativePrompt: string;
  onCreativePromptChange: (val: string) => void;
  cutAnalysis: CutAnalysisReport | null;
  onAnalyzePossibleCuts: () => Promise<void>;
  isAnalyzingCuts: boolean;

  aspectRatio: AspectRatio;
  onChangeAspectRatio: (ar: AspectRatio) => void;
  stage3D: Stage3DConfig;
  onToggleInclude3D: (include: boolean) => void;

  onGenerate20Reels: () => void;
  onGenerate5FullVideos: () => void;
  errorMsg: string | null;
  statusMsg: string | null;
}

function fmtSec(sec: number): string {
  return `${Math.max(0, sec).toFixed(1)}s`;
}

export const GeneratorPipeline: React.FC<GeneratorPipelineProps> = ({
  assets,
  activeClipIds,
  onToggleClipInBatch,
  onSetFolderClipsActive,
  onClearAllActiveClips,
  onAddClipIdsToBatch,
  onRemoveClipIdsFromBatch,
  onToggleLikeAsset,
  onUploadFootage,
  onDeleteAsset,
  onDeleteAssetsBatch,
  onJumpAssetLab,
  onRetrackHorizontalClips,
  isTrackingSubjects,
  reference,
  savedRefs,
  onUploadReference,
  onSelectSavedRef,
  onDeleteSavedRef,
  onClearReference,
  activeAudioAsset,
  savedSongs,
  onUploadSong,
  onSelectSavedSong,
  onSaveCurrentSongToVault,
  onDeleteSavedSong,
  onDeleteActiveSong,
  lyricsText,
  onLyricsTextChange,
  lyricCues,
  lyricAnim,
  onLyricAnimChange,
  lyricStyle,
  onLyricStyleChange,
  lyricSyncStatus,
  lastAutoSavedAt,
  onParseLyricsToCues,
  onImportLyricsText,
  onAiSyncLyrics,
  onSaveSyncExplicit,
  isSyncingLyrics,
  onShiftAllLyrics,
  onUpdateSingleCue,
  onReplaceAllCues,
  onStampCueAtTime,
  onTranscribeAudioBlob,
  isTranscribing,
  beatGrid,
  onSyncBeats,
  isSyncingBeats,
  preferredSections,
  onAddPreferredSection,
  onRemovePreferredSection,
  onClearPreferredSections,
  onAutoAnalyzeSongHighlights,
  isAnalyzingHighlights,
  onMicError,
  creativePrompt,
  onCreativePromptChange,
  cutAnalysis,
  onAnalyzePossibleCuts,
  isAnalyzingCuts,
  aspectRatio,
  onChangeAspectRatio,
  stage3D,
  onToggleInclude3D,
  onGenerate20Reels,
  onGenerate5FullVideos,
  errorMsg,
  statusMsg,
}) => {
  const [showSavedRefs, setShowSavedRefs] = useState(false);
  const [showSavedClips, setShowSavedClips] = useState(() => activeClipIds.length === 0);
  const [clipLibraryFilter, setClipLibraryFilter] = useState<
    'all' | 'selected' | 'unselected' | 'liked'
  >('all');
  const [clipMultiSelectMode, setClipMultiSelectMode] = useState(false);
  const [selectedLibraryIds, setSelectedLibraryIds] = useState<string[]>([]);
  const [confirmBulkDeleteClips, setConfirmBulkDeleteClips] = useState(false);
  const clipLongPressTimerRef = useRef<number | null>(null);
  const clipPressStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const clipSuppressNextClickRef = useRef(false);

  const [showSavedSongs, setShowSavedSongs] = useState(false);
  const [confirmDeleteClip, setConfirmDeleteClip] = useState<MediaAsset | null>(null);
  const [confirmDeleteSong, setConfirmDeleteSong] = useState<{
    id: string;
    name: string;
    kind: 'active' | 'saved';
  } | null>(null);
  const [saveFlash, setSaveFlash] = useState(false);

  const playerRef = useRef<SampleAccuratePlayer | null>(null);
  if (!playerRef.current) {
    playerRef.current = new SampleAccuratePlayer();
  }

  const [auditionPlaying, setAuditionPlaying] = useState(false);
  const [auditionTime, setAuditionTime] = useState(0);
  const [tapLineIdx, setTapLineIdx] = useState(0);
  const [focusedCueIdx, setFocusedCueIdx] = useState(0);
  const [autoPlayOnEdit, setAutoPlayOnEdit] = useState(true);
  const [loopLine, setLoopLine] = useState(false);
  const loopLineRef = useRef(false);
  loopLineRef.current = loopLine;
  const [autoShiftNextLines, setAutoShiftNextLines] = useState(true);
  const [pendingOverlapConsent, setPendingOverlapConsent] = useState<{
    idx: number;
    mode: 'window' | 'duration';
    proposedStart: number;
    proposedEnd: number;
    overlapDelta: number;
  } | null>(null);
  const [activeSliceCueId, setActiveSliceCueId] = useState<string | null>(null);
  const cueRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const [startDraftVal, setStartDraftVal] = useState('');
  const [endDraftVal, setEndDraftVal] = useState('');

  const [isRecordingMic, setIsRecordingMic] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const [customSliceStart, setCustomSliceStart] = useState('0');
  const [customSliceEnd, setCustomSliceEnd] = useState('25');

  const visualAssets = assets.filter((a) => a.type === 'video' || a.type === 'image');
  const activeBatchAssets = visualAssets.filter((a) => activeClipIds.includes(a.id));

  const validSelectedLibraryIds = useMemo(() => {
    const valid = new Set(visualAssets.map((a) => a.id));
    return selectedLibraryIds.filter((id) => valid.has(id));
  }, [selectedLibraryIds, visualAssets]);

  const isClipSelecting = clipMultiSelectMode || validSelectedLibraryIds.length > 0;
  const anySelectedLibraryInMix = validSelectedLibraryIds.some((id) => activeClipIds.includes(id));

  const clearClipLongPress = () => {
    if (clipLongPressTimerRef.current !== null) {
      window.clearTimeout(clipLongPressTimerRef.current);
      clipLongPressTimerRef.current = null;
    }
    clipPressStartPosRef.current = null;
  };

  const handleLibraryCardPointerDown = (clipId: string, e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    clearClipLongPress();
    clipPressStartPosRef.current = { x: e.clientX, y: e.clientY };
    clipLongPressTimerRef.current = window.setTimeout(() => {
      clipLongPressTimerRef.current = null;
      clipSuppressNextClickRef.current = true;
      setClipMultiSelectMode(true);
      setSelectedLibraryIds((prev) => (prev.includes(clipId) ? prev : [...prev, clipId]));
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(18);
      }
    }, 420);
  };

  const handleLibraryCardPointerMove = (e: React.PointerEvent) => {
    if (!clipPressStartPosRef.current || clipLongPressTimerRef.current === null) return;
    const dx = Math.abs(e.clientX - clipPressStartPosRef.current.x);
    const dy = Math.abs(e.clientY - clipPressStartPosRef.current.y);
    if (dx > 10 || dy > 10) {
      clearClipLongPress();
    }
  };

  const toggleLibraryMultiSelectCard = (clipId: string) => {
    setSelectedLibraryIds((prev) =>
      prev.includes(clipId) ? prev.filter((id) => id !== clipId) : [...prev, clipId]
    );
  };

  const exitClipMultiSelect = () => {
    setClipMultiSelectMode(false);
    setSelectedLibraryIds([]);
  };

  const filteredLibraryAssets = useMemo(() => {
    const activeSet = new Set(activeClipIds);
    return visualAssets
      .filter((a) => {
        if (clipLibraryFilter === 'selected') return activeSet.has(a.id);
        if (clipLibraryFilter === 'unselected') return !activeSet.has(a.id);
        if (clipLibraryFilter === 'liked') return Boolean(a.liked);
        return true;
      })
      .slice()
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  }, [visualAssets, activeClipIds, clipLibraryFilter]);

  // Organize Saved Clips cleanly by Video / Folder Name
  const clipsByFolder = useMemo(() => {
    const map = new Map<string, MediaAsset[]>();
    for (const item of filteredLibraryAssets) {
      const folder = item.folderName?.trim() || 'Uploaded Clips';
      const arr = map.get(folder) || [];
      arr.push(item);
      map.set(folder, arr);
    }
    return Array.from(map.entries());
  }, [filteredLibraryAssets]);

  const loadedAudioUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      playerRef.current?.dispose();
    };
  }, []);

  useEffect(() => {
    const player = playerRef.current;
    if (!player || !activeAudioAsset) return;
    if (loadedAudioUrlRef.current !== activeAudioAsset.url) {
      loadedAudioUrlRef.current = activeAudioAsset.url;
      player.pause(0);
      void player.loadUrl(activeAudioAsset.url);
      setActiveSliceCueId(null);
      setAuditionPlaying(false);
      setAuditionTime(0);
      setTapLineIdx(0);
      setFocusedCueIdx(0);
      setPendingOverlapConsent(null);
    }
  }, [activeAudioAsset]);

  useEffect(() => {
    if (focusedCueIdx >= lyricCues.length && lyricCues.length > 0) {
      setFocusedCueIdx(lyricCues.length - 1);
    }
  }, [focusedCueIdx, lyricCues.length]);

  const focusedCue = lyricCues[focusedCueIdx];
  useEffect(() => {
    if (focusedCue) {
      setStartDraftVal(focusedCue.startSec.toFixed(1));
      setEndDraftVal(focusedCue.endSec.toFixed(1));
    }
  }, [focusedCue?.id, focusedCue?.startSec, focusedCue?.endSec]);

  const activePlayingCue = useMemo(() => {
    if (!auditionPlaying || activeSliceCueId) return null;
    return lyricCues.find((c) => auditionTime >= c.startSec && auditionTime <= c.endSec) ?? null;
  }, [auditionPlaying, activeSliceCueId, lyricCues, auditionTime]);

  useEffect(() => {
    if (!activePlayingCue) return;
    const el = cueRowRefs.current.get(activePlayingCue.id);
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [activePlayingCue?.id]);

  const stopAuditionPlayback = () => {
    playerRef.current?.pause();
    setActiveSliceCueId(null);
    setAuditionPlaying(false);
    if (playerRef.current) {
      setAuditionTime(playerRef.current.getCurrentTime());
    }
  };

  const playLineSlice = async (startSec: number, endSec: number, cueId: string) => {
    const player = playerRef.current;
    if (!player || !activeAudioAsset) return;

    const dur = Math.max(1, beatGrid.durationSec || player.getDuration(60));
    const clampedStart = Math.max(0, Math.min(Math.max(0, dur - 0.35), startSec));
    const clampedEnd = Math.min(dur, Math.max(clampedStart + 0.35, endSec));

    setActiveSliceCueId(cueId);
    setAuditionTime(clampedStart);
    setAuditionPlaying(true);

    const ok = await player.playRange(activeAudioAsset.url, clampedStart, clampedEnd, {
      loop: loopLineRef.current,
      onEnded: (resetSec) => {
        setActiveSliceCueId(null);
        setAuditionPlaying(false);
        setAuditionTime(resetSec);
      },
    });
    if (!ok) {
      setActiveSliceCueId(null);
      setAuditionPlaying(false);
    }
  };

  useEffect(() => {
    if (!auditionPlaying) return;
    let rafId = 0;
    let lastUpdate = 0;
    const tick = () => {
      const player = playerRef.current;
      if (player && player.isPlaying()) {
        const now = performance.now();
        if (now - lastUpdate >= 45) {
          lastUpdate = now;
          setAuditionTime(player.getCurrentTime());
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [auditionPlaying]);

  const toggleAuditionPlay = async (seekTo?: number) => {
    const player = playerRef.current;
    if (!player || !activeAudioAsset) return;

    const dur = Math.max(1, beatGrid.durationSec || player.getDuration(60));

    if (typeof seekTo === 'number') {
      const target = Math.max(0, Math.min(Math.max(0, dur - 0.15), seekTo));
      setActiveSliceCueId(null);
      setAuditionTime(target);
      setAuditionPlaying(true);
      const ok = await player.playRange(activeAudioAsset.url, target, dur, {
        loop: false,
        onEnded: () => {
          setActiveSliceCueId(null);
          setAuditionPlaying(false);
          setAuditionTime(0);
        },
      });
      if (!ok) setAuditionPlaying(false);
      return;
    }

    if (auditionPlaying) {
      player.pause();
      setActiveSliceCueId(null);
      setAuditionPlaying(false);
      setAuditionTime(player.getCurrentTime());
    } else {
      const cur = player.getCurrentTime();
      const startFrom = cur >= dur - 0.2 ? 0 : Math.max(0, cur);
      setActiveSliceCueId(null);
      setAuditionPlaying(true);
      const ok = await player.playRange(activeAudioAsset.url, startFrom, dur, {
        loop: false,
        onEnded: () => {
          setActiveSliceCueId(null);
          setAuditionPlaying(false);
          setAuditionTime(0);
        },
      });
      if (!ok) setAuditionPlaying(false);
    }
  };

    const withPrecedingLock = (cues: LyricCue[], idx: number): LyricCue[] =>
      cues.map((c, i) => (i <= idx ? { ...c, lockedManual: true } : c));

    // Shift BOTH start and end together (preserves line duration)
  const applyMoveWindowDelta = (idx: number, deltaSec: number) => {
    const cue = lyricCues[idx];
    if (!cue) return;
    setPendingOverlapConsent(null);
    setFocusedCueIdx(idx);

    const dur = Math.max(0.4, cue.endSec - cue.startSec);
    const minStart = idx > 0 ? Math.max(0, lyricCues[idx - 1].startSec + 0.35) : 0;
    const proposedStart = Number(
      Math.max(minStart, Math.min(beatGrid.durationSec - dur, cue.startSec + deltaSec)).toFixed(2)
    );
    const proposedEnd = Number(Math.min(beatGrid.durationSec, proposedStart + dur).toFixed(2));
    const nextCue = lyricCues[idx + 1];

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

    const updated = applyCueEditWithChain(
      lyricCues,
      idx,
      proposedStart,
      proposedEnd,
      beatGrid.durationSec,
      { chainLaterLines: autoShiftNextLines }
    );

    onReplaceAllCues(withPrecedingLock(updated, idx), true);
    if (autoPlayOnEdit) {
      void playLineSlice(proposedStart, proposedEnd, cue.id);
    }
  };

  // Nudge Start Time ONLY
  const applyStartDelta = (idx: number, deltaSec: number) => {
    const cue = lyricCues[idx];
    if (!cue) return;
    setPendingOverlapConsent(null);
    setFocusedCueIdx(idx);

    const minStart = idx > 0 ? Math.max(0, lyricCues[idx - 1].startSec + 0.35) : 0;
    const maxStart = Number(Math.max(minStart, cue.endSec - 0.4).toFixed(2));
    const newStart = Number(
      Math.max(minStart, Math.min(maxStart, cue.startSec + deltaSec)).toFixed(2)
    );

    const updated = applyCueEditWithChain(
      lyricCues,
      idx,
      newStart,
      cue.endSec,
      beatGrid.durationSec,
      { chainLaterLines: false }
    );

    onReplaceAllCues(withPrecedingLock(updated, idx), true);
    if (autoPlayOnEdit) {
      void playLineSlice(newStart, cue.endSec, cue.id);
    }
  };

  // Reduce or Extend Duration (adjusts endSec and chains Next Line = newEnd + 0.1s)
  const applyDurationDelta = (idx: number, deltaSec: number) => {
    const cue = lyricCues[idx];
    if (!cue) return;
    setPendingOverlapConsent(null);
    setFocusedCueIdx(idx);

    const proposedEnd = Number(
      Math.min(beatGrid.durationSec, Math.max(cue.startSec + 0.35, cue.endSec + deltaSec)).toFixed(2)
    );
    const nextCue = lyricCues[idx + 1];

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
      lyricCues,
      idx,
      cue.startSec,
      proposedEnd,
      beatGrid.durationSec,
      { chainLaterLines: autoShiftNextLines }
    );

    onReplaceAllCues(withPrecedingLock(updated, idx), true);
    if (autoPlayOnEdit) {
      void playLineSlice(cue.startSec, proposedEnd, cue.id);
    }
  };

  // Direct numeric edit in seconds (e.g. typing 25.3 directly in Start or End)
  const applyDirectSeconds = (idx: number, rawStart: string, rawEnd: string) => {
    const cue = lyricCues[idx];
    if (!cue) return;
    const parsedS = Number(rawStart);
    const parsedE = Number(rawEnd);
    const s = Number.isFinite(parsedS) && rawStart.trim() !== '' ? Math.max(0, parsedS) : cue.startSec;
    const e =
      Number.isFinite(parsedE) && rawEnd.trim() !== ''
        ? Math.max(s + 0.35, parsedE)
        : Math.max(s + 0.35, cue.endSec);
    if (Math.abs(s - cue.startSec) < 0.01 && Math.abs(e - cue.endSec) < 0.01) {
      setStartDraftVal(cue.startSec.toFixed(1));
      setEndDraftVal(cue.endSec.toFixed(1));
      return;
    }

    const updated = applyCueEditWithChain(lyricCues, idx, s, e, beatGrid.durationSec, {
      chainLaterLines: autoShiftNextLines,
      trimNextOnlyOnOverlap: true,
    });
    onReplaceAllCues(withPrecedingLock(updated, idx), true);
    if (autoPlayOnEdit) {
      void playLineSlice(updated[idx].startSec, updated[idx].endSec, cue.id);
    }
  };

  const resolveOverlapConsent = (choice: 'shift' | 'trim-next') => {
    if (!pendingOverlapConsent) return;
    const { idx, proposedStart, proposedEnd } = pendingOverlapConsent;
    const cue = lyricCues[idx];
    if (!cue) return;

    const updated = applyCueEditWithChain(
      lyricCues,
      idx,
      proposedStart,
      proposedEnd,
      beatGrid.durationSec,
      {
        chainLaterLines: choice === 'shift',
        trimNextOnlyOnOverlap: choice === 'trim-next',
      }
    );

    setPendingOverlapConsent(null);
    onReplaceAllCues(withPrecedingLock(updated, idx), true);
    if (autoPlayOnEdit) {
      void playLineSlice(proposedStart, proposedEnd, cue.id);
    }
  };

  const handleDeleteCue = (idx: number) => {
    const target = lyricCues[idx];
    if (!target) return;
    if (activeSliceCueId === target.id) {
      stopAuditionPlayback();
    }
    const next = deleteCueWithRipple(lyricCues, idx, beatGrid.durationSec, {
      lockPreceding: lyricSyncStatus !== 'estimated',
    });
    setPendingOverlapConsent(null);
    setFocusedCueIdx(Math.max(0, Math.min(idx, next.length - 1)));
    setTapLineIdx(Math.max(0, Math.min(idx, next.length - 1)));
    onReplaceAllCues(next, next.some((c) => c.lockedManual));
  };

  const handleLockLinesUpTo = (upToIdx: number) => {
    if (lyricCues.length === 0) return;
    const next = lyricCues.map((c, i) => (i <= upToIdx ? { ...c, lockedManual: true } : c));
    onReplaceAllCues(next, true);
  };

  const handleTapStampLine = (targetOverride?: number) => {
    if (lyricCues.length === 0) return;
    const targetIdx = Math.min(
      targetOverride !== undefined ? targetOverride : tapLineIdx,
      lyricCues.length - 1
    );
    const nowSec = Number(
      (playerRef.current ? playerRef.current.getCurrentTime() : auditionTime).toFixed(2)
    );
    onStampCueAtTime(targetIdx, nowSec, autoShiftNextLines);
    setFocusedCueIdx(targetIdx);
    setTapLineIdx(targetIdx + 1 < lyricCues.length ? targetIdx + 1 : 0);

    // When clicking "Set Here" on a specific line in the inspector, immediately audition that line
    if (targetOverride !== undefined && autoPlayOnEdit) {
      const cur = lyricCues[targetIdx];
      const dur = cur ? Math.max(0.8, cur.endSec - cur.startSec) : 2.2;
      void playLineSlice(
        nowSec,
        Math.min(beatGrid.durationSec, nowSec + dur),
        cur?.id || `stamp-${targetIdx}`
      );
    }
  };

  const handleToggleMic = async () => {
    if (isRecordingMic && recorderRef.current) {
      recorderRef.current.stop();
      setIsRecordingMic(false);
      return;
    }
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      onMicError('Microphone recording is not supported in this browser or context.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        if (blob.size === 0) {
          onMicError('Recorded audio clip was empty. Please speak closer to your mic and try again.');
          return;
        }
        void onTranscribeAudioBlob(blob, blob.type);
      };
      recorderRef.current = rec;
      rec.start();
      setIsRecordingMic(true);
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow microphone access in browser settings to record vocals.'
          : err instanceof Error
          ? err.message
          : 'Could not access microphone.';
      onMicError(msg);
    }
  };

  const handleImportLyricsFile = async (file: File) => {
    const text = await file.text();
    onImportLyricsText(text);
  };

  const triggerExplicitSaveSync = () => {
    onSaveSyncExplicit();
    setSaveFlash(true);
    window.setTimeout(() => setSaveFlash(false), 1800);
  };

  const manualLockedCount = lyricCues.filter((c) => c.lockedManual).length;
  const horizontalClipsCount = activeBatchAssets.filter(
    (a) => (a.width || 0) > (a.height || 0)
  ).length;

  const scrollToStep = (stepNum: number) => {
    const el = document.getElementById(`studio-step-${stepNum}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <section className="max-w-[1260px] mx-auto w-full px-3.5 sm:px-6 py-4 sm:py-6 space-y-4 sm:space-y-5">

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3.5 sm:gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
            Create Beat-Synced Reels &amp; Lyrical Videos
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1">
            Follow the 8 steps below. Save references, organized clip folders, and songs with
            auto-filled lyrics to reuse anytime.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex items-center gap-1.5 sm:gap-2 bg-[#13161D] border border-white/10 rounded-xl sm:rounded-lg p-1 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => onChangeAspectRatio('9:16')}
            className={`min-h-[44px] sm:min-h-0 px-3 sm:py-1.5 rounded-lg sm:rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              aspectRatio === '9:16' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-white'
            }`}
          >
            9:16 Reels
          </button>
          <button
            type="button"
            onClick={() => onChangeAspectRatio('16:9')}
            className={`min-h-[44px] sm:min-h-0 px-3 sm:py-1.5 rounded-lg sm:rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              aspectRatio === '16:9' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-white'
            }`}
          >
            16:9 Widescreen
          </button>
        </div>
      </div>

      {/* Mobile / Touch Quick-Jump Step Navigator */}
      <div className="md:hidden [@media(pointer:coarse)]:flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
        {[
          { n: 1, label: '1. Ref' },
          { n: 2, label: '2. Clips' },
          { n: 3, label: '3. Song' },
          { n: 4, label: '4. Lyrics' },
          { n: 5, label: '5. Sync' },
          { n: 6, label: '6. Beats' },
          { n: 7, label: '7. Cuts' },
          { n: 8, label: '8. Generate' },
        ].map((s) => (
          <button
            key={s.n}
            type="button"
            onClick={() => scrollToStep(s.n)}
            className={`min-h-[38px] px-3 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 ${
              s.n === 8
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300 font-semibold'
                : 'bg-[#13161D] border-white/10 text-zinc-300 active:bg-[#1B1F29]'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {errorMsg && (
        <div className="rounded-xl bg-rose-950/50 border border-rose-500/35 px-4 py-3 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {statusMsg && !errorMsg && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-4 py-2.5 text-xs text-amber-200">
          {statusMsg}
        </div>
      )}

      {/* Steps 1 to 4 Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* STEP 1: UPLOAD REFERENCE */}
        <div id="studio-step-1" className="scroll-mt-14 rounded-xl bg-[#13161D] border border-white/10 p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-md bg-amber-500/15 text-amber-400 text-xs font-bold flex items-center justify-center font-mono-tabular">
                1
              </span>
              <h2 className="text-sm font-semibold text-white">Upload Reference Video</h2>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowSavedRefs((v) => !v)}
                className="inline-flex items-center gap-1 px-3 min-h-[42px] sm:min-h-0 sm:py-1 rounded-lg sm:rounded-md bg-[#1B1F29] hover:bg-[#252B3B] border border-white/10 text-xs text-zinc-200 whitespace-nowrap"
              >
                <Bookmark className="w-3.5 h-3.5 text-amber-400" />
                Saved ({savedRefs.length})
              </button>
              <label className="inline-flex items-center gap-1 px-3 min-h-[42px] sm:min-h-0 sm:py-1 rounded-lg sm:rounded-md bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold cursor-pointer whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" />
                {reference ? 'Change' : 'Upload'}
                <input
                  type="file"
                  accept="video/*,.mp4,.mov,.mkv,.m4v,.webm,.avi,.3gp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void onUploadReference(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>

          <p className="text-xs text-zinc-400">
            Attach any reel or edit you love. CutPulse matches its cut pacing, energy, and color
            vibe—while locking cuts strictly to <strong className="text-zinc-200">your song</strong>.
          </p>

          {showSavedRefs && (
            <div className="rounded-lg bg-[#0B0D11] border border-white/10 p-3 space-y-2">
              <div className="text-[11px] font-medium text-zinc-400">Saved Reference Styles</div>
              {savedRefs.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  No saved references yet. Upload a reference video and it saves here automatically.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {savedRefs.map((sr, idx) => (
                    <div
                      key={sr.id || idx}
                      className="flex items-center justify-between gap-2 pl-2.5 pr-1 py-1 rounded-md bg-[#13161D] border border-white/10"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectSavedRef(sr);
                          setShowSavedRefs(false);
                        }}
                        className="text-left flex-1 min-w-0 py-1.5"
                      >
                        <div className="text-xs font-medium text-white truncate">{sr.fileName}</div>
                        <div className="text-[11px] text-zinc-500 font-mono-tabular">
                          {sr.durationSec.toFixed(1)}s · {sr.keyframes.length} frames
                        </div>
                      </button>
                      {sr.id && (
                        <button
                          type="button"
                          onClick={() => onDeleteSavedRef(sr.id!)}
                          className="min-w-[42px] min-h-[42px] sm:min-w-0 sm:min-h-0 sm:p-1.5 flex items-center justify-center text-zinc-500 hover:text-rose-400"
                        >
                          <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {reference ? (
            <div className="rounded-lg bg-[#0B0D11] border border-white/10 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-white truncate">{reference.fileName}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] text-amber-400 font-mono-tabular">
                    {reference.durationSec.toFixed(1)}s
                  </span>
                  <button
                    type="button"
                    onClick={onClearReference}
                    className="min-h-[36px] sm:min-h-0 px-2 text-xs text-zinc-400 hover:text-rose-400"
                  >
                    Remove
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                {reference.keyframes.slice(0, 6).map((kf, i) => (
                  <img
                    key={i}
                    src={kf}
                    alt={`Ref frame ${i + 1}`}
                    className="w-full h-14 sm:h-12 object-cover rounded border border-white/10"
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-white/15 bg-[#0B0D11]/60 py-6 px-3 text-center text-xs text-zinc-500">
              Optional: Upload a reference video or pick one from Saved
            </div>
          )}
        </div>

        {/* STEP 2: CLIP LIBRARY & MANUAL SELECTION FOR THIS VIDEO */}
        <div id="studio-step-2" className="scroll-mt-14 rounded-xl bg-[#13161D] border border-white/10 p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-md bg-amber-500/15 text-amber-400 text-xs font-bold flex items-center justify-center font-mono-tabular">
                2
              </span>
              <div>
                <h2 className="text-sm font-semibold text-white">Clips &amp; Mix Selection</h2>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowSavedClips((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 min-h-[42px] sm:min-h-0 sm:py-1 rounded-lg sm:rounded-md border text-xs font-medium whitespace-nowrap transition-colors ${
                  showSavedClips
                    ? 'bg-amber-500/15 border-amber-500/45 text-amber-300'
                    : 'bg-[#1B1F29] hover:bg-[#252B3B] border-white/10 text-zinc-200'
                }`}
              >
                <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
                {showSavedClips ? `Hide Library (${visualAssets.length})` : `Pick Clips (${visualAssets.length})`}
              </button>

              {/* Files Picker (NO accept filter so mobile OS opens Files app for MKV/MOV/4K/10GB videos) */}
              <label className="inline-flex items-center gap-1 px-3 min-h-[42px] sm:min-h-0 sm:py-1 rounded-lg sm:rounded-md bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold cursor-pointer whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" />
                From Files
                <input
                  type="file"
                  multiple
                  className="hidden"
                  onChange={async (e) => {
                    const files = e.target.files;
                    if (files?.length) {
                      setShowSavedClips(true);
                      setClipLibraryFilter('all');
                      await onUploadFootage(files, true);
                    }
                    e.target.value = '';
                  }}
                />
              </label>

              {/* Gallery Picker */}
              <label className="inline-flex items-center gap-1 px-3 min-h-[42px] sm:min-h-0 sm:py-1 rounded-lg sm:rounded-md bg-[#1B1F29] hover:bg-[#252B3B] border border-white/15 text-zinc-100 text-xs font-medium cursor-pointer whitespace-nowrap">
                <Plus className="w-3.5 h-3.5 text-amber-400" />
                Gallery
                <input
                  type="file"
                  accept="video/*,image/*,.mp4,.mov,.mkv,.m4v,.webm,.avi,.3gp,.jpg,.jpeg,.png,.webp,.heic"
                  multiple
                  className="hidden"
                  onChange={async (e) => {
                    const files = e.target.files;
                    if (files?.length) {
                      setShowSavedClips(true);
                      setClipLibraryFilter('all');
                      await onUploadFootage(files, false);
                    }
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>

          <p className="text-xs text-zinc-400">
            Uploaded or clipped footage stays in your <strong className="text-zinc-200">Clip Library</strong>—tap
            any clip to add only what you want into this video&apos;s mix. Or{' '}
            <button
              type="button"
              onClick={onJumpAssetLab}
              className="text-amber-400 hover:underline font-medium"
            >
              split a long video in Asset Lab
            </button>
            .
          </p>

          {/* ZONE A: ACTIVE CLIPS SELECTED FOR THIS VIDEO */}
          <div className="rounded-lg bg-[#0B0D11] border border-white/10 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-white">
                  Selected for This Video ({activeBatchAssets.length})
                </span>
                {activeBatchAssets.length > 0 && (
                  <span className="text-[11px] font-mono-tabular text-zinc-400">
                    · {activeBatchAssets.reduce((sum, c) => sum + (c.durationSec || 6), 0).toFixed(0)}s total footage
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {activeBatchAssets.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearAllActiveClips}
                    className="px-2.5 min-h-[34px] sm:min-h-0 sm:py-1 rounded bg-[#13161D] hover:bg-rose-500/15 border border-white/10 hover:border-rose-500/40 text-[11px] text-zinc-300 hover:text-rose-300 whitespace-nowrap"
                  >
                    Clear Mix
                  </button>
                )}
                {!showSavedClips && visualAssets.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowSavedClips(true)}
                    className="px-2.5 min-h-[34px] sm:min-h-0 sm:py-1 rounded bg-amber-500/15 border border-amber-500/40 text-[11px] font-medium text-amber-300 whitespace-nowrap"
                  >
                    + Select Clips
                  </button>
                )}
              </div>
            </div>

            {activeBatchAssets.length === 0 ? (
              <div className="rounded-lg border border-dashed border-white/15 bg-[#13161D]/50 py-5 px-3 text-center space-y-2">
                <p className="text-xs text-zinc-400">
                  No clips selected for this mix yet. Tap clips in your Clip Library below (or upload new clips above) to choose what goes into this video.
                </p>
              </div>
            ) : (
              <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
                {activeBatchAssets.map((clip) => (
                  <div
                    key={clip.id}
                    className="relative w-24 h-24 sm:w-20 sm:h-20 rounded-lg overflow-hidden bg-[#13161D] border border-amber-500/40 shrink-0 group"
                  >
                    {clip.type === 'video' ? (
                      clip.thumbnailUrl ? (
                        <img
                          src={clip.thumbnailUrl}
                          alt={clip.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-[#13161D]">
                          <Film className="w-5 h-5 text-amber-400" />
                        </div>
                      )
                    ) : (
                      <img
                        src={clip.url}
                        alt={clip.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    )}
                    {clip.liked && (
                      <Heart className="w-3.5 h-3.5 fill-rose-400 text-rose-400 absolute top-1.5 left-1.5" />
                    )}
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteClip(clip)}
                      title="Delete clip permanently"
                      className="touch-always-visible absolute bottom-6 right-1 w-6 h-6 sm:w-5 sm:h-5 rounded-md bg-black/80 text-zinc-300 hover:text-rose-400 flex items-center justify-center opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleClipInBatch(clip.id)}
                      title="Remove from this video mix"
                      className="touch-always-visible absolute top-1 right-1 w-7 h-7 sm:w-5 sm:h-5 rounded-md bg-black/80 text-zinc-200 hover:text-amber-300 flex items-center justify-center opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity text-sm sm:text-xs font-bold"
                    >
                      ×
                    </button>
                    <span className="absolute bottom-0 inset-x-0 bg-black/75 px-1.5 py-0.5 text-[10px] text-zinc-200 truncate">
                      {clip.name}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ZONE B: VISUAL CLIP LIBRARY (MANUAL PICKER + GALLERY LONG-PRESS MULTI-SELECT) */}
          {showSavedClips && (
            <div className="rounded-lg bg-[#0B0D11] border border-white/10 p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1 bg-[#13161D] border border-white/10 rounded-lg p-1">
                  {(
                    [
                      { id: 'all', label: `All (${visualAssets.length})` },
                      { id: 'selected', label: `In Mix (${activeBatchAssets.length})` },
                      {
                        id: 'unselected',
                        label: `Unused (${Math.max(0, visualAssets.length - activeBatchAssets.length)})`,
                      },
                      {
                        id: 'liked',
                        label: `Liked (${visualAssets.filter((a) => a.liked).length})`,
                      },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setClipLibraryFilter(f.id)}
                      className={`px-2.5 min-h-[34px] sm:min-h-0 sm:py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                        clipLibraryFilter === f.id
                          ? 'bg-amber-500 text-zinc-950 font-semibold'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {filteredLibraryAssets.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        isClipSelecting ? exitClipMultiSelect() : setClipMultiSelectMode(true)
                      }
                      className={`inline-flex items-center gap-1 px-2.5 min-h-[34px] sm:min-h-0 sm:py-1 rounded border text-[11px] font-medium whitespace-nowrap ${
                        isClipSelecting
                          ? 'bg-amber-500 text-zinc-950 border-amber-400 font-semibold'
                          : 'bg-[#13161D] hover:bg-[#1E2330] border-white/10 text-zinc-200'
                      }`}
                    >
                      <Check className="w-3 h-3" />
                      {isClipSelecting ? 'Done' : 'Select'}
                    </button>
                  )}
                  {filteredLibraryAssets.length > 0 && !isClipSelecting && (
                    <button
                      type="button"
                      onClick={() =>
                        onAddClipIdsToBatch(filteredLibraryAssets.map((a) => a.id))
                      }
                      className="px-2.5 min-h-[34px] sm:min-h-0 sm:py-1 rounded bg-[#13161D] hover:bg-[#1E2330] border border-white/10 text-[11px] text-amber-400 font-medium whitespace-nowrap"
                    >
                      Select Visible ({filteredLibraryAssets.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onJumpAssetLab}
                    className="text-xs text-amber-400 hover:underline py-1 whitespace-nowrap"
                  >
                    Long Video Clipper →
                  </button>
                </div>
              </div>

              {isClipSelecting ? (
                <div className="rounded-lg bg-[#13161D] border border-amber-500/40 p-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-amber-300 font-mono-tabular">
                      {validSelectedLibraryIds.length} selected
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const visibleIds = filteredLibraryAssets.map((a) => a.id);
                        const allVisibleChecked =
                          visibleIds.length > 0 &&
                          visibleIds.every((id) => validSelectedLibraryIds.includes(id));
                        if (allVisibleChecked) {
                          const rem = new Set(visibleIds);
                          setSelectedLibraryIds((prev) => prev.filter((id) => !rem.has(id)));
                        } else {
                          setSelectedLibraryIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
                        }
                      }}
                      className="px-2.5 min-h-[32px] sm:min-h-0 sm:py-1 rounded bg-[#0B0D11] hover:bg-[#1E2330] border border-white/10 text-[11px] text-zinc-200 whitespace-nowrap"
                    >
                      {filteredLibraryAssets.length > 0 &&
                      filteredLibraryAssets.every((a) => validSelectedLibraryIds.includes(a.id))
                        ? 'Deselect Visible'
                        : `Select All (${filteredLibraryAssets.length})`}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={validSelectedLibraryIds.length === 0}
                      onClick={() => {
                        onAddClipIdsToBatch(validSelectedLibraryIds);
                        exitClipMultiSelect();
                      }}
                      className="inline-flex items-center gap-1 px-2.5 min-h-[34px] sm:min-h-0 sm:py-1 rounded bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-950 text-[11px] font-bold whitespace-nowrap"
                    >
                      <Plus className="w-3 h-3" />
                      Add to Mix
                    </button>

                    {anySelectedLibraryInMix && (
                      <button
                        type="button"
                        onClick={() => {
                          onRemoveClipIdsFromBatch(validSelectedLibraryIds);
                          exitClipMultiSelect();
                        }}
                        className="px-2.5 min-h-[34px] sm:min-h-0 sm:py-1 rounded bg-[#0B0D11] hover:bg-[#1E2330] border border-white/15 text-[11px] text-zinc-200 whitespace-nowrap"
                      >
                        Remove from Mix
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={validSelectedLibraryIds.length === 0}
                      onClick={() => setConfirmBulkDeleteClips(true)}
                      className="inline-flex items-center gap-1 px-2.5 min-h-[34px] sm:min-h-0 sm:py-1 rounded bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-[11px] font-semibold whitespace-nowrap"
                    >
                      <Trash2 className="w-3 h-3" />
                      Delete ({validSelectedLibraryIds.length})
                    </button>
                  </div>
                </div>
              ) : (
                visualAssets.length > 0 && (
                  <p className="text-[11px] text-zinc-500">
                    Tip: Long-press any clip (or tap <strong className="text-zinc-300">Select</strong>) to pick multiple files to delete or add to your mix at once.
                  </p>
                )
              )}

              {clipsByFolder.length === 0 ? (
                <p className="text-xs text-zinc-500 text-center py-4">
                  No clips match this filter yet.
                </p>
              ) : (
                <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
                  {clipsByFolder.map(([folderName, folderClips]) => {
                    const selectedInFolder = folderClips.filter((c) =>
                      activeClipIds.includes(c.id)
                    ).length;
                    const allSelected =
                      folderClips.length > 0 && selectedInFolder === folderClips.length;
                    const allCheckedInFolder =
                      folderClips.length > 0 &&
                      folderClips.every((c) => validSelectedLibraryIds.includes(c.id));

                    return (
                      <div
                        key={folderName}
                        className="rounded-lg bg-[#13161D] border border-white/10 p-2.5 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white truncate">
                            {folderName}{' '}
                            <span className="text-zinc-400 font-normal font-mono-tabular">
                              ({selectedInFolder}/{folderClips.length} selected)
                            </span>
                          </span>
                          {isClipSelecting ? (
                            <button
                              type="button"
                              onClick={() => {
                                const folderIds = folderClips.map((c) => c.id);
                                if (allCheckedInFolder) {
                                  const rem = new Set(folderIds);
                                  setSelectedLibraryIds((prev) => prev.filter((id) => !rem.has(id)));
                                } else {
                                  setSelectedLibraryIds((prev) =>
                                    Array.from(new Set([...prev, ...folderIds]))
                                  );
                                }
                              }}
                              className="min-h-[34px] sm:min-h-0 px-2 text-xs text-amber-300 hover:underline whitespace-nowrap"
                            >
                              {allCheckedInFolder ? 'Deselect Folder' : 'Check Folder'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onSetFolderClipsActive(folderName, !allSelected)}
                              className="min-h-[34px] sm:min-h-0 px-2 text-xs text-amber-400 hover:underline whitespace-nowrap"
                            >
                              {allSelected ? 'Deselect Folder' : 'Select Folder'}
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                          {folderClips.map((clip) => {
                            const selected = activeClipIds.includes(clip.id);
                            const isChecked = validSelectedLibraryIds.includes(clip.id);
                            const isHorizontal = (clip.width || 0) > (clip.height || 0);
                            return (
                              <div
                                key={clip.id}
                                onPointerDown={(e) => handleLibraryCardPointerDown(clip.id, e)}
                                onPointerMove={handleLibraryCardPointerMove}
                                onPointerUp={clearClipLongPress}
                                onPointerCancel={clearClipLongPress}
                                onPointerLeave={clearClipLongPress}
                                onContextMenu={(e) => e.preventDefault()}
                                className={`rounded-lg overflow-hidden border transition-all flex flex-col select-none touch-manipulation ${
                                  isClipSelecting
                                    ? isChecked
                                      ? 'bg-amber-500/18 border-amber-400 shadow-[0_0_0_1px_rgba(245,158,11,0.5)]'
                                      : 'bg-[#0B0D11] border-white/20 hover:border-amber-500/40'
                                    : selected
                                    ? 'bg-amber-500/12 border-amber-500 shadow-[0_0_0_1px_rgba(245,158,11,0.35)]'
                                    : 'bg-[#0B0D11] border-white/10 hover:border-white/25'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (clipSuppressNextClickRef.current) {
                                      clipSuppressNextClickRef.current = false;
                                      return;
                                    }
                                    if (isClipSelecting) {
                                      toggleLibraryMultiSelectCard(clip.id);
                                    } else {
                                      onToggleClipInBatch(clip.id);
                                    }
                                  }}
                                  className="relative aspect-video bg-black w-full text-left group"
                                >
                                  {clip.type === 'video' ? (
                                    clip.thumbnailUrl ? (
                                      <img
                                        src={clip.thumbnailUrl}
                                        alt={clip.name}
                                        draggable={false}
                                        className="w-full h-full object-cover"
                                      />
                                    ) : (
                                      <div className="w-full h-full flex items-center justify-center bg-[#13161D]">
                                        <Film className="w-5 h-5 text-amber-400/80" />
                                      </div>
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

                                  {isClipSelecting ? (
                                    <span
                                      className={`absolute top-1.5 left-1.5 w-6 h-6 rounded-full border-2 flex items-center justify-center transition-colors shadow ${
                                        isChecked
                                          ? 'bg-amber-500 border-amber-400 text-zinc-950'
                                          : 'bg-black/60 border-white/75 text-transparent'
                                      }`}
                                    >
                                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                                    </span>
                                  ) : (
                                    <span
                                      className={`absolute top-1.5 left-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                        selected
                                          ? 'bg-amber-500 text-zinc-950'
                                          : 'bg-black/75 text-zinc-200 border border-white/15'
                                      }`}
                                    >
                                      {selected ? (
                                        <>
                                          <Check className="w-3 h-3" /> In Mix
                                        </>
                                      ) : (
                                        '+ Select'
                                      )}
                                    </span>
                                  )}

                                  <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono-tabular text-zinc-200">
                                    {clip.durationSec.toFixed(1)}s
                                    {isHorizontal ? ' · 16:9' : ''}
                                  </span>
                                </button>

                                <div className="px-2 py-1.5 flex items-center justify-between gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (clipSuppressNextClickRef.current) {
                                        clipSuppressNextClickRef.current = false;
                                        return;
                                      }
                                      if (isClipSelecting) {
                                        toggleLibraryMultiSelectCard(clip.id);
                                      } else {
                                        onToggleClipInBatch(clip.id);
                                      }
                                    }}
                                    className="text-[11px] font-medium text-zinc-200 truncate flex-1 text-left"
                                  >
                                    {clip.name}
                                  </button>

                                  {!isClipSelecting && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => onToggleLikeAsset(clip.id)}
                                        title="Like clip"
                                        className="min-w-[30px] min-h-[30px] sm:min-w-0 sm:min-h-0 sm:p-1 flex items-center justify-center text-zinc-400 hover:text-rose-400 shrink-0"
                                      >
                                        <Heart
                                          className={`w-3.5 h-3.5 sm:w-3 sm:h-3 ${
                                            clip.liked ? 'fill-rose-400 text-rose-400' : ''
                                          }`}
                                        />
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteClip(clip)}
                                        title="Delete clip permanently"
                                        className="min-w-[30px] min-h-[30px] sm:min-w-0 sm:min-h-0 sm:p-1 flex items-center justify-center text-zinc-500 hover:text-rose-400 shrink-0"
                                      >
                                        <Trash2 className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                                      </button>
                                    </>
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
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-zinc-400 font-mono-tabular">
                {activeBatchAssets.length} active clip{activeBatchAssets.length === 1 ? '' : 's'}
              </span>
              {horizontalClipsCount > 0 && (
                <>
                  <span className="text-zinc-600" aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => void onRetrackHorizontalClips()}
                    disabled={isTrackingSubjects}
                    className="inline-flex items-center gap-1 min-h-[36px] sm:min-h-0 text-amber-400 hover:underline disabled:opacity-60 font-medium"
                  >
                    <Sparkles className="w-3 h-3" />
                    {isTrackingSubjects
                      ? 'Centering Characters...'
                      : `AI Center (${horizontalClipsCount} Horizontal)`}
                  </button>
                </>
              )}
            </div>
            <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer min-h-[40px] sm:min-h-[36px]">
              <input
                type="checkbox"
                checked={stage3D.includeInReel}
                onChange={(e) => onToggleInclude3D(e.target.checked)}
                className="accent-amber-500 w-4 h-4"
              />
              Include 3D Vinyl Stage cuts
            </label>
          </div>
        </div>

        {/* STEP 3: UPLOAD SONG & SAVED SONGS WITH AUTO-FILLED LYRICS */}
        <div id="studio-step-3" className="scroll-mt-14 rounded-xl bg-[#13161D] border border-white/10 p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-md bg-amber-500/15 text-amber-400 text-xs font-bold flex items-center justify-center font-mono-tabular">
                3
              </span>
              <h2 className="text-sm font-semibold text-white">Upload Song</h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowSavedSongs((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 min-h-[42px] sm:min-h-0 sm:py-1 rounded-lg sm:rounded-md bg-[#1B1F29] hover:bg-[#252B3B] border border-white/10 text-xs text-zinc-200 whitespace-nowrap"
              >
                <Bookmark className="w-3.5 h-3.5 text-amber-400" />
                Saved Songs ({savedSongs.length})
              </button>
              <label className="inline-flex items-center gap-1 px-3 min-h-[42px] sm:min-h-0 sm:py-1 rounded-lg sm:rounded-md bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold cursor-pointer whitespace-nowrap">
                <Music className="w-3.5 h-3.5" />
                {activeAudioAsset ? 'Change Song' : 'Upload Song'}
                <input
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void onUploadSong(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>

          <p className="text-xs text-zinc-400">
            Songs &amp; their synced lyrics are saved to the <strong className="text-zinc-200">backend</strong>{' '}
            automatically—re-uploading the same audio or picking it from Saved restores your exact sync as-is.
          </p>

          {showSavedSongs && (
            <div className="rounded-lg bg-[#0B0D11] border border-white/10 p-3 space-y-2">
              <div className="text-[11px] font-medium text-zinc-400">
                Backend Saved Songs + Synced Lyrics Vault
              </div>
              {savedSongs.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  No saved songs yet. Upload a song and sync its lyrics—it saves automatically.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {savedSongs.map((s) => {
                    const lockedCount = s.lyricCues.filter((c) => c.lockedManual).length;
                    return (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-2 pl-2.5 pr-1 py-1 rounded-md bg-[#13161D] border border-white/10"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            void onSelectSavedSong(s);
                            setShowSavedSongs(false);
                          }}
                          className="flex-1 text-left min-w-0 py-1.5"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-xs font-medium text-white truncate">{s.name}</span>
                            {s.hasBackendAudio && (
                              <span className="text-[10px] text-emerald-400 shrink-0 font-medium">
                                · Backend Saved
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-zinc-400 font-mono-tabular">
                            {s.beatGrid.bpm} BPM · {s.durationSec.toFixed(0)}s ·{' '}
                            {s.lyricCues.length} lines
                            {lockedCount > 0 ? ` (${lockedCount} locked)` : ''}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSong({ id: s.id, name: s.name, kind: 'saved' })}
                          title="Delete saved song"
                          className="min-w-[42px] min-h-[42px] sm:min-w-0 sm:min-h-0 sm:p-1.5 flex items-center justify-center text-zinc-500 hover:text-rose-400"
                        >
                          <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeAudioAsset && (
            <div className="rounded-lg bg-[#0B0D11] border border-white/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">
                  {activeAudioAsset.name}
                </div>
                <div className="text-[11px] text-zinc-400 font-mono-tabular mt-0.5">
                  {beatGrid.bpm} BPM · {beatGrid.durationSec.toFixed(1)}s ·{' '}
                  {beatGrid.dropsSec.length} drops
                </div>
              </div>
              <div className="grid grid-cols-3 sm:flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => void toggleAuditionPlay()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 min-h-[42px] sm:min-h-0 sm:py-1.5 rounded-lg sm:rounded-md bg-[#1B1F29] hover:bg-[#252B3B] text-xs text-white whitespace-nowrap"
                >
                  {auditionPlaying ? (
                    <>
                      <Pause className="w-3.5 h-3.5 text-amber-400" /> Pause
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 text-amber-400" /> Play
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onSaveCurrentSongToVault}
                  className="inline-flex items-center justify-center gap-1.5 px-3 min-h-[42px] sm:min-h-0 sm:py-1.5 rounded-lg sm:rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-medium text-amber-300 whitespace-nowrap"
                >
                  <Bookmark className="w-3.5 h-3.5" />
                  Save Song
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setConfirmDeleteSong({
                      id: activeAudioAsset.id,
                      name: activeAudioAsset.name,
                      kind: 'active',
                    })
                  }
                  title="Delete song"
                  className="inline-flex items-center justify-center gap-1.5 px-3 min-h-[42px] sm:min-h-0 sm:py-1.5 rounded-lg sm:rounded-md bg-[#1B1F29] hover:bg-rose-500/20 border border-white/10 hover:border-rose-500/40 text-xs font-medium text-zinc-300 hover:text-rose-300 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              </div>
            </div>
          )}
        </div>

        {/* STEP 4: UPLOAD / EDIT LYRICS + SMART ARRANGEMENT STYLING */}
        <div id="studio-step-4" className="scroll-mt-14 rounded-xl bg-[#13161D] border border-white/10 p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-md bg-amber-500/15 text-amber-400 text-xs font-bold flex items-center justify-center font-mono-tabular">
                4
              </span>
              <h2 className="text-sm font-semibold text-white">Lyrics &amp; Smart Styling</h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1 px-2.5 min-h-[42px] sm:min-h-0 sm:py-1 rounded-lg sm:rounded-md bg-[#1B1F29] hover:bg-[#252B3B] border border-white/10 text-xs text-zinc-200 cursor-pointer whitespace-nowrap">
                <FileText className="w-3.5 h-3.5 text-amber-400" />
                Import .TXT/.LRC
                <input
                  type="file"
                  accept=".txt,.lrc,text/plain"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportLyricsFile(f);
                    e.target.value = '';
                  }}
                />
              </label>

              <button
                type="button"
                onClick={() => void handleToggleMic()}
                disabled={isTranscribing}
                className={`inline-flex items-center gap-1 px-2.5 min-h-[42px] sm:min-h-0 sm:py-1 rounded-lg sm:rounded-md border text-xs font-medium whitespace-nowrap ${
                  isRecordingMic
                    ? 'bg-rose-600 border-rose-500 text-white'
                    : 'bg-[#1B1F29] hover:bg-[#252B3B] border-white/10 text-zinc-200'
                }`}
              >
                <Mic className="w-3.5 h-3.5 text-amber-400" />
                {isTranscribing ? 'Transcribing...' : isRecordingMic ? 'Stop Mic' : 'Mic Vocals'}
              </button>
            </div>
          </div>

          <textarea
            value={lyricsText}
            onChange={(e) => onLyricsTextChange(e.target.value)}
            rows={4}
            placeholder="Paste lyrics line by line (supports [MM:SS] LRC timestamps too). Editable anytime—even when auto-filled from a saved song."
            className="w-full rounded-lg bg-[#0B0D11] border border-white/10 p-3 text-sm sm:text-xs text-zinc-100 leading-relaxed focus:outline-none focus:border-amber-500/60"
          />

          {/* Smart Arrangement Controls: Font, Size, Background-Adaptive Color, Placement */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div>
              <span className="text-[11px] text-zinc-500 block mb-1">Font</span>
              <select
                value={lyricStyle.fontFamily}
                onChange={(e) =>
                  onLyricStyleChange({ fontFamily: e.target.value as LyricFontFamily })
                }
                className="w-full bg-[#0B0D11] border border-white/10 rounded-lg sm:rounded-md px-2.5 min-h-[42px] sm:min-h-0 sm:py-1.5 text-xs text-zinc-200"
              >
                <option value="auto">Smart Auto Font</option>
                <option value="cinema">Cinema Tall (Bebas)</option>
                <option value="modern">Modern Bold</option>
                <option value="editorial">Editorial Serif</option>
                <option value="street">Street Grotesk</option>
              </select>
            </div>

            <div>
              <span className="text-[11px] text-zinc-500 block mb-1">Color Adaptation</span>
              <select
                value={lyricStyle.colorMode}
                onChange={(e) =>
                  onLyricStyleChange({ colorMode: e.target.value as LyricColorMode })
                }
                className="w-full bg-[#0B0D11] border border-white/10 rounded-lg sm:rounded-md px-2.5 min-h-[42px] sm:min-h-0 sm:py-1.5 text-xs text-zinc-200"
              >
                <option value="auto-contrast">Auto (Per Background)</option>
                <option value="amber-gold">Amber Gold</option>
                <option value="pure-white">Crisp White</option>
                <option value="cyan-neon">Cyan Electric</option>
                <option value="rose-editorial">Rose Editorial</option>
              </select>
            </div>

            <div>
              <span className="text-[11px] text-zinc-500 block mb-1">Arrangement</span>
              <select
                value={lyricStyle.placement}
                onChange={(e) =>
                  onLyricStyleChange({ placement: e.target.value as LyricPlacement })
                }
                className="w-full bg-[#0B0D11] border border-white/10 rounded-lg sm:rounded-md px-2.5 min-h-[42px] sm:min-h-0 sm:py-1.5 text-xs text-zinc-200"
              >
                <option value="smart">Smart Dynamic</option>
                <option value="bottom">Lower Third</option>
                <option value="center">Center Hook</option>
              </select>
            </div>

            <div>
              <span className="text-[11px] text-zinc-500 block mb-1">Animation</span>
              <select
                value={lyricAnim}
                onChange={(e) => onLyricAnimChange(e.target.value as LyricAnimation)}
                className="w-full bg-[#0B0D11] border border-white/10 rounded-lg sm:rounded-md px-2.5 min-h-[42px] sm:min-h-0 sm:py-1.5 text-xs text-zinc-200"
              >
                <option value="karaoke-glow">Word Karaoke</option>
                <option value="pop">Pop Beat Punch</option>
                <option value="slide-up">Cinema Slide</option>
              </select>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <label className="flex items-center gap-3 text-xs text-zinc-300 min-h-[40px] sm:min-h-0">
              <span>Size</span>
              <input
                type="range"
                min={0.75}
                max={1.45}
                step={0.05}
                value={lyricStyle.fontScale}
                onChange={(e) => onLyricStyleChange({ fontScale: Number(e.target.value) })}
                className="flex-1 sm:w-28 accent-amber-500"
              />
              <span className="font-mono-tabular text-amber-400">
                {Math.round(lyricStyle.fontScale * 100)}%
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
              <span className="text-[11px] text-emerald-400 font-medium font-mono-tabular">
                Live synced · {lyricCues.length} {lyricCues.length === 1 ? 'line' : 'lines'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onParseLyricsToCues();
                    scrollToStep(5);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3 min-h-[42px] sm:min-h-0 sm:py-1.5 rounded-lg sm:rounded-md bg-[#1B1F29] hover:bg-[#252B3B] border border-white/10 text-xs font-medium text-zinc-200 whitespace-nowrap"
                >
                  Edit in Step 5
                </button>
                <button
                  type="button"
                  onClick={() => void onAiSyncLyrics()}
                  disabled={isSyncingLyrics || !activeAudioAsset || lyricCues.length === 0}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[42px] sm:min-h-0 sm:py-1.5 rounded-lg sm:rounded-md bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-950 text-xs font-bold whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {isSyncingLyrics ? 'Syncing...' : manualLockedCount > 0 ? 'AI Sync Rest' : 'AI Sync'}
                </button>
              </div>
            </div>
          </div>
          <p className="text-[11px] text-zinc-400">
            Edits or deleted lines above update Step 5 immediately, automatically shift later lines to keep their time spans, and lock intact lines before your edit safe.
          </p>
        </div>
      </div>

      {/* STEP 5: CLEAN SPLIT MASTER-DETAIL LYRIC SYNC STUDIO */}
      <div id="studio-step-5" className="scroll-mt-14 rounded-xl bg-[#13161D] border border-white/10 p-4 sm:p-6 space-y-4 sm:space-y-5">
        {/* Top Row: Step Title + Quiet Status + Save Sync + AI Sync CTA */}
        <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 pb-4 border-b border-white/10">
          <div className="flex items-start gap-3">
            <span className="w-7 h-7 rounded-md bg-amber-500/15 text-amber-400 text-xs font-bold flex items-center justify-center font-mono-tabular shrink-0 mt-0.5">
              5
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-white">Sync Lyrics to Audio</h2>
                <span className="text-zinc-600" aria-hidden="true">·</span>
                <span
                  className={`text-xs font-medium ${
                    lyricSyncStatus === 'ai-synced'
                      ? 'text-emerald-400'
                      : lyricSyncStatus === 'tap-synced'
                      ? 'text-amber-400'
                      : 'text-zinc-400'
                  }`}
                >
                  {lyricSyncStatus === 'ai-synced'
                    ? 'AI Vocal Aligned'
                    : lyricSyncStatus === 'tap-synced'
                    ? 'Manually Refined'
                    : 'Estimated Spacing'}
                </span>
                {manualLockedCount > 0 && (
                  <>
                    <span className="text-zinc-600" aria-hidden="true">·</span>
                    <span className="text-xs text-emerald-400 font-medium font-mono-tabular">
                      {manualLockedCount} locked safe
                    </span>
                  </>
                )}
                {lastAutoSavedAt && (
                  <>
                    <span className="text-zinc-600" aria-hidden="true">·</span>
                    <span className="text-xs text-zinc-400">Auto-saved</span>
                  </>
                )}
              </div>
              <p className="text-xs text-zinc-400 mt-1">
                Manually edited lines are <strong className="text-zinc-200">locked safe</strong>—pressing
                AI Sync learns from them without overwriting your manual sync.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full sm:w-auto shrink-0">
            <div className="grid grid-cols-5 sm:flex items-center gap-1 bg-[#0B0D11] border border-white/10 rounded-lg p-1">
              <span className="text-[11px] text-zinc-400 px-1.5 sm:px-2 flex items-center justify-center sm:justify-start whitespace-nowrap">
                Shift
              </span>
              {([-0.5, -0.1, 0.1, 0.5] as const).map((delta) => (
                <button
                  key={`global-${delta}`}
                  type="button"
                  onClick={() => onShiftAllLyrics(delta)}
                  className="px-1.5 sm:px-2 min-h-[40px] sm:min-h-0 sm:py-1 rounded text-xs font-mono-tabular text-zinc-200 hover:bg-[#1B1F29] transition-colors whitespace-nowrap"
                >
                  {delta > 0 ? `+${delta}s` : `${delta}s`}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:flex items-center gap-2">
              <button
                type="button"
                onClick={triggerExplicitSaveSync}
                disabled={lyricCues.length === 0}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[46px] sm:min-h-0 sm:py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/45 text-emerald-300 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                {saveFlash ? 'Saved!' : 'Save Sync'}
              </button>

              <button
                type="button"
                onClick={() => void onAiSyncLyrics()}
                disabled={isSyncingLyrics || !activeAudioAsset}
                className="inline-flex items-center justify-center gap-2 px-4 min-h-[46px] sm:min-h-0 sm:py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-zinc-950 text-xs font-bold transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {isSyncingLyrics
                  ? 'Aligning...'
                  : manualLockedCount > 0
                  ? 'AI Sync Rest'
                  : 'AI Sync Lyrics'}
              </button>
            </div>
          </div>
        </div>

        {/* Audio Scrubber & Tap-Sync Transport */}
        <div className="rounded-lg bg-[#0B0D11] border border-white/10 p-3 sm:px-4 sm:py-3 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex items-center justify-between sm:justify-start gap-3 shrink-0">
            <button
              type="button"
              onClick={() => (auditionPlaying ? stopAuditionPlayback() : void toggleAuditionPlay())}
              disabled={!activeAudioAsset}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[44px] sm:min-h-0 sm:py-1.5 rounded-lg sm:rounded-md bg-[#1B1F29] hover:bg-[#252B3B] disabled:opacity-50 text-xs font-semibold text-white whitespace-nowrap"
            >
              {auditionPlaying ? (
                <>
                  <Pause className="w-3.5 h-3.5 text-amber-400" /> Pause
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 text-amber-400" /> Play Song
                </>
              )}
            </button>
            <span className="text-xs font-mono-tabular text-zinc-200 whitespace-nowrap">
              {fmtSec(auditionTime)} <span className="text-zinc-500">/ {fmtSec(beatGrid.durationSec)}</span>
            </span>
          </div>

          {/* Touch-Friendly Timeline Scrubber with Cue Start Ticks */}
          <div
            onPointerDown={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              void toggleAuditionPlay(pct * Math.max(1, beatGrid.durationSec));
            }}
            className="relative w-full sm:flex-1 h-11 sm:h-7 rounded-lg sm:rounded bg-[#13161D] border border-white/10 cursor-pointer overflow-hidden touch-none"
            title="Tap or drag to jump in song"
          >
            <div
              style={{
                width: `${
                  beatGrid.durationSec > 0
                    ? Math.min(100, (auditionTime / beatGrid.durationSec) * 100)
                    : 0
                }%`,
              }}
              className="absolute inset-y-0 left-0 bg-amber-500/20 pointer-events-none"
            />
            {lyricCues.map((c, idx) => {
              const leftPct =
                beatGrid.durationSec > 0 ? (c.startSec / beatGrid.durationSec) * 100 : 0;
              return (
                <div
                  key={c.id}
                  style={{ left: `${Math.min(99.5, Math.max(0, leftPct))}%` }}
                  className={`absolute top-0 bottom-0 w-[2px] pointer-events-none ${
                    idx === focusedCueIdx
                      ? 'bg-amber-400'
                      : c.lockedManual
                      ? 'bg-emerald-400/80'
                      : 'bg-zinc-600/70'
                  }`}
                />
              );
            })}
            <div
              style={{
                left: `${
                  beatGrid.durationSec > 0
                    ? Math.min(99.5, (auditionTime / beatGrid.durationSec) * 100)
                    : 0
                }%`,
              }}
              className="absolute top-0 bottom-0 w-0.5 bg-white pointer-events-none"
            />
          </div>

          <button
            type="button"
            onClick={() => handleTapStampLine()}
            disabled={lyricCues.length === 0 || !activeAudioAsset}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 min-h-[48px] sm:min-h-0 sm:py-1.5 rounded-lg sm:rounded-md bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] disabled:opacity-50 text-zinc-950 text-xs font-bold whitespace-nowrap shrink-0"
          >
            Tap-Sync Line #{Math.min(tapLineIdx + 1, Math.max(1, lyricCues.length))}
          </button>
        </div>

        {activePlayingCue && (
          <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 flex items-center justify-between gap-2 text-xs">
            <span className="text-amber-300 font-medium truncate">
              Now Singing: &ldquo;{activePlayingCue.text}&rdquo;
            </span>
            <span className="font-mono-tabular text-[11px] text-amber-400 shrink-0">
              {fmtSec(activePlayingCue.startSec)}–{fmtSec(activePlayingCue.endSec)}
            </span>
          </div>
        )}

        {/* Master-Detail Split Workspace */}
        {lyricCues.length === 0 ? (
          <div className="rounded-lg bg-[#0B0D11] border border-dashed border-white/15 py-8 px-4 text-center space-y-2">
            <p className="text-xs text-zinc-400">
              No lyric lines loaded yet. Paste or import lyrics in Step 4 above and they sync here automatically.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
            {/* LEFT (Desktop) / BELOW (Mobile): Clean Scannable Lyric Queue (7 cols) */}
            <div className="order-2 lg:order-1 lg:col-span-7 rounded-lg bg-[#0B0D11] border border-white/10 divide-y divide-white/5 max-h-[300px] sm:max-h-[380px] overflow-y-auto">
              {lyricCues.map((cue, idx) => {
                const isSelected = idx === focusedCueIdx;
                const isAuditioningThis = activeSliceCueId === cue.id && auditionPlaying;
                const isPlayingAcross =
                  auditionPlaying && !activeSliceCueId && auditionTime >= cue.startSec && auditionTime <= cue.endSec;

                return (
                  <div
                    key={cue.id}
                    ref={(el) => {
                      if (el) cueRowRefs.current.set(cue.id, el);
                      else cueRowRefs.current.delete(cue.id);
                    }}
                    onClick={() => {
                      setFocusedCueIdx(idx);
                      setTapLineIdx(idx);
                      setPendingOverlapConsent(null);
                    }}
                    className={`flex items-center gap-2 sm:gap-2.5 px-2.5 sm:px-3.5 min-h-[48px] py-2 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-amber-500/12'
                        : isPlayingAcross
                        ? 'bg-white/[0.04]'
                        : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setFocusedCueIdx(idx);
                        setTapLineIdx(idx);
                        if (isAuditioningThis) {
                          stopAuditionPlayback();
                        } else {
                          void playLineSlice(cue.startSec, cue.endSec, cue.id);
                        }
                      }}
                      title={isAuditioningThis ? 'Stop line preview' : 'Play this line only'}
                      className={`w-9 h-9 sm:w-7 sm:h-7 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                        isAuditioningThis
                          ? 'bg-amber-500 text-zinc-950'
                          : 'bg-[#171B24] hover:bg-amber-500 hover:text-zinc-950 text-amber-400'
                      }`}
                    >
                      {isAuditioningThis ? (
                        <Square className="w-3.5 h-3.5 fill-current" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                    </button>

                    <span
                      className={`text-xs font-mono-tabular w-6 shrink-0 ${
                        isSelected ? 'text-amber-400 font-bold' : 'text-zinc-500'
                      }`}
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </span>

                    <input
                      type="text"
                      value={cue.text}
                      onClick={(e) => {
                        e.stopPropagation();
                        setFocusedCueIdx(idx);
                      }}
                      onChange={(e) => onUpdateSingleCue(cue.id, { text: e.target.value })}
                      className="flex-1 min-w-0 bg-transparent text-xs text-zinc-100 focus:outline-none focus:text-white truncate"
                    />

                    {cue.lockedManual && (
                      <span title="Manually synced & protected from AI overwrite" className="text-emerald-400 shrink-0">
                        <Lock className="w-3 h-3" />
                      </span>
                    )}

                    <span className="text-[11px] font-mono-tabular text-zinc-400 shrink-0 whitespace-nowrap">
                      {fmtSec(cue.startSec)} – {fmtSec(cue.endSec)}
                    </span>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteCue(idx);
                      }}
                      title="Delete this line"
                      className="min-w-[34px] min-h-[34px] sm:min-w-0 sm:min-h-0 sm:p-1 flex items-center justify-center text-zinc-500 hover:text-rose-400 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                    </button>
                  </div>
                );
              })}
            </div>

            {/* RIGHT (Desktop) / TOP (Mobile): Dedicated Selected Line Inspector (5 cols) */}
            {lyricCues[focusedCueIdx] && (() => {
              const fc = lyricCues[focusedCueIdx];
              const dur = Math.max(0.1, fc.endSec - fc.startSec);
              const isPlayingFc = activeSliceCueId === fc.id && auditionPlaying;
              const steps = [-1, -0.5, -0.1, 0.1, 0.5, 1] as const;
              const hasUnlockedAbove =
                focusedCueIdx > 0 && lyricCues.slice(0, focusedCueIdx).some((c) => !c.lockedManual);

              return (
                <div className="order-1 lg:order-2 lg:col-span-5 rounded-lg bg-[#0B0D11] border border-white/10 p-3.5 sm:p-4 space-y-4">
                  {/* Inspector Header: Line Status + Large Navigation Buttons + Save Sync */}
                  <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 pb-3 border-b border-white/10">
                    <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2">
                      <span className="text-xs font-semibold text-amber-400 font-mono-tabular">
                        Line {focusedCueIdx + 1}/{lyricCues.length}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateSingleCue(fc.id, { lockedManual: !fc.lockedManual })
                        }
                        title={
                          fc.lockedManual
                            ? 'Protected from AI Sync — click to unlock'
                            : 'Click to lock manually'
                        }
                        className={`inline-flex items-center gap-1 px-2.5 min-h-[36px] sm:min-h-0 sm:py-1 rounded-md text-xs sm:text-[11px] font-medium border transition-colors ${
                          fc.lockedManual
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                            : 'bg-[#13161D] border-white/10 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {fc.lockedManual ? (
                          <>
                            <Lock className="w-3 h-3" /> Locked
                          </>
                        ) : (
                          <>
                            <Unlock className="w-3 h-3" /> AI Auto
                          </>
                        )}
                      </button>

                      {hasUnlockedAbove && (
                        <button
                          type="button"
                          onClick={() => handleLockLinesUpTo(focusedCueIdx)}
                          title={`Lock lines 1 through ${focusedCueIdx + 1} safe from AI overwrite`}
                          className="inline-flex items-center gap-1 px-2 min-h-[36px] sm:min-h-0 sm:py-1 rounded-md bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/35 text-[11px] font-medium text-emerald-300 whitespace-nowrap"
                        >
                          <Lock className="w-3 h-3" /> Lock 1–{focusedCueIdx + 1}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleDeleteCue(focusedCueIdx)}
                        title="Delete selected lyric line"
                        className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 sm:p-1.5 rounded-md bg-[#13161D] hover:bg-rose-500/20 border border-white/10 hover:border-rose-500/40 text-zinc-400 hover:text-rose-300"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-3 sm:flex items-center gap-1.5 w-full sm:w-auto">
                      <button
                        type="button"
                        disabled={focusedCueIdx === 0}
                        onClick={() => {
                          const prevIdx = Math.max(0, focusedCueIdx - 1);
                          const target = lyricCues[prevIdx];
                          setFocusedCueIdx(prevIdx);
                          setTapLineIdx(prevIdx);
                          setPendingOverlapConsent(null);
                          if (target && autoPlayOnEdit) {
                            void playLineSlice(target.startSec, target.endSec, target.id);
                          }
                        }}
                        className="inline-flex items-center justify-center gap-1 px-2.5 min-h-[46px] sm:min-h-[38px] rounded-lg bg-[#13161D] hover:bg-[#1E2330] disabled:opacity-35 text-xs font-semibold text-zinc-100 border border-white/15"
                        title="Previous line"
                      >
                        <ChevronLeft className="w-4 h-4" />
                        Prev
                      </button>
                      <button
                        type="button"
                        disabled={focusedCueIdx >= lyricCues.length - 1}
                        onClick={() => {
                          const nextIdx = Math.min(lyricCues.length - 1, focusedCueIdx + 1);
                          const target = lyricCues[nextIdx];
                          setFocusedCueIdx(nextIdx);
                          setTapLineIdx(nextIdx);
                          setPendingOverlapConsent(null);
                          if (target && autoPlayOnEdit) {
                            void playLineSlice(target.startSec, target.endSec, target.id);
                          }
                        }}
                        className="inline-flex items-center justify-center gap-1 px-2.5 min-h-[46px] sm:min-h-[38px] rounded-lg bg-[#13161D] hover:bg-[#1E2330] disabled:opacity-35 text-xs font-semibold text-zinc-100 border border-white/15"
                        title="Next line"
                      >
                        Next
                        <ChevronRight className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={triggerExplicitSaveSync}
                        className="inline-flex items-center justify-center gap-1 px-2.5 min-h-[46px] sm:min-h-[38px] rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold whitespace-nowrap"
                        title="Save current lyric sync"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {saveFlash ? 'Saved!' : 'Save'}
                      </button>
                    </div>
                  </div>

                  {/* Lyric Text + Direct Editable Seconds Fields */}
                  <div className="space-y-2.5">
                    <input
                      type="text"
                      value={fc.text}
                      onChange={(e) => onUpdateSingleCue(fc.id, { text: e.target.value })}
                      className="w-full rounded-lg sm:rounded-md bg-[#13161D] border border-white/10 px-3 min-h-[44px] sm:min-h-0 sm:py-2 text-sm sm:text-xs font-medium text-white focus:outline-none focus:border-amber-500/60"
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <label className="rounded-lg sm:rounded bg-[#13161D] border border-white/10 px-2.5 min-h-[42px] sm:min-h-0 sm:py-1.5 flex items-center justify-between gap-1 text-[11px]">
                        <span className="text-zinc-400">Start</span>
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max={beatGrid.durationSec}
                          value={startDraftVal}
                          onChange={(e) => setStartDraftVal(e.target.value)}
                          onBlur={() => applyDirectSeconds(focusedCueIdx, startDraftVal, endDraftVal)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              applyDirectSeconds(focusedCueIdx, startDraftVal, endDraftVal);
                            }
                          }}
                          className="w-12 sm:w-14 bg-transparent text-right font-mono-tabular font-semibold text-amber-400 focus:outline-none"
                        />
                      </label>
                      <label className="rounded-lg sm:rounded bg-[#13161D] border border-white/10 px-2.5 min-h-[42px] sm:min-h-0 sm:py-1.5 flex items-center justify-between gap-1 text-[11px]">
                        <span className="text-zinc-400">End</span>
                        <input
                          type="number"
                          step="0.1"
                          min="0.4"
                          max={beatGrid.durationSec}
                          value={endDraftVal}
                          onChange={(e) => setEndDraftVal(e.target.value)}
                          onBlur={() => applyDirectSeconds(focusedCueIdx, startDraftVal, endDraftVal)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              applyDirectSeconds(focusedCueIdx, startDraftVal, endDraftVal);
                            }
                          }}
                          className="w-12 sm:w-14 bg-transparent text-right font-mono-tabular font-semibold text-zinc-100 focus:outline-none"
                        />
                      </label>
                      <div className="rounded-lg sm:rounded bg-[#13161D] border border-white/10 px-2.5 min-h-[42px] sm:min-h-0 sm:py-1.5 flex items-center justify-between text-[11px]">
                        <span className="text-zinc-400">Hold</span>
                        <span className="font-mono-tabular font-semibold text-emerald-400">
                          {dur.toFixed(1)}s
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Line Playback & Options */}
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() =>
                        isPlayingFc
                          ? stopAuditionPlayback()
                          : void playLineSlice(fc.startSec, fc.endSec, fc.id)
                      }
                      disabled={!activeAudioAsset}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 min-h-[44px] sm:min-h-0 sm:py-2 rounded-md bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-950 text-xs font-bold whitespace-nowrap"
                    >
                      {isPlayingFc ? (
                        <>
                          <Square className="w-3.5 h-3.5 fill-current" /> Stop Line
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5" /> Play Line Only
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleTapStampLine(focusedCueIdx)}
                      disabled={!activeAudioAsset}
                      className="px-3 min-h-[44px] sm:min-h-0 sm:py-2 rounded-md bg-[#13161D] hover:bg-[#1E2330] border border-emerald-500/35 text-emerald-300 text-xs font-medium whitespace-nowrap"
                      title="Set this line's start to current song time"
                    >
                      Set Here ({fmtSec(auditionTime)})
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-300">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer min-h-[32px]">
                      <input
                        type="checkbox"
                        checked={autoPlayOnEdit}
                        onChange={(e) => setAutoPlayOnEdit(e.target.checked)}
                        className="accent-amber-500 w-4 h-4"
                      />
                      Auto-play on edit
                    </label>

                    <button
                      type="button"
                      onClick={() => {
                        const nextLoop = !loopLine;
                        setLoopLine(nextLoop);
                        loopLineRef.current = nextLoop;
                        if (auditionPlaying && activeSliceCueId === fc.id) {
                          void playLineSlice(fc.startSec, fc.endSec, fc.id);
                        }
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded border transition-colors ${
                        loopLine
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : 'bg-[#13161D] border-white/10 text-zinc-400 hover:text-white'
                      }`}
                    >
                      <Repeat className="w-3 h-3" /> Loop
                    </button>

                    <label
                      className="inline-flex items-center gap-1.5 cursor-pointer min-h-[32px]"
                      title="Sets next line start to End + 0.1s and shifts all later lines by the same offset"
                    >
                      <input
                        type="checkbox"
                        checked={autoShiftNextLines}
                        onChange={(e) => setAutoShiftNextLines(e.target.checked)}
                        className="accent-amber-500 w-4 h-4"
                      />
                      Auto-chain later lines (+0.1s)
                    </label>
                  </div>

                  {/* Adjustment Group 1: Shift Whole Line Window */}
                  <div className="space-y-1.5 pt-2 border-t border-white/10">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-300 font-medium">Shift Line (Earlier / Later)</span>
                      <span className="font-mono-tabular text-zinc-400">
                        {fmtSec(fc.startSec)} → {fmtSec(fc.endSec)}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 sm:gap-1">
                      {steps.map((d) => (
                        <button
                          key={`win-${d}`}
                          type="button"
                          onClick={() => applyMoveWindowDelta(focusedCueIdx, d)}
                          className="min-h-[44px] sm:min-h-0 sm:py-1.5 rounded bg-[#13161D] hover:bg-[#1E2330] border border-white/10 text-xs sm:text-[11px] font-mono-tabular text-zinc-200 whitespace-nowrap"
                        >
                          {d > 0 ? `+${d}` : d}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Adjustment Group 2: Start Time Only */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-300 font-medium">Start Time Only</span>
                      <span className="font-mono-tabular text-amber-400">{fmtSec(fc.startSec)}</span>
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 sm:gap-1">
                      {steps.map((d) => (
                        <button
                          key={`st-${d}`}
                          type="button"
                          onClick={() => applyStartDelta(focusedCueIdx, d)}
                          className="min-h-[44px] sm:min-h-0 sm:py-1.5 rounded bg-[#13161D] hover:bg-[#1E2330] border border-white/10 text-xs sm:text-[11px] font-mono-tabular text-amber-300 whitespace-nowrap"
                        >
                          {d > 0 ? `+${d}` : d}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Adjustment Group 3: Line Duration (Reduce / Extend) */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-300 font-medium">Duration (Reduce / Extend)</span>
                      <span className="font-mono-tabular text-emerald-400">{dur.toFixed(1)}s</span>
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 sm:gap-1">
                      {steps.map((d) => (
                        <button
                          key={`dur-${d}`}
                          type="button"
                          onClick={() => applyDurationDelta(focusedCueIdx, d)}
                          className="min-h-[44px] sm:min-h-0 sm:py-1.5 rounded bg-[#13161D] hover:bg-[#1E2330] border border-white/10 text-xs sm:text-[11px] font-mono-tabular text-emerald-300 whitespace-nowrap"
                        >
                          {d > 0 ? `+${d}` : d}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Explicit Consent Prompt when Extending Overlaps Next Line */}
                  {pendingOverlapConsent && pendingOverlapConsent.idx === focusedCueIdx && (
                    <div className="rounded-lg bg-amber-500/15 border border-amber-500/45 p-3 space-y-2.5">
                      <p className="text-xs text-amber-100 leading-relaxed">
                        Ending at{' '}
                        <span className="font-mono-tabular font-semibold">
                          {fmtSec(pendingOverlapConsent.proposedEnd)}
                        </span>{' '}
                        reaches Line #{focusedCueIdx + 2}. Shift later lines forward or trim the
                        next line&apos;s start?
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => resolveOverlapConsent('shift')}
                          className="px-3 min-h-[42px] sm:min-h-0 sm:py-1.5 rounded-lg sm:rounded-md bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold whitespace-nowrap"
                        >
                          Shift Later +{pendingOverlapConsent.overlapDelta.toFixed(1)}s
                        </button>
                        <button
                          type="button"
                          onClick={() => resolveOverlapConsent('trim-next')}
                          className="px-3 min-h-[42px] sm:min-h-0 sm:py-1.5 rounded-lg sm:rounded-md bg-[#1B1F29] hover:bg-[#252B3B] border border-white/15 text-xs text-white whitespace-nowrap"
                        >
                          Trim Next Start
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingOverlapConsent(null)}
                          className="px-3 min-h-[42px] sm:min-h-0 sm:py-1.5 text-xs text-zinc-400 hover:text-white"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* STEPS 6 & 7: SYNC BEATS & ANALYZE POSSIBLE CUTS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div id="studio-step-6" className="scroll-mt-14 rounded-xl bg-[#13161D] border border-white/10 p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-md bg-amber-500/15 text-amber-400 text-xs font-bold flex items-center justify-center font-mono-tabular">
                6
              </span>
              <h2 className="text-sm font-semibold text-white">Sync Beats &amp; Pick Song Parts (1–5)</h2>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void onAutoAnalyzeSongHighlights()}
                disabled={isAnalyzingHighlights || !activeAudioAsset}
                className="inline-flex items-center gap-1.5 px-2.5 min-h-[42px] sm:min-h-0 sm:py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-xs font-medium text-emerald-300 disabled:opacity-50 whitespace-nowrap"
                title="Run multi-channel AI (audio drops + vocal phrasing + lyric hooks) to auto-pick the catchiest 3-5 Reel windows"
              >
                <Sparkles className={`w-3.5 h-3.5 ${isAnalyzingHighlights ? 'animate-pulse' : ''}`} />
                {isAnalyzingHighlights ? 'AI Picking...' : 'AI Pick Best Parts'}
              </button>
              <button
                type="button"
                onClick={() => void onSyncBeats()}
                disabled={isSyncingBeats || !activeAudioAsset}
                className="inline-flex items-center gap-1.5 px-3 min-h-[42px] sm:min-h-0 sm:py-1.5 rounded-lg bg-[#1B1F29] hover:bg-[#252B3B] border border-white/10 text-xs font-medium text-white whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-amber-400 ${isSyncingBeats ? 'animate-spin' : ''}`}
                />
                {isSyncingBeats ? 'Analyzing...' : 'Sync Beats'}
              </button>
            </div>
          </div>

          <p className="text-xs text-zinc-400 font-mono-tabular">
            {beatGrid.bpm} BPM · {beatGrid.beatsSec.length} beat markers ·{' '}
            {beatGrid.dropsSec.length} beat drops · {(beatGrid.risersSec ?? []).length} risers
          </p>

          <div
            onPointerDown={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              void toggleAuditionPlay(pct * beatGrid.durationSec);
            }}
            className="relative h-16 sm:h-14 rounded-lg bg-[#0B0D11] border border-white/10 px-2 flex items-end gap-[2px] cursor-pointer overflow-hidden touch-none"
            title="Tap anywhere on waveform to audition"
          >
            {/* Selected preferred song section bands */}
            {preferredSections.map((sec) => {
              const leftPct = (sec.startSec / Math.max(1, beatGrid.durationSec)) * 100;
              const widthPct = Math.max(
                2,
                ((sec.endSec - sec.startSec) / Math.max(1, beatGrid.durationSec)) * 100
              );
              return (
                <div
                  key={sec.id}
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  className="pointer-events-none absolute top-0 bottom-0 bg-emerald-500/20 border-x border-emerald-400/60"
                />
              );
            })}

            {beatGrid.waveformPeaks.map((pk, idx) => {
              const pct = idx / Math.max(1, beatGrid.waveformPeaks.length);
              const t = pct * beatGrid.durationSec;
              const nearDrop = beatGrid.dropsSec.some((d) => Math.abs(d - t) < 0.6);
              const inPreferred = preferredSections.some(
                (s) => t >= s.startSec && t <= s.endSec
              );
              const played = t <= auditionTime;
              return (
                <div
                  key={idx}
                  style={{ height: `${Math.max(14, pk * 90)}%` }}
                  className={`relative z-10 flex-1 rounded-t-sm ${
                    nearDrop
                      ? 'bg-rose-500'
                      : inPreferred
                      ? 'bg-emerald-400'
                      : played
                      ? 'bg-amber-400'
                      : 'bg-zinc-700'
                  }`}
                />
              );
            })}
          </div>

          {/* Detected song highlights: play OR toggle into Preferred Sections (max 5) */}
          <div className="flex flex-wrap gap-1.5">
            {(beatGrid.highlights ?? []).slice(0, 6).map((hl) => {
              const matchedPref = preferredSections.find(
                (s) =>
                  Math.abs(s.startSec - hl.startSec) < 2 &&
                  Math.abs(s.endSec - hl.endSec) < 2
              );
              return (
                <div
                  key={hl.id}
                  className={`inline-flex items-center rounded-md border text-[11px] font-mono-tabular overflow-hidden ${
                    matchedPref
                      ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-200'
                      : 'bg-[#0B0D11] border-white/10 text-zinc-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void toggleAuditionPlay(hl.startSec)}
                    className="px-2 min-h-[34px] sm:min-h-0 sm:py-1 hover:bg-white/5 flex items-center gap-1"
                    title="Audition this song highlight"
                  >
                    <Play className="w-2.5 h-2.5 text-amber-400" />
                    {hl.label} ({hl.startSec.toFixed(0)}s–{hl.endSec.toFixed(0)}s)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (matchedPref) {
                        onRemovePreferredSection(matchedPref.id);
                      } else {
                        onAddPreferredSection({
                          startSec: Number(hl.startSec.toFixed(1)),
                          endSec: Number(hl.endSec.toFixed(1)),
                          label: hl.label,
                          source: 'user',
                        });
                      }
                    }}
                    disabled={!matchedPref && preferredSections.length >= 5}
                    className={`px-2 min-h-[34px] sm:min-h-0 sm:py-1 border-l border-white/10 font-sans font-semibold transition-colors ${
                      matchedPref
                        ? 'bg-emerald-500/25 text-emerald-200 hover:bg-rose-500/25 hover:text-rose-200'
                        : 'text-amber-300 hover:bg-amber-500/20 disabled:opacity-40'
                    }`}
                    title={
                      matchedPref
                        ? 'Remove from Preferred Parts'
                        : preferredSections.length >= 5
                        ? 'Maximum 5 parts reached'
                        : 'Add to Preferred Parts for focused Reels'
                    }
                  >
                    {matchedPref ? '✓ Picked' : '+ Pick'}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Preferred Song Sections (User 1-5 picks OR AI auto-discovered) */}
          <div className="rounded-lg bg-[#0B0D11] border border-white/10 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-medium text-zinc-200">
                Preferred Reel Sections{' '}
                <span className="font-mono-tabular text-emerald-400">
                  ({preferredSections.length}/5 selected)
                </span>
              </div>
              {preferredSections.length > 0 && (
                <button
                  type="button"
                  onClick={onClearPreferredSections}
                  className="text-[11px] text-zinc-400 hover:text-rose-300"
                >
                  Clear All
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={preferredSections.length >= 5 || beatGrid.durationSec < 4}
                onClick={() => {
                  const s = Number(Math.max(0, Math.min(beatGrid.durationSec - 6, auditionTime)).toFixed(1));
                  const e = Number(Math.min(beatGrid.durationSec, s + 25).toFixed(1));
                  onAddPreferredSection({
                    startSec: s,
                    endSec: e,
                    label: `Slice ${s.toFixed(0)}s–${e.toFixed(0)}s`,
                    source: 'user',
                  });
                }}
                className="inline-flex items-center gap-1 px-2.5 min-h-[34px] sm:min-h-0 sm:py-1 rounded bg-[#1B1F29] hover:bg-[#252B3B] disabled:opacity-40 border border-white/10 text-[11px] text-amber-300 font-medium"
              >
                <Plus className="w-3 h-3" />
                + Add 25s at Playhead ({auditionTime.toFixed(0)}s)
              </button>

              <div className="inline-flex items-center gap-1 bg-[#13161D] border border-white/10 rounded px-1.5 py-0.5 text-[11px]">
                <input
                  type="number"
                  min={0}
                  max={Math.max(0, Math.floor(beatGrid.durationSec))}
                  step={1}
                  value={customSliceStart}
                  onChange={(e) => setCustomSliceStart(e.target.value)}
                  className="w-11 bg-transparent text-zinc-200 font-mono-tabular focus:outline-none text-center"
                  aria-label="Custom slice start seconds"
                />
                <span className="text-zinc-500">–</span>
                <input
                  type="number"
                  min={4}
                  max={Math.max(4, Math.ceil(beatGrid.durationSec))}
                  step={1}
                  value={customSliceEnd}
                  onChange={(e) => setCustomSliceEnd(e.target.value)}
                  className="w-11 bg-transparent text-zinc-200 font-mono-tabular focus:outline-none text-center"
                  aria-label="Custom slice end seconds"
                />
                <span className="text-zinc-500">s</span>
                <button
                  type="button"
                  disabled={preferredSections.length >= 5}
                  onClick={() => {
                    const sRaw = Number(customSliceStart);
                    const eRaw = Number(customSliceEnd);
                    if (!Number.isFinite(sRaw) || !Number.isFinite(eRaw)) return;
                    const s = Math.max(0, Math.min(beatGrid.durationSec - 4, sRaw));
                    const e = Math.min(beatGrid.durationSec, Math.max(s + 4, eRaw));
                    onAddPreferredSection({
                      startSec: Number(s.toFixed(1)),
                      endSec: Number(e.toFixed(1)),
                      label: `Custom ${s.toFixed(0)}s–${e.toFixed(0)}s`,
                      source: 'user',
                    });
                  }}
                  className="ml-1 px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 text-amber-300 font-semibold disabled:opacity-40"
                >
                  Add
                </button>
              </div>
            </div>

            {preferredSections.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {preferredSections.map((sec) => (
                  <div
                    key={sec.id}
                    className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-emerald-500/10 border border-emerald-500/35 text-[11px] text-emerald-200"
                    title={sec.reason || sec.label}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        void playLineSlice(sec.startSec, sec.endSec, sec.id)
                      }
                      className="text-emerald-300 hover:text-white"
                      title="Play this song part"
                    >
                      <Play className="w-2.5 h-2.5" />
                    </button>
                    <span className="font-medium truncate max-w-[130px]">{sec.label}</span>
                    <span className="font-mono-tabular text-emerald-400/90">
                      {sec.startSec.toFixed(0)}–{sec.endSec.toFixed(0)}s
                    </span>
                    <span className="text-[10px] text-emerald-400/70">
                      {sec.source === 'ai' ? 'AI' : 'You'}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemovePreferredSection(sec.id)}
                      className="text-zinc-400 hover:text-rose-300 ml-0.5"
                      title="Remove part"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-zinc-500 leading-relaxed">
                Pick 1–5 parts you love above to focus Reels there &amp; save compute — or leave empty and AI will scan audio drops, vocals &amp; lyrics automatically.
              </p>
            )}
          </div>
        </div>

        <div id="studio-step-7" className="scroll-mt-14 rounded-xl bg-[#13161D] border border-white/10 p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-md bg-amber-500/15 text-amber-400 text-xs font-bold flex items-center justify-center font-mono-tabular">
                7
              </span>
              <h2 className="text-sm font-semibold text-white">Analyze Possible Cuts</h2>
            </div>
            <button
              type="button"
              onClick={() => void onAnalyzePossibleCuts()}
              disabled={isAnalyzingCuts}
              className="inline-flex items-center gap-1.5 px-3 min-h-[42px] sm:min-h-0 sm:py-1.5 rounded-lg bg-[#1B1F29] hover:bg-[#252B3B] border border-white/10 text-xs font-medium text-white whitespace-nowrap"
            >
              <Scissors className="w-3.5 h-3.5 text-amber-400" />
              {isAnalyzingCuts ? 'Scanning Cuts...' : 'Analyze Possible Cuts'}
            </button>
          </div>

          <input
            type="text"
            value={creativePrompt}
            onChange={(e) => onCreativePromptChange(e.target.value)}
            placeholder="Optional mood note (e.g., moody 35mm movie cuts, fast flashes on beat drops)..."
            className="w-full rounded-lg bg-[#0B0D11] border border-white/10 px-3 min-h-[44px] sm:min-h-0 sm:py-2 text-sm sm:text-xs text-zinc-100 focus:outline-none focus:border-amber-500/60"
          />

          {cutAnalysis ? (
            <div className="rounded-lg bg-[#0B0D11] border border-white/10 p-3 space-y-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-amber-400 font-medium">
                <span>{cutAnalysis.detectedMood}</span>
                <span className="text-zinc-600">·</span>
                <span>
                  LUT: {LUT_PRESETS[cutAnalysis.recommendedLut]?.name || cutAnalysis.recommendedLut}
                </span>
                <span className="text-zinc-600">·</span>
                <span className="font-mono-tabular">{cutAnalysis.cutDensityBeats}-beat cuts</span>
              </div>
              <p className="text-zinc-300 leading-relaxed">{cutAnalysis.summary}</p>
            </div>
          ) : (
            <p className="text-xs text-zinc-500">
              Combines your reference video frames, {activeBatchAssets.length} raw clips, and{' '}
              {beatGrid.beatsSec.length} song beats to lock in transitions and LUT mood.
            </p>
          )}
        </div>
      </div>

      {/* STEP 8: GENERATE 20 HIGHLIGHT REELS OR 5 FULL LYRICAL VIDEOS */}
      <div id="studio-step-8" className="scroll-mt-14 rounded-xl bg-[#13161D] border border-amber-500/30 p-4 sm:p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="w-7 h-7 rounded-md bg-amber-500 text-zinc-950 text-xs font-bold flex items-center justify-center font-mono-tabular shrink-0 mt-0.5">
            8
          </span>
          <div>
            <h2 className="text-base font-semibold text-white">Generate Your Video Variations</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              {preferredSections.length > 0
                ? `Compute-Saver Active: Generates 20 completely random Reel edits focused inside your ${preferredSections.length} chosen song part${preferredSections.length === 1 ? '' : 's'} — or 5 Full-Song Videos.`
                : 'Runs multi-channel AI song highlight analysis + builds 20 completely fresh Highlight Reels (up to 48s each) OR 5 Full-Song Lyrical Videos.'}
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-3 w-full md:w-auto shrink-0">
          <button
            type="button"
            onClick={onGenerate20Reels}
            disabled={activeBatchAssets.length === 0}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 min-h-[50px] sm:min-h-0 sm:py-3 rounded-xl sm:rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-950 text-xs font-bold transition-colors whitespace-nowrap"
          >
            <Wand2 className="w-4 h-4" />
            Generate 20 Highlight Reels (Max 50s)
          </button>

          <button
            type="button"
            onClick={onGenerate5FullVideos}
            disabled={activeBatchAssets.length === 0}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 min-h-[50px] sm:min-h-0 sm:py-3 rounded-xl sm:rounded-lg bg-[#1B1F29] hover:bg-[#252B3B] disabled:opacity-50 border border-white/15 text-white text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Layers className="w-4 h-4 text-amber-400" />
            Full Video Lyrical (5 Samples)
          </button>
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
              ?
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
                  const id = confirmDeleteClip.id;
                  setConfirmDeleteClip(null);
                  await onDeleteAsset(id);
                }}
                className="px-4 min-h-[46px] sm:min-h-0 sm:py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
              >
                Yes, Delete Clip
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BULK DELETE CLIPS CONFIRMATION MODAL */}
      {confirmBulkDeleteClips && validSelectedLibraryIds.length > 0 && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-xl bg-[#13161D] border border-white/15 p-5 pb-safe space-y-4 shadow-2xl">
            <div className="sm:hidden w-10 h-1 bg-zinc-700 rounded-full mx-auto -mt-1 mb-2" />
            <h3 className="text-sm font-semibold text-white">
              Delete {validSelectedLibraryIds.length} Selected Clip{validSelectedLibraryIds.length === 1 ? '' : 's'}
            </h3>
            <p className="text-xs text-zinc-300 leading-relaxed">
              Are you sure you want to permanently delete{' '}
              <strong className="text-white">{validSelectedLibraryIds.length} selected files</strong>{' '}
              from your studio library? This cannot be undone.
            </p>
            <div className="grid grid-cols-2 sm:flex items-center justify-end gap-2 pt-1 pb-2 sm:pb-0">
              <button
                type="button"
                onClick={() => setConfirmBulkDeleteClips(false)}
                className="px-3.5 min-h-[46px] sm:min-h-0 sm:py-2 rounded-lg bg-[#1B1F29] hover:bg-[#252B3B] text-xs font-medium text-zinc-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const idsToDelete = validSelectedLibraryIds.slice();
                  setConfirmBulkDeleteClips(false);
                  exitClipMultiSelect();
                  await onDeleteAssetsBatch(idsToDelete);
                }}
                className="px-4 min-h-[46px] sm:min-h-0 sm:py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
              >
                Yes, Delete All ({validSelectedLibraryIds.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDeleteSong && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-xl bg-[#13161D] border border-white/15 p-5 pb-safe space-y-4 shadow-2xl">
            <div className="sm:hidden w-10 h-1 bg-zinc-700 rounded-full mx-auto -mt-1 mb-2" />
            <h3 className="text-sm font-semibold text-white">Confirm Delete Song</h3>
            <p className="text-xs text-zinc-300 leading-relaxed">
              Delete <strong className="text-white">&ldquo;{confirmDeleteSong.name}&rdquo;</strong>{' '}
              from your studio &amp; saved backend vault?
            </p>
            <div className="grid grid-cols-2 sm:flex items-center justify-end gap-2 pt-1 pb-2 sm:pb-0">
              <button
                type="button"
                onClick={() => setConfirmDeleteSong(null)}
                className="px-3.5 min-h-[46px] sm:min-h-0 sm:py-2 rounded-lg bg-[#1B1F29] hover:bg-[#252B3B] text-xs font-medium text-zinc-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = confirmDeleteSong;
                  setConfirmDeleteSong(null);
                  if (activeAudioAsset?.id === target.id) {
                    stopAuditionPlayback();
                    loadedAudioUrlRef.current = null;
                  }
                  if (target.kind === 'active') {
                    onDeleteActiveSong(target.id);
                  } else {
                    onDeleteSavedSong(target.id);
                  }
                }}
                className="px-4 min-h-[46px] sm:min-h-0 sm:py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
              >
                Yes, Delete Song
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
