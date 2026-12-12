/**
 * Earned incentive month by month (the month the customer paid). The server gives a total and
 * the paid-in-time invoices a page at a time, so the months are added up here from every page.
 */

import { useEffect, useState } from 'react';

import { IncentiveGainRow, loadGains } from '@/services/creditApi';

export interface EarnedMonth {
    /** 'YYYY-MM' */
    key: string;
    /** 'Dec 2026' */
    label: string;
    amount: number;
    invoices: number;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const monthLabel = (key: string) => `${MONTHS[Number(key.slice(5, 7)) - 1] ?? ''} ${key.slice(0, 4)}`.trim();

/** Newest month first. */
function byMonth(rows: IncentiveGainRow[]): EarnedMonth[] {
    const months = new Map<string, { amount: number; invoices: Set<string> }>();
    for (const r of rows) {
        const key = (r.paid_on ?? r.invoice_date ?? '').slice(0, 7);
        if (!key) continue;
        const m = months.get(key) ?? { amount: 0, invoices: new Set<string>() };
        m.amount += r.incentive_earned;
        m.invoices.add(`${r.invoice}|${r.customer}`);
        months.set(key, m);
    }
    return [...months.entries()]
        .sort(([a], [b]) => b.localeCompare(a))
        .map(([key, m]) => ({ key, label: monthLabel(key), amount: m.amount, invoices: m.invoices.size }));
}

/**
 * `version` changes when the totals do, so the pages are only read again then.
 * null while loading, or if a page could not be read (a part-sum would mislead).
 */
export function useMonthlyEarned(version: string, person: string): EarnedMonth[] | null {
    const [months, setMonths] = useState<EarnedMonth[] | null>(null);

    useEffect(() => {
        let cancelled = false;
        setMonths(null);
        if (!version) return;
        (async () => {
            const rows: IncentiveGainRow[] = [];
            for (let offset = 0; ;) {
                const r = await loadGains({ salesperson: person === 'All' ? undefined : person, offset, limit: 500 });
                if (cancelled || !r.ok) return;
                rows.push(...r.data.rows);
                if (!r.data.has_more || r.data.rows.length === 0) break;
                offset += r.data.rows.length;
            }
            setMonths(byMonth(rows));
        })();
        return () => { cancelled = true; };
    }, [version, person]);

    return months;
}
