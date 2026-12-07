import { describe, expect, it } from 'vitest';
import { BIKRI, applyEntry, balance, dena, lena, makeEntry, names, seedLedger, todayTotals, undoEntry } from './ledger';
import { understand } from './parse';
import { amounts, findDate, fold, translit } from './text';

const L = seedLedger();
const today = new Date(2026, 11, 6);
const u = (s: string) => understand(s, L, today);

describe('text', () => {
  it('transliterates Devanagari', () => {
    expect(translit('रमेश को ५०० उधार')).toBe('ramesh ko 500 udhaar');
    expect(fold('सुनीता ने 300 वापस दिए')).toBe('sunita ne 300 vapas die');
    expect(fold('बिक्री')).toBe('bikri');
  });
  it('reads amounts', () => {
    expect(amounts(fold('5 hazaar'))).toEqual([5000]);
    expect(amounts(fold('₹12,400'))).toEqual([12400]);
  });
  it('reads dates', () => {
    expect(findDate(fold('2 dec tak'), today).str).toBe('2 Dec');
    expect(findDate(fold('10 तारीख'), today).str).toBe('10 Dec');
    expect(findDate(fold('5 तारीख'), today).str).toBe('5 Jan');
    expect(findDate(fold('kuch nahi'), today).given).toBe(false);
  });
});

const out = (name: string, amt?: number) => ({ kind: 'propose', entry: { name, dir: 'out', udhaar: true, ...(amt ? { amt } : {}) } });

describe('understand', () => {
  it('udhaar given, in Hinglish, Hindi and Marathi', () => {
    expect(u('Ramesh ko 500 udhaar')).toMatchObject(out('Ramesh', 500));
    expect(u('रमेश को 500 रुपये उधार दिए')).toMatchObject(out('Ramesh', 500));
    expect(u('Prakash la 250 udhaar dile')).toMatchObject(out('Prakash', 250));
    expect(u('Ramesh ne 500 ka saman udhaar liya')).toMatchObject(out('Ramesh', 500));
    expect(u('Mohan ko 200 udhaar')).toMatchObject({ ...out('Mohan'), newName: true });
    expect(u('Ramesh ko 500')).toMatchObject({ ...out('Ramesh', 500), newName: false });
  });
  it('money received', () => {
    const inn = (name: string) => ({ entry: { name, dir: 'in', udhaar: false } });
    expect(u('Sunita ne 300 wapas diye')).toMatchObject({ entry: { name: 'Sunita', amt: 300, dir: 'in', udhaar: false } });
    expect(u('सुनीता ने 300 वापस दिए')).toMatchObject(inn('Sunita'));
    expect(u('Ganesh kadun 450 mile')).toMatchObject(inn('Ganesh'));
    expect(u('Ramesh se 200 mile')).toMatchObject(inn('Ramesh'));
  });
  it('sales with UPI split', () => {
    expect(u('Aaj ki bikri 6850 UPI 2950')).toMatchObject({ entry: { name: BIKRI, amt: 6850, upi: 2950, dir: 'in' } });
    expect(u('आज की बिक्री 4500')).toMatchObject({ entry: { name: BIKRI, amt: 4500, upi: 0 } });
    expect(u('bikri 5 hazar')).toMatchObject({ entry: { name: BIKRI, amt: 5000 } });
  });
  it('supplier bills and payments are lines like any other', () => {
    expect(u('Patil Traders bill 12400 2 Dec')).toMatchObject({ entry: { name: 'Patil Traders', amt: 12400, due: '2 Dec', dir: 'in', udhaar: true } });
    expect(u('Shree Agencies ko 3200 bhej diye')).toMatchObject({ entry: { name: 'Shree Agencies', amt: 3200, dir: 'out', udhaar: false } });
    // "diye" to someone the shop owes money is a payment, not udhaar
    expect(u('Shree Agencies ko 1000 diye')).toMatchObject({ entry: { name: 'Shree Agencies', dir: 'out', udhaar: false } });
  });
  it('questions', () => {
    expect(u('Ramesh ka kitna baaki?')).toEqual({ kind: 'balance', name: 'Ramesh' });
    expect(u('रमेश का कितना बाकी है')).toEqual({ kind: 'balance', name: 'Ramesh' });
    expect(u('Shree ko kitna dena')).toEqual({ kind: 'balance', name: 'Shree Agencies' });
    expect(u('Aaj ka hisaab')).toEqual({ kind: 'summary' });
    expect(u('Kiska kitna baaki')).toEqual({ kind: 'khata' });
    expect(u('Supplier ko kitna dena')).toEqual({ kind: 'khata', only: 'dena' });
    expect(u('Ramesh ka hisaab')).toEqual({ kind: 'vahi', name: 'Ramesh' });
    expect(u('Shree Agencies ki entries')).toEqual({ kind: 'vahi', name: 'Shree Agencies' });
    expect(u('Aaj ki vahi')).toEqual({ kind: 'vahi' });
    expect(u('Ramesh ko yaad dilao')).toEqual({ kind: 'remind', name: 'Ramesh' });
    expect(u('500')).toEqual({ kind: 'noName', amt: 500 });
    expect(u('kuch bhi')).toEqual({ kind: 'unknown' });
  });
});

describe('single-entry vahi', () => {
  it('starts with the sample balances', () => {
    expect(balance(L, 'Ramesh')).toBe(800);
    expect(balance(L, 'Prakash')).toBe(0);
    expect(balance(L, 'Shree Agencies')).toBe(-3200);
    expect(lena(L).map(([n]) => n)).toEqual(['Ramesh', 'Ganesh', 'Sunita']);
    expect(dena(L)).toEqual([['Shree Agencies', 3200, expect.any(String)]]);
  });
  it('balances come only from the list, and undo just removes a line', () => {
    const a = applyEntry(L, makeEntry('udhaarDiya', 'Ramesh', 500), 'x');
    expect(balance(a, 'Ramesh')).toBe(1300);
    expect(todayTotals(a).udhaarDiya).toBe(500);
    expect(undoEntry(a, 'x').log).toEqual(L.log);
    const b = applyEntry(L, makeEntry('paiseDiye', 'Shree Agencies', 3200));
    expect(balance(b, 'Shree Agencies')).toBe(0);
    expect(dena(b)).toEqual([]);
  });
  it('overpaying leaves an advance instead of being lost', () => {
    const c = applyEntry(L, makeEntry('paiseAaye', 'Sunita', 500));
    expect(balance(c, 'Sunita')).toBe(-200);
  });
  it('a sale belongs to no one', () => {
    const d = applyEntry(L, makeEntry('bikri', BIKRI, 4000, { upi: 1500 }));
    expect(names(d)).not.toContain(BIKRI);
    expect(todayTotals(d)).toMatchObject({ sales: 4000, upi: 1500, cash: 2500 });
  });
});
