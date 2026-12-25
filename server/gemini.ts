import {
  FunctionDeclaration,
  GoogleGenAI,
  ThinkingLevel,
  Type,
} from '@google/genai';

export function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new GeminiRouteError(
      400,
      'Gemini API key is not configured. Check your key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export class GeminiRouteError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function formatGeminiError(err: unknown): { status: number; message: string } {
  if (err instanceof GeminiRouteError) {
    return { status: err.status, message: err.message };
  }
  const raw = err instanceof Error ? err.message : String(err);
  const statusMatch = raw.match(/\b(400|403|404|429|500|503)\b/);
  const inferredStatus = statusMatch ? Number(statusMatch[1]) : 500;

  if (/RESOURCE_EXHAUSTED|429|quota/i.test(raw)) {
    return {
      status: 429,
      message: 'Free-tier rate limit reached momentarily. Please wait a few seconds and try again.',
    };
  }
  if (/PERMISSION_DENIED|403|API_KEY_INVALID/i.test(raw)) {
    return {
      status: 403,
      message:
        'API key permission denied or invalid. Verify your API key in Settings > Secrets.',
    };
  }
  if (/NOT_FOUND|404/i.test(raw)) {
    return {
      status: 404,
      message: `Requested model or resource was not found: ${raw}`,
    };
  }
  return { status: inferredStatus, message: raw || 'Upstream Gemini request failed.' };
}

export interface DirectorPlanRequest {
  bpm: number;
  durationSec: number;
  beatsSec: number[];
  dropsSec: number[];
  aspectRatio: '9:16' | '16:9';
  creativePrompt: string;
  clips: Array<{ id: string; label: string; type: string; durationSec: number }>;
  lyricsText?: string;
  referenceKeyframes?: string[];
  referenceDurationSec?: number;
}

export async function generateDirectorEditPlan(req: DirectorPlanRequest) {
  const ai = createGeminiClient();
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (req.referenceKeyframes && req.referenceKeyframes.length > 0) {
    for (const frame of req.referenceKeyframes.slice(0, 8)) {
      const match = frame.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        parts.push({
          inlineData: {
            mimeType: match[1],
            data: match[2],
          },
        });
      }
    }
  }

  const clipListText = req.clips
    .map((c) => `- id="${c.id}" name="${c.label}" type=${c.type} duration=${c.durationSec.toFixed(1)}s`)
    .join('\n');

  const beatsPreview = req.beatsSec.slice(0, 96).map((b) => b.toFixed(2)).join(', ');
  const dropsPreview = req.dropsSec.slice(0, 12).map((d) => d.toFixed(2)).join(', ');

  parts.push({
    text: `You are an award-winning music video & Reels/Shorts editor.
Create a beat-locked edit plan for the artist's song.

SONG TIMING (ONLY use the artist's song beats — ignore any reference video audio):
- Target Aspect Ratio: ${req.aspectRatio}
- BPM: ${req.bpm}
- Song Duration: ${req.durationSec.toFixed(2)}s
- Beat Timestamps (seconds): [${beatsPreview}]
- High-Energy Drops / Transients (seconds): [${dropsPreview || 'none detected'}]

AVAILABLE ARTIST MEDIA CLIPS (use ONLY these assetIds; you may reuse clips with varied trimStartSec):
${clipListText}

${req.referenceKeyframes?.length ? `REFERENCE VIDEO CONTEXT: ${req.referenceKeyframes.length} sampled frames from the artist's reference video (~${(req.referenceDurationSec ?? 15).toFixed(1)}s) are attached above. Analyze its visual cut cadence, camera energy, color grade mood, and transition style (flash, whip, zoom, dissolve, hard cut), then TRANSFER that pacing DNA onto the artist's beat timestamps above.` : 'No reference video attached: craft a dynamic rhythm tailored to the song BPM and energy drops.'}

${req.lyricsText ? `ARTIST LYRICS:\n${req.lyricsText.slice(0, 1500)}` : ''}

ARTIST DIRECTION: ${req.creativePrompt || 'High-impact social Reel with crisp beat cuts, cinematic LUT, and subtle motion.'}`,
  });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      systemInstruction:
        'You output precise JSON edit decision lists locked to the user song beats.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          directorSummary: { type: Type.STRING },
          referenceMood: { type: Type.STRING },
          recommendedLut: { type: Type.STRING },
          lyricAnimation: { type: Type.STRING },
          cuts: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                assetId: { type: Type.STRING },
                label: { type: Type.STRING },
                startSec: { type: Type.NUMBER },
                endSec: { type: Type.NUMBER },
                trimStartSec: { type: Type.NUMBER },
                transitionIn: { type: Type.STRING },
                motion: { type: Type.STRING },
                speed: { type: Type.NUMBER },
              },
              required: ['assetId', 'label', 'startSec', 'endSec', 'transitionIn', 'motion'],
            },
          },
        },
        required: ['directorSummary', 'recommendedLut', 'cuts'],
      },
    },
  });

  const jsonStr = (response.text ?? '{}').trim();
  return JSON.parse(jsonStr);
}

interface ParsedWav {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  blockAlign: number;
  pcmData: Buffer;
}

function parsePcmWavBuffer(buf: Buffer): ParsedWav | null {
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    return null;
  }
  let offset = 12;
  let sampleRate = 16000;
  let channels = 1;
  let bitsPerSample = 16;
  let blockAlign = 2;
  let pcmData: Buffer | null = null;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    if (chunkId === 'fmt ' && bodyStart + 16 <= buf.length) {
      channels = buf.readUInt16LE(bodyStart + 2);
      sampleRate = buf.readUInt32LE(bodyStart + 4);
      blockAlign = buf.readUInt16LE(bodyStart + 12);
      bitsPerSample = buf.readUInt16LE(bodyStart + 14);
    } else if (chunkId === 'data') {
      pcmData = buf.subarray(bodyStart, Math.min(buf.length, bodyStart + chunkSize));
      break;
    }
    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (!pcmData || pcmData.length === 0) return null;
  return { sampleRate, channels, bitsPerSample, blockAlign, pcmData };
}

function sliceWavToBase64(wav: ParsedWav, startSec: number, endSec: number): string {
  const startByte = Math.max(0, Math.floor(startSec * wav.sampleRate)) * wav.blockAlign;
  const endByte = Math.min(wav.pcmData.length, Math.ceil(endSec * wav.sampleRate) * wav.blockAlign);
  const slice = wav.pcmData.subarray(startByte, Math.max(startByte + wav.blockAlign, endByte));
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 4, 'ascii');
  header.writeUInt32LE(36 + slice.length, 4);
  header.write('WAVE', 8, 4, 'ascii');
  header.write('fmt ', 12, 4, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(wav.channels, 22);
  header.writeUInt32LE(wav.sampleRate, 24);
  header.writeUInt32LE(wav.sampleRate * wav.blockAlign, 28);
  header.writeUInt16LE(wav.blockAlign, 32);
  header.writeUInt16LE(wav.bitsPerSample, 34);
  header.write('data', 36, 4, 'ascii');
  header.writeUInt32LE(slice.length, 40);
  return Buffer.concat([header, slice]).toString('base64');
}

