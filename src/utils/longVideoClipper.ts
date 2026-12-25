import { MediaAsset } from '../types/studio';
import { saveMediaBlob } from './storage';

export interface LongVideoClipOptions {
  file: File;
  folderName: string;
  minClipSec: number;
  maxClipSec: number;
  clipCount: number;
  mode: 'highlights' | 'sequential';
  startOffsetSec?: number;
  onProgress: (info: { current: number; total: number; status: string }) => void;
  onClipCreated: (asset: MediaAsset) => void;
  signal: AbortSignal;
}

export interface ProbedVideoInfo {
  width: number;
  height: number;
  durationSec: number;
  is4K: boolean;
  fileSizeBytes: number;
  previewThumbUrl?: string;
}

const MAX_VIDEO_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function disposeVideoElement(video: HTMLVideoElement) {
  try {
    video.pause();
    video.onloadedmetadata = null;
    video.onerror = null;
    video.onseeked = null;
    video.removeAttribute('src');
    video.load();
  } catch {
    // Ignore cleanup errors
  }
}

function pickFastClipperMimeType(): string {
  const candidates = [
    'video/webm;codecs=vp8',
    'video/mp4;codecs=avc1',
    'video/webm',
    'video/mp4',
  ];
  for (const c of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c)) {
      return c;
    }
  }
  return '';
}

async function seekToTimeSafe(
  video: HTMLVideoElement,
  targetSec: number,
  timeoutMs = 5500
): Promise<void> {
  const clamped = Math.max(0, Math.min(Math.max(0, (video.duration || 10) - 0.08), targetSec));
  if (Math.abs(video.currentTime - clamped) < 0.05 && video.readyState >= 2) return;

  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('canplay', onCanPlay);
      resolve();
    };
    const onSeeked = () => {
      if (video.readyState >= 2) {
        finish();
      } else {
        // Give decoder one brief beat for frame availability on huge 2–10 GB GOPs
        window.setTimeout(finish, 180);
      }
    };
    const onCanPlay = () => {
      if (Math.abs(video.currentTime - clamped) < 0.25) {
        finish();
      }
    };
    const timer = window.setTimeout(finish, timeoutMs);
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('canplay', onCanPlay);
    try {
      video.currentTime = clamped;
    } catch {
      finish();
    }
  });
}

/**
 * Probes any local 4K / large phone video up to 10 GB via Object URL (zero full-file RAM buffer)
 * and extracts resolution, duration, 4K flag, and a lightweight preview thumbnail.
 */
export async function probeLocalVideoMetadata(file: File): Promise<ProbedVideoInfo> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.src = url;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        cleanup();
        reject(new Error('Timed out reading video metadata.'));
      }, 15000);
      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onErr = () => {
        cleanup();
        reject(new Error('This video codec could not be previewed in the browser.'));
      };
      const cleanup = () => {
        window.clearTimeout(timer);
        video.removeEventListener('loadedmetadata', onLoaded);
        video.removeEventListener('error', onErr);
      };
      video.addEventListener('loadedmetadata', onLoaded);
      video.addEventListener('error', onErr);
    });

    const width = video.videoWidth || 1920;
    const height = video.videoHeight || 1080;
    const durationSec = Math.max(1, video.duration || 10);
    const is4K = Math.max(width, height) >= 3600 || Math.min(width, height) >= 2160;

    let previewThumbUrl: string | undefined;
    try {
      await seekToTimeSafe(video, Math.min(1.5, durationSec * 0.12), 4500);
      const canvas = document.createElement('canvas');
      const scale = 280 / Math.max(1, width);
      canvas.width = Math.max(140, Math.round(width * scale));
      canvas.height = Math.max(90, Math.round(height * scale));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        previewThumbUrl = canvas.toDataURL('image/jpeg', 0.68);
      }
      canvas.width = 1;
      canvas.height = 1;
    } catch {
      // Optional thumbnail failure does not block metadata display
    }

    return {
      width,
      height,
      durationSec,
      is4K,
      fileSizeBytes: file.size,
      previewThumbUrl,
    };
  } finally {
    disposeVideoElement(video);
    URL.revokeObjectURL(url);
  }
}

