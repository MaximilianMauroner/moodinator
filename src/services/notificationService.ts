import AsyncStorage from '@react-native-async-storage/async-storage';
import { getCalendars } from 'expo-localization';
import { Platform } from 'react-native';
import type * as ExpoNotifications from 'expo-notifications';
import { normalizeReminderDays } from '../lib/reminderDays';
import { createNoEntryReminderScheduler, NO_ENTRY_REMINDER_TAG, type NoEntryReminderSettings } from './noEntryReminderScheduler';

const NOTIFICATIONS_ENABLED_KEY = 'notificationsEnabled';
const NOTIFICATION_TIME_KEY = 'notificationTime';
const NOTIFICATION_SCHEDULED_ID_KEY = 'moodReminderScheduledId';
const NOTIFICATIONS_LIST_KEY = 'notificationsList';
const NOTIFICATION_SCHEDULE_TIME_ZONE_KEY = 'notificationScheduleTimeZone';

const MOOD_REMINDER_TITLE = 'How are you feeling?';
const MOOD_REMINDER_BODY = "Take a moment to check in with yourself.";
const MOOD_REMINDER_TAG = 'mood-reminder';
const LEGACY_SINGLE_NOTIFICATION_ID = 'legacy-single';
const DEFAULT_NOTIFICATION_HOUR = 20;
const DEFAULT_NOTIFICATION_MINUTE = 0;

type NotificationsModule = typeof ExpoNotifications;
type NotificationListener = Parameters<NotificationsModule['addNotificationResponseReceivedListener']>[0];
export type NotificationResponse = Parameters<NotificationListener>[0];
type NotificationSubscription = { remove: () => void };
type NotificationAccessMode = 'request' | 'check-only';

let notificationsModule: NotificationsModule | null = null;
let notificationsModuleLoaded = false;
let notificationsModulePromise: Promise<NotificationsModule | null> | null = null;
let notificationHandlerConfigured = false;
let notificationsModuleUnavailableReason: string | null = null;
let mutationQueue: Promise<void> = Promise.resolve();

export type ReminderScheduleStatus =
    | 'scheduled'
    | 'disabled'
    | 'permission-denied'
    | 'unavailable'
    | 'failed'
    | 'partial-failure';

export type ReminderScheduleResult = {
    status: ReminderScheduleStatus;
    notifications: NotificationConfig[];
    failedIds?: string[];
    message?: string;
};

export type StoredNotifications =
    | { kind: 'ok'; notifications: NotificationConfig[] }
    | { kind: 'unreadable' };

export interface NotificationConfig {
    id: string;
    title: string;
    body: string;
    hour: number;
    minute: number;
    enabled: boolean;
    weekdays?: number[];
    scheduledId?: string;
    scheduledIds?: string[];
    scheduleStatus?: Exclude<ReminderScheduleStatus, 'partial-failure'>;
    unscheduledReason?: string | null;
    pendingAction?: 'delete' | 'disable';
}

function enqueueMutation<T>(operation: () => Promise<T>): Promise<T> {
    const result = mutationQueue.then(operation);
    mutationQueue = result.then(
        () => undefined,
        () => undefined
    );
    return result;
}

const noEntryReminderScheduler = createNoEntryReminderScheduler({
    storage: AsyncStorage,
    getAccess: getNotificationAccess,
    getModule: getNotificationsModule,
    getEntryTimestamps: async (start, end) => {
        const { moodService } = await import('./moodService');
        const entries = await moodService.getInRange({ startDate: start.getTime(), endDate: end.getTime() - 1 });
        return entries.map((entry) => entry.timestamp);
    },
    now: () => new Date(),
    getTimeZone: getCurrentTimeZone,
});

let notificationResetInProgress = false;
const RESET_IN_PROGRESS_MESSAGE = 'App reset is in progress. Try changing reminders after it finishes.';

/** Exclude new user schedules while reset performs work that re-enters this queue. */
export async function withNotificationReset<T>(operation: () => Promise<T>): Promise<T> {
    if (notificationResetInProgress) throw new Error(RESET_IN_PROGRESS_MESSAGE);
    notificationResetInProgress = true;
    try {
        // Drain any operation already running before cleaning its native effects.
        await enqueueMutation(async () => undefined);
        return await operation();
    } finally {
        await enqueueMutation(async () => undefined);
        notificationResetInProgress = false;
    }
}

/** Recompute collisions before releasing the existing shared native mutation queue. */
function enqueueReminderMutation<T>(operation: () => Promise<T>, allowDuringReset = false): Promise<T> {
    if (notificationResetInProgress && !allowDuringReset) return Promise.reject(new Error(RESET_IN_PROGRESS_MESSAGE));
    return enqueueMutation(async () => {
        if (notificationResetInProgress && !allowDuringReset) throw new Error(RESET_IN_PROGRESS_MESSAGE);
        try {
            return await operation();
        } finally {
            try {
                await noEntryReminderScheduler.reconcile();
            } catch (error) {
                console.warn('Could not refresh conditional reminders:', error);
            }
        }
    });
}

