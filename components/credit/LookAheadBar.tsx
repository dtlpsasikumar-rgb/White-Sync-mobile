/**
 * "Plan ahead" bar for Incentive risk: a track with a stop every 10 days -- Today, 10, 20 ... 60 --
 * and a thumb you drag (or tap a stop) to see the same table worked out for that day, assuming
 * nothing is paid in between. It only picks the stop; the screen does the loading.
 */

import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, LayoutChangeEvent, PanResponder, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Shadow } from '@/constants/theme';

type ThemeColors = typeof Colors.light;

export const AHEAD_STOPS = [0, 10, 20, 30, 40, 50, 60] as const;
export type Ahead = typeof AHEAD_STOPS[number];

const THUMB = 28;

export const aheadLabel = (d: number) => (d === 0 ? 'Today' : `${d} days`);
/** The short label under a stop: the bar has seven, so only the number. */
const stopLabel = (d: number) => (d === 0 ? 'Today' : String(d));

export function LookAheadBar({ value, onChange, busy, theme, colors, selectedInvoices, onSelectInvoice, onClearInvoice }: {
    value: Ahead; onChange: (v: Ahead) => void; busy?: boolean;
    theme: 'light' | 'dark'; colors: ThemeColors;
    selectedInvoices?: string[];
    onSelectInvoice?: () => void;
    onClearInvoice?: () => void;
}) {
    const picked = selectedInvoices?.length ?? 0;
    const [width, setWidth] = useState(0);
    const span = Math.max(1, width - THUMB);                 // where the thumb's left edge can go
    const x = useRef(new Animated.Value(0)).current;
    const start = useRef(0);
    const live = useRef({ span, value, onChange });
    live.current = { span, value, onChange };

    const xFor = (v: Ahead) => (AHEAD_STOPS.indexOf(v) / (AHEAD_STOPS.length - 1)) * span;

    // Follow the chosen stop (a tap, or the screen resetting it).
    useEffect(() => {
        Animated.spring(x, { toValue: xFor(value), useNativeDriver: false, bounciness: 4, speed: 18 }).start();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value, span]);

    const nearest = (px: number): Ahead => {
        const s = live.current.span;
        const i = Math.round((Math.min(Math.max(px, 0), s) / s) * (AHEAD_STOPS.length - 1));
        return AHEAD_STOPS[i];
    };

    const pan = useRef(PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,       // keep the drag; the list must not take it
        onPanResponderGrant: () => {
            x.stopAnimation(v => { start.current = v; });
        },
        onPanResponderMove: (_e, g) => {
            const s = live.current.span;
            x.setValue(Math.min(Math.max(start.current + g.dx, 0), s));
        },
        onPanResponderRelease: (_e, g) => {
            const s = live.current.span;
            const stop = nearest(Math.min(Math.max(start.current + g.dx, 0), s));
            if (stop === live.current.value) {
                Animated.spring(x, { toValue: (AHEAD_STOPS.indexOf(stop) / (AHEAD_STOPS.length - 1)) * s, useNativeDriver: false }).start();
            } else {
                live.current.onChange(stop);
            }
        },
    })).current;

    const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

    return (
        <View style={[styles.card, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.head}>
                <Ionicons name="calendar-outline" size={17} color={colors.primary} />
                <Text style={[styles.title, { color: colors.text }]}>Plan ahead</Text>
                {busy ? <ActivityIndicator size="small" color={colors.primary} /> : null}
                <Text style={[styles.value, { color: value === 0 ? colors.textSecondary : colors.primary }]}>
                    {value === 0 ? 'where things stand today' : `${aheadLabel(value)} from now · if nothing is paid by then`}
                </Text>
            </View>

            <View style={styles.trackWrap} onLayout={onLayout} {...pan.panHandlers}>
                <View style={[styles.track, { backgroundColor: colors.surfaceSecondary }]} />
                <Animated.View style={[styles.fill, { backgroundColor: colors.primary, width: x }]} />
                {AHEAD_STOPS.map((s, i) => (
                    <View key={s} pointerEvents="none"
                        style={[styles.notch, {
                            left: (i / (AHEAD_STOPS.length - 1)) * span + THUMB / 2 - 3,
                            backgroundColor: s <= value ? colors.primary : colors.border,
                        }]} />
                ))}
                <Animated.View style={[styles.thumb, Shadow.card(theme), {
                    transform: [{ translateX: x }], backgroundColor: colors.surface, borderColor: colors.primary,
                }]}>
                    <Ionicons name="swap-horizontal" size={15} color={colors.primary} />
                </Animated.View>
            </View>

            <View style={styles.labels}>
                {AHEAD_STOPS.map(s => (
                    <TouchableOpacity key={s} onPress={() => onChange(s)} hitSlop={8} activeOpacity={0.7}
                        accessibilityRole="button" accessibilityLabel={`Show ${aheadLabel(s)}${s === 0 ? '' : ' from now'}`}>
                        <Text style={[styles.label, { color: s === value ? colors.primary : colors.textSecondary, fontWeight: s === value ? '800' : '600' }]}>
                            {stopLabel(s)}
                        </Text>
                    </TouchableOpacity>
                ))}
            </View>

            {onSelectInvoice && (
                <View style={[styles.invRow, { borderTopColor: colors.border }]}>
                    <TouchableOpacity onPress={onSelectInvoice} activeOpacity={0.75} style={styles.invBtn} accessibilityRole="button">
                        <Ionicons name="documents-outline" size={14} color={picked ? colors.primary : colors.textSecondary} />
                        <Text style={[styles.invLabel, { color: picked ? colors.text : colors.textSecondary }]} numberOfLines={1}>
                            {picked === 0 ? 'Choose invoices' : picked === 1 ? selectedInvoices![0] : `${picked} invoices selected`}
                        </Text>
                        <View style={[styles.invPill, { backgroundColor: picked ? colors.primarySoft : colors.surfaceSecondary }]}>
                            <Text style={[styles.invPillText, { color: picked ? colors.primary : colors.textSecondary }]}>
                                {picked ? 'Change' : 'All invoices'}
                            </Text>
                            <Ionicons name="chevron-down" size={12} color={picked ? colors.primary : colors.textSecondary} />
                        </View>
                    </TouchableOpacity>
                    {picked > 0 && onClearInvoice && (
                        <TouchableOpacity onPress={onClearInvoice} hitSlop={8} style={{ paddingLeft: 4 }} accessibilityLabel="Clear selected invoices">
                            <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
                        </TouchableOpacity>
                    )}
                </View>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    card: { borderRadius: 16, borderWidth: 1, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 10, gap: 6 },
    head: { flexDirection: 'row', alignItems: 'center', gap: 7 },
    title: { fontSize: 14, fontWeight: '800' },
    value: { flex: 1, textAlign: 'right', fontSize: 11.5, fontWeight: '700' },
    trackWrap: { height: 40, justifyContent: 'center' },
    track: { position: 'absolute', left: THUMB / 2, right: THUMB / 2, height: 6, borderRadius: 3 },
    fill: { position: 'absolute', left: THUMB / 2, height: 6, borderRadius: 3 },
    notch: { position: 'absolute', top: 17, width: 6, height: 6, borderRadius: 3 },
    thumb: {
        position: 'absolute', left: 0, top: 6, width: THUMB, height: THUMB, borderRadius: THUMB / 2,
        borderWidth: 2, alignItems: 'center', justifyContent: 'center',
    },
    labels: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 2 },
    label: { fontSize: 12 },
    invRow: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, marginTop: 2 },
    invBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 7 },
    invLabel: { flex: 1, fontSize: 12.5, fontWeight: '700' },
    invPill: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingVertical: 4, paddingHorizontal: 10 },
    invPillText: { fontSize: 11.5, fontWeight: '800' },
});
