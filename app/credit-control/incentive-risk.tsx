/**
 * Incentive Risk -- unpaid invoices where the sales incentive is slipping away, the same table
 * as ERPNext's Sales Analytics > Incentive Risk. Everyone sees every row (it is the team's
 * incentive, not one customer's money); filter by salesperson, risk level or a search.
 *
 * Flagged from 60 effective days of credit (Warning), Critical from 75, Lost from 90. The
 * amount at risk is what the incentive would have been had the bill been paid at the cut-off.
 * Read-only: nothing here changes anything.
 */

import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Animated from 'react-native-reanimated';

import { dmy, inr } from '@/components/orders/format';
import { BandStats } from '@/components/ui/Midnight';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { Colors, Radius, Shadow, toneFor } from '@/constants/theme';
import { enterRow } from '@/constants/motion';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { IncentiveRisk, IncentiveRiskRow, RISK_LEVELS, RiskLevel, loadIncentiveRisk } from '@/services/creditApi';

const money = (n: number) => inr(n).replace('.00', '');
const levelOf = (l: RiskLevel) => RISK_LEVELS.find(x => x.key === l) ?? RISK_LEVELS[2];

export default function IncentiveRiskScreen() {
    const router = useRouter();
    const theme = useColorScheme() ?? 'light';
    const colors = Colors[theme];

    const [data, setData] = useState<IncentiveRisk | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [query, setQuery] = useState('');
    const [level, setLevel] = useState<RiskLevel | 'All'>('All');
    const [person, setPerson] = useState<string>('All');

    const load = useCallback(async (fresh = false) => {
        const r = await loadIncentiveRisk(fresh);
        setLoading(false);
        setRefreshing(false);
        if (!r.ok) { setError(r.error); return; }
        setError(null);
        setData(r.data);
    }, []);

    useFocusEffect(useCallback(() => { load(); }, [load]));

    const people = useMemo(() => [...new Set((data?.rows ?? []).map(r => r.salesperson))].sort(), [data]);

    const rows = useMemo(() => {
        const q = query.trim().toLowerCase();
        return (data?.rows ?? []).filter(r =>
            (level === 'All' || r.risk_level === level)
            && (person === 'All' || r.salesperson === person)
            && (!q || r.invoice.toLowerCase().includes(q) || r.customer.toLowerCase().includes(q)));
    }, [data, query, level, person]);

    // The tiles follow the filters, as they do on ERPNext's page.
    const lost = rows.filter(r => r.risk_level === 'Lost').length;
    const atRisk = rows.reduce((s, r) => s + r.incentive_at_risk, 0);
    const countLevel = (l: RiskLevel) => (data?.rows ?? []).filter(r => (person === 'All' || r.salesperson === person) && r.risk_level === l).length;

    return (
        <View style={[styles.container, { backgroundColor: colors.background }]}>
            <ScreenHeader
                title="Incentive risk"
                subtitle={data ? `Unpaid invoices since ${dmy(data.from_date)} · everyone's` : 'Incentive slipping away on unpaid bills'}
                align="left"
                onBack={() => (router.canGoBack() ? router.back() : router.replace('/credit-control' as any))}
            >
                <BandStats items={[
                    { label: 'Flagged', value: data ? String(rows.length) : '—' },
                    { label: 'Already lost', value: data ? String(lost) : '—', color: '#F07A55' },
                    { label: 'Incentive at risk', value: data ? money(atRisk) : '—', color: colors.amber, flex: 1.6 },
                ]} />
            </ScreenHeader>

            <View style={styles.top}>
                <View style={[styles.search, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border }]}>
                    <Ionicons name="search" size={18} color={colors.textSecondary} />
                    <TextInput style={[styles.searchInput, { color: colors.text }]} value={query} onChangeText={setQuery}
                        placeholder="Invoice or customer" placeholderTextColor={colors.placeholder} autoCorrect={false} />
                    {!!query && (
                        <TouchableOpacity onPress={() => setQuery('')} hitSlop={8}>
                            <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
                        </TouchableOpacity>
                    )}
                </View>

                <View style={styles.chips}>
                    {([{ key: 'All' as const, label: 'All levels', hex: '' }, ...RISK_LEVELS]).map(l => {
                        const on = l.key === level;
                        return (
                            <TouchableOpacity key={l.key} onPress={() => setLevel(l.key)} activeOpacity={0.8}
                                style={[styles.chip, on
                                    ? { backgroundColor: colors.ink, borderColor: colors.ink }
                                    : { backgroundColor: colors.surface, borderColor: colors.border }]}>
                                {!!l.hex && <View style={[styles.dot, { backgroundColor: toneFor(theme, l.hex) }]} />}
                                <Text style={[styles.chipText, { color: on ? '#FFF' : colors.text }]} numberOfLines={1}>{l.label}</Text>
                                {data && l.key !== 'All' && (
                                    <Text style={[styles.chipCount, { color: on ? 'rgba(255,255,255,0.6)' : colors.textSecondary }]}>{countLevel(l.key)}</Text>
                                )}
                            </TouchableOpacity>
                        );
                    })}
                </View>

                {people.length > 1 && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.people}>
                        {['All', ...people].map(p => {
                            const on = p === person;
                            return (
                                <TouchableOpacity key={p} onPress={() => setPerson(p)} activeOpacity={0.8}
                                    style={[styles.person, on
                                        ? { backgroundColor: colors.ink, borderColor: colors.ink }
                                        : { backgroundColor: colors.surface, borderColor: colors.border }]}>
                                    <Text style={[styles.chipText, { color: on ? '#FFF' : colors.text }]} numberOfLines={1}>
                                        {p === 'All' ? 'All executives' : p}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </ScrollView>
                )}
            </View>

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
            ) : (
                <FlatList
                    data={rows}
                    keyExtractor={r => r.id}
                    contentContainerStyle={styles.list}
                    refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.primary}
                        onRefresh={() => { setRefreshing(true); load(true); }} />}
                    ListEmptyComponent={
                        <View style={styles.empty}>
                            <Ionicons name="shield-checkmark-outline" size={44} color={colors.textSecondary} />
                            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                                {query || level !== 'All' || person !== 'All'
                                    ? 'Nothing matches these filters.'
                                    : 'No invoice is within the incentive-risk window.'}
                            </Text>
                        </View>
                    }
                    ListFooterComponent={data ? (
                        <Text style={[styles.footer, { color: colors.textSecondary }]}>
                            Warning from 60 days of credit, Critical from 75, Lost from 90 · as of {dmy(data.as_of)} · from ERPNext
                        </Text>
                    ) : undefined}
                    renderItem={({ item, index }) => (
                        <Animated.View entering={enterRow(index)}>
                            <Row r={item} colors={colors} theme={theme} />
                        </Animated.View>
                    )}
                />
            )}
        </View>
    );
}

