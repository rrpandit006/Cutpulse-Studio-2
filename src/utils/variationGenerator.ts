import {
  AspectRatio,
  BeatGrid,
  CutAnalysisReport,
  GeneratedVariation,
  LutId,
  LyricAnimation,
  LyricCue,
  LyricStyleConfig,
  MediaAsset,
  MotionStyle,
  PreferredSongSection,
  ReferenceAnalysis,
  Stage3DConfig,
  TimelineClip,
  TransitionType,
  VideoQualityPreset,
} from '../types/studio';
import { RenderContextAssets, renderCompositeFrame } from './compositor';
import { LiveAudioSpectrum } from './audioEngine';

const ALL_LUTS: LutId[] = [
  'teal-orange',
  'kodak-2383',
  'neon-noir',
  'warm-vhs',
  'bleach-bypass',
  'original',
];

const MOTIONS: MotionStyle[] = ['beat-punch', 'ken-burns', 'handheld'];
const LYRIC_ANIMS: LyricAnimation[] = ['karaoke-glow', 'pop', 'slide-up'];
const ALL_TRANSITIONS: TransitionType[] = ['cut', 'whip', 'flash', 'zoom', 'dissolve'];

interface ReelArchetype {
  name: string;
  beatsChoices: number[];
  transitions: TransitionType[];
  motions: MotionStyle[];
  shakeRange: [number, number];
  grainRange: [number, number];
  lutIntensityRange: [number, number];
  preferDropFlash: boolean;
}

const REEL_ARCHETYPES: ReelArchetype[] = [
  {
    name: 'Drop Flash Punch',
    beatsChoices: [1, 2],
    transitions: ['flash', 'zoom', 'whip', 'cut'],
    motions: ['beat-punch', 'handheld'],
    shakeRange: [0.48, 0.78],
    grainRange: [0.12, 0.24],
    lutIntensityRange: [0.78, 0.96],
    preferDropFlash: true,
  },
  {
    name: 'Whip-Pan Hypercut',
    beatsChoices: [1, 2],
    transitions: ['whip', 'cut', 'zoom', 'whip'],
    motions: ['handheld', 'beat-punch'],
    shakeRange: [0.38, 0.68],
    grainRange: [0.15, 0.28],
    lutIntensityRange: [0.74, 0.92],
    preferDropFlash: true,
  },
  {
    name: 'Cinema Story Drift',
    beatsChoices: [2, 4],
    transitions: ['dissolve', 'cut', 'zoom'],
    motions: ['ken-burns', 'handheld'],
    shakeRange: [0.14, 0.34],
    grainRange: [0.22, 0.36],
    lutIntensityRange: [0.82, 0.98],
    preferDropFlash: false,
  },
  {
    name: 'Catchy Hook Groove',
    beatsChoices: [2, 2, 4],
    transitions: ['cut', 'zoom', 'flash', 'dissolve'],
    motions: ['beat-punch', 'ken-burns'],
    shakeRange: [0.32, 0.56],
    grainRange: [0.1, 0.22],
    lutIntensityRange: [0.76, 0.94],
    preferDropFlash: true,
  },
  {
    name: 'Analog Tape Pulse',
    beatsChoices: [2, 4],
    transitions: ['dissolve', 'whip', 'cut'],
    motions: ['handheld', 'ken-burns'],
    shakeRange: [0.25, 0.48],
    grainRange: [0.28, 0.44],
    lutIntensityRange: [0.8, 0.95],
    preferDropFlash: false,
  },
  {
    name: 'Strobe Arena Climax',
    beatsChoices: [1, 2],
    transitions: ['flash', 'cut', 'zoom', 'flash'],
    motions: ['beat-punch'],
    shakeRange: [0.55, 0.84],
    grainRange: [0.08, 0.18],
    lutIntensityRange: [0.82, 0.98],
    preferDropFlash: true,
  },
];

