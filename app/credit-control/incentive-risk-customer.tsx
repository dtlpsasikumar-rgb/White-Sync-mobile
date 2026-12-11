/**
 * One customer's incentive risk, as a small dashboard: how much is slipping away and at which
 * level, which invoice crosses the line next, which products and executives it sits with, and
 * every flagged invoice (tap one to open its figures). Reached by tapping a customer on the
 * Incentive risk list; worked out from the same rows, read-only.
 */

import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { dmy } from '@/components/orders/format';
import { CUT_OFF, GainRow, LevelBar, ORDER, RiskRow, callCustomer, daysLeftText, levelOf, money, summarise } from '@/components/credit/IncentiveRiskParts';
import { BandStats } from '@/components/ui/Midnight';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { Colors, Radius, Shadow, toneFor } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { GAIN_LEVEL, GainPage, IncentiveRisk, RiskLevel, loadGains, loadIncentiveRisk } from '@/services/creditApi';

export default function IncentiveRiskCustomerScreen() {
    const router = useRouter();
    const theme = useColorScheme() ?? 'light';
    const colors = Colors[theme];
    const { customer } = useLocalSearchParams<{ customer: string }>();
    const name = (Array.isArray(customer) ? customer[0] : customer) ?? '';

    const [data, setData] = useState<IncentiveRisk | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [level, setLevel] = useState<RiskLevel | 'All'>('All');
    const [allGains, setAllGains] = useState(false);

    const load = useCallback(async (fresh = false) => {
        const r = await loadIncentiveRisk(fresh);
        setLoading(false);
        setRefreshing(false);
        if (!r.ok) { setError(r.error); return; }
        setError(null);
        setData(r.data);
    }, []);
    useFocusEffect(useCallback(() => { load(); }, [load]));

    const mine = useMemo(() => (data?.rows ?? []).filter(r => r.customer === name), [data, name]);
    const s = useMemo(() => summarise(name, mine), [name, mine]);

    // Invoices this customer paid in time, newest first; the server narrows them to the customer.
    const [gainPage, setGainPage] = useState<GainPage | null>(null);
    useFocusEffect(useCallback(() => {
        if (!name) return;
        // A failed read counts as "none" so the page never waits on it forever.
        loadGains({ customer: name, limit: 100 }).then(r => setGainPage(
            r.ok ? r.data : { invoices: 0, value_gained: 0, offset: 0, rows: [], has_more: false }));
    }, [name]));
    const gains = gainPage?.rows ?? [];
    const valueGained = gainPage?.value_gained ?? 0;
    const seOnly = data?.amount_basis === 'se' || gainPage?.amount_basis === 'se';

    // Products by incentive at risk (the money), biggest first; falls back to invoice count when
    // every amount is nil (long-lost lines often are).
    const products = useMemo(() => {
        const m = new Map<string, { at: number; n: number }>();
        for (const r of mine) {
            const k = r.product || 'Other';
            const v = m.get(k) ?? { at: 0, n: 0 };
            m.set(k, { at: v.at + r.incentive_at_risk, n: v.n + 1 });
        }
        return [...m.entries()].map(([product, v]) => ({ product, ...v })).sort((a, b) => b.at - a.at || b.n - a.n).slice(0, 5);
    }, [mine]);
    const topProduct = Math.max(1, ...products.map(p => p.at));
    const useMoney = products.some(p => p.at > 0);

    const nextUp = useMemo(
        () => mine.filter(r => r.risk_level !== 'Lost').sort((a, b) => a.days_remaining - b.days_remaining).slice(0, 3),
        [mine],
    );

    const shown = useMemo(
        () => mine.filter(r => level === 'All' || r.risk_level === level)
            .sort((a, b) => ORDER.indexOf(a.risk_level) - ORDER.indexOf(b.risk_level) || a.days_remaining - b.days_remaining),
        [mine, level],
    );

    const card = [styles.card, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border }];

    return (
        <View style={[styles.container, { backgroundColor: colors.background }]}>
            <ScreenHeader
                title={name || 'Customer'}
                subtitle={data ? `Incentive risk · as of ${dmy(data.as_of)}` : 'Incentive risk'}
                align="left"
                rightIcon={name ? 'call' : undefined}
                onRightPress={name ? () => { callCustomer(name); } : undefined}
                onBack={() => (router.canGoBack() ? router.back() : router.replace('/credit-control/incentive-risk' as any))}
            >
                <BandStats items={[
                    { label: 'Flagged', value: data ? String(mine.length) : '—' },
                    { label: 'Lost', value: data ? money(s.atRiskBy.Lost) : '—', color: '#F07A55', flex: 1.3 },
                    { label: 'Still saveable', value: data ? money(s.atRisk - s.atRiskBy.Lost) : '—', color: colors.amber, flex: 1.3 },
                    { label: 'Gained', value: data ? money(valueGained) : '—', color: toneFor('dark', GAIN_LEVEL.hex), flex: 1.3 },
                ]} />
            </ScreenHeader>

            {error ? (
                <View style={[styles.notice, { backgroundColor: colors.surface, borderColor: colors.danger }]}>
                    <Ionicons name="alert-circle-outline" size={22} color={colors.danger} />
                    <Text style={[styles.noticeText, { color: colors.text }]}>{error}</Text>
                    <TouchableOpacity onPress={() => { setLoading(true); load(); }}>
                        <Text style={{ color: colors.primary, fontWeight: '800' }}>Retry</Text>
                    </TouchableOpacity>
                </View>
            ) : loading && !data ? (
                <ActivityIndicator style={{ marginTop: 40 }} size="large" color={colors.primary} />
            ) : mine.length === 0 && !gainPage ? (
                <ActivityIndicator style={{ marginTop: 40 }} size="large" color={colors.primary} />
            ) : mine.length === 0 && gains.length === 0 ? (
                <View style={styles.empty}>
                    <Ionicons name="shield-checkmark-outline" size={44} color={colors.textSecondary} />
                    <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                        No invoice of this customer is within the incentive-risk window right now.
                    </Text>
                </View>
            ) : (
                <ScrollView contentContainerStyle={styles.body}
                    refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.primary}
                        onRefresh={() => { setRefreshing(true); load(true); }} />}>

                    {/* Invoices this customer paid in time, and the incentive they earned. */}
                    {gains.length > 0 && (
                        <View style={card}>
                            <View style={styles.listHead}>
                                <Text style={[styles.cardTitle, { color: colors.text }]}>
                                    Gain · {gainPage?.invoices ?? gains.length} paid in time
                                </Text>
                                <Text style={[styles.cardTitle, { color: toneFor(theme, GAIN_LEVEL.hex) }]}>{money(valueGained)}</Text>
                            </View>
                            {(allGains ? gains : gains.slice(0, 3)).map(g => (
                                <GainRow key={g.id} g={g} colors={colors} theme={theme} title="invoice" seOnly={seOnly} />
                            ))}
                            {(gains.length > 3 || gainPage?.has_more) && (
                                <TouchableOpacity onPress={() => setAllGains(v => !v)} hitSlop={8}>
                                    <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 13, textAlign: 'center' }}>
                                        {allGains ? 'Show fewer' : `Show all ${gains.length}${gainPage?.has_more ? '+' : ''}`}
                                    </Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    )}

                    {/* Where the risk sits: tap a level to filter the invoices below. */}
                    {mine.length > 0 && <View style={card}>
                        <Text style={[styles.cardTitle, { color: colors.text }]}>Where the risk sits</Text>
                        <LevelBar parts={s.count} theme={theme} colors={colors} height={10} />
                        <View style={styles.levels}>
                            {ORDER.map(k => {
                                const lv = levelOf(k);
                                const tone = toneFor(theme, lv.hex);
                                const on = level === k;
                                return (
                                    <TouchableOpacity key={k} activeOpacity={0.8} disabled={s.count[k] === 0}
                                        onPress={() => setLevel(on ? 'All' : k)}
                                        style={[styles.levelCell, { borderColor: on ? tone : colors.border, backgroundColor: on ? `${tone}18` : 'transparent', opacity: s.count[k] === 0 ? 0.45 : 1 }]}>
                                        <View style={styles.levelHead}>
                                            <View style={[styles.dot, { backgroundColor: tone }]} />
                                            <Text style={[styles.levelName, { color: colors.text }]}>{lv.label}</Text>
                                        </View>
                                        <Text style={[styles.levelN, { color: tone }]}>{s.count[k]}</Text>
                                        <Text style={[styles.levelSub, { color: colors.textSecondary }]} numberOfLines={1}>{money(s.atRiskBy[k])}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </View>}

                    {/* The ones to chase before they cross the line. */}
                    {nextUp.length > 0 && (
                        <View style={card}>
                            <Text style={[styles.cardTitle, { color: colors.text }]}>Next to cross the line</Text>
                            {nextUp.map(r => {
                                const tone = toneFor(theme, levelOf(r.risk_level).hex);
                                return (
                                    <View key={r.id} style={[styles.nextRow, { borderTopColor: colors.border }]}>
                                        <View style={{ flex: 1, minWidth: 0 }}>
                                            <Text style={[styles.nextInv, { color: colors.text }]} numberOfLines={1}>{r.invoice}</Text>
                                            <Text style={[styles.nextMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                                                {[r.product, r.salesperson].filter(Boolean).join(' · ')}
                                            </Text>
                                        </View>
                                        <View style={{ alignItems: 'flex-end' }}>
                                            <Text style={[styles.nextDays, { color: tone }]}>{daysLeftText(r.days_remaining)}</Text>
                                            <Text style={[styles.nextMeta, { color: colors.textSecondary }]}>{money(r.incentive_at_risk)}</Text>
                                        </View>
                                    </View>
                                );
                            })}
                        </View>
                    )}

                    {products.length > 0 && (
                        <View style={card}>
                            <Text style={[styles.cardTitle, { color: colors.text }]}>By product</Text>
                            {products.map(p => (
                                <View key={p.product} style={styles.prodRow}>
                                    <View style={styles.prodTop}>
                                        <Text style={[styles.prodName, { color: colors.text }]} numberOfLines={1}>{p.product}</Text>
                                        <Text style={[styles.prodVal, { color: colors.text }]}>
                                            {useMoney ? money(p.at) : `${p.n} invoice${p.n === 1 ? '' : 's'}`}
                                        </Text>
                                    </View>
                                    <View style={[styles.prodTrack, { backgroundColor: colors.border }]}>
                                        <View style={[styles.prodFill, {
                                            width: `${Math.max(4, ((useMoney ? p.at : p.n) / (useMoney ? topProduct : Math.max(1, ...products.map(x => x.n)))) * 100)}%`,
                                            backgroundColor: colors.primary,
                                        }]} />
                                    </View>
                                </View>
                            ))}
                        </View>
                    )}

                    <View style={card}>
                        <Text style={[styles.cardTitle, { color: colors.text }]}>Handled by</Text>
                        <View style={styles.chips}>
                            {s.executives.map(e => (
                                <View key={e} style={[styles.chip, { backgroundColor: colors.primarySoft }]}>
                                    <Ionicons name="person" size={12} color={colors.primary} />
                                    <Text style={[styles.chipText, { color: colors.primary }]}>
                                        {e} · {mine.filter(r => r.salesperson === e).length}
                                    </Text>
                                </View>
                            ))}
                        </View>
                    </View>

                    {mine.length > 0 && <View style={styles.listHead}>
                        <Text style={[styles.listTitle, { color: colors.text }]}>
                            {level === 'All' ? 'All invoices' : `${levelOf(level).label} invoices`} · {shown.length}
                        </Text>
                        {level !== 'All' && (
                            <TouchableOpacity onPress={() => setLevel('All')} hitSlop={8}>
                                <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 13 }}>Show all</Text>
                            </TouchableOpacity>
                        )}
                    </View>}
                    {shown.map(r => <RiskRow key={r.id} r={r} colors={colors} theme={theme} title="invoice" seOnly={seOnly} />)}

                    <Text style={[styles.footer, { color: colors.textSecondary }]}>
                        Warning from 60 days of credit, Critical from 75, Lost from {CUT_OFF}{seOnly ? ' · amounts are your sales-executive share' : ''} · from ERPNext
                    </Text>
                </ScrollView>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    body: { padding: 16, paddingBottom: 60, gap: 12 },
    card: { borderWidth: 1, borderRadius: Radius.lg, padding: 14, gap: 10 },
    cardTitle: { fontSize: 14, fontWeight: '800' },
    levels: { flexDirection: 'row', gap: 8 },
    levelCell: { flex: 1, borderWidth: 1.5, borderRadius: Radius.md, padding: 10, gap: 2 },
    levelHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    levelName: { fontSize: 12, fontWeight: '800' },
    levelN: { fontSize: 22, fontWeight: '800' },
    levelSub: { fontSize: 11.5, fontWeight: '700' },
    dot: { width: 8, height: 8, borderRadius: 4 },
    nextRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
    nextInv: { fontSize: 13.5, fontWeight: '800' },
    nextMeta: { fontSize: 11.5, fontWeight: '600', marginTop: 1 },
    nextDays: { fontSize: 13, fontWeight: '800' },
    prodRow: { gap: 5 },
    prodTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
    prodName: { flex: 1, fontSize: 12.5, fontWeight: '700' },
    prodVal: { fontSize: 12.5, fontWeight: '800' },
    prodTrack: { height: 6, borderRadius: 3, overflow: 'hidden' },
    prodFill: { height: 6, borderRadius: 3 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: Radius.pill, paddingVertical: 6, paddingHorizontal: 11 },
    chipText: { fontSize: 12, fontWeight: '800' },
    listHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
    listTitle: { fontSize: 14, fontWeight: '800' },
    notice: { margin: 16, borderWidth: 1, borderRadius: Radius.lg, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
    noticeText: { flex: 1, fontSize: 13, fontWeight: '600' },
    empty: { alignItems: 'center', gap: 10, paddingTop: 50, paddingHorizontal: 30 },
    emptyText: { fontSize: 14, fontWeight: '600', textAlign: 'center' },
    footer: { textAlign: 'center', fontSize: 11.5, fontWeight: '600', paddingTop: 8 },
});
