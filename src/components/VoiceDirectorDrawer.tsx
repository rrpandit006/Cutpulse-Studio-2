import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Send, X } from 'lucide-react';
import { AspectRatio, LutId, Stage3DConfig } from '../types/studio';

interface VoiceDirectorDrawerProps {
  open: boolean;
  onClose: () => void;
  onVoiceStateChange: (active: boolean) => void;
  onApplyLut: (lutId: LutId) => void;
  onSetAspectRatio: (ar: AspectRatio) => void;
  onToggle3DStage: (patch: Partial<Stage3DConfig>) => void;
}

function float32ToPcm16Base64(input: Float32Array): string {
  const buffer = new ArrayBuffer(input.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export const VoiceDirectorDrawer: React.FC<VoiceDirectorDrawerProps> = ({
  open,
  onClose,
  onVoiceStateChange,
  onApplyLut,
  onSetAspectRatio,
  onToggle3DStage,
}) => {
  const [liveConnected, setLiveConnected] = useState(false);
  const [liveConnecting, setLiveConnecting] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [textInput, setTextInput] = useState('');
  const [transcriptLog, setTranscriptLog] = useState<
    Array<{ role: 'artist' | 'director' | 'action'; text: string }>
  >([]);

  const wsRef = useRef<WebSocket | null>(null);
  const inAudioCtxRef = useRef<AudioContext | null>(null);
  const outAudioCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextPlayTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);

  const handlersRef = useRef({ onApplyLut, onSetAspectRatio, onToggle3DStage });
  handlersRef.current = { onApplyLut, onSetAspectRatio, onToggle3DStage };

  const stopLiveSession = () => {
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {
        // ignore
      }
    });
    activeSourcesRef.current = [];
    processorRef.current?.disconnect();
    processorRef.current = null;
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    if (inAudioCtxRef.current && inAudioCtxRef.current.state !== 'closed') {
      void inAudioCtxRef.current.close();
    }
    inAudioCtxRef.current = null;
    if (outAudioCtxRef.current && outAudioCtxRef.current.state !== 'closed') {
      void outAudioCtxRef.current.close();
    }
    outAudioCtxRef.current = null;
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setLiveConnected(false);
    setLiveConnecting(false);
    onVoiceStateChange(false);
  };

  useEffect(() => {
    return () => stopLiveSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const playPcm24kChunk = (base64: string) => {
    const outCtx = outAudioCtxRef.current;
    if (!outCtx) return;
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const view = new DataView(bytes.buffer);
    const sampleCount = Math.floor(bytes.length / 2);
    const floatSamples = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      floatSamples[i] = view.getInt16(i * 2, true) / 32768;
    }

    const audioBuffer = outCtx.createBuffer(1, sampleCount, 24000);
    audioBuffer.getChannelData(0).set(floatSamples);

    const src = outCtx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(outCtx.destination);

    const now = outCtx.currentTime;
    const startAt = Math.max(now + 0.02, nextPlayTimeRef.current);
    src.start(startAt);
    nextPlayTimeRef.current = startAt + audioBuffer.duration;
    activeSourcesRef.current.push(src);
    src.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== src);
    };
  };

  const startLiveSession = async () => {
    setLiveError(null);
    setLiveConnecting(true);
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const inCtx = new AudioCtx({ sampleRate: 16000 });
      const outCtx = new AudioCtx({ sampleRate: 24000 });
      inAudioCtxRef.current = inCtx;
      outAudioCtxRef.current = outCtx;
      nextPlayTimeRef.current = 0;

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/live`);
      wsRef.current = ws;

      ws.onopen = () => {
        const source = inCtx.createMediaStreamSource(stream);
        const processor = inCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;
        source.connect(processor);
        processor.connect(inCtx.destination);
        processor.onaudioprocess = (e) => {
          if (ws.readyState === WebSocket.OPEN) {
            const b64 = float32ToPcm16Base64(e.inputBuffer.getChannelData(0));
            ws.send(JSON.stringify({ audio: b64 }));
          }
        };
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.ready) {
          setLiveConnecting(false);
          setLiveConnected(true);
          onVoiceStateChange(true);
        }
        if (msg.error) {
          setLiveError(msg.error);
          stopLiveSession();
        }
        if (msg.audio) playPcm24kChunk(msg.audio);
        if (msg.interrupted) {
          activeSourcesRef.current.forEach((s) => {
            try {
              s.stop();
            } catch {
              // ignore
            }
          });
          activeSourcesRef.current = [];
          if (outAudioCtxRef.current) nextPlayTimeRef.current = outAudioCtxRef.current.currentTime;
        }
        if (msg.inputTranscript) {
          setTranscriptLog((prev) => [
            ...prev.slice(-18),
            { role: 'artist', text: msg.inputTranscript },
          ]);
        }
        if (msg.outputTranscript) {
          setTranscriptLog((prev) => [
            ...prev.slice(-18),
            { role: 'director', text: msg.outputTranscript },
          ]);
        }
        if (msg.toolCalls) {
          for (const call of msg.toolCalls as Array<{
            name?: string;
            args?: Record<string, unknown>;
          }>) {
            const args = call.args || {};
            if (call.name === 'apply_lut' && typeof args.lutId === 'string') {
              handlersRef.current.onApplyLut(args.lutId as LutId);
              setTranscriptLog((prev) => [
                ...prev,
                { role: 'action', text: `Applied LUT: ${String(args.lutId)}` },
              ]);
            } else if (call.name === 'set_aspect_ratio' && typeof args.aspectRatio === 'string') {
              handlersRef.current.onSetAspectRatio(
                args.aspectRatio === '16:9' ? '16:9' : '9:16'
              );
              setTranscriptLog((prev) => [
                ...prev,
                { role: 'action', text: `Format set to ${String(args.aspectRatio)}` },
              ]);
            } else if (call.name === 'toggle_3d_stage') {
              handlersRef.current.onToggle3DStage({
                includeInReel: Boolean(args.enabled),
                ...(typeof args.theme === 'string'
                  ? { theme: args.theme as Stage3DConfig['theme'] }
                  : {}),
              });
              setTranscriptLog((prev) => [
                ...prev,
                { role: 'action', text: `3D Stage ${args.enabled ? 'included' : 'excluded'}` },
              ]);
            }
          }
        }
      };

      ws.onerror = () => {
        setLiveError('Live voice connection closed unexpectedly.');
        stopLiveSession();
      };
      ws.onclose = () => {
        setLiveConnected(false);
        setLiveConnecting(false);
        onVoiceStateChange(false);
      };
    } catch (err) {
      setLiveError(
        err instanceof Error ? err.message : 'Microphone permission is required for Live Voice.'
      );
      stopLiveSession();
    }
  };

  const sendText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!textInput.trim() || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    const text = textInput.trim();
    wsRef.current.send(JSON.stringify({ text }));
    setTranscriptLog((prev) => [...prev.slice(-18), { role: 'artist', text }]);
    setTextInput('');
  };

  if (!open) return null;

  return (
    <div className="fixed inset-y-0 right-0 z-50 w-full max-w-[400px] bg-[#13161D] border-l border-white/10 shadow-2xl flex flex-col pb-safe">
      <div className="h-14 px-4 sm:px-5 border-b border-white/10 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-white">Live Voice Creative Director</h2>
        <button
          type="button"
          onClick={onClose}
          className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 flex items-center justify-center"
        >
          <X className="w-5 h-5 sm:w-4 sm:h-4" />
        </button>
      </div>

      <div className="p-4 sm:p-5 flex-1 flex flex-col gap-4 overflow-hidden">
        <p className="text-xs text-zinc-400 leading-relaxed">
          Talk hands-free while crafting your Reel. Ask for mood ideas, switch LUT grades, toggle
          9:16 vs 16:9, or include the 3D Vinyl Stage.
        </p>

        {!liveConnected ? (
          <button
            type="button"
            onClick={() => void startLiveSession()}
            disabled={liveConnecting}
            className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] sm:min-h-0 sm:py-2.5 rounded-xl sm:rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-zinc-950 text-xs font-semibold"
          >
            <Mic className="w-4 h-4" />
            {liveConnecting ? 'Connecting Live Session...' : 'Start Live Voice Session'}
          </button>
        ) : (
          <button
            type="button"
            onClick={stopLiveSession}
            className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] sm:min-h-0 sm:py-2.5 rounded-xl sm:rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
          >
            <MicOff className="w-4 h-4" />
            End Voice Session
          </button>
        )}

        {liveError && (
          <p className="text-xs text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded-lg p-3">
            {liveError}
          </p>
        )}

        <div className="flex-1 rounded-lg bg-[#0B0D11] border border-white/10 p-3 overflow-y-auto space-y-2">
          {transcriptLog.length === 0 && (
            <p className="text-xs text-zinc-500">
              Voice conversation transcript and live director adjustments appear here.
            </p>
          )}
          {transcriptLog.map((item, idx) => (
            <div
              key={idx}
              className={`text-xs leading-relaxed ${
                item.role === 'action'
                  ? 'text-amber-300 font-mono-tabular'
                  : item.role === 'artist'
                  ? 'text-zinc-300'
                  : 'text-white'
              }`}
            >
              <span className="text-zinc-500 mr-1.5">
                {item.role === 'artist'
                  ? 'You:'
                  : item.role === 'director'
                  ? 'Director:'
                  : 'Applied:'}
              </span>
              {item.text}
            </div>
          ))}
        </div>

        {liveConnected && (
          <form onSubmit={sendText} className="flex items-center gap-2">
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="Type a direction..."
              className="flex-1 bg-[#0B0D11] border border-white/10 rounded-lg px-3 min-h-[44px] sm:min-h-0 sm:py-2 text-sm sm:text-xs text-zinc-100 focus:outline-none focus:border-amber-500/60"
            />
            <button
              type="submit"
              className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:p-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 flex items-center justify-center"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
