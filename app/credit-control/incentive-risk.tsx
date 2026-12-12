/**
 * Incentive Risk -- unpaid invoices where the sales incentive is slipping away, the same table
 * as ERPNext's Sales Analytics > Incentive Risk. Everyone sees every row (it is the team's
 * incentive, not one customer's money).
 *
 * Worded and coloured softly and positively: what can still be saved leads, what has been earned
 * comes next, and what has closed is last and muted. Only the words and colours are soft -- the
 * level keys (Warning / Critical / Lost) and every figure are the server's own.
 *
 * Laid out for deciding what to chase, not for browsing a table, and drillable all the way down:
 *   - two views of the same rows: Invoices (grouped by urgency) and Customers (one card each);
 *   - Invoices: Critical (75-89 days) first, then Warning (60-74); Lost (90+) last and collapsed,
 *     because that incentive is already gone. Each row shows how far along the 90-day cut-off it
 *     is and opens for its figures, and from there for the customer's own dashboard;
 *   - Customers: ranked, with a level bar and what crosses the line next; tap one for its
 *     dashboard (incentive-risk-customer.tsx);
 *   - "7 days left to save" is one tap, because that is the list worth chasing today.
 *
 * Flagged from 60 effective days of credit (Warning), Critical from 75, Lost from 90. The
 * amount at risk is what the incentive would have been had the bill been paid at the cut-off.
 * Read-only: nothing here changes anything.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    BackHandler,
    FlatList,
    Modal,
    Pressable,
    RefreshControl,
    ScrollView,
    SectionList,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Ahead, LookAheadBar, aheadLabel } from '@/components/credit/LookAheadBar';
import {
    CustomerSummary, GainRow, LevelBar, ORDER, RiskRow, byCustomer, daysLeftText, invoiceCount, levelOf, money,
} from '@/components/credit/IncentiveRiskParts';
import { dmy } from '@/components/orders/format';
import { BandStats } from '@/components/ui/Midnight';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { Colors, Radius, Shadow, toneFor } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import {
    GAIN_LEVEL, GainPage, IncentiveGainRow, IncentiveRisk, IncentiveRiskRow, RISK_LEVELS, RiskLevel, loadGains, loadIncentiveRisk,
} from '@/services/creditApi';

const SOON_DAYS = 7;
/** Soft tones for the figures on the dark header band. */
const SOFT_MINT = '#8FD3B6';
const SOFT_ROSE = '#D9AEB5';

type Sort = 'soonest' | 'biggest';
const SORTS: { key: Sort; label: string }[] = [
    { key: 'soonest', label: 'Closing soonest' },
    { key: 'biggest', label: 'Biggest incentive' },
];

