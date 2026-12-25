import { BeatGrid, LyricAnimation, LyricCue, SongHighlightSection } from '../types/studio';

export interface LiveAudioSpectrum {
  bass: number; // 0..1
  mid: number; // 0..1
  high: number; // 0..1
  energy: number; // 0..1
  bins: Uint8Array;
}

/**
 * Generates a real 24-second 124 BPM nocturnal synth-groove WAV Blob in memory
 * so the studio opens with playable music, waveform peaks, risers, and beat drops.
 */
export function generateStarterBeatWav(bpm = 124, durationSec = 24): Blob {
  const sampleRate = 22050;
  const totalSamples = Math.floor(sampleRate * durationSec);
  const samples = new Float32Array(totalSamples);
  const beatSec = 60 / bpm;

  const bassNotes = [55, 55, 65.41, 73.42, 49, 49, 65.41, 82.41];
  const padChords = [
    [220, 261.63, 329.63],
    [174.61, 220, 261.63],
    [196, 246.94, 293.66],
    [164.81, 196, 246.94],
  ];

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const beatFloat = t / beatSec;
    const beatIndex = Math.floor(beatFloat);
    const beatFrac = beatFloat - beatIndex;
    const barIndex = Math.floor(beatIndex / 4);

    // Riser buildup before beat 16 (approx 7.7s) and beat 32 (approx 15.5s)
    const isRiser = (beatIndex >= 12 && beatIndex < 16) || (beatIndex >= 28 && beatIndex < 32);
    const kickEnv = isRiser ? Math.exp(-beatFrac * 18) * 0.45 : Math.exp(-beatFrac * 14);
    const kickFreq = 45 + 120 * Math.exp(-beatFrac * 28);
    const kick = Math.sin(2 * Math.PI * kickFreq * (beatFrac * beatSec)) * kickEnv * 0.55;

    const isSnare = beatIndex % 2 === 1;
    const snareEnv = isSnare ? Math.exp(-beatFrac * 18) : 0;
    const noise = Math.sin(i * 12.9898) * 43758.5453;
    const white = (noise - Math.floor(noise)) * 2 - 1;
    const snare = white * snareEnv * 0.28;

    const hatFrac = (beatFloat * (isRiser ? 4 : 2)) % 1;
    const hatEnv = Math.exp(-hatFrac * 35);
    const hat = white * hatEnv * (isRiser ? 0.18 : 0.1);

    const bassFreq = bassNotes[beatIndex % bassNotes.length];
    const bassEnv = Math.min(1, beatFrac * 10) * Math.exp(-beatFrac * 2.2);
    const bass = Math.sin(2 * Math.PI * bassFreq * t) * bassEnv * (isRiser ? 0.12 : 0.36);

    const chord = padChords[barIndex % padChords.length];
    let pad = 0;
    for (const freq of chord) {
      pad += Math.sin(2 * Math.PI * freq * t + Math.sin(t * 2.1) * 0.25);
    }
    pad = (pad / chord.length) * 0.14 * (0.7 + 0.3 * Math.sin(t * 1.4));

    const dropBoost = beatIndex >= 16 && beatIndex < 28 ? 1.15 : beatIndex >= 32 ? 1.18 : 0.9;
    samples[i] = Math.max(-0.95, Math.min(0.95, (kick + snare + hat + bass + pad) * dropBoost));
  }

  return encodeWavFromFloat32(samples, sampleRate);
}