function createEntropySeed(nonce?: number): number {
  let hw = 0;
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
      const buf = new Uint32Array(2);
      globalThis.crypto.getRandomValues(buf);
      hw = (buf[0] ^ buf[1]) >>> 0;
    }
  } catch {
    hw = Math.floor(Math.random() * 0xffffffff);
  }
  const timePart = Date.now() >>> 0;
  const noncePart = typeof nonce === 'number' ? Math.floor(nonce) >>> 0 : Math.floor(Math.random() * 0xfffffff);
  return (hw ^ timePart ^ Math.imul(noncePart + 1, 2654435761)) >>> 0;
}

function createPrng(seedInit: number): () => number {
  let state = seedInit >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleInPlace<T>(arr: T[], rand: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function pickRandom<T>(arr: T[], rand: () => number): T {
  return arr[Math.floor(rand() * arr.length)];
}

function getQualityDimensions(
  aspectRatio: AspectRatio,
  quality: VideoQualityPreset
): { width: number; height: number; videoBitsPerSecond: number } {
  if (quality === 'prores') {
    return {
      width: aspectRatio === '9:16' ? 1080 : 1920,
      height: aspectRatio === '9:16' ? 1920 : 1080,
      videoBitsPerSecond: 120_000_000,
    };
  }
  if (quality === 'hevc') {
    return {
      width: aspectRatio === '9:16' ? 720 : 1280,
      height: aspectRatio === '9:16' ? 1280 : 720,
      videoBitsPerSecond: 15_000_000,
    };
  }
  if (aspectRatio === '9:16') {
    if (quality === '4k') return { width: 1440, height: 2560, videoBitsPerSecond: 150_000_000 };
    if (quality === '1080p') return { width: 1080, height: 1920, videoBitsPerSecond: 80_000_000 };
    return { width: 720, height: 1280, videoBitsPerSecond: 30_000_000 };
  }
  if (quality === '4k') return { width: 2560, height: 1440, videoBitsPerSecond: 150_000_000 };
  if (quality === '1080p') return { width: 1920, height: 1080, videoBitsPerSecond: 80_000_000 };
  return { width: 1280, height: 720, videoBitsPerSecond: 30_000_000 };
}

function snapToBeat(time: number, beatsSec: number[]): number {
  if (beatsSec.length === 0) return Number(time.toFixed(2));
  let best = beatsSec[0];
  let bestDiff = Math.abs(time - best);
  for (let i = 1; i < beatsSec.length; i++) {
    const diff = Math.abs(time - beatsSec[i]);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = beatsSec[i];
    }
  }
  return Number(best.toFixed(3));
}

function buildBeatSyncedClipsForWindow(params: {
  windowStart: number;
  windowEnd: number;
  beatGrid: BeatGrid;
  pool: MediaAsset[];
  beatsPerCut: number;
  preferredTransitions: TransitionType[];
  seed: number;
  forceMotion?: MotionStyle;
  rand?: () => number;
  motionPool?: MotionStyle[];
  preferDropFlash?: boolean;
}): TimelineClip[] {
  const {
    windowStart,
    windowEnd,
    beatGrid,
    pool,
    beatsPerCut,
    preferredTransitions,
    seed,
    forceMotion,
    motionPool,
    preferDropFlash = true,
  } = params;
  const rand = params.rand ?? createPrng(seed * 9301 + 49297);
  const duration = Math.max(2, windowEnd - windowStart);
  const beatInterval = 60 / Math.max(60, beatGrid.bpm);
  const cutStepSec = Math.max(0.45, beatInterval * beatsPerCut);

  // Collect beat boundaries inside [windowStart, windowEnd]
  const rawBeatsInWindow = beatGrid.beatsSec
    .filter((b) => b > windowStart + 0.2 && b < windowEnd - 0.2)
    .map((b) => Number((b - windowStart).toFixed(3)));

  const boundaries: number[] = [0];
  let cursor = 0;

  while (cursor + cutStepSec * 0.65 < duration) {
    // Organic rhythmic variation around target beat step (syncopation/hook accent)
    const jitter = params.rand ? (rand() < 0.24 ? beatInterval * (rand() < 0.5 ? -1 : 1) : 0) : 0;
    const step = Math.max(0.5, cutStepSec + jitter);
    const target = cursor + step;
    if (target >= duration - 0.35) break;

    // Snap boundary to nearest beat or nearby drop in window
    let snapped = target;
    if (rawBeatsInWindow.length > 0) {
      snapped = rawBeatsInWindow.reduce(
        (best, curr) => (Math.abs(curr - target) < Math.abs(best - target) ? curr : best),
        rawBeatsInWindow[0]
      );
    }

    if (snapped > cursor + 0.35 && snapped < duration - 0.25) {
      boundaries.push(snapped);
      cursor = snapped;
    } else {
      cursor += cutStepSec;
    }
  }
  boundaries.push(Number(duration.toFixed(3)));

  // Fisher-Yates shuffle a working bag of clips so every regeneration picks fresh combinations
  let bag = shuffleInPlace([...pool], rand);
  let bagCursor = 0;
  let lastAssetId: string | null = null;
  const activeMotions = motionPool && motionPool.length > 0 ? motionPool : MOTIONS;

  const clips: TimelineClip[] = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    const startSec = boundaries[i];
    const endSec = boundaries[i + 1];
    const absTime = windowStart + startSec;
    const isDropHit = beatGrid.dropsSec.some((d) => Math.abs(d - absTime) < 0.45);

    if (bagCursor >= bag.length) {
      bag = shuffleInPlace([...pool], rand);
      bagCursor = 0;
    }
    let asset = bag[bagCursor++];
    if (pool.length > 1 && asset.id === lastAssetId) {
      const swapCandidate = pool.find((p) => p.id !== lastAssetId);
      if (swapCandidate) asset = swapCandidate;
    }
    lastAssetId = asset.id;

    const trans: TransitionType =
      i === 0
        ? 'cut'
        : isDropHit && preferDropFlash
        ? rand() < 0.58
          ? 'flash'
          : 'zoom'
        : pickRandom(preferredTransitions.length > 0 ? preferredTransitions : ALL_TRANSITIONS, rand);

    const motion: MotionStyle = 'static';

    const maxTrim = Math.max(0, asset.durationSec - (endSec - startSec));
    const trimStartSec =
      asset.type === 'video' && maxTrim > 0.2
        ? Number((rand() * maxTrim).toFixed(2))
        : 0;

    clips.push({
      id: `vclip-${seed}-${i}`,
      assetId: asset.id,
      label: asset.name,
      startSec,
      endSec,
      trimStartSec,
      transitionIn: trans,
      motion,
      speed: 1,
    });
  }

  return clips;
}

