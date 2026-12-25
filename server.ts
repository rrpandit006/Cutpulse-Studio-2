import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import { LiveServerMessage, Modality } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import fs from 'fs';
import {
  aiEditVariation,
  analyzePossibleCuts,
  analyzeSongHighlightsMultiChannel,
  analyzeVideoHighlightsWithGemini,
  createGeminiClient,
  directorLiveTools,
  formatGeminiError,
  generateDirectorEditPlan,
  researchReelTrends,
  syncLyricsWithAudio,
  trackClipSubjectsWithGemini,
  transcribeArtistAudio,
} from './server/gemini.js';
import {
  BackendSongRecord,
  deleteSavedSong,
  dismissStarterId,
  getDismissedStarterIds,
  isValidSongId,
  listSavedSongs,
  resolveSongAudioPath,
  sanitizeAudioMimeType,
  saveSongAudioBuffer,
  upsertSavedSong,
} from './server/songVault.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  // Baseline HTTP security headers (preserve iFrame embedding by omitting X-Frame-Options)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=()');
    next();
  });

  // Raw binary upload for song audio persistence (registered before JSON parser)
  app.put(
    '/api/songs/:id/audio',
    express.raw({ type: '*/*', limit: '250mb' }),
    (req, res) => {
      try {
        const { id } = req.params;
        if (!isValidSongId(id)) {
          res.status(400).json({ error: 'Invalid song ID.' });
          return;
        }
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          res.status(400).json({ error: 'Audio binary payload is required.' });
          return;
        }
        const mimeType = sanitizeAudioMimeType(
          String(req.headers['x-mime-type'] || req.headers['content-type'] || 'audio/mpeg')
        );
        const rawEncodedName = String(req.headers['x-file-name'] || '');
        let fileName: string | undefined;
        try {
          fileName = rawEncodedName ? decodeURIComponent(rawEncodedName) : undefined;
        } catch {
          fileName = undefined;
        }
        const saved = saveSongAudioBuffer(id, req.body, mimeType, fileName);
        res.json({ ok: true, ...saved });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save song audio.' });
      }
    }
  );

  // Support base64 media payloads up to 50MB
  app.use(express.json({ limit: '50mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Backend Saved Songs + Synced Lyrics Vault
  app.get('/api/songs', (_req, res) => {
    try {
      const songs = listSavedSongs();
      res.json({ songs });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load saved songs.' });
    }
  });

  app.post('/api/songs', (req, res) => {
    try {
      const payload = req.body as BackendSongRecord;
      if (!payload || !payload.id || !isValidSongId(payload.id) || !payload.name) {
        res.status(400).json({ error: 'Valid song id and name are required.' });
        return;
      }
      const saved = upsertSavedSong(payload);
      res.json({ song: saved });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save synced song.' });
    }
  });

  app.get('/api/songs/:id/audio', (req, res) => {
    const resolved = resolveSongAudioPath(req.params.id);
    if (!resolved) {
      res.status(404).json({ error: 'Saved song audio not found.' });
      return;
    }

    const stat = fs.statSync(resolved.filePath);
    const total = stat.size;
    const range = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', resolved.mimeType || 'audio/mpeg');
    res.setHeader('Cache-Control', 'no-cache');

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = Math.max(0, parseInt(parts[0], 10) || 0);
      const end = parts[1] ? Math.min(total - 1, parseInt(parts[1], 10)) : total - 1;
      if (start >= total || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(resolved.filePath, { start, end }).pipe(res);
      return;
    }

    res.setHeader('Content-Length', String(total));
    fs.createReadStream(resolved.filePath).pipe(res);
  });

  app.delete('/api/songs/:id', (req, res) => {
    const { id } = req.params;
    if (!isValidSongId(id)) {
      res.status(400).json({ error: 'Invalid song ID.' });
      return;
    }
    deleteSavedSong(id);
    res.json({ ok: true });
  });

  app.get('/api/starters/dismissed', (_req, res) => {
    res.json({ ids: getDismissedStarterIds() });
  });

  app.post('/api/starters/dismiss', (req, res) => {
    const id = String(req.body?.id || '');
    if (!isValidSongId(id)) {
      res.status(400).json({ error: 'Invalid starter id.' });
      return;
    }
    const ids = dismissStarterId(id);
    res.json({ ids });
  });

  app.post('/api/director/plan', async (req, res) => {
    try {
      const plan = await generateDirectorEditPlan(req.body);
      res.json(plan);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/director/analyze-cuts', async (req, res) => {
    try {
      const report = await analyzePossibleCuts(req.body);
      res.json(report);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/director/edit-variation', async (req, res) => {
    try {
      const edited = await aiEditVariation(req.body);
      res.json(edited);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/director/trends', async (req, res) => {
    try {
      const { query, genreMood } = req.body ?? {};
      const result = await researchReelTrends(query || '', genreMood || '');
      res.json(result);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/audio/analyze-song-highlights', async (req, res) => {
    try {
      const {
        durationSec,
        bpm,
        dropsSec,
        risersSec,
        waveformPeaks,
        lyricCues,
        vocalPhrases,
        base64Audio,
        mimeType,
        creativePrompt,
      } = req.body ?? {};
      const safeDuration = Number(durationSec);
      const safeBpm = Number(bpm);
      if (!Number.isFinite(safeDuration) || safeDuration <= 0) {
        res.status(400).json({ error: 'Valid song durationSec is required for highlight analysis.' });
        return;
      }
      const safeMime = mimeType ? sanitizeAudioMimeType(String(mimeType)) : undefined;
      const safeAudio =
        typeof base64Audio === 'string' && base64Audio.length <= 28_000_000
          ? base64Audio
          : undefined;
      const result = await analyzeSongHighlightsMultiChannel({
        durationSec: Math.min(3600, safeDuration),
        bpm: Number.isFinite(safeBpm) && safeBpm > 20 ? Math.min(300, safeBpm) : 120,
        dropsSec: Array.isArray(dropsSec) ? dropsSec.slice(0, 40) : [],
        risersSec: Array.isArray(risersSec) ? risersSec.slice(0, 40) : [],
        waveformPeaks: Array.isArray(waveformPeaks) ? waveformPeaks.slice(0, 200) : [],
        lyricCues: Array.isArray(lyricCues) ? lyricCues.slice(0, 120) : [],
        vocalPhrases: Array.isArray(vocalPhrases) ? vocalPhrases.slice(0, 80) : [],
        base64Audio: safeAudio,
        mimeType: safeMime,
        creativePrompt: typeof creativePrompt === 'string' ? creativePrompt.slice(0, 600) : '',
      });
      res.json(result);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/audio/sync-lyrics', async (req, res) => {
    try {
      const {
        base64Audio,
        mimeType,
        lyricsLines,
        durationSec,
        bpm,
        beatsSec,
        dropsSec,
        vocalPhrases,
        vocalOnsetsSec,
        vocalEnvelope,
        lockedAnchors,
      } = req.body ?? {};
      if (
        typeof base64Audio !== 'string' ||
        base64Audio.length === 0 ||
        !Array.isArray(lyricsLines) ||
        lyricsLines.length === 0
      ) {
        res.status(400).json({ error: 'Song audio and lyric lines are required for sync.' });
        return;
      }
      const result = await syncLyricsWithAudio({
        base64Audio,
        mimeType: sanitizeAudioMimeType(String(mimeType || 'audio/wav')),
        lyricsLines: lyricsLines.slice(0, 400).map((l) => String(l).slice(0, 400)),
        durationSec: Math.max(1, Math.min(3600, Number(durationSec) || 30)),
        bpm: Number(bpm) || undefined,
        beatsSec: Array.isArray(beatsSec) ? beatsSec.slice(0, 300) : undefined,
        dropsSec: Array.isArray(dropsSec) ? dropsSec.slice(0, 60) : undefined,
        vocalPhrases: Array.isArray(vocalPhrases) ? vocalPhrases.slice(0, 120) : undefined,
        vocalOnsetsSec: Array.isArray(vocalOnsetsSec) ? vocalOnsetsSec.slice(0, 400) : undefined,
        vocalEnvelope: Array.isArray(vocalEnvelope) ? vocalEnvelope.slice(0, 3000) : undefined,
        lockedAnchors: Array.isArray(lockedAnchors) ? lockedAnchors.slice(0, 400) : undefined,
      });
      res.json(result);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/video/track-subjects', async (req, res) => {
    try {
      const { clipName, width, height, frames } = req.body ?? {};
      if (!Array.isArray(frames) || frames.length === 0) {
        res.status(400).json({ error: 'Sampled frames are required for character tracking.' });
        return;
      }
      const result = await trackClipSubjectsWithGemini({
        clipName: String(clipName || 'Clip').slice(0, 160),
        width: Number(width) || 1920,
        height: Number(height) || 1080,
        frames: frames.slice(0, 10),
      });
      res.json(result);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/video/analyze-highlights', async (req, res) => {
    try {
      const { fileName, durationSec, targetCount, candidates } = req.body ?? {};
      if (!Array.isArray(candidates) || candidates.length === 0) {
        res.status(400).json({ error: 'Candidate frames are required for highlight analysis.' });
        return;
      }
      const result = await analyzeVideoHighlightsWithGemini({
        fileName: String(fileName || 'video').slice(0, 160),
        durationSec: Math.max(1, Math.min(36000, Number(durationSec) || 60)),
        targetCount: Math.max(1, Math.min(30, Number(targetCount) || 10)),
        candidates: candidates.slice(0, 24),
      });
      res.json(result);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/audio/transcribe', async (req, res) => {
    try {
      const { base64Audio, mimeType } = req.body ?? {};
      if (
        typeof base64Audio !== 'string' ||
        base64Audio.length === 0 ||
        base64Audio.length > 28_000_000 ||
        typeof mimeType !== 'string'
      ) {
        res.status(400).json({ error: 'Valid audio data and mimeType are required.' });
        return;
      }
      const safeMime = sanitizeAudioMimeType(mimeType);
      const result = await transcribeArtistAudio(base64Audio, safeMime);
      res.json(result);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      if (req.originalUrl.startsWith('/api/') || req.originalUrl.startsWith('/ws/')) {
        next();
        return;
      }
      try {
        const fs = await import('fs');
        const htmlPath = path.resolve(__dirname, 'index.html');
        let template = fs.readFileSync(htmlPath, 'utf-8');
        template = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (e) {
        vite.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);

  // WebSocket bridge for Gemini Live Voice Director (/ws/live)
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });

  server.on('upgrade', (request, socket, head) => {
    const urlPath = request.url?.split('?')[0];
    if (urlPath !== '/ws/live') {
      socket.destroy();
      return;
    }

    // Validate WebSocket upgrade origin matches request host/forwarded host
    const originHeader = request.headers.origin;
    if (originHeader) {
      try {
        const originHost = new URL(originHeader).host.toLowerCase();
        const forwardedHost = String(request.headers['x-forwarded-host'] || '')
          .split(',')[0]
          .trim()
          .toLowerCase();
        const rawHost = String(request.headers.host || '').toLowerCase();
        if (originHost !== rawHost && (!forwardedHost || originHost !== forwardedHost)) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }
      } catch {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', async (clientWs) => {
    let session: Awaited<ReturnType<ReturnType<typeof createGeminiClient>['live']['connect']>> | null = null;
    try {
      const ai = createGeminiClient();
      session = await ai.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Zephyr' },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          tools: [{ functionDeclarations: directorLiveTools }],
          systemInstruction:
            'You are CutPulse, a concise, visionary music video and Reels Creative Director collaborating live with an artist. Help them dial in beat-synced cuts, LUT color grades (teal-orange, kodak-2383, neon-noir, warm-vhs, bleach-bypass), motion intensity, 9:16 vs 16:9 aspect ratio, and the 3D stage visualizer. When they ask to change the look or pacing, call the matching tool immediately and confirm concisely in 1-2 sentences.',
        },
        callbacks: {
          onopen: () => {
            if (clientWs.readyState === clientWs.OPEN) {
              clientWs.send(JSON.stringify({ ready: true }));
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (clientWs.readyState !== clientWs.OPEN) return;

            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(
                JSON.stringify({ inputTranscript: content.inputTranscription.text })
              );
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(
                JSON.stringify({ outputTranscript: content.outputTranscription.text })
              );
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ interrupted: true }));
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
              }
            }
            if (message.toolCall?.functionCalls && message.toolCall.functionCalls.length > 0) {
              const calls = message.toolCall.functionCalls;
              clientWs.send(JSON.stringify({ toolCalls: calls }));
              session?.sendToolResponse({
                functionResponses: calls.map((call) => ({
                  id: call.id,
                  name: call.name,
                  response: { ok: true, applied: call.args ?? {} },
                })),
              });
            }
          },
          onerror: (err) => {
            const formatted = formatGeminiError(err);
            if (clientWs.readyState === clientWs.OPEN) {
              clientWs.send(JSON.stringify({ error: formatted.message }));
            }
          },
          onclose: () => {
            if (clientWs.readyState === clientWs.OPEN) {
              clientWs.send(JSON.stringify({ closed: true }));
            }
          },
        },
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      if (clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify({ error: formatted.message }));
      }
      clientWs.close();
      return;
    }

    clientWs.on('message', (raw) => {
      if (!session) return;
      try {
        const msg = JSON.parse(raw.toString()) as { audio?: unknown; text?: unknown };
        if (typeof msg.audio === 'string' && msg.audio.length > 0 && msg.audio.length <= 700_000) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (typeof msg.text === 'string' && msg.text.length > 0 && msg.text.length <= 4000) {
          session.sendRealtimeInput({ text: msg.text });
        }
      } catch {
        // Ignore malformed frames
      }
    });

    clientWs.on('close', () => {
      try {
        session?.close();
      } catch {
        // Ignore close errors
      }
    });
  });

  server.listen(port, '0.0.0.0', () => {
    console.log(`CutPulse Studio server running on http://0.0.0.0:${port}`);
  });
}

startServer();
