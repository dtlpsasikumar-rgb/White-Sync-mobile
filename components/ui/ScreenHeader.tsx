import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Gradients, Radius, manrope } from '@/constants/theme';
import { useResponsive } from '@/hooks/useResponsive';

type Props = {
    title: string;
    subtitle?: string;
    onBack?: () => void;
    /** Icon button on the right (e.g. filters). */
    rightIcon?: keyof typeof Ionicons.glyphMap;
    onRightPress?: () => void;
    /** Free-form content on the right; used instead of rightIcon. */
    right?: React.ReactNode;
    /** Content under the title row — search bars, filter pills, summary tiles. */
    children?: React.ReactNode;
    /** 'left' puts the title beside the back button (redesigned screens); default is centred. */
    align?: 'center' | 'left';
};

/**
 * The one header every screen uses: charcoal band, rounded bottom edge, white
 * title, a soft terracotta glow. Keep screen content out of here; pass only the title row and any
 * search or filter controls via `children`.
 */
export function ScreenHeader({ title, subtitle, onBack, rightIcon, onRightPress, right, children, align = 'center' }: Props) {
    const insets = useSafeAreaInsets();
    const { ms } = useResponsive();

    return (
        <LinearGradient
            colors={Gradients.brand}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[styles.wrap, { paddingTop: insets.top + 10 }]}
        >
            <StatusBar style="light" />
            {/* The glow is clipped by its own layer so the header keeps its shadow
                and anything that hangs below it (dropdowns) is not cut off. */}
            <View pointerEvents="none" style={styles.glowClip}>
                <View style={styles.glow} />
            </View>
            <View style={styles.row}>
                {onBack ? (
                    <TouchableOpacity onPress={onBack} activeOpacity={0.8} style={styles.iconBtn} hitSlop={8}>
                        <Ionicons name="chevron-back" size={22} color="#FFF" />
                    </TouchableOpacity>
                ) : align === 'left' ? null : (
                    <View style={styles.iconSpacer} />
                )}

                <View style={[styles.titleWrap, align === 'left' && styles.titleLeft]}>
                    <Text style={[styles.title, { fontSize: ms(19) }]} numberOfLines={1} maxFontSizeMultiplier={1.25}>{title}</Text>
                    {subtitle ? <Text style={styles.subtitle} numberOfLines={1} maxFontSizeMultiplier={1.25}>{subtitle}</Text> : null}
                </View>

                {right ? (
                    right
                ) : rightIcon && onRightPress ? (
                    <TouchableOpacity onPress={onRightPress} activeOpacity={0.8} style={styles.iconBtn} hitSlop={8}>
                        <Ionicons name={rightIcon} size={20} color="#FFF" />
                    </TouchableOpacity>
                ) : align === 'left' ? null : (
                    <View style={styles.iconSpacer} />
                )}
            </View>
            {children ? <View style={styles.body}>{children}</View> : null}
        </LinearGradient>
    );
}

const styles = StyleSheet.create({
    wrap: {
        paddingHorizontal: 16,
        paddingBottom: 18,
        borderBottomLeftRadius: Radius.xl,
        borderBottomRightRadius: Radius.xl,
        shadowColor: '#1F2421',
        shadowOpacity: 0.25,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 8 },
        elevation: 8,
        zIndex: 10,
    },
    row: { flexDirection: 'row', alignItems: 'center' },
    iconBtn: {
        width: 40,
        height: 40,
        borderRadius: 14,
        backgroundColor: 'rgba(255,255,255,0.08)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.16)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    iconSpacer: { width: 40, height: 40 },
    titleWrap: { flex: 1, minWidth: 0, alignItems: 'center', paddingHorizontal: 8 },
    titleLeft: { alignItems: 'flex-start', paddingHorizontal: 12 },
    glowClip: { ...StyleSheet.absoluteFill, overflow: 'hidden', borderBottomLeftRadius: Radius.xl, borderBottomRightRadius: Radius.xl },
    glow: { position: 'absolute', width: 180, height: 180, borderRadius: 90, right: -60, top: -70, backgroundColor: 'rgba(228,87,46,0.18)' },
    title: { color: '#FFF', fontFamily: manrope('w800'), letterSpacing: -0.2 },
    subtitle: { color: '#A79C8E', fontSize: 11, fontFamily: manrope('w600'), marginTop: 2 },
    body: { marginTop: 14 },
});
