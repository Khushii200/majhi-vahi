/* Text helpers: money formatting, Devanagari → Latin, and a "fold" that lets
   Hinglish typed by hand and Hindi/Marathi from speech recognition match the
   same keywords ("udhaar" = "udhar" = "उधार"). */

export const rs = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');

export const cap = (s: string) =>
  s.trim().replace(/\s+/g, ' ').replace(/(^|\s)([a-z])/g, (_, a: string, c: string) => a + c.toUpperCase());

const VOWELS: Record<string, string> = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ii', 'उ': 'u', 'ऊ': 'uu', 'ए': 'e', 'ऐ': 'ai',
  'ओ': 'o', 'औ': 'au', 'ऋ': 'ri', 'ऍ': 'e', 'ऑ': 'o',
};
const MATRAS: Record<string, string> = {
  'ा': 'aa', 'ि': 'i', 'ी': 'ii', 'ु': 'u', 'ू': 'uu', 'े': 'e', 'ै': 'ai', 'ो': 'o',
  'ौ': 'au', 'ृ': 'ri', 'ॅ': 'e', 'ॉ': 'o',
};
const CONS: Record<string, string> = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh',
  'ञ': 'n', 'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd',
  'ध': 'dh', 'न': 'n', 'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r',
  'ल': 'l', 'ळ': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
  'क़': 'q', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'ड़': 'r', 'ढ़': 'rh', 'फ़': 'f', 'य़': 'y',
};
const NUKTA_BASE: Record<string, string> = { 'ड': 'ड़', 'ढ': 'ढ़', 'ज': 'ज़', 'फ': 'फ़', 'क': 'क़', 'ख': 'ख़', 'ग': 'ग़' };
const VIRAMA = '्';
const NUKTA = '़';
const DIGITS = '०१२३४५६७८९';

/** Rough Devanagari → Latin. Good enough for names and keywords. */
export function translit(input: string): string {
  const chars = [...input.normalize('NFC')];
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    let c = chars[i];
    const d = DIGITS.indexOf(c);
    if (d >= 0) { out += String(d); continue; }
    if (chars[i + 1] === NUKTA && NUKTA_BASE[c]) { c = NUKTA_BASE[c]; i++; }
    if (CONS[c]) {
      out += CONS[c];
      const next = chars[i + 1];
      if (next === VIRAMA) { i++; continue; }
      if (next && MATRAS[next]) { out += MATRAS[next]; i++; continue; }
      // Schwa deletion at the end of a word: रमेश → ramesh, not ramesha
      const isWordEnd = !next || !(CONS[next] || MATRAS[next] || next === 'ं' || next === 'ँ' || next === NUKTA);
      if (!isWordEnd) out += 'a';
      continue;
    }
    if (VOWELS[c]) { out += VOWELS[c]; continue; }
    if (MATRAS[c]) { out += MATRAS[c]; continue; }
    if (c === 'ं' || c === 'ँ') { out += 'n'; continue; }
    if (c === 'ः') { out += 'h'; continue; }
    if (c === '।' || c === '॥') { out += '.'; continue; }
    if (c === NUKTA || c === VIRAMA) continue;
    out += c;
  }
  return out;
}

/** Lowercase Latin with long vowels and common spelling variants collapsed. */
export function fold(input: string): string {
  return translit(input)
    .toLowerCase()
    .replace(/₹/g, ' ')
    .replace(/(\d),(?=\d)/g, '$1')
    .replace(/aa+/g, 'a')
    .replace(/ii+|ee+/g, 'i')
    .replace(/uu+|oo+/g, 'u')
    .replace(/w/g, 'v')
    .replace(/[^\p{L}\p{N}.\s?]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Every rupee amount in a folded string. "5 hazar" → 5000, "2.5k" → 2500. */
export function amounts(folded: string): number[] {
  const out: number[] = [];
  const re = /(\d+(?:\.\d+)?)\s*(lakh|lak|hazar|hajar|thousand|k\b|sau|hundred)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(folded))) {
    let n = Number(m[1]);
    const unit = m[2];
    if (unit === 'lakh' || unit === 'lak') n *= 100000;
    else if (unit === 'hazar' || unit === 'hajar' || unit === 'thousand' || unit === 'k') n *= 1000;
    else if (unit === 'sau' || unit === 'hundred') n *= 100;
    out.push(n);
  }
  return out;
}

export const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_WORDS: [RegExp, number][] = [
  [/^(jan|janvari|janevari)/, 0], [/^(feb|farvari|phebruvari)/, 1], [/^(mar|march|marc)/, 2],
  [/^(apr|apral|epril)/, 3], [/^(may|mai|me\b)/, 4], [/^(jun)/, 5], [/^(jul|julai)/, 6],
  [/^(aug|agast|ogast)/, 7], [/^(sep|sitanbar|sitambar|saptembar)/, 8], [/^(oct|aktubar|oktobar)/, 9],
  [/^(nov|navanbar|navambar|novembar)/, 10], [/^(dec|disanbar|disambar|dasanbar)/, 11],
];

export const fmtDate = (d: Date) => d.getDate() + ' ' + cap(MONTHS[d.getMonth()]);

/** Find a due date like "2 Dec", "2 disambar", "2 tarikh" or "15 din mein".
 *  Returns the date as a string and which numbers were part of it. */
export function findDate(folded: string, today = new Date()): { str: string; iso: string; used: number[]; given: boolean } {
  const words = folded.split(' ');
  for (let i = 0; i < words.length - 1; i++) {
    const n = Number(words[i]);
    if (!Number.isInteger(n) || n < 1 || n > 31) continue;
    const next = words[i + 1];
    const month = MONTH_WORDS.find(([re]) => re.test(next));
    if (month) {
      const d = new Date(today.getFullYear(), month[1], n);
      if (d.getTime() < today.getTime() - 60 * 86400000) d.setFullYear(d.getFullYear() + 1);
      return { str: fmtDate(d), iso: iso(d), used: [n], given: true };
    }
    if (/^(tarik|tarikh|tarakh|tariq|date)/.test(next)) {
      const d = new Date(today.getFullYear(), today.getMonth(), n);
      if (d < today) d.setMonth(d.getMonth() + 1);
      return { str: fmtDate(d), iso: iso(d), used: [n], given: true };
    }
    if (/^(din|divas|days?)$/.test(next)) {
      const d = new Date(today); d.setDate(d.getDate() + n);
      return { str: fmtDate(d), iso: iso(d), used: [n], given: true };
    }
  }
  const d = new Date(today); d.setDate(d.getDate() + 15);
  return { str: fmtDate(d), iso: iso(d), used: [], given: false };
}

export const iso = (d: Date) =>
  d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

export const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