/**
 * Builds consecutive non-overlapping clip windows covering the ENTIRE usable video
 * from startOffsetSec to totalDur with zero arbitrary clip-count cap and clean ending split.
 */
export function buildSequentialClipWindows(
  totalDur: number,
  startOffsetSec: number,
  minClipSec: number,
  maxClipSec: number
): Array<{ start: number; dur: number }> {
  const clampedMin = Math.max(4, Math.min(20, minClipSec));
  const clampedMax = Math.max(clampedMin, Math.min(20, maxClipSec));
  const safeOffset = Math.max(0, Math.min(Math.max(0, totalDur - 2.5), startOffsetSec));

  const windows: Array<{ start: number; dur: number }> = [];
  let cursor = safeOffset;
  let i = 0;

  while (totalDur - cursor >= 2.5) {
    const remaining = totalDur - cursor;
    const rawDur =
      clampedMin === clampedMax
        ? clampedMin
        : Number((clampedMin + ((i * 3.7) % (clampedMax - clampedMin + 0.1))).toFixed(1));

    // If remaining fits within one final clip (or would leave an awkward <3.5s tail), absorb or split cleanly
    if (remaining <= rawDur + 2.5) {
      if (remaining <= Math.max(22, clampedMax + 3)) {
        windows.push({
          start: Number(cursor.toFixed(2)),
          dur: Number(remaining.toFixed(2)),
        });
        break;
      }
      const half = Number((remaining * 0.5).toFixed(2));
      windows.push({ start: Number(cursor.toFixed(2)), dur: half });
      windows.push({
        start: Number((cursor + half).toFixed(2)),
        dur: Number((remaining - half).toFixed(2)),
      });
      break;
    }

    if (remaining - rawDur < 3.5) {
      const half = Number((remaining * 0.5).toFixed(2));
      windows.push({ start: Number(cursor.toFixed(2)), dur: half });
      windows.push({
        start: Number((cursor + half).toFixed(2)),
        dur: Number((remaining - half).toFixed(2)),
      });
      break;
    }

    windows.push({
      start: Number(cursor.toFixed(2)),
      dur: Number(rawDur.toFixed(2)),
    });
    cursor += rawDur;
    i++;
  }

  return windows;
}

interface SampledSceneFrame {
  timeSec: number;
  visualScore: number;
  motionScore: number;
  combinedScore: number;
}

function analyzeCanvasFrameFeatures(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  prevLuma: Float32Array | null
): { visualScore: number; motionScore: number; lumaBuf: Float32Array } {
  const pixelCount = Math.max(1, width * height);
  const lumaBuf = new Float32Array(pixelCount);

  let lumaSum = 0;
  let satSum = 0;
  let motionAccum = 0;

  for (let p = 0; p < pixelCount; p++) {
    const idx = p * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    lumaBuf[p] = y;
    lumaSum += y;
    const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
    const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
    satSum += maxC - minC;
    if (prevLuma) {
      motionAccum += Math.abs(y - prevLuma[p]);
    }
  }

  const lumaMean = lumaSum / pixelCount;
  let varSum = 0;
  let edgeSum = 0;
  for (let py = 0; py < height; py++) {
    const rowOff = py * width;
    for (let px = 0; px < width; px++) {
      const idx = rowOff + px;
      const diff = lumaBuf[idx] - lumaMean;
      varSum += diff * diff;
      if (px + 1 < width) {
        edgeSum += Math.abs(lumaBuf[idx] - lumaBuf[idx + 1]);
      }
      if (py + 1 < height) {
        edgeSum += Math.abs(lumaBuf[idx] - lumaBuf[idx + width]);
      }
    }
  }

  const contrastStd = Math.sqrt(varSum / pixelCount);
  const edgeMean = edgeSum / Math.max(1, pixelCount * 2);
  const satMean = satSum / pixelCount;
  const motionMean = prevLuma ? motionAccum / pixelCount : contrastStd * 0.3;

  // Penalize nearly-black fades or blown-out white frames
  let exposureHealth = 1.0;
  if (lumaMean < 14) exposureHealth = Math.max(0.05, lumaMean / 14);
  else if (lumaMean > 242) exposureHealth = Math.max(0.1, (255 - lumaMean) / 13);

  const contrastNorm = Math.min(1, contrastStd / 58);
  const edgeNorm = Math.min(1, edgeMean / 24);
  const vibrancyNorm = Math.min(1, satMean / 75);
  const motionNorm = Math.min(1, motionMean / 32);

  const visualScore = Number(
    (exposureHealth * (0.42 * contrastNorm + 0.36 * edgeNorm + 0.22 * vibrancyNorm)).toFixed(3)
  );
  const motionScore = Number((exposureHealth * motionNorm).toFixed(3));

  return { visualScore, motionScore, lumaBuf };
}

