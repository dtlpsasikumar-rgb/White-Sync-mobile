/**
 * Shared pieces of the Incentive Risk screens: one invoice row that opens for its figures, the
 * level bar, and the per-customer sums. Everything is worked out from the rows SmartOps sends
 * (nothing is estimated here); read-only.
 */

import React, { useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { FollowUpSheet } from '@/components/credit/FollowUpSheet';
import { dmy, inr } from '@/components/orders/format';
import { Colors, Radius, Shadow, toneFor } from '@/constants/theme';
import { GAIN_LEVEL, IncentiveGainRow, IncentiveRiskRow, RISK_LEVELS, RiskLevel } from '@/services/creditApi';
import { lookupCustomer } from '@/services/smartopsApi';

export const money = (n: number) => inr(n).replace('.00', '');
export const levelOf = (l: RiskLevel) => RISK_LEVELS.find(x => x.key === l) ?? RISK_LEVELS[2];

/** Days of credit after which the incentive is gone (the "Lost" cut-off). */
export const CUT_OFF = 90;

/** Chase order: Act now (Critical), then Heads-up (Warning), then Missed (Lost, so last). */
export const ORDER: RiskLevel[] = ['Critical', 'Warning', 'Lost'];

type ThemeColors = typeof Colors.light;

// ─────────────────────────── per-customer sums ───────────────────────────

export interface CustomerSummary {
    customer: string;
    rows: IncentiveRiskRow[];
    atRisk: number;
    count: Record<RiskLevel, number>;
    atRiskBy: Record<RiskLevel, number>;
    /** The flagged invoice closest to the cut-off that is not already lost. */
    next: IncentiveRiskRow | null;
    executives: string[];
}

const zero = (): Record<RiskLevel, number> => ({ Warning: 0, Critical: 0, Lost: 0 });

export function summarise(customer: string, rows: IncentiveRiskRow[]): CustomerSummary {
    const count = zero();
    const atRiskBy = zero();
    const seen: Record<RiskLevel, Set<string>> = { Warning: new Set(), Critical: new Set(), Lost: new Set() };
    for (const r of rows) {
        seen[r.risk_level].add(r.invoice);
        atRiskBy[r.risk_level] += r.incentive_at_risk;
    }
    count.Warning = seen.Warning.size;
    count.Critical = seen.Critical.size;
    count.Lost = seen.Lost.size;
    const next = rows.filter(r => r.risk_level !== 'Lost').sort((a, b) => a.days_remaining - b.days_remaining)[0] ?? null;
    return {
        customer, rows, count, atRiskBy, next,
        atRisk: rows.reduce((s, r) => s + r.incentive_at_risk, 0),
        executives: [...new Set(rows.map(r => r.salesperson).filter(Boolean))].sort(),
    };
}

export function byCustomer(rows: IncentiveRiskRow[]): CustomerSummary[] {
    const map = new Map<string, IncentiveRiskRow[]>();
    for (const r of rows) map.set(r.customer, [...(map.get(r.customer) ?? []), r]);
    return [...map.entries()].map(([name, list]) => summarise(name, list));
}

/** Distinct invoices among lines (an invoice with three flagged products is one invoice). */
export const invoiceCount = (rows: { invoice: string; customer: string }[]) =>
    new Set(rows.map(r => `${r.invoice}|${r.customer}`)).size;

export const daysLeftText = (days: number) => (days >= 0
    ? (days === 0 ? 'Last day to earn' : `${days} ${days === 1 ? 'day' : 'days'} left to earn`)
    : `Missed ${Math.abs(days)} ${Math.abs(days) === 1 ? 'day' : 'days'} ago`);

// ─────────────────────────── level bar ───────────────────────────

/** A stacked bar split Act now / Heads-up / Missed by the given weights. */
export function LevelBar({ parts, theme, colors, height = 8 }: {
    parts: Record<RiskLevel, number>; theme: 'light' | 'dark'; colors: ThemeColors; height?: number;
}) {
    const total = ORDER.reduce((s, k) => s + parts[k], 0);
    return (
        <View style={[styles.levelBar, { height, backgroundColor: colors.border }]}>
            {total > 0 && ORDER.map(k => parts[k] > 0 && (
                <View key={k} style={{ flex: parts[k], backgroundColor: toneFor(theme, levelOf(k).hex) }} />
            ))}
        </View>
    );
}

// ─────────────────────────── one invoice row ───────────────────────────

/** An invoice line: customer (tap to open that customer's dashboard), the incentive in play, how
 * far along the 90-day window, and — on tap — the full figures. */
export function RiskRow({ r, colors, theme, onCustomer, title = 'customer', seOnly = false }: {
    r: IncentiveRiskRow; colors: ThemeColors; theme: 'light' | 'dark';
    /** A salesperson: the amount is their own sales-executive share, and no HOS share is shown. */
    seOnly?: boolean;
    /** Present on the list; the customer's own dashboard does not need to link to itself. */
    onCustomer?: (name: string) => void;
    /** Which line leads: the customer (list) or the invoice number (a customer's own page). */
    title?: 'customer' | 'invoice';
}) {
    const [open, setOpen] = useState(false);
    // After a call, nudge to log what happened; the log is what lets a prediction be built later.
    const [called, setCalled] = useState(false);
    const [logging, setLogging] = useState(false);
    const [logged, setLogged] = useState(false);
    const lv = levelOf(r.risk_level);
    const tone = toneFor(theme, lv.hex);
    const pct = Math.max(0, Math.min(1, r.effective_days / CUT_OFF));
    return (
        <Pressable onPress={() => setOpen(v => !v)}
            style={[styles.row, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.rowTop}>
                <View style={{ flex: 1, minWidth: 0 }}>
                    {title === 'customer' ? (
                        <>
                            <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>{r.customer}</Text>
                            <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
                                {[r.invoice, r.product, r.salesperson].filter(Boolean).join(' · ')}
                            </Text>
                        </>
                    ) : (
                        <>
                            <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>{r.invoice}</Text>
                            <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
                                {[r.product, r.salesperson].filter(Boolean).join(' · ')}
                            </Text>
                        </>
                    )}
                </View>
                <View style={styles.amount}>
                    <Text style={[styles.amountValue, { color: tone }]} numberOfLines={1}>{money(r.incentive_at_risk)}</Text>
                    <Text style={[styles.amountLabel, { color: colors.textSecondary }]}>{seOnly ? 'your share' : r.risk_level === 'Lost' ? 'incentive' : 'can still earn'}</Text>
                </View>
            </View>

            {/* How far along the 90-day window, with the 60 and 75-day marks. */}
            <View style={[styles.track, { backgroundColor: colors.surfaceSecondary }]}>
                <View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: tone }]} />
                <View style={[styles.tick, { left: `${(60 / CUT_OFF) * 100}%`, backgroundColor: colors.surface }]} />
                <View style={[styles.tick, { left: `${(75 / CUT_OFF) * 100}%`, backgroundColor: colors.surface }]} />
            </View>
            <View style={styles.progressRow}>
                <View style={[styles.daysPill, { backgroundColor: r.days_remaining < 0 ? colors.surfaceSecondary : `${tone}18` }]}>
                    <Text style={[styles.left, { color: r.days_remaining < 0 ? colors.textSecondary : tone }]}>{daysLeftText(r.days_remaining)}</Text>
                </View>
                <View style={{ flex: 1 }} />
                <Text style={[styles.meta, { color: colors.textSecondary, marginTop: 0 }]}>{r.effective_days} of {CUT_OFF} days</Text>
                <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textSecondary} />
            </View>

            {open && (
                <View style={[styles.more, { borderTopColor: colors.border }]}>
                    {title === 'invoice' && <Fact label="Stage" value={`${lv.label} (${lv.rule})`} colors={colors} />}
                    {title === 'customer' && <Fact label="Product" value={r.product || '-'} colors={colors} />}
                    <Fact label="Sales" value={money(r.sales)} colors={colors} />
                    {/* A salesperson sees only their own SE value; head of sales sees both. */}
                    {seOnly
                        ? <Fact label="Incentive value" value={money(r.incentive_at_risk)} colors={colors} />
                        : (r.hos_at_risk ?? 0) > 0
                            ? <Fact label="Incentive value" value={`HOS ${money(r.hos_at_risk ?? 0)} + SE ${money(r.se_at_risk ?? 0)}`} colors={colors} />
                            : <Fact label="Incentive value" value={money(r.incentive_at_risk)} colors={colors} />}
                    <Fact label="Days since invoice" value={`${r.days_elapsed}`} colors={colors} />
                    <Fact label="Days of credit used" value={`${r.effective_days}`} colors={colors} />
                    {title === 'customer' && <Fact label="Stage" value={`${lv.label} (${lv.rule})`} colors={colors} />}
                    <CallButton customer={r.customer} colors={colors} onCalled={() => setCalled(true)} />
                    {called && !logged && (
                        <Text style={[styles.meta, { color: colors.textSecondary, marginTop: 0 }]}>
                            Spoke to {r.customer}? Log what happened. It takes a few seconds.
                        </Text>
                    )}
                    <Pressable onPress={() => setLogging(true)} accessibilityRole="button"
                        style={[styles.drill, { backgroundColor: logged ? colors.surfaceSecondary : 'transparent', borderWidth: 1.5, borderColor: called && !logged ? colors.primary : colors.border }]}>
                        <Ionicons name={logged ? 'checkmark-circle' : 'create-outline'} size={15} color={called && !logged ? colors.primary : colors.textSecondary} />
                        <Text style={[styles.drillText, { color: called && !logged ? colors.primary : colors.text }]}>
                            {logged ? 'Follow-up logged · log another' : 'Log a follow-up'}
                        </Text>
                    </Pressable>
                    {onCustomer && (
                        <Pressable onPress={() => onCustomer(r.customer)} style={[styles.drill, { backgroundColor: colors.primarySoft }]}
                            accessibilityRole="button">
                            <Ionicons name="stats-chart" size={15} color={colors.primary} />
                            <Text style={[styles.drillText, { color: colors.primary }]}>Open {r.customer}</Text>
                            <Ionicons name="chevron-forward" size={15} color={colors.primary} />
                        </Pressable>
                    )}
                </View>
            )}
            {logging && (
                <FollowUpSheet customer={r.customer} name={r.customer} disputed={false}
                    bills={[{ invoice: r.invoice, label: r.invoice }]}
                    onClose={() => setLogging(false)}
                    onSaved={() => { setLogging(false); setLogged(true); setCalled(false); }} />
            )}
        </Pressable>
    );
}