export function getNoEntryReminderSettings(): Promise<NoEntryReminderSettings> {
    return enqueueMutation(noEntryReminderScheduler.getSettings);
}

export function saveNoEntryReminderSettings(
    choice: Pick<NoEntryReminderSettings, 'enabled' | 'hour' | 'minute'>
): Promise<NoEntryReminderSettings> {
    if (notificationResetInProgress && choice.enabled) return Promise.reject(new Error(RESET_IN_PROGRESS_MESSAGE));
    return enqueueMutation(() => {
        if (notificationResetInProgress && choice.enabled) throw new Error(RESET_IN_PROGRESS_MESSAGE);
        return noEntryReminderScheduler.save(choice);
    });
}

export function reconcileNoEntryReminder(): Promise<NoEntryReminderSettings> {
    return enqueueMutation(noEntryReminderScheduler.reconcile);
}

function configureNotificationHandler(Notifications: NotificationsModule): void {
    if (notificationHandlerConfigured) {
        return;
    }

    Notifications.setNotificationHandler({
        handleError(notificationId, error) {
            console.error(`[notifications] Error handling notification ${notificationId}:`, error);
        },
        handleNotification: async (notification) => {
            // Read-only delivery check stays outside the native mutation queue so a
            // pending permission prompt cannot delay Expo's foreground deadline.
            const show = await noEntryReminderScheduler.shouldPresent(notification.request.content.data ?? {});
            return {
                shouldPlaySound: false,
                shouldSetBadge: false,
                shouldShowBanner: show,
                shouldShowList: show,
            };
        },
    });

    notificationHandlerConfigured = true;
}

async function getNotificationsModule(): Promise<NotificationsModule | null> {
    if (notificationsModuleLoaded) {
        return notificationsModule;
    }

    if (!notificationsModulePromise) {
        notificationsModulePromise = import('expo-notifications')
            .then((module) => {
                notificationsModule = module;
                notificationsModuleLoaded = true;
                notificationsModuleUnavailableReason = null;
                configureNotificationHandler(module);
                return module;
            })
            .catch((error) => {
                notificationsModule = null;
                notificationsModuleLoaded = true;
                notificationsModuleUnavailableReason =
                    error instanceof Error
                        ? error.message
                        : 'Notifications module could not be loaded.';
                return null;
            })
            .finally(() => {
                notificationsModulePromise = null;
            });
    }

    return notificationsModulePromise;
}

type NotificationAccessResult =
    | { ok: true; notifications: NotificationsModule }
    | { ok: false; status: 'permission-denied' | 'unavailable' | 'failed'; message: string };

async function getNotificationAccess(mode: NotificationAccessMode): Promise<NotificationAccessResult> {
    const Notifications = await getNotificationsModule();
    if (!Notifications) {
        return {
            ok: false,
            status: 'unavailable',
            message: notificationsModuleUnavailableReason ?? 'Notifications are unavailable on this device.',
        };
    }

    try {
        if (Platform.OS === 'android') {
            await Notifications.setNotificationChannelAsync('default', {
                name: 'default',
                importance: Notifications.AndroidImportance.MAX,
                vibrationPattern: [0, 250, 250, 250],
                lightColor: '#FF231F7C',
            });
            const channel = await Notifications.getNotificationChannelAsync('default');
            if (channel?.importance === Notifications.AndroidImportance.NONE) {
                return {
                    ok: false,
                    status: 'permission-denied',
                    message: 'The Moodinator notification channel is disabled in system settings.',
                };
            }
        }

        let permissions = await Notifications.getPermissionsAsync();
        const hasUsablePermission = () => {
            if (permissions.status === 'granted') {
                return true;
            }
            if (Platform.OS !== 'ios') {
                return false;
            }
            return permissions.ios?.status === Notifications.IosAuthorizationStatus.AUTHORIZED
                || permissions.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
                || permissions.ios?.status === Notifications.IosAuthorizationStatus.EPHEMERAL;
        };
        if (!hasUsablePermission() && mode === 'request') {
            permissions = await Notifications.requestPermissionsAsync();
        }
        if (!hasUsablePermission()) {
            return {
                ok: false,
                status: 'permission-denied',
                message: 'Notification permission was not granted.',
            };
        }
    } catch (error) {
        return {
            ok: false,
            status: 'failed',
            message: error instanceof Error ? error.message : 'Notification setup failed.',
        };
    }

    return { ok: true, notifications: Notifications };
}