/**
 * Step 5: Full-Power Free-Tier Multi-Stage AI Audio Lyric Alignment
 * - Stage 1: Overlapping 45s windowed transcription via gemini-3.5-transcribe (zero cumulative drift)
 *   with Unicode word + trigram matching (works for English, Hindi/Hinglish, Punjabi, etc.).
 * - Stage 2A: Global forced alignment via gemini-4-hydrogen (ThinkingLevel.XHIGH) guided by
 *   Stage-1 anchors, instrumental-silence regions, DSP vocal phrases/onsets, and human manual locks.
 * - Stage 2B: Windowed local WAV refinement (0.00s local clip time) across all songs > 14s
 *   using gemini-4-hydrogen (ThinkingLevel.XHIGH).
 * - Stage 3: Human manual-offset learning + 100ms DSP vocal-envelope edge snapping + strict lock protection.
 */
export async function syncLyricsWithAudio(params: {
  base64Audio: string;
  mimeType: string;
  lyricsLines: string[];
  durationSec: number;
  bpm?: number;
  beatsSec?: number[];
  dropsSec?: number[];
  vocalPhrases?: Array<{ startSec: number; endSec: number }>;
  vocalOnsetsSec?: number[];
  vocalEnvelope?: number[];
  lockedAnchors?: Array<{ lineIndex: number; text: string; startSec: number; endSec: number }>;
}) {
  const ai = createGeminiClient();
  const fullAudioPart = {
    inlineData: {
      mimeType: params.mimeType,
      data: params.base64Audio,
    },
  };

  const parseAnchorSeconds = (raw: string): number | null => {
    const parts = raw.trim().split(':');
    if (parts.length === 2) {
      const m = Number(parts[0]);
      const s = Number(parts[1]);
      return Number.isFinite(m) && Number.isFinite(s) ? m * 60 + s : null;
    }
    const sec = Number(raw.trim());
    return Number.isFinite(sec) ? sec : null;
  };

  interface TranscribedPhrase {
    startSec: number;
    endSec: number;
    words: string[];
    cleanText: string;
    rawText: string;
  }

  const normalizeText = (txt: string): string =>
    txt
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const normalizeWords = (txt: string): string[] =>
    normalizeText(txt)
      .split(/\s+/)
      .filter((w) => w.length >= 2);

  const lineSimilarity = (aWords: string[], aClean: string, bWords: string[], bClean: string): number => {
    if (aWords.length === 0 || bWords.length === 0) return 0;
    const bSet = new Set(bWords);
    let hits = 0;
    for (const w of aWords) {
      if (bSet.has(w)) {
        hits += 1;
      } else if (w.length >= 4) {
        // Partial/phonetic tolerance (e.g. Hinglish spelling differences)
        for (const bw of bWords) {
          if (bw.startsWith(w.slice(0, 3)) || w.startsWith(bw.slice(0, 3))) {
            hits += 0.55;
            break;
          }
        }
      }
    }
    const wordScore = hits / Math.max(1, Math.min(aWords.length, bWords.length));

    // Character trigram overlap handles non-English / fused words accurately
    const grams = (s: string) => {
      const compact = s.replace(/\s+/g, '');
      const set = new Set<string>();
      for (let i = 0; i <= compact.length - 3; i++) set.add(compact.slice(i, i + 3));
      return set;
    };
    const gA = grams(aClean);
    const gB = grams(bClean);
    let gHits = 0;
    for (const g of gA) {
      if (gB.has(g)) gHits++;
    }
    const triScore = gA.size > 0 && gB.size > 0 ? gHits / Math.max(1, Math.min(gA.size, gB.size)) : 0;

    return Math.max(wordScore, wordScore * 0.65 + triScore * 0.45);
  };

  const parsedWav =
    params.mimeType === 'audio/wav'
      ? parsePcmWavBuffer(Buffer.from(params.base64Audio, 'base64'))
      : null;

  const parseTranscriptLines = (rawText: string, offsetSec: number, maxEndSec: number) => {
    const out: TranscribedPhrase[] = [];
    for (const rawLine of rawText.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const rangeMatch = line.match(
        /\[(\d{1,2}:\d{2}(?:\.\d+)?|\d+(?:\.\d+)?)\s*(?:->|–|-)\s*(\d{1,2}:\d{2}(?:\.\d+)?|\d+(?:\.\d+)?)\]\s*(.+)$/
      );
      if (rangeMatch) {
        const s = parseAnchorSeconds(rangeMatch[1]);
        const e = parseAnchorSeconds(rangeMatch[2]);
        if (s !== null && e !== null) {
          const absS = Number(Math.min(maxEndSec - 0.2, Math.max(0, offsetSec + s)).toFixed(2));
          const absE = Number(Math.min(maxEndSec, Math.max(absS + 0.35, offsetSec + e)).toFixed(2));
          out.push({
            startSec: absS,
            endSec: absE,
            words: normalizeWords(rangeMatch[3]),
            cleanText: normalizeText(rangeMatch[3]),
            rawText: rangeMatch[3].trim(),
          });
          continue;
        }
      }
      const singleMatch = line.match(/\[(\d{1,2}:\d{2}(?:\.\d+)?|\d+(?:\.\d+)?)\]\s*(.+)$/);
      if (singleMatch) {
        const s = parseAnchorSeconds(singleMatch[1]);
        if (s !== null) {
          const absS = Number(Math.min(maxEndSec - 0.2, Math.max(0, offsetSec + s)).toFixed(2));
          out.push({
            startSec: absS,
            endSec: Number(Math.min(maxEndSec, absS + 2.8).toFixed(2)),
            words: normalizeWords(singleMatch[2]),
            cleanText: normalizeText(singleMatch[2]),
            rawText: singleMatch[2].trim(),
          });
        }
      }
    }
    return out;
  };

  // Stage 1: Chunked overlapping transcription via gemini-3.5-transcribe (prevents multi-minute drift)
  let transcribedAnchors = '';
  const parsedPhrases: TranscribedPhrase[] = [];
  try {
    if (parsedWav && params.durationSec > 52) {
      const windows: Array<{ start: number; end: number }> = [];
      const chunkLen = 45;
      const step = 40;
      for (let t = 0; t < params.durationSec - 3 && windows.length < 7; t += step) {
        windows.push({
          start: Number(t.toFixed(2)),
          end: Number(Math.min(params.durationSec, t + chunkLen).toFixed(2)),
        });
      }

      const chunkOutputs: Array<{ win: { start: number; end: number }; text: string; phrases: TranscribedPhrase[] }> = [];
      for (let i = 0; i < windows.length; i += 3) {
        const batch = windows.slice(i, i + 3);
        const results = await Promise.all(
          batch.map(async (win) => {
            const winDur = win.end - win.start;
            const wavB64 = sliceWavToBase64(parsedWav, win.start, win.end);
            const res = await ai.models.generateContent({
              model: 'gemini-3.5-transcribe',
              contents: {
                parts: [
                  { inlineData: { mimeType: 'audio/wav', data: wavB64 } },
                  {
                    text: `Transcribe every sung or spoken line in this ${winDur.toFixed(
                      1
                    )}s excerpt using LOCAL CLIP TIME (0.00s = start of this clip to ${winDur.toFixed(
                      1
                    )}s). Output one line per vocal phrase prefixed strictly with [MM:SS.xx -> MM:SS.xx] followed by exact heard words. Skip purely instrumental sections.`,
                  },
                ],
              },
            });
            const text = (res.text ?? '').trim();
            return {
              win,
              text,
              phrases: parseTranscriptLines(text, win.start, win.end),
            };
          })
        );
        chunkOutputs.push(...results);
      }

      for (const co of chunkOutputs) {
        for (const ph of co.phrases) {
          const dup = parsedPhrases.find(
            (existing) =>
              Math.abs(existing.startSec - ph.startSec) < 1.1 &&
              lineSimilarity(existing.words, existing.cleanText, ph.words, ph.cleanText) >= 0.65
          );
          if (!dup) parsedPhrases.push(ph);
        }
      }
      parsedPhrases.sort((a, b) => a.startSec - b.startSec);
      transcribedAnchors = parsedPhrases
        .map((p) => `[${p.startSec.toFixed(2)}s -> ${p.endSec.toFixed(2)}s] ${p.rawText}`)
        .join('\n');
    } else {
      const transcribeRes = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            fullAudioPart,
            {
              text: `Transcribe every sung or spoken vocal line in this ${params.durationSec.toFixed(
                1
              )}s song chronologically. Prefix each phrase with exact timestamps [MM:SS.xx -> MM:SS.xx] followed by the exact words heard. Include repeats, chorus hooks, ad-libs, and late vocal entries after instrumental breaks.`,
            },
          ],
        },
      });
      transcribedAnchors = (transcribeRes.text ?? '').trim();
      parsedPhrases.push(...parseTranscriptLines(transcribedAnchors, 0, params.durationSec));
    }
  } catch {
    transcribedAnchors = '';
  }

  // Monotone Unicode-aware similarity mapping: user lyricsLines[i] -> Stage-1 heard timestamps
  const lineAnchorHints: Array<{ startSec: number; endSec: number } | null> =
    new Array(params.lyricsLines.length).fill(null);
  if (parsedPhrases.length > 0) {
    let minSearchIdx = 0;
    for (let i = 0; i < params.lyricsLines.length; i++) {
      const lineWords = normalizeWords(params.lyricsLines[i]);
      const lineClean = normalizeText(params.lyricsLines[i]);
      if (lineWords.length === 0) continue;
      let bestIdx = -1;
      let bestScore = 0;
      const limit = Math.min(parsedPhrases.length, minSearchIdx + 10);
      for (let j = minSearchIdx; j < limit; j++) {
        const score = lineSimilarity(
          lineWords,
          lineClean,
          parsedPhrases[j].words,
          parsedPhrases[j].cleanText
        );
        if (score >= 0.4 && score > bestScore) {
          bestScore = score;
          bestIdx = j;
        }
      }
      if (bestIdx >= 0) {
        lineAnchorHints[i] = {
          startSec: parsedPhrases[bestIdx].startSec,
          endSec: parsedPhrases[bestIdx].endSec,
        };
        minSearchIdx = bestIdx + 1;
      }
    }
  }

  const lockedMap = new Map<number, { startSec: number; endSec: number; text: string }>();
  for (const a of params.lockedAnchors || []) {
    if (
      Number.isInteger(a.lineIndex) &&
      a.lineIndex >= 0 &&
      a.lineIndex < params.lyricsLines.length &&
      Number.isFinite(a.startSec) &&
      Number.isFinite(a.endSec)
    ) {
      lockedMap.set(a.lineIndex, {
        startSec: Number(Math.max(0, a.startSec).toFixed(2)),
        endSec: Number(Math.min(params.durationSec, Math.max(a.startSec + 0.35, a.endSec)).toFixed(2)),
        text: params.lyricsLines[a.lineIndex],
      });
    }
  }

  // Compute explicit instrumental/silence regions from 100ms vocalEnvelope
  const env = Array.isArray(params.vocalEnvelope) ? params.vocalEnvelope : [];
  const instrumentalGaps: Array<{ startSec: number; endSec: number }> = [];
  if (env.length > 10) {
    let gapStart: number | null = null;
    for (let i = 0; i < env.length; i++) {
      if (env[i] <= 14) {
        if (gapStart === null) gapStart = i * 0.1;
      } else if (gapStart !== null) {
        const gapEnd = i * 0.1;
        if (gapEnd - gapStart >= 1.2) {
          instrumentalGaps.push({
            startSec: Number(gapStart.toFixed(1)),
            endSec: Number(gapEnd.toFixed(1)),
          });
        }
        gapStart = null;
      }
    }
    if (gapStart !== null && env.length * 0.1 - gapStart >= 1.2) {
      instrumentalGaps.push({
        startSec: Number(gapStart.toFixed(1)),
        endSec: Number((env.length * 0.1).toFixed(1)),
      });
    }
  }

  const numberedLines = params.lyricsLines
    .map((line, i) => {
      const locked = lockedMap.get(i);
      if (locked) {
        return `${i + 1}. ${line} [LOCKED MANUAL SYNC — DO NOT CHANGE: ${locked.startSec.toFixed(
          2
        )}s-${locked.endSec.toFixed(2)}s]`;
      }
      const hint = lineAnchorHints[i];
      return hint
        ? `${i + 1}. ${line} [heard ~${hint.startSec.toFixed(2)}s-${hint.endSec.toFixed(2)}s]`
        : `${i + 1}. ${line}`;
    })
    .join('\n');

  const phrases = params.vocalPhrases || [];
  const onsets = params.vocalOnsetsSec || [];

  const phraseHint =
    phrases.length > 0
      ? `DSP Vocal Activity Regions: ${phrases
          .slice(0, 70)
          .map((p) => `${p.startSec.toFixed(2)}-${p.endSec.toFixed(2)}s`)
          .join(', ')}.`
      : '';

  const silenceHint =
    instrumentalGaps.length > 0
      ? `Instrumental / No-Vocal Regions (DO NOT place lyrics here): ${instrumentalGaps
          .slice(0, 30)
          .map((g) => `${g.startSec.toFixed(1)}-${g.endSec.toFixed(1)}s`)
          .join(', ')}.`
      : '';

  const onsetHint =
    onsets.length > 0
      ? `DSP Vocal Syllable Attack Peaks (seconds): [${onsets
          .slice(0, 160)
          .map((o) => o.toFixed(2))
          .join(', ')}].`
      : '';

  const beatHint =
    params.beatsSec && params.beatsSec.length > 0
      ? `Tempo: ${params.bpm || 120} BPM. Beats: [${params.beatsSec
          .slice(0, 60)
          .map((b) => b.toFixed(2))
          .join(', ')}]. Drops: [${(params.dropsSec || [])
          .slice(0, 10)
          .map((d) => d.toFixed(1))
          .join(', ')}].`
      : '';

  const stage1Block = transcribedAnchors
    ? `\nSTAGE-1 CHUNKED TRANSCRIPTION ANCHORS:\n${transcribedAnchors.slice(0, 6000)}\n`
    : '';

  const lockedGuidance =
    lockedMap.size > 0
      ? `\nMANUAL HUMAN ANCHORS (${lockedMap.size} locked lines — learn the artist's singing cadence/lead-in from these exact timestamps and NEVER alter or overlap them; align ONLY unlocked lines smoothly around them):\n${Array.from(
          lockedMap.entries()
        )
          .sort((a, b) => a[0] - b[0])
          .map(
            ([idx, a]) =>
              `Line ${idx + 1} LOCKED: ${a.startSec.toFixed(2)}s -> ${a.endSec.toFixed(2)}s ("${a.text}")`
          )
          .join('\n')}\n`
      : '';

  const alignSchema = {
    type: Type.OBJECT,
    properties: {
      cues: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            lineIndex: { type: Type.INTEGER },
            text: { type: Type.STRING },
            startSec: { type: Type.NUMBER },
            endSec: { type: Type.NUMBER },
          },
          required: ['lineIndex', 'text', 'startSec', 'endSec'],
        },
      },
    },
    required: ['cues'],
  };

  // Stage 2A: Global Forced Alignment via gemini-4-hydrogen (XHIGH)
  const globalRes = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        fullAudioPart,
        {
          text: `Force-align EVERY lyric line to exact song timestamps (0.00s to ${params.durationSec.toFixed(
            2
          )}s).
Signals available:
1) Vocal-enhanced audio mix (${params.durationSec.toFixed(1)}s).
2) ${beatHint}
3) ${phraseHint}
4) ${silenceHint}
5) ${onsetHint}
${stage1Block}${lockedGuidance}
EXACT LYRIC LINES (${params.lyricsLines.length} lines, 1-indexed):
${numberedLines}

Rules:
- Output EXACTLY ${params.lyricsLines.length} cues with lineIndex 1..${params.lyricsLines.length} in strict chronological order.
- Any line marked [LOCKED MANUAL SYNC] MUST keep its exact provided startSec and endSec verbatim. Learn phrasing cadence from those manual anchors for all unlocked lines.
- Never place lines inside instrumental intros, instrumental breaks, or drops listed in No-Vocal Regions—anchor strictly against heard singing + DSP Vocal Regions & Syllable Peaks.
- Keep cues tight to actual singing (startSec at first sung consonant, endSec when phrase finishes; preserve real instrumental gaps).
- Ensure startSec + 0.40 <= endSec <= ${params.durationSec.toFixed(2)} and next.startSec >= prev.endSec + 0.08.`,
        },
      ],
    },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.XHIGH },
      systemInstruction:
        'You are a precision audio-to-lyric forced-alignment engine. Respect manually locked human anchor timestamps verbatim, learn phrasing from them, and align unlocked lines against actual singing, instrumental silence boundaries, DSP vocal windows, and transcription anchors.',
      responseMimeType: 'application/json',
      responseSchema: alignSchema,
    },
  });

  const globalParsed = JSON.parse((globalRes.text ?? '{"cues":[]}').trim()) as {
    cues?: Array<{ lineIndex?: number; text: string; startSec: number; endSec: number }>;
  };

  let workingCues: Array<{ startSec: number; endSec: number }> = params.lyricsLines.map((_, idx) => {
    const locked = lockedMap.get(idx);
    if (locked) {
      return { startSec: locked.startSec, endSec: locked.endSec };
    }
    const match =
      globalParsed.cues?.find((c) => c.lineIndex === idx + 1) ?? globalParsed.cues?.[idx];
    const hint = lineAnchorHints[idx];
    const start =
      match && Number.isFinite(match.startSec)
        ? Number(match.startSec)
        : hint
        ? hint.startSec
        : idx * 2.4;
    const end =
      match && Number.isFinite(match.endSec)
        ? Number(match.endSec)
        : hint
        ? hint.endSec
        : start + 2.2;
    return {
      startSec: Math.max(0, Math.min(params.durationSec - 0.5, start)),
      endSec: Math.min(params.durationSec, Math.max(start + 0.45, end)),
    };
  });

  // Stage 2B: Windowed Local WAV Verification for ALL tracks > 14s (skip windows where all lines are locked)
  if (parsedWav && params.durationSec > 14 && params.lyricsLines.length >= 2) {
    const groups: Array<{ indices: number[]; winStart: number; winEnd: number }> = [];
    let gStartIdx = 0;
    while (gStartIdx < workingCues.length) {
      let gEndIdx = gStartIdx;
      const firstStart = workingCues[gStartIdx].startSec;
      while (
        gEndIdx + 1 < workingCues.length &&
        gEndIdx - gStartIdx + 1 < 6 &&
        workingCues[gEndIdx + 1].endSec - firstStart < 24
      ) {
        gEndIdx++;
      }
      const winStart = Number(Math.max(0, firstStart - 7.0).toFixed(2));
      const winEnd = Number(
        Math.min(params.durationSec, workingCues[gEndIdx].endSec + 8.5).toFixed(2)
      );
      const indices: number[] = [];
      for (let k = gStartIdx; k <= gEndIdx; k++) indices.push(k);
      groups.push({ indices, winStart, winEnd });
      gStartIdx = gEndIdx + 1;
    }

    const concurrency = 3;
    for (let b = 0; b < groups.length; b += concurrency) {
      const batch = groups.slice(b, b + concurrency);
      await Promise.all(
        batch.map(async (grp) => {
          if (grp.indices.every((idx) => lockedMap.has(idx))) return;
          const winDur = Number((grp.winEnd - grp.winStart).toFixed(2));
          if (winDur < 3) return;
          try {
            const localWavBase64 = sliceWavToBase64(parsedWav, grp.winStart, grp.winEnd);
            const localOnsets = onsets
              .filter((o) => o >= grp.winStart && o <= grp.winEnd)
              .map((o) => Number((o - grp.winStart).toFixed(2)));
            const localPhrases = phrases
              .filter((p) => p.endSec >= grp.winStart && p.startSec <= grp.winEnd)
              .map(
                (p) =>
                  `${Math.max(0, p.startSec - grp.winStart).toFixed(2)}-${Math.min(
                    winDur,
                    p.endSec - grp.winStart
                  ).toFixed(2)}s`
              );
            const localLinesText = grp.indices
              .map((idx, pos) => {
                const locked = lockedMap.get(idx);
                const approxS = Math.max(0, workingCues[idx].startSec - grp.winStart).toFixed(2);
                const approxE = Math.min(winDur, workingCues[idx].endSec - grp.winStart).toFixed(2);
                if (locked) {
                  return `${pos + 1}. "${params.lyricsLines[idx]}" [LOCKED MANUAL ANCHOR: ${approxS}s-${approxE}s — DO NOT CHANGE]`;
                }
                return `${pos + 1}. "${params.lyricsLines[idx]}" (rough estimate ~${approxS}s-${approxE}s)`;
              })
              .join('\n');

            const localRes = await ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: {
                parts: [
                  { inlineData: { mimeType: 'audio/wav', data: localWavBase64 } },
                  {
                    text: `Listen closely to this ${winDur.toFixed(
                      2
                    )}s vocal-enhanced excerpt (0.00s to ${winDur.toFixed(
                      2
                    )}s LOCAL CLIP TIME — corresponds to ${grp.winStart.toFixed(
                      2
                    )}s–${grp.winEnd.toFixed(2)}s in the full song).
WARNING: Rough estimates below may be early or late. Lines marked [LOCKED MANUAL ANCHOR] are exact ground truth — learn phrasing lead-in from them and NEVER modify them. Align unlocked lines directly to sung syllables!
Local DSP Vocal Regions (clip seconds): [${localPhrases.join(', ')}].
Local DSP Vocal Attack Peaks (clip seconds): [${localOnsets.join(', ')}].

Align these ${grp.indices.length} lyric lines using LOCAL CLIP TIME (0.00s to ${winDur.toFixed(2)}s):
${localLinesText}

Return exact lineIndex 1..${grp.indices.length} with sub-100ms accurate local startSec & endSec and at least 0.08s gap between consecutive lines.`,
                  },
                ],
              },
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.XHIGH },
                systemInstruction:
                  'Listen directly to the short vocal-enhanced audio clip, preserve [LOCKED MANUAL ANCHOR] lines verbatim, and return exact local clip timestamps (0.00s = start of this clip) for unlocked lines.',
                responseMimeType: 'application/json',
                responseSchema: alignSchema,
              },
            });

            const localParsed = JSON.parse((localRes.text ?? '{"cues":[]}').trim()) as {
              cues?: Array<{ lineIndex?: number; startSec: number; endSec: number }>;
            };
            const refined = localParsed.cues || [];
            for (let pos = 0; pos < grp.indices.length; pos++) {
              const globalIdx = grp.indices[pos];
              if (lockedMap.has(globalIdx)) continue;
              const match = refined.find((c) => c.lineIndex === pos + 1) ?? refined[pos];
              if (
                match &&
                Number.isFinite(match.startSec) &&
                Number.isFinite(match.endSec) &&
                match.startSec >= 0 &&
                match.startSec <= winDur - 0.3
              ) {
                const absStart = Math.max(0, grp.winStart + Number(match.startSec));
                const absEnd = Math.min(
                  params.durationSec,
                  Math.max(absStart + 0.4, grp.winStart + Number(match.endSec))
                );
                workingCues[globalIdx] = { startSec: absStart, endSec: absEnd };
              }
            }
          } catch {
            // Keep global alignment for this window if local refinement fails
          }
        })
      );
    }
  }

  // Learn artist lead-in offset from any manually locked human anchors (clamped to [-0.22s, +0.22s])
  let learnedOffset = -0.04;
  if (lockedMap.size > 0 && onsets.length > 0) {
    const diffs: number[] = [];
    for (const [, anchor] of lockedMap) {
      let bestDist = 0.35;
      let nearestOnset: number | null = null;
      for (const o of onsets) {
        const d = Math.abs(o - anchor.startSec);
        if (d < bestDist) {
          bestDist = d;
          nearestOnset = o;
        }
      }
      if (nearestOnset !== null) {
        diffs.push(anchor.startSec - nearestOnset);
      }
    }
    if (diffs.length > 0) {
      diffs.sort((a, b) => a - b);
      const median = diffs[Math.floor(diffs.length / 2)];
      learnedOffset = Math.max(-0.22, Math.min(0.22, median));
    }
  }

  // Stage 3: Chronological normalization + 100ms vocal-envelope edge snapping (STRICTLY protecting manual locks!)
  const normalized: Array<{
    text: string;
    startSec: number;
    endSec: number;
    lockedManual?: boolean;
  }> = [];

  for (let i = 0; i < params.lyricsLines.length; i++) {
    const lineText = params.lyricsLines[i];
    const locked = lockedMap.get(i);
    if (locked) {
      normalized.push({
        text: lineText,
        startSec: locked.startSec,
        endSec: locked.endSec,
        lockedManual: true,
      });
      continue;
    }

    let startSec = workingCues[i].startSec;
    let endSec = workingCues[i].endSec;

    // Snap within ±0.26s to strongest DSP vocal attack peak (applying learned human lead-in bias)
    if (onsets.length > 0) {
      let bestOnset: number | null = null;
      let bestDist = 0.26;
      for (const o of onsets) {
        const dist = Math.abs(o - startSec);
        if (dist <= bestDist) {
          bestDist = dist;
          bestOnset = o;
        }
      }
      if (bestOnset !== null) {
        startSec = Math.max(0, bestOnset + learnedOffset);
      } else if (env.length > 10) {
        // If cue starts inside silence, slide to rising vocal edge within [-0.25s, +0.45s]
        const curBin = Math.min(env.length - 1, Math.max(0, Math.round(startSec * 10)));
        if (env[curBin] < 16) {
          const minBin = Math.max(0, curBin - 2);
          const maxBin = Math.min(env.length - 1, curBin + 5);
          for (let b = minBin; b <= maxBin; b++) {
            if (env[b] >= 22) {
              startSec = Math.max(0, b * 0.1 + learnedOffset);
              break;
            }
          }
        }
      }
    } else {
      startSec = Math.max(0, startSec + learnedOffset);
    }

    // Trim trailing silence if vocalEnvelope stays quiet for >= 0.4s at end of cue
    if (env.length > 10 && endSec - startSec > 1.2) {
      const startBin = Math.max(0, Math.round(startSec * 10));
      let endBin = Math.min(env.length - 1, Math.round(endSec * 10));
      let silentTail = 0;
      while (endBin > startBin + 6 && env[endBin] < 12) {
        silentTail += 0.1;
        endBin--;
      }
      if (silentTail >= 0.4) {
        endSec = Math.max(startSec + 0.65, (endBin + 2) * 0.1);
      }
    }

    if (i > 0) {
      const prev = normalized[i - 1];
      if (startSec <= prev.startSec + 0.35) {
        startSec = Math.min(params.durationSec - 0.45, prev.startSec + 0.45);
      }
      if (startSec < prev.endSec + 0.08) {
        if (prev.lockedManual) {
          startSec = Math.min(params.durationSec - 0.45, prev.endSec + 0.1);
        } else {
          prev.endSec = Number(Math.max(prev.startSec + 0.35, startSec - 0.1).toFixed(2));
        }
      }
    }

    // Clamp unlocked end so it never invades the next manually locked anchor
    let nextLockedStart: number | null = null;
    for (let k = i + 1; k < params.lyricsLines.length; k++) {
      const nl = lockedMap.get(k);
      if (nl) {
        nextLockedStart = nl.startSec;
        break;
      }
    }
    if (nextLockedStart !== null && endSec > nextLockedStart - 0.08) {
      if (startSec >= nextLockedStart - 0.45) {
        startSec = Math.max(0, nextLockedStart - 0.55);
      }
      endSec = Math.max(startSec + 0.35, nextLockedStart - 0.1);
    }

    endSec = Math.min(params.durationSec, Math.max(startSec + 0.45, endSec));
    normalized.push({
      text: lineText,
      startSec: Number(startSec.toFixed(2)),
      endSec: Number(endSec.toFixed(2)),
      lockedManual: false,
    });
  }

  return {
    cues: normalized,
    usedTwoStageTranscription: Boolean(transcribedAnchors),
  };
}

