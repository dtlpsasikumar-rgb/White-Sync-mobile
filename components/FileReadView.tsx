import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Radius, toneFor, manrope } from '@/constants/theme';
import { dmyDate, FileRead, ReadLine, rupees } from '@/services/attachmentsApi';

type Props = {
    read: FileRead | undefined;
    theme: 'light' | 'dark';
    /** What the reference is called: "PO no" on a Customer PO, "Bill no" on a visit bill. */
    refLabel?: string;
    partyLabel?: string;
    /** The item codes already on the order. When given, each line says whether it is on the order. */
    orderItems?: string[];
};

/** What SmartOps read from one attached file, and where it differs from the record. */
export function FileReadView({ read, theme, refLabel = 'PO no', partyLabel = 'Customer', orderItems }: Props) {
    const colors = Colors[theme];
    const [showLines, setShowLines] = useState(false);
    const warn = toneFor(theme, '#D99A14');
    const bad = toneFor(theme, '#C8423B');
    const good = toneFor(theme, '#2F7D5B');

    if (!read) {
        return <Text style={[styles.muted, { color: colors.textSecondary }]}>Not read yet — SmartOps picks it up in a few minutes.</Text>;
    }
    if (read.state === 'reading') {
        return (
            <View style={styles.row}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={[styles.muted, { color: colors.textSecondary }]}>Reading the file…</Text>
            </View>
        );
    }
    if (read.state !== 'read') {
        const why = read.state === 'unreadable' ? 'Not a document SmartOps can read.'
            : read.state === 'failed' ? 'SmartOps could not fetch the file; it will try again.'
                : 'Nothing could be read from this file.';
        return (
            <View style={styles.row}>
                <Ionicons name="alert-circle-outline" size={15} color={bad} />
                <Text style={[styles.muted, { color: colors.textSecondary, flex: 1 }]}>{why}</Text>
            </View>
        );
    }

    const values: [string, string][] = [
        [refLabel, read.ref || ''],
        ['Date', dmyDate(read.date)],
        [partyLabel, read.party || ''],
        ['Amount', rupees(read.total)],
    ].filter(([, v]) => v) as [string, string][];

    const onOrder = (ln: ReadLine) => !!ln.item_code && !!orderItems?.includes(ln.item_code);
    const onOrderCount = read.lines.filter(onOrder).length;
    /** Where a file line stands against the order: on it, matched but not on it, or no item found. */
    const lineStatus = (ln: ReadLine): { icon: 'checkmark-circle' | 'alert-circle' | 'help-circle'; tone: string; text: string } => {
        if (onOrder(ln)) {
            return {
                icon: 'checkmark-circle', tone: good,
                text: `On the order · ${ln.item_code}${ln.match === 'likely' ? ' · best pick, please check' : ''}`,
            };
        }
        if (ln.item_code) {
            return { icon: 'alert-circle', tone: warn, text: `Matched ${ln.item_code}, but it is not on the order yet` };
        }
        // Several items could fit (a person picks) is less severe than no item at all.
        return { icon: 'help-circle', tone: ln.match === 'ambiguous' ? warn : bad, text: ln.note || 'No item chosen. Add it to the order by hand.' };
    };

    return (
        <View style={{ gap: 8 }}>
            <View style={styles.row}>
                <Ionicons name="scan-outline" size={14} color={colors.primary} />
                <Text style={[styles.caption, { color: colors.textSecondary }]}>Read from the file</Text>
            </View>
            {values.length ? (
                <View style={styles.grid}>
                    {values.map(([k, v]) => (
                        <View key={k} style={styles.cell}>
                            <Text style={[styles.key, { color: colors.textSecondary }]}>{k}</Text>
                            <Text style={[styles.value, { color: colors.text }]} numberOfLines={2}>{v}</Text>
                        </View>
                    ))}
                </View>
            ) : (
                <Text style={[styles.muted, { color: colors.textSecondary }]}>No PO number, date or amount found on it.</Text>
            )}

            {read.lines.length > 0 && (
                <View>
                    <TouchableOpacity style={styles.row} onPress={() => setShowLines(s => !s)} hitSlop={6}>
                        <Text style={[styles.link, { color: colors.primary }]}>
                            {read.lines.length} item line{read.lines.length === 1 ? '' : 's'}
                        </Text>
                        {orderItems && (
                            <Text style={[styles.link, { color: onOrderCount === read.lines.length ? good : warn }]}>
                                · {onOrderCount} on the order
                            </Text>
                        )}
                        <Ionicons name={showLines ? 'chevron-up' : 'chevron-down'} size={14} color={colors.primary} />
                    </TouchableOpacity>
                    {showLines && read.lines.map((ln, i) => {
                        const st = orderItems ? lineStatus(ln) : null;
                        return (
                            <View key={i} style={[styles.lineBlock, { borderTopColor: colors.border }]}>
                                <View style={styles.lineRow}>
                                    <Text style={[styles.lineText, { color: colors.text, flex: 1 }]} numberOfLines={2}>{ln.description || ln.item_code}</Text>
                                    <Text style={[styles.lineText, { color: colors.textSecondary }]}>
                                        {ln.qty !== null ? `${ln.qty}${ln.uom ? ' ' + ln.uom : ''}` : ''}
                                        {ln.amount ? `  ${rupees(ln.amount)}` : ''}
                                    </Text>
                                </View>
                                {st && (
                                    <View style={styles.statusRow}>
                                        <Ionicons name={st.icon} size={13} color={st.tone} style={{ marginTop: 1 }} />
                                        <Text style={[styles.statusText, { color: st.tone }]} numberOfLines={4}>{st.text}</Text>
                                    </View>
                                )}
                            </View>
                        );
                    })}
                </View>
            )}

            {read.differences.length > 0 ? (
                <View style={[styles.diffBox, { backgroundColor: warn + '1A', borderColor: warn + '55' }]}>
                    <View style={styles.row}>
                        <Ionicons name="warning-outline" size={15} color={warn} />
                        <Text style={[styles.diffTitle, { color: warn }]}>
                            {read.differences.length} difference{read.differences.length === 1 ? '' : 's'} from the order
                        </Text>
                    </View>
                    {read.differences.map((d, i) => (
                        <Text key={i} style={[styles.diffText, { color: colors.text }]}>• {d}</Text>
                    ))}
                </View>
            ) : refLabel === 'PO no' ? (
                <View style={styles.row}>
                    <Ionicons name="checkmark-circle-outline" size={15} color={good} />
                    <Text style={[styles.muted, { color: colors.textSecondary }]}>Matches the order</Text>
                </View>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    muted: { fontSize: 12, fontFamily: manrope('w600') },
    caption: { fontSize: 11, fontFamily: manrope('w800'), textTransform: 'uppercase', letterSpacing: 0.4 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
    cell: { width: '50%', paddingRight: 8, minWidth: 0 },
    key: { fontSize: 11, fontFamily: manrope('w700') },
    value: { fontSize: 13, fontFamily: manrope('w800'), marginTop: 1 },
    link: { fontSize: 12, fontFamily: manrope('w800') },
    lineBlock: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 6, gap: 3 },
    lineRow: { flexDirection: 'row', gap: 8 },
    lineText: { fontSize: 12, fontFamily: manrope('w600') },
    statusRow: { flexDirection: 'row', gap: 5, alignItems: 'flex-start' },
    statusText: { flex: 1, fontSize: 11.5, fontFamily: manrope('w700'), lineHeight: 16 },
    diffBox: { borderWidth: 1, borderRadius: Radius.md, padding: 10, gap: 4 },
    diffTitle: { fontSize: 12, fontFamily: manrope('w800') },
    diffText: { fontSize: 12, fontFamily: manrope('w600'), lineHeight: 17 },
});
