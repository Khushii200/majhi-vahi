import { BIKRI, balance, makeEntry, names, type Entry, type Ledger } from './ledger';
import { amounts, cap, findDate, fold } from './text';

export type Intent =
  | { kind: 'propose'; entry: Entry; newName?: boolean }
  | { kind: 'summary' }
  | { kind: 'khata'; only?: 'lena' | 'dena' }
  | { kind: 'vahi'; name?: string }
  | { kind: 'statement' }
  | { kind: 'help' }
  | { kind: 'menu' }
  | { kind: 'greet' }
  | { kind: 'remind'; name: string | null }
  | { kind: 'balance'; name?: string; unknownName?: string }
  | { kind: 'noName'; amt: number }
  | { kind: 'unknown' };

/** Words that sit where a name would but are not names. */
const NOT_NAMES = new Set(['aj', 'maine', 'mene', 'unko', 'isko', 'usko', 'total', 'bill', 'upi', 'kal', 'sab', 'sabko', 'kis', 'kisko', 'kiska', 'kitna', 'mujhe', 'humne', 'hamne', 'rupaye', 'rupay', 'rs', 'udhar', 'cash', 'jama', 'mahine', 'din', 'hafte', 'pure', 'pura']);

const W = {
  sale: /\b(bikri|bikari|bikr|sale|sales|vikri|galla|dhanda|kamai)\b/,
  bill: /\b(bill|bil|maal|mal|stock|saman aya|invoice)\b/,
  udhar: /\b(udhar|udhari|udhaar|credit|khate me|khate mein)\b/,
  took: /\b(liya|liye|lia|lie|le gaya|le gayi|le gae|ghetle|ghetla|ghetli)\b/,
  back: /\b(vapas|vapis|jama|lautaye|lautae|chukaye|chukae|bhare|bharle|mile|mila|mil gaye|dile|parat|aye|aaye)\b/,
  gave: /\b(diye|diya|dia|die|de diye|de die|dile|dila)\b/,
  paid: /\b(bhej|bheja|bheje|bhejo|chuka|chukaya|payment|pay|paid)\b/,
};

/** A known name that appears in the text ("patil" finds "Patil Traders"). */
export function knownIn(list: string[], folded: string): string | null {
  return list.find((n) => {
    const f = fold(n);
    return new RegExp('\\b' + f + '\\b').test(folded) || new RegExp('\\b' + f.split(' ')[0] + '\\b').test(folded);
  }) ?? null;
}

/** "agencies" → "Shree Agencies" when the word is part of a known name. */
function resolve(list: string[], cand: string): string | null {
  return list.find((n) => fold(n) === cand)
    ?? list.find((n) => { const w = fold(n).split(' '); return w.length > 1 && (w[0] === cand || w[w.length - 1] === cand); })
    ?? null;
}

/** The word right before one of the given particles, e.g. "ramesh" in "ramesh ko 500". */
function nameBefore(folded: string, particles: string): string | null {
  const re = new RegExp('([a-z]+)\\s+(?:' + particles + ')\\b', 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(folded))) if (!NOT_NAMES.has(m[1])) return m[1];
  return null;
}