/**
 * Vision AI Subject / Character Tracking for horizontal videos & photos inside 9:16 Reels.
 * Samples keyframes and locates primary characters/faces so vertical crop always stays centered on them.
 */
export async function trackClipSubjectsWithGemini(params: {
  clipName: string;
  width: number;
  height: number;
  frames: Array<{ timeSec: number; dataUrl: string }>;
}) {
  const ai = createGeminiClient();
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  for (const frame of params.frames.slice(0, 8)) {
    const match = frame.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (match) {
      parts.push({ text: `Frame timestamp ${frame.timeSec.toFixed(2)}s:` });
      parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
    }
  }

  parts.push({
    text: `Analyze these ${params.frames.length} sampled frames from horizontal clip "${params.clipName}" (${params.width}x${params.height}) to reframe it cleanly into a 9:16 vertical Reel.
For EACH frame timestamp in chronological order, locate the primary human character, singer, or focal face/subject:
- focusX: horizontal center (0.0 = far left edge, 0.5 = exact horizontal center, 1.0 = far right edge)
- focusY: vertical center (0.0 = top edge, 0.42 = upper-center head/torso, 1.0 = bottom edge)
- zoomBoost: subtle scale multiplier (1.0 to 1.22; use ~1.06-1.15 for wide shots with distant subjects, 1.0 for close-ups)

If multiple characters appear, center on the main speaker/performer or the midpoint between the primary two characters. If no person appears, pick the main visual focal subject.`,
  });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          keyframes: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                timeSec: { type: Type.NUMBER },
                focusX: { type: Type.NUMBER },
                focusY: { type: Type.NUMBER },
                zoomBoost: { type: Type.NUMBER },
              },
              required: ['timeSec', 'focusX', 'focusY'],
            },
          },
        },
        required: ['keyframes'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{"keyframes":[]}').trim()) as {
    keyframes?: Array<{ timeSec: number; focusX: number; focusY: number; zoomBoost?: number }>;
  };

  const keyframes = (parsed.keyframes || [])
    .map((k) => ({
      timeSec: Number(Math.max(0, Number(k.timeSec) || 0).toFixed(2)),
      focusX: Number(Math.min(0.92, Math.max(0.08, Number(k.focusX) || 0.5)).toFixed(3)),
      focusY: Number(Math.min(0.88, Math.max(0.12, Number(k.focusY) || 0.45)).toFixed(3)),
      zoomBoost: Number(Math.min(1.25, Math.max(1.0, Number(k.zoomBoost) || 1.04)).toFixed(3)),
    }))
    .sort((a, b) => a.timeSec - b.timeSec);

  return { keyframes };
}

