import { LUT_PRESETS } from './luts';
import { LiveAudioSpectrum } from './audioEngine';
import {
  LyricColorMode,
  LyricCue,
  LyricFontFamily,
  LyricStyleConfig,
  StudioProject,
  SubjectKeyframe,
  TimelineClip,
} from '../types/studio';

export interface RenderContextAssets {
  images: Map<string, HTMLImageElement>;
  videos: Map<string, HTMLVideoElement>;
  stageCanvas: HTMLCanvasElement | null;
  subjectTracks?: Map<string, SubjectKeyframe[]>;
}

class FrameBufferPool {
  private cache = new Map<string, ImageBitmap>();
  private maxEntries = 64;

  async getOrCreateIndex(
    key: string,
    source: CanvasImageSource
  ): Promise<ImageBitmap | null> {
    if (this.cache.has(key)) {
      return this.cache.get(key)!;
    }
    try {
      const bitmap = await createImageBitmap(source);
      if (this.cache.size >= this.maxEntries) {
        const firstKey = this.cache.keys().next().value;
        if (firstKey !== undefined) {
          const old = this.cache.get(firstKey);
          old?.close();
          this.cache.delete(firstKey);
        }
      }
      this.cache.set(key, bitmap);
      return bitmap;
    } catch {
      return null;
    }
  }

  clear() {
    for (const bmp of this.cache.values()) {
      try {
        bmp.close();
      } catch {
        // ignore
      }
    }
    this.cache.clear();
  }
}

export const globalFrameBufferPool = new FrameBufferPool();

const DEFAULT_LYRIC_STYLE: LyricStyleConfig = {
  fontFamily: 'auto',
  fontScale: 1.0,
  colorMode: 'auto-contrast',
  placement: 'smart',
};

function resolveCanvasFont(fontFamily: LyricFontFamily, textLength: number): {
  cssName: string;
  weight: string;
  sizeBoost: number;
  uppercase: boolean;
} {
  const chosen: Exclude<LyricFontFamily, 'auto'> =
    fontFamily === 'auto'
      ? textLength <= 24
        ? 'cinema'
        : textLength <= 38
        ? 'street'
        : 'modern'
      : fontFamily;

  switch (chosen) {
    case 'cinema':
      return { cssName: '"Bebas Neue", "Plus Jakarta Sans", sans-serif', weight: '700', sizeBoost: 1.24, uppercase: true };
    case 'editorial':
      return { cssName: '"Playfair Display", Georgia, serif', weight: '700', sizeBoost: 1.02, uppercase: false };
    case 'street':
      return { cssName: '"Space Grotesk", "Plus Jakarta Sans", sans-serif', weight: '700', sizeBoost: 1.04, uppercase: false };
    case 'calligraphy':
      return { cssName: '"Dancing Script", cursive, sans-serif', weight: '700', sizeBoost: 1.22, uppercase: false };
    case 'glitter-serif':
      return { cssName: '"Cinzel", serif', weight: '700', sizeBoost: 1.08, uppercase: true };
    case 'neon-script':
      return { cssName: '"Pacifico", cursive, sans-serif', weight: '400', sizeBoost: 1.12, uppercase: false };
    case 'modern':
    default:
      return { cssName: '"Plus Jakarta Sans", sans-serif', weight: '800', sizeBoost: 1.0, uppercase: false };
  }
}

interface AdaptiveColors {
  primaryFill: string;
  highlightFill: string;
  strokeColor: string;
  scrimTopAlpha: number;
  scrimBotAlpha: number;
  isBrightBg: boolean;
}

const adaptiveCache = new WeakMap<
  CanvasRenderingContext2D,
  { clipKey: string; lastSampleMs: number; colors: AdaptiveColors }
>();

