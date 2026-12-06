import type { BillItem } from './ledger';
import { fold } from './text';

export interface BillRead {
  is_bill: boolean;
  supplier: string | null;
  bill_date: string | null;
  due_date: string | null;
  items: BillItem[];
  total: number | null;
}

const API = import.meta.env.VITE_API_URL ?? '';

/** True on the GitHub Pages build, which has no server to read bills. */
export const billReaderMissing = import.meta.env.VITE_STATIC === '1' && !API;

/** Sends the photo (a JPEG data URL) to our server, which asks Claude to read it. */
export async function readBill(dataUrl: string): Promise<BillRead> {
  if (billReaderMissing) throw new Error('static');
  const res = await fetch(API + '/api/read-bill', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image: dataUrl.split(',')[1], mediaType: 'image/jpeg' }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? 'server');
  return data as BillRead;
}

/** "PATIL TRADERS, SATARA" → "Patil Traders" if we already know that supplier. */
export function findSupplierLoose(map: Record<string, unknown>, read: string): string | null {
  const r = fold(read);
  return Object.keys(map).find((k) => {
    const f = fold(k);
    return r.includes(f) || r.split(' ')[0] === f.split(' ')[0];
  }) ?? null;
}