/**
 * Vision AI Full-Video Highlight Study:
 * Inspects candidate scene frames sampled across the ENTIRE video timeline and selects
 * the strongest, most visually compelling, non-repetitive highlight moments.
 */
export async function analyzeVideoHighlightsWithGemini(params: {
  fileName: string;
  durationSec: number;
  targetCount: number;
  candidates: Array<{
    index: number;
    startSec: number;
    endSec: number;
    visualScore: number;
    motionScore: number;
    dataUrl: string;
  }>;
}) {
  const ai = createGeminiClient();
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  for (const c of params.candidates.slice(0, 24)) {
    const match = c.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (match) {
      parts.push({
        text: `Candidate #${c.index} (${c.startSec.toFixed(1)}s-${c.endSec.toFixed(
          1
        )}s, motion=${c.motionScore.toFixed(2)}, detail=${c.visualScore.toFixed(2)}):`,
      });
      parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
    }
  }

  parts.push({
    text: `You studied the entire ${params.durationSec.toFixed(
      1
    )}s video "${params.fileName}". Shown above are ${
      Math.min(24, params.candidates.length)
    } candidate moments spanning from beginning to end.

Select the BEST ${params.targetCount} highlight indices (using their exact Candidate # index numbers) for music-video / social Reels cuts.
Selection criteria:
1. Prioritize high action, clear expressive people/subjects, vivid lighting, scenic impact, and dynamic camera energy.
2. Reject dark/black fades, blurry out-of-focus frames, static empty walls, or plain title/credit cards.
3. Spread picks cleanly across the whole video (early, middle, climax, late) rather than picking near-duplicate frames.

Return JSON with selectedIndices (array of ${params.targetCount} unique integers) and a 1-sentence highlightSummary.`,
  });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          selectedIndices: {
            type: Type.ARRAY,
            items: { type: Type.INTEGER },
          },
          highlightSummary: { type: Type.STRING },
        },
        required: ['selectedIndices'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{"selectedIndices":[]}').trim()) as {
    selectedIndices?: number[];
    highlightSummary?: string;
  };

  return {
    selectedIndices: Array.isArray(parsed.selectedIndices) ? parsed.selectedIndices : [],
    highlightSummary: parsed.highlightSummary || '',
  };
}