function getCurrentTimeZone(): string {
    return getCalendars()[0]?.timeZone ?? 'unknown';
}

function getScheduledIdentifier(notification: unknown): string | null {
    if (typeof notification !== 'object' || notification === null || !('identifier' in notification)) {
        return null;
    }
    return typeof notification.identifier === 'string' ? notification.identifier : null;
}

function isMoodReminderNotification(notification: unknown): boolean {
    if (typeof notification !== 'object' || notification === null || !('content' in notification)) {
        return false;
    }
    const content = notification.content;
    if (typeof content !== 'object' || content === null) {
        return false;
    }
    const title = 'title' in content ? content.title : undefined;
    const data = 'data' in content ? content.data : undefined;
    const type = typeof data === 'object' && data !== null && 'type' in data
        ? data.type
        : undefined;
    return title === MOOD_REMINDER_TITLE || type === MOOD_REMINDER_TAG;
}

async function listScheduledMoodReminderIds(
    notifications: NotificationsModule
): Promise<string[]> {
    const scheduled = await notifications.getAllScheduledNotificationsAsync();
    return scheduled
        .filter(isMoodReminderNotification)
        .map(getScheduledIdentifier)
        .filter((identifier): identifier is string => identifier !== null);
}

async function cancelAllMoodRemindersUnlocked(
    Notifications: NotificationsModule,
    knownIds?: readonly string[],
    retainedIds: readonly string[] = []
): Promise<void> {
    const scheduledIds = [...new Set([
        ...(knownIds ?? await listScheduledMoodReminderIds(Notifications)),
        ...retainedIds,
    ])];
    let firstError: unknown = null;
    let cancellationFailed = false;

    for (const identifier of scheduledIds) {
        try {
            await Notifications.cancelScheduledNotificationAsync(identifier);
        } catch (error) {
            cancellationFailed = true;
            firstError ??= error;
        }
    }

    if (cancellationFailed) {
        throw firstError ?? new Error('Moodinator could not cancel an existing reminder.');
    }
    await AsyncStorage.removeItem(NOTIFICATION_SCHEDULED_ID_KEY);
}

function createSingleReminderConfig(
    hour: number,
    minute: number,
    enabled: boolean,
    id = LEGACY_SINGLE_NOTIFICATION_ID
): NotificationConfig {
    return {
        id,
        title: MOOD_REMINDER_TITLE,
        body: MOOD_REMINDER_BODY,
        hour,
        minute,
        enabled,
    };
}

async function getLegacyNotificationSettings(): Promise<{
    exists: boolean;
    enabled: boolean;
    hour: number;
    minute: number;
    scheduledId: string | null;
}> {
    const enabled = await AsyncStorage.getItem(NOTIFICATIONS_ENABLED_KEY);
    const timeData = await AsyncStorage.getItem(NOTIFICATION_TIME_KEY);
    const scheduledId = await AsyncStorage.getItem(NOTIFICATION_SCHEDULED_ID_KEY);

    let hour = DEFAULT_NOTIFICATION_HOUR;
    let minute = DEFAULT_NOTIFICATION_MINUTE;

    if (timeData) {
        try {
            const parsed: unknown = JSON.parse(timeData);
            if (typeof parsed === 'object' && parsed !== null) {
                if ('hour' in parsed && typeof parsed.hour === 'number') {
                    hour = parsed.hour;
                }
                if ('minute' in parsed && typeof parsed.minute === 'number') {
                    minute = parsed.minute;
                }
            }
        } catch {
            // Ignore malformed legacy values and fall back to defaults.
        }
    }

    return {
        exists: enabled !== null || timeData !== null || scheduledId !== null,
        enabled: enabled !== 'false',
        hour,
        minute,
        scheduledId,
    };
}

function validateReminder(notification: Pick<NotificationConfig, 'hour' | 'minute' | 'weekdays'>): void {
    if (!Number.isInteger(notification.hour) || notification.hour < 0 || notification.hour > 23
        || !Number.isInteger(notification.minute) || notification.minute < 0 || notification.minute > 59) {
        throw new Error('Reminder time must use an hour from 0 to 23 and a minute from 0 to 59.');
    }
    normalizeReminderDays(notification.weekdays);
}

function getReminderScheduledIds(notification: NotificationConfig): string[] {
    return [...new Set([
        ...(notification.scheduledIds ?? []),
        ...(notification.scheduledId ? [notification.scheduledId] : []),
    ])];
}

function cloneNotification(notification: NotificationConfig): NotificationConfig {
    return {
        ...notification,
        weekdays: notification.weekdays ? [...notification.weekdays] : undefined,
        scheduledIds: notification.scheduledIds ? [...notification.scheduledIds] : undefined,
        unscheduledReason: notification.unscheduledReason ?? null,
    };
}

