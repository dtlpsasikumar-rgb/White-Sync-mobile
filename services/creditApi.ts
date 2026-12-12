/**
 * creditApi.ts — Credit Control from SmartOps: who owes what, and a reminder to copy.
 *
 * SmartOps works it out from ERPNext (app/agents/payments). A salesperson gets their own
 * customers only; managers and the desk get everyone's. (Incentive risk is the exception: it is
 * the same table for everybody.) Nothing here changes anything: the
 * reminder is text for a person to copy or share, never sent by the app.
 */

import { smartopsAs } from '@/services/teamApi';

export interface FollowUpState {
    last_contact_at: string | null;
    days_since_contact: number | null;
    last_outcome: string | null;
    contacts: number;
    /** The newest promise to pay; `broken` once its date has passed and they still owe. */
    promise: { date: string; amount: number | null; broken: boolean } | null;
    disputed: boolean;
    dispute_note: string;
}

export interface Ageing {
    customer: string;
    customer_name: string;
    invoices: number;
    outstanding: number;
    not_due: number;
    d1_30: number;
    d31_60: number;
    d61_90: number;
    d90_plus: number;
    overdue: number;
    /** Money received but not set against a bill (advances, on-account receipts). */
    unallocated_receipts: number;
    /** Overdue minus that money: what the customer really still owes. */
    net_overdue: number;
    oldest_days_overdue: number;
    /** What has been done about it; null when nobody has chased this customer. */
    follow_up?: FollowUpState | null;
    /** Interest so far on the unpaid bills (sales × ROI × chargeable days ÷ 365). Absent from an older SmartOps. */
    interest_running?: number;
    /** Interest already booked on bills paid since Credit Control began. */
    interest_booked?: number;
}

/** One bill's interest with every number it was worked from. */
export interface InvoiceInterest {
    total_sales: number;
    roi: number;
    allowed_credit_days: number;
    transit_days: number;
    /** Invoice date to today (the bill is unpaid). */
    days: number;
    /** Days charged: after the credit period, less transit time, which is free. */
    effective_days: number;
    interest: number;
}

export interface Credit {
    fetched_at: string;
    as_of: string;
    customers: number;
    totals: Ageing;
    rows: Ageing[];
    /** "mine": this person's customers only; "all": everyone's. */
    scope: 'mine' | 'all';
}

export interface ChaserInvoice {
    invoice: string;
    voucher_number: string;
    posting_date: string;
    due_date: string | null;
    outstanding: number;
    days_overdue: number;
    /** null where ERPNext holds no Incentive Calculation line for the bill; absent on an older SmartOps. */
    interest?: InvoiceInterest | null;
}

export interface Chaser {
    customer: string;
    customer_name: string;
    text: string;
    invoices: ChaserInvoice[];
}

export type Outcome = 'chased' | 'promised' | 'disputed' | 'resolved' | 'no_answer' | 'paid_claimed' | 'note';
export type Channel = '' | 'whatsapp' | 'call' | 'email' | 'visit' | 'other';

export interface FollowUp {
    id: string;
    outcome: Outcome;
    channel: Channel;
    invoices: string[];
    promised_date: string | null;
    promised_amount: number | null;
    note: string;
    by_name: string;
    created_at: string;
}

export interface FollowUps {
    customer: string;
    customer_name: string;
    state: FollowUpState | null;
    follow_ups: FollowUp[];
}

export interface FollowUpIn {
    outcome: Outcome;
    channel?: Channel;
    note?: string;
    promised_date?: string | null;
    promised_amount?: number | null;
    invoices?: string[];
}

export const OUTCOME_LABELS: Record<Outcome, string> = {
    chased: 'Chased', promised: 'Promised to pay', disputed: 'Disputes a bill', resolved: 'Dispute settled',
    no_answer: 'No answer', paid_claimed: 'Says it is paid', note: 'Note',
};
export const CHANNEL_LABELS: Record<Exclude<Channel, ''>, string> = {
    whatsapp: 'WhatsApp', call: 'Call', email: 'Email', visit: 'Visit', other: 'Other',
};