/**
 * Step 7: Analyze reference video keyframes + raw clip pool + song beats/highlights (Free-Tier)
 * Supports Compute-Saving mode when user restricts to 1-5 preferredSections.
 */
export async function analyzePossibleCuts(params: {
  bpm: number;
  durationSec: number;
  highlightsCount: number;
  clipsSummary: Array<{ name: string; type: string; durationSec: number }>;
  referenceKeyframes?: string[];
  preferredSections?: Array<{ startSec: number; endSec: number; label: string }>;
  creativePrompt?: string;
}) {
  const ai = createGeminiClient();
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (params.referenceKeyframes && params.referenceKeyframes.length > 0) {
    for (const frame of params.referenceKeyframes.slice(0, 6)) {
      const match = frame.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
      }
    }
  }

  const scopedSections =
    params.preferredSections && params.preferredSections.length > 0
      ? `\nCOMPUTE-SAVING USER SCOPE (${params.preferredSections.length} preferred sections ONLY — focus pacing, mood, and transition choices strictly on these song windows instead of scanning the entire track):\n${params.preferredSections
          .slice(0, 5)
          .map((s) => `- "${s.label}": ${s.startSec.toFixed(1)}s to ${s.endSec.toFixed(1)}s`)
          .join('\n')}`
      : '';

  parts.push({
    text: `Analyze the artist's raw footage pool, song metrics, and optional reference video frames to plan optimal cut density, transitions, and color LUTs.
Song: ${params.bpm} BPM, ${params.durationSec.toFixed(1)}s, ${params.highlightsCount} detected highlight sections.${scopedSections}
Raw Clips (${params.clipsSummary.length}): ${params.clipsSummary
      .slice(0, 40)
      .map((c) => `${c.name} (${c.type}, ${c.durationSec.toFixed(1)}s)`)
      .join(', ')}
Creative notes: ${params.creativePrompt || 'Groovy highlight-driven music Reel'}

Choose recommendedLut from: original, teal-orange, kodak-2383, neon-noir, warm-vhs, bleach-bypass.
Choose preferredTransitions from: cut, whip, flash, zoom, dissolve.
Choose cutDensityBeats as 1, 2, or 4.`,
  });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          detectedMood: { type: Type.STRING },
          recommendedLut: { type: Type.STRING },
          cutDensityBeats: { type: Type.NUMBER },
          preferredTransitions: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'summary',
          'detectedMood',
          'recommendedLut',
          'cutDensityBeats',
          'preferredTransitions',
        ],
      },
    },
  });

  return JSON.parse((response.text ?? '{}').trim());
}

