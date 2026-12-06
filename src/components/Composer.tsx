import { useRef, useState, type FormEvent } from 'react';
import { handleBillPhoto, handleText, handleVoice } from '../bot';
import { canRecord, canTranscribe, useRecorder } from '../lib/useRecorder';
import { useStore } from '../store';
import { LANGS, openAttach, openSampleVoices } from './menus';

export function Composer() {
  const lang = useStore((s) => s.lang);
  const [text, setText] = useState('');
  const rec = useRecorder(lang);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const busy = useRef(false);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!text.trim()) return;
    handleText(text);
    setText('');
  };

  const startVoice = async () => {
    if (!canRecord) { openSampleVoices('Is browser mein mic nahi chalta. Ek sample voice note chuniye.'); return; }
    const err = await rec.start();
    if (err === 'denied') openSampleVoices('Mic ki permission nahi mili. Browser mein mic allow kijiye, ya sample voice note chuniye.');
    else if (err) openSampleVoices('Mic nahi mila. Ek sample voice note chuniye.');
  };

  const sendVoice = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const v = await rec.stop();
      if (v.duration < 1 && !v.transcript) return;
      handleVoice(v);
    } finally { busy.current = false; }
  };

  const onFile = (f?: File | null) => { if (f) void handleBillPhoto(f); };

  if (rec.recording) {
    return (
      <div className="composer recording" role="group" aria-label="Voice note record ho raha hai">
        <button type="button" className="iconbtn trash" onClick={rec.cancel} aria-label="Voice note mitao">🗑</button>
        <div className="recbar">
          <span className="recdot" style={{ transform: `scale(${1 + rec.level * 0.8})` }} />
          <span className="rectime">{Math.floor(rec.seconds / 60)}:{String(rec.seconds % 60).padStart(2, '0')}</span>
          <span className="reclive" aria-live="polite">
            {rec.live || (canTranscribe ? 'Boliye… (' + LANGS[lang] + ')' : 'Record ho raha hai… (is browser mein likhna nahi chalta)')}
          </span>
        </div>
        <button type="button" className="send" onClick={() => void sendVoice()} aria-label="Voice note bhejiye">➤</button>
      </div>
    );
  }

  return (
    <form className="composer" onSubmit={submit}>
      <div className="field">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Likhiye ya 🎤 boliye"
          aria-label="Message"
          autoComplete="off"
          enterKeyHint="send"
        />
        <button type="button" className="iconbtn" onClick={() => openAttach((cam) => (cam ? camera : gallery).current?.click())} aria-label="Bill bhejiye">📎</button>
        {!text && <button type="button" className="iconbtn" onClick={() => camera.current?.click()} aria-label="Camera se bill ki photo">📷</button>}
      </div>
      {text.trim()
        ? <button type="submit" className="send" aria-label="Bhejiye">➤</button>
        : <button type="button" className="send" onClick={() => void startVoice()} aria-label="Voice note record kijiye">🎤</button>}
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={gallery} type="file" accept="image/*" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
    </form>
  );
}
