/**
 * One private conversation. Newest at the bottom, mine on the right; opening it reads what the
 * other person sent (they see the double tick). Only the two people in it can see it.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator, Alert, AppState, FlatList, KeyboardAvoidingView, Platform, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { DirectBubble } from '@/components/team/DirectBubble';
import { DirectComposer } from '@/components/team/DirectComposer';
import { DayDivider } from '@/components/team/Bubbles';
import { dayLabel, displayName, sameDay } from '@/components/team/chatUi';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { watchConversation } from '@/services/directAlerts';
import { direct, DirectMessage, PickedFile } from '@/services/teamApi';
import { onSessionEnd } from '@/utils/sessionCache';

const POLL_MS = 4000;

type Item = { type: 'msg'; message: DirectMessage } | { type: 'day'; key: string; label: string };

export default function DirectThreadScreen() {
    const router = useRouter();
    const theme = useColorScheme() ?? 'light';
    const colors = Colors[theme];
    const { id, name: nameParam } = useLocalSearchParams<{ id: string; name?: string }>();
    const [name, setName] = useState<string>(typeof nameParam === 'string' ? nameParam : '');
    const [messages, setMessages] = useState<DirectMessage[]>([]); // oldest first, as the server sends them
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const listRef = useRef<FlatList<Item>>(null);
    // Answers still on their way from a thread that is no longer on screen are dropped.
    const gen = useRef(0);

    const load = useCallback(async () => {
        if (!id) return;
        const mine = gen.current;
        const r = await direct.thread(String(id));
        if (mine !== gen.current) return;
        setLoading(false);
        if (!r.ok) { setError(r.error); return; }
        setError(null);
        setName(n => r.data.name || n);
        setMessages(r.data.messages);
        // Reading it: what they sent is marked read, once per poll that finds something new.
        if (r.data.messages.some(m => !m.from_me && !m.read)) direct.read(String(id));
    }, [id]);

    useEffect(() => onSessionEnd(() => { gen.current += 1; setMessages([]); setLoading(true); }), []);

    useFocusEffect(useCallback(() => {
        watchConversation(id ? String(id) : null);
        load();
        const timer = setInterval(load, POLL_MS);
        const app = AppState.addEventListener('change', s => { if (s === 'active') load(); });
        return () => { clearInterval(timer); app.remove(); watchConversation(null); };
    }, [id, load]));

    const send = async (text: string, file: PickedFile | null) => {
        const r = await direct.send(String(id), text, file);
        if (!r.ok) { Alert.alert('Not sent', r.error); return false; }
        setMessages(prev => [...prev, r.data]);
        setTimeout(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), 50);
        return true;
    };

    const askDelete = (m: DirectMessage) => Alert.alert('Delete message?',
        'It disappears for both of you.', [
        { text: 'Cancel', style: 'cancel' },
        {
            text: 'Delete', style: 'destructive', onPress: async () => {
                const r = await direct.remove(m.id);
                if (!r.ok) { Alert.alert('Not deleted', r.error); return; }
                setMessages(prev => prev.map(x => (x.id === m.id ? { ...x, deleted: true, text: '', file: null } : x)));
            },
        },
    ]);

    // The list is inverted (newest at the bottom, near the keyboard), so rows go newest first
    // and a day label comes after each day's oldest message.
    const items = useMemo<Item[]>(() => {
        const newestFirst = messages.slice().reverse();
        const out: Item[] = [];
        newestFirst.forEach((m, i) => {
            out.push({ type: 'msg', message: m });
            const prev = newestFirst[i + 1];
            if (!prev || !sameDay(prev.at, m.at)) {
                out.push({ type: 'day', key: `day-${m.at.slice(0, 10)}-${m.id}`, label: dayLabel(m.at) });
            }
        });
        return out;
    }, [messages]);

    const first = displayName(name).split(' ')[0] || 'them';

    return (
        <View style={[styles.container, { backgroundColor: colors.background }]}>
            <ScreenHeader
                title={displayName(name) || 'Private messages'}
                subtitle="Private: only you and them"
                align="left"
                onBack={() => (router.canGoBack() ? router.back() : router.replace('/team/direct'))}
            />
            <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}>
                {error && (
                    <TouchableOpacity onPress={() => { setLoading(true); load(); }}
                        style={[styles.notice, { backgroundColor: colors.surface, borderColor: colors.danger }]}>
                        <Ionicons name="alert-circle-outline" size={20} color={colors.danger} />
                        <Text style={[styles.noticeText, { color: colors.text }]}>{error}</Text>
                        <Text style={{ color: colors.primary, fontWeight: '800' }}>Retry</Text>
                    </TouchableOpacity>
                )}
                {loading && !messages.length ? (
                    <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} />
                ) : items.length === 0 ? (
                    <View style={styles.empty}>
                        <Ionicons name="chatbubble-ellipses-outline" size={40} color={colors.textSecondary} />
                        <Text style={[styles.emptyText, { color: colors.textSecondary }]}>No messages yet. Say hello to {first}.</Text>
                    </View>
                ) : (
                    <FlatList
                        ref={listRef}
                        inverted
                        data={items}
                        keyExtractor={i => (i.type === 'msg' ? i.message.id : i.key)}
                        renderItem={({ item }) => item.type === 'day'
                            ? <DayDivider label={item.label} colors={colors} />
                            : <DirectBubble message={item.message} theme={theme} colors={colors}
                                onDelete={() => askDelete(item.message)} />}
                        contentContainerStyle={{ paddingVertical: 10 }}
                        keyboardShouldPersistTaps="handled"
                    />
                )}
                <DirectComposer onSend={send} placeholder={`Message ${first}…`} />
            </KeyboardAvoidingView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    notice: { margin: 12, padding: 12, borderRadius: 14, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
    noticeText: { flex: 1, fontSize: 13.5, fontWeight: '600' },
    empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 32 },
    emptyText: { fontSize: 14, textAlign: 'center', fontWeight: '500' },
});
