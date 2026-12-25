import {
  GeneratedVariation,
  MediaAsset,
  ReferenceAnalysis,
  SavedSongRecord,
  StudioProject,
} from '../types/studio';

const DB_NAME = 'cutpulse_studio_db_v2';
const STORE_NAME = 'media_blobs';
const PROJECT_KEY = 'cutpulse_project_v2';
const ASSETS_META_KEY = 'cutpulse_assets_meta_v2';
const SAVED_SONGS_KEY = 'cutpulse_saved_songs_v1';
const SAVED_REFS_KEY = 'cutpulse_saved_refs_v1';
const VARIATIONS_KEY = 'cutpulse_variations_v1';

export const STARTER_ASSETS: MediaAsset[] = [
  {
    id: 'starter-neon-rain',
    name: 'Tokyo Rain Walk (35mm)',
    type: 'image',
    source: 'starter',
    url: '/src/assets/images/starter_clip_neon_rain_1795570235371.jpg',
    mimeType: 'image/jpeg',
    durationSec: 6,
    folderName: 'Starter 35mm Pack',
    liked: true,
    savedInVault: true,
    createdAt: 1,
  },
  {
    id: 'starter-desert-dusk',
    name: 'Desert Highway Dusk (35mm)',
    type: 'image',
    source: 'starter',
    url: '/src/assets/images/starter_clip_desert_dusk_1795570235871.jpg',
    mimeType: 'image/jpeg',
    durationSec: 6,
    folderName: 'Starter 35mm Pack',
    liked: false,
    savedInVault: true,
    createdAt: 2,
  },
  {
    id: 'starter-studio-synth',
    name: 'Analog Synth Tubes (35mm)',
    type: 'image',
    source: 'starter',
    url: '/src/assets/images/starter_clip_studio_synth_1795570236681.jpg',
    mimeType: 'image/jpeg',
    durationSec: 6,
    folderName: 'Starter 35mm Pack',
    liked: true,
    savedInVault: true,
    createdAt: 3,
  },
  {
    id: 'stage-3d-layer',
    name: '3D Audio-Reactive Stage',
    type: '3d-stage',
    source: 'procedural',
    url: 'procedural://stage-3d',
    mimeType: 'application/x-threejs',
    durationSec: 30,
    folderName: '3D Stage',
    savedInVault: true,
    createdAt: 4,
  },
];

export function createDefaultProject(): StudioProject {
  const bpm = 124;
  const beatInterval = 60 / bpm;
  const durationSec = 24;
  const beatsSec: number[] = [];
  for (let t = 0; t < durationSec; t += beatInterval) {
    beatsSec.push(Number(t.toFixed(3)));
  }

  return {
    title: 'Midnight Signal',
    aspectRatio: '9:16',
    lutId: 'teal-orange',
    lutIntensity: 0.85,
    filmGrain: 0.22,
    beatShake: 0.45,
    audioAssetId: 'starter-beat-audio',
    clips: [
      {
        id: 'clip-1',
        assetId: 'starter-neon-rain',
        label: 'Tokyo Rain Walk',
        startSec: 0,
        endSec: Number((beatInterval * 12).toFixed(3)),
        trimStartSec: 0,
        transitionIn: 'cut',
        motion: 'ken-burns',
        speed: 1,
      },
      {
        id: 'clip-2',
        assetId: 'starter-studio-synth',
        label: 'Analog Synth Tubes',
        startSec: Number((beatInterval * 12).toFixed(3)),
        endSec: Number((beatInterval * 24).toFixed(3)),
        trimStartSec: 0,
        transitionIn: 'flash',
        motion: 'beat-punch',
        speed: 1,
      },
      {
        id: 'clip-3',
        assetId: 'stage-3d-layer',
        label: '3D Vinyl Stage',
        startSec: Number((beatInterval * 24).toFixed(3)),
        endSec: Number((beatInterval * 36).toFixed(3)),
        trimStartSec: 0,
        transitionIn: 'zoom',
        motion: 'static',
        speed: 1,
      },
      {
        id: 'clip-4',
        assetId: 'starter-desert-dusk',
        label: 'Desert Highway Dusk',
        startSec: Number((beatInterval * 36).toFixed(3)),
        endSec: durationSec,
        trimStartSec: 0,
        transitionIn: 'whip',
        motion: 'handheld',
        speed: 1,
      },
    ],
    lyrics: [
      {
        id: 'lyr-1',
        startSec: 0.5,
        endSec: 4.5,
        text: 'Neon rain on the avenue glass',
        animation: 'slide-up',
      },
      {
        id: 'lyr-2',
        startSec: 4.7,
        endSec: 8.8,
        text: 'Tape loops hum while the midnight fades',
        animation: 'karaoke-glow',
      },
      {
        id: 'lyr-3',
        startSec: 9.0,
        endSec: 14.5,
        text: 'Turn the bass up, feel the floor shake',
        animation: 'pop',
      },
      {
        id: 'lyr-4',
        startSec: 14.8,
        endSec: 21.5,
        text: 'Chasing gold past the desert line',
        animation: 'karaoke-glow',
      },
    ],
    lyricStyle: {
      fontFamily: 'auto',
      fontScale: 1.0,
      colorMode: 'auto-contrast',
      placement: 'smart',
    },
    beatGrid: {
      bpm,
      durationSec,
      beatsSec,
      dropsSec: [Number((beatInterval * 16).toFixed(2)), Number((beatInterval * 32).toFixed(2))],
      risersSec: [Number((beatInterval * 12).toFixed(2)), Number((beatInterval * 28).toFixed(2))],
      waveformPeaks: Array.from({ length: 160 }, (_, i) =>
        Math.min(1, 0.25 + 0.55 * Math.abs(Math.sin(i * 0.42)) + (i % 8 === 0 ? 0.25 : 0))
      ),
      highlights: [
        { id: 'hl-1', kind: 'verse', label: 'Intro Groove', startSec: 0, endSec: 7.7, energy: 0.42 },
        { id: 'hl-2', kind: 'riser', label: 'Riser -> First Drop', startSec: 5.8, endSec: 15.5, energy: 0.78 },
        { id: 'hl-3', kind: 'drop', label: 'Main Chorus Drop', startSec: 7.7, endSec: 23.5, energy: 0.92 },
      ],
    },
    stage3D: {
      theme: 'obsidian-amber',
      cameraPreset: 'wide',
      reactivity: 1.15,
      rotationSpeed: 0.8,
      includeInReel: true,
    },
    directorSummary:
      'Starter 124 BPM beat-locked sequence ready. Upload your clips, song, and lyrics—or hit Generate to build 20 Reel cuts.',
  };
}

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveMediaBlob(id: string, blob: Blob): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(blob, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Non-fatal
  }
}