/**
 * Memory-safe streaming clipper for 2 GB – 10 GB local files:
 * - Uses preload='metadata' (zero multi-GB buffering)
 * - In Consecutive mode: clips the ENTIRE video from startOffsetSec to the end (zero 30-clip cutoff)
 * - In Across Full Video Highlights mode: Phase 1 studies the entire video first (visual + motion + Gemini Vision ranking),
 *   then Phase 2 extracts the winning highlight windows
 * - Caps capture resolution & throttles frame blits to target FPS (prevents mobile 120Hz GPU crash)
 * - Explicitly stops all MediaStreamTracks & clears chunk buffers on every clip
 */
export async function clipLongVideoIntoShorts(options: LongVideoClipOptions): Promise<MediaAsset[]> {
  const {
    file,
    folderName,
    minClipSec,
    maxClipSec,
    clipCount,
    mode,
    startOffsetSec = 0,
    onProgress,
    onClipCreated,
    signal,
  } = options;

  if (file.size > MAX_VIDEO_BYTES) {
    throw new Error('File exceeds the 10 GB maximum limit.');
  }

  const cleanFolder = folderName.trim();
  if (!cleanFolder) {
    throw new Error('Please enter a Video / Folder Name before clipping.');
  }

  const clampedMin = Math.max(5, Math.min(20, minClipSec));
  const clampedMax = Math.max(clampedMin, Math.min(20, maxClipSec));

  const sourceUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.src = sourceUrl;

  const canvas = document.createElement('canvas');
  const thumbCanvas = document.createElement('canvas');
  const analysisCanvas = document.createElement('canvas');

  try {
    onProgress({
      current: 0,
      total: mode === 'sequential' ? 1 : clipCount,
      status:
        file.size >= 500 * 1024 * 1024
          ? `Opening ${(file.size / (1024 * 1024 * 1024)).toFixed(2)} GB stream safely...`
          : 'Reading video metadata from device...',
    });

    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        cleanup();
        reject(new Error('Timed out opening video file.'));
      }, 15000);
      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onErr = () => {
        cleanup();
        reject(new Error('Could not decode this video format in the browser.'));
      };
      const cleanup = () => {
        window.clearTimeout(timer);
        video.removeEventListener('loadedmetadata', onLoaded);
        video.removeEventListener('error', onErr);
      };
      video.addEventListener('loadedmetadata', onLoaded);
      video.addEventListener('error', onErr);
    });

    const totalDur = Math.max(5, video.duration || 10);
    const srcW = video.videoWidth || 1280;
    const srcH = video.videoHeight || 720;

    // Protect mobile/desktop GPU RAM on large >=500 MB or 4K streams with 540p@24fps cap
    const isHeavyFile =
      file.size >= 500 * 1024 * 1024 || Math.max(srcW, srcH) >= 2500;
    const isSmallScreen =
      typeof window !== 'undefined' &&
      (window.innerWidth <= 900 || 'ontouchstart' in window);

    const maxShortSide = isHeavyFile || isSmallScreen ? 540 : 720;
    const targetFps = isHeavyFile || isSmallScreen ? 24 : 30;
    const targetBitrate = isHeavyFile || isSmallScreen ? 1_900_000 : 2_800_000;

    const scale = Math.min(1, maxShortSide / Math.min(srcW, srcH));
    const outW = Math.max(240, Math.round((srcW * scale) / 2) * 2);
    const outH = Math.max(240, Math.round((srcH * scale) / 2) * 2);

    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D context unavailable.');

    const thumbScale = 240 / Math.max(1, srcW);
    thumbCanvas.width = Math.max(120, Math.round(srcW * thumbScale));
    thumbCanvas.height = Math.max(80, Math.round(srcH * thumbScale));
    const thumbCtx = thumbCanvas.getContext('2d', { alpha: false });

    let windows: Array<{ start: number; dur: number }> = [];
    const safeOffset = Math.max(0, Math.min(Math.max(0, totalDur - 2.5), startOffsetSec));

    if (mode === 'sequential') {
      windows = buildSequentialClipWindows(totalDur, safeOffset, clampedMin, clampedMax);
    } else {
      // PHASE 1: Study the ENTIRE video first before choosing which highlights to clip
      const usableDur = Math.max(4, totalDur - safeOffset);
      const actualCount = Math.min(
        clipCount,
        Math.max(1, Math.floor(usableDur / Math.max(4, clampedMin * 0.8)))
      );

      analysisCanvas.width = 96;
      analysisCanvas.height = 54;
      const analysisCtx = analysisCanvas.getContext('2d', {
        alpha: false,
        willReadFrequently: true,
      });

      const sampleCount = Math.min(84, Math.max(24, Math.round(usableDur / 4)));
      const samples: SampledSceneFrame[] = [];
      let prevLuma: Float32Array | null = null;

      if (analysisCtx) {
        for (let s = 0; s < sampleCount; s++) {
          if (signal.aborted) break;
          const ratio = sampleCount <= 1 ? 0 : s / (sampleCount - 1);
          const t = Number(
            Math.min(Math.max(safeOffset, totalDur - 0.8), safeOffset + ratio * Math.max(1, usableDur - 1.2)).toFixed(2)
          );

          onProgress({
            current: s + 1,
            total: sampleCount,
            status: `Phase 1/2: Studying full video for highlights (${s + 1}/${sampleCount} scenes)...`,
          });

          await seekToTimeSafe(video, t, 2800);
          if (signal.aborted) break;

          analysisCtx.drawImage(video, 0, 0, 96, 54);
          const imgData = analysisCtx.getImageData(0, 0, 96, 54);
          const feat = analyzeCanvasFrameFeatures(imgData.data, 96, 54, prevLuma);
          prevLuma = feat.lumaBuf;

          const combinedScore = Number(
            (feat.visualScore * 0.56 + feat.motionScore * 0.44).toFixed(3)
          );
          samples.push({
            timeSec: t,
            visualScore: feat.visualScore,
            motionScore: feat.motionScore,
            combinedScore,
          });

          if (s % 6 === 5) await sleep(8);
        }
      }

      if (!signal.aborted) {
        if (samples.length === 0) {
          const span = Math.max(clampedMin, totalDur - safeOffset - clampedMax);
          for (let i = 0; i < actualCount; i++) {
            const ratio = actualCount === 1 ? 0.1 : i / actualCount;
            const start = Number((safeOffset + ratio * span).toFixed(2));
            const dur =
              clampedMin === clampedMax
                ? clampedMin
                : Number((clampedMin + ((i * 4.3) % (clampedMax - clampedMin + 0.1))).toFixed(1));
            const actualDur = Math.min(dur, totalDur - start);
            if (actualDur >= 4) windows.push({ start, dur: Number(actualDur.toFixed(2)) });
          }
        } else {
          // Build non-overlapping candidate peak windows distributed across the entire video
          const candidateTarget = Math.min(24, Math.max(actualCount * 2, 12));
          const bucketCount = Math.min(candidateTarget, samples.length);
          const bucketSize = usableDur / bucketCount;

          interface CandidateHighlight {
            index: number;
            startSec: number;
            endSec: number;
            dur: number;
            peakTimeSec: number;
            visualScore: number;
            motionScore: number;
            combinedScore: number;
          }

          const rawCandidates: CandidateHighlight[] = [];
          for (let b = 0; b < bucketCount; b++) {
            const bStart = safeOffset + b * bucketSize;
            const bEnd = b === bucketCount - 1 ? totalDur : bStart + bucketSize;
            const inBucket = samples.filter((sp) => sp.timeSec >= bStart && sp.timeSec <= bEnd);
            const bestSample =
              inBucket.sort((x, y) => y.combinedScore - x.combinedScore)[0] ??
              samples[Math.min(samples.length - 1, Math.floor((b / bucketCount) * samples.length))];

            const targetDur =
              clampedMin === clampedMax
                ? clampedMin
                : Number((clampedMin + ((b * 4.1) % (clampedMax - clampedMin + 0.1))).toFixed(1));

            const start = Number(
              Math.max(
                safeOffset,
                Math.min(totalDur - Math.min(targetDur, usableDur), bestSample.timeSec - targetDur * 0.28)
              ).toFixed(2)
            );
            const actualDur = Number(Math.min(targetDur, totalDur - start).toFixed(2));
            if (actualDur >= 4) {
              rawCandidates.push({
                index: rawCandidates.length,
                startSec: start,
                endSec: Number((start + actualDur).toFixed(2)),
                dur: actualDur,
                peakTimeSec: bestSample.timeSec,
                visualScore: bestSample.visualScore,
                motionScore: bestSample.motionScore,
                combinedScore: bestSample.combinedScore,
              });
            }
          }

          // Enforce non-overlapping candidate windows (keep higher-scoring one when overlapping)
          const nonOverlapping: CandidateHighlight[] = [];
          const byScore = rawCandidates.slice().sort((a, b) => b.combinedScore - a.combinedScore);
          for (const cand of byScore) {
            const overlaps = nonOverlapping.some(
              (kept) => Math.max(cand.startSec, kept.startSec) < Math.min(cand.endSec, kept.endSec) - 0.5
            );
            if (!overlaps) {
              nonOverlapping.push(cand);
            }
          }
          nonOverlapping.sort((a, b) => a.startSec - b.startSec);
          nonOverlapping.forEach((c, idx) => {
            c.index = idx;
          });

          // Capture lightweight thumbnails of candidate peaks so Gemini Vision can study & pick best moments
          let chosenIndices: number[] = [];
          if (thumbCtx && nonOverlapping.length > actualCount) {
            onProgress({
              current: 1,
              total: 1,
              status: `Phase 1/2: AI inspecting ${nonOverlapping.length} scene candidates across full video...`,
            });
            try {
              const aiCandidates: Array<{
                index: number;
                startSec: number;
                endSec: number;
                visualScore: number;
                motionScore: number;
                dataUrl: string;
              }> = [];
              for (const cand of nonOverlapping.slice(0, 24)) {
                if (signal.aborted) break;
                await seekToTimeSafe(video, cand.peakTimeSec, 2600);
                thumbCtx.drawImage(video, 0, 0, thumbCanvas.width, thumbCanvas.height);
                aiCandidates.push({
                  index: cand.index,
                  startSec: cand.startSec,
                  endSec: cand.endSec,
                  visualScore: cand.visualScore,
                  motionScore: cand.motionScore,
                  dataUrl: thumbCanvas.toDataURL('image/jpeg', 0.62),
                });
              }

              if (!signal.aborted && aiCandidates.length > 0) {
                const res = await fetch('/api/video/analyze-highlights', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    fileName: file.name,
                    durationSec: totalDur,
                    targetCount: actualCount,
                    candidates: aiCandidates,
                  }),
                  signal,
                });
                if (res.ok) {
                  const data = (await res.json()) as { selectedIndices?: number[] };
                  if (Array.isArray(data.selectedIndices)) {
                    const validSet = new Set(nonOverlapping.map((c) => c.index));
                    chosenIndices = Array.from(
                      new Set(data.selectedIndices.filter((idx) => validSet.has(idx)))
                    ).slice(0, actualCount);
                  }
                }
              }
            } catch {
              // Offline or rate-limited: seamlessly fall back to local full-video peak scores
            }
          }

          // Top up or fill using highest-scoring non-overlapping peaks across the full video
          const chosenSet = new Set(chosenIndices);
          const remainingRanked = nonOverlapping
            .filter((c) => !chosenSet.has(c.index))
            .sort((a, b) => b.combinedScore - a.combinedScore);

          for (const extra of remainingRanked) {
            if (chosenSet.size >= actualCount) break;
            chosenSet.add(extra.index);
          }

          const finalSelected = nonOverlapping
            .filter((c) => chosenSet.has(c.index))
            .sort((a, b) => a.startSec - b.startSec);

          let prevEnd = safeOffset;
          for (const sel of finalSelected) {
            const start = Number(Math.max(prevEnd, sel.startSec).toFixed(2));
            const actualDur = Number(Math.min(sel.dur, totalDur - start).toFixed(2));
            if (actualDur >= 4) {
              windows.push({ start, dur: actualDur });
              prevEnd = start + actualDur;
            }
          }
        }
      }
    }

    const mimeType = pickFastClipperMimeType();
    const outMime = mimeType.includes('mp4') ? 'video/mp4' : 'video/webm';
    const frameIntervalMs = 1000 / targetFps;
    const created: MediaAsset[] = [];

    for (let i = 0; i < windows.length; i++) {
      if (signal.aborted) break;

      const win = windows[i];
      onProgress({
        current: i + 1,
        total: windows.length,
        status: `${mode === 'highlights' ? 'Phase 2/2: Extracting highlight' : 'Extracting consecutive clip'} ${
          i + 1
        } of ${windows.length} (${win.start.toFixed(0)}s – ${(win.start + win.dur).toFixed(0)}s)...`,
      });

      await seekToTimeSafe(video, win.start, 6000);
      if (signal.aborted) break;

      // Paint initial frame immediately so stream is populated from millisecond 0
      ctx.drawImage(video, 0, 0, outW, outH);

      let thumbnailUrl: string | undefined;
      if (thumbCtx) {
        thumbCtx.drawImage(video, 0, 0, thumbCanvas.width, thumbCanvas.height);
        thumbnailUrl = thumbCanvas.toDataURL('image/jpeg', 0.68);
      }

      const stream = canvas.captureStream(targetFps);
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: targetBitrate })
        : new MediaRecorder(stream, { videoBitsPerSecond: targetBitrate });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      const clipDone = new Promise<Blob>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(fallbackTimer);
          const blob = new Blob(chunks, { type: outMime });
          chunks.length = 0;
          resolve(blob);
        };
        const fallbackTimer = window.setTimeout(finish, win.dur * 1000 + 5000);
        recorder.onstop = finish;
        recorder.onerror = finish;
      });

      let rafId = 0;
      let lastDrawMs = 0;
      let recordingActive = true;

      const drawFrame = (nowMs: number) => {
        if (!recordingActive) return;
        if (nowMs - lastDrawMs >= frameIntervalMs * 0.85) {
          lastDrawMs = nowMs;
          if (!video.paused && !video.ended && video.readyState >= 2) {
            ctx.drawImage(video, 0, 0, outW, outH);
          }
        }
        if (recordingActive && recorder.state === 'recording') {
          rafId = requestAnimationFrame(drawFrame);
        }
      };

      recorder.start(350);
      await video.play().catch(() => {});
      rafId = requestAnimationFrame(drawFrame);

      await new Promise<void>((resolve) => {
        const stopAtMs = win.dur * 1000;
        const t0 = performance.now();
        const checkTimer = window.setInterval(() => {
          if (signal.aborted || performance.now() - t0 >= stopAtMs || video.ended) {
            window.clearInterval(checkTimer);
            resolve();
          }
        }, 100);
      });

      recordingActive = false;
      video.pause();
      cancelAnimationFrame(rafId);

      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        // Ignore stop race
      }

      const clipBlob = await clipDone;
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;

      // Always release CanvasCaptureMediaStreamTrack GPU framebuffers immediately!
      stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });

      if (clipBlob.size > 0) {
        const id = `lclip-${Date.now()}-${i + 1}-${Math.random().toString(36).slice(2, 6)}`;
        let savedToIdb = false;
        try {
          await saveMediaBlob(id, clipBlob);
          savedToIdb = true;
        } catch {
          // Device quota full: keep playable in-memory Object URL without crashing!
          savedToIdb = false;
        }
        const clipUrl = URL.createObjectURL(clipBlob);

        const asset: MediaAsset = {
          id,
          name: `${cleanFolder} #${i + 1}`,
          type: 'video',
          source: 'clipper',
          url: clipUrl,
          mimeType: outMime,
          durationSec: win.dur,
          width: outW,
          height: outH,
          thumbnailUrl,
          folderName: cleanFolder,
          liked: false,
          savedInVault: savedToIdb,
          createdAt: Date.now(),
        };

        created.push(asset);
        onClipCreated(asset);
      }

      // Brief yield between clips so mobile browser GC & IndexedDB transactions drain cleanly
      await sleep(120);
    }

    onProgress({
      current: created.length,
      total: windows.length,
      status: signal.aborted
        ? `Stopped early. Saved ${created.length} clips under "${cleanFolder}".`
        : `Done! Extracted ${created.length} crisp clips under "${cleanFolder}".`,
    });

    return created;
  } finally {
    canvas.width = 1;
    canvas.height = 1;
    thumbCanvas.width = 1;
    thumbCanvas.height = 1;
    analysisCanvas.width = 1;
    analysisCanvas.height = 1;
    disposeVideoElement(video);
    URL.revokeObjectURL(sourceUrl);
  }
}

