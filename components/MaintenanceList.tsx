import { Colors, Radius, Shadow, manrope } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useResponsive } from '@/hooks/useResponsive';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useMemo } from 'react';
import {
    ActivityIndicator,
    StyleSheet,
    Text,
    TouchableOpacity,
    View
} from 'react-native';
import Animated from 'react-native-reanimated';
import { enterRow } from '@/constants/motion';

interface MaintenanceRecord {
    name: string;
    customer: string;
    customer_name: string;
    mntc_date: string;
    mntc_time: string;
    completion_status: string;
    maintenance_type: string;
    customer_address: string;
    contact_person: string;
    territory: string;
    status: string;
    customer_feedback: string;
    company: string;
    purposes?: Array<{
        item_code: string;
        item_name: string;
        description: string;
        work_done: string;
        service_person: string;
    }>;
    maintenance_visit_purposes?: Array<{
        item_code: string;
        item_name: string;
        description: string;
        work_done: string;
        service_person: string;
    }>;
    assigned_to: string;
    total?: string;
    // New fields from user request
    new_customer?: string;
    new_address?: string;
    new_contact_number?: string;
    new_contact_email?: string;
    follow_up_required?: number;
    follow_up_due_date?: string;
    follow_up_notes?: string;
    follow_up_type?: string;
}

interface MaintenanceListProps {
    records: MaintenanceRecord[];
    loading: boolean;
}

