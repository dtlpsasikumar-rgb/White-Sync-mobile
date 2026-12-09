/**
 * IncentiveCards.tsx — Incentive Risk answers in the SmartOps chat, drawn as cards.
 *
 * The SmartOps assistant's Incentive Risk tools (`incentive.*`) return structured results,
 * stored on the chat step as `detail`. This turns them into summary tiles, drill-down lists,
 * a priority ranking and a payment-reminder preview, so the numbers read at a glance instead
 * of being buried in prose. Same data, same rules as the ERPNext chat widget.
 *
 * Read-only on purpose: nothing here sends, schedules or records anything. A reminder draft
 * is labelled "Draft – Not Sent" and can only be copied; sending it is a person's job,
 * outside the app. Everything shown comes straight from the tool result — nothing is
 * computed or guessed here (the 7/30-day figures are the server's rule-based projection,
 * not a prediction).
 */

import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Radius } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import type { ChatStep } from '@/services/smartopsApi';

type ThemeColors = (typeof Colors)['light'];

/** Tool name -> which card draws it. Anything not listed keeps its plain badge. */
const KIND: Record<string, Kind> = {
    'incentive.summary': 'summary',
    'incentive.invoice': 'invoice',
    'incentive.approaching': 'list',
    'incentive.by_salesperson': 'groups',
    'incentive.by_location': 'groups',
    'incentive.compare': 'compare',
    'incentive.rank': 'rank',
    'incentive.reminder': 'reminder',
};
type Kind = 'summary' | 'invoice' | 'list' | 'groups' | 'compare' | 'rank' | 'reminder';

const SHOW_FIRST = 4;
const TONES = ['friendly', 'professional', 'urgent'] as const;

// ─────────────────────────── result shapes (only what is read) ───────────────────────────

interface Counts {
    warning: number;
    critical: number;
    lost: number;
    flagged?: number;
    incentive_at_risk: number;
}

interface Provenance {
    as_of?: string;
    scope?: string;
    data_scope?: string;
    basis?: string;
    figures?: string;
    note?: string;
}

interface InvoiceRow {
    invoice?: string;
    id?: string;
    customer?: string;
    level?: string;
    level_a?: string;
    level_b?: string;
    salesperson?: string;
    salesperson_location?: string;
    product?: string;
    invoice_value?: number;
    effective_days?: number;
    days_to_lost?: number;
    lost_on?: string;
    incentive_at_risk?: number;
    incentive_at_risk_when_lost?: number;
    rank?: number;
    score?: number;
    urgency?: number;
    size?: number;
}

interface InvoiceLine {
    product?: string;
    paid?: boolean;
    invoice_value?: number;
    level_today?: string;
    level_in_7_days?: string;
    level_in_30_days?: string;
    why?: string;
    detail?: { incentive_at_risk?: number };
}

interface GroupRow {
    salesperson?: string;
    salesperson_location?: string;
    today: Counts;
    [horizon: string]: unknown;
}

interface ToolData extends Provenance {
    // summary
    today?: Counts;
    in_7_days?: Counts;
    in_30_days?: Counts;
    // groups
    rows?: GroupRow[];
    total_today?: Counts;
    horizon_days?: number;
    location_rule?: string;
    // list
    count?: number;
    within_days?: number;
    invoices?: InvoiceRow[];
    // rank
    priorities?: InvoiceRow[];
    formula?: string;
    already_lost?: { count: number; incentive_at_risk: number };
    // compare
    a?: Counts & { date: string };
    b?: Counts & { date: string };
    change?: Counts;
    moved_to_a_worse_level?: number;
    // invoice
    invoice?: string;
    customer?: string;
    lines?: InvoiceLine[];
    // reminder
    label?: string;
    tone?: string;
    language?: string;
    subject?: string;
    body?: string;
}

// ─────────────────────────── helpers ───────────────────────────