/** An invoice paid in time: what it earned, and how quickly the customer paid. */
export function GainRow({ g, colors, theme, onCustomer, title = 'customer', seOnly = false }: {
    g: IncentiveGainRow; colors: ThemeColors; theme: 'light' | 'dark';
    seOnly?: boolean;
    onCustomer?: (name: string) => void;
    title?: 'customer' | 'invoice';
}) {
    const [open, setOpen] = useState(false);
    const tone = toneFor(theme, GAIN_LEVEL.hex);
    const paid = g.paid_on ? dmy(g.paid_on) : '-';
    return (
        <Pressable onPress={() => setOpen(v => !v)}
            style={[styles.row, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.rowTop}>
                <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
                        {title === 'customer' ? g.customer : g.invoice}
                    </Text>
                    <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
                        {title === 'customer'
                            ? `${g.invoice} · ${g.salesperson}`
                            : [g.product, g.salesperson].filter(Boolean).join(' · ')}
                    </Text>
                </View>
                <View style={styles.amount}>
                    <Text style={[styles.amountValue, { color: tone }]} numberOfLines={1}>{money(g.incentive_earned)}</Text>
                    <Text style={[styles.amountLabel, { color: colors.textSecondary }]}>{seOnly ? 'your share' : 'earned'}</Text>
                </View>
            </View>
            <View style={styles.progressRow}>
                <Ionicons name="checkmark-circle" size={16} color={tone} />
                <Text style={[styles.left, { color: tone }]}>Paid {paid} · in {g.days_to_pay} days</Text>
                <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textSecondary} />
            </View>
            {open && (
                <View style={[styles.more, { borderTopColor: colors.border }]}>
                    {title === 'customer' && <Fact label="Product" value={g.product || '-'} colors={colors} />}
                    <Fact label="Sales" value={money(g.sales)} colors={colors} />
                    <Fact label="Sales exec incentive" value={money(g.se_incentive)} colors={colors} />
                    {!seOnly && <Fact label="Head of sales incentive" value={money(g.hos_incentive)} colors={colors} />}
                    <Fact label="Days of credit used" value={`${g.days_to_pay}`} colors={colors} />
                    {onCustomer && (
                        <Pressable onPress={() => onCustomer(g.customer)} style={[styles.drill, { backgroundColor: colors.primarySoft }]}
                            accessibilityRole="button">
                            <Ionicons name="stats-chart" size={15} color={colors.primary} />
                            <Text style={[styles.drillText, { color: colors.primary }]}>Open {g.customer}</Text>
                            <Ionicons name="chevron-forward" size={15} color={colors.primary} />
                        </Pressable>
                    )}
                </View>
            )}
        </Pressable>
    );
}

