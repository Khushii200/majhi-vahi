import { describe, expect, it } from 'vitest';
import { applyEntry, seedLedger, todayTotals, undoEntry } from './ledger';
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

describe('understand', () => {
  it('credit in Hinglish, Hindi and Marathi', () => {
    expect(u('Ramesh ko 500 udhaar')).toMatchObject({ kind: 'propose', entry: { type: 'credit', name: 'Ramesh', amt: 500 } });
    expect(u('रमेश को 500 रुपये उधार दिए')).toMatchObject({ entry: { type: 'credit', name: 'Ramesh', amt: 500 } });
    expect(u('Prakash la 250 udhaar dile')).toMatchObject({ entry: { type: 'credit', name: 'Prakash', amt: 250 } });
    expect(u('Ramesh ne 500 ka saman udhaar liya')).toMatchObject({ entry: { type: 'credit', name: 'Ramesh' } });
    expect(u('Mohan ko 200 udhaar')).toMatchObject({ entry: { name: 'Mohan' }, newName: true });
  });
  it('money received', () => {
    expect(u('Sunita ne 300 wapas diye')).toMatchObject({ entry: { type: 'received', name: 'Sunita', amt: 300 } });
    expect(u('सुनीता ने 300 वापस दिए')).toMatchObject({ entry: { type: 'received', name: 'Sunita' } });
    expect(u('Ganesh kadun 450 mile')).toMatchObject({ entry: { type: 'received', name: 'Ganesh' } });
    expect(u('Ramesh se 200 mile')).toMatchObject({ entry: { type: 'received', name: 'Ramesh' } });
  });
  it('sales with UPI split', () => {
    expect(u('Aaj ki bikri 6850 UPI 2950')).toMatchObject({ entry: { type: 'sale', amt: 6850, upi: 2950 } });
    expect(u('आज की बिक्री 4500')).toMatchObject({ entry: { type: 'sale', amt: 4500, upi: 0 } });
    expect(u('bikri 5 hazar')).toMatchObject({ entry: { type: 'sale', amt: 5000 } });
  });
  it('supplier bills and payments', () => {
    expect(u('Patil Traders bill 12400 2 Dec')).toMatchObject({ entry: { type: 'bill', name: 'Patil Traders', amt: 12400, date: '2 Dec' } });
    expect(u('Shree Agencies ko 3200 bhej diye')).toMatchObject({ entry: { type: 'paysup', name: 'Shree Agencies', amt: 3200 } });
  });
  it('questions', () => {
    expect(u('Ramesh ka kitna baaki?')).toEqual({ kind: 'balance', customer: 'Ramesh' });
    expect(u('रमेश का कितना बाकी है')).toEqual({ kind: 'balance', customer: 'Ramesh' });
    expect(u('Shree ko kitna dena')).toEqual({ kind: 'balance', supplier: 'Shree Agencies' });
    expect(u('Aaj ka hisaab')).toEqual({ kind: 'summary' });
    expect(u('Kiska kitna baaki')).toEqual({ kind: 'khata' });
    expect(u('Ramesh ko yaad dilao')).toEqual({ kind: 'remind', name: 'Ramesh' });
    expect(u('500')).toEqual({ kind: 'noName', amt: 500 });
    expect(u('kuch bhi')).toEqual({ kind: 'unknown' });
  });
});

describe('ledger', () => {
  it('applies and undoes', () => {
    const a = applyEntry(L, { type: 'credit', name: 'Ramesh', amt: 500 }, 'x');
    expect(a.customers.Ramesh).toBe(1300);
    expect(todayTotals(a).credit).toBe(500);
    expect(undoEntry(a, 'x').customers.Ramesh).toBe(800);
    const b = applyEntry(L, { type: 'paysup', name: 'Shree Agencies', amt: 3200 });
    expect(b.suppliers['Shree Agencies']).toEqual({ due: 0, date: '' });
  });
});
