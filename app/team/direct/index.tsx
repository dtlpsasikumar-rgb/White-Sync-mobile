/**
 * Private messages: my conversations, latest first, with what is unread -- and a way to start
 * one with anybody in the office. Only the two people in a conversation can see it.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator, AppState, FlatList, Modal, RefreshControl, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/team/Avatar';
import { displayName } from '@/components/team/chatUi';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { Colors, Radius } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { checkDirect } from '@/services/directAlerts';
import { DirectConversation, People, Person, shortTime, team } from '@/services/teamApi';
import { onSessionEnd } from '@/utils/sessionCache';

const POLL_MS = 6000;

export default function DirectListScreen() {
    const router = useRouter();
    const theme = useColorScheme() ?? 'light';
    const colors = Colors[theme];
    const insets = useSafeAreaInsets();
    const [rows, setRows] = useState<DirectConversation[] | null>(null);
    const [people, setPeople] = useState<People | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [refreshing, setRefreshing] = useState(false);
    const [picking, setPicking] = useState(false);
    const [q, setQ] = useState('');

    const load = useCallback(async () => {
        const out = await checkDirect();
        if (out) { setRows(out.conversations); setError(null); }
        else setError('Could not load your messages. Pull down to try again.');
        setRefreshing(false);
    }, []);

    useEffect(() => { team.people().then(r => { if (r.ok) setPeople(r.data); }); }, []);
    useEffect(() => onSessionEnd(() => { setRows(null); setPeople(null); setError(null); }), []);

    useFocusEffect(useCallback(() => {
        load();
        const timer = setInterval(load, POLL_MS);
        const app = AppState.addEventListener('change', s => { if (s === 'active') load(); });
        return () => { clearInterval(timer); app.remove(); };
    }, [load]));

    const open = (id: string, name: string) =>
        router.push({ pathname: '/team/direct/[id]', params: { id, name } });

    const choices = useMemo<Person[]>(() => {
        const words = q.trim().toLowerCase();
        return (people?.people ?? [])
            .filter(p => p.id !== people?.me.id)
            .filter(p => !words || displayName(p.name).toLowerCase().includes(words))
            .sort((a, b) => displayName(a.name).localeCompare(displayName(b.name)));
    }, [people, q]);

    return (
        <View style={[styles.container, { backgroundColor: colors.background }]}>
            <ScreenHeader
                title="Private messages"
                subtitle="Only you and the other person see these"
                align="left"
                onBack={() => (router.canGoBack() ? router.back() : router.replace('/team'))}
                rightIcon="create-outline"
                onRightPress={() => { setQ(''); setPicking(true); }}
            />
            <FlatList
                data={rows ?? []}
                keyExtractor={c => c.person_id}
                contentContainerStyle={{ paddingVertical: 8, flexGrow: 1 }}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
                renderItem={({ item }) => (
                    <TouchableOpacity onPress={() => open(item.person_id, item.name)} activeOpacity={0.8}
                        style={[styles.row, { backgroundColor: colors.surface, borderColor: item.unread ? colors.primary : colors.border }]}>
                        <Avatar name={item.name} size={44} />
                        <View style={{ flex: 1 }}>
                            <Text style={[styles.name, { color: colors.text, fontWeight: item.unread ? '900' : '700' }]} numberOfLines={1}>
                                {displayName(item.name)}
                            </Text>
                            <Text style={[styles.last, { color: item.unread ? colors.text : colors.textSecondary }]} numberOfLines={1}>
                                {item.from_me ? 'You: ' : ''}{item.last_text}
                            </Text>
                        </View>
                        <View style={styles.meta}>
                            <Text style={[styles.when, { color: colors.textSecondary }]}>{shortTime(item.last_at)}</Text>
                            {item.unread > 0 && (
                                <View style={[styles.count, { backgroundColor: colors.primary }]}>
                                    <Text style={styles.countText}>{item.unread > 99 ? '99+' : item.unread}</Text>
                                </View>
                            )}
                        </View>
                    </TouchableOpacity>
                )}
                ListEmptyComponent={rows === null && !error
                    ? <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} />
                    : (
                        <View style={styles.empty}>
                            <View style={[styles.emptyIcon, { backgroundColor: colors.primarySoft }]}>
                                <Ionicons name={error ? 'alert-circle-outline' : 'chatbubble-ellipses'} size={34} color={colors.primary} />
                            </View>
                            <Text style={[styles.emptyTitle, { color: colors.text }]}>{error ?? 'No private messages yet'}</Text>
                            {!error && (
                                <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                                    Tap the pencil to write to somebody. Nobody else in the office can read these.
                                </Text>
                            )}
                        </View>
                    )}
            />

            <Modal visible={picking} animationType="slide" onRequestClose={() => setPicking(false)}>
                <View style={[styles.container, { backgroundColor: colors.background, paddingTop: insets.top + 8 }]}>
                    <View style={styles.pickHead}>
                        <Text style={[styles.pickTitle, { color: colors.text }]}>New message to…</Text>
                        <TouchableOpacity onPress={() => setPicking(false)} hitSlop={12}>
                            <Ionicons name="close" size={26} color={colors.text} />
                        </TouchableOpacity>
                    </View>
                    <TextInput
                        value={q} onChangeText={setQ} placeholder="Search names" placeholderTextColor={colors.textSecondary}
                        style={[styles.search, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
                        autoCorrect={false}
                    />
                    <FlatList
                        data={choices}
                        keyExtractor={p => p.id}
                        keyboardShouldPersistTaps="handled"
                        renderItem={({ item }) => (
                            <TouchableOpacity activeOpacity={0.8}
                                onPress={() => { setPicking(false); open(item.id, item.name); }}
                                style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                                <Avatar name={item.name} size={40} />
                                <Text style={[styles.name, { color: colors.text, flex: 1 }]} numberOfLines={1}>{displayName(item.name)}</Text>
                            </TouchableOpacity>
                        )}
                        ListEmptyComponent={<Text style={[styles.emptyText, { color: colors.textSecondary, textAlign: 'center', marginTop: 30 }]}>
                            {people ? 'Nobody matches.' : 'Loading…'}
                        </Text>}
                    />
                </View>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    row: {
        flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 12, marginVertical: 4,
        padding: 12, borderRadius: Radius.md, borderWidth: 1,
    },
    name: { fontSize: 15 },
    last: { fontSize: 13, marginTop: 2 },
    meta: { alignItems: 'flex-end', gap: 6 },
    when: { fontSize: 11, fontWeight: '600' },
    count: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, justifyContent: 'center', alignItems: 'center' },
    countText: { color: '#FFF', fontSize: 11, fontWeight: '800' },
    empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 12, paddingVertical: 40 },
    emptyIcon: { width: 76, height: 76, borderRadius: 38, justifyContent: 'center', alignItems: 'center' },
    emptyTitle: { fontSize: 18, fontWeight: '900', textAlign: 'center' },
    emptyText: { fontSize: 14, lineHeight: 20, textAlign: 'center', fontWeight: '500' },
    pickHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 10 },
    pickTitle: { fontSize: 19, fontWeight: '900' },
    search: { marginHorizontal: 12, marginBottom: 8, borderWidth: 1, borderRadius: Radius.md, paddingHorizontal: 14, paddingVertical: 10, fontSize: 15 },
});