export function encodeWavFromFloat32(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Downsamples any song URL to a crisp 16kHz (or 12kHz >180s) mono WAV base64 payload
 * AND computes two DSP vocal-ground-truth signals:
 *  1. `vocalPhrases`: discrete active singing/speech windows split on local valleys
 *  2. `vocalOnsetsSec`: high-resolution (50ms) vocal-band attack/syllable onset peaks
 */
export async function downsampleAudioUrlTo16kMonoWavBase64(
  url: string,
  maxSec = 280
): Promise<{
  base64: string;
  mimeType: string;
  vocalPhrases: Array<{ startSec: number; endSec: number }>;
  vocalOnsetsSec: number[];
  vocalEnvelope: number[];
}> {
  const res = await fetch(url);
  const arr = await res.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(arr);
    const duration = Math.min(maxSec, decoded.duration);
    const targetRate = duration > 180 ? 12000 : 16000;

    // 1. Render crisp mono mix
    const offline = new OfflineAudioContext(1, Math.ceil(duration * targetRate), targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0, 0, duration);
    const rendered = await offline.startRendering();
    const samples = rendered.getChannelData(0);

    // 2. Render isolated mid-vocal band (300Hz - 3000Hz)
    const vocalOffline = new OfflineAudioContext(1, Math.ceil(duration * targetRate), targetRate);
    const vSrc = vocalOffline.createBufferSource();
    vSrc.buffer = decoded;
    const hp = vocalOffline.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 300;
    const lp = vocalOffline.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3000;
    vSrc.connect(hp);
    hp.connect(lp);
    lp.connect(vocalOffline.destination);
    vSrc.start(0, 0, duration);
    const vocalRendered = await vocalOffline.startRendering();
    const vSamples = vocalRendered.getChannelData(0);

    // Build a vocal-clarity mix for Gemini audio input so heavy 808/kick bass does not mask vocals
    const clarityMix = new Float32Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      const blended = samples[i] * 0.42 + vSamples[i] * 0.92;
      clarityMix[i] = Math.max(-0.96, Math.min(0.96, blended));
    }

    const frameDur = 0.05; // 50ms resolution
    const frameSamples = Math.floor(targetRate * frameDur);
    const vRms: number[] = [];
    const mixRms: number[] = [];
    for (let i = 0; i + frameSamples <= vSamples.length; i += frameSamples) {
      let vSum = 0;
      let mSum = 0;
      for (let j = 0; j < frameSamples; j++) {
        const vs = vSamples[i + j];
        const ms = samples[i + j];
        vSum += vs * vs;
        mSum += ms * ms;
      }
      vRms.push(Math.sqrt(vSum / frameSamples));
      mixRms.push(Math.sqrt(mSum / frameSamples));
    }

    // Score each 50ms frame by vocal energy + vocal dominance over sub-bass/mix
    const vocalScore = vRms.map((v, idx) => {
      const ratio = v / Math.max(0.008, mixRms[idx]);
      return v * (0.55 + Math.min(1.4, ratio));
    });

    const sortedScore = [...vocalScore].sort((a, b) => a - b);
    const p25 = sortedScore[Math.floor(sortedScore.length * 0.25)] || 0.006;
    const p55 = sortedScore[Math.floor(sortedScore.length * 0.55)] || 0.022;
    const p95 = sortedScore[Math.floor(sortedScore.length * 0.95)] || 0.08;
    const activeThresh = Math.max(0.01, Math.min(p55 * 0.78, p25 * 2.2));

    // Normalized 100ms vocal envelope (0..100) for server-side edge snapping & instrumental gap detection
    const vocalEnvelope: number[] = [];
    const envPeak = Math.max(0.015, p95);
    for (let i = 0; i < vocalScore.length; i += 2) {
      const val =
        i + 1 < vocalScore.length ? (vocalScore[i] + vocalScore[i + 1]) * 0.5 : vocalScore[i];
      vocalEnvelope.push(Math.min(100, Math.round((val / envPeak) * 100)));
    }

    // Detect sharp vocal phrase/syllable onset attacks (50ms flux)
    const vocalOnsetsSec: number[] = [];
    let lastOnset = -0.32;
    for (let i = 3; i < vRms.length - 2; i++) {
      const prevAvg = (vRms[i - 3] + vRms[i - 2] + vRms[i - 1]) / 3;
      const cur = (vRms[i] + vRms[i + 1]) / 2;
      const t = i * frameDur;
      if (
        cur > activeThresh * 0.8 &&
        cur > prevAvg * 1.44 &&
        vRms[i] >= vRms[i - 1] &&
        t - lastOnset >= 0.32
      ) {
        vocalOnsetsSec.push(Number(t.toFixed(2)));
        lastOnset = t;
      }
    }

    // Extract active phrases, splitting long continuous passages (>7.5s) at local energy valleys
    const rawPhrases: Array<{ startSec: number; endSec: number }> = [];
    let phraseStartIdx: number | null = null;
    for (let i = 0; i < vocalScore.length; i++) {
      if (vocalScore[i] >= activeThresh) {
        if (phraseStartIdx === null) phraseStartIdx = i;
      } else if (phraseStartIdx !== null) {
        const startSec = phraseStartIdx * frameDur;
        const endSec = i * frameDur;
        if (endSec - startSec >= 0.3) {
          rawPhrases.push({
            startSec: Number(startSec.toFixed(2)),
            endSec: Number(endSec.toFixed(2)),
          });
        }
        phraseStartIdx = null;
      }
    }
    if (phraseStartIdx !== null) {
      const startSec = phraseStartIdx * frameDur;
      if (duration - startSec >= 0.3) {
        rawPhrases.push({
          startSec: Number(startSec.toFixed(2)),
          endSec: Number(duration.toFixed(2)),
        });
      }
    }

    // Merge micro-pauses < 0.2s, then split any oversized region > 7.5s at its lowest energy valley
    const merged: Array<{ startSec: number; endSec: number }> = [];
    for (const p of rawPhrases) {
      const prev = merged[merged.length - 1];
      if (prev && p.startSec - prev.endSec <= 0.2 && p.endSec - prev.startSec <= 7.5) {
        prev.endSec = p.endSec;
      } else {
        merged.push({ ...p });
      }
    }

    const vocalPhrases: Array<{ startSec: number; endSec: number }> = [];
    for (const seg of merged) {
      if (seg.endSec - seg.startSec <= 8.0) {
        vocalPhrases.push(seg);
        continue;
      }
      // Split long vocal passages cleanly at lowest-energy frame near every ~4.5s
      let cursor = seg.startSec;
      while (seg.endSec - cursor > 6.5) {
        const targetMid = cursor + 4.5;
        const searchStartIdx = Math.max(0, Math.floor((targetMid - 1.5) / frameDur));
        const searchEndIdx = Math.min(
          vocalScore.length - 1,
          Math.floor((targetMid + 1.5) / frameDur)
        );
        let minIdx = searchStartIdx;
        for (let k = searchStartIdx; k <= searchEndIdx; k++) {
          if (vocalScore[k] < vocalScore[minIdx]) minIdx = k;
        }
        const splitAt = Number((minIdx * frameDur).toFixed(2));
        if (splitAt - cursor >= 1.2) {
          vocalPhrases.push({ startSec: Number(cursor.toFixed(2)), endSec: splitAt });
          cursor = splitAt;
        } else {
          break;
        }
      }
      if (seg.endSec - cursor >= 0.35) {
        vocalPhrases.push({ startSec: Number(cursor.toFixed(2)), endSec: seg.endSec });
      }
    }

    const wavBlob = encodeWavFromFloat32(clarityMix, targetRate);

    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Failed to encode resampled audio.'));
      reader.readAsDataURL(wavBlob);
    });
    const comma = dataUrl.indexOf(',');
    return {
      base64: comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl,
      mimeType: 'audio/wav',
      vocalPhrases,
      vocalOnsetsSec,
      vocalEnvelope,
    };
  } finally {
    await ctx.close();
  }
}

