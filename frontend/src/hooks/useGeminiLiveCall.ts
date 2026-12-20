import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type VoiceProfile,
  estimatePitchHz,
  extractSpectralBands,
  scoreVoiceMatch,
} from '../utils/voiceprint';
import type { CharacterVoice } from './useCharacterConfig';

export type CallState = 'idle' | 'connecting' | 'connected' | 'speaking' | 'error';
export type VideoMode = 'none' | 'camera' | 'screen';

export interface TranscriptLine {
  role: 'user' | 'model';
  text: string;
}

export interface ChatHistoryItem {
  role: 'user' | 'assistant';
  content: string;
}

interface UseGeminiLiveCallOptions {
  assistantName: string;
  voice: CharacterVoice;
  memories: string[];
  chatHistory: ChatHistoryItem[];
  voiceProfile?: VoiceProfile | null;
  googleAccessToken?: string;
  onWebResult?: (task: string, resultMarkdown: string) => void;
}

const INPUT_SAMPLE_RATE = 16000;

function downsampleToInt16(buffer: Float32Array, inputRate: number, outputRate: number): Int16Array {
  if (inputRate === outputRate) {
    const out = new Int16Array(buffer.length);
    for (let i = 0; i < buffer.length; i++) {
      const s = Math.max(-1, Math.min(1, buffer[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  const ratio = inputRate / outputRate;
  const newLength = Math.round(buffer.length / ratio);
  const out = new Int16Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;

  while (offsetResult < out.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i++) {
      accum += buffer[i];
      count++;
    }
    const sample = count > 0 ? accum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }

  return out;
}

function int16ToFloat32(pcm: Int16Array): Float32Array<ArrayBuffer> {
  const out = new Float32Array(new ArrayBuffer(pcm.length * 4));
  for (let i = 0; i < pcm.length; i++) {
    out[i] = pcm[i] / 0x8000;
  }
  return out;
}

function base64ToInt16(b64: string): Int16Array {
  const binary = window.atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

function analyserRms(analyser: AnalyserNode | null, scratch: Uint8Array<ArrayBuffer>): number {
  if (!analyser) return 0;
  analyser.getByteTimeDomainData(scratch);
  let sum = 0;
  for (let i = 0; i < scratch.length; i++) {
    const centered = (scratch[i] - 128) / 128;
    sum += centered * centered;
  }
  return Math.min(1, Math.sqrt(sum / scratch.length) * 3.8);
}

export function useGeminiLiveCall({
  assistantName,
  voice,
  memories,
  chatHistory,
  voiceProfile = null,
  googleAccessToken = '',
  onWebResult,
}: UseGeminiLiveCallOptions) {
  const [callState, setCallState] = useState<CallState>('idle');
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [videoMode, setVideoMode] = useState<VideoMode>('none');
  const [videoStream, setVideoStream] = useState<MediaStream | null>(null);
  const [searchingTask, setSearchingTask] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const [voiceSource, setVoiceSource] = useState<'none' | 'user' | 'model'>('none');
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [speakerMatched, setSpeakerMatched] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const videoStreamRef = useRef<MediaStream | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const videoIntervalRef = useRef<number | null>(null);
  const captureCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const inputAnalyserRef = useRef<AnalyserNode | null>(null);
  const playCtxRef = useRef<AudioContext | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextPlayTimeRef = useRef(0);
  const mutedRef = useRef(false);
  const speakerOnRef = useRef(true);
  const speakingTimerRef = useRef<number | null>(null);
  const captionTimerRef = useRef<number | null>(null);
  const timerIntervalRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const smoothedLevelRef = useRef(0);
  const transcriptRef = useRef<TranscriptLine[]>([]);
  const memoriesRef = useRef<string[]>(memories);
  const chatHistoryRef = useRef<ChatHistoryItem[]>(chatHistory);
  const voiceProfileRef = useRef<VoiceProfile | null>(voiceProfile);
  const googleTokenRef = useRef<string>(googleAccessToken);
  const speakerMatchedRef = useRef<boolean | null>(null);
  const onWebResultRef = useRef(onWebResult);

  useEffect(() => {
    memoriesRef.current = memories;
  }, [memories]);

  useEffect(() => {
    chatHistoryRef.current = chatHistory;
  }, [chatHistory]);

  useEffect(() => {
    voiceProfileRef.current = voiceProfile;
  }, [voiceProfile]);

  useEffect(() => {
    googleTokenRef.current = googleAccessToken;
  }, [googleAccessToken]);

  useEffect(() => {
    onWebResultRef.current = onWebResult;
  }, [onWebResult]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    speakerOnRef.current = speakerOn;
    const gain = gainNodeRef.current;
    const ctx = playCtxRef.current;
    if (gain && ctx) {
      gain.gain.setTargetAtTime(speakerOn ? 1 : 0, ctx.currentTime, 0.03);
    }
  }, [speakerOn]);

  const stopVideo = useCallback(() => {
    if (videoIntervalRef.current) {
      window.clearInterval(videoIntervalRef.current);
      videoIntervalRef.current = null;
    }
    if (videoElRef.current) {
      videoElRef.current.srcObject = null;
      videoElRef.current = null;
    }
    if (videoStreamRef.current) {
      videoStreamRef.current.getTracks().forEach((t) => t.stop());
      videoStreamRef.current = null;
    }
    setVideoStream(null);
    setVideoMode('none');
  }, []);

  const startVideoStream = useCallback(
    (stream: MediaStream, mode: 'camera' | 'screen') => {
      stopVideo();
      videoStreamRef.current = stream;
      setVideoStream(stream);
      setVideoMode(mode);

      const videoEl = document.createElement('video');
      videoEl.srcObject = stream;
      videoEl.muted = true;
      videoEl.playsInline = true;
      videoEl.play().catch(() => {});
      videoElRef.current = videoEl;

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');

      // Stream compact JPEG frames (~1 fps) to Gemini 4 Live
      videoIntervalRef.current = window.setInterval(() => {
        const ws = wsRef.current;
        if (!ws || ws.readyState !== WebSocket.OPEN || !ctx) return;
        const vw = videoEl.videoWidth;
        const vh = videoEl.videoHeight;
        if (!vw || !vh) return;
        const targetW = Math.min(640, vw);
        const targetH = Math.round((vh / vw) * targetW);
        canvas.width = targetW;
        canvas.height = targetH;
        ctx.drawImage(videoEl, 0, 0, targetW, targetH);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.58);
        const b64 = dataUrl.split(',')[1];
        if (b64) {
          ws.send(JSON.stringify({ type: 'video', data: b64 }));
        }
      }, 1000);

      // Auto-stop if user ends screen sharing from browser chrome
      stream.getVideoTracks().forEach((track) => {
        track.addEventListener('ended', () => {
          stopVideo();
        });
      });
    },
    [stopVideo]
  );

  const toggleCamera = useCallback(async () => {
    if (videoMode === 'camera') {
      stopVideo();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      startVideoStream(stream, 'camera');
    } catch {
      setError('No se pudo acceder a la cámara.');
    }
  }, [videoMode, stopVideo, startVideoStream]);

  const toggleScreen = useCallback(async () => {
    if (videoMode === 'screen') {
      stopVideo();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { max: 5 } },
        audio: false,
      });
      startVideoStream(stream, 'screen');
    } catch {
      // User cancelled share picker — stay calm without error
    }
  }, [videoMode, stopVideo, startVideoStream]);

  const stopMeterLoop = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    smoothedLevelRef.current = 0;
    setAudioLevel(0);
    setVoiceSource('none');
    setSpeakerMatched(false);
    speakerMatchedRef.current = null;
  }, []);

  const startMeterLoop = useCallback(() => {
    stopMeterLoop();
    const inBuf = new Uint8Array(new ArrayBuffer(256));
    const outBuf = new Uint8Array(new ArrayBuffer(256));
    const spkFreq = new Uint8Array(new ArrayBuffer(512));
    const spkTime = new Float32Array(new ArrayBuffer(1024 * 4));
    let lastEmit = 0;
    let lastVoiceCheck = 0;
    let bandAccum: number[] = [];
    let bandFrames = 0;
    let pitchSamples: number[] = [];
    let lastScoreAvg: number | null = null;

    const tick = (now: number) => {
      const outRaw = speakerOnRef.current ? analyserRms(outputAnalyserRef.current, outBuf) : 0;
      const inRaw = !mutedRef.current ? analyserRms(inputAnalyserRef.current, inBuf) : 0;
      const target = Math.max(outRaw, inRaw * 0.85);

      const alpha = target > smoothedLevelRef.current ? 0.24 : 0.09;
      smoothedLevelRef.current += (target - smoothedLevelRef.current) * alpha;
      if (smoothedLevelRef.current < 0.004) smoothedLevelRef.current = 0;

      if (now - lastEmit >= 32) {
        lastEmit = now;
        setAudioLevel(smoothedLevelRef.current);
        if (outRaw > 0.045 && outRaw >= inRaw * 0.8) {
          setVoiceSource('model');
        } else if (inRaw > 0.055) {
          setVoiceSource('user');
        } else {
          setVoiceSource('none');
        }
      }

      // Real-time local speaker verification against the enrolled voiceprint
      const profile = voiceProfileRef.current;
      const inAnalyser = inputAnalyserRef.current;
      const capCtx = captureCtxRef.current;
      if (
        profile &&
        inAnalyser &&
        capCtx &&
        !mutedRef.current &&
        inRaw > 0.055 &&
        outRaw < 0.04 &&
        now - lastVoiceCheck >= 110
      ) {
        lastVoiceCheck = now;
        inAnalyser.getByteFrequencyData(spkFreq);
        inAnalyser.getFloatTimeDomainData(spkTime);
        const frameBands = extractSpectralBands(spkFreq, capCtx.sampleRate, inAnalyser.fftSize);
        if (bandAccum.length !== frameBands.length) {
          bandAccum = new Array<number>(frameBands.length).fill(0);
        }
        for (let i = 0; i < frameBands.length; i++) bandAccum[i] += frameBands[i];
        bandFrames += 1;
        const p = estimatePitchHz(spkTime, capCtx.sampleRate);
        if (p !== null) pitchSamples.push(p);

        if (bandFrames >= 5) {
          const avgBands = bandAccum.map((v) => v / bandFrames);
          const avgPitch =
            pitchSamples.length > 0
              ? pitchSamples.reduce((a, b) => a + b, 0) / pitchSamples.length
              : null;
          const score = scoreVoiceMatch(profile, avgBands, avgPitch);
          lastScoreAvg = lastScoreAvg === null ? score : lastScoreAvg * 0.55 + score * 0.45;
          bandAccum = [];
          bandFrames = 0;
          pitchSamples = [];

          const isMatch = lastScoreAvg >= 0.72;
          if (speakerMatchedRef.current !== isMatch) {
            speakerMatchedRef.current = isMatch;
            setSpeakerMatched(isMatch);
            const ws = wsRef.current;
            if (ws && ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'speaker',
                  name: profile.name,
                  matched: isMatch,
                })
              );
            }
          }
        }
      }

      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
  }, [stopMeterLoop]);

  const stopPlayback = useCallback(() => {
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {
        // ignore
      }
    });
    activeSourcesRef.current.clear();
    if (playCtxRef.current) {
      nextPlayTimeRef.current = playCtxRef.current.currentTime;
    }
  }, []);

  const cleanup = useCallback(() => {
    stopMeterLoop();
    stopVideo();
    setSearchingTask(null);

    if (timerIntervalRef.current) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (speakingTimerRef.current) {
      window.clearTimeout(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }
    if (captionTimerRef.current) {
      window.clearTimeout(captionTimerRef.current);
      captionTimerRef.current = null;
    }

    stopPlayback();

    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'end' }));
        }
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }

    inputAnalyserRef.current = null;
    outputAnalyserRef.current = null;

    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }

    if (captureCtxRef.current) {
      captureCtxRef.current.close().catch(() => {});
      captureCtxRef.current = null;
    }

    if (playCtxRef.current) {
      playCtxRef.current.close().catch(() => {});
      playCtxRef.current = null;
      gainNodeRef.current = null;
    }
  }, [stopMeterLoop, stopVideo, stopPlayback]);

  const enqueueAudio = useCallback((b64: string, sampleRate: number) => {
    const ctx = playCtxRef.current;
    const gain = gainNodeRef.current;
    if (!ctx || !gain) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const pcm = base64ToInt16(b64);
    const floats = int16ToFloat32(pcm);
    const buffer = ctx.createBuffer(1, floats.length, sampleRate);
    buffer.copyToChannel(floats, 0);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(gain);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.02, nextPlayTimeRef.current);
    src.start(startAt);
    nextPlayTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.add(src);
    if (speakingTimerRef.current) {
      window.clearTimeout(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }
    setCallState('speaking');

    src.onended = () => {
      activeSourcesRef.current.delete(src);
      if (activeSourcesRef.current.size === 0) {
        if (speakingTimerRef.current) window.clearTimeout(speakingTimerRef.current);
        speakingTimerRef.current = window.setTimeout(() => {
          setCallState((prev) => (prev === 'speaking' ? 'connected' : prev));
        }, 480);
      }
    };
  }, []);

  const appendTranscript = useCallback((role: 'user' | 'model', text: string) => {
    const trimmed = text;
    if (!trimmed) return;
    const list = transcriptRef.current;
    const last = list[list.length - 1];
    if (last && last.role === role) {
      last.text += trimmed;
    } else {
      list.push({ role, text: trimmed });
    }
  }, []);

  const startCall = useCallback(async (overrideProfile?: VoiceProfile | null) => {
    if (overrideProfile !== undefined) {
      voiceProfileRef.current = overrideProfile;
    }
    cleanup();
    transcriptRef.current = [];
    setError(null);
    setCaption('');
    setMuted(false);
    setSpeakerOn(true);
    setDurationSeconds(0);
    setCallState('connecting');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      micStreamRef.current = stream;

      const playCtx = new AudioContext({ sampleRate: 24000 });
      const gainNode = playCtx.createGain();
      gainNode.gain.value = 1;
      const outAnalyser = playCtx.createAnalyser();
      outAnalyser.fftSize = 256;
      outAnalyser.smoothingTimeConstant = 0.85;
      gainNode.connect(outAnalyser);
      outAnalyser.connect(playCtx.destination);
      playCtxRef.current = playCtx;
      gainNodeRef.current = gainNode;
      outputAnalyserRef.current = outAnalyser;
      nextPlayTimeRef.current = playCtx.currentTime;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws/live?name=${encodeURIComponent(
        assistantName || 'Scout'
      )}&voice=${encodeURIComponent(voice)}`;
      const ws = new WebSocket(url);
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === 'ready') {
            setCallState('connected');
            timerIntervalRef.current = window.setInterval(() => {
              setDurationSeconds((s) => s + 1);
            }, 1000);
            return;
          }
          if (msg.type === 'audio' && msg.data) {
            enqueueAudio(msg.data, msg.sample_rate ?? 24000);
            return;
          }
          if (msg.type === 'tool_status') {
            if (msg.status === 'searching') {
              setSearchingTask(msg.task || 'Buscando en la web…');
            } else {
              setSearchingTask(null);
            }
            return;
          }
          if (msg.type === 'web_result' && msg.result) {
            onWebResultRef.current?.(msg.task || 'Búsqueda web', msg.result);
            return;
          }
          if (msg.type === 'interrupted') {
            stopPlayback();
            setCallState('connected');
            return;
          }
          if (msg.type === 'transcript' && msg.text) {
            const role: 'user' | 'model' = msg.role === 'user' ? 'user' : 'model';
            appendTranscript(role, msg.text);
            if (role === 'model') {
              if (captionTimerRef.current) {
                window.clearTimeout(captionTimerRef.current);
                captionTimerRef.current = null;
              }
              setCaption((prev) => (prev + msg.text).slice(-140));
            }
            return;
          }
          if (msg.type === 'turn_complete') {
            if (captionTimerRef.current) window.clearTimeout(captionTimerRef.current);
            captionTimerRef.current = window.setTimeout(() => setCaption(''), 2600);
            return;
          }
          if (msg.type === 'error') {
            setError(msg.message || 'Error en la llamada de voz.');
            setCallState('error');
          }
        } catch {
          // ignore
        }
      };

      ws.onopen = () => {
        // Send device-local memories, recent chat history & enrolled owner name ephemerally
        ws.send(
          JSON.stringify({
            type: 'init',
            name: assistantName || 'Scout',
            voice,
            voice_owner_name: voiceProfileRef.current?.name || '',
            google_access_token: googleTokenRef.current || '',
            memory: memoriesRef.current,
            history: chatHistoryRef.current.slice(-20),
          })
        );

        const captureCtx = new AudioContext();
        captureCtxRef.current = captureCtx;
        const source = captureCtx.createMediaStreamSource(stream);
        const inAnalyser = captureCtx.createAnalyser();
        inAnalyser.fftSize = 1024;
        inAnalyser.smoothingTimeConstant = 0.72;
        inputAnalyserRef.current = inAnalyser;

        const processor = captureCtx.createScriptProcessor(2048, 1, 1);
        processorRef.current = processor;

        processor.onaudioprocess = (audioEvt) => {
          if (mutedRef.current || ws.readyState !== WebSocket.OPEN) return;
          const inputData = audioEvt.inputBuffer.getChannelData(0);
          const pcm16 = downsampleToInt16(inputData, captureCtx.sampleRate, INPUT_SAMPLE_RATE);
          ws.send(pcm16.buffer);
        };

        source.connect(inAnalyser);
        inAnalyser.connect(processor);
        const silentGain = captureCtx.createGain();
        silentGain.gain.value = 0;
        processor.connect(silentGain);
        silentGain.connect(captureCtx.destination);

        startMeterLoop();
      };

      ws.onerror = () => {
        setError('No se pudo establecer la conexión de voz.');
        setCallState('error');
      };

      ws.onclose = () => {
        setCallState((prev) => (prev === 'error' ? 'error' : 'idle'));
      };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.name === 'NotAllowedError'
            ? 'Permiso de micrófono denegado.'
            : err.message
          : 'No se pudo iniciar el micrófono.';
      setError(msg);
      setCallState('error');
    }
  }, [assistantName, voice, cleanup, enqueueAudio, appendTranscript, startMeterLoop, stopPlayback]);

  /** Ends call and returns the captured transcript so App.tsx can generate a local summary card. */
  const endCall = useCallback((): TranscriptLine[] => {
    const captured = [...transcriptRef.current];
    transcriptRef.current = [];
    cleanup();
    setCallState('idle');
    setCaption('');
    setError(null);
    setDurationSeconds(0);
    return captured;
  }, [cleanup]);

  const toggleMute = useCallback(() => setMuted((m) => !m), []);
  const toggleSpeaker = useCallback(() => setSpeakerOn((s) => !s), []);

  useEffect(() => {
    return () => {
      cleanup();
    };
  }, [cleanup]);

  return {
    callState,
    muted,
    speakerOn,
    videoMode,
    videoStream,
    searchingTask,
    error,
    caption,
    audioLevel,
    voiceSource,
    durationSeconds,
    speakerMatched,
    startCall,
    endCall,
    toggleMute,
    toggleSpeaker,
    toggleCamera,
    toggleScreen,
  };
}
