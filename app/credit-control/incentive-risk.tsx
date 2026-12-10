/**
 * Incentive Risk -- unpaid invoices where the sales incentive is slipping away, the same table
 * as ERPNext's Sales Analytics > Incentive Risk. Everyone sees every row (it is the team's
 * incentive, not one customer's money).
 *
 * Laid out for deciding what to chase, not for browsing a table:
 *   - grouped by urgency: Critical (75-89 days) first, then Warning (60-74); Lost (90+) is
 *     listed last and collapsed, because that incentive is already gone;
 *   - inside a group, the ones closest to Lost (or the biggest) come first;
 *   - each row shows how far along the 90-day cut-off it is, and opens for the full figures;
 *   - "Lost within 7 days" is one tap, because that is the list worth chasing today.
 *
 * Flagged from 60 effective days of credit (Warning), Critical from 75, Lost from 90. The
 * amount at risk is what the incentive would have been had the bill been paid at the cut-off.
 * Read-only: nothing here changes anything.
 */

import React, { useCallback, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Modal,
    Pressable,
    RefreshControl,
    SectionList,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { dmy, inr } from '@/components/orders/format';
import { BandStats } from '@/components/ui/Midnight';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { Colors, Radius, Shadow, toneFor } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { IncentiveRisk, IncentiveRiskRow, RISK_LEVELS, RiskLevel, loadIncentiveRisk } from '@/services/creditApi';

const money = (n: number) => inr(n).replace('.00', '');
const levelOf = (l: RiskLevel) => RISK_LEVELS.find(x => x.key === l) ?? RISK_LEVELS[2];

/** Days of credit after which the incentive is gone (the "Lost" cut-off). */
const CUT_OFF = 90;
const SOON_DAYS = 7;

type Sort = 'soonest' | 'biggest';
const SORTS: { key: Sort; label: string }[] = [
    { key: 'soonest', label: 'Closest to Lost' },
    { key: 'biggest', label: 'Biggest incentive' },
];

/** Chase order: Critical, then Warning, then Lost (already gone, so last). */
const ORDER: RiskLevel[] = ['Critical', 'Warning', 'Lost'];

interface Group {
    key: RiskLevel;
    rows: IncentiveRiskRow[];
    total: number;
    data: IncentiveRiskRow[];
}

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
    const [sort, setSort] = useState<Sort>('soonest');
    const [soon, setSoon] = useState(false);
    const [lostOpen, setLostOpen] = useState(false);
    const [sheet, setSheet] = useState<'person' | 'sort' | null>(null);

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

    // Everything but the level filter and the "soon" shortcut, so their counts stay honest.
    const base = useMemo(() => {
        const q = query.trim().toLowerCase();
        return (data?.rows ?? []).filter(r =>
            (person === 'All' || r.salesperson === person)
            && (!q || r.invoice.toLowerCase().includes(q) || r.customer.toLowerCase().includes(q)));
    }, [data, query, person]);

    const isSoon = (r: IncentiveRiskRow) => r.risk_level !== 'Lost' && r.days_remaining >= 0 && r.days_remaining <= SOON_DAYS;
    const soonRows = base.filter(isSoon);
    const countLevel = (l: RiskLevel) => base.filter(r => r.risk_level === l).length;

    const shown = useMemo(
        () => base.filter(r => (level === 'All' || r.risk_level === level) && (!soon || isSoon(r))),
        [base, level, soon],
    );

    const groups: Group[] = useMemo(() => {
        const by = (a: IncentiveRiskRow, b: IncentiveRiskRow) => (sort === 'biggest'
            ? b.incentive_at_risk - a.incentive_at_risk
            : a.days_remaining - b.days_remaining);
        return ORDER.map(key => {
            const rows = shown.filter(r => r.risk_level === key).sort(by);
            return { key, rows, total: rows.reduce((s, r) => s + r.incentive_at_risk, 0), data: [] as IncentiveRiskRow[] };
        }).filter(g => g.rows.length > 0).map(g => ({
            ...g,
            // Lost is collapsed until asked for (unless it is the only thing being shown).
            data: g.key === 'Lost' && !lostOpen && level !== 'Lost' ? [] : g.rows,
        }));
    }, [shown, sort, lostOpen, level]);

    const lost = shown.filter(r => r.risk_level === 'Lost').length;
    const atRisk = shown.reduce((s, r) => s + r.incentive_at_risk, 0);
    const filtering = !!query || level !== 'All' || person !== 'All' || soon;

    const clear = () => { setQuery(''); setLevel('All'); setPerson('All'); setSoon(false); };

    return (
        <View style={[styles.container, { backgroundColor: colors.background }]}>
            <ScreenHeader
                title="Incentive risk"
                subtitle={data ? `Unpaid invoices since ${dmy(data.from_date)} · everyone's` : 'Incentive slipping away on unpaid bills'}
                align="left"
                onBack={() => (router.canGoBack() ? router.back() : router.replace('/credit-control' as any))}
            >
                <BandStats items={[
                    { label: 'Flagged', value: data ? String(shown.length) : '—' },
                    { label: 'Already lost', value: data ? String(lost) : '—', color: '#F07A55' },
                    { label: 'Incentive at risk', value: data ? money(atRisk) : '—', color: colors.amber, flex: 1.6 },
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
            ) : (
                <SectionList
                    sections={groups}
                    keyExtractor={r => r.id}
                    stickySectionHeadersEnabled
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={styles.list}
                    refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.primary}
                        onRefresh={() => { setRefreshing(true); load(true); }} />}
                    ListHeaderComponent={
                        <View style={styles.controls}>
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

                            {/* The one list worth chasing today. */}
                            {soonRows.length > 0 && (
                                <TouchableOpacity activeOpacity={0.85} onPress={() => setSoon(v => !v)}
                                    style={[styles.soon, {
                                        backgroundColor: soon ? colors.ink : colors.surface,
                                        borderColor: soon ? colors.ink : colors.danger,
                                    }]}>
                                    <Ionicons name="time-outline" size={20} color={soon ? '#F2B134' : colors.danger} />
                                    <View style={{ flex: 1, minWidth: 0 }}>
                                        <Text style={[styles.soonTitle, { color: soon ? '#FFF' : colors.text }]} numberOfLines={1}>
                                            {soonRows.length} {soonRows.length === 1 ? 'invoice reaches' : 'invoices reach'} Lost within {SOON_DAYS} days
                                        </Text>
                                        <Text style={[styles.soonSub, { color: soon ? 'rgba(255,255,255,0.7)' : colors.textSecondary }]} numberOfLines={1}>
                                            {money(soonRows.reduce((s, r) => s + r.incentive_at_risk, 0))} incentive · {soon ? 'tap to show all' : 'tap to show only these'}
                                        </Text>
                                    </View>
                                    <Ionicons name={soon ? 'close-circle' : 'chevron-forward'} size={18} color={soon ? 'rgba(255,255,255,0.7)' : colors.textSecondary} />
                                </TouchableOpacity>
                            )}

                            <View style={styles.segment}>
                                {([{ key: 'All' as const, label: 'All', hex: '' }, ...RISK_LEVELS.slice().reverse()]).map(l => {
                                    const on = l.key === level;
                                    const tone = l.hex ? toneFor(theme, l.hex) : colors.text;
                                    return (
                                        <TouchableOpacity key={l.key} onPress={() => setLevel(l.key)} activeOpacity={0.8}
                                            style={[styles.segBtn, on
                                                ? { backgroundColor: colors.ink, borderColor: colors.ink }
                                                : { backgroundColor: colors.surface, borderColor: colors.border }]}>
                                            <View style={styles.segTop}>
                                                {!!l.hex && <View style={[styles.dot, { backgroundColor: tone }]} />}
                                                <Text style={[styles.segLabel, { color: on ? '#FFF' : colors.text }]} numberOfLines={1}>{l.label}</Text>
                                            </View>
                                            <Text style={[styles.segCount, { color: on ? 'rgba(255,255,255,0.7)' : colors.textSecondary }]}>
                                                {l.key === 'All' ? base.length : countLevel(l.key)}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>

                            <View style={styles.pickers}>
                                <Picker icon="swap-vertical" label={SORTS.find(s => s.key === sort)?.label ?? ''} onPress={() => setSheet('sort')} colors={colors} />
                                {people.length > 1 && (
                                    <Picker icon="person-outline" label={person === 'All' ? 'All executives' : person} active={person !== 'All'}
                                        onPress={() => setSheet('person')} colors={colors} />
                                )}
                            </View>
                        </View>
                    }
                    ListEmptyComponent={
                        <View style={styles.empty}>
                            <Ionicons name="shield-checkmark-outline" size={44} color={colors.textSecondary} />
                            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                                {filtering ? 'Nothing matches these filters.' : 'No invoice is within the incentive-risk window.'}
                            </Text>
                            {filtering && (
                                <TouchableOpacity onPress={clear} style={[styles.clearBtn, { borderColor: colors.primary }]}>
                                    <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 13 }}>Clear filters</Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    }
                    ListFooterComponent={data ? (
                        <Text style={[styles.footer, { color: colors.textSecondary }]}>
                            Warning from 60 days of credit, Critical from 75, Lost from 90 · as of {dmy(data.as_of)} · from ERPNext
                        </Text>
                    ) : undefined}
                    renderSectionHeader={({ section }) => {
                        const g = section as unknown as Group;
                        const lv = levelOf(g.key);
                        const collapsible = g.key === 'Lost' && level !== 'Lost';
                        const tone = toneFor(theme, lv.hex);
                        return (
                            <Pressable disabled={!collapsible} onPress={() => setLostOpen(v => !v)}
                                style={[styles.section, { backgroundColor: colors.background }]}>
                                <View style={[styles.dot, { backgroundColor: tone }]} />
                                <View style={{ flex: 1, minWidth: 0 }}>
                                    <Text style={[styles.sectionTitle, { color: colors.text }]} numberOfLines={1}>
                                        {lv.label} · {g.rows.length}
                                    </Text>
                                    <Text style={[styles.sectionSub, { color: colors.textSecondary }]} numberOfLines={1}>
                                        {lv.rule} of credit{g.key === 'Lost' ? ' · already gone' : ''}
                                    </Text>
                                </View>
                                <Text style={[styles.sectionTotal, { color: tone }]}>{money(g.total)}</Text>
                                {collapsible && <Ionicons name={lostOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textSecondary} />}
                            </Pressable>
                        );
                    }}
                    renderItem={({ item }) => <Row r={item} colors={colors} theme={theme} />}
                />
            )}

            <Sheet visible={sheet === 'sort'} title="Sort by" onClose={() => setSheet(null)} colors={colors}
                options={SORTS.map(s => ({ key: s.key, label: s.label }))} value={sort}
                onPick={k => { setSort(k as Sort); setSheet(null); }} />
            <Sheet visible={sheet === 'person'} title="Executive" onClose={() => setSheet(null)} colors={colors}
                options={[{ key: 'All', label: 'All executives' }, ...people.map(p => ({ key: p, label: p }))]} value={person}
                onPick={k => { setPerson(k); setSheet(null); }} />
        </View>
    );
}

function Picker({ icon, label, onPress, colors, active }: {
    icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; colors: typeof Colors.light; active?: boolean;
}) {
    return (
        <TouchableOpacity onPress={onPress} activeOpacity={0.8}
            style={[styles.picker, { backgroundColor: colors.surface, borderColor: active ? colors.primary : colors.border }]}>
            <Ionicons name={icon} size={15} color={active ? colors.primary : colors.textSecondary} />
            <Text style={[styles.pickerText, { color: colors.text }]} numberOfLines={1}>{label}</Text>
            <Ionicons name="chevron-down" size={14} color={colors.textSecondary} />
        </TouchableOpacity>
    );
}

/** A bottom sheet with one choice to make. */
function Sheet({ visible, title, options, value, onPick, onClose, colors }: {
    visible: boolean; title: string; options: { key: string; label: string }[]; value: string;
    onPick: (key: string) => void; onClose: () => void; colors: typeof Colors.light;
}) {
    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
            <Pressable style={styles.backdrop} onPress={onClose}>
                <Pressable style={[styles.sheet, { backgroundColor: colors.surface }]} onPress={() => {}}>
                    <View style={[styles.grab, { backgroundColor: colors.border }]} />
                    <Text style={[styles.sheetTitle, { color: colors.text }]}>{title}</Text>
                    {options.map(o => (
                        <TouchableOpacity key={o.key} onPress={() => onPick(o.key)} activeOpacity={0.7}
                            style={[styles.option, { borderTopColor: colors.border }]}>
                            <Text style={[styles.optionText, { color: colors.text, fontWeight: o.key === value ? '800' : '600' }]} numberOfLines={1}>
                                {o.label}
                            </Text>
                            {o.key === value && <Ionicons name="checkmark" size={20} color={colors.primary} />}
                        </TouchableOpacity>
                    ))}
                </Pressable>
            </Pressable>
        </Modal>
    );
}

function Row({ r, colors, theme }: { r: IncentiveRiskRow; colors: typeof Colors.light; theme: 'light' | 'dark' }) {
    const [open, setOpen] = useState(false);
    const lv = levelOf(r.risk_level);
    const tone = toneFor(theme, lv.hex);
    const left = r.days_remaining >= 0
        ? (r.days_remaining === 0 ? 'Lost today' : `${r.days_remaining} ${r.days_remaining === 1 ? 'day' : 'days'} left`)
        : `Lost ${Math.abs(r.days_remaining)} ${Math.abs(r.days_remaining) === 1 ? 'day' : 'days'} ago`;
    const pct = Math.max(0, Math.min(1, r.effective_days / CUT_OFF));
    return (
        <Pressable onPress={() => setOpen(v => !v)}
            style={[styles.row, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.rowTop}>
                <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.customer, { color: colors.text }]} numberOfLines={1}>{r.customer}</Text>
                    <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
                        {r.invoice} · {r.salesperson}
                    </Text>
                </View>
                <View style={styles.amount}>
                    <Text style={[styles.amountValue, { color: tone }]} numberOfLines={1}>{money(r.incentive_at_risk)}</Text>
                    <Text style={[styles.amountLabel, { color: colors.textSecondary }]}>incentive</Text>
                </View>
            </View>

            {/* How far along the 90-day cut-off, with the 60 and 75-day marks. */}
            <View style={[styles.track, { backgroundColor: colors.border }]}>
                <View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: tone }]} />
                <View style={[styles.tick, { left: `${(60 / CUT_OFF) * 100}%`, backgroundColor: colors.surface }]} />
                <View style={[styles.tick, { left: `${(75 / CUT_OFF) * 100}%`, backgroundColor: colors.surface }]} />
            </View>
            <View style={styles.progressRow}>
                <Text style={[styles.left, { color: r.days_remaining < 0 ? colors.textSecondary : tone }]}>{left}</Text>
                <Text style={[styles.meta, { color: colors.textSecondary, marginTop: 0 }]}>
                    {r.effective_days} / {CUT_OFF} days
                </Text>
                <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textSecondary} />
            </View>

            {open && (
                <View style={[styles.more, { borderTopColor: colors.border }]}>
                    <Fact label="Product" value={r.product || '-'} colors={colors} />
                    <Fact label="Sales" value={money(r.sales)} colors={colors} />
                    <Fact label="Days since invoice" value={`${r.days_elapsed}`} colors={colors} />
                    <Fact label="Days of credit used" value={`${r.effective_days}`} colors={colors} />
                    <Fact label="Level" value={`${lv.label} (${lv.rule})`} colors={colors} />
                </View>
            )}
        </Pressable>
    );
}

