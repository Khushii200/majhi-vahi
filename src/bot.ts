/* The bot's side of the conversation. Every reply waits for a "typing…"
   pause and every line added to the vahi waits for the shopkeeper's "Haan, sahi". */
import { addMsg, getState, openSheet, patchBody, patchMsg, setState, type Body, type Msg, type Row } from './store';
import {
  BIKRI, KIND_LABEL, applyEntry, balance, dena, describe, dueOf, history, kindOf, lena, makeEntry, names, todayLog, todayTotals, undoEntry,
  type BillItem, type Entry,
} from './lib/ledger';
import { understand } from './lib/parse';
import { findSupplierLoose, readBill } from './lib/bill';
import { cap, findDate, fmtDate, fold, iso, rs, sameDay } from './lib/text';

export const SHOP = { owner: 'Sunil', name: 'Sunil Kirana' };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let queue: Promise<unknown> = Promise.resolve();

/** Mark the shopkeeper's last messages read, show typing, then post the reply. */
function reply(body: Body, opts: { menu?: boolean; delay?: number } = {}): Promise<string> {
  const job = queue.then(async () => {
    markRead();
    await wait(350);
    setState(() => ({ typing: true }));
    const len = body.t === 'text' ? body.text.length : 80;
    await wait(opts.delay ?? Math.min(1600, 500 + len * 9));
    setState(() => ({ typing: false }));
    return addMsg({ side: 'in', body, menu: opts.menu });
  });
  queue = job.catch(() => undefined);
  return job;
}
const say = (text: string, opts?: { menu?: boolean; delay?: number }) => reply({ t: 'text', text }, opts);

function markRead() {
  setState((s) => ({ chat: s.chat.map((m) => (m.side === 'out' && m.status !== 'read' ? { ...m, status: 'read' } : m)) }));
}

/** Post the shopkeeper's own message with ✓ → ✓✓ ticks. */
export function send(body: Body): string {
  const id = addMsg({ side: 'out', body, status: 'sent' });
  setTimeout(() => patchMsg(id, (m) => (m.status === 'sent' ? { ...m, status: 'delivered' } : m)), 400);
  return id;
}

/* ---------- proposals: nothing is written until the shopkeeper agrees ---------- */

/** "Ramesh se lena: ₹800" / "Shree Agencies ko dena: ₹3,200" / "hisaab barabar". */
export function balanceLine(name: string, b: number): string {
  if (b > 0) return name + ' se lena: *' + rs(b) + '*';
  if (b < 0) return name + ' ko dena: *' + rs(-b) + '*';
  return name + ' ka hisaab barabar ✓';
}

const effect = (e: Entry) => (e.dir === 'out' ? e.amt : -e.amt);

function proposalNote(e: Entry, newName?: boolean): string {
  const l = getState().ledger;
  const before = balance(l, e.name);
  const k = kindOf(e);
  const lines: string[] = [];
  if (newName) lines.push('🆕 ' + e.name + ' naya naam hai, vahi mein jud jayega.');
  if (k === 'paiseAaye' && before > 0 && e.amt > before) lines.push('⚠️ ' + e.name + ' ka baaki sirf ' + rs(before) + ' tha. Baaki ' + rs(e.amt - before) + ' advance mein jama hoga.');
  if (k === 'paiseDiye' && before < 0 && e.amt > -before) lines.push('⚠️ ' + e.name + ' ko sirf ' + rs(-before) + ' dena tha.');
  if (k === 'maalAaya' && !e.dueGiven) lines.push('Tarikh nahi mili, isliye 15 din maan li. Badalni ho to "Badlo" dabaiye.');
  return lines.join('\n');
}

function proposalText(e: Entry): string {
  const l = getState().ledger;
  const after = balance(l, e.name) + effect(e);
  switch (kindOf(e)) {
    case 'bikri': return 'Bikri *' + rs(e.amt) + '*' + (e.upi ? '\n(cash ' + rs(e.amt - e.upi) + ' · UPI ' + rs(e.upi) + ')' : ' (sab cash)') + '\n\nSahi hai?';
    case 'udhaarDiya': return '*' + e.name + '* ko ' + rs(e.amt) + ' udhaar.\nIske baad ' + balanceLine(e.name, after) + '\n\nSahi hai?';
    case 'paiseAaye': return '*' + e.name + '* se ' + rs(e.amt) + ' aaye.\nIske baad ' + balanceLine(e.name, after) + '\n\nSahi hai?';
    case 'paiseDiye': return '*' + e.name + '* ko ' + rs(e.amt) + ' diye.\nIske baad ' + balanceLine(e.name, after) + '\n\nSahi hai?';
    case 'maalAaya': return '*' + e.name + '* ka bill *' + rs(e.amt) + '*\nDena hai *' + e.due + '* tak.\nIske baad ' + balanceLine(e.name, after) + '\n\nSahi hai?';
  }
}