/**
 * Free browser-native Photo-to-Motion clip generator (no paid API required).
 */
export async function createMotionClipFromImage(params: {
  imageUrl: string;
  clipName: string;
  folderName: string;
  durationSec: number;
  aspectRatio: '9:16' | '16:9';
  motion: 'zoom-in' | 'pan-left' | 'handheld';
}): Promise<MediaAsset> {
  const { imageUrl, clipName, folderName, durationSec, aspectRatio, motion } = params;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = imageUrl;

  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Could not load photo for animation.'));
  });

  const w = aspectRatio === '9:16' ? 720 : 1280;
  const h = aspectRatio === '9:16' ? 1280 : 720;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas unavailable.');

  const stream = canvas.captureStream(24);
  const recorder = new MediaRecorder(stream, {
    mimeType: MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : 'video/webm',
    videoBitsPerSecond: 3_000_000,
  });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const done = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      const b = new Blob(chunks, { type: 'video/webm' });
      chunks.length = 0;
      resolve(b);
    };
  });

  const startMs = performance.now();
  const totalMs = durationSec * 1000;
  let rafId = 0;

  const draw = () => {
    const elapsed = performance.now() - startMs;
    const p = Math.min(1, elapsed / totalMs);

    let scale = 1.06;
    let ox = 0;
    let oy = 0;
    if (motion === 'zoom-in') {
      scale = 1.02 + p * 0.18;
    } else if (motion === 'pan-left') {
      scale = 1.16;
      ox = (0.5 - p) * w * 0.1;
    } else {
      scale = 1.1;
      ox = Math.sin(p * Math.PI * 4) * w * 0.015;
      oy = Math.cos(p * Math.PI * 3) * h * 0.012;
    }

    const baseScale = Math.max(w / (img.naturalWidth || w), h / (img.naturalHeight || h)) * scale;
    const dw = (img.naturalWidth || w) * baseScale;
    const dh = (img.naturalHeight || h) * baseScale;

    ctx.fillStyle = '#090B0E';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, (w - dw) * 0.5 + ox, (h - dh) * 0.5 + oy, dw, dh);

    if (elapsed < totalMs) {
      rafId = requestAnimationFrame(draw);
    } else if (recorder.state !== 'inactive') {
      recorder.stop();
    }
  };

  recorder.start(250);
  draw();
  const blob = await done;
  cancelAnimationFrame(rafId);
  stream.getTracks().forEach((t) => {
    try {
      t.stop();
    } catch {
      // ignore
    }
  });
  canvas.width = 1;
  canvas.height = 1;

  const id = `motion-${Date.now()}`;
  let saved = false;
  try {
    await saveMediaBlob(id, blob);
    saved = true;
  } catch {
    saved = false;
  }
  return {
    id,
    name: clipName.trim() || 'Motion Photo Clip',
    type: 'video',
    source: 'clipper',
    url: URL.createObjectURL(blob),
    mimeType: 'video/webm',
    durationSec,
    width: w,
    height: h,
    thumbnailUrl: imageUrl.startsWith('data:') ? imageUrl : undefined,
    folderName: folderName.trim() || 'Animated Clips',
    liked: false,
    savedInVault: saved,
    createdAt: Date.now(),
  };
}
