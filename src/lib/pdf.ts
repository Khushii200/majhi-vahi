import { jsPDF } from 'jspdf';
import { dena, describe, lena, totals, type Ledger } from './ledger';
import { MONTHS, cap, translit } from './text';

// The built-in PDF fonts have no ₹ sign and no Devanagari, so the PDF uses "Rs." and Latin names.
const money = (n: number) => 'Rs. ' + Math.round(n).toLocaleString('en-IN');
const latin = (s: string) => cap(translit(s).replace(/[^\x20-\x7E]/g, ''));
/** Same, but keeps the sentence's own capitals ("Ganesh ko udhaar", not "Ganesh Ko Udhaar"). */
const plain = (s: string) => translit(s).replace(/[^\x20-\x7E]/g, '').replace(/^./, (c) => c.toUpperCase());

/** Builds the monthly statement. Returns its size; with `save` it also downloads it. */
export function makeStatement(l: Ledger, month: string, shop: { name: string; owner: string }, save: boolean) {
  const [y, m] = month.split('-').map(Number);
  const inMonth = (d: Date) => d.getFullYear() === y && d.getMonth() === m - 1;
  const T = totals(l.log, inMonth);
  const entries = l.log.filter((x) => inMonth(new Date(x.at))).reverse();
  const monthName = cap(MONTHS[m - 1]) + ' ' + y;
  const name = 'Majhi_Vahi_' + cap(MONTHS[m - 1]) + '_' + y + '.pdf';

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210, M = 16, BOTTOM = 280;
  let yy = 0;

  const header = () => {
    doc.setFillColor(31, 94, 79); doc.rect(0, 0, W, 26, 'F');
    doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(16);
    doc.text('Majhi Vahi  -  ' + latin(shop.name), M, 12);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
    doc.text('Mahine ki vahi: ' + monthName, M, 19);
    doc.text('Banaya: ' + new Date().toLocaleDateString('en-IN'), W - M, 19, { align: 'right' });
    doc.setTextColor(30, 42, 56);
    yy = 36;
  };
  const need = (h: number) => { if (yy + h > BOTTOM) { doc.addPage(); header(); } };
  const title = (t: string) => {
    need(14); doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text(t, M, yy); yy += 2;
    doc.setDrawColor(217, 210, 196); doc.line(M, yy, W - M, yy); yy += 6;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
  };
  const row = (cols: [string, number, 'left' | 'right'][], bold = false) => {
    need(7); doc.setFont('helvetica', bold ? 'bold' : 'normal');
    for (const [txt, x, align] of cols) doc.text(txt, x, yy, { align });
    yy += 6.2;
  };

  header();
  title('Is mahine ka total');
  const pairs: [string, number][] = [
    ['Bikri', T.sales], ['  Cash', T.cash], ['  UPI', T.upi],
    ['Udhaar diya', T.udhaarDiya], ['Udhaar ke paise aaye', T.paiseAaye],
    ['Maal udhaar aaya (bill)', T.maalAaya], ['Paise diye', T.paiseDiye],
  ];
  for (const [k, v] of pairs) row([[k, M, 'left'], [money(v), W - M, 'right']], !k.startsWith(' '));
  yy += 4;

  title('Khata: kiska kitna (aaj tak)');
  const L = lena(l), D = dena(l);
  if (!L.length && !D.length) row([['Sab hisaab barabar', M, 'left']]);
  else row([['Naam', M, 'left'], ['Lena', 150, 'right'], ['Dena', W - M, 'right']], true);
  for (const [n, a] of L) row([[latin(n), M, 'left'], [money(a), 150, 'right']]);
  for (const [n, a, due] of D) row([[latin(n), M, 'left'], [due ? 'Tarikh: ' + due : '', 95, 'left'], [money(a), W - M, 'right']]);
  if (L.length || D.length) {
    row([['Kul', M, 'left'], [money(L.reduce((s, [, a]) => s + a, 0)), 150, 'right'], [money(D.reduce((s, [, a]) => s + a, 0)), W - M, 'right']], true);
  }
  yy += 4;

  // The vahi itself: one line per entry, oldest first, Jama (aaya) and Naam (gaya) columns.
  title('Vahi: saari entries (' + entries.length + ')');
  if (!entries.length) row([['Is mahine koi entry nahi', M, 'left']]);
  else row([['Tarikh', M, 'left'], ['Vivaran', 48, 'left'], ['Jama (aaya)', 160, 'right'], ['Naam (gaya)', W - M, 'right']], true);
  let jama = 0, naam = 0;
  for (const { at, entry } of entries) {
    const d = new Date(at);
    const when = d.getDate() + ' ' + cap(MONTHS[d.getMonth()]) + ', ' + d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
    const inn = entry.dir === 'in';
    if (inn) jama += entry.amt; else naam += entry.amt;
    row([[when, M, 'left'], [plain(describe(entry)).slice(0, 52), 48, 'left'], [inn ? money(entry.amt) : '', 160, 'right'], [inn ? '' : money(entry.amt), W - M, 'right']]);
  }
  if (entries.length) row([['Kul', M, 'left'], [money(jama), 160, 'right'], [money(naam), W - M, 'right']], true);

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p); doc.setFontSize(8); doc.setTextColor(95, 107, 114);
    doc.text('Majhi Vahi aapki laal vahi ka backup hai. Page ' + p + ' / ' + pages, W / 2, 290, { align: 'center' });
  }
  if (save) doc.save(name);
  return { pages, entries: entries.length, name };
}