export function propose(entry: Entry, extra: { newName?: boolean; fromBill?: { items: BillItem[]; dueRead: boolean } } = {}) {
  return reply({ t: 'proposal', entry, text: proposalText(entry), state: 'pending', note: proposalNote(entry, extra.newName), fromBill: extra.fromBill });
}

export function confirm(msgId: string, yes: boolean) {
  const m = getState().chat.find((x) => x.id === msgId);
  if (!m || m.body.t !== 'proposal' || m.body.state !== 'pending') return;
  const entry = m.body.entry;
  send({ t: 'text', text: yes ? 'Haan, sahi ✓' : 'Nahi' });
  if (!yes) {
    patchBody(msgId, 'proposal', { state: 'no' });
    void say('Theek hai, kuch nahi likha. Dobara boliye ya likhiye.');
    return;
  }
  const logId = Math.random().toString(36).slice(2, 10);
  setState((s) => ({ ledger: applyEntry(s.ledger, entry, logId) }));
  patchBody(msgId, 'proposal', { state: 'yes', logId });
  const l = getState().ledger;
  const lineNo = todayLog(l).length;
  const text = (entry.name === BIKRI
    ? 'Aaj ki kul bikri: *' + rs(todayTotals(l).sales) + '*'
    : balanceLine(entry.name, balance(l, entry.name))) + '\n_Aaj ki vahi mein line ' + lineNo + '_';
  const tell = entry.name === BIKRI ? undefined : { name: entry.name, text: tellText(entry, balance(l, entry.name)) };
  void reply({ t: 'saved', text, logId, tell });
}

/* ---------- telling the customer (or supplier) what was written ---------- */

/** The WhatsApp message for the other person, so both sides' books agree. */
export function tellText(e: Entry, after: number): string {
  const n = e.name;
  switch (kindOf(e)) {
    case 'udhaarDiya':
      return 'Namaste ' + n + ' ji 🙏\n' + SHOP.name + ': aaj aapke khate mein ' + rs(e.amt) + ' ka udhaar likha gaya.\nAapka kul baaki: ' + rs(after) + '.\nKuch galat lage to bata dijiye.';
    case 'paiseAaye':
      return 'Namaste ' + n + ' ji 🙏\n' + SHOP.name + ' ko aapke ' + rs(e.amt) + ' mil gaye. Dhanyavaad!\n' +
        (after > 0 ? 'Ab baaki: ' + rs(after) + '.' : after === 0 ? 'Aapka khata poora ho gaya ✓' : 'Aapke ' + rs(-after) + ' advance jama hain.');
    case 'maalAaya':
      return 'Namaste 🙏\n' + n + ' ka ' + rs(e.amt) + ' ka bill ' + SHOP.name + ' ki vahi mein likh liya.' + (e.due ? ' Bhugtan ' + e.due + ' tak.' : '') + '\nKul dena: ' + rs(Math.max(0, -after)) + '.';
    case 'paiseDiye':
      return 'Namaste 🙏\n' + SHOP.name + ' ne ' + n + ' ko ' + rs(e.amt) + ' bheje.\n' + (after < 0 ? 'Ab baaki dena: ' + rs(-after) + '.' : 'Hisaab barabar ✓');
    case 'bikri':
      return '';
  }
}

/** Opens the sheet that shows the message and asks for the number. */
export function openTell(msgId: string) {
  const m = getState().chat.find((x) => x.id === msgId);
  if (!m || m.body.t !== 'saved' || !m.body.tell) return;
  openSheet({ kind: 'tell', name: m.body.tell.name, text: m.body.tell.text, msgId });
}