export function sliceRelativeLyrics(
  lyrics: LyricCue[],
  windowStart: number,
  windowEnd: number,
  anim: LyricAnimation
): LyricCue[] {
  const result: LyricCue[] = [];
  for (let i = 0; i < lyrics.length; i++) {
    const cue = lyrics[i];
    if (cue.endSec <= windowStart + 0.1 || cue.startSec >= windowEnd - 0.1) continue;
    const relStart = Number(Math.max(0, cue.startSec - windowStart).toFixed(2));
    const relEnd = Number(Math.min(windowEnd - windowStart, cue.endSec - windowStart).toFixed(2));
    if (relEnd - relStart >= 0.25) {
      result.push({
        id: `${cue.id}-rel-${i}`,
        startSec: relStart,
        endSec: relEnd,
        text: cue.text,
        animation: anim,
        lockedManual: cue.lockedManual,
      });
    }
  }
  return result;
}

/**
 * Generates 20 distinct, genuinely randomized Reel variations driven by beat drops,
 * catchy hooks, song vibe, and user-preferred song sections (compute-saving focus when provided).
 * Every call / Regenerate produces 20 completely fresh, non-repetitive edits.
 */
export function buildTwentyHighlightReels(params: {
  beatGrid: BeatGrid;
  clipsPool: MediaAsset[];
  lyrics: LyricCue[];
  lyricStyle: LyricStyleConfig;
  aspectRatio: AspectRatio;
  analysis: CutAnalysisReport | null;
  reference?: ReferenceAnalysis | null;
  include3DStage: boolean;
  preferredSections?: PreferredSongSection[];
  generationNonce?: number;
}): GeneratedVariation[] {
  const {
    beatGrid,
    clipsPool,
    lyrics,
    lyricStyle,
    aspectRatio,
    analysis,
    reference,
    include3DStage,
    preferredSections,
    generationNonce,
  } = params;
  const usablePool = clipsPool.filter(
    (a) => a.type !== 'audio' && (a.type !== '3d-stage' || include3DStage)
  );
  if (usablePool.length === 0) return [];

  const totalDur = Math.max(8, beatGrid.durationSec);
  const maxReelLen = Math.min(totalDur, 48); // Cap at 45-50s max
  const minReelLen = Math.min(totalDur, 14);
  const masterSeed = createEntropySeed(generationNonce);
  const rand = createPrng(masterSeed);

  interface WindowCandidate {
    startSec: number;
    endSec: number;
    tag: string;
    score: number;
  }

  const userOrAiSections = (preferredSections ?? []).filter(
    (s) => Number.isFinite(s.startSec) && Number.isFinite(s.endSec) && s.endSec - s.startSec >= 3
  );

  const candidates: WindowCandidate[] = [];

  if (userOrAiSections.length > 0) {
    // STRICT SCOPE: generate all 20 Reels purely from the user's (or multi-channel AI's) 1-5 selected sections
    for (let i = 0; i < 20; i++) {
      const sec = userOrAiSections[i % userOrAiSections.length];
      const secStart = Math.max(0, Math.min(totalDur - 4, sec.startSec));
      const secEnd = Math.min(totalDur, Math.max(secStart + 4, sec.endSec));
      const secDur = secEnd - secStart;

      // Sub-slice variation inside the chosen section so each Reel feels unique even on 1-3 slices
      const desiredLen = Math.min(
        secDur,
        maxReelLen,
        Math.max(Math.min(secDur, minReelLen), secDur * (0.72 + rand() * 0.28))
      );
      const maxSlack = Math.max(0, secDur - desiredLen);
      const rawStart = secStart + (maxSlack > 0.6 ? rand() * maxSlack : 0);
      const snappedStart = Math.max(
        secStart,
        Math.min(secEnd - desiredLen, snapToBeat(rawStart, beatGrid.beatsSec))
      );
      const end = Math.min(secEnd, Number((snappedStart + desiredLen).toFixed(2)));
      candidates.push({
        startSec: Number(snappedStart.toFixed(2)),
        endSec: Number(end.toFixed(2)),
        tag: sec.label || `Focus #${(i % userOrAiSections.length) + 1}`,
        score: 1.0,
      });
    }
    shuffleInPlace(candidates, rand);
  } else {
    // Auto Highlight Discovery: Drop peaks + Riser buildups + Audio groove highlights + Lyric hooks
    for (const drop of beatGrid.dropsSec) {
      const lead = 3 + rand() * 4;
      const preRiser = Math.max(0, drop - lead);
      const len = Math.min(maxReelLen, Math.max(minReelLen, 18 + rand() * 18));
      const start = snapToBeat(Math.max(0, Math.min(totalDur - len, preRiser)), beatGrid.beatsSec);
      const end = Math.min(totalDur, Number((start + len).toFixed(2)));
      candidates.push({ startSec: start, endSec: end, tag: 'Riser -> Beat Drop', score: 0.95 + rand() * 0.15 });
    }

    for (const hl of beatGrid.highlights ?? []) {
      const baseLen = hl.kind === 'drop' || hl.kind === 'chorus' ? 24 + rand() * 18 : 16 + rand() * 18;
      const targetLen = Math.min(maxReelLen, Math.max(minReelLen, baseLen));
      const jitterOffset = rand() * 4 - 1.5;
      const start = snapToBeat(
        Math.max(0, Math.min(totalDur - targetLen, hl.startSec + jitterOffset)),
        beatGrid.beatsSec
      );
      const end = Math.min(totalDur, Number((start + targetLen).toFixed(2)));
      candidates.push({
        startSec: start,
        endSec: end,
        tag: hl.label,
        score: hl.energy + (hl.kind === 'groovy' || hl.kind === 'chorus' ? 0.25 : 0) + rand() * 0.14,
      });
    }

    if (lyrics.length >= 2) {
      const step = Math.max(1, Math.floor(lyrics.length / 7));
      for (let i = 0; i < lyrics.length; i += step) {
        const start = snapToBeat(Math.max(0, lyrics[i].startSec - 0.5), beatGrid.beatsSec);
        const len = Math.min(maxReelLen, Math.max(minReelLen, 18 + rand() * 22));
        const adjustedStart = Math.max(0, Math.min(totalDur - len, start));
        const end = Math.min(totalDur, Number((adjustedStart + len).toFixed(2)));
        candidates.push({
          startSec: adjustedStart,
          endSec: end,
          tag: 'Catchy Lyric Hook',
          score: 0.8 + rand() * 0.18,
        });
      }
    }

    for (let i = 0; i < 16; i++) {
      const len = Math.min(maxReelLen, Math.max(minReelLen, 15 + rand() * 32));
      const maxStart = Math.max(0, totalDur - len);
      const rawStart = maxStart > 0 ? rand() * maxStart : 0;
      const start = snapToBeat(rawStart, beatGrid.beatsSec);
      const end = Math.min(totalDur, Number((start + len).toFixed(2)));
      candidates.push({
        startSec: start,
        endSec: end,
        tag: rand() < 0.5 ? 'Groove Cut' : 'Highlight Mix',
        score: 0.62 + rand() * 0.25,
      });
    }

    candidates.sort((a, b) => b.score - a.score);
  }

  const preferredLut = analysis?.recommendedLut || reference?.recommendedLut;
  const topLuts: LutId[] = preferredLut
    ? [preferredLut, ...ALL_LUTS.filter((l) => l !== preferredLut)]
    : [...ALL_LUTS];

  // Build randomized shuffled schedules across all 20 Reels so formats never look templated
  const shuffledArchetypes = shuffleInPlace(
    Array.from({ length: 20 }, (_, k) => REEL_ARCHETYPES[k % REEL_ARCHETYPES.length]),
    rand
  );
  const shuffledFonts: LyricStyleConfig['fontFamily'][] = shuffleInPlace(
    Array.from(
      { length: 20 },
      (_, k) =>
        (['auto', 'cinema', 'modern', 'editorial', 'street'] as const)[k % 5]
    ),
    rand
  );

  const variations: GeneratedVariation[] = [];
  const stamp = Date.now();
  const topCandidatePool = candidates.slice(0, Math.min(candidates.length, 24));

  for (let idx = 0; idx < 20; idx++) {
    const archetype = shuffledArchetypes[idx];
    const cand =
      userOrAiSections.length > 0
        ? candidates[idx % candidates.length]
        : topCandidatePool[idx % topCandidatePool.length];
    const startSec = cand.startSec;
    const endSec = Math.max(startSec + Math.min(6, totalDur - startSec), cand.endSec);
    const durationSec = Number((endSec - startSec).toFixed(2));

    // Vibe-biased LUT selection (never rigid modulo repetition)
    const lutId: LutId =
      rand() < 0.35 ? topLuts[0] : pickRandom(ALL_LUTS, rand);
    const beatsPerCut = pickRandom(archetype.beatsChoices, rand);
    const lyricAnim = pickRandom(LYRIC_ANIMS, rand);

    const transitionPalette =
      analysis?.preferredTransitions?.length && rand() < 0.45
        ? analysis.preferredTransitions
        : reference?.recommendedTransitions?.length && rand() < 0.45
        ? reference.recommendedTransitions
        : archetype.transitions;

    const reelSeed = masterSeed ^ Math.imul(idx + 1, 7919);
    const reelRand = createPrng(reelSeed);

    const clips = buildBeatSyncedClipsForWindow({
      windowStart: startSec,
      windowEnd: endSec,
      beatGrid,
      pool: usablePool,
      beatsPerCut,
      preferredTransitions: transitionPalette,
      seed: idx + 1 + (masterSeed % 10000),
      rand: reelRand,
      motionPool: archetype.motions,
      preferDropFlash: archetype.preferDropFlash,
    });

    const relLyrics = sliceRelativeLyrics(lyrics, startSec, endSec, lyricAnim);
    const beatShake = Number(
      (
        archetype.shakeRange[0] +
        reelRand() * (archetype.shakeRange[1] - archetype.shakeRange[0])
      ).toFixed(2)
    );
    const filmGrain = Number(
      (
        archetype.grainRange[0] +
        reelRand() * (archetype.grainRange[1] - archetype.grainRange[0])
      ).toFixed(2)
    );
    const lutIntensity = Number(
      (
        archetype.lutIntensityRange[0] +
        reelRand() * (archetype.lutIntensityRange[1] - archetype.lutIntensityRange[0])
      ).toFixed(2)
    );

    const variedLyricStyle: LyricStyleConfig = {
      ...lyricStyle,
      fontFamily: lyricStyle.fontFamily === 'auto' ? shuffledFonts[idx] : lyricStyle.fontFamily,
    };

    variations.push({
      id: `reel-${stamp}-${idx + 1}-${Math.floor(reelRand() * 9999)}`,
      kind: 'reel',
      index: idx + 1,
      title: `Reel #${idx + 1} · ${archetype.name}`,
      sectionTag: cand.tag,
      startSec,
      endSec,
      durationSec,
      aspectRatio,
      lutId,
      lutIntensity,
      filmGrain,
      beatShake,
      lyricAnimation: lyricAnim,
      lyricStyle: variedLyricStyle,
      clips,
      lyrics: relLyrics,
      directorNotes: `${archetype.name} · ${clips.length} beat cuts (${beatsPerCut}-beat) · ${cand.tag} (${startSec.toFixed(1)}s–${endSec.toFixed(1)}s).`,
    });
  }

  return variations;
}