/**
 * Deeply analyzes an uploaded song for BPM, regular beat grid, drops, risers,
 * and groovy highlight sections.
 */
export async function analyzeAudioUrl(url: string): Promise<BeatGrid> {
  const response = await fetch(url);
  const arrayBuffer = await response.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const channel = audioBuffer.getChannelData(0);
    const sampleRate = audioBuffer.sampleRate;
    const durationSec = audioBuffer.duration;

    // 1. Waveform peaks (160 bars)
    const numPeaks = 160;
    const blockSize = Math.max(1, Math.floor(channel.length / numPeaks));
    const waveformPeaks: number[] = [];
    for (let i = 0; i < numPeaks; i++) {
      let peak = 0;
      const start = i * blockSize;
      const end = Math.min(channel.length, start + blockSize);
      for (let j = start; j < end; j += 4) {
        const val = Math.abs(channel[j]);
        if (val > peak) peak = val;
      }
      waveformPeaks.push(Number(peak.toFixed(3)));
    }

    // 2. Energy-flux onset detection in 25ms windows
    const winSamples = Math.floor(sampleRate * 0.025);
    const energies: number[] = [];
    for (let i = 0; i + winSamples < channel.length; i += winSamples) {
      let sum = 0;
      for (let j = 0; j < winSamples; j += 2) {
        sum += channel[i + j] * channel[i + j];
      }
      energies.push(Math.sqrt(sum / (winSamples / 2)));
    }

    const maxEnergy = Math.max(0.001, ...energies);
    const normEnergies = energies.map((e) => e / maxEnergy);

    const onsetsSec: number[] = [];
    const localRadius = 10;
    let lastOnset = -0.28;
    for (let i = localRadius; i < energies.length - localRadius; i++) {
      let localAvg = 0;
      for (let k = -localRadius; k <= localRadius; k++) {
        localAvg += energies[i + k];
      }
      localAvg /= localRadius * 2 + 1;
      const t = i * 0.025;
      if (
        energies[i] > localAvg * 1.45 &&
        energies[i] > energies[i - 1] &&
        energies[i] >= energies[i + 1] &&
        t - lastOnset >= 0.28
      ) {
        onsetsSec.push(t);
        lastOnset = t;
      }
    }

    // 3. Estimate BPM from median inter-onset interval
    let bpm = 120;
    if (onsetsSec.length >= 4) {
      const diffs: number[] = [];
      for (let i = 1; i < onsetsSec.length; i++) {
        const d = onsetsSec[i] - onsetsSec[i - 1];
        if (d >= 0.28 && d <= 1.1) diffs.push(d);
      }
      if (diffs.length > 0) {
        diffs.sort((a, b) => a - b);
        const median = diffs[Math.floor(diffs.length / 2)];
        let candidate = 60 / median;
        while (candidate < 78) candidate *= 2;
        while (candidate > 168) candidate /= 2;
        bpm = Math.round(candidate);
      }
    }

    // 4. Regular beat grid anchored to strongest initial transient
    const beatInterval = 60 / bpm;
    const anchor = onsetsSec[0] ? onsetsSec[0] % beatInterval : 0;
    const beatsSec: number[] = [];
    for (let t = anchor; t < durationSec; t += beatInterval) {
      beatsSec.push(Number(t.toFixed(3)));
    }

    // 5. Identify drops (sudden energy jumps) & risers (building slopes before drops)
    const dropsSec: number[] = [];
    const risersSec: number[] = [];
    const window4s = Math.round(4 / 0.025);

    for (let i = window4s; i < normEnergies.length - 8; i += 4) {
      let prevAvg = 0;
      for (let k = i - window4s; k < i; k++) prevAvg += normEnergies[k];
      prevAvg /= window4s;

      let nextAvg = 0;
      for (let k = i; k < Math.min(normEnergies.length, i + 40); k++) nextAvg += normEnergies[k];
      nextAvg /= Math.min(40, normEnergies.length - i);

      const t = i * 0.025;
      if (nextAvg > prevAvg * 1.32 && nextAvg > 0.45 && dropsSec.every((d) => Math.abs(d - t) > 5)) {
        const snapped = beatsSec.reduce(
          (prev, curr) => (Math.abs(curr - t) < Math.abs(prev - t) ? curr : prev),
          t
        );
        dropsSec.push(Number(snapped.toFixed(2)));
        const riserStart = Math.max(0, snapped - 3.5);
        risersSec.push(Number(riserStart.toFixed(2)));
      }
    }

    // Ensure at least top-energy peak moments are captured if song is steady dynamics
    if (dropsSec.length === 0) {
      const sorted = normEnergies
        .map((e, idx) => ({ e, idx }))
        .sort((a, b) => b.e - a.e);
      for (const item of sorted) {
        const t = item.idx * 0.025;
        if (t < 2 || t > durationSec - 2) continue;
        if (dropsSec.every((d) => Math.abs(d - t) > 6)) {
          const snapped = beatsSec.reduce(
            (prev, curr) => (Math.abs(curr - t) < Math.abs(prev - t) ? curr : prev),
            t
          );
          dropsSec.push(Number(snapped.toFixed(2)));
        }
        if (dropsSec.length >= 4) break;
      }
    }
    dropsSec.sort((a, b) => a - b);

    // 6. Segment song into Highlights (Chorus/Drops, Groovy Pockets, Risers)
    const highlights: SongHighlightSection[] = [];
    const chunkSec = Math.min(20, Math.max(8, durationSec / 5));
    for (let start = 0; start < durationSec - 4; start += chunkSec * 0.75) {
      const end = Math.min(durationSec, start + chunkSec);
      const sIdx = Math.floor(start / 0.025);
      const eIdx = Math.min(normEnergies.length, Math.ceil(end / 0.025));
      let sumE = 0;
      for (let k = sIdx; k < eIdx; k++) sumE += normEnergies[k];
      const avgE = sumE / Math.max(1, eIdx - sIdx);

      const hasDrop = dropsSec.some((d) => d >= start && d <= end);
      const hasRiser = risersSec.some((r) => r >= start && r <= end);
      const kind: SongHighlightSection['kind'] = hasDrop
        ? 'drop'
        : hasRiser
        ? 'riser'
        : avgE > 0.55
        ? 'chorus'
        : avgE > 0.35
        ? 'groovy'
        : 'verse';

      const labelMap: Record<SongHighlightSection['kind'], string> = {
        drop: 'Drop Peak',
        riser: 'Riser Build',
        chorus: 'Chorus Hook',
        groovy: 'Groove Pocket',
        verse: 'Verse Flow',
      };

      highlights.push({
        id: `hl-${highlights.length + 1}`,
        kind,
        label: labelMap[kind],
        startSec: Number(start.toFixed(2)),
        endSec: Number(end.toFixed(2)),
        energy: Number(avgE.toFixed(2)),
      });
    }

    return {
      bpm,
      durationSec: Number(durationSec.toFixed(2)),
      beatsSec,
      dropsSec,
      risersSec,
      waveformPeaks,
      highlights,
    };
  } finally {
    await ctx.close();
  }
}