function money(n: number | undefined | null): string {
    if (typeof n !== 'number' || !Number.isFinite(n)) return '-';
    return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function whole(n: number | undefined | null): string {
    return typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString('en-IN') : '-';
}

function signed(n: number, text: string): string {
    return n > 0 ? `+${text}` : text;
}

/** True when this step is an Incentive Risk result the app knows how to draw. */
export function isIncentiveCard(step: ChatStep): boolean {
    if (!step.ok || step.verdict !== 'allow') return false;
    const kind = KIND[step.tool];
    if (!kind) return false;
    const d = step.detail as unknown as ToolData;
    switch (kind) {
        case 'summary':
            return !!d.today;
        case 'invoice':
            return Array.isArray(d.lines);
        case 'list':
            return Array.isArray(d.invoices);
        case 'groups':
            return Array.isArray(d.rows);
        case 'compare':
            return !!d.a && !!d.b && !!d.change;
        case 'rank':
            return Array.isArray(d.priorities);
        case 'reminder':
            return typeof d.body === 'string' && d.body.length > 0;
    }
}

function levelColor(level: string | undefined, colors: ThemeColors): string {
    switch ((level ?? '').toLowerCase()) {
        case 'warning':
            return colors.warning;
        case 'critical':
            return colors.danger;
        case 'lost':
            return '#7A3B8F';
        default:
            return colors.placeholder;
    }
}

// ─────────────────────────── small pieces ───────────────────────────

function Pill({ level, colors }: { level?: string; colors: ThemeColors }) {
    const tint = levelColor(level, colors);
    return (
        <View style={[s.pill, { backgroundColor: `${tint}22` }]}>
            <Text style={[s.pillText, { color: tint }]}>{level || '-'}</Text>
        </View>
    );
}

function Note({ text, colors, tint }: { text: string; colors: ThemeColors; tint?: string }) {
    return <Text style={[s.note, { color: tint ?? colors.textSecondary }]}>{text}</Text>;
}

function Chips({
    items,
    onAsk,
    colors,
}: {
    items: [string, string][];
    onAsk: (q: string) => void;
    colors: ThemeColors;
}) {
    return (
        <View style={s.chips}>
            {items.map(([label, question]) => (
                <Pressable
                    key={label}
                    onPress={() => onAsk(question)}
                    style={[s.chip, { borderColor: colors.primary, backgroundColor: colors.primarySoft }]}
                    accessibilityRole="button"
                >
                    <Text style={[s.chipText, { color: colors.primary }]}>{label}</Text>
                </Pressable>
            ))}
        </View>
    );
}

function Stats({ c, colors }: { c: Counts; colors: ThemeColors }) {
    const tile = (label: string, value: string, tint: string, wide?: boolean) => (
        <View style={[s.stat, wide && { flex: 2.2 }, { borderColor: colors.border }]}>
            <Text style={[s.statN, { color: tint }]} numberOfLines={1} adjustsFontSizeToFit>
                {value}
            </Text>
            <Text style={[s.statL, { color: colors.textSecondary }]}>{label}</Text>
        </View>
    );
    return (
        <View style={s.statRow}>
            {tile('Warning', whole(c.warning), colors.warning)}
            {tile('Critical', whole(c.critical), colors.danger)}
            {tile('Lost', whole(c.lost), '#7A3B8F')}
            {tile('Incentive at risk', money(c.incentive_at_risk), colors.text, true)}
        </View>
    );
}

/** One line per period: label, counts and money. */
function PeriodRow({
    label,
    c,
    colors,
    sign,
}: {
    label: string;
    c: Counts;
    colors: ThemeColors;
    sign?: boolean;
}) {
    const n = (v: number) => (sign ? signed(v, whole(v)) : whole(v));
    return (
        <View style={[s.periodRow, { borderTopColor: colors.border }]}>
            <Text style={[s.periodLabel, { color: colors.text }]}>{label}</Text>
            <Text style={[s.periodNums, { color: colors.textSecondary }]}>
                {n(c.warning)} · {n(c.critical)} · {n(c.lost)}
            </Text>
            <Text style={[s.periodMoney, { color: colors.text }]}>
                {sign ? signed(c.incentive_at_risk, money(c.incentive_at_risk)) : money(c.incentive_at_risk)}
            </Text>
        </View>
    );
}

/** An invoice row that opens to show the rest of its facts (the drill-down). */
function InvoiceLineRow({
    r,
    extra,
    colors,
}: {
    r: InvoiceRow;
    extra: string;
    colors: ThemeColors;
}) {
    const [open, setOpen] = useState(false);
    const facts: [string, string | undefined][] = [
        ['Salesperson', r.salesperson],
        ['Salesperson Location', r.salesperson_location],
        ['Product', r.product],
        ['Invoice value', r.invoice_value !== undefined ? money(r.invoice_value) : undefined],
        ['Eff. days', r.effective_days !== undefined ? String(r.effective_days) : undefined],
        ['Days to Lost', r.days_to_lost !== undefined ? String(r.days_to_lost) : undefined],
        ['Lost on', r.lost_on],
        ['Incentive at risk', r.incentive_at_risk !== undefined ? money(r.incentive_at_risk) : undefined],
        [
            'Score',
            r.score !== undefined ? `${r.score} (urgency ${r.urgency}, size ${r.size})` : undefined,
        ],
        ['Change', r.level_a ? `${r.level_a} → ${r.level_b}` : undefined],
    ];
    return (
        <View style={[s.invRow, { borderTopColor: colors.border }]}>
            <Pressable onPress={() => setOpen((v) => !v)} style={s.invTop} accessibilityRole="button">
                <Ionicons
                    name={open ? 'chevron-down' : 'chevron-forward'}
                    size={14}
                    color={colors.textSecondary}
                />
                <View style={{ flex: 1, gap: 1 }}>
                    <Text style={[s.invId, { color: colors.text }]} numberOfLines={1}>
                        {r.rank !== undefined ? `#${r.rank}  ` : ''}
                        {r.invoice || r.id || '-'}
                    </Text>
                    <Text style={[s.invCust, { color: colors.textSecondary }]} numberOfLines={1}>
                        {r.customer || '-'}
                    </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 3 }}>
                    <Pill level={r.level_b || r.level} colors={colors} />
                    {extra ? <Text style={[s.invExtra, { color: colors.text }]}>{extra}</Text> : null}
                </View>
            </Pressable>
            {open && (
                <View style={s.facts}>
                    {facts
                        .filter(([, v]) => v !== undefined && v !== '')
                        .map(([k, v]) => (
                            <View key={k} style={s.factRow}>
                                <Text style={[s.factK, { color: colors.textSecondary }]}>{k}</Text>
                                <Text style={[s.factV, { color: colors.text }]}>{v}</Text>
                            </View>
                        ))}
                </View>
            )}
        </View>
    );
}

