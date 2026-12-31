import { LocalNotifications } from '@capacitor/local-notifications';
import { notificationId, type PlannedReminder, type ReminderChannel } from '../domain/reminder-plan';

/** Android only. Import it lazily. */

const CHANNELS: Record<ReminderChannel, 3 | 4> = {
  // 4 makes a sound and shows on top; 3 makes a sound and waits in the list.
  dues: 4,
  odometer: 3,
  prices: 3,
  summary: 3,
  backup: 3,
  updates: 3,
};

/** Where a tap leads when the notification does not say. */
const HOME_OF: Record<ReminderChannel, string> = {
  dues: '/upcoming',
  odometer: '/settings#odometer',
  prices: '/',
  summary: '/',
  backup: '/settings/data',
  updates: '/',
};

/** The settings button's own notification: a new plan must not remove it. */
const TEST_ID = 1;

/** A notification sent to a channel that does not exist never shows. */
export async function createChannels(name: (channel: ReminderChannel) => string): Promise<void> {
  for (const [id, importance] of Object.entries(CHANNELS)) {
    await LocalNotifications.createChannel({
      id,
      name: name(id as ReminderChannel),
      importance,
      visibility: 1,
    });
  }
}

export async function readPermission(ask: boolean): Promise<NotificationPermission> {
  const { display } = await (ask
    ? LocalNotifications.requestPermissions()
    : LocalNotifications.checkPermissions());
  return display === 'granted' ? 'granted' : display === 'denied' ? 'denied' : 'default';
}

export async function showNow(title: string, body: string, tag: string): Promise<void> {
  await LocalNotifications.schedule({
    notifications: [
      {
        id: notificationId(tag),
        title,
        body,
        largeBody: body,
        channelId: channelOf(tag),
        isExactNotification: false,
        extra: { url: HOME_OF[channelOf(tag)] },
      },
    ],
  });
}

function channelOf(tag: string): ReminderChannel {
  if (tag.startsWith('drivelog-price-')) return 'prices';
  if (tag === 'drivelog-backup') return 'backup';
  if (tag === 'drivelog-update') return 'updates';
  if (tag === 'budget-health' || tag === 'forecast') return 'summary';
  return 'dues';
}

/** Replaces everything that is still waiting with this plan. */
export async function schedulePlan(plan: readonly PlannedReminder[], now: Date): Promise<void> {
  const { notifications } = await LocalNotifications.getPending();
  const waiting = notifications.filter(({ id }) => id !== TEST_ID);
  if (waiting.length) {
    await LocalNotifications.cancel({ notifications: waiting.map(({ id }) => ({ id })) });
  }
  if (!plan.length) {
    return;
  }
  await LocalNotifications.schedule({
    notifications: plan.map((r) => ({
      id: notificationId(r.key),
      title: r.title,
      body: r.body,
      largeBody: r.body,
      channelId: r.channel,
      // Exact alarms need a permission Google Play keeps for alarm clocks.
      isExactNotification: false,
      extra: { url: r.url, action: r.action },
      // Without a time it shows at once, whatever the battery saver thinks.
      ...(r.at.getTime() - now.getTime() < 2_000
        ? {}
        : { schedule: { at: r.at, allowWhileIdle: true } }),
    })),
  });
}

export async function showTest(title: string, body: string): Promise<void> {
  await LocalNotifications.schedule({
    notifications: [
      {
        id: TEST_ID,
        title,
        body,
        channelId: 'dues',
        isExactNotification: false,
        extra: { url: '/settings/reminders' },
        schedule: { at: new Date(Date.now() + 10_000), allowWhileIdle: true },
      },
    ],
  });
}

export function onTap(open: (url: string, action?: string) => void): void {
  void LocalNotifications.addListener('localNotificationActionPerformed', ({ notification }) => {
    const extra = (notification.extra ?? {}) as { url?: string; action?: string };
    open(extra.url ?? '/', extra.action);
  });
}
