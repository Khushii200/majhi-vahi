import { eveningPush, handleVoice, help, khata, remindPicker, sampleBill, send, statement, summary, vahi, vahiPicker } from '../bot';
import { downsample } from '../lib/useRecorder';
import { getState, openSheet, resetAll, setState, type Lang } from '../store';
import { greetIfEmpty } from '../bot';

export const LANGS: Record<Lang, string> = { 'hi-IN': 'Hindi', 'mr-IN': 'Marathi', 'en-IN': 'English' };

export function openMenu() {
  openSheet({
    kind: 'options', title: 'Menu', hint: 'Majhi Vahi',
    options: [
      { label: '🌙 Aaj ka hisaab', run: () => { send({ t: 'text', text: 'Aaj ka hisaab' }); void summary(); } },
      { label: '📖 Aaj ki vahi', small: 'Aaj ki saari entries, ek list mein', run: () => { send({ t: 'text', text: 'Aaj ki vahi' }); void vahi(); } },
      { label: '📒 Khata: kiska kitna', small: 'Kisse lena, kisko dena', run: () => { send({ t: 'text', text: 'Kiska kitna baaki' }); void khata(); } },
      { label: '🔍 Ek naam ka hisaab', small: 'Customer ya supplier ki saari entries', run: vahiPicker },
      { label: '🔔 Yaad dilao', small: 'Udhaar wale customer ko WhatsApp message', run: remindPicker },
      { label: '📄 Mahine ki vahi (PDF)', run: () => { send({ t: 'text', text: 'Mahine ka statement' }); void statement(); } },
      { label: '🗣️ Awaaz ki bhasha: ' + LANGS[getState().lang], small: 'Voice note kis bhasha mein samjhein', run: openLang },
      { label: '❓ Kaise use karein', run: () => { send({ t: 'text', text: 'Madad' }); void help(); } },
    ],
  });
}

export function openLang() {
  openSheet({
    kind: 'options', title: 'Awaaz ki bhasha', hint: 'Aap voice note mein kis bhasha mein bolte hain?',
    options: (Object.keys(LANGS) as Lang[]).map((l) => ({
      label: (getState().lang === l ? '● ' : '○ ') + LANGS[l], run: () => setState(() => ({ lang: l })),
    })),
  });
}

export function openOverflow() {
  openSheet({
    kind: 'options', title: 'Demo controls', hint: 'Sirf demo/testing ke liye',
    options: [
      { label: '🌙 Shaam 8 baje ka message abhi bhejo', run: () => eveningPush(true) },
      { label: '🗣️ Awaaz ki bhasha: ' + LANGS[getState().lang], run: openLang },
      { label: '🧹 Naya demo shuru karo', small: 'Saari chat aur hisaab mita kar sample data se shuru', run: () => { resetAll(); greetIfEmpty(); } },
    ],
  });
}

export const SAMPLE_VOICES: { text: string; small?: string }[] = [
  { text: 'Ramesh ko 500 rupaye udhaar diye' },
  { text: 'सुनीता ने 300 रुपये वापस दिए', small: 'Hindi (Devanagari)' },
  { text: 'Aaj ki bikri 6850, UPI 2950' },
  { text: 'Shree Agencies ko 3200 bhej diye' },
  { text: 'Prakash la 250 udhaar dile', small: 'Marathi' },
];

export function sampleVoice(text: string) {
  const duration = Math.max(2, Math.round(text.split(/\s+/).length * 0.55));
  const levels = downsample(Array.from({ length: 40 }, (_, i) => 0.15 + Math.abs(Math.sin(i * 0.9) * Math.cos(i * 0.37)) * 0.7), 32);
  handleVoice({ duration, transcript: text, levels });
}

export function openSampleVoices(reason: string) {
  openSheet({
    kind: 'options', title: 'Sample voice note', hint: reason,
    options: SAMPLE_VOICES.map((v) => ({ label: '“' + v.text + '”', small: v.small, run: () => sampleVoice(v.text) })),
  });
}

export function openAttach(pick: (camera: boolean) => void) {
  openSheet({
    kind: 'options', title: 'Bill bhejiye', hint: 'Supplier ke bill ki photo. Main padh kar likh lungi.',
    options: [
      { label: '📷 Camera se photo', run: () => pick(true) },
      { label: '🖼️ Gallery se chuniye', run: () => pick(false) },
      { label: '🧾 Sample bill (Patil Traders, ₹12,400)', small: 'Bina photo ke demo', run: sampleBill },
    ],
  });
}