function materializeDesiredNotifications(
    notifications: NotificationConfig[]
): NotificationConfig[] {
    return notifications
        .filter((notification) => notification.pendingAction !== 'delete')
        .map((notification) => ({
            ...notification,
            enabled: notification.pendingAction === 'disable' ? false : notification.enabled,
            pendingAction: undefined,
        }));
}

function buildCleanupFailureNotifications(
    previousNotifications: NotificationConfig[],
    desiredNotifications: NotificationConfig[]
): NotificationConfig[] {
    const previousById = new Map(
        previousNotifications.map((notification) => [notification.id, notification])
    );
    const desiredIds = new Set(desiredNotifications.map((notification) => notification.id));
    const desiredWithCleanupState = desiredNotifications.map((desired) => {
        const previous = previousById.get(desired.id);
        const scheduledId = previous?.scheduledId ?? desired.scheduledId;
        const scheduledIds = previous?.scheduledIds ?? desired.scheduledIds;
        const needsNativeDisable = !desired.enabled && Boolean(
            scheduledId
            || scheduledIds?.length
            || previous?.enabled
            || previous?.pendingAction === 'disable'
        );
        return {
            ...desired,
            scheduledId,
            scheduledIds,
            pendingAction: needsNativeDisable ? 'disable' as const : undefined,
        };
    });
    const deleteTombstones = previousNotifications
        .filter((previous) => !desiredIds.has(previous.id))
        .map((previous) => ({
            ...previous,
            pendingAction: 'delete' as const,
        }));

    return [...desiredWithCleanupState, ...deleteTombstones];
}

function applyUnscheduledState(
    notification: NotificationConfig,
    status: Exclude<ReminderScheduleStatus, 'scheduled' | 'partial-failure'>,
    reason: string
): NotificationConfig {
    return {
        ...notification,
        scheduledId: undefined,
        scheduledIds: undefined,
        scheduleStatus: status,
        unscheduledReason: reason,
    };
}

function applyScheduledState(
    notification: NotificationConfig,
    scheduledId: string | string[]
): NotificationConfig {
    return {
        ...notification,
        scheduledId: typeof scheduledId === 'string' ? scheduledId : undefined,
        scheduledIds: Array.isArray(scheduledId) ? scheduledId : undefined,
        scheduleStatus: 'scheduled',
        unscheduledReason: null,
    };
}

async function persistNotifications(notifications: NotificationConfig[]): Promise<void> {
    await AsyncStorage.setItem(NOTIFICATIONS_LIST_KEY, JSON.stringify(notifications));
}

/** Whether the app can show and schedule a stored reminder. Fields added later may be missing. */
function isReadableReminder(value: unknown): value is NotificationConfig {
    if (typeof value !== 'object' || value === null) return false;
    const { id, enabled, title, body, unscheduledReason, scheduledIds } = value as Record<string, unknown>;
    if (typeof id !== 'string' || typeof enabled !== 'boolean'
        || [title, body, unscheduledReason].some((text) => text != null && typeof text !== 'string')
        || (scheduledIds != null && !Array.isArray(scheduledIds))) return false;
    try {
        validateReminder(value as NotificationConfig);
        return true;
    } catch {
        return false;
    }
}

async function getAllNotificationsUnlocked(): Promise<StoredNotifications> {
    const stored = await AsyncStorage.getItem(NOTIFICATIONS_LIST_KEY);
    if (stored !== null) {
        try {
            const parsed: unknown = JSON.parse(stored);
            if (Array.isArray(parsed) && parsed.every(isReadableReminder)) {
                return { kind: 'ok', notifications: parsed };
            }
        } catch (error) {
            console.error('Failed to parse notifications:', error);
        }
        return { kind: 'unreadable' };
    }

    const oldSettings = await getLegacyNotificationSettings();
    if (oldSettings.exists && oldSettings.enabled) {
        const migrated = createSingleReminderConfig(
            oldSettings.hour,
            oldSettings.minute,
            true,
            'migrated-1'
        );
        const migratedWithState = oldSettings.scheduledId
            ? applyScheduledState(migrated, oldSettings.scheduledId)
            : applyUnscheduledState(migrated, 'failed', 'Reminder needs to be scheduled.');
        await persistNotifications([migratedWithState]);
        return { kind: 'ok', notifications: [migratedWithState] };
    }
    if (oldSettings.exists) {
        await persistNotifications([]);
    }
    return { kind: 'ok', notifications: [] };
}

async function requireNotificationsUnlocked(): Promise<NotificationConfig[]> {
    const stored = await getAllNotificationsUnlocked();
    if (stored.kind === 'unreadable') {
        throw new Error('Saved reminders could not be read. Moodinator left them unchanged.');
    }
    return stored.notifications;
}