/** Indian mobile → "91XXXXXXXXXX"; null if it doesn't look like one. */
export function normPhone(raw: string): string | null {
  const d = raw.replace(/\D/g, '').replace(/^0+/, '');
  if (d.length === 10 && /^[6-9]/.test(d)) return '91' + d;
  if (d.length === 12 && d.startsWith('91')) return d;
  return null;
}

/** Opens WhatsApp to that person (or to the contact picker) with the text filled in. */
export function openWhatsApp(name: string, text: string, phone: string | null, done: { msgId?: string; reminder?: boolean }) {
  if (phone) setState((s) => ({ phones: { ...s.phones, [name]: phone } }));
  window.open('https://wa.me/' + (phone ?? '') + '?text=' + encodeURIComponent(text), '_blank', 'noopener');
  if (done.msgId && !done.reminder) patchMsg(done.msgId, (m) => (m.body.t === 'saved' && m.body.tell ? { ...m, body: { ...m.body, tell: { ...m.body.tell, sent: true } } } : m));
  if (done.msgId && done.reminder) patchBody(done.msgId, 'reminder', { state: 'sent' });
  void say(phone
    ? 'WhatsApp khul gaya ✓ ' + name + ' ki chat mein message tayyar hai, bas bhej dijiye.'
    : 'WhatsApp khul gaya ✓ ' + name + ' ka contact chunkar bhej dijiye.');
}

export function undo(msgId: string) {
  const m = getState().chat.find((x) => x.id === msgId);
  if (!m || m.body.t !== 'saved' || m.body.undone) return;
  const logId = m.body.logId;
  const item = getState().ledger.log.find((x) => x.id === logId);
  setState((s) => ({ ledger: undoEntry(s.ledger, logId) }));
  patchBody(msgId, 'saved', { undone: true });
  send({ t: 'text', text: 'Galti ho gayi, hatao' });
  const after = item && item.entry.name !== BIKRI ? '\n' + balanceLine(item.entry.name, balance(getState().ledger, item.entry.name)) : '';
  void say('Vahi se hata diya ↩️' + (item ? '\n_' + describe(item.entry) + ' ' + rs(item.entry.amt) + '_' : '') + after +
    (m.body.tell?.sent ? '\n\n' + m.body.tell.name + ' ko pehle message gaya tha, unhe bata dijiye ki entry hata di.' : ''));
}

/** Edited values from the "Badlo" sheet replace the pending proposal with a new one. */
export function editProposal(msgId: string, entry: Entry) {
  const m = getState().chat.find((x) => x.id === msgId);
  if (!m || m.body.t !== 'proposal') return;
  const fromBill = m.body.fromBill;
  patchBody(msgId, 'proposal', { state: 'no' });
  send({ t: 'text', text: 'Badlo: ' + describe(entry) + ' ' + rs(entry.amt) + (entry.due && entry.udhaar && entry.dir === 'in' ? ', ' + entry.due + ' tak' : '') });
  void propose(entry, { fromBill, newName: entry.name !== BIKRI && !names(getState().ledger).includes(entry.name) });
}

/* ---------- understanding what the shopkeeper sent ---------- */

export function handleText(text: string) {
  if (!text.trim()) return;
  send({ t: 'text', text: text.trim() });
  respond(text);
}

export function handleVoice(v: { audio?: string; duration: number; transcript: string; levels: number[] }) {
  send({ t: 'voice', ...v });
  if (!v.transcript.trim()) {
    void say('Awaaz aa gayi, par shabd samajh nahi aaye 🙏\nThoda paas se, saaf boliye. Ya likh kar bhejiye.');
    return;
  }
  respond(v.transcript);
}

