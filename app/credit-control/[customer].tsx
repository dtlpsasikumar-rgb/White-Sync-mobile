/**
 * One customer's money: where it stands by lateness, every open bill, and a reminder message
 * SmartOps has written. A person copies or shares the reminder -- the app never sends it -- and
 * then records the chase here (what they said, what they promised, whether they dispute a bill),
 * because the reminder goes out through WhatsApp or mail, outside SmartOps.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';

import { dmy, inr } from '@/components/orders/format';
import { BandStats, SectionCard } from '@/components/ui/Midnight';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { Colors, Radius, Shadow, toneFor, manrope } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { FollowUpSheet } from '@/components/credit/FollowUpSheet';
import {
    addFollowUp, Ageing, BUCKETS, CHANNEL_LABELS, Chaser, FollowUps, lastCredit, loadChaser, loadCredit,
    loadFollowUps, OUTCOME_LABELS,
} from '@/services/creditApi';

export default function CreditCustomerScreen() {
    const { customer } = useLocalSearchParams<{ customer: string }>();
    const id = Array.isArray(customer) ? customer[0] : customer;
    const router = useRouter();
    const theme = useColorScheme() ?? 'light';
    const colors = Colors[theme];

    const [row, setRow] = useState<Ageing | null>(() => lastCredit()?.rows.find(r => r.customer === id) ?? null);
    const [chaser, setChaser] = useState<Chaser | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [copied, setCopied] = useState(false);
    const [history, setHistory] = useState<FollowUps | null>(null);
    const [logging, setLogging] = useState(false);

    const load = useCallback(async () => {
        if (!id) return;
        setLoading(true);
        const [c, credit, fu] = await Promise.all([loadChaser(id), row ? Promise.resolve(null) : loadCredit(), loadFollowUps(id)]);
        if (credit?.ok) setRow(credit.data.rows.find(r => r.customer === id) ?? null);
        if (fu.ok) setHistory(fu.data);   // an older SmartOps has no follow-ups: the section stays quiet
        setLoading(false);
        if (!c.ok) { setError(c.error); return; }
        setError(null);
        setChaser(c.data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id]);

    useEffect(() => { load(); }, [load]);

    const back = () => (router.canGoBack() ? router.back() : router.replace('/credit-control' as any));
    const name = chaser?.customer_name || row?.customer_name || id || 'Customer';
    const overdueBills = (chaser?.invoices ?? []).filter(i => i.days_overdue > 0);

    /** The reminder goes out through another app, so SmartOps cannot know it was sent: ask. */
    const askWasSent = () => {
        if (!id || !history) return;
        Alert.alert('Did you send it?', 'Record that this customer was chased, so the team can see it.', [
            { text: 'Not yet', style: 'cancel' },
            {
                text: 'Yes, record it', onPress: async () => {
                    const r = await addFollowUp(id, { outcome: 'chased', invoices: overdueBills.map(b => b.invoice) });
                    if (r.ok) setHistory(r.data); else Alert.alert('Not recorded', r.error);
                },
            },
        ]);
    };

    const copy = async () => {
        if (!chaser) return;
        try {
            await Clipboard.setStringAsync(chaser.text);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
            askWasSent();
        } catch {
            Alert.alert('Not copied', 'Could not copy the message. Use Share instead.');
        }
    };

    const share = async () => {
        if (!chaser) return;
        try { await Share.share({ message: chaser.text }); askWasSent(); } catch { /* closed without sharing */ }
    };

    return (
        <View style={[styles.container, { backgroundColor: colors.background }]}>
            <ScreenHeader title={name} subtitle="Credit Control" align="left" onBack={back}>
                {row && (
                    <BandStats items={[
                        { label: 'Outstanding', value: inr(row.outstanding).replace('.00', ''), flex: 1.2 },
                        { label: 'Overdue', value: inr(row.overdue).replace('.00', ''), color: colors.amber, flex: 1.2 },
                        { label: 'Still owed', value: inr(row.net_overdue).replace('.00', ''), color: '#F07A55', flex: 1.2 },
                    ]} />
                )}
            </ScreenHeader>

            {error ? (
                <View style={[styles.notice, { backgroundColor: colors.surface, borderColor: colors.danger }]}>
                    <Ionicons name="alert-circle-outline" size={22} color={colors.danger} />
                    <Text style={[styles.noticeText, { color: colors.text }]}>{error}</Text>
                    <TouchableOpacity onPress={load}><Text style={{ color: colors.primary, fontFamily: manrope('w800') }}>Retry</Text></TouchableOpacity>
                </View>
            ) : loading && !chaser ? (
                <ActivityIndicator style={{ marginTop: 40 }} size="large" color={colors.primary} />
            ) : (
                <ScrollView contentContainerStyle={styles.pad}>
                    {row && (
                        <SectionCard icon="stats-chart" title="Where the money stands" subtitle="By how late each bill is">
                            {BUCKETS.map(b => {
                                const v = (row as any)[b.key] as number;
                                return (
                                    <View key={b.key} style={styles.bucket}>
                                        <View style={[styles.dot, { backgroundColor: toneFor(theme, b.hex), opacity: v > 1 ? 1 : 0.3 }]} />
                                        <Text style={[styles.bucketLabel, { color: v > 1 ? colors.text : colors.textSecondary }]}>{b.label}</Text>
                                        <Text style={[styles.bucketValue, { color: v > 1 ? colors.text : colors.textSecondary }]}>{v > 1 ? inr(v) : '—'}</Text>
                                    </View>
                                );
                            })}
                            {row.unallocated_receipts > 1 && (
                                <View style={[styles.credit, { backgroundColor: toneFor(theme, '#2F7D5B') + '1A', borderColor: toneFor(theme, '#2F7D5B') + '55' }]}>
                                    <Ionicons name="information-circle-outline" size={16} color={toneFor(theme, '#2F7D5B')} />
                                    <Text style={[styles.creditText, { color: colors.text }]}>
                                        {inr(row.unallocated_receipts)} was received from this customer but is not set against a bill yet,
                                        so “Still owed” is {inr(row.net_overdue)} and not {inr(row.overdue)}.
                                    </Text>
                                </View>
                            )}
                            {(row.interest_running ?? 0) > 1 || (row.interest_booked ?? 0) > 1 ? (
                                <View style={[styles.credit, { backgroundColor: toneFor(theme, '#D99A14') + '1A', borderColor: toneFor(theme, '#D99A14') + '55' }]}>
                                    <Ionicons name="trending-up" size={16} color={toneFor(theme, '#D99A14')} />
                                    <Text style={[styles.creditText, { color: colors.text }]}>
                                        Unpaid bills have cost {inr(row.interest_running ?? 0)} in interest so far
                                        {(row.interest_booked ?? 0) > 1 ? `; ${inr(row.interest_booked ?? 0)} was already booked on bills they paid` : ''}.
                                        Interest = sales × ROI × days charged ÷ 365; the credit period, less transit time, is free.
                                    </Text>
                                </View>
                            ) : null}
                        </SectionCard>
                    )}

                    <SectionCard icon="receipt" title="Open bills" subtitle={chaser ? `${chaser.invoices.length} unpaid` : undefined}>
                        {(chaser?.invoices ?? []).map(i => {
                            const late = i.days_overdue > 0;
                            const tone = toneFor(theme, late ? (i.days_overdue > 60 ? '#C8423B' : '#D99A14') : '#2F7D5B');
                            return (
                                <View key={i.invoice} style={[styles.bill, { borderTopColor: colors.border }]}>
                                    <View style={{ flex: 1, minWidth: 0 }}>
                                        <Text style={[styles.billNo, { color: colors.text }]} numberOfLines={1}>Bill {i.voucher_number || i.invoice}</Text>
                                        <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
                                            {dmy(i.posting_date)} · due {dmy(i.due_date || i.posting_date)}
                                        </Text>
                                        {i.interest && i.interest.interest > 0 && (
                                            <Text style={[styles.meta, { color: toneFor(theme, '#D99A14'), fontFamily: manrope('w800') }]} numberOfLines={2}>
                                                Interest so far {inr(i.interest.interest)} · {i.interest.effective_days} of {i.interest.days} days charged @ {i.interest.roi}%
                                            </Text>
                                        )}
                                    </View>
                                    <View style={{ alignItems: 'flex-end', gap: 4 }}>
                                        <Text style={[styles.billAmount, { color: colors.text }]}>{inr(i.outstanding)}</Text>
                                        <View style={[styles.pill, { backgroundColor: tone + '22' }]}>
                                            <Text style={[styles.pillText, { color: tone }]}>{late ? `${i.days_overdue} days late` : 'not due'}</Text>
                                        </View>
                                    </View>
                                </View>
                            );
                        })}
                    </SectionCard>

                    <SectionCard icon="chatbox-ellipses" title="Reminder message" subtitle="Written by SmartOps; you send it">
                        {overdueBills.length === 0 || !chaser ? (
                            <Text style={[styles.meta, { color: colors.textSecondary }]}>Nothing is overdue, so there is nothing to remind them about.</Text>
                        ) : (
                            <>
                                <View style={[styles.letter, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
                                    <Text selectable style={[styles.letterText, { color: colors.text }]}>{chaser.text}</Text>
                                </View>
                                <View style={styles.actions}>
                                    <TouchableOpacity onPress={copy} activeOpacity={0.85}
                                        style={[styles.btn, { backgroundColor: colors.ink }]}>
                                        <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={17} color="#FFF" />
                                        <Text style={styles.btnText}>{copied ? 'Copied' : 'Copy'}</Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity onPress={share} activeOpacity={0.85}
                                        style={[styles.btn, { backgroundColor: colors.primary }]}>
                                        <Ionicons name="share-social-outline" size={17} color="#FFF" />
                                        <Text style={styles.btnText}>Share</Text>
                                    </TouchableOpacity>
                                </View>
                                <Text style={[styles.meta, { color: colors.textSecondary }]}>
                                    Share opens WhatsApp, email or any app you choose. Nothing is sent from here.
                                </Text>
                            </>
                        )}
                    </SectionCard>

                    {history && (
                        <SectionCard icon="time" title="Follow-ups" subtitle={history.follow_ups.length ? `${history.follow_ups.length} so far` : 'None recorded yet'}>
                            {history.state?.promise && (
                                <View style={[styles.credit, {
                                    backgroundColor: toneFor(theme, history.state.promise.broken ? '#C8423B' : '#2F7D5B') + '1A',
                                    borderColor: toneFor(theme, history.state.promise.broken ? '#C8423B' : '#2F7D5B') + '55',
                                }]}>
                                    <Ionicons name={history.state.promise.broken ? 'warning-outline' : 'calendar-outline'} size={16}
                                        color={toneFor(theme, history.state.promise.broken ? '#C8423B' : '#2F7D5B')} />
                                    <Text style={[styles.creditText, { color: colors.text }]}>
                                        Promised {history.state.promise.amount ? `${inr(history.state.promise.amount)} ` : ''}by {dmy(history.state.promise.date)}
                                        {history.state.promise.broken ? ' — that date has passed and they still owe.' : '.'}
                                    </Text>
                                </View>
                            )}
                            {history.state?.disputed && (
                                <View style={[styles.credit, { backgroundColor: toneFor(theme, '#D99A14') + '1A', borderColor: toneFor(theme, '#D99A14') + '55' }]}>
                                    <Ionicons name="alert-circle-outline" size={16} color={toneFor(theme, '#D99A14')} />
                                    <Text style={[styles.creditText, { color: colors.text }]}>Disputed: {history.state.dispute_note || 'see below'}</Text>
                                </View>
                            )}
                            {history.follow_ups.map(f => (
                                <View key={f.id} style={[styles.bill, { borderTopColor: colors.border, alignItems: 'flex-start' }]}>
                                    <View style={{ flex: 1, minWidth: 0 }}>
                                        <Text style={[styles.billNo, { color: colors.text }]}>
                                            {OUTCOME_LABELS[f.outcome] ?? f.outcome}{f.channel ? ` · ${CHANNEL_LABELS[f.channel]}` : ''}
                                            {f.outcome === 'promised' && f.promised_date ? ` · by ${dmy(f.promised_date)}` : ''}
                                        </Text>
                                        {!!f.note && <Text style={[styles.meta, { color: colors.text }]}>{f.note}</Text>}
                                        <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={2}>
                                            {[f.by_name, dmy(f.created_at.slice(0, 10)), f.invoices.length ? `bills ${f.invoices.join(', ')}` : ''].filter(Boolean).join(' · ')}
                                        </Text>
                                    </View>
                                </View>
                            ))}
                            <TouchableOpacity onPress={() => setLogging(true)} activeOpacity={0.85}
                                style={[styles.btn, { backgroundColor: colors.primary, marginTop: 10 }]}>
                                <Ionicons name="add-circle-outline" size={18} color="#FFF" />
                                <Text style={styles.btnText}>Log a follow-up</Text>
                            </TouchableOpacity>
                        </SectionCard>
                    )}
                </ScrollView>
            )}
            {logging && id && (
                <FollowUpSheet customer={id} name={name} disputed={!!history?.state?.disputed}
                    bills={(chaser?.invoices ?? []).map(i => ({ invoice: i.invoice, label: i.voucher_number || i.invoice }))}
                    onClose={() => setLogging(false)}
                    onSaved={all => { setHistory(all); setLogging(false); }} />
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    pad: { padding: 16, paddingBottom: 60, gap: 14 },
    bucket: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5 },
    dot: { width: 10, height: 10, borderRadius: 5 },
    bucketLabel: { flex: 1, fontSize: 13, fontFamily: manrope('w700') },
    bucketValue: { fontSize: 13.5, fontFamily: manrope('w800') },
    credit: { flexDirection: 'row', gap: 8, borderWidth: 1, borderRadius: Radius.md, padding: 10, marginTop: 8 },
    creditText: { flex: 1, fontSize: 12, fontFamily: manrope('w600'), lineHeight: 17 },
    bill: { flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 10 },
    billNo: { fontSize: 13.5, fontFamily: manrope('w800') },
    billAmount: { fontSize: 14, fontFamily: manrope('w800') },
    meta: { fontSize: 11.5, fontFamily: manrope('w600'), marginTop: 2 },
    pill: { borderRadius: Radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
    pillText: { fontSize: 10.5, fontFamily: manrope('w800') },
    letter: { borderWidth: 1, borderRadius: Radius.md, padding: 12 },
    letterText: { fontSize: 12.5, lineHeight: 19, fontFamily: manrope('w500') },
    actions: { flexDirection: 'row', gap: 10, marginTop: 10 },
    btn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: Radius.md, paddingVertical: 12 },
    btnText: { color: '#FFF', fontSize: 14, fontFamily: manrope('w800') },
    notice: { margin: 16, borderWidth: 1, borderRadius: Radius.lg, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
    noticeText: { flex: 1, fontSize: 13, fontFamily: manrope('w600') },
});
