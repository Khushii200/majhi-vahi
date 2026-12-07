import { useEffect, useRef, useState, type ReactNode } from 'react';
import { confirm, downloadStatement, openTell, reminderText, sendReminder, undo } from '../bot';
import { getState, openSheet, type Msg } from '../store';
import { rs } from '../lib/text';
import { openMenu } from './menus';

/** WhatsApp-style *bold*, _italic_ and ~strike~. */
export function Fmt({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  const re = /\*([^*\n]+)\*|_([^_\n]+)_|~([^~\n]+)~/g;
  let last = 0; let m: RegExpExecArray | null; let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[1]) parts.push(<strong key={k++}>{m[1]}</strong>);
    else if (m[2]) parts.push(<em key={k++}>{m[2]}</em>);
    else parts.push(<s key={k++}>{m[3]}</s>);
    last = re.lastIndex;
  }
  parts.push(text.slice(last));
  return <>{parts}</>;
}

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).toLowerCase();

function Ticks({ status }: { status?: Msg['status'] }) {
  if (!status) return null;
  const read = status === 'read';
  return (
    <svg className={'ticks' + (read ? ' read' : '')} viewBox="0 0 18 11" width="17" height="11" aria-label={read ? 'Padh liya' : status === 'delivered' ? 'Pahunch gaya' : 'Bheja'}>
      <path d="M1 6l3 3 6-8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      {status !== 'sent' && <path d="M7 9l1 0 6-8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

function Meta({ m }: { m: Msg }) {
  return <span className="meta">{time(m.at)}{m.side === 'out' && <Ticks status={m.status} />}</span>;
}

export function Bubble({ m, tail }: { m: Msg; tail: boolean }) {
  if (m.side === 'note') return <div className="sysnote">{m.body.t === 'text' ? m.body.text : ''}</div>;
  const b = m.body;
  const wide = b.t === 'voice' || b.t === 'doc' || b.t === 'table' || b.t === 'sampleBill' || b.t === 'image';
  return (
    <div className={'msg ' + m.side + (tail ? ' tail' : '') + (wide ? ' wide' : '') + (b.t === 'image' ? ' media' : '')}>
      <Content m={m} />
      {m.menu && <button type="button" className="listbtn" onClick={openMenu}>☰ Menu</button>}
    </div>
  );
}

function Content({ m }: { m: Msg }) {
  const b = m.body;
  switch (b.t) {
    case 'text':
      return <div className="txt"><Fmt text={b.text} /><span className="spacer" /><Meta m={m} /></div>;
    case 'voice':
      return <><Voice m={m} /><Meta m={m} /></>;
    case 'image':
      return <><img className="photo" src={b.src} alt="Bill ki photo" />{b.caption && <div className="txt"><Fmt text={b.caption} /></div>}<Meta m={m} /></>;
    case 'sampleBill':
      return (
        <>
          <div className="paperbill" aria-label="Sample bill">
            <b className="pb-h">PATIL TRADERS</b><span className="pb-sub">Wholesale Kirana · Satara · 9822xxxxxx</span>
            <span className="pb-row pb-th"><span>Maal</span><span>Rakam</span></span>
            <span className="pb-row"><span>Tata Salt 1kg × 50</span><span>1,250</span></span>
            <span className="pb-row"><span>Fortune Oil 1L × 40</span><span>6,200</span></span>
            <span className="pb-row"><span>Parle-G box × 10</span><span>4,950</span></span>
            <span className="pb-row pb-tot"><span>Kul</span><span>12,400</span></span>
            <span className="pb-sub">Bhugtan: {b.due ?? '2 Dec'} tak · Sample bill</span>
          </div>
          <Meta m={m} />
        </>
      );
    case 'proposal':
      return (
        <>
          <div className="txt"><Fmt text={b.text.replace(/\n\nSahi hai\?$/, '')} /></div>
          {b.fromBill && b.fromBill.items.length > 0 && (
            <div className="items">
              {b.fromBill.items.slice(0, 8).map((it, i) => (
                <span className="lr" key={i}><span>{it.name}{it.qty ? ' × ' + it.qty : ''}</span><span>{it.amount != null ? rs(it.amount) : '?'}</span></span>
              ))}
              {b.fromBill.items.length > 8 && <span className="more">+{b.fromBill.items.length - 8} aur</span>}
            </div>
          )}
          {b.note && <div className="note"><Fmt text={b.note} /></div>}
          {b.state === 'pending' && <div className="txt ask">Sahi hai?</div>}
          <Meta m={m} />
          <div className="qr">
            {b.state === 'pending' ? (
              <>
                <button type="button" onClick={() => confirm(m.id, true)}>Haan, sahi ✓</button>
                <button type="button" onClick={() => openSheet({ kind: 'edit', msgId: m.id })}>Badlo ✏️</button>
                <button type="button" onClick={() => confirm(m.id, false)}>Nahi</button>
              </>
            ) : (
              <span className="done">{b.state === 'yes' ? '✓ Likh liya' : '✗ Nahi likha'}</span>
            )}
          </div>
        </>
      );
    case 'saved': {
      const exists = getState().ledger.log.some((x) => x.id === b.logId);
      return (
        <>
          <div className="txt"><strong className="ok">Vahi mein likh liya ✓</strong>{'\n'}<Fmt text={b.text} /><span className="spacer" /><Meta m={m} /></div>
          {!b.undone && exists && b.tell && (
            <button type="button" className={'tell' + (b.tell.sent ? ' sent' : '')} onClick={() => openTell(m.id)}>
              {b.tell.sent ? '✓ ' + b.tell.name + ' ko WhatsApp kiya · phir bhejo' : '📲 ' + b.tell.name + ' ko WhatsApp par batao'}
            </button>
          )}
          {!b.undone && exists && <button type="button" className="undo" onClick={() => undo(m.id)}>↩ Galti hui? Hatao</button>}
          {b.undone && <span className="undone">Yeh entry hata di gayi</span>}
        </>
      );
    }
    case 'table':
      return (
        <>
          <div className="txt"><strong>{b.title}</strong></div>
          <div className="items">
            {b.rows.map(([k, v, sub], i) => (
              <span className="lr" key={i}><span>{k}{sub && <small className={'sub' + (sub.startsWith('dena') ? ' dena' : sub === 'lena' ? ' lena' : '')}>{sub}</small>}</span><b>{v}</b></span>
            ))}
          </div>
          {b.footer && <div className="txt"><Fmt text={b.footer} /></div>}
          <Meta m={m} />
        </>
      );
    case 'doc':
      return (
        <>
          <button type="button" className="doc" onClick={() => void downloadStatement(b.month)} aria-label={'PDF kholiye: ' + b.name}>
            <span className="ic">PDF</span>
            <span className="dtx"><span className="dn">{b.name}</span><span className="dm">{b.pages} page · {b.entries} entries · dabakar download</span></span>
            <span className="dl" aria-hidden="true">⬇</span>
          </button>
          <Meta m={m} />
        </>
      );
    case 'reminder':
      return (
        <>
          <div className="txt">Yeh message <strong>{b.name}</strong> ko jayega:</div>
          <blockquote className="quote">{reminderText(b.name, b.amt)}</blockquote>
          <Meta m={m} />
          <div className="qr">
            {b.state === 'pending' ? (
              <>
                <button type="button" onClick={() => sendReminder(m.id, true)}>WhatsApp par bhejo</button>
                <button type="button" onClick={() => sendReminder(m.id, false)}>Rehne do</button>
              </>
            ) : <span className="done">{b.state === 'sent' ? '✓ WhatsApp khola' : '✗ Nahi bheja'}</span>}
          </div>
        </>
      );
  }
}

/* ---------- voice note player ---------- */

let stopOthers: (() => void) | null = null;

function Voice({ m }: { m: Msg }) {
  const b = m.body as Extract<Msg['body'], { t: 'voice' }>;
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const audio = useRef<HTMLAudioElement | null>(null);
  const timer = useRef<number>(0);

  useEffect(() => () => { audio.current?.pause(); clearInterval(timer.current); }, []);

  const stop = () => {
    audio.current?.pause();
    if (!audio.current) speechSynthesis.cancel();
    clearInterval(timer.current); setPlaying(false); setPos(0);
  };

  const play = () => {
    if (playing) { stop(); return; }
    stopOthers?.(); stopOthers = stop;
    setPlaying(true);
    if (b.audio) {
      const a = audio.current ?? (audio.current = new Audio(b.audio));
      a.currentTime = 0;
      a.onended = () => { setPlaying(false); setPos(0); };
      void a.play();
      timer.current = window.setInterval(() => setPos(Math.min(1, a.currentTime / (Number.isFinite(a.duration) ? a.duration : b.duration))), 100);
    } else {
      // Sample voice notes have no recording: read the words aloud instead.
      const u = new SpeechSynthesisUtterance(b.transcript);
      u.lang = 'hi-IN';
      u.rate = 0.95;
      const t0 = Date.now();
      u.onend = () => { clearInterval(timer.current); setPlaying(false); setPos(0); };
      speechSynthesis.cancel(); speechSynthesis.speak(u);
      timer.current = window.setInterval(() => setPos(Math.min(1, (Date.now() - t0) / 1000 / b.duration)), 100);
    }
  };

  const secs = playing ? Math.round(pos * b.duration) : b.duration;
  return (
    <>
      <div className="voice">
        {m.side === 'out' && <span className="vavatar" aria-hidden="true">SK<span className="vmic">🎤</span></span>}
        <button type="button" className="play" onClick={play} aria-label={playing ? 'Roko' : 'Suniye'}>{playing ? '❚❚' : '▶'}</button>
        <span className="wave" aria-hidden="true">
          {b.levels.map((v, i) => <i key={i} className={i / b.levels.length < pos ? 'on' : ''} style={{ height: 4 + v * 20 }} />)}
        </span>
      </div>
      <span className="dur">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>
      {b.transcript && <span className="heard">Suna: “{b.transcript}”</span>}
    </>
  );
}