const MaintenanceList = ({ records, loading }: MaintenanceListProps) => {
    const router = useRouter();
    const colorScheme = useColorScheme();
    const theme = colorScheme ?? 'light';
    const colors = Colors[theme];
    const isDark = theme === 'dark';
    const { s, vs, ms } = useResponsive();
    const styles = useMemo(() => getStyles({ s, vs, ms }), [s, vs, ms]);

    const handleRecordPress = (record: MaintenanceRecord) => {
        router.push({
            pathname: `/maintenance/[id]`,
            params: { id: record.name }
        });
    };

    const formatDate = (dateStr: string) => {
        if (!dateStr) return '-';
        try {
            const d = new Date(dateStr);
            return d.toLocaleDateString('en-IN', {
                day: '2-digit', month: 'short', year: 'numeric'
            });
        } catch (e) { return dateStr; }
    };

    const renderItem = ({ item, index }: { item: MaintenanceRecord, index: number }) => {
        const isFollowUp = item.follow_up_required === 1;
        const isCompleted = item.completion_status === 'Completed';

        return (
            <Animated.View entering={enterRow(index)}>
                <TouchableOpacity
                    style={[styles.itemCard, { backgroundColor: colors.surface, borderColor: colors.border }, Shadow.card(theme)]}
                    onPress={() => handleRecordPress(item)}
                    activeOpacity={0.7}
                >
                    <View style={styles.cardHeader}>
                        <View style={styles.customerInfo}>
                            <Text style={[styles.customerName, { color: colors.text }]} numberOfLines={1}>
                                {item.customer_name || item.customer || item.new_customer || 'Generic Customer'}
                            </Text>
                            <View style={styles.idRow}>
                                <Text style={[styles.idText, { color: colors.textSecondary }]}>{item.name}</Text>
                                <View style={[styles.dot, { backgroundColor: colors.border }]} />
                                <Text style={[styles.typeText, { color: colors.textSecondary }]}>{item.maintenance_type || 'Visit'}</Text>
                            </View>
                        </View>
                        <View style={[styles.statusChip, {
                            backgroundColor: isCompleted ? 'rgba(34, 197, 94, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                            borderColor: isCompleted ? 'rgba(34, 197, 94, 0.2)' : 'rgba(239, 68, 68, 0.2)'
                        }]}>
                            <View style={[styles.statusIndicator, { backgroundColor: isCompleted ? colors.success : colors.danger }]} />
                            <Text style={[styles.statusText, { color: isCompleted ? colors.success : colors.danger }]}>
                                {item.completion_status || 'Pending'}
                            </Text>
                        </View>
                    </View>

                    <View style={styles.cardBody}>
                        <View style={styles.purposeRow}>
                            <View style={[styles.iconContainer, { backgroundColor: colors.surfaceSecondary }]}>
                                <Ionicons name="construct" size={14} color={colors.primary} />
                            </View>
                            <Text style={[styles.purposeText, { color: colors.text }]} numberOfLines={1}>
                                {(() => {
                                    const p1 = item.purposes || [];
                                    const p2 = item.maintenance_visit_purposes || [];
                                    const all = [...p1, ...p2];
                                    const unique = all.filter((it, idx, self) =>
                                        idx === self.findIndex(t => (
                                            (t.item_code || '').trim().toLowerCase() === (it.item_code || '').trim().toLowerCase() &&
                                            (t.item_name || '').trim().toLowerCase() === (it.item_name || '').trim().toLowerCase() &&
                                            (t.work_done || '').trim().toLowerCase() === (it.work_done || '').trim().toLowerCase()
                                        ))
                                    );
                                    const totalCount = unique.length;
                                    const firstItem = unique[0];
                                    const displayName = firstItem?.item_name || firstItem?.item_code || 'Service Request';
                                    return totalCount > 1 ? `${displayName} (+${totalCount - 1})` : displayName;
                                })()}
                            </Text>
                        </View>

                        <View style={styles.metaRow}>
                            <View style={styles.metaItem}>
                                <Ionicons name="calendar-outline" size={12} color={colors.textSecondary} />
                                <Text style={[styles.metaText, { color: colors.textSecondary }]}>{formatDate(item.mntc_date)}</Text>
                            </View>
                            <View style={styles.metaItem}>
                                <Ionicons name="location-outline" size={12} color={colors.textSecondary} />
                                <Text style={[styles.metaText, { color: colors.textSecondary }]} numberOfLines={1}>
                                    {item.customer_address?.split(',')[0] || 'Coimbatore'}
                                </Text>
                            </View>
                        </View>
                    </View>

                    <View style={[styles.cardFooter, { borderTopColor: colors.border }]}>
                        {(item.total !== undefined && item.total !== null) && (
                            <View style={[styles.costBadge, { backgroundColor: colors.primarySoft }]}>
                                <Text style={[styles.costLabel, { color: colors.primary }]}>Travel Cost</Text>
                                <Text style={[styles.costValue, { color: colors.primary }]}>₹{item.total}</Text>
                            </View>
                        )}

                        <View style={styles.badgeGroup}>
                            {isFollowUp && (
                                <View style={[styles.followUpBadge, { backgroundColor: colors.warning + '1F', borderColor: colors.warning + '55' }]}>
                                    <Ionicons name="notifications" size={10} color={colors.warning} />
                                    <Text style={[styles.badgeTextText, { color: colors.warning }]}>Follow-up</Text>
                                </View>
                            )}
                            <TouchableOpacity style={[styles.actionBtn, { backgroundColor: colors.surfaceSecondary }]}>
                                <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
                            </TouchableOpacity>
                        </View>
                    </View>

                    {isFollowUp && !!item.follow_up_due_date && (
                        <View style={[styles.followUpAlert, { backgroundColor: isDark ? 'rgba(234, 88, 12, 0.05)' : '#FFFBF0' }]}>
                            <Ionicons name="time-outline" size={12} color="#B45309" />
                            <Text style={[styles.followUpAlertText, { color: '#B45309' }]}>
                                Next Action: {formatDate(item.follow_up_due_date)} • {item.follow_up_type || 'General'}
                            </Text>
                        </View>
                    )}
                </TouchableOpacity>
            </Animated.View>
        );
    };

    return (
        <View style={styles.container}>
            {loading ? (
                <View style={styles.centerContainer}><ActivityIndicator size="large" color={colors.primary} /></View>
            ) : (
                <View style={styles.listContent}>
                    {records.length === 0 ? (
                        <View style={styles.emptyContainer}>
                            <Ionicons name="document-text-outline" size={48} color={colors.placeholder} />
                            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>No recent visits found.</Text>
                        </View>
                    ) : (
                        records.map((item, index) => (
                            <React.Fragment key={item.name}>
                                {renderItem({ item, index })}
                            </React.Fragment>
                        ))
                    )}
                </View>
            )}
        </View>
    );
};