/**
 * Multi-Channel Song Highlight Analyzer:
 * Combines (1) resampled vocal-clarity song audio, (2) synced lyric hooks & timestamps,
 * (3) DSP beat grid, risers, beat drops, and vocal energy curves to pinpoint the catchiest
 * 3-5 Reel windows (15s-45s each) automatically when user has not picked custom sections.
 */
export async function analyzeSongHighlightsMultiChannel(params: {
  durationSec: number;
  bpm: number;
  dropsSec: number[];
  risersSec?: number[];
  waveformPeaks?: number[];
  lyricCues?: Array<{ startSec: number; endSec: number; text: string }>;
  vocalPhrases?: Array<{ startSec: number; endSec: number }>;
  base64Audio?: string;
  mimeType?: string;
  creativePrompt?: string;
}) {
  const ai = createGeminiClient();
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (params.base64Audio && params.mimeType) {
    parts.push({
      inlineData: {
        mimeType: params.mimeType,
        data: params.base64Audio,
      },
    });
  }

  const dur = Math.max(8, Number(params.durationSec) || 24);
  const lyricsBlock =
    params.lyricCues && params.lyricCues.length > 0
      ? params.lyricCues
          .slice(0, 80)
          .map((c) => `[${c.startSec.toFixed(1)}s-${c.endSec.toFixed(1)}s] ${c.text}`)
          .join('\n')
      : 'No lyrics provided — rely on instrumental drops, groove pockets, risers, and melodic energy.';

  const dropsStr = (params.dropsSec || []).slice(0, 16).map((d) => d.toFixed(1) + 's').join(', ');
  const risersStr = (params.risersSec || []).slice(0, 16).map((r) => r.toFixed(1) + 's').join(', ');
  const vocalWinStr = (params.vocalPhrases || [])
    .slice(0, 40)
    .map((p) => `${p.startSec.toFixed(1)}-${p.endSec.toFixed(1)}s`)
    .join(', ');

  const peaksSummary =
    params.waveformPeaks && params.waveformPeaks.length > 0
      ? params.waveformPeaks
          .slice(0, 80)
          .map((p, idx) => {
            const t = ((idx / Math.max(1, params.waveformPeaks!.length)) * dur).toFixed(1);
            return `${t}s:${Math.round(p * 100)}%`;
          })
          .filter((_, i) => i % 2 === 0)
          .join(' ')
      : '';

  parts.push({
    text: `Run a multi-channel musical highlight analysis to pick the 3 to 5 BEST, catchiest sections (each between 14s and 45s long, inside 0.0s..${dur.toFixed(
      1
    )}s) for viral Reels / Shorts.

CHANNEL 1 — AUDIO & DSP DYNAMICS:
- Song Duration: ${dur.toFixed(1)}s | Tempo: ${params.bpm} BPM
- Detected Beat Drops: [${dropsStr || 'none'}]
- Detected Risers / Buildups: [${risersStr || 'none'}]
- Energy Envelope Samples: ${peaksSummary || 'unavailable'}

CHANNEL 2 — VOCAL & PHRASING ACTIVITY:
- Active Vocal Windows: [${vocalWinStr || 'not extracted'}]

CHANNEL 3 — SYNCED LYRICS & HOOK MEANING:
${lyricsBlock}

CHANNEL 4 — ARTIST DIRECTION:
${params.creativePrompt || 'Maximum retention, catchy chorus/drop impact, viral Reel vibe'}

Instructions:
1. Pick 3 to 5 distinct non-duplicate highlight sections (e.g., Main Drop Hook, Pre-Chorus Build -> Drop, Infectious Chorus, Vibe Outro) prioritizing memorable hooks, bass drops, and emotional/rhythmic peak moments.
2. Each section MUST have 0 <= startSec < endSec <= ${dur.toFixed(1)} and duration between 12s and 46s (or full song length if song < 16s).
3. Also infer the song's overall detectedMood, recommendedLut (original | teal-orange | kodak-2383 | neon-noir | warm-vhs | bleach-bypass), cutDensityBeats (1, 2, or 4), and preferredTransitions.`,
  });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
      systemInstruction:
        'You are a multi-channel music supervisor and Reel editor analyzing audio energy, vocal phrases, lyric hooks, and song vibe to select 3-5 optimal highlight windows.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          detectedMood: { type: Type.STRING },
          recommendedLut: { type: Type.STRING },
          cutDensityBeats: { type: Type.NUMBER },
          summary: { type: Type.STRING },
          preferredTransitions: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          sections: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                label: { type: Type.STRING },
                startSec: { type: Type.NUMBER },
                endSec: { type: Type.NUMBER },
                reason: { type: Type.STRING },
              },
              required: ['label', 'startSec', 'endSec', 'reason'],
            },
          },
        },
        required: ['detectedMood', 'recommendedLut', 'cutDensityBeats', 'summary', 'sections'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    detectedMood?: string;
    recommendedLut?: string;
    cutDensityBeats?: number;
    summary?: string;
    preferredTransitions?: string[];
    sections?: Array<{ label: string; startSec: number; endSec: number; reason: string }>;
  };

  const minLen = Math.min(dur, 12);
  const sections = (parsed.sections || [])
    .slice(0, 5)
    .map((s, idx) => {
      const start = Math.max(0, Math.min(dur - minLen, Number(s.startSec) || 0));
      const rawEnd = Math.min(dur, Math.max(start + minLen, Number(s.endSec) || start + 24));
      const end = Math.min(dur, start + 46, rawEnd);
      return {
        id: `ai-sec-${Date.now()}-${idx + 1}`,
        label: String(s.label || `AI Highlight #${idx + 1}`).slice(0, 60),
        startSec: Number(start.toFixed(1)),
        endSec: Number(end.toFixed(1)),
        source: 'ai' as const,
        reason: String(s.reason || 'High-impact vocal & beat hook').slice(0, 140),
      };
    });

  return {
    detectedMood: parsed.detectedMood || 'High-Impact Beat Hook',
    recommendedLut: parsed.recommendedLut || 'teal-orange',
    cutDensityBeats: Number(parsed.cutDensityBeats) || 2,
    summary: parsed.summary || 'Multi-channel analysis complete.',
    preferredTransitions: Array.isArray(parsed.preferredTransitions)
      ? parsed.preferredTransitions
      : ['cut', 'whip', 'flash', 'zoom'],
    sections,
  };
}

