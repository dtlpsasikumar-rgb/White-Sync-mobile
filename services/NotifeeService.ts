// Notifee's default export constructs its native-module singleton at
// import time, which throws immediately when no native module is present
// (e.g. running in Expo Go, or before a dev-client/EAS build exists).
// Loading it lazily behind try/catch lets the rest of the app keep working
// there instead of crashing the whole tree — persistent notifications are
// simply unavailable until a real dev-client/standalone build is installed.
let notifeeModule: typeof import('@notifee/react-native') | null | undefined;
let initialNotificationHandled = false;

function getNotifee() {
    if (notifeeModule !== undefined) return notifeeModule;
    try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        notifeeModule = require('@notifee/react-native');
    } catch (e) {
        console.warn('[NotifeeService] Notifee native module unavailable (Expo Go or no dev build yet). Persistent notifications disabled.');
        notifeeModule = null;
    }
    return notifeeModule;
}

export const notifeeService = {
    async requestPermission() {
        const mod = getNotifee();
        if (!mod) return false;
        try {
            const permission = await mod.default.requestPermission();
            console.log('[NotifeeService] Permission result:', permission);
            // Notifee reports `authorizationStatus`; there is no `granted` field, so the old
            // check was always undefined and this always answered "no".
            return permission.authorizationStatus >= mod.AuthorizationStatus.AUTHORIZED;
        } catch (error) {
            console.error('[NotifeeService] Failed to request permission:', error);
            return false;
        }
    },

    async setupChannels() {
        const mod = getNotifee();
        if (!mod) return;
        try {
            await mod.default.createChannel({
                id: 'quotation-alerts',
                name: 'Quotation Alerts',
                importance: mod.AndroidImportance.HIGH,
                sound: 'default',
                vibration: true,
                lights: true,
                lightColor: '#7367F0',
            });
            console.log('[NotifeeService] Channels setup complete');
        } catch (e) {
            console.error('[NotifeeService] Failed to setup channels:', e);
        }
    },

    async displayPersistentNotification(
        title: string,
        body: string,
        data: Record<string, any> = {},
        quotationId?: string
    ) {
        const mod = getNotifee();
        if (!mod) return;
        try {
            const permission = await mod.default.requestPermission();

            if (permission.authorizationStatus >= mod.AuthorizationStatus.AUTHORIZED) {
                const notificationId = await mod.default.displayNotification({
                    title,
                    body,
                    data,
                    android: {
                        channelId: 'quotation-alerts',
                        importance: mod.AndroidImportance.HIGH,
                        pressAction: {
                            id: 'default',
                        },
                        actions: [
                            {
                                title: 'View',
                                pressAction: {
                                    id: 'view',
                                    launchActivity: 'default',
                                },
                            },
                            {
                                title: 'Dismiss',
                                pressAction: {
                                    id: 'dismiss',
                                },
                            },
                        ],
                        style: {
                            type: mod.AndroidStyle.BIGTEXT,
                            text: body,
                        },
                        fullScreenAction: {
                            id: 'default',
                        },
                    },
                });
                console.log('[NotifeeService] Persistent notification displayed, id:', notificationId);
                return notificationId;
            } else {
                console.log('[NotifeeService] Notification permission not granted');
            }
        } catch (error) {
            console.error('[NotifeeService] Failed to display notification:', error);
        }
    },

    async dismissNotification(notificationId: string) {
        const mod = getNotifee();
        if (!mod) return;
        try {
            await mod.default.cancelNotification(notificationId);
            console.log('[NotifeeService] Notification dismissed:', notificationId);
        } catch (error) {
            console.error('[NotifeeService] Failed to dismiss notification:', error);
        }
    },

    /** The data of the tray entry that launched the app, once. */
    async getInitialData(): Promise<Record<string, any> | undefined> {
        const mod = getNotifee();
        if (!mod || initialNotificationHandled) return undefined;
        initialNotificationHandled = true;
        try {
            const initial = await mod.default.getInitialNotification();
            return (initial?.notification?.data as Record<string, any> | undefined) ?? undefined;
        } catch (e) {
            console.error('[NotifeeService] getInitialNotification failed:', e);
            return undefined;
        }
    },

    /** Tray taps while the app runs. Returns the unsubscribe. */
    setupNotificationHandlers(onOpen: (data: Record<string, any>) => void): () => void {
        const mod = getNotifee();
        if (!mod) return () => { };
        return mod.default.onForegroundEvent(({ type, detail }) => {
            const isPress = type === mod.EventType.PRESS || (type === mod.EventType.ACTION_PRESS && detail.pressAction?.id === 'view');
            if (isPress) {
                const data = detail.notification?.data as Record<string, any> | undefined;
                if (data) onOpen(data);
            } else if (detail.pressAction?.id === 'dismiss') {
                if (detail.notification?.id) {
                    this.dismissNotification(detail.notification.id);
                }
            }
        });
    },
};
