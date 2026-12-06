import { jsPDF } from 'jspdf';
import { describe, owedBySupplier, owedToUs, totals, type Ledger } from './ledger';
import { MONTHS, cap, translit } from './text';

// The built-in PDF fonts have no ₹ sign and no Devanagari, so the PDF uses "Rs." and Latin names.
const money = (n: number) => 'Rs. ' + Math.round(n).toLocaleString('en-IN');
const latin = (s: string) => cap(translit(s).replace(/[^\x20-\x7E]/g, ''));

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
    doc.text('Mahine ka hisaab: ' + monthName, M, 19);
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
    ['Kul bikri', T.sales], ['  Cash', T.cash], ['  UPI', T.upi],
    ['Udhaar diya', T.credit], ['Udhaar wapas mila', T.received],
    ['Supplier ke naye bill', T.bills], ['Supplier ko bheja', T.paidSup],
  ];
  for (const [k, v] of pairs) row([[k, M, 'left'], [money(v), W - M, 'right']], !k.startsWith(' '));
  yy += 4;

  title('Customers se lena (aaj tak)');
  const c = owedToUs(l);
  if (!c.length) row([['Kisi ka kuch baaki nahi', M, 'left']]);
  for (const [n, a] of c) row([[latin(n), M, 'left'], [money(a), W - M, 'right']]);
  row([['Kul', M, 'left'], [money(c.reduce((s, [, a]) => s + a, 0)), W - M, 'right']], true);
  yy += 4;

  title('Supplier ko dena (aaj tak)');
  const s = owedBySupplier(l);
  if (!s.length) row([['Kisi supplier ka kuch baaki nahi', M, 'left']]);
  for (const [n, v] of s) row([[latin(n), M, 'left'], [v.date ? 'Tarikh: ' + v.date : '', 120, 'left'], [money(v.due), W - M, 'right']]);
  yy += 4;

  title('Saari entries (' + entries.length + ')');
  if (!entries.length) row([['Is mahine koi entry nahi', M, 'left']]);
  else row([['Tarikh', M, 'left'], ['Kya', 50, 'left'], ['Rakam', W - M, 'right']], true);
  for (const { at, entry } of entries) {
    const d = new Date(at);
    const when = d.getDate() + ' ' + cap(MONTHS[d.getMonth()]) + ', ' + d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
    row([[when, M, 'left'], [latin(describe(entry)), 50, 'left'], [money(entry.amt), W - M, 'right']]);
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p); doc.setFontSize(8); doc.setTextColor(95, 107, 114);
    doc.text('Majhi Vahi aapki laal vahi ka backup hai. Page ' + p + ' / ' + pages, W / 2, 290, { align: 'center' });
  }
  if (save) doc.save(name);
  return { pages, entries: entries.length, name };
}