function InvoiceList({
    rows,
    extra,
    colors,
}: {
    rows: InvoiceRow[];
    extra: (r: InvoiceRow) => string;
    colors: ThemeColors;
}) {
    const [all, setAll] = useState(false);
    const shown = all ? rows : rows.slice(0, SHOW_FIRST);
    return (
        <View>
            {shown.map((r, i) => (
                <InvoiceLineRow key={`${r.invoice || r.id}-${r.product ?? ''}-${i}`} r={r} extra={extra(r)} colors={colors} />
            ))}
            {rows.length > SHOW_FIRST && (
                <Pressable onPress={() => setAll((v) => !v)} style={s.moreBtn}>
                    <Text style={[s.moreText, { color: colors.primary }]}>
                        {all ? 'Show fewer' : `Show all (${rows.length})`}
                    </Text>
                </Pressable>
            )}
        </View>
    );
}

/** "Data used" — where the figures came from and what the projection is (and is not). */
function DataUsed({ d, colors }: { d: Provenance; colors: ThemeColors }) {
    const [open, setOpen] = useState(false);
    const scope =
        d.scope && d.data_scope && d.scope !== d.data_scope ? `${d.scope} · ${d.data_scope}` : d.scope || d.data_scope;
    const lines: [string, string | undefined][] = [
        ['Source', 'ERPNext · Incentive Calculation'],
        ['As of', d.as_of],
        ['Covers', scope],
        ['Basis', d.basis],
        ['Figures', d.figures || d.note],
    ];
    return (
        <View style={{ marginTop: 6 }}>
            <Pressable onPress={() => setOpen((v) => !v)} accessibilityRole="button">
                <Text style={[s.dataBtn, { color: colors.textSecondary }]}>ⓘ Data used</Text>
            </Pressable>
            {open &&
                lines
                    .filter(([, v]) => !!v)
                    .map(([k, v]) => (
                        <Text key={k} style={[s.dataLine, { color: colors.textSecondary }]}>
                            <Text style={{ fontWeight: '700' }}>{k}: </Text>
                            {v}
                        </Text>
                    ))}
        </View>
    );
}

// ─────────────────────────── one card per tool ───────────────────────────

