export type AspectRatio = '9:16' | '16:9';

export type LutId =
  | 'original'
  | 'teal-orange'
  | 'kodak-2383'
  | 'neon-noir'
  | 'warm-vhs'
  | 'bleach-bypass';

export type TransitionType = 'cut' | 'whip' | 'flash' | 'zoom' | 'dissolve' | 'beat-fade';

export type MotionStyle = 'ken-burns' | 'beat-punch' | 'handheld' | 'static';

export type LyricAnimation = 'pop' | 'slide-up' | 'karaoke-glow';

export type LyricFontFamily =
  | 'auto'
  | 'modern'
  | 'cinema'
  | 'editorial'
  | 'street'
  | 'calligraphy'
  | 'glitter-serif'
  | 'neon-script';

export type LyricColorMode =
  | 'auto-contrast'
  | 'amber-gold'
  | 'pure-white'
  | 'cyan-neon'
  | 'rose-editorial';

export type LyricPlacement = 'smart' | 'bottom' | 'center';

export interface LyricStyleConfig {
  fontFamily: LyricFontFamily;
  fontScale: number; // 0.75 to 1.45
  colorMode: LyricColorMode;
  placement: LyricPlacement;
  glowColor?: string; // e.g. '#38BDF8', '#FBBF24', '#F43F5E'
  glowIntensity?: number; // 0 to 1
  glitterSparkles?: boolean; // true to render floating glitter sparkle particles
}

export type WorkspaceView = 'studio' | 'stage-3d' | 'asset-lab' | 'trends';

export type VideoQualityPreset = '720p' | '1080p' | '4k' | 'prores' | 'hevc';

export interface SubjectKeyframe {
  timeSec: number;
  focusX: number; // 0..1 horizontal subject/character center
  focusY: number; // 0..1 vertical subject/character center
  zoomBoost?: number; // 1.0..1.25 smart framing zoom for wide shots
}

export interface MediaAsset {
  id: string;
  name: string;
  type: 'video' | 'image' | 'audio' | '3d-stage';
  source: 'upload' | 'starter' | 'clipper' | 'procedural';
  url: string;
  mimeType: string;
  durationSec: number;
  width?: number;
  height?: number;
  thumbnailUrl?: string;
  folderName?: string;
  liked?: boolean;
  savedInVault?: boolean;
  subjectTrack?: SubjectKeyframe[];
  createdAt: number;
}

export interface TimelineClip {
  id: string;
  assetId: string;
  label: string;
  startSec: number;
  endSec: number;
  trimStartSec: number;
  transitionIn: TransitionType;
  motion: MotionStyle;
  speed: number;
}

export interface LyricCue {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  animation: LyricAnimation;
  lockedManual?: boolean;
}

export interface SongHighlightSection {
  id: string;
  kind: 'groovy' | 'drop' | 'riser' | 'chorus' | 'verse';
  label: string;
  startSec: number;
  endSec: number;
  energy: number; // 0..1
}

export interface PreferredSongSection {
  id: string;
  startSec: number;
  endSec: number;
  label: string;
  source: 'user' | 'ai';
  reason?: string;
}

export interface BeatGrid {
  bpm: number;
  durationSec: number;
  beatsSec: number[];
  dropsSec: number[];
  risersSec?: number[];
  waveformPeaks: number[];
  highlights?: SongHighlightSection[];
}

export interface ReferenceAnalysis {
  id?: string;
  fileName: string;
  durationSec: number;
  keyframes: string[]; // base64 JPEG data URLs
  mimeType?: string;
  url?: string;
  summary?: string;
  detectedMood?: string;
  recommendedLut?: LutId;
  recommendedTransitions?: TransitionType[];
  avgCutBeats?: number;
  savedInVault?: boolean;
}

export interface SavedSongRecord {
  id: string;
  name: string;
  fileName?: string;
  audioFingerprint?: string;
  fileSize?: number;
  mimeType: string;
  durationSec: number;
  lyricsText: string;
  lyricCues: LyricCue[];
  beatGrid: BeatGrid;
  preferredSections?: PreferredSongSection[];
  lyricAnim?: LyricAnimation;
  lyricStyle?: LyricStyleConfig;
  lyricSyncStatus?: 'estimated' | 'ai-synced' | 'tap-synced';
  hasBackendAudio?: boolean;
  createdAt: number;
  updatedAt?: number;
}

export interface CutAnalysisReport {
  ready: boolean;
  summary: string;
  recommendedLut: LutId;
  detectedMood: string;
  cutDensityBeats: number;
  preferredTransitions: TransitionType[];
  highlightCount: number;
  possibleCutPoints: number;
}

export interface GeneratedVariation {
  id: string;
  kind: 'reel' | 'full';
  index: number;
  title: string;
  sectionTag: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  aspectRatio: AspectRatio;
  lutId: LutId;
  lutIntensity: number;
  filmGrain: number;
  beatShake: number;
  lyricAnimation: LyricAnimation;
  lyricStyle?: LyricStyleConfig;
  clips: TimelineClip[]; // Times relative to [0 .. durationSec]
  lyrics: LyricCue[]; // Times relative to [0 .. durationSec]
  directorNotes: string;
}

export interface Stage3DConfig {
  theme: 'obsidian-amber' | 'cobalt-chrome' | 'crimson-vinyl';
  cameraPreset: 'wide' | 'vinyl-macro' | 'low-hero' | 'top-orbit';
  reactivity: number; // 0.3 to 2.0
  rotationSpeed: number; // 0 to 2.0
  includeInReel: boolean;
}

export interface StudioProject {
  title: string;
  aspectRatio: AspectRatio;
  lutId: LutId;
  lutIntensity: number; // 0 to 1
  filmGrain: number; // 0 to 1
  beatShake: number; // 0 to 1
  audioAssetId: string | null;
  clips: TimelineClip[];
  lyrics: LyricCue[];
  lyricStyle?: LyricStyleConfig;
  beatGrid: BeatGrid;
  preferredSections?: PreferredSongSection[];
  stage3D: Stage3DConfig;
  directorSummary: string | null;
}

export interface TrendGroundingResult {
  markdown: string;
  sources: Array<{ title: string; uri: string }>;
}