function getStyles({ s, vs, ms }: { s: (n: number) => number; vs: (n: number) => number; ms: (n: number) => number }) {
    return StyleSheet.create({
        container: { flex: 1 },
        centerContainer: { padding: ms(36), justifyContent: 'center', alignItems: 'center' },
        listContent: { gap: vs(14) },
        itemCard: {
            borderRadius: Radius.lg,
            padding: ms(20),
            borderWidth: 1,
            overflow: 'hidden'
        },
        cardHeader: {
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            marginBottom: vs(18)
        },
        customerInfo: { flex: 1, marginRight: s(10) },
        customerName: { fontSize: ms(16), fontFamily: manrope('w800'), letterSpacing: -0.4, marginBottom: vs(3) },
        idRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
        idText: { fontSize: ms(10), fontFamily: manrope('w700'), textTransform: 'uppercase', opacity: 0.6 },
        dot: { width: 3, height: 3, borderRadius: 1.5, opacity: 0.3 },
        typeText: { fontSize: ms(10), fontFamily: manrope('w700'), textTransform: 'uppercase', opacity: 0.6 },
        statusChip: {
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: s(10),
            paddingVertical: vs(5),
            borderRadius: ms(10),
            borderWidth: 1,
            gap: 6
        },
        statusIndicator: { width: 6, height: 6, borderRadius: 3 },
        statusText: { fontSize: ms(9), fontFamily: manrope('w800'), textTransform: 'uppercase', letterSpacing: 0.5 },
        cardBody: { gap: vs(12), marginBottom: vs(18) },
        purposeRow: { flexDirection: 'row', alignItems: 'center', gap: s(10) },
        iconContainer: {
            width: ms(28),
            height: ms(28),
            borderRadius: ms(9),
            justifyContent: 'center',
            alignItems: 'center'
        },
        purposeText: { fontSize: ms(12.5), fontFamily: manrope('w700'), opacity: 0.9 },
        metaRow: { flexDirection: 'row', alignItems: 'center', gap: s(14) },
        metaItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
        metaText: { fontSize: ms(11), fontFamily: manrope('w600'), opacity: 0.7 },
        cardFooter: {
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingTop: vs(14),
            borderTopWidth: 1
        },
        costBadge: {
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: s(12),
            paddingVertical: vs(7),
            borderRadius: Radius.sm,
            gap: s(7)
        },
        costLabel: { fontSize: ms(9), fontFamily: manrope('w800'), textTransform: 'uppercase', opacity: 0.6 },
        costValue: { fontSize: ms(13.5), fontFamily: manrope('w800') },
        badgeGroup: { flexDirection: 'row', alignItems: 'center', gap: s(9) },
        followUpBadge: {
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: s(7),
            paddingVertical: vs(3),
            borderRadius: ms(8),
            borderWidth: 1,
            gap: 4
        },
        badgeTextText: { fontSize: ms(8.5), fontFamily: manrope('w800'), textTransform: 'uppercase' },
        actionBtn: {
            width: ms(28),
            height: ms(28),
            borderRadius: ms(14),
            justifyContent: 'center',
            alignItems: 'center'
        },
        followUpAlert: {
            marginTop: vs(14),
            marginHorizontal: -ms(20),
            marginBottom: -ms(20),
            paddingHorizontal: s(20),
            paddingVertical: vs(11),
            flexDirection: 'row',
            alignItems: 'center',
            gap: s(7),
            borderTopWidth: 1,
            borderTopColor: 'rgba(245,158,11,0.2)'
        },
        followUpAlertText: { fontSize: ms(10.5), fontFamily: manrope('w800') },
        emptyContainer: { alignItems: 'center', justifyContent: 'center', paddingVertical: vs(50), gap: 14 },
        emptyText: { fontSize: ms(14), fontFamily: manrope('w700') }
    });
}

export default MaintenanceList;
