/* The bot's side of the conversation. Every reply waits for a "typing…"
   pause and every ledger change waits for the shopkeeper's "Haan, sahi". */
import { addMsg, getState, openSheet, patchBody, patchMsg, setState, type Body, type Msg } from './store';
import { applyEntry, describe, owedBySupplier, owedToUs, todayTotals, undoEntry, type BillItem, type Entry } from './lib/ledger';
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

function proposalNote(e: Entry, newName?: boolean): string {
  const { customers, suppliers } = getState().ledger;
  const lines: string[] = [];
  if (newName && (e.type === 'credit' || e.type === 'received')) lines.push('🆕 ' + e.name + ' naya naam hai, khata khul jayega.');
  if (e.type === 'received' && e.amt > (customers[e.name] ?? 0)) lines.push('⚠️ ' + e.name + ' ka baaki sirf ' + rs(customers[e.name] ?? 0) + ' tha.');
  if (e.type === 'paysup' && e.amt > (suppliers[e.name]?.due ?? 0)) lines.push('⚠️ ' + e.name + ' ko sirf ' + rs(suppliers[e.name]?.due ?? 0) + ' dena tha.');
  if (e.type === 'bill' && !e.dateGiven) lines.push('Tarikh nahi mili, isliye 15 din maan li. Badalni ho to "Badlo" dabaiye.');
  return lines.join('\n');
}

function proposalText(e: Entry): string {
  const { customers, suppliers } = getState().ledger;
  switch (e.type) {
    case 'credit': return '*' + e.name + '*: ' + rs(e.amt) + ' udhaar.\nKul baaki ' + rs((customers[e.name] ?? 0) + e.amt) + ' ho jayega.\n\nSahi hai?';
    case 'received': return '*' + e.name + '* ne ' + rs(e.amt) + ' wapas diye.\nBaaki bachega ' + rs(Math.max(0, (customers[e.name] ?? 0) - e.amt)) + '.\n\nSahi hai?';
    case 'sale': return 'Aaj ki bikri *' + rs(e.amt) + '*' + (e.upi ? '\n(cash ' + rs(e.amt - e.upi) + ' · UPI ' + rs(e.upi) + ')' : ' (sab cash)') + '\n\nSahi hai?';
    case 'bill': return '*' + e.name + '* ka bill *' + rs(e.amt) + '*\nDena hai *' + e.date + '* tak.\n\nSahi hai?';
    case 'paysup': return '*' + e.name + '* ko ' + rs(e.amt) + ' bheje.\nAb dena baaki ' + rs(Math.max(0, (suppliers[e.name]?.due ?? 0) - e.amt)) + '.\n\nSahi hai?';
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
  void reply({ t: 'saved', text: savedLine(entry), logId });
}

function savedLine(e: Entry): string {
  const l = getState().ledger;
  if (e.type === 'credit' || e.type === 'received') return e.name + ' ka kul baaki: *' + rs(l.customers[e.name] ?? 0) + '*';
  if (e.type === 'sale') return 'Aaj ki kul bikri: *' + rs(todayTotals(l).sales) + '*';
  const s = l.suppliers[e.name];
  return e.name + ' ko dena: *' + rs(s?.due ?? 0) + '*' + (s?.date ? ' (' + s.date + ' tak)' : '');
}

export function undo(msgId: string) {
  const m = getState().chat.find((x) => x.id === msgId);
  if (!m || m.body.t !== 'saved' || m.body.undone) return;
  const logId = m.body.logId;
  const item = getState().ledger.log.find((x) => x.id === logId);
  setState((s) => ({ ledger: undoEntry(s.ledger, logId) }));
  patchBody(msgId, 'saved', { undone: true });
  send({ t: 'text', text: 'Galti ho gayi, hatao' });
  void say('Hata diya ↩️' + (item ? '\n_' + describe(item.entry) + ' ' + rs(item.entry.amt) + '_' : ''));
}

/** Edited values from the bill sheet replace the pending proposal with a new one. */
export function editProposal(msgId: string, entry: Entry) {
  const m = getState().chat.find((x) => x.id === msgId);
  if (!m || m.body.t !== 'proposal') return;
  const fromBill = m.body.fromBill;
  patchBody(msgId, 'proposal', { state: 'no' });
  send({ t: 'text', text: 'Badlo: ' + describe(entry) + ' ' + rs(entry.amt) + (entry.type === 'bill' ? ', ' + entry.date + ' tak' : '') });
  void propose(entry, { fromBill });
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
    case 'khata': void khata(); return;
    case 'suppliers': void suppliers(); return;
    case 'statement': void statement(); return;
    case 'help': void help(); return;
    case 'menu': void say('Neeche *Menu* dabaiye 👇', { menu: true }); return;
    case 'greet': void say('Namaste ' + SHOP.owner + ' ji 🙏 Boliye, kya likhna hai?', { menu: true }); return;
    case 'remind': {
      const top = owedToUs(l)[0];
      const name = intent.name ?? top?.[0];
      if (!name) { void say('Kisi ka kuch baaki nahi hai 👍'); return; }
      void remind(name); return;
    }
    case 'balance':
      if (intent.customer) void say('*' + intent.customer + '* ka baaki: *' + rs(l.customers[intent.customer]) + '*');
      else if (intent.supplier) {
        const s = l.suppliers[intent.supplier];
        void say('*' + intent.supplier + '* ko dena: *' + rs(s.due) + '*' + (s.date ? ' (' + s.date + ' tak)' : ''));
      } else void say(intent.unknownName + ' naam ka koi khata nahi mila 🤔\nNaam sahi hai? Sab naam dekhne ke liye likhiye: _Kiska kitna baaki_');
      return;
    case 'noName':
      void say('Yeh ' + rs(intent.amt) + ' kiska hai? 🙏 Naam ke saath likhiye, jaise:\n_Ramesh ko ' + intent.amt + ' udhaar_\n_Aaj ki bikri ' + intent.amt + '_');
      return;
    case 'unknown':
      void say('Samajh nahi aaya 🙏 Rakam ke saath likhiye, jaise:\n_Ramesh ko 500 udhaar_\n_Sunita ne 300 wapas diye_\n_Aaj ki bikri 4500_');
  }
}

