/**
 * Sharing Team Chat messages with other apps (WhatsApp, mail, ...): hold a message to start
 * choosing, tap more messages to add them, then Share. Any mix of words and photos / PDFs goes
 * out in ONE share; each file is fetched with this person's own sign-in into the phone's cache
 * and handed to the share sheet.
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
import { itemsText } from './lrItems';

export interface Shareable {
    id?: string;
    body: string;
    author?: Person | null;
    attachment?: Attachment | null;
    deleted?: boolean;
}

/** The most files one share carries: more than this is a mistake, and slow. */
const MAX_FILES = 10;

/** The message as plain words: who, what they said, how its file was filed, and an LR's items. */
export function messageText(m: Shareable): string {
    const filed = m.attachment ? filedLine(m.attachment) : null;
    const who = m.author ? displayName(m.author.name) : 'SmartOps';
    return [`${who}:`, m.body, filed, itemsLines(m.attachment)].filter(Boolean).join('\n').trim();
}

/** What an LR carried, one item per line under its invoice (see lrItems.ts). Empty for a file
 * filed without items (older filings) and for every other document type. */
export const itemsLines = itemsText;

/** A file fetched with this person's sign-in into the phone's cache. */
async function fetchFile(a: Attachment): Promise<{ uri: string; name: string; mime: string } | null> {
    const src = await team.fileSource(a);
    const name = (a.filename || `${a.document_id}.jpg`).replace(/[^\w.\- ]+/g, '_');
    const got = await FileSystem.downloadAsync(src.uri, `${FileSystem.cacheDirectory}${a.document_id.slice(0, 8)}-${name}`, { headers: src.headers });
    if (got.status !== 200) return null;
    return { uri: got.uri, name, mime: a.mime || 'image/jpeg' };
}

/** react-native-share, when this build has it: the only way to hand the share sheet files AND
 * words at once (WhatsApp shows the words as the caption). Absent in Expo Go and in a build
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

/**
 * Share these messages, oldest first: their words together, and every photo / PDF.
 *
 * With react-native-share in the build that is one step, however many messages and files.
 * Without it (Expo Go, an older build) the share sheet takes a file OR text, so the words are
 * copied first and the files are shared one after another; several files in one share need the
 * new build.
 */
export async function shareMessages(list: Shareable[]): Promise<void> {
    try {
        const ms = list.filter(m => !m.deleted && (m.body.trim() || m.attachment));
        if (!ms.length) return;
        const text = ms.map(messageText).join('\n\n');
        const attachments = ms.map(m => m.attachment).filter((a): a is Attachment => !!a).slice(0, MAX_FILES);
        if (!attachments.length) {
            await Share.share({ message: text });
            return;
        }
        // Only the filed line and who said it, with no words of its own: nothing to paste.
        const hasWords = ms.some(m => m.body.trim() || (m.attachment && (filedLine(m.attachment) || itemsLines(m.attachment))));

        const files = (await Promise.all(attachments.map(fetchFile))).filter((f): f is NonNullable<typeof f> => !!f);
        if (!files.length) {
            Alert.alert('Share', 'Could not get the files to share. Try again.');
            return;
        }
        if (files.length < attachments.length) {
            Alert.alert('Share', `${attachments.length - files.length} file(s) could not be fetched and are left out.`);
        }

        const native = nativeShare();
        if (native) {
            const mimes = new Set(files.map(f => f.mime.split('/')[0]));
            // One file goes as `url` (a plain single share: WhatsApp and others show the words as
            // its caption). A list always becomes a multi-file share, and apps drop the words from
            // those, even for a list of one.
            const single = files.length === 1;
            if (!single && hasWords) {
                // Several files: the words will not ride along, so copy them to paste as the caption.
                await Clipboard.setStringAsync(text);
                const go = await new Promise<boolean>(resolve => {
                    Alert.alert('Text copied', 'The words of the chosen messages are copied: paste them as the caption in the app you pick.', [
                        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
                        { text: 'Choose app', onPress: () => resolve(true) },
                    ], { onDismiss: () => resolve(false) });
                });
                if (!go) return;
            }
            try {
                await native.open({
                    ...(single ? { url: files[0].uri } : { urls: files.map(f => f.uri) }),
                    type: mimes.size === 1 && mimes.has('image') ? 'image/*' : '*/*',
                    message: hasWords ? text : undefined,
                    failOnCancel: false,
                });
                return;
            } catch {
                // The module is not in this build after all: carry on with copy and paste.
            }
        }

        if (!(await Sharing.isAvailableAsync())) {
            Alert.alert('Share', 'Sharing a file is not available on this phone.');
            return;
        }
        // No native share module (Expo Go, an older build): one file per share sheet. Send them one
        // after another so none is left out; the words, copied once, are pasted as the caption.
        const sendFrom = async (i: number): Promise<void> => {
            const f = files[i];
            await Sharing.shareAsync(f.uri, { mimeType: f.mime, dialogTitle: f.name }).catch(() => undefined);
            if (i + 1 < files.length) {
                Alert.alert(`Sent ${i + 1} of ${files.length}`, `Share file ${i + 2} of ${files.length} now?`, [
                    { text: 'Stop', style: 'cancel' },
                    { text: `Share ${i + 2} of ${files.length}`, onPress: () => { sendFrom(i + 1); } },
                ]);
            }
        };
        if (hasWords) await Clipboard.setStringAsync(text);
        const note = [
            hasWords ? 'The words of all the chosen messages are copied: paste them as the caption in the app you pick.' : '',
            files.length > 1 ? `${files.length} files go one at a time in this version (the new app build sends them all together).` : '',
        ].filter(Boolean).join(' ');
        if (!note) { await sendFrom(0); return; }
        Alert.alert(hasWords ? 'Text copied' : 'Share', note, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Choose app', onPress: () => { sendFrom(0); } },
        ]);
    } catch (e: any) {
        Alert.alert('Share', `Could not share: ${e?.message || e}`);
    }
}
