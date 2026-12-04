/**
 * One private message: mine on the right, theirs on the left -- the same layout as the group chat,
 * with a "Seen" tick on mine and a trash can to take a message back.
 */

import React from 'react';
import { StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Colors } from '@/constants/theme';
import { DirectMessage } from '@/services/teamApi';
import { TeamImage } from './TeamImage';
import { timeOnly } from './chatUi';

type ThemeColors = typeof Colors.light;

const MINE_BG = { light: '#F7E3D6', dark: '#4A2C20' };

export function DirectBubble({ message, theme, colors, onDelete, onLongPress }: {
    message: DirectMessage; theme: 'light' | 'dark'; colors: ThemeColors;
    /** My own message: a trash button beside the time (the screen asks before deleting). */
    onDelete?: () => void;
    onLongPress?: () => void;
}) {
    const { width } = useWindowDimensions();
    const maxWidth = Math.min(width * 0.78, width >= 600 ? 480 : 340);
    const mine = message.from_me;
    const f = message.file;
    return (
        <View style={[styles.line, mine ? styles.lineMine : styles.lineTheirs]}>
            <TouchableOpacity activeOpacity={onLongPress ? 0.85 : 1} onLongPress={onLongPress} delayLongPress={350} disabled={!onLongPress}>
                <View style={[styles.bubble, mine ? styles.mine : styles.theirs, {
                    maxWidth, backgroundColor: mine ? MINE_BG[theme] : colors.surface,
                }]}>
                    {message.deleted ? (
                        <View style={styles.deleted}>
                            <Ionicons name="ban-outline" size={14} color={colors.textSecondary} />
                            <Text style={[styles.deletedText, { color: colors.textSecondary }]}>Message deleted</Text>
                        </View>
                    ) : (
                        <>
                            {!!f && (
                                <TeamImage a={{ document_id: message.id, filename: f.name, mime: f.mime, file_url: f.url }}
                                    colors={colors} width={maxWidth - 27} />
                            )}
                            {!!message.text && <Text style={[styles.body, { color: colors.text }]}>{message.text}</Text>}
                        </>
                    )}
                    <View style={styles.meta}>
                        {mine && !message.deleted && !!onDelete && (
                            <TouchableOpacity onPress={onDelete} hitSlop={10} accessibilityLabel="Delete message">
                                <Ionicons name="trash-outline" size={15} color={colors.textSecondary} />
                            </TouchableOpacity>
                        )}
                        <Text style={[styles.time, { color: colors.textSecondary }]}>{timeOnly(message.at)}</Text>
                        {mine && !message.deleted && (
                            <Ionicons name={message.read ? 'checkmark-done' : 'checkmark'} size={15}
                                color={message.read ? colors.success : colors.textSecondary} />
                        )}
                    </View>
                </View>
            </TouchableOpacity>
        </View>
    );
}

const styles = StyleSheet.create({
    line: { flexDirection: 'row', paddingHorizontal: 12, marginTop: 4 },
    lineMine: { justifyContent: 'flex-end' },
    lineTheirs: { justifyContent: 'flex-start' },
    bubble: {
        borderRadius: 18, paddingHorizontal: 12, paddingTop: 9, paddingBottom: 6, gap: 6,
        shadowColor: '#1F2421', shadowOpacity: 0.06, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 1,
    },
    mine: { borderBottomRightRadius: 6 },
    theirs: { borderBottomLeftRadius: 6 },
    body: { fontSize: 14.5, lineHeight: 20 },
    deleted: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2 },
    deletedText: { fontSize: 14.5, fontStyle: 'italic' },
    meta: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-end' },
    time: { fontSize: 11, fontWeight: '600' },
});
