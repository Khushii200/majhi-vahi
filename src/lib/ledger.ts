/* Single-entry vahi: one running list of lines, like the shop's red book.
   Every line is "something went to someone" (naam) or "something came from
   someone" (jama). Nothing else is stored: each person's balance is worked
   out from the list, so customers and suppliers are just names. */
import { fmtDate, sameDay } from './text';

export interface BillItem { name: string; qty: string | null; amount: number | null }

/** The name used for counter sales, which belong to no one's khata. */
export const BIKRI = 'Bikri';

export interface Entry {
  name: string;
  amt: number;
  /** out = gaya / naam (goods or money went to them); in = aaya / jama. */
  dir: 'in' | 'out';
  /** true when goods moved without money (udhaar given, or a supplier's bill). */
  udhaar: boolean;
  /** Part of a sale paid by UPI. */
  upi?: number;
  /** When a supplier's bill must be paid, e.g. "2 Dec". */
  due?: string;
  dueGiven?: boolean;
  items?: BillItem[];
}

export interface LogItem { id: string; at: string; entry: Entry }
export interface Ledger { log: LogItem[] }

export type Kind = 'udhaarDiya' | 'paiseAaye' | 'paiseDiye' | 'maalAaya' | 'bikri';

export const kindOf = (e: Entry): Kind =>
  e.name === BIKRI ? 'bikri' : e.dir === 'out' ? (e.udhaar ? 'udhaarDiya' : 'paiseDiye') : (e.udhaar ? 'maalAaya' : 'paiseAaye');

export const KIND_LABEL: Record<Kind, string> = {
  udhaarDiya: 'Udhaar diya',
  paiseAaye: 'Paise aaye',
  paiseDiye: 'Paise diye',
  maalAaya: 'Maal udhaar aaya (bill)',
  bikri: 'Bikri',
};

/** Builds an entry of the given kind. */
export function makeEntry(kind: Kind, name: string, amt: number, extra: Partial<Entry> = {}): Entry {
  switch (kind) {
    case 'bikri': return { name: BIKRI, amt, dir: 'in', udhaar: false, upi: Math.min(amt, extra.upi ?? 0) };
    case 'udhaarDiya': return { name, amt, dir: 'out', udhaar: true };
    case 'paiseDiye': return { name, amt, dir: 'out', udhaar: false };
    case 'paiseAaye': return { name, amt, dir: 'in', udhaar: false };
    case 'maalAaya': return { name, amt, dir: 'in', udhaar: true, due: extra.due, dueGiven: extra.dueGiven, items: extra.items };
  }
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** A few weeks of sample history, so balances and the vahi have something in them. */
export function seedLedger(now = new Date()): Ledger {
  const ago = (days: number, hour: number) => {
    const d = new Date(now); d.setDate(d.getDate() - days); d.setHours(hour, 15, 0, 0); return d;
  };
  const due = new Date(now); due.setDate(due.getDate() + 5);
  const lines: [number, number, Entry][] = [
    [14, 11, makeEntry('maalAaya', 'Patil Traders', 8000, { due: fmtDate(ago(4, 10)), dueGiven: true })],
    [12, 18, makeEntry('udhaarDiya', 'Ramesh', 500)],
    [11, 19, makeEntry('udhaarDiya', 'Sunita', 300)],
    [10, 17, makeEntry('udhaarDiya', 'Prakash', 200)],
    [8, 12, makeEntry('maalAaya', 'Shree Agencies', 3200, { due: fmtDate(due), dueGiven: true })],
    [7, 18, makeEntry('udhaarDiya', 'Ramesh', 300)],
    [5, 10, makeEntry('paiseDiye', 'Patil Traders', 8000)],
    [4, 20, makeEntry('udhaarDiya', 'Ganesh', 450)],
    [3, 9, makeEntry('paiseAaye', 'Prakash', 200)],
    [2, 21, makeEntry('bikri', BIKRI, 5200, { upi: 1800 })],
    [1, 21, makeEntry('bikri', BIKRI, 6100, { upi: 2400 })],
  ];
  let l: Ledger = { log: [] };
  for (const [d, h, e] of lines) l = applyEntry(l, e, uid(), ago(d, h));
  return l;
}

/** Adds a line to the top of the vahi. */
export function applyEntry(l: Ledger, entry: Entry, id = uid(), at = new Date()): Ledger {
  return { log: [{ id, at: at.toISOString(), entry }, ...l.log] };
}

/** Removes one line. Balances follow automatically. */
export function undoEntry(l: Ledger, id: string): Ledger {
  return { log: l.log.filter((x) => x.id !== id) };
}

/** Everyone who appears in the vahi, most recent first. */
export function names(l: Ledger): string[] {
  const seen = new Set<string>();
  for (const { entry } of l.log) if (entry.name !== BIKRI) seen.add(entry.name);
  return [...seen];
}

/** Positive: they owe the shop (lena). Negative: the shop owes them (dena). */
export function balance(l: Ledger, name: string): number {
  let b = 0;
  for (const { entry: e } of l.log) if (e.name === name) b += e.dir === 'out' ? e.amt : -e.amt;
  return b;
}

/** Latest due date on this person's bills. */
export function dueOf(l: Ledger, name: string): string {
  return l.log.find((x) => x.entry.name === name && x.entry.due)?.entry.due ?? '';
}

export const lena = (l: Ledger): [string, number][] =>
  names(l).map((n): [string, number] => [n, balance(l, n)]).filter(([, b]) => b > 0).sort((a, b) => b[1] - a[1]);

export const dena = (l: Ledger): [string, number, string][] =>
  names(l).map((n): [string, number, string] => [n, -balance(l, n), dueOf(l, n)]).filter(([, b]) => b > 0).sort((a, b) => b[1] - a[1]);

export const history = (l: Ledger, name: string) => l.log.filter((x) => x.entry.name === name);

export interface Totals { sales: number; cash: number; upi: number; udhaarDiya: number; paiseAaye: number; maalAaya: number; paiseDiye: number; count: number }

export function totals(log: LogItem[], match: (d: Date) => boolean): Totals {
  const t: Totals = { sales: 0, cash: 0, upi: 0, udhaarDiya: 0, paiseAaye: 0, maalAaya: 0, paiseDiye: 0, count: 0 };
  for (const { at, entry: e } of log) {
    if (!match(new Date(at))) continue;
    t.count++;
    const k = kindOf(e);
    if (k === 'bikri') { t.sales += e.amt; t.upi += e.upi ?? 0; t.cash += e.amt - (e.upi ?? 0); }
    else t[k] += e.amt;
  }
  return t;
}

export const todayTotals = (l: Ledger, now = new Date()) => totals(l.log, (d) => sameDay(d, now));
export const todayLog = (l: Ledger, now = new Date()) => l.log.filter((x) => sameDay(new Date(x.at), now));

/** One line of the vahi in words, e.g. "Ramesh ko udhaar". */
export function describe(e: Entry): string {
  switch (kindOf(e)) {
    case 'bikri': return 'Bikri' + (e.upi ? (e.upi === e.amt ? ' (UPI)' : ' (UPI ' + e.upi + ')') : ' (cash)');
    case 'udhaarDiya': return e.name + ' ko udhaar';
    case 'paiseAaye': return e.name + ' se paise aaye';
    case 'paiseDiye': return e.name + ' ko paise diye';
    case 'maalAaya': return e.name + ' ka bill (maal udhaar)';
  }
}
