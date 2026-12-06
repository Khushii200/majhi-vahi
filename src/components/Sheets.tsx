import { useEffect, useRef, useState, type FormEvent } from 'react';
import { editProposal } from '../bot';
import type { Entry } from '../lib/ledger';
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
      {sheet.kind === 'options' ? <Options sheet={sheet} /> : <EditSheet msgId={sheet.msgId} />}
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

/** "Badlo": fix the name, amount, UPI part or due date before saving. */
function EditSheet({ msgId }: { msgId: string }) {
  const msg = getState().chat.find((m) => m.id === msgId);
  const e = msg?.body.t === 'proposal' ? msg.body.entry : null;
  const [name, setName] = useState(e && 'name' in e ? e.name : '');
  const [amt, setAmt] = useState(e ? String(e.amt) : '');
  const [upi, setUpi] = useState(e?.type === 'sale' ? String(e.upi) : '0');
  const [date, setDate] = useState(e?.type === 'bill' ? toIso(e.date) : '');
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); first.current?.select(); }, []);
  if (!e) return null;

  const title = { credit: 'Udhaar badlo', received: 'Wapas mila: badlo', sale: 'Bikri badlo', bill: 'Bill badlo', paysup: 'Payment badlo' }[e.type];
  const amount = Math.round(Number(amt.replace(/[^\d.]/g, '')));
  const valid = amount > 0 && (e.type === 'sale' || name.trim().length > 0);

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!valid) return;
    const { customers, suppliers } = getState().ledger;
    const pool = e.type === 'bill' || e.type === 'paysup' ? suppliers : customers;
    const known = Object.keys(pool).find((k) => fold(k) === fold(name));
    const nm = known ?? cap(name);
    let next: Entry;
    switch (e.type) {
      case 'sale': next = { type: 'sale', amt: amount, upi: Math.min(amount, Math.max(0, Math.round(Number(upi) || 0))) }; break;
      case 'bill': next = { type: 'bill', name: nm, amt: amount, date: date ? fmtDate(new Date(date + 'T00:00')) : e.date, dateGiven: true, items: e.items }; break;
      default: next = { ...e, name: nm, amt: amount };
    }
    closeSheet();
    editProposal(msgId, next);
  };

  return (
    <form className="sheet" role="dialog" aria-label={title} onSubmit={submit}>
      <div className="grab" />
      <h2>{title}</h2>
      {e.type !== 'sale' && (
        <label className="fld">{e.type === 'bill' || e.type === 'paysup' ? 'Supplier' : 'Customer'} ka naam
          <input ref={first} value={name} onChange={(x) => setName(x.target.value)} autoComplete="off" list="names" />
          <datalist id="names">{Object.keys(e.type === 'bill' || e.type === 'paysup' ? getState().ledger.suppliers : getState().ledger.customers).map((n) => <option key={n} value={n} />)}</datalist>
        </label>
      )}
      <label className="fld">Rakam (₹)
        <input ref={e.type === 'sale' ? first : undefined} value={amt} onChange={(x) => setAmt(x.target.value)} inputMode="numeric" />
      </label>
      {e.type === 'sale' && (
        <label className="fld">Isme se UPI (₹)
          <input value={upi} onChange={(x) => setUpi(x.target.value)} inputMode="numeric" />
        </label>
      )}
      {e.type === 'bill' && (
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