/**
 * Generates 5 distinct Full-Song Lyrical Video variations (full song length).
 */
export function buildFiveFullLyricalVideos(params: {
  beatGrid: BeatGrid;
  clipsPool: MediaAsset[];
  lyrics: LyricCue[];
  lyricStyle: LyricStyleConfig;
  aspectRatio: AspectRatio;
  analysis: CutAnalysisReport | null;
  reference?: ReferenceAnalysis | null;
  include3DStage: boolean;
}): GeneratedVariation[] {
  const { beatGrid, clipsPool, lyrics, lyricStyle, aspectRatio, analysis, reference, include3DStage } = params;
  const usablePool = clipsPool.filter(
    (a) => a.type !== 'audio' && (a.type !== '3d-stage' || include3DStage)
  );
  if (usablePool.length === 0) return [];

  const durationSec = beatGrid.durationSec;
  const refLut = analysis?.recommendedLut || reference?.recommendedLut || 'teal-orange';
  const refTransitions = (analysis?.preferredTransitions?.length
    ? analysis.preferredTransitions
    : reference?.recommendedTransitions?.length
    ? reference.recommendedTransitions
    : ['cut', 'whip', 'flash', 'zoom']) as TransitionType[];
  const refBeats = analysis?.cutDensityBeats || reference?.avgCutBeats || 4;

  const presets: Array<{
    title: string;
    tag: string;
    lut: LutId;
    beatsPerCut: number;
    transitions: TransitionType[];
    motion: MotionStyle;
    lyricAnim: LyricAnimation;
    shake: number;
  }> = [
    {
      title: 'Full Cut #1 · Reference Rhythm Master',
      tag: 'Full Song · Reference Match',
      lut: refLut,
      beatsPerCut: refBeats,
      transitions: refTransitions,
      motion: 'beat-punch',
      lyricAnim: 'karaoke-glow',
      shake: 0.45,
    },
    {
      title: 'Full Cut #2 · High-Energy Drop Cuts',
      tag: 'Full Song · Fast Beat Punch',
      lut: 'neon-noir',
      beatsPerCut: 2,
      transitions: ['flash', 'zoom', 'whip', 'cut'],
      motion: 'beat-punch',
      lyricAnim: 'pop',
      shake: 0.65,
    },
    {
      title: 'Full Cut #3 · 35mm Cinema Narrative',
      tag: 'Full Song · Kodak Film',
      lut: 'kodak-2383',
      beatsPerCut: 8,
      transitions: ['dissolve', 'cut', 'dissolve'],
      motion: 'ken-burns',
      lyricAnim: 'slide-up',
      shake: 0.2,
    },
    {
      title: 'Full Cut #4 · Analog VHS Handheld',
      tag: 'Full Song · Warm VHS',
      lut: 'warm-vhs',
      beatsPerCut: 4,
      transitions: ['whip', 'cut', 'flash'],
      motion: 'handheld',
      lyricAnim: 'karaoke-glow',
      shake: 0.4,
    },
    {
      title: 'Full Cut #5 · Bleach Bypass Monochrome Edge',
      tag: 'Full Song · Gritty Editorial',
      lut: 'bleach-bypass',
      beatsPerCut: 4,
      transitions: ['cut', 'zoom', 'flash'],
      motion: 'ken-burns',
      lyricAnim: 'pop',
      shake: 0.5,
    },
  ];

  return presets.map((p, idx) => {
    const clips = buildBeatSyncedClipsForWindow({
      windowStart: 0,
      windowEnd: durationSec,
      beatGrid,
      pool: usablePool,
      beatsPerCut: p.beatsPerCut,
      preferredTransitions: p.transitions,
      seed: idx + 21,
      forceMotion: p.motion,
    });

    const syncedLyrics = lyrics.map((l) => ({ ...l, animation: p.lyricAnim }));

    return {
      id: `full-${Date.now()}-${idx + 1}`,
      kind: 'full',
      index: idx + 1,
      title: p.title,
      sectionTag: p.tag,
      startSec: 0,
      endSec: durationSec,
      durationSec,
      aspectRatio,
      lutId: p.lut,
      lutIntensity: 0.88,
      filmGrain: idx === 2 || idx === 3 ? 0.3 : 0.16,
      beatShake: p.shake,
      lyricAnimation: p.lyricAnim,
      lyricStyle: { ...lyricStyle },
      clips,
      lyrics: syncedLyrics,
      directorNotes: `Full ${durationSec.toFixed(1)}s lyrical cut · ${clips.length} beat-locked scenes · ${p.beatsPerCut}-beat pacing.`,
    };
  });
}