function createCleanupFailedResult(
    notifications: NotificationConfig[],
    message: string
): ReminderScheduleResult {
    const failedNotifications = notifications.map((notification) =>
        ({
            ...cloneNotification(notification),
            scheduleStatus: 'failed' as const,
            unscheduledReason: message,
        })
    );
    return {
        status: 'failed',
        notifications: failedNotifications,
        failedIds: notifications.map((notification) => notification.id),
        message,
    };
}

async function persistCleanupFailedResult(
    notifications: NotificationConfig[],
    error: unknown,
    fallback: string
): Promise<ReminderScheduleResult> {
    const message = error instanceof Error ? error.message : fallback;
    const result = createCleanupFailedResult(notifications, message);
    await persistNotifications(result.notifications);
    return result;
}

async function rescheduleAllNotificationsUnlocked(
    notifications: NotificationConfig[],
    accessMode: NotificationAccessMode,
    prepared?: {
        access?: Extract<NotificationAccessResult, { ok: true }>;
        scheduledIds: readonly string[];
    },
    cleanupFailureNotifications: NotificationConfig[] = notifications
): Promise<ReminderScheduleResult> {
    const nextNotifications = materializeDesiredNotifications(notifications).map((notification) => {
        validateReminder(notification);
        return cloneNotification(notification);
    });
    const enabledNotifications = nextNotifications.filter((notification) => notification.enabled);
    let Notifications: NotificationsModule | null = prepared?.access?.notifications ?? null;

    if (enabledNotifications.length > 0 && !prepared?.access) {
        const access = await getNotificationAccess(accessMode);
        if (!access.ok) {
            const unscheduled = cleanupFailureNotifications.map((notification) =>
                notification.enabled || notification.pendingAction
                    ? {
                        ...cloneNotification(notification),
                        scheduleStatus: access.status,
                        unscheduledReason: access.message,
                    }
                    : applyUnscheduledState(notification, 'disabled', 'Reminder is disabled.')
            );
            await persistNotifications(unscheduled);
            return {
                status: access.status,
                notifications: unscheduled,
                failedIds: enabledNotifications.map((notification) => notification.id),
                message: access.message,
            };
        }
        Notifications = access.notifications;
    }

    Notifications ??= await getNotificationsModule();
    if (!Notifications) {
        return persistCleanupFailedResult(
            cleanupFailureNotifications,
            new Error(notificationsModuleUnavailableReason ?? 'Notifications are unavailable on this device.'),
            'Notifications are unavailable on this device.'
        );
    }

    try {
        await cancelAllMoodRemindersUnlocked(
            Notifications,
            prepared?.scheduledIds,
            cleanupFailureNotifications.flatMap(getReminderScheduledIds)
        );
    } catch (error) {
        return persistCleanupFailedResult(
            cleanupFailureNotifications,
            error,
            'Moodinator could not safely replace the existing reminders.'
        );
    }

    try {
        const requiredSlots = enabledNotifications.reduce((count, notification) => {
            const days = normalizeReminderDays(notification.weekdays);
            return count + (days.length === 7 ? 1 : days.length);
        }, 0);
        if (requiredSlots > 0) await noEntryReminderScheduler.reserveOrdinaryCapacity(Notifications, requiredSlots);
    } catch (error) {
        return persistCleanupFailedResult(
            nextNotifications.map((notification) => applyUnscheduledState(notification, 'failed', 'Notification capacity could not be reserved.')),
            error,
            'Notification capacity could not be reserved.'
        );
    }

    const schedulingErrors: string[] = [];
    const scheduledNotifications: NotificationConfig[] = [];
    for (const notification of nextNotifications) {
        if (!notification.enabled) {
            scheduledNotifications.push(
                applyUnscheduledState(notification, 'disabled', 'Reminder is disabled.')
            );
            continue;
        }

        const createdIds: string[] = [];
        const days = normalizeReminderDays(notification.weekdays);
        const isDaily = days.length === 7;
        try {
            for (const weekday of isDaily ? [undefined] : days) {
                const id = await Notifications.scheduleNotificationAsync({
                    content: {
                        title: notification.title,
                        body: notification.body,
                        data: { type: MOOD_REMINDER_TAG, notificationId: notification.id },
                    },
                    trigger: {
                        channelId: 'default',
                        hour: notification.hour,
                        minute: notification.minute,
                        ...(weekday === undefined
                            ? { type: Notifications.SchedulableTriggerInputTypes.DAILY }
                            : { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday }),
                    },
                });
                createdIds.push(id);
            }
            scheduledNotifications.push(applyScheduledState(notification, isDaily ? createdIds[0] : createdIds));
        } catch (error) {
            console.error(`Failed to schedule notification ${notification.id}:`, error);
            schedulingErrors.push(notification.id);
            // Roll back the incomplete week. Keep every ID whose cancellation failed
            // so a later retry/delete still has its native schedule references.
            const remainingIds: string[] = [];
            for (const identifier of createdIds) {
                try {
                    await Notifications.cancelScheduledNotificationAsync(identifier);
                } catch {
                    remainingIds.push(identifier);
                }
            }
            const schedulingMessage = error instanceof Error ? error.message : 'Failed to schedule reminder.';
            const reason = remainingIds.length > 0
                ? `${schedulingMessage} Cleanup is pending. Some notifications may still arrive until cleanup succeeds.`
                : schedulingMessage;
            scheduledNotifications.push({
                ...applyUnscheduledState(
                    notification,
                    'failed',
                    reason
                ),
                scheduledIds: remainingIds.length > 0 ? remainingIds : undefined,
            });
        }
    }

    await persistNotifications(scheduledNotifications);

    if (schedulingErrors.length > 0) {
        const cleanupPending = scheduledNotifications.some(
            (notification) => notification.scheduleStatus === 'failed' && (notification.scheduledIds?.length ?? 0) > 0
        );
        const message = `Failed to schedule ${schedulingErrors.length} reminder${schedulingErrors.length === 1 ? '' : 's'}.`
            + (cleanupPending ? ' Cleanup is pending. Some notifications may still arrive until cleanup succeeds.' : '');
        return {
            status: schedulingErrors.length === enabledNotifications.length ? 'failed' : 'partial-failure',
            notifications: scheduledNotifications,
            failedIds: schedulingErrors,
            message,
        };
    }

    await AsyncStorage.setItem(NOTIFICATION_SCHEDULE_TIME_ZONE_KEY, getCurrentTimeZone());
    return {
        status: enabledNotifications.length > 0 ? 'scheduled' : 'disabled',
        notifications: scheduledNotifications,
    };
}