/* ---------- reports ---------- */

export function summaryText(): string {
  const l = getState().ledger;
  const T = todayTotals(l);
  const lena = owedToUs(l).reduce((a, [, v]) => a + v, 0);
  const due = owedBySupplier(l);
  const dena = due.reduce((a, [, v]) => a + v.due, 0);
  return '*Aaj ka hisaab 🌙*\n' +
    'Bikri: *' + rs(T.sales) + '*' + (T.sales ? ' (cash ' + rs(T.cash) + ' · UPI ' + rs(T.upi) + ')' : '') + '\n' +
    'Udhaar diya: ' + rs(T.credit) + '\n' +
    'Udhaar wapas mila: ' + rs(T.received) + '\n' +
    (T.bills ? 'Naye bill: ' + rs(T.bills) + '\n' : '') +
    (T.paidSup ? 'Supplier ko bheja: ' + rs(T.paidSup) + '\n' : '') +
    '\nCustomers se lena: *' + rs(lena) + '*\n' +
    'Supplier ko dena: *' + rs(dena) + '*' +
    (due.length ? '\n_' + due.map(([k, v]) => k + ' ' + rs(v.due) + (v.date ? ' (' + v.date + ')' : '')).join(', ') + '_' : '');
}

export const summary = () => say(summaryText(), { menu: true });

export function khata() {
  const c = owedToUs(getState().ledger);
  if (!c.length) return say('Kisi ka kuch baaki nahi hai 👍', { menu: true });
  const total = c.reduce((s, [, a]) => s + a, 0);
  return reply({ t: 'table', title: 'Kiska kitna baaki 📒', rows: c.map(([n, a]) => [n, rs(a)]), footer: 'Kul lena: *' + rs(total) + '*\nYaad dilana ho to likhiye: _Ramesh ko yaad dilao_' }, { menu: true });
}