function sampleAdaptiveColors(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  centerYRatio: number,
  colorMode: LyricColorMode,
  clipKey: string
): AdaptiveColors {
  if (colorMode !== 'auto-contrast') {
    // Fast path: no pixel readback needed when user selects a fixed palette
    if (colorMode === 'amber-gold') {
      return {
        primaryFill: '#FFFFFF',
        highlightFill: '#FBBF24',
        strokeColor: 'rgba(0,0,0,0.85)',
        scrimTopAlpha: 0.44,
        scrimBotAlpha: 0.78,
        isBrightBg: false,
      };
    }
    if (colorMode === 'pure-white') {
      return {
        primaryFill: '#F8FAFC',
        highlightFill: '#E2E8F0',
        strokeColor: 'rgba(9,11,16,0.9)',
        scrimTopAlpha: 0.42,
        scrimBotAlpha: 0.76,
        isBrightBg: false,
      };
    }
    if (colorMode === 'cyan-neon') {
      return {
        primaryFill: '#F8FAFC',
        highlightFill: '#38BDF8',
        strokeColor: 'rgba(9,11,16,0.9)',
        scrimTopAlpha: 0.42,
        scrimBotAlpha: 0.78,
        isBrightBg: false,
      };
    }
    return {
      primaryFill: '#FFF1F2',
      highlightFill: '#FB7185',
      strokeColor: 'rgba(15,10,14,0.88)',
      scrimTopAlpha: 0.44,
      scrimBotAlpha: 0.78,
      isBrightBg: false,
    };
  }

  const nowMs = performance.now();
  const cached = adaptiveCache.get(ctx);
  if (cached && cached.clipKey === clipKey && nowMs - cached.lastSampleMs < 500) {
    return cached.colors;
  }

  let rAvg = 22;
  let gAvg = 24;
  let bAvg = 32;

  try {
    const sw = Math.max(8, Math.min(160, Math.floor(width * 0.4)));
    const sx = Math.max(0, Math.floor((width - sw) * 0.5));
    const sh = Math.max(6, Math.min(32, Math.floor(height * 0.12)));
    const sy = Math.max(0, Math.min(height - sh, Math.floor(height * Math.max(0.08, centerYRatio - 0.05))));
    const data = ctx.getImageData(sx, sy, sw, sh).data;
    const step = Math.max(4, Math.floor(data.length / 96)) * 4;
    let count = 0;
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    for (let i = 0; i < data.length; i += step) {
      rSum += data[i];
      gSum += data[i + 1];
      bSum += data[i + 2];
      count++;
    }
    if (count > 0) {
      rAvg = rSum / count;
      gAvg = gSum / count;
      bAvg = bSum / count;
    }
  } catch {
    // Fallback to dark backdrop assumption if cross-origin canvas tainted
  }

  const lum = (0.2126 * rAvg + 0.7152 * gAvg + 0.0722 * bAvg) / 255;
  const isBrightBg = lum > 0.6;
  const isWarmBg = rAvg - bAvg > 28;
  const isCoolBg = bAvg - rAvg > 24;

  // 'auto-contrast': Dynamically adapts primary & highlight color to background brightness & hue
  const result: AdaptiveColors = isBrightBg
    ? {
        primaryFill: '#0B0D11',
        highlightFill: isWarmBg ? '#0369A1' : '#B45309',
        strokeColor: 'rgba(255,255,255,0.88)',
        scrimTopAlpha: 0.08,
        scrimBotAlpha: 0.25,
        isBrightBg: true,
      }
    : {
        primaryFill: '#FFFFFF',
        highlightFill: isWarmBg ? '#38BDF8' : isCoolBg ? '#FBBF24' : '#FCD34D',
        strokeColor: 'rgba(0,0,0,0.88)',
        scrimTopAlpha: 0.44,
        scrimBotAlpha: 0.8,
        isBrightBg: false,
      };

  adaptiveCache.set(ctx, { clipKey, lastSampleMs: nowMs, colors: result });
  return result;
}

function balanceLyricLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxLineW: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return words;

  const totalW = ctx.measureText(words.join(' ')).width;
  if (totalW <= maxLineW) return [words.join(' ')];

  // Try balanced 2-line split first to prevent orphan single-word second lines
  if (words.length <= 10) {
    let bestSplit = Math.ceil(words.length / 2);
    let bestDiff = Infinity;
    for (let i = 1; i < words.length; i++) {
      const l1 = words.slice(0, i).join(' ');
      const l2 = words.slice(i).join(' ');
      const w1 = ctx.measureText(l1).width;
      const w2 = ctx.measureText(l2).width;
      if (w1 <= maxLineW && w2 <= maxLineW) {
        const diff = Math.abs(w1 - w2);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestSplit = i;
        }
      }
    }
    const lineA = words.slice(0, bestSplit).join(' ');
    const lineB = words.slice(bestSplit).join(' ');
    if (ctx.measureText(lineA).width <= maxLineW && ctx.measureText(lineB).width <= maxLineW) {
      return [lineA, lineB];
    }
  }

  // Fallback greedy wrap into up to 3 lines
  const lines: string[] = [];
  let currentLine = '';
  for (const word of words) {
    const test = currentLine ? `${currentLine} ${word}` : word;
    if (ctx.measureText(test).width > maxLineW && currentLine) {
      lines.push(currentLine);
      currentLine = word;
    } else {
      currentLine = test;
    }
  }
  if (currentLine) lines.push(currentLine);
  return lines;
}

function interpolateSubjectFocus(
  track: SubjectKeyframe[] | undefined,
  sourceTimeSec: number
): { focusX: number; focusY: number; zoomBoost: number } {
  if (!track || track.length === 0) {
    return { focusX: 0.5, focusY: 0.45, zoomBoost: 1 };
  }
  if (track.length === 1 || sourceTimeSec <= track[0].timeSec) {
    return {
      focusX: track[0].focusX,
      focusY: track[0].focusY,
      zoomBoost: track[0].zoomBoost ?? 1,
    };
  }
  const last = track[track.length - 1];
  if (sourceTimeSec >= last.timeSec) {
    return {
      focusX: last.focusX,
      focusY: last.focusY,
      zoomBoost: last.zoomBoost ?? 1,
    };
  }
  for (let i = 0; i < track.length - 1; i++) {
    const a = track[i];
    const b = track[i + 1];
    if (sourceTimeSec >= a.timeSec && sourceTimeSec <= b.timeSec) {
      const span = Math.max(0.001, b.timeSec - a.timeSec);
      const t = (sourceTimeSec - a.timeSec) / span;
      // Smoothstep easing so camera pans organically with the character
      const smooth = t * t * (3 - 2 * t);
      return {
        focusX: a.focusX + (b.focusX - a.focusX) * smooth,
        focusY: a.focusY + (b.focusY - a.focusY) * smooth,
        zoomBoost: (a.zoomBoost ?? 1) + ((b.zoomBoost ?? 1) - (a.zoomBoost ?? 1)) * smooth,
      };
    }
  }
  return { focusX: 0.5, focusY: 0.45, zoomBoost: 1 };
}

function drawMediaCover(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
  width: number,
  height: number,
  scaleFactor = 1,
  offsetX = 0,
  offsetY = 0,
  subjectFocus?: { focusX: number; focusY: number; zoomBoost: number },
  allowWhipSlide = false
) {
  const srcW =
    source instanceof HTMLVideoElement
      ? source.videoWidth || width
      : source instanceof HTMLImageElement
      ? source.naturalWidth || width
      : source.width || width;
  const srcH =
    source instanceof HTMLVideoElement
      ? source.videoHeight || height
      : source instanceof HTMLImageElement
      ? source.naturalHeight || height
      : source.height || height;

  if (!srcW || !srcH) return;

  const isHorizontalIntoVertical = srcW > srcH * 1.05 && height > width;
  const extraZoom = isHorizontalIntoVertical ? Math.max(1.04, subjectFocus?.zoomBoost ?? 1.06) : 1;
  const baseScale = Math.max(width / srcW, height / srcH) * scaleFactor * extraZoom;
  const drawW = srcW * baseScale;
  const drawH = srcH * baseScale;

  const focusX = subjectFocus ? subjectFocus.focusX : 0.5;
  const focusY = subjectFocus ? subjectFocus.focusY : isHorizontalIntoVertical ? 0.44 : 0.5;

  const desiredX = width * 0.5 - focusX * drawW + offsetX;
  const desiredY = height * 0.5 - focusY * drawH + offsetY;

  // Clamp edges so horizontal footage in vertical 9:16 ALWAYS fills 100% of screen with zero black bars
  const minX = Math.min(0, width - drawW);
  const maxX = Math.max(0, width - drawW);
  const minY = Math.min(0, height - drawH);
  const maxY = Math.max(0, height - drawH);

  const x = allowWhipSlide ? desiredX : Math.max(minX, Math.min(maxX, desiredX));
  const y = Math.max(minY, Math.min(maxY, desiredY));

  ctx.drawImage(source, x, y, drawW, drawH);
}

