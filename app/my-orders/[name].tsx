/**
 * One invoice in My Orders: where it stands, every LR filed for it in Team Chat, and the two
 * things to do with it -- "Mark as Dispatched" (by hand, confirmed; Team Chat is told) and
 * "Add LR" (opens Team Chat's attach sheet with this invoice already picked).
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { ConfirmDispatch } from '@/components/orders/ConfirmDispatch';
import { tellTeamDispatched, tellTeamUndone } from '@/components/orders/dispatchPost';
import { dmy, inr } from '@/components/orders/format';
import { orderLabel } from '@/components/orders/labels';
import { OrderSteps } from '@/components/orders/OrderSteps';
import { TeamImage } from '@/components/team/TeamImage';
import { orderTone } from '@/components/orders/tones';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { Colors, Radius, Shadow, StatusColors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { getInvoiceLines, InvoiceLine } from '@/services/frappeSearch';
import { FileRead, InvoiceDetail, LrEntry, OrderRow, team } from '@/services/teamApi';
import { onSessionEnd } from '@/utils/sessionCache';

type Reading = { busy: boolean; data?: FileRead; error?: string };
/** What was read, per LR file, for as long as the app is open: the screen is entered often and
 * an image is read once. */
const seen: Record<string, Reading> = {};
// Another person signing in on this phone must not be shown what was read for the last one.
onSessionEnd(() => { Object.keys(seen).forEach(k => { delete seen[k]; }); });
const squash = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The LR's boxes the image can fill: only the empty ones. */
function fillable(l: LrEntry, d: FileRead): Record<string, string> {
    const out: Record<string, string> = {};
    if (!l.lr_no && d.fields.lr_no) out.lr_no = d.fields.lr_no;
    if (!l.transporter && d.fields.transporter) out.transporter = d.fields.transporter;
    if (!l.lr_date && d.fields.lr_date) out.lr_date = d.fields.lr_date;
    return out;
}

/** Where the image and what is filed disagree (both have a value, and they are not the same). */
function differences(l: LrEntry, d: FileRead): string[] {
    const out: string[] = [];
    if (l.lr_no && d.fields.lr_no && squash(l.lr_no) !== squash(d.fields.lr_no)) out.push(`LR no ${d.fields.lr_no}`);
    if (l.transporter && d.fields.transporter && squash(l.transporter) !== squash(d.fields.transporter)) out.push(`transporter ${d.fields.transporter}`);
    if (l.lr_date && d.fields.lr_date && l.lr_date !== d.fields.lr_date) out.push(`date ${dmy(d.fields.lr_date)}`);
    return out;
}

const incomplete = (l: LrEntry) => !l.lr_no || !l.transporter || !l.lr_date;

