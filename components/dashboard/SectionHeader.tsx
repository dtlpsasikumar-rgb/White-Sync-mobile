/**
 * SectionHeader.tsx — the label above each Home-screen section (Quotations,
 * Quotation Performance, Quick Actions, …).
 *
 * Exists so grouping a section is a one-line addition instead of another hand-rolled
 * `<View><Text>…` block per section, and so every section title reads at the same size
 * and weight.
 */

import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Radius, manrope } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useResponsive } from '@/hooks/useResponsive';

export function SectionHeader({
    title,
    subtitle,
    icon,
    accentBar,
    actionLabel,
    onAction,
}: {
    title: string;
    subtitle?: string;
    icon?: keyof typeof Ionicons.glyphMap;
    /** A short terracotta bar before the title instead of an icon tile. */
    accentBar?: boolean;
    actionLabel?: string;
    onAction?: () => void;
}) {
    const colorScheme = useColorScheme();
    const theme = colorScheme ?? 'light';
    const colors = Colors[theme];
    const { s, vs, ms } = useResponsive();

    return (
        <View style={[styles.row, { paddingHorizontal: s(16), marginBottom: vs(10) }]}>
            {accentBar ? (
                <View style={{ width: 4, height: ms(30), borderRadius: 2, backgroundColor: colors.primary }} />
            ) : icon ? (
                <View style={[styles.iconWrap, { width: ms(34), height: ms(34), borderRadius: Radius.md, backgroundColor: colors.primarySoft }]}>
                    <Ionicons name={icon} size={ms(17)} color={colors.primary} />
                </View>
            ) : null}
            <View style={{ flex: 1 }}>
                <Text style={[styles.title, { fontSize: ms(15), color: colors.text }]} numberOfLines={1} maxFontSizeMultiplier={1.25}>{title}</Text>
                {subtitle ? (
                    <Text style={[styles.subtitle, { fontSize: ms(11), color: colors.textSecondary }]}>
                        {subtitle}
                    </Text>
                ) : null}
            </View>
            {actionLabel && onAction ? (
                <Pressable onPress={onAction} hitSlop={8} style={styles.action}>
                    <Text style={[styles.actionText, { fontSize: ms(12), color: colors.primary }]}>
                        {actionLabel}
                    </Text>
                    <Ionicons name="chevron-forward" size={ms(14)} color={colors.primary} />
                </Pressable>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
    },
    iconWrap: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    title: {
        fontFamily: manrope('w800'),
    },
    subtitle: {
        fontFamily: manrope('w500'),
        marginTop: 2,
    },
    action: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2,
    },
    actionText: {
        fontFamily: manrope('w800'),
    },
});