export async function loadMediaBlob(id: string): Promise<Blob | null> {
  try {
    const db = await openMediaDb();
    return await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as Blob) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteMediaBlob(id: string): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Non-fatal
  }
}

export function saveProjectToLocal(project: StudioProject): void {
  try {
    localStorage.setItem(PROJECT_KEY, JSON.stringify(project));
  } catch {
    // Ignore quota
  }
}

export function loadProjectFromLocal(): StudioProject | null {
  try {
    const raw = localStorage.getItem(PROJECT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as StudioProject;
  } catch {
    return null;
  }
}

export function saveAssetsMetaToLocal(assets: MediaAsset[]): void {
  try {
    const custom = assets
      .filter((a) => a.source !== 'starter' && a.source !== 'procedural')
      .map((a) => ({
        ...a,
        url: a.url.startsWith('data:') && a.url.length < 200000 ? a.url : '',
      }));
    localStorage.setItem(ASSETS_META_KEY, JSON.stringify(custom));
  } catch {
    // Ignore quota
  }
}

function isSafeMediaAssetUrl(url: string): boolean {
  if (!url) return false;
  if (url.startsWith('blob:') || url.startsWith('/src/') || url.startsWith('/api/') || url.startsWith('procedural://')) {
    return true;
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(url)) {
    return true;
  }
  return false;
}

export async function restoreCustomAssetsFromLocal(): Promise<MediaAsset[]> {
  try {
    const raw = localStorage.getItem(ASSETS_META_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const metas = parsed as MediaAsset[];
    const hydrated: MediaAsset[] = [];
    for (const meta of metas) {
      if (!meta || typeof meta.id !== 'string') continue;
      const blob = await loadMediaBlob(meta.id);
      if (blob) {
        hydrated.push({ ...meta, url: URL.createObjectURL(blob) });
      } else if (typeof meta.url === 'string' && isSafeMediaAssetUrl(meta.url)) {
        hydrated.push(meta);
      }
    }
    return hydrated;
  } catch {
    return [];
  }
}

// Saved Songs Vault (stores song + its synced lyrics + beatGrid!)
export function loadSavedSongsFromLocal(): SavedSongRecord[] {
  try {
    const raw = localStorage.getItem(SAVED_SONGS_KEY);
    return raw ? (JSON.parse(raw) as SavedSongRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveSongsListToLocal(songs: SavedSongRecord[]): void {
  try {
    localStorage.setItem(SAVED_SONGS_KEY, JSON.stringify(songs));
  } catch {
    // Ignore quota
  }
}

// Saved Reference Videos Vault
export function loadSavedRefsFromLocal(): ReferenceAnalysis[] {
  try {
    const raw = localStorage.getItem(SAVED_REFS_KEY);
    return raw ? (JSON.parse(raw) as ReferenceAnalysis[]) : [];
  } catch {
    return [];
  }
}

export function saveRefsListToLocal(refs: ReferenceAnalysis[]): void {
  try {
    // Keyframes are small ~10KB JPEGs, safe to store up to 8 saved references
    localStorage.setItem(SAVED_REFS_KEY, JSON.stringify(refs.slice(0, 8)));
  } catch {
    // Ignore quota
  }
}

// Persisted Generated Variations
export function loadSavedVariations(): GeneratedVariation[] {
  try {
    const raw = localStorage.getItem(VARIATIONS_KEY);
    return raw ? (JSON.parse(raw) as GeneratedVariation[]) : [];
  } catch {
    return [];
  }
}

export function saveVariationsToLocal(vars: GeneratedVariation[]): void {
  try {
    localStorage.setItem(VARIATIONS_KEY, JSON.stringify(vars));
  } catch {
    // Ignore quota
  }
}

export async function computeAudioFingerprint(blob: Blob): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && blob.size <= 120 * 1024 * 1024) {
      const buf = await blob.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below
  }
  const head = await blob.slice(0, 65536).arrayBuffer();
  const tail = await blob.slice(Math.max(0, blob.size - 65536), blob.size).arrayBuffer();
  const hBytes = new Uint8Array(head);
  const tBytes = new Uint8Array(tail);
  let acc = blob.size;
  for (let i = 0; i < hBytes.length; i += 64) acc = (acc * 31 + hBytes[i]) >>> 0;
  for (let i = 0; i < tBytes.length; i += 64) acc = (acc * 31 + tBytes[i]) >>> 0;
  return `approx-${blob.size}-${acc.toString(16)}`;
}

export function getBackendSongAudioUrl(id: string): string {
  return `/api/songs/${encodeURIComponent(id)}/audio`;
}

export async function fetchSavedSongsFromBackend(): Promise<SavedSongRecord[]> {
  try {
    const res = await fetch('/api/songs');
    if (!res.ok) return [];
    const data = (await res.json()) as { songs?: SavedSongRecord[] };
    return Array.isArray(data.songs) ? data.songs : [];
  } catch {
    return [];
  }
}

export async function saveSongRecordToBackend(
  record: SavedSongRecord
): Promise<SavedSongRecord | null> {
  try {
    const res = await fetch('/api/songs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { song?: SavedSongRecord };
    return data.song ?? null;
  } catch {
    return null;
  }
}

export async function uploadSongAudioToBackend(
  id: string,
  blob: Blob,
  mimeType?: string,
  fileName?: string
): Promise<boolean> {
  try {
    const res = await fetch(`/api/songs/${encodeURIComponent(id)}/audio`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/octet-stream',
        'x-mime-type': mimeType || blob.type || 'audio/mpeg',
        'x-file-name': encodeURIComponent(fileName || `${id}.audio`),
      },
      body: blob,
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function deleteSavedSongFromBackend(id: string): Promise<void> {
  try {
    await fetch(`/api/songs/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch {
    // Non-fatal
  }
}

const DISMISSED_STARTERS_KEY = 'cutpulse_dismissed_starters_v1';

export function loadDismissedStartersFromLocal(): string[] {
  try {
    const raw = localStorage.getItem(DISMISSED_STARTERS_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export function saveDismissedStartersToLocal(ids: string[]): void {
  try {
    localStorage.setItem(DISMISSED_STARTERS_KEY, JSON.stringify(ids));
  } catch {
    // Ignore quota
  }
}

export async function fetchDismissedStartersFromBackend(): Promise<string[]> {
  try {
    const res = await fetch('/api/starters/dismissed');
    if (!res.ok) return [];
    const data = (await res.json()) as { ids?: string[] };
    return Array.isArray(data.ids) ? data.ids : [];
  } catch {
    return [];
  }
}

export async function dismissStarterInBackend(id: string): Promise<void> {
  try {
    await fetch('/api/starters/dismiss', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
  } catch {
    // Non-fatal
  }
}

const ACTIVE_CLIPS_KEY = 'cutpulse_active_clip_ids_v1';

export function loadActiveClipIdsFromLocal(): string[] | null {
  try {
    const raw = localStorage.getItem(ACTIVE_CLIPS_KEY);
    if (raw === null) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : null;
  } catch {
    return null;
  }
}

export function saveActiveClipIdsToLocal(ids: string[]): void {
  try {
    localStorage.setItem(ACTIVE_CLIPS_KEY, JSON.stringify(ids));
  } catch {
    // Ignore quota
  }
}