export async function sampleVideoKeyframes(
  videoUrl: string,
  maxFrames = 6
): Promise<{ keyframes: string[]; durationSec: number }> {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.crossOrigin = 'anonymous';
  video.src = videoUrl;
  const canvas = document.createElement('canvas');

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('Timed out reading reference video.')), 12000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Could not decode reference video metadata.'));
      };
    });

    const durationSec = Math.max(1, video.duration || 10);
    const scale = 280 / Math.max(1, video.videoWidth || 280);
    canvas.width = Math.max(160, Math.round((video.videoWidth || 360) * scale));
    canvas.height = Math.max(160, Math.round((video.videoHeight || 640) * scale));
    const ctx = canvas.getContext('2d');
    const keyframes: string[] = [];

    for (let i = 0; i < maxFrames; i++) {
      const targetTime = Math.min(durationSec - 0.1, ((i + 0.5) / maxFrames) * durationSec);
      await new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(t);
          video.removeEventListener('seeked', done);
          resolve();
        };
        const t = window.setTimeout(done, 3000);
        video.addEventListener('seeked', done);
        video.currentTime = Math.max(0, targetTime);
      });
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        keyframes.push(canvas.toDataURL('image/jpeg', 0.7));
      }
    }

    return { keyframes, durationSec };
  } finally {
    canvas.width = 1;
    canvas.height = 1;
    try {
      video.pause();
      video.onloadedmetadata = null;
      video.onerror = null;
      video.removeAttribute('src');
      video.load();
    } catch {
      // ignore
    }
  }
}

/**
 * Parses LRC [mm:ss.xx] or plain text lyrics into LyricCues.
 */