/**
 * Exports any GeneratedVariation cleanly with selectable Video Quality (720p, 1080p, 4K)
 * while maintaining constant high-fidelity 256kbps audio synced to the exact section slice.
 */
export async function exportVariationVideo(params: {
  variation: GeneratedVariation;
  quality: VideoQualityPreset;
  audioUrl: string;
  beatGrid: BeatGrid;
  renderAssets: RenderContextAssets;
  stage3DConfig: Stage3DConfig;
  onProgress: (pct: number) => void;
}): Promise<string> {
  const { variation, quality, audioUrl, beatGrid, renderAssets, stage3DConfig, onProgress } = params;
  const { width, height, videoBitsPerSecond } = getQualityDimensions(variation.aspectRatio, quality);

  const offscreenCanvas = document.createElement('canvas');
  offscreenCanvas.width = width;
  offscreenCanvas.height = height;
  const ctx = offscreenCanvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize export canvas.');

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const audioCtx = new AudioCtx();

  try {
    let decoded: AudioBuffer;
    try {
      const res = await fetch(audioUrl);
      const arr = await res.arrayBuffer();
      decoded = await audioCtx.decodeAudioData(arr);
    } catch {
      decoded = audioCtx.createBuffer(2, audioCtx.sampleRate * Math.max(5, variation.durationSec), audioCtx.sampleRate);
    }

    const src = audioCtx.createBufferSource();
    src.buffer = decoded;
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    const dest = audioCtx.createMediaStreamDestination();

    src.connect(analyser);
    analyser.connect(dest);
    dest.connect(audioCtx.destination);
    await audioCtx.resume();

    const bins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    const spectrum: LiveAudioSpectrum = {
      bass: 0,
      mid: 0,
      high: 0,
      energy: 0,
      bins,
    };

    const canvasStream = offscreenCanvas.captureStream(60);
    const combined = new MediaStream([
      ...canvasStream.getVideoTracks(),
      ...dest.stream.getAudioTracks(),
    ]);

    const targetBitrate = Math.min(videoBitsPerSecond, 45_000_000);
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(combined, {
        mimeType: 'video/mp4',
        videoBitsPerSecond: targetBitrate,
        audioBitsPerSecond: 320_000,
      });
    } catch {
      try {
        recorder = new MediaRecorder(combined, {
          mimeType: 'video/webm;codecs=vp9,opus',
          videoBitsPerSecond: targetBitrate,
          audioBitsPerSecond: 320_000,
        });
      } catch {
        recorder = new MediaRecorder(combined);
      }
    }

    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    const tempProject = {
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
      beatGrid: {
        ...beatGrid,
        durationSec: variation.durationSec,
        beatsSec: beatGrid.beatsSec
          .filter((b) => b >= variation.startSec && b <= variation.endSec)
          .map((b) => Number((b - variation.startSec).toFixed(3))),
      },
      stage3D: stage3DConfig,
      directorSummary: null,
    };

    let rafId = 0;
    const startWallTime = performance.now();
    const totalMs = variation.durationSec * 1000;

    const donePromise = new Promise<string>((resolve) => {
      const safetyTimer = window.setTimeout(() => {
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            resolve('');
          }
        } else {
          resolve('');
        }
      }, (variation.durationSec + 6) * 1000);

      recorder.onstop = () => {
        window.clearTimeout(safetyTimer);
        cancelAnimationFrame(rafId);
        const blob = new Blob(chunks, { type: 'video/mp4' });
        chunks.length = 0;
        const dlUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.style.display = 'none';
        a.href = dlUrl;
        const safeName = variation.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        a.download = `${safeName}-${quality}.mp4`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(dlUrl), 10000);
        canvasStream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // ignore
          }
        });
        resolve(dlUrl);
      };
    });

    const drawLoop = () => {
      const elapsedSec = (performance.now() - startWallTime) / 1000;
      onProgress(Math.min(1, elapsedSec / Math.max(0.5, variation.durationSec)));

      analyser.getByteFrequencyData(bins);
      let bSum = 0;
      for (let i = 0; i < 16; i++) bSum += bins[i] / 255;
      spectrum.bass = bSum / 16;
      spectrum.mid = spectrum.bass * 0.8;
      spectrum.energy = spectrum.bass;

      // Sync video elements used by this variation (guarded against 4K seeking thrash)
      const clip = variation.clips.find((c) => elapsedSec >= c.startSec && elapsedSec < c.endSec);
      renderAssets.videos.forEach((vid, id) => {
        if (clip && clip.assetId === id) {
          const targetT =
            (clip.trimStartSec + (elapsedSec - clip.startSec)) % Math.max(0.5, vid.duration || 10);
          if (!vid.seeking && Math.abs(vid.currentTime - targetT) > 0.45) {
            vid.currentTime = targetT;
          }
          if (vid.paused) void vid.play().catch(() => {});
        } else if (!vid.paused) {
          vid.pause();
        }
      });

      renderCompositeFrame(ctx, width, height, elapsedSec, tempProject, renderAssets, spectrum);

      if (elapsedSec * 1000 < totalMs) {
        rafId = requestAnimationFrame(drawLoop);
      } else {
        try {
          src.stop();
        } catch {
          // ignore
        }
        if (recorder.state !== 'inactive') recorder.stop();
      }
    };

    recorder.start(250);
    src.start(0, variation.startSec, variation.durationSec);
    drawLoop();

    return await donePromise;
  } finally {
    renderAssets.videos.forEach((vid) => {
      if (!vid.paused) {
        try {
          vid.pause();
        } catch {
          // ignore
        }
      }
    });
    offscreenCanvas.width = 1;
    offscreenCanvas.height = 1;
    await audioCtx.close();
  }
}