/**
 * AI Edit a single generated variation based on user's natural language feedback (Free-Tier)
 */
export async function aiEditVariation(params: {
  instruction: string;
  variationTitle: string;
  durationSec: number;
  bpm: number;
  beatsSec: number[];
  currentLutId: string;
  clips: Array<{
    id: string;
    assetId: string;
    label: string;
    startSec: number;
    endSec: number;
    transitionIn: string;
    motion: string;
  }>;
  availableClips: Array<{ id: string; name: string; type: string }>;
}) {
  const ai = createGeminiClient();
  const prompt = `Edit this existing music video variation according to the artist's instruction.
Variation: "${params.variationTitle}" (${params.durationSec.toFixed(1)}s, ${params.bpm} BPM)
Current LUT: ${params.currentLutId}
Current Clips: ${JSON.stringify(params.clips)}
Available Asset IDs: ${JSON.stringify(params.availableClips)}
Relative Beat Timestamps (seconds): [${params.beatsSec.slice(0, 80).map((b) => b.toFixed(2)).join(', ')}]

Artist Edit Instruction: "${params.instruction}"

Return updated lutId (original, teal-orange, kodak-2383, neon-noir, warm-vhs, bleach-bypass), beatShake (0..1), filmGrain (0..1), directorNotes, and updated cuts array covering 0 to ${params.durationSec.toFixed(2)}s snapped to beats.`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          lutId: { type: Type.STRING },
          beatShake: { type: Type.NUMBER },
          filmGrain: { type: Type.NUMBER },
          directorNotes: { type: Type.STRING },
          cuts: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                assetId: { type: Type.STRING },
                label: { type: Type.STRING },
                startSec: { type: Type.NUMBER },
                endSec: { type: Type.NUMBER },
                trimStartSec: { type: Type.NUMBER },
                transitionIn: { type: Type.STRING },
                motion: { type: Type.STRING },
              },
              required: ['assetId', 'label', 'startSec', 'endSec', 'transitionIn', 'motion'],
            },
          },
        },
        required: ['lutId', 'directorNotes', 'cuts'],
      },
    },
  });

  return JSON.parse((response.text ?? '{}').trim());
}