export function parseLyricsToCues(
  rawText: string,
  durationSec: number,
  animation: LyricAnimation = 'karaoke-glow'
): LyricCue[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  const hasAnyTimestamp = lines.some((l) => /^\[\d{1,2}:\d{2}(?:[.:]\d+)?\]/.test(l));
  const cues: LyricCue[] = [];
  const leadIn = Math.min(1.5, durationSec * 0.04);
  const usableDur = Math.max(4, durationSec - leadIn - 0.6);

  if (hasAnyTimestamp) {
    lines.forEach((line, idx) => {
      const tsMatch = line.match(/^\[(\d{1,2}):(\d{2}(?:[.:]\d+)?)\]\s*(.+)$/);
      if (tsMatch) {
        const mins = Number(tsMatch[1]);
        const secs = Number(tsMatch[2].replace(':', '.'));
        const startSec = Number(Math.min(durationSec - 0.4, mins * 60 + secs).toFixed(2));
        cues.push({
          id: `lyr-${Date.now()}-${idx}`,
          startSec,
          endSec: Number(Math.min(durationSec, startSec + 3.2).toFixed(2)),
          text: tsMatch[3].trim(),
          animation,
        });
      }
    });

    for (let i = 0; i < cues.length - 1; i++) {
      cues[i].endSec = Number(
        Math.max(cues[i].startSec + 0.4, Math.min(cues[i].startSec + 5.5, cues[i + 1].startSec - 0.08)).toFixed(2)
      );
    }
    if (cues.length > 0) {
      const last = cues[cues.length - 1];
      last.endSec = Number(Math.min(durationSec, Math.max(last.startSec + 1.5, durationSec - 0.3)).toFixed(2));
    }
    return cues;
  }

  // Distribute un-timestamped lyrics proportionally by character weight across the full song
  const weights = lines.map((l) => Math.max(8, l.length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  let cursor = leadIn;

  lines.forEach((line, idx) => {
    const share = (weights[idx] / totalWeight) * usableDur;
    const startSec = Number(cursor.toFixed(2));
    const endSec = Number(Math.min(durationSec - 0.2, startSec + Math.max(0.9, share - 0.12)).toFixed(2));
    cues.push({
      id: `lyr-${Date.now()}-${idx}`,
      startSec,
      endSec,
      text: line,
      animation,
    });
    cursor += share;
  });

  return cues;
}

function normalizeCueCompareText(line: string): string {
  return line
    .replace(/^\[\d{1,2}:\d{2}(?:[.:]\d+)?\]\s*/, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Reconciles edited raw lyrics text against existing LyricCues in real time:
 * - Deleted lines are removed immediately and lines below shift earlier while keeping their time spans.
 * - Lines replaced with noticeably different length resize cleanly and ripple lines below.
 * - Inserted lines receive non-overlapping interpolated slots and shift lines below without squishing spans.
 * - All intact lines strictly BEFORE the earliest edited/deleted/inserted line remain locked safe.
 */
export function reconcileLyricsTextWithCues(
  rawText: string,
  existingCues: LyricCue[],
  durationSec: number,
  animation: LyricAnimation = 'karaoke-glow',
  options?: { lockPrefixBeforeEdit?: boolean }
): LyricCue[] {
  const safeDur = Math.max(2, durationSec || 24);
  const rawLines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (rawLines.length === 0) return [];

  const hasAnyTimestamp = rawLines.some((l) => /^\[\d{1,2}:\d{2}(?:[.:]\d+)?\]/.test(l));
  if (hasAnyTimestamp) {
    const parsedLrc = parseLyricsToCues(rawText, safeDur, animation);
    const lockMap = new Map<string, boolean>();
    for (const c of existingCues) {
      if (c.lockedManual) {
        lockMap.set(`${normalizeCueCompareText(c.text)}@${c.startSec.toFixed(1)}`, true);
      }
    }
    return parsedLrc.map((c) => ({
      ...c,
      lockedManual:
        lockMap.get(`${normalizeCueCompareText(c.text)}@${c.startSec.toFixed(1)}`) || false,
    }));
  }

  if (existingCues.length === 0) {
    return parseLyricsToCues(rawText, safeDur, animation);
  }

  const oldNorms = existingCues.map((c) => normalizeCueCompareText(c.text));
  const newNorms = rawLines.map((l) => normalizeCueCompareText(l));
  const m = oldNorms.length;
  const n = newNorms.length;

  // Classic LCS DP table to anchor unchanged lines accurately even across insertions/deletions
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] =
        oldNorms[i] === newNorms[j]
          ? dp[i + 1][j + 1] + 1
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const anchors: Array<{ oldIdx: number; newIdx: number }> = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (oldNorms[i] === newNorms[j]) {
      anchors.push({ oldIdx: i, newIdx: j });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i++;
    } else {
      j++;
    }
  }

  // If 0 lines matched AND line count shifted significantly (wholesale new song lyrics pasted),
  // compute fresh clean proportional timings instead of dragging stale timings from unrelated lyrics.
  if (anchors.length === 0 && (Math.abs(m - n) > 2 || m < 2)) {
    return parseLyricsToCues(rawText, safeDur, animation);
  }

  // Identify the first index in rawLines where a deletion, insertion, or text edit occurred
  let firstChangeNewIdx = n;
  let expectedOld = 0;
  let expectedNew = 0;
  for (const a of anchors) {
    if (a.oldIdx !== expectedOld || a.newIdx !== expectedNew) {
      firstChangeNewIdx = expectedNew;
      break;
    }
    expectedOld++;
    expectedNew++;
  }
  if (firstChangeNewIdx === n && (expectedOld < m || expectedNew < n)) {
    firstChangeNewIdx = expectedNew;
  }

  const lockPrefix = options?.lockPrefixBeforeEdit ?? true;
  const result: LyricCue[] = [];
  let prevOld = -1;
  let prevNew = -1;
  let cumulativeShift = 0;
  const sentinels = [...anchors, { oldIdx: m, newIdx: n }];
  const nowStamp = Date.now();

  for (const anchor of sentinels) {
    const oldGapCount = anchor.oldIdx - prevOld - 1;
    const newGapCount = anchor.newIdx - prevNew - 1;

    if (newGapCount > 0) {
      const pairedCount = Math.min(oldGapCount, newGapCount);
      let gapDurationChanged = newGapCount !== oldGapCount;

      for (let k = 0; k < pairedCount; k++) {
        const oldCue = existingCues[prevOld + 1 + k];
        const newIdx = prevNew + 1 + k;
        const origSpan = Math.max(0.35, oldCue.endSec - oldCue.startSec);
        let span = origSpan;

        if (!oldCue.lockedManual) {
          const oldLen = normalizeCueCompareText(oldCue.text).length;
          const newLen = normalizeCueCompareText(rawLines[newIdx]).length;
          const ratio = newLen / Math.max(1, oldLen);
          if (Math.abs(newLen - oldLen) >= 8 && (ratio <= 0.65 || ratio >= 1.5)) {
            const clampedRatio = Math.max(0.4, Math.min(2.2, ratio));
            span = Number(Math.max(0.9, Math.min(5.5, origSpan * clampedRatio)).toFixed(2));
            if (Math.abs(span - origSpan) >= 0.05) {
              gapDurationChanged = true;
            }
          }
        }

        let s = Number(Math.max(0, Math.min(safeDur - 0.4, oldCue.startSec + cumulativeShift)).toFixed(2));
        const prevOut = result.length > 0 ? result[result.length - 1] : null;
        if (prevOut && s < prevOut.endSec + 0.05) {
          s = Number(Math.min(safeDur - 0.4, prevOut.endSec + 0.1).toFixed(2));
        }
        const e = Number(Math.min(safeDur, Math.max(s + 0.35, s + span)).toFixed(2));

        result.push({
          ...oldCue,
          text: rawLines[newIdx],
          startSec: s,
          endSec: e,
          animation,
          lockedManual: Boolean(oldCue.lockedManual),
        });
      }

      const extraCount = newGapCount - pairedCount;
      if (extraCount > 0) {
        gapDurationChanged = true;
        let cursor =
          result.length > 0
            ? result[result.length - 1].endSec + 0.1
            : prevOld >= 0
            ? existingCues[prevOld].endSec + cumulativeShift + 0.1
            : Math.min(1.2, safeDur * 0.04);

        const nextAnchorCue = anchor.oldIdx < m ? existingCues[anchor.oldIdx] : null;
        const existingSpace = nextAnchorCue
          ? nextAnchorCue.startSec + cumulativeShift - cursor - 0.08
          : -1;

        for (let k = 0; k < extraCount; k++) {
          const newIdx = prevNew + 1 + pairedCount + k;
          const textLen = normalizeCueCompareText(rawLines[newIdx]).length;
          const idealDur = Math.max(1.1, Math.min(3.8, 0.75 + textLen * 0.065));
          const slotDur =
            existingSpace >= 1.0 * extraCount
              ? Number(Math.min(idealDur, existingSpace / extraCount - 0.08).toFixed(2))
              : Number(idealDur.toFixed(2));
          const s = Number(Math.max(0, Math.min(safeDur - 0.4, cursor)).toFixed(2));
          const e = Number(Math.min(safeDur, Math.max(s + 0.45, s + slotDur)).toFixed(2));
          result.push({
            id: `lyr-${nowStamp}-${newIdx}`,
            startSec: s,
            endSec: e,
            text: rawLines[newIdx],
            animation,
            lockedManual: false,
          });
          cursor = e + 0.1;
        }
      }

      if (anchor.oldIdx < m && result.length > 0) {
        const oldAnchor = existingCues[anchor.oldIdx];
        const lastOut = result[result.length - 1];
        if (oldGapCount > 0 && gapDurationChanged) {
          const lastOldInGap = existingCues[anchor.oldIdx - 1];
          const gapAfterOldBlock = Math.max(0, oldAnchor.startSec - lastOldInGap.endSec);
          const targetStart =
            gapAfterOldBlock > 0.6
              ? Number((lastOut.endSec + gapAfterOldBlock).toFixed(2))
              : Number((lastOut.endSec + 0.1).toFixed(2));
          cumulativeShift = Number((targetStart - oldAnchor.startSec).toFixed(2));
        } else if (oldGapCount === 0 && lastOut.endSec + 0.08 > oldAnchor.startSec + cumulativeShift) {
          const targetStart = Number((lastOut.endSec + 0.1).toFixed(2));
          cumulativeShift = Number((targetStart - oldAnchor.startSec).toFixed(2));
        }
      }
    } else if (oldGapCount > 0 && anchor.oldIdx < m) {
      // Pure deletion: shift remaining lines below earlier to close removed slot while preserving spans
      const oldAnchor = existingCues[anchor.oldIdx];
      const firstDeleted = existingCues[prevOld + 1];
      const lastDeleted = existingCues[anchor.oldIdx - 1];
      const gapAfterDeleted = Math.max(0, oldAnchor.startSec - lastDeleted.endSec);
      const lastKept = result.length > 0 ? result[result.length - 1] : null;
      const baseAnchor = lastKept
        ? Number((lastKept.endSec + 0.1).toFixed(2))
        : firstDeleted.startSec;
      const targetStart =
        gapAfterDeleted > 0.6
          ? Number((baseAnchor + (gapAfterDeleted - 0.1)).toFixed(2))
          : baseAnchor;
      cumulativeShift = Number((targetStart - oldAnchor.startSec).toFixed(2));
    }

    if (anchor.oldIdx < m && anchor.newIdx < n) {
      const matchedCue = existingCues[anchor.oldIdx];
      const origSpan = Math.max(0.35, matchedCue.endSec - matchedCue.startSec);
      const isPrefixBeforeEdit = lockPrefix && anchor.newIdx < firstChangeNewIdx;

      let s = Number(
        Math.max(0, Math.min(safeDur - 0.4, matchedCue.startSec + cumulativeShift)).toFixed(2)
      );
      const prevOut = result.length > 0 ? result[result.length - 1] : null;
      if (prevOut && s < prevOut.endSec + 0.05) {
        s = Number(Math.min(safeDur - 0.4, prevOut.endSec + 0.1).toFixed(2));
      }
      const e = Number(Math.min(safeDur, Math.max(s + 0.35, s + origSpan)).toFixed(2));

      result.push({
        ...matchedCue,
        text: rawLines[anchor.newIdx],
        startSec: s,
        endSec: e,
        animation,
        lockedManual: isPrefixBeforeEdit ? true : Boolean(matchedCue.lockedManual),
      });
    }

    prevOld = anchor.oldIdx;
    prevNew = anchor.newIdx;
  }

  return result;
}

/**
 * Deletes cue[idx] and automatically shifts all lines below earlier to close the removed
 * slot, while maintaining each remaining line's own duration (time span) and relative spacing.
 */
export function deleteCueWithRipple(
  cues: LyricCue[],
  idx: number,
  maxDuration: number,
  options?: { lockPreceding?: boolean }
): LyricCue[] {
  if (idx < 0 || idx >= cues.length) return cues;
  if (cues.length <= 1) return [];

  const durCap = Math.max(1, maxDuration);
  const deleted = cues[idx];
  const lockPreceding = options?.lockPreceding ?? false;

  const before = cues
    .slice(0, idx)
    .map((c) => (lockPreceding ? { ...c, lockedManual: true } : { ...c }));

  if (idx + 1 >= cues.length) {
    return before;
  }

  const afterOrig = cues.slice(idx + 1);
  const firstAfter = afterOrig[0];
  const gapAfterDeleted = Math.max(0, firstAfter.startSec - deleted.endSec);

  const baseAnchor =
    idx > 0 ? Number((before[before.length - 1].endSec + 0.1).toFixed(2)) : deleted.startSec;
  const targetFirstAfterStart =
    gapAfterDeleted > 0.6
      ? Number((baseAnchor + (gapAfterDeleted - 0.1)).toFixed(2))
      : baseAnchor;

  const rippleDelta = Number((targetFirstAfterStart - firstAfter.startSec).toFixed(2));
  const shiftedAfter: LyricCue[] = [];

  for (let i = 0; i < afterOrig.length; i++) {
    const orig = afterOrig[i];
    const origSpan = Math.max(0.35, orig.endSec - orig.startSec);
    let s = Number(Math.max(0, Math.min(durCap - 0.4, orig.startSec + rippleDelta)).toFixed(2));

    const prev =
      shiftedAfter.length > 0 ? shiftedAfter[shiftedAfter.length - 1] : before[before.length - 1];
    if (prev && s < prev.endSec + 0.05) {
      s = Number(Math.min(durCap - 0.4, prev.endSec + 0.1).toFixed(2));
    }

    const e = Number(Math.min(durCap, Math.max(s + 0.35, s + origSpan)).toFixed(2));
    shiftedAfter.push({
      ...orig,
      startSec: s,
      endSec: e,
    });
  }

  return [...before, ...shiftedAfter];
}

export function shiftLyricCues(cues: LyricCue[], deltaSec: number, maxDuration: number): LyricCue[] {
  return cues.map((c) => {
    const startSec = Number(Math.max(0, Math.min(maxDuration - 0.4, c.startSec + deltaSec)).toFixed(2));
    const endSec = Number(Math.max(startSec + 0.35, Math.min(maxDuration, c.endSec + deltaSec)).toFixed(2));
    return { ...c, startSec, endSec };
  });
}

/**
 * Updates cue[idx] to [newStart, newEnd] and optionally chains all later lines:
 * - Immediately sets cue[idx + 1].startSec = newEnd + 0.1s
 * - Shifts every cue[i > idx] by exact offset delta = (newEnd + 0.1) - oldNextStart
 *   so extending/moving line idx by +0.2s shifts every subsequent line +0.2s start & end,
 *   AND preserves each later line's own duration (time span) and relative spacing.
 */
export function applyCueEditWithChain(
  cues: LyricCue[],
  idx: number,
  newStart: number,
  newEnd: number,
  maxDuration: number,
  options: { chainLaterLines: boolean; trimNextOnlyOnOverlap?: boolean }
): LyricCue[] {
  if (!cues[idx]) return cues;
  const durCap = Math.max(1, maxDuration);
  const clampedStart = Number(Math.max(0, Math.min(durCap - 0.4, newStart)).toFixed(2));
  const clampedEnd = Number(Math.min(durCap, Math.max(clampedStart + 0.35, newEnd)).toFixed(2));

  const next = cues.map((c) => ({ ...c }));
  next[idx] = { ...next[idx], startSec: clampedStart, endSec: clampedEnd, lockedManual: true };

  // Keep immediate previous line clean if current start moved earlier into its tail
  if (idx > 0) {
    const prev = next[idx - 1];
    if (clampedStart <= prev.startSec + 0.35) {
      const s = Number(Math.max(0, clampedStart - 0.55).toFixed(2));
      next[idx - 1] = {
        ...prev,
        startSec: s,
        endSec: Number(Math.max(s + 0.35, clampedStart - 0.1).toFixed(2)),
      };
    } else if (clampedStart < prev.endSec + 0.08) {
      next[idx - 1] = {
        ...prev,
        endSec: Number(Math.max(prev.startSec + 0.35, clampedStart - 0.1).toFixed(2)),
      };
    }
  }

  if (idx + 1 < next.length) {
    if (options.chainLaterLines) {
      const oldNextStart = cues[idx + 1].startSec;
      const targetNextStart = Number(Math.min(durCap - 0.4, clampedEnd + 0.1).toFixed(2));
      const chainDelta = Number((targetNextStart - oldNextStart).toFixed(2));

      for (let i = idx + 1; i < next.length; i++) {
        const orig = cues[i];
        const origLen = Math.max(0.35, orig.endSec - orig.startSec);
        let s = Number(Math.max(0, Math.min(durCap - 0.4, orig.startSec + chainDelta)).toFixed(2));
        if (i === idx + 1) {
          s = targetNextStart;
        } else if (s < next[i - 1].endSec + 0.05) {
          s = Number(Math.min(durCap - 0.4, next[i - 1].endSec + 0.1).toFixed(2));
        }
        const e = Number(Math.min(durCap, Math.max(s + 0.35, s + origLen)).toFixed(2));
        next[i] = { ...orig, startSec: s, endSec: e, lockedManual: orig.lockedManual };
      }
    } else if (options.trimNextOnlyOnOverlap && next[idx + 1].startSec < clampedEnd + 0.08) {
      const s = Number(Math.min(durCap - 0.35, clampedEnd + 0.1).toFixed(2));
      const origNextLen = Math.max(0.35, next[idx + 1].endSec - next[idx + 1].startSec);
      next[idx + 1] = {
        ...next[idx + 1],
        startSec: s,
        endSec: Number(Math.min(durCap, Math.max(s + 0.35, s + origNextLen)).toFixed(2)),
      };
    }
  }

  return next;
}

export function readSpectrumBands(
  analyser: AnalyserNode | null,
  binsBuffer: Uint8Array<ArrayBuffer>,
  out: LiveAudioSpectrum
): LiveAudioSpectrum {
  if (!analyser) {
    out.bass = 0;
    out.mid = 0;
    out.high = 0;
    out.energy = 0;
    return out;
  }

  analyser.getByteFrequencyData(binsBuffer);
  const len = binsBuffer.length;
  let bassSum = 0;
  let midSum = 0;
  let highSum = 0;

  const bassEnd = Math.max(1, Math.floor(len * 0.12));
  const midEnd = Math.max(bassEnd + 1, Math.floor(len * 0.45));

  for (let i = 0; i < len; i++) {
    const val = binsBuffer[i] / 255;
    if (i < bassEnd) bassSum += val;
    else if (i < midEnd) midSum += val;
    else highSum += val;
  }

  out.bass = bassSum / bassEnd;
  out.mid = midSum / (midEnd - bassEnd);
  out.high = highSum / Math.max(1, len - midEnd);
  out.energy = out.bass * 0.5 + out.mid * 0.35 + out.high * 0.15;
  out.bins = binsBuffer;
  return out;
}
