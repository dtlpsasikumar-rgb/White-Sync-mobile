/**
 * The message box of a private conversation: attach one photo or PDF, type, send.
 * Plainer than the group's box on purpose -- nothing here is a job, so there is no
 * "file as", no voice note and no names to tap.
 */

import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Radius } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { PickedFile } from '@/services/teamApi';
import { pickAttachment } from './Attach';
import { isImageAttachment } from './chatUi';

export function DirectComposer({ onSend, placeholder }: {
    onSend: (text: string, file: PickedFile | null) => Promise<boolean>;
    placeholder: string;
}) {
    const theme = useColorScheme() ?? 'light';
    const colors = Colors[theme];
    const [text, setText] = useState('');
    const [file, setFile] = useState<PickedFile | null>(null);
    const [sending, setSending] = useState(false);
    const canSend = !sending && (!!text.trim() || !!file);

    const send = async () => {
        if (!canSend) return;
        setSending(true);
        const ok = await onSend(text.trim(), file);
        setSending(false);
        if (ok) { setText(''); setFile(null); }
    };

    return (
        <View style={[styles.wrap, { backgroundColor: colors.surface, borderTopColor: colors.border }]}>
            {file && (
                <View style={[styles.preview, { backgroundColor: colors.background, borderColor: colors.border }]}>
                    {isImageAttachment(file.mimeType, file.name)
                        ? <Image source={{ uri: file.uri }} style={styles.thumb} />
                        : <View style={[styles.thumb, styles.pdf]}><Ionicons name="document-text" size={24} color="#FFF" /></View>}
                    <Text style={[styles.previewName, { color: colors.text }]} numberOfLines={1}>{file.name || 'Photo'}</Text>
                    <TouchableOpacity onPress={() => setFile(null)} hitSlop={10}>
                        <Ionicons name="close-circle" size={24} color={colors.textSecondary} />
                    </TouchableOpacity>
                </View>
            )}
            <View style={styles.row}>
                <TouchableOpacity onPress={() => pickAttachment(setFile)} hitSlop={8} style={styles.attach}
                    accessibilityLabel="Attach a photo or PDF">
                    <Ionicons name="attach" size={26} color={colors.textSecondary} />
                </TouchableOpacity>
                <TextInput
                    style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.text }]}
                    value={text}
                    onChangeText={setText}
                    placeholder={placeholder}
                    placeholderTextColor={colors.textSecondary}
                    multiline
                    maxLength={4000}
                />
                <TouchableOpacity onPress={send} disabled={!canSend} activeOpacity={0.8}
                    style={[styles.send, { backgroundColor: canSend ? colors.primary : colors.border }]}
                    accessibilityLabel="Send">
                    {sending ? <ActivityIndicator color="#FFF" /> : <Ionicons name="send" size={18} color="#FFF" />}
                </TouchableOpacity>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 10, paddingTop: 8, paddingBottom: 10, gap: 8 },
    preview: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: Radius.md, padding: 8 },
    thumb: { width: 44, height: 44, borderRadius: 8 },
    pdf: { backgroundColor: '#E4572E', justifyContent: 'center', alignItems: 'center' },
    previewName: { flex: 1, fontSize: 13, fontWeight: '700' },
    row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
    attach: { width: 38, height: 44, justifyContent: 'center', alignItems: 'center' },
    input: {
        flex: 1, minHeight: 44, maxHeight: 120, borderWidth: 1, borderRadius: 22, paddingHorizontal: 16,
        paddingTop: 11, paddingBottom: 11, fontSize: 15,
    },
    send: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center' },
});