export function getAllNotifications(): Promise<StoredNotifications> {
    return enqueueMutation(getAllNotificationsUnlocked);
}

export function saveAllNotifications(
    notifications: NotificationConfig[]
): Promise<ReminderScheduleResult> {
    return enqueueReminderMutation(async () => {
        notifications.forEach(validateReminder);
        const previousNotifications = await requireNotificationsUnlocked();
        const desiredNotifications = materializeDesiredNotifications(notifications);
        return rescheduleAllNotificationsUnlocked(
            desiredNotifications,
            'request',
            undefined,
            buildCleanupFailureNotifications(previousNotifications, desiredNotifications)
        );
    });
}

export function cancelMoodReminder(): Promise<ReminderScheduleResult> {
    return enqueueReminderMutation(async () => {
        const notifications = await requireNotificationsUnlocked();
        const desiredNotifications = materializeDesiredNotifications(notifications).map(
            (notification) => ({ ...notification, enabled: false })
        );
        const result = await rescheduleAllNotificationsUnlocked(
            desiredNotifications,
            'request',
            undefined,
            buildCleanupFailureNotifications(notifications, desiredNotifications)
        );
        if (result.status === 'disabled') {
            await AsyncStorage.setItem(NOTIFICATIONS_ENABLED_KEY, 'false');
        }
        return result;
    }, true);
}

export function saveNotificationSettings(
    enabled: boolean,
    hour: number,
    minute: number
): Promise<ReminderScheduleStatus> {
    return enqueueReminderMutation(async () => {
        validateReminder({ hour, minute });
        const previousNotifications = await requireNotificationsUnlocked();
        await AsyncStorage.setItem(NOTIFICATION_TIME_KEY, JSON.stringify({ hour, minute }));
        const nextNotifications = [createSingleReminderConfig(hour, minute, enabled)];
        const result = await rescheduleAllNotificationsUnlocked(
            nextNotifications,
            'request',
            undefined,
            buildCleanupFailureNotifications(previousNotifications, nextNotifications)
        );
        if (result.status === 'scheduled' || result.status === 'disabled') {
            await AsyncStorage.setItem(
                NOTIFICATIONS_ENABLED_KEY,
                String(enabled && result.status === 'scheduled')
            );
        }
        return result.status;
    });
}

export function getNotificationSettings(): Promise<{ enabled: boolean; hour: number; minute: number }> {
    return enqueueMutation(async () => {
        const storedNotifications = await AsyncStorage.getItem(NOTIFICATIONS_LIST_KEY);
        if (storedNotifications !== null) {
            const notifications = await requireNotificationsUnlocked();
            const notification = notifications.find((item) => item.enabled) ?? notifications[0];
            return notification
                ? { enabled: notification.enabled, hour: notification.hour, minute: notification.minute }
                : { enabled: false, hour: DEFAULT_NOTIFICATION_HOUR, minute: DEFAULT_NOTIFICATION_MINUTE };
        }

        const legacySettings = await getLegacyNotificationSettings();
        return legacySettings.exists
            ? { enabled: legacySettings.enabled, hour: legacySettings.hour, minute: legacySettings.minute }
            : { enabled: false, hour: DEFAULT_NOTIFICATION_HOUR, minute: DEFAULT_NOTIFICATION_MINUTE };
    });
}

