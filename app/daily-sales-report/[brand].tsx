import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { Colors, Radius, Shadow, manrope } from '@/constants/theme';
import { useResponsive } from '@/hooks/useResponsive';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { DailySummaryRow, brandLabel, getDailySummary } from '@/services/dailySalesReportApi';

type DisplayUnit = 'absolute' | 'lacs';

function formatAmount(value: number | undefined, display: DisplayUnit) {
    const divisor = display === 'lacs' ? 100000 : 1;
    const n = (value || 0) / divisor;
    return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const BreakdownRow = ({ label, caption, value, alt, colors, styles }: any) => (
    <View style={[styles.bRow, alt && { backgroundColor: colors.surfaceSecondary }]}>
        <View>
            <Text style={[styles.bRowLabel, { color: colors.text }]}>{label}</Text>
            <Text style={[styles.bRowCaption, { color: colors.textSecondary }]}>{caption}</Text>
        </View>
        <Text style={[styles.bRowValue, { color: colors.text }]}>{value}</Text>
    </View>
);

export default function BrandDetailScreen() {
    const router = useRouter();
    const params = useLocalSearchParams<{ brand: string; fiscalYear: string; month: string; date: string; salesExecutive?: string; display?: string }>();
    const colorScheme = useColorScheme();
    const theme = colorScheme ?? 'light';
    const colors = Colors[theme];
    const { s, vs, ms } = useResponsive();
    const styles = useMemo(() => getStyles({ s, vs, ms }), [s, vs, ms]);

    const display: DisplayUnit = params.display === 'absolute' ? 'absolute' : 'lacs';
    const unitSuffix = display === 'lacs' ? ' L' : '';

    const [row, setRow] = useState<DailySummaryRow | null>(null);
    const [loading, setLoading] = useState(true);

    const loadRow = async () => {
        setLoading(true);
        const res = await getDailySummary({
            fiscalYear: params.fiscalYear,
            month: params.month,
            date: params.date,
            salesExecutive: params.salesExecutive,
        });
        if (res.ok) {
            const match = res.data.rows.find(r => r.brand === params.brand) || null;
            setRow(match);
        }
        setLoading(false);
    };

    useEffect(() => { loadRow(); }, [params.brand, params.fiscalYear, params.month, params.date, params.salesExecutive]);

    const loadRowRef = useRef(loadRow);
    loadRowRef.current = loadRow;
    useFocusEffect(useCallback(() => { loadRowRef.current(); }, []));

    return (
        <View style={[styles.container, { backgroundColor: colors.background }]}>
            <Stack.Screen options={{ headerShown: false }} />

            <ScreenHeader
                title={brandLabel(params.brand || '').toUpperCase()}
                onBack={() => router.canGoBack() ? router.back() : router.replace('/home')}
            />

            {loading ? (
                <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 60 }} />
            ) : !row ? (
                <View style={styles.emptyState}>
                    <Ionicons name="alert-circle-outline" size={40} color={colors.textSecondary} />
                    <Text style={[styles.emptyText, { color: colors.textSecondary }]}>No data for this brand in the selected period.</Text>
                </View>
            ) : (
                <ScrollView contentContainerStyle={styles.scrollContent}>
                    <View style={[styles.statCard, { backgroundColor: colors.danger + '1A', borderColor: colors.danger + '33' }]}>
                        <View style={styles.statTop}>
                            <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Payment Pending</Text>
                            <View style={[styles.statIconCircle, { backgroundColor: colors.danger + '29' }]}>
                                <Ionicons name="warning-outline" size={15} color={colors.danger} />
                            </View>
                        </View>
                        <Text style={[styles.statValue, { color: colors.danger }]}>₹{formatAmount(row.payment_pending, display)}{unitSuffix}</Text>
                        <Text style={[styles.statCaption, { color: colors.textSecondary }]}>Requires immediate attention</Text>
                    </View>

                    <View style={[styles.sectionHeader, { backgroundColor: colors.primarySoft }]}>
                        <Ionicons name="bar-chart-outline" size={15} color={colors.primary} />
                        <Text style={[styles.sectionHeaderText, { color: colors.text }]}>Sales Breakdown</Text>
                    </View>
                    <View style={[styles.breakdownList, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border }]}>
                        <BreakdownRow label="As On Date" caption="Today's figures" value={`₹${formatAmount(row.sales_as_on, display)}${unitSuffix}`} colors={colors} styles={styles} />
                        <BreakdownRow label="Up to Date" caption="Current month" value={`₹${formatAmount(row.sales_mtd, display)}${unitSuffix}`} alt colors={colors} styles={styles} />
                        <BreakdownRow label="FY Up to Date" caption="Financial year" value={`₹${formatAmount(row.sales_fytd, display)}${unitSuffix}`} colors={colors} styles={styles} />
                    </View>

                    <View style={[styles.sectionHeader, { backgroundColor: colors.primarySoft }]}>
                        <Ionicons name="wallet-outline" size={15} color={colors.primary} />
                        <Text style={[styles.sectionHeaderText, { color: colors.text }]}>Collection Breakdown</Text>
                    </View>
                    <View style={[styles.breakdownList, Shadow.card(theme), { backgroundColor: colors.surface, borderColor: colors.border }]}>
                        <BreakdownRow label="As On Date" caption="Today's figures" value={`₹${formatAmount(row.collection_as_on, display)}${unitSuffix}`} colors={colors} styles={styles} />
                        <BreakdownRow label="Up to Date" caption="Current month" value={`₹${formatAmount(row.collection_mtd, display)}${unitSuffix}`} alt colors={colors} styles={styles} />
                        <BreakdownRow label="FY Up to Date" caption="Financial year" value={`₹${formatAmount(row.collection_fytd, display)}${unitSuffix}`} colors={colors} styles={styles} />
                    </View>
                </ScrollView>
            )}
        </View>
    );
}

function getStyles({ s, vs, ms }: { s: (n: number) => number; vs: (n: number) => number; ms: (n: number) => number }) {
    return StyleSheet.create({
        container: { flex: 1 },

        emptyState: { alignItems: 'center', paddingTop: vs(80), gap: 12, paddingHorizontal: s(24) },
        emptyText: { fontSize: ms(13), fontFamily: manrope('w600'), textAlign: 'center' },

        scrollContent: { padding: 18, paddingBottom: 40 },

        statCard: { borderWidth: 1, borderRadius: Radius.lg, padding: ms(16), marginBottom: vs(12) },
        statTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
        statLabel: { fontSize: ms(11), fontFamily: manrope('w700'), letterSpacing: 0.6, textTransform: 'uppercase' },
        statIconCircle: { width: ms(32), height: ms(32), borderRadius: 999, justifyContent: 'center', alignItems: 'center' },
        statValue: { fontSize: ms(24), fontFamily: manrope('w800'), marginTop: vs(12), marginBottom: 4 },
        statCaption: { fontSize: ms(12.5), fontFamily: manrope('w600') },

        sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: Radius.md, padding: ms(11), marginTop: vs(20) },
        sectionHeaderText: { fontSize: ms(13.5), fontFamily: manrope('w800') },

        breakdownList: { borderWidth: 1, borderTopWidth: 0, borderBottomLeftRadius: Radius.lg, borderBottomRightRadius: Radius.lg, overflow: 'hidden' },
        bRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: ms(14) },
        bRowLabel: { fontSize: ms(12.5), fontFamily: manrope('w800'), letterSpacing: 0.3, marginBottom: 2 },
        bRowCaption: { fontSize: ms(11.5), fontFamily: manrope('w600') },
        bRowValue: { fontSize: ms(16), fontFamily: manrope('w800') },

    });
}