function respond(text: string) {
  const l = getState().ledger;
  const intent = understand(text, l);
  switch (intent.kind) {
    case 'propose': void propose(intent.entry, { newName: intent.newName }); return;
    case 'summary': void summary(); return;
    case 'khata': void khata(intent.only); return;
    case 'vahi': void vahi(intent.name); return;
    case 'statement': void statement(); return;
    case 'help': void help(); return;
    case 'menu': void say('Neeche *Menu* dabaiye 👇', { menu: true }); return;
    case 'greet': void say('Namaste ' + SHOP.owner + ' ji 🙏 Boliye, kya likhna hai?', { menu: true }); return;
    case 'remind': {
      const name = intent.name ?? lena(l)[0]?.[0];
      if (!name) { void say('Kisi ka kuch baaki nahi hai 👍'); return; }
      void remind(name); return;
    }
    case 'balance':
      if (intent.name) {
        const due = balance(l, intent.name) < 0 ? dueOf(l, intent.name) : '';
        void say(balanceLine(intent.name, balance(l, intent.name)) + (due ? ' (' + due + ' tak)' : '') + '\n_Saari entries: "' + intent.name + ' ka hisaab"_');
      } else void say(intent.unknownName + ' naam vahi mein nahi mila 🤔\nNaam sahi hai? Sab naam dekhne ke liye likhiye: _Kiska kitna baaki_');
      return;
    case 'noName':
      void say('Yeh ' + rs(intent.amt) + ' kiska hai? 🙏 Naam ke saath likhiye, jaise:\n_Ramesh ko ' + intent.amt + ' udhaar_\n_Aaj ki bikri ' + intent.amt + '_');
      return;
    case 'unknown':
      void say('Samajh nahi aaya 🙏 Rakam ke saath likhiye, jaise:\n_Ramesh ko 500 udhaar_\n_Sunita ne 300 wapas diye_\n_Aaj ki bikri 4500_');
  }
}

/* ---------- reports: everything is read off the one list ---------- */

export function summaryText(): string {
  const l = getState().ledger;
  const T = todayTotals(l);
  const L = lena(l).reduce((a, [, v]) => a + v, 0);
  const D = dena(l);
  const DT = D.reduce((a, [, v]) => a + v, 0);
  return '*Aaj ka hisaab 🌙*\n' +
    'Bikri: *' + rs(T.sales) + '*' + (T.sales ? ' (cash ' + rs(T.cash) + ' · UPI ' + rs(T.upi) + ')' : '') + '\n' +
    'Udhaar diya: ' + rs(T.udhaarDiya) + '\n' +
    'Udhaar ke paise aaye: ' + rs(T.paiseAaye) + '\n' +
    (T.maalAaya ? 'Maal udhaar aaya (bill): ' + rs(T.maalAaya) + '\n' : '') +
    (T.paiseDiye ? 'Paise diye: ' + rs(T.paiseDiye) + '\n' : '') +
    '_Aaj vahi mein ' + T.count + ' line_\n' +
    '\nSab se lena: *' + rs(L) + '*\n' +
    'Sab ko dena: *' + rs(DT) + '*' +
    (D.length ? '\n_' + D.map(([k, v, due]) => k + ' ' + rs(v) + (due ? ' (' + due + ')' : '')).join(', ') + '_' : '');
}

export const summary = () => say(summaryText(), { menu: true });

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
const dayMon = (iso: string) => { const d = new Date(iso); return fmtDate(d) + (sameDay(d, new Date()) ? ', aaj' : ''); };

/** Everyone with a balance, from the one list: who owes the shop and whom the shop owes. */
export function khata(only?: 'lena' | 'dena') {
  const l = getState().ledger;
  const L = only === 'dena' ? [] : lena(l);
  const D = only === 'lena' ? [] : dena(l);
  if (!L.length && !D.length) return say(only === 'dena' ? 'Kisi ko kuch dena baaki nahi 👍' : 'Sab hisaab barabar hai 👍', { menu: true });
  const rows: Row[] = [
    ...L.map(([n, a]): Row => [n, rs(a), 'lena']),
    ...D.map(([n, a, due]): Row => [n, rs(a), 'dena' + (due ? ' · ' + due + ' tak' : '')]),
  ];
  const sum = (xs: [string, number, ...unknown[]][]) => xs.reduce((s, [, a]) => s + a, 0);
  return reply({
    t: 'table', title: only === 'dena' ? 'Kisko kitna dena 🚚' : 'Khata: kiska kitna 📒', rows,
    footer: (L.length ? 'Kul lena: *' + rs(sum(L)) + '*\n' : '') + (D.length ? 'Kul dena: *' + rs(sum(D)) + '*\n' : '') +
      'Kisi ek ki saari entries: _Ramesh ka hisaab_',
  }, { menu: true });
}

