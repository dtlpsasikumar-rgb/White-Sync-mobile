/**
 * Incentive Risk -- unpaid invoices where the sales incentive is slipping away, the same table
 * as ERPNext's Sales Analytics > Incentive Risk. Everyone sees every row (it is the team's
 * incentive, not one customer's money).
 *
 * Worded and coloured softly and positively: what can still be saved leads, what has been earned
 * comes next, and what was missed is last and muted. Only the words and colours are soft -- the
 * level keys (Warning / Critical / Lost) and every figure are the server's own.
 *
 * Two-step flow:
 *   1. Small dashboard (first page): headline KPIs, Plan ahead slider, saveable mix bar,
 *      7-day urgent callout, 2x2 stage grid, and quick-jump buttons to the list.
 *   2. Drill-down list (next page): search, Invoices/Customers toggle, stage chips, filters
 *      (sort & executive), and expandable invoice / customer cards.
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
    Platform,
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
import DateTimePicker from '@react-native-community/datetimepicker';

import { Ahead, LookAheadBar, aheadLabel } from '@/components/credit/LookAheadBar';
import {
    CustomerSummary, GainRow, LevelBar, ORDER, RiskRow, byCustomer, daysLeftText, invoiceCount, levelOf, money, summarise,
} from '@/components/credit/IncentiveRiskParts';
import { monthLabel, useMonthlyEarned } from '@/components/credit/monthlyEarned';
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
const OUTSTANDING_RED = '#FF6B6B';

type Sort = 'soonest' | 'biggest';
const SORTS: { key: Sort; label: string }[] = [
    { key: 'soonest', label: 'Closing soonest' },
    { key: 'biggest', label: 'Biggest incentive' },
];

type View_ = 'invoices' | 'customers';

const toIsoDate = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
};

const shiftDays = (iso: string, delta: number) => {
    const d = new Date(`${iso}T00:00:00`);
    d.setDate(d.getDate() + delta);
    return toIsoDate(d);
};

const inDateRange = (iso: string | null | undefined, from: string | null, to: string | null) => {
    if (!from && !to) return true;
    if (!iso) return false;
    if (from && iso < from) return false;
    if (to && iso > to) return false;
    return true;
};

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
    const [dateModalOpen, setDateModalOpen] = useState(false);
    const [fromDate, setFromDate] = useState<string | null>(null);
    const [toDate, setToDate] = useState<string | null>(null);
    const [draftFrom, setDraftFrom] = useState<string>('');
    const [draftTo, setDraftTo] = useState<string>('');
    const [picking, setPicking] = useState<'from' | 'to' | null>(null);
    const [selectedInvoices, setSelectedInvoices] = useState<string[]>([]);
    const toggleInvoice = (inv: string) =>
        setSelectedInvoices(prev => (prev.includes(inv) ? prev.filter(x => x !== inv) : [...prev, inv]));
    const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
    const [invoicePickQuery, setInvoicePickQuery] = useState('');
    // Page 1 = small dashboard; Page 2 = drill-down list.
    const [listOpen, setListOpen] = useState(false);
    const [focusSearch, setFocusSearch] = useState(false);
    // The look-ahead bar: 0 = today, 30 / 60 = the same rule worked out for then, nothing paid.
    const [ahead, setAhead] = useState<Ahead>(0);
    const [aheadBusy, setAheadBusy] = useState(false);
    const aheadSeq = useRef(0);
    // The invoices flagged today: Plan ahead keeps to these (or to the ticked ones), so moving the bar
    // changes their stage and days, not how many invoices are shown.
    const [todayInvoices, setTodayInvoices] = useState<Set<string> | null>(null);

    const load = useCallback(async (fresh = false) => {
        const seq = ++aheadSeq.current;
        const r = await loadIncentiveRisk(fresh, ahead);
        if (seq !== aheadSeq.current) return;
        setLoading(false);
        setRefreshing(false);
        setAheadBusy(false);
        if (!r.ok) { setError(r.error); return; }
        setError(null);
        setData(r.data);
        if (!ahead) { setTodayInvoices(new Set(r.data.rows.map(x => x.invoice))); }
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
        if (seq !== gainSeq.current) return;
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

    // Earned, month by month: the Earned card shows this month and the list under it the rest.
    const earnedMonths = useMonthlyEarned(data ? `${data.gained_invoices ?? 0}|${data.value_gained ?? 0}` : '', person);
    const thisMonth = (data?.as_of ?? '').slice(0, 7);
    const earnedThisMonth = earnedMonths?.find(m => m.key === thisMonth);

    // Everything but the level filter and the "soon" shortcut, so their counts stay honest.
    const refAsOf = data?.as_of ?? toIsoDate(new Date());
    const dateFilteredRows = useMemo(() => (data?.rows ?? []).filter(r =>
        (person === 'All' || r.salesperson === person)
        && inDateRange(shiftDays(refAsOf, -r.days_elapsed), fromDate, toDate)
        && !(ahead > 0 && selectedInvoices.length === 0 && todayInvoices && !todayInvoices.has(r.invoice))),
        [data, person, refAsOf, fromDate, toDate, ahead, selectedInvoices, todayInvoices]);

    const invoiceOptions = useMemo(() => {
        const map = new Map<string, { invoice: string; customer: string; amount: number; risk_level: RiskLevel; days_remaining: number }>();
        for (const r of dateFilteredRows) {
            const cur = map.get(r.invoice);
            if (!cur) {
                map.set(r.invoice, { invoice: r.invoice, customer: r.customer, amount: r.incentive_at_risk, risk_level: r.risk_level, days_remaining: r.days_remaining });
            } else {
                cur.amount += r.incentive_at_risk;
                if (r.days_remaining < cur.days_remaining) {
                    cur.days_remaining = r.days_remaining;
                    cur.risk_level = r.risk_level;
                }
            }
        }
        const q = invoicePickQuery.trim().toLowerCase();
        return [...map.values()]
            .filter(o => !q || o.invoice.toLowerCase().includes(q) || o.customer.toLowerCase().includes(q))
            .sort((a, b) => a.days_remaining - b.days_remaining);
    }, [dateFilteredRows, invoicePickQuery]);

    const base = useMemo(() => {
        const q = query.trim().toLowerCase();
        return dateFilteredRows.filter(r =>
            (selectedInvoices.length === 0 || selectedInvoices.includes(r.invoice))
            && (!q || r.invoice.toLowerCase().includes(q) || r.customer.toLowerCase().includes(q)));
    }, [dateFilteredRows, query, selectedInvoices]);

    const shownGains = useMemo(
        () => gains.filter(g =>
            (selectedInvoices.length === 0 || selectedInvoices.includes(g.invoice))
            && inDateRange(g.invoice_date ?? g.paid_on, fromDate, toDate)),
        [gains, selectedInvoices, fromDate, toDate],
    );

    const isSoon = (r: IncentiveRiskRow) => r.risk_level !== 'Lost' && r.days_remaining >= 0 && r.days_remaining <= SOON_DAYS;
    const soonRows = base.filter(isSoon);
    const soonInvoices = invoiceCount(soonRows);
    const soonTotal = soonRows.reduce((s, r) => s + r.incentive_at_risk, 0);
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

    const allCustomersCount = useMemo(() => byCustomer(base).length, [base]);

    // Dashboard-wide totals (from base) vs active list totals (from shown).
    const baseLostRows = base.filter(r => r.risk_level === 'Lost');
    const baseLostInvoices = invoiceCount(baseLostRows);
    const baseValueLost = baseLostRows.reduce((s, r) => s + r.incentive_at_risk, 0);
    const baseSaveableRows = base.filter(r => r.risk_level !== 'Lost');
    const baseSaveInvoices = invoiceCount(baseSaveableRows);
    const baseValueSaveable = baseSaveableRows.reduce((s, r) => s + r.incentive_at_risk, 0);
    // Unpaid invoice value behind the flagged invoices (not the incentive): what customers still owe on them.
    const baseOutstanding = base.reduce((s, r) => s + r.sales, 0);

    const baseLevelCounts: Record<RiskLevel, number> = {
        Critical: countLevel('Critical'),
        Warning: countLevel('Warning'),
        Lost: baseLostInvoices,
    };

    const valueSaveable = shown.filter(r => r.risk_level !== 'Lost').reduce((s, r) => s + r.incentive_at_risk, 0);
    const shownLostRows = shown.filter(r => r.risk_level === 'Lost');
    const shownLostInvoices = invoiceCount(shownLostRows);
    const shownLostTotal = shownLostRows.reduce((s, r) => s + r.incentive_at_risk, 0);
    const valueGained = gainPage?.value_gained ?? data?.value_gained ?? 0;
    const gainInvoices = gainPage?.invoices ?? data?.gained_invoices ?? 0;
    const dateActive = !!(fromDate || toDate);
    const filtering = !!query || level !== 'All' || person !== 'All' || soon || dateActive || selectedInvoices.length > 0;
    const hasExtraFilters = person !== 'All' || sort !== 'soonest';
    const zeroOut = data?.zero_left_out ?? 0;
    // A salesperson sees only their own sales-executive share; everyone else the whole slab.
    const seOnly = data?.amount_basis === 'se' || gainPage?.amount_basis === 'se';

    const actTone = toneFor(theme, levelOf('Critical').hex);
    const earnTone = toneFor(theme, GAIN_LEVEL.hex);
    // Nothing left to save but some value already missed: show it as a minus instead of "nothing at risk".
    const allMissed = baseValueSaveable <= 0 && baseValueLost > 0;
    const summaryTone = allMissed ? toneFor(theme, levelOf('Lost').hex) : earnTone;

    const levelName = level === 'All' ? '' : level === 'Gain' ? GAIN_LEVEL.label : levelOf(level).label;

    // The five sections along the top. Overview and Invoices are the dashboard and the list;
    // Team, AI Predictions and Alerts open their own page in place of them.
    type Section = 'overview' | 'invoices' | 'team' | 'predict' | 'alerts';
    const [extra, setExtra] = useState<'team' | 'predict' | 'alerts' | null>(null);
    const section: Section = extra ?? (listOpen ? 'invoices' : 'overview');
    const SECTIONS: { key: Section; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
        { key: 'overview', label: 'Overview', icon: 'grid-outline' },
        { key: 'invoices', label: 'Invoices', icon: 'document-text-outline' },
        { key: 'team', label: 'Salesperson / Team', icon: 'people-outline' },
        { key: 'predict', label: 'AI Predictions', icon: 'sparkles-outline' },
        { key: 'alerts', label: 'Alerts', icon: 'notifications-outline' },
    ];
    const pickSection = (k: Section) => {
        setExtra(k === 'team' || k === 'predict' || k === 'alerts' ? k : null);
        if (k === 'overview') closeList();
        if (k === 'invoices') { setLevel('All'); setView('invoices'); setListOpen(true); }
    };
    // One card per salesperson: what they can still earn and what was missed.
    const teamCards = useMemo(() => {
        const by = new Map<string, IncentiveRiskRow[]>();
        for (const x of base) by.set(x.salesperson || 'Unassigned', [...(by.get(x.salesperson || 'Unassigned') ?? []), x]);
        return [...by.entries()].map(([name, list]) => summarise(name, list))
            .sort((a, b) => (b.atRisk - b.atRiskBy.Lost) - (a.atRisk - a.atRiskBy.Lost));
    }, [base]);

    // Navigation between Page 1 (dashboard) and Page 2 (drill-down list).
    const closeList = useCallback(() => {
        setListOpen(false);
        setFocusSearch(false);
        setQuery('');
        setSoon(false);
        setLevel('All');
        setView('invoices');
        setSelectedInvoices([]);
    }, []);

    const openStage = (k: RiskLevel | 'Gain' | 'All') => {
        setSoon(false);
        setLevel(k);
        if (k === 'Gain') setView('invoices');
        setListOpen(true);
    };

    const openSoon = () => {
        setLevel('All');
        setView('invoices');
        setSoon(true);
        setListOpen(true);
    };

    const openCustomers = () => {
        setSoon(false);
        if (level === 'Gain') setLevel('All');
        setView('customers');
        setListOpen(true);
    };

    const openSearch = () => {
        setSoon(false);
        setLevel('All');
        setView('invoices');
        setFocusSearch(true);
        setListOpen(true);
    };

    const goBack = () => {
        if (extra) { setExtra(null); return; }
        if (listOpen) { closeList(); return; }
        if (router.canGoBack()) router.back(); else router.replace('/home' as any);
    };

    useEffect(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            if (invoiceModalOpen) { setInvoiceModalOpen(false); return true; }
            if (dateModalOpen) { setDateModalOpen(false); return true; }
            if (filtersOpen) { setFiltersOpen(false); return true; }
            if (extra) { setExtra(null); return true; }
            if (listOpen) { closeList(); return true; }
            return false;
        });
        return () => sub.remove();
    }, [invoiceModalOpen, dateModalOpen, filtersOpen, listOpen, closeList, extra]);

    const clear = () => { setQuery(''); setLevel('All'); setPerson('All'); setSoon(false); setFromDate(null); setToDate(null); setSelectedInvoices([]); };
    const openCustomer = (name: string) =>
        router.push({ pathname: '/credit-control/incentive-risk-customer', params: { customer: name } } as any);

    const openDateModal = () => {
        setDraftFrom(fromDate ?? shiftDays(refAsOf, -30));
        setDraftTo(toDate ?? refAsOf);
        setPicking(null);
        setDateModalOpen(true);
    };

    const applyDatePreset = (from: string | null, to: string | null) => {
        setFromDate(from);
        setToDate(to);
        setPicking(null);
        setDateModalOpen(false);
    };

    const dateLabel = fromDate && toDate
        ? `${dmy(fromDate)} – ${dmy(toDate)}`
        : fromDate
            ? `From ${dmy(fromDate)}`
            : toDate
                ? `Up to ${dmy(toDate)}`
                : 'All dates';

    // ─────────────────────────── Page 2 header & controls ───────────────────────────

    const listTitle = soon
        ? 'Closing in 7 days'
        : level !== 'All'
            ? levelName
            : view === 'customers'
                ? 'By customer'
                : 'All invoices';

    const aheadNote = projected && data?.projected_for ? `Ahead ${aheadLabel(ahead)} · ` : '';
    const listSubtitle = gainOn
        ? `${gainInvoices} paid in time · ${money(valueGained)} earned`
        : view === 'customers'
            ? `${aheadNote}${customers.length} ${customers.length === 1 ? 'customer' : 'customers'} · ${money(valueSaveable)} can still earn`
            : level === 'Lost'
                ? `${aheadNote}${shownLostInvoices} missed ${shownLostInvoices === 1 ? 'invoice' : 'invoices'} · ${money(shownLostTotal)}`
                : `${aheadNote}${invoiceCount(shown)} ${invoiceCount(shown) === 1 ? 'invoice' : 'invoices'} · ${money(valueSaveable)} can still earn`;

    const stageTabs: { key: RiskLevel | 'Gain' | 'All'; label: string; hex: string; count: number | string }[] = [
        { key: 'All', label: 'All', hex: '', count: invoiceCount(base) },
        { key: 'Critical', label: levelOf('Critical').label, hex: levelOf('Critical').hex, count: countLevel('Critical') },
        { key: 'Warning', label: levelOf('Warning').label, hex: levelOf('Warning').hex, count: countLevel('Warning') },
        { key: 'Gain', label: GAIN_LEVEL.label, hex: GAIN_LEVEL.hex, count: gainOn ? gainInvoices : (query || person !== 'All' ? '–' : (data?.gained_invoices ?? 0)) },
        { key: 'Lost', label: levelOf('Lost').label, hex: levelOf('Lost').hex, count: countLevel('Lost') },
    ];

    const listControls = (
        <View style={styles.listControls}>
            <View style={[styles.search, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Ionicons name="search" size={18} color={colors.textSecondary} />
                <TextInput
                    autoFocus={focusSearch}
                    style={[styles.searchInput, { color: colors.text }]}
                    value={query}
                    onChangeText={setQuery}
                    placeholder="Search invoice or customer"
                    placeholderTextColor={colors.placeholder}
                    autoCorrect={false}
                />
                {!!query && (
                    <TouchableOpacity onPress={() => setQuery('')} hitSlop={8}>
                        <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
                    </TouchableOpacity>
                )}
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
                {!gainOn && !ahead && soonRows.length > 0 && (
                    <TouchableOpacity
                        activeOpacity={0.85}
                        onPress={() => setSoon(v => !v)}
                        style={[
                            styles.chip,
                            soon
                                ? { backgroundColor: colors.ink, borderColor: colors.ink }
                                : { backgroundColor: colors.surface, borderColor: actTone },
                        ]}
                    >
                        <Ionicons name="time-outline" size={14} color={soon ? '#F2B134' : actTone} />
                        <Text style={[styles.chipText, { color: soon ? '#FFF' : actTone }]}>
                            ≤ {SOON_DAYS}d ({soonInvoices})
                        </Text>
                    </TouchableOpacity>
                )}

                {stageTabs.map(t => {
                    const on = !soon && level === t.key;
                    const tone = t.hex ? toneFor(theme, t.hex) : colors.primary;
                    return (
                        <TouchableOpacity
                            key={t.key}
                            activeOpacity={0.85}
                            onPress={() => {
                                setSoon(false);
                                setLevel(t.key);
                                if (t.key === 'Gain') setView('invoices');
                            }}
                            style={[
                                styles.chip,
                                on
                                    ? { backgroundColor: colors.ink, borderColor: colors.ink }
                                    : { backgroundColor: colors.surface, borderColor: colors.border },
                            ]}
                        >
                            {!!t.hex && <View style={[styles.dot, { backgroundColor: tone }]} />}
                            <Text style={[styles.chipText, { color: on ? '#FFF' : colors.text }]}>
                                {t.label} · {t.count}
                            </Text>
                        </TouchableOpacity>
                    );
                })}
            </ScrollView>

            {hasExtraFilters && (
                <View style={styles.activeStrip}>
                    <TouchableOpacity onPress={() => setFiltersOpen(true)} activeOpacity={0.8}
                        style={[styles.activePill, { backgroundColor: colors.primarySoft }]}>
                        <Ionicons name="options-outline" size={13} color={colors.primary} />
                        <Text style={[styles.activePillText, { color: colors.primary }]} numberOfLines={1}>
                            {[
                                person !== 'All' ? person : '',
                                sort !== 'soonest' ? SORTS.find(x => x.key === sort)?.label : '',
                            ].filter(Boolean).join(' · ')}
                        </Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => { setPerson('All'); setSort('soonest'); }} hitSlop={8}>
                        <Text style={[styles.resetLink, { color: colors.textSecondary }]}>Reset</Text>
                    </TouchableOpacity>
                </View>
            )}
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
            Heads-up from 60 days of credit, Act now from 75, Missed from 90 · Earned = paid in time{seOnly ? ' · amounts are your sales-executive share' : ''} · {projected && data.projected_for ? `worked out for ${dmy(data.projected_for)}, nothing paid until then` : `as of ${dmy(data.as_of)}`} · from ERPNext
            {zeroOut > 0 ? `\n${zeroOut} flagged lines worth ₹0 are left out.` : ''}
        </Text>
    ) : undefined;

    const refresh = (
        <RefreshControl refreshing={refreshing} tintColor={colors.primary}
            onRefresh={() => { setRefreshing(true); load(true); if (gainOn) fetchGains(0); }} />
    );

    // ─────────────────────────── Page 1: Small Dashboard ───────────────────────────

    const dashboardCards = [RISK_LEVELS[1], RISK_LEVELS[2], GAIN_LEVEL, RISK_LEVELS[0]];

    return (
        <View style={[styles.container, { backgroundColor: colors.background }]}>
            {!listOpen ? (
                <ScreenHeader
                    title="Incentive earnings"
                    subtitle={projected && data?.projected_for
                        ? `Planning for ${dmy(data.projected_for)} (${aheadLabel(ahead)} from now)`
                        : data
                            ? `Since ${dmy(data.from_date)} · ${data.scope === 'mine' ? 'your invoices' : data.scope === 'team' ? "your team's" : "everyone's"}`
                            : 'Keep your incentive safe'}
                    align="left"
                    onBack={goBack}
                    right={(
                        <View style={styles.headerActions}>
                            <TouchableOpacity onPress={() => { setInvoicePickQuery(''); setInvoiceModalOpen(true); }} activeOpacity={0.8} style={styles.headerFilterBtn} accessibilityLabel="Select invoice">
                                <Ionicons name="document-text-outline" size={19} color="#FFF" />
                                {selectedInvoices.length > 0 && <View style={[styles.headerBadge, { backgroundColor: colors.primary }]} />}
                            </TouchableOpacity>
                            <TouchableOpacity onPress={openDateModal} activeOpacity={0.8} style={styles.headerFilterBtn} accessibilityLabel="Filter by date">
                                <Ionicons name="calendar-outline" size={19} color="#FFF" />
                                {dateActive && <View style={[styles.headerBadge, { backgroundColor: colors.primary }]} />}
                            </TouchableOpacity>
                            <TouchableOpacity onPress={openSearch} activeOpacity={0.8} style={styles.headerFilterBtn} accessibilityLabel="Search invoices">
                                <Ionicons name="search" size={19} color="#FFF" />
                            </TouchableOpacity>
                        </View>
                    )}
                >
                    <BandStats items={[
                        { label: 'Can still earn', value: data ? money(baseValueSaveable) : '—', color: SOFT_MINT, flex: 1.45, onPress: () => openStage('All') },
                        { label: 'Outstanding', value: data ? money(baseOutstanding) : '—', color: OUTSTANDING_RED, flex: 1.2, onPress: () => openStage('All') },
                        { label: `Missed · ${baseLostInvoices}`, value: data ? money(baseValueLost) : '—', color: SOFT_ROSE, flex: 1.2, onPress: () => openStage('Lost') },
                    ]} />
                </ScreenHeader>
            ) : (
                <ScreenHeader
                    title={listTitle}
                    subtitle={listSubtitle}
                    align="left"
                    onBack={goBack}
                    right={(
                        <View style={styles.headerActions}>
                            <TouchableOpacity onPress={openDateModal} activeOpacity={0.8} style={styles.headerFilterBtn} accessibilityLabel="Filter by date">
                                <Ionicons name="calendar-outline" size={19} color="#FFF" />
                                {dateActive && <View style={[styles.headerBadge, { backgroundColor: colors.primary }]} />}
                            </TouchableOpacity>
                            <TouchableOpacity onPress={() => setFiltersOpen(true)} activeOpacity={0.8} style={styles.headerFilterBtn} accessibilityLabel="More filters">
                                <Ionicons name="options-outline" size={19} color="#FFF" />
                                {hasExtraFilters && <View style={[styles.headerBadge, { backgroundColor: colors.primary }]} />}
                            </TouchableOpacity>
                        </View>
                    )}
                >
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.bandSwitchRow}>
                        <TouchableOpacity
                            activeOpacity={0.8}
                            onPress={() => { if (gainOn) setLevel('All'); setView('invoices'); }}
                            style={[styles.bandSwitchBtn, !gainOn && view === 'invoices' && styles.bandSwitchBtnOn]}
                        >
                            <Ionicons name="document-text-outline" size={14} color={!gainOn && view === 'invoices' ? '#FFF' : '#E9DFCF'} />
                            <Text style={[styles.bandSwitchText, !gainOn && view === 'invoices' && { color: '#FFF' }]}>
                                Invoices ({invoiceCount(shown)})
                            </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            activeOpacity={0.8}
                            onPress={() => { if (gainOn) setLevel('All'); setView('customers'); }}
                            style={[styles.bandSwitchBtn, !gainOn && view === 'customers' && styles.bandSwitchBtnOn]}
                        >
                            <Ionicons name="people-outline" size={14} color={!gainOn && view === 'customers' ? '#FFF' : '#E9DFCF'} />
                            <Text style={[styles.bandSwitchText, !gainOn && view === 'customers' && { color: '#FFF' }]}>
                                Customers ({customers.length})
                            </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            activeOpacity={0.8}
                            onPress={() => { setSoon(false); setLevel('Gain'); setView('invoices'); }}
                            style={[styles.bandSwitchBtn, gainOn && styles.bandSwitchBtnOn]}
                        >
                            <Ionicons name="checkmark-circle-outline" size={14} color={gainOn ? SOFT_MINT : '#E9DFCF'} />
                            <Text style={[styles.bandSwitchText, gainOn && { color: '#FFF' }]}>
                                Earned ({gainInvoices})
                            </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            activeOpacity={0.8}
                            onPress={() => { setInvoicePickQuery(''); setInvoiceModalOpen(true); }}
                            style={[styles.bandSwitchBtn, selectedInvoices.length > 0 && styles.bandSwitchBtnOn]}
                        >
                            <Ionicons name="receipt-outline" size={14} color={selectedInvoices.length > 0 ? SOFT_MINT : '#E9DFCF'} />
                            <Text style={[styles.bandSwitchText, selectedInvoices.length > 0 && { color: '#FFF' }]} numberOfLines={1}>
                                {selectedInvoices.length === 0 ? 'Select invoices' : selectedInvoices.length === 1 ? selectedInvoices[0] : `${selectedInvoices.length} invoices`}
                            </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            activeOpacity={0.8}
                            onPress={openDateModal}
                            style={[styles.bandSwitchBtn, dateActive && styles.bandSwitchBtnOn]}
                        >
                            <Ionicons name="calendar-outline" size={14} color={dateActive ? SOFT_MINT : '#E9DFCF'} />
                            <Text style={[styles.bandSwitchText, dateActive && { color: '#FFF' }]}>
                                {dateLabel}
                            </Text>
                        </TouchableOpacity>
                    </ScrollView>
                </ScreenHeader>
            )}

            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[styles.tabBar, { borderBottomColor: colors.border }]}
                contentContainerStyle={styles.tabBarRow}>
                {SECTIONS.map(t => {
                    const on = section === t.key;
                    return (
                        <TouchableOpacity key={t.key} onPress={() => pickSection(t.key)} activeOpacity={0.8} accessibilityRole="tab"
                            accessibilityState={{ selected: on }}
                            style={[styles.tabBtn, on && { borderBottomColor: colors.primary }]}>
                            <Ionicons name={t.icon} size={15} color={on ? colors.primary : colors.textSecondary} />
                            <Text style={[styles.tabText, { color: on ? colors.primary : colors.textSecondary }]}>{t.label}</Text>
                        </TouchableOpacity>
                    );
                })}
            </ScrollView>

            {extra === 'team' ? (
                <ScrollView contentContainerStyle={styles.list}>
                    <Text style={[styles.pageHead, { color: colors.textSecondary }]}>
                        {data?.scope === 'team' ? "Your team" : data?.scope === 'mine' ? 'You' : 'Every salesperson'} · what each can still earn
                    </Text>
                    {teamCards.length === 0 ? (
                        <Text style={[styles.rangeNote, { color: colors.textSecondary }]}>No invoices to show.</Text>
                    ) : teamCards.map(c => (
                        <TouchableOpacity key={c.customer} activeOpacity={0.85} accessibilityRole="button"
                            onPress={() => { setPerson(c.customer); setExtra(null); setLevel('All'); setView('invoices'); setListOpen(true); }}
                            style={[styles.pageCard, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border, flexDirection: 'column', alignItems: 'stretch', paddingLeft: 14, gap: 8 }]}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                                <View style={{ flex: 1, minWidth: 0 }}>
                                    <Text style={[styles.pageName, { color: colors.text }]} numberOfLines={1}>{c.customer}</Text>
                                    <Text style={[styles.pageSub, { color: colors.textSecondary }]} numberOfLines={1}>
                                        {invoiceCount(c.rows)} {invoiceCount(c.rows) === 1 ? 'invoice' : 'invoices'}
                                    </Text>
                                </View>
                                <View style={{ alignItems: 'flex-end' }}>
                                    <Text style={[styles.pageAmount, { color: earnTone }]}>{money(c.atRisk - c.atRiskBy.Lost)}</Text>
                                    <Text style={[styles.pageSub, { color: colors.textSecondary }]}>can still earn · {money(c.atRiskBy.Lost)} missed</Text>
                                </View>
                                <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
                            </View>
                            <LevelBar parts={c.count} theme={theme} colors={colors} />
                        </TouchableOpacity>
                    ))}
                </ScrollView>
            ) : extra === 'predict' ? (
                <ScrollView contentContainerStyle={styles.list}>
                    <View style={[styles.pageCard, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border, flexDirection: 'column', alignItems: 'stretch', paddingLeft: 16, gap: 10 }]}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                            <Ionicons name="sparkles" size={20} color={colors.primary} />
                            <Text style={[styles.pageName, { color: colors.text }]}>AI Predictions</Text>
                            <View style={[styles.rangeChip, { marginTop: 0, paddingVertical: 3, borderColor: colors.border }]}>
                                <Text style={[styles.rangeChipText, { color: colors.textSecondary }]}>Not switched on</Text>
                            </View>
                        </View>
                        {['Expected payment timeframe', 'Chance of an invoice being missed', 'Future incentive exposure'].map(t => (
                            <View key={t} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                                <Ionicons name="ellipse" size={6} color={colors.textSecondary} />
                                <Text style={[styles.pageSub, { color: colors.text, marginTop: 0 }]}>{t}</Text>
                            </View>
                        ))}
                        <Text style={[styles.rangeNote, { color: colors.textSecondary, marginTop: 4 }]}>
                            Nothing is shown here yet. These will appear only after they have been tested against real payment history, so no made-up percentages are shown.
                        </Text>
                    </View>
                </ScrollView>
            ) : extra === 'alerts' ? (
                <ScrollView contentContainerStyle={styles.list}>
                    <View style={[styles.pageCard, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border, flexDirection: 'column', alignItems: 'stretch', paddingLeft: 16, gap: 10 }]}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                            <Ionicons name="notifications" size={20} color={colors.primary} />
                            <Text style={[styles.pageName, { color: colors.text }]}>Alerts</Text>
                            <View style={[styles.rangeChip, { marginTop: 0, paddingVertical: 3, borderColor: colors.border }]}>
                                <Text style={[styles.rangeChipText, { color: colors.textSecondary }]}>Switched off</Text>
                            </View>
                        </View>
                        {['Notifications for invoices moving to a new stage', 'Alerts for invoices close to being missed', 'Reminder drafts for the customer'].map(t => (
                            <View key={t} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                                <Ionicons name="ellipse" size={6} color={colors.textSecondary} />
                                <Text style={[styles.pageSub, { color: colors.text, marginTop: 0 }]}>{t}</Text>
                            </View>
                        ))}
                        <Text style={[styles.rangeNote, { color: colors.textSecondary, marginTop: 4 }]}>
                            Alerts stay off until they are approved. Nothing is sent to anyone from this screen.
                        </Text>
                    </View>
                </ScrollView>
            ) : null}

            {extra ? null : error ? (
                <View style={[styles.notice, { backgroundColor: colors.surface, borderColor: colors.danger }]}>
                    <Ionicons name="alert-circle-outline" size={22} color={colors.danger} />
                    <Text style={[styles.noticeText, { color: colors.text }]}>{error}</Text>
                    <TouchableOpacity onPress={() => { setLoading(true); load(); }}>
                        <Text style={{ color: colors.primary, fontWeight: '800' }}>Retry</Text>
                    </TouchableOpacity>
                </View>
            ) : loading && !data ? (
                <ActivityIndicator style={{ marginTop: 40 }} size="large" color={colors.primary} />
            ) : !listOpen ? (
                <ScrollView contentContainerStyle={styles.dashBody} keyboardShouldPersistTaps="handled" refreshControl={refresh}>
                    {dateActive && (
                        <View style={styles.activeStrip}>
                            <TouchableOpacity onPress={openDateModal} activeOpacity={0.8}
                                style={[styles.activePill, { backgroundColor: colors.primarySoft }]}>
                                <Ionicons name="calendar-outline" size={13} color={colors.primary} />
                                <Text style={[styles.activePillText, { color: colors.primary }]} numberOfLines={1}>
                                    {dateLabel}
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity onPress={() => { setFromDate(null); setToDate(null); }} hitSlop={8}>
                                <Text style={[styles.resetLink, { color: colors.textSecondary }]}>Clear date</Text>
                            </TouchableOpacity>
                        </View>
                    )}
                    <LookAheadBar
                        value={ahead}
                        onChange={moveAhead}
                        busy={aheadBusy}
                        theme={theme}
                        colors={colors}
                        selectedInvoices={selectedInvoices}
                        onSelectInvoice={() => { setInvoicePickQuery(''); setInvoiceModalOpen(true); }}
                        onClearInvoice={() => setSelectedInvoices([])}
                    />
                    {projected && (
                        <Text style={[styles.rangeNote, { color: colors.textSecondary }]}>
                            {selectedInvoices.length > 0
                                ? `Showing your ${selectedInvoices.length} selected ${selectedInvoices.length === 1 ? 'invoice' : 'invoices'} on that day.`
                                : 'Showing the invoices flagged today on that day, so the count stays the same as you move the bar.'}
                        </Text>
                    )}
                    {aheadUnsupported && (
                        <Text style={[styles.footer, { color: colors.warning, paddingTop: 0 }]}>
                            This version of SmartOps cannot plan ahead yet; the figures below are for today.
                        </Text>
                    )}

                    {/* Compact saveable mix card */}
                    <View style={[styles.summaryCard, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border }]}>
                        <View style={styles.summaryTop}>
                            <View style={[styles.summaryIcon, { backgroundColor: `${summaryTone}22` }]}>
                                <Ionicons name={baseValueSaveable > 0 ? 'sparkles' : allMissed ? 'alert-circle' : 'shield-checkmark'} size={18} color={summaryTone} />
                            </View>
                            <View style={{ flex: 1, minWidth: 0 }}>
                                <Text style={[styles.summaryTitle, { color: colors.text }]} numberOfLines={2}>
                                    {baseValueSaveable > 0
                                        ? (projected ? 'Still within reach to earn: ' : 'You can still earn ')
                                        : allMissed
                                            ? (projected ? 'Would be missed: ' : 'Missed so far: ')
                                            : 'Nothing at risk right now'}
                                    {baseValueSaveable > 0 && (
                                        <Text style={{ color: earnTone }}>{money(baseValueSaveable)}</Text>
                                    )}
                                    {allMissed && (
                                        <Text style={{ color: summaryTone }}>{`−${money(baseValueLost)}`}</Text>
                                    )}
                                </Text>
                                <Text style={[styles.summarySub, { color: colors.textSecondary }]} numberOfLines={1}>
                                    {baseValueSaveable > 0
                                        ? `across ${baseSaveInvoices} ${baseSaveInvoices === 1 ? 'invoice' : 'invoices'}${projected ? ' if paid in time' : ' · a gentle reminder keeps it safe'}`
                                        : allMissed
                                            ? `across ${baseLostInvoices} ${baseLostInvoices === 1 ? 'invoice' : 'invoices'}${projected ? ' if nothing is paid by then' : ' · past the 90-day cut-off'}`
                                            : 'All open invoices are within safe credit days'}
                                </Text>
                            </View>
                        </View>

                        {invoiceCount(base) > 0 && (
                            <>
                                <LevelBar parts={baseLevelCounts} theme={theme} colors={colors} height={9} />
                                <View style={styles.legendRow}>
                                    {ORDER.map(k => {
                                        const lv = levelOf(k);
                                        const tone = toneFor(theme, lv.hex);
                                        return (
                                            <View key={k} style={styles.legendItem}>
                                                <View style={[styles.dot, { backgroundColor: tone }]} />
                                                <Text style={[styles.legendText, { color: colors.textSecondary }]} numberOfLines={1}>
                                                    {lv.label} ({baseLevelCounts[k]})
                                                </Text>
                                            </View>
                                        );
                                    })}
                                </View>
                            </>
                        )}
                    </View>

                    {/* 7-day urgent callout: one tap jumps straight to the urgent list */}
                    {!ahead && soonRows.length > 0 && (
                        <TouchableOpacity activeOpacity={0.85} onPress={openSoon} accessibilityRole="button"
                            style={[styles.soonCard, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: actTone }]}>
                            <View style={[styles.soonBadge, { backgroundColor: `${actTone}20` }]}>
                                <Ionicons name="time-outline" size={20} color={actTone} />
                            </View>
                            <View style={{ flex: 1, minWidth: 0 }}>
                                <Text style={[styles.soonTitle, { color: colors.text }]} numberOfLines={1}>
                                    {soonInvoices} {soonInvoices === 1 ? 'invoice has' : 'invoices have'} {SOON_DAYS} days or less
                                </Text>
                                <Text style={[styles.soonSub, { color: colors.textSecondary }]} numberOfLines={1}>
                                    {money(soonTotal)} can still be earned · tap to follow up
                                </Text>
                            </View>
                            <Ionicons name="chevron-forward" size={18} color={actTone} />
                        </TouchableOpacity>
                    )}

                    {/* 2x2 Stage Grid: tap any tile to move to the next page */}
                    <Text style={[styles.dashHeading, { color: colors.textSecondary }]}>Explore by stage</Text>
                    <View style={styles.grid}>
                        {dashboardCards.map(l => {
                            const tone = toneFor(theme, l.hex);
                            const isGain = l.key === 'Gain';
                            const rows = isGain ? [] : base.filter(x => x.risk_level === l.key);
                            const count = isGain ? (earnedThisMonth?.invoices ?? 0) : invoiceCount(rows);
                            const amount = isGain ? (earnedThisMonth?.amount ?? 0) : rows.reduce((t, x) => t + x.incentive_at_risk, 0);
                            const ready = !!data && (!isGain || !!earnedMonths);
                            return (
                                <TouchableOpacity
                                    key={l.key}
                                    activeOpacity={0.85}
                                    onPress={() => openStage(l.key)}
                                    accessibilityRole="button"
                                    style={[styles.gridCard, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border }]}
                                >
                                    <View style={styles.gridTop}>
                                        <View style={[styles.dot, { backgroundColor: tone }]} />
                                        <Text style={[styles.gridLabel, { color: colors.text }]} numberOfLines={1}>{l.label}</Text>
                                        <Ionicons name="chevron-forward" size={15} color={colors.textSecondary} />
                                    </View>
                                    <Text style={[styles.gridAmount, { color: tone }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                                        {ready ? money(amount) : '—'}
                                    </Text>
                                    <Text style={[styles.gridMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                                        {ready ? count : '…'} {count === 1 ? 'invoice' : 'invoices'} · {isGain && thisMonth ? `in ${monthLabel(thisMonth)}` : l.rule}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </View>

                    {!!earnedMonths?.length && (
                        <>
                            <Text style={[styles.dashHeading, { color: colors.textSecondary }]}>Earned month by month</Text>
                            <View style={[styles.monthCard, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border }]}>
                                {earnedMonths.map((m, i) => (
                                    <View key={m.key} style={[styles.monthRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}>
                                        <View style={{ flex: 1 }}>
                                            <Text style={[styles.gridLabel, { color: colors.text }]}>{m.label}</Text>
                                            <Text style={[styles.gridMeta, { color: colors.textSecondary }]}>
                                                {m.invoices} {m.invoices === 1 ? 'invoice' : 'invoices'} paid in time
                                            </Text>
                                        </View>
                                        <Text style={[styles.monthAmount, { color: earnTone }]}>{money(m.amount)}</Text>
                                    </View>
                                ))}
                            </View>
                        </>
                    )}

                    {/* Primary CTAs to move to the next page */}
                    <View style={styles.ctaRow}>
                        <TouchableOpacity
                            activeOpacity={0.85}
                            onPress={() => openStage('All')}
                            accessibilityRole="button"
                            style={[styles.ctaPrimary, { backgroundColor: colors.ink }]}
                        >
                            <Ionicons name="document-text-outline" size={17} color="#FFF" />
                            <Text style={styles.ctaPrimaryText}>All invoices ({invoiceCount(base)})</Text>
                            <Ionicons name="arrow-forward" size={16} color={SOFT_MINT} />
                        </TouchableOpacity>
                        <TouchableOpacity
                            activeOpacity={0.85}
                            onPress={openCustomers}
                            accessibilityRole="button"
                            style={[styles.ctaSecondary, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border }]}
                        >
                            <Ionicons name="people-outline" size={17} color={colors.primary} />
                            <Text style={[styles.ctaSecondaryText, { color: colors.text }]}>Customers ({allCustomersCount})</Text>
                        </TouchableOpacity>
                    </View>

                    {footer}
                </ScrollView>
            ) : gainOn ? (
                <FlatList
                    data={shownGains}
                    keyExtractor={g => g.id}
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={styles.list}
                    refreshControl={refresh}
                    ListHeaderComponent={listControls}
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
                    ListHeaderComponent={listControls}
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
                    ListHeaderComponent={listControls}
                    ListEmptyComponent={empty}
                    ListFooterComponent={footer}
                    renderSectionHeader={({ section }) => {
                        const g = section as unknown as Group;
                        const lv = levelOf(g.key);
                        const collapsible = g.key === 'Lost' && level !== 'Lost';
                        const tone = toneFor(theme, lv.hex);
                        const invN = invoiceCount(g.rows);
                        const note = g.key === 'Lost' ? 'window has passed' : g.key === 'Critical' ? 'gentle reminder helps' : 'plenty of time to follow up';
                        return (
                            <Pressable disabled={!collapsible} onPress={() => setLostOpen(v => !v)}
                                style={[styles.section, { backgroundColor: colors.background }]}>
                                <View style={[styles.dot, { backgroundColor: tone }]} />
                                <View style={{ flex: 1, minWidth: 0 }}>
                                    <Text style={[styles.sectionTitle, { color: colors.text }]} numberOfLines={1}>
                                        {lv.label} · {invN}
                                    </Text>
                                    <Text style={[styles.sectionSub, { color: colors.textSecondary }]} numberOfLines={1}>
                                        {lv.rule} of credit{g.rows.length > invN ? ` · ${g.rows.length} lines` : ''} · {note}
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
                            <TouchableOpacity onPress={() => { setListOpen(true); setFiltersOpen(false); }} activeOpacity={0.85}
                                style={[styles.doneBtn, { backgroundColor: colors.primary }]}>
                                <Text style={styles.doneText}>Show results</Text>
                            </TouchableOpacity>
                        </View>
                    </ScrollView>
                </View>
            </Modal>

            <Modal visible={dateModalOpen} animationType="slide" onRequestClose={() => setDateModalOpen(false)}>
                <View style={[styles.container, { backgroundColor: colors.background }]}>
                    <ScreenHeader title="Date filter" subtitle="Filter by invoice date" align="left" onBack={() => setDateModalOpen(false)} />
                    <ScrollView contentContainerStyle={styles.filterBody}>
                        <Text style={[styles.filterHead, { color: colors.textSecondary }]}>Quick ranges</Text>
                        <View style={styles.presetGrid}>
                            {[
                                { label: 'All dates', from: null, to: null },
                                { label: 'Last 30 days', from: shiftDays(refAsOf, -30), to: refAsOf },
                                { label: 'Last 60 days', from: shiftDays(refAsOf, -60), to: refAsOf },
                                { label: 'Last 90 days', from: shiftDays(refAsOf, -90), to: refAsOf },
                                { label: 'This month', from: `${refAsOf.slice(0, 8)}01`, to: refAsOf },
                                {
                                    label: 'Last month',
                                    from: toIsoDate(new Date(Number(refAsOf.slice(0, 4)), Number(refAsOf.slice(5, 7)) - 2, 1)),
                                    to: toIsoDate(new Date(Number(refAsOf.slice(0, 4)), Number(refAsOf.slice(5, 7)) - 1, 0)),
                                },
                            ].map(p => {
                                const on = fromDate === p.from && toDate === p.to;
                                return (
                                    <TouchableOpacity
                                        key={p.label}
                                        activeOpacity={0.8}
                                        onPress={() => applyDatePreset(p.from, p.to)}
                                        style={[
                                            styles.presetChip,
                                            on
                                                ? { backgroundColor: colors.ink, borderColor: colors.ink }
                                                : { backgroundColor: colors.surface, borderColor: colors.border },
                                        ]}
                                    >
                                        <Text style={[styles.presetText, { color: on ? '#FFF' : colors.text }]}>{p.label}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        <Text style={[styles.filterHead, { color: colors.textSecondary }]}>Custom range</Text>
                        <View style={styles.datePickRow}>
                            <TouchableOpacity
                                activeOpacity={0.8}
                                onPress={() => setPicking(v => (v === 'from' ? null : 'from'))}
                                style={[styles.dateBox, { backgroundColor: colors.surface, borderColor: picking === 'from' ? colors.primary : colors.border }]}
                            >
                                <Text style={[styles.dateBoxLabel, { color: colors.textSecondary }]}>From date</Text>
                                <Text style={[styles.dateBoxVal, { color: colors.text }]}>{draftFrom ? dmy(draftFrom) : 'Select'}</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                activeOpacity={0.8}
                                onPress={() => setPicking(v => (v === 'to' ? null : 'to'))}
                                style={[styles.dateBox, { backgroundColor: colors.surface, borderColor: picking === 'to' ? colors.primary : colors.border }]}
                            >
                                <Text style={[styles.dateBoxLabel, { color: colors.textSecondary }]}>To date</Text>
                                <Text style={[styles.dateBoxVal, { color: colors.text }]}>{draftTo ? dmy(draftTo) : 'Select'}</Text>
                            </TouchableOpacity>
                        </View>

                        {picking && (
                            <DateTimePicker
                                value={new Date(`${(picking === 'from' ? draftFrom : draftTo) || refAsOf}T00:00:00`)}
                                mode="date"
                                display="default"
                                maximumDate={new Date(`${refAsOf}T00:00:00`)}
                                onChange={(_e, selected) => {
                                    if (Platform.OS !== 'ios') setPicking(null);
                                    if (!selected) return;
                                    const iso = toIsoDate(selected);
                                    if (picking === 'from') {
                                        setDraftFrom(iso);
                                        if (draftTo && iso > draftTo) setDraftTo(iso);
                                    } else {
                                        setDraftTo(iso);
                                        if (draftFrom && iso < draftFrom) setDraftFrom(iso);
                                    }
                                }}
                            />
                        )}

                        <View style={styles.filterActions}>
                            {dateActive && (
                                <TouchableOpacity onPress={() => applyDatePreset(null, null)}
                                    style={[styles.clearBtn, { borderColor: colors.border }]}>
                                    <Text style={{ color: colors.textSecondary, fontWeight: '800', fontSize: 13 }}>Clear</Text>
                                </TouchableOpacity>
                            )}
                            <TouchableOpacity
                                onPress={() => applyDatePreset(draftFrom || null, draftTo || null)}
                                activeOpacity={0.85}
                                style={[styles.doneBtn, { backgroundColor: colors.primary }]}
                            >
                                <Text style={styles.doneText}>Apply date filter</Text>
                            </TouchableOpacity>
                        </View>
                    </ScrollView>
                </View>
            </Modal>

            <Modal visible={invoiceModalOpen} animationType="slide" onRequestClose={() => setInvoiceModalOpen(false)}>
                <View style={[styles.container, { backgroundColor: colors.background }]}>
                    <ScreenHeader title="Select invoices" subtitle={selectedInvoices.length ? `${selectedInvoices.length} selected · ${invoiceOptions.length} invoices` : `${invoiceOptions.length} invoices · tap to select several`} align="left" onBack={() => setInvoiceModalOpen(false)} />
                    <View style={styles.invPickerHead}>
                        <View style={[styles.search, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border }]}>
                            <Ionicons name="search" size={18} color={colors.textSecondary} />
                            <TextInput
                                style={[styles.searchInput, { color: colors.text }]}
                                value={invoicePickQuery}
                                onChangeText={setInvoicePickQuery}
                                placeholder="Search invoice number or customer"
                                placeholderTextColor={colors.placeholder}
                                autoCorrect={false}
                            />
                            {!!invoicePickQuery && (
                                <TouchableOpacity onPress={() => setInvoicePickQuery('')} hitSlop={8}>
                                    <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
                                </TouchableOpacity>
                            )}
                        </View>
                    </View>
                    <FlatList
                        data={invoiceOptions}
                        keyExtractor={item => item.invoice}
                        keyboardShouldPersistTaps="handled"
                        contentContainerStyle={styles.invPickerList}
                        ListHeaderComponent={selectedInvoices.length > 0 ? (
                            <TouchableOpacity
                                activeOpacity={0.8}
                                onPress={() => setSelectedInvoices([])}
                                style={[styles.invPickAll, { backgroundColor: colors.primarySoft }]}
                            >
                                <Ionicons name="close-circle-outline" size={17} color={colors.primary} />
                                <Text style={[styles.invPickAllText, { color: colors.primary }]}>Clear selection ({selectedInvoices.length})</Text>
                            </TouchableOpacity>
                        ) : undefined}
                        renderItem={({ item }) => {
                            const on = selectedInvoices.includes(item.invoice);
                            const tone = toneFor(theme, levelOf(item.risk_level).hex);
                            return (
                                <TouchableOpacity
                                    activeOpacity={0.8}
                                    onPress={() => toggleInvoice(item.invoice)}
                                    accessibilityRole="checkbox"
                                    accessibilityState={{ checked: on }}
                                    style={[styles.invPickRow, { backgroundColor: colors.surface, borderColor: on ? colors.primary : colors.border }]}
                                >
                                    <View style={[styles.dot, { backgroundColor: tone }]} />
                                    <View style={{ flex: 1, minWidth: 0 }}>
                                        <Text style={[styles.invPickNum, { color: colors.text }]} numberOfLines={1}>{item.invoice}</Text>
                                        <Text style={[styles.invPickCust, { color: colors.textSecondary }]} numberOfLines={1}>{item.customer}</Text>
                                    </View>
                                    <Text style={[styles.invPickAmt, { color: tone }]}>{money(item.amount)}</Text>
                                    <Ionicons name={on ? 'checkbox' : 'square-outline'} size={22} color={on ? colors.primary : colors.textSecondary} />
                                </TouchableOpacity>
                            );
                        }}
                    />
                    <View style={[styles.invPickFoot, { backgroundColor: colors.background, borderTopColor: colors.border }]}>
                        {!listOpen && selectedInvoices.length > 0 && (
                            <TouchableOpacity
                                activeOpacity={0.85}
                                style={[styles.invApplyBtn, { borderColor: colors.primary }]}
                                onPress={() => setInvoiceModalOpen(false)}
                            >
                                <Text style={[styles.invApplyText, { color: colors.primary }]}>
                                    Apply ({selectedInvoices.length})
                                </Text>
                            </TouchableOpacity>
                        )}
                        <TouchableOpacity activeOpacity={0.85} style={[styles.doneBtn, { backgroundColor: colors.primary }]}
                            onPress={() => {
                                if (selectedInvoices.length > 0) { setLevel('All'); setView('invoices'); setListOpen(true); }
                                setInvoiceModalOpen(false);
                            }}>
                            <Text style={styles.doneText}>
                                {selectedInvoices.length === 0
                                    ? 'Done'
                                    : !listOpen
                                        ? `View (${selectedInvoices.length})`
                                        : `Show ${selectedInvoices.length} ${selectedInvoices.length === 1 ? 'invoice' : 'invoices'}`}
                            </Text>
                        </TouchableOpacity>
                    </View>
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
    const invCount = invoiceCount(c.rows);
    return (
        <Pressable onPress={onPress} accessibilityRole="button"
            style={[styles.card, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.cardTop}>
                <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.cardName, { color: colors.text }]} numberOfLines={1}>{c.customer}</Text>
                    <Text style={[styles.cardMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                        {invCount} invoice{invCount === 1 ? '' : 's'} · {c.executives.join(', ')}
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
                    {c.next ? `Next: ${daysLeftText(c.next.days_remaining)}` : 'All missed'}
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

    // Page 1: Small Dashboard
    dashBody: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 48, gap: 12 },
    dashHeading: { fontSize: 11.5, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase', marginTop: 4 },
    summaryCard: { borderWidth: 1, borderRadius: Radius.lg, padding: 14, gap: 12 },
    summaryTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    summaryIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
    summaryTitle: { fontSize: 15.5, fontWeight: '800' },
    summarySub: { fontSize: 12, fontWeight: '600', marginTop: 2 },
    legendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    legendText: { fontSize: 11.5, fontWeight: '700' },

    soonCard: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5, borderRadius: Radius.lg, paddingVertical: 12, paddingHorizontal: 14 },
    soonBadge: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    soonTitle: { fontSize: 14, fontWeight: '800' },
    soonSub: { fontSize: 12, fontWeight: '600', marginTop: 2 },

    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    gridCard: { width: '48.5%', flexGrow: 1, borderWidth: 1, borderRadius: Radius.lg, padding: 14, gap: 6 },
    gridTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    gridLabel: { flex: 1, fontSize: 13.5, fontWeight: '800' },
    gridAmount: { fontSize: 19, fontWeight: '800', marginTop: 2 },
    gridMeta: { fontSize: 11.5, fontWeight: '600' },
    monthCard: { borderWidth: 1, borderRadius: Radius.lg, paddingHorizontal: 14 },
    monthRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
    monthAmount: { fontSize: 15, fontWeight: '800' },

    ctaRow: { flexDirection: 'row', gap: 10, marginTop: 2 },
    ctaPrimary: { flex: 1.25, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: Radius.md, paddingVertical: 13, paddingHorizontal: 14 },
    ctaPrimaryText: { color: '#FFF', fontSize: 13.5, fontWeight: '800' },
    ctaSecondary: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderWidth: 1, borderRadius: Radius.md, paddingVertical: 13, paddingHorizontal: 12 },
    ctaSecondaryText: { fontSize: 13.5, fontWeight: '800' },

    // Page 2: List
    headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    headerFilterBtn: {
        width: 40,
        height: 40,
        borderRadius: 14,
        backgroundColor: 'rgba(255,255,255,0.08)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.16)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerBadge: { position: 'absolute', top: 7, right: 7, width: 8, height: 8, borderRadius: 4 },
    bandSwitchRow: { gap: 8, paddingTop: 2 },
    bandSwitchBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        borderRadius: Radius.pill,
        paddingVertical: 7,
        paddingHorizontal: 12,
        backgroundColor: 'rgba(255,255,255,0.08)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.14)',
    },
    bandSwitchBtnOn: {
        backgroundColor: 'rgba(228,87,46,0.28)',
        borderColor: '#E4572E',
    },
    bandSwitchText: { color: '#E9DFCF', fontSize: 12.5, fontWeight: '800' },
    presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    presetChip: { borderWidth: 1, borderRadius: Radius.pill, paddingVertical: 8, paddingHorizontal: 14 },
    presetText: { fontSize: 13, fontWeight: '700' },
    datePickRow: { flexDirection: 'row', gap: 10 },
    dateBox: { flex: 1, borderWidth: 1, borderRadius: Radius.md, padding: 12, gap: 4 },
    dateBoxLabel: { fontSize: 11.5, fontWeight: '700' },
    dateBoxVal: { fontSize: 14.5, fontWeight: '800' },
    invPickerHead: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6 },
    invPickerList: { paddingHorizontal: 16, paddingBottom: 40, gap: 8 },
    invPickAll: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: Radius.md, paddingVertical: 11, marginBottom: 4 },
    invPickFoot: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 22, borderTopWidth: StyleSheet.hairlineWidth },
    invApplyBtn: { flex: 1, alignItems: 'center', borderWidth: 1.5, borderRadius: Radius.md, paddingVertical: 12 },
    invApplyText: { fontSize: 14, fontWeight: '800' },
    pageCard: { borderWidth: 1, borderRadius: Radius.lg, paddingVertical: 14, paddingRight: 14, marginBottom: 10 },
    pageName: { fontSize: 15, fontWeight: '800' },
    pageSub: { fontSize: 11.5, fontWeight: '600', marginTop: 2 },
    pageAmount: { fontSize: 17, fontWeight: '800' },
    pageHead: { fontSize: 12, fontWeight: '800', letterSpacing: 0.4, textTransform: 'uppercase', marginTop: 14, marginBottom: 8 },
    tabBar: { flexGrow: 0, flexShrink: 0, height: 46, borderBottomWidth: StyleSheet.hairlineWidth },
    tabBarRow: { paddingHorizontal: 12, gap: 4, alignItems: 'stretch' },
    tabBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 11, borderBottomWidth: 2.5, borderBottomColor: 'transparent' },
    tabText: { fontSize: 13, fontWeight: '800' },
    rangeChip: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 7, borderWidth: 1, borderRadius: Radius.pill, paddingVertical: 8, paddingHorizontal: 14, marginTop: 8 },
    rangeChipText: { fontSize: 12.5, fontWeight: '800' },
    rangeNote: { fontSize: 11.5, fontWeight: '600', marginTop: 6 },
    invPickAllText: { fontSize: 13.5, fontWeight: '800' },
    invPickRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: Radius.md, padding: 12 },
    invPickNum: { fontSize: 14, fontWeight: '800' },
    invPickCust: { fontSize: 12, fontWeight: '600', marginTop: 1 },
    invPickAmt: { fontSize: 14, fontWeight: '800' },
    list: { paddingHorizontal: 16, paddingBottom: 60 },
    listControls: { paddingTop: 10, paddingBottom: 4, gap: 8 },
    search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: Radius.md, paddingHorizontal: 12, height: 40 },
    searchInput: { flex: 1, fontSize: 14, fontWeight: '600', paddingVertical: 0 },
    views: { flexDirection: 'row', borderRadius: Radius.md, padding: 3, gap: 4 },
    viewBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: Radius.sm, paddingVertical: 7 },
    viewText: { fontSize: 13, fontWeight: '800' },
    chipsRow: { gap: 6, paddingVertical: 1 },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: Radius.pill, paddingVertical: 6, paddingHorizontal: 11 },
    chipText: { fontSize: 12.5, fontWeight: '800' },
    activeStrip: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    activePill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: Radius.pill, paddingVertical: 5, paddingHorizontal: 10, maxWidth: '82%' },
    activePillText: { fontSize: 12, fontWeight: '700' },
    resetLink: { fontSize: 12, fontWeight: '800' },

    segment: { flexDirection: 'row', gap: 8 },
    segBtn: { flex: 1, alignItems: 'center', gap: 2, borderWidth: 1, borderRadius: Radius.md, paddingVertical: 8, paddingHorizontal: 4 },
    segTop: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    segLabel: { fontSize: 12.5, fontWeight: '800', flexShrink: 1 },
    segCount: { fontSize: 15, fontWeight: '800' },
    dot: { width: 8, height: 8, borderRadius: 4 },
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
