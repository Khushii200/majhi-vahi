import { sameDay } from './text';

export interface BillItem { name: string; qty: string | null; amount: number | null }

export type Entry =
  | { type: 'credit'; name: string; amt: number }
  | { type: 'received'; name: string; amt: number }
  | { type: 'sale'; amt: number; upi: number }
  | { type: 'bill'; name: string; amt: number; date: string; dateGiven: boolean; items?: BillItem[] }
  | { type: 'paysup'; name: string; amt: number };

export interface LogItem { id: string; at: string; entry: Entry }
export interface Supplier { due: number; date: string }

export interface Ledger {
  customers: Record<string, number>;
  suppliers: Record<string, Supplier>;
  log: LogItem[];
}

export function seedLedger(): Ledger {
  return {
    customers: { Ramesh: 800, Sunita: 300, Ganesh: 450, Prakash: 0 },
    suppliers: { 'Patil Traders': { due: 0, date: '' }, 'Shree Agencies': { due: 3200, date: '25 Nov' } },
    log: [],
  };
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** Returns a new ledger with the entry applied and logged. */
export function applyEntry(l: Ledger, entry: Entry, id = uid(), at = new Date()): Ledger {
  const customers = { ...l.customers };
  const suppliers = { ...l.suppliers };
  switch (entry.type) {
    case 'credit':
      customers[entry.name] = (customers[entry.name] ?? 0) + entry.amt;
      break;
    case 'received':
      customers[entry.name] = Math.max(0, (customers[entry.name] ?? 0) - entry.amt);
      break;
    case 'bill': {
      const s = suppliers[entry.name] ?? { due: 0, date: '' };
      suppliers[entry.name] = { due: s.due + entry.amt, date: entry.date };
      break;
    }
    case 'paysup': {
      const s = suppliers[entry.name] ?? { due: 0, date: '' };
      const due = Math.max(0, s.due - entry.amt);
      suppliers[entry.name] = { due, date: due ? s.date : '' };
      break;
    }
    case 'sale':
      break;
  }
  return { customers, suppliers, log: [{ id, at: at.toISOString(), entry }, ...l.log] };
}

/** Undo one logged entry. Balances are reversed; the clamp at zero is not. */
export function undoEntry(l: Ledger, id: string): Ledger {
  const item = l.log.find((x) => x.id === id);
  if (!item) return l;
  const e = item.entry;
  const customers = { ...l.customers };
  const suppliers = { ...l.suppliers };
  if (e.type === 'credit') customers[e.name] = Math.max(0, (customers[e.name] ?? 0) - e.amt);
  if (e.type === 'received') customers[e.name] = (customers[e.name] ?? 0) + e.amt;
  if (e.type === 'bill' && suppliers[e.name]) {
    const due = Math.max(0, suppliers[e.name].due - e.amt);
    suppliers[e.name] = { due, date: due ? suppliers[e.name].date : '' };
  }
  if (e.type === 'paysup' && suppliers[e.name]) suppliers[e.name] = { ...suppliers[e.name], due: suppliers[e.name].due + e.amt };
  return { customers, suppliers, log: l.log.filter((x) => x.id !== id) };
}

export interface DayTotals { sales: number; cash: number; upi: number; credit: number; received: number; bills: number; paidSup: number; count: number }

export function totals(log: LogItem[], match: (d: Date) => boolean): DayTotals {
  const t: DayTotals = { sales: 0, cash: 0, upi: 0, credit: 0, received: 0, bills: 0, paidSup: 0, count: 0 };
  for (const { at, entry: e } of log) {
    if (!match(new Date(at))) continue;
    t.count++;
    if (e.type === 'sale') { t.sales += e.amt; t.upi += e.upi; t.cash += e.amt - e.upi; }
    if (e.type === 'credit') t.credit += e.amt;
    if (e.type === 'received') t.received += e.amt;
    if (e.type === 'bill') t.bills += e.amt;
    if (e.type === 'paysup') t.paidSup += e.amt;
  }
  return t;
}

export const todayTotals = (l: Ledger, now = new Date()) => totals(l.log, (d) => sameDay(d, now));

export const owedToUs = (l: Ledger) =>
  Object.entries(l.customers).filter(([, a]) => a > 0).sort((a, b) => b[1] - a[1]);

export const owedBySupplier = (l: Ledger) =>
  Object.entries(l.suppliers).filter(([, v]) => v.due > 0).sort((a, b) => b[1].due - a[1].due);

export function describe(e: Entry): string {
  switch (e.type) {
    case 'credit': return e.name + ' ko udhaar';
    case 'received': return e.name + ' se wapas mila';
    case 'sale': return 'Bikri' + (e.upi ? ' (UPI ' + e.upi + ')' : ' (cash)');
    case 'bill': return e.name + ' ka bill';
    case 'paysup': return e.name + ' ko bheja';
  }
}
