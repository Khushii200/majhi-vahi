/* Real voice notes: records audio (for playback) and, at the same time, turns
   speech into text with the browser's speech recognition (Chrome / Edge / Android). */
import { useCallback, useRef, useState } from 'react';
import type { Lang } from '../store';

interface SpeechRecognitionLike {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
type SRCtor = new () => SpeechRecognitionLike;

const SR: SRCtor | undefined =
  typeof window !== 'undefined' ? ((window as unknown as Record<string, SRCtor>).SpeechRecognition ?? (window as unknown as Record<string, SRCtor>).webkitSpeechRecognition) : undefined;

export const canTranscribe = !!SR;
export const canRecord = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

export interface VoiceResult { audio?: string; duration: number; transcript: string; levels: number[] }

export function useRecorder(lang: Lang) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [live, setLive] = useState('');
  const [level, setLevel] = useState(0);
  const r = useRef<{
    stream?: MediaStream; rec?: MediaRecorder; sr?: SpeechRecognitionLike; ctx?: AudioContext;
    chunks: Blob[]; finals: string; interim: string; levels: number[]; started: number; timer?: number; raf?: number; keepListening: boolean;
  }>({ chunks: [], finals: '', interim: '', levels: [], started: 0, keepListening: false });

  const start = useCallback(async (): Promise<string | null> => {
    const s = r.current;
    Object.assign(s, { chunks: [], finals: '', interim: '', levels: [], started: Date.now(), keepListening: true });
    setLive(''); setSeconds(0);
    try {
      s.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      return e instanceof DOMException && e.name === 'NotAllowedError' ? 'denied' : 'nomic';
    }
    s.rec = new MediaRecorder(s.stream);
    s.rec.ondataavailable = (e) => { if (e.data.size) s.chunks.push(e.data); };
    s.rec.start(250);

    // Loudness meter: drives the live dot and becomes the waveform on the bubble.
    s.ctx = new AudioContext();
    const an = s.ctx.createAnalyser(); an.fftSize = 512;
    s.ctx.createMediaStreamSource(s.stream).connect(an);
    const buf = new Uint8Array(an.fftSize);
    let lastPush = 0;
    const tick = (t: number) => {
      an.getByteTimeDomainData(buf);
      let sum = 0; for (const v of buf) sum += ((v - 128) / 128) ** 2;
      const rms = Math.min(1, Math.sqrt(sum / buf.length) * 4);
      setLevel(rms);
      if (t - lastPush > 90) { s.levels.push(rms); lastPush = t; }
      s.raf = requestAnimationFrame(tick);
    };
    s.raf = requestAnimationFrame(tick);

    if (SR) {
      const sr = new SR();
      sr.lang = lang; sr.continuous = true; sr.interimResults = true;
      sr.onresult = (e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i];
          if (res.isFinal) s.finals += res[0].transcript + ' ';
          else interim += res[0].transcript;
        }
        s.interim = interim;
        setLive((s.finals + interim).trim());
      };
      sr.onerror = () => { /* "no-speech" etc.: we still have the audio */ };
      // Chrome stops recognition after a pause; restart while the mic is still open.
      sr.onend = () => { if (s.keepListening) { try { sr.start(); } catch { /* already running */ } } };
      try { sr.start(); s.sr = sr; } catch { /* ignore */ }
    }

    s.timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - s.started) / 1000)), 250);
    setRecording(true);
    return null;
  }, [lang]);

  const cleanup = () => {
    const s = r.current;
    s.keepListening = false;
    clearInterval(s.timer); if (s.raf) cancelAnimationFrame(s.raf);
    s.stream?.getTracks().forEach((t) => t.stop());
    void s.ctx?.close();
    setRecording(false); setLevel(0);
  };

  const stop = useCallback(async (): Promise<VoiceResult> => {
    const s = r.current;
    const duration = Math.max(1, Math.round((Date.now() - s.started) / 1000));
    // Give recognition a moment to deliver the last words.
    if (s.sr) {
      await new Promise<void>((res) => {
        const sr = s.sr!; s.keepListening = false;
        const done = () => res();
        sr.onend = done; setTimeout(done, 1200);
        try { sr.stop(); } catch { done(); }
      });
    }
    const blob = await new Promise<Blob>((res) => {
      if (!s.rec || s.rec.state === 'inactive') { res(new Blob(s.chunks)); return; }
      s.rec.onstop = () => res(new Blob(s.chunks, { type: s.rec?.mimeType || 'audio/webm' }));
      s.rec.stop();
    });
    cleanup();
    const audio = blob.size ? await new Promise<string>((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result as string); fr.readAsDataURL(blob); }) : undefined;
    return { audio, duration, transcript: (s.finals + s.interim).trim(), levels: downsample(s.levels, 32) };
  }, []);

  const cancel = useCallback(() => {
    const s = r.current;
    try { s.sr?.abort(); } catch { /* ignore */ }
    try { if (s.rec?.state !== 'inactive') s.rec?.stop(); } catch { /* ignore */ }
    cleanup();
  }, []);

  return { recording, seconds, live, level, start, stop, cancel };
}

export function downsample(a: number[], n: number): number[] {
  if (!a.length) return Array.from({ length: n }, (_, i) => 0.25 + 0.5 * Math.abs(Math.sin(i * 1.7)));
  return Array.from({ length: n }, (_, i) => {
    const from = Math.floor((i * a.length) / n), to = Math.max(from + 1, Math.floor(((i + 1) * a.length) / n));
    const slice = a.slice(from, to);
    return Math.max(0.08, Math.min(1, slice.reduce((x, y) => x + y, 0) / slice.length * 1.6));
  });
}