export function understand(raw: string, l: Ledger, today = new Date()): Intent {
  const t = fold(raw);
  if (!t) return { kind: 'unknown' };
  const nums = amounts(t);
  const list = names(l);
  const who = (cand: string | null) => (cand ? resolve(list, cand) ?? knownIn(list, cand) : null);

  if (/^(hi|hello|namaste|namaskar|ram ram|jai shri krishna)\b/.test(t) && !nums.length) return { kind: 'greet' };
  if (/^(menu|☰)/.test(t)) return { kind: 'menu' };
  if (/\b(statement|pdf|report)\b/.test(t)) return { kind: 'statement' };

  // "Ramesh ka hisaab", "Ramesh ki vahi", "Aaj ki vahi"
  if (/\b(hisab|hishob|hisaab|vahi|entries|entry|history|lekha)\b/.test(t) && !nums.length) {
    const n = who(nameBefore(t, 'ka|ki|ke|che|cha|chi')) ?? knownIn(list, t);
    if (n) return { kind: 'vahi', name: n };
    if (/\b(vahi|entries|entry|history)\b/.test(t)) return { kind: 'vahi' };
  }
  if (/\b(hisab|hishob|hisaab|summary|aj ka total)\b/.test(t) && !/\b(kiska|sab ka|sabka)\b/.test(t)) return { kind: 'summary' };
  if (/\b(supplier|dena hai|kitna dena|kisko dena|kise dena)\b/.test(t) && !nums.length && !knownIn(list, t)) return { kind: 'khata', only: 'dena' };
  if (/\b(kiska|kiske|khata|sabka|sab ka|list|kaun kaun|lena)\b/.test(t) && !nums.length) return { kind: 'khata' };
  if (/\b(help|madad|kaise|samjhao)\b/.test(t) && !nums.length) return { kind: 'help' };

  if (/\b(yad|remind|reminder|tagada|ugahi)\b/.test(t)) {
    return { kind: 'remind', name: who(nameBefore(t, 'ko|la|ke|ki')) ?? knownIn(list, t) };
  }

  if (/\b(kitna|kitne|kitni|baki|balance|kiti)\b/.test(t) && !nums.length) {
    const known = knownIn(list, t);
    if (known) return { kind: 'balance', name: known };
    const n = nameBefore(t, 'ka|ki|ke|che|cha|chi|ko');
    if (n) return who(n) ? { kind: 'balance', name: who(n)! } : { kind: 'balance', unknownName: cap(n) };
  }

  if (!nums.length) return { kind: 'unknown' };
  const propose = (entry: Entry): Intent => ({ kind: 'propose', entry, newName: entry.name !== BIKRI && !list.includes(entry.name) });

  if (W.sale.test(t)) {
    const total = nums[0];
    const um = t.match(/\b(?:upi|yupiai|phonepe|gpay|paytm|online)\D*?(\d+(?:\.\d+)?)/) ?? t.match(/(\d+(?:\.\d+)?)\s*(?:upi|online)/);
    const upiRaw = um ? Number(um[1]) : 0;
    const upi = upiRaw === total && nums.length > 1 ? Math.min(nums[1], total) : Math.min(upiRaw, total);
    return propose(makeEntry('bikri', BIKRI, total, { upi }));
  }

  if (W.bill.test(t)) {
    const m = t.match(/^([a-z][a-z ]*?)\s+(?:ka|ki|che|cha|se)?\s*(?:bill|bil|maal|mal)/);
    const name = knownIn(list, t) ?? (m && !NOT_NAMES.has(m[1]) ? cap(m[1]) : 'Supplier');
    const d = findDate(t, today);
    const amt = nums.find((n) => !d.used.includes(n)) ?? nums[0];
    return propose(makeEntry('maalAaya', name, amt, { due: d.str, dueGiven: d.given }));
  }

  const giver = nameBefore(t, 'ne|kadun|se');
  const taker = nameBefore(t, 'ko|la|ke nam|ke khate');
  const pick = (c: string) => who(c) ?? cap(c);

  // "Ramesh ne 500 ka saman udhaar liya": udhaar given, even though it has "ne"
  if (W.udhar.test(t) && W.took.test(t) && !W.back.test(t) && (giver || taker)) {
    return propose(makeEntry('udhaarDiya', pick((giver ?? taker)!), nums[0]));
  }
  if (giver && (W.back.test(t) || W.gave.test(t)) && !W.udhar.test(t)) {
    return propose(makeEntry('paiseAaye', pick(giver), nums[0]));
  }
  if (taker) {
    const name = pick(taker);
    // Money sent (to a supplier, usually) or goods given on udhaar? Both go in the "naam" column.
    const paid = W.paid.test(t) || (W.gave.test(t) && !W.udhar.test(t) && balance(l, name) < 0);
    return propose(makeEntry(paid ? 'paiseDiye' : 'udhaarDiya', name, nums[0]));
  }

  return { kind: 'noName', amt: nums[0] };
}