export function addNotification(
    notification: Omit<
        NotificationConfig,
        'id' | 'scheduledId' | 'scheduledIds' | 'scheduleStatus' | 'unscheduledReason' | 'pendingAction'
    >
): Promise<NotificationConfig> {
    return enqueueReminderMutation(async () => {
        validateReminder(notification);
        const stored = await getAllNotificationsUnlocked();
        const notifications = stored.kind === 'ok' ? stored.notifications : [];
        const desiredNotifications = materializeDesiredNotifications(notifications);
        const newNotification: NotificationConfig = {
            ...notification,
            id: `notification-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`,
        };
        const nextNotifications = [...desiredNotifications, newNotification];
        if (stored.kind === 'unreadable') {
            // We cannot retain IDs for retry. Clear orphan requests before replacing
            // the list, even if permission to schedule the new reminder is denied.
            const native = await getNotificationsModule();
            if (!native) throw new Error('Existing reminders could not be cleared.');
            await cancelAllMoodRemindersUnlocked(native);
            // Persist first so an interrupted save cannot create another orphan.
            await persistNotifications([
                applyUnscheduledState(newNotification, 'failed', 'Reminder needs to be scheduled.'),
            ]);
        }
        const result = await rescheduleAllNotificationsUnlocked(
            nextNotifications,
            newNotification.enabled ? 'request' : 'check-only',
            stored.kind === 'unreadable' ? { scheduledIds: [] } : undefined,
            buildCleanupFailureNotifications(notifications, nextNotifications)
        );
        return result.notifications.find((item) => item.id === newNotification.id)
            ?? applyUnscheduledState(
                newNotification,
                'failed',
                result.message ?? 'Moodinator could not save this reminder.'
            );
    });
}

export function updateNotification(
    id: string,
    updates: Partial<Omit<NotificationConfig, 'id' | 'pendingAction'>>
): Promise<ReminderScheduleResult> {
    return enqueueReminderMutation(async () => {
        const previousNotifications = await requireNotificationsUnlocked();
        const notifications = materializeDesiredNotifications(previousNotifications);
        const index = notifications.findIndex((notification) => notification.id === id);
        if (index === -1) {
            throw new Error(`Notification with id ${id} not found`);
        }
        notifications[index] = { ...notifications[index], ...updates };
        return rescheduleAllNotificationsUnlocked(
            notifications,
            notifications[index].enabled ? 'request' : 'check-only',
            undefined,
            buildCleanupFailureNotifications(previousNotifications, notifications)
        );
    });
}

export function deleteNotification(id: string): Promise<ReminderScheduleResult> {
    return enqueueReminderMutation(async () => {
        const previousNotifications = await requireNotificationsUnlocked();
        const notifications = materializeDesiredNotifications(previousNotifications);
        const desiredNotifications = notifications.filter((notification) => notification.id !== id);
        return rescheduleAllNotificationsUnlocked(
            desiredNotifications,
            'check-only',
            undefined,
            buildCleanupFailureNotifications(previousNotifications, desiredNotifications)
        );
    });
}

