/**
 * What an LR carried, split for reading. SmartOps files it as one run-on line per invoice:
 *   "1858/2026-27: FLAT BELT - S-250HR 2180(L) X 20(W) × 2, FLAT BELT TF-15 13600(L) X 15(W) × 1"
 * An item's own name may hold commas, so the split is on " × <qty>" followed by a comma or the
 * end, never on commas alone.
 */

import { Attachment } from '@/services/teamApi';

export interface LrItem { name: string; qty: string }
export interface LrInvoiceItems { invoice: string; items: LrItem[] }

const ITEM = /(?:^|,\s+)(.+?) × (\d+(?:\.\d+)?)(?=,\s|\s*$)/g;

/** The filed items as invoices with their item/qty lines. Empty when the file carries none. */
export function parseItems(raw?: string | null): LrInvoiceItems[] {
    const out: LrInvoiceItems[] = [];
    for (const line of (raw || '').split('\n')) {
        const text = line.trim();
        if (!text) continue;
        const cut = text.indexOf(': ');
        const invoice = cut > 0 ? text.slice(0, cut).trim() : '';
        const rest = cut > 0 ? text.slice(cut + 2) : text;
        const items = [...rest.matchAll(ITEM)].map(m => ({ name: m[1].trim(), qty: m[2] }));
        // A line we cannot split is shown whole rather than lost.
        out.push({ invoice, items: items.length ? items : [{ name: rest.trim(), qty: '' }] });
    }
    return out;
}

export const itemsOf = (a?: Attachment | null): LrInvoiceItems[] => parseItems(a?.doc_details?.items);

/** The same list as plain words, laid out like the chat bubble:
 *  "ITEMS AND QTY\nInvoice 1858/2026-27\nFLAT BELT - S-250HR 2180(L) X 20(W)  × 2". */
export function itemsText(a?: Attachment | null): string | null {
    const groups = itemsOf(a);
    if (!groups.length) return null;
    const lines = groups.flatMap(g => [
        ...(g.invoice ? [`Invoice ${g.invoice}`] : []),
        ...g.items.map(i => (i.qty ? `${i.name}  × ${i.qty}` : i.name)),
    ]);
    return `ITEMS AND QTY\n${lines.join('\n')}`;
}
