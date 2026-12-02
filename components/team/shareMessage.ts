/**
 * Sharing a Team Chat message with other apps (WhatsApp, mail, ...): hold a message and pick
 * Share. The words go through the system share sheet; the photo or PDF is fetched with this
 * person's own sign-in into the phone's cache and handed to the share sheet as a file.
 *
 * Nothing leaves the phone except what the person picks in the system sheet.
 */

import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Alert, NativeModules, Share, TurboModuleRegistry } from 'react-native';

import { Attachment, Person, team } from '@/services/teamApi';
import { filedLine } from './Bubbles';
import { displayName } from './chatUi';

export interface Shareable {
    body: string;
    author?: Person | null;
    attachment?: Attachment | null;
    deleted?: boolean;
}

/** The message as plain words: who, what they said, and how its file was filed. */
export function messageText(m: Shareable): string {
    const filed = m.attachment ? filedLine(m.attachment) : null;
    const who = m.author ? displayName(m.author.name) : 'SmartOps';
    return [`${who}:`, m.body, filed].filter(Boolean).join('\n').trim();
}

/** The attachment fetched with this person's sign-in into the phone's cache. */
async function fetchFile(a: Attachment): Promise<{ uri: string; name: string } | null> {
    const src = await team.fileSource(a);
    const name = (a.filename || `${a.document_id}.jpg`).replace(/[^\w.\- ]+/g, '_');
    const got = await FileSystem.downloadAsync(src.uri, `${FileSystem.cacheDirectory}${name}`, { headers: src.headers });
    if (got.status !== 200) {
        Alert.alert('Share', 'Could not get the file to share. Try again.');
        return null;
    }
    return { uri: got.uri, name };
}

/** The file alone, through the system share sheet. */
async function shareFile(a: Attachment): Promise<void> {
    if (!(await Sharing.isAvailableAsync())) {
        Alert.alert('Share', 'Sharing a file is not available on this phone.');
        return;
    }
    const f = await fetchFile(a);
    if (f) await Sharing.shareAsync(f.uri, { mimeType: a.mime || undefined, dialogTitle: f.name });
}

/** react-native-share, when this build has it: the only way to hand the share sheet a file AND
 * its words at once (WhatsApp shows the words as the caption). Absent in Expo Go and in a build
 * made before it was added. Its JS throws as soon as it is loaded without the native part, so
 * the native part is looked for first and the library is never loaded without it. */
function nativeShare(): { open: (o: Record<string, unknown>) => Promise<unknown> } | null {
    try {
        const there = (NativeModules as Record<string, unknown>).RNShare != null || TurboModuleRegistry.get('RNShare') != null;
        if (!there) return null;
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        return require('react-native-share').default ?? null;
    } catch {
        return null;
    }
}

async function run(fn: () => Promise<unknown>): Promise<void> {
    try {
        await fn();
    } catch (e: any) {
        Alert.alert('Share', `Could not share: ${e?.message || e}`);
    }
}

/**
 * Share a message: its photo or PDF and its words together, in one share.
 *
 * With react-native-share in the build that is one step. Without it (Expo Go, an older build)
 * the share sheet takes a file OR text, so the words are copied first, the file's share sheet
 * opens, and the person pastes them as the caption.
 */
async function share(m: Shareable): Promise<void> {
    const text = messageText(m);
    const a = m.attachment;
    if (!a) {
        await Share.share({ message: text });
        return;
    }
    if (!m.body.trim() && !filedLine(a)) {
        await shareFile(a);
        return;
    }
    const native = nativeShare();
    if (native) {
        const f = await fetchFile(a);
        if (!f) return;
        try {
            await native.open({ url: f.uri, type: a.mime || 'image/jpeg', message: text, title: f.name, failOnCancel: false });
            return;
        } catch {
            // The module is not in this build after all: carry on with copy and paste.
        }
    }
    await Clipboard.setStringAsync(text);
    Alert.alert('Text copied', 'The words of this message are copied. Paste them as the caption in the app you pick.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Choose app', onPress: () => run(() => shareFile(a)) },
    ]);
}

/** Hold a message: Share it (file and words together) and, for my own, Delete it. */
export function messageMenu(m: Shareable, onDelete?: () => void): void {
    const buttons: { text: string; style?: 'cancel' | 'destructive'; onPress?: () => void }[] = [];
    if (m.body.trim() || m.attachment) buttons.push({ text: 'Share', onPress: () => run(() => share(m)) });
    if (onDelete) buttons.push({ text: 'Delete', style: 'destructive', onPress: onDelete });
    if (!buttons.length) return;
    buttons.push({ text: 'Cancel', style: 'cancel' });   // three buttons at most: all Android shows
    Alert.alert('Message', undefined, buttons);
}
