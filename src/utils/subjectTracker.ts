import { MediaAsset, SubjectKeyframe } from '../types/studio';

export async function probeAssetDimensions(
  url: string,
  type: 'video' | 'image'
): Promise<{ width: number; height: number; durationSec?: number; thumbnailUrl?: string }> {
  if (type === 'image') {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timer = window.setTimeout(() => resolve({ width: 0, height: 0 }), 6000);
      img.onload = () => {
        window.clearTimeout(timer);
        resolve({
          width: img.naturalWidth || 0,
          height: img.naturalHeight || 0,
        });
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        resolve({ width: 0, height: 0 });
      };
      img.src = url;
    });
  }

  const vid = document.createElement('video');
  vid.preload = 'metadata';
  vid.muted = true;
  vid.playsInline = true;
  vid.crossOrigin = 'anonymous';

  const cleanup = () => {
    try {
      vid.pause();
      vid.onloadedmetadata = null;
      vid.onerror = null;
      vid.removeAttribute('src');
      vid.load();
    } catch {
      // ignore
    }
  };

  try {
    const meta = await new Promise<{ width: number; height: number; durationSec: number } | null>(
      (resolve) => {
        const timer = window.setTimeout(() => resolve(null), 12000);
        vid.onloadedmetadata = () => {
          window.clearTimeout(timer);
          resolve({
            width: vid.videoWidth || 0,
            height: vid.videoHeight || 0,
            durationSec: Math.max(1, vid.duration || 6),
          });
        };
        vid.onerror = () => {
          window.clearTimeout(timer);
          resolve(null);
        };
        vid.src = url;
      }
    );

    if (!meta) return { width: 0, height: 0 };

    let thumbnailUrl: string | undefined;
    try {
      const seekTarget = Math.min(1.0, Math.max(0.1, meta.durationSec * 0.1));
      await new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(t);
          vid.removeEventListener('seeked', done);
          resolve();
        };
        const t = window.setTimeout(done, 2500);
        vid.addEventListener('seeked', done);
        vid.currentTime = seekTarget;
      });
      if (vid.videoWidth > 0 && vid.videoHeight > 0 && vid.readyState >= 2) {
        const canvas = document.createElement('canvas');
        const scale = 220 / Math.max(1, vid.videoWidth);
        canvas.width = Math.max(110, Math.round(vid.videoWidth * scale));
        canvas.height = Math.max(70, Math.round(vid.videoHeight * scale));
        const ctx = canvas.getContext('2d', { alpha: false });
        if (ctx) {
          ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
          thumbnailUrl = canvas.toDataURL('image/jpeg', 0.65);
        }
        canvas.width = 1;
        canvas.height = 1;
      }
    } catch {
      // Thumbnail optional
    }

    return { ...meta, thumbnailUrl };
  } finally {
    cleanup();
  }
}

async function sampleFramesFromMedia(
  asset: MediaAsset,
  maxFrames = 5
): Promise<{ width: number; height: number; frames: Array<{ timeSec: number; dataUrl: string }> }> {
  if (asset.type === 'image') {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('Image load timeout')), 6000);
      img.onload = () => {
        window.clearTimeout(timer);
        resolve();
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Image load failed'));
      };
      img.src = asset.url;
    });
    const w = img.naturalWidth || asset.width || 1920;
    const h = img.naturalHeight || asset.height || 1080;
    const canvas = document.createElement('canvas');
    const scale = 280 / Math.max(1, w);
    canvas.width = Math.max(140, Math.round(w * scale));
    canvas.height = Math.max(80, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    const out =
      ctx
        ? (ctx.drawImage(img, 0, 0, canvas.width, canvas.height),
          {
            width: w,
            height: h,
            frames: [{ timeSec: 0, dataUrl: canvas.toDataURL('image/jpeg', 0.68) }],
          })
        : { width: w, height: h, frames: [] };
    canvas.width = 1;
    canvas.height = 1;
    return out;
  }

  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.src = asset.url;
  const canvas = document.createElement('canvas');

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('Video metadata timeout')), 12000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Video decode failed'));
      };
    });

    const w = video.videoWidth || asset.width || 1920;
    const h = video.videoHeight || asset.height || 1080;
    const dur = Math.max(1, video.duration || asset.durationSec || 6);
    const scale = 280 / Math.max(1, w);
    canvas.width = Math.max(140, Math.round(w * scale));
    canvas.height = Math.max(80, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    const frames: Array<{ timeSec: number; dataUrl: string }> = [];

    for (let i = 0; i < maxFrames; i++) {
      const t = Number(Math.min(dur - 0.1, ((i + 0.35) / maxFrames) * dur).toFixed(2));
      await new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          video.removeEventListener('seeked', done);
          resolve();
        };
        const timer = window.setTimeout(done, 3000);
        video.addEventListener('seeked', done);
        try {
          video.currentTime = Math.max(0, t);
        } catch {
          done();
        }
      });
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        frames.push({ timeSec: t, dataUrl: canvas.toDataURL('image/jpeg', 0.68) });
      }
    }

    return { width: w, height: h, frames };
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
 * Tracks characters / focal subjects across horizontal footage using Gemini Vision AI
 * so 9:16 vertical Reels zoom and keep characters smoothly centered without black bars.
 */
export async function trackAssetSubjects(asset: MediaAsset): Promise<{
  width: number;
  height: number;
  subjectTrack: SubjectKeyframe[];
}> {
  const defaultTrack: SubjectKeyframe[] = [
    { timeSec: 0, focusX: 0.5, focusY: 0.44, zoomBoost: 1.05 },
  ];

  try {
    const sampled = await sampleFramesFromMedia(asset, asset.type === 'image' ? 1 : 5);
    if (sampled.frames.length === 0) {
      return {
        width: sampled.width || asset.width || 1920,
        height: sampled.height || asset.height || 1080,
        subjectTrack: defaultTrack,
      };
    }

    // Only run AI character tracking when horizontal (or square-wide) footage needs smart vertical framing
    if (sampled.width <= sampled.height) {
      return {
        width: sampled.width,
        height: sampled.height,
        subjectTrack: [{ timeSec: 0, focusX: 0.5, focusY: 0.45, zoomBoost: 1.0 }],
      };
    }

    const res = await fetch('/api/video/track-subjects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clipName: asset.name,
        width: sampled.width,
        height: sampled.height,
        frames: sampled.frames,
      }),
    });

    if (!res.ok) {
      return {
        width: sampled.width,
        height: sampled.height,
        subjectTrack: defaultTrack,
      };
    }

    const data = await res.json();
    const keyframes = Array.isArray(data.keyframes) && data.keyframes.length > 0
      ? (data.keyframes as SubjectKeyframe[])
      : defaultTrack;

    return {
      width: sampled.width,
      height: sampled.height,
      subjectTrack: keyframes,
    };
  } catch {
    return {
      width: asset.width || 0,
      height: asset.height || 0,
      subjectTrack: defaultTrack,
    };
  }
}
