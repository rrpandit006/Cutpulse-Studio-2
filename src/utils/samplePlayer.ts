/**
 * Sample-accurate Web Audio API playback engine for Lyric Sync & Variation Preview.
 * Uses the exact same AudioContext.decodeAudioData() PCM timeline used by beat analysis
 * and AI lyric alignment—eliminating HTMLAudioElement VBR MP3 seek drift and stale-seek leaks.
 */
export class SampleAccuratePlayer {
  private ctx: AudioContext | null = null;
  private buffer: AudioBuffer | null = null;
  private loadedUrl: string | null = null;
  private loadPromise: Promise<AudioBuffer | null> | null = null;

  private activeSource: AudioBufferSourceNode | null = null;
  private sessionId = 0;

  private isPlayingState = false;
  private isLooping = false;
  private rangeStart = 0;
  private rangeEnd = 0;
  private ctxStartTime = 0;
  private pausedAtSec = 0;

  private ensureContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    return this.ctx;
  }

  async loadUrl(url: string): Promise<AudioBuffer | null> {
    if (this.loadedUrl === url && this.buffer) {
      return this.buffer;
    }
    if (this.loadedUrl === url && this.loadPromise) {
      return this.loadPromise;
    }

    this.stopSourceOnly();
    this.loadedUrl = url;
    this.buffer = null;
    this.pausedAtSec = 0;

    let promise: Promise<AudioBuffer | null> | null = null;
    promise = (async () => {
      try {
        const res = await fetch(url);
        const arr = await res.arrayBuffer();
        const ctx = this.ensureContext();
        const decoded = await ctx.decodeAudioData(arr);
        if (this.loadedUrl === url) {
          this.buffer = decoded;
        }
        return decoded;
      } catch {
        return null;
      } finally {
        if (this.loadPromise === promise) {
          this.loadPromise = null;
        }
      }
    })();

    this.loadPromise = promise;
    return promise;
  }

  getDuration(fallback = 0): number {
    return this.buffer ? this.buffer.duration : fallback;
  }

  isPlaying(): boolean {
    return this.isPlayingState;
  }

  getCurrentTime(): number {
    if (!this.isPlayingState || !this.ctx) {
      return this.pausedAtSec;
    }
    const elapsed = Math.max(0, this.ctx.currentTime - this.ctxStartTime);
    if (this.isLooping) {
      const span = Math.max(0.1, this.rangeEnd - this.rangeStart);
      return this.rangeStart + (elapsed % span);
    }
    return Math.min(this.rangeEnd, this.rangeStart + elapsed);
  }

  private stopSourceOnly() {
    this.sessionId += 1;
    if (this.activeSource) {
      try {
        this.activeSource.onended = null;
        this.activeSource.stop();
        this.activeSource.disconnect();
      } catch {
        // Ignore already-stopped source
      }
      this.activeSource = null;
    }
    this.isPlayingState = false;
  }

  pause(resetToSec?: number) {
    const current = resetToSec !== undefined ? resetToSec : this.getCurrentTime();
    this.stopSourceOnly();
    this.pausedAtSec = Math.max(0, current);
  }

  async playRange(
    url: string,
    startSec: number,
    endSec: number,
    options?: {
      loop?: boolean;
      onEnded?: (resetSec: number) => void;
    }
  ): Promise<boolean> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }

    const buf = await this.loadUrl(url);
    if (!buf) return false;

    this.stopSourceOnly();
    const mySession = this.sessionId;

    const totalDur = buf.duration;
    const clampedStart = Math.max(0, Math.min(Math.max(0, totalDur - 0.1), startSec));
    const clampedEnd = Math.min(totalDur, Math.max(clampedStart + 0.1, endSec));
    const playDur = Math.max(0.1, clampedEnd - clampedStart);

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);

    const loop = Boolean(options?.loop);
    this.isLooping = loop;
    this.rangeStart = clampedStart;
    this.rangeEnd = clampedEnd;
    this.pausedAtSec = clampedStart;
    this.ctxStartTime = ctx.currentTime;
    this.activeSource = src;
    this.isPlayingState = true;

    if (loop) {
      src.loop = true;
      src.loopStart = clampedStart;
      src.loopEnd = clampedEnd;
      src.start(0, clampedStart);
    } else {
      src.onended = () => {
        if (this.sessionId !== mySession) return;
        this.activeSource = null;
        this.isPlayingState = false;
        this.pausedAtSec = clampedStart;
        options?.onEnded?.(clampedStart);
      };
      src.start(0, clampedStart, playDur);
    }

    return true;
  }

  dispose() {
    this.stopSourceOnly();
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.buffer = null;
  }
}
