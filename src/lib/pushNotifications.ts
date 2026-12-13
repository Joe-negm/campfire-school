import { apiRequest } from './api';

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function getActiveServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing) {
      if (existing.active) return existing;
      return await navigator.serviceWorker.ready;
    }
    const registered = await navigator.serviceWorker.register('/sw-push.js', { scope: '/' });
    await navigator.serviceWorker.ready;
    return registered;
  } catch {
    return null;
  }
}

export async function getCurrentPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg?.pushManager) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function subscribeUserToDevicePush(lang: 'en' | 'ar' = 'en'): Promise<{
  ok: boolean;
  permission: NotificationPermission;
  subscribed: boolean;
  message: string;
}> {
  if (!isPushSupported()) {
    throw new Error(
      lang === 'ar'
        ? 'متصفحك أو جهازك الحالي لا يدعم إشعارات الدفع.'
        : 'Device push notifications are not supported in this browser.',
    );
  }

  let permission: NotificationPermission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    return {
      ok: false,
      permission,
      subscribed: false,
      message:
        lang === 'ar'
          ? 'تم رفض إذن الإشعارات. يرجى السماح بالإشعارات من إعدادات المتصفح.'
          : 'Notification permission was blocked. Please allow notifications in browser settings.',
    };
  }

  const reg = await getActiveServiceWorkerRegistration();
  if (!reg || !reg.pushManager) {
    return {
      ok: true,
      permission,
      subscribed: false,
      message:
        lang === 'ar'
          ? 'تم تفعيل إشعارات المتصفح بنجاح.'
          : 'Browser alerts enabled! Background push requires an active HTTPS service worker.',
    };
  }

  const { publicKey } = await apiRequest<{ publicKey: string }>('/api/notifications/push/vapid-public-key');
  let subscription = await reg.pushManager.getSubscription();
  if (!subscription) {
    const applicationServerKey = urlBase64ToUint8Array(publicKey);
    subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: applicationServerKey.buffer as ArrayBuffer,
    });
  }

  const deviceLabel =
    typeof navigator !== 'undefined'
      ? `${navigator.platform || 'Device'} · ${navigator.language || 'web'}`
      : 'Web Device';
  await apiRequest('/api/notifications/push/subscribe', {
    method: 'POST',
    body: JSON.stringify({
      subscription: subscription.toJSON(),
      device_label: deviceLabel,
    }),
  });

  return {
    ok: true,
    permission,
    subscribed: true,
    message:
      lang === 'ar'
        ? 'تم تفعيل إشعارات الجهاز بنجاح! ستصلك التنبيهات حتى عند إغلاق الصفحة.'
        : 'Device push notifications enabled! Alerts will arrive on your device.',
  };
}

export async function unsubscribeDevicePush(): Promise<void> {
  const subscription = await getCurrentPushSubscription();
  if (!subscription) return;
  const endpoint = subscription.endpoint;
  try {
    await apiRequest('/api/notifications/push/unsubscribe', {
      method: 'DELETE',
      body: JSON.stringify({ endpoint }),
    });
  } catch {
    // Best-effort server cleanup
  }
  try {
    await subscription.unsubscribe();
  } catch {
    // Ignore local unsubscribe failure
  }
}

export async function sendTestDevicePush(
  lang: 'en' | 'ar' = 'en',
  schoolId?: string | null,
): Promise<{
  attempted?: number;
  sent: number;
  removed?: number;
  school_name?: string | null;
  title?: string;
  icon?: string;
}> {
  return apiRequest('/api/notifications/push/test', {
    method: 'POST',
    body: JSON.stringify({
      language: lang,
      ...(schoolId ? { school_id: schoolId } : {}),
    }),
  });
}

export function showBrowserFallbackNotification(
  title: string,
  body: string,
  dir: 'ltr' | 'rtl' = 'ltr',
  iconUrl = '/pwa-192x192.png',
  tag?: string,
): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  const resolvedIcon = iconUrl || '/pwa-192x192.png';
  try {
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.getRegistration().then((reg) => {
        if (reg && typeof reg.showNotification === 'function') {
          void reg.showNotification(title, {
            body,
            icon: resolvedIcon,
            badge: resolvedIcon,
            dir,
            ...(tag ? { tag } : {}),
          });
          return;
        }
        new Notification(title, { body, icon: resolvedIcon, dir, ...(tag ? { tag } : {}) });
      });
      return;
    }
    new Notification(title, { body, icon: resolvedIcon, dir, ...(tag ? { tag } : {}) });
  } catch {
    // Ignore restricted notification context
  }
}