export type CreditResult<T> = { ok: true; data: T } | { ok: false; error: string };

// The last list, so a customer's page opens at once with its figures.
let last: Credit | null = null;
export const lastCredit = () => last;

export async function loadCredit(fresh = false): Promise<CreditResult<Credit>> {
    // "Read ERPNext again now": a few seconds, writes nothing.
    if (fresh) await smartopsAs.post('/bff/v1/payments/refresh');
    const r = await smartopsAs.get<Credit>('/bff/v1/payments/credit');
    if (!r.ok) return { ok: false, error: r.error };
    last = r.data;
    return { ok: true, data: r.data };
}

export async function loadChaser(customer: string): Promise<CreditResult<Chaser>> {
    const r = await smartopsAs.get<Chaser>(`/bff/v1/payments/credit/${encodeURIComponent(customer)}/chaser`);
    return r.ok ? { ok: true, data: r.data } : { ok: false, error: r.error };
}

/** What happened with this customer so far, newest first. */
export async function loadFollowUps(customer: string): Promise<CreditResult<FollowUps>> {
    const r = await smartopsAs.get<FollowUps>(`/bff/v1/payments/credit/${encodeURIComponent(customer)}/follow-ups`);
    return r.ok ? { ok: true, data: r.data } : { ok: false, error: r.error };
}

/** Record one contact (the reminder itself is sent outside SmartOps, so this is the only trace).
 *  Never changes what ERPNext says is owed. Returns the updated history. */
export async function addFollowUp(customer: string, body: FollowUpIn): Promise<CreditResult<FollowUps>> {
    const r = await smartopsAs.post<FollowUps>(`/bff/v1/payments/credit/${encodeURIComponent(customer)}/follow-ups`, body);
    return r.ok ? { ok: true, data: r.data } : { ok: false, error: r.error };
}

/** Ageing groups in order, with the label and the tone each is drawn in (hex, Ember palette). */
export const BUCKETS = [
    { key: 'not_due', label: 'Not due', hex: '#2F7D5B' },
    { key: 'd1_30', label: '1–30 days late', hex: '#D99A14' },
    { key: 'd31_60', label: '31–60 days late', hex: '#E4572E' },
    { key: 'd61_90', label: '61–90 days late', hex: '#C8423B' },
    { key: 'd90_plus', label: 'Over 90 days late', hex: '#8C2A25' },
] as const;

// ─────────────────────────── Incentive risk ───────────────────────────

export type RiskLevel = 'Warning' | 'Critical' | 'Lost';

/** One unpaid invoice line the incentive is slipping away on (the rule ERPNext's Sales Analytics applies). */
export interface IncentiveRiskRow {
    id: string;
    invoice: string;
    customer: string;
    salesperson: string;
    product: string;
    days_elapsed: number;
    /** Interest days today: after the credit period, less transit time. */
    effective_days: number;
    /** Days to the 90-day cut-off; negative once past it. */
    days_remaining: number;
    sales: number;
    /** What this person may see: the whole slab, or only their own SE share (see amount_basis). */
    incentive_at_risk: number;
    risk_level: RiskLevel;
    se_at_risk?: number;
    /** 0 for a salesperson: the head-of-sales share is never sent to them. */
    hos_at_risk?: number;
}

