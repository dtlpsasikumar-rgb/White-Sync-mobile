/**
 * Private messages while the app is open: one check reads the conversations, tells the person
 * about anyone whose unread count went up, and hands back the total for the badge.
 *
 * Only a polling app can do this: SmartOps does not push private messages to the phone (its
 * push would carry the words through a third party's servers). So an alert arrives within a few
 * seconds while Team Chat is open and not at all when the app is closed.
 */

import { displayName } from '@/components/team/chatUi';
import { notificationService } from '@/services/NotificationService';
import { direct, DirectConversations } from '@/services/teamApi';
import { onSessionEnd } from '@/utils/sessionCache';

let last: Record<string, number> | null = null; // unread per person at the previous check
let watching: string | null = null;              // the conversation on screen: no alert for it

onSessionEnd(() => { last = null; watching = null; });

/** The thread screen says which conversation it shows, so a message in it is not also announced. */
export function watchConversation(personId: string | null): void {
    watching = personId;
}

/** Reads the conversations, announces what is new, and returns them (null if the call failed). */
export async function checkDirect(): Promise<DirectConversations | null> {
    const r = await direct.conversations();
    if (!r.ok) return null;
    const now: Record<string, number> = {};
    for (const c of r.data.conversations) {
        now[c.person_id] = c.unread;
        if (last && c.unread > (last[c.person_id] ?? 0) && c.person_id !== watching) {
            notificationService.postLocalNotification(
                `${displayName(c.name)} sent you a message`, c.last_text || 'New message',
                { directPersonId: c.person_id }).catch(() => undefined);
        }
    }
    last = now; // the first check only learns what is already waiting: no flood of old alerts
    return r.data;
}
