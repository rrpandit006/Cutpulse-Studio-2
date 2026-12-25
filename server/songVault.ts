import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, '..', '.cutpulse-data');
const AUDIO_DIR = path.join(DATA_DIR, 'audio');
const INDEX_PATH = path.join(DATA_DIR, 'songs-index.json');
const DISMISSED_STARTERS_PATH = path.join(DATA_DIR, 'dismissed-starters.json');

export interface BackendSongRecord {
  id: string;
  name: string;
  fileName?: string;
  audioFingerprint?: string;
  fileSize?: number;
  mimeType: string;
  durationSec: number;
  lyricsText: string;
  lyricCues: Array<{
    id: string;
    startSec: number;
    endSec: number;
    text: string;
    animation: 'pop' | 'slide-up' | 'karaoke-glow';
    lockedManual?: boolean;
  }>;
  beatGrid: {
    bpm: number;
    durationSec: number;
    beatsSec: number[];
    dropsSec: number[];
    risersSec?: number[];
    waveformPeaks: number[];
    highlights?: Array<{
      id: string;
      kind: 'groovy' | 'drop' | 'riser' | 'chorus' | 'verse';
      label: string;
      startSec: number;
      endSec: number;
      energy: number;
    }>;
  };
  preferredSections?: Array<{
    id: string;
    startSec: number;
    endSec: number;
    label: string;
    source: 'user' | 'ai';
    reason?: string;
  }>;
  lyricAnim?: 'pop' | 'slide-up' | 'karaoke-glow';
  lyricStyle?: {
    fontFamily: 'auto' | 'modern' | 'cinema' | 'editorial' | 'street';
    fontScale: number;
    colorMode: 'auto-contrast' | 'amber-gold' | 'pure-white' | 'cyan-neon' | 'rose-editorial';
    placement: 'smart' | 'bottom' | 'center';
  };
  lyricSyncStatus?: 'estimated' | 'ai-synced' | 'tap-synced';
  hasBackendAudio?: boolean;
  audioFileName?: string;
  createdAt: number;
  updatedAt?: number;
}

const AUDIO_ROOT_PREFIX = path.resolve(AUDIO_DIR) + path.sep;

function ensureStorageDirs() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(AUDIO_DIR)) {
    fs.mkdirSync(AUDIO_DIR, { recursive: true });
  }
}

function confineAudioPath(fileName: string): string | null {
  const safeBase = path.basename(String(fileName || ''));
  if (!safeBase || safeBase === '.' || safeBase === '..') return null;
  const resolved = path.resolve(AUDIO_DIR, safeBase);
  if (!resolved.startsWith(AUDIO_ROOT_PREFIX)) return null;
  return resolved;
}

export function sanitizeAudioMimeType(mimeType?: string): string {
  const raw = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (/^audio\/[a-z0-9.+-]{1,40}$/.test(raw) || raw === 'video/mp4' || raw === 'video/webm') {
    return raw;
  }
  return 'audio/mpeg';
}

export function isValidSongId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{1,80}$/.test(id);
}

function readIndex(): BackendSongRecord[] {
  ensureStorageDirs();
  if (!fs.existsSync(INDEX_PATH)) return [];
  try {
    const raw = fs.readFileSync(INDEX_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as BackendSongRecord[]) : [];
  } catch {
    return [];
  }
}

