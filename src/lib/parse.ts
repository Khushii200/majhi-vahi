import type { Entry, Ledger } from './ledger';
import { amounts, cap, findDate, fold } from './text';

export type Intent =
  | { kind: 'propose'; entry: Entry; newName?: boolean }
  | { kind: 'summary' }
  | { kind: 'khata' }
  | { kind: 'suppliers' }
  | { kind: 'statement' }
  | { kind: 'help' }
  | { kind: 'menu' }
  | { kind: 'greet' }
  | { kind: 'remind'; name: string | null }
  | { kind: 'balance'; customer?: string; supplier?: string; unknownName?: string }
  | { kind: 'noName'; amt: number }
  | { kind: 'unknown' };

/** Words that sit where a name would but are not names. */
const NOT_NAMES = new Set(['aj', 'maine', 'mene', 'unko', 'isko', 'usko', 'total', 'bill', 'upi', 'kal', 'sab', 'sabko', 'kis', 'kisko', 'kiska', 'kitna', 'mujhe', 'humne', 'hamne', 'rupaye', 'rupay', 'rs', 'udhar', 'cash', 'jama']);

const W = {
  sale: /\b(bikri|bikari|bikr|sale|sales|vikri|galla|dhanda|kamai)\b/,
  bill: /\b(bill|bil|maal|mal|stock|saman aya|invoice)\b/,
  udhar: /\b(udhar|udhari|udhaar|credit|khate me|khate mein)\b/,
  took: /\b(liya|liye|lia|lie|le gaya|le gayi|le gae|ghetle|ghetla|ghetli)\b/,
  back: /\b(vapas|vapis|jama|lautaye|lautae|chukaye|chukae|bhare|bharle|mile|mila|mil gaye|dile|parat)\b/,
  gave: /\b(diye|diya|dia|die|de diye|de die|dile|dila)\b/,
  pay: /\b(bhej|bheja|bheje|bhej diye|chuka|chukaya|payment|pay|diye|diya|die|de diye|dile|bharle)\b/,
};

function findName(map: Record<string, unknown>, candidate: string): string | null {
  const f = fold(candidate);
  return Object.keys(map).find((k) => fold(k) === f) ?? null;
}

export function findSupplier(map: Record<string, unknown>, folded: string): string | null {
  return Object.keys(map).find((s) => {
    const f = fold(s);
    return folded.includes(f) || new RegExp('\\b' + f.split(' ')[0] + '\\b').test(folded);
  }) ?? null;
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

  if (/^(hi|hello|namaste|namaskar|ram ram|jai shri krishna)\b/.test(t) && !nums.length) return { kind: 'greet' };
  if (/^(menu|☰)/.test(t)) return { kind: 'menu' };
  if (/\b(statement|pdf|report)\b/.test(t)) return { kind: 'statement' };
  if (/\b(hisab|hishob|hisaab|summary|aj ka total)\b/.test(t) && !/\b(kiska|sab ka|sabka)\b/.test(t)) return { kind: 'summary' };
  if (/\b(kiska|kiske|khata|sabka|sab ka|list|kaun kaun)\b/.test(t) && !nums.length) return { kind: 'khata' };
  if (/\b(supplier|dena hai|kitna dena)\b/.test(t) && !nums.length && !findSupplier(l.suppliers, t)) return { kind: 'suppliers' };
  if (/\b(help|madad|kaise|samjhao)\b/.test(t) && !nums.length) return { kind: 'help' };

  if (/\b(yad|remind|reminder|tagada|ugahi)\b/.test(t)) {
    const n = nameBefore(t, 'ko|la|ke|ki');
    return { kind: 'remind', name: n ? findName(l.customers, n) : null };
  }

  if (/\b(kitna|kitne|kitni|baki|balance|kiti)\b/.test(t) && !nums.length) {
    const sup = findSupplier(l.suppliers, t);
    if (sup) return { kind: 'balance', supplier: sup };
    const n = nameBefore(t, 'ka|ki|ke|che|cha|chi|ko');
    if (n) {
      const who = findName(l.customers, n);
      return who ? { kind: 'balance', customer: who } : { kind: 'balance', unknownName: cap(n) };
    }
  }

  if (!nums.length) return { kind: 'unknown' };

  if (W.sale.test(t)) {
    const total = nums[0];
    const um = t.match(/\b(?:upi|yupiai|phonepe|gpay|paytm|online)\D*?(\d+(?:\.\d+)?)/) ?? t.match(/(\d+(?:\.\d+)?)\s*(?:upi|online)/);
    const upiRaw = um ? Number(um[1]) : 0;
    const upi = upiRaw === total && nums.length > 1 ? Math.min(nums[1], total) : Math.min(upiRaw, total);
    return { kind: 'propose', entry: { type: 'sale', amt: total, upi } };
  }

  if (W.bill.test(t)) {
    const sup = findSupplier(l.suppliers, t);
    const m = t.match(/^([a-z][a-z ]*?)\s+(?:ka|ki|che|cha|se)?\s*(?:bill|bil|maal|mal)/);
    const name = sup ?? (m && !NOT_NAMES.has(m[1]) ? cap(m[1]) : 'Supplier');
    const d = findDate(t, today);
    const amt = nums.find((n) => !d.used.includes(n)) ?? nums[0];
    return { kind: 'propose', entry: { type: 'bill', name, amt, date: d.str, dateGiven: d.given }, newName: !sup };
  }

  const sup = findSupplier(l.suppliers, t);
  if (sup && W.pay.test(t) && !W.udhar.test(t)) return { kind: 'propose', entry: { type: 'paysup', name: sup, amt: nums[0] } };

  // "Ramesh ne 500 ka saman udhaar liya" → credit, even though it has "ne"
  if (W.udhar.test(t) && W.took.test(t) && !W.back.test(t)) {
    const n = nameBefore(t, 'ne|ko|la|ke nam');
    if (n) return credit(l, n, nums[0]);
  }

  const giver = nameBefore(t, 'ne|kadun|se');
  if (giver && (W.back.test(t) || (W.gave.test(t) && !W.udhar.test(t)))) {
    const who = findName(l.customers, giver);
    return { kind: 'propose', entry: { type: 'received', name: who ?? cap(giver), amt: nums[0] }, newName: !who };
  }

  const taker = nameBefore(t, 'ko|la|ke nam|ke khate');
  if (taker) return credit(l, taker, nums[0]);

  return { kind: 'noName', amt: nums[0] };
}

function credit(l: Ledger, n: string, amt: number): Intent {
  const who = findName(l.customers, n);
  return { kind: 'propose', entry: { type: 'credit', name: who ?? cap(n), amt }, newName: !who };
}
