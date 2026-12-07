import { useSyncExternalStore } from 'react';
import type { BillItem, Entry, Ledger } from './lib/ledger';
import { seedLedger, uid } from './lib/ledger';

export type Lang = 'hi-IN' | 'mr-IN' | 'en-IN';

export type Body =
  | { t: 'text'; text: string }
  | { t: 'voice'; audio?: string; duration: number; transcript: string; levels: number[] }
  | { t: 'image'; src: string; caption?: string }
  | { t: 'sampleBill'; due?: string }
  | { t: 'proposal'; entry: Entry; text: string; state: 'pending' | 'yes' | 'no'; note?: string; logId?: string; fromBill?: { items: BillItem[]; dueRead: boolean } }
  | { t: 'saved'; text: string; logId: string; undone?: boolean; tell?: Tell }
  | { t: 'table'; title: string; rows: Row[]; footer?: string }
  | { t: 'doc'; month: string; name: string; pages: number; entries: number }
  | { t: 'reminder'; name: string; amt: number; state: 'pending' | 'sent' | 'no' };

/** A WhatsApp message for the person an entry is about, so they see what was written. */
export interface Tell { name: string; text: string; sent?: boolean }
/** Label, amount, and an optional small line (time or date). */
export type Row = [string, string, string?];

export interface Msg {
  id: string;
  side: 'in' | 'out' | 'note';
  at: string;
  status?: 'sent' | 'delivered' | 'read';
  menu?: boolean;
  body: Body;
}

export interface SheetOption { label: string; small?: string; run: () => void }
export type Sheet =
  | { kind: 'options'; title: string; hint?: string; options: SheetOption[] }
  | { kind: 'edit'; msgId: string }
  | { kind: 'tell'; name: string; text: string; msgId?: string; reminder?: boolean };

export interface AppState {
  ledger: Ledger;
  chat: Msg[];
  lang: Lang;
  /** WhatsApp numbers the shopkeeper saved, by name. */
  phones: Record<string, string>;
  lastPush: string;
  typing: boolean;
  sheet: Sheet | null;
}

const KEY = 'majhi-vahi-v4'; // v4: single-entry vahi (one list)
const MAX_CHAT = 200;

function fresh(): AppState {
  return { ledger: seedLedger(), chat: [], lang: 'hi-IN', phones: {}, lastPush: '', typing: false, sheet: null };
}

function load(): AppState {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (Array.isArray(s?.ledger?.log) && Array.isArray(s.chat)) return { ...fresh(), ...s, typing: false, sheet: null };
  } catch { /* fall through */ }
  return fresh();
}

let state = load();
const listeners = new Set<() => void>();
let saveTimer = 0;

function persist() {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    const { ledger, chat, lang, phones, lastPush } = state;
    const data = { ledger, chat: chat.slice(-MAX_CHAT), lang, phones, lastPush };
    try { localStorage.setItem(KEY, JSON.stringify(data)); }
    catch {
      // Storage full (voice notes and photos are big): drop media from older messages and retry.
      const slim = data.chat.map((m, i) => i < data.chat.length - 20 && (m.body.t === 'voice' || m.body.t === 'image')
        ? { ...m, body: m.body.t === 'voice' ? { ...m.body, audio: undefined } : { t: 'text' as const, text: '📷 Photo' } }
        : m);
      try { localStorage.setItem(KEY, JSON.stringify({ ...data, chat: slim })); } catch { /* give up quietly */ }
    }
  }, 250);
}

export const getState = () => state;

export function setState(fn: (s: AppState) => Partial<AppState>) {
  state = { ...state, ...fn(state) };
  listeners.forEach((l) => l());
  persist();
}

export function useStore<T>(sel: (s: AppState) => T): T {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    () => sel(state),
  );
}

export function addMsg(m: Omit<Msg, 'id' | 'at'> & { at?: string }): string {
  const id = uid();
  setState((s) => ({ chat: [...s.chat, { id, at: m.at ?? new Date().toISOString(), ...m }] }));
  return id;
}

export function patchMsg(id: string, fn: (m: Msg) => Msg) {
  setState((s) => ({ chat: s.chat.map((m) => (m.id === id ? fn(m) : m)) }));
}

export function patchBody<T extends Body['t']>(id: string, t: T, patch: Partial<Extract<Body, { t: T }>>) {
  patchMsg(id, (m) => (m.body.t === t ? { ...m, body: { ...m.body, ...patch } as Body } : m));
}

export const openSheet = (sheet: Sheet) => setState(() => ({ sheet }));
export const closeSheet = () => setState(() => ({ sheet: null }));

export function resetAll() {
  state = fresh();
  listeners.forEach((l) => l());
  persist();
}