/** The vahi itself: today's lines, or every line for one name. */
export function vahi(name?: string) {
  const l = getState().ledger;
  const lines = name ? history(l, name) : todayLog(l);
  if (!lines.length) return say(name ? name + ' ki koi entry nahi mili.' : 'Aaj abhi tak vahi mein kuch nahi likha. Boliye, kya likhna hai?', { menu: true });
  const rows = lines.slice(0, 25).map(({ at, entry }): Row => [
    name ? KIND_LABEL[kindOf(entry)] : describe(entry), rs(entry.amt), name ? dayMon(at) : hhmm(at),
  ]);
  const more = lines.length > 25 ? '\n_+' + (lines.length - 25) + ' purani entries PDF mein_' : '';
  const footer = name
    ? balanceLine(name, balance(l, name)) + more + (balance(l, name) > 0 ? '\nYaad dilana ho to: _' + name + ' ko yaad dilao_' : '')
    : 'Aaj ' + lines.length + ' line' + more + '\nKisi ek ki entries: _Ramesh ka hisaab_';
  return reply({ t: 'table', title: name ? name + ' ka hisaab 📖' : 'Aaj ki vahi 📖', rows, footer }, { menu: true });
}

export function vahiPicker() {
  const l = getState().ledger;
  openSheet({
    kind: 'options', title: 'Kiska hisaab dekhna hai?', hint: 'Ek naam chuniye',
    options: names(l).map((n) => {
      const b = balance(l, n);
      return { label: n, small: b > 0 ? rs(b) + ' lena' : b < 0 ? rs(-b) + ' dena' : 'barabar', run: () => { send({ t: 'text', text: n + ' ka hisaab' }); void vahi(n); } };
    }),
  });
}

export async function statement() {
  const now = new Date();
  const month = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  const { makeStatement } = await import('./lib/pdf'); // jsPDF is big; load it only when needed
  const { pages, entries, name } = makeStatement(getState().ledger, month, SHOP, false);
  await reply({ t: 'doc', month, name, pages, entries });
  return say('Is mahine ki poori vahi. Kholne ke liye PDF dabaiye. Chahein to print karke laal vahi ke saath rakhiye.');
}

export async function downloadStatement(month: string) {
  const { makeStatement } = await import('./lib/pdf');
  makeStatement(getState().ledger, month, SHOP, true);
}

export function help() {
  return say('Sab kuch ek hi vahi mein, line se line likha jaata hai. Aap aise bhej sakte hain:\n' +
    '🎤 Voice note: _"Ramesh ko 500 udhaar diye"_\n' +
    '📷 Supplier ke bill ki photo\n' +
    '✍️ _Sunita ne 300 wapas diye_\n' +
    '✍️ _Aaj ki bikri 6850 UPI 2950_\n' +
    '✍️ _Ramesh ka hisaab_ (uski saari entries)\n' +
    '✍️ _Aaj ki vahi_ · _Aaj ka hisaab_\n\n' +
    'Har baar main pehle poochungi, aapke "Haan" ke baad hi likhungi. Likhne ke baad aap customer ko WhatsApp par bata sakte hain.\n' +
    'Aapki laal vahi waise hi chalti rahegi. Hum bas uska backup hain.', { menu: true });
}

export function reminderText(name: string, amt: number) {
  return 'Namaste ' + name + ' ji, ' + SHOP.name + ' mein aapka ' + rs(amt) + ' baaki hai. Suvidha ho to UPI ya cash se de dijiye. Dhanyavaad! 🙏';
}

export function remind(name: string) {
  const amt = balance(getState().ledger, name);
  if (amt <= 0) return say(balanceLine(name, amt) + ', yaad dilane ki zaroorat nahi 👍');
  return reply({ t: 'reminder', name, amt, state: 'pending' });
}

export function sendReminder(msgId: string, go: boolean) {
  const m = getState().chat.find((x) => x.id === msgId);
  if (!m || m.body.t !== 'reminder' || m.body.state !== 'pending') return;
  if (go) {
    // Shows the message and the saved number; WhatsApp opens with the text filled in.
    openSheet({ kind: 'tell', name: m.body.name, text: reminderText(m.body.name, m.body.amt), msgId, reminder: true });
  } else {
    patchBody(msgId, 'reminder', { state: 'no' });
    void say('Theek hai, nahi bheja.');
  }
}

export function remindPicker() {
  const c = lena(getState().ledger);
  if (!c.length) { void say('Kisi ka kuch baaki nahi hai 👍'); return; }
  openSheet({
    kind: 'options', title: 'Kise yaad dilana hai?', hint: 'Ek naam chuniye',
    options: c.map(([n, a]) => ({ label: n, small: rs(a) + ' baaki', run: () => { send({ t: 'text', text: n + ' ko yaad dilao' }); void remind(n); } })),
  });
}

