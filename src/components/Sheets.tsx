import { useEffect, useRef, useState, type FormEvent } from 'react';
import { editProposal, normPhone, openWhatsApp } from '../bot';
import { BIKRI, KIND_LABEL, kindOf, makeEntry, names, type Kind } from '../lib/ledger';
import { cap, fmtDate, fold, iso } from '../lib/text';
import { closeSheet, getState, useStore, type Sheet } from '../store';

export function Sheets() {
  const sheet = useStore((s) => s.sheet);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeSheet(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  if (!sheet) return null;
  return (
    <>
      <div className="scrim" onClick={closeSheet} />
      {sheet.kind === 'options' ? <Options sheet={sheet} /> : sheet.kind === 'tell' ? <TellSheet sheet={sheet} /> : <EditSheet msgId={sheet.msgId} />}
    </>
  );
}

function Options({ sheet }: { sheet: Extract<Sheet, { kind: 'options' }> }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => { first.current?.focus(); }, [sheet]);
  return (
    <div className="sheet" role="dialog" aria-label={sheet.title}>
      <div className="grab" />
      <h2>{sheet.title}</h2>
      {sheet.hint && <p className="hint">{sheet.hint}</p>}
      <div className="opts">
        {sheet.options.map((o, i) => (
          <button key={o.label} ref={i === 0 ? first : undefined} type="button" className="opt" onClick={() => { closeSheet(); o.run(); }}>
            {o.label}{o.small && <small>{o.small}</small>}
          </button>
        ))}
      </div>
      <button type="button" className="close" onClick={closeSheet}>Band karo</button>
    </div>
  );
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function toIso(label: string): string {
  const m = label.toLowerCase().match(/(\d{1,2})\s*([a-z]{3})/);
  if (!m) return iso(new Date());
  const d = new Date(new Date().getFullYear(), MONTHS.indexOf(m[2]), Number(m[1]));
  if (d.getTime() < Date.now() - 60 * 86400000) d.setFullYear(d.getFullYear() + 1);
  return iso(d);
}

/** "Badlo": fix the name, the kind of line, the amount, the UPI part or the due date before saving. */
function EditSheet({ msgId }: { msgId: string }) {
  const msg = getState().chat.find((m) => m.id === msgId);
  const e = msg?.body.t === 'proposal' ? msg.body.entry : null;
  const [kind, setKind] = useState<Kind>(e ? kindOf(e) : 'udhaarDiya');
  const [name, setName] = useState(e && e.name !== BIKRI ? e.name : '');
  const [amt, setAmt] = useState(e ? String(e.amt) : '');
  const [upi, setUpi] = useState(String(e?.upi ?? 0));
  const [date, setDate] = useState(e?.due ? toIso(e.due) : iso(new Date(Date.now() + 15 * 86400000)));
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); first.current?.select(); }, []);
  if (!e) return null;

  const known = names(getState().ledger);
  const amount = Math.round(Number(amt.replace(/[^\d.]/g, '')));
  const valid = amount > 0 && (kind === 'bikri' || name.trim().length > 0);
  const kinds: Kind[] = e.name === BIKRI ? ['bikri'] : ['udhaarDiya', 'paiseAaye', 'paiseDiye', 'maalAaya'];

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!valid) return;
    const nm = known.find((k) => fold(k) === fold(name)) ?? cap(name);
    const next = makeEntry(kind, nm, amount, {
      upi: Math.max(0, Math.round(Number(upi) || 0)),
      due: kind === 'maalAaya' ? fmtDate(new Date(date + 'T00:00')) : undefined,
      dueGiven: true,
      items: e.items,
    });
    closeSheet();
    editProposal(msgId, next);
  };

  return (
    <form className="sheet" role="dialog" aria-label="Entry badlo" onSubmit={submit}>
      <div className="grab" />
      <h2>Entry badlo</h2>
      {kind !== 'bikri' && (
        <label className="fld">Naam
          <input ref={first} value={name} onChange={(x) => setName(x.target.value)} autoComplete="off" list="names" />
          <datalist id="names">{known.map((n) => <option key={n} value={n} />)}</datalist>
        </label>
      )}
      {kinds.length > 1 && (
        <fieldset className="kinds">
          <legend>Kya hua?</legend>
          {kinds.map((k) => (
            <label key={k}><input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />{KIND_LABEL[k]}</label>
          ))}
        </fieldset>
      )}
      <label className="fld">Rakam (₹)
        <input ref={kind === 'bikri' ? first : undefined} value={amt} onChange={(x) => setAmt(x.target.value)} inputMode="numeric" />
      </label>
      {kind === 'bikri' && (
        <label className="fld">Isme se UPI (₹)
          <input value={upi} onChange={(x) => setUpi(x.target.value)} inputMode="numeric" />
        </label>
      )}
      {kind === 'maalAaya' && (
        <label className="fld">Kab tak dena hai
          <input type="date" value={date} onChange={(x) => setDate(x.target.value)} />
        </label>
      )}
      <div className="row-btns">
        <button type="button" className="close" onClick={closeSheet}>Band karo</button>
        <button type="submit" className="primary" disabled={!valid}>Theek hai</button>
      </div>
    </form>
  );
}

/** Shows the WhatsApp message for the customer or supplier and asks for their number once. */
function TellSheet({ sheet }: { sheet: Extract<Sheet, { kind: 'tell' }> }) {
  const saved = useStore((s) => s.phones[sheet.name]);
  const [num, setNum] = useState(saved ? saved.replace(/^91/, '') : '');
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!saved) first.current?.focus(); }, [saved]);
  const phone = normPhone(num);
  const bad = num.trim() !== '' && !phone;

  const go = (withNumber: boolean) => {
    closeSheet();
    openWhatsApp(sheet.name, sheet.text, withNumber ? phone : null, { msgId: sheet.msgId, reminder: sheet.reminder });
  };

  return (
    <form className="sheet" role="dialog" aria-label={sheet.name + ' ko WhatsApp'} onSubmit={(e) => { e.preventDefault(); if (phone) go(true); }}>
      <div className="grab" />
      <h2>{sheet.name} ko WhatsApp</h2>
      <p className="hint">Yeh message jayega. WhatsApp khulega, bhejne ka button aap dabayenge.</p>
      <blockquote className="quote">{sheet.text}</blockquote>
      <label className="fld">{sheet.name} ka WhatsApp number
        <input ref={first} value={num} onChange={(x) => setNum(x.target.value)} inputMode="tel" autoComplete="off" placeholder="98xxxxxxxx" />
        <small>{bad ? '10 ank ka mobile number likhiye' : saved ? 'Pichhli baar wala number. Agli baar yaad rahega.' : 'Ek baar likhiye, agli baar yaad rahega.'}</small>
      </label>
      <div className="row-btns">
        <button type="button" className="close" onClick={() => go(false)}>Contact se chuno</button>
        <button type="submit" className="primary" disabled={!phone}>WhatsApp kholo</button>
      </div>
    </form>
  );
}