function SummaryCard({ d, onAsk, colors }: { d: ToolData; onAsk: (q: string) => void; colors: ThemeColors }) {
    const today = d.today as Counts;
    return (
        <>
            <Text style={[s.title, { color: colors.text }]}>
                Today · {whole(today.flagged)} flagged
            </Text>
            <Stats c={today} colors={colors} />
            <View style={s.periodHead}>
                <Text style={[s.periodHeadText, { color: colors.textSecondary }]}>
                    Warning · Critical · Lost
                </Text>
                <Text style={[s.periodHeadText, { color: colors.textSecondary }]}>Incentive at risk</Text>
            </View>
            <PeriodRow label="Today" c={today} colors={colors} />
            {d.in_7_days && <PeriodRow label="In 7 days" c={d.in_7_days} colors={colors} />}
            {d.in_30_days && <PeriodRow label="In 30 days" c={d.in_30_days} colors={colors} />}
            <Chips
                colors={colors}
                onAsk={onAsk}
                items={[
                    ['By salesperson', 'Incentive exposure by salesperson, today and in 30 days'],
                    ['By location', 'Incentive exposure by Salesperson Location'],
                    ['Lost within 7 days?', 'Which invoices become Lost in the next 7 days?'],
                    ['What to chase first?', 'Which incentive-risk invoices should I chase first?'],
                ]}
            />
        </>
    );
}

function GroupsCard({
    d,
    tool,
    onAsk,
    colors,
}: {
    d: ToolData;
    tool: string;
    onAsk: (q: string) => void;
    colors: ThemeColors;
}) {
    const byPlace = tool === 'incentive.by_location';
    const key = byPlace ? 'salesperson_location' : 'salesperson';
    const horizon = d.horizon_days ? `in_${d.horizon_days}_days` : null;
    return (
        <>
            {d.total_today && <Stats c={d.total_today} colors={colors} />}
            {(d.rows ?? []).map((r) => {
                const name = String(r[key] ?? '-');
                const h = horizon ? (r[horizon] as Counts | undefined) : undefined;
                const ask = byPlace
                    ? `Incentive risk summary for ${name} location`
                    : `Incentive risk summary for ${name}`;
                return (
                    <Pressable
                        key={name}
                        onPress={() => onAsk(ask)}
                        style={[s.groupRow, { borderTopColor: colors.border }]}
                        accessibilityRole="button"
                    >
                        <View style={{ flex: 1, gap: 1 }}>
                            <Text style={[s.groupName, { color: colors.primary }]} numberOfLines={1}>
                                {name}
                            </Text>
                            <Text style={[s.invCust, { color: colors.textSecondary }]}>
                                {whole(r.today.flagged)} flagged · {whole(r.today.lost)} lost
                                {h ? ` · +${d.horizon_days}d: ${whole(h.flagged)}` : ''}
                            </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                            <Text style={[s.periodMoney, { color: colors.text }]}>
                                {money(r.today.incentive_at_risk)}
                            </Text>
                            {h ? (
                                <Text style={[s.invCust, { color: colors.textSecondary }]}>
                                    {money(h.incentive_at_risk)}
                                </Text>
                            ) : null}
                        </View>
                    </Pressable>
                );
            })}
            {byPlace && d.location_rule ? <Note text={d.location_rule} colors={colors} /> : null}
        </>
    );
}

function ListCard({ d, colors }: { d: ToolData; colors: ThemeColors }) {
    return (
        <>
            <Text style={[s.title, { color: colors.text }]}>
                {whole(d.count)} invoice line(s) reach Lost within {d.within_days} days
            </Text>
            <InvoiceList
                rows={d.invoices ?? []}
                colors={colors}
                extra={(r) => `${whole(r.days_to_lost)}d · ${money(r.incentive_at_risk_when_lost)}`}
            />
        </>
    );
}

function RankCard({ d, colors }: { d: ToolData; colors: ThemeColors }) {
    const lost = d.already_lost;
    return (
        <>
            <InvoiceList
                rows={d.priorities ?? []}
                colors={colors}
                extra={(r) => `${r.score ?? ''} · ${money(r.incentive_at_risk)}`}
            />
            {d.formula ? <Note text={`How the priority is scored: ${d.formula}`} colors={colors} /> : null}
            {lost && lost.count ? (
                <Note
                    text={`Already Lost (listed apart, not ranked): ${whole(lost.count)} · ${money(lost.incentive_at_risk)}`}
                    colors={colors}
                    tint={'#7A3B8F'}
                />
            ) : null}
        </>
    );
}