export function suppliers() {
  const s = owedBySupplier(getState().ledger);
  if (!s.length) return say('Kisi supplier ka kuch dena baaki nahi 👍', { menu: true });
  const total = s.reduce((t, [, v]) => t + v.due, 0);
  return reply({ t: 'table', title: 'Supplier ko dena 🚚', rows: s.map(([n, v]) => [n + (v.date ? ' · ' + v.date : ''), rs(v.due)]), footer: 'Kul dena: *' + rs(total) + '*\nTarikh se ek din pehle main yaad dila dungi.' }, { menu: true });
}

export async function statement() {
  const now = new Date();
  const month = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  const { makeStatement } = await import('./lib/pdf'); // jsPDF is big; load it only when needed
  const { pages, entries, name } = makeStatement(getState().ledger, month, SHOP, false);
  await reply({ t: 'doc', month, name, pages, entries });
  return say('Is mahine ka poora hisaab. Kholne ke liye PDF dabaiye. Chahein to print karke vahi ke saath rakhiye.');
}

export async function downloadStatement(month: string) {
  const { makeStatement } = await import('./lib/pdf');
  makeStatement(getState().ledger, month, SHOP, true);
}

export function help() {
  return say('Aap aise bhej sakte hain:\n' +
    '🎤 Voice note: _"Ramesh ko 500 udhaar diye"_\n' +
    '📷 Supplier ke bill ki photo\n' +
    '✍️ _Sunita ne 300 wapas diye_\n' +
    '✍️ _Aaj ki bikri 6850 UPI 2950_\n' +
    '✍️ _Ramesh ka kitna baaki?_\n' +
    '✍️ _Aaj ka hisaab_\n\n' +
    'Har baar main pehle poochungi, aapke "Haan" ke baad hi likhungi.\n' +
    'Aapki laal vahi waise hi chalti rahegi. Hum bas uska backup hain.', { menu: true });
}

export function reminderText(name: string, amt: number) {
  return 'Namaste ' + name + ' ji, ' + SHOP.name + ' mein aapka ' + rs(amt) + ' baaki hai. Suvidha ho to UPI ya cash se de dijiye. Dhanyavaad! 🙏';
}

export function remind(name: string) {
  const amt = getState().ledger.customers[name] ?? 0;
  if (!amt) return say(name + ' ka kuch baaki nahi hai 👍');
  return reply({ t: 'reminder', name, amt, state: 'pending' });
}

export function sendReminder(msgId: string, go: boolean) {
  const m = getState().chat.find((x) => x.id === msgId);
  if (!m || m.body.t !== 'reminder' || m.body.state !== 'pending') return;
  if (go) {
    // Opens WhatsApp with the text filled in; the shopkeeper picks the contact and presses send there.
    window.open('https://wa.me/?text=' + encodeURIComponent(reminderText(m.body.name, m.body.amt)), '_blank', 'noopener');
    patchBody(msgId, 'reminder', { state: 'sent' });
    void say('WhatsApp khul gaya ✓ ' + m.body.name + ' ji ka contact chunkar bhej dijiye.');
  } else {
    patchBody(msgId, 'reminder', { state: 'no' });
    void say('Theek hai, nahi bheja.');
  }
}

export function remindPicker() {
  const c = owedToUs(getState().ledger);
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
    const l = getState().ledger;
    const name = (bill.supplier && findSupplierLoose(l.suppliers, bill.supplier)) || cap(fold(bill.supplier ?? 'Supplier')).slice(0, 40);
    let date: string; let dueRead = false;
    if (bill.due_date) { date = fmtDate(new Date(bill.due_date + 'T00:00')); dueRead = true; }
    else date = findDate('').str;
    const entry: Entry = { type: 'bill', name, amt: bill.total, date, dateGiven: dueRead };
    await propose(entry, { newName: !l.suppliers[name], fromBill: { items: bill.items, dueRead } });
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
  send({ t: 'sampleBill' });
  void propose({ type: 'bill', name: 'Patil Traders', amt: 12400, date: '2 Dec', dateGiven: true }, {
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