function Row({ r, colors, theme }: { r: IncentiveRiskRow; colors: typeof Colors.light; theme: 'light' | 'dark' }) {
    const lv = levelOf(r.risk_level);
    const tone = toneFor(theme, lv.hex);
    const left = r.days_remaining >= 0 ? `${r.days_remaining} days left` : `${Math.abs(r.days_remaining)} days over`;
    return (
        <View style={[styles.row, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={[styles.edge, { backgroundColor: tone }]} />
            <View style={styles.rowBody}>
                <View style={styles.rowTop}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[styles.invoice, { color: tone }]} numberOfLines={1}>{r.invoice}</Text>
                        <Text style={[styles.customer, { color: colors.text }]} numberOfLines={1}>{r.customer}</Text>
                        <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
                            {[r.product, r.salesperson].filter(Boolean).join(' · ')}
                        </Text>
                    </View>
                    <View style={styles.amounts}>
                        <View style={[styles.pill, { backgroundColor: tone + '22' }]}>
                            <Text style={[styles.pillText, { color: tone }]}>{lv.label}</Text>
                        </View>
                        <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>{left}</Text>
                    </View>
                </View>
                <View style={styles.figures}>
                    <Figure label="Days elapsed" value={`${r.days_elapsed}`} colors={colors} />
                    <Figure label="Sales" value={money(r.sales)} colors={colors} />
                    <Figure label="Incentive at risk" value={money(r.incentive_at_risk)} colors={colors} tone={tone} bold />
                </View>
            </View>
        </View>
    );
}

function Figure({ label, value, colors, tone, bold }: { label: string; value: string; colors: typeof Colors.light; tone?: string; bold?: boolean }) {
    return (
        <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.figLabel, { color: colors.textSecondary }]} numberOfLines={1}>{label}</Text>
            <Text style={[styles.figValue, { color: tone ?? colors.text, fontWeight: bold ? '800' : '700' }]} numberOfLines={1}>{value}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    top: { paddingHorizontal: 16, paddingTop: 12, gap: 10 },
    search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: Radius.md, paddingHorizontal: 12, height: 44 },
    searchInput: { flex: 1, fontSize: 14, fontWeight: '600', paddingVertical: 0 },
    chips: { flexDirection: 'row', gap: 8 },
    chip: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderWidth: 1, borderRadius: Radius.pill, paddingVertical: 8, paddingHorizontal: 6 },
    chipText: { fontSize: 12, fontWeight: '800', flexShrink: 1 },
    chipCount: { fontSize: 11, fontWeight: '700' },
    dot: { width: 8, height: 8, borderRadius: 4 },
    people: { gap: 8, paddingRight: 8 },
    person: { borderWidth: 1, borderRadius: Radius.pill, paddingVertical: 7, paddingHorizontal: 12 },
    list: { padding: 16, paddingBottom: 60, gap: 10 },
    row: { borderWidth: 1, borderRadius: Radius.lg, overflow: 'hidden', flexDirection: 'row' },
    edge: { width: 4 },
    rowBody: { flex: 1, padding: 14, gap: 12 },
    rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    invoice: { fontSize: 14.5, fontWeight: '800' },
    customer: { fontSize: 13, fontWeight: '700', marginTop: 1 },
    meta: { fontSize: 11.5, fontWeight: '600', marginTop: 2 },
    amounts: { alignItems: 'flex-end', maxWidth: '40%' },
    pill: { borderRadius: Radius.pill, paddingVertical: 3, paddingHorizontal: 10 },
    pillText: { fontSize: 11.5, fontWeight: '800' },
    figures: { flexDirection: 'row', gap: 10 },
    figLabel: { fontSize: 10.5, fontWeight: '700' },
    figValue: { fontSize: 13.5, marginTop: 1 },
    notice: { margin: 16, borderWidth: 1, borderRadius: Radius.lg, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
    noticeText: { flex: 1, fontSize: 13, fontWeight: '600' },
    empty: { alignItems: 'center', gap: 10, paddingTop: 50 },
    emptyText: { fontSize: 14, fontWeight: '600', textAlign: 'center' },
    footer: { textAlign: 'center', fontSize: 11.5, fontWeight: '600', paddingTop: 8 },
});