function findNearestBeatDistance(timeSec: number, beatsSec: number[]): number {
  let minDist = 1;
  for (let i = 0; i < beatsSec.length; i++) {
    const d = Math.abs(timeSec - beatsSec[i]);
    if (d < minDist) minDist = d;
    if (beatsSec[i] > timeSec + 0.5) break;
  }
  return minDist;
}

export function renderCompositeFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  currentTime: number,
  project: StudioProject,
  assets: RenderContextAssets,
  spectrum: LiveAudioSpectrum
) {
  ctx.save();
  ctx.fillStyle = '#090B0E';
  ctx.fillRect(0, 0, width, height);

  const activeClip: TimelineClip | undefined =
    project.clips.find((c) => currentTime >= c.startSec && currentTime < c.endSec) ||
    project.clips[project.clips.length - 1];

  const lut = LUT_PRESETS[project.lutId] ?? LUT_PRESETS.original;

  if (activeClip) {
    const clipElapsed = Math.max(0, currentTime - activeClip.startSec);
    const clipDur = Math.max(0.25, activeClip.endSec - activeClip.startSec);
    const clipProgress = Math.min(1, clipElapsed / clipDur);

    const beatDist = findNearestBeatDistance(currentTime, project.beatGrid.beatsSec);
    const beatPulse = Math.max(0, 1 - beatDist / 0.14);

    let scale = 1.04;
    let offsetX = 0;
    let offsetY = 0;

    if (activeClip.motion === 'ken-burns') {
      scale = 1.04 + clipProgress * 0.12;
      offsetX = Math.sin(clipProgress * Math.PI) * width * 0.015;
    } else if (activeClip.motion === 'beat-punch') {
      scale = 1.05 + beatPulse * (0.08 + project.beatShake * 0.07);
    } else if (activeClip.motion === 'handheld') {
      scale = 1.08 + beatPulse * 0.03 * project.beatShake;
      offsetX = Math.sin(currentTime * 3.8) * width * 0.012;
      offsetY = Math.cos(currentTime * 2.9) * height * 0.01;
    }

    if (project.beatShake > 0.05 && spectrum.bass > 0.48) {
      const amp = project.beatShake * (spectrum.bass - 0.45) * 18;
      offsetX += Math.sin(currentTime * 47) * amp;
      offsetY += Math.cos(currentTime * 53) * amp;
    }

    const transDur = 0.28;
    const transT = Math.min(1, clipElapsed / transDur);
    if (activeClip.transitionIn === 'whip' && transT < 1) {
      const ease = 1 - Math.pow(1 - transT, 3);
      offsetX += (1 - ease) * width * 0.65;
    } else if (activeClip.transitionIn === 'zoom' && transT < 1) {
      const ease = 1 - Math.pow(1 - transT, 3);
      scale += (1 - ease) * 0.35;
    }

    ctx.save();
    if (project.lutIntensity > 0.05) {
      ctx.filter = lut.cssFilter;
    }
    if ((activeClip.transitionIn === 'dissolve' || activeClip.transitionIn === 'beat-fade') && transT < 1) {
      ctx.globalAlpha = 0.15 + transT * 0.85;
    }

    const source =
      activeClip.assetId === 'stage-3d-layer'
        ? assets.stageCanvas
        : assets.videos.get(activeClip.assetId) || assets.images.get(activeClip.assetId);

    if (source) {
      const track = assets.subjectTracks?.get(activeClip.assetId);
      const vidDur =
        source instanceof HTMLVideoElement && Number.isFinite(source.duration) && source.duration > 0
          ? source.duration
          : 10;
      const sourceTimeSec = (activeClip.trimStartSec + clipElapsed) % Math.max(0.5, vidDur);
      const focus = interpolateSubjectFocus(track, sourceTimeSec);
      const isWhipActive = activeClip.transitionIn === 'whip' && transT < 1;
      drawMediaCover(ctx, source, width, height, scale, offsetX, offsetY, focus, isWhipActive);
    } else {
      const grad = ctx.createLinearGradient(0, 0, width, height);
      grad.addColorStop(0, '#13161D');
      grad.addColorStop(1, '#090B0E');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.restore();

    if (activeClip.transitionIn === 'flash' && transT < 1) {
      ctx.save();
      ctx.fillStyle = `rgba(255, 248, 235, ${(1 - transT) * 0.72})`;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }

  // LUT color tint pass
  if (project.lutIntensity > 0.05 && lut.overlayTint !== 'rgba(0,0,0,0)') {
    ctx.save();
    ctx.globalAlpha = project.lutIntensity;
    ctx.globalCompositeOperation = lut.overlayBlend;
    ctx.fillStyle = lut.overlayTint;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // Cinema vignette
  const vig = lut.vignetteStrength * Math.max(0.35, project.lutIntensity);
  if (vig > 0.01) {
    const radial = ctx.createRadialGradient(
      width * 0.5,
      height * 0.48,
      Math.min(width, height) * 0.28,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72
    );
    radial.addColorStop(0, 'rgba(0,0,0,0)');
    radial.addColorStop(1, `rgba(0,0,0,${vig.toFixed(2)})`);
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, width, height);
  }

  // Subtle 35mm film grain speckles
  if (project.filmGrain > 0.04) {
    ctx.save();
    const grainAlpha = project.filmGrain * 0.08;
    ctx.fillStyle = `rgba(255, 255, 255, ${grainAlpha})`;
    const count = Math.round(140 * project.filmGrain);
    for (let i = 0; i < count; i++) {
      const gx = ((Math.sin(i * 91.7 + currentTime * 31.3) * 0.5 + 0.5) * width) | 0;
      const gy = ((Math.cos(i * 47.2 + currentTime * 23.7) * 0.5 + 0.5) * height) | 0;
      ctx.fillRect(gx, gy, 2, 2);
    }
    ctx.restore();
  }

  // Smart Adaptive Kinetic Lyric Overlay
  const activeLyric: LyricCue | undefined = project.lyrics.find(
    (l) => currentTime >= l.startSec && currentTime <= l.endSec
  );

  if (activeLyric) {
    const style = project.lyricStyle ?? DEFAULT_LYRIC_STYLE;
    const lyricElapsed = Math.max(0, currentTime - activeLyric.startSec);
    const lyricDur = Math.max(0.35, activeLyric.endSec - activeLyric.startSec);
    const progress = Math.min(1, lyricElapsed / lyricDur);

    const isShortHook = activeLyric.text.length <= 20;
    const centerYRatio =
      style.placement === 'center'
        ? 0.52
        : style.placement === 'bottom'
        ? 0.8
        : isShortHook && activeLyric.animation === 'pop'
        ? 0.66
        : 0.79;

    const clipCacheKey = activeClip ? `${activeClip.id}-${Math.floor(currentTime * 2)}` : 'none';
    const adaptive = sampleAdaptiveColors(ctx, width, height, centerYRatio, style.colorMode, clipCacheKey);

    // Subtle legibility gradient scrim (soft when frame is already bright with dark ink)
    if (centerYRatio > 0.65 && !adaptive.isBrightBg) {
      const scrim = ctx.createLinearGradient(0, height * 0.58, 0, height);
      scrim.addColorStop(0, 'rgba(0,0,0,0)');
      scrim.addColorStop(0.55, `rgba(0,0,0,${adaptive.scrimTopAlpha})`);
      scrim.addColorStop(1, `rgba(0,0,0,${adaptive.scrimBotAlpha})`);
      ctx.fillStyle = scrim;
      ctx.fillRect(0, height * 0.58, width, height * 0.42);
    }

    const fontSpec = resolveCanvasFont(style.fontFamily, activeLyric.text.length);
    const renderedText = fontSpec.uppercase ? activeLyric.text.toUpperCase() : activeLyric.text;

    // Auto-scale base font size cleanly to length & aspect ratio
    const baseRatio = project.aspectRatio === '9:16' ? 0.056 : 0.036;
    const lengthFactor =
      activeLyric.text.length <= 18 ? 1.15 : activeLyric.text.length >= 44 ? 0.86 : 1.0;
    const fontSize = Math.round(
      width * baseRatio * fontSpec.sizeBoost * lengthFactor * Math.max(0.75, Math.min(1.45, style.fontScale))
    );

    ctx.save();
    ctx.font = `${fontSpec.weight} ${fontSize}px ${fontSpec.cssName}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    let yOffset = 0;
    let textScale = 1;
    let alpha = 1;

    if (activeLyric.animation === 'slide-up') {
      const enter = Math.min(1, lyricElapsed / 0.12);
      yOffset = (1 - enter) * 18;
      alpha = enter;
    } else if (activeLyric.animation === 'pop') {
      const enter = Math.min(1, lyricElapsed / 0.1);
      textScale = 0.88 + Math.sin(enter * Math.PI * 0.6) * 0.16;
      alpha = enter;
    } else {
      alpha = Math.min(1, lyricElapsed / 0.08);
    }

    ctx.translate(width * 0.5, height * centerYRatio + yOffset);
    ctx.scale(textScale, textScale);
    ctx.globalAlpha = alpha;

    const maxLineW = width * 0.84;
    const lines = balanceLyricLines(ctx, renderedText, maxLineW);
    const lineHeight = fontSize * 1.24;
    const startY = -((lines.length - 1) * lineHeight) * 0.5;

    // Smooth word-by-word progress with slight lead so glow never trails behind vocals
    const allWords = lines.join(' ').split(/\s+/).filter(Boolean);
    const activeWordFloat = progress * allWords.length * 1.08;
    let wordCounter = 0;

    lines.forEach((line, idx) => {
      const ly = startY + idx * lineHeight;
      const lineWords = line.split(/\s+/).filter(Boolean);

      const customGlow = style.glowColor || adaptive.highlightFill;
      const glowAmt = style.glowIntensity !== undefined ? style.glowIntensity : 0.65;
      ctx.shadowColor = customGlow;
      ctx.shadowBlur = Math.max(6, Math.round(fontSize * 0.45 * glowAmt));
      ctx.lineWidth = Math.max(2, Math.round(fontSize * 0.08));
      ctx.strokeStyle = adaptive.strokeColor;

      if (activeLyric.animation === 'karaoke-glow') {
        // Measure total line width so we can color each word smoothly as vocals progress
        const totalLineWidth = ctx.measureText(line).width;
        let xCursor = -totalLineWidth * 0.5;

        lineWords.forEach((w, wIdx) => {
          const piece = wIdx < lineWords.length - 1 ? `${w} ` : w;
          const pieceW = ctx.measureText(piece).width;
          const isLit = wordCounter <= activeWordFloat;

          ctx.strokeText(piece, xCursor + pieceW * 0.5, ly);
          ctx.fillStyle = isLit ? customGlow : adaptive.primaryFill;
          ctx.fillText(piece, xCursor + pieceW * 0.5, ly);

          xCursor += pieceW;
          wordCounter++;
        });
      } else {
        ctx.strokeText(line, 0, ly);
        ctx.fillStyle = progress > 0.35 && activeLyric.animation === 'pop'
          ? customGlow
          : adaptive.primaryFill;
        ctx.fillText(line, 0, ly);
      }
    });

    // Render glitter sparkle particles around lyrics when glitterSparkles is enabled
    if (style.glitterSparkles) {
      ctx.save();
      ctx.shadowBlur = 12;
      ctx.shadowColor = '#FDE047';
      const sparkCount = 12;
      for (let sp = 0; sp < sparkCount; sp++) {
        const seed = sp * 73.5 + currentTime * 6.2;
        const phase = (Math.sin(seed) * 0.5 + 0.5);
        if (phase > 0.25) {
          const sx = (Math.cos(seed * 1.7) * width * 0.38);
          const sy = (startY + (sp % lines.length) * lineHeight + Math.sin(seed * 2.3) * 22);
          const size = 3 + (sp % 4) * 1.5 * phase;
          ctx.fillStyle = sp % 2 === 0 ? '#FACC15' : '#FFFFFF';
          ctx.beginPath();
          ctx.arc(sx, sy, size, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    ctx.restore();
  }

  ctx.restore();
}