function Fact({ label, value, colors }: { label: string; value: string; colors: typeof Colors.light }) {
    return (
        <View style={styles.fact}>
            <Text style={[styles.factLabel, { color: colors.textSecondary }]}>{label}</Text>
            <Text style={[styles.factValue, { color: colors.text }]} numberOfLines={2}>{value}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    list: { paddingHorizontal: 16, paddingBottom: 60 },
    controls: { paddingTop: 12, paddingBottom: 4, gap: 10 },
    search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: Radius.md, paddingHorizontal: 12, height: 44 },
    searchInput: { flex: 1, fontSize: 14, fontWeight: '600', paddingVertical: 0 },
    soon: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1.5, borderRadius: Radius.md, paddingVertical: 10, paddingHorizontal: 12 },
    soonTitle: { fontSize: 13.5, fontWeight: '800' },
    soonSub: { fontSize: 11.5, fontWeight: '600', marginTop: 1 },
    segment: { flexDirection: 'row', gap: 8 },
    segBtn: { flex: 1, alignItems: 'center', gap: 2, borderWidth: 1, borderRadius: Radius.md, paddingVertical: 8, paddingHorizontal: 4 },
    segTop: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    segLabel: { fontSize: 12.5, fontWeight: '800', flexShrink: 1 },
    segCount: { fontSize: 15, fontWeight: '800' },
    dot: { width: 8, height: 8, borderRadius: 4 },
    pickers: { flexDirection: 'row', gap: 8 },
    picker: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: Radius.pill, paddingVertical: 8, paddingHorizontal: 12 },
    pickerText: { flex: 1, fontSize: 12.5, fontWeight: '700' },
    section: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 14, paddingBottom: 8 },
    sectionTitle: { fontSize: 14, fontWeight: '800' },
    sectionSub: { fontSize: 11.5, fontWeight: '600', marginTop: 1 },
    sectionTotal: { fontSize: 14, fontWeight: '800' },
    row: { borderWidth: 1, borderRadius: Radius.lg, padding: 14, gap: 10, marginBottom: 10 },
    rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    customer: { fontSize: 14.5, fontWeight: '800' },
    meta: { fontSize: 11.5, fontWeight: '600', marginTop: 2 },
    amount: { alignItems: 'flex-end', maxWidth: '42%' },
    amountValue: { fontSize: 17, fontWeight: '800' },
    amountLabel: { fontSize: 10.5, fontWeight: '700' },
    track: { height: 6, borderRadius: 3, overflow: 'hidden' },
    fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 3 },
    tick: { position: 'absolute', top: 0, bottom: 0, width: 2 },
    progressRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    left: { flex: 1, fontSize: 12.5, fontWeight: '800' },
    more: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, gap: 8 },
    fact: { flexDirection: 'row', gap: 10 },
    factLabel: { width: 128, fontSize: 12, fontWeight: '600' },
    factValue: { flex: 1, fontSize: 12.5, fontWeight: '700' },
    notice: { margin: 16, borderWidth: 1, borderRadius: Radius.lg, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
    noticeText: { flex: 1, fontSize: 13, fontWeight: '600' },
    empty: { alignItems: 'center', gap: 10, paddingTop: 50 },
    emptyText: { fontSize: 14, fontWeight: '600', textAlign: 'center' },
    clearBtn: { borderWidth: 1, borderRadius: Radius.pill, paddingVertical: 8, paddingHorizontal: 18, marginTop: 4 },
    footer: { textAlign: 'center', fontSize: 11.5, fontWeight: '600', paddingTop: 8 },
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
    sheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 18, paddingBottom: 28, paddingTop: 8, maxHeight: '70%' },
    grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginBottom: 12 },
    sheetTitle: { fontSize: 16, fontWeight: '800', marginBottom: 6 },
    option: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, borderTopWidth: StyleSheet.hairlineWidth },
    optionText: { flex: 1, fontSize: 14.5 },
});