function CompareCard({ d, colors }: { d: ToolData; colors: ThemeColors }) {
    const a = d.a as Counts & { date: string };
    const b = d.b as Counts & { date: string };
    return (
        <>
            <View style={s.periodHead}>
                <Text style={[s.periodHeadText, { color: colors.textSecondary }]}>
                    Warning · Critical · Lost
                </Text>
                <Text style={[s.periodHeadText, { color: colors.textSecondary }]}>Incentive at risk</Text>
            </View>
            <PeriodRow label={a.date} c={a} colors={colors} />
            <PeriodRow label={b.date} c={b} colors={colors} />
            <PeriodRow label="Change" c={d.change as Counts} colors={colors} sign />
            {(d.invoices ?? []).length > 0 && (
                <>
                    <Text style={[s.subtitle, { color: colors.text }]}>
                        Moving to a worse level: {whole(d.moved_to_a_worse_level)}
                    </Text>
                    <InvoiceList
                        rows={d.invoices ?? []}
                        colors={colors}
                        extra={(r) => `${whole(r.days_to_lost)}d · ${money(r.incentive_at_risk)}`}
                    />
                </>
            )}
        </>
    );
}

function InvoiceCard({ d, onAsk, colors }: { d: ToolData; onAsk: (q: string) => void; colors: ThemeColors }) {
    const lines = d.lines ?? [];
    const unpaid = lines.some((l) => !l.paid);
    return (
        <>
            <Text style={[s.title, { color: colors.text }]}>
                {d.invoice} · {d.customer}
            </Text>
            {lines.map((l, i) => (
                <View key={`${l.product}-${i}`} style={[s.line, { borderTopColor: colors.border }]}>
                    <View style={s.lineTop}>
                        <Text style={[s.invId, { color: colors.text, flex: 1 }]} numberOfLines={2}>
                            {l.product || '-'}
                        </Text>
                        <Pill level={l.level_today} colors={colors} />
                    </View>
                    <View style={s.stepsRow}>
                        {(
                            [
                                ['Today', l.level_today],
                                ['7 days', l.level_in_7_days],
                                ['30 days', l.level_in_30_days],
                            ] as [string, string | undefined][]
                        ).map(([k, lv]) => (
                            <View key={k} style={s.stepCell}>
                                <Text style={[s.statL, { color: colors.textSecondary }]}>{k}</Text>
                                <Pill level={lv} colors={colors} />
                            </View>
                        ))}
                    </View>
                    {l.why ? <Note text={`Why: ${l.why}`} colors={colors} /> : null}
                    {l.detail ? (
                        <Text style={[s.invCust, { color: colors.textSecondary }]}>
                            Invoice value {money(l.invoice_value)} · At risk {money(l.detail.incentive_at_risk)}
                        </Text>
                    ) : null}
                </View>
            ))}
            {unpaid && (
                <Chips
                    colors={colors}
                    onAsk={onAsk}
                    items={TONES.map((t) => [
                        t[0].toUpperCase() + t.slice(1),
                        `Draft a ${t} payment reminder for invoice ${d.invoice}`,
                    ])}
                />
            )}
        </>
    );
}

