import * as webpush from 'web-push';
import { getDb, saveDb } from './store.ts';

export interface DevicePushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  dir?: 'auto' | 'ltr' | 'rtl';
}

let vapidConfigured = false;

export function getOrCreateVapidKeys(): { publicKey: string; privateKey: string } {
  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
  if (envPublic && envPrivate) {
    return { publicKey: envPublic, privateKey: envPrivate };
  }

  const db = getDb();
  if (db.vapid_keys?.publicKey && db.vapid_keys?.privateKey) {
    return db.vapid_keys;
  }

  const generated = webpush.generateVAPIDKeys();
  db.vapid_keys = {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
  };
  saveDb();
  return db.vapid_keys;
}

function ensureWebPushConfigured(): { publicKey: string; privateKey: string } {
  const keys = getOrCreateVapidKeys();
  if (!vapidConfigured) {
    const subject =
      process.env.VAPID_SUBJECT?.trim() ||
      process.env.OWNER_EMAIL?.trim() ||
      'mailto:admin@campfire-learning.local';
    const mailtoSubject = subject.startsWith('mailto:') || subject.startsWith('https://')
      ? subject
      : `mailto:${subject}`;
    webpush.setVapidDetails(mailtoSubject, keys.publicKey, keys.privateKey);
    vapidConfigured = true;
  }
  return keys;
}

export async function sendDevicePushToUsers(
  userIds: string[],
  payload: DevicePushPayload,
): Promise<{ sent: number; failed: number }> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return { sent: 0, failed: 0 };

  const db = getDb();
  const subs = (db.push_subscriptions || []).filter((s) => uniqueIds.includes(s.user_id));
  if (subs.length === 0) return { sent: 0, failed: 0 };

  try {
    ensureWebPushConfigured();
  } catch (err) {
    console.warn('[WebPush] Failed to configure VAPID details:', err);
    return { sent: 0, failed: subs.length };
  }

  const serialized = JSON.stringify({
    title: payload.title,
    body: payload.body,
    icon: '/pwa-192x192.png',
    url: payload.url || '/',
    tag: payload.tag || 'campfire-alert',
    dir: payload.dir || 'auto',
  });

  let sent = 0;
  let failed = 0;
  const expiredEndpoints = new Set<string>();

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth,
            },
          },
          serialized,
          { TTL: 86400 },
        );
        sent += 1;
      } catch (err: any) {
        failed += 1;
        const statusCode = Number(err?.statusCode || 0);
        if (statusCode === 404 || statusCode === 410) {
          expiredEndpoints.add(sub.endpoint);
        }
      }
    }),
  );

  if (expiredEndpoints.size > 0 && Array.isArray(db.push_subscriptions)) {
    db.push_subscriptions = db.push_subscriptions.filter((s) => !expiredEndpoints.has(s.endpoint));
    saveDb();
  }

  return { sent, failed };
}