/** Opens the phone's dialer on the customer's mobile number. The incentive rows carry no phone, so the
 * number is read from the customer's profile (the same gated lookup the customer page uses) when asked;
 * nothing is dialled until the person presses call in the dialer. */
export async function callCustomer(customer: string): Promise<boolean> {
    try {
        const out = await lookupCustomer(customer);
        const number = (out.profile.profile?.mobile_no ?? '').replace(/[^\d+]/g, '');
        if (!number) {
            Alert.alert('No phone number', `There is no mobile number saved for ${customer}.`);
            return false;
        }
        await Linking.openURL(`tel:${number}`);
        return true;
    } catch {
        Alert.alert('Could not call', 'Could not get the customer\'s number. Try again, or open the customer.');
        return false;
    }
}

/** The Call button is green, like a phone's own call key. */
const CALL_GREEN = '#2E9E6B';

function CallButton({ customer, colors, onCalled }: { customer: string; colors: ThemeColors; onCalled?: () => void }) {
    const [busy, setBusy] = useState(false);
    const call = async () => {
        if (busy) return;
        setBusy(true);
        try { if (await callCustomer(customer)) onCalled?.(); } finally { setBusy(false); }
    };
    return (
        <Pressable onPress={call} disabled={busy} accessibilityRole="button" accessibilityLabel={`Call ${customer}`}
            style={[styles.drill, { backgroundColor: CALL_GREEN }]}>
            {busy ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="call" size={15} color="#fff" />}
            <Text style={[styles.drillText, { color: '#fff' }]}>Call {customer}</Text>
        </Pressable>
    );
}