function ReminderCard({ d, colors }: { d: ToolData; colors: ThemeColors }) {
    const [copied, setCopied] = useState(false);
    async function copy() {
        await Clipboard.setStringAsync(`${d.subject ?? ''}\n\n${d.body ?? ''}`);
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
    }
    return (
        <>
            <View style={s.draftTop}>
                <Text style={[s.draftLabel, { color: colors.warning, backgroundColor: `${colors.warning}22` }]}>
                    {d.label || 'Draft – Not Sent'}
                </Text>
                <Text style={[s.invCust, { color: colors.textSecondary }]}>
                    {d.tone ?? ''}
                    {d.language ? ` · ${String(d.language).toUpperCase()}` : ''}
                </Text>
            </View>
            <Text style={[s.invId, { color: colors.text }]}>Subject: {d.subject ?? ''}</Text>
            <View style={[s.draftBody, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
                <Text selectable style={[s.draftText, { color: colors.text }]}>
                    {d.body}
                </Text>
            </View>
            <Note text="Nothing has been sent. A person must review and send this." colors={colors} tint={colors.warning} />
            {d.note ? <Note text={d.note} colors={colors} /> : null}
            <Pressable
                onPress={copy}
                style={[s.copyBtn, { borderColor: colors.primary }]}
                accessibilityRole="button"
            >
                <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={14} color={colors.primary} />
                <Text style={[s.chipText, { color: colors.primary }]}>{copied ? 'Copied' : 'Copy draft'}</Text>
            </Pressable>
        </>
    );
}

// ─────────────────────────── entry point ───────────────────────────

function StepCard({ step, onAsk }: { step: ChatStep; onAsk: (q: string) => void }) {
    const colorScheme = useColorScheme();
    const colors = Colors[colorScheme ?? 'light'];
    const d = step.detail as unknown as ToolData;
    const kind = KIND[step.tool];

    let body: React.ReactNode = null;
    if (kind === 'summary') body = <SummaryCard d={d} onAsk={onAsk} colors={colors} />;
    else if (kind === 'invoice') body = <InvoiceCard d={d} onAsk={onAsk} colors={colors} />;
    else if (kind === 'list') body = <ListCard d={d} colors={colors} />;
    else if (kind === 'groups') body = <GroupsCard d={d} tool={step.tool} onAsk={onAsk} colors={colors} />;
    else if (kind === 'compare') body = <CompareCard d={d} colors={colors} />;
    else if (kind === 'rank') body = <RankCard d={d} colors={colors} />;
    else if (kind === 'reminder') body = <ReminderCard d={d} colors={colors} />;
    if (!body) return null;

    return (
        <View style={[s.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {body}
            <DataUsed d={d} colors={colors} />
        </View>
    );
}

/** The Incentive Risk cards for one assistant message. `onAsk` sends a normal question
 * (the chips use it); steps the app can't draw are left to the caller's badge row. */
export function IncentiveCards({ steps, onAsk }: { steps: ChatStep[]; onAsk: (question: string) => void }) {
    const drawn = steps.filter(isIncentiveCard);
    if (drawn.length === 0) return null;
    return (
        <View style={{ gap: 8 }}>
            {drawn.map((st) => (
                <StepCard key={st.ordinal} step={st} onAsk={onAsk} />
            ))}
        </View>
    );
}

const s = StyleSheet.create({
    card: { borderWidth: 1, borderRadius: Radius.md, padding: 12, gap: 6 },
    title: { fontSize: 14, fontWeight: '700' },
    subtitle: { fontSize: 13, fontWeight: '700', marginTop: 8 },
    statRow: { flexDirection: 'row', gap: 6 },
    stat: { flex: 1, borderWidth: 1, borderRadius: 8, paddingVertical: 6, paddingHorizontal: 6, gap: 1 },
    statN: { fontSize: 15, fontWeight: '800' },
    statL: { fontSize: 10.5, fontWeight: '600' },
    periodHead: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
    periodHeadText: { fontSize: 10.5, fontWeight: '600' },
    periodRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingVertical: 6,
        borderTopWidth: StyleSheet.hairlineWidth,
    },
    periodLabel: { fontSize: 12.5, fontWeight: '700', width: 78 },
    periodNums: { flex: 1, fontSize: 12.5 },
    periodMoney: { fontSize: 12.5, fontWeight: '700' },
    pill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, alignSelf: 'flex-start' },
    pillText: { fontSize: 10.5, fontWeight: '800' },
    note: { fontSize: 11.5, lineHeight: 16 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
    chip: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
    chipText: { fontSize: 12, fontWeight: '700' },
    invRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 6 },
    invTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    invId: { fontSize: 13, fontWeight: '700' },
    invCust: { fontSize: 11.5 },
    invExtra: { fontSize: 11.5, fontWeight: '600' },
    facts: { paddingLeft: 20, paddingTop: 6, gap: 3 },
    factRow: { flexDirection: 'row', gap: 8 },
    factK: { fontSize: 11.5, width: 118 },
    factV: { fontSize: 11.5, fontWeight: '600', flex: 1 },
    moreBtn: { paddingVertical: 8, alignItems: 'center' },
    moreText: { fontSize: 12.5, fontWeight: '700' },
    groupRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingVertical: 8,
        borderTopWidth: StyleSheet.hairlineWidth,
    },
    groupName: { fontSize: 13, fontWeight: '700' },
    line: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, gap: 6 },
    lineTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    stepsRow: { flexDirection: 'row', gap: 12 },
    stepCell: { gap: 2 },
    draftTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    draftLabel: {
        fontSize: 11,
        fontWeight: '800',
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 8,
        overflow: 'hidden',
    },
    draftBody: { borderWidth: 1, borderRadius: 8, padding: 10 },
    draftText: { fontSize: 13, lineHeight: 19 },
    copyBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        alignSelf: 'flex-start',
        borderWidth: 1,
        borderRadius: 14,
        paddingHorizontal: 12,
        paddingVertical: 6,
        marginTop: 4,
    },
    dataBtn: { fontSize: 11.5, fontWeight: '600' },
    dataLine: { fontSize: 11, lineHeight: 15, marginTop: 3 },
});
