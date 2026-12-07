import { Fragment, useEffect, useLayoutEffect, useRef } from 'react';
import { eveningPush, greetIfEmpty, handleText } from './bot';
import { Bubble } from './components/Bubble';
import { Composer } from './components/Composer';
import { openMenu, openOverflow, openSampleVoices, sampleVoice } from './components/menus';
import { Sheets } from './components/Sheets';
import { sampleBill } from './bot';
import { sameDay } from './lib/text';
import { useStore, type Msg } from './store';

const CHIPS: [string, () => void][] = [
  ['🎤 Ramesh ko 500 udhaar', () => sampleVoice('Ramesh ko 500 rupaye udhaar diye')],
  ['🎤 सुनीता ने 300 वापस दिए', () => sampleVoice('सुनीता ने 300 रुपये वापस दिए')],
  ['🧾 Sample bill', sampleBill],
  ['Aaj ki bikri 6850 UPI 2950', () => handleText('Aaj ki bikri 6850 UPI 2950')],
  ['📖 Ramesh ka hisaab', () => handleText('Ramesh ka hisaab')],
  ['Aaj ki vahi', () => handleText('Aaj ki vahi')],
  ['Ramesh ko yaad dilao', () => handleText('Ramesh ko yaad dilao')],
  ['🎤 Aur voice notes…', () => openSampleVoices('Demo ke liye sample voice notes')],
  ['☰ Menu', openMenu],
];

function dayLabel(d: Date) {
  const now = new Date();
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (sameDay(d, now)) return 'Aaj';
  if (sameDay(d, y)) return 'Kal';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
}

export default function App() {
  const chat = useStore((s) => s.chat);
  const typing = useStore((s) => s.typing);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    greetIfEmpty();
    eveningPush();
    const t = setInterval(() => eveningPush(), 60_000);
    return () => clearInterval(t);
  }, []);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: chat.length > 1 ? 'smooth' : 'auto' });
  }, [chat.length, typing]);

  return (
    <div className="app">
      <header>
        <span className="back" aria-hidden="true">‹</span>
        <div className="avatar" aria-hidden="true">म</div>
        <div className="who">
          <h1>Majhi Vahi <span className="verified" aria-label="Verified business">✓</span></h1>
          <p>{typing ? 'typing…' : 'Business account · online'}</p>
        </div>
        <button type="button" className="hbtn" onClick={openOverflow} aria-label="Aur options">⋮</button>
      </header>

      <main className="chat" ref={scroller} aria-live="polite">
        <div className="e2e">🔒 Demo: sample naam aur rakam. Customer ko message tabhi jaata hai jab aap WhatsApp mein bhejein.</div>
        {chat.map((m, i) => {
          const prev: Msg | undefined = chat[i - 1];
          const d = new Date(m.at);
          const newDay = !prev || !sameDay(new Date(prev.at), d);
          const tail = newDay || !prev || prev.side !== m.side;
          return (
            <Fragment key={m.id}>
              {newDay && <div className="day">{dayLabel(d)}</div>}
              <Bubble m={m} tail={tail} />
            </Fragment>
          );
        })}
        {typing && <div className="msg in tail typing" aria-label="Majhi Vahi likh rahi hai"><span /><span /><span /></div>}
      </main>

      <div className="chips" role="toolbar" aria-label="Try karein">
        {CHIPS.map(([label, fn]) => <button key={label} type="button" className="chip" onClick={fn}>{label}</button>)}
      </div>
      <Composer />
      <Sheets />
    </div>
  );
}