export function ensureMoodReminderScheduled(): Promise<ReminderScheduleResult | null> {
    return enqueueReminderMutation(async () => {
        const notifications = await requireNotificationsUnlocked();
        const hasPendingActions = notifications.some((notification) => notification.pendingAction);
        if (hasPendingActions) {
            const resolvedNotifications = materializeDesiredNotifications(notifications);
            return rescheduleAllNotificationsUnlocked(
                resolvedNotifications,
                'check-only',
                undefined,
                buildCleanupFailureNotifications(notifications, resolvedNotifications)
            );
        }
        notifications.forEach(validateReminder);
        const enabledNotifications = notifications.filter((notification) => notification.enabled);

        if (enabledNotifications.length === 0) {
            const needsCleanup = notifications.some(
                (notification) => getReminderScheduledIds(notification).length > 0 || notification.scheduleStatus !== 'disabled'
            );
            if (needsCleanup) return rescheduleAllNotificationsUnlocked(notifications, 'check-only');
            const nativeNotifications = await getNotificationsModule();
            if (!nativeNotifications) return null;
            try {
                const scheduledIds = await listScheduledMoodReminderIds(nativeNotifications);
                if (scheduledIds.length === 0) return null;
            } catch (error) {
                return persistCleanupFailedResult(notifications, error, 'Moodinator could not verify the existing reminders.');
            }
            return rescheduleAllNotificationsUnlocked(notifications, 'check-only');
        }

        const access = await getNotificationAccess('check-only');
        if (!access.ok) {
            const unscheduled = notifications.map((notification) =>
                notification.enabled
                    ? { ...cloneNotification(notification), scheduleStatus: access.status, unscheduledReason: access.message }
                    : applyUnscheduledState(notification, 'disabled', 'Reminder is disabled.')
            );
            await persistNotifications(unscheduled);
            return {
                status: access.status,
                notifications: unscheduled,
                failedIds: enabledNotifications.map((notification) => notification.id),
                message: access.message,
            };
        }

        let scheduledIds: string[];
        try {
            scheduledIds = await listScheduledMoodReminderIds(access.notifications);
        } catch (error) {
            return persistCleanupFailedResult(
                notifications,
                error,
                'Moodinator could not verify the existing reminders.'
            );
        }

        const currentTimeZone = getCurrentTimeZone();
        const scheduledTimeZone = await AsyncStorage.getItem(NOTIFICATION_SCHEDULE_TIME_ZONE_KEY);
        const expectedIds = enabledNotifications
            .flatMap(getReminderScheduledIds);
        const scheduledIdSet = new Set(scheduledIds);
        const allEnabledScheduled =
            enabledNotifications.every((notification) => {
                const days = normalizeReminderDays(notification.weekdays);
                return getReminderScheduledIds(notification).length === (days.length === 7 ? 1 : days.length);
            })
            && new Set(expectedIds).size === expectedIds.length
            && expectedIds.every((identifier) => scheduledIdSet.has(identifier))
            && enabledNotifications.every(
                (notification) => notification.scheduleStatus === 'scheduled'
            );
        const noStrayMoodReminders = scheduledIds.length === expectedIds.length;

        if (
            allEnabledScheduled
            && noStrayMoodReminders
            && scheduledTimeZone === currentTimeZone
        ) {
            return null;
        }

        return rescheduleAllNotificationsUnlocked(notifications, 'check-only', {
            access,
            scheduledIds,
        }, notifications);
    }, true);
}

export async function addNotificationResponseReceivedListener(
    listener: NotificationListener
): Promise<NotificationSubscription | null> {
    const Notifications = await getNotificationsModule();
    if (!Notifications) {
        return null;
    }
    return Notifications.addNotificationResponseReceivedListener(listener);
}

export async function getLastNotificationResponse(): Promise<NotificationResponse | null> {
    const Notifications = await getNotificationsModule();
    return Notifications ? Notifications.getLastNotificationResponseAsync() : null;
}

export async function clearLastNotificationResponse(): Promise<void> {
    const Notifications = await getNotificationsModule();
    if (Notifications) {
        await Notifications.clearLastNotificationResponseAsync();
    }
}

export function isMoodReminderResponse(response: unknown): response is NotificationResponse {
    if (typeof response !== 'object' || response === null || !('notification' in response)) {
        return false;
    }
    const notification = response.notification;
    if (typeof notification !== 'object' || notification === null || !('request' in notification)) {
        return false;
    }
    const request = notification.request;
    if (typeof request !== 'object' || request === null || !('content' in request)) {
        return false;
    }
    const content = request.content;
    if (typeof content !== 'object' || content === null || !('data' in content)) {
        return false;
    }
    const data = content.data;
    return typeof data === 'object' && data !== null && 'type' in data && (data.type === MOOD_REMINDER_TAG || data.type === NO_ENTRY_REMINDER_TAG);
}

export function getNotificationResponseIdentity(response: NotificationResponse): string {
    return [
        response.notification.request.identifier,
        response.notification.date,
        response.actionIdentifier,
    ].join(':');
}

export function cancelAllScheduledNotifications(): Promise<void> {
    return enqueueMutation(async () => {
        const Notifications = await getNotificationsModule();
        if (!Notifications) throw new Error('Notifications are unavailable; existing reminders could not be cleared.');
        await Notifications.cancelAllScheduledNotificationsAsync();
        if ((await Notifications.getAllScheduledNotificationsAsync()).length > 0) {
            throw new Error('Some scheduled notifications remain. Try clearing reminders again.');
        }
    });
}

export const notificationService = {
    withNotificationReset,
    getNoEntryReminderSettings,
    saveNoEntryReminderSettings,
    reconcileNoEntryReminder,
    addNotification,
    addNotificationResponseReceivedListener,
    cancelAllScheduledNotifications,
    cancelMoodReminder,
    clearLastNotificationResponse,
    deleteNotification,
    ensureMoodReminderScheduled,
    getAllNotifications,
    getLastNotificationResponse,
    getNotificationSettings,
    saveAllNotifications,
    saveNotificationSettings,
    updateNotification,
};