export interface IncentiveRisk {
    fetched_at: string;
    as_of: string;
    /** Lines invoiced from this day on (1 April = this financial year). */
    from_date: string;
    flagged: number;
    lost: number;
    value_at_risk: number;
    rows: IncentiveRiskRow[];
    /** Counted by invoice, with the money split into gone vs still saveable. Absent on an older SmartOps. */
    invoices?: number;
    lost_invoices?: number;
    value_lost?: number;
    value_saveable?: number;
    /** Flagged lines worth nothing, left out of everything above. */
    zero_left_out?: number;
    zero_left_out_invoices?: number;
    /** Invoices the customer paid in time, and what each earned. */
    gained?: IncentiveGainRow[];
    gained_invoices?: number;
    value_gained?: number;
    /** Who the Gain list can be filtered to (people with paid-in-time invoices, flagged or not). */
    gain_salespeople?: string[];
    scope?: 'mine' | 'team' | 'all' | 'none';
    /** 0 = today; 30 or 60 = the same rule worked out for that many days on, nothing paid in
     * between (a projection). `projected_for` is that date. Absent on an older SmartOps. */
    ahead_days?: number;
    projected_for?: string | null;
    /** 'se': a salesperson, every amount is their own sales-executive share only. 'total': head
     * of sales + sales executive (managers, credit control, admin). */
    amount_basis?: 'total' | 'se';
}

/** An invoice paid in time: the incentive it earned, as ERPNext recorded it. */
export interface IncentiveGainRow {
    id: string;
    invoice: string;
    customer: string;
    salesperson: string;
    product: string;
    invoice_date: string | null;
    paid_on: string | null;
    /** Interest days when it was paid; under 90. */
    days_to_pay: number;
    sales: number;
    incentive_earned: number;
    se_incentive: number;
    hos_incentive: number;
}

/** The fourth status beside Warning, Critical and Lost: the incentive was earned.
 * Keys are the server's words and stay as they are; only what the person reads is softened. */
export const GAIN_LEVEL = { key: 'Gain' as const, label: 'Earned', hex: '#4DA583', rule: 'paid in time' };

/** Warning from 60 effective days, Critical from 75, Lost from 90 (the incentive is gone past it). */
export const RISK_LEVELS: { key: RiskLevel; label: string; hex: string; rule: string }[] = [
    { key: 'Lost', label: 'Closed', hex: '#B0808A', rule: '90+ days' },
    { key: 'Critical', label: 'Act now', hex: '#E0805F', rule: '75–89 days' },
    { key: 'Warning', label: 'Heads-up', hex: '#CF9A3A', rule: '60–74 days' },
];

/** Everyone's flagged invoices -- not narrowed to the caller's customers. Read-only. */
export async function loadIncentiveRisk(fresh = false, aheadDays = 0): Promise<CreditResult<IncentiveRisk>> {
    if (fresh) await smartopsAs.post('/bff/v1/payments/refresh');
    // gain_limit=0: the Gain list is read a page at a time (loadGains), not sent with every refresh.
    // ahead_days: 10 ... 60 look ahead (an older SmartOps ignores it and answers for today).
    const r = await smartopsAs.get<IncentiveRisk>(
        `/bff/v1/payments/incentive-risk?gain_limit=0${aheadDays > 0 ? `&ahead_days=${aheadDays}` : ''}`);
    return r.ok ? { ok: true, data: r.data } : { ok: false, error: r.error };
}

export interface GainPage {
    /** Totals for everything matching the filters, not just this page. */
    invoices: number;
    value_gained: number;
    amount_basis?: 'total' | 'se';
    offset: number;
    rows: IncentiveGainRow[];
    has_more: boolean;
}

/** One page of invoices paid in time, newest first, narrowed on the server. */
export async function loadGains(
    f: { customer?: string; salesperson?: string; q?: string; offset?: number; limit?: number } = {},
): Promise<CreditResult<GainPage>> {
    const qs = new URLSearchParams();
    if (f.customer) qs.set('customer', f.customer);
    if (f.salesperson) qs.set('salesperson', f.salesperson);
    if (f.q?.trim()) qs.set('q', f.q.trim());
    qs.set('limit', String(f.limit ?? 50));
    qs.set('offset', String(f.offset ?? 0));
    const r = await smartopsAs.get<GainPage>(`/bff/v1/payments/incentive-gain?${qs.toString()}`);
    return r.ok ? { ok: true, data: r.data } : { ok: false, error: r.error };
}