export default function InvoiceScreen() {
    const { name } = useLocalSearchParams<{ name: string }>();
    const router = useRouter();
    const theme = useColorScheme() ?? 'light';
    const colors = Colors[theme];
    const [data, setData] = useState<InvoiceDetail | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    // The invoice's items with quantities, from ERPNext: null while loading.
    const [lines, setLines] = useState<{ rows: InvoiceLine[]; error?: string } | null>(null);

    const load = useCallback(async () => {
        const r = await team.invoice(String(name));
        if (!r.ok) { setError(r.error); return; }
        setError(null);
        setData(r.data);
        const items = await getInvoiceLines(String(name));
        setLines(items.ok ? { rows: items.data } : { rows: [], error: items.error });
    }, [name]);

    // Coming back from Team Chat after adding an LR: show it.
    useFocusEffect(useCallback(() => { load(); }, [load]));

    const setReady = async (ready: boolean) => {
        setBusy(true);
        const r = await team.readyToDispatch(String(name), ready);
        setBusy(false);
        if (!r.ok) { Alert.alert('Not changed', r.error); return false; }
        setData(r.data);
        return true;
    };

    const [asking, setAsking] = useState(false);
    /** The status is saved first; Team Chat is told only once that has worked. */
    const dispatch = async () => {
        const sent = data?.row;
        if (!sent || !(await setReady(true))) return;
        setAsking(false);
        await tellTeam(sent);
    };
    /** Undo: the status is saved first; Team Chat is told the earlier post was wrong. */
    const undoDispatch = async () => {
        const undone = data?.row;
        if (!undone || !(await setReady(false))) return;
        if (!(await tellTeamUndone(undone))) {
            Alert.alert('Team Chat', 'Undone, but the correction did not reach Team Chat.', [
                { text: 'Skip', style: 'cancel' },
                { text: 'Try again', onPress: () => tellTeamUndone(undone) },
            ]);
        }
    };
    const tellTeam = async (sent: OrderRow) => {
        if (await tellTeamDispatched(sent)) return;
        Alert.alert('Team Chat', 'Marked as Dispatched, but the message did not reach Team Chat.', [
            { text: 'Skip', style: 'cancel' },
            { text: 'Try again', onPress: () => tellTeam(sent) },
        ]);
    };

    const row = data?.row;
    const { width: screenWidth } = useWindowDimensions();
    // One stable object per LR file: the image reloads when its object changes, not on every render.
    const files = useMemo(() => Object.fromEntries((data?.lrs ?? []).filter(l => l.document_id).map(l => [
        l.document_id as string, { document_id: l.document_id as string, filename: l.filename, mime: l.mime, file_url: l.file_url }])), [data?.lrs]);

    // ── Reading the LR images already filed on this invoice ──
    const [reads, setReads] = useState<Record<string, Reading>>(seen);
    const readImage = useCallback(async (l: LrEntry) => {
        const id = l.document_id;
        if (!id) return;
        setReads(r => ({ ...r, [id]: { busy: true } }));
        const res = await team.readLrImage(String(name), id);
        const next: Reading = res.ok ? { busy: false, data: res.data }
            // An older SmartOps has no such route (404): say nothing, the image still shows.
            : { busy: false, error: res.status === 404 ? undefined : res.error };
        if (res.ok || res.status !== 404) seen[id] = next;
        setReads(r => ({ ...r, [id]: next }));
    }, [name]);

    // An LR filed without its number, transporter or date: read its image at once.
    useEffect(() => {
        (data?.lrs ?? []).filter(l => l.document_id && incomplete(l) && !reads[l.document_id!]).slice(0, 3)
            .forEach(l => { readImage(l); });
        // Each image is read once; `reads` changing must not start another.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [data?.lrs, readImage]);

    /** File the LR again with the empty boxes filled in from its image. Nothing else changes. */
    const fillIn = async (l: LrEntry, add: Record<string, string>) => {
        const r = await team.fileAttachment(l.job_id, l.reply_id, {
            doc_type: 'dispatch_lr',
            details: { invoices: l.invoices.join(', '), transporter: l.transporter, lr_no: l.lr_no, lr_date: l.lr_date || '', ...add },
        });
        if (!r.ok) { Alert.alert('LR', r.error); return; }
        load();
    };

    const tone = row ? orderTone(row.status, theme) : null;
    const DONE = StatusColors.approved;
    const PLUM = StatusColors.reopen;

    return (
        <View style={[styles.container, { backgroundColor: colors.background }]}>
            <ScreenHeader title={row ? `Invoice ${row.number}` : 'Invoice'}
                subtitle={row ? [row.customer_name, row.salesperson].filter(Boolean).join(' · ') : undefined}
                align="left"
                onBack={() => (router.canGoBack() ? router.back() : router.replace('/my-orders' as any))} />

            {error ? (
                <View style={[styles.notice, { backgroundColor: colors.surface, borderColor: colors.danger }]}>
                    <Ionicons name="alert-circle-outline" size={22} color={colors.danger} />
                    <Text style={[styles.noticeText, { color: colors.text }]}>{error}</Text>
                    <TouchableOpacity onPress={load}><Text style={{ color: colors.primary, fontWeight: '800' }}>Retry</Text></TouchableOpacity>
                </View>
            ) : !row ? (
                <ActivityIndicator style={{ marginTop: 40 }} size="large" color={colors.primary} />
            ) : (
                <ScrollView contentContainerStyle={styles.pad}>
                    <View style={[styles.card, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border }]}>
                        <View style={styles.cardTop}>
                            <View style={[styles.status, { backgroundColor: tone!.soft }]}>
                                <Text style={[styles.statusText, { color: tone!.text }]}>{orderLabel(row.status, row.status_label)}</Text>
                            </View>
                            <Text style={[styles.total, { color: colors.text }]}>{inr(row.amount)}</Text>
                        </View>
                        <Text style={[styles.customer, { color: colors.text }]}>{row.customer_name || row.customer}</Text>
                        <OrderSteps status={row.status} colors={colors} />
                        <Facts colors={colors} facts={[
                            ['Invoice date', dmy(row.date)], ['Customer PO', row.po_no],
                            ['Sales Order', row.order], ['Sales Invoice', row.sales_invoice ? row.number : 'not made yet'],
                            ['Payment', row.paid], ['Salesperson', row.salesperson || ''],
                        ]} />
                    </View>

                    <View style={styles.actions}>
                        {row.status === 'invoice_generated' && (
                            <TouchableOpacity disabled={busy} onPress={() => setAsking(true)}
                                style={[styles.action, { backgroundColor: PLUM }]}>
                                {busy ? <ActivityIndicator color="#FFF" /> : <>
                                    <Ionicons name="cube" size={18} color="#FFF" />
                                    <Text style={styles.actionText}>Mark as Dispatched</Text>
                                </>}
                            </TouchableOpacity>
                        )}
                        {row.status === 'delivery_pending' && (
                            <TouchableOpacity disabled={busy} onPress={undoDispatch}
                                style={[styles.action, styles.outline, { borderColor: colors.border, backgroundColor: colors.surface }]}>
                                <Ionicons name="arrow-undo" size={18} color={colors.textSecondary} />
                                <Text style={[styles.actionText, { color: colors.text }]}>Undo dispatch</Text>
                            </TouchableOpacity>
                        )}
                        <TouchableOpacity onPress={() => router.push({ pathname: '/team', params: { lr: row.name, lrNumber: row.number } } as any)}
                            style={[styles.action, { backgroundColor: colors.primary }]}>
                            <Ionicons name="car" size={18} color="#FFF" />
                            <Text style={styles.actionText}>Add LR</Text>
                        </TouchableOpacity>
                    </View>

                    <Text style={[styles.section, { color: colors.textSecondary }]}>
                        {lines?.rows.length ? `Items (${lines.rows.length})` : 'Items'}
                    </Text>
                    <View style={[styles.itemsCard, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border }]}>
                        {!lines ? <ActivityIndicator color={colors.primary} />
                            : lines.error ? <Text style={[styles.meta, { color: colors.textSecondary }]}>{lines.error}</Text>
                            : lines.rows.length === 0 ? <Text style={[styles.meta, { color: colors.textSecondary }]}>No items on this invoice.</Text>
                            : lines.rows.map((l, i) => (
                                <View key={`${l.item_code}-${i}`} style={styles.itemRow}>
                                    <View style={{ flex: 1, gap: 2 }}>
                                        <Text style={[styles.itemName, { color: colors.text }]} numberOfLines={2}>{l.item_name}</Text>
                                        {!!l.hsn_code && <Text style={[styles.meta, { color: colors.textSecondary }]}>HSN {l.hsn_code}</Text>}
                                    </View>
                                    <Text style={[styles.itemQty, { color: colors.text }]}>{`${l.quantity}`}</Text>
                                </View>
                            ))}
                    </View>

                    <Text style={[styles.section, { color: colors.textSecondary }]}>
                        {data!.lrs.length ? `LRs (${data!.lrs.length})` : 'No LR yet'}
                    </Text>
                    {data!.lrs.map((l, i) => {
                        const others = l.invoices.filter(x => x !== row.name).length;
                        const att = l.document_id ? files[l.document_id] : null;
                        const read = l.document_id ? reads[l.document_id] : undefined;
                        return (
                            <View key={`${l.job_id}-${i}`}
                                style={[styles.lr, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border }]}>
                                <View style={[styles.lrEdge, { backgroundColor: DONE }]} />
                                <TouchableOpacity activeOpacity={0.85}
                                    onPress={() => router.push({ pathname: '/team/[id]', params: { id: l.job_id } })}
                                    style={styles.lrHead}>
                                    <View style={[styles.lrIcon, { backgroundColor: `${DONE}24` }]}>
                                        <Ionicons name={l.mime?.includes('pdf') ? 'document-text' : 'image'} size={20} color={DONE} />
                                    </View>
                                    <View style={{ flex: 1, gap: 2 }}>
                                        <Text style={[styles.lrNo, { color: colors.text }]}>LR {l.lr_no || '(no number)'}</Text>
                                        <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
                                            {[l.transporter, dmy(l.lr_date), others ? `also ${others} other invoice${others > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')}
                                        </Text>
                                        <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
                                            {[l.filename, l.filed_by ? `by ${l.filed_by}` : '', dmy(l.filed_at)].filter(Boolean).join(' · ')}
                                        </Text>
                                    </View>
                                    <Ionicons name="chatbubbles-outline" size={18} color={colors.primary} style={{ marginRight: 12 }} />
                                </TouchableOpacity>
                                {att && (
                                    <View style={styles.lrBody}>
                                        <TeamImage a={att} colors={colors} width={Math.min(screenWidth - 32 - 28, 420)} />
                                        <LrReading l={l} read={read} colors={colors}
                                            onRead={() => readImage(l)} onFill={add => fillIn(l, add)} />
                                    </View>
                                )}
                            </View>
                        );
                    })}
                </ScrollView>
            )}
            {row && (
                <ConfirmDispatch visible={asking} row={row} busy={busy}
                    onCancel={() => setAsking(false)} onConfirm={dispatch} />
            )}
        </View>
    );
}

/** What the LR's image says, beside what is filed: reading it, what it would fill in, and where it differs. */
function LrReading({ l, read, colors, onRead, onFill }: {
    l: LrEntry; read?: Reading; colors: typeof Colors.light; onRead: () => void; onFill: (add: Record<string, string>) => void;
}) {
    if (read?.busy) {
        return (
            <View style={styles.reading}>
                <ActivityIndicator color={colors.primary} />
                <Text style={[styles.meta, { color: colors.textSecondary }]}>Reading the image…</Text>
            </View>
        );
    }
    if (!read || read.error || !read.data) {
        return (
            <View style={styles.reading}>
                {!!read?.error && <Text style={[styles.meta, { color: colors.warning, flex: 1 }]}>{read.error}</Text>}
                <TouchableOpacity onPress={onRead} hitSlop={8}>
                    <Text style={[styles.readLink, { color: colors.primary }]}>{read?.error ? 'Try again' : 'Read the image'}</Text>
                </TouchableOpacity>
            </View>
        );
    }
    const d = read.data;
    const add = fillable(l, d);
    const diff = differences(l, d);
    const said = [d.fields.lr_no && `LR ${d.fields.lr_no}`, d.fields.transporter, d.fields.lr_date && dmy(d.fields.lr_date)].filter(Boolean).join(' · ');
    return (
        <View style={{ gap: 6 }}>
            <Text style={[styles.meta, { color: colors.textSecondary }]}>
                {said ? `The image says: ${said}` : 'Nothing could be read from this image.'}
            </Text>
            {Object.keys(add).length > 0 && (
                <TouchableOpacity onPress={() => onFill(add)} style={[styles.fill, { backgroundColor: colors.primary }]}>
                    <Ionicons name="sparkles-outline" size={16} color="#FFF" />
                    <Text style={styles.fillText}>Fill in {Object.keys(add).map(k => k === 'lr_no' ? 'LR no' : k === 'lr_date' ? 'date' : 'transporter').join(', ')}</Text>
                </TouchableOpacity>
            )}
            {diff.length > 0 && (
                <Text style={[styles.meta, { color: colors.warning }]}>The image differs from what is filed: {diff.join(', ')}. Check it.</Text>
            )}
            {!!d.note && <Text style={[styles.meta, { color: colors.textSecondary }]}>{d.note}</Text>}
            {!Object.keys(add).length && !diff.length && !!said && (
                <Text style={[styles.meta, { color: colors.success }]}>Matches what is filed.</Text>
            )}
            <TouchableOpacity onPress={onRead} hitSlop={8}><Text style={[styles.readLink, { color: colors.primary }]}>Read again</Text></TouchableOpacity>
        </View>
    );
}

function Facts({ facts, colors }: { facts: [string, string][]; colors: typeof Colors.light }) {
    return (
        <View style={styles.facts}>
            {facts.filter(([, v]) => v).map(([k, v]) => (
                <View key={k} style={styles.fact}>
                    <Text style={[styles.factKey, { color: colors.textSecondary }]}>{k}</Text>
                    <Text style={[styles.factValue, { color: colors.text }]} numberOfLines={1}>{v}</Text>
                </View>
            ))}
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    pad: { padding: 16, gap: 12, paddingBottom: 40 },
    card: { borderWidth: 1, borderRadius: Radius.lg, padding: 16, gap: 16 },
    cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    status: { borderRadius: Radius.pill, paddingHorizontal: 12, paddingVertical: 5 },
    statusText: { fontSize: 12.5, fontWeight: '800' },
    total: { fontSize: 18, fontWeight: '800', flexShrink: 1 },
    customer: { fontSize: 18, fontWeight: '900', lineHeight: 24 },
    facts: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 },
    fact: { width: '50%', paddingRight: 8 },
    factKey: { fontSize: 11, fontWeight: '700' },
    factValue: { fontSize: 14.5, fontWeight: '800', marginTop: 2 },
    actions: { flexDirection: 'row', gap: 10 },
    action: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 16, height: 52 },
    outline: { borderWidth: 1 },
    actionText: { color: '#FFF', fontSize: 15, fontWeight: '800' },
    section: { fontSize: 14, fontWeight: '800', marginTop: 4 },
    lr: { borderWidth: 1, borderRadius: 18, overflow: 'hidden', paddingVertical: 12, gap: 10 },
    lrHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    lrBody: { paddingHorizontal: 14, paddingLeft: 18, gap: 8 },
    reading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    readLink: { fontSize: 13, fontWeight: '800' },
    fill: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9 },
    fillText: { color: '#FFF', fontSize: 13, fontWeight: '800' },
    lrEdge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4 },
    lrIcon: { width: 40, height: 40, borderRadius: 12, justifyContent: 'center', alignItems: 'center', marginLeft: 16 },
    lrNo: { fontSize: 14.5, fontWeight: '800' },
    meta: { fontSize: 12, fontWeight: '600' },
    itemsCard: { borderWidth: 1, borderRadius: 18, padding: 14, gap: 12 },
    itemRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    itemName: { fontSize: 14, fontWeight: '700' },
    itemQty: { fontSize: 15, fontWeight: '800', minWidth: 48, textAlign: 'right' },
    notice: { flexDirection: 'row', alignItems: 'center', gap: 10, margin: 14, padding: 14, borderWidth: 1, borderRadius: Radius.md },
    noticeText: { flex: 1, fontSize: 14, fontWeight: '600' },
});
