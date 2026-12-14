const TAG = 'eyes-on-road-background';

export function notificationsSupported(): boolean {
  return typeof Notification !== 'undefined';
}

export function notificationPermission(): NotificationPermission | 'unsupported' {
  return notificationsSupported() ? Notification.permission : 'unsupported';
}

/** Asks for permission. Must be called from a user gesture on some browsers. */
export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!notificationsSupported()) return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  return Notification.requestPermission();
}

/** Shows a notification that monitoring has paused because the app went to the background. */
export async function notifyBackgrounded(): Promise<boolean> {
  if (notificationPermission() !== 'granted') return false;
  const title = 'Monitoring paused';
  const options: NotificationOptions = {
    body: 'EyesOnRoad is in the background and cannot watch for drowsiness. Return to the app to resume.',
    tag: TAG,
    requireInteraction: true,
  };
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration) {
      await registration.showNotification(title, options);
    } else {
      new Notification(title, options);
    }
    return true;
  } catch {
    return false;
  }
}

/** Removes the background notification once the app is visible again. */
export async function clearBackgroundNotification(): Promise<void> {
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    const open = (await registration?.getNotifications({ tag: TAG })) ?? [];
    for (const n of open) n.close();
  } catch {
    // Nothing to clear.
  }
}
