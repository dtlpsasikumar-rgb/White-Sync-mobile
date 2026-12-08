import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Radius, toneFor, manrope } from '@/constants/theme';
import { rupees, type FileRead } from '@/services/attachmentsApi';

type Props = {
    /** The item codes already on the order. */
    orderItems: string[];
    /** What SmartOps read from each file on the order (null until loaded). */
    reads: FileRead[] | null;
    theme: 'light' | 'dark';
};

/**
 * The lines SmartOps read from a Customer PO file that are not an item on this order yet, under
 * the PO's own wording -- shown in the Items card so every line of the PDF/photo is visible
 * beside the order's items. ERPNext still needs a real catalogue item for an Items row, so
 * these are only shown, with why SmartOps could not choose one.
 */
export function FromFileLines({ orderItems, reads, theme }: Props) {
    const colors = Colors[theme];
    const have = new Set(orderItems);
    const seen = new Set<string>();
    const missing = (reads ?? [])
        .flatMap(r => (r.state === 'read' ? r.lines : []))
        .filter(ln => !(ln.item_code && have.has(ln.item_code)))
        .filter(ln => {
            const key = (ln.description || '').trim().toLowerCase();
            if (!key || seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    if (!missing.length) return null;
    const warn = toneFor(theme, '#D99A14');

    return (
        <View style={[styles.box, { borderColor: warn + '66', backgroundColor: warn + '12' }]}>
            <View style={styles.head}>
                <Ionicons name="document-text-outline" size={14} color={warn} />
                <Text style={[styles.title, { color: warn }]}>
                    From the PO file, not an item on this order yet ({missing.length})
                </Text>
            </View>
            {missing.map((ln, i) => (
                <View key={`${ln.description}-${i}`} style={[styles.row, { borderTopColor: colors.border }]}>
                    <View style={{ flex: 1 }}>
                        <Text style={[styles.name, { color: colors.text }]}>{ln.description}</Text>
                        <Text style={[styles.muted, { color: colors.textSecondary }]}>
                            {ln.item_code ? `Matched ${ln.item_code}, not added yet`
                                : ln.match === 'ambiguous' ? 'Several items could fit: pick the right one'
                                    : 'No catalogue item found: add one for it'}
                        </Text>
                        {ln.qty !== null && (
                            <Text style={[styles.muted, { color: colors.textSecondary, marginTop: 4 }]}>
                                {ln.qty} {ln.uom || 'Nos'}{ln.rate ? ` × ${rupees(ln.rate)}` : ''}
                            </Text>
                        )}
                    </View>
                    {!!ln.rate && ln.qty !== null && (
                        <Text style={[styles.amount, { color: colors.textSecondary }]}>{rupees(ln.rate * ln.qty)}</Text>
                    )}
                </View>
            ))}
        </View>
    );
}

const styles = StyleSheet.create({
    box: { marginTop: 14, borderWidth: 1, borderStyle: 'dashed', borderRadius: Radius.md, padding: 12 },
    head: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 },
    title: { fontSize: 12, fontFamily: manrope('w800'), flex: 1 },
    row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingTop: 10, borderTopWidth: 1 },
    name: { fontSize: 14, fontFamily: manrope('w800') },
    muted: { fontSize: 12, fontFamily: manrope('w600') },
    amount: { fontSize: 14, fontFamily: manrope('w800') },
});