type View_ = 'invoices' | 'customers';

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
    const [level, setLevel] = useState<RiskLevel | 'Gain' | 'All'>('All');
    const [person, setPerson] = useState<string>('All');
    const [sort, setSort] = useState<Sort>('soonest');
    const [soon, setSoon] = useState(false);
    const [view, setView] = useState<View_>('invoices');
    const [lostOpen, setLostOpen] = useState(false);
    const [filtersOpen, setFiltersOpen] = useState(false);
    // The first page is an overview of the stages; a stage (or a search) opens the list.
    const [listOpen, setListOpen] = useState(false);
    // The look-ahead bar: 0 = today, 30 / 60 = the same rule worked out for then, nothing paid.
    const [ahead, setAhead] = useState<Ahead>(0);
    const [aheadBusy, setAheadBusy] = useState(false);
    const aheadSeq = useRef(0);

    const load = useCallback(async (fresh = false) => {
        const seq = ++aheadSeq.current;
        const r = await loadIncentiveRisk(fresh, ahead);
        if (seq !== aheadSeq.current) return;              // the bar was moved again meanwhile
        setLoading(false);
        setRefreshing(false);
        setAheadBusy(false);
        if (!r.ok) { setError(r.error); return; }
        setError(null);
        setData(r.data);
    }, [ahead]);

    useFocusEffect(useCallback(() => { load(); }, [load]));

    const moveAhead = (v: Ahead) => { setAheadBusy(true); setSoon(false); setAhead(v); };
    // An older SmartOps ignores ahead_days and answers for today: say so rather than mislabel it.
    const projected = ahead > 0 && (data?.ahead_days ?? 0) === ahead;
    const aheadUnsupported = ahead > 0 && !!data && data.ahead_days === undefined;

    // Everyone with a flagged invoice or a paid-in-time one: the Gain tab filters by the latter too.
    const people = useMemo(
        () => [...new Set([...(data?.rows ?? []).map(r => r.salesperson), ...(data?.gain_salespeople ?? [])])].filter(Boolean).sort(),
        [data]);

    // Gain: invoices paid in time. The server filters (search, executive) and pages them, 50 at a
    // time, so the phone never holds all of them; the totals are for the whole filtered set.
    const gainOn = level === 'Gain';
    const [gainPage, setGainPage] = useState<GainPage | null>(null);
    const [gains, setGains] = useState<IncentiveGainRow[]>([]);
    const [gainBusy, setGainBusy] = useState(false);
    const [gainError, setGainError] = useState<string | null>(null);
    const gainSeq = useRef(0);

    const fetchGains = useCallback(async (offset: number) => {
        const seq = ++gainSeq.current;
        setGainBusy(true);
        const r = await loadGains({ q: query, salesperson: person === 'All' ? undefined : person, offset });
        if (seq !== gainSeq.current) return;          // a newer filter has been asked for since
        setGainBusy(false);
        if (!r.ok) { setGainError(r.error); return; }
        setGainError(null);
        setGainPage(r.data);
        setGains(prev => (offset === 0 ? r.data.rows : [...prev, ...r.data.rows]));
    }, [query, person]);

    // Re-read from the top when Gain is opened or its filters change (the search waits for a pause).
    useEffect(() => {
        if (!gainOn) return;
        const t = setTimeout(() => { fetchGains(0); }, query ? 350 : 0);
        return () => clearTimeout(t);
    }, [gainOn, fetchGains, query]);

    // Everything but the level filter and the "soon" shortcut, so their counts stay honest.
    const base = useMemo(() => {
        const q = query.trim().toLowerCase();
        return (data?.rows ?? []).filter(r =>
            (person === 'All' || r.salesperson === person)
            && (!q || r.invoice.toLowerCase().includes(q) || r.customer.toLowerCase().includes(q)));
    }, [data, query, person]);

    const isSoon = (r: IncentiveRiskRow) => r.risk_level !== 'Lost' && r.days_remaining >= 0 && r.days_remaining <= SOON_DAYS;
    const soonRows = base.filter(isSoon);
    const countLevel = (l: RiskLevel) => invoiceCount(base.filter(r => r.risk_level === l));

    const shown = useMemo(
        () => (gainOn ? [] : base.filter(r => (level === 'All' || r.risk_level === level) && (!soon || isSoon(r)))),
        [base, level, soon, gainOn],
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

    // The same rows, one card per customer; ranked by the same Sort.
    const customers: CustomerSummary[] = useMemo(() => byCustomer(shown).sort((a, b) => (sort === 'biggest'
        ? b.atRisk - a.atRisk || b.rows.length - a.rows.length
        : (a.next?.days_remaining ?? 9999) - (b.next?.days_remaining ?? 9999) || b.atRisk - a.atRisk)), [shown, sort]);

    // Invoices, not lines; and what is already gone apart from what paying now would still save.
    const lostRows = shown.filter(r => r.risk_level === 'Lost');
    const lostInvoices = invoiceCount(lostRows);
    const valueLost = lostRows.reduce((s, r) => s + r.incentive_at_risk, 0);
    const valueSaveable = shown.filter(r => r.risk_level !== 'Lost').reduce((s, r) => s + r.incentive_at_risk, 0);
    const valueGained = gainPage?.value_gained ?? data?.value_gained ?? 0;
    const gainInvoices = gainPage?.invoices ?? data?.gained_invoices ?? 0;
    const filtering = !!query || level !== 'All' || person !== 'All' || soon;
    const zeroOut = data?.zero_left_out ?? 0;
    // A salesperson sees only their own sales-executive share; everyone else the whole slab.
    const seOnly = data?.amount_basis === 'se' || gainPage?.amount_basis === 'se';

    // Soft tones for the shortcut, the hero card and the empty state.
    const actTone = toneFor(theme, levelOf('Critical').hex);
    const earnTone = toneFor(theme, GAIN_LEVEL.hex);
    const saveInvoices = invoiceCount(shown.filter(r => r.risk_level !== 'Lost'));

    const levelName = level === 'All' ? '' : level === 'Gain' ? GAIN_LEVEL.label : levelOf(level).label;
    const filterNote = [levelName, person !== 'All' ? person : '', sort !== 'soonest' ? SORTS.find(x => x.key === sort)?.label : '']
        .filter(Boolean).join(' · ');

    const inList = listOpen || !!query || soon || view === 'customers';
    const home = view === 'invoices' && !inList;
    const closeList = () => { setListOpen(false); setQuery(''); setSoon(false); setLevel('All'); };
    const openStage = (k: RiskLevel | 'Gain') => { setLevel(k); setListOpen(true); };
    const goBack = () => {
        if (view === 'invoices' && inList) { closeList(); return; }
        if (router.canGoBack()) router.back(); else router.replace('/home' as any);
    };
    useEffect(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            if (filtersOpen) { setFiltersOpen(false); return true; }
            if (view === 'invoices' && inList) { closeList(); return true; }
            return false;
        });
        return () => sub.remove();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filtersOpen, view, inList]);

    const clear = () => { setQuery(''); setLevel('All'); setPerson('All'); setSoon(false); };
    const openCustomer = (name: string) =>
        router.push({ pathname: '/credit-control/incentive-risk-customer', params: { customer: name } } as any);

    const header = (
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

            {/* Lead with the good news: what can still be saved. */}
            {!gainOn && !!data && valueSaveable > 0 && (
                <View style={[styles.hero, { backgroundColor: `${earnTone}1F`, borderColor: `${earnTone}55` }]}>
                    <View style={[styles.heroIcon, { backgroundColor: `${earnTone}33` }]}>
                        <Ionicons name="sparkles" size={18} color={earnTone} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[styles.heroTitle, { color: colors.text }]} numberOfLines={2}>
                            {projected ? 'Still within reach by then: ' : 'You can still save '}
                            <Text style={{ color: earnTone }}>{money(valueSaveable)}</Text>
                        </Text>
                        <Text style={[styles.heroSub, { color: colors.textSecondary }]} numberOfLines={2}>
                            across {saveInvoices} {saveInvoices === 1 ? 'invoice' : 'invoices'}
                            {projected ? ' if they are paid in time' : ' · a quick follow-up keeps it safe'}
                        </Text>
                    </View>
                </View>
            )}

            {!gainOn && (
                <LookAheadBar value={ahead} onChange={moveAhead} busy={aheadBusy} theme={theme} colors={colors} />
            )}
            {aheadUnsupported && !gainOn && (
                <Text style={[styles.footer, { color: colors.warning, paddingTop: 0 }]}>
                    This version of SmartOps cannot plan ahead yet; the figures below are for today.
                </Text>
            )}

            {/* The one list worth chasing today. */}
            {!gainOn && !ahead && soonRows.length > 0 && (
                <TouchableOpacity activeOpacity={0.85} onPress={() => setSoon(v => !v)}
                    style={[styles.soon, {
                        backgroundColor: soon ? colors.ink : colors.surface,
                        borderColor: soon ? colors.ink : actTone,
                    }]}>
                    <Ionicons name="time-outline" size={20} color={soon ? '#F2B134' : actTone} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[styles.soonTitle, { color: soon ? '#FFF' : colors.text }]} numberOfLines={1}>
                            {soonRows.length} {soonRows.length === 1 ? 'invoice has' : 'invoices have'} {SOON_DAYS} days or less to save
                        </Text>
                        <Text style={[styles.soonSub, { color: soon ? 'rgba(255,255,255,0.7)' : colors.textSecondary }]} numberOfLines={1}>
                            {money(soonRows.reduce((s, r) => s + r.incentive_at_risk, 0))} can be saved · {soon ? 'tap to show all' : 'tap to start with these'}
                        </Text>
                    </View>
                    <Ionicons name={soon ? 'close-circle' : 'chevron-forward'} size={18} color={soon ? 'rgba(255,255,255,0.7)' : colors.textSecondary} />
                </TouchableOpacity>
            )}

            <View style={[styles.views, { backgroundColor: colors.surfaceSecondary }]}>
                {([['invoices', 'Invoices', 'document-text-outline'], ['customers', 'Customers', 'people-outline']] as const).map(([k, label, icon]) => {
                    const on = view === k;
                    return (
                        <TouchableOpacity key={k} onPress={() => setView(k)} activeOpacity={0.85}
                            style={[styles.viewBtn, on && { backgroundColor: colors.surface }, on && Shadow.card(theme)]}>
                            <Ionicons name={icon} size={16} color={on ? colors.primary : colors.textSecondary} />
                            <Text style={[styles.viewText, { color: on ? colors.text : colors.textSecondary }]}>{label}</Text>
                        </TouchableOpacity>
                    );
                })}
            </View>

            {/* Level chips, sort and executive live on their own page, to keep this one light. */}
            <TouchableOpacity activeOpacity={0.85} onPress={() => setFiltersOpen(true)} accessibilityRole="button"
                style={[styles.filterBtn, { backgroundColor: colors.surface, borderColor: filterNote ? colors.primary : colors.border }]}>
                <Ionicons name="options-outline" size={17} color={filterNote ? colors.primary : colors.textSecondary} />
                <Text style={[styles.filterText, { color: colors.text }]} numberOfLines={1}>
                    {filterNote || 'Filters · stage, sort, executive'}
                </Text>
                <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
            </TouchableOpacity>
        </View>
    );

    const empty = (
        <View style={styles.empty}>
            <Ionicons name={filtering ? 'search-outline' : 'checkmark-circle-outline'} size={44} color={filtering ? colors.textSecondary : earnTone} />
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                {filtering ? 'Nothing matches these filters.' : 'All clear: no invoice is near its incentive window.'}
            </Text>
            {filtering && (
                <TouchableOpacity onPress={clear} style={[styles.clearBtn, { borderColor: colors.primary }]}>
                    <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 13 }}>Clear filters</Text>
                </TouchableOpacity>
            )}
        </View>
    );

    const footer = data ? (
        <Text style={[styles.footer, { color: colors.textSecondary }]}>
            Heads-up from 60 days of credit, Act now from 75, Closed from 90 · Earned = paid in time{seOnly ? ' · amounts are your sales-executive share' : ''} · {projected && data.projected_for ? `worked out for ${dmy(data.projected_for)}, nothing paid until then` : `as of ${dmy(data.as_of)}`} · from ERPNext
            {zeroOut > 0 ? `\n${zeroOut} flagged lines worth ₹0 are left out.` : ''}
        </Text>
    ) : undefined;

    const refresh = (
        <RefreshControl refreshing={refreshing} tintColor={colors.primary}
            onRefresh={() => { setRefreshing(true); load(true); if (gainOn) fetchGains(0); }} />
    );

    return (
        <View style={[styles.container, { backgroundColor: colors.background }]}>
            <ScreenHeader
                title="Incentive risk"
                subtitle={projected && data?.projected_for
                    ? `Planning for ${dmy(data.projected_for)} (${aheadLabel(ahead)} from now) · if nothing is paid by then`
                    : data
                    ? `Since ${dmy(data.from_date)} · ${data.scope === 'mine' ? 'your invoices' : data.scope === 'team' ? "your team's" : "everyone's"}`
                    : 'Keep your incentive safe'}
                align="left"
                onBack={goBack}
            >
                {gainOn ? (
                    <BandStats items={[
                        { label: 'Paid in time', value: data ? String(gainInvoices) : '—' },
                        { label: 'Incentive earned', value: data ? money(valueGained) : '—', color: SOFT_MINT, flex: 1.6 },
                    ]} />
                ) : (
                    <BandStats items={[
                        { label: 'Can still save', value: data ? money(valueSaveable) : '—', color: SOFT_MINT, flex: 1.5 },
                        { label: 'Invoices', value: data ? String(invoiceCount(shown)) : '—' },
                        { label: `Closed · ${lostInvoices}`, value: data ? money(valueLost) : '—', color: SOFT_ROSE, flex: 1.2 },
                    ]} />
                )}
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
            ) : home ? (
                <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled" refreshControl={refresh}>
                    {header}
                    <Text style={[styles.filterHead, { color: colors.textSecondary }]}>Where your invoices stand</Text>
                    {[RISK_LEVELS[2], RISK_LEVELS[1], GAIN_LEVEL, RISK_LEVELS[0]].map(l => {
                        const tone = toneFor(theme, l.hex);
                        const isGain = l.key === 'Gain';
                        const rows = isGain ? [] : base.filter(x => x.risk_level === l.key);
                        const count = isGain ? (query || person !== 'All' ? null : (data?.gained_invoices ?? 0)) : invoiceCount(rows);
                        const amount = isGain ? (data?.value_gained ?? 0) : rows.reduce((t, x) => t + x.incentive_at_risk, 0);
                        const note = isGain ? 'paid in time' : l.key === 'Lost' ? 'the window has closed'
                            : l.key === 'Critical' ? 'the best moment to act' : 'time to follow up';
                        return (
                            <TouchableOpacity key={l.key} activeOpacity={0.85} onPress={() => openStage(l.key)} accessibilityRole="button"
                                style={[styles.stage, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border }]}>
                                <View style={[styles.stageBar, { backgroundColor: tone }]} />
                                <View style={{ flex: 1, minWidth: 0 }}>
                                    <Text style={[styles.stageName, { color: colors.text }]} numberOfLines={1}>{l.label}</Text>
                                    <Text style={[styles.stageSub, { color: colors.textSecondary }]} numberOfLines={1}>{l.rule}{isGain ? '' : ' of credit'} · {note}</Text>
                                </View>
                                <View style={{ alignItems: 'flex-end' }}>
                                    <Text style={[styles.stageAmount, { color: tone }]} numberOfLines={1}>{data ? money(amount) : '—'}</Text>
                                    <Text style={[styles.stageSub, { color: colors.textSecondary }]}>{count === null ? 'invoices' : `${count} ${count === 1 ? 'invoice' : 'invoices'}`}</Text>
                                </View>
                                <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
                            </TouchableOpacity>
                        );
                    })}
                    {footer}
                </ScrollView>
            ) : gainOn ? (
                <FlatList
                    data={gains}
                    keyExtractor={g => g.id}
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={styles.list}
                    refreshControl={refresh}
                    ListHeaderComponent={header}
                    ListEmptyComponent={gainBusy ? <ActivityIndicator style={{ marginTop: 30 }} color={colors.primary} /> : empty}
                    ListFooterComponent={(
                        <View>
                            {gainError ? <Text style={[styles.footer, { color: colors.danger }]}>{gainError}</Text> : null}
                            {gainPage?.has_more ? (
                                <TouchableOpacity onPress={() => fetchGains(gains.length)} disabled={gainBusy}
                                    style={[styles.clearBtn, { borderColor: colors.primary, alignSelf: 'center' }]}>
                                    <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 13 }}>
                                        {gainBusy ? 'Loading…' : `Load more (${gains.length} of ${gainInvoices})`}
                                    </Text>
                                </TouchableOpacity>
                            ) : null}
                            {footer}
                        </View>
                    )}
                    initialNumToRender={12}
                    renderItem={({ item }) => <GainRow g={item} colors={colors} theme={theme} onCustomer={openCustomer} seOnly={seOnly} />}
                />
            ) : view === 'customers' ? (
                <FlatList
                    data={customers}
                    keyExtractor={c => c.customer}
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={styles.list}
                    refreshControl={refresh}
                    ListHeaderComponent={header}
                    ListEmptyComponent={empty}
                    ListFooterComponent={footer}
                    renderItem={({ item }) => <CustomerCard c={item} colors={colors} theme={theme} onPress={() => openCustomer(item.customer)} />}
                />
            ) : (
                <SectionList
                    sections={groups}
                    keyExtractor={r => r.id}
                    stickySectionHeadersEnabled
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={styles.list}
                    refreshControl={refresh}
                    ListHeaderComponent={header}
                    ListEmptyComponent={empty}
                    ListFooterComponent={footer}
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
                                        {lv.rule} of credit{g.key === 'Lost' ? ' · the window has closed' : g.key === 'Critical' ? ' · the best moment to act' : ' · time to follow up'}
                                    </Text>
                                </View>
                                <Text style={[styles.sectionTotal, { color: tone }]}>{money(g.total)}</Text>
                                {collapsible && <Ionicons name={lostOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textSecondary} />}
                            </Pressable>
                        );
                    }}
                    renderItem={({ item }) => <RiskRow r={item} colors={colors} theme={theme} onCustomer={openCustomer} seOnly={seOnly} />}
                />
            )}

            <Modal visible={filtersOpen} animationType="slide" onRequestClose={() => setFiltersOpen(false)}>
                <View style={[styles.container, { backgroundColor: colors.background }]}>
                    <ScreenHeader title="Filters" subtitle="Stage, sort and executive" align="left" onBack={() => setFiltersOpen(false)} />
                    <ScrollView contentContainerStyle={styles.filterBody}>
                        <Text style={[styles.filterHead, { color: colors.textSecondary }]}>Stage</Text>
                        <View style={styles.segment}>
                            {([{ key: 'All' as const, label: 'All', hex: '' }, ...RISK_LEVELS.slice().reverse().filter(l => l.key !== 'Lost'), GAIN_LEVEL, RISK_LEVELS[0]]).map(l => {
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
                                            {l.key === 'All' ? invoiceCount(base)
                                                : l.key === 'Gain' ? (gainOn ? gainInvoices : (query || person !== 'All' ? '–' : (data?.gained_invoices ?? 0)))
                                                : countLevel(l.key)}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        <Text style={[styles.filterHead, { color: colors.textSecondary }]}>Sort by</Text>
                        {SORTS.map(o => (
                            <ChoiceRow key={o.key} label={o.label} on={sort === o.key} onPress={() => setSort(o.key)} colors={colors} />
                        ))}

                        {people.length > 1 && (
                            <>
                                <Text style={[styles.filterHead, { color: colors.textSecondary }]}>Executive</Text>
                                {['All', ...people].map(p => (
                                    <ChoiceRow key={p} label={p === 'All' ? 'All executives' : p} on={person === p} onPress={() => setPerson(p)} colors={colors} />
                                ))}
                            </>
                        )}

                        <View style={styles.filterActions}>
                            {(level !== 'All' || person !== 'All' || sort !== 'soonest') && (
                                <TouchableOpacity onPress={() => { setLevel('All'); setPerson('All'); setSort('soonest'); }}
                                    style={[styles.clearBtn, { borderColor: colors.border }]}>
                                    <Text style={{ color: colors.textSecondary, fontWeight: '800', fontSize: 13 }}>Reset</Text>
                                </TouchableOpacity>
                            )}
                            <TouchableOpacity onPress={() => { if (level !== 'All' || person !== 'All') setListOpen(true); setFiltersOpen(false); }} activeOpacity={0.85}
                                style={[styles.doneBtn, { backgroundColor: colors.primary }]}>
                                <Text style={styles.doneText}>Show results</Text>
                            </TouchableOpacity>
                        </View>
                    </ScrollView>
                </View>
            </Modal>
        </View>
    );
}

/** One customer: how much is at risk, a level bar, and what crosses the line next. Tap to open. */
function CustomerCard({ c, colors, theme, onPress }: {
    c: CustomerSummary; colors: typeof Colors.light; theme: 'light' | 'dark'; onPress: () => void;
}) {
    const worst = c.count.Critical > 0 ? 'Critical' : c.count.Warning > 0 ? 'Warning' : 'Lost';
    const tone = toneFor(theme, levelOf(worst).hex);
    return (
        <Pressable onPress={onPress} accessibilityRole="button"
            style={[styles.card, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.cardTop}>
                <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.cardName, { color: colors.text }]} numberOfLines={1}>{c.customer}</Text>
                    <Text style={[styles.cardMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                        {c.rows.length} invoice{c.rows.length === 1 ? '' : 's'} · {c.executives.join(', ')}
                    </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[styles.cardAmount, { color: tone }]} numberOfLines={1}>{money(c.atRisk)}</Text>
                    <Text style={[styles.cardMeta, { color: colors.textSecondary }]}>incentive</Text>
                </View>
            </View>
            <LevelBar parts={c.count} theme={theme} colors={colors} />
            <View style={styles.cardBottom}>
                <Text style={[styles.cardCounts, { color: colors.textSecondary }]} numberOfLines={1}>
                    {ORDER.filter(k => c.count[k] > 0).map(k => `${c.count[k]} ${levelOf(k).label}`).join(' · ')}
                </Text>
                <Text style={[styles.cardNext, { color: c.next ? tone : colors.textSecondary }]} numberOfLines={1}>
                    {c.next ? `Next: ${daysLeftText(c.next.days_remaining)}` : 'All closed'}
                </Text>
                <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
            </View>
        </Pressable>
    );
}

/** One choice on the Filters page. */
function ChoiceRow({ label, on, onPress, colors }: { label: string; on: boolean; onPress: () => void; colors: typeof Colors.light }) {
    return (
        <TouchableOpacity onPress={onPress} activeOpacity={0.7} accessibilityRole="button"
            style={[styles.option, { borderTopColor: colors.border }]}>
            <Text style={[styles.optionText, { color: colors.text, fontWeight: on ? '800' : '600' }]} numberOfLines={1}>{label}</Text>
            {on && <Ionicons name="checkmark" size={20} color={colors.primary} />}
        </TouchableOpacity>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    list: { paddingHorizontal: 16, paddingBottom: 60 },
    controls: { paddingTop: 12, paddingBottom: 4, gap: 10 },
    search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: Radius.md, paddingHorizontal: 12, height: 44 },
    searchInput: { flex: 1, fontSize: 14, fontWeight: '600', paddingVertical: 0 },
    soon: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1.5, borderRadius: Radius.md, paddingVertical: 10, paddingHorizontal: 12 },
    stage: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: Radius.lg, paddingVertical: 14, paddingRight: 14, paddingLeft: 0, marginBottom: 10, overflow: 'hidden' },
    stageBar: { width: 5, alignSelf: 'stretch', borderTopRightRadius: 3, borderBottomRightRadius: 3 },
    stageName: { fontSize: 15, fontWeight: '800' },
    stageSub: { fontSize: 11.5, fontWeight: '600', marginTop: 2 },
    stageAmount: { fontSize: 17, fontWeight: '800' },
    hero: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: Radius.lg, paddingVertical: 12, paddingHorizontal: 14 },
    heroIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
    heroTitle: { fontSize: 15.5, fontWeight: '800' },
    heroSub: { fontSize: 12, fontWeight: '600', marginTop: 2 },
    soonTitle: { fontSize: 13.5, fontWeight: '800' },
    soonSub: { fontSize: 11.5, fontWeight: '600', marginTop: 1 },
    views: { flexDirection: 'row', borderRadius: Radius.md, padding: 4, gap: 4 },
    viewBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: Radius.sm, paddingVertical: 9 },
    viewText: { fontSize: 13, fontWeight: '800' },
    segment: { flexDirection: 'row', gap: 8 },
    segBtn: { flex: 1, alignItems: 'center', gap: 2, borderWidth: 1, borderRadius: Radius.md, paddingVertical: 8, paddingHorizontal: 4 },
    segTop: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    segLabel: { fontSize: 12.5, fontWeight: '800', flexShrink: 1 },
    segCount: { fontSize: 15, fontWeight: '800' },
    dot: { width: 8, height: 8, borderRadius: 4 },
    filterBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: Radius.md, paddingVertical: 11, paddingHorizontal: 12 },
    filterText: { flex: 1, fontSize: 13, fontWeight: '700' },
    filterBody: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 60 },
    filterHead: { fontSize: 12, fontWeight: '800', letterSpacing: 0.4, textTransform: 'uppercase', marginTop: 18, marginBottom: 8 },
    filterActions: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 24 },
    doneBtn: { flex: 1, alignItems: 'center', borderRadius: Radius.md, paddingVertical: 13 },
    doneText: { color: '#FFF', fontSize: 14, fontWeight: '800' },
    section: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 14, paddingBottom: 8 },
    sectionTitle: { fontSize: 14, fontWeight: '800' },
    sectionSub: { fontSize: 11.5, fontWeight: '600', marginTop: 1 },
    sectionTotal: { fontSize: 14, fontWeight: '800' },
    card: { borderWidth: 1, borderRadius: Radius.lg, padding: 14, gap: 10, marginTop: 10 },
    cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    cardName: { fontSize: 14.5, fontWeight: '800' },
    cardMeta: { fontSize: 11.5, fontWeight: '600', marginTop: 2 },
    cardAmount: { fontSize: 17, fontWeight: '800' },
    cardBottom: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    cardCounts: { flex: 1, fontSize: 12, fontWeight: '700' },
    cardNext: { fontSize: 12, fontWeight: '800', maxWidth: '50%' },
    notice: { margin: 16, borderWidth: 1, borderRadius: Radius.lg, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
    noticeText: { flex: 1, fontSize: 13, fontWeight: '600' },
    empty: { alignItems: 'center', gap: 10, paddingTop: 50 },
    emptyText: { fontSize: 14, fontWeight: '600', textAlign: 'center' },
    clearBtn: { borderWidth: 1, borderRadius: Radius.pill, paddingVertical: 8, paddingHorizontal: 18, marginTop: 4 },
    footer: { textAlign: 'center', fontSize: 11.5, fontWeight: '600', paddingTop: 8 },
    option: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, borderTopWidth: StyleSheet.hairlineWidth },
    optionText: { flex: 1, fontSize: 14.5 },
});