function writeIndex(records: BackendSongRecord[]) {
  ensureStorageDirs();
  const tmpPath = `${INDEX_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(records, null, 2), 'utf-8');
  fs.renameSync(tmpPath, INDEX_PATH);
}

function pickAudioExtension(mimeType?: string, fileName?: string): string {
  const fromName = fileName ? path.extname(fileName).toLowerCase() : '';
  if (/^\.(mp3|wav|m4a|aac|ogg|flac|opus|webm|mp4)$/.test(fromName)) {
    return fromName;
  }
  const m = (mimeType || '').toLowerCase();
  if (m.includes('wav')) return '.wav';
  if (m.includes('mpeg') || m.includes('mp3')) return '.mp3';
  if (m.includes('mp4') || m.includes('m4a') || m.includes('aac')) return '.m4a';
  if (m.includes('ogg')) return '.ogg';
  if (m.includes('flac')) return '.flac';
  if (m.includes('webm')) return '.webm';
  return '.audio';
}

export function listSavedSongs(): BackendSongRecord[] {
  const records = readIndex();
  return records
    .map((r) => {
      const confined = r.audioFileName ? confineAudioPath(r.audioFileName) : null;
      const audioExists = confined ? fs.existsSync(confined) : false;
      return {
        ...r,
        hasBackendAudio: audioExists,
      };
    })
    .sort((a, b) => (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt));
}

export function getSavedSongById(id: string): BackendSongRecord | null {
  if (!isValidSongId(id)) return null;
  const found = readIndex().find((r) => r.id === id);
  if (!found) return null;
  const confined = found.audioFileName ? confineAudioPath(found.audioFileName) : null;
  const audioExists = confined ? fs.existsSync(confined) : false;
  return { ...found, hasBackendAudio: audioExists };
}

export function upsertSavedSong(payload: BackendSongRecord): BackendSongRecord {
  if (!isValidSongId(payload.id)) {
    throw new Error('Invalid song id.');
  }
  const records = readIndex();
  const existing = records.find((r) => r.id === payload.id);

  // Server retains sole ownership of audioFileName so untrusted payloads cannot redirect file reads
  const serverAudioFileName = existing?.audioFileName;
  const confined = serverAudioFileName ? confineAudioPath(serverAudioFileName) : null;
  const audioExists = confined ? fs.existsSync(confined) : false;

  const safeName = String(payload.name || existing?.name || 'Untitled Song').slice(0, 160);
  const safeDuration = Number.isFinite(Number(payload.durationSec))
    ? Math.max(0.5, Math.min(36000, Number(payload.durationSec)))
    : existing?.durationSec ?? 24;

  const merged: BackendSongRecord = {
    id: payload.id,
    name: safeName,
    fileName: payload.fileName ? String(payload.fileName).slice(0, 200) : existing?.fileName,
    audioFingerprint: payload.audioFingerprint
      ? String(payload.audioFingerprint).slice(0, 128)
      : existing?.audioFingerprint,
    fileSize: Number.isFinite(Number(payload.fileSize)) ? Number(payload.fileSize) : existing?.fileSize,
    mimeType: sanitizeAudioMimeType(payload.mimeType || existing?.mimeType),
    durationSec: safeDuration,
    lyricsText: String(payload.lyricsText ?? existing?.lyricsText ?? '').slice(0, 120000),
    lyricCues: Array.isArray(payload.lyricCues) ? payload.lyricCues.slice(0, 1000) : existing?.lyricCues ?? [],
    beatGrid: payload.beatGrid ?? existing?.beatGrid,
    preferredSections: Array.isArray(payload.preferredSections)
      ? payload.preferredSections.slice(0, 5)
      : existing?.preferredSections,
    lyricAnim: payload.lyricAnim ?? existing?.lyricAnim,
    lyricStyle: payload.lyricStyle ?? existing?.lyricStyle,
    lyricSyncStatus: payload.lyricSyncStatus ?? existing?.lyricSyncStatus,
    audioFileName: serverAudioFileName,
    hasBackendAudio: audioExists,
    createdAt: existing?.createdAt ?? (Number.isFinite(payload.createdAt) ? payload.createdAt : Date.now()),
    updatedAt: Date.now(),
  };

  const next = [merged, ...records.filter((r) => r.id !== payload.id)];
  writeIndex(next);
  return merged;
}

export function saveSongAudioBuffer(
  id: string,
  buffer: Buffer,
  mimeType?: string,
  fileName?: string
): { audioFileName: string; fileSize: number } {
  if (!isValidSongId(id)) {
    throw new Error('Invalid song id.');
  }
  ensureStorageDirs();

  const safeMime = sanitizeAudioMimeType(mimeType);
  const ext = pickAudioExtension(safeMime, fileName);
  const audioFileName = `${id}${ext}`;
  const targetPath = confineAudioPath(audioFileName);
  if (!targetPath) {
    throw new Error('Invalid target audio path.');
  }

  // Clean up any stale file if extension changed
  const records = readIndex();
  const existing = records.find((r) => r.id === id);
  if (existing?.audioFileName && existing.audioFileName !== audioFileName) {
    const oldPath = confineAudioPath(existing.audioFileName);
    if (oldPath && fs.existsSync(oldPath)) {
      try {
        fs.unlinkSync(oldPath);
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  fs.writeFileSync(targetPath, buffer);

  if (existing) {
    const next = records.map((r) =>
      r.id === id
        ? {
            ...r,
            mimeType: safeMime || r.mimeType,
            fileName: fileName ? path.basename(fileName).slice(0, 200) : r.fileName,
            fileSize: buffer.length,
            audioFileName,
            hasBackendAudio: true,
            updatedAt: Date.now(),
          }
        : r
    );
    writeIndex(next);
  }

  return { audioFileName, fileSize: buffer.length };
}

export function resolveSongAudioPath(id: string): {
  filePath: string;
  mimeType: string;
} | null {
  if (!isValidSongId(id)) return null;
  const song = readIndex().find((r) => r.id === id);
  if (song?.audioFileName) {
    const candidate = confineAudioPath(song.audioFileName);
    if (candidate && fs.existsSync(candidate)) {
      return { filePath: candidate, mimeType: sanitizeAudioMimeType(song.mimeType) };
    }
  }
  // Fallback scan by id prefix inside AUDIO_DIR
  ensureStorageDirs();
  const match = fs.readdirSync(AUDIO_DIR).find((name) => name.startsWith(`${id}.`));
  if (!match) return null;
  const confined = confineAudioPath(match);
  if (!confined) return null;
  return {
    filePath: confined,
    mimeType: sanitizeAudioMimeType(song?.mimeType),
  };
}

export function deleteSavedSong(id: string): boolean {
  if (!isValidSongId(id)) return false;
  const records = readIndex();
  const existing = records.find((r) => r.id === id);
  const next = records.filter((r) => r.id !== id);
  writeIndex(next);

  if (existing?.audioFileName) {
    const p = confineAudioPath(existing.audioFileName);
    if (p && fs.existsSync(p)) {
      try {
        fs.unlinkSync(p);
      } catch {
        // Ignore
      }
    }
  }
  return Boolean(existing);
}

export function getDismissedStarterIds(): string[] {
  ensureStorageDirs();
  if (!fs.existsSync(DISMISSED_STARTERS_PATH)) return [];
  try {
    const raw = fs.readFileSync(DISMISSED_STARTERS_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function dismissStarterId(id: string): string[] {
  if (!isValidSongId(id)) return getDismissedStarterIds();
  const current = new Set(getDismissedStarterIds());
  current.add(id);
  const next = Array.from(current);
  ensureStorageDirs();
  const tmpPath = `${DISMISSED_STARTERS_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), 'utf-8');
  fs.renameSync(tmpPath, DISMISSED_STARTERS_PATH);
  return next;
}