function sanitizeHttpUrl(rawUri?: string): string | null {
  if (!rawUri) return null;
  try {
    const parsed = new URL(rawUri);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export async function researchReelTrends(query: string, genreMood: string) {
  const ai = createGeminiClient();
  const prompt = `Search for current Instagram Reels and YouTube Shorts music promotion trends, visual editing hooks, pacing styles, and short-form video strategies for an independent music artist.
Artist vibe / genre: ${genreMood || 'indie electronic / hip-hop / alt-pop'}
Specific question: ${query || 'What Reel visual hooks, cut rhythms, and lyric video styles are performing best right now for music artists?'}

Provide concise, practical editing recommendations (cut cadence, hook timing in first 2 seconds, caption/lyric placement, color aesthetic, and posting angle).`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      tools: [{ googleSearch: {} }],
    },
  });

  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const sources: Array<{ title: string; uri: string }> = [];
  for (const chunk of chunks) {
    const safeUri = sanitizeHttpUrl(chunk.web?.uri);
    if (safeUri) {
      sources.push({
        title: String(chunk.web?.title || safeUri).slice(0, 140),
        uri: safeUri,
      });
    }
  }

  return {
    markdown: response.text || '',
    sources,
  };
}

export async function transcribeArtistAudio(base64Audio: string, mimeType: string) {
  const ai = createGeminiClient();
  const response = await ai.models.generateContent({
    model: 'gemini-3.5-transcribe',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType,
            data: base64Audio,
          },
        },
        {
          text: 'Transcribe the vocals or spoken lyrics cleanly line by line. Include approximate [MM:SS] timestamps at the start of each line so they sync cleanly as music video captions.',
        },
      ],
    },
  });

  return {
    transcript: (response.text ?? '').trim(),
  };
}

export const directorLiveTools: FunctionDeclaration[] = [
  {
    name: 'apply_lut',
    description: 'Change the color grading LUT preset on the active Reel.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        lutId: {
          type: Type.STRING,
          description:
            'LUT identifier: original, teal-orange, kodak-2383, neon-noir, warm-vhs, or bleach-bypass',
        },
        intensity: {
          type: Type.NUMBER,
          description: 'Optional LUT intensity between 0.2 and 1.0',
        },
      },
      required: ['lutId'],
    },
  },
  {
    name: 'set_aspect_ratio',
    description: 'Toggle the studio canvas between 9:16 vertical Reels/Shorts and 16:9 widescreen.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        aspectRatio: {
          type: Type.STRING,
          description: 'Either "9:16" or "16:9"',
        },
      },
      required: ['aspectRatio'],
    },
  },
  {
    name: 'toggle_3d_stage',
    description: 'Include or highlight the audio-reactive Three.js 3D stage layer in the Reel.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        enabled: { type: Type.BOOLEAN },
        theme: {
          type: Type.STRING,
          description: 'Optional theme: obsidian-amber, cobalt-chrome, or crimson-vinyl',
        },
      },
      required: ['enabled'],
    },
  },
];