/* ---------- bills ---------- */

export async function handleBillPhoto(file: File) {
  const { full, thumb } = await shrink(file);
  send({ t: 'image', src: thumb });
  markRead();
  setState(() => ({ typing: true }));
  try {
    const bill = await readBill(full);
    setState(() => ({ typing: false }));
    if (!bill.is_bill || !bill.total) {
      await say(bill.is_bill
        ? 'Bill mila, par kul rakam saaf nahi dikhi 🙏\nSupplier ka naam aur rakam likh dijiye, jaise:\n_Patil Traders bill 12400 2 Dec_'
        : 'Yeh bill jaisa nahi lag raha 🤔 Supplier ke bill ki saaf photo bhejiye.');
      return;
    }
    const known = names(getState().ledger);
    const name = (bill.supplier && findSupplierLoose(known, bill.supplier)) || cap(fold(bill.supplier ?? 'Supplier')).slice(0, 40);
    let date: string; let dueRead = false;
    if (bill.due_date) { date = fmtDate(new Date(bill.due_date + 'T00:00')); dueRead = true; }
    else date = findDate('').str;
    const entry = makeEntry('maalAaya', name, bill.total, { due: date, dueGiven: dueRead });
    await propose(entry, { newName: !known.includes(name), fromBill: { items: bill.items, dueRead } });
  } catch (err) {
    setState(() => ({ typing: false }));
    const code = err instanceof Error ? err.message : '';
    await say(code === 'static'
      ? 'Photo mil gayi ✓ Is online demo mein bill padhne wala AI chalu nahi hai 🙏\nNaam aur rakam likh dijiye, jaise:\n_Patil Traders bill 12400 2 Dec_\nYa 📎 se *Sample bill* try kijiye.'
      : code === 'no_key'
      ? 'Bill padhne ke liye AI chalu nahi hai (API key nahi mili) 🙏\nAbhi ke liye naam aur rakam likh dijiye:\n_Patil Traders bill 12400 2 Dec_'
      : 'Photo padh nahi paayi, internet ya server mein dikkat hai 🙏\nNaam aur rakam likh dijiye:\n_Patil Traders bill 12400 2 Dec_');
  }
}

export function sampleBill() {
  const due = fmtDate(new Date(Date.now() + 10 * 86400000));
  send({ t: 'sampleBill', due });
  void propose(makeEntry('maalAaya', 'Patil Traders', 12400, { due, dueGiven: true }), {
    fromBill: { dueRead: true, items: [
      { name: 'Tata Salt', qty: '50 pkt', amount: 1250 },
      { name: 'Fortune oil 1L', qty: '40', amount: 6200 },
      { name: 'Parle-G box', qty: '10', amount: 4950 },
    ] },
  });
}

async function shrink(file: File): Promise<{ full: string; thumb: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url;
    });
    const draw = (max: number, q: number) => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', q);
    };
    return { full: draw(1600, 0.85), thumb: draw(520, 0.7) };
  } finally { URL.revokeObjectURL(url); }
}

/* ---------- the 8 pm message ---------- */

export function eveningPush(force = false) {
  const s = getState();
  const today = iso(new Date());
  if (!force && (s.lastPush === today || new Date().getHours() < 20 || todayTotals(s.ledger).count === 0)) return;
  setState(() => ({ lastPush: today }));
  addMsg({ side: 'note', body: { t: 'text', text: 'Shaam 8:00 · Majhi Vahi ne khud bheja' } });
  void say(summaryText() + '\n\nSab sahi hai? Kuch chhoot gaya ho to abhi bhej dijiye.', { menu: true });
}

export function greetIfEmpty() {
  if (getState().chat.length) return;
  addMsg({
    side: 'in', menu: true,
    body: { t: 'text', text: '*Namaste ' + SHOP.owner + ' ji 🙏*\nMain aapki Majhi Vahi hoon. Udhaar, bikri ya supplier ka bill: bas voice note ya photo bhejiye. Main likh lungi aur shaam ko hisaab bhejungi.\n\nNeeche 🎤 dabakar boliye, 📷 se bill bhejiye, ya likhiye.' },
  });
}

export const isToday = (m: Msg) => sameDay(new Date(m.at), new Date());
