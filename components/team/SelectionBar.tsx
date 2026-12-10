/**
 * The bar that replaces nothing: it sits under the header while messages are chosen
 * ("3 chosen  [Delete] [Share]  ✕"). Hold a message to start, tap to add or remove, ✕ to stop.
 * Delete is offered only when every chosen message is one the person may delete (their own).
 */

import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Radius } from '@/constants/theme';

export function SelectionBar({ count, colors, onShare, onClear, onDelete }: {
    count: number; colors: typeof Colors.light; onShare: () => void; onClear: () => void;
    /** Present only when every chosen message may be deleted by this person. */
    onDelete?: () => void;
}) {
    return (
        <View style={[styles.bar, { backgroundColor: colors.primarySoft, borderBottomColor: colors.border }]}>
            <TouchableOpacity onPress={onClear} hitSlop={10} accessibilityLabel="Stop choosing">
                <Ionicons name="close" size={22} color={colors.primaryVariant} />
            </TouchableOpacity>
            <Text style={[styles.count, { color: colors.primaryVariant }]}>{count === 1 ? '1 chosen' : `${count} chosen`}</Text>
            {onDelete && (
                <TouchableOpacity onPress={onDelete} activeOpacity={0.85} accessibilityLabel="Delete chosen messages"
                    style={[styles.delete, { borderColor: colors.danger }]}>
                    <Ionicons name="trash-outline" size={17} color={colors.danger} />
                    <Text style={[styles.deleteText, { color: colors.danger }]}>Delete</Text>
                </TouchableOpacity>
            )}
            <TouchableOpacity onPress={onShare} activeOpacity={0.85} style={[styles.share, { backgroundColor: colors.primary }]}>
                <Ionicons name="share-social-outline" size={17} color="#FFF" />
                <Text style={styles.shareText}>Share</Text>
            </TouchableOpacity>
        </View>
    );
}

const styles = StyleSheet.create({
    bar: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
    count: { flex: 1, fontSize: 15, fontWeight: '800' },
    share: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: Radius.pill, paddingHorizontal: 16, paddingVertical: 8 },
    shareText: { color: '#FFF', fontSize: 14, fontWeight: '800' },
    delete: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: Radius.pill, borderWidth: 1.5, paddingHorizontal: 14, paddingVertical: 7 },
    deleteText: { fontSize: 14, fontWeight: '800' },
});