function Fact({ label, value, colors }: { label: string; value: string; colors: ThemeColors }) {
    return (
        <View style={styles.fact}>
            <Text style={[styles.factLabel, { color: colors.textSecondary }]}>{label}</Text>
            <Text style={[styles.factValue, { color: colors.text }]} numberOfLines={2}>{value}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    levelBar: { flexDirection: 'row', borderRadius: 4, overflow: 'hidden' },
    row: { borderWidth: 1, borderRadius: Radius.lg, padding: 14, gap: 10, marginBottom: 10 },
    rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    title: { fontSize: 14.5, fontWeight: '800' },
    meta: { fontSize: 11.5, fontWeight: '600', marginTop: 2 },
    amount: { alignItems: 'flex-end', maxWidth: '42%' },
    amountValue: { fontSize: 17, fontWeight: '800' },
    amountLabel: { fontSize: 10.5, fontWeight: '700' },
    track: { height: 5, borderRadius: 3, overflow: 'hidden' },
    fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 3 },
    tick: { position: 'absolute', top: 0, bottom: 0, width: 2 },
    progressRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    daysPill: { borderRadius: Radius.pill, paddingVertical: 3, paddingHorizontal: 9 },
    left: { fontSize: 11.5, fontWeight: '800' },
    more: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, gap: 8 },
    fact: { flexDirection: 'row', gap: 10 },
    factLabel: { width: 128, fontSize: 12, fontWeight: '600' },
    factValue: { flex: 1, fontSize: 12.5, fontWeight: '700' },
    drill: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: Radius.md, paddingVertical: 10, paddingHorizontal: 12, marginTop: 2 },
    drillText: { flex: 1, fontSize: 13, fontWeight: '800' },
});
